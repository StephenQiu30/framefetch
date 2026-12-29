# 知识库维护

从[领域索引](content/index.mdx)找到主责模块。改动前读对应 PRD、主设计、需求和计划。工程规则见 [PROJECT](PROJECT.md)，发布边界见 [ARCHITECTURE](ARCHITECTURE.md)，写作规则见[编写规范](content/12-文档模板/05-编写规范.md)。

1. 需求维护 SRS，设计写决定、数据和失败路径，PRD 定义可见验收，计划给出真实动作和证据。设计声明 owner、status，PRD 指定一个主设计，计划指定一个主 PRD。保留稳定编号和确认，进度与阻塞只改根 [BACKLOG](../BACKLOG.md)。
2. 导航、原文、搜索和模型阅读共用一份内容。新增正文同步更新目录的 meta.json 和领域索引。普通文章使用 Markdown，只有领域索引用 MDX。禁止收录密钥、聊天记录、个人配置、工具快照和原始模型输入输出。
3. 从仓库根执行 `node backend/scripts/check_docs.mjs`，本目录执行 `pnpm test`。发布链路变化执行 [完整检查](README.md#本地检查)，分别验证真实搜索、原文、模型目录、图表、窄屏与键盘。知识站不能启动业务任务。
