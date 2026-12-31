# 社交视频入口对照与交付验收

## 对照条件

基线为 `0ab074c1`。在同一个隔离 Compose 项目中使用匿名请求、相同提取器依赖、网络条件、资源限制和重试预算。固定四个入口，每个入口对应一部不同作品。以正式 HTTP 提交、查询、领取结果为准。首次与最终结果相同，未触发任务自动重试。

| 样本 | 基线首个失败 | 适配后领取 | 参考 / 实测秒数 | 字节数 | SHA-256 前缀 |
| --- | --- | --- | --- | --- | --- |
| B1 站外播放器 | 解析 extractor_broken | 合并文件 | 232 / 231.596 | 46,756,882 | 6e3f797d7117 |
| B2 站外播放器 | 解析 extractor_broken | 合并文件 | 635 / 634.566 | 244,953,895 | ac5feae51f72 |
| F1 Framatube 短地址 | 解析 visibility_unverified | 单文件 | 113 / 114.063 | 16,815,344 | 5fcb621db615 |
| F2 Framatube 短地址 | 解析 visibility_unverified | 单文件 | 98 / 97.604 | 14,653,991 | f1ddb80a31db |

四个固定入口的解析从 0/4 到 4/4。规格覆盖从无已解析样本到 4/4，首次和最终服务端领取均从 0/4 到 4/4。任务内重试恢复 0/4。该组特意选取了可验证且基线失败的入口，不能外推平台总体成功率。X 无已获准的正例，未进入这组统计。

- B1、B2 复用[已核对的作品](platform-results.md)，从已知原页编号构造 `player.html` 的 bvid 和 page 参数。对应作品以前可以通过原页领取，本次新增的是入口。两份文件的选择摘要和成品摘要与原页基线相符。播放器保护负例沿用已知受限作品，返回 content_protected，领取 409。
- F1、F2 分别为 Framasoft 的 [What is PeerTube?](https://framatube.org/w/kkGMgK9ZtnKfYAgnEtQxbv) 与 [What is the Fediverse?](https://framatube.org/w/9dRFC6Ya11NCVeYKn8ZhiD)。本机核对实例的独立作品记录、公开可见性、允许下载和署名相同方式共享许可。短地址与完整作品地址返回相同选择摘要和完整文件摘要。许可核对以每次请求的当前记录为准。
- 文件均经 MinIO 存储并从领取接口重新获取，核对字节数、SHA-256、音画轨、分辨率、原长容差、全片解码和首中尾定位取帧。F1 与整数目录时长相差约 1.063 秒，符合既有容差。单文件对照 A 正常领取，摘要与原基线一致。

## 多轮执行与拒绝

四轮合计 20 次提交，包含重复入口和拒绝对照，不能当作 20 部独立作品。4 次基线、6 次入口复测、7 次别名及回归、3 次播放器目录调整后复测。12 次领取通过，8 次无文件，20 条 Outbox 事件均已发布。任务和事件中未发现测试标记或临时媒体地址。检查时排除了用于持久化原始作品链接的输入列，并单独核实 X 输入已去除分享参数。

- X 只使用合成链接。旧域名、原帖和视频位置由本地规则识别，未获应用文件许可时返回 visibility_unverified，领取 409。禁网容器监听 DNS 和连接调用，X、Twitter 和 t.co 均未触发外部请求。验收未使用真实 X 帖子、收费 API、个人账号或浏览器凭据。
- 在真实 API 提交五个无效或含模拟敏感字段的链接，均返回 422，任务数量不变，响应无标记串。签名参数识别只覆盖已知字段，不能代替提交人检查。
- 播放器 cid 分 P 对应关系、aid 入口及冲突使用离线夹具。单独通过宿主机查询样本目录收到 HTTP 412，未继续尝试该路径。实际跑通的播放器链接使用 bvid。Framatube 关闭下载、非公开、错实例、错作品、缺许可、缺音轨和仅播放清单均为离线拒绝测试，未取得该站真实保护负例。

## 后续站点与剩余证据

依照[多平台方案](../../workspace/content/docs/03-链接解析/design/07-X与多平台下载设计.md)，本轮未对以下平台发起真实媒体获取。七站仅回放缺少公开依据的模拟元数据；没有为它们增加专用下载通道，也不把通用提取器的站点声明视为验收结果。

| 入口 | 本轮停止原因 |
| --- | --- |
| X | [媒体写入设置](https://docs.x.com/x-api/media/create-media-metadata)不能当作[帖子读取](https://docs.x.com/x-api/posts/get-post-by-id)时的应用保存许可。未开通收费调用 |
| TikTok | [本人视频查询](https://developers.tiktok.com/docs/en/tiktok-api-v2-video-query)提供元数据。未取得覆盖合格地区和应用范围的[数据可携带授权](https://developers.tiktok.com/products/data-portability-api/) |
| Instagram、Facebook | [嵌入能力](https://developers.facebook.com/docs/graph-api/reference/oembed-video/)不能证明应用可以保存视频。未取得带许可和独立原长的合格样本 |
| 小红书、微博 | 未核实允许应用交付的文件来源、原帖归属和独立原长，不能用图文封面或转发预览补足 |
| 快手 | [授权作品列表](https://open.kuaishou.com/platform/openApi?menu=55)的播放信息不足以证明文件保存范围 |
| Reddit | 未取得[平台要求的接入许可](https://support.reddithelp.com/hc/en-us/articles/16471395473812-Moderation-Bots-Tooling)及有权保存的原生视频对照 |

后端测试 166 项通过，依赖锁、Ruff 和知识库测试均通过。未验证真实设备播放或人工画面对照，也未重新向此前拒绝访问的 YouTube、抖音发起请求。
