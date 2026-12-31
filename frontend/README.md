# Framefetch 前端

使用 Node.js 24 和 pnpm 12.4.2。基于 create-next-app 16.5.3 生成的 Next.js App Router 工程，使用 TypeScript、Tailwind CSS、ESLint、`src/` 和 `@/*`。

## 页面

- `/` 是公开首页。预览标有「示例」，不会读取或创建任务。
- `/workspace` 的顶部工具栏可切换「新建下载」「查询任务」并控制自动刷新。提交受理后请复制编号。默认每 4 秒查询一次当前排队或处理中的任务，隐藏页面、切换页签或查询中断时暂停。关闭自动刷新后仍可手动查询。「上次更新」取自浏览器收到有效响应的时间。刷新页面后可凭编号找回结果。
- `/login` 是单人自托管实例的口令入口。设置访问口令后才显示，退出会撤销当前会话。工作台不保存链接、编号和任务结果到浏览器存储，手动选择的外观偏好单独保存。

首页和工作台共用 Geist 语义色、Geist Sans、Geist Mono 和 shadcn/ui 官方 Radix Nova 组件。跟随系统是默认外观。具体布局、组件和验收见[页面视觉与交互设计](../workspace/content/docs/09-Web体验/design/03-页面视觉与交互设计.md)。

## 本机启动

在本目录执行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。默认打开 [本机首页](http://127.0.0.1:3000)，可通过 `pnpm dev --port 32121` 指定其他空闲端口。构建后可运行 `pnpm start`。

| 服务端环境变量          | 行为                                                                                     |
| ----------------------- | ---------------------------------------------------------------------------------------- |
| `FRAMEFETCH_API_ORIGIN` | 下载服务的源地址，默认 `http://127.0.0.1:18111`。由 Next.js 服务端访问，浏览器只请求本站 |
| `FRAMEFETCH_ACCESS_KEY` | 非空时启用个人工作台口令。由部署者在服务端私下设置高强度随机值。留空时仅在可信本机使用   |

开发和启动脚本默认监听回环地址。无口令时的本机主机名检查依赖此监听范围，不应对外转发。口令模式使用 HttpOnly Cookie 和进程内会话，12 小时到期，服务重启后需重新登录。仅适合单实例、单人使用。后端和对象存储应保持私有，跨设备访问应使用 HTTPS。多人账号、逐任务授权和生产部署需要单独设计。

## 组件与接口

- `src/features/` 按访问、首页展示和下载流程划分职责。手写 TypeScript 遵循 Google 风格，依赖方向和工程检查见[前端工程设计](../workspace/content/docs/09-Web体验/design/02-前端工程设计.md)。
- `src/components/ui/` 从 shadcn/ui 官方 Radix 注册表添加。光影、景深、入场和状态反馈来自 [React Bits 注册表](https://reactbits.dev/r/registry.json) 的 TS + Tailwind 版本，保留[原许可](src/components/react-bits/LICENSE.md)。首页使用 Threads 和 Gradient Waves 的静帧。工作台只用 Status Mark 反馈请求和任务状态，图形加载失败或减少动态效果时仍有文字提示。
- `pnpm openapi:generate` 默认只从 `tests/fixtures/openapi.json` 生成测试客户端。传入已审查的本地 `OPENAPI_SCHEMA_PATH` 才更新 `src/api/generated/`。默认的 `pnpm openapi:check` 比对测试和业务两套产物。
- 通过 Umi OpenAPI 生成提交与查询函数，使用 Axios 传输 JSON。Next.js 仅转发下载服务的提交、状态查询、文件领取。MP4 用浏览器原生下载和流式响应，页面不把发起领取当成保存成功。

更新后端公开契约时，从仓库根目录使用已准备好的后端环境导出下列快照。先审阅接口、字段和媒体类型，再生成客户端。不要手工改生成目录。

```sh
(cd backend && .venv/bin/python -c 'import json; from app.main import app; print(json.dumps(app.openapi(), ensure_ascii=False, indent=2))') > frontend/openapi/downloads.json
cd frontend
pnpm exec prettier --write openapi/downloads.json
OPENAPI_SCHEMA_PATH=openapi/downloads.json pnpm openapi:generate
pnpm openapi:check
```

## 本地检查

在本目录执行 `pnpm check` 检查 ESLint、类型、格式、生成差异、单元测试与生产构建。构建后执行 `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser`。浏览器测试使用本机临时站点和隔离响应，不连接日常下载队列。assistant-ui 的 Thread 只在隔离测试中挂载，不接入模型。下载服务联调、外部平台抓取和实际文件验收各自记录证据。
