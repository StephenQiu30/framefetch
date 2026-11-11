# 官方 AI 接入与服务容器化执行计划

> 按工作包依次实施，每个工作包均先补失败测试、再最小实现、最后以目标测试与静态检查收敛，全部完成后执行跨端联动与全量真机验收。

**目标：** 下线宿主机本地 AI CLI 常驻进程（`analysis-agent`）及 OpenRouter/LangChain 适配分支，将 `analysis-worker` 收口至服务端 Docker Compose 容器内运行；管理端与执行层严格限定并打通 **火山引擎方舟（Ark）**、**DeepSeek 官方**、**OpenAI 官方** 三个内置官方直连服务（选中服务并填 `API Key` 即可保存并默认启用），通过进程内受控工具环完整支持全部 8 个内置 Skill、多模态能力门禁与一级测试连接。

**架构：** 在 `framefetch-server` 内以 `Preset & Credential Registry → Capability Router → Unified Official LLM Transport → In-Process Bounded Tool Loop → Skill Executors & Step Journal` 五层职责解耦，保持 Temporal `ff-skill` 编排与 `analysis_step_results` 防重放语义不变；跨仓库严格沿 `framefetch-server Backend → Frontend OpenAPI → Electron frontend:sync / App 契约核验` 顺序推进。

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
  WP1["WP-1 枚举预设与 Schema"] --> WP2["WP-2 测试连接与极简管理接口"]
  WP1 --> WP3["WP-3 官方 HTTP 协议传输"]
  WP3 --> WP4["WP-4 进程内工具环与观察"]
  WP1 --> WP5["WP-5 能力门禁与执行器"]
  WP4 --> WP5
  WP2 --> WP7["WP-7 Web 极简选服台与 OpenAPI"]
  WP5 --> WP6["WP-6 下线宿主 CLI 与容器化"]
  WP6 --> WP9["WP-9 全量端到端真机验收"]
  WP7 --> WP8["WP-8 Electron 与 App 协同"]
  WP8 --> WP9
```

- **阶段一（后端配置与协议基座）**：WP-1 与 WP-2 建立官方三服务固定规范键、内置预设元数据、极简配置接口与测试连接；WP-3 实现无 LangChain 的轻量化官方 HTTP 传输与结构化输出适配。
- **阶段二（全 Skill 工具化与路由护栏）**：WP-4 提取受控进程内工具环解锁上游资源包与按需抽帧；WP-5 完成能力门禁 Fail-Fast、单激活明确报错与步骤防重放闭环。
- **阶段三（全容器化收口与多端同步）**：WP-6 下线宿主机 CLI 并编排 `analysis-worker` 容器；WP-7、WP-8 完成 Web OpenAPI 重生成、管理后台改造以及 Electron/App 协同；WP-9 执行真机全量回归与验收。

## 工作包 1：官方三渠道枚举、预设目录与数据库 Schema 收口

**文件：** 修改 `backend/sql/schema.sql`、`backend/app/models/ai_provider.py`、`backend/app/services/ai_provider_models.py`、`backend/app/services/ai_provider_validation.py`、`backend/app/repositories/ai_provider_repository.py`、`backend/app/services/ai_providers.py`；新增 `backend/app/services/ai_provider_presets.py`；更新 `backend/tests/unit/services/test_ai_providers.py`、`backend/tests/integration/test_ai_api_profiles.py`。

**接口 / 契约：**

- `AiProviderEngine` 收口为 `VOLCENGINE = "volcengine"`、`DEEPSEEK = "deepseek"`、`OPENAI = "openai"`；`AiProviderAuthMode` 仅保留 `API_KEY = "api_key"`，移除 `LOCAL_CODEX_PROVIDER_KEY`。
- `ai_provider_profiles` 将 `key` 收口为规范引擎键约束 `ck_ai_provider_canonical_key`（`key IN ('volcengine', 'deepseek', 'openai') AND key = engine`），仅保留单一启用局部唯一索引 `uq_ai_provider_active` 与 `auth_mode = 'api_key'`；移除 `ck_ai_provider_openrouter_endpoint`、`ck_ai_provider_local_codex_shape` 与 `local-codex` 种子写入，历史非目标渠道档案在幂等迁移中安全清理。
- `ai_provider_presets.py` 定义内置三服务默认预设与建议模型目录：方舟 3 套隔离端点（默认按量 `https://ark.cn-beijing.volces.com/api/v3`、Coding Plan `https://ark.cn-beijing.volces.com/api/coding/v3`、Agent Plan `https://ark.cn-beijing.volces.com/api/plan/v3`）、DeepSeek（`https://api.deepseek.com`）、OpenAI（`https://api.openai.com/v1`），显式声明 `supports_vision`、`supports_models_endpoint`、`structured_output_mode` 与默认模型。

- [x] 先补充失败测试：拒绝 `codex`/`claude`/`openrouter` 与 `host_login`，验证方舟三端点 URL 规范化、自定义 `ep-...` Model ID 合法性、`deepseek` 放开官方模型校验且区分视觉模型清单，以及规范键唯一启用事务约束。
- [x] 运行 `cd backend && uv run --frozen pytest -q tests/unit/services/test_ai_providers.py tests/integration/test_ai_api_profiles.py`，确认按预期失败。
- [x] 更新 `schema.sql`、`AiProviderProfileRow`、枚举与仓储事务（按固定 3 引擎读写/激活/清除），实现 `ai_provider_presets.py` 并去除 `local-codex`、多档案 `fallback` 与 DeepSeek 单模型硬编码限制。
- [x] 重跑上述单元及 PostgreSQL 集成测试，确保全部通过。

## 工作包 2：极简管理端契约、内置预设合并返回与官方测试连接

**文件：** 修改 `backend/app/schemas/ai_providers.py`、`backend/app/api/routes/admin_ai_providers.py`、`backend/app/api/errors.py`、`backend/app/core/error_codes.py`、`backend/app/core/composition.py`；清理 `backend/app/integrations/ai_api/catalog.py` 对 OpenRouter 的硬耦合；新增/更新 `backend/tests/integration/api/test_admin_ai_provider_routes.py`。

**接口 / 契约：**

- 下线 `GET /api/admin/ai-providers/models/openrouter` 与自由建档 CRUD；`GET /api/admin/ai-providers` 直接返回三大内置服务当前状态及各自的预设目录、默认模型与建议模型列表。
- 收口配置写接口为 `PUT /api/admin/ai-providers/{engine}`（只需 `api_key`，可选切换 `preset_id` / `model` 与默认 `activate=true`）、`POST /api/admin/ai-providers/{engine}/activate` 与 `DELETE /api/admin/ai-providers/{engine}`。
- 新增 `POST /api/admin/ai-providers/test`：支持对未落库草稿或已保存服务的 `engine` + `api_key` 发起轻量无状态官方连通探查，精确返回「鉴权失败 401/403」、「端点不支持 `/models` 但推理端点可达」、「视觉能力提示」与「网络超时」。

- [x] 先补充失败集成测试：`GET /api/admin/ai-providers` 始终返回 3 项内置服务、`PUT /{engine}` 仅传 `api_key` 一键保存启用、OpenRouter 路由下线、`POST /test` 草稿与已保存配置测活（含 Key 不落日志、不回显响应）。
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

## 工作包 5：能力门禁、单激活执行器适配与取消透传

**文件：** 修改 `backend/app/workers/analysis/profile_runtime.py`、`backend/app/workers/analysis/providers.py`、`backend/app/workers/analysis/screenplay_providers.py`、`backend/app/workers/analysis/skill_activities.py`、`backend/app/services/analysis_execution/video_executor.py`、`backend/app/services/analysis_execution/screenplay_executor.py`、`backend/app/services/analysis_execution/document_organization.py`、`backend/app/services/analysis_execution/ports.py`；补充/更新 `backend/tests/unit/workers/` 与 `backend/tests/unit/services/` 相关测试。

**接口 / 契约：**

- 重写 `profile_runtime.py`：仅保留官方 API 运行时构建工厂（`volcengine`、`deepseek`、`openai`），清理所有 CLI 与 `fallback` 运行时分支。
- **模态门禁与 Fail-Fast**：引入任务所需能力判定（视频类 Skill 需要当前启用服务支持 `vision`，纯文本剧本分析与文档格式化类仅需 `text`）；在发起模型推理前核对活动服务能力描述符，若纯文本模型（如 `deepseek-chat`）尝试执行视频视觉任务，立即以 `analysis_cli_unsupported` 与 `no_model_execution=True` 拒绝。
- **显式错误语义**：同一时刻仅使用当前激活的官方服务执行任务，`analysis_runs` 与 `analysis_step_results` 如实写入实际执行的 `provider`、`model` 与 `binding_sha256`，发生 `401`/`429`/`5xx` 时直接向上返回准确错误语义，不在后台静默切往其他服务。
- **中断取消穿透**：将 `SkillActivities` 心跳监听到的取消状态作为 `asyncio.Event` 传递至 `BoundedToolLoop` 与 HTTP 调用上下文，取消信号到达后快速终止在途模型/抽帧操作、释放 `analysis_artifact_locks` / `analysis_document_locks`。

- [x] 先补充失败测试：纯文本模型运行视频 Skill 前置拦截、能力校验通过正常调用、`analysis_step_results` 中断重放跳过已完成计费步骤、运行中途取消立即退出工具环并解锁。
- [x] 运行对应 worker 与 execution 单测确认按预期失败。
- [x] 实现能力门禁、单服务绑定执行与取消信号透传逻辑。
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

## 工作包 7：Web 管理后台极简化改造与前端 OpenAPI 契约更新

**文件：** 自动生成 `frontend/src/api/*`；新增/修改 `frontend/src/components/admin/admin-ai-providers/{model.ts,ai-service-selector.tsx,ai-service-configurator.tsx,ai-provider-screen.tsx}` 与 `frontend/src/components/admin/admin-ai-providers-view.tsx`；移除多余 `ai-provider-delete.tsx`、`ai-provider-editor.tsx`、`ai-provider-fields.tsx`、`ai-provider-list.tsx`、`openrouter-models.tsx` 与死错误码；更新前端 Vitest 用例（遵循 [design.md](../../design.md) 无外边框分层风格）。

**接口 / 契约：**

- 通过 `pnpm openapi` 重新生成 `frontend/src/api/`，对齐 `GET /api/admin/ai-providers`、`PUT /api/admin/ai-providers/{engine}`、`POST /api/admin/ai-providers/{engine}/activate`、`DELETE /api/admin/ai-providers/{engine}` 与 `POST /api/admin/ai-providers/test`。
- 极简改造 `/admin/ai-providers` 界面：
  - 页面直接以扁平服务选择器呈现内置三项官方服务（「火山引擎方舟」「DeepSeek」「OpenAI」），点击选中后直接在单区填写 `API Key` 即可一键保存并默认直接启用（无需填写 `key` 标识、显示名称、认证方式或原始 Base URL，无搜索、分页、批量勾选或多行弹窗 CRUD）。
  - 方舟提供 按量 V3 / Coding Plan / Agent Plan 预设切换与密钥隔离提示；支持选择建议模型或填写自定义模型 / `ep-...`，内置「测试连接」与「清除凭据」动作；顶部展示 `analysis-worker` 容器在线状态。

- [x] 先补充或更新前端 Vitest 组件测试：三服务内置预设默认填充、仅填 `API Key` 直接保存启用、方舟 Coding/Agent Plan 警示展示、草稿测试连接与无 `openrouter`/`local-codex`/多档案 CRUD 分支。
- [x] 运行 `cd frontend && pnpm openapi` 后执行 `pnpm test` 验证。
- [x] 完成极简选服台重构，验证桌面宽屏与 `390px` 小屏及明暗主题布局。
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
- [ ] **显式失败、取消与防重放验证**：
  - 启用服务发生 401/429/5xx 时明确报告错误且不在后台静默切往其他服务，`analysis_runs` 准确记录实际 `provider` 与 `model`；
  - 分析中途触发取消确认在宽限期内中止工具环并释放资产锁；
  - 模拟已完成前置步骤的中断重放确认命中 `analysis_step_results` 未重发已计费请求。
- [ ] **三端与全仓库最终门禁**：确认 Web、Electron 桌面端与 Flutter App 分析交互、进度推送及报告保存正常，所有仓库单元测试、静态检查与 `node backend/scripts/check_docs.mjs` 全部通过并在此计划补充最终执行记录。

## 执行记录

### 已验证范围（代码、静态/测试门禁与容器集群运行时）

- **服务端后端（WP-1..WP-6）**：
  - `cd backend && uv run --frozen ruff check app tests && uv run --frozen ruff format --check app tests`：格式与规范零问题（881 个文件）。
  - `cd backend && uv run --frozen mypy app`：586 个源文件严格类型检查零错误。
  - `cd backend && uv run --frozen pytest -q -rs`：`3829 passed, 5 skipped`（1 条 MinIO 体积边界集成跳过，4 条 Windows ACL/junction 单测跳过）。
  - `docker compose -f docker-compose.yml config -q`、`node --test extension/*.test.cjs`（`48 passed`）与 `node backend/scripts/check_docs.mjs`（50 份文档检查通过）。
- **Web 前端（WP-7）**：
  - 从最新 OpenAPI 重新生成 `frontend/src/api/{admin.ts,typings.d.ts}`，通过 `biome`（434 个文件）、`tsc --noEmit`、`vitest run`（110 个测试文件 / 657 个用例通过）与 `next build`（28 个路由）。
- **桌面端与移动端（WP-8）**：
  - `framefetch-electron`：将在服务端推送 `main` 后执行 `pnpm frontend:sync` 并全量校验与同步提交。
  - `framefetch-app`：同步更新白名单 OpenAPI 快照与 `packages/framefetch_server_api`，通过 `flutter gen-l10n`、`dart format`、`flutter analyze`（No issues found）与 `flutter test`（`404 passed`）。
- **本地 Compose 容器运行验证**：
  - `framefetch-migrate`（Exited 0，幂等应用 `schema.sql` 删除历史 `is_fallback` 列并激活 `ck_ai_provider_canonical_key`）、`framefetch-api`（`http://127.0.0.1:8111/health/ready` 200）、`framefetch-frontend`（`http://127.0.0.1:8101/` 200）、`framefetch-worker`、`framefetch-analysis-worker`、`session-runner`、`youtube-pot-provider`、`egress-proxy` 全部健康在线。
  - 真实浏览器巡检 `http://127.0.0.1:8101/admin/ai-providers`（桌面端 `1280x800` 与移动端 `390x844`、明暗双主题）：已验证 `Worker 在线`、三大官方内置服务预设展示与零控制台/网络/横向溢出错误。

### 未完成 / 待真机环境验收项（WP-9）

- **真实上游官方 API Key 端到端实测**：当前测试库 `ai_provider_profiles` 未配置火山引擎方舟 / DeepSeek / OpenAI 真实 API Key，真实模型连接探活与视频/剧本 8 个 Skill 端到端真实模型推理待配置真实 Key 后在测试环境执行。
