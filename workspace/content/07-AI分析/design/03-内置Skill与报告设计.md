---
owner: analysis
status: active
description: 核对八种内置方法的适用输入、冻结来源、结果合同和报告导出的归属。
---

# 内置Skill与报告设计

> 来源见[内置Skill与报告需求](../requirement/03-内置Skill与报告需求.md)，实施与验证见[内置Skill与报告实施计划](../plan/03-内置Skill与报告实施计划.md)。

## 1. 方法目录

DEC-SK-01。[注册表](../../../../backend/app/services/analysis/skills/registry.py)从一级目录的 `SKILL.md` 载入方法，按顺序值和 ID 排序。固定摘录按 `modules/manifest.json` 核验字节，完整包由 `upstream/manifest.json` 校验。方法声明决定输入与结果合同。保存了一个源包不代表开放了该包的所有工具。

| ID | 界面名称 | 输入 | 输出合同 |
| --- | --- | --- | --- |
| `video-review` | 成片审阅 | video | structured-report |
| `video-breakdown` | 素材拆解 | video | structured-report |
| `video-shots` | 逐镜拉片 | video | structured-report |
| `video-to-article` | 公众号成稿 | video | video-article |
| `screenplay-analysis` | 剧本审阅 | screenplay | screenplay-analysis |
| `article-format` | 文章文档整理 | screenplay | structured-report |
| `wechat-format` | 公众号文档整理 | screenplay | structured-report |
| `xhs-format` | 小红书文档整理 | screenplay | structured-report |

`screenplay` 是文本材料的接口类别。文档整理尊重原文结构，不凭空生成场景。目录由 `GET /api/analysis-skills` 返回，视频和文档分别经 `POST /api/downloads/{download_id}/analyses`、`POST /api/documents/{document_id}/analyses` 创建。

## 2. 生成与判定

DEC-SK-02。创建时保存方法与来源快照。执行器按输入类型和结果合同选择。视频观察按实际可读区间标注，不能把抽检说成逐帧检查。长剧本分段结果需回到同一来源汇总。输出交给[业务规则](../../../../backend/app/services/analysis/rules/contracts.py)进行类型、字段和内容校验，再由当前执行者条件发布。空报告、来源错配和无效结构不标为成功。

## 3. 文件、权限与补偿

DEC-SK-03。`GET /api/analyses/{analysis_id}` 返回可读结果，`/runs` 用于核对各次执行。`report.md` 和 `report.docx` 从已保存的成果交付。Markdown 保留层级、列表、代码和证据位置，DOCX 对应为可读段落和表格。管理查询权限不自动授予下载资格。

视频转文章还生成 `report.html`。[渲染适配器](../../../../backend/app/integrations/baoyu_report.py)先校验固定的 baoyu 来源包，再把正文通过标准输入交给 [Node 渲染器](../../../../backend/app/integrations/baoyu_report.mjs)。工作目录、用户目录和配置目录都指向一次性临时目录。Windows 额外保留系统运行所需的 `SystemRoot`。渲染进程不继承宿主的模型凭据、个人配置或 Node 启动选项。超过 60 秒、输出为空或超过 16 MiB 时停止交付，取消时结束子进程并等待退出。

[发布器](../../../../backend/app/workers/report/publisher.py)负责生成私有对象，发布记录与 Run 绑定。取消、删除和迟到上传竞争时以数据库状态决定是否接纳，对未接纳对象执行清理。文件生成失败先定位发布任务，不能重跑模型来弥补格式错误。

## 4. 验证

用短视频、长视频、多场剧本和普通文章对照原件。核对目录筛选、引用位置、输入不完整提示、Markdown 语法、解包后的 DOCX 及跨账户拒绝。真实内容验收与序列化测试分别记录。
