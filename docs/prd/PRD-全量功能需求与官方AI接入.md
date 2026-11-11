# 全量功能需求与官方 AI 接入

## 1. 文档定位与产品边界

本文档统一梳理 Framefetch（帧取）工作区全部三个仓库（`framefetch-server`、`framefetch-app`、`framefetch-electron`）与 Chrome 身份扩展的完整功能需求基线，并明确 **取消宿主机本地 AI CLI 常驻进程、全面收口为服务端容器化官方 AI 接口直连** 的目标产品规格。

- **唯一规格分工**：本需求文档聚焦产品范围、用户任务、能力规则、官方 AI 接入标准与验收口径；技术拓扑与边界划分见 [系统服务拆解](../design/18-系统服务拆解.md)，各专题底层规格通过链接指向对应专题文档，不跨文档重复抄写。
- **产品定位**：单人或受控小圈子自托管工具，不建设面向公网匿名访客的通用解析站、多租户 SaaS 商业计费系统或平台账号池。完整边界与禁止事项见 [产品定位与边界](../design/01-产品定位与边界.md)。
- **五项独立状态原则**：`任务状态`、`平台与内容准入`、`制品存在性`、`AI 分析结果`、`账号登录态` 五者彼此独立；任意一项状态不得反向伪造另一项结论。
- **能力状态标记规则**：本文使用 `已实现` 标示代码库当前可运行能力，使用 `待实施` 标示已确认但尚未完成编码与验收的目标能力。

| 需求域 | 当前基线状态 | 核心专题关联 |
| --- | --- | --- |
| 账号会话、准入与配额 | 已实现 | [身份与会话](../design/04-身份与会话.md)、[准入配额与容量](../design/05-准入配额与容量.md) |
| 多平台媒体解析与平台身份 | 已实现（海外平台下载受独立海外出口与真实登录态约束） | [解析意图](../design/06-解析意图.md)、[解析引擎](../design/14-解析引擎.md)、[平台身份](../design/15-平台身份.md)、[云端插件协作](PRD-云端插件协作.md) |
| 视频下载校验与自动去水印 | 已实现 | [平台与 Provider](../design/07-平台与Provider.md)、[视频去水印调研与需求](PRD-视频去水印.md)、[视频去水印设计](../design/16-视频去水印.md) |
| 本地媒体与剧本文档导入 | 已实现 | [内容导入](../design/08-内容导入.md) |
| AI Skill 分析与报告导出 | 已实现（官方三渠道直连、全 8 Skill 进程内工具环与 `analysis-worker` 容器化已实现；真实官方 API Key 上游实测待环境凭证就绪后验收） | [AI 分析](../design/09-AI分析.md)、[报告导出](../design/10-报告导出.md)、[影视 Skill 接入](PRD-影视Skill接入.md)、[内置 Skill 能力整合](PRD-内置Skill能力整合.md) |
| Web / 桌面 / 移动三端协同 | 已实现 | [Web 体验](../design/11-Web体验.md)、[接口契约](../design/03-接口契约.md) |

## 2. 参与人与端侧载体

### 2.1 用户角色

| 角色 | 职责与权限范围 | 关键限制 |
| --- | --- | --- |
| 注册用户 | 通过三步邮箱验证码注册登录；提交链接解析、发现公众号视频、导入本地 MP4 与剧本文档、发起下载与 AI 分析、回看/导出个人报告、管理个人资产与删除自有资源 | 严禁越权访问他人任务与制品；他人资源返回不存在；平台账号材料不突破付费或 DRM 限制 |
| 管理员 | 由部署者本机终端交互初始化首位管理员（无公网默认密码或初始化端点）；管理平台目录显示、AI Provider 档案配置、用户/下载/分析统计、过期文件批量清理与系统操作日志审计 | 不查看用户原始输入密文或平台 Cookie 明文；仅删除无活动锁保护的过期资源 |
| 部署者 / 运维者 | 维护自托管环境（PostgreSQL、Redis、RabbitMQ、MinIO、Temporal、Squid 海外出口）、配置 TLS 与公网域名、安装本机或云端 Chrome 身份扩展、按需启用 GPU 去水印 Worker | 业务运行时不得把密钥、平台 Cookie 或用户输入写入应用日志、环境变量模板或镜像 |

### 2.2 端侧载体分工

| 载体 | 定位与职责 | 明确禁止边界 |
| --- | --- | --- |
| Web（`framefetch-server/frontend`） | 主交互界面：公开说明页、完整工作台（解析、下载、去水印、文档导入、AI 分析阅读器、处理记录）与全部 `/admin/*` 管理后台 | 不直接读写 MinIO 私有凭据；不持久化未加密业务敏感状态到 URL；大文件保存交由浏览器下载管理器 |
| Electron 桌面端（`framefetch-electron`） | 基于 `framefetch-server/frontend` 同步闭包的 macOS / Windows 原生桌面壳，提供应用窗口与本地协议适配 | 不维护第二套业务 UI 或接口适配代码；`/api/`、WebSocket、`/storage-upload` 统一指向服务端 |
| 移动 App（`framefetch-app`） | Flutter iOS/Android 客户端：账号登录、分享文本提取与解析、下载与本地播放/保存、本地文件/文档上传、AI 分析与原生报告阅读、基础管理视图 | 严格基于服务端白名单冻结 OpenAPI 子集生成客户端；不在手机端运行 yt-dlp、FFmpeg、水印修补模型或 AI 模型推理；不使用 WebView 渲染报告 |
| Chrome 身份扩展 + `cookie-source` | 从部署者正常登录的普通 Chrome 按任务提取目标域 Cookie、执行视频号元宝解析及云端 WSS 安全回传 | 不建设泛用浏览历史抓取或通用网络流量代理；本地与云端均不将配对密钥写入扩展外任意前端代码 |

## 3. 全量功能需求基线

### 3.1 账号认证、会话隔离与准入配额

| 编号 | 需求项 | 规格与产品规则 | 状态 |
| --- | --- | --- | --- |
| FR-AUTH-01 | 账号注册与管理员初始化 | 注册执行邮箱验证码校验与账户创建；未启用 SMTP 时通过本机终端交互单事务初始化首位管理员 | 已实现 |
| FR-AUTH-02 | 双平面会话鉴权 | Web 与桌面使用 PostgreSQL 不透明会话 + 同源 HttpOnly Cookie，写请求严格校验 Origin/Referer；App 使用短期内存 Access Token + 可轮换可撤销 Refresh Credential（存系统安全存储），支持历史/实时连接断网原地恢复 | 已实现 |
| FR-AUTH-03 | 平台身份隔离 | 帧取登录态与第三方平台 Cookie 完全隔离；平台账号失效仅影响对应平台解析任务，绝不触发应用登出 | 已实现 |
| FR-QUOTA-01 | 限流与持久配额门禁 | 接入 Redis 限流（基于可信代理 CIDR 提取客户端 IP）与 PostgreSQL 持久配额，单 owner 上限默认：并发活动任务 `5` 个、24 小时任务 `50` 次、24 小时下载字节 `100 GiB`、保留存储总量 `100 GiB`、24 小时 AI 分析尝试 `60` 次；超限精确拒绝，不泄露或错扣配额 | 已实现 |

### 3.2 多平台媒体解析、平台目录与身份协作

| 编号 | 需求项 | 规格与产品规则 | 状态 |
| --- | --- | --- | --- |
| FR-PARSE-01 | 持久解析意图与防迟到 | `download_intent` 为唯一接单入口，从分享文本提取唯一 HTTP(S) URL 并加密保存；按 `(owner, idempotency_key)` 幂等；每代 generation 固定 `120` 秒截止且重启不重置；状态机 `queued → resolving → ready → handed_off`（取消/超时先入 `cancelling` 确认清理后再落终态） | 已实现 |
| FR-PARSE-02 | 多阶梯解析引擎与出口分流 | 基于 L1（公开页/API/yt-dlp）、L2（带身份/专用解析）、L3（受限无头浏览器与回退解析）逐级解析；按平台分流至国内/海外受控 Squid 出口并执行严格 SSRF 校验 | 已实现 |
| FR-PARSE-03 | 权益识别与 Fail-Closed | 在归一化之前识别并阻断充电专属（`content_supporter_only`）、试看（`content_preview_only`）、付费（`content_paid_only` / `content_export_required`）、元数据异常、DRM/加密内容、未支持的 carousel 多视频及非白名单 PeerTube 实例，引导用户改用自有授权源文件导入 | 已实现 |
| FR-PARSE-04 | 公众号视频候选发现 | 针对包含原生视频或已有平台外链的微信公众号文章，先返回显式候选列表由用户点选，再发起标准解析意图（见 [公众号视频下载](PRD-公众号视频下载.md)） | 已实现 |
| FR-IDENT-01 | 本地与云端 Chrome 身份协作 | 扩展通过本地回环（`127.0.0.1:19101`）或云端公网 WSS（`wss://<origin>/identity/extension`）执行双向 HMAC 配对，按单任务即时取得受控平台 Cookie、支持微信视频号元宝解析与 X L3 浏览器回退（见 [平台身份](../design/15-平台身份.md)、[云端插件连接](../design/17-云端插件连接.md)） | 已实现 |
| FR-PROV-01 | 平台目录可见性治理 | 区分代码内声明的 Provider Registry 与数据库可配置展示态的 `provider_catalog_entries`；管理员可在 `/admin/providers` 调整显示名称、排序与启用状态，`/api/providers` 仅反映声明能力与配置态 | 已实现 |

### 3.3 视频下载校验、无水印优选与自动去水印

| 编号 | 需求项 | 规格与产品规则 | 状态 |
| --- | --- | --- | --- |
| FR-DL-01 | 格式优选与单次交接 | 按「有音轨优先 → 分辨率 → 容器 → 编码 → 帧率 → 明确无水印」稳定排序推荐格式；仅 `access_decision=downloadable` 允许经 `POST /api/downloads` 单次交接下载；原片进入 `ffprobe` 完整校验（`personal_full` 时长容差 `max(3 秒, 2%)`）后写入 MinIO，支持 Range 播放与标准文件下载 | 已实现 |
| FR-WM-01 | 首页上传去水印与自动去水印 | URL 下载原片发布后同事务原子排入 `video.watermark` 自动检测去水印；首页提供「视频去水印」专用上传 Tab（`remove_watermark=true`）；采用 RapidOCR（PP-OCRv4）四角检测 + VSR STTN 局部修补（限制 `180` 秒、`1920x1080` 像素总量、`6000` 帧、`2 GiB`、8-bit SDR yuv420p），原片与处理版独立保存且均支持失败无参数重试；AI 分析始终读取原片（见 [视频去水印设计](../design/16-视频去水印.md)） | 已实现 |

### 3.4 本地视频与文档内容导入及生命周期管理

| 编号 | 需求项 | 规格与产品规则 | 状态 |
| --- | --- | --- | --- |
| FR-IMPORT-01 | 本地视频分片直传导入 | 通过 `browser_import` 创建上传会话，校验分片数量、顺序、ETag 与精确字节长度；Web 经同源 `/storage-upload` 转发、App 直传 MinIO quarantine；Import Worker 复验容器与音视频编码后晋升为标准视频 Artifact（默认上限 `2 GiB`），复用全部下载与 AI 分析能力 | 已实现 |
| FR-DOC-01 | 剧本文档与文章材料导入 | 独立 `documents` 聚合支持 `DOCX`、`PDF`、`TXT`、`MD`、`Fountain` 导入（默认上限 `50 MB`），抽取并保存原始件及规范化结构（场景、人物、对白与质量提示）；普通文章材料可直连文档格式化/成稿分析而无需伪造剧本结构 | 已实现 |
| FR-LIFE-01 | 个人记录联合查询与受保护删除 | `GET /api/download-intents/history/records` 跨意图、视频分析、文档解析与文档分析联合倒序分页（过滤先于 LIMIT）；用户删除受活动分析锁（`analysis_artifact_locks` / `analysis_document_locks`）冲突保护；管理员在 `/admin/files` 按天清理（1–3650 天）仅清除无锁过期物理对象与记录 | 已实现 |

### 3.5 AI Skill 分析与多形态报告交付

| 编号 | 需求项 | 规格与产品规则 | 状态 |
| --- | --- | --- | --- |
| FR-AI-01 | 全量 Skill 与输入适配矩阵 | 内置 8 个 Skill 分属视频、剧本与通用文档排版链路，全部通过进程内受控工具环执行，支持 `zh-CN` / `en-US` 双语与用户微调附加提示词（见下表） | 已实现 |
| FR-AI-02 | 多形态报告渲染与交付 | 输出契约分为 `structured-report`、`video-article`（含 Baoyu 视觉图文 HTML 沙箱呈现）、`screenplay-analysis`；持久化生成 `report.md`、`report.docx`（16 MiB 体积预算内可嵌帧）、`report.html` 与分镜 `report.zip`；支持从已发布版本回看原始创作来源（`/content/analyses/{id}/source|versions`）；App 使用全原生阅读器渲染，不嵌入 WebView | 已实现 |
| FR-AI-03 | 任务重放、并发锁定与计费保护 | 分析经 Temporal `ff-skill` 编排；步骤日志 `analysis_step_results` 持久化已完成模型调用输出，替补重试或中断恢复时避免重复扣费重发已完成步骤；通过资源锁防止来源视频或文档被并发删除 | 已实现 |

| Skill 标识 | 输入类型 | 资源包来源 | 结果契约 | 当前直接 API 支持状态 |
| --- | --- | --- | --- | --- |
| `video-review` | 视频 | 内置模块（内联提示词） | `structured-report` | 已实现（官方直连 + 进程内工具环） |
| `video-breakdown` | 视频 | 内置模块（内联提示词） | `structured-report` | 已实现（官方直连 + 进程内工具环） |
| `video-shots` | 视频 | `framefetch-server-upstream` | `structured-report` + 分镜 ZIP | 已实现（官方直连 + `read_skill_resource` / 按需抽帧） |
| `video-to-article` | 视频 | `framefetch-server-upstream` | `video-article` + Baoyu HTML | 已实现（官方直连 + `read_skill_resource` / 按需抽帧） |
| `screenplay-analysis` | 剧本文档 | `framefetch-server-upstream` | `screenplay-analysis` | 已实现（官方直连 + 进程内工具环） |
| `article-format` | 视频 / 剧本文档 | 内置模块（内联提示词） | `structured-report` | 已实现 |
| `wechat-format` | 视频 / 剧本文档 | 内置模块（内联提示词） | `structured-report` | 已实现 |
| `xhs-format` | 视频 / 剧本文档 | 内置模块（内联提示词） | `structured-report` | 已实现 |

### 3.6 三端交互体验与后台运营治理

| 编号 | 需求项 | 规格与产品规则 | 状态 |
| --- | --- | --- | --- |
| FR-UI-01 | 多端一致体验与国际化 | Web 支持 `zh-CN` / `en-US`（`framefetch-locale` Cookie）、明暗主题与 `390px` 移动端适配；16:9 封面与统计图表懒加载且不发生布局偏移；WebSocket `task_socket` 断线重连后以 HTTP 快照收敛；Web/Electron/App 共用同一核心数据状态语义 | 已实现 |
| FR-SEO-01 | 公开页与可控索引 | 默认 `SITE_INDEXABLE=false`（`noindex`）；开启时公开 `/llms.txt`、`robots.txt`、`sitemap.xml` 与匿名可读首页/指南/关于/自托管说明页 | 已实现 |
| FR-ADMIN-01 | 管理后台与审计日志 | 管理员可管理用户状态、平台目录与运行时自检、AI 服务档案、下载与分析看板、孤立/过期文件清理以及全局写操作与任务状态变更日志（`operation_logs`）；所有管理查询严格分页、限流且不回显密钥与输入明文 | 已实现 |

## 4. AI 服务与官方直连专项需求

### 4.1 架构收口原则：纯容器化服务与官方 API 直连

Framefetch 的 AI 分析链路采用服务端容器化直连架构，不再运行宿主机 `analysis-agent` 常驻 CLI 进程或使用中转聚合网关：

1. **无宿主机本地 AI 常驻服务**：不保留 `analysis-agent` 宿主机 CLI 安装/守护命令、`codex` / `claude` 外部 CLI 二进制依赖、`HOST_LOGIN` 宿主登录态与 `openrouter` 聚合路由，亦不引入 `langchain-deepseek` / `langchain-core` 框架依赖。
2. **容器化服务端执行**：AI 分析执行 Worker（`analysis-worker`）作为 `docker-compose.yml` 与 `docker-compose-prod.yml` 标准服务运行，与 `api` / `worker` 共享镜像基础与环境变量体系，仅在内部持有执行所需凭据。
3. **保留必要宿主机边车的精确边界**：仅依赖真实桌面浏览器/OS 密钥链的 `cookie-source`（Chrome 身份扩展边车）与可选依赖宿主机硬件加速的 `watermark` GPU Worker 保持宿主机运行形态，AI 分析完全隔离在服务端容器内。

### 4.2 官方三渠道与端点规范

管理后台（`/admin/ai-providers`）与后端 `ai_provider_profiles` 严格收口为仅支持 **三个官方模型渠道**，全部基于官方标准化 HTTP/OpenAI 兼容协议接入，严禁保留未授权的第三方中转协议分支：

| 渠道标识（`engine`） | 官方预设与端点规范 | 认证与计费隔离规则 | 结构化输出策略 |
| --- | --- | --- | --- |
| `volcengine`（火山引擎方舟 Ark） | 提供 3 类官方预设端点：<br>1. 按量付费（Ark V3）：`https://ark.cn-beijing.volces.com/api/v3`<br>2. Coding Plan：`https://ark.cn-beijing.volces.com/api/coding/v3`<br>3. Agent Plan：`https://ark.cn-beijing.volces.com/api/plan/v3` | 仅支持 `api_key`；按量 Key 与 Coding/Agent Plan 套餐 Key 及端点**严格成对隔离**，后台表单显式提示不得混用端点与 Key；允许管理员直接输入官方 Model ID 或方舟接入点 ID（`ep-...`） | 优先 `response_format={"type": "json_schema", "strict": true}`；遇到套餐端点不支持 `/models`（如 404）时不得阻断保存与推理 |
| `deepseek`（DeepSeek 官方） | 官方基础端点：`https://api.deepseek.com`（兼容标准规范化，禁止将 `/api/.../v3` 类版本号误拼 `/v1`） | 仅支持 `api_key`；精确区分纯文本模型（如 `deepseek-chat`、`deepseek-reasoner`）与官方视觉多模态模型能力边界 | 使用官方支持的 `response_format={"type": "json_object"}`，并在指令头部注入 `"json"` 关键字、Schema 定义及严格 Pydantic 二次校验与有界修复重试 |
| `openai`（OpenAI 官方） | 官方基础端点：`https://api.openai.com/v1` | 仅支持 `api_key`；支持 `GET /models` 与视觉多模态模型 | 使用原生 `response_format={"type": "json_schema", "strict": true}` |

### 4.3 全量 Skill 工具化与按需视频观察

为彻底打通全部 8 个 Skill（尤其 `video-shots`、`video-to-article` 与 `screenplay-analysis`）并替代过去依赖 Codex/Claude CLI 自行执行 bash/读文件的能力，官方 API 分析引擎必须具备**受控进程内工具调用环（Bounded Tool Loop）**：

- **Skill 上游资源按需读取（`read_skill_resource`）**：替代此前 Direct API 直接抛错拒绝上游资源的限制，向模型暴露只读资源访问工具，沿用 [AI 分析](../design/09-AI分析.md) 既定安全预算：仅允许读取白名单冻结上游包内文件，禁止路径逃逸与符号链接，单次读取上限 `256 KiB`、单次运行最多 `32` 次读取、工具调用总输出预算 `1 MiB`。
- **视频元数据探测与按需抽帧（`probe_video` / `inspect_video_overview` / `inspect_video_frame`）**：不再一刀切在分析前盲目注入固定网格帧，改为由模型根据时长、镜头结构与剧本需求主动探测分辨率/FPS/章节并抽取特定时间窗口关键帧（受限于配置项 `max_frames`、`max_image_bytes` 与总预算，且自动拦截连续完全相同参数死循环调用）。
- **步骤约束与防失控机制**：工具调用环严格设置最大轮次上限（`max_steps`）、总耗时截止（受 Temporal 心跳与任务超时控制）与输出字节上限；若达到上限仍未形成最终合法 JSON，明确标记可观测失败原因，不无限重试消耗额度。

### 4.4 极简选服、能力门禁与测试连接

| 编号 | 需求项 | 规格与验收行为 |
| --- | --- | --- |
| FR-AI-CFG-01 | 内置三服务与零冗余必填 | 固定内置 `volcengine` / `deepseek` / `openai` 三大官方服务，由 `GET /api/admin/ai-providers` 直接下发默认预设端点、默认模型、建议模型与能力元数据；管理员仅需选定服务并输入 `API Key`（按需切换方舟预设/模型）即可保存并默认直接启用，取消手动 `key`、显示名、认证方式与原始 Base URL 输入 |
| FR-AI-CFG-02 | 模态门禁与 Fail-Fast | 发起视频视觉类 Skill（需要画面帧输入）前校验当前活动配置与目标模型是否具备视觉能力；若管理员激活了纯文本模型（如 `deepseek-chat`、`deepseek-reasoner`），在发起分析或测试阶段即显式返回能力不匹配（现有枚举 `analysis_cli_unsupported` 或等价能力不匹配错误码，且标记 `no_model_execution=true`），不在耗尽无效请求后才报错 |
| FR-AI-CFG-03 | 官方一级测试连接 | `/admin/ai-providers` 提供测试连接能力：在保存前或已保存配置上发起轻量鉴权与最小能力探测，清晰区分「Endpoint 与 Key 鉴权失败（401/403）」、「端点不支持 `/models`（如 Coding/Agent Plan）但推理端点可达」、「视觉能力可用性」与「网络超时」 |
| FR-AI-CFG-04 | 单激活明确失败语义 | 系统仅允许激活一个官方 AI 服务，不设主备兜底链；当启用渠道发生 `429` 限流、`401/403` 鉴权失效或 `5xx` 故障时明确向调用方报错并记录实际执行的 `provider`、`model` 与 `binding_sha256`，不在后台静默切往其他服务消费配额 |
| FR-AI-MIG-01 | 历史档案安全清理 | 取消 `local-codex` 保留占位与旧有 `codex`/`claude`/`openrouter` 引擎选项；发布/迁移期间仅保留规范键为 `volcengine`/`deepseek`/`openai` 且 `auth_mode='api_key'` 的服务记录，不保留两阶段假兼容分支 |

## 5. 非功能性需求

### 5.1 安全性与凭据隔离

- 所有官方 AI 渠道 API Key 均在入库前通过 `URL_ENCRYPTION_KEY` 派生的 Fernet 密文绑定 `provider_key` 作为 AAD 加密存储；公开或管理端 API 仅返回 `credential_configured` 布尔值与脱敏指纹，严禁在任何 HTTP 响应、SSE/WebSocket 推送或异常堆栈中回显 Key 明文。
- `api` 服务（控制面查询/建档与“测试连接”管理动作外）、`worker`（下载/导入/报告）、`session-runner` 绝不在常驻推理路径外持有或使用未隔离的平台 Cookie 或无界 Shell 执行权限。
- 分析工具环运行于受限私有临时工作区，严格禁止模型调用或资源读取工具访问宿主文件系统、容器环境变量或外部任意 URL。

### 5.2 可靠性、幂等性与可观测性

- Temporal `ff-skill` 工作流保持 Activity 租约、周期心跳与数据库标记取消监听；每一步成功的模型或工具阶段持久化于 `analysis_step_results`，Worker 替换重连时不重发已计费模型请求。
- 操作日志与指标严禁打印 API Key、完整 Prompt、用户输入 URL 或原始分析正文；管理端可观察当前分析 Worker 容器在线状态、各官方渠道调用成功率、耗时分布与标准错误码分布。

### 5.3 跨仓库契约与发布顺序

跨端协同改造严格遵循工作区规范顺序执行：

1. `framefetch-server` 后端调整 Pydantic 契约、枚举、加密档案校验、工具化执行器与 Compose 容器拓扑，生成更新后的 `/openapi.json`。
2. `framefetch-server/frontend` 通过 `@umijs/openapi` 重新生成 `frontend/src/api/`（禁止手改），更新 `/admin/ai-providers` 表单与分析错误提示文案并验证构建、Biome、TypeScript 与 Vitest（运行 `pnpm openapi:check` 校验契约无漂移）。
3. `framefetch-electron` 执行 `pnpm frontend:sync` 同步桌面渲染端并验收安装包/开发运行。
4. `framefetch-app` 核对白名单冻结 OpenAPI 差异；仅当冻结子集涉及的字段/枚举变化时按规则更新契约快照并验证移动端分析任务全链路（App 不承载管理端 AI 档案表单）。

## 6. 产品验收标准

| 编号 | 验收场景 | 验收通过条件 |
| --- | --- | --- |
| AC-01 | 纯容器启动无宿主机 CLI 依赖 | 宿主机不运行任何 `analysis-agent` 进程、不安装 `codex`/`claude` CLI，执行 Compose 启动后后台工作区确认 AI Worker 心跳健康在线 |
| AC-02 | 极简一键选服与方舟三模式接入 | 管理员在 `/admin/ai-providers` 直接从内置三大官方服务中选中「火山引擎方舟（按量 V3 / Coding Plan / Agent Plan）」「DeepSeek」或「OpenAI」，仅填入 `API Key`（按需调整默认模型或 `ep-...`）即可测试连接并一键保存启用；响应不回显 Key 明文，界面无 `key`、显示名、认证方式或原始 URL 冗余输入 |
| AC-03 | DeepSeek 与 OpenAI 官方接入 | 分别配置 DeepSeek（`json_object` + Schema 引导）与 OpenAI（`json_schema strict`）官方档案并激活；纯文本模型运行视频视觉 Skill 前被清晰拦截并给出明确配置提示 |
| AC-04 | 全部 8 个 Skill 端到端跑通 | 使用官方 API 渠道（支持视觉与工具调用的模型）分别实际跑通 `video-review`、`video-breakdown`、`video-shots`、`video-to-article`、`screenplay-analysis`、`article-format`、`wechat-format`、`xhs-format`，真实调用 `read_skill_resource` 与按需抽帧工具，产物（MD/DOCX/HTML/ZIP）正常查看与下载 |
| AC-05 | 明确失败、取消与计费防重放 | 启用渠道模拟 429/5xx 时明确报告错误且不静默切换其他服务，`analysis_runs` 准确写入 `provider` 与 `model`；分析途中发起取消在宽限期内停止模型/工具环释放资产锁；中断重放不重复调用已写入 `analysis_step_results` 的模型步骤 |
| AC-06 | 全端联动回归 | Web、Electron 桌面端与 Flutter App 对新契约下的分析创建、进度推送、原生/沙箱报告阅读与失败反馈全部验证通过，跨文档链接与 CI 全量静态/单元检查零报错 |
