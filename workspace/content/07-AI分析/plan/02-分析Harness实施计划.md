---
description: 从方法快照和工具响应入手，验证失去租约、模型中断、结果复用和迟到发布。
---

# 分析Harness实施计划

> 主 PRD 见[分析Harness产品验收](../prd/02-分析Harness.md)，技术约束见[分析Harness设计](../design/02-分析Harness设计.md)。

## 前置条件

先核对[模型配置](../../07-AI分析/design/01-官方模型接入设计.md)和[内置方法](../../07-AI分析/design/03-内置Skill与报告设计.md)。离线验证用可控响应和临时工作区。数据库集成用隔离环境，在线验证另需已授权的素材、供应商额度及可核对的调用回执。

## 任务与通过条件

| 任务 | 执行 | 通过条件 |
| --- | --- | --- |
| T-RUN-01 | 运行 [Skill 资源测试](../../../../backend/tests/unit/services/analysis/skills/test_upstream_catalog.py)，改变文件、依赖和路径。 | AC-RUN-01，固定包逐文件一致，异常输入被拒。 |
| T-RUN-02 | 对 [Chat 协议](../../../../backend/tests/unit/integrations/ai_api/test_chat.py) 和 [工具循环](../../../../backend/tests/unit/integrations/ai_api/test_tool_loop.py) 运行有效、截断、重复、超限及修复用例。 | AC-RUN-02，拒绝错误批次，保留合法多调用和图像配对。 |
| T-RUN-03 | 执行 [Worker 安全测试](../../../../backend/tests/unit/workers/analysis/test_skill_runtime_safety.py)，分别在等待、领取、续租时中断。 | AC-RUN-03，旧写入失效，释放已取得的槽。 |
| T-RUN-04 | 在隔离库执行 [步骤日志](../../../../backend/tests/integration/test_analysis_journal_schema.py) 与 [原始任务恢复](../../../../backend/tests/integration/test_original_skill_execution.py) 测试。 | AC-RUN-04，对比同键摘要和执行次数，确认无重复生效。 |

## 非功能验证

T-RUN-05 覆盖 NFR-RUN-01。将各项预算分别压到单次操作边界，验证最后一次允许读取、下一次拒绝以及取消后的临时文件回收。对照模型分发次数、工具轮次与字节计数，确认日志和事件不含输入材料。

## 证据与回退

本地可控响应仅验证协议和状态。记录环境、命令、用例数量与错误码，避免保留完整调用。遇到模型协议异常停止新任务，先核对调用回执和现场版本，再回到与当前数据契约匹配的 Worker 镜像。保留未决步骤，禁止清空日志来触发重跑。
