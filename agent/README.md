# 帧取 Agent

独立 Node 24 服务。NestJS 管理生命周期，Fastify 仅在本机提供健康检查。KafkaJS 使用独立消费组观察分析通知。Prisma 连接现有 PostgreSQL，表结构由 [schema.sql](../backend/sql/schema.sql) 维护。禁止对这份局部映射运行 db push 或迁移。

## 本地运行

在 agent 目录执行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm test
npm start
```

默认监听 127.0.0.1 的 3100 端口，可用 AGENT_PORT 修改。没有配置依赖时，GET /health/live 返回 200，GET /health/ready 返回 503。配置 AGENT_DATABASE_URL 和 AGENT_KAFKA_BROKERS 后使用已有服务，后者为逗号分隔的可信内网地址。目前只支持明文内网 Kafka。不要将配置写入仓库。

观察模式需要已存在的 framefetch.analysis 主题，消费组为 framefetch-agent-observer。消息使用后端统一事件信封，载荷只包含 job_id、run_id、run_no 和 version。观察器只核对任务代次、状态、取消和未确认步骤，统计可随重启清零。它不领取任务、不发布报告、不调用模型。就绪只代表观察链路可用。

npm run test:db 从根目录 .env 取得已有本机 PostgreSQL 配置，使用独占连接和会话临时表。只复制表字段，不复制业务数据。数据库需要允许创建临时表。测试不验证并发锁竞争和完整外键约束。

## Pi 私有模型网关

Compose 中的 `model-gateway` 只启动 [网关入口](src/gateway.main.ts)。管理 API 的目录与测试请求，以及分析 Worker 的推理共用 `/run/framefetch/gateway.sock`。只允许网关写入套接字目录。它只在请求内使用调用凭据，不接收数据库配置、加密主密钥或宿主授权。失败后不直连或重试。观察器的端口和消费组与这个进程无关。

私有接口只允许按预设探测渠道（`POST /internal/probe`）和执行单轮推理（`POST /internal/turn`）。[渠道表](src/profiles.ts)固定三种方舟套餐、DeepSeek 和 OpenAI 官方端点。Agent 构造协议请求并负责截断、超限、取消、单轮调用次数和错误净化。业务 API 及分析端都不能传入目标 URL 或任意上游参数。

## 分析执行

[Analysis.runLeased](src/analysis.ts) 是供持有有效租约的执行者调用的进程内入口。调用方必须从已冻结的服务端配置取得模型、绑定摘要、Skill 和授权材料，传入取消信号。不能从消息或网页直接接受模型配置。当前通过 Pi Gateway 适配方舟、DeepSeek 和 OpenAI 的文本模型，禁用工具和自动重试。Pi 每步创建独立 Agent，模型调用在事务外发生。

[步骤仓储](src/journal.ts) 按任务、运行、步骤的顺序加锁。新步骤登记开始并占用预算。已有成功值可复用，进行中和未知结果停止重发。提交结果前重新检查租约、代次、绑定与取消。此实现仅面向新的文本执行，输入摘要和旧 Python Skill 不通用，切换时必须排空旧运行。不能让两个执行者共同处理同一运行。

## 服务边界

业务 API 继续持有输入冻结、任务状态、Outbox 和报告发布。下载链路不经过 Agent。现有 Python 分析执行者仍在使用，Kafka 通知与 Pi 入口尚未串联。正式接管需要统一领取、续租、密钥读取、步骤输出校验和终态发布，并验证旧运行停止后再启用消费。不要在进程外转发原始模型输出，也不要挂载个人 CLI 认证目录。
