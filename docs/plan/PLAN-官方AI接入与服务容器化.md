# 官方 AI 接入与服务容器化执行计划

> 按工作包依次实施，每个工作包均先补失败测试、再最小实现、最后以目标测试与静态检查收敛，全部完成后执行跨端联动与全量真机验收。

**目标：** 下线宿主机本地 AI CLI 常驻进程（`analysis-agent`）及 OpenRouter/LangChain 适配分支，将 `analysis-worker` 收口至服务端 Docker Compose 容器内运行；管理端与执行层严格限定并打通 **火山引擎方舟（Ark）**、**DeepSeek 官方**、**OpenAI 官方** 三大官方直连渠道，通过进程内受控工具环完整支持全部 8 个内置 Skill、多模态能力门禁、一级测试连接与可选主备兜底。

**架构：** 在 `framefetch-server` 内以 `Preset & Credential Registry → Capability & Fallback Router → Unified Official LLM Transport → In-Process Bounded Tool Loop → Skill Executors & Step Journal` 五层职责解耦，保持 Temporal `ff-skill` 编排与 `analysis_step_results` 防重放语义不变；跨仓库严格沿 `framefetch-server Backend → Frontend OpenAPI → Electron frontend:sync / App 契约核验` 顺序推进。

**技术栈：** Python 3.12、FastAPI、SQLAlchemy 2、PostgreSQL 16、Temporal（`ff-skill`）、httpx、FFmpeg/ffprobe、Docker Compose、Next.js 16（`@umijs/openapi`、Vitest、Biome）、Electron、Flutter。

**规格：** [全量功能需求与官方 AI 接入](../prd/PRD-全量功能需求与官方AI接入.md)、[系统服务拆解](../design/18-系统服务拆解.md)、[AI 分析](../design/09-AI分析.md)、[工作流编排](../design/13-工作流编排.md)。

## 全局约束

- 仅支持 `volcengine`、`deepseek`、`openai` 三个官方模型渠道及 `api_key` 认证，严禁保留宿主机 `codex`/`claude` 登录态、`openrouter` 聚合路由或未授权第三方中转分支。
- API Key 继续使用 `URL_ENCRYPTION_KEY` + AAD（`provider_key`）Fernet 加密存储；任何 HTTP 响应、日志、异常堆栈或前端状态不得回显明文密钥。
- 工具调用环严格运行在 `analysis-worker` 进程与隔离临时工作区内，严禁向模型暴露 OS Shell、任意文件读取、宿主机环境变量、数据库或第三方平台 Cookie。
- 保留 `cookie-source`（Chrome 身份扩展边车）与可选 GPU `watermark-worker` 既有边界，不破坏现有解析、下载、导入与去水印链路。
- 每次修改接口契约后必须由 `@umijs/openapi` 全自动生成前端客户端代码，严禁手改 `frontend/src/api/`；只有通过真实容器运行与官方真实模型调用才可勾选终验清单。

## 工作包依赖与执行阶段

```mermaid
flowchart LR
  WP1["WP-1 枚举预设与 Schema"] --> WP2["WP-2 测试连接与管理接口"]
  WP1 --> WP3["WP-3 官方 HTTP 协议传输"]
  WP3 --> WP4["WP-4 进程内工具环与观察"]
  WP1 --> WP5["WP-5 能力门禁与主备执行器"]
  WP4 --> WP5
  WP2 --> WP7["WP-7 Web 管理台与 OpenAPI"]
  WP5 --> WP6["WP-6 下线宿主 CLI 与容器化"]
  WP6 --> WP9["WP-9 全量端到端真机验收"]
  WP7 --> WP8["WP-8 Electron 与 App 协同"]
  WP8 --> WP9
```

- **阶段一（后端配置与协议基座）**：WP-1 与 WP-2 建立官方三渠道数据结构、预设目录、管理端测试连接与主备标记；WP-3 实现无 LangChain 的轻量化官方 HTTP 传输与结构化输出适配。
- **阶段二（全 Skill 工具化与路由护栏）**：WP-4 提取受控进程内工具环解锁上游资源包与按需抽帧；WP-5 完成能力门禁 Fail-Fast、单级主备容错路由与步骤防重放闭环。
- **阶段三（全容器化收口与多端同步）**：WP-6 下线宿主机 CLI 并编排 `analysis-worker` 容器；WP-7、WP-8 完成 Web OpenAPI 重生成、管理后台改造以及 Electron/App 协同；WP-9 执行真机全量回归与验收。

## 工作包 1：官方三渠道枚举、预设目录与数据库 Schema 收口

**文件：** 修改 `backend/sql/schema.sql`、`backend/app/models/ai_provider.py`、`backend/app/services/ai_provider_models.py`、`backend/app/services/ai_provider_validation.py`、`backend/app/repositories/ai_provider_repository.py`、`backend/app/services/ai_providers.py`；新增 `backend/app/services/ai_provider_presets.py`；更新 `backend/tests/unit/services/test_ai_providers.py`、`backend/tests/integration/test_ai_api_profiles.py`。

**接口 / 契约：**

- `AiProviderEngine` 收口为 `VOLCENGINE = "volcengine"`、`DEEPSEEK = "deepseek"`、`OPENAI = "openai"`；`AiProviderAuthMode` 仅保留 `API_KEY = "api_key"`，移除 `LOCAL_CODEX_PROVIDER_KEY`。
- `ai_provider_profiles` 增加 `is_fallback BOOLEAN NOT NULL DEFAULT FALSE` 及部分唯一索引 `uq_ai_provider_fallback` 与约束 `CHECK (NOT (is_active AND is_fallback))`；移除 `ck_ai_provider_openrouter_endpoint`、`ck_ai_provider_local_codex_shape` 与 `local-codex` 种子写入，历史非目标渠道档案在幂等迁移中安全清理或停用。
- `ai_provider_presets.py` 定义官方预设目录：方舟 3 套隔离端点（按量 `https://ark.cn-beijing.volces.com/api/v3`、Coding Plan `https://ark.cn-beijing.volces.com/api/coding/v3`、Agent Plan `https://ark.cn-beijing.volces.com/api/plan/v3`）、DeepSeek（`https://api.deepseek.com`）、OpenAI（`https://api.openai.com/v1`），并显式标注 `supports_vision`、`supports_models_endpoint`、`structured_output_mode` 与端点规范化规则（含 `/v3` 路径版本前缀不得额外追加 `/v1`）。

- [x] 先补充失败测试：拒绝 `codex`/`claude`/`openrouter` 与 `host_login`，验证方舟三端点 URL 规范化、自定义 `ep-...` Model ID 合法性、`deepseek` 放开官方模型校验且区分视觉模型清单、`is_active` 与 `is_fallback` 互斥唯一性。
- [x] 运行 `cd backend && uv run --frozen pytest -q tests/unit/services/test_ai_providers.py tests/integration/test_ai_api_profiles.py`，确认按预期失败。
- [x] 更新 `schema.sql`、`AiProviderProfileRow`、枚举与仓储事务（含 `set_fallback_profile` / `clear_fallback_profile`），实现 `ai_provider_presets.py` 并去除 `local-codex` 与 DeepSeek 单模型硬编码限制。
- [x] 重跑上述单元及 PostgreSQL 集成测试，确保全部通过。

## 工作包 2：管理端契约扩展、预设接口与官方测试连接

**文件：** 修改 `backend/app/schemas/ai_providers.py`、`backend/app/api/routes/admin_ai_providers.py`、`backend/app/api/errors.py`、`backend/app/core/error_codes.py`、`backend/app/core/composition.py`；清理 `backend/app/integrations/ai_api/catalog.py` 对 OpenRouter 的硬耦合；新增/更新 `backend/tests/integration/api/test_admin_ai_provider_routes.py`。

**接口 / 契约：**

- 下线 `GET /api/admin/ai-providers/models/openrouter`，提供 `GET /api/admin/ai-providers/presets` 返回官方预设目录与端点/结构化能力元数据；可选提供受控模型列表探查（当预设 `supports_models_endpoint=True` 且管理员传入档案或凭据时查询 `/models`，套餐端点返回 404 时给出能力提示而不阻断配置）。
- 新增 `POST /api/admin/ai-providers/test`：支持对未落库草稿或已保存 `provider_key` 发起轻量无状态官方连通探查，精确返回「鉴权失败 401/403」、「端点不支持 `/models` 但推理端点可达」、「视觉能力提示」与「网络超时」。
- 新增 `POST /api/admin/ai-providers/{provider_key}/fallback` 与 `DELETE /api/admin/ai-providers/{provider_key}/fallback` 管理可选备用档案；`AiProviderProfileResponse` 增加 `is_fallback: bool` 与预设能力推导标识。

- [x] 先补充失败集成测试：预设查询、OpenRouter 路由下线、`POST /test` 草稿测活与已保存档案测活（含 Key 不落日志、不回显响应）、设置/取消备用档案与激活态冲突校验。
- [x] 运行 `cd backend && uv run --frozen pytest -q tests/integration/api/test_admin_ai_provider_routes.py` 观察预期失败。
- [x] 实现 Schema、错误处理、路由注册与组合根注入，确保测试连接探针复用官方 HTTP 客户端且有严格超时期限。
- [x] 重跑管理端路由集成测试并全部通过。

## 工作包 3：统一官方 LLM HTTP 传输层与结构化输出适配

**文件：** 重构 `backend/app/integrations/ai_api/http.py`、`backend/app/integrations/ai_api/chat.py`、`backend/app/integrations/ai_api/client.py`；更新 `backend/pyproject.toml` 与 `backend/uv.lock` 移除 `langchain-deepseek` 与 `langchain-core`；更新 `backend/tests/unit/integrations/ai_api/test_chat.py`。

**接口 / 契约：**

- 构建单一轻量的 `OfficialChatTransport`（纯 `httpx` 实现 Chat Completions 请求构造、Bearer 鉴权、超时与响应字节预算控制），彻底移除 `langchain_deepseek.ChatDeepSeek` 与 `OpenRouter` `provider` 参数注入。
- 统一多轮对话接口：同时支持纯文本消息、视觉多模态 `image_url`（base64 data URL）以及 `tools` / `tool_calls` -> `role="tool"` 回传结构，用于上游工具调用环。
- 按渠道差异化实现结构化输出策略：
  - `openai` 与支持严格模式的 `volcengine`：下发 `response_format={"type": "json_schema", "strict": True, ...}`。
  - `deepseek`：固定下发 `response_format={"type": "json_object"}`，在指令文本前置注入 `"json"` 关键字与 Schema 约束，并在返回后执行 Pydantic Schema 校验与最多 1 轮格式纠偏重试。
- 准确映射 HTTP 错误与异常信号，区分未发生计费/模型执行的故障（`401`/`403` -> `analysis_cli_not_authenticated`、`429` -> `analysis_provider_rate_limited`、`5xx`/断连 -> `no_model_execution=True`）与已消耗执行的异常（超时/`invalid_model_output`）。

- [x] 先补充失败单测（基于 `httpx.MockTransport`）：覆盖火山引擎 `/api/v3`、`/api/coding/v3`、`/api/plan/v3` URL 精确拼接不误加 `/v1`，DeepSeek `json_object` 引导与纠偏重试，OpenAI `json_schema strict` 与多轮 `tool_calls` 往返，以及 401/429/5xx/超时的 `no_model_execution` 语义标志。
- [x] 运行 `cd backend && uv run --frozen pytest -q tests/unit/integrations/ai_api/test_chat.py` 观察预期失败。
- [x] 实现统一官方协议传输客户端并从 `pyproject.toml` / `uv.lock` 清除 LangChain 依赖。
- [x] 重跑 `test_chat.py` 及 `uv sync --frozen` 验证锁定依赖干净通过。

## 工作包 4：进程内受控工具环与按需视频观察引擎

**文件：** 新增 `backend/app/integrations/ai_api/tools.py`、`backend/app/integrations/ai_api/tool_loop.py`；从 `backend/app/integrations/ai_cli/skill_resources.py`、`media_mcp.py`、`media_mcp_tools.py`、`observation_receipts.py` 抽离复用核心逻辑至共享位置；更新 `backend/app/integrations/ai_api/analyzer.py`、`backend/app/integrations/ai_api/config.py`；更新/新增 `backend/tests/unit/integrations/ai_api/{test_analyzer.py,test_frames.py,test_tool_loop.py}`。

**接口 / 契约：**

- 在进程内封装 `AnalysisToolRuntime`，向模型开放且仅开放 4 个受控只读工具（不经过 stdio MCP 子进程，不向模型暴露 shell 或任意路径）：
  - `read_skill_resource(package_id, path)`：读取白名单冻结上游包 `framefetch-server-upstream`，维持单次 `256 KiB`、最多 `32` 次读取、累计 `1 MiB` 预算与 `skill-resource-receipts.jsonl` 回执校验。
  - `probe_video()`：运行容器内 `ffprobe` 提取时长、封装、分辨率与真实帧率并落盘观察回执。
  - `inspect_video_overview(start_ms, end_ms)` 与 `inspect_video_frame(timestamp_ms)`：运行容器内 `ffmpeg` 从本地工作区视频副本按需生成 4x4 缩略总览图或指定毫秒关键帧，作为后续用户/工具多模态消息回传模型。
- 执行 `BoundedToolLoop` 安全防线：限制最大轮次 `max_steps`、累计提取图像总数 `max_frames`、单图字节 `max_image_bytes`；对连续重复相同 `(tool_name, canonical_args_hash)` 强制阻断并返回纠偏提示，每轮进入前监听取消信号。
- 移除 `ApiAnalyzer` 中 `reject_unsupported_resources` 阻断，使 `analyze`（含 `video-shots`、`video-to-article`）、`analyze_screenplay`、`synthesize_screenplay_analysis`（`screenplay-analysis`）与 `generate_content` 全量经进程内受控工具环执行。

- [x] 先补充失败测试：验证 `video-shots` / `video-to-article` / `screenplay-analysis` 通过官方传输驱动 `read_skill_resource` 与按需抽帧完整产出报告、`skill-resource-receipts.jsonl` 与视频观察回执落盘、重复同参调用拦截、路径穿越拦截、取消信号及时中断循环。
- [x] 运行 `cd backend && uv run --frozen pytest -q tests/unit/integrations/ai_api/` 观察预期失败。
- [x] 完成 `AnalysisToolRuntime` 与 `BoundedToolLoop` 实现并接入 `ApiAnalyzer`。
- [x] 重跑 `tests/unit/integrations/ai_api/` 全部单测通过。

## 工作包 5：能力门禁、单级主备兜底与执行器适配

**文件：** 修改 `backend/app/workers/analysis/profile_runtime.py`、`backend/app/workers/analysis/providers.py`、`backend/app/workers/analysis/screenplay_providers.py`、`backend/app/workers/analysis/skill_activities.py`、`backend/app/services/analysis_execution/video_executor.py`、`backend/app/services/analysis_execution/screenplay_executor.py`、`backend/app/services/analysis_execution/document_organization.py`、`backend/app/services/analysis_execution/ports.py`；补充/更新 `backend/tests/unit/workers/` 与 `backend/tests/unit/services/` 相关测试。

**接口 / 契约：**

- 重写 `profile_runtime.py`：仅保留官方 API 运行时构建工厂（`volcengine`、`deepseek`、`openai`），清理所有 CLI 运行时分支。
- **模态门禁与 Fail-Fast**：引入任务所需能力判定（视频类 Skill 需要目标档案支持 `vision`，纯文本剧本分析与文档格式化类仅需 `text`）；在发起模型推理前核对活动/备用档案能力描述符，若纯文本模型（如 `deepseek-chat`）尝试执行视频视觉任务，立即以 `analysis_cli_unsupported` 与 `no_model_execution=True` 拒绝。
- **单级主备容错路由**：`ConfiguredAnalyzerResolver` 与执行编排支持同时解析主档案与可选备用档案；仅当主档案发生 `no_model_execution=True` 且属于限流（`429`）或网关服务故障（`5xx`/连接失败）时切换至备用档案，并在 `analysis_runs` 与 `analysis_step_results` 中如实写入实际执行的 `provider`、`model` 与包含完整路由摘要的 `binding_sha256`。
- **中断取消穿透**：将 `SkillActivities` 心跳监听到的取消状态作为 `asyncio.Event` 传递至 `BoundedToolLoop` 与 HTTP 调用上下文，取消信号到达后快速终止在途模型/抽帧操作、释放 `analysis_artifact_locks` / `analysis_document_locks`。

- [x] 先补充失败测试：纯文本模型运行视频 Skill 前置拦截、429/5xx 触发主备一跳切换与审计字段记录、401 鉴权失败不错误切库、`analysis_step_results` 中断重放跳过已完成计费步骤、运行中途取消立即退出工具环并解锁。
- [x] 运行对应 worker 与 execution 单测确认按预期失败。
- [x] 实现能力门禁、主备切换包装器与取消信号透传逻辑。
- [x] 重跑分析执行相关全部 unit / integration 测试通过。

## 工作包 6：下线宿主机 AI CLI 套件并落地 `analysis-worker` 容器化

**文件：** 移除或清空 `backend/app/workers/analysis/agent_cli.py`、`backend/app/workers/analysis/agent_lock.py`、`backend/app/workers/analysis/agent_platforms.py` 与 `backend/app/integrations/ai_cli/{codex.py,codex_app_server_client.py,codex_app_server_protocol.py,codex_mcp.py,codex_policy.py,codex_screenplay.py,claude.py,claude_screenplay.py,preflight.py,environment.py}`（保留并迁出公共 Prompt/Schema 与工具封装）；修改 `backend/app/workers/analysis/main.py`、`backend/app/core/config.py`、`docker-compose.yml`、`docker-compose-prod.yml`、`README.md`；同步更新既有设计文档 [总体架构](../design/02-总体架构.md)、[AI 分析](../design/09-AI分析.md)、[可靠性与运行](../design/12-可靠性与运行.md)、[工作流编排](../design/13-工作流编排.md)。

**接口 / 契约：**

- `backend/app/core/config.py` 清理 `analysis_codex_binary`、`analysis_claude_binary`、`analysis_claude_max_turns` 等死配置，维持并验证 `SERVICE_ROLE=analysis-worker` 的生产配置校验。
- `docker-compose.yml` 新增 `analysis-worker` 服务（容器名 `framefetch-analysis-worker`，镜像复用 `framefetch:local`，命令 `[python, -m, app.workers.analysis.main]`，`SERVICE_ROLE=analysis-worker`，`depends_on: migrate` 且 `condition: service_completed_successfully`，接入 `app_net`，挂载受控 `tmpfs` 临时分析工作区，无宿主机 CLI、无 RabbitMQ 账号、无 Runner HMAC 密钥）。
- `docker-compose-prod.yml` 补全 `analysis-worker` 生产覆盖配置（`APP_ENV: production`、必填库/MinIO/URL 解密密钥检验、`develop: !reset null`）。
- 调整 `workers/analysis/main.py` 中的 `build_runtime` 与本地工作区锁，适配容器多实例或单副本优雅停机（`stop_grace_period: 90s`），保留 `analysis_worker_heartbeats` 周期心跳供 `/admin/ai-providers` 检测服务在线态。

- [x] 先调整并检查依赖角色启动配置与 Compose 解析测试，确认无残留宿主机 CLI 引用。
- [x] 实现容器服务定义与角色配置清理，清理无用 `agent_cli` / `codex` / `claude` 死代码及测试。
- [x] 执行 `docker compose config`、`docker compose --env-file .env.prod -f docker-compose.yml -f docker-compose-prod.yml config`（使用占位验证环境变量）、`cd backend && uv run --frozen ruff check . && uv run --frozen mypy app && uv run --frozen pytest -q`。
- [x] 同步更新 [02-总体架构](../design/02-总体架构.md)、[09-AI分析](../design/09-AI分析.md)、[12-可靠性与运行](../design/12-可靠性与运行.md)、[13-工作流编排](../design/13-工作流编排.md) 并运行 `node backend/scripts/check_docs.mjs`。

## 工作包 7：Web 管理后台与前端 OpenAPI 契约更新

**文件：** 自动生成 `frontend/src/api/*`；修改 `frontend/src/components/admin/admin-ai-providers/{model.ts,ai-provider-fields.tsx,ai-provider-editor.tsx,ai-provider-list.tsx,ai-provider-screen.tsx}`、`frontend/src/components/admin/admin-ai-providers-view.tsx`；移除 `frontend/src/components/admin/admin-ai-providers/openrouter-models.tsx`；更新分析详情报错引导文案与中英文 i18n 文案（遵循 [design.md](../../design.md)）；更新前端 Vitest 用例。

**接口 / 契约：**

- 通过 `pnpm openapi` 重新生成 `frontend/src/api/`，对齐预设接口、`POST /test` 与备用档案接口。
- 改造 `/admin/ai-providers` 界面：
  - 渠道选择器收口为「火山引擎方舟（Volcengine Ark）」「DeepSeek 官方」「OpenAI 官方」；选择渠道/预设时自动填充合法官方 Endpoint（方舟显式提供 按量 V3 / Coding Plan / Agent Plan 快捷切换与密钥隔离警示）。
  - 表单支持选择常用模型或自定义输入接入点/模型 ID（如 `ep-...`）；内置「测试连接」按钮，清晰呈现鉴权结果、套餐端点 `/models` 提示与视觉支持标记。
  - 列表页取消 `local-codex` 特殊不可删除/编辑锁，展示「当前主用」「备用兜底」徽章与一键设为主用/备用操作，顶部展示 `analysis-worker` 容器在线状态。

- [x] 先补充或更新前端 Vitest 组件测试：三渠道预设自动填充、方舟 Coding/Agent Plan 警示展示、草稿测试连接交互反馈、主备切换状态与无 `openrouter`/`local-codex` 分支。
- [x] 运行 `cd frontend && pnpm openapi` 后执行 `pnpm test` 观察重构前失败或缺失项。
- [x] 完成管理后台组件与多语言文案改造，验证桌面宽屏与 `390px` 小屏及明暗主题布局。
- [x] 执行 `cd frontend && pnpm openapi:check && pnpm lint && pnpm format:check && pnpm test && pnpm build`，全部通过。

## 工作包 8：桌面端同步与移动端契约核验

**文件：** `framefetch-electron` 仓库受 `pnpm frontend:sync` 更新的渲染层与静态资源；`framefetch-app` 仓库 `contracts/openapi/framefetch-server.openapi.json` 及生成代码（仅当白名单公共分析响应/错误码有变更时同步）。

**接口 / 契约：**

- **Electron 桌面端**：遵循既定同源构建规范，完整拉取 WP-7 产出闭包并验证桌面端登录、管理台 `/admin/ai-providers`、视频/文档分析发起与报告预览无回归。
- **Flutter App**：仅核验白名单子集（分析创建、状态进度、失败原因文案映射、原生报告渲染）。管理员 AI Provider 配置仅由 Web / Electron 承担，不向 App 暴露多余管理表单。

- [x] 在 `framefetch-electron` 执行 `pnpm frontend:sync`，检查变更文件清单并运行 `pnpm frontend:check && pnpm lint && pnpm typecheck && pnpm test && pnpm build`。
- [x] 在 `framefetch-app` 核对后端最新 `/openapi.json` 与 `contracts/openapi/framefetch-server.openapi.json` 白名单子集差异；按规则同步快照并重新生成 `dart-dio` SDK 与错误文案/协议校验。
- [x] 在 `framefetch-app` 运行 `dart analyze` 与 `flutter test`，确保零告警零失败。

## 工作包 9：全量 8 Skill 真机端到端验收与生产配置校验

**验收范围：** 纯容器 Compose 全栈启动 + 三家官方真实 API 连通与推理 + 全部 8 个 Skill 真机跑通 + 容错/取消/重放边界 + 三端回归。

- [ ] **全容器离线 CLI 验证**：确认宿主机不存在运行中的 `analysis-agent` 进程且未安装 `codex`/`claude` 二进制；执行 `docker compose up -d --build`，确认 `framefetch-analysis-worker` 健康在线且 `analysis_worker_heartbeats` 持续刷新。
- [ ] **官方三渠道档案实测**（由部署者在测试环境注入各自真实测试 API Key）：
  - 火山引擎方舟按量 `/api/v3`（与可用套餐端点）完成「测试连接」→ 保存加密 → 查询接口不回显密钥。
  - DeepSeek 官方完成 `json_object` 引导测试，并验证激活纯文本模型发起视频分析时在模型执行前被能力门禁拦截。
  - OpenAI 官方完成 `json_schema strict` 与多模态图像工具环验证。
- [ ] **全部 8 个 Skill 端到端产出验证**：
  - 视频输入实测跑通 `video-review`、`video-breakdown`、`video-shots`（确认 `read_skill_resource` + 按需抽帧 + `report.zip` 分镜产出）、`video-to-article`（确认 Baoyu 图文 `report.html` 沙箱呈现）、`article-format`、`wechat-format`、`xhs-format`。
  - 剧本文档输入实测跑通 `screenplay-analysis`（确认分段 + 综合合成完整输出）及排版类 Skill。
- [ ] **兜底、取消与防重放验证**：
  - 模拟主渠道 429/5xx（`no_model_execution=True`）自动切至备用官方渠道并在 `analysis_runs` 记录实际命中模型；
  - 分析中途触发取消确认在宽限期内中止工具环并释放资产锁；
  - 模拟已完成前置步骤的中断重放确认命中 `analysis_step_results` 未重发已计费请求。
- [ ] **三端与全仓库最终门禁**：确认 Web、Electron 桌面端与 Flutter App 分析交互、进度推送及报告保存正常，所有仓库单元测试、静态检查与 `node backend/scripts/check_docs.mjs` 全部通过并在此计划补充最终执行记录。

## 执行记录

### 已验证范围（代码、静态/测试门禁与容器集群运行时）

- **服务端后端（WP-1..WP-6）**：
  - `cd backend && uv run --frozen ruff check app tests && uv run --frozen ruff format --check app tests`：格式与规范零问题（882 个文件）。
  - `cd backend && uv run --frozen mypy app`：587 个源文件严格类型检查零错误。
  - `cd backend && uv run --frozen pytest -q -rs`：`3839 passed, 5 skipped`；Compose `docker-compose.yml` 修复 `analysis-worker` 默认 MinIO 端口（`19190`）后 `tests/contract/test_database_bootstrap.py` `30 passed`。
  - `docker compose config --quiet`、`docker compose -f docker-compose-env.yml config --quiet` 与占位凭据 `docker compose -f docker-compose.yml -f docker-compose-prod.yml config --quiet` 解析通过；`node --test extension/*.test.cjs`：`48 passed`。
- **Web 前端（WP-7）**：
  - 从后端最新 OpenAPI 重新生成 `frontend/src/api/{admin.ts,typings.d.ts}`，通过 `biome`、`tsc --noEmit`、`vitest run`（110 个测试文件 / 660 个用例通过）与 `next build`。
- **桌面端与移动端（WP-8）**：
  - `framefetch-electron`：`pnpm frontend:sync`（308 个文件）+ `pnpm frontend:check` + `pnpm frontend:check-upstream` + `biome` + `tsc --noEmit` + `vitest run`（3 个测试文件 / 42 个用例通过）+ `vite build` 全部通过。
  - `framefetch-app`：同步更新白名单 OpenAPI 快照与 `packages/framefetch_server_api`，`dart format`、`dart analyze`（No issues found）与 `flutter test`（`404` 项通过）。
- **本地 Compose 容器运行验证**：
  - `framefetch-migrate`（Exited 0）、`framefetch-api`（`http://127.0.0.1:8111/health/live` 与 `/health/ready` 200）、`framefetch-frontend`（`http://127.0.0.1:8101/` 200）、`framefetch-worker`、`framefetch-analysis-worker`、`session-runner`、`youtube-pot-provider`、`egress-proxy` 全部在线。
  - 容器 `framefetch-analysis-worker` PID 1 运行 `python -m app.workers.analysis.main`；数据库 `analysis_worker_heartbeats` 记录容器实时心跳；Temporal `ff-skill` 注册活跃 Workflow/Activity 轮询者；容器内访问 MinIO（`host.docker.internal:9000`）返回 HTTP 200；在线 `/openapi.json` 已暴露三官方渠道及 `/api/admin/ai-providers*` 契约。

### 未完成 / 待真机环境验收项（WP-9）

- **真实上游官方 API Key 端到端实测**：当前测试库 `ai_provider_profiles` 与 `.env` 未配置火山引擎方舟 / DeepSeek / OpenAI 真实 Key（档案数 `0`），真实模型连接探活、主备 429/5xx 切库与视频/剧本 8 个 Skill 端到端真实模型推理暂未执行。
- **已登录管理台 UI 与宿主机二进制核验**：浏览器访问 `http://127.0.0.1:8101/admin/ai-providers` 触发管理员未登录重定向至 `/user/login`，已登录交互态桌面/390px 浏览器巡检及 Electron/App 联机真机回归待配置真实账号/Key 后补全。
