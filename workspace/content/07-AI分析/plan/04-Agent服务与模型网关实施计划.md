---
description: 以真实事件编码和模拟模型检查协议、取消、单次分发、步骤回执与接管条件。
---

# Agent服务与模型网关实施计划

> 主 PRD 见[Agent服务与模型网关产品验收](../prd/04-Agent服务与模型网关.md)，技术约束见[Agent服务与模型网关设计](../design/04-Agent服务与模型网关设计.md)。

## 不接触真实凭据的检查

在 `agent/` 使用 Node 24 执行 `npm ci --ignore-scripts`、`npm run build`、`npm test`。使用独立目录和模拟上游。数据库模式唯一来源为[业务 SQL](../../../../backend/sql/schema.sql)。

- T-AGT-01 覆盖 AC-AGT-01。运行[入口测试](../../../../agent/src/test.ts)，核对健康与预检。用 `npm run test:db` 验证[分区登记和报告回执](../../../../agent/src/database.test.ts)。另用失效和取消样例确认不会写入业务状态。
- T-AGT-02 覆盖 AC-AGT-02。模拟 replay、failed、未知和调用中断，统计凭据读取及分发次数。用隔离库补做[步骤事务验证](../../../../backend/tests/integration/test_original_skill_execution.py)与双执行者竞争。会话临时表无法单独证明生产锁竞争与外键正确。
- T-AGT-03 覆盖 AC-AGT-03、NFR-AGT-01。运行[模型网关测试](../../../../agent/src/gateway.test.ts)，检查跨服务、重定向、超限、取消、错误净化与半截工具输出。连同[后端传输](../../../../backend/app/integrations/ai_api/http.py)核对同一套状态含义。
- T-AGT-04 覆盖 AC-AGT-04。运行[跨语言契约测试](../../../tests/agent-contract.test.mjs)，从正式事件编码器输出字节，核对预检与无效消息拒绝行为。再在隔离环境验证完整消费流程。在专用测试主题重复投递相同事件，记录预检判定、租约所有者、消息位置、步骤和最终发布的数量。缺少证据时维持单一已确认执行者，保留未决回执。回退前停止新领取，核查在途任务，不能通过清空消息或重放未知调用恢复。

## 回退边界

传输边界、事件兼容性和完整接管范围见[治理台账](../../11-运维与治理/03-架构治理台账.md)。本计划不授权更换基础设施、启用第二个消费者或发起收费推理。
