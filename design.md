# Framefetch 界面设计规范

本文件是 Framefetch 界面唯一的视觉设计标准。Web 直接实现本文；`framefetch-electron` 同步本文原文；`framefetch-app` 在自己的 `design.md` 中只记录 Flutter 映射与原生差异。

视觉体系参考 [Linear](https://linear.app/) 的黑曜石暗色精密工业美学：以深邃中性底面、四层表面纵深、`1px` 低对比描边（hairline）、紧字距 Inter 排版与克制的光影景深建立秩序。默认深色（Obsidian），同时提供推导配套的 Linear Light 浅色主题。全站组件采用 [shadcn/ui](https://ui.shadcn.com/) 官方实现与语义变量，动效、光影与景深统一采用 [React Bits](https://reactbits.dev/) 自由注册表组件。

## 色彩与表面

下表为帧取采用的 sRGB 与透明色值。统一在 `frontend/src/app/globals.css` 映射 shadcn 语义变量，页面与业务组件不写原始色值，也不使用手动 `dark:` 颜色覆盖。

| 角色 | 深色（默认 · Obsidian） | 浅色（Linear Light） | 用法 |
| --- | --- | --- | --- |
| L0 页面画布 | `#08090A` | `#FFFFFF` | 页面底面、公开页主画布 |
| L1 侧边栏与槽位底面 | `#0D0E11` | `#F7F8FA` | 应用侧栏、Bento 卡片槽、媒体预览底面 |
| L2 控件与次级表面 | `#15161A` | `#F2F3F5` | 输入框底面、分段标签轨道、次级按钮、悬停背景 |
| L3 浮层与弹出面板 | `#1C1D22` | `#FFFFFF` | 下拉菜单、Popover、Dialog、Command 面板 |
| 正文与主按钮底色 | `#F7F8F8`（Mercury White） | `#111214` | 标题、正文、主操作按钮底色（文字取页面底色） |
| 次级文字 | `#8A8F98` | `#62666D` | 双阶标题副句、说明、时间、元数据 |
| 精密描边（Hairline） | `rgba(255, 255, 255, 0.08)` | `rgba(17, 18, 20, 0.09)` | 卡片、Bento、导航底边、面板与表单分组边界 |
| 控件描边（Input） | `rgba(255, 255, 255, 0.12)` | `rgba(17, 18, 20, 0.14)` | 输入框、选择器、次级轮廓按钮 |
| 品牌点缀与焦点环 | `#5E6AD2` / `#7170FF` | `#5E6AD2` | 键盘焦点环、活跃步骤、Beta/新特性微徽标、正文链接 |
| 状态语义色 | 翠绿 `#27A644` · 琥珀 `#F2994A` · 绯红 `#E5484D` | 翠绿 `#16803C` · 琥珀 `#C27803` · 绯红 `#D92D20` | 仅用于状态圆环、校验错误与运行指示 |

- 主按钮在深色主题采用 Mercury White（`#F7F8F8`）底色与 Obsidian（`#08090A`）文字，在浅色主题采用 `#111214` 底色与白字；公开页主操作采用胶囊轮廓（`rounded-full`）。
- 次级按钮采用 L2 中性炭灰表面与 `1px` hairline 描边，不铺满高饱和彩色。品牌靛蓝（`#5E6AD2` / `#7170FF`）严格克制于焦点环、状态微徽标、活跃导航标记与关键高亮，禁止大面积平铺在卡片或导航栏上。
- 公开页与核心区块标题采用 Linear 双阶排版：核心断言使用主前景（`text-foreground`），紧随其后的说明从句使用次级文字（`text-muted-foreground`）。
- 格式校验通过 `Field`（`data-invalid`）+ `FieldError` 在控件下方说明修正方法。进度与瞬时反馈统一使用 Sonner 顶部居中通知；相同提示只显示一次。
- 统计使用 shadcn `Chart`，系列读取统一的 `chart-1`–`chart-5` 靛蓝至冰蓝色阶，配合图例、形状与精确数据表。正文对背景至少 4.5:1，控件边界与焦点至少 3:1。

## 字体与排版

- 标题与正文使用 `--font-inter`（`Inter` 可变字体），中文依次回退到 `"PingFang SC"`、`"Hiragino Sans GB"`、`"Microsoft YaHei"` 与系统无衬线字体。
- 标题采用中等至半粗字重（`500`–`550`）与紧凑负字距（`-0.025em` 至 `-0.035em`），正文 `400`；避免使用过重的粗体标题。
- 时间码、任务编号、技术参数、命令、状态计数与表格数值使用 `--font-mono`（`JetBrains Mono` / 等宽字体回退）与 `tabular-nums`。

## 组件选型与实现规则

1. 动工前在 `frontend` 执行 `pnpm dlx shadcn@latest info --json`，核对 `components.json` 与已安装组件。沿用 Next.js App Router、Tailwind CSS v4、Radix Nova 与 Phosphor Icons。装饰图标设置 `aria-hidden`，独立图标按钮必须提供可读名称。
2. 所有控件、容器、表单、浮层、导航、反馈与空状态优先使用 [shadcn 官方组件](https://ui.shadcn.com/docs/components)，其次为经源码与许可核验的社区注册表组件。禁止使用原生 `<div>`、`<span>`、`<hr>` 或手写表单结构替代已有组件。
3. 表单统一使用 `FieldGroup` + `Field` + `FieldLabel` + `FieldDescription` + `FieldError`；带附着按钮的输入使用 `InputGroup` + `InputGroupInput`/`InputGroupTextarea` + `InputGroupAddon`；2–7 项单选切换优先使用 `ToggleGroup` 或 `Tabs`；关联复选/单选使用 `FieldSet` + `FieldLegend`。
4. 按钮内图标使用 `data-icon="inline-start"` 或 `data-icon="inline-end"`，不在图标上硬写尺寸类；按钮加载态组合 `Spinner` + `disabled`。列表项一律置于 `SelectGroup`、`DropdownMenuGroup`、`CommandGroup` 内；`Dialog`/`Sheet` 必须包含 `Title`；`Avatar` 必须提供 `AvatarFallback`。
5. 页面组件仅通过 `className` 编排布局（`flex`、`grid`、`gap-*`、`size-*`、`truncate`、响应式断点），禁止 `space-x-*`/`space-y-*` 与手写颜色覆盖。视觉风格统一在 `globals.css` 语义变量和 `src/components/ui/` 的 `cva` 变体中维护。

| 场景 | 首选 shadcn 组合 |
| --- | --- |
| 公开页顶栏与移动菜单 | `NavigationMenu`、`DropdownMenu`、`Sheet`、`Button`、`Separator` |
| 登录后工作区壳层 | `Sidebar`（`SidebarProvider`、`SidebarInset`、`SidebarTrigger`）、`Breadcrumb`、`Command`、`DropdownMenu` |
| 公开首页与 Bento 展示 | `Card`（完整 `Header`/`Title`/`Description`/`Content`/`Footer`）、`Badge`、`Tabs`、`Button` |
| 素材输入与画质选择 | `FieldGroup`、`Field`、`InputGroup`、`Textarea`、`ToggleGroup`、`RadioGroup`、`Select` |
| 解析、下载与恢复 | `Skeleton`、`Progress`、`Badge`、`Alert`、`Empty`、`Button`、`ScrollArea` |
| 后台、表格与统计 | `Table`、`Pagination`、`Chart`、`Dialog`、`AlertDialog`、`Tooltip`、`HoverCard` |

## 动效、光影与景深（React Bits）

所有额外入场动效、环境光影、跟随聚光、渐进模糊、景深与状态动效统一从 [React Bits 注册表](https://reactbits.dev/r/registry.json) 选取 TypeScript + Tailwind（`TS-TW`）组件并保留[许可](frontend/public/licenses/react-bits.txt)。禁止另写装饰性 CSS 关键帧、手绘光斑或引入并行动画库。

| 场景 | React Bits 组件 | 克制原则与静态回退 |
| --- | --- | --- |
| 公开首屏与认证页体积光 | `LightRays` | 极低强度黑曜石/靛蓝光束，仅置于定位区块内并通过底部渐变溶入 `#08090A`；关闭动效或无 WebGL 时回退静默底面 |
| 公开主标题入场 | `BlurText` | 模拟 Linear 的错峰解模糊上浮（blur-rise），首屏文案保持可读；`prefers-reduced-motion` 下直接静态呈现 |
| Bento 卡片与展示面聚光 | `SpotlightCard` | 仅在指针悬停时映射柔和微光与 `1px` 边沿提亮；触屏与减少动态效果下保持静态 hairline 卡片 |
| 吸顶导航下沿景深 | `GradualBlur` | 公开页滚动后在顶栏下方提供平滑渐进模糊，回到顶部自动消退，不遮挡点击与焦点 |
| 媒体预览与产品浮层光泽 | `GlareHover` | 用于主预览窗口与封面卡片的微弱镜面扫光，不干扰正文阅读与视频播放控制 |
| 核心主操作/运行容器高光 | `StarBorder` | 克制用于首屏关键聚焦容器或运行中态边框微光，绝不滥用 |
| 任务与分析状态指示 | `StatusMark` | 表达下载、解析、去水印与 AI 分析的 `pending`/`running`/`done`/`failed`/`cancelled` 真实状态 |
| 指标与统计数字 | `CountUp` | 仅在统计卡片与核心里程碑首次进入视口时平滑计数一次，配合 `tabular-nums` |

- 所有背景光影层必须声明 `aria-hidden="true"` 与 `pointer-events: none`，且绝不使用 `position: fixed`。
- 所有信息、控件与导航在关闭全部动效、开启 `prefers-reduced-motion`、强制颜色模式或触屏环境下均完整可用。

## 尺寸、圆角与间距

| 元素 | 规格 |
| --- | --- |
| 公开页顶栏 | `72px`（含 `1px` 底边 hairline），毛玻璃吸顶 |
| 公开页最大版心 | `max-w-[82.25rem]`（`1316px`）+ 响应式水平留白 |
| 登录后左侧边栏 | 桌面 `256px`（可折叠至图标栏），移动通过 `Sheet` 抽屉呼出 |
| 登录后顶部工作区栏 | `48px`（含 `1px` 底边 hairline），承载折叠开关、返回/面包屑与页级操作 |
| 控件高度 | 默认 `32px`（`h-8`），紧凑 `28px`（`h-7`），大号 `36px`（`h-9`），公开 CTA 胶囊 `40px`（`h-10`） |
| 圆角阶梯 | 微标签 `4px` · 菜单项 `6px` · 按钮/输入 `8px` · 卡片/弹窗 `12px` · Bento/工作区外壳 `16px–20px` · 主 CTA/徽标 `9999px` |
| 间距节奏 | 组内 `8–12px` · 组间 `24px` · 独立区块 `48–96px`（公开落地页） / `24–32px`（应用工作区） |

- 同排控件统一使用同一 `size`，禁止通过局部 `h-*`/`px-*` 破坏基线对齐。
- 不写死像素列宽、表格最小宽度、图表固定像素高度或「视口减导航高度」，全部采用流式网格与响应式容器。

## 公开页与登录后工作区架构

### 公开官网与认证页（`/` 访客态、`/guide`、`/about`、`/self-hosting`、`/user/login`、`/user/register`）

- **顶栏**：`72px` 半透明毛玻璃吸顶栏，左置单色/品牌标识与名称，中间排列核心导航（使用指南、自托管、关于），右侧以 `1px` 竖向 `Separator` 隔开语言/主题图标按钮、`⌘K` 搜索、登录幽灵按钮与 Mercury White 胶囊注册按钮；窄屏折叠为顶部 `Sheet` 菜单。
- **访客首页（`/`）**：
  1. **Obsidian Hero**：`LightRays` 柔和顶光 + `BlurText` 双阶主标题 + 副说明 + 胶囊主/次 CTA + 真实产品交互预览窗（内置边缘渐隐蒙版溶入 `#08090A`，展示真实解析/工作台能力与实测公开作品）。
  2. **公开链接即时试解析**：内嵌 Linear Command/Workbench 风格工作槽，访客可粘贴公开抖音分享文案或点击「解析示例链接」，调用 `POST /api/inspections/preview` 返回标题、原文链接、封面、时长与可用格式；失败使用 Sonner，不回填示例，不创建下载。
  3. **Bento 能力矩阵**：非对称 65/35 与 50/50 `SpotlightCard` 网格展示链接解析、完整交付、剧本文档与内置 AI Skill 报告能力。
  4. **三列自托管与生态区**：以 `1px` 垂直 hairline 分隔 Web、Desktop（Electron）、Mobile（Flutter）与 Docker 自托管入口。
- **页脚（`SiteFooter`）**：仅用于公开页与登录/注册页外的公开落地区（或全站统一公开页脚），采用 Linear 多列精密网格，上方保留 `1px` hairline 分隔线，包含品牌与许可说明、产品、使用帮助、开源社区与友情链接（CVory、Ripplesight、Glowloom），版权行展示 Stephen Qiu 与 `@StephenQiu30`。
- **登录与注册**：双栏布局，左栏表单垂直居中（最大宽度 `380px`）使用完整 `Card` + `FieldGroup`，右栏在 `lg` 以上展示 `LightRays` + `SpotlightCard` 构成的产品能力与工作区静态预览。注册严格按「邮箱 → 验证码 → 用户名和密码」分步推进。

### 登录后工作区 App Shell（`/` 登录态、`/downloads/*`、`/history*`、`/documents*`、`/analyses/*`、`/providers`、`/account`、`/admin/*`）

- **左侧 `Sidebar` 导航**：
  - **Header**：Framefetch 品牌标识 + 快捷操作按钮（显示 `⌘K` `Kbd` 徽标，点击打开全局 `CommandDialog`）。
  - **工作区主分组**：新建任务（`/`）、下载记录（`/history`）、处理记录（`/history/activity`）、剧本文档（`/documents`）。
  - **管理分组（仅管理员可见）**：平台状态（`/providers`）、使用统计（`/admin/analytics`）、用户管理（`/admin/users`）、文件存储（`/admin/files`）、平台目录（`/admin/providers`）、AI 服务（`/admin/ai-providers`）、操作日志（`/admin/operation-logs`）。
  - **资源分组（仅管理员或快捷外链）**：使用指南、自托管、关于。
  - **Footer**：当前用户 `Avatar` + 姓名/角色下拉菜单（个人资料、主题切换、语言切换、退出登录）。
- **顶部工作区工具栏（`48px`）**：左侧 `SidebarTrigger` + `Separator` + 当前页面标题/返回导航（详情页使用 `PageNavigation` 真实历史返回 + 上级兜底，不展示虚假面包屑），右侧承载页级主操作与 `⌘K` 触发器。
- **登录后首页（`/`）**：
  - 顶部为「新建任务」创作工作台卡片（L1 表面 + `1px` hairline），顶部采用 `Tabs` 切换四个素材入口（链接解析 `LinkSimple`、视频导入 `FileVideo`、剧本导入 `FileText`、视频去水印 `Eraser`）。链接模式使用 `InputGroup` + `Textarea`（Enter 换行，`⌘/Ctrl+Enter` 提交，左侧空白粘贴/非空清空，右侧上箭头提交）；文件模式支持点击与拖放确认。
  - 下方为「下载任务」精密列表面板，支持按「最近 / 已完成 / 失败」向服务端筛选，每次展示 4 行，16:9 封面、单行标题、来源与相对时间、`StatusMark` + `Badge` 与 `Progress`。
- **解析结果与下载详情**：解析页在 `>= 48rem` 下采用左右分栏（左侧媒体与元数据，右侧画质 `RadioGroup` 卡片与下载按钮），窄屏纵排；下载详情共用 `MediaResult`，完成后提供校验、保存、去水印、AI 分析与删除，异常保留恢复路径。
- **剧本文档与 AI 分析**：文档详情提供横向可滚动目录、Editor.js 只读阅读器与内置 Skill 分析配置；报告时间码仅在源视频可用时提供定位且打开后保持暂停。
- **管理后台与使用统计**：复用统一 `DataTable`（TanStack Table v9 + 官方 `Table` + 列显隐 + 本页多选 + 批量删除 `AlertDialog`）。使用统计采用 4 项 `CountUp` 指标卡 + 全宽趋势图 + 辅助分布环形图，精确数据通过右上角表格弹层展开。

## 数据、业务与批量操作约束

- 本地视频和剧本文档选择或拖入单个文件后，需用户确认才开始导入；大小限制由服务端决定，前端不设固定硬上限。
- 验证码有效期与重发间隔读取接口响应，不在页面预设时长。
- AI 服务直接展示火山引擎方舟、DeepSeek、OpenAI 三个内置官方渠道，选定后填入 API Key 保存启用；端点与能力约束由服务端预设提供。
- 分页右对齐，默认每页 10 条（可选 10、20、50）；改变页大小或筛选条件时回到第一页并清空选择；列表不额外展示顶部总数统计。
- 剧本文档、文件管理、用户与平台目录列表提供本页多选与批量删除（当前登录账户不可删除；AI 服务不提供多选/批量删除）。`disabled` 表示不可用，`busy` 只表示该操作请求执行中；批量删除使用 `AlertDialog` 确认，失败项保留勾选。
- 快捷操作（`⌘K` / `Ctrl+K`）按当前权限过滤页面与动作，匿名用户不因打开弹窗发起私有请求，关闭与跳转均恢复焦点。

## 验收标准

- **视觉一致性**：核对 Obsidian 默认暗色与 Linear Light 浅色下四层表面、`1px` hairline 描边、双阶标题排版、按钮胶囊/圆角一致性与微状态配色，确保无原始色板硬编码与手动 `dark:` 覆盖。
- **动效与回退**：在 `prefers-reduced-motion`、触屏与强制颜色模式下核对 React Bits 静态回退，确保关闭全部特效后层级、操作与焦点依然清晰可用。
- **真实浏览器验收**：在桌面（`1440px`）与移动端（`390px`）的暗色与浅色主题下验证公开首页、登录/注册、侧边栏工作区、解析/下载、剧本文档/AI 分析及管理后台，确认无页面级横向溢出、焦点可见、键盘与无障碍语义完整。
- **工程门禁**：提交前通过 `pnpm format:check`、`pnpm lint`、`pnpm test`、`pnpm build` 与根目录 `node backend/scripts/check_docs.mjs`。
