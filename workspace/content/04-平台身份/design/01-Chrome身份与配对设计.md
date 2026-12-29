---
owner: identity
status: active
description: 追踪普通 Chrome 的一次身份请求，核对本机配对、远程连接、授权释放和故障分类。
---

# Chrome身份与配对设计

> 来源见[Chrome身份与配对需求](../requirement/01-Chrome身份与配对需求.md)，实施与验证见[Chrome身份与配对实施计划](../plan/01-Chrome身份与配对实施计划.md)。

## 1. 配对与权限

DEC-EXT-01 对应 FR-EXT-01。[生成器](../../../../backend/app/workers/identity/extension.py)依据 Registry 的身份策略和平台域白名单生成权限，使用[模板](../../../../extension/manifest.template.json)和本机私有配置。`install` 依据主 Git 工作区生成扩展，用户在普通 Chrome 中加载对应目录。禁止手工编辑、上传或提交带配对材料的生成文件。

[私有文件策略](../../../../backend/app/workers/identity/permissions.py)拒绝路径中的符号链接和目录联接。Windows 先保护目录和空文件，回读所有者和访问规则，确认仅当前用户与 SYSTEM 可以访问后才写入。只设置所有者和访问规则，不修改系统审计策略。发现已有文件权限扩大时拒绝读取和覆盖。

连接检查固定的扩展 Origin，并通过双方随机挑战和配对密钥完成 HMAC 验证。消息类型、长度、请求标识、响应配对和时限由[身份服务](../../../../backend/app/workers/identity/cookie_source.py)与[扩展协议](../../../../extension/protocol.js)共同约束。异常握手或不匹配响应不能获得请求权限。

## 2. 本机与云端连接

| 场景 | 连接 | 暴露范围 |
| --- | --- | --- |
| 同机 | 默认 `ws://127.0.0.1:19101/extension` | 只监听宿主回环 |
| 云端 | 由公开 HTTPS 源生成精确的 `wss://主机/identity/extension` | TLS 反向代理仅开放扩展升级路径，检查 Origin |
| Runner | 固定宿主地址和私有端口，独立 Bearer | 仅允许所需容器访问，禁止公开 HTTP 管理入口 |

`/status`、`/cookies`、`/yuanbao-parse`、`/identity-result` 都是私有入口。部署步骤与网络范围见[宿主手册](../../../../infrastructure/identity/README.md)。扩展连接不负责转发媒体流量，平台请求仍取决于服务侧出口。

## 3. 一次任务的材料

DEC-EXT-02 对应 FR-EXT-02。[Runner](../../../../backend/app/workers/runner/engine/identity.py)检查平台声明、任务标识、剩余时间和来源。仅固定宿主路由使用专有身份通信，禁跟随重定向。扩展通过浏览器授权 API 按范围处理，读取身份不改变[内容范围](../../03-链接解析/design/01-解析引擎设计.md#3-内容范围)。需要文件时只在本次操作私有 tmpfs 使用，成功、失败、取消均清理。业务层只接收允许的摘要。

Runner 使用的私有环境文件与扩展配对材料分离，不能互换。云端仅同步配对需要的字段，不能把 Runner Bearer 发往用户浏览器或写入公开资源。

## 4. 生命周期

DEC-EXT-03 对应 FR-EXT-03。心跳、断开检测和重新握手恢复连接。关闭调试页后覆盖浏览器冷启动、休眠、网络切换和宿主重启。旧连接的迟到响应不能满足新连接的请求。需要身份的任务在不可用时按[失败分类](../../03-链接解析/design/01-解析引擎设计.md#8-失败分类)结束，已经绑定的下载不能自动改为匿名。

## 5. 平台诊断

X 的浏览器解析需单独验证 L3 的实际执行。YouTube 诊断区分当前 Chrome 有无材料与最近真实任务反馈，反馈只传允许的结论。看到登录界面或连通状态不能推出文件可用，须从正式下载检查完整媒体。

## 6. 视频号元宝解析

DEC-EXT-04 对应 FR-EXT-04。`wechat_channels` 使用注册的 `yuanbao_http` 来源。[专用扩展逻辑](../../../../extension/yuanbao-http.js)仅处理固定来源的解析请求。响应经过来源、分享关联、大小和格式约束，当前操作重新确认身份。限制在 `official_share`，仅交付对应的微信官方非加密分享文件。不得将候选时长解释为独立原始时长。
