# Framefetch 单视频下载服务

面向可信本机的开发环境。仅处理本人有权保存且允许应用取件的公开单视频。普通下载接口无鉴权，PostgreSQL 保存校验后的作品定位地址。请勿提交含私人信息或凭据的地址，也不要将端口转发到公网。可选的[浏览器配对](#浏览器配对)有独立鉴权。

## 工程边界

- `app/main.py` 只装配 FastAPI 和启动检查，`app/config.py` 按进程校验配置与统一单文件上限。容器只接收所需变量，Relay 不接收对象凭据，媒体子进程只继承可执行文件路径与网络检查开关。
- `schema.sql` 是唯一建库定义（含运行中下载租约与待发 Outbox 部分索引）。`app/shared/` 提供数据库连接与启动结构检查（`db.py`）、Outbox 映射（`outbox.py`）、私有 MinIO 存取与回读（`storage.py`）和受控 MP4 流交付（`delivery.py`）。PostgreSQL 中已提交的记录决定能否领取，Kafka 消息和 MinIO 对象不能单独证明成功。
- `app/downloads/` 独占下载表映射、公开 OpenAPI 模型、状态机与隔离媒体子进程执行器；`app/imports/` 独占本人导入的配额、两段式分片上传、验片与清理维护；`app/pairing/` 独占本机配对连接、单次确认与 `python -m app.pairing` / `python -m app.pairing.cli` 管理入口。
- `app/media/` 保持纯媒体边界，不依赖数据库、队列、存储或 FastAPI。`app/runtime/` 包含支持 `SIGTERM` 优雅退出的 Relay（携带 `target` 消息头）与按头显式路由并独立运行后台维护循环的 Worker。

## 从仓库根目录启动

使用 Docker Compose、uv 和 Python。新环境先在根目录准备配置，已有环境先阅读下方切换步骤。所有命令从仓库根目录执行。

```sh
test -f .env || (umask 077 && cp .env.example .env)
```

在根目录 `.env` 填写不同的强随机密码 `POSTGRES_PASSWORD` 和 `MINIO_ROOT_PASSWORD`。不要提交真实配置。宿主机连接使用 DB_HOST 和 POSTGRES_PORT，容器内部固定使用 postgres:5432。模板里的 Kafka 和 MinIO 地址用于 Compose 网络。本机已有同名环境变量会影响 Compose，先解决冲突再启动。

```sh
(cd backend && uv sync --frozen --python 3.12 && uv run --frozen python -m app.config)
docker compose config --quiet
docker compose build api
docker compose up -d
docker compose ps -a
```

API、Relay 和 Worker 共享同一镜像。代码变更后重新构建并启动。默认只向本机开放 API 和 PostgreSQL，停止使用 `docker compose stop`。Relay 和 Worker 等待 Kafka 能列出主题后启动。启动时若数据库结构不兼容，三个进程会拒绝工作。只查看必要的脱敏错误，避免输出完整环境变量。Compose 关闭 API 访问日志与代理头解析，避免记录带有私人参数的错误请求。

### 可选的 YouTube 执行环境

根目录 `.env` 中的 `MEDIA_IMAGE_TARGET` 默认是 `standard`。标准镜像不带 Deno 和 EJS，YouTube 请求在本地返回 `runtime_unavailable`。需要验证匿名 YouTube 解析时，设置为 `youtube`，按上方步骤重新构建共享镜像并启动。恢复默认值后同样需要重新构建。切换前先等现有任务结束。

候选镜像锁定 Deno 与本地 EJS，禁止按请求下载脚本。Worker 仅向媒体进程传递 `PATH`、`ALLOW_FAKE_DNS` 以及指向任务临时目录的 `XDG_CACHE_HOME`。解析前校验提取器识别结果、组件匹配与离线执行。依赖就绪后仍可能收到平台验证要求。

## 复用已有环境

1. 保留原配置和可恢复备份。旧的 `backend/.env` 不再自动加载，将原凭据和必要开关填入根目录 `.env`。不要覆盖已有值或生成新口令替代原口令。确认默认项目名 `framefetch-mvp` 和卷 `framefetch-mvp_pg`、`framefetch-mvp_broker`、`framefetch-mvp_objects` 与实际环境一致。核实数据库、桶、Kafka 主题与同名消费组。
2. PostgreSQL 仅在全新数据目录中加载只读挂载的 `backend/schema.sql`。旧卷不会自动补表。切换前，在独立项目和端口启动全新 PostgreSQL 作为参考，对两个实例分别执行下面的只读导出，将输出保存到不同文件并比较。只忽略导出工具生成的随机会话标识。表、列、默认值、约束或索引存在差异时停止切换。原迁移工具的元数据表可以保留。

```sh
docker compose exec -T postgres sh -c 'pg_dump -U "$POSTGRES_USER" -d "$POSTGRES_DB" --schema-only --no-owner --no-privileges -t downloads -t outbox -t browser_pairs -t browser_actions -t video_imports'
```

3. 结构相符后再停止原应用进程，避免两套消费者同时运行。按根目录入口启动，核对待发事件、任务和已完成文件。若上一次初始化中断或目标卷、记录、摘要不符，停止新入口并复核原配置和备份。禁止删卷或自动改表。应用启动检查覆盖所需列、类型、空值与必要约束名称，完整定义以切换前的结构对照为准。

当前 `schema.sql` 要求配对表、`video_imports` 和完整的 `outbox`。每条事件在 `job_id` 和 `import_id` 中只关联一项。关闭导入和配对仍需完整结构，以便处理在途事件、授权和待清理文件。旧卷缺表、缺列或约束不符时不能直接更换镜像。请用全新独立项目及端口试用，保留原卷。已有数据的结构变更需要单独审查和授权。

若原项目仍在运行，可在单独的本机签出目录按模板填写根目录 `.env`，选择两个空闲的宿主机端口，并在其中设置独立的 `COMPOSE_PROJECT_NAME`，例如 `framefetch-pairing`。启用前运行 `docker compose config --quiet`，用 `docker compose ps -a` 检查项目确实独立。不要复用原项目名、外部数据库或外部消息主题。在同一目录执行下方签发和撤销命令。

## 浏览器配对

在 YouTube、抖音或 X 的单作品页点扩展即可查看本地指引。此操作无需配对，不向本机或平台查询，也不会读取登录信息。帮助入口须本人点击。切换作品后需重新打开扩展核对编号。遇到平台验证、访问被拒或缺少应用保存许可时，原任务保留失败记录。本人已合法取得的 MP4 可单独[导入](#本人单文件导入)。

本机试点只允许本人保存 Framatube 的公开许可作品。默认 `PAIRING_ENABLED=0`，粘贴链接不依赖扩展。Chrome 配对不会取得任何平台账号权限。参见[设计与替代方案](../workspace/content/docs/04-平台身份/design/01-Chrome身份与配对设计.md)。

1. 在结构已核对的开发环境里，把根目录 `.env` 的 `PAIRING_ENABLED` 设为 `1`。按上方流程构建并启动完整 Compose 项目，API 和 Worker 必须使用相同开关和主机端口。只支持单个 API 进程。禁止配置公网入口、代理或跨设备转发。
2. 在普通 Chrome 的 `chrome://extensions` 中启用开发者模式，选择「加载已解压的扩展程序」，指向仓库根目录的 [extension](../extension)。无需构建。只从自己信任的源码加载，核对扩展标识 `dmedgnnffgkbljdjmhaiacdihglgcghb`。清单中的公钥固定开发标识，不能用于验证源码签名。
3. 打开一部 Framatube 作品，点击帧取图标，按需允许访问 `127.0.0.1`。授权关闭弹窗时再点一次图标。拒绝访问不会提交配对码。使用下方本机管理命令生成配对码，粘贴进扩展，核对端口与当前实例一致后连接。不要将终端输出发到聊天、工单或日志。

```sh
docker compose exec api python -m app.pairing issue
```

4. 在作品页点击「准备保存当前作品」。核对当前编号、用途和期限后选择「确认保存这部作品」或「取消」。确认前不会创建下载。重新打开弹窗会复核连接并丢弃未提交的请求。请求中断时先看「最近一次任务」，不要直接再次提交。可保留任务编号，刷新结果后点击「领取 MP4」。文件走原下载接口。
5. 点击「断开连接」撤销当前连接。浏览器退出、扩展停用或重载会清除本机的会话材料，服务端仍可能在截止前继续已确认的操作。断网时本地断开不能保证服务端收到撤销。需要立即停用、关闭开关或无法找回浏览器时，先在本机执行以下命令撤销**所有**连接和未兑换配对码。关闭开关后重新创建 API 和 Worker。

```sh
docker compose exec api python -m app.pairing revoke
```

邀请两分钟有效，五次错误兑换后作废。连接十五分钟，确认一分钟，均不续期。只使用回环上的固定 POST 入口，拒绝未知字段、转发目标、重定向和超过 1 KiB 的请求。只有本机管理命令能签发配对码。不得将 `/api/pairing` 转发到工作台或添加到公开客户端。扩展仅保存会话内连接材料，不读取登录凭据。

下载与 Outbox 在同一事务内创建，重放确认只能取原回执。Worker 在认领、选流、入库前复核连接，文件通过检查后再次核实平台许可和规格。撤销不能中断已经发出的网络请求。撤销先提交时不会登记文件，尚未关联成功任务的私有对象不能领取。成品先登记后断开仍可通过原任务编号领取。

## 本人单文件导入

1. 默认关闭。在全新或已核对结构的环境，将根目录 `.env` 的 `FRAMEFETCH_IMPORT_KEY` 设置为独立随机值，可在本机用 `openssl rand -hex 32` 生成。按[工作台配置](../frontend/README.md#本人单文件导入)设置同一服务密钥和不同的登录口令。密钥至少 32 个可打印 ASCII 字符，不含空格。密钥摘要标识本实例的唯一主体。请妥善保管，直接换值会使原素材和用量对新主体不可见。
2. 从根目录按启动流程运行。仅 API 和工作台服务端需要导入密钥。浏览器使用工作台登录会话，私有 `/api/imports` 不进入公开 OpenAPI 或扩展。停用时清空两端的导入密钥并重启相应服务，保留旧密钥备份。停用不会删除文件。
3. 默认单文件上限 `MAX_BYTES` 为 512 MiB，个人额度 `IMPORT_QUOTA_BYTES` 为 2 GiB。单片 4 MiB，最多 2048 片。处理中和就绪文件都占额度，需另留分片、组装和回读空间。24 小时内可重新确认原文件续传。
4. 校验只说明本人文件的实际规格，允许无音轨并明确标注。原链接仍要求独立原长和音画双轨。取消或删除先阻止新的领取，再由 Worker 定向清理，存储暂不可用时保留清理标记并延后重试。完整规则见[导入设计](../workspace/content/docs/06-素材导入/design/01-视频与文档导入设计.md)。

## 使用

以下命令使用模板默认端口。访问 [本机接口文档](http://127.0.0.1:18111/docs)。下例使用 Internet Archive 的公开预告片，会创建真实任务、占用带宽并保留文件。

```sh
api=http://127.0.0.1:18111/api/downloads
curl --json '{"url":"https://archive.org/details/big-buck-bunny-trailer"}' "$api"
id='替换为响应中的任务标识'
curl --fail "$api/$id"
# completed 后领取
curl --fail "$api/$id/file" -o "$id.mp4"
shasum -a 256 "$id.mp4"
ffmpeg -v error -xerror -i "$id.mp4" -f null -
```

只有任务模块写入 queued、running、completed、failed。任务与待发事件同时提交，relay 确认 Kafka 发送结果。worker 认领后确认消费位点，过期时任务模块更换事件标识。下载、验片、上传是执行步骤。完成前领取返回 409，已完成但对象暂不可读时返回 503。

## 接入平台

`app/media/contracts.py` 定义唯一的解析操作 `resolve(url) -> MediaInfo`。没有站点差异时直接使用通用提取。遇到特有的作品定位、权限证据或失败提示时，按下列顺序扩展。

1. 在 `app/media/adapters/` 新增站点模块。复用通用提取或元数据处理，给出稳定的作品与分集标识、独立原长和出处、公开证据以及候选规格。只允许返回脱敏的失败原因。
2. 在 `adapters/__init__.py` 的 `registry()` 显式登记平台及主机别名。按完整主机名匹配，不能按子串猜测。入口与提取结果归属冲突时拒绝，专用规则失败后不再尝试通用路径。媒体分发地址不参与站点路由。
3. 在 `tests/` 覆盖原页、别名、错作品、不可交付、字段缺失和选择摘要。参考 `tests/test_adapters.py` 的测试站点。运行自动化测试后，按实际文件核对领取结果和其他站点回归。

平台模块不导入任务、存储、消息或 API 代码。共享选流只消费候选字段。临时地址与请求上下文只供本次传输，不能进入返回给任务服务的结果、日志或消息。

## 适配边界

- 接口仍只接收一条 URL。Web 在本地从分享文案提取链接。服务端先校验地址，再按已登记站点保留作品定位信息。多目标、凭据、嵌套地址或有歧义的定位参数会被拒绝。
- YouTube 的 watch、移动页、短地址和 Shorts 只保留唯一视频编号。多音轨优先选择有明确来源的原声。原声身份或语言冲突时停止。适配器保留上游对明显短于原片的音画轨的降权提示。默认镜像缺少本地执行组件时返回 `runtime_unavailable`。仅安装组件不能解决平台交互要求。
- 哔哩哔哩另取公开目录中的作品、分 P 标识、权限和独立时长。其他站点依赖提取器的公开标记与独立元数据，Internet Archive 沿用匿名公开目录规则。
- 抖音移动作品页按数字编号归一。短链和数字分享页只跟随有限次站内 HTTPS 跳转，最终作品与详情编号须一致。只处理公开且允许下载的 `download_addr`，仅有播放地址时停止。同一下载项的标识、字节数和音画规格能核实时，明确过期的首选地址可替换为该项下仍有效的另一地址。普通 403 不会触发换址。原长取自视频详情，不能用音乐时长补齐。详情 403 返回 `network_blocked`，单独的通用会话提示返回 `resolve_failed`。明确要求验证或登录时停止。
- 选流先限定已绑定规格和总字节预算，优先选择没有受损提示的组合，再比较清晰度和帧率。同规格优先已有音画的 MP4。也接受可直接下载的独立 MP4 视频与 AAC 音轨，以 FFmpeg 无损封装。只处理 HTTP(S) 完整资源，不处理分片清单、登录或平台挑战。
- 任务在传输前绑定选择摘要。明确过期时先检查本次解析内的等价文件，找不到时最多刷新一次。普通 403 不触发刷新。可恢复错误仍走原 Outbox，认领时由任务模块返回已绑定的摘要，选流先匹配原作品和音画规格，再排序。新出现的高清选项不会替换原选择。有效限流等待不超过剩余预算才重试。
- 查询结果中的 delivery 表示 single 或 merged，fps 是实测平均帧率。failures 只含执行阶段和失败码。challenge 表示平台要求额外交互，content_protected 表示不可交付，context_changed 表示来源或规格改变。不能仅凭错误码推定平台已支持。
- downloads 保留可空的 selection 与 failures，兼容已有成功任务。临时下载地址和请求头只在本次处理进程的内存与管道内传递。不要将原始任务链接作为日志或验收报告内容。

### 社交链接的适配范围

- X 与 Twitter 只在本地识别单帖和 `/video/N` 位置，去除账号名和分享参数。当前缺少可核实的应用下载许可，任务返回 `visibility_unverified`，不自动访问站点或展开 t.co。若[官方菜单](https://help.x.com/en/using-x/x-videos)允许保存，请在平台内自行保存。本人发布的媒体也可查阅[官方归档](https://help.x.com/en/managing-your-account/how-to-download-your-x-archive)。不要提交完整账号归档。
- 哔哩哔哩支持 `player.bilibili.com/player.html` 中的 bvid 或 aid，核对 cid 与分 P。重复、冲突或与目录不符的标识不会交付。
- PeerTube 首轮限 framatube.org 本地发布的公开许可作品。接受 `/w/短标识` 和 `/videos/watch/作品编号`。使用作品详情明确提供的完整 MP4 下载项，不解析分片。
- 提交已知访问令牌、签名或 X 媒体直链会在入库前返回 422。该检查不能识别所有站点的私密参数，仍应只提交公开作品页。临时媒体下载地址不受提交规则影响。

## 验证与限制

测试结果只输出到终端或仓库外的临时目录。仓库保留测试用例，不提交运行报告和工具缓存。

在隔离的开发环境启动后执行。需要 FFmpeg 和 FFprobe。数据库测试使用外层回滚事务。测试库端口可通过 POSTGRES_PORT 指定，真实领取脚本通过 API_PORT 选择本机接口。

```sh
(cd backend && uv run --frozen ruff check && uv run --frozen ruff format --check && uv run --frozen pyright && uv run --frozen pytest -q)
node --test extension/tests/extension.test.mjs
```

### 平台直接下载对照

在 `backend` 目录执行以下禁网对照。需要 FFmpeg 的 libx264、AAC 编码和 FFprobe，不依赖平台账号、数据库或真实作品。用例在临时目录生成四秒计数短片，给锁定的 yt-dlp 和帧取提供同一批本地响应，禁止 Python 进程连接外站。

```sh
uv run --frozen pytest -q tests/test_direct_download.py tests/test_access.py tests/test_access_x.py
```

- YouTube 在上游合并音画规格前检查各播放器响应，排除失败响应中的残片。明确验证或保护要求会终止尝试。升级 yt-dlp 时须复核 `_initial_extract` 返回结构及混合响应测试。测试替代本地运行组件探测，实际镜像需按上面的可选执行环境独立核对。
- 抖音从详情 HTTP 响应开始，区分详情拒绝与文件拒绝。仅忽略同一下载项内的空地址，不借用播放地址。
- X 测试单独提供应用范围、原帖顺序、逐项许可、费用预算和自制文件。正式路由仍在本机停止。清单仅供原生下载器对照，不开启生产分片取件。数据库套件另测查询超时落库后的事件重放，不覆盖落库前进程崩溃或线上撤回。

### 已受理任务验收

对已受理的任务执行下列验收。第二个参数为独立原长（秒），此处仅适用于上方预告片。脚本重新领取文件，核对字节数、SHA-256、音画轨、时长、分辨率，并执行全片解码与首中尾定位。它无法代替真实设备播放或人工核对作品内容。

```sh
(cd backend && uv run --frozen python tests/acceptance.py "$id" 32.54)
```

- 单个任务的输入字节上限由所有音画轨共享。独立音画合并时需要额外的临时磁盘空间，建议按输入总量的两倍以上预留。来源访问权由自用者核实。
- 本地默认 MAX_BYTES=536870912、TIMEOUT_SECONDS=600、MAX_RETRIES=2。媒体子进程超时后预留 120 秒租期供对象操作。到期后旧结果不能登记，孤立对象暂需人工核对。可在 .env 设置后重新运行 docker compose up -d。
- 默认检查 Python 网络连接的目标地址。仅当可信代理使用 198.18.0.0/15 合成地址时，才在本机 .env 设置 ALLOW_FAKE_DNS=1。该模式依赖代理的出口限制。应用检查不能替代网络隔离。
- 通过 docker compose logs relay worker 排查消息与执行进程。单节点环境无高可用承诺。
