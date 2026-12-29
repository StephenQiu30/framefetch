# 贡献指南

感谢你改进帧取服务端。开始前请阅读 [AGENTS.md](AGENTS.md) 与 [PROJECT.md](workspace/PROJECT.md)；运行方式见 [README.md](README.md)，安全问题按 [SECURITY.md](SECURITY.md) 私下报告。

## 模块

| 目录 | 内容 |
| --- | --- |
| `backend/` | FastAPI、Worker、Runner、当前态 SQL 与 Python 测试 |
| `agent/` | 分析事件观察、受限模型网关、Pi 步骤与 Prisma 映射 |
| `frontend/` | Next.js Web 与生成的 OpenAPI 客户端 |
| `extension/` | Chrome 身份扩展 |
| `workspace/` | Fumadocs 知识站、工程规范、验收与实施计划 |

## 本地检查

后端，从 `backend/` 执行：

```bash
uv sync --frozen --dev
uv run --frozen ruff check app tests
uv run --frozen ruff format --check app tests
uv run --frozen mypy app
uv run --frozen pytest -q -rs
```

在 `agent/` 验证[模型服务边界](workspace/content/07-AI分析/design/04-Agent服务与模型网关设计.md)。以下测试只用本地替身，不读取真实模型凭据。

```bash
npm ci --ignore-scripts
npm run build
npm test
```

在 `frontend/` 检查前端。

```bash
pnpm install --frozen-lockfile
pnpm openapi:check
pnpm format:check
pnpm lint
pnpm test
pnpm build
```

身份扩展测试，从仓库根目录执行：

```bash
node --test extension/*.test.cjs
```

文档，从仓库根目录执行：

```bash
node backend/scripts/check_docs.mjs
```

在 `workspace/` 中使用 Node 24、项目固定的 pnpm 和 Python 3.12。构建后的独立服务检查会使用空闲本机端口。涉及阅读界面的变更还应运行[浏览器检查](workspace/README.md#浏览器检查)。

```bash
pnpm install --frozen-lockfile
pnpm check
```

运行时、依赖或容器变化按[部署与回退](workspace/content/11-运维与治理/01-部署与回退.md)检查开发、生产覆盖和基础设施配置，按影响验证镜像和健康。复用已有基础服务，保留私有环境文件。

## CI

文档按 [Workspace 规范](workspace/AGENTS.md)维护。实现和验证需要可追踪的主设计、产品验收和实施计划，入口见[工程 Harness](workspace/content/10-研发工作区/design/02-工程Harness设计.md)。

[GitHub Actions](.github/workflows/ci.yml) 中的 `Backend tests`、`Agent tests`、`Frontend tests` 和 `Workspace` 覆盖后端、模型服务、生成契约、Web 与知识站。Workspace 会运行身份扩展测试、文档链接和锚点检查、代码规范、类型检查、跨语言事件与工程契约、生产构建及独立服务测试。后端输出因环境或平台限制而跳过的用例及原因。真实平台交付、浏览器和发布演练按改动范围另行验收。

缓存只复用依赖下载，不跳过锁文件安装、代码生成、测试或构建。main 的 CI 按提交 SHA 独立运行；PR 的新提交会取消同一 PR 的旧运行。

每次推送后，检查本次提交对应的运行并等待终态：

```bash
commit_sha=$(git rev-parse HEAD)
gh run list --commit "$commit_sha" --event push --workflow ci.yml --json databaseId,headSha,status,conclusion,url
gh run watch <run_id> --exit-status --interval 30
gh run view <run_id> --json headSha,status,conclusion,jobs
```

`<run_id>` 取自列表中的本次推送。确认 `headSha` 与 `commit_sha` 相同，且全部必跑 Job 为 `success`，才报告通过；没有运行、进行中、取消或跳过均不算通过。失败时读取 `gh run view <run_id> --log-failed`，修复后重新检查新 SHA。当前提交验证完成后再推进下一次提交；多个本地提交一次推送只会检查最终提交。

## 提交规范

每个可独立说明、验证和回滚的小任务对应一个提交。提交信息使用 Conventional Commits，类型与作用域为小写英文，描述为中文：

```text
<type>(<scope>): <中文描述>
```

| 类型 | 用途 |
| --- | --- |
| `feat` | 新增用户可见能力 |
| `fix` | 修复缺陷 |
| `refactor` | 不改变外部行为的重构 |
| `docs` | 仅修改文档 |
| `test` | 新增或调整测试 |
| `perf` | 性能优化 |
| `build` | 构建系统或依赖 |
| `ci` | 持续集成配置 |
| `chore` | 其他维护 |
| `style` | 不影响逻辑的格式调整 |
| `revert` | 回退已有提交 |

- 作用域使用稳定的模块名，如 `api`、`backend`、`frontend`、`worker`、`runner`、`identity`、`extension`、`docs`、`deps`；无法准确归属时省略，写作 `<type>: <中文描述>`，不留空括号。
- 描述是简洁的中文动作短语，不加句号，不堆叠实现细节。
- 破坏性变更在类型或作用域后加 `!`，并在正文写 `BREAKING CHANGE: <中文说明>`。
- 正文与标题空一行，说明动机、实现与影响；关联任务写在页脚，如 `Refs: #123`。

```text
feat(api): 增加下载任务取消接口
fix(frontend): 修复任务状态轮询泄漏
refactor(worker): 拆分分析任务持久化逻辑
docs: 补充本地开发说明
```

提交格式服务于协作可读性，不作为 CI 阻断条件。
