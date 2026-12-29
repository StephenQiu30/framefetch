---
owner: analysis
status: active
description: 沿一次分析检查冻结输入、工具权限、步骤预算、取消传播和未知结果的恢复规则。
---

# 分析Harness设计

> 来源见[分析Harness需求](../requirement/02-分析Harness需求.md)，实施与验证见[分析Harness实施计划](../plan/02-分析Harness实施计划.md)。

## 1. 执行边界

一次分析由业务 Job、一次运行 Run 和若干有键的步骤构成。模型可以提议观察操作，工具集合、资源上限、写入与重试由程序控制。[消息入口](../../../../backend/app/workers/analysis/main.py)解析 [SkillCommand](../../../../backend/app/workers/analysis/command.py)，[SkillActivities](../../../../backend/app/workers/analysis/skill_activities.py)负责执行与对账，[步骤仓储](../../../../backend/app/repositories/analysis/step_journal.py)维护回执。文档站没有读写业务数据或触发分析的权限。

```mermaid
sequenceDiagram
    participant API as 业务 API
    participant DB as PostgreSQL
    participant W as 消息系统
    participant A as 分析 Worker
    participant G as Pi 私有网关
    participant M as 官方模型
    API->>DB: 冻结来源和方法，提交 Run 与 Outbox
    DB-->>W: 发布者按聚合标识投递
    W->>A: analysis.requested
    A->>DB: 核对 Run 并领取，登记步骤
    alt 未执行的新步骤
        A->>G: 受限上下文和工具描述
        G->>M: 单次官方请求
        M-->>G: 流式回应
        G-->>A: 校验后的工具提议或最终结果
        A->>A: 校验整轮，执行只读工具和核对证据
        A->>DB: 条件写入已验证结果
    else 相同输入已有完成回执
        DB-->>A: 复用步骤值
    else 已开始且结果未知
        A->>DB: 停止自动重发，按现有回执对账
    end
```

## 2. 上下文与能力

DEC-RUN-01。消息必须携带一致的聚合标识、`job_id`、`run_id`、`run_no` 和版本信息。进程用本地时限构造 `SkillCommand`，所有者为 `skill/{job_id}/{run_id}/{run_no}`。排队期间持续检查任务。拿到模型槽后以当前 Run 领取，验证冻结指令的 SHA-256，按输入类型和结果合同选择执行器。失配按原错误类别关闭，不能拿当前目录中同名方法重算。

[任务目录](../../../../backend/app/integrations/ai_api/workspace.py)为本次执行准备输入和策略，文件数、空间、图像数与大小由配置控制。源包由 [UpstreamCatalog](../../../../backend/app/services/analysis/skills/upstream_catalog.py) 复核固定提交、清单和文件哈希，禁止跨包、链接、额外文件和脚本执行。临时材料不进入模型目录或仓库。

## 3. 工具与回执

[逐镜分析适配器](../../../../backend/app/integrations/reelbench.py)只运行固定版本的脚本。分析用例通过工具接口提交目录和受控参数并校验输出。它与抽帧使用[同一进程管理实现](../../../../backend/app/integrations/process.py)，按工作目录设置临时用户目录，限制输出并回收超时进程。不得向工具继承模型和数据库凭据。传入工具的路径仍须满足本次任务的工作区约束。

DEC-RUN-02。[运行时](../../../../backend/app/integrations/ai_api/tools.py)按材料注册处理器。没有策略文件就不注册资源读工具，没有视频就不装配视频观察器。工具集为空时禁止模型补充工具。所有观察均限当前任务。

| 工具 | 允许的作用 | 拒绝条件 |
| --- | --- | --- |
| `probe_video` | 读取当前视频的基础事实 | 没有授权的视频上下文 |
| `inspect_video_overview` | 取得覆盖不同时间段的观察 | 超出图像或字节上限 |
| `inspect_video_frame` | 核对指定时间点 | 越界参数、预算耗尽 |
| `read_skill_resource` | 读取已冻结包内授权的 Markdown | 未声明依赖、路径逃逸、指纹变化 |

[传输适配器](../../../../backend/app/integrations/ai_api/chat.py)在分发前校验整轮。含调用时要求 `finish_reason=tool_calls`、非空且本轮唯一的 ID、`function` 类型、非空名称与字符串参数。拒答、截断、调用与结束原因不一致、禁用工具时发起调用均报 `invalid_model_output`。任一调用的协议结构不合格时，整轮不分发。[工具批次测试](../../../../backend/tests/unit/integrations/ai_api/test_chat.py)在合法调用后追加畸形调用，验证执行器接到的调用数为零。

[有界循环](../../../../backend/app/integrations/ai_api/tool_loop.py)顺序执行工具，按调用 ID 写回文本，观察图像在工具消息后单独提供。未注册工具和无效参数只返回受控失败。按工具名和规范化参数判重，当轮或紧邻上一轮已执行的调用不重复访问材料。默认最多 16 轮工具，耗尽后仅接受最终回答。`json_object` 模式的结构错误允许一次关闭工具的修复，最终结果仍须满足 Schema 和字节限制。

## 4. 取消、预算与恢复

DEC-RUN-03。排队消耗同一执行时限。任务心跳和[模型步骤监控](../../../../backend/app/services/analysis_execution/monitor.py)分别检查运行所有权与外部调用。当前进程一个模型槽。取消、换代或心跳异常将取消信号传到调用方，先等待传输关闭，让私有网关收到断开信号。退出路径回收心跳和已取得的槽。必须在剩余预算内发起调用。单步模型额度和步骤内工具轮次是两个计数。

DEC-RUN-04。`analysis_step_results` 使用 `(run_id, step_key)` 识别步骤。更新前核对所有者、attempt、有效期和输入摘要。

| 读取结果 | 动作 |
| --- | --- |
| `new` | 事务内登记开始并扣用步骤预算，提交后执行模型操作。 |
| `replay` | 同一摘要已有成功值，返回该值。 |
| `failed` | 传播已知失败类别。 |
| `unknown` | 已开始且无终态，停止自动调用，保留对账线索。 |
| 同键换参 | 拒绝写入，不能覆盖原值。 |

未执行、已知失败、结果未知三者分别处理。处理器发现同一 Run 仍在执行且租约有效时不得并发接管。执行异常且已过期时由 `reconcile` 核对状态。供应商是否计费不能从本地断线推断。消息、执行历史和普通日志不保存请求正文、工具图像、原始回答或授权材料。

## 5. 技术验证

用可控模型复现双调用、重复 ID、取消、结构修复和结果未知。真实数据库验证同键冲突、过期执行者、迟到发布和重启对账。正式模型和真实成本只在明确授权后验收。[工程约束](../../../PROJECT.md#agent-protocol-standards)规定协议与项目规则如何区分。
