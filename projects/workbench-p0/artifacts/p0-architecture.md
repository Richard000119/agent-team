# P0架构实施契约（ARCH-001 / contractVersion=1）

日期：2026-11-20 UTC+08:00。本文冻结待实现合同，不声明产品已实现或上线。唯一手工写入产物为本文；任务领取/提交由CLI更新账本。Worker=`7125b05f-9b85-4e4a-b138-738228dfba15`，assignee=`ARCH-001-architect-7125b05f-9b85-4e4a-b138-738228dfba15`；session_trace实核直属Commander=`session-20913093-3207-435d-bc7b-8d84f13fde04`，无后代。Reviewer另派，不自审。

## 1. 实施范围及证据

P0-A实现M1身份映射、原文只读适配、来源/覆盖/过期及单组隔离；P0-B实现P01概览、P02背景手工草稿、P03四步结构化计划、持久修订、同一预览与人工确认快照。旧CLI始终是Task状态/依赖/审核的唯一写权威。新增计划行不是CLI Task，候选人不是Assignment。确认仅表示“此本地计划版本已人工确认，未执行”。

排除真实调研、拆分模型调用、建会话、消息投递、中断、切模、写CLI状态、完整TeamVersion/KnowledgeVersion/Receipt/Submission/Review及自动调度。不扩展DSH宿主。P0页所有执行按钮永久禁用，原因显示“P0仅准备计划，执行未接入”；保存/确认不是执行。旧控制入口可继续存在，但P0处理器不得调用它们。

实际读取：根README/AGENTS、protocols两文件、goal/tasks、[委派brief](<projects/workbench-p0/reports/engineering-delegation.md>)第3节十项、已审[迁移](<projects/workbench-upgrade/artifacts/migration-and-trial.md>)第5–7节、[模型](<projects/workbench-upgrade/artifacts/data-model.md>)第2–7节、[交互](<projects/workbench-upgrade/artifacts/interaction.md>)P01/P02/P03及操作门；只读核查工作区源码index/core/bridge/manager-store、tracker、teams、package/build及host/client/manager-store测试。引用模型是字段基线，本文是P0可实施裁剪合同，不重写全产品设计。

实测：bundled Python=3.12.14，sqlite3=3.53.1，内存BEGIN IMMEDIATE+条件UPDATE成功（rowcount=1、revision=2）；Node=v24.17.0。workspace `import.meta.resolve('@deepseek-ai/schemastery')`为ERR_MODULE_NOT_FOUND（捕获并报告，进程退出0）。未安装依赖。现host.test.js:8–11实际导入profile旧index，82–83缺环境变量则skip，不能证明新源码。manager-store的Promise链只串行一个对象，不具有跨进程事务/CAS。

Commander消息回报已保存可恢复基线 `projects/workbench-p0/baseline-plugin`，34文件hash一致；这是转引，本文未独立恢复演练。源码实施必须在ARCH独立通过且Commander核实该基线后放行。

AC映射：账本“冻结字段存储接口和责任”→第2–8节；“核实模型能力”→第9节；“可执行实现验证简报”→第8、10、11节。迁移P0-A的身份/原值门→第2、3、10节；P0-B的14字段/确认/零投递门→第4–7、10节。

## 2. 身份、授权与逐字段只读适配

### 2.1 登记及世代

新数据全部位于配置root下 `.agent-team-workbench-p0/`，不在旧projects目录加身份文件。授权范围沿用`resolveWorkspace`：每个P0请求都从registry获取workspaceId，realpath后与config.workspaceRoot按平台规则比较；只允许该root，其他已注册工作区403。读也不扩权；双workspace测试分别创建两个服务实例。任何客户端path、hostInstanceKey、entityId均不可信。

首次未登记仍可`p0-read`返回兼容原值（内部UUID=null、identityStatus=unregistered），禁止持久草稿/冻结引用/确认。`p0-bind`必须用户明确登记，不在GET/刷新自动生成key。服务器生成workspaceKey和projectId的UUID；保存WorkspaceBinding：`workspaceKey,projectId,registryWorkspaceId,canonicalPath,pathAliases[],hostInstanceKey:null,hostMissingReason:'unconnected',revision,verifiedAt,attestation`。verifiedAt仅表示此次人工核对路径，不是宿主认证。

LegacyIdentity主键为`(workspaceKey,entityKind,legacyLocator,generation)`，entityKind=mission/task；mission locator=`projects/<slug>`；task locator=`<missionId>/<rawTaskId>`。generation为UUID，不用mtime、slug或路径hash充当世代；entityId为独立UUID。保存`originCreatedAt, originProjectHashAtBinding, currentStatus:active|missing|conflict, bindingRevision, registeredAt, attestation`。Task同一世代旧ID唯一；原ID重复隔离该组。

每次采集核对mission的slug、created_at、登记原标识。created_at改变、曾消失后重现、目录移动/重注册均标identity_conflict，不自动重用映射。相同字节删除重建或离线复制可能无法从旧账本检测；必须显式提示这一限制，用户知道复制/重建时必须重新绑定，不宣称自动世代识别完备。新task出现也须再次人工登记映射，未映射Task仍可兼容显示且阻本组确认，不从assignee拆session。

`p0-bind` modes：`register`用于全新root且无库；`extend`登记当前root新增mission/task；`new-generation`给指定同slug重建生成新mission/task UUID，旧引用保留且不可继续确认；`move`需相同workspaceKey、旧canonicalPath在本机已不存在，追加alias；`fork`给复制空间全新workspaceKey/Project及映射，复制来的旧草稿只读保留为foreign，不重写其确认；`restore`仅原canonicalPath同位置、backup manifest/hash通过且用户声明没有并行实例。无法核实move/restore的唯一活动实例时返回409 IDENTITY_RECONCILIATION_REQUIRED，仅兼容读，不提供强行合并选项。不能防止其他机器同key同时使用，属于本地协议限制。

首次绑定列表使用`p0-read`返回的bindingCandidate（逐mission sourceHash/created_at/task IDs）；bind携带该candidateHash，服务端重新采集比较，变化409 SOURCE_CHANGED。绑定只写新库，不改旧文件；外来已复制库不能直接register覆盖。binding每次事务CAS，首次expectedRevision=0，后续必须当前bindingRevision。草稿和引用均带workspaceKey/missionId/generation并以FK绑定，后续generation与active映射不符一律409 GENERATION_CONFLICT。

### 2.2 原字段、范围及目标冲突

P0适配器输出`legacy:{metadata,tasks,goalText,events,decisions,manualContext}`的深拷贝，保留未知键、null与缺失的差别、空白/中文/换行/管道、数组重复及次序、review及完整review_history；禁止trim原值、排序history或按时间去重。rawTask对象整体保留，另附派生view，绝不向原对象加字段。metadata未知枚举也保留，硬必填损坏按组报错，不把坏组当空任务。

bridge.snapshot现有tasks/metadata/goal/events可以复用；它未返回tasks.json顶层扩展/原字节、decisions、目标源hash、teams/manual全部原文，因此新增独立`p0-read.py`读取器，不改旧bridge.py或CLI。它加载可信root的tracker，只在各project_lock内读取固定白名单project.json/tasks.json/goal.md/events.jsonl/decisions.json；返回原UTF-8文本与SHA256、JSON原对象、events最后100条并注明window。逐项目锁没有全workspace原子快照。manager-store原文件读取不在CLI锁内，可与旧写并发；按读得的原字节hash定义采样，不声称与账本同事务。不得调用旧command或saveContext。

固定额外源仅root的teams/teams.yaml及`.agent-team-manager/management.json`；manual只选当前registry id的context，七字段goal/stack/architecture/development/execution/plan/knownIssues逐值保留，连同source/updatedAt/decisions原值。UI默认只读引用；显式“导入为背景副本”才复制到新草稿，仍附原文件hash/定位，不双向同步。既有manager会trim新输入不意味着P0可trim历史内容。

目标同时保留metadata.goal与goal.md全文。比较算法仅用于检测：若goal.md恰为CLI模板`# 项目目标\n\n`+metadata.goal+`\n`（允许CRLF统一为LF），视为等价；否则展示两个原文和两个hash，`GOAL_CONFLICT`阻止确认。人工选择保存在draft.goalResolution `{selected:'metadata'|'body',metadataHash,bodyHash,actorAttestation}`，服务端核实两hash与当前源一致后才解除本计划的冲突，不改任一原文；无法作人工选择只存草稿。

统一SourceEnvelope：`source:{system:'legacy-cli'|'manual'|'p0-store',locator,sha256:string|null,hashMissingReason:null|string},observedAt:ISO带时区,coverage:{projects:'configured-root-direct-children',tasks:'all-valid-rows-per-project',events:{mode:'tail',limit:100,returned:n,total:null},sessions:'not-requested'},stale:boolean,errors:[{scope,code,message}]`。首次失败无旧值返回data:null/partial；有上次成功缓存则保留、stale=true及原observedAt。缓存仅内存、60秒后即stale，源读取失败立即stale；不能从失败输出空正常。每页显示采集时间/范围，events窗口不称全历史。

概览按同一快照`completed/全部Task数`，空组percentage=null；旧completed标“历史账本通过，版本绑定未核实”，不制造verified成果。nextStep为固定规则：读错/身份冲突→核对数据；无背景→补背景；无计划→建草稿；有草稿→补缺项/预览；confirmed→“已确认未执行，请由Commander使用现有流程处理”。不按Session活动猜进度。

## 3. 唯一持久方案、事务及恢复

裁决：独立Python sqlite3标准库，文件`.agent-team-workbench-p0/p0.sqlite3`。不选JSON、不复用manager-store。JS `p0-store.js`用config.python启动同包`p0-store.py --root <server-resolved-root>`，shell=false，JSON stdin/stdout，UTF-8；root不接受请求传入。每次请求一个进程/连接，不驻后台。30秒总超时、输入1,000,000字节、输出12MB；超时/断管返回503 STORAGE_RESULT_UNKNOWN，保留输入，用相同requestId查原结果，不能说已回滚。stderr≤50KB；不得输出资料全文日志。

连接：local filesystem only；拒绝已知UNC/网络root，不承诺远程文件锁；`foreign_keys=ON, journal_mode=DELETE, synchronous=FULL, busy_timeout=5000`。选择DELETE避免备份误漏WAL。读取不创建数据库：未初始化时只返回unregistered；写接口才mkdir/创建库。拒绝store目录或库/备份路径symlink/reparse逃逸授权root。OS默认继承root ACL，不宣称额外安全隔离。

schemaVersion=1，用PRAGMA user_version；未知较高版本503 SCHEMA_UNSUPPORTED、保留库不重建；首次user_version=0且非空表也拒绝，不能误判新库。未来升级须离线备份→单事务DDL及user_version→integrity_check→回读，失败回滚；本轮无v0数据自动导入。schema中JSON均UTF-8 TEXT，禁止执行SQL拼接。

最小表（字段未列类型者为TEXT；revision/planRevision为INTEGER）：

| 表/主键 | 内容与约束 |
| --- | --- |
| bindings(workspace_key PK) | project_id UNIQUE, registry_id, canonical_path, aliases_json, revision, record_json；单库一active binding |
| identities(workspace_key,kind,locator,generation PK) | entity_id UNIQUE, parent_mission_id nullable FK identities(entity_id), active integer, source_origin_json；active locator部分唯一索引；旧世代保留 |
| references(ref_id PK) | workspace_key FK, mission_id FK, generation, kind background/team_compat, canonical_json, payload_hash, actor_json, created_at；不可UPDATE/DELETE |
| drafts(draft_id PK) | workspace_key FK, mission_id FK, generation, revision, plan_revision, payload_json, payload_hash, confirmed_id nullable, created_at, updated_at；CAS更新 |
| draft_versions(draft_id,revision PK) | FK draft, plan_revision, payload_json, payload_hash, created_at；全量不可变快照 |
| confirmations(confirmation_id PK) | draft_id FK, plan_revision, payload_hash, canonical_json, actor_json, confirmed_at；不可变；历史撤销不改此行 |
| confirmation_events(event_id PK) | draft_id FK, confirmation_id FK, kind confirmed/invalidated/cancelled, reason, revision, at；只追加 |
| requests(workspace_key,request_id PK) | action, scope_id, fingerprint, response_json, created_at；事务内和业务一起提交 |

所有引用FK同workspace/mission/generation除SQL FK外还需事务内校验，严禁级联删。新库只存身份、草稿、冻结引用、确认及幂等记录，不存可写回的legacy Task状态。每个保存均存draft_versions，不物理删除历史；移除计划行只能在新revision中移除。

每个写事务：BEGIN IMMEDIATE→检查schema/活动身份→查requests（同fingerprint返回原响应；不同409 REQUEST_ID_CONFLICT）→读取当前revision→比较expectedRevision→规范化并完整验证操作门→`UPDATE ... WHERE revision=?`检查rowcount=1（新建INSERT且expectedRevision=0）→快照/确认/事件/request response同事务INSERT→COMMIT→重新连接按requestId回读成功结果与快照。响应只有此回读成功才ok:true；COMMIT后回读失败则503 STORAGE_RESULT_UNKNOWN，重试原requestId可取已提交结果。请求记录命中仍须检查当前workspace授权，原响应标replayed=true并附currentRevision（可能比原响应新），UI不得把旧幂等响应覆盖最新编辑。

真正跨进程互斥由SQLite文件锁和条件UPDATE提供；不是JS Promise串行。两个独立进程相同expectedRevision，只一成功，另一409 REVISION_CONFLICT。busy超时503 STORAGE_BUSY，不自动换requestId重发。进程崩溃OS释放文件锁，SQLite恢复hot journal；不能手删journal或按PID强抢锁。

备份/保留：全部版本/引用/确认/request历史无限期保留，P0无自动清理；单库达100MiB时拒新写503 STORAGE_QUOTA（保留读取/导出），计入快照及幂等增长，后续人工容量决定。显式管理维护在停止P0写入口后用sqlite3 Connection.backup生成`.agent-team-workbench-p0/backups/<UTC>-p0.sqlite3`及SHA256 manifest（schema/counts/latest revisions/confirmation hashes）；至少保留全部P0备份。不可直接拷贝活动db代替一致备份。恢复只对隔离授权副本演练：完整性检查、manifest/hash/条数/revision/确认payload一致；正式恢复先保全当前db及有效增量，人工选版本，不盲覆盖。正常页面不提供删除/恢复API。

## 4. 计划payload及完整预览

`payload`固定为以下结构；四步顺序冻结为①目标与范围（mission基础）→②背景与团队（引用及职责门）→③任务与验收（任意数组/DAG/交付/审核）→④完整预览与人工确认（服务端快照/hash）。前后跳步不丢字段，步骤号仅UI状态，不假称自动生成计划。draft save允许业务不完整，但类型、长度、字段白名单必须合法；未知业务字段返回400 UNKNOWN_FIELD，legacy原字段不受此白名单裁剪。所有用户文本保存原值，规范化不trim、不做Unicode归一化；空值判断可trim检查，不能修改原文。

```json
{
  "mission":{"slug":"crm-options","goal":"比较方案","scope":"需求与选型","exclusions":"不编写代码","priority":"P1","knowledgeVersionIds":[],"teamVersionIds":[],"expectedDeliverables":["对比报告"],"acceptance":["三方案含来源与风险"],"constraints":["仅读授权资料"]},
  "background":{"goal":"比较方案","authorizedSources":[],"content":"来源待补","gaps":["暂无已确认资料"]},
  "backgroundRefIds":[],
  "teamCompatibilityRefIds":[],
  "goalResolution":null,
  "tasks":[{"rowId":"row-a","title":"比较","description":"比较三种候选方案","teamRefId":null,"roleKey":"researcher","candidate":{"kind":"legacy_label","id":"候选W","evidenceRef":null},"expectedModel":null,"acceptance":["可追溯"],"requiredDeliverables":[{"rowId":"out-a","title":"对比报告","type":"document","expectedLocation":"artifacts/options.md"}],"dependencyRowIds":[],"baselineBackgroundRefIds":[],"reviewer":{"teamRefId":null,"roleKey":"reviewer","candidate":{"kind":"unknown","id":null,"evidenceRef":null}}}],
  "progressPolicy":{"denominator":"all_legacy_tasks","emptyPercentage":null}
}
```

此例是可保存但不可确认的fixture（缺背景、团队、审核身份），不是K2/v2的假权威。`rowId`仅草稿内稳定键，字符串1–64、`[A-Za-z0-9_-]+`；支持0–200任务草稿，确认至少1任务；任意行可增删编辑，禁止固定A/B/C。rowId不是Task UUID，不构造CLI ID或hostSessionId。requiredDeliverables也是计划行，不是已生成DeliverableVersion。candidate可human/session/legacy_label/unknown ActorRef，仅候选，绝无activeAssignmentId/status/actualModel等运行事实字段。

14入口和模型映射全部保留：

| 入口 | P0路径 | 已审字典路径/裁剪解释 |
| --- | --- | --- |
| 1 slug | mission.slug | Mission.slug |
| 2 goal | mission.goal | Mission.goal |
| 3 scope | mission.scope | Mission.scope |
| 4 exclusions | mission.exclusions | Mission.exclusions |
| 5 priority | mission.priority | Mission.priority P0/P1/P2/P3 |
| 6 knowledgeVersionIds | mission.knowledgeVersionIds + backgroundRefIds | 正式Mission.knowledgeVersionIds未接入必须[]；本地背景引用单列，不假填KnowledgeVersion |
| 7 expectedDeliverables | mission.expectedDeliverables[] | Mission.expectedDeliverables |
| 8 acceptance | mission.acceptance[] | Mission.acceptance |
| 9 constraints | mission.constraints[] | Mission.constraints |
| 10 teamVersionIds | mission.teamVersionIds + teamCompatibilityRefIds | 正式TeamVersion未接入必须[]；兼容快照另名 |
| 11 Task title | tasks[*].title | Task.title |
| 12 dependency | tasks[*].dependencyRowIds | 将来Task.dependencyTaskIds，P0仅同draft行DAG |
| 13 candidate | tasks[*].candidate | 将来Assignment.actor，仅候选 |
| 14 Task acceptance | tasks[*].acceptance[] | Task.acceptance，修订随planRevision |

额外不可遗漏：Task.description、roleKey、teamRefId、requiredDeliverables、baselineBackgroundRefIds、reviewer角色/候选、expectedModel全部在正式预览/保存/恢复/确认中；formal acceptanceRevision未来另建，P0不伪造旧审核版本。固定progressPolicy也进入预览。背景goal/authorizedSources/content/gaps同样持久、预览；不能重现原型gap不保存的限制。

规范化canonical-v1：对象键按Unicode码点递归升序、JSON字符串采用JSON.stringify转义、数组按用户顺序原样（任务和依赖也不排序）；仅JSON string/bool/null及安全整数，拒绝float/NaN/undefined/重复JSON键（Python入口使用object_pairs_hook拒绝）；UTF-8、无BOM无末尾换行；hash=SHA256 canonical bytes，小写64hex。JS端实现于p0-contract.js；Python仅把JS传来的规范JSON解析并按同一规则重算，固定金样测试包含中文/CRLF/管道/引号/反斜线/emoji；Python json.dumps默认转义与JS不一致，不能直接当同算法。以JS规范串+Python重编码逐字节一致测试为准，必要由Python显式实现等价字符串转义。

hash对象为`{contractVersion:1,workspaceKey,missionIdentity:{missionId,generation},payload,resolvedReferences:[完整冻结引用canonical对象按refId排序],sourceGuards:{bindingRevision,metadataHash,goalHash,tasksHash,teamsHash,manualHash:null|string}}`，称PreviewPayload。含全字段、原背景内容、兼容职责和审核分工、目标选择、候选人与模型期望及源守卫；不包含传输requestId/时间/UI步数。任何关键字段或引用内容/hash变化均改变此hash；旧CLI任务/goal/团队/manual变化也撤当前有效性。planRevision仅该hash变化时+1；相同payload无变化保存仍revision+1但planRevision不变。保存或确认前重新采集guards，不能信任客户端hash。

服务端`p0-plan-validate`返回完整PreviewPayload+canonicalJson+payloadHash+逐字段errors+valid；前端必须逐字段渲染该返回对象，不自己拼另一套摘要，长文本可折叠但有完整展开，不能省略任务标题/标准或未选项。任何本地编辑立即撤UI确认并禁确认，需save→validate后才可确认。后端最终重新计算并核对同payloadHash。刷新恢复全部字段；网络失败保留表单及requestId，不显示保存成功。

## 5. 背景/团队引用及必要权威门

背景草稿`authorizedSources[]`每项：`{locator,scope:'project-file'|'manual-context'|'inline',sha256:null|string,collectedAt:null|ISO,content,missingReason:null|string}`；goal/content/gaps保留。locator是来源位置不是随意读取路径：project-file只允许当前mission内regular UTF-8文件≤256KiB，无绝对/..、无symlink逃逸；manual-context只当前root管理文件七字段中的明确字段；inline仅此次人工提供文本，定位`draft:<draftId>/background`，明确人工来源，不假称外部文件。无hash可存草稿，不能确认资料。总payload≤750KiB，单文本≤12000 UTF-16码元、数组≤200项，源全文也≤256KiB且受总上限。

`p0-reference-preview`不持久：按白名单源读取并返回candidate `{kind,sourceLocator,sourceHash,content,sourceEnvelope}`；`p0-reference-freeze`事务重新读相同源hash，把完整内容存references不可变行，返回`localReferenceId`（UUID）、`kind:'background'`、contentHash、confirmedBy/At及`confirmationScope:'local-material-only'`。文件后续变化不修改旧引用，标currentSourceChanged；引用内容可在新库重算hash并定位，即使原文件丢失也能导出冻结内容，但新确认需用户重新核对当前可用来源。P0只叫“确认本地资料版本”，不叫知识发布；formal knowledgeVersionIds=[]。本地未投递delivery=not_provided；旧执行资料接收=unknown，绝不received/已理解。

团队使用实际teams/teams.yaml原字节hash及解析值（可用tracker同一轻量配置读取逻辑，不能引新YAML依赖）。当前配置只有name/lead_role/member_roles，无职责/协作/审核政策，不能凭角色列表认为完整。team_compat冻结必须带`teamKey,configLocator,configSha256,rawTeam,roles:[{key,responsibilities:string[],reviewRoleKeys:string[],expectedModel:null|{provider:null|string,model:null|string,note:string}}],collaborationRules[],reviewerPolicy:{independentActorsRequired:true}`；key必须属于当前配置，补充职责由人工显式提供，审核角色必须存在。冻结内容同样不可变，source为legacy-config+manual-supplement。UI醒目标“兼容团队职责快照，非正式TeamVersion”；正式teamVersionIds保持[]。配置hash变动使引用stale，不自动升级/替换。

人工确认者门：所有普通保存允许ActorRef unknown，记录createdBy.kind=unknown且不冒充认证。绑定的路径核对声明可记录`attestation:{label,statement,authentication:'unverified'}`，只确认用户登记意图，不授予认证身份。**引用freeze与plan-confirm必须由服务端提供可核实ActorRef（human/session、有id和evidenceRef）以及canConfirmLocalPlans=true；不接受请求自报actor/confirmed:true充当权限。** 当前插件/工具未查得可信人工actor与权限回读接口，因此生产默认`confirmCapability:{available:false,reason:'ACTOR_AUTHORITY_UNCONNECTED'}`；本轮可完整实现并用fixture resolver验证，但现场只准保存草稿，不开启确认。不为解锁去改宿主；Commander未来若已有经核实权限接口再单独接入，不能配置一个label就宣称已认证。无此能力时reference-freeze/plan-confirm返回503 CONFIRM_AUTHORITY_UNAVAILABLE。

确认必要门还包括：binding已人工登记且世代稳定、无partial/stale/errors、目标双源冲突已按hash明确解决、当前组Task全部有映射；至少一个有效background本地确认引用（包含goal/来源/content/hash/缺口/人工确认）；至少一个有效team_compat职责快照（非正式版本但明确可用于P0本地计划门）；合法团队角色、候选及独立审核分工。工作候选和审核候选均需非unknown、有明确不同id；仅标签独立性显示declared_not_authenticated，不能因此允许未来执行/审核。这只是计划分工检查，不宣称真实Reviewer独立已核实。actualModel unknown不阻本地草稿/确认，但执行始终禁用。

确认字段门：若编辑的是已有兼容mission，mission.slug必须等于绑定locator的slug（不支持重命名）；P0不创建旧任务组，未绑定mission不可保存，不能用新slug伪建另一CLI组。非空slug/goal/scope/exclusions（无排除需明确写暂无）；priority合法；交付/标准至少一非空；每Task标题/描述/角色/必需交付/标准非空；requiredDeliverables的title/type/expectedLocation非空；candidate/reviewer有候选、角色有效、审核职责存在；Task baseline背景引用应属本计划；依赖只能引用同draft rowId，唯一、无自环/悬空/循环/跨Mission，使用DFS/Kahn O(V+E)，错误给实际cyclePath及JSON pointer。草稿允许这些业务项不全，validate valid=false，不影响草稿保存。

## 6. 修订、确认、撤销及幂等

新建draft expectedRevision=0且draftId由客户端crypto.randomUUID生成；成功revision=1、planRevision=1。已有保存必须当前revision；每次写revision+1。关键hash变化→planRevision+1、draft.confirmed_id=null、追加invalidated事件（reason=PAYLOAD_CHANGED或SOURCE_CHANGED），旧confirmations和draft_versions不删。只读发现源变化时响应`effectiveConfirmation:null,confirmationStatus:'stale'`且保留历史；不能只读写新库，下一次成功save/cancel再追加持久失效事件。确认不得在源变更时悄悄重基线：返回409 SOURCE_CHANGED，提示先保存新版再预览。

confirm事务核对expectedRevision、planRevision、客户端payloadHash、当前PreviewPayload完全一致及第5节所有门；创建不可变Confirmation：`id,draftId,planRevision,payloadHash,previewPayload,canonicalJson,referenceSummaries:[{refId,kind,contentHash,sourceHash}],actor:ActorRef,confirmedAt,confirmationScope:'local-plan-only',executionState:'not-executed'`；revision+1，planRevision不变，confirmed_id指向它。相同requestId同意图返原记录；新requestId对同planRevision/hash重复确认返现有confirmation，不创建第二条（revision也不加），请求记录仍持久。同requestId异载荷409；陈旧expectedRevision即使hash一样也409（原requestId已成功重试除外）。

`p0-plan-cancel`只撤当前本地确认，需expectedRevision/confirmationId/reason，revision+1、planRevision不变、清指针并追加cancelled；本合同从无submitted，故无需查询宿主是否投递，响应明确未执行。取消向导只是UI关闭，不调用任何写接口；无保存的编辑仍在本地输入缓存，不能当持久草稿。

request fingerprint包含contractVersion/action/完整scope/expectedRevision/planRevision/payloadHash及实际业务payload/reason，排除requestId、网络时间、展示文案；同意图重试必须同requestId和相同完整请求。存储结果unknown时`p0-request-get`查原结果；不存在返回404 REQUEST_NOT_FOUND，表示当前新库无记录，允许原ID原载荷重试，不表示任何宿主执行状态（P0没有宿主投递）。

## 7. 精确HTTP合同（新增 /api/agent-team POST action白名单）

P0在index处理器读取body后、任何旧overview/context/control分支前分派`action.startsWith('p0-')`到独立p0-api；未知p0 action 400，不落旧控制。GET元数据新增capability `p0-contract-v1`及`p0:{contractVersion:1,read:true,drafts:true,confirm:false|true,execute:false,modelActual:'unknown'}`，confirm取运行时实际authority probe，无probe必须false。不修改旧能力的语义。

通用请求Scope S=`{contractVersion:1,workspaceId:<registry id>,workspaceKey:<UUID>,missionIdentity:{missionId:<UUID>,generation:<UUID>}}`；所有字段必需，只有read/bind bootstrap允许workspaceKey/missionIdentity=null。action每项严格校验未知键；requestId UUID，draftId UUID；revision非负安全整数。所有写请求需要`requestId,expectedRevision`（bind使用bindingRevision），省略400。只读validate不写，也要expectedRevision检测预览陈旧。禁止请求传actor、actualModel、hostSessionId、Task.status或执行flag。

| action | S之外准确请求字段 | 200响应data（均有统一外壳） |
| --- | --- | --- |
| p0-read | 无；S的missionIdentity可null读配置root集合 | binding/null, bindingCandidate, bindingCandidateHash, missions[], overview, capabilities；每mission含原值/映射/来源 |
| p0-bind | mode, requestId, expectedRevision, candidateHash, attestation:{label,statement}, previousWorkspaceKey:null|UUID, targetSlug:null|string | binding, identities[], bindingRevision；模式校验见2.1 |
| p0-draft-get | draftId | 持久DraftEnvelope；未知404 |
| p0-draft-save | draftId,requestId,expectedRevision,payload | 持久DraftEnvelope；新建revision=1 |
| p0-reference-preview | draftId,kind:'background'|'team_compat',selection:{locator,teamKey:null|string,inlineContent:null|string},supplement:null|团队补充对象 | candidate, candidateHash, sourceEnvelope；无写 |
| p0-reference-freeze | draftId,requestId,expectedRevision,candidate（preview原对象）,candidateHash,acknowledgement:'local-reference-only' | reference, draft:DraftEnvelope；占用draft CAS并revision+1，未选择进payload不改planRevision；authority不足503 |
| p0-plan-validate | draftId,expectedRevision | valid,validationErrors[],previewPayload,canonicalJson,payloadHash,planRevision,effectiveConfirmation；不更revision |
| p0-plan-confirm | draftId,requestId,expectedRevision,planRevision,payloadHash,acknowledgement:'local-plan-only-not-executed' | draft:DraftEnvelope,confirmation；不接收另一份payload |
| p0-plan-cancel | draftId,requestId,expectedRevision,confirmationId,reason | draft:DraftEnvelope；明确撤销本地确认 |
| p0-request-get | requestId | 原action,scope,fingerprint,result,currentRevision；无记录404 |
| p0-export | draftId,expectedRevision | filename:'p0-plan-<draftId>-r<N>.json',mime:'application/json',content:<规范导出字符串>,sha256；不写任意路径 |

DraftEnvelope精确字段：`{schemaVersion:1,contractVersion:1,draftId,workspaceKey,missionIdentity,revision,planRevision,payload,payloadHash,confirmedPlanRevision:null|int,confirmation:null|Confirmation,effectiveConfirmation:null|Confirmation,confirmationHistory:[Confirmation及事件],createdBy:ActorRef,createdAt,updatedAt,source,observedAt,coverage,stale,errors,validationErrors}`。payloadHash是当前存储版本的PreviewPayload hash；validate返回新的计算hash，如源guards变化则409而非悄改存储hash。引用freeze后payload未选中引用时revision增加，planRevision不变，客户端必须save选择refId再预览。

统一成功：`{ok:true,contractVersion:1,action,requestId:null|string,replayed:false|true,data:<上表>,notice:'已保存/读取本地计划；未执行，未投递'}`；来源字段在read与DraftEnvelope中，不用伪造请求发生时间代替源observedAt。错误统一`{ok:false,contractVersion:1,action,requestId:null|string,error:{code,message,fields:[{path,code,message}],currentRevision:null|int,retryable:boolean},notice:'本地输入应保留；未执行'}`，HTTP不得用200包失败。当前revision只在已经授权同scope时返回，不泄漏其他空间。

| HTTP | code及触发 |
| --- | --- |
| 400 | INVALID_JSON/UNKNOWN_FIELD/INVALID_FIELD/PLAN_INCOMPLETE/DEPENDENCY_INVALID/REFERENCE_INVALID/GOAL_CONFLICT；fields用JSON pointer如 /tasks/1/dependencyRowIds |
| 403 | WORKSPACE_FORBIDDEN/PATH_FORBIDDEN；root或源路径越界 |
| 404 | DRAFT_NOT_FOUND/REFERENCE_NOT_FOUND/REQUEST_NOT_FOUND |
| 409 | REVISION_CONFLICT/REQUEST_ID_CONFLICT/GENERATION_CONFLICT/IDENTITY_RECONCILIATION_REQUIRED/SOURCE_CHANGED/CONFIRMATION_STALE/IDENTITY_REQUIRED；不覆盖 |
| 413 | BODY_TOO_LARGE/PAYLOAD_TOO_LARGE/SOURCE_TOO_LARGE |
| 503 | STORAGE_UNAVAILABLE/STORAGE_CORRUPT/STORAGE_BUSY/STORAGE_RESULT_UNKNOWN/STORAGE_QUOTA/SCHEMA_UNSUPPORTED/CONFIRM_AUTHORITY_UNAVAILABLE；unknown可用原requestId查询 |

单slug1–48符合旧CLI规则；标识类≤200字符但UUID严格格式；reason≤4000；单业务string≤12000、text file source≤256KiB、tasks≤200、每数组≤200、body≤1,000,000 bytes、规范payload及完整refs总计≤750KiB。字符串上限按JS UTF-16 length，Python须用UTF-16-LE长度/2实现相同判断。preview与freeze源selection locator只接受服务端列出的授权locator，不开放通用任意路径读。大原账本可逐组报SOURCE_TOO_LARGE，不为绕过上限递归扫描。每原源文件上限4MiB、单read总输出≤12MB，超限明确partial/errors。

共享请求例（符号UUID必须由fixture生成，不作为生产真实ID）：

```json
{"action":"p0-draft-save","contractVersion":1,"workspaceId":"fixture-root","workspaceKey":"11111111-1111-4111-8111-111111111111","missionIdentity":{"missionId":"22222222-2222-4222-8222-222222222222","generation":"33333333-3333-4333-8333-333333333333"},"draftId":"44444444-4444-4444-8444-444444444444","requestId":"55555555-5555-4555-8555-555555555555","expectedRevision":0,"payload":{"mission":{"slug":"crm-options","goal":"比较方案","scope":"需求与选型","exclusions":"不编写代码","priority":"P1","knowledgeVersionIds":[],"teamVersionIds":[],"expectedDeliverables":["对比报告"],"acceptance":["含来源与风险"],"constraints":[]},"background":{"goal":"比较方案","authorizedSources":[],"content":"待补","gaps":["资料缺失"]},"backgroundRefIds":[],"teamCompatibilityRefIds":[],"goalResolution":null,"tasks":[],"progressPolicy":{"denominator":"all_legacy_tasks","emptyPercentage":null}}}
```

上例为完整可保存但不可确认的请求（尚无任务/引用）。成功必断言`data.revision=1,planRevision=1,confirmedPlanRevision=null`、逐字段等于输入。修改expectedRevision=0再用新requestId保存，响应例：

```json
{"ok":false,"contractVersion":1,"action":"p0-draft-save","requestId":"66666666-6666-4666-8666-666666666666","error":{"code":"REVISION_CONFLICT","message":"草稿已更新，请比较后重试","fields":[],"currentRevision":1,"retryable":false},"notice":"本地输入应保留；未执行"}
```

## 8. 唯一文件责任及接缝

所有下列路径均相对工作区；新增文件为将来实施路径，本Worker不创建。同路径只准一人写；任务更名也不改变独占责任。BACK-001完成独审后BACK-002方可依赖，允许同BACK Worker顺序复用；FRONT基于冻结fixture并行准备，集成等BACK-002通过。

| 拟任务/唯一拥有者 | 独占写路径及义务 |
| --- | --- |
| BACK-001 / adapter-store Worker | plugin/dsh-agent-team/src/p0-adapter.js、src/p0-read.py、src/p0-store.js、src/p0-store.py、src/p0-contract.js；test/p0-adapter.test.js、test/p0-store.test.js、test/p0-contract.test.js、test/fixtures/p0-legacy/**、test/fixtures/p0-contract/**、test/helpers/p0-*.js；读取固定白名单、锁内快照/hash/原值、身份映射、JS规范化/验证、SQLite/CAS与崩溃恢复；不改旧bridge/CLI/index/client |
| BACK-002 / host-api Worker | src/p0-api.js、src/index.js；test/p0-api.test.js、test/p0-host.test.js、test/p0-support/**；API与index接缝、权限门、test-only Schema stub；消费BACK-001库与fixture，不改其独占文件及client |
| FRONT-001 / frontend Worker | src/client.js、lib/client.js、test/p0-client.test.js；四步及背景/概览、所有字段/任意DAG/服务端完整预览/恢复/冲突；不改index或contract实现；build仅由该拥有者运行 |
| QA-001 / 独立QA | projects/workbench-p0/reports/qa-*、projects/workbench-p0/qa-fixtures/**；独立探针、真实浏览器与恢复证据，不修产品源 |
| INTEGRATE-001 / Commander指定唯一集成人 | plugin/dsh-agent-team/package.json（files加入src/p0-read.py、src/p0-store.py；原files中src/*.js已涵盖新JS）、README.md及必要部署清单/版本；不改build脚本，未经指派者不得打包/部署 |

p0-contract.js导出纯函数`canonicalize(value):string`、`sha256Preview(preview):string`、`validatePlan(payload,resolvedRefs):FieldError[]`、`makePreview(scope,payload,refs,guards):PreviewPayload`。p0-adapter.js导出`readP0Sources({root,python,workspaceId}):Promise<SourceSnapshot>`；p0-store.js导出`p0Store({root,python}).request(action,input):Promise<StoredResult>`；p0-api.js导出`createP0Api({resolveAuthorizedWorkspace,readSources,store,confirmAuthority}).handle(body):Promise<{status,body}>`。confirmAuthority默认固定不可用，测试注入可核实fixture actor，不增加真实宿主写调用。

p0-read.py和p0-store.py独立入口只输出一份JSON；前者只读原源但project_lock会创建/触碰锁文件，这是现有锁实现事实，不宣称“磁盘零写”；P0-A零业务写指原project/tasks/goal/events/decisions/manual/teams字节不变，锁字节不纳入业务原值比较。新库写、测试fixture写和CLI本任务状态更新不算宿主投递。p0-read不得导入tracker.main执行命令。

共享fixture冻结职责：BACK-001创建test/fixtures/p0-contract/{incomplete.json,valid-plan.json,canonical-golden.json,errors.json}，valid-plan的refs均由隔离fixture真实freeze生成（fixture authority），不手写“生产K2已确认”。含4任务至少一并行/汇聚、每字段不同中文/换行/管道值、Task描述/交付/角色/审核完整。FRONT读取相同JSON并断言完整预览，任何合同修订先由Commander串行协调，不由各自猜字段。

## 9. 模型与工具能力矩阵

| 能力 | 已核实范围 | 状态/产品行为 |
| --- | --- | --- |
| 当前会话subagent指定provider/model | 本Worker可见工具schema没有这两个参数，且当前深度1/1禁止再委派 | 此工具不支持；未尝试调用 |
| 当前workflow指定model | 工具虽有编排选项，本任务未授权workflow且不用于模型探测 | 不执行、不据此声称插件可选模型 |
| 模型目录查询 | 全插件src搜索model/Model无目录/列表端点 | unknown，选择器禁用 |
| 创建时指定模型 | ensureSession只传folder/sessionId；插件subagents.prompt没有模型参数 | unknown，不能以记录expectedModel宣称生效 |
| 已有会话切换 | 源码无模型写分支；当前无已核实调用契约 | unknown，按钮禁用 |
| actualModel读回 | 源码/当前工具未提供实际生效证据 | actual=null、missingReason=unconnected，显示unknown |
| 模型权限/宿主全局能力 | 未探测或读改安装archive，session谱系非模型权限证明 | unknown；未来独立宿主适配任务，不扩大P0 |
| 角色模型期望 | P0可保存expectedModel文字对象，非宿主配置 | recorded，仅计划期望；实际保持unknown |

只读静态结论不等于“DSH绝不支持”。本任务没有实际切模、建会话、工具试投递或模型API调用，没有要求key、安装包或新server。真实模型验证不是P0上线的隐含任务。

## 10. 可执行验证合同（将来实施必须产出证据）

以下测试文件目前未实现；命令及断言为后继验收合同，不能把本节当已通过记录。全部从plugin/dsh-agent-team运行，Node用当前已核实node；Python使用DSH bundled路径，不用系统python别名：

```powershell
$env:TEAM_TEST_PYTHON = "$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js test/p0-api.test.js test/p0-host.test.js
node --test test/p0-client.test.js
node scripts/build.mjs
node --test test/*.test.js
```

最后两条只由已获基线授权的FRONT/集成人在其文件责任时运行。每次记录exit、pass/fail/skip、导入入口绝对路径/hash、fixture位置与限制；测试缺文件即失败不跳过。现host.test.js缺DSH_PROFILE_DIR的skip必须单列，设置它后通过也只证明安装旧入口。不得为凑通过将p0-host替换为旧profile index。

workspace host验证裁决：p0-host.test.js必须直接`import('../src/index.js')`，断言module URL/hash属于当前workspace候选。依赖缺失时用Node24 `module.registerHooks`在测试进程对**仅**`@deepseek-ai/schemastery`做test-only resolve到`test/p0-support/schema-stub.js`；stub仅实现当前Schema.object/string/required，测试明确标签“workspace entry + test-only Schema stub”。hook不得改写index URL、不加载profile旧入口。这验证候选路由/P0隔离，不证明真实Schemastery或宿主运行；运行真实已安装依赖的集成仍是部署门。不能静默skip新host测试。

强制矩阵与准确断言：

1. P0-A：fixture两个服务root同slug/旧Task ID，分别绑定不同workspaceKey；重建created_at、missing→重现、move/copy/fork/restore冲突；全部原字段/顶层扩展/history重复顺序/七manual值逐值与原字节hash一致；坏一组其他仍可读，events=tail≤100且不冒充全量；目标双源差异阻确认。兼容读取先后业务文件hash相等，允许project_lock文件变化。
2. 跨进程CAS：p0-store.test启动两个独立`process.execPath` helper进程（每个再启动自己的Python store连接），barrier让两者使用同expectedRevision且不同requestId；断言恰好1个200、1个409 REVISION_CONFLICT，最终revision只+1、draft_versions只新增1。不能同对象Promise.all替代。另开第三进程读回payload/hash/确认/requests完全一致。barrier只在fixture helper，不写生产store。
3. 崩溃：生产函数拆`beginMutation/commitMutation`便于Python unittest.mock在**测试导入**模块后包装sqlite连接；test helper在BEGIN后/写draft后COMMIT前/COMMIT后响应前三个位置向父发barrier再阻塞，由父kill独立Python进程。前两者重开integrity_check=ok且旧revision/确认完整、原request无记录；最后者原request可查且恰一revision/confirmation。测试钩子仅helper monkeypatch，产品store不读P0_CRASH环境变量、不给HTTP故障接口。失败输出/unknown不能显示保存成功。
4. 损坏/失败：隔离db截断、权限拒绝、sqlite错误注入（测试连接抛SQLITE_FULL/IOERR）、user_version过高、读回失败；全部503正确码，原已提交快照不被清空/重建；COMMIT后回读失败same requestId恢复唯一结果。Windows管理员ACL可能不能可靠拒写则记录ACL分支未验收，IO注入通过不冒称真实磁盘满。busy锁跨进程持有>5秒另进程503 STORAGE_BUSY，不删除锁/journal。
5. 背景/团队：真实授权fixture文件preview→fixture authority freeze→改源hash，阻沿用并撤有效确认；当前teams缺职责补充则阻确认；正式version数组非空拒绝；actor authority生产默认无接口则503、草稿可存；不伪造历史知识/团队版本。
6. 计划：14入口各自变值及额外Task字段、四任务并行汇聚逐值preview/save/restart；每关键字段与引用hash变更planRevision+1、清指针但保历史；相同规范payload重存revision+1而planRevision不变；空交付/空标准/非法priority/自环/循环/悬空/跨draft引用拒确认，草稿不完整仍可存。payloadHash错/陈旧revision/异载荷同requestId409；同ID重试及新ID同一确认只一记录；cancel保旧确认与事件。
7. 预览一致：canonical-golden逐字节跨JS/Python hash一致，包含中文/CRLF/emoji/管道/空白与嵌套对象；UI呈现服务端完整PreviewPayload并确认相同hash；确认后再编辑任一字段立即禁确认，保存网络失败保本地输入。后端不信任前端valid=true。
8. 零副作用：对P0 read/bind/reference-preview/freeze/draft-save/get/validate/confirm/cancel/request-get/export全链ctx.subagents.prompt/interrupt、sessions创建、remote.session.prompt、service.ensureSession、模型写、旧bridge command/CLI main设置throw+计数；所有计数=0。原project/tasks/goal/events/decisions/manual/teams hash前后不变（隔离无并发fixture）；新库允许变。网络spy允许`p0-*`草稿HTTP，禁止command/context-save/agent-message/management-dispatch及宿主session/model URL。执行按钮点击也0控制调用。
9. 备份恢复：Connection.backup副本在新授权目录重开，integrity_check/FK check通过，backup manifest/hash、条数、每revision、完整confirmation snapshot/hash一致；只在副本演练，不能用真实活动账本故障注入。fork不使旧确认变成新空间确认。
10. 新host测试与客户端测试分别明确stub；build后lib/client与src生成规则一致；完整旧tests回归说明哪些workspace源、哪个profile旧入口、skip数。无实际GUI不得写E2E全绿。
11. 真实GUI由Commander在**既有**DSH URL刷新核实候选版本/p0-contract-v1后执行：首次未登记只读、登记草稿、unknown禁用原因、partial/stale/失败、四步所有字段/四任务DAG/完整预览、刷新恢复、409保输入、320/680/950宽度/键盘焦点/label、network零控制。当前无浏览器工具则须安排既有浏览器能力或用户实测证据，记未验收，不新起server。确认authority仍unknown时生产只能验草稿及禁用，成功确认只报告fixture层通过。

## 11. 部署候选、R0及交接

部署前序：ARCH独立审→Commander核实M0基线可恢复→BACK/FRONT按唯一文件责任实现并独审→集成人校验package files包含两个新Python入口、node源码与lib及manifest一致→QA独立证据→Commander放行现有profile候选部署。不得编辑安装archive，不因缺包安装新依赖，不起替代服务。真实profile部署/重载由Commander指定集成人完成，本文不授权覆盖安装目录。原host.test可用安装环境验证，但要单独证明装入的是候选hash，不能代替workspace测试。

R0触发：身份错绑、原字段/history丢失、预览/确认hash不一致、保存触发控制、原业务源hash不可解释变化。立即禁P0入口/写能力，保留新库及导出/诊断；恢复M0候选源码及bundle（集成人按清单逐hash核验），不覆盖任何活动旧账本，不删草稿/引用/确认。库损坏停止写入并保全原文件，不能自动重建空库；schema未知也保留。P0无投递，无需伪装M2/M3回滚或释放正在执行的Worker。

实施交接必回报：候选源码/产物hash；实际接口能力confirm/execute值；各文件唯一责任人真实session；已运行命令与skip；跨进程CAS/崩溃/备份/零控制结果；workspace候选host测试与profile smoke分开；模型actual=unknown、确认actor权限unknown、浏览器未测等限制逐项报告。ARCH通过仅意味着可实施合同获批，不代表P0产品验收。

## 12. Worker自检及真实执行边界

已实际执行：session_trace核身份；Get-Location；team.cmd prompt worker；read账本pending无依赖后唯一start；bundled Python/SQLite内存条件更新探测、node版本及workspace依赖解析；源码/文档只读检查。未执行产品测试/build/迁移/CAS跨进程/故障/GUI/备份恢复/模型控制；第10节全是未来强制合同。

人工自检对应brief十项：1范围/AC→1；2原字段/权威/世代→2；3独立SQLite与跨进程CAS→3；4登记/迁移/备份恢复→2、3；5背景来源/manual不覆盖→2、5；6十四字段+任务数组/DAG+描述角色交付→4；7兼容团队非TeamVersion/缺权威仅草稿→5；8修订预览快照/幂等→4、6；9精确请求返回/限制/唯一文件→7、8；10模型矩阵/可运行验证→9、10。提交前执行结构/链接/身份状态检查并计算SHA256，真实complete-task --needs-review后交Commander另派Reviewer，不自行review-task。

真实结构自检：首次PowerShell `python -c`嵌套引号被Windows移除导致SyntaxError、CHECK_EXIT=1；已调查为自检命令传参错误，未发生文件/产品执行。改UTF-8 stdin here-string重跑，输出`SECTIONS=12 JSON_BLOCKS=3 LINKS=4 ACTIONS=11 IDENTITY_GATE=PASS; CHECK_EXIT=0`，确认12章节连续、3个JSON样例可解析、4个已存在本地引用、11精确action行与ARCH唯一assignee=in_progress。检查不替代合同正确性的独立审查，也不冒充产品测试。追加本记录前文件47534字节，最终提交hash另由工具计算并回报，避免自引用hash。

Commander已创建后继ID BACK-001→ARCH（adapter+SQLite+contract）、BACK-002→BACK-001（host/API）、FRONT-001→ARCH、QA-001→BACK-002+FRONT-001；已实际回读tasks核对并使第8节独占路径与账本AC一致。所有confirm成功仅fixture层证据，生产authority未知时confirm=false不以测试替换宿主门。
