# Chrome 扩展协作规范

从[平台身份设计](../workspace/content/04-平台身份/design/01-Chrome身份与配对设计.md)核对材料流向和域范围。扩展只在用户自己的普通 Chrome 运行，禁止直接读 Profile、自动操作登录或扩大站点权限。

- 修改握手、消息、挑战或重连时，同时核对 [cookie-source](../backend/app/workers/identity/cookie_source.py) 的鉴权、超时和重放拒绝。云端部署手册在 [infrastructure/identity](../infrastructure/identity/README.md)。
- 配对配置和 manifest 由[安装步骤](../README.md)生成，不手改、不提交。日志与测试只保留结果类别和无敏感数据的合成输入。
- 根目录执行 `node --test extension/*.test.cjs`，后端执行 `uv run --frozen pytest -q tests/unit/workers/identity`。真实保活需关闭调试页后核对睡眠、唤醒与浏览器重启。文件交付另按[平台验收](../workspace/content/11-运维与治理/02-平台文件验收.md)判定。
