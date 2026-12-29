---
description: 从扩展协议测试走到真实浏览器生命周期和正式文件，分别核对本地与云端身份。
---

# Chrome身份与配对实施计划

> 主 PRD 见[Chrome身份与配对产品验收](../prd/01-Chrome身份与配对.md)，技术约束见[Chrome身份与配对设计](../design/01-Chrome身份与配对设计.md)。

## 离线验证

- T-EXT-01 覆盖 AC-EXT-01。根目录运行 `node --test extension/*.test.cjs`，后端执行[握手与消息测试](../../../../backend/tests/unit/workers/identity/test_cookie_source.py)和[安装测试](../../../../backend/tests/unit/workers/identity/test_cli.py)。核对 Origin、重放、长度和精确路径。原生 Windows 另跑[私有文件测试](../../../../backend/tests/unit/workers/identity/test_windows_install.py)，在临时目录验证重复写入、配对保留、目录联接拒绝和权限扩大后的读写拒绝。
- T-EXT-02 覆盖 AC-EXT-02。运行 [Runner 凭据隔离](../../../../backend/tests/contract/test_runner_identity_compose.py)与[解析器测试](../../../../backend/tests/unit/workers/runner/test_ladder.py)。对缺少材料、执行异常和取消分别检查私有目录。

## 本地与云端实测

- T-EXT-03 覆盖 AC-EXT-03。按[宿主手册](../../../../infrastructure/identity/README.md)核实代理范围。关闭扩展调试页后重启、睡眠、唤醒并重新连接。分别检查 X L3、YouTube 有效与失效身份，保持同一出口以便比较。
- T-EXT-04 覆盖 AC-EXT-04。运行[元宝协议测试](../../../../backend/tests/unit/workers/identity/test_yuanbao_parse_cookie_source.py)，再对授权样本执行[文件验收](../../11-运维与治理/02-平台文件验收.md)。

## 非功能验证

T-EXT-05 覆盖 NFR-EXT-01。使用不可登录的合成标记覆盖成功、超时与撤销，检查业务 JSON、日志、事件及持久字段均无标记。用未声明目标请求身份，确认扩展在取得任何平台材料前拒绝。

## 记录与回退

保留版本、连接类型、故障分类、身份使用布尔值和验证结论。遇到错配先停用该连接，在确认没有在途任务后轮换配对并重新生成。禁止公开上传浏览器资料、配对文件和任务请求原文。
