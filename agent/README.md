# 帧取 Agent

`agent/` 提供两个 Node 24 入口。NestJS 管理启动与关闭，Fastify 处理内部请求。下载、导入、文件交付和知识站均可独立运行。

| Compose 角色 | 入口 | 可访问的资源 |
| --- | --- | --- |
| `analysis-worker` | [分析消费](src/main.ts) | Kafka 分区、业务库、任务授权的对象、渠道密钥、网关只读挂载 |
| `model-gateway` | [Pi 网关](src/gateway.main.ts) | 私有 Unix Socket、固定的官方服务、单次请求授权 |

## 运行与检查

在仓库根目录按[启动说明](../README.md#快速开始)复用现有基础设施。在生产环境同时指定原有环境文件和生产覆盖文件。下列命令用于开发环境。

```sh
docker compose build analysis-worker
docker compose up -d model-gateway analysis-worker
docker compose exec analysis-worker node -e "fetch('http://127.0.0.1:3100/health/ready').then(r=>console.log(r.status))"
```

分析镜像通过 Compose 的附加构建上下文复用媒体工具、业务依赖和网关编译产物。启用 `ANALYSIS_ENABLED` 时，API 和分析角色使用同一把独立的 `AI_PROVIDER_ENCRYPTION_KEY`。更换前按[核对流程](../workspace/content/07-AI分析/plan/01-官方模型接入实施计划.md#存量部署的密钥切换)检查在途任务和历史密文。未启用或未配置密钥时只提供进程存活探针，不连接 Kafka 或数据库。

内部地址 `127.0.0.1:3100` 只在容器内可见。`/health/live` 检查进程，`/health/ready` 需要已分配分区、业务库可用、心跳已登记、网关可达。就绪检查不发起模型请求。

## 分析消费与回执

[KafkaJS 消费者](src/consumer.ts)接管 `framefetch.analysis.workers`，从原有提交位置读取 `framefetch.analysis`。消息仅携带正式信封与任务引用。[预检](src/preflight.ts)在同一 PostgreSQL 快照内核对原始 Outbox、任务和运行。非法引用只向死信主题写入原因、分区与位点。旧代次与取消任务不执行。

[分发器](src/analysis.ts)每次通过标准输入交给固定的[领域执行入口](../backend/app/workers/analysis/main.py)一个引用。子进程没有 Kafka 消费权。任务领取、续租、材料读取、步骤预算和结果回执共用既有[分析 Harness](../workspace/content/07-AI分析/design/02-分析Harness设计.md)。过期租约只对账，调用结果未知时停止。撤销分区或停机时取消在途执行。

提交下一位点前复核终态，或核实报告版本与发布事件已经同时落库。普通 Worker 完成报告导出。Prisma 只写本实例可用性记录，表结构由 [schema.sql](../backend/sql/schema.sql) 维护，禁止对局部映射运行 db push、迁移或重置。

## Pi 私有模型网关

只有网关能写入 `/run/framefetch/gateway.sock`。管理端通过 `POST /internal/probe` 探测渠道，分析通过 `POST /internal/turn` 执行单轮推理。[渠道表](src/profiles.ts)固定三种方舟套餐、DeepSeek 和 OpenAI 官方端点。[Pi 单轮执行器](src/step.ts)创建独立上下文。请求者不能指定 URL、任意参数或授权之外的工具。网关按请求使用凭据，不接收数据库配置、加密主密钥或宿主认证目录。中断后禁止自动切换渠道或重发。

## 本地验证

在本目录使用 Node 24 运行以下命令。

```sh
npm ci --ignore-scripts
npm run build
npm test
npm run test:db
```

最后一项从根目录 `.env` 取得本机 PostgreSQL 配置，仅在单连接的会话临时表复制字段，验证代次、取消、过期租约和发布回执。并发领取与计费预约见[隔离库测试](../backend/tests/integration/test_original_skill_execution.py)。
