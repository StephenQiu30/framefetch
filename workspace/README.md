# 帧取知识库

[领域索引](content/index.mdx)按中文业务领域组织需求、设计、产品验收和实施计划。先读[总体架构](ARCHITECTURE.md)和[工程规范](PROJECT.md)，再按[编写规范](content/12-文档模板/05-编写规范.md)维护正文。

## 本地阅读

在仓库根目录单独启动知识站，不会启动帧取 API、业务 Worker 或数据库。

```sh
docker compose up -d --build --wait workspace
```

打开 [本机知识站](http://127.0.0.1:8130/docs)。停止时只运行 `docker compose stop workspace`。直接开发使用 Node 24，在本目录执行 `pnpm install --frozen-lockfile` 和 `pnpm dev`。开发与容器使用同一回环端口，择一启动。

## 本地检查

本机验证生产版本时，在本目录执行 `pnpm build` 和 `pnpm start`。启动器将同一构建的服务、静态资源和公开文件复制到独立的临时目录。不要直接在 `.next/standalone` 内启动长期进程，下一次构建会清理该位置。只在构建与独立测试成功后切换原服务。

完整检出仓库，在根目录运行 `node backend/scripts/check_docs.mjs`，然后在本目录执行以下命令。跨语言契约测试使用 Python 3.12 标准库，优先读取 `PYTHON` 指定的解释器，其次使用后端虚拟环境或系统 Python。构建、启动和阅读知识站只需要 Node 工具链。

```sh
pnpm install --frozen-lockfile
pnpm lint
pnpm format:check
pnpm types:check
pnpm test
pnpm build
node --test tests/markdown-standalone.test.mjs
```

安装后的整组检查也可用 `pnpm check` 运行。内容测试核对编号、导航、主设计、主 PRD、归属、锚点和代码契约。构建后测试按镜像布局准备静态资源，在临时端口启动独立 Node 进程，核对样式、下载、HTML、搜索、协商、原文与模型索引。浏览器核验步骤见[知识库验收](content/10-研发工作区/prd/01-Fumadocs知识库.md)。

要验证本机已启动的容器，可将 `FRAMEFETCH_WORKSPACE_TEST_PORT` 环境变量设为 `8130`，再运行 `pnpm test:standalone`。该模式只读取回环地址，不启动或停止已有服务。使用与镜像对应的检出版本做逐字节比较。验证结束后清除该变量。

## 浏览器检查

在已有 Chrome 的机器上启动当前版本的知识站，然后从仓库根目录执行下列命令。脚本使用后端已锁定的 Playwright 和独立浏览上下文，不读取个人浏览器资料。

如果默认端口正在提供旧版本，可在另一工作目录构建待验版本，通过 `node scripts/serve.mjs --hostname 127.0.0.1 --port 18130` 启动临时副本。将本次测试的 `FRAMEFETCH_WORKSPACE_TEST_PORT` 设为 `18130`，原文测试与浏览器检查就会读取同一副本。正式入口仍使用 8130。

```sh
uv run --project backend --frozen python workspace/tests/check_browser.py
```

[浏览器脚本](tests/check_browser.py)在 1440px 和 390px 下分别使用明暗主题，逐页检查主标题、图表、正文裁切和页面溢出。另检查键盘焦点、中文检索、跳转、侧栏、原文和图表缩放。复制检查在浏览器内拦截写入，并与当前索引文件比较。第三方阅读动作只核对目标链接，不发出外部请求。

## 读取约定

- `/docs/architecture`、`/docs/project` 对应本目录顶层两份合同。`/docs.md` 返回领域索引原件，任一正文 URL 加 `.md` 返回相应原文。
- `/api/search?query=解析引擎` 检索当前正文。`/llms.txt` 提供按领域分组的链接，`/llms-full.txt` 提供全文。单篇处理结果用 `Accept: text/markdown` 或 `/llms.mdx/docs/architecture.md` 读取。
- 原文保留 Git 相对路径。网页和模型正文中的知识库链接指向 `/docs` 下的阅读地址，其他仓库文件指向 GitHub。代码块内的示例保持原样。
- 阅读站点只发布明确列出的文件，不需要业务登录或模型 Key。仓库规范、服务 README 和代码链接指向 GitHub。原文与模型输出都必须可公开审阅。

站点实现参考 [Glowloom Workspace 16adf54](https://github.com/StephenQiu30/glowloom/tree/16adf54a21e6e5ea1b44427b7fdb1ccc736873ee/workspace)，使用同一作者的 [MIT 许可](../LICENSE)。帧取的业务规则、实现映射、验收与检查单独维护。
