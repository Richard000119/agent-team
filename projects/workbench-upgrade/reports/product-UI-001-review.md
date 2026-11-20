# UI-001 独立审核：复审通过；首次拒审历史保留

审核日期：2026-11-20。仅审原型，不代写原型，不启动QA或其他后继。

## 1. 身份、任务门与版本

真实 `session_trace`：Reviewer `a0a7b2e2-ea45-4aec-a8b0-7d396d3edcc8`；Worker `87f51141-3185-4ddc-b2d9-14e0b42a5763`；两者不同真实会话、唯一父级同为 Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`，均无后代。角色标签不构成认证权限。

已实际执行 `team.cmd prompt reviewer workbench-upgrade --task UI-001`。领取/提交不由Reviewer重做。读取[任务账本](<projects/workbench-upgrade/tasks.json>)，UI为review、assignee为UI-001-researcher-87f51141、提交10:38:30+08:00；PROD/ENG/UX均completed且approved。UX审核10:23:42早于Worker会话创建10:24:54。文件修改时间HTML10:37:48、notes10:38:20，均早于提交。

PowerShell Get-FileHash及Node crypto分别实算，结果一致：

| 产物 | SHA256 |
| --- | --- |
| [HTML原型](<projects/workbench-upgrade/artifacts/prototype.html>) | D5DFAE1FDFECF05A9139E5BFC26FECB5AA90414F806279E4CE70440A1FDB3B57 |
| [原型说明](<projects/workbench-upgrade/artifacts/prototype-notes.md>) | 337A48F54D25EA12C14A93277ECB653B88F5CFCF2F19A63308F4B4F6F9DBEA6D |

实际阅读README、AGENTS、协议、goal/tasks/decisions、[完整Worker/Reviewer标准](<projects/workbench-upgrade/reports/prototype-delegation.md>)、[已审交互全文](<projects/workbench-upgrade/artifacts/interaction.md>)、需求及模型（模型截断后续读263—348），完整HTML和notes。HTML第8/46/47/49行工具单行截断，使用独立脚本将长行展开实际补读，未遗漏其CSS/任务/团队/交付内容。

## 2. 硬缺口 UI-R1：确认前看不到所确认的任务内容

**判定：须修复后重提。不是要求全产品实现、任意DAG编辑器或全部页签上线。**

[原型preview()](<projects/workbench-upgrade/artifacts/prototype.html#L84-L93>)中readPlan已收集14个字段，然而preview仅写8段，未显示任务组标识missionSlug、priority、constraints，尤其未显示可编辑B任务的taskTitle和taskAcceptance。步骤3静态表格也不跟随B编辑更新。用户勾选“已核对…任务依赖与验收标准”后，confirmPlan仍可成功确认包含未展示任务细节的修订。

这违背[交互P03结构化字段/计划预览/确认契约](<projects/workbench-upgrade/artifacts/interaction.md#L95-L149>)及[原型标准字段拆分、计划预览、确认流程](<projects/workbench-upgrade/reports/prototype-delegation.md#L9-L21>)的核心最小闭环：确认必须让用户可读地核对正在授权的内容。仅“必填非空”不证明展示正确，25项其他检查通过不能覆盖此缺口。

独立实际复现：最终hash版本，完成向导及正反校验后，在步骤3将B标题改成`唯一标题-REVIEW-TITLE-917`，B验收改成`唯一验收-REVIEW-AC-618`，点击下一步；读取真实执行脚本更新后的替身DOM步骤4文本。结果两个字符串均不存在；勾选并确认，wizardStatus出现已确认。输出：

```text
HARD_GAP_PROBE taskTitleVisible=false taskAcceptanceVisible=false acceptedDespiteOmission=true
CONFIRMED_DEFECT UI-R1: edited task title + task acceptance omitted from confirmation preview while confirmation succeeds.
```

**明确修复项（原Worker执行）：**

1. 预览必须从当前readPlan值显示全部14个字段或语义等价清晰分组；补slug/优先级/约束及B任务标题、任务验收，不用固定示例文本顶替。保留已正确显示的目标、范围/排除、资料、成果/组验收、团队、候选负责者和依赖。
2. B任务摘要/预览应一致呈现当前编辑内容；A/B/C是有限示例可保留，不要求新增任意任务行。确认应核对同一当前修订快照，编辑仍撤旧确认。
3. 用改过的标题、组/任务验收、slug/priority/constraints独立可见性用例重跑，兼测保存恢复、缺项/自环/循环、重复确认、修改失效和零网络；更新notes真实测试记录、两产物新hash并正式重提，不沿用本次版本审核。

## 3. 实际验证和通过边界

独立新建[可执行测试证据](<projects/workbench-upgrade/reports/ui-review-test.txt>)，使用现有Node v24.17.0内置fs/vm/assert/crypto，无安装、无server。命令：

```powershell
node projects/workbench-upgrade/reports/ui-review-test.txt
```

最终命令正常exit 0：**25项基础检查通过，另有1项缺陷复现成功；后者不是验收通过。**证据文件含可重跑替身实现、断言及失败历史；它不是真实DOM、浏览器、视觉或屏幕阅读器测试。

- 七页导航及跨页下一步；四步向导；现有映射部分的动态目标/范围/排除/资料/交付/组标准/候选人预览。
- 背景与计划演示localStorage保存、重新初始化恢复；刷新不恢复已确认授权；拒绝存储时提示失败且输入保留。没有宿主写入。
- 必须勾选才确认、重复确认不重复授权；关键字段input撤旧确认并清勾选；返回编辑正常。没有独立“撤销未执行确认”按钮，只以编辑撤销；为有限原型边界，不单列新增硬缺口。
- 空目标/范围/交付/组验收/B标题/B验收、非法slug、无背景、自依赖和B→C→B均阻确认；步骤3错误不进预览，关闭后定位首错误且保留输入。
- 搜索任务/成果、退回说明、保存意见不投递；模态focus/Tab/Escape/返回触发者按替身事件执行；输入label（含启动时动态补齐）、dialog/status语义和禁用文字静态核实。
- 最终markup无重复ID，outputItems改名后的脚本执行正常；模型/真实调研/执行/通过等控制禁用；无远程资源、CSS url/import、网络调用入口；vm暴露网络陷阱调用计数0，脚本人工审读无API投递/自动下发。
- CSS有950px两列、680px单列/导航横向/表格data-label卡片/向导滚动。outline:none有对应input/textarea/select:focus边框+阴影替代，不将“没有:focus-visible”错误地当成无聚焦样式。只核源码，不声称真实窄屏可读或对比度达标。

测试自身异常透明披露：前两次都在23项行为通过后因Reviewer对focus CSS的过严/过宽假设exit 1；检查完整CSS后修正断言，未改原型。第三次24项通过exit 0。加入缺陷探针后的首次输出用Select-Object -First截断管道导致exit 4294967295，定位为stdout提前关闭，去管道后最终25项+缺陷复现完整正常返回。没有隐藏失败或把替身问题归责Worker。

## 4. 非阻断边界与未执行

notes已披露状态/来源下拉未筛选、非列表页签仅提示、团队不能保存/应用、有限A/B/C与B任务编辑、其他入口只解释未接入。以任务最小可交互覆盖评估，均不作为要求产品全面上线的拒绝理由。背景发布弹窗也明确hash未有、不成为可信基线。演示/未连接宿主及示例范围全局明确，不把2/5与V1/V2示例当真实任务记录。

剩余非阻断体验风险：弹窗遮罩点击的原始处理不走closeDialog，可能不返回焦点；背景演示保存未含gap且预览研究目标仍固定示例；窄屏demo顶栏隐藏但侧栏示例文字保留；团队/筛选外观可编辑但非功能支线须持续醒目标识。可后续改进，不扩大本次修复。

**未执行**：真实浏览器打开、视觉截图、实际CSS布局、移动设备、屏幕阅读器/可访问性树/对比度、真实file URL存储兼容性、插件API、宿主模型/消息、真实调研、版本快照审核、迁移、未来AC全端到端。没有图像生成或新server；没有改HTML/notes/其他Worker文件。

## 5. 正式决定

Reject，理由UI-R1。已真实执行 `team.cmd review-task workbench-upgrade UI-001 --reject --reviewer UI-001-reviewer-a0a7b2e2 --feedback ...`，CLI正常返回“审核结果: 退回修订”。随后read回读[账本](<projects/workbench-upgrade/tasks.json#L128-L162>)确认：UI status=blocked、review.approved=false、reviewer=UI-001-reviewer-a0a7b2e2、at=2026-11-20T10:44:44+08:00，review_history保留本次拒审。QA必须继续等待新版本重新提交并独立通过，Reviewer不启动后继、不归档。

## 6. UI-R1 新版本独立复审（2026-11-20）

本节为最新结论，上述第1—5节完整保留首次拒审版本及证据，不用旧版通过覆盖历史缺陷。此次只聚焦UI-R1和回归，不扩展支线。

复审前实际read[账本](<projects/workbench-upgrade/tasks.json#L128-L157>)确认UI已review、assignee未变、review=null、review_history保留10:44:44拒审，重提时间10:48:26+08:00。已读新HTML相关正文/完整变更函数及新notes（新增63—78修订历史）；同一独立Reviewer继续审核，前述真实会话独立性不变。

PowerShell及Node crypto再次各实算，与Commander提供值、notes声明一致：

| 产物 | 本次新SHA256 |
| --- | --- |
| [HTML原型](<projects/workbench-upgrade/artifacts/prototype.html>) | C2F2DE5D03A0428C8B745BD9B1700459D38ADA40763E0596D9D88AAF84CA573A |
| [原型说明](<projects/workbench-upgrade/artifacts/prototype-notes.md>) | 8AB5B34057B5A829448D3A6A2D2955DEFBD97BC95320806518338A60D86E5EF3 |

### 6.1 修复核实

[readPlan/preview/syncTaskSummary](<projects/workbench-upgrade/artifacts/prototype.html#L84-L98>)现在将14字段分组写入步骤4实际DOM文本，标题、任务验收、slug、priority、constraints不再遗漏；步骤3B行有独立ID，在初始化、input和恢复后同步任务标题、任务验收/成果、候选人、依赖。预览白空保留多行。input仍递增revision、清confirmed及勾选；确认事件从当前readPlan校验及展示，无宿主写入。

我实际修改本人[独立测试证据](<projects/workbench-upgrade/reports/ui-review-test.txt>)：保留旧缺陷与首审执行日志，把旧false负断言改成修复必须true，并自行添加14字段fixture和正断言，不以Worker内存转换输出当独立证据。实际运行同一Node命令，**首次复审执行即正常exit 0**：

```text
SUMMARY 25 baseline checks passed
UI_R1_RETEST taskTitleVisible=true taskAcceptanceVisible=true confirmed=true
PASS 26 UI-R1 all14 current field values in confirmation preview + synchronized step3 B summary
PASS 27 UI-R1 all14 persisted and recovered, current B summary after boot, no authorization restored
PASS 28 UI-R1 every key field edit withdraws confirmed revision and clears checkbox
FINAL_RETEST_SUMMARY 28 passed; 25 baseline + 3 focused regressions + fixed title/acceptance assertions.
```

具体覆盖：14字段当前值均在步骤4可读文本（含多行成果/标准）；可编辑文本与优先级使用不同于默认的独立标记；单选团队/可信背景、合法前置保留现有唯一合法选项，不伪造另一真实版本。步骤3B摘要实时同步。保存后逐字段核对存储、重新boot逐字段恢复、摘要一致、再进入预览14值一致且不恢复确认授权。逐个触发全部14字段input，均撤销确认并取消勾选。25基线全部重跑，仍覆盖七页、草稿恢复、必填/自环/循环反例、重复确认、存储失败、模态/搜索/无网络/禁用/静态标签与窄屏CSS，无回归。

Worker原样旧测试exit 1是历史缺陷期望失效，已在notes透明记录。我未照抄这个失败作通过；以上是Reviewer正式更新期望后独立执行的新版本结果。

### 6.2 最新结论与边界

**UI-R1已在本原型最小可交互范围内关闭；复审Approve。**这是本地HTML设计原型审核，不是产品上线、真实视觉验收或真实宿主端到端能力认证。原第4节非阻断支线、遮罩焦点/背景缺字段等风险和全部未执行项继续有效。本次仍只用Node内置vm替身DOM+静态检查，没有浏览器/视觉/移动/屏幕阅读器/file URL真实存储测试，没有安装依赖、启动server或改原型。真实CLI `review-task ... --approve --reviewer UI-001-reviewer-a0a7b2e2`已正常返回“审核结果: 通过”；随后read回读[账本](<projects/workbench-upgrade/tasks.json#L128-L168>)：status=completed、review.approved=true、at=2026-11-20T10:50:57+08:00；review_history同时保留10:44:44拒审与10:50:57通过。未启动QA或任何后继。

