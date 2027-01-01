# 知识库维护

从[领域索引](content/docs/index.mdx)查阅[产品全景](content/docs/architecture.md)与[评审指南](content/docs/project.md)。业务文档保留需求、产品设计和验收标准，避免写入旧项目的代码路径、部署命令或历史通过结论。

1. 专题按 requirement → design → prd → plan 组织。进入实施评审时在本领域 plan 目录补齐同编号计划，未排期不建占位页。保持编号稳定。设计注明 owner、status，链接到需求和验收。验收说明成功、拒绝与恢复场景，并核对质量要求。计划标明 owner、status，回链前三份文档，列出范围、单一职责、状态归属、依赖与验收步骤。跨业务引用公开契约，规则只在归属领域定义一次。
2. 同步维护目录的 meta.json 与领域索引。仅索引使用 MDX。导航、搜索、原文和模型阅读共用同一份正文。禁止收录私有输入、密钥、个人配置或模型原始响应。
3. 在本目录执行 `pnpm test`。导航、发布或依赖变化执行[完整检查](README.md#本地检查)。知识站不能启动业务任务。

<!-- BEGIN:nextjs-agent-rules -->

## This is NOT the Next.js you know

This version has breaking changes — APIs, conventions, and file structure may all differ from your training data. Read the relevant guide in `node_modules/next/dist/docs/` (resolved from this file's directory; in monorepos the `next` package may not be visible from the repo root) before writing any code. Heed deprecation notices.

This block is written and re-added by `next dev` — verify at `node_modules/next/dist/server/lib/generate-agent-files.js`. Removing it from a diff only re-creates the uncommitted change; committing it with your work keeps the tree clean.

<!-- END:nextjs-agent-rules -->
