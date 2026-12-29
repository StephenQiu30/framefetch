# 后端协作规范

遵循[根规范](../AGENTS.md)、[Python 工程合同](../workspace/PROJECT.md#python-engineering-standards)和[模块说明](README.md)。

- 入口解析 HTTP、校验身份并映射回执。用例编排归 services，仓储拥有数据库事务、条件写入及 Outbox。外部网络调用放在事务之外。按[工作流设计](../workspace/content/08-工作流编排/design/01-任务调度与恢复设计.md)确定唯一执行者。
- API 变更先改注解和 schema，检查业务错误、二进制响应及原生端合同，再按[接口设计](../workspace/content/01-产品与接口/design/01-自托管与接口设计.md)重新生成前端。不要手改客户端。
- Runner 按[解析引擎](../workspace/content/03-链接解析/design/01-解析引擎设计.md)的身份、内容、出口、失败和文件边界执行。模型调用和工具遵守[协议规范](../workspace/PROJECT.md#agent-protocol-standards)与[分析执行](../workspace/content/07-AI分析/design/02-分析Harness设计.md)。
- 在本目录执行 `uv sync --frozen --dev`、Ruff、mypy 和目标 pytest。结构、并发、租约、持久化变更补隔离 PostgreSQL 测试。不能以 Mock 代替真实数据库、平台或供应商回执。
