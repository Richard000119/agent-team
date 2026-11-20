# QA-001 独立审核报告

## 1. 身份、对象及结论

- Reviewer真实session：`d9fa9cf9-5ae1-4615-8719-2ac289fb4a44`；唯一稳定CLI身份：`QA-001-reviewer-d9fa9cf9-5ae1-4615-8719-2ac289fb4a44`。
- Worker真实session：`90357e9e-3d5a-49b8-9ef9-8ee79b54ba93`；assignee：`QA-001-test_engineer-90357e9e-3d5a-49b8-9ef9-8ee79b54ba93`。实际session_trace核实双方不是同一会话，均为Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`直属，无后代；不是仅换角色名称自审。标签/谱系流程证据不是强身份认证。
- 审核对象：[迁移与试用报告331行](<projects/workbench-upgrade/artifacts/migration-and-trial.md#L1-L331>)；PowerShell Get-FileHash独立实算SHA256：`6D85977A0F25F656C1293AB05B5031E587028A063EE87421C28FB3E1B6E928A7`，与交审值完全一致。
- **结论：PASS / approve。** 满足QA-001的迁移方案、真实流程核查及证据边界标准，无必须退回的硬缺口。接受的是设计交付及当前有限试用证据，不是新产品上线、浏览器验收、完整迁移或宿主端到端通过。
- 仅手工写本报告；不启动/领取QA，不修改上游产物/源码/安装包，不执行finish-project。正式审核产生的任务/事件变化仅通过CLI。

## 2. 方法、版本及采样边界

已实际读取README、AGENTS、协议、goal、最新tasks/events/project/decisions、团队配置、工程QA brief（尤其第6—7节）、原始六反馈及桌面有效业务文本、四份上游独立审核（含UI第6节）、五份上游成果和本报告对象。报告331行以分段read补读，未把中间裁剪当全文；上游长文按关键模型/状态/兼容/交互条款核对，不以标题计数替代包内容检查。桌面213行导出CSS不作业务依据。源码抽查CLI状态门、服务端身份/控制/管理投递、manager-store、bridge和observe；源码事实仍标C，不当作安装GUI成功。

实际执行Reviewer prompt、status/ready、hash及UTF-8 JSON快照比对。11:10:37+08:00的CLI：active，completed4/review1，QA=review，status与ready均exit0，ready空。审核前[QA账本](<projects/workbench-upgrade/tasks.json#L108-L128>)记录11:05:13提交、review=null、history空、唯一产物及assignee正确。报告写作时“in_progress/待提交/待审核”有明确历史限定，不能误判为当前未提交或提前自审。

11:10—11:11独立重算全部上游hash，与报告2.2及各审核一致：需求`1FD836FE46FBABCD03A5D2F6535CF52722DAE74399CADAA04BCE3657A8CA5A7B`；模型`F452D8037376F31A9695122C02A0133D4360B7F9A828143D2559FF298AD1387B`；交互`BF223B69F765E9FE0633B56ABEC595436FF6C55AFFEBF596DBDDFB6B6EF9D0C2`；HTML`C2F2DE5D03A0428C8B745BD9B1700459D38ADA40763E0596D9D88AAF84CA573A`；notes`8AB5B34057B5A829448D3A6A2D2955DEFBD97BC95320806518338A60D86E5EF3`。桌面hash亦为`39B8CD036D53FB11B146DA4872054712F0BDD294355141093A6FE403B4D4AB92`。

工作区/profile的src/index及lib/client两对独立重算分别为`126D4D82FEAA6963971B01D42217A8D82C8A385691FE1917226EDCF59FE434BF`及`C6FF4569458B9E059FA44A7860307D8A1A961561EC9384C1C27BCC4E851545EA`，对应两两一致。仅证明这四个磁盘文件，不证明全包或浏览器已加载版本。

## 3. 硬标准逐项判定

下列定位均指[QA报告](<projects/workbench-upgrade/artifacts/migration-and-trial.md>)及所列原始证据，PASS为文档/证据充分性，不把拟定AC算成测试成功。

| 标准 | 判定 | 独立核对与证据定位 |
| --- | --- | --- |
| 账本验收：P0—P3包/依赖/AC、当前真实试用、CLI/代码/GUI分开 | PASS | QA第2—9节；以下十包逐包表和真实事件复核；没有虚构GUI能力 |
| brief6.A 每包实作/排除/依赖/角色/输入输出/兼容/验证/风险回退/估算/人工门 | PASS | QA145—257行，每包明确内容并引用共用163—165行估算与G0—G5；不只是优先级标题 |
| P0基础与首次使用 | PASS | 169—186行：身份只读映射、概览/研究草稿/四步计划；保存不执行，来源及能力未知门控 |
| P1团队/分配/成果版本独立审核及依赖恢复 | PASS | 188—213行：真实Binding、唯一活跃、expected/actual分离、不可变快照/Submission/Review、统一ID/CAS/unknown；未冒称当前CLI强制目标全部约束 |
| P2知识/决策/Change/Activity治理 | PASS | 215—240行：提供与接收/理解区分，K3不切K2，意见不投递、部分应用/补偿、来源覆盖与业务下一步 |
| P3建议及可选自动化研究 | PASS | 242—257行：推断有来源/未知/驳回；P3-B仅go/no-go研究，宿主权限/停止/幂等/结果查询缺失即no-go，非本轮自动调度上线 |
| DAG、最小增量、灰度、数据检查及不满足宿主前提不实施 | PASS | 145—165、259—267行；DAG无循环；P0-B草稿/确认不依赖未来执行P1-C合理；M0—M3及R0—R2与ENG模型第7节一致，不能门控旧写入口不M3 |
| brief6.B 双审核门及真实唯一Worker/独立Reviewer | PASS | events18/26/27及QA23/76—92行；QA10:52:47严格晚于UX10:23:42与UI10:50:57；UI门明确人工附加，不伪写depends_on |
| 五任务、产物、提交/审核/拒审返工时序 | PASS | events7—29、四份审核、任务账本；UI原Worker同一assignee重领/重提，同一独立Reviewer复审，history false/true保留 |
| 原始证据可定位、精确命令/时间/退出/范围/失败透明 | PASS | QA19—58、94—100行；Node脚本、两份快照、基线输出、hash及Commander记录相互印证；UTF-8比较错误不归责产品；不把跨时点计数变动当bug |
| 三层及GUI未执行、不预判QA通过/归档 | PASS | QA5—9、23—43、102—120、288—331行；原型VM非安装GUI；写作时状态与现账本分开 |
| brief6.C 六反馈及六补充独立追溯、用例状态与能力矩阵 | PASS | QA269—309行双组六行逐项实质覆盖；102—120行逐能力列C/T、观察控制、缺口/包/宿主依赖；未把全部能力称全只读或全可控 |
| v0.5.1兼容及工程可实施性 | PASS | server21行0.5.1，QA124—143及ENG模型211—255行；保留旧ID/原文/history/指纹/receipt/outcome，旧approved不升级verified；CLI锁非安全/跨进程事务/调度器 |

### 十包逐包复核

以下均具备负责角色、输入输出与具体验证方法；估算共用假设为后端1/前端1/QA0.5、排除宿主研发和审批等待、20%集成缓冲。人日不是日历承诺。未标独立“排除”小标题的包也以不变基线、只读、不投递、无接口禁用等实作边界实质限定，非硬缺项。

| 包/定位 | 依赖/估算/人工门 | 范围、兼容、验收及回退核查 | 判定 |
| --- | --- | --- | --- |
| P0-A 169—176 | 起点；4—6；G0 | workspace/世代/legacy映射，不写Task；同slug/未知字段/history/原hash验证；错身份或丢字段R0 | PASS |
| P0-B 178—186 | P0-A；7—10；G1，研究另G2 | 概览/授权研究草稿/14字段快照；不直接派发；旧CLI保留、CAS及零网络/浏览器拟验收，R0 | PASS |
| P1-A 188—195 | P0-A；执行再P1-C；6—9；G0/G2 | 团队冻结版、唯一分配/真实Binding，不从标签造Session；并发/恢复/actualModel证据检查，R1保占用 | PASS |
| P1-B 197—204 | P0-A；7—11；G0/G2 | 版本快照/manifest/独立Review；旧路径legacy_unverified；缺文件/自审/漂移/V1拒→V2复审验证，R1保全历史 | PASS |
| P1-C 206—213 | P0-B/P1-A/P1-B；9—14；G2/G5 | 执行前依赖/修订/权限及统一操作；旧指纹命名空间保留；故障注入/unknown不盲发，R1不等于unsend | PASS |
| P2-A 215—222 | P0-B/P1-A/P1-C；6—9；G3 | 精确版本/分配/Session接收；manual仅草稿，K3不改K2；错回执/缺回执反例及R1保旧基线 | PASS |
| P2-B 224—231 | P1-B/P1-C/P2-A；7—10；G3 | 决策影响/逐对象应用，意见不投递；日志不变accepted；部分失败/旧revision/未知成本检查，R1逐对象补偿 | PASS |
| P2-C 233—240 | P0-A/P1-C；5—8；G0 | 业务索引不改原event、100/12窗口/冷态不加载；坏组/stale/重建不重放验证，R0保源 | PASS |
| P3-A 242—249 | P2-A/B/C；6—10；G4 | 仅建议，不改权威；未知/驳回/离线盲评阈值，R0关闭建议 | PASS |
| P3-B 251—257 | P1-C/P2-B/P3-A；3—5；G4单批 | 仅研究宿主授权/停止/查询/幂等，不发试验消息；安全签核与no-go，默认关闭R0 | PASS |

## 4. 真实流程与原始证据复核

### 4.1 事件及版本

[事件全文](<projects/workbench-upgrade/events.jsonl#L7-L29>)显示：PROD09:46:06领取→09:51:42提交→09:55:50通过；ENG09:57:37领取→10:05:42提交→10:09:21通过；UX10:11:34领取→10:17:46提交→10:23:42通过。UI10:25:35领取→10:38:30首提→10:44:44拒→10:45:46原Worker重领→10:48:26重提→10:50:57原Reviewer通过。QA10:52:47领取→11:05:13提交。无下游抢跑；真实trace的成员ID与上游报告对应，组织Lead不是运行祖先。

UI-R1并非虚构设计案例：[UI审核第6节](<projects/workbench-upgrade/reports/product-UI-001-review.md#L73-L107>)保留首次拒审历史与新双hash；[原型修复函数](<projects/workbench-upgrade/artifacts/prototype.html#L84-L98>)从同一readPlan展示14值、同步B摘要、恢复和input撤确认。旧版本工作路径已覆盖，不据新hash补造旧不可变快照。QA明确legacy_unverified，符合当前MVP事实。

### 4.2 快照、脚本及转引证据

独立显式UTF-8解析[QA快照](<projects/workbench-upgrade/reports/qa-bridge-snapshot.json>)与[旧快照](<projects/workbench-upgrade/reports/bridge-snapshot.json>)，11:11:25核得新ok=true、3projects、0errors，本组5tasks/28events，4completed+QA in_progress；旧本组7events。逐项序列化比较：四上游Task与当前账本完全一致；快照28event与当前29event的前28条完全一致，输出`UPSTREAM_FOUR_TASKS_MATCH=PASS; SNAPSHOT_EVENTS_PREFIX_MATCH=PASS`。新增第29条正是QA提交，解释当前review与历史in_progress差异；未误要求历史快照必须含后来的提交/审核，也不将此作为最终归档快照。

[独立可执行VM脚本](<projects/workbench-upgrade/reports/ui-review-test.txt>)含25基线+3回归正断言、14值预览/存储恢复/input失效及零网络检查，原缺陷/测试失败历史仍保留。[UI最终独立执行记录](<projects/workbench-upgrade/reports/product-UI-001-review.md#L90-L107>)及[QA E03](<projects/workbench-upgrade/artifacts/migration-and-trial.md#L23-L43>)明确28项与exit0。本Reviewer核查脚本、原型和原始记录，不重复执行Worker QA或整套23项回归；没有把转引结果标为本人新跑。跨会话搜索Worker的BRIDGE_EXIT原始事件一次30秒超时，未取得该工具轨迹，不作为验证成功；桥快照内容、精确命令、CLI、原事件及当前文件复算提供可独立核验的补证，没有隐去此限制。

[23项历史输出](<projects/workbench-upgrade/reports/baseline-node-tests-utf8.txt#L1-L31>)确列tests/pass23、fail/skipped0；[Commander记录](<projects/workbench-upgrade/reports/commander-run.md#L26-L58>)说明执行环境、管道验收截断和多行summary修正；[磁盘哈希历史](<projects/workbench-upgrade/reports/deployment-hashes.txt>)与本人新算一致。均不证明浏览器已加载或真实按钮点击成功。未刻意发非法start、自审或破坏性迁移来凑反例，代码检查/设计AC与执行结果区分准确。

### 4.3 两组六项实质覆盖

[QA追溯矩阵](<projects/workbench-upgrade/artifacts/migration-and-trial.md#L269-L286>)与[原六反馈](<projects/workbench-upgrade/inputs/用户反馈与本轮范围.md#L5-L10>)及[桌面六补充](<projects/workbench-upgrade/inputs/工作台.md#L43-L276>)一致：

- F1概览/小白→R01/P0-A/B；F2授权调研与来源→R02/P0-B/P2-A；F3任务验收管理→R03/P1-A/B/C；F4团队角色/模型/协作→R04/P1-A/C；F5事件影响/下一步→R05/P2-B/C；F6结构化字段→R06/P0-B/P1-C。均PASS。
- K1 Project/Mission及复用团队→R07/P0-A/P1-A；K2决策中心→R08/P2-B/P1-C；K3成果一等对象→R09/P1-B；K4知识版本/接收→R10/P2-A；K5依赖及异常恢复→R11/P1-A/C；K6变更闭环→R12/P2-A/B。均PASS。
- 每行还连接模型/UX/UI边界与真实E证据；没有用UI样例替代真实Knowledge Receipt、Change或宿主模型生效。

## 5. 非阻断风险与未执行

1. 浏览器真实布局/320—950px窄屏、可访问性树/读屏/对比度、真实file URL localStorage、安装GUI点击与HTTP完整授权链未测。VM替身DOM不能替代。
2. 当前CLI的标签不同检查与文件路径不构成强独立认证、不可变版本或完整Submission绑定；新状态/版本/CAS/唯一Assignment仍待实现。
3. 真实自动调研、模型目录/切换及actualModel回读、精确知识接收、管理Command/Outcome、宿主超时/崩溃/中断换人恢复、M0备份恢复及M1—M3迁移/回退、P3自动调度未执行。
4. 原型已披露未实现的筛选/视图/团队保存、有限A/B/C、遮罩焦点、背景缺字段与窄屏标识风险继续有效；不扩大为本轮全产品实现要求。后继按包补真实浏览器验证。
5. 新存储/权限/保留、host幂等/结果查询、旧写入口门控未定；保守只读/草稿/unknown，不满足前提不得实施对应控制。回退不能unsend、不能覆盖切换后有效成果或遗忘活跃执行者。

## 6. 正式决定与后续边界

已实际执行 `team.cmd review-task workbench-upgrade QA-001 --approve --reviewer QA-001-reviewer-d9fa9cf9-5ae1-4615-8719-2ac289fb4a44 --feedback <本节所述完整审核意见>`；feedback实际为单行中文详细意见，含独立身份、报告完整hash、双门时间、五任务及返工证据、十包/追溯、VM/GUI边界和Commander归档责任，并非字面占位符。

真实返回：`审核结果: 通过`、`REVIEW_EXIT=0`。随后status返回`active | 100% (5/5 tasks)`、`completed: 5`、`STATUS_EXIT=0`；再次实算QA产物hash仍为`6D85977A0F25F656C1293AB05B5031E587028A063EE87421C28FB3E1B6E928A7`。

实际read回读[QA任务记录](<projects/workbench-upgrade/tasks.json#L108-L140>)：status=completed，review.approved=true，reviewer为本报告唯一稳定身份，review.at=`2026-11-20T11:17:44+08:00`，history追加同一记录，原Worker assignee和产物未变。[事件第30条](<projects/workbench-upgrade/events.jsonl#L30>)有相同真实task.reviewed；[项目元数据](<projects/workbench-upgrade/project.json#L4>)仍active。正式批准完成QA-001独立审核，不等于项目已归档。Commander仍须独立核实五任务当前状态、成果可访问、剩余决定/unknown、最终快照和关闭条件，再自行决定finish-project；本Reviewer未代归档。无后台任务。
