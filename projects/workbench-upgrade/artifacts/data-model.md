# 工作台核心数据模型与 v0.5.1 兼容设计（ENG-001）

版本：设计 v1，2026-11-20；仅设计，待独立审核。Worker 为 architect，真实 session `4680d67e-4f71-47dd-a075-04fd570add22`，稳定 assignee `ENG-001-architect-4680d67e-4f71-47dd-a075-04fd570add22`。直属 Commander `session-20913093-3207-435d-bc7b-8d84f13fde04`，由 session_trace 实际核实。本文件是唯一手工写入产物；领取/提交引起的账本与事件更新由 CLI 完成。不实施迁移、不改源码、不自审、不启动 UX。

## 1. 输入版本、证据及设计边界

以下本地链接均从工作区根解析。T=本次真实工具/账本证据，C=只读源码事实，D=目标设计，U=未知/未接入。后文未注明 C/T 的字段、约束、错误码及状态均为 D，不代表已有 API 或数据库。接口名称只在证据确有实现时使用；新增转换以业务操作描述，不编造宿主调用。

| 证据ID | 实际读取来源 | 结论与边界 |
| --- | --- | --- |
| T1 | [规范](<README.md>)、[工作区规则](<AGENTS.md>)、[角色协议](<protocols/agent-rules.md>)、[工程brief第4节](<projects/workbench-upgrade/reports/engineering-qa-delegation.md#L57>) | 必须自行领取、独立审核、仅一个设计产物；第4节10项是本文自检依据 |
| T2 | [目标](<projects/workbench-upgrade/goal.md>)、[账本](<projects/workbench-upgrade/tasks.json>)、[决策](<projects/workbench-upgrade/decisions.json>)、[事件](<projects/workbench-upgrade/events.jsonl>) | 启动前PROD completed且approved=true，独立审核09:55:50+08:00；ENG pending无assignee；决策为空。实际ENG start为09:57:37+08:00，严格晚于审核 |
| T3 | [需求全文](<projects/workbench-upgrade/artifacts/requirements.md>)与[独立审核](<projects/workbench-upgrade/reports/product-PROD-001-review.md>) | Get-FileHash实际SHA256=`1FD836FE46FBABCD03A5D2F6535CF52722DAE74399CADAA04BCE3657A8CA5A7B`，与Review记录一致；需求页首候选状态是提交时文本，审核事实以账本和独立报告为准 |
| T4 | [原始反馈/范围](<projects/workbench-upgrade/inputs/用户反馈与本轮范围.md>)、[工作台全文](<projects/workbench-upgrade/inputs/工作台.md>) | 已读全文；导出CSS不是业务标准；采用真实v0.5.1，不按原文v0.4.0推断 |
| C1 | [index](<plugin/dsh-agent-team/src/index.js#L21>)、[core](<plugin/dsh-agent-team/src/core.js#L14>) | 源码声明0.5.1；注册工作区/根cwd、真实后代continuable校验，当前控制受配置root限制；未验证安装GUI版本 |
| C2 | [manager-store](<plugin/dsh-agent-team/src/manager-store.js#L5>)、[attention](<plugin/dsh-agent-team/src/attention.js#L6>) | 人工背景覆盖、技术决策追加、持久命令reserve、正式事项open/resolved；不是完整知识/审批模型 |
| C3 | [observe](<plugin/dsh-agent-team/src/observe.js#L10>) | 冷会话不载入、无Task/Run绑定、自身事件受宿主过滤能力限制、recent最多12；缓存按live.seq/status，不是完整审计 |
| C4 | [bridge](<plugin/dsh-agent-team/src/bridge.py#L23>) | snapshot项目锁内读取，每组最多100事件；命令白名单仅create-project/add-task/block-task/review-task/finish-project；产物项目内普通UTF-8文件<=256KiB |
| C5 | [tracker](<agent_team.py#L111>)、[状态操作](<agent_team.py#L246>)、[parser](<agent_team.py#L361>) | CLI任务状态、依赖、产物路径和名称不同约定；没有版本哈希、真正Assignment表、取消/重分配命令；枚举含cancelled不等于可执行取消 |
| C6 | [client请求](<plugin/dsh-agent-team/src/client.js#L30>)、[管理投递](<plugin/dsh-agent-team/src/client.js#L206>)、[创建执行](<plugin/dsh-agent-team/src/client.js#L529>) | 30秒超时；保存账本、创建会话、确认发送分离；根prompt/成员prompt并非统一持久幂等；团队页是执行会话页 |
| C7 | [团队配置](<teams/teams.yaml>)、[本组元数据](<projects/workbench-upgrade/project.json>) | 当前团队只含名称及角色列表；tracker project为active/goal/slug/created_at |

本次真实CLI仅用于自身任务领取/提交和只读检查；所有第8节案例都是设计推演，不是已运行迁移/产品测试。角色标签、共享文件和CLI锁不是安全权限隔离，也不是持久调度器。

## 2. 身份、作用域与兼容适配

### 2.1 Project与Mission

Project是长期业务空间；当前约定此工作区映射一个Project。Mission是一次有目标、计划、基线、交付周期的任务组；现有tracker的project目录适配为Mission，底层CLI仍称project。独立Mission模型尚未上线。Project可长期关联多个Mission，未来可显式关联多个工作区；本轮默认一工作区一Project，不能从该默认推导永久一对一。

目标新增 WorkspaceBinding（辅助）保存 `workspaceKey:UUID, hostInstanceKey:string, registryWorkspaceId:string, canonicalPath:string, pathAliases:string[], projectId:UUID, verifiedAt:datetime|null`。workspaceKey首次登记生成并持久保存，不用路径哈希当永久身份。宿主registry id保留为外部定位符，重注册/跨宿主必须人工核对绑定。路径经过realpath及平台大小写规则比较；移动目录只追加别名并核实，不自动创建新Project或合并两个工作区。复制工作区应选择“新空间”（新workspaceKey）或“恢复原空间”（核验无并行实例并保持key），避免UUID随文件复制冲突。

Project、Mission、Task的内部主键均为UUID；展示名与旧slug/ID不做全局主键。LegacyIdentity为 `namespace + workspaceKey + entityKind + legacyLocator -> entityId` 的唯一映射，首次生成后不可随名称改变。Mission legacyLocator=`projects/<slug>`；Task=`<missionId>/<oldTaskId>`。当前ENG定位为“此workspaceKey对应Project → workbench-upgrade对应Mission → ENG-001对应Task”；workspaceKey/UUID尚未真实创建，不能在本文假填已注册值。

多工作区相同slug或ENG-001分别落在不同workspaceKey/Mission下；一个Mission内旧ID冲突直接隔离报错，禁止后写覆盖。删除重建同slug须登记新世代并人工决定恢复/新Mission；不能仅凭路径复用旧映射。跨Mission依赖首版禁止写回旧CLI depends_on；仅显式外部门记录、由Commander检查，未来支持须采用完整Task UUID和环检测。

### 2.2 通用字段和类型约定（适用于12类对象）

每类对象必填 `id:UUID, schemaVersion:int, revision:int>=1, createdAt:ISO8601含时区, createdBy:ActorRef, source:SourceRef`；可变对象另必填 `updatedAt, updatedBy`。ActorRef=`{kind:human|session|legacy_label|unknown, id:string|null, evidenceRef:string|null}`，允许unknown但不能借此满足执行/审核身份门。SourceRef=`{system:string, locator:string, observedAt:datetime, evidenceLevel:T|C|D|U}`，locator不能假造。归档用 `archivedAt:datetime|null`，业务历史不硬删；引用版本不可级联删。列表字段均显式空数组，null附 `missingReason`，区分未采集、过期、未接入、历史缺失。nullable不能默认为0/成功。

每次变更通过拥有者操作，携带expectedRevision；追加型历史只追加，不改原文。引用的UUID必须同Project或经过显式跨空间授权关联；不按标题、角色或自然语言匹配。来源旧字段以legacy扩展完整保留，未知扩展不丢弃。证据的时间区分发生时间与采集时间，后者不补成前者。

## 3. 十二类对象字典及ER

以下每行字段均为通用字段以外的必填字段；`?`表示可空且须记录原因，状态枚举见第5节。字段虽然允许空值，也必须显式存在。数组、Ref均为结构类型，不是任意文本。

| 对象/业务语义 | 主键/作用域；必填字段和类型 | 关联、基数及唯一约束 | 创建/更新所有者；删除/归档 |
| --- | --- | --- | --- |
| Project 长期目标空间 | id，全局；title:string, goal:string, status:active\|archived, workspaceBindings:UUID[], owner:ActorRef, currentKnowledgeVersionIds:UUID[] | 1:N Mission/Knowledge/Change/Decision；Binding归1 Project，Project至少1个已核对Binding才启用控制；title不唯一 | 管理者确认登记/更改目标；原背景不被静默覆盖。无活动Mission、未知命令已处理后人工归档；只空草稿可删，其余留墓碑 |
| Mission 独立任务组 | id，Project内；projectId:UUID, slug:string, goal:string, scope:string, exclusions:string, expectedDeliverables:string[], acceptance:string[], priority:P0..P3, constraints:string[], status:enum, planRevision:int, confirmedPlanRevision:int?, knowledgeVersionIds:UUID[], teamVersionIds:UUID[], progressPolicy:object | Project 1:N Mission；Mission 1:N Task；Team版本 N:M Mission；同Project活动slug唯一，旧locator唯一；非空交付/验收是确认门非草稿保存门 | Commander/管理者保存草稿/确认；Task事实只聚合。归档需第5节关闭门；不能随归档删团队/任务历史 |
| Task 最小验收工作单元 | id，Mission内；missionId:UUID, legacyId:string?, title:string, description:string, teamId:UUID?, roleKey:string, acceptanceRevision:int, acceptance:string[], dependencyTaskIds:UUID[], status:enum, blockReason:Reason?, activeAssignmentId:UUID?, requiredDeliverableIds:UUID[], currentSubmissionId:UUID?, baselineKnowledgeVersionIds:UUID[], summary:string | Mission 1:N Task；Task N:M Task依赖为DAG（首版同Mission）；Task 1:N Assignment/Deliverable/Review；同Mission legacyId唯一；每task/执行阶段最多1活跃分配 | Commander建计划，Worker领取/阻塞/提交，Reviewer验收；验收标准变更须Change。任务不硬删，草稿移除留计划版本；归档跟Mission |
| Team 可复用职责协作配置 | id，workspaceKey内；name:string, currentVersion:int, status:active\|archived, roles:RoleSpec[], collaborationRules:string[], reviewerPolicy:object | Team 1:N TeamVersion；Mission N:M TeamVersion；RoleSpec={key,responsibilities:string[],expectedModel:object?,reviewRoleKeys:string[]}；同TeamVersion roleKey唯一，name可重复但显示id | 管理者/Lead编辑新版本，已引用旧版不可改；不随Mission删除，停止新引用后归档 |
| Assignment 一次任务责任分配 | id，Task内；taskId:UUID, teamVersionId:UUID?, roleKey:string, actor:ActorRef, phase:work\|review, attempt:int, status:enum, assignedBy:ActorRef, assignedAt:datetime, startsAt:datetime?, endsAt:datetime?, reason:string, contextReceiptIds:UUID[], bindingIds:UUID[], expectedModel:object?, actualModel:object?, modelEvidenceRef:string? | Task 1:N Assignment；Assignment N:M Session通过Binding；(taskId,phase,attempt)唯一；同task phase=work至多1 reserved/active/paused；身份未知不许执行 | Commander指定候选，Worker真实领取确认active；换人先结清旧分配，不能抹掉旧actor。终态只读保留，不级联删除Session |
| Session 宿主真实执行载体投影 | id为内部UUID；hostInstanceKey:string, hostSessionId:string, workspaceKey:UUID?, parentHostSessionId:string?, origin:string?, mode:string?, loaded:bool?, activity:string?, observedAt:datetime, coverage:string[], hostEvidenceRef:string | (hostInstanceKey,hostSessionId)唯一；Session自引用父子，实际可缺父；Assignment N:M Session，缺绑定可独立观察；不以本地UUID生成假host ID | 只由宿主真实查询刷新观察字段；Commander显式建立Binding，不能从assignee字符串拆解造关联；宿主删/冷态保留历史引用及missing标记，不代宿主删除 |
| Knowledge 有来源的长期知识逻辑项 | id，Project内；projectId:UUID, missionId:UUID?, title:string, kind:background\|spec\|research\|mission_context, currentConfirmedVersionId:UUID?, status:draft\|active\|archived, sourceRefs:SourceRef[] | Knowledge 1:N KnowledgeVersion；Task/Mission通过VersionRef冻结，Assignment通过Receipt接收；title不唯一，版本序号在knowledgeId内唯一 | 研究Worker生成草稿，人工确认新版本；旧confirmed不覆盖，更新触发影响检查；被引用版本不删，可标失效/撤回并生成Change |
| Deliverable 成果逻辑对象 | id，Task内；projectId:UUID, missionId:UUID, taskId:UUID, title:string, type:string, required:bool, currentVersionId:UUID?, status:active\|archived | Task 1:N Deliverable；Deliverable 1:N DeliverableVersion；(deliverableId,versionNo)唯一；归属与Task派生project/mission必须一致 | Worker登记/提交版本，Reviewer只审不改文件；逻辑项归档仍可追溯；引用版本不可删，敏感清理仅留原因/哈希/不可用标记且撤销可访问性证明 |
| Review 独立审核一次提交快照 | id，Task内；taskId:UUID, submissionId:UUID, deliverableVersionIds:UUID[], acceptanceRevision:int, reviewerAssignmentId:UUID?, reviewer:ActorRef, workerActorRefs:ActorRef[], status:pending\|approved\|rejected\|invalidated, findings:string[], evidenceRefs:SourceRef[], requestedAt:datetime, decidedAt:datetime?, independence:verified\|unknown | Submission 1:N Review；Review N:M具体成果版本；每轮结论不可覆写；只有当前submission对应所有必需成果/标准的有效通过才解锁；禁止与任一作者/执行actor重合 | 独立Reviewer决定，版本/基线变化由受控流程追加invalidated原因；不删拒审历史；旧审核身份无证据则unknown，不自动升级 |
| Decision 人工正式待决事项 | id，Project内；projectId:UUID, missionId:UUID?, taskIds:UUID[], changeId:UUID?, title:string, reason:string, attempts:string[], options:Option[], status:open\|accepted\|rejected\|deferred\|superseded, resolution:string?, decidedBy:ActorRef?, decidedAt:datetime?, impactRefs:ObjectRef[], commandIds:UUID[] | Project 1:N Decision；Change 1:N Decision；Decision 1:N Command；意见和命令结果独立；legacy explicit ID有独立namespace | 人工提交/管理者作决定；自动观察只能建议不生成已批准决策；已决事项只追加后继，不删；归档不自动关闭命令/任务 |
| Activity 有来源的业务动态/证据索引 | id，workspaceKey内；projectId:UUID?, missionId:UUID?, objectRefs:ObjectRef[], kind:string, occurredAt:datetime?, observedAt:datetime, actor:ActorRef, source:SourceRef, confidence:confirmed\|recorded\|inferred\|missing\|unconnected, coverage:string, summary:string, evidenceLocator:string, operationId:UUID? | 任意对象1:N Activity（ObjectRef带type/id）；来源原有event id优先，无id使用文件世代/行偏移/内容摘要去重，不能仅时间去重；无绑定留空 | 由CLI/宿主/管理写入事件的适配器追加；缓存可重建，原始证据按保留策略归档；删除原证据后保留tombstone并标不可验证，不称完整审计 |
| Change 背景/范围/基线变化与落地追踪 | id，Project内；projectId:UUID, missionIds:UUID[], sourceRefs:SourceRef[], oldBaselineRefs:ObjectRef[], proposedBaselineRefs:ObjectRef[], diff:string, affectedTaskIds:UUID[], affectedVersionIds:UUID[], affectedAssignmentIds:UUID[], impact:{time:string?,cost:string?,dependencies:string[],deliverables:string[],unknowns:string[]}, status:enum, decisionIds:UUID[], applicationRecords:Application[] | Project 1:N Change；Change N:M Task/成果版本/分配，1:N Decision；每个Application引用对象/oldRevision/newRevision/结果/证据；不能用一句“同意”替代落地 | Worker提议与影响分析，人工决策，Commander组织逐项应用；未知成本显式null；拒绝/延期仍保留，应用失败可暂停/补偿，归档不删历史 |

### 3.1 必需辅助对象

- TeamVersion：`id, teamId, versionNo, immutableRoleSpecs, createdAt, source`；MissionTeam引用它，避免模板编辑改变在途任务。模型期望配置是记录；实际模型只能真实宿主证据填写，无已核实读写/生效接口，当前为未接入。
- SessionBinding：`id, assignmentId, sessionId, bindingRole:primary|support, validFrom, validUntil?, confirmedBy, evidenceRef, status:verified|unknown|revoked`；一Session可显式服务多任务，Binding在同assignment/session/有效期不得重复；仅primary不代表任务已执行。重用同一Session需新Binding和上下文Receipt；新Session可接续同Assignment，均保留历史。
- KnowledgeVersion：`id, knowledgeId, versionNo:int, contentLocator, contentHash?, provenanceRefs[], status:draft|confirmed|superseded|withdrawn, confirmedBy?, confirmedAt?`；confirmed必须有内容摘要及人工确认记录，发布不等于通知成功。
- ContextReceipt：`id, assignmentId, sessionBindingId, knowledgeVersionId, commandId?, deliveryState:not_provided|provided|received|unknown, currency:current|outdated, receiptEvidence?, providedAt?, receivedAt?`。唯一键(assignmentId,bindingId,knowledgeVersionId)，outdated与delivery正交，界面可显示“已接收但版本过期”。provided仅真实投递记录，received需明确版本回执；读取/接收从不证明理解。
- DeliverableVersion：`id, deliverableId, versionNo, immutableLocator?, originalPath, hashAlgorithm:sha256, contentHash?, sizeBytes?, authorAssignmentId?, authors:ActorRef[], submittedAt?, state:draft|submitted|accepted|rejected|invalidated|withdrawn, evidenceRefs[], integrity:verified|legacy_unverified|unavailable`。提交目标门要求快照不可变、摘要可重算。仅路径无法满足verified。新版本不覆盖旧文件快照；目标采用受控成果快照存储，位置/保留周期须实施前批准，本文不创建该存储。
- Submission：`id, taskId, roundNo, assignmentId, versionIds[], acceptanceRevision, baselineKnowledgeVersionIds[], summary, submittedAt, manifestHash`；冻结本次审核清单，空或必需成果缺失不能提交。
- Command：`id, workspaceKey, operationId, requestId, fingerprint, decisionId?, target:{root,parent,child}, action, payloadHash, confirmedPlanRevision?, status, receipt?, outcome:{status:unverified|verified_success|verified_failure,evidenceRefs[]}, createdAt, updatedAt`。Operation保存操作类型/业务作用域/expectedRevision/确认快照/状态及审计；Outcome是证据结论，不通过accepted推导。
- ObjectRef=`{type,id,versionId?}`；Reason=`{code,detail,responsibleActor,resumeCondition,attempts[],evidenceRefs[]}`；Application=`{objectRef,oldRevision,newRevision?,status:pending|applied|failed|compensated,evidenceRef?,error?}`。

### 3.2 ER

```mermaid
erDiagram
  Project ||--o{ Mission : contains
  Project ||--o{ Knowledge : owns
  Project ||--o{ Change : governs
  Project ||--o{ Decision : raises
  Mission ||--o{ Task : contains
  Mission }o--o{ TeamVersion : uses
  Team ||--|{ TeamVersion : versions
  Task }o--o{ Task : depends_on
  Task ||--o{ Assignment : attempts
  TeamVersion ||--o{ Assignment : configures
  Assignment ||--o{ SessionBinding : links
  Session ||--o{ SessionBinding : executes
  Session |o--o{ Session : parent
  Knowledge ||--o{ KnowledgeVersion : versions
  KnowledgeVersion ||--o{ ContextReceipt : supplied
  Assignment ||--o{ ContextReceipt : receives
  SessionBinding ||--o{ ContextReceipt : identifies
  Task ||--o{ Deliverable : produces
  Deliverable ||--o{ DeliverableVersion : versions
  Task ||--o{ Submission : submits
  Submission }o--|{ DeliverableVersion : freezes
  Submission ||--o{ Review : audited
  Review }o--|{ DeliverableVersion : examines
  Change }o--o{ Task : affects
  Change }o--o{ DeliverableVersion : impacts
  Change ||--o{ Decision : requires
  Decision ||--o{ Command : may_authorize
  Activity }o--o{ Task : references
  Activity }o--o{ Assignment : references
  Activity }o--o{ Session : references
  Activity }o--o{ Review : references
  Activity }o--o{ Change : references
```

文字关系：Project拥有多个Mission；Mission拥有多个Task；Team通过不可变配置版本供多个Mission使用，不是Task的子对象。Task依赖Task且有多次责任分配；SessionBinding使一次分配关联一个或多个真实Session，Session也可显式服务多次分配。KnowledgeVersion由具体分配和绑定的接收记录引用。Task产生多成果、多版本和多轮Submission；每个Review冻结具体Submission/版本及标准。Change横向影响任务、成果版本、分配，人工Decision批准后才产生独立Command及更新记录。Activity用带类型引用连接上述所有对象；图仅列主要引用，不限制ObjectRef类型。可空关系由字典优先解释：旧Team无法确认时Assignment.teamVersionId为空，旧Review无法版本绑定时仅legacy投影而不伪建满足目标门的Review。

## 4. 权威源与冲突规则

| 字段组 | 当前权威/读写所有者 | 目标投影与刷新、冲突优先级 | 缺失/过期语义 |
| --- | --- | --- | --- |
| workspace registry id/title/path/sessionIds | 宿主workspaceRegistry；插件读取不擅改 | 每次观察重新查询；WorkspaceBinding只管理显式身份映射，不能覆盖注册事实；重注册冲突人工核对 | 未注册不可控制；旧路径标stale，不扫描任意目录 |
| Mission legacy slug/goal/status/created_at/completed_at | tracker project.json及goal.md；CLI创建/finish，文件原文由现协议维护 | 同一目标有metadata.goal与goal正文差异时同时展示，阻止计划确认并人工择定，不静默选较新值；Task状态仍以tasks为准 | goal正文缺失不空串冒充已确认；status仅active/completed为当前常见值 |
| Task id/title/description/team/role/deps/acceptance/status/assignee/summary/block_reason/artifacts/review/history/times | tracker tasks.json，正式CLI改状态 | 兼容阶段每次操作前/后按项目锁重新读；以文件内容摘要作snapshot版本，updated_at秒级不足以并发CAS；本地cache不得写回运行状态 | 缺可选旧字段标legacy_missing；get_tasks硬必填缺失为数据错误，禁止启动/确认 |
| 任务已审核语义 | 当前CLI review记录+真实审核报告/身份与版本证据；Reviewer写 | 保留legacy completed/approved事实；新目标门要求独立身份和当前manifest完全覆盖；不可拿Session或指令回执更改Task | 旧通过仍显示“历史账本通过，版本绑定未核实”；迁移不批量改成未完成也不伪造目标verified |
| 背景goal/stack/architecture/development/execution/plan/knownIssues、source/updatedAt | management.json contexts[workspaceId]；插件saveContext/manual | 七字段原样保留，作为Knowledge导入草稿；人工确认后新版本为新模型权威，旧表仍兼容读；双边修改先冲突核对，禁最后写胜出 | updatedAt只说明保存时间；无版本/来源回执标unknown |
| context.decisions[].id/text/time | manager-store.addDecision人工日志 | 仅作为Decision来源/Activity，不默认有审批结果；正式Decision新增字段由人工补全 | 决策状态未知，不把日志名“decision”当approved |
| attention items id/workspaceId/kind/title/detail/source/status/response/priority/times | attention.json；插件create/resolve | explicit事项可导入Decision，resolved仅历史已处理，选项与执行结果需补证；ledger与observation建议不覆盖正式事项 | 自动建议是inferred，不自动产生待批或已批Decision |
| commands requestId/fingerprint/target/status/receipt/outcome/error/times | management.json.commands；插件reserve/finish | 原值权威反映投递记录；Outcome新证据必须独立关联；刷新commands读取持久文件 | submitted/unknown不得自动重发；accepted=已记录接收，结果unverified |
| Session host ID/parent/origin/mode/continuable/activity/loaded/events | 宿主ctx.sessions/sessionPersistence/subagents；插件观察 | 每次控制前重新核对根cwd/真实谱系/continuable；Binding只证明业务关联，不能替代宿主控制校验 | 冷态/查询缺失显示unknown/not_loaded，不写成完成或已停止；保存上次成功值附stale |
| metrics/recent/execution.phase/latestTool/task/runId | observe派生投影，宿主事件为来源 | cache按seq/status刷新；UI记录observedAt/coverage；task/runId当前null，禁止文本推断；会话running不覆盖Task | 未载入返回0是C实现空统计，只能显示“未覆盖”，不解释为真实零 |
| 文件路径/内容/hash/size | 文件系统实际内容；作者写工作文件，目标提交存不可变快照 | 相同路径被改立即不再满足旧版本完整性证明；Review绑定快照hash，工作文件改动产生新候选而非改旧快照 | 缺文件/不可访问不等于空成果；外链/非文本不借bridge宣称可预览 |
| 新Project/Assignment/Version/Review绑定/Change/Receipt等 | 目标业务存储，各对象所有者依第3节 | 实施前选择一个状态写入权威，兼容期旧CLI仍唯一Task写入者；新增存储只补关联/版本，禁止双向自动同步状态 | 未建对象显示未接入，不为页面填假关联 |
| Activity原始账本事件/宿主事件/管理事件 | 各原源；聚合器只追加索引 | 保存source locator、源版本、采样范围；全文件事件可归档，bridge100条与recent12条只是窗口；跨源不以时间强行合并 | 来源失败显示partial；旧缓存标过期，不能称审计完整 |

冲突优先级是“分字段由各自权威决定”，没有覆盖一切的全局优先级。一个Task显示in_progress而Session不运行，两项事实同时成立，产生需核对提示。无事件证明不了任务停止；文件hash改变而ledger仍completed，则保留历史账本状态并阻止新确认沿用该审核，交人工Change处理。

## 5. 状态迁移、门槛与审计

### 5.1 当前状态与目标映射

C：Task pending/blocked →start→ in_progress →complete→ review →review approve→ completed / reject→ blocked；cancelled存在枚举但无取消命令。block可从非completed/cancelled状态触发，ready仅看pending/blocked及依赖completed。CLI未检版本/认证身份/循环/独立Session；不要把目标门包装成当前强制能力。CLI finish要求非空任务、全部completed、review.approved和已有产物；目标归档还要未决事项处理。

D：保留这些Task底层值，展示“退回”派生自blocked+最近拒审。新增cancelled转换/结构化Reason须后续实现；不再额外引入一个failed任务终态。工具失败是Reason，blocked≠failed。

以下错误码均为**目标领域原因码**，当前CLI实际返回中文错误及exit 2，并未实现这些代码。每行成功/失败均须Activity记录操作人、operationId、前后revision、门槛证据、发生/采集时间；失败不得改状态。当前证据范围限CLI events及工具返回。

| 对象/迁移 | 操作者、前置和结果 | 失败码/恢复条件 |
| --- | --- | --- |
| Mission draft→prepared | Commander完成结构化计划，字段/交付/AC/依赖DAG及团队版本有效；保存/生成计划仅准备 | PLAN_INCOMPLETE / DEPENDENCY_INVALID；补齐不投递 |
| Mission prepared→confirmed | 人工确认精确planRevision、资料版本、作用域及动作影响；保存确认摘要和actor | CONFIRMATION_REQUIRED；关键字段变更提升planRevision，confirmed回prepared |
| Mission confirmed→executing | Commander显式执行；逐Task核对依赖、唯一负责者、资料、能力；仅就绪任务允许领取，未就绪留pending | DEPENDENCY_UNAPPROVED / HOST_UNAVAILABLE / ACTIVE_ASSIGNMENT_EXISTS；保留计划，不把部分失败当整体成功 |
| Task pending/blocked→in_progress | Worker自行start；Mission允许执行、全部依赖当前有效独立通过、无活跃旧执行者、明确Assignment/基线；返工创建新attempt | DEPENDENCY_UNAPPROVED / IDENTITY_UNKNOWN / CONTEXT_STALE；先核对，不静默接管 |
| Task in_progress/review/pending→blocked | Worker/Commander记录Reason及恢复条件；退回由Reviewer产生blocked并拒审记录 | REASON_REQUIRED；只暂停责任，不推断Session停止 |
| Task in_progress→review | Worker提交Submission+所有必需版本、非空摘要、证据与未执行项、标准revision冻结；结束执行分配为submitted | ARTIFACT_MISSING / VERSION_UNVERIFIED / MANIFEST_INCOMPLETE；保留草稿，不能自行通过 |
| Task review→completed | 独立Reviewer真实身份及不同Session/actor可核实；覆盖全部必需版本/标准/基线且hash一致，结论approved | SELF_REVIEW / REVIEW_SCOPE_MISMATCH / VERSION_CHANGED；保持待审或失效后返工 |
| Task review→blocked→in_progress | Reviewer拒审列具体原因；Worker重新start，新attempt，历史不删，新版本再次提交review | REVIEW_REQUIRED；旧拒审不能改成通过，旧approved不能覆盖新版本 |
| Task 活动→cancelled（新增） | 人工决定+Commander核对执行者、宿主中断能力与结果；需记录范围变化、依赖影响；先停止确认再终结分配 | STOP_UNCONFIRMED；Task标取消待核对原因并保持原状态/blocked，不能把中断accepted当已停止 |
| Task completed需变更 | 人工Change评估并创建后继修订Task，或未来受控reopen（旧CLI无此命令）；保留原验收历史，后继/受影响下游重新检查 | BASELINE_CHANGED；不能手改completed或让原通过自动证明新范围 |
| Assignment proposed→reserved→active | Commander提出/人工确认，Worker领取并核实真实Binding；reserved仅准备，active才责任生效 | IDENTITY_UNKNOWN / ACTIVE_ASSIGNMENT_EXISTS；CAS同task phase唯一 |
| Assignment active→paused→active | 阻塞暂停责任，恢复核对宿主与基线；不释放唯一负责者锁 | CONTEXT_STALE / HOST_UNAVAILABLE；禁止超时自动抢领 |
| Assignment active→submitted→closed | Worker提交、Reviewer完成该轮审查；终态不复写 | SUBMISSION_MISSING；返工创建新attempt |
| Assignment proposed/reserved→cancelled；active/paused→superseded | 未投递可撤销；换人先核实旧执行停止/明确交接，再结束旧记录并创建新分配，事务内保证无双活跃 | STOP_UNCONFIRMED / HANDOFF_REQUIRED；保留旧Session与原因 |
| DeliverableVersion draft→submitted→accepted/rejected | Worker提交冻结；Review绑定manifest决定此轮版本。accepted不代表Task所有成果均齐；rejected版本不可原位修正，复制成新版本 | HASH_MISMATCH / REVIEW_REQUIRED；文件漂移时标invalidated |
| Review pending→approved/rejected→invalidated | Reviewer独立结论；后续版本/标准或证据改变追加失效说明，原结论保留；多轮Review各独立 | SELF_REVIEW / STALE_REVIEW；不得改原结论抹历史 |
| Mission executing↔blocked→closing→closed→archived | Commander聚合阻塞；人工关闭检查全部范围内Task及必需成果当前通过、未决Change/Decision/unknown命令已处理、成果可访问；归档需记录人和策略 | TASK_NOT_ACCEPTED / OPEN_ISSUE / OUTCOME_UNKNOWN；所有Agent回复完成仍不能关闭 |
| Project active→archived | 人工确认全部活动Mission已关闭、长期成果/风险归档记录 | ACTIVE_MISSION_EXISTS；团队本身不删除 |
| Change proposed→assessed→awaiting_decision | Worker给差异、显式影响/未知项，管理者接收正式待决 | IMPACT_INCOMPLETE；未知允许保留但须提示 |
| Decision open→accepted/rejected/deferred | 人工选择选项/理由/影响；保存意见不发Command，不改Task | DECISION_ACTOR_REQUIRED；deferred未来可新决定，旧记录只读 |
| Change awaiting_decision→approved/rejected/deferred；approved→applying→applied/partially_applied | 引用明确Decision，Commander逐对象expectedRevision更新，逐项记录结果及通知；失败停在partial不谎称全完成 | REVISION_CONFLICT / APPLY_FAILED；人工重算影响/补偿已应用项 |
| KnowledgeVersion draft→confirmed→superseded/withdrawn | 人工确认内容hash/来源；新版本出现只标影响，不改冻结基线 | SOURCE_UNVERIFIED；撤回影响按Change处理 |
| ContextReceipt not_provided→provided→received | 提供依赖真实Command证据，接收需绑定实际Session/Assignment/精确版本回执；无回执provided不自动received | RECEIPT_MISSING / BINDING_UNKNOWN；超时→unknown先核查；接收不是理解 |
| Receipt currency current→outdated→current | 新确认版与任务基线不同显示outdated；经Change/人工选择沿用旧版或重定基线并获得相应接收记录 | CONTEXT_STALE；旧Receipt保留，不能把V2回执改成V3 |
| Operation draft→prepared→confirmed→submitted | 草稿不执行；确认快照必须未变化；提交前重新能力/身份/依赖检查 | CONFIRMATION_STALE / CAPABILITY_UNCONNECTED；主会话/宿主不可用停留可恢复态 |
| Command submitted→accepted/unknown/failed | 仅宿主回执说明accepted；明确提交前拒绝可failed，提交边界不明必须unknown | DELIVERY_UNKNOWN；当前管理catch统一unknown，不能擅自判failed |
| Command accepted/unknown→Outcome verified_success/verified_failure | 人工/证据核对真实目标、账本、成果、操作关联，记录核查结论；无结果查询接口则人工核对 | OUTCOME_UNVERIFIED；不自动重放；任务成功仍走Review |

### 5.2 不变量与当前补偿门

1. 依赖必须全部当前验收通过才执行；目标要求审核版本/标准仍有效。当前CLI只查completed，因此本轮人工核对PROD独立报告和hash作为补偿，不能宣称旧CLI已强制目标门。
2. Worker与Reviewer实际身份/Session独立，不能只换名字。目标要求Review.independence=verified且作者集合无交集；未知审核者不能给新版本通过。本轮由Commander创建另一真实session审核。
3. Review绑定Submission、所有必需DeliverableVersion及acceptanceRevision；任何替换不能沿用旧结论。未来已验收成果变化按新版本/Change处理；当前旧路径审核须显式人工hash证据补偿。
4. 同task阶段只有一个活跃责任分配；不因Session idle、命令超时、主会话离线自动释放。会话运行仅宿主事实，不证明工作阶段、理解资料、执行成功或Task完成。
5. 保存背景、保存Decision、生成计划不发消息。confirmed也不是accepted；Command accepted不是Outcome，更不是Review。
6. 任务组归档必须核对任务/成果/开放事项/未知命令；允许范围缩减必须正式Change和统计分母记录，不能以取消掩盖缺失审核。当前CLI finish更保守：要求全部Task completed；取消任务无法直接finish，须后续设计能力后再实施，不改旧数据绕过。

## 6. 幂等、并发和恢复

### 6.1 当前源码事实（C）

- index.control消息去重key=`parentSessionId/childSessionId/requestId`，Map缓存Promise，最多500项，失败删除；**不比指纹**，同ID异文本可能返回旧Promise；重启/淘汰后失效。interrupt分支在此逻辑之前，无该去重。宿主prompt自身内部保证未完整核实，不外推exactly-once。
- management.reserve持久键=`workspaceId+requestId`，fingerprint=sha256(JSON.stringify({decisionId,action,target,text}))；同ID同指纹返回已有记录且不再投递，异指纹409。先保存submitted，再control，再finish accepted；catch记unknown。持久幂等覆盖管理动作，不覆盖所有创建/根发送/普通消息按钮。reserve前仍需真实目标可核对，宿主不可用时重试可能连旧记录都尚未返回。
- manager-store和attention各自Promise chain只串行单实例各自文件；temp+rename降低半文件风险，不是跨实例锁，两文件也非同一事务。CLI跨进程项目锁保护自身读改写，create锁projects目录；不保护成果文件写入、不保护management、不隔离多个Worker源码编辑。
- CLI状态文件atomic replace和events append不是一个事务：崩溃可有状态已变而事件未写；未提供operationId及持久结果索引。调用超时/桥进程被终止可能处于任一边界；不按错误文字推断未执行。client30秒abort或core30秒kill不等于回滚。

### 6.2 目标协议（D）

Operation.id为一次已确认业务意图的UUID；幂等唯一键 `(workspaceKey, operationKind, businessScopeId, operationId)`。请求指纹对版本化规范JSON的action/目标完整宿主ID/精确payload/计划与资料版本/expectedRevision计算sha256，排除传输时间和展示文案。确认后修改内容必须新operationId及新确认。

| 情况 | 目标行为/证据 |
| --- | --- |
| 同key同fingerprint重复 | 返回持久状态和原receipt/outcome；不重复提交。记录重复查询Activity，不重建Assignment/版本 |
| 同key异fingerprint | OPERATION_CONFLICT拒绝，保留原记录，展示冲突字段摘要，不覆盖原payload |
| 并发编辑旧revision | REVISION_CONFLICT返回当前revision；读取差异再确认，不能last-write-wins；文件内容hash辅助识别旧CLI变动 |
| 同task并发领取 | 事务内约束唯一活跃Assignment+Task CAS，只一个成功；另一方得到ACTIVE_ASSIGNMENT_EXISTS；旧CLI仍靠项目锁和状态检查，不能混称同一能力 |
| 提交成果 | 先固化快照、计算hash和manifest，再一次事务写Submission/Review pending/Task投影；若仍旧CLI权威则适配操作记录阶段并核查CLI结果后挂接，不宣称跨文件原子；失败留下orphan快照待人工清理 |
| 投递 | 本地事务登记confirmed/submitted与outbox候选，再尝试宿主；宿主边界无法与本地事务原子化。outbox是未来恢复记录，未实现、不是守护服务；仅支持宿主幂等确认时可重投原ID，否则一旦投递可能发生就转unknown人工核对 |
| reserve后、投递前崩溃 | 恢复看到submitted也不能证明未发，读取阶段日志及宿主证据；可证实未发才人工授权续发；无法证实则unknown |
| 投递后、receipt持久前崩溃 | 保持unknown，核对宿主消息/账本变化/真实operation关联。无可用查询接口就人工核查；不得用新ID盲发 |
| accepted后无业务结果 | Outcome保持unverified，正常追踪Task/成果，不因超时自动failed或accepted→completed |
| 主会话/宿主重启 | 先读账本、operations、真实会话及Binding；保持Assignment占用，不能以冷态推断死亡。核验新宿主实例映射、root cwd/谱系和当前能力后再继续 |
| CLI执行后事件缺失 | 对比持久任务快照/工具回执及hash，记录reconciliation而非补伪原事件；无唯一操作绑定的模糊结果交人工，不能重放每个历史event |

恢复重放仅用于重建**投影**（来源快照+映射+不可变版本）；不重放历史命令、审查或任务领取。源事件不完整则标partial，不用投影重建补成完整事实。未来存储选型须提供跨进程事务/CAS/唯一约束和备份；本轮不指定已存在的数据库或队列。至多一次自动尝试也不能保证恰好一次成功，文档不作exactly-once承诺。

## 7. v0.5.1 逐项兼容、迁移与回退

### 7.1 渐进阶段与统一策略

M0只读盘点：备份原账本/管理元数据/文件，登记内容hash、路径、采集时间及工具版本；不改原文件。M1新增身份映射和只读投影，旧CLI仍Task权威；新增模型标兼容/未知。M2经人工确认引入快照、分配/Session、接收与审核绑定，适配器串行调用旧CLI并用操作日志核查边界，旧字段继续输出兼容值。M3只有独立迁移校验通过、旧写入口门控且明确单一写入者后，才可切新状态权威；新状态未能无损投影到旧CLI时禁止切换。本轮只提供方案，M0也未实际执行。

下表“读写”指未来实施策略。R0=关闭新投影、直接恢复原只读视图，原数据未动；R1=停止新增写入，保留新侧日志/版本，恢复旧CLI唯一写入；R2=切权威前完整备份+增量日志，回放核查后恢复，不能拿旧备份覆盖切换后有效提交。每行验证均为拟实施检查，非本次已运行测试。

| 旧文件/字段或实际接口 | 目标字段；转换/默认/未知 | 证据 | 兼容读写策略 | 风险、验证及回退条件 |
| --- | --- | --- | --- | --- |
| workspaceRegistry.list/get：id/title/path/sessionIds | WorkspaceBinding.registryWorkspaceId/title/canonicalPath；workspaceKey/Project人工建映射；不从path生成永久ID | C1、C3 | 原宿主只读，每次控制核验；新映射独立存储 | 同路径别名/重注册需人工核对；验证双空间同slug不冲突，失败R0 |
| project.json slug | Mission.slug + LegacyIdentity(workspaceKey,projects/slug) | C5创建164—179；T2 | 不改目录/CLI命名，UI标“兼容任务组” | 重建slug世代冲突拒绝，映射稳定性失败R0 |
| project.json goal / goal.md全文 | Mission.goal及sourceRefs/原文快照；差异显式冲突 | C4 snapshot；C5 | 两原值都保留，不自动双向覆盖；人工确认新计划 | 两值不一致阻止确认，验证原文字节保留；R0 |
| project.json status/created_at/completed_at | Mission legacyStatus/createdAt/closedAt?；active→legacy_active（展示执行期但confirmation未知），completed→legacy_closed，归档未知 | C5 176、338 | 保留原状态，不能凭active伪造确认/执行记录 | 历史completed未核实成果不提升verified关闭；采样字段一致否则R0 |
| tasks.json updated_at | sourceObservedTimestamp + snapshotContentHash；不等于revision | C5 save_tasks | 旧CLI继续写，读取以锁内完整快照；新revision单独管理 | 秒级同值不同内容需hash发现；冲突停止新操作R1 |
| tasks[].id | Task.legacyId + Mission内LegacyIdentity | C5 _task_record/get_tasks | 原ID原样输出、UUID内部关联，禁止跨组裸ID | 重复/无效ID隔离，不静默改名；验证唯一与依赖可定位，R0 |
| title/description | Task.title/description string；不猜目标范围 | C5 183—187 | 双存原字段，首期旧CLI读写唯一 | 编码/空值按原校验；无法解析R0 |
| team/role | Task.team legacyKey/roleKey，Team映射需明确对应teams.yaml版本；未知teamId=null | C5、C7 | 原字符串保留，不能自动制造成员/模型 | 角色清单不代表职责模型完整；核对团队跨Mission复用，R0 |
| assignee | Task.legacyAssignee + Assignment.actor legacy_label；有真实session_trace/Commander记录才绑定 | C5 start；T2 | 不解析角色后缀当真实session，旧值不改；人工确认后新增Binding | 身份错误直接禁执行/审核，检查谱系而非文本，R1 |
| status | Task兼容同枚举；blocked+最近拒审派生returned；cancelled仅历史读 | C5 VALID_STATUSES/迁移 | 新取消等无旧命令时只设计门控，禁止直接写新枚举进旧账本 | 新状态无法投影停止切换；对照全状态计数R1 |
| depends_on[] | Task.dependencyTaskIds，同Mission由映射解析；缺失/环拒确认 | C5 135、198、252 | 写回仍旧ID，首期跨组仅人工外部门，不混写 | CLI未完整支持变更/环检测；未来检查DAG及UI人工门，失败R1 |
| acceptance_criteria[] | Task.acceptance + acceptanceRevision（导入新基线号但unknown历史修订） | C5 _task_record | 原数组逐条保留，修改须新计划/Change，不悄改旧review依据 | 空/丢条阻止确认；逐项比对与Review范围校验，R1 |
| summary / block_reason | Task.summary / Reason.detail；code=legacy_unspecified，负责者/恢复条件未知 | C5 complete/block | 中文原因原样展示，人工补结构不伪填原因码 | 不能blocked→failed；比对原文与拒审历史，R0 |
| artifacts[] 路径字符串 | Deliverable候选originalPath；版本/hash/作者/审核绑定=legacy_unverified，不默认v1已验证 | C5 artifact_path、complete | 旧路径继续可读；M2重新采集快照/人工新审核后才verified；当前文件hash只证明采集时内容 | 原路径已覆盖不可恢复历史版本；验证存在性/受控路径/hash，失败保留unavailable并R1 |
| review {approved,reviewer,feedback,at} | legacyReview结论/actor legacy_label/意见/发生时间；submission/versionId=null、independence=unknown | C5 review | 原历史approved如实保留，不自动构造满足新门的Review；独立报告若带hash作为证据另挂人工核查 | 名字不同不证明身份独立，版本不明不能沿用新版本；原结论/空关联逐项核对，R1 |
| review_history[] 同结构 | 历史轮次只按原数组顺序索引，legacySourceHash；无真实submission不猜轮次成果 | C5 284—286 | 原数组完整保留，不能由当前review填充缺历史 | 相同时间/重复记录不丢弃；验证条数/顺序/字段，失败R0 |
| created_at/updated_at及可选缺失assignee/review/history | source times、unknownActor、null review、historyMissing flag | C5 get_tasks 116—137 | get_tasks允许部分可选缺失；迁移补显式未知，不编造创建者或历史 | 硬必填缺失整组报数据错误，不让其他组错误覆盖有效组；R0 |
| events.jsonl at/type/task_id/detail | Activity来源事件；映射Task/Project，id用源世代+偏移+hash | C5 event；C4 deque100 | 原事件不重写；snapshot窗口附coverage，保留原detail | 秒级时间不能去重；全文件导入与窗口区别、事件缺口标partial；R0 |
| management.json contexts[id].goal/stack/architecture/development/execution/plan/knownIssues | Knowledge草稿分节content；scope=workspace/Project；source=manual | C2 fields/saveContext | 保存七字段原文；首次导入不假造过去版本；M2确认才发布版本；旧UI编辑造成冲突提示 | 当前覆盖写无历史，不能还原V1/V2；验证7字段及长度/空白规则，冲突R1 |
| contexts[id].source/updatedAt | Knowledge provenance/manual及采集记录；不推断confirmedAt | C2 | 旧元数据原样兼容，新确认独立存 | 保存时间不等于接收时间；验证时间来源不混用，R0 |
| contexts[id].decisions[].id/text/time | 技术日志Activity/Decision来源；formalStatus=unknown | C2 addDecision | 不自动导入accepted，需管理者补正式事项/选项/决定 | 日志标题误导为审批；验证无默认approved，R0 |
| attention.json items：id/workspaceId/kind/title/detail/source/status/createdAt/priority/response/resolvedAt | Decision legacy explicit来源/状态；open→open，resolved→legacy_resolved（业务结论未知）；review/blocked可作正式事项关联但不转Task状态 | attention 8—22 | 旧resolve保留意见，Decision正式accepted/rejected须明确人工选择；observation/ledger派生项不混入人工正式记录 | resolve并不投递/关闭任务；检查事项数及来源隔离，失败R1 |
| commands workspaceId/requestId/fingerprint/id/decisionId/action/target/text/createdAt/status/updatedAt | Command保留旧ID命名空间及原指纹/文本，映射operation为legacy（确认快照未知）；submitted/accepted/unknown原样 | manager-store 17—18、index 87—108 | 原指纹算法保留，不能换规范化算法使旧去重失效；新协议另标fingerprintVersion | 同ID异载荷409、重启同请求不重复发；验证持久记录同一性失败R1 |
| commands receipt.accepted/recordedAt、error、outcome.status/note | transport receipt/error；Outcome unverified保持原值；不提升任务完成 | C2、C6 | 新证据单独追加，不覆写legacy receipt；未知先人工核查 | accepted不代表业务完成；边界崩溃设计走查、无证据不重发，R1 |
| GET /api/agent-team version/capabilities/workspaces/defaultWorkspaceId | Source capability snapshot；声明版本与观测时间 | C1 114—117 | 实施时真实探测才标运行可用；本次只有代码证据 | 源码/部署不一致禁对应写动作；验证实际版本/能力后才上线，R0 |
| action agents/observe：id/parentId/origin/mode/activity/loaded/lastText/lastEventTime | Session宿主投影；无任务绑定则空Binding | C1、C3 | 不因角色名或文本猜Task；持久header不等于live；真实谱系可建立业务关联 | 冷态/缺失unknown；检查宿主实例与真实父子，失败R0 |
| observe metrics/recent/execution {phase,source,latestTool,turnStartedAt,task:null,runId:null,limitations} | Activity/Session观察缓存，保留12事件及coverage；不填task/run绑定 | C3 11—56 | 原统计只作已载入范围值，未载入不能显示真实0结论；刷新失败旧值stale | 工具事件非业务阶段；验证partial/unknown展示，R0 |
| client ensureSession / remote.session.prompt / agent-message / agent-interrupt | 真实Session/Command外部操作证据，Binding需明确创建/关联结果 | C6 555—589、C1 65—85 | 显式确认，控制前后核对；不迁移为已完成Assignment | accepted/interrupt不是执行结果；没有结果接口则人工处理，R1 |
| 当前缺Project实体、Mission实体、Assignment/Binding、KnowledgeVersion/Receipt、DeliverableVersion/Submission、版本Review、Change、完整Decision、统一Operation | 按第3节新增；未接入/null关联 | C1—C7查阅未见对应模型，不代表所有DSH内部均无此能力 | 新侧增量设计，先只读/人工确认；不得对旧文件凭空补成“历史已验证” | 实施前存储/API/权限前提需验证；不能验证不进M2，R0/R1 |

### 7.2 校验与回退门

逐组锁内采样，不用跨时点status与list差异判bug。核验Mission/Task条数、旧ID/依赖完整性、枚举、历史审核顺序、7背景字段、命令requestId/指纹、未知关联数、文件路径可访问性/内容hash；目标新版本还需逐manifest重算hash和独立身份检查。故障组可隔离显示，不能全局空列表伪装正常。M2/M3任何身份冲突、重复投递风险、版本关联错误、条数/原值丢失或无法解释的状态分歧都停止写入并回退，不等问题积累。

回退先冻结新写入并核对正在执行的Session/未知Command，保全新版本与操作日志；R1回旧CLI时只投影它能表达的事实，新状态/版本详情保留在独立只读记录并提示，不强行压平。R2须人工核对切换后增量，确认未丢有效提交才恢复备份；宿主已收到消息不可“数据库回滚”撤销，需独立停止/补偿操作并核查结果。本文未创建备份/脚本、未运行迁移、未触发真实投递。

## 8. 设计示例与反例推演（均非运行测试）

以下A/B/P/W、UUID短别名、V1/V2是**设计示例**，不代表本任务组实际曾拒审、超时或创建版本对象。每行验证方法为未来测试/人工设计走查方法，不能计作已执行通过。

| 场景/输入 | 预期状态、关联与证据 | 验证方法 |
| --- | --- | --- |
| S01 完整提交—退回—新版本—独立通过：Task B依赖A，A当前verified通过；Worker W/Session SW、独立Reviewer R/Session SR | W领取Assignment B#1并冻结Knowledge K2，明确Binding SW；提交成果D/V1及Submission U1（标准rev1/hash h1）→B review；R拒审Review R1→B blocked、V1 rejected；W再次start新Assignment B#2、修订V2/h2、U2→review；R对U2独立通过R2→B completed、V2 accepted，V1/R1原样保留；下游仅此时解锁 | 检查每步前置、独立Session、两个manifest及hash、attempt/round递增、R1仍可读；尝试U1结论放行U2必须失败 |
| S02 依赖尚在review | B依赖A但A未通过，禁止B active，Reason DEPENDENCY_UNAPPROVED；Task pending、可保存计划；A回复“完成”不改变门 | 对比账本及Review当前版本，检查没有Command/活跃Assignment |
| S03 重复同ID/同载荷与异载荷 | 同operationId/fingerprint返回原Command；第二次不投递；异载荷OPERATION_CONFLICT/旧管理409；普通control旧Map不验指纹是明确现状缺口 | 未来可控桩统计投递次数、重启重读持久记录；本轮仅源码核查，无实际发送测试 |
| S04 超时后恢复：宿主或主会话不可用，可能已经收件 | submitted→unknown，Assignment保持占用；恢复后读commands/账本/宿主证据，无法关联则人工核对，禁止换新ID重发；可证实未投递才显式确认继续 | 分别模拟reserve前后、投递前后、finish前后崩溃，检查没有自动重放；无宿主查询能力时预期阻塞 |
| S05 多工作区同ID：W1/W2都有slug x与ENG-001 | 不同workspaceKey及Mission UUID得到不同Task UUID，裸ID不准用于全局控制；复制空间映射冲突需人工核对 | 导入两份设计fixture并查唯一索引/映射，确认无跨空间混投 |
| S06 历史缺字段：assignee/review_history缺失、artifacts仅路径 | 显式unknown/history_missing，路径候选legacy_unverified；不发明Session/历史版本/通过Review。硬必填字段缺失整组数据错误，不执行 | 对比get_tasks真实必填集合，未来fixture校验错误分类和原文保留 |
| S07 冷态/缺失会话：ledger in_progress，宿主无live或header缺失 | Session not_loaded/unknown，Task仍in_progress；Binding保留最后证据并stale，Assignment不自动结束；不能统计0工具就断言未执行 | 检查观察覆盖提示、真实谱系查询边界、恢复前阻止新领 |
| S08 背景K2→K3，B正在执行且成果V1已审 | 新KnowledgeVersion不改B原基线；Receipt currency过期，Change列任务/成果/分配影响，Decision人工选择沿用K2或接受新基线；接受后逐项CAS应用/重新接收并对受影响成果新版本复审；成本未知null | 核查applicationRecords、Task revision、精确版本回执与Review失效关系，无通知证据不得received |
| S09 同路径文件内容变化 | 原hash h1与当前h2不同；旧Review保留历史结论但当前验收不可沿用；若已有不可变快照，其V1仍可复核，新文件成V2候选；无快照历史标unverified | 重算hash/manifest、验证拒绝旧批准绑定新内容；不以mtime代hash |
| S10 取消/重分配时旧成员仍running | 先停请求只记accepted，未确认停止则STOP_UNCONFIRMED/blocked；旧Assignment不释放，不启动第二执行者；明确交接后才superseded→新attempt | 检查两个活跃分配并发唯一约束与人工交接证据，不以inactive推断已停 |
| S11 并发标准修改与审核 | Reviewer拿rev1审，管理者改成rev2，CAS/manifest校验拒绝沿用旧结论，必须Change和新审核；两个编辑者只有一方成功 | 未来事务/文件hash冲突测试，确认旧review/标准仍可定位 |
| S12 全员回复完成但成果缺失/命令unknown | Mission不能closing/archived；显示ARTIFACT_MISSING/OUTCOME_UNKNOWN，已验收数不增加；空组进度0/无数据非100% | 核对范围内全部任务/成果/待决，统计明确分母；当前finish原门也需逐项满足 |

S01亦说明一个逻辑成果可多轮审核、一次Task可有多个必需成果；只有部分成果通过仍留review。Session可跨B#1/B#2复用，但每次分配有新Binding有效期和K版本Receipt，不能沿用旧接收记录证明新上下文。

## 9. 验收与需求追溯、自检及未决项

### UX简洁引用索引

- 项目/任务组字段：第3节Project/Mission行；结构化表单用goal、scope、exclusions、expectedDeliverables、acceptance、priority、constraints、knowledgeVersionIds、teamVersionIds，任务拆分取Task行。草稿允许缺项，确认门见第5.1前三行。
- 任务详情：Task、Assignment、SessionBinding、Submission、DeliverableVersion、Review；任务状态沿pending/in_progress/blocked/review/completed/cancelled，退回为blocked+拒审派生；cancelled当前只可历史展示，不画成已支持命令。
- 团队配置：Team/TeamVersion；expectedModel和actualModel分开；Session放高级执行详情，Binding缺失显示未知，不按角色名填成员。
- 背景/动态/决策：KnowledgeVersion+ContextReceipt两轴状态、Activity.confidence/source/coverage、Decision与Command/Outcome分离。具体状态与按钮前置统一引用第5.1，字段来源统一引用第4节，不从会话状态算验收进度。
- 成果目录：Deliverable逻辑项→Version→Submission→Review；必须展示版本完整性与审核覆盖，legacy_unverified不能画成新版本已验证通过。旧字段兼容/未知标签引用第7节。

### 9.1 追溯矩阵

| 原标准/已审需求 | 字典/关系/权威与迁移定位 | 设计场景 |
| --- | --- | --- |
| ENG账本12对象、权威/标识/状态/幂等/ER/v0.5.1迁移 | 第2—7节全部；12类字典第3节、ER 3.2 | S01—S12 |
| brief 4.1 十二对象每项字段/唯一/所有者/归档 | 第2.2公共字段、第3字典及辅助关系 | S01/S05/S06 |
| brief 4.2 Project/Mission稳定身份 | 第2.1、第7映射前三行 | S05 |
| brief 4.3 权威源矩阵 | 第4节逐字段组、缓存/unknown；第7逐旧字段 | S06/S07/S09 |
| brief 4.4 追溯/真实Assignment/接收/版本Review/变更 | 第3.1/3.2、第5.2 | S01/S07/S08 |
| brief 4.5 八组状态与三阶段、异常恢复 | 第5.1全迁移表（Task/Assignment/版本/Review/Mission/Change-Decision/Receipt/Command） | S02/S04/S08/S10 |
| brief 4.6 不变量、操作者/前置/失败/审计 | 第5全节、逐行目标原因码 | S01/S02/S09/S11/S12 |
| brief 4.7 操作ID/指纹/边界/并发/重启 | 第6.1实际限制与6.2目标协议 | S03/S04/S10/S11 |
| brief 4.8 旧字段映射及兼容/回退 | 第7.1逐字段表、7.2回退门 | S05/S06/S09 |
| brief 4.9 走通返工/独立通过及反例 | 第8全部设计示例，未冒充测试 | S01—S12 |
| brief 4.10 追溯及缺口 | 本节矩阵、9.3；第1证据级别 | 全部 |
| R01/F1、R05/F5，AC01/08/14 业务进度/动态 | Activity与Mission.progressPolicy；第4权威、第5关闭门 | S07/S12 |
| R02/F2、R10/K4，AC02/03/12 背景调研/接收 | Knowledge/KnowledgeVersion/Receipt与Change；第4来源/第7七字段迁移 | S07/S08 |
| R03/F3、R09/K3、R11/K5，AC04/05/06/16 任务与独立成果审核/恢复 | Task/Assignment/Deliverable/Review/Submission，第5—7节 | S01/S02/S04/S09/S10 |
| R04/F4，AC07/13 团队与模型门控 | Team/TeamVersion/Binding，期望/实际分离、未知接口限制 | S07/S10 |
| R06/F6、R07/K1，AC09/10/15 结构化任务组/身份 | Mission结构字段、第2身份、第5三阶段、第6幂等 | S03/S05 |
| R08/K2、R12/K6，AC11/12/17 决策/变更 | Decision/Command/Outcome分离、Change应用记录 | S04/S08/S11 |
| AC13 宿主不可用、跨切事实分离 | 第1证据级别、第4未知及过期、第5/6能力门 | S04/S07 |

### 9.2 实际执行证据与自检边界

T5：真实执行 `Get-Location` 返回工作区 `D:\技术研发部\agent-team`；`team.cmd prompt worker workbench-upgrade --task ENG-001`生成单任务architect指令。真实执行 `team.cmd start-task workbench-upgrade ENG-001 --assignee ENG-001-architect-4680d67e-4f71-47dd-a075-04fd570add22` 返回“已启动 ENG-001”，`CLI_EXIT=0`；events第10条记录09:57:37+08:00。需求hash见T3与独立审核一致，PROD审核早于领取。session_trace真实自身及父级见页首；未创建后代。

Worker人工自检：第3字典逐项有12对象语义/PK作用域/字段类型/关联基数/唯一/来源/归档；第2与第4明确Project/Mission及多空间身份/字段权威；第5各状态组有操作者、前置、失败原因及审计；第6把当前局部去重与目标操作协议分开；第7保留旧字段及未知、不改原数据且有回退门；第8完整返工和反例；本节建立账本/brief10项/R01—R12/AC映射。此为Worker自检，不代替独立Review。

提交前计划用PowerShell做文档结构/引用和只读账本核查：对象12行、强制章节、设计案例12行、迁移条目/本地链接存在；检查当前ENG唯一assignee、PROD仍completed/approved、需求hash未变；失败退出2。检查只证明结构、链接和采样状态，不证明迁移/宿主执行或GUI正确。实际输出于执行后追加到本节，之后正式complete-task --needs-review并回读review状态；审核结果由独立Reviewer产生，本文不提前写approve。

真实PowerShell自检正常返回，无非零退出；输出如下。脚本逐对象匹配字典行、计数S01—S12、Test-Path核查26个来源链接，读取当前账本核对PROD门与ENG身份，并重算需求hash匹配T3；不是模拟执行状态转换。

```text
OBJECTS=12;SCENARIOS=12;LINKS=26;STRUCTURE_LINKS_GATE_HASH=PASS
UTF8_BYTES=62707（追加本记录前）
workbench-upgrade | active | 20% (1/5 tasks)
completed: 1 | in_progress: 1 | pending: 3
- ENG-001 [in_progress] 核心对象与关联数据模型
CLI_EXIT=0
```

正式提交使用 `team.cmd complete-task workbench-upgrade ENG-001 --summary "十二对象ER及权威源状态幂等恢复完整;逐字段v0.5.1兼容回退;设计示例与真实证据分离;请求独立审核" --artifact artifacts/data-model.md --needs-review`。真实结果以CLI提交后账本及Commander回报为准；不为保存结果而在提交后继续修改审查版本。

本轮未执行：任何数据迁移/备份脚本、产品API投递、知识接收接口、模型切换、浏览器GUI操作、自动调度、未来事务/CAS/故障注入测试。第8节不是测试通过记录。源码只读核查不证明已安装插件与工作区同版本。

### 9.3 未决问题与实施能力缺口

| 问题 | 保守默认与后继责任 |
| --- | --- |
| 新存储/不可变快照路径、保留周期和访问权限未选定 | 当前只设计；实施前工程与管理者确认备份/存储/权限后才启用verified版本，不凭路径制造版本 |
| 宿主模型配置及生效、上下文精确接收回执、投递结果查询接口未核实 | expected/actual分离；actual/received无证据保持unknown/未接入；工程核实真实接口，UX禁用相关动作 |
| 真实身份认证与权限隔离无强制机制 | 使用真实session谱系和独立会话流程证据；安全认证另行实现，当前名称校验不宣传为权限系统 |
| 跨Mission/跨workspace依赖与Team跨workspace作用域 | 首版依赖限同Mission，Team限workspace可跨Mission；外部门显式人工记录；扩大作用域须授权、稳定ID与DAG校验 |
| 取消任务进度分母与旧finish冲突 | 首版沿旧CLI全任务分母，空组不100%；范围取消需明确记录新旧分母，旧finish不可绕过；Commander/UX在计划确认时声明策略 |
| 已完成任务变更新范围的实现路径 | 首版创建显式后继修订任务并关联Change；旧CLI无reopen/修改标准命令，不能直接手改或宣称已支持 |
| 旧成果/审核缺不可变快照及真实身份绑定 | 保留legacy通过事实、版本证明未知；有独立报告hash可人工挂证据；新提交启用严格门前须完成M2，不重写历史伪造合格 |
| 部署版本、宿主深度/权限及主会话恢复可用性 | 每次执行前探测，未接入则保留草稿/人工步骤；QA核实实际现场，本文无GUI证据 |
| unknown操作人工核查无法终结 | 保持unknown及Assignment占用，交管理者核查与明确补偿；不能以超时自动重发或自动分配 |

本设计可交独立Reviewer按brief第5节审查；ENG未独立通过前UX继续等待。审查通过只表示设计被接受，不表示上述对象、接口、约束或迁移已上线。
