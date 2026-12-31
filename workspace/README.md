# 帧取知识库

基于 [Fumadocs](https://fumadocs.dev/docs) 官方 Next.js + MDX 脚手架。阅读从[领域索引](content/docs/index.mdx)开始，另见[产品全景](content/docs/architecture.md)与[评审指南](content/docs/project.md)。

## 本地运行

使用 Node.js 24 和 package.json 指定的 pnpm。在 workspace 目录执行 `pnpm install --frozen-lockfile` 和 `pnpm dev`，打开[本机知识站](http://127.0.0.1:8130/docs)。

## 本地检查

- `pnpm test` 检查文档链接、目录和验收覆盖。
- `pnpm check` 另做类型检查与生产构建。构建后可用 `pnpm start` 预览，先停止占用同一端口的开发服务。
- 本机有 Chrome 时，在预览运行期间执行 `uv run --with playwright --with pytest pytest tests/test_browser.py`。使用其他端口时设置 `FRAMEFETCH_WORKSPACE_TEST_PORT`。

## 编写文档

正文放在 `content/docs`，通过页头的 `title` 和 `description` 定义标题与描述。用 `meta.json` 排序。同级或下级文档链接以 `./` 开头，上级使用 `../`。搜索、目录和 Markdown 阅读由 Fumadocs 生成。
