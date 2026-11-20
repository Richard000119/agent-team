# workbench-p0 QA委派与独立验收门

日期：2026-11-20，UTC+08:00。**本文只是QA Lead交Commander的待执行brief，不是QA执行报告、ARCH批准或上线结论。当前不启动任何Worker，不领取QA-001，不代写实现。** 后续正式ARCH及依赖审核证据由Commander路由，再决定是否启动。

## 1. 真实身份、输入与当前闸门

- Commander：`session-20913093-3207-435d-bc7b-8d84f13fde04`。QA Lead：`08a0d83a-cee3-45d9-b0a6-5ba40eee3e7b`；实际session_trace确认直属Commander、无后代。QA Worker/Reviewer均未创建、ID未分配；未来由Commander填真实ID，不用角色名冒充实际成员。
- 已实际执行 `Get-Location`（工作区D盘agent-team）、`.\team.cmd prompt team-lead workbench-p0 --team qa`；已读[README](<README.md>)、[AGENTS](<AGENTS.md>)、[规则](<protocols/agent-rules.md>)、[结果协议](<protocols/task-status.md>)、[团队](<teams/teams.yaml>)、[目标](<projects/workbench-p0/goal.md>)、[任务](<projects/workbench-p0/tasks.json>)、[工程brief](<projects/workbench-p0/reports/engineering-delegation.md>)、[Commander记录](<projects/workbench-p0/reports/commander-run.md>)、[ARCH草稿](<projects/workbench-p0/artifacts/p0-architecture.md>)及[迁移报告](<projects/workbench-upgrade/artifacts/migration-and-trial.md>)，重点迁移第5节、P0-A/P0-B和第7节。
- 读取账本时ARCH-001=`review`，review=null；BACK-001/BACK-002/FRONT-001/QA-001均pending。QA-001账本依赖恰为BACK-002、FRONT-001；BACK-002再依赖BACK-001，BACK-001和FRONT-001依赖ARCH。**不得因有ARCH文件或ready输出就提前启动。** 工程brief第5节部分ID仍为历史建议，以现账本和正式已审ARCH为准。
- 已完整读取ARCH草稿全部273行：14入口及完整Task数组、额外描述/角色/交付/审核字段、11个P0 action均纳入下方矩阵。ARCH标题/正文自称冻结仅是作者表述，当前尚未独审；本文引用的接口、路径、错误码和schema均是**草稿候选检查项**，不授予冻结效力。收到正式版本后记录新hash、批准Reviewer和review时间，与本文逐条diff；如合同改变，Commander路由QA Lead修订门禁，不能让Worker各自猜测或放宽安全不变量。
- 采集SHA256（仅锁定本次读入版本，不表示批准）：ARCH草稿=`BD20A29EC602393EE81C4FDA16A0E5954F3993DA02B0DC8F1A1B47EA4BB81DEB`；任务文件=`AC80BAD753CA3344C5853E18ADBB7051C4571C1D1E3169E1BBAA402A042A8D0E`；工程brief=`B28F0079B16D69B6A6447D37A05D5779D9E0691EB1C828B81E6A9106F3623024`；迁移报告=`6D85977A0F25F656C1293AB05B5031E587028A063EE87421C28FB3E1B6E928A7`。账本会继续合法变化，不能用该hash要求活动账本永远不变。
- 本Lead仅静态读输入并生成brief；未运行产品测试、构建、打包、恢复、HTTP/GUI或模型探测，未修改源码/配置/安装目录，未写CLI任务/报告状态。实际模型证据为**unknown**；所有角色均不得编造不同actualModel/provider，也不得以expectedModel证明生效。

## 2. Commander启动前硬门 G-QA0

以下每项齐全才生成实际Worker prompt并启动QA；本文交付后先等待证据，不立即委派：

1. 正式ARCH独立Reviewer批准、账本ARCH completed，Commander路由明确版本/hash及合同变更；作者自检不算独审。
2. BACK-002与FRONT-001均completed，**各有不同于实现Worker的真实Reviewer独立approve**，审核报告绑定最终源码/产物hash；核对BACK-001传递依赖也已独审，拒审历史保留。禁止仅凭summary或Worker complete-task进入review就开QA。
3. **新增人工依赖门：INTEGRATE-001也必须独审completed后才启动QA。** Commander后续消息已指定其独占package、README、发布清单；本Lead回读账本确认该任务pending、依赖BACK-002+FRONT-001，AC为两Python白名单/版本说明、bundle可复现及不冒称安装/GUI。QA账本depends_on仍只有两个实现，不能把ready当已强制这个人工门；INTEGRATE需不同于作者的独立Reviewer、真实报告及最终包/hash。Commander最终归档须核全部6个任务当前通过（ARCH、两个BACK、FRONT、INTEGRATE、QA），不能漏检额外集成门。
4. Commander确认M0可回退：已记[基线副本](<projects/workbench-p0/baseline-plugin/>)34文件一致是Commander转引，QA尚未验证。需完整清单/原字节hash、采集时间、恢复步骤和授权副本恢复结果。源码回退与活动账本/新库增量保全策略分离；禁止用旧账本覆盖后续有效任务事件。
5. 候选唯一集成人、候选源码/新Python/bundle/发布包manifest及hash明确；候选检查不等于部署。package files/版本/打包归集成人，不让QA顺手改包或prepack覆盖FRONT的bundle。
6. Commander给Worker/Reviewer实际session及唯一assignee标签、互斥写路径、授权隔离fixture目录、已运行命令/skip/失败、当前能力confirm/execute和未接入项。若无包产物或直接候选入口不能测试，列缺证据，不转测旧profile冒充。

## 3. QA-001 Worker brief（待启动，test_engineer）

**任务**：QA-001「独立集成与P0回归验证」；验收原文为“验证工作区候选实现与打包产物；并发冲突恢复原数据零改和控制零调用；明确GUI未执行边界及模型实际证据”。只验证，不修产品源，不编辑上游成果或替上游批准。

Commander在G-QA0齐备后实际运行 `.\team.cmd prompt worker workbench-p0 --task QA-001` 并附本文、正式ARCH、依赖独审报告和候选清单。Worker重新读最新账本/审核/hash，确认门满足后自行 `start-task`，assignee使用`QA-001-test_engineer-<真实session>`。若先前已in_progress，先查真实旧Worker是否仍活跃，不能抢领。阻塞早报Commander，用CLI block-task而非手改账本。

唯一建议写域：`projects/workbench-p0/reports/qa-*`（保留本Lead本文不覆盖）及`projects/workbench-p0/qa-fixtures/**`。建议主报告`reports/qa-001-validation.md`、命令原始输出`reports/qa-001-command-log.txt`、证据索引`reports/qa-001-evidence.json`；独立探针仅写qa-fixtures，不改产品测试凑通过。Reviewer另有独占报告，见第7节。只在隔离授权副本故障注入；无并发fixture做源hash比对，活动真实项目仅只读观察。

每条证据必须给出：用例ID、正式合同版本、采集时区时间、命令及cwd/解释器真实路径和版本、被导入候选绝对路径/hash、fixture/进程ID、退出码与pass/fail/skip计数、关键断言、原始日志及限制。未知、不具备、未执行、失败不得归为pass；他人结果标转引。失败先调查，命令非零也需核对是否已部分提交，不能换requestId盲重试。

## 4. 强制矩阵与精确通过门

以下接口名/库细节暂参考ARCH草稿，正式路由后再确认；跨进程CAS、只读原业务、完整确认、未知权限禁确认、零控制及证据分层不可弱化。

| ID / 范围 | 必须做的独立检查 | 通过断言与拒收条件 |
| --- | --- | --- |
| Q01 候选身份 | 新host测试直接import工作区候选入口，输出import URL及SHA256；新Python实际启动路径也记录；检查测试是否偷换到profile | 新代码必须真实执行，不得因缺依赖静默skip。当前[旧host测试](<plugin/dsh-agent-team/test/host.test.js#L8-L11>)导入DSH_PROFILE_DIR入口，[无变量分支](<plugin/dsh-agent-team/test/host.test.js#L82-L84>)为skip，只算旧profile smoke。若依正式ARCH用test-only Schema stub，仅允许替换Schemastery依赖，标注stub范围，不替换index，不宣称真实宿主通过 |
| Q02 只读/身份 | 两独立workspace同slug/Task ID，重建世代、missing重现、移动/复制人工核对；未知字段、顶层扩展、null与缺失、中文/空白/换行/管道、数组重复顺序、全部review_history逐值；坏一组不清空其他；目标双源冲突；采集范围/partial/stale | 不误合世代，不从assignee造宿主ID；旧状态不升级verified；events尾窗与全量区分。固定原project/tasks/goal/events/decisions/manual/teams原字节SHA256前后相同；七manual值逐值相同。锁文件允许触碰、新库允许变化，不说整个磁盘零写 |
| Q03 真跨进程CAS | 两独立helper进程各启动自己的Python SQLite连接，以barrier同时拿同expectedRevision、不同requestId保存；另开第三进程重读 | 恰1成功、1个409 REVISION_CONFLICT，revision只+1、版本只多1；最终payload/hash/request记录一致。只有同store Promise.all或两个JS对象没有真实进程证据一律不足 |
| Q04 幂等/旧修订 | 同requestId同完整意图并发/重试；同ID异payload；新ID重复同revision/hash确认；陈旧expectedRevision保存/validate/确认；COMMIT后响应丢失查原ID | 同ID返回同持久结果、不多版本/确认；异载荷409；旧revision拒绝且保输入、返回当前revision不覆盖；重复确认只有一记录。回放带当前修订，不能把旧响应覆盖新编辑。unknown先查原ID，不换ID重发 |
| Q05 崩溃恢复 | 独立Python进程于BEGIN后、已写未COMMIT、COMMIT后响应前三处真实kill，测试helper导入/monkeypatch或等价隔离方式，生产不得暴露故障API；重开连接检查 | 前两处旧revision/快照/确认完整且原request无成功记录；COMMIT后原ID可查恰一次结果。integrity_check/FK检查通过，锁由OS/SQLite释放；不手删journal，不清空重建库。超时/断管是结果unknown，不能宣称回滚 |
| Q06 损坏/写失败 | 隔离库损坏、较高schema、busy跨进程持锁、权限拒绝、SQLITE_FULL/IOERR、提交后回读失败；重启/跨实例恢复 | 正确失败码、不假成功、不抹原已提交快照、不自动重建。Windows管理员ACL不能真实拒写时该分支标未验收；模拟IO错误不冒称真磁盘满。busy不抢锁，结果unknown可原ID恢复 |
| Q07 全字段/完整任务数组 | 14入口分别不同值，额外Task description/role/requiredDeliverables/reviewer/背景gaps等全存；至少4任务并行汇聚，不只固定A/B/C或B编辑；逐任务增删改、重排、保存重启恢复、服务器完整预览 | slug/goal/scope/exclusions/priority/knowledgeVersionIds/expectedDeliverables/acceptance/constraints/teamVersionIds/每Task title/dependency/candidate/acceptance无遗漏；额外字段亦逐值相等。UI使用完整服务端PreviewPayload，不能另拼摘要漏字段；正式未接入version数组为空且兼容引用另名，不造K2/v2 |
| Q08 确认快照/校验 | fixture可信authority下freeze真实隔离引用，validate→confirm；JS/Python canonical金样含emoji/CRLF/管道/空白/嵌套；关键字段与引用内容/hash逐项改动；源guard变化；取消 | 显示/规范串/hash/不可变confirmation.payload完全一致；hash变则planRevision+1、清当前确认且历史不删；同payload保存revision+1但planRevision不变；旧确认/错hash/源变化409。空成果/标准、非法枚举、自环/环/悬空/跨Mission依赖及无职责/独立审核分工均拒确认；草稿业务不完整可存但不能确认 |
| Q09 实际actor门 | 候选index生产默认resolver路径，不能只测注入fixture成功；unknown/伪造actor/label/confirmed=true/请求自报权限；背景freeze和plan-confirm分别测 | 实际host actor/权限无可信读回时confirmCapability=false，freeze/confirm不可成功（草稿参考码503 CONFIRM_AUTHORITY_UNAVAILABLE），可存草稿且明确原因。确认能力不允许用生产自报label或伪造fixture权限解锁；可信fixture resolver仅限隔离测试，绝不部署到生产。fixture authority成功只报告测试层，不替换生产resolver；实际模型仍unknown、expectedModel仅计划；不得为验收切模/建会话 |
| Q10 零控制陷阱 | 对read/bind/reference-preview/freeze/save/get/validate/confirm/cancel/request-get/export、取消向导和禁用执行按钮设置throw+计数陷阱；覆盖失败与重试路径 | subagents.prompt/interrupt、session创建/ensureSession、remote/session.prompt、模型写、旧bridge command/CLI main、旧management-dispatch/agent-message/context-save等控制分支调用数各为0。未知p0 action不跌落旧控制。必要p0草稿HTTP允许，不把“零控制”误写为零网络；业务源hash用Q02证明 |
| Q11 包/两Python/bundle | 检查集成人实际tarball及展开隔离副本，列完整manifest、hash、入口；直接执行展开包的只读/草稿烟测；检查白名单而非仅workspace有文件 | [当前package files](<plugin/dsh-agent-team/package.json#L10-L11>)只含旧bridge.py，新包必须额外含实际`src/p0-read.py`、`src/p0-store.py`，保留bridge、新JS和lib/client.js及manifest所需资源。包内文件与候选逐hash相等；不得混旧tgz。bundle与[现有构建规则](<plugin/dsh-agent-team/scripts/build.mjs>)输出逐字节相等，不只时间戳。QA可按规则在内存计算预期，不运行prepack擅改FRONT产物 |
| Q12 基线/回退 | 独立核基线清单/hash，在授权副本恢复源码/bundle；SQLite Connection.backup一致副本重开核manifest、数量、每revision和完整确认hash；R0演练只用副本 | 源码基线可恢复，库完整性/FK/版本/确认均一致；复制活动db文件不能冒充一致备份。R0关入口/写能力，保全新库/导出/诊断，不覆盖活动旧账本、不删有效增量/历史、不释放可能活跃Worker；不把回退叫unsend |

Q11的打包若尚无指定集成人或产物，报告缺口，由Commander补齐，QA不代其修改package/build/README。Q03–Q06不得在真实生产资料上破坏性注入。所有新库写均局限独立命名空间，旧CLI继续唯一Task状态权威。

## 5. 候选命令与证据层次

以下为待执行建议，不是本Lead已运行命令；正式ARCH路径/测试存在后，Worker核实后执行，缺文件是失败/阻塞而不是skip。cwd为工作区`plugin/dsh-agent-team`，不设置DSH_PROFILE_DIR来替换候选导入；记录bundled Python真实路径，不用系统python别名。

```powershell
$env:TEAM_TEST_PYTHON = "$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js
node --test test/p0-client.test.js
node --test test/*.test.js
```

独立QA探针放自身qa-fixtures，不修改工程测试。每个进程输出退出码、真实候选入口、pass/fail/skip及失败调查。整套旧测试含profile smoke需单列，不能把测试总数当覆盖充分。构建由FRONT/集成人独占执行；QA核构建原始日志和bundle，并按Q11直接校验可重现内容。打包/解包使用集成人已产出包，QA只读manifest/隔离副本直接调用，不安装依赖，不改安装archive，不覆盖profile。

证据必须分层：①workspace纯函数/SQLite进程；②workspace index + 明示Schema stub；③打包产物直接运行；④真实宿主依赖/现有profile smoke（若另获证据）；⑤现有GUI真实浏览器。低层通过不能自动勾高层，profile磁盘hash相同也不证明浏览器已加载。

## 6. GUI及能力边界：明确未执行

当前可用工具中没有浏览器自动化/DOM/截图检查能力，**本Lead未做GUI验证**。后续若Worker仍无浏览器，主报告必须写“GUI未执行/未验收”，只提供能做的候选源码路由、独立探针、包内两Python与bundle、静态标签/禁用原因检查；VM/替身React/HTTP Request对象测试不能称E2E或真实浏览器通过。不新建server，不假称已安装/上线，不以打开URL视作验证。

真实GUI如后续由Commander或用户提供，必须基于既有DSH URL `http://127.0.0.1:43129`，先证明候选hash/版本/能力确已加载，再刷新验证首次未登记只读、背景与四步、完整任务数组预览、保存/恢复、409保输入、partial/stale/错误、unknown禁用原因、320/680/950宽度、键盘焦点/label和网络零控制。未知authority时现场只验草稿与禁确认，不期待真实确认成功。没有该层证据，可交付“候选/产物层结果+GUI缺口”，**不得宣称P0完整验收、上线或GUI全绿**；Commander另行决定有限交付，不伪造通过。

## 7. 独立Reviewer brief（待Worker提交再派）

Commander实际运行 `.\team.cmd prompt reviewer workbench-p0 --task QA-001`，附Worker产物、所有原始日志、正式ARCH和依赖审核证据。Reviewer必须是不同于QA Worker、且不充当实现作者的真实session；模型同样unknown，不编造异模型审查。独占建议路径`projects/workbench-p0/reports/qa-001-review.md`，不替Worker改报告/探针或产品实现。

Reviewer必须：

1. 回读账本/依赖review及history，核QA领取晚于BACK-002和FRONT-001独审；正式ARCH/hash正确，Worker/Reviewer真实ID映射明确。
2. 核提交候选与包hash，独立复跑至少Q01直导候选、Q03跨进程CAS、Q04幂等旧修订、Q05崩溃、Q08快照、Q09生产未知禁确认、Q10零控制、Q11两Python/bundle和Q12副本恢复；不能只复述Worker的pass。
3. 对Q02原字节/hash清单和Q07每字段/每任务值逐项核对，确认history未折叠、源hash不把活动账本合法更新当异常、fixture测试没有写真实业务源。检查进程日志、故障点、结果读回和skip，防止同进程Promise并发冒充跨进程、旧profile冒充候选。
4. 区分fixture authority与真实host actor、expected与actualModel、unknown与失败、静态/替身与GUI、源码与包/已加载版本。不接受为了全绿删除用例、skip新host或GUI无证据仍写验收完成。
5. 报告每Q项pass/fail/未执行、复跑命令/退出码/被审hash、残余限制、明确批准范围。任何硬不变量失败或必需证据缺失应reject具体修订项；GUI缺失不能approve为“完整P0验收”。若仅候选检查有限交付，请Commander先明确缩限，不自行降低QA-001要求。
6. 通过或拒绝均实际用CLI `review-task --approve|--reject`，reviewer标签与assignee不同；拒审保留history，原Worker后续自行重启修订，不自审。Reviewer批准也不代Commander部署/finish-project。

## 8. 提交及等待下一批证据

Worker只在实际完成矩阵及如实列限制后，以CLI complete-task提交真实已有项目内报告进入review，summary不能写成全产品上线。报告按结果协议列status/summary/artifacts/validation/risks/blockers，附最终hash；CLI退出后回读持久状态和产物，不能仅凭exit0宣称内容正确。Lead不代领、不代提交、不代独审、不调用finish-project。

本次唯一手写产物为本文；未生成测试证据、实现或新任务。下一步是**等待Commander路由正式ARCH及BACK-002/FRONT-001/INTEGRATE-001独立审核和候选产物证据**。在此之前QA-001保持未启动；本Lead不创建子会话、不调用worker、不作实现。
