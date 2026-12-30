# Backend

FastAPI API、下载/分析领域逻辑、异步 Worker、当前态数据库 SQL 和 Python 测试位于本模块。

所有 Python 与 `uv` 命令都应从 `backend/` 执行。数据库当前结构定义在可重复执行的 `sql/schema.sql`，由部署者按需在已有项目数据库中幂等加载。业务启动不创建基础服务，也不重复初始化已有环境。项目不维护迁移历史或旧 schema 兼容路径。

本目录 `Dockerfile` 从同一锁文件构建 `runtime`、`media-worker` 和 `session-runner`。开发环境的 `uv sync --frozen --dev` 包含 Runner 测试依赖。独立安装浏览器执行环境时使用 `uv sync --frozen --no-dev --group runner`。只有会话 Runner 需要安装锁定的 Chromium。前端使用独立的 `frontend/Dockerfile`。

## 解析引擎

当前 Runner 通过 Registry 阶梯执行 HTTP 提取、证明准备和浏览器解析，统一使用 egress-proxy 与最终制品校验。宿主身份由 `workers/identity/` 的 cookie-source 和根 `extension/` 的 Chrome 扩展提供。运行命令见[根 README](../README.md)，协议、平台范围和验收状态只在[解析引擎](../workspace/content/03-链接解析/design/01-解析引擎设计.md)与[平台身份](../workspace/content/04-平台身份/design/01-Chrome身份与配对设计.md)维护。

浏览器卷只保存浏览器原生状态；身份材料只在 Runner 内存与私有 tmpfs 中存在。样本位于 `scripts/fixtures/`，冷启动矩阵使用 `coldstart_cases.json`。组件健康不证明平台完整文件可用。

## 目录约定

```text
app/
├── main.py           FastAPI 工厂、注册和启动入口
├── api/              路由、Depends、HTTP 异常和中间件
├── core/             配置、数据库连接、安全、资源装配和生命周期
├── models/           SQLAlchemy 实体
├── schemas/          Pydantic HTTP 契约
├── repositories/             数据操作和事务
├── services/         业务操作、内部类型及就近维护的 rules/skills
├── integrations/     外部系统适配
└── workers/          Worker、独立 Runner 及各自进程入口
```

完整文件职责与依赖规则见[工程规范](../workspace/PROJECT.md)。直接从定义模块导入业务符号；不维护平行 domain、顶层 runner、顶层技能资源或大量重导出。Runner 保留隔离容器与网络边界。

公共接口不维护无实际兼容需求的版本目录或 URL 前缀。服务启动后可通过 `/docs` 访问 Swagger UI，通过 `/openapi.json` 获取供前端生成客户端的 OpenAPI 契约。

业务接口要求邮箱账户登录。注册前调用 `POST /api/auth/registration-code`（App 使用 `/api/app/v1/auth/registration-code`）发送验证码，再调用对应的 `/registration-code/verify` 验证邮箱，最后提交唯一用户名、邮箱、密码和 `verification_code`；验证码 10 分钟有效、重发间隔 60 秒，最多校验错误 5 次。SMTP 接受后 `email_sent=true`，不代表已到达收件箱。未配置邮件时注册不能绕过验证；既有账户继续使用邮箱密码登录。`SMTP_*` 配置由根目录 `.env` 提供。密码使用 Argon2 哈希。Web 使用单一随机 `HttpOnly` Cookie，PostgreSQL `web_sessions` 仅保存 SHA-256 摘要、空闲／绝对截止和撤销时间；默认空闲 7 天、绝对 30 天，普通请求最多每分钟续一次空闲期，不轮换 Cookie，WebSocket 心跳不续期。读取会话与退出遇到存储故障返回 503，不清除 Cookie，不把故障当成未登录。Web 的 `/api/auth/refresh` 已移除，浏览器不再刷新 JWT 或自动重放业务请求。App 的 Access／Refresh Bearer 协议、Redis 原子轮换独立保留；Web 与 Native 认证端点不相互接受凭据，共享业务端点在显式 Bearer 失败时不回退 Cookie。`AUTH_WEB_COOKIE_NAME`、`AUTH_WEB_IDLE_TTL_SECONDS`、`AUTH_WEB_ABSOLUTE_TTL_SECONDS` 由根 `.env` 配置；生产和 staging Cookie 使用 Secure。初始管理员邮箱属于保留账号，只有注册请求同时携带与 `AUTH_BOOTSTRAP_ADMIN_SECRET` 匹配的 `X-Admin-Bootstrap-Secret` 请求头时才会创建管理员；普通匿名注册永远只创建普通用户。角色和启用状态以 PostgreSQL 为准，管理员可通过 `/api/admin/users` 管理账号，并通过 `/api/admin/providers` 维护平台状态目录的名称、排序与可见性。平台目录不控制域名匹配、Extractor、Runner 参数或会话能力。


Web 登录、注册、退出和 Cookie 写操作都校验精确 Origin（缺失时使用 Referer），缺失、`null`、异源或端口不符均拒绝。API 只信任配置的代理 IP／CIDR 转发的 Host／Proto；Next 同源代理覆盖调用方伪造的 forwarded host。WebSocket 同样走浏览器同源代理并校验来源，存储异常关闭为可重试的 1013，确认撤销／过期才使用 4401。签名上传沿用独立 capability、长度与目标校验，不消耗 Web Cookie 权限。

当前用户可通过 `/api/users/me/avatar` 上传、读取和移除头像。上传只接受最大 4 MB 的 JPEG、PNG 或 WebP，服务端校验图片、裁切为 256×256 WebP 并去除原文件元数据；头像保存在当前用户数据库记录中，仅本人鉴权读取。部署此版本前先幂等应用 `sql/schema.sql`，使已有 `users` 表增加头像列。

浏览器登录、注册和退出通过同源 Web Locks 串行写 Cookie，避免另一标签页迟到的响应覆盖新身份。等待最多 30 秒；等待期间身份变化则取消这次操作，普通读取不占锁。Web 入口须使用 HTTPS（本地开发可用 localhost／回环地址）和支持 Web Locks 的现代浏览器；不支持时明确提示，不降级成无协调的凭据写入。

Media Runner 从 `app/workers/runner/plugins/yt_dlp_plugins/` 加载可信站点提取器；平台差异由 Registry、薄插件与浏览器响应解析函数实现，所有媒体任务共用一个 session-runner。内容、阶梯及身份边界见[解析引擎](../workspace/content/03-链接解析/design/01-解析引擎设计.md)，不以 Generic 提取器或 Cookie 的存在自动开放未知站点。

管理员只读接口 `GET /api/admin/provider-runtime/engine-catalog` 查询 Runner 实际安装的提取器、插件与版本快照；不会访问平台或读取账号材料，提取器数量不代表可下载的平台数。

## 分析与报告

`GET /api/analysis-skills` 返回当前可用的[内置方法](../workspace/content/07-AI分析/design/03-内置Skill与报告设计.md)。视频和文档从自己的资源创建分析。API 在 PostgreSQL 事务内保存 Job、Run、固定来源和 Outbox。服务端 `analysis-worker` 消费分析事件，对外调用只允许官方模型服务。结果通过业务校验后交给报告发布流程。

每次执行按冻结的方法、材料和预算装配允许的只读工具。上游原件与来源见 [NOTICE](app/services/analysis/skills/NOTICE.md)，适配放在原件外。步骤结果与调用摘要由[分析 Harness](../workspace/content/07-AI分析/design/02-分析Harness设计.md)管理。未知回执先对账，不能自动重复调用。

## 自动去水印 Worker

URL 视频下载自动进入去水印队列；首页“视频去水印”上传入口复用媒体导入。
原片保留，处理失败不阻塞原片下载。支持范围、模型校验值与实测效果见
[视频去水印设计](../workspace/content/05-下载与交付/design/02-去水印派生设计.md)和[实施计划](../workspace/content/05-下载与交付/plan/02-去水印派生实施计划.md)。
推理进程运行在宿主机的独立 Python 3.12 环境，不向 API 镜像安装 PyTorch，
不使用平台 Cookie。宿主需提供 `ffmpeg`、`ffprobe`，至少 6 GiB 临时磁盘空间。

在 `backend/` 首次准备运行时（已有目录直接复用，不重复 clone）：

```bash
uv venv --python 3.12 artifacts/watermark-runtime/venv
uv pip install --python artifacts/watermark-runtime/venv/bin/python -r requirements-watermark.txt
git clone --filter=blob:none --no-checkout https://github.com/YaoFANGUK/video-subtitle-remover.git artifacts/watermark-runtime/vsr
git -C artifacts/watermark-runtime/vsr sparse-checkout init --no-cone
git -C artifacts/watermark-runtime/vsr sparse-checkout set '/backend/' '!/backend/models/'
git -C artifacts/watermark-runtime/vsr checkout --detach e109b9ddc1d0e8f153199dfa05c1d767546906d8
git -C artifacts/watermark-runtime/vsr show HEAD:backend/models/sttn-auto/infer_model.pth > artifacts/watermark-runtime/infer_model.pth
mkdir -p artifacts/watermark-runtime/ocr
```

OCR 使用 RapidOCR 官方模型仓库的固定 `v3.4.0` 资源。在
`https://www.modelscope.cn/models/RapidAI/RapidOCR/resolve/v3.4.0/` 下下载
`onnx/PP-OCRv4/det/ch_PP-OCRv4_det_infer.onnx`、
`onnx/PP-OCRv4/rec/ch_PP-OCRv4_rec_infer.onnx`、
`onnx/PP-OCRv4/cls/ch_ppocr_mobile_v2.0_cls_infer.onnx` 与
`resources/fonts/FZYTK.TTF`，按各自文件名保存到上述 `ocr/` 目录。
启动时逐项校验 VSR 提交和模型 SHA-256，不匹配则拒绝执行。

先把 `sql/schema.sql` 幂等应用到已有项目库，然后运行：

```bash
uv run python -m app.workers.watermark \
  --python artifacts/watermark-runtime/venv/bin/python \
  --vsr-root artifacts/watermark-runtime/vsr \
  --model artifacts/watermark-runtime/infer_model.pth \
  --detector artifacts/watermark-runtime/ocr --device mps
```

Apple Silicon 使用 `mps`；CPU 可使用 `cpu`，性能证据见验收记录。
`cuda` 入口需在对应 CUDA 主机验证，当前实测不包含 CUDA。
Worker 复用现有数据库、MinIO 和消息配置，生产由宿主进程管理器保持运行。核对 `video.watermark` 及对应死信主题的权限。Worker 不在线时，任务保持等待，页面提示未连接。重新上线后先检查任务当前归属再消费积压。媒体和模型文件均保存在忽略目录。

## 资源准入

Registry 的阶梯、出口、身份与内容范围遵循[解析引擎](../workspace/content/03-链接解析/design/01-解析引擎设计.md)。`POST /api/download-intents` 在事务提交后返回 202。Outbox 投递解析请求，[工作流](../workspace/content/08-工作流编排/design/01-任务调度与恢复设计.md)负责消费与取消。业务库保存意图世代、状态、结果和非敏感摘要。按每日任务计量，解析本身不产生下载字节，同幂等键重放不重复计量。

高成本路由显式声明速率策略，PostgreSQL 在资源/run/outbox 创建事务内统一检查账户及全局配额。配置入口为 `RATE_LIMIT_POLICIES` 与 `QUOTA_LIMITS`；幂等重放不重复扣减，取消释放活跃名额，物理清理完成后释放保留存储。报告超限是可见的终态失败；取消后迟到的报告只进入清理流程。完整计量口径和生产边界见 [配额与容量](../workspace/content/02-账户与资源/design/01-账户会话与配额设计.md#3-资源控制)。

分片上传使用 AWS SDK 的 SigV4 查询签名绑定每片精确长度，MinIO 在接收时拒绝长度不匹配。Next.js 上传代理保留 `Content-Length`。

在测试进程中设置 `TEST_MINIO_ENDPOINT`、`TEST_MINIO_BUCKET`、`TEST_MINIO_ACCESS_KEY` 和 `TEST_MINIO_SECRET_KEY`，指向已准备好的私有测试桶。运行 `uv run --frozen pytest tests/integration/test_upload_size_boundary.py`。设置 `TEST_NEXT_UPLOAD_ORIGIN` 可同时验证前端代理。测试只使用 `quarantine/video/` 下的随机对象，校验上传长度、读回内容和清理结果，无需建桶或删桶权限。

## 运行与就绪

完整启动与更新统一使用[根 README](../README.md)，复用已有基础服务与环境配置。API readiness 检查核心业务依赖，不等待平台就绪；安装版本与引擎目录只用于诊断，真实平台能力须完整文件验收。

只调试无异步依赖的 API 路由时，才使用 Python 模块入口：

```bash
uv sync --frozen --dev
uv run python -m app.main
```

该命令是后端模块调试入口，不替代完整本地拓扑中的 Worker、Runner 与前端构建。

API 默认监听 `8111`，Web 使用 `8101`。`/health/live` 检查进程存活，`/health/ready` 在受限时间内检查核心依赖。分析能力另查工作流连接、Worker 心跳、官方服务配置与任务回执。

在仓库根目录使用 `docker compose ps api worker analysis-worker session-runner` 查看服务状态。运行分析需要启用 `ANALYSIS_ENABLED`，并由管理员在 Web 中配置授权的官方 API。不得挂载、复制或依赖宿主机 CLI 凭据。生产运行与回退见[部署说明](../workspace/content/11-运维与治理/01-部署与回退.md)。

## 测试目录

`tests/unit/` 按实际模块组织：services（包含业务 rules）、repositories、models、integrations、core/security、schemas 与 workers（包含 runner）；入口和配置测试直接放在 unit 下。`tests/integration/api/` 验证 HTTP 与 WebSocket，`tests/contract/` 验证公开契约及部署配置，`tests/architecture/` 检查模块依赖。移动模块时同步更新测试导入和文档命令。

## 测试数据库

后端不安装或兼容 SQLite。Repository 与集成测试默认读取根 `.env` 的 `DATABASE_URL` 并连接宿主机现有的 PostgreSQL `5432`，不会为测试启动 Docker PostgreSQL；`TEST_DATABASE_URL` 可显式覆盖。没有根 `.env` 时才使用 `postgresql+asyncpg://video:video@127.0.0.1:5432/video`。测试账号必须有创建和删除 schema 的权限；每个测试使用独立随机 schema，并在结束时级联清理。

```bash
uv sync --frozen --dev
uv run pytest
```

## 下载持久化与 API 生命周期

下载 Repository 直接实现应用层端口并返回唯一的应用模型；不建立重复的数据库 DTO、Store 或字段复制层。下载仓库使用显式组合组织事务能力，Outbox 发布由独立的 `SqlAlchemyOutboxRepository` 负责。数据库会话仍由仓库事务管理。API 工厂只定义应用；外部运行时资源在 FastAPI lifespan 启动时创建，启动失败和停止时释放。测试可在不连接外部服务的情况下导入入口并生成 OpenAPI。

API 使用 `runtime.py` 定义类型化的 `ApiServices`，在 `app.state.services` 中只挂载一次，通过 FastAPI 依赖函数读取；`lifespan.py` 管理资源所有权和释放，不逐项复制服务到动态 State。外部注入的运行时由调用方管理。

## 统一 AI API 接入

Web 管理界面提供火山引擎方舟、DeepSeek 和 OpenAI 官方服务预设。按实际输入类型核对模型能力，视频需支持图像输入。服务探测与真实分析分别验证。模型凭据用独立密钥在服务端加密保存，管理端探测和分析请求只经过私有 Pi 网关，配置和验收见[官方模型接入](../workspace/content/07-AI分析/design/01-官方模型接入设计.md)。

Web JSON、二进制和原生协议见[自托管与接口](../workspace/content/01-产品与接口/design/01-自托管与接口设计.md)。业务路由用 `ApiResponseRoute`，修改类型注解后重新导出契约并检查生成客户端。

## 系统操作日志

管理视图的访问与统计边界见[工作台设计](../workspace/content/09-Web体验/design/01-工作台与管理设计.md#公开与管理)，故障归类和恢复见[运行手册](../workspace/content/11-运维与治理/04-故障定位与恢复.md)。


消息回归需覆盖确认丢失、Worker 重启、重复投递、取消和模型请求中断。单元验证用受控时钟与替身，集成测试仅使用隔离数据库、测试主题和独立消费组。先读[恢复计划](../workspace/content/08-工作流编排/plan/01-任务调度与恢复实施计划.md)和[运行边界](../workspace/content/11-运维与治理/03-架构治理台账.md#跨进程信任边界)，不要中断业务作业或重放未知结果。

## 冷启动矩阵

从仓库根目录运行；先完成 `uv sync --frozen --dev`，宿主机须安装 Docker Compose、ffprobe 和 ffmpeg。矩阵使用现有账号，凭据通过 `COLDSTART_EMAIL` / `COLDSTART_PASSWORD` 或 `COLDSTART_COOKIE` 环境变量传入，禁止写到命令参数、样本或日志中。账号登录属于本站鉴权，与平台 `needs_identity` 独立。

```bash
backend/.venv/bin/python backend/scripts/coldstart_matrix.py --platforms bilibili
backend/.venv/bin/python backend/scripts/coldstart_matrix.py --all
```

两种模式都自动等待 `/tmp/framefetch-runtime.lock`，取得锁后从固定容器的 Compose project label 识别现有项目，避免 worktree 名引起新网络或容器冲突，再从当前 worktree 构建并重建 api、worker、session-runner。`--env-file` 默认为现有 `.env`，不修改该文件；不执行 schema.sql，也不启动或重置 数据库、消息服务或对象存储。Runner 和 Worker 换用本次专属工作卷，Runner 使用本次专属浏览器卷以及空的 tmpfs/HOME/XDG 缓存；日常卷不清理。运行结束（含错误、Ctrl-C 和 SIGTERM）恢复日常卷，删除本次临时卷并释放锁。SIGKILL 或宿主机断电无法执行清理，需核实 owner 和进程后人工恢复，不能删除其他阶段仍持有的锁。

身份冷启动验收带 `--cookie-source-label <实际 LaunchAgent label>` 重启已安装的 cookie-source；省略该参数时没有验证身份服务冷启动，需要身份的样本保持阻塞。
重启后最多等待 45 秒，通过携带 Runner Bearer 的宿主 `/status` 确认扩展已重新认证连接，再开始样本；等待过程中不读取 Cookie。错误令牌或重连超时会使本轮退出 2，并执行日常卷恢复与临时卷清理。

脚本仅调用正式 HTTP API：创建下载意图、轮询解析结果、查询 InspectionResponse、选择达到最低规格的格式、提交下载任务、取回发布的 Artifact。文件通过鉴权 `/api/downloads/{id}/file` 下载，核对 Content-Length 与 ETag/SHA-256，再进行 ffprobe 和 `ffmpeg -xerror` 全片解码。独立完整时长的容差与 Runner 相同：`max(3 秒, 2% × 完整时长)`；若部署修改了 Runner 容差，使用 `--duration-tolerance` 传入同一个值。规格核对包括尺寸、编解码器、容器、帧率档与动态范围；身份和出口读取正式响应中的 execution_context。

`--platforms a,b` 只运行指定 registered 平台，要求每个平台至少两部不同作品；`--all` 要求样本平台集合与正式 `GET /api/providers` 的 registered 集合严格相等，缺少或多出平台都报错。当前该 API 暴露 25 个 Registry profiles；Generic fallback 和未配置的 PeerTube 不在该集合中。启用新的 registered 平台后必须补充样本，否则全量模式不能运行。脚本不导入 Runner，也不从静态平台状态推断通过。

样本在 `scripts/fixtures/coldstart_cases.json`，每条包含作品 ID、范围、正例/受保护负例、needs_identity、时长来源、可访问性证据和最低规格。视频号 `official_share` 只要求注明日期的匿名分享／元宝／微信官方 feed 元数据对应证据；候选文件时长用于交付一致性校验，报告明确公开免费标签、独立原长与原作品完整性未证实，规则见[平台身份第 6 节](../workspace/content/04-平台身份/design/01-Chrome身份与配对设计.md#6-视频号元宝解析)。其他范围仍要求独立原长与原有内容范围证据。`verified` 证据须有核实日期；其他范围的独立时长不得来自被测流或历史 yt-dlp 测试预期。当前 fixture 包含待核实候选：缺失该范围要求的证据会在 JSON/Markdown 明确保留，即使文件交付也只能记为阻塞。视频号不把候选文件时长写成独立原长。缺少必需证据的候选不满足[冷启动矩阵](../workspace/content/11-运维与治理/02-平台文件验收.md#冷启动矩阵)的有效正例要求，需要在平台可访问后替换或补齐证据。受保护负例只有独立保护证据成立且 API 返回 content_protected 才记为 `protected_negative`，不参与平台通过判定。平台通过要求全部正例完整通过，至少两部不同作品。

结果、文件、ffprobe、完整解码日志及构建/恢复日志存到 `artifacts/coldstart/<UTC 时间>/`，可用 `--output artifacts/coldstart/<唯一名称>` 指定；目录必须不存在，避免覆盖旧证据。`matrix.json` 与 `matrix.md` 每条完成后更新，保存实际上下文、时长、大小、SHA-256、耗时和安全的失败证据。退出码：0 为选中平台全部通过，1 为完成矩阵但有失败/阻塞，2 为配置、启动或恢复错误。平台通过只依据有效样本的完整交付；阶段运行不能代替全平台验收。

矩阵脚本检查：

```bash
cd backend
uv run ruff check app tests scripts/coldstart_matrix.py
uv run ruff format --check app tests scripts/coldstart_matrix.py
uv run mypy app scripts/coldstart_matrix.py
uv run pytest
```

YouTube 的 L2 只启用 bgutil HTTP PO Token 提供者；L3 只启用 WPC，
由 yt-dlp 在 session-runner 内启动 nodriver Chromium，使用 Xvfb 提供显示。
两层的代理均来自当前任务的 EgressBinding，账号 Cookie 仍由 cookie-source
实时提供给 yt-dlp，WPC Profile、HOME 与缓存在操作私有 tmpfs 中，结束或取消后删除。
WPC 不复用 Playwright context，也不操作宿主 Chrome。
共享环境冷启动验收使用 `coldstart_matrix.py --platforms youtube --reuse-cookie-source`，
复用已经连接的宿主身份服务；该模式只冷启动 API、Worker、Runner，报告如实记录
宿主服务未重启。普通 Compose 从安装生成的私有
`.local-runtime/identity/runner.env` 自动向 Runner 传入独立 Bearer；验收脚本也从同一文件
读取令牌用于宿主就绪检查，不需要终端导出。复用标志不会安装服务、读取配对密钥或绕过身份校验。
`--reuse-cookie-source` 只允许与 `--platforms` 一起使用，`--all` 会在构建、重启或创建结果目录前拒绝此组合，避免把宿主热服务当作最终冷启动证据。
机房出口必须实际注入登录身份，并用两条独立、公开、免费且无 DRM 的正例完成文件校验。
完整文件、冷启动、身份和客户端的证据分别核对，见[平台文件验收](../workspace/content/11-运维与治理/02-平台文件验收.md)。

## Kafka 投递验证

部署检查与实际消费者共用 `KAFKA_BOOTSTRAP_SERVERS`、`DOWNLOAD_WORKER_THREADS`、`IMPORT_REPORT_WORKERS`，无需配置账户、模型或邮件。以下命令从后端目录执行。

```sh
python -m app.workers.check_kafka
python -m app.workers.check_kafka --container kafka-start-local
python -m app.workers.prepare_kafka_topics
```

第二条适用于宿主机上已有的单节点 KRaft 容器，按实际容器名替换。通过 Docker 检查有效日志路径、集群身份和挂载，无需为应用挂载 Docker Socket。第三条默认只让 Broker 校验创建计划。

本机单节点完成数据和位点核验、取得授权后，执行 `python -m app.workers.prepare_kafka_topics --container kafka-start-local --apply`。准备命令在同一连接上复查存储，身份不符、挂载错误或无法核实时停止。非本机集群需逐节点确认持久化，再省略 `--container` 执行。创建后重跑只读检查。已有主题不自动扩分区，数据迁移见[Kafka 连接与回退](../workspace/content/11-运维与治理/06-Kafka连接与回退.md)。

在 backend 目录执行 `uv run --frozen python -m app.workers.check_kafka`，按当前环境检查全部业务主题及其死信主题。命令只读主题和消费组元数据，不输出组名、不创建主题、不加入消费组，也不阻塞 API 启动。退出码 0 表示分区数量和 Leader 满足单个 Worker 进程的配置，且消费组元数据可读。1 表示主题缺失、容量不足、分区不可用或组协调器还在恢复。2 表示配置、权限或连接检查失败。检查范围包括可选分析和去水印主题，下载服务可以独立运行。

解析需要 2 个分区，下载按 `DOWNLOAD_WORKER_THREADS`，导入校验和报告发布各按 `IMPORT_REPORT_WORKERS`，其余主题至少 1 个分区。多实例时按同一消费组的总成员数核对。已有主题扩分区可能改变聚合键的分区归属，切换前先排空在途任务。

先确认测试 Broker 已有专用主题 `framefetch.test.delivery`，再在 backend 目录设置 `TEST_KAFKA_BOOTSTRAP_SERVERS`，运行 `uv run --frozen pytest tests/integration/test_kafka_delivery.py`。应用只发现已有主题。CI 在自己的临时 Broker 上显式准备该主题。未设置 Broker 地址时跳过测试。

测试写入随机标识并使用独立消费组，验证处理前中断可以重读、成功后只提交当前分区的下一位置。第二个用例用 PostgreSQL 隔离模式模拟发布回执丢失，检查同一事件重复投递时只解析一次。媒体 Runner 使用测试替身。
