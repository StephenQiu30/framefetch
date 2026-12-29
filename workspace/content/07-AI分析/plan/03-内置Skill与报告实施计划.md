---
description: 逐一验证方法目录、来源指纹、业务输出校验和 Markdown、DOCX 文件内容。
---

# 内置Skill与报告实施计划

> 主 PRD 见[内置Skill与报告产品验收](../prd/03-内置Skill与报告.md)，技术约束见[内置Skill与报告设计](../design/03-内置Skill与报告设计.md)。

## 验证准备

准备部署者有权使用的素材，覆盖有对白的视频、低信息画面、分场剧本和普通文章。记录输入种类与匿名样本编号，先核对服务能力和资源包完整性，再安排经授权的在线任务。

## 任务和证据

- **T-SK-01**　对照[方法目录](../../07-AI分析/design/03-内置Skill与报告设计.md#1-方法目录)逐项检查 ID、输入、显示名称与结果合同。运行 `tests/unit/services/analysis/skills`，验证 AC-SK-01。
- **T-SK-02**　运行 `tests/unit/services/analysis_execution` 和 [结构化报告用例](../../../../backend/tests/unit/services/analysis/test_structured_report.py)。实际读者按每项方法的任务抽查可定位证据，记录命中和缺口，验证 AC-SK-02。
- **T-SK-03**　运行 [DOCX 渲染](../../../../backend/tests/unit/integrations/test_analysis_report_docx.py) 和 [发布生命周期](../../../../backend/tests/unit/workers/report/test_report_lifecycle.py) 测试。对视频转文章再检查 [HTML 进程隔离与取消](../../../../backend/tests/unit/integrations/test_baoyu_report.py)和[入库发布](../../../../backend/tests/unit/repositories/analysis/test_publication_admission.py)，核对三种文件不含编辑附录。下载实际文件并用目标编辑器打开，比较中文、表格、链接与换行，验证 AC-SK-03。

## 非功能验证

T-SK-04 覆盖 NFR-SK-01。复核每个方法的来源记录、包清单与指纹。在同一素材的不同 Run 间切换并分别导出，确认每份报告只含该次结果，导出前后的模型调用计数相同。

## 异常与恢复

若合同不兼容，停止新方法接单，保留已保存的结果和冻结方法，通过旧结果读取用例定位。按原发布记录清理未接纳对象。八项真实官方调用与多端验收需按样本逐一留证，结果入口见[待办](../../../../BACKLOG.md)。
