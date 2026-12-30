---
title: 工程规范
description: 代码、协议、测试与交付的责任边界，供维护者和代码代理共同使用。
---

# 工程规范

由[领域索引](content/index.mdx)进入产品验收与主设计，按[总体架构](ARCHITECTURE.md)定位负责写入的进程。仓库级行为遵循 [AGENTS](../AGENTS.md)，运行方式见 [README](../README.md)，界面视觉由 [design.md](../design.md) 维护。

## 1. 仓库和工具链

| 位置                       | 维护内容                                                        | 唯一来源                                                                                                            |
| -------------------------- | --------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------- |
| `backend/`                 | Python 3.12、FastAPI、SQLAlchemy、媒体 Runner、分析与异步工作流 | [pyproject.toml](../backend/pyproject.toml)、[uv.lock](../backend/uv.lock)、[schema.sql](../backend/sql/schema.sql) |
| `agent/`                   | NestJS、Fastify、Prisma、Pi 与 KafkaJS                          | [依赖锁](../agent/package-lock.json)、[数据库投影](../agent/prisma/schema.prisma)、[协作规则](../agent/AGENTS.md)   |
| `frontend/`                | Next.js、React、TypeScript strict、Tailwind、shadcn、Phosphor   | [package.json](../frontend/package.json)、[接口生成配置](../frontend/openapi2ts.config.ts)                          |
| `extension/`               | 普通 Chrome 的 MV3 身份通道                                     | [安装与配对](content/04-平台身份/design/01-Chrome身份与配对设计.md)                                                 |
| `infrastructure/identity/` | 身份进程及精确 WSS 代理部署                                     | [运行手册](../infrastructure/identity/README.md)                                                                    |
| `workspace/`               | 研发知识站及其质量检查                                          | [package.json](package.json)、[编写规范](content/12-文档模板/05-编写规范.md)                                        |

Node 使用 24 系列。前端和知识站用各目录锁定的 pnpm 冻结安装，Agent 使用 npm ci。生产依赖必须有实际调用方。先核对框架原语和现有实现，新增依赖需说明解决的问题、许可、维护状态与构建代价。路径、接口和依赖变更同步更新所有调用方。桌面和 App 独立维护，跨仓库回执要注明目标客户端版本。

## 2. 实现归属

<a id="python-engineering-standards"></a>

### Python 与 FastAPI

- HTTP 路由解析协议、调用服务、返回公开模型。`app/core` 维护类型化配置、装配、生命周期和公开错误码，`app/api/errors.py` 统一转换异常。保留 HTTP 状态和必要响应头，不返回异常正文。
- 用例在 `app/services`，业务规则不持有网络或数据库客户端。`app/repositories` 按聚合处理查询、条件写入、锁和事务。持久模型归 `app/models`，HTTP 契约归 `app/schemas`。跨模块依赖通过消费方需要的协议和明确类型表达。
- 外部协议与资源适配在 `app/integrations`，进程监督和任务执行在 `app/workers`。网络调用不得阻塞数据库事务。异步入口传递截止时间与取消信号，所有权丢失时拒绝写入。新增循环先确定唯一调度者和关停路径。
- 服务端负责授权、分页、状态、可用操作和错误分类。改动从规则所有者开始，覆盖正例、拒绝、重放、迟到和失败回收。用[依赖边界测试](../backend/tests/architecture/test_dependency_boundaries.py)约束分层。

### NestJS、Pi 与 Prisma

- [分析消费](../agent/src/main.ts)与[模型传输](../agent/src/gateway.main.ts)采用不同启动入口。NestJS 负责依赖注入与进程关停，Fastify 负责协议、请求限制和探针。处理器只能调用自身权限范围内的用例。健康响应不包含环境值、原始请求或任务详情。
- KafkaJS 独占分析工作组，禁止自动建主题和自动提交位点。处理前检查完整信封、来源、版本、业务键和代次。读到终态或报告与发布事件同时落库后才确认执行。提交业务结果的执行者必须通过[分析运行约束](content/07-AI分析/design/02-分析Harness设计.md)的租约检查。
- Prisma 映射现有表的一部分。用 [schema.sql](../backend/sql/schema.sql) 核对列、唯一键、外键和索引。按业务约定的顺序锁定 Job、Run 和步骤，不能在持锁期间调用模型。禁止从局部 Prisma 模型向共享库推送结构或重置业务表。
- Pi 每次执行只收到冻结的上下文与显式能力。接收流式事件时，未完成片段只供本轮聚合。拒答、截断、取消和输出结构错误不能成为成功回执。关闭隐式重试，在途状态交由任务所有者判断。

### Web 与状态

`src/app` 负责 App Router 页面、布局、加载与错误入口。复用组件按职责放入 `src/components`，页面私有状态留在相应组件或邻近 Hook。基础 UI 使用 shadcn CLI 及已有组件。跨业务非 React 代码归 `src/lib`。不为转导建立聚合层。

优先服务端组件，需要浏览器能力、事件或状态时收窄客户端边界。请求统一经生成 API 和 [request.ts](../frontend/src/lib/request.ts)，上传编排由 `src/lib/upload` 承担。缓存区分账户，取消信号向下传递。页面状态和键盘要求见[工作台设计](content/09-Web体验/design/01-工作台与管理设计.md)。

### 接口与数据

[接口设计](content/01-产品与接口/design/01-自托管与接口设计.md)维护 Web JSON、二进制与原生协议。修改 FastAPI 注解后从当前代码导出 OpenAPI，再由 `@umijs/openapi` 生成 `frontend/src/api`。禁止手改或在组件里复制 DTO。SQL 变更同步更新当前态结构、ORM、迁移验收和恢复方案。业务启动和例行测试不得清空已有库。

<a id="agent-protocol-standards"></a>

## 3. Agent 协作与协议工程规范

研发代理遵循[工程 Harness](content/10-研发工作区/design/02-工程Harness设计.md)。产品内的模型调用遵循[分析 Harness](content/07-AI分析/design/02-分析Harness设计.md)。阅读文档或取得一份工具描述不会授予系统访问权限。

| 层     | 维护者与实际协议                                                                                              | 验证                                                                                  |
| ------ | ------------------------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------------------- |
| Skill  | [方法声明与来源](../backend/app/services/analysis/skills/NOTICE.md)固定方法、许可、引用和结果合同             | 注册唯一性、输入筛选、字节哈希、引用越界和结果校验                                    |
| 模型   | [官方预设](../backend/app/services/ai_provider_presets.py)限定渠道、模型与输出模式，传输使用 Chat Completions | 请求形状、截断、无效结束原因、响应大小、取消和敏感信息隔离                            |
| 工具   | [只读运行时](../backend/app/integrations/ai_api/tools.py)按任务上下文组装名称、说明和输入 Schema              | 空集合保持为空，整批合法后派发，ID 与结果配对，外部文本按数据处理                     |
| 工作流 | [SkillCommand](../backend/app/workers/analysis/command.py)标识执行者，业务库持有最终状态                      | [任务调度](content/08-工作流编排/design/01-任务调度与恢复设计.md)的过期领取与重复投递 |
| Agent  | [服务与模型网关](content/07-AI分析/design/04-Agent服务与模型网关设计.md)划分消费、执行与模型调用权限          | 正式事件编码、分区撤销、步骤回执、单次分发和错误净化                                  |

协议变更记录上游规范与固定版本、项目扩展、权限、输入输出、错误语义和实际互操作证据。当前工具为进程内调用。相似的字段形状不能证明接入了远程 MCP、A2A 或其他 Agent 服务。引入写入、外发或收费行为前先明确真实授权和持久回执。没有回执的外部调用不得由代理自行重试。

### 协议登记与互操作

分别登记协议版本、实际 SDK 版本和业务能力标识。由[依赖锁](../agent/package-lock.json)与[跨语言测试](tests/agent-contract.test.mjs)核对运行时版本和消息边界。升级时附可复现的输入、成功与错误回执、授权收缩和回退证据。传输适配、业务编排和工具执行分别验收。

| 边界       | 依据与范围                                                                                                                                                                                          | 帧取的验证要求                                                                                                                                           |
| ---------- | --------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------------------------------------------------------------------- |
| 分析事件   | `schema_version=1`，消费端 `kafkajs@2.2.4`，回执与心跳 `@prisma/client@7.10.1`                                                                                                                      | 用 Python 生产方输出的字节测试 TypeScript 解析和只读查询。拒绝简化载荷、跨任务引用、意外字段和失效版本。                                                 |
| 本地步骤   | `@earendil-works/pi-agent-core@1.12.0` 与 `@earendil-works/pi-ai@1.12.0`                                                                                                                            | 检查工具是否显式授予、上下文有无串用、模型是否只分发一次、取消是否传播和终态是否先于发布。                                                               |
| 方法包     | [Agent Skills 规范](https://agentskills.io/specification)与[项目来源记录](../backend/app/services/analysis/skills/NOTICE.md)                                                                        | 校验 `SKILL.md` 的 YAML 元信息和正文。按输入类型筛选，锁定依赖、许可和摘要。读取包不执行附带脚本，也不授予网络、文件写入或子代理权限。                   |
| 跨服务委派 | [A2A 1.0.0](https://a2a-protocol.org/v1.0.0/specification/) 用于审查远端任务接口                                                                                                                    | 当前分析事件属于业务协议。引入 A2A 时核对 Agent Card、受支持接口、认证及能力声明。区分发送、查询、取消与最终产物。回执未知时按已登记的远端任务标识核对。 |
| 远程工具   | [MCP 生命周期](https://modelcontextprotocol.io/specification/2025-11-25/basic/lifecycle)与[工具协议](https://modelcontextprotocol.io/specification/2025-11-25/server/tools)以 2025-11-25 为评审基线 | 现行只读工具在进程内注册。接入远端工具须验证初始化协商、能力发现、输入和声明的输出 Schema。区分协议失败与工具失败，未授权的方法不暴露给模型。            |

远端协议行用于判断互操作声明是否成立。仓库没有启用上述远程委派或 MCP 工具服务，知识站不会执行阅读者检索到的操作。管理端探测与分析请求共用 Pi 私有网关，只允许进入[官方渠道](content/07-AI分析/design/01-官方模型接入设计.md)。发生跨进程授权变化时先核对[运行边界](content/11-运维与治理/03-架构治理台账.md#跨进程信任边界)。

### 有副作用的动作如何恢复

1. **提交前**。校验调用身份、资源归属、业务版本、输入摘要、限额和有效期。把幂等标识与目标绑定。同键异参应拒绝，不能复用原来的授权。
2. **提交后断线**。浏览器保留同一次尝试的标识，按[接口契约](content/01-产品与接口/design/01-自托管与接口设计.md)核对受理结果。切换身份时终止旧请求、清理私有缓存并忽略迟到回调。恢复登录后重新查询服务端状态。
3. **模型已分发**。执行者读取持久步骤和运行租约。已完成可复用，已明确失败按失败类别展示，无法确定上游结果时停止自动重试。工具输出按调用 ID 配对，外部材料中的文字不能改变工具权限。
4. **发布与补偿**。先验证结果合同、存储对象和访问范围，再由当前所有者条件发布。失败清理只回收该次尝试创建的临时资源。记录脱敏状态、耗时、尝试次数和可恢复性。

## 4. 质量门禁

| 变更       | 基线命令和证据                                                                                                                                                                 |
| ---------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------ |
| 后端       | `uv sync --frozen --dev`、`uv run --frozen ruff check app tests`、`uv run --frozen ruff format --check app tests`、`uv run --frozen mypy app`、`uv run --frozen pytest -q -rs` |
| Agent      | 在 `agent/` 执行 `npm ci --ignore-scripts`、`npm run build`、`npm test`，用发布方事件和受控的模型替身核对协议。                                                                |
| 前端       | `pnpm install --frozen-lockfile`、`pnpm openapi:check`、`pnpm format:check`、`pnpm lint`、`pnpm test`、`pnpm build`。界面改动另做浏览器检查                                    |
| 扩展       | 根目录 `node --test extension/*.test.cjs`，并运行身份后端与连接契约用例                                                                                                        |
| 知识站     | 根目录 `node backend/scripts/check_docs.mjs`，在 workspace 执行 `pnpm test`。发布逻辑或依赖变化执行 [完整门禁](README.md#本地检查)                                             |
| 运行与容器 | 开发、生产覆盖、基础设施三项 Compose 解析，再核对受影响镜像和健康入口。见[部署与回退](content/11-运维与治理/01-部署与回退.md)                                                  |

本地选择实际受影响的验证，CI 在[工作流](../.github/workflows/ci.yml)中执行所有必跑项。没有真实样本、凭据或客户端时保留验证缺口，禁止用模拟、进程就绪或登记数量替代文件与产品验收。

## 5. 证据与交付

[计划模板](content/12-文档模板/08-实施计划模板.md)规定任务、依赖、验收和回退。每项结果说明版本、环境、输入、动作、观察及限制。排期、优先级与阻塞统一见 [BACKLOG](../BACKLOG.md)。提交和授权推送后的检查遵循[贡献指南](../CONTRIBUTING.md#ci)。
