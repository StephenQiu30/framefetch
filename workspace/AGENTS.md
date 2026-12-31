# 知识库维护

从[领域索引](content/docs/index.mdx)查阅[产品全景](content/docs/architecture.md)与[评审指南](content/docs/project.md)。业务文档保留需求、产品设计和验收标准，避免写入旧项目的代码路径、部署命令或历史通过结论。

1. 每个专题维护 requirement、design 和 prd。保持编号稳定。设计注明 owner、status，链接到需求和验收。验收说明成功、拒绝与恢复场景，并核对质量要求。
2. 同步维护目录的 meta.json 与领域索引。仅索引使用 MDX。导航、搜索、原文和模型阅读共用同一份正文。禁止收录私有输入、密钥、个人配置或模型原始响应。
3. 在本目录执行 `pnpm test`。导航、发布或依赖变化执行[完整检查](README.md#本地检查)。知识站不能启动业务任务。
