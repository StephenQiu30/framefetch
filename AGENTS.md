# 帧取协作规范

使用中文沟通。帧取是单人自托管的视频解析、下载与分析工具。用户最新要求优先。禁止扩展到账号池、准入审批、多租户隔离、运营金丝雀或商业化。

## 开始工作

1. 执行 `git status --short`，核对仓库、分支、提交和并行改动。先查[领域索引](workspace/content/index.mdx)，读对应验收、主设计、需求与计划。代码和设计冲突时先指出，交由用户决定修改哪一方。
2. 阅读目录内的 AGENTS、README、相邻实现和测试。按[工程规范](workspace/PROJECT.md)定位状态与事务所有者，跨服务先查[总体架构](workspace/ARCHITECTURE.md)。视觉规则见 [design.md](design.md)，安全规则见 [SECURITY.md](SECURITY.md)。
3. 复用唯一实现，按职责和事务边界拆分。修复先补可复现的失败测试。只做已授权范围，不留别名、兼容路径、版本后缀或备用实现。删除时同步处理消费者、生成入口、镜像、测试和文档。记录重复规则、影响和最小修复。

## 内容和凭据

- 公开线路（content_scope=public）只处理能够正向证明为公开、免费、非 DRM 的 HTTP(S) 内容；带着 Cookie 也不扩张到 private、follow-only、会员/购买或地域受限内容。
- personal_full 只适用于腾讯视频、优酷：处理账号可访问的完整非 DRM 单视频，必须保留原始完整时长，并通过最终文件校验。
- official_share 只适用于视频号，仅交付所提交链接对应的微信官方非加密分享文件。候选时长只校验传输，不推断原作品完整性或独立原长。
- identity 与 content_scope 是两个独立维度，读取账号材料不等于放宽内容范围。
- 不解密媒体、不取内容密钥、不转换保护流、不调用第三方公共解析站。无法证明 clear 完整媒体时返回 `content_protected`，引导文件导入。禁止私网 URL、用户自定 yt-dlp 参数和 shell 片段。
- ExecutionContext 只保留[解析引擎第 9 节的十二字段非敏感摘要](workspace/content/03-链接解析/design/01-解析引擎设计.md#9-执行上下文)，失败按[第 8 节的十三类](workspace/content/03-链接解析/design/01-解析引擎设计.md#8-失败分类)记录 layer、stage、gate、结构化 evidence 和摘要。
- [平台身份](workspace/content/04-平台身份/design/01-Chrome身份与配对设计.md)只来自普通 Chrome 的 Framefetch 扩展。不得读取 Profile 文件、访问钥匙串或解密 Cookie。Cookie 不进入业务 JSON、日志、队列、任务执行历史或持久字段。
- Secret 不进前端、API 响应、异常、快照、测试夹具、普通日志或 Git。普通日志不得记录完整 Prompt、抽帧或原始模型响应。

## 运行和变更

- 复用已有 PostgreSQL、Kafka、Redis、MinIO。不得另起、重建或覆盖数据。`docker-compose.yml` 通过已有服务地址连接，生产显式加载 `.env.prod` 与 `docker-compose-prod.yml`。仅无现成服务时才显式启动 `docker-compose-env.yml`。
- 不覆盖 `.env` 和 `.env.prod`，仅在缺失时按对应示例创建。结构变化使用 `backend/sql/schema.sql` 幂等应用到现有项目库。空库验证仅用隔离测试库或 CI。
- 管理端探测和 `analysis-worker` 推理只走 [Pi 私有模型网关](workspace/content/07-AI分析/design/04-Agent服务与模型网关设计.md#3-模型传输)。API 与分析进程按操作读取加密保存的渠道凭据，网关仅在本次请求中使用。禁止直连回退、跨渠道重发或把模型加密密钥交给普通 Worker。容器不得挂载或复制宿主 CLI 认证目录。改动 Skill、工具和模型调用前查[分析 Harness](workspace/content/07-AI分析/design/02-分析Harness设计.md)。
- API 客户端、扩展 manifest 和配对配置只用生成命令更新。锁文件交给包管理器。上游 Skill 保持原字节，适配放在上游目录之外。

## 验证与交付

- 按[质量门禁](workspace/PROJECT.md#4-质量门禁)和[贡献指南](CONTRIBUTING.md#本地检查)执行最小充分验证。不得删除回归测试掩盖失败。文档遵循 [Workspace 规范](workspace/AGENTS.md)，执行 `node backend/scripts/check_docs.mjs` 与 Workspace 测试。排期和阻塞只在 [BACKLOG](BACKLOG.md) 维护。
- 接口变化重新生成并检查调用方。运行时、依赖或容器变化检查开发、生产覆盖和基础设施 Compose，按需验证构建与健康。UI 变更用真实浏览器检查桌面、390px、明暗主题和焦点。平台下载以正式 API 真实完整文件为准。
- 只暂存当前任务文件。每个提交须可独立说明、验证和回滚，检查通过后再提交。提交后再次执行 `git status --short`。保留用户改动，不改写提交、不强推。推送、建分支、发 PR、生产操作和真实收费调用须获明确授权。
- 授权推送后按提交 SHA 等待全部必跑 CI 成功，再推进下一提交。失败先查日志和重验，不能把取消、跳过或旧 SHA 当成通过。
- 用中文交付修改摘要、实际检查、提交哈希、工作区状态、未完成项与风险。说明无法验证的原因和覆盖限制。
