# Framefetch 前端

使用 Node.js 24 和 pnpm 12.4.2。基于 create-next-app 16.5.3 生成的 Next.js App Router 工程，使用 TypeScript、Tailwind CSS、ESLint、`src/` 和 `@/*`。

## 页面

- `/` 是公开首页。预览标有「示例」，不会读取或创建任务。
- 在 `/workspace` 的「新建下载」中粘贴单条链接或带文案的分享。浏览器只回填识别出的地址，点击「开始下载」才提交。无法确定唯一目标时，请单独粘贴作品页地址。
- 开启自动刷新并停留在当前页时，每 4 秒查询排队或处理中的任务。首次确认文件就绪时，浏览器会尝试领取一次。请查看下载列表，未开始时可点击「保存 MP4」。
- 受理后请复制编号。隐藏页面、切换页签、关闭自动刷新、查询中断或刷新页面会取消本次自动领取。返回后可凭原编号查询并手动领取。查询和重领均不会新建任务。
- `/login` 是单人自托管实例的口令入口。设置访问口令后才显示，退出会撤销当前会话。工作台不保存链接、编号和任务结果到浏览器存储，手动选择的外观偏好单独保存。

首页和工作台共用 Geist 语义色、Geist Sans、Geist Mono 和 shadcn/ui 官方 Radix Nova 组件。跟随系统是默认外观。具体布局、组件和验收见[页面视觉与交互设计](../workspace/content/docs/09-Web体验/design/03-页面视觉与交互设计.md)。

## 本机启动

在本目录执行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。默认打开 [本机首页](http://127.0.0.1:3000)，可通过 `pnpm dev --port 32121` 指定其他空闲端口。构建后可运行 `pnpm start`。

| 服务端环境变量                        | 行为                                                                                     |
| ------------------------------------- | ---------------------------------------------------------------------------------------- |
| `FRAMEFETCH_API_ORIGIN`               | 下载服务的源地址，默认 `http://127.0.0.1:18111`。由 Next.js 服务端访问，浏览器只请求本站 |
| `FRAMEFETCH_ACCESS_KEY`               | 非空时启用个人工作台口令。由部署者在服务端私下设置高强度随机值。留空时仅在可信本机使用   |
| `FRAMEFETCH_IMPORT_KEY`               | 可选的私有导入密钥。默认关闭。须匹配后端，并与登录口令不同                               |
| `FRAMEFETCH_SINGLE_OWNER_HISTORY_KEY` | 单人实例最近下载的独立服务密钥。仅转发到回环地址。                                       |

仅在下载库专属于一个人的情况下启用「最近下载」。用 `openssl rand -hex 32` 生成独立密钥，在 Next.js 服务端和 API 进程设置相同值。Compose 从根目录环境变量传入 API。不要复用口令或导入密钥。服务重新加载配置后，新建下载页按首次入队时间显示最近四条，包含失败任务。未配置时隐藏卡片，仍可按编号查询。切勿在多人共用的下载库上开启。

开发和启动脚本默认监听回环地址。无口令时的本机主机名检查依赖此监听范围，不应对外转发。口令模式使用 HttpOnly Cookie 和进程内会话，12 小时到期，服务重启后需重新登录。仅适合单实例、单人使用。后端和对象存储应保持私有，跨设备访问应使用 HTTPS。多人账号、逐任务授权和生产部署需要单独设计。

## 本人单文件导入

1. 先核对[后端结构和配置](../backend/README.md#本人单文件导入)。在 `frontend/.env.local` 或 Next.js 服务端环境中，设置独立的工作台口令 `FRAMEFETCH_ACCESS_KEY` 和服务密钥 `FRAMEFETCH_IMPORT_KEY`。可用 `openssl rand -hex 32` 分别生成。导入密钥须和根目录 `.env` 的同名值一致，请勿复用口令或改成 `NEXT_PUBLIC_` 变量。保管好原密钥，更换会切换素材归属。
2. 私有导入只向回环地址转发。若使用非默认端口，将 `FRAMEFETCH_API_ORIGIN` 设为 `http://127.0.0.1:<API_PORT>`，替换为本机实际端口。更新配置后重启服务。工作台只需要这三个变量，无需数据库、对象存储或平台账号凭据。
3. 登录后进入「导入视频」，也可从失败回执点「导入已有 MP4」。选择一份本人有权处理的 MP4，预览并确认。暂停、刷新或断网后，24 小时内重选并确认同一文件即可续传。已就绪的同一文件可直接领取。删除后停止新的领取。
4. 原下载回执保留失败原因。本人导入不绑定原链接，不接受整包归档。查看浏览器扩展的三站指引无需开启导入或配对。

## 组件与接口

- `src/features/` 按访问、首页展示、下载和本人导入划分职责。手写 TypeScript 遵循 Google 风格，依赖方向和工程检查见[前端工程设计](../workspace/content/docs/09-Web体验/design/02-前端工程设计.md)。
- `src/components/ui/` 从 shadcn/ui 官方 Radix 注册表添加。光影、景深、入场和状态反馈来自 [React Bits 注册表](https://reactbits.dev/r/registry.json) 的 TS + Tailwind 版本，保留[原许可](src/components/react-bits/LICENSE.md)。首页使用 Threads 和 Gradient Waves 的静帧。工作台只用 Status Mark 反馈请求和任务状态，图形加载失败或减少动态效果时仍有文字提示。
- 在 `frontend` 运行 `pnpm exec openapi2ts`。参考 [Umi OpenAPI 官方说明](https://github.com/chenshuai2144/openapi2typescript)，CLI 自动加载 `openapi2ts.config.ts`，默认读取 `http://127.0.0.1:18111/openapi.json`。可通过环境变量 `FRAMEFETCH_API_ORIGIN` 指定已启动的下载服务，或用 `OPENAPI_SCHEMA_PATH` 指向受信任的临时 JSON 绝对路径。
- 生成结果保留在 `src/api/generated/`，供应用和测试共用。核对生成日志和 Git 差异后执行 `pnpm check`。提交和查询通过 Axios 传输 JSON，MP4 由浏览器原生下载。缺少响应字段或文件媒体类型时先核对运行中的后端版本，禁止手改生成代码。
- 契约快照、测试报告和缓存不进仓库。测试使用本机临时 HTTP 服务，不调用日常下载队列。

## 本地检查

在本目录执行 `pnpm check` 检查 ESLint、类型、格式、单元测试与生产构建。构建后执行 `PLAYWRIGHT_CHANNEL=chrome pnpm test:browser`。浏览器测试使用本机临时站点和隔离响应，不连接日常下载队列。assistant-ui 的 Thread 只在隔离测试中挂载，不接入模型。下载服务联调、外部平台抓取和实际文件验收各自记录证据。
