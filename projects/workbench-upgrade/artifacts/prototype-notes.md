# UI-001 本地高保真可交互原型说明

## 身份、版本与打开方式

- Worker 实际 session：`87f51141-3185-4ddc-b2d9-14e0b42a5763`；assignee：`UI-001-researcher-87f51141`；session_trace 已核实唯一父级 Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`，无后代。
- 实际执行 `Get-Location`、`.\team.cmd prompt worker workbench-upgrade --task UI-001`；读取账本确认 PROD、ENG、UX 全为 completed / approved 后，真实执行 `start-task` 返回“已启动 UI-001”。没有接管其他执行者。
- 双击 [prototype.html](<projects/workbench-upgrade/artifacts/prototype.html>)，或在浏览器中打开该文件的本地绝对路径。无需服务端、网络、CDN 或安装依赖；不替换当前 DSH GUI。所有 CSS / JS 均内联，无图片资源。
- 若浏览器限制 file URL 下的 localStorage，页面会提示保存失败并保留输入；可继续预览。演示草稿仅保存到浏览器本地，不写项目账本。清理浏览器该文件的存储即可重置，关闭重开未必清除草稿。
- HTML 提交前 SHA256：`C2F2DE5D03A0428C8B745BD9B1700459D38ADA40763E0596D9D88AAF84CA573A`。此说明文档本身的摘要以后续提交工具输出为准，避免自引用。

## 输入与语义

已读取 README / AGENTS / 协议 / teams、项目 goal/tasks/decisions、两份输入全文、已审 [requirements](<projects/workbench-upgrade/artifacts/requirements.md>)、[data-model](<projects/workbench-upgrade/artifacts/data-model.md>)（截断后续读263—348）、[interaction](<projects/workbench-upgrade/artifacts/interaction.md>)383行、[UX独立审核](<projects/workbench-upgrade/reports/product-UX-001-review.md>)与[原型强制委派](<projects/workbench-upgrade/reports/prototype-delegation.md>)。

当前工作区兼容长期 Project，tracker project 兼容任务组，独立 Mission 模型尚未上线。全部业务名称、数字、状态、时间、版本、审核结论都是设计示例，不是本任务真实账本的实时投影。侧栏始终标“设计演示 · 全部业务数据为示例”，顶栏标“未连接宿主”。已确认/已记录/推断/缺失/未接入是在此示例作用域内演示可信度体系，不是宣称已有真实证据。

## 页面与需求 / 模型映射

| 页面 | 对照已审UX | 需求/用例 | 字段与状态 |
| --- | --- | --- | --- |
| 概览 | P01 | R01/R07，AC01/14/15 | Project.goal，Mission进展，Task.status；已验收2/5为全任务口径；来源和演示时间明确；不以Session统计进度 |
| 背景 | P02 | R02/R10/R12，AC02/03/12/13 | Knowledge来源/草稿；Version确认/hash门；Receipt投递、接收、时效分开；未接入调研与核对按钮禁用 |
| 任务组向导 | P03 | R06/R07/R11，AC04/09/10/13 | Mission.slug/goal/scope/exclusions/priority/constraints/expectedDeliverables/acceptance/knowledgeVersionIds/teamVersionIds；Task标题/候选人/标准/前置；planRevision/confirmedPlanRevision在内存模拟 |
| 团队 | P04 | R04，AC07/13/16 | Team角色、职责、审核分工、协作；期望模型记录与实际未知分开；在途不自动换版 |
| 任务管理 | P05 | R03/R09/R11，AC04/05/06/16 | Task依赖、状态、负责人/attempt、成果覆盖；Submission待审不计完成；阻塞原因预览不改账本 |
| 交付目录 | P06 | R09，AC05/06/14/15 | Deliverable→Version→Submission→Review；版本历史、来源不足退回、完整性未核实；正式通过禁用 |
| 动态/决策 | P07/P08 | R05/R08/R12，AC08/11/17 | Activity发生/影响/下一步/覆盖；Decision意见和Command结果分开；保存意见不投递 |
| 高级执行详情 | P09（折叠） | R03/R04/R05/R11 | 实际会话、Binding、模型、Command结果未知；不造真实hostSessionId；仅从任务详情展开，不设会话一级导航 |

没有新造 Mission.title / deadline 持久字段；标题为页面文案，时间约束保存在约束文本中。任务候选人只属于演示计划，不伪装真实Assignment或已核实Session。

## 可操作范围

真正可交互的本地行为：

1. 七个主页面导航；概览下一步入口与跨页按钮。
2. 背景字段编辑；演示草稿 localStorage 保存和刷新恢复；研究任务、发布前提弹窗预览。
3. 任务组四步向导，目标/标识/资料/范围/排除、成果/验收/约束、团队/任务/前置/候选负责人分字段输入；计划预览使用当前表单值，不是固定截图。
4. 完整性校验：空目标/范围/成果/标准、非法slug、暂无背景、自依赖和B→C→B循环阻止确认；错误弹窗保留全部输入，关闭后聚焦首个错误字段。
5. 任务组草稿保存与刷新恢复；确认需要勾选清单；重复确认当前修订不重复授权；关键字段input提升修订并撤销旧确认。只在内存模拟confirmed，不投递、不改真实任务。
6. 任务名与交付物名搜索；阻塞/退回/决定预览；保存意见仅显示本地模拟提示，不写持久Decision，不声称后台成功。
7. 原生 details 高级折叠；弹窗单一关闭按钮聚焦、Escape关闭、Tab保持在弹窗、关闭返回触发者（错误时返回错误字段）。输入有label，错误与禁用原因不只靠颜色。

明确未实现的原型支线：任务状态/来源下拉暂是展示控件，尚未筛选；列表以外的看板/依赖视图页签点击会提示“该视图尚未实现”；动态页签也只提示而不冒充切换；团队文本可编辑但保存/应用禁用；未接入的其他入口显示说明弹窗。任务组只提供A/B/C示例计划和B任务编辑，不支持任意增删任务行或真实依赖DAG编辑器。不是所有UX操作的产品实现，但核心目标→草稿→字段拆分→预览→人工确认真实可交互。

所有真实启动、调研投递、模型应用、宿主写入、登记成果、独立通过、团队版本保存/应用均禁用或仅解释未接入。无fetch / XMLHttpRequest / WebSocket，无真实API、自动调度、创建会话或自动下发。关闭页面不等于停止真实执行；本原型没有启动任何执行。

## 视觉和窄屏设计

深色侧栏与浅底白卡片建立层级，蓝色单一主行动，状态用文字+颜色；目标、下一步、已验收分母优先，不以技术统计占满首页。950px以下指标两列，680px以下导航横向紧凑、卡片单列、任务表转纵向标注卡片，向导横向可滚，预览在表单后。已写CSS但没有实际浏览器截图或窄屏截图验证，不能宣称视觉验收通过。中文主线优先，少量状态/模型技术词用于映射和高级解释，不冒充产品上线。

## 真实自检与限制

实际使用现有 Node v24.17.0 的内置 vm / assert 执行内联脚本，未写额外测试文件、未安装任何依赖。替身DOM不是浏览器：

- 第一次替身测试 exit 1：自制click未实现事件冒泡，导致导航容器监听未触发；定位为测试替身缺陷，不是原型导航代码错误。
- 第二次替身测试 exit 1：替身document.querySelector未覆盖预览面板，产生null。补齐替身选择器后重跑。
- 第三次正常返回：`VM_DOM_PASS: pages=7 navigation wizard confirmation local-save invalidation self-dependency cycle missing-acceptance no-network`。
- 随后最终静态检查曾两次exit 1，真实发现交付目录section与成果textarea重复使用deliverables ID；第二次最初误以为脚本选择器误计，实际定位仍为真实重复。已将成果textarea改为outputItems，并同步标签、字段读取、校验和预览引用。补充把V1退回与V2待审的跨页示例统一。最终正常返回：`FINAL_STATIC_PASS syntax unique-markup-ids=61 no-network responsive modal-label outputItems-mapping`。这次修复后未重跑整份替身DOM测试；字段改名与语法通过静态映射核实，仍需独立Reviewer复查。

未执行：真实浏览器打开与点击、截图/视觉对照、屏幕阅读器与移动设备、真实file URL持久化兼容性、插件API、宿主模型切换/投递、真实审核、实际迁移和未来AC端到端。没有浏览器工具，严格不把Node替身DOM叫浏览器测试。也未启动替代server、修改插件、安装浏览器、调用图像生成或改其他Worker文件。

## UI-R1 退回修订与最终回归（2026-11-20）

独立Reviewer于10:44:44+08:00正式reject：步骤4虽然读取14字段却漏展示B任务标题/任务验收、slug、优先级和约束，步骤3静态B摘要不同步。已读取[审核报告](<projects/workbench-upgrade/reports/product-UI-001-review.md>)及[可执行回归证据](<projects/workbench-upgrade/reports/ui-review-test.txt>)，以原assignee真实重新start-task成功。此节为当前修订证据；上节保留首次提交历史，不代表当前版未重测。

最小修复：preview从同一readPlan当前值分组显示全部14字段，含任务组标识、目标、范围、排除、优先级、资料、成果、组验收、约束、团队、任务标题、前置、候选负责者及任务验收。步骤3的B标题、任务验收/成果、候选人、前置摘要在初始化/恢复/input时同步；多行预览保留换行。input仍提升修订、清空确认及勾选；不扩展其他支线，不改Reviewer证据。

实际测试：

1. 原样运行 `node projects/workbench-upgrade/reports/ui-review-test.txt`，25项基础回归全部通过，旧缺陷探针输出titleVisible=true / taskAcceptanceVisible=true。程序exit 1在原测试第65行，因为该历史缺陷复现断言故意期待false；这个exit不是总体通过，也不是掩盖失败，说明旧缺陷预期已经不成立。
2. 为保持Reviewer证据文件原封不动，在Node内存读取该测试，只将第65行两个false断言改为true，并将“缺陷复现”日志改为“已修复”；附加独立14字段探针。第一次执行测试作用域与外层fs冲突exit 1，改用vm.runInNewContext隔离后正常exit 0。
3. 最终在当前HTML hash上完整重跑25项基础回归 + UI-R1标题/任务验收可见断言 + 独立14字段当前值可见探针。修改每个可编辑字段为另一合法值（含slug、优先级、约束、组/任务验收及标题），核对步骤3摘要、步骤4全部14字段；确认、保存、重新boot逐字段恢复、恢复摘要一致；再修改约束，确认失效且取消勾选。无网络调用。
4. 最终真实输出：`SUMMARY 25 baseline checks passed`、`FIXED_UI_R1 title and task acceptance visible before confirmation.`、`UI_R1_REGRESSION_PASS all14 current fields visible; step3 summary current; all14 save/restore; key-edit invalidation; zero-network`。现有回归同时覆盖缺项、自环、循环、重复确认、存储失败与恢复、模态键盘和静态无网络。未改Reviewer文件，只在内存转换旧缺陷断言。

依然只有Node替身DOM与静态验证，无真实浏览器/视觉/窄屏/宿主集成测试；不把修复自检当独立approve。新HTML hash见页首；notes hash由提交输出提供。原Reviewer应独立复审，QA仍等UI通过。

本交付只提交审核；独立Reviewer应核对产物hash、真实会话独立性、交互字段、静态无网络、门控及以上缺项是否满足原型范围。QA还必须等待UI独立通过，Worker不自审、不启动QA、不归档项目。
