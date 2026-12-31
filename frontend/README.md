# Framefetch 前端

使用 Node.js 24 和 pnpm 12.4.2。官方 create-next-app 16.5.3 生成 Next.js App Router 工程，启用 TypeScript、Tailwind CSS、ESLint、`src/` 和 `@/*`。

首页留空。全局样式使用 shadcn/ui 的 Radix Nova Neutral、Geist Sans 和 Geist Mono。明暗主题跟随系统。组件沿用 Vercel 的交互规范，手写 TypeScript 遵循 Google 风格，按功能划分模块并显式声明依赖。设计说明位于知识库「09 · Web体验」的「前端工程」专题。

## 本地检查

在本目录执行 `pnpm install --frozen-lockfile`。使用 `pnpm dev` 开发，`pnpm check` 检查代码、类型、格式、生成差异、单元测试与生产构建。构建后执行 `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser`，使用本机 Chrome 检查桌面和窄屏主题。

## 接口与组件

`pnpm openapi:generate` 和 `pnpm openapi:check` 默认使用 `tests/fixtures/openapi.json`，仅生成或比对 `tests/generated/`。指定 `OPENAPI_SCHEMA_PATH` 为已审查的后端本地 JSON 文件时，目标切换到 `src/api/generated/`。缺少响应字段或 MP4 声明时应先修订后端契约。禁止手工修改生成文件。

Axios 传输测试只访问本机临时服务。assistant-ui 的 Thread 仅在隔离测试中挂载，不接入模型。
