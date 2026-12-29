---
owner: workspace
status: active
description: 说明 Git 正文如何生成 Fumadocs 导航、搜索、原始 Markdown、模型索引和独立容器。
---

# Fumadocs知识库设计

> 来源见[Fumadocs知识库需求](../requirement/01-Fumadocs知识库需求.md)，实施与验证见[Fumadocs知识库实施计划](../plan/01-Fumadocs知识库实施计划.md)。

## 1. 目标与取舍

维护一份 Git 原文，生成适合浏览器和代码代理的不同表示。选择 Next.js App Router 的单个 standalone 应用，采用 Fumadocs MDX、Core、Base UI 和内置全文检索。静态阅读与动态检索共用同一加载器，避免独立索引服务、账户和写入接口。

## 2. 发布边界

DEC-WS-01 对应 FR-WS-01。[内容源](../../../lib/source.ts) 只发布顶层 `ARCHITECTURE.md`、`PROJECT.md`、`content/index.mdx` 和模块 Markdown。普通正文按 Markdown 编译，受信任的入口使用 MDX。`meta.json` 显式声明同级目录，索引标题中的两位编号关联物理目录。[领域树](../../../lib/domain-tree.ts) 按类别组织页面，未被归类的正文使构建失败。唯一主标题来自文档标题，原 H1 的锚点留在正文。

`/` 跳转到 `/docs`。总体架构和工程规范分别使用 `/docs/architecture` 和 `/docs/project`。专题 URL 保留中文目录、层和文件编号，省略扩展名。发布范围外的仓库相对链接打开 GitHub 源文件，发布范围内的链接由 Fumadocs 解析。

## 3. 阅读与检索

DEC-WS-02 对应 FR-WS-02。Spacious 提供中栏正文、侧栏、章节目录、翻页、主题和搜索。内置 `/api/search` 用当前文档的标题、描述、标题结构和正文建立索引。标题与首个 H1 相等时从搜索结构移除重复项，保留其内容。Mermaid 只在浏览器加载，使用严格模式，主题切换重新渲染。

## 4. 原文与模型表示

DEC-WS-03 对应 FR-WS-03。

| 请求 | 表示 | 验证依据 |
| --- | --- | --- |
| `/docs.md` 或阅读 URL 追加 `.md` | 原始 Markdown，保留元信息与换行 | 与源文件字节比较 |
| `/llms.txt` | 按领域和阶段排列的原文链接 | 目录覆盖与归档排除 |
| `/llms-full.txt` | 仅现行页面的处理后正文 | 全文包含各页面标识 |
| `/llms.mdx/docs/…md` | 处理后的单篇 | 与协商请求比较 |
| 阅读 URL 携带 `Accept: text/markdown` | 处理后的单篇 | 普通 HTML 请求不受污染 |

原件保留 Git 相对路径。网页与处理后的 Markdown 共用链接解析逻辑。已发布正文解析为阅读地址，其他仓库文件解析为 GitHub 源文件地址。模型输出只改写链接目标，保留模板代码块中的示例。

由 [Proxy](../../../proxy.ts) 和框架协商媒体类型。保留 Next.js 的 RSC 缓存维度，未按 Accept 区分时禁止共享缓存。原件构建时预渲染，运行时不接受文件系统路径。历史页只提供明确 HTML 和原文，未知文档返回 404。

## 5. 发布与恢复

独立镜像只接收 Workspace 上下文，Node 非特权用户运行。宿主回环端口 8130 映射容器 3000，健康探针访问阅读页。无 API 依赖和业务卷。构建失败保留当前镜像，回退时一起恢复正文、锁文件和加载器。

## 6. 验证

按模块对齐索引、原件、页面与搜索。重点比较同一中文路径经浏览器、原文后缀和模型协商得到的三种结果。在桌面和窄屏实际操作搜索、关闭弹层、切换主题与图表。
