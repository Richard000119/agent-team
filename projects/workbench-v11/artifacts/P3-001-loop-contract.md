# P3-001 单任务闭环工程契约

日期：2026-11-24；作者：eng-architect；任务：t1；版本：p3-contract-v2。v1 原文封存在 [P3-001-loop-contract.v1.md](<projects/workbench-v11/artifacts/P3-001-loop-contract.v1.md>)，v2 在其上增补执行分工与标题规范；本文是实现输入，不是实现完成或独立审核通过的声明。

## 0. 生效范围、证据等级与授权纠偏

依据：[桌面方案](<C:/Users/Administrator/Desktop/新建 文本文档.md>) §五、六、八、十、十二；[冻结术语](<projects/workbench-v09/artifacts/V09-02-契约冻结.md>)；[阶段二总结](<projects/workbench-v10/reports/P2-006-final-summary.md#L149-L173>)。本契约保留原始 T3-01…T3-11 含义，新增 T3-12。

Captain 在本任务内明确收窄：**本批次只做源码层数据流及接口替身闭环，不接线 index.js、不安装、不重启、不构建、不发送真实模型调用。** 真实低风险任务的运行宿主闭环留到后续接线批次。该收窄不是桌面方案最终通过条件的替代：本批次不得宣布「阶段三真实闭环验收完成」。

| 观察对象 | 当前结论 | 依据类型 / 置信度 | 对验收的约束 |
|---|---|---|---|
| 工作区插件 | 0.5.7；含阶段二关联库源码，未由 index.js 接线 | 源码实证，高；[index](<plugin/dsh-agent-team/src/index.js#L41-L49>)、[关联库说明](<plugin/dsh-agent-team/src/relation-store.js#L27-L38>) | 下文能力仅指工作区源码，不能冒充已装能力 |
| 运行宿主插件 | 0.5.6；不含 relation-store / legacy-adapters / project-identity | Captain 只读实装盘点，转述，高；安装目录 `%APPDATA%/dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team`；非本文作者独立复验 | 不更新安装目录；此批没有运行宿主关联模型能力 |
| 匿名 GET 当前 43129/api/agent-team | HTTP 401 | 本作者实测，高；命令见 §8 | `hostReadUnknownReason=HOST_AUTH_REQUIRED`，能力不可据此判缺失；401 也不能独自证明 action 可调用 |
| 运行宿主各 action 功能 | unknown | 未验证，`hostCapabilityUnknownReason=HOST_NOT_EXERCISED` | 真实收发次数、Runtime 归因、真实验收均未证明 |

**T2-07 / T2-12 仍为「未在真实宿主验收」**。不得用本批替身测试消除该标记；不得为证明恢复能力重启宿主。组织角色/CLI 身份只是操作约定，不是认证身份、安全边界、永久自治调度器。

## 1. 闭环数据流与落点

### 1.1 数据流图（本批：同一业务服务 + 注入的宿主接口替身）

```text
只读 tracker Task(missionId, taskId) + 身份映射 Mission.legacySlug
  + 主责 Role + 人工选择的 executorRef
  ↓ 验证 mission/task/role/工作区/控制能力/计划引用
relation.mission_task(mission_id,task_id) [仅关联键，不复制 Task 状态]
  ↓ relation.assignment [assignmentId, roleId, executorRef, status=assigned]
  ↓ relation.attempt [attemptId, assignmentId, planVersionId,
                     previousAttemptId?, sessionRef, modelRoute, status=created]
  ↓ 显式 confirmed + requestId + 固定 promptHash
relation.attempt_command [attemptId, requestId, channel, intentHash, commandRef?]
  ↓ attempt.status=delivering；先持久化意图，再调用受支持适配通道
Command 权威通道 [pending → accepted / failed / unknown]（四状态见 §2）
  ↓ receipt 原始证据引用 / unknownReason；不自动重发
attempt.status=accepted → running → ended / failed / cancelled / unknown
  ↓ 人工关联产物、验证证据（原文路径+hash+source+时间）
relation.submission [submissionId,attemptId,artifactRefs,verificationEvidence,
                     summary,submittedBy,status=submitted]
  ↓ 独立审核，指定 submissionId，不接受“当前任务”的隐式指针
relation.review [reviewId,submissionId,reviewerRef,verdict,findings]
  ├─ approved → 仅该 submission.status=accepted
  └─ rejected → 仅该 submission.status=returned
       ├─ 只修交付 → 新 Submission.supersedesId=旧 id
       └─ 需再执行 → 新 Attempt.previousAttemptId=旧 id → 新 Submission
  旧记录保留；后继提交落盘后旧 submitted/returned 可改 superseded
```

`relation.*` 是独立扩展 SQLite（沿用当前允许目录，不强搬历史库）；不是旧 p0/dispatch 库。`attempt_command` 与 `plan_reference` 为**本契约要求的扩展**，不是声称阶段二已有。若实现采用等价结构，必须能逐字段导出 §3 的 owner 清单并通过 T3-12；不能偷偷改为 JSON 侧车承载同一业务字段。

### 1.2 每步写责任

| 步骤 | 写入/变化 | 禁止推论或旁写 |
|---|---|---|
| 选择 | 只读 Task、映射与 Role；用户确认进入服务 | 不能以 `assignee` 文本猜 sessionId；未知工作区不自造 ID |
| 指派 | `assignment` 由关系服务 create；换人新行 | 不写旧 tasks.assignee；旧 assignment 与 attempt 引用不改 |
| 建尝试 | `attempt` create；必须查 plan_reference 的同 mission 计划快照 | 不把旧 P0 草稿确认为执行授权 |
| 投递 | `attempt_command` 持久化意图；Command 所属通道自己的 store 记录命令；Attempt CAS 改 delivering | 不跨 JSON/SQLite 双写 Command.status；宿主调用与 SQLite 无跨库事务，不假称 exactly-once |
| 回执/观察 | 关系服务按明确证据 CAS 更新 Attempt；命令状态由通道所有者写，业务读取投影 | `accepted:true` 只证明接收；未知不变 approved |
| 提交 | SQLite `submission` 新行；关联证据有来源与内容摘要 | 不调用 tracker complete-task 覆盖其原有 artifacts/summary；不修改旧产物 |
| 审核 | SQLite `review` 新行 + 对同 submission 的 CAS 状态更新；同一事务 | 不修改 Task.status，不把其他提交 accepted；审核历史不覆盖 |
| 返工 | 新 Attempt 或 Submission，有前驱；保留旧行 | 非显式确认不重新执行；返回原因不丢失 |

业务服务只使用关系库 API，不能用任意 SQL 绕开校验。派发适配器只接受已冻结的意图，不能自改角色、任务或计划。服务异常后重开先读已有 requestId、通道回执；不因超时/进程退出自动补发。命令调用前意图已持久化而调用后落盘失败时，标 `COMMAND_RECEIPT_NOT_PERSISTED`，不允许把缺回执当未发送。

## 2. 四套独立状态机

**「执行结束」≠「验收通过」**。英文枚举复用冻结契约及当前 SQLite 的值，不把 Review.approved 错写成 Submission.approved。

| 对象 | 枚举 → 中文 | 允许的证据驱动边 |
|---|---|---|
| Attempt.executionStatus | created 已创建；delivering 投递中；accepted 已接收；running 执行中；ended 已结束；failed 失败；cancelled 已取消；unknown 结果未知 | created→delivering；delivering→accepted/failed/unknown；accepted→running/ended/failed/cancelled/unknown；running→ended/failed/cancelled/unknown。unknown 仅由可归因的新证据收敛；新执行必须新 Attempt |
| Submission.submissionStatus | submitted 已提交待审核；accepted 审核通过；returned 退回修改；superseded 已被后续提交替代 | submitted→accepted/returned；submitted/returned→superseded 必须已有合法后继；superseded 不能被旧 Review 改回 accepted |
| Command.commandStatus（规范投影） | pending 待投递；accepted 已投递已接收；failed 明确失败；unknown 结果未知 | pending→accepted/failed/unknown；unknown 只能经对同 requestId 的明确证据核对收敛；不得自动重发 |
| Task.status（tracker 权威） | pending 待处理；in_progress 执行中；blocked 已阻塞；review 待审核；completed 已完成；cancelled 已取消 | 原始集合见 [tracker](<agent_team.py#L20>)；start-task 仅 pending/blocked→in_progress；complete-task 仅 in_progress→review；独立 review-task 批准→completed、退回→blocked；本服务**不执行这些写操作** |

映射依据：[关系库状态](<plugin/dsh-agent-team/src/relation-store.js#L70-L79>)；[tracker 提交/审核实现](<agent_team.py#L249-L289>)。Task.completed 仅是 tracker 原义，不代表本服务指定的 Submission 已审核。

Command 通道原始值必须保留引用，不混淆：management `submitted`→pending、`accepted`→accepted、`unknown`→unknown；org 的持久回执 `accepted:true`→accepted，调用抛 503 **不足以证明未执行**，若不能确认发生于调用前则 unknown；model reserved/unknown→unknown，accepted→accepted。只有明确输入校验/控制能力拒绝且计数确认未调用宿主时才 failed。Outcome `succeeded` 是回合结局，不是命令投递状态、更不是验收。中断请求 accepted 不直接赋 cancelled，必须有归因的终止事实；否则 unknown。

### 2.1 原因码与不可知字段

以下是服务必须保存/返回的契约字段；阶段二当前 normaliseCreate/patch 不一定保留，eng-dev 必须扩展验证和 round-trip，不能把新增字段传入后静默丢弃。

| 条件 | 字段与原因码 |
|---|---|
| 未有回执/回执丢失/重开无法确认 | `commandUnknownReason=HOST_RECEIPT_MISSING / COMMAND_RECEIPT_NOT_PERSISTED / DELIVERY_OUTCOME_UNCERTAIN` |
| 事件订阅缺失/无法归因/会话不在 | `executionUnknownReason=EVENT_SUBSCRIPTION_UNAVAILABLE / EVENT_NOT_CORRELATED / SESSION_UNAVAILABLE` |
| 路由与供应商真实模型不明 | `modelRouteUnknownReason=MODEL_ROUTE_NOT_OBSERVED`；`actualModelUnknownReason=HOST_ACTUAL_MODEL_UNAVAILABLE` |
| 无原文/无测试 | `artifactUnknownReason=ARTIFACT_UNREADABLE`；`verificationUnknownReason=VERIFICATION_NOT_PROVIDED`；不得 approved |
| 人工声明计划/会话关联 | source=manual、declaredBy、declaredAt；`confirmationUnknownReason=PLAN_CONFIRMATION_NOT_HOST_VERIFIED`（若无法证明确认） |
| 未观察到宿主能力/工作区 | `hostCapabilityUnknownReason=HOST_NOT_EXERCISED` / `workspaceIdUnknownReason=WORKSPACE_ID_NOT_HOST_PROVIDED` |

unknown+原因码必须成对，null/空串不得冒充确定值。来源不详不能默认 runtime；父会话模型、白名单、请求路由、配置模型均不能反推实际执行模型。人工证据只表明“有人声明”，不因此取得 Runtime 验证资格。

## 3. 字段级唯一写入权属（机器可复核规范）

### 3.1 owner 词汇

- `RS`：关系服务经 relation-store 单事务写（含 schema/migration 与 CAS），唯一关系库写入口。
- `MAP`：身份映射维护器，只写映射文档；`TRACKER`：原 CLI；`HOST`：宿主会话与工作区服务。
- `CHANNEL`：选中通道的原存储所有者（management→manager-store，org→org-model，model→model-dispatch-store）。本批用隔离临时根/替身，不碰真实旧 store。
- `READERS`：关系服务、投影器、独立 QA；所有读方都不能直接写。`RS` 可以接收用户声明，但 declaredBy 不是已认证身份。

以下 JSON 也是**可机读的权属表**。字段数组逐项展开：每个 `{store, table, field}` 必须且只能有一个 owner；`forbid` 中 `ALL_EXCEPT_OWNER` 包括 UI、适配器、CLI 之外的直接脚本；SQLite 内索引列与 payload 镜像由同一 RS 事务同步，不构成 JSON 文件双写。`payload.*` 仅指该行的 SQLite JSON 列。

```json
{
  "contractVersion":"p3-contract-v2",
  "readers":["relation-service","projection","qa"],
  "forbid":"ALL_EXCEPT_OWNER",
  "ownership":[
    {"store":"mapping.json","table":"project","fields":["projectId","name","goal","primaryWorkspaceId","workspaceIds","status","revision","source","dataVersion","createdAt","updatedAt"],"owner":"MAP"},
    {"store":"mapping.json","table":"mission","fields":["missionId","projectId","legacySlug","source","status","revision","createdAt","updatedAt","dataVersion"],"owner":"MAP"},
    {"store":"host","table":"workspace","fields":["workspaceId","path","title","registered"],"owner":"HOST"},
    {"store":"tracker","table":"task","fields":["id","title","description","team","role","status","assignee","depends_on","acceptance_criteria","artifacts","summary","review","review_history","created_at","updated_at"],"owner":"TRACKER"},
    {"store":"relation.sqlite","table":"mission_task","fields":["mission_id","task_id","created_at"],"owner":"RS"},
    {"store":"relation.sqlite","table":"assignment","fields":["assignment_id","mission_id","task_id","role_id","executor_kind","executor_id","controllable","revision","created_at","updated_at","source","data_version","request_id","status","payload.assignmentId","payload.missionId","payload.taskId","payload.roleId","payload.executorRef","payload.assignmentStatus","payload.note"],"owner":"RS"},
    {"store":"relation.sqlite","table":"attempt","fields":["attempt_id","task_id","mission_id","assignment_id","plan_version_id","previous_attempt_id","session_ref","model_route","revision","created_at","updated_at","source","data_version","request_id","status","payload.attemptId","payload.taskId","payload.missionId","payload.assignmentId","payload.planVersionId","payload.previousAttemptId","payload.sessionRef","payload.modelRoute","payload.executionStatus","payload.executionUnknownReason","payload.modelRouteUnknownReason","payload.actualModelUnknownReason","payload.evidenceRefs","payload.evidenceCoverage"],"owner":"RS"},
    {"store":"relation.sqlite","table":"submission","fields":["submission_id","attempt_id","mission_id","supersedes_id","submitted_by","revision","created_at","updated_at","source","data_version","request_id","status","payload.submissionId","payload.attemptId","payload.missionId","payload.supersedesId","payload.submittedBy","payload.submissionStatus","payload.artifactRefs","payload.verificationEvidence","payload.summary","payload.artifactUnknownReason","payload.verificationUnknownReason","payload.submissionKey","payload.evidenceManifestRef"],"owner":"RS"},
    {"store":"relation.sqlite","table":"review","fields":["review_id","submission_id","mission_id","reviewer_kind","reviewer_id","verdict","revision","created_at","updated_at","source","data_version","request_id","status","payload.reviewId","payload.submissionId","payload.missionId","payload.reviewerRef","payload.verdict","payload.findings","payload.evidenceRefs"],"owner":"RS"},
    {"store":"relation.sqlite","table":"attempt_command","fields":["attempt_id","request_id","channel","intent_hash","command_ref","intent_evidence_ref","receipt_evidence_ref","command_unknown_reason","revision","created_at","updated_at","source","data_version"],"owner":"RS"},
    {"store":"relation.sqlite","table":"plan_reference","fields":["plan_version_id","mission_id","revision","content_hash","confirmation_status","confirmation_evidence_ref","confirmation_unknown_reason","source","created_at","data_version"],"owner":"RS"},
    {"store":"channel","table":"command","fields":["commandId","requestId","target","textHash","status","receipt","createdAt","acceptedAt","outcome"],"owner":"CHANNEL"},
    {"store":"host","table":"runtime","fields":["sessionId","parentSessionId","turnId","messageId","events","actualModel"],"owner":"HOST"}
  ]
}
```

说明与实施约束：

1. 四张既有表实际列见 [DDL](<plugin/dsh-agent-team/src/relation-store.js#L229-L317>)；payload 中新增原因/证据字段及两张扩展表为**待实现要求**。上线前用 `PRAGMA table_info` 和业务序列化键递归展开比对清单，新增字段无 owner 必须失败；已有其他字段保持原 owner，不得随手接管。公共 payload 列本身也由 RS 唯一写。
2. Assignment→Attempt→Submission→Review **不存 legacySlug**。`missionId → mapping.mission.legacySlug → projects/<legacySlug>` 是唯一兼容读路径；legacySlug 不改名、不当 ID。Task 是 `(missionId, taskId)`，不能裸 taskId 拼接全局链。
3. Role 定义继续读取现有组织模板/人工映射，不复制其显示名/绑定为关系库权威。`roleId` 由已验证映射引用，组织绑定不授控制权限。Assignment.controllable 只能经当前通道校验派生；当前 [normaliseExecutor](<plugin/dsh-agent-team/src/relation-store.js#L356-L360>) 仅检查 kind=session，**不足**，服务必须再验真实 lineage/可控能力；历史可控快照不等于当前可控。
4. `attempt_command` 只持有**关联、意图摘要与证据 URI**，不另存 Command.status/receipt/outcome 的权威副本；规范 commandStatus 是只读投影。可保存不可变原始响应作为 evidence，标明 observedAt，不作为另一份可编辑命令状态。`command_ref` 应包含 channel+workspaceId+requestId+commandId（未取得 id 时有原因），不可仅裸 commandId。
5. `plan_reference` 是只读来源计划的引用快照/人工声明计划，不写 P0；内容改动新 planVersionId。确认事实来自显式声明证据，不把 P0 confirmAuthority=null 当授权。本批人工确认可验“声明存在”，不能声称宿主确认。执行仍需独立 confirmed=true，且本批只能使用测试替身。
6. 不写任何真实旧 JSON/SQLite 业务字段；原 tracker 自主变化和其他会话并发变化须用时间/事件归因，不得把它们当本服务写入。关系服务不得调用 tracker 写命令作为“同步”。
7. Review 创建与该 Submission 状态变更用一个 SQLite 事务；旧提交若已 superseded，Review 可追加历史但不能改其状态或影响新提交。approved 前要求明确证据完整性、独立身份比较、目标 submissionId 的内容指纹匹配；不能只凭 verdict 字符串。无法确认身份独立时拒绝自动批准并给原因。
8. requestId 必填；同键同载荷返回首个结果；不同载荷 409、0 新行/0 投递；所有可变行必须 expectedRevision，冲突 409+currentRevision。不可变引用、提交内容、Review 结论不覆盖；修订产生新记录。跨进程/多实例的 pending 意图也要拒绝重复投递，而非只靠进程内 Map。

## 4. 源码级宿主能力盘点

宿主状态权威输入为 Captain 的[路由与宿主范围记录](<projects/workbench-v11/artifacts/P3-000-routing-and-host-scope.md#L16-L119>)，本文不重复实测、不读取凭据、不改配置。阶段三的契约设计与独立复审实际运行于 `gpt/gpt-6.1-sol`；工程执行与测试执行运行于 `localhost/MiniMax-M3`。若最终需在其他模型上验证交付，阶段三的执行验证需在目标模型上重跑一次。该记录报告两条路由200；`qwen-token-plan-cn/deepseek-v4.1-flash` 当前503，原因码 `group_daily_usage_authorization_unavailable`，不得假设可用。本任务源码测试的结论与运行这些测试的 Agent 模型不同层；任何请求路由也不代替任务执行的真实模型证据。

所有「已具备」仅指源码路径存在或替身测试观察到，**全部未在真实宿主验收**。源码文件行号为本次阅读时位置；后续实现变动需更新证据。

| 能力 | 状态 | 依据 / 置信度 | 缺口影响 |
|---|---|---|---|
| 根路由 action 面 | 已具备（源码） | [index](<plugin/dsh-agent-team/src/index.js#L250-L338>)，源码实证，高 | snapshot/context/overview/attention/context-save/context-decision/management-dispatch/task-acceptance/agents/observe/evidence/command-outcome/agent-message/agent-interrupt/command/artifact；org/org-bind/org-unbind/org-profile/org-dispatch；p0-* 转发。不能将 action 当独立 REST path |
| management-dispatch 幂等 | 部分具备 | [index:147–180](<plugin/dsh-agent-team/src/index.js#L147-L180>)、[manager reserve](<plugin/dsh-agent-team/src/manager-store.js#L110-L111>)；源码实证+替身，高 | 持久 reserve 后 replay 不重发；register 在 control 前，但 register 抛错仅 warn 后继续，因此**仅顺序，不保证登记成功**。关系服务必须在调用前预检归因可用性；仍需 unknown 退路，不能承诺原通道强事务 |
| command-outcome 只读投影 | 已具备（源码） | [index:184–212](<plugin/dsh-agent-team/src/index.js#L184-L212>)；替身测试 51/51 的子集，高 | ledger.outcome.status 固定 unverified；resolved 旁列；不回写推断。Attempt 只能读取可归因 turn/message 事件，不复制 outcome 为验收 |
| model-dispatch | 部分具备 | [API](<plugin/dsh-agent-team/src/model-dispatch-api.js#L2-L67>)、[门禁](<plugin/dsh-agent-team/src/index.js#L214-L244>)；源码+替身，高 | action 是 catalog/task-source/prepare/confirm/status；**不是 confirm→status→dispatch 三个 action**。prepare 冻结→confirm reserve→confirm 内部 dispatch→status 查询。confirm 是确认与投递两个阶段，不是两个 API。超时保留 unknown；默认 disabled、真实路由/owner/服务未知 |
| P0 confirmAuthority | 缺失（生产确认授权） | [p0-api](<plugin/dsh-agent-team/src/p0-api.js#L70-L79>)、[index](<plugin/dsh-agent-team/src/index.js#L43-L49>)；源码实证，高 | null 时 confirm:false/execute:false，p0-plan-confirm 拒绝；不得将草稿确认升级执行授权；与 model confirm 的 owner/source 校验分属两套机制 |
| org-dispatch | 部分具备 | [org-model](<plugin/dsh-agent-team/src/org-model.js#L976-L1100>)；源码+替身，高 | confirmed:true+requestId，已持久组织与可投递绑定；先 register（失败就拒绝）再 prompt；正常回执幂等。但 prompt 抛错无持久 dispatch receipt，同键会再尝试，**异常不安全自动重试**。本批不使用实装 org（Captain 盘点 0.5.6 不含此模块） |
| task-acceptance | 部分具备 | [index](<plugin/dsh-agent-team/src/index.js#L280-L311>)、[key](<plugin/dsh-agent-team/src/management.js#L4-L18>)、[写入](<plugin/dsh-agent-team/src/manager-store.js#L94-L104>)；源码+替身，高 | tracker+acceptance records+evidence 三源可读；submissionKey 包含提交事实与产物 bytes 哈希；过期拒绝。**绑定的是 tracker 指纹，不是新 submissionId**，不能直接当 Review。需服务自有 Submission 指纹与严格证据门禁；空产物列表不等于验证齐全 |
| agents/observe/evidence | 已具备（源码读取） | [agents](<plugin/dsh-agent-team/src/index.js#L94-L124>)、[路由](<plugin/dsh-agent-team/src/index.js#L312-L338>)；源码实证，高 | 只可证明可见范围；不从文本推任务阶段；缺模型路由 null，不能继承父模型；evidence 只 tracker，越界后端 403 |
| Phase2 与 HTTP 关联接线 | 缺失（按决定保留） | [relation-store 说明](<plugin/dsh-agent-team/src/relation-store.js#L27-L38>)；源码实证，高 | 本批不得修改 index.js；只能独立服务/适配器注入测试，不能宣称 GUI 已可点闭环 |

本作者运行了四个源码测试文件：51 tests / 51 pass / 0 fail / 0 skipped（§8 原命令）。这是**接口替身**实测，不是 51 个真实宿主验证。实装版本差异、认证门禁与未接线共同限制真实验收；无需也不得通过索取密钥、安装或探针来绕过。

## 5. 阶段二债务处置（开工闸门）

| 债务 | 本批决定 | 理由 / 不踩线保证 |
|---|---|---|
| SC-1：12 mission 同 projectId | **真实映射重分组延后；隔离是本批必须** | Captain 禁止本批接线，故不执行迁移真实历史映射。只在临时根使用显式独立 Project/Mission 的新映射，所有查询以 missionId/taskId，不做 projectId 汇总。若实现读取真实 v09/v10 并聚合，则立即阻断，先经授权完成新映射版本及对照；原 missionId 和 legacySlug 不改，历史 projectId 引用留版本溯源。后续接线前必须解决，不能标债务关闭 |
| TD-1：immutable=1 放弃锁 | **实时旧 SQLite 读取必须换 mode=ro；本批不接实时读取，延后** | 本批 adapter 只注入隔离副本/固定快照，不对并发宿主库宣称新鲜。旧 p0/dispatch 仅只读 URI，不调用可写 store。未来实时读取用 `mode=ro`，接受 SQLite 必需的 WAL/SHM 协调副文件须单独授权；未授权则 `LEGACY_LIVE_SNAPSHOT_UNSAFE` 并拒绝实时事实判定，不能悄悄 immutable 读实时库 |
| D-1：planVersionId 未验父项 | **本批必须修复服务执行入口** | [validateParents](<plugin/dsh-agent-team/src/relation-store.js#L884-L900>) 仅验 assignment/previousAttempt，裸任意字符串当前可进库。增加 plan_reference 注册、同 mission、revision/hash/确认声明证据校验；不存在/跨 mission/未确认均 409，0 Attempt、0 投递。不得自造不存在的 P0 计划。存储直接 API 也必须拒绝绕过，不只 UI |

同时识别但不扩大范围：N1 将“动态打桩”改成诚实静态表述，N2 不把 git diff 当新文件完整性证据；D-2 Mission.status 不替代 Task/Attempt 状态；D-5 编码不明时保留 raw+`ENCODING_UNVERIFIED` 不破坏性重写；N3 已留档历史审核不覆盖。上述不是本作者已修复声明。

额外阻断：当前 [supersedes 检查](<plugin/dsh-agent-team/src/relation-store.js#L908-L916>) 用 attempt 不同 AND mission 不同才拒绝，会放过同 mission 跨 task 返工；本批必须比较新旧 Attempt 的 `(missionId,taskId)`，异任务 409，0 状态变化。不能仅凭同 mission 放行。

## 6. T3-01…T3-12 验收清单

分类：`S`=本批源码+接口替身；`H`=后续真实宿主验收。所有 S 均必须标「未在真实宿主验收」。每条保存输入、原始输出、库前后行数/哈希、命令原文；不是程序自述 pass。T3-01 的 H 是最终目标，不得本批打勾。

| ID | 目的 | 可机器复核判据 | 依赖 | 分类 |
|---|---|---|---|---|
| T3-01 | 单任务链路 | 指定一个隔离任务：Assignment→Attempt→CommandRef→Submission→Review 全部唯一可解析；mission/task/plan 匹配；review.submissionId 精确；输出逐跳 ID/SQL 行与 receipt 证据。后续 H 另要求真实低风险任务原文指令、宿主回执与实际产物 hash | D-1、§3 owner、确认 | S 本批；H 后续必需 |
| T3-02 | 同请求不重复 | 同 requestId 同载荷并发 3 次后新增 Attempt=1、command link=1、适配器 prompt 调用=1；异载荷返回409、计数不变；重建服务后重放仍不投递 | 意图持久化、唯一索引 | S；H 不用重复付费探针 |
| T3-03 | 回执丢失 | 替身在接收后丢回执；commandStatus=unknown+非空 commandUnknownReason；Attempt≠ended；重开与 status 查询后 prompt 次数仍1；人工明确核对前新 Command=0 | T3-02 | S 故障注入；H 未验证 |
| T3-04 | 缺证据不批准 | 无验证证据/产物不可读/哈希变化各输入下 approved 请求被拒；新增 approved Review=0、Submission≠accepted；记录原因码而非空串 | Submission 指纹/原文门禁 | S；H 后续 |
| T3-05 | 审旧不污染新 | S1 returned/superseded，S2 submitted；提交 Review(S1,approved) 后 S2.status 与 revision 与内容 hash 完全不变；旧历史结论可留档，禁止重开 superseded | 精确 submissionId | S；H 后续 |
| T3-06 | 退回保历史 | rejected Review 指向 S1，S1 returned；修订产生 S2 且 supersedesId=S1；需执行则 A2.previousAttemptId=A1；旧行可查、旧内容 hash 不变；跨 task 替换409+0更改 | 前驱检查、事务 | S；H 后续 |
| T3-07 | 四态分离 | 回执 accepted 时 Task 原值不变、Submission 未批准；turn-end 时 Attempt ended 但 Review approved=0；对精确提交审核后仅该 Submission accepted；输出四列快照，文案无笼统“成功”替代四态 | §2 | S；H 后续 |
| T3-08 | 中断不当完成 | interrupt 回执 accepted 但无终止事件时 Attempt unknown+原因，Task 原值不变；明确归因取消事件才 cancelled；中断 intent/receipt 可追踪且未生成 Review | 事件归因 | S；H 后续授权时验证 |
| T3-09 | 人工关联诚实 | 人工会话/产物关联均含 source=manual、declaredBy、declaredAt、原始引用；读取恢复值相同；不存在 runtimeVerified=true 的伪装；删除会话引用仍在、控制不可用 | 来源元数据 round-trip | S；H 后续 |
| T3-10 | 模型不推断 | 仅有白名单/父模型/selection 的输入，actualModel=null+actualModelUnknownReason；缺 route 有 modelRouteUnknownReason；恢复后不丢原因 | §2.1 | S；真实模型 unknown 保留 |
| T3-11 | 后端控制门禁 | 非tracker/越界工作区、非直接可续子会话、角色未绑定、confirmed缺失分别拒绝（原始4xx与原因）；适配器 prompt 次数=0，库0新执行；匿名当前401只能证明门禁，不能代替这些语义 | 通道能力验证 | S；H 真实403仍待验，T2-07不关闭 |
| T3-12 | 恢复、归属、旧账本守护 | 重建服务/连接（不重启宿主）后四表所有业务字段/原因/关联可复算相同；旧基线集合逐文件存在且sha256比对，无可归因更改；PRAGMA+payload键与 owner 展开全覆盖且无双owner；无 orphan、跨mission/task/plan均409；CAS错revision409+currentRevision且0变更；只读URI拒写在临时副本验证 | 全部、SC-1/TD-1隔离 | S；H恢复留待后续，T2-12不关闭 |

计数必须针对本次 requestId/mission/task，不用全库总数掩盖历史行。旧账本守护沿用阶段二权威基线集合+逐文件 hash，不用退出码、git diff 空白或“未报错”代替内容证据。正常与变异输入必须走**同一个实际服务入口**。

## 7. 不做什么（桌面方案 §十二逐条）

1. 不做全自动项目调度；2. 不自动重试未知命令；3. 不根据聊天文本判完成；4. 不动态挑“最优模型”；5. 不虚构 token/费用/工期；6. 不做企业人员权限系统；7. 不全替换 tracker；8. 不全统一历史存储；9. 不同时重写组织/任务/会话系统。

附加本批硬边界：不改大页面/导航；不改 index.js 或另一会话在途文件；不改宿主安装目录/app.asar；不安装、不重启、不构建；宿主保持0.5.6；真实旧存储只读，p0/dispatch 只读URI；不迁移重写旧账本；不执行真实模型调用，不发付费探针；不声称接口替身证明 GUI/真实宿主；不绕过宿主 owner/lineage 控制；不制造无证据的“已验收”。

## 9. 角色映射与任务标题规范（v2 增补）

### 9.1 交付物到执行角色的唯一映射

下表是阶段三剩余任务派发规范，不自行创建/改派任何团队任务；实际任务 ID 与成员分配必须由 Captain 经团队工具确认。

| 交付物 / 工作类型 | 唯一执行角色 | 标题规范示例 | 允许修改与职责边界 |
|---|---|---|---|
| P3-001 契约及增补 | 契约方 `eng-architect` | `[契约] P3-001 单任务闭环契约冻结与版本维护` | 仅契约文档、历史版本与契约验证证据；不兼领实现 |
| P3-002 关联存储与状态机代码、实现自测和实现说明 | 执行方 `eng-dev`（当前 t3） | `[实现] P3-002 Attempt/Command/Submission/Review 关联存储与状态机实现` | 按 Captain 指定的源码写集实现；自测不是独立验收，不批准自己 |
| T3-01…T3-12 自动化复验、重复运行原始输出、变异/故障注入与旧账本守护证据 | 测试方 `qa-tester-m3` | `[测试] P3-002 闭环十二场景独立测试与证据复算` | 复跑实际服务入口，不接管被测业务代码；发现问题交执行方修复；测试输入/测试脚本写集由 Captain 单独分配 |
| P3-002 实现与测试证据独立审查、结论与 findings | 复审方 `qa-reviewer-m3` | `[复审] P3-002 存储状态机与十二场景证据独立复审` | 不承担被审实现；结论绑定明确交付版本/内容 hash，不能用邮件认可代替正式审核 |
| 后续真实低风险任务接线批次的契约修订 | 契约方 `eng-architect` | `[契约] 阶段三接线批次真实宿主验收前置契约` | 仅在用户允许接线/安装范围后定义，不默认解除当前硬边界 |
| 后续接线批次实现 / 真实验证 / 复审 | 分别为执行方 / 测试方 / 复审方 | 分别以 `[实现]` / `[测试]` / `[复审]` 开头 | 必须拆成独立任务和写集；当前未获授权，不因此启动真实投递 |

历史 t2 是 t3 的重复种子任务，已由 Captain 接管取消；P3-002 实际由 t3/eng-dev 承担，eng-architect 不写实现代码、不用旧 attempt 恢复工作。取消记录保留，不删除或把已取消任务伪称完成。

### 9.2 标题与派发闸门

1. 标题首词必须是且只能是 `[契约]`、`[实现]`、`[测试]`、`[复审]` 之一；后接交付物编号、对象与明确动作。不以“闭环”“存储”等中性词代替角色标签。
2. 描述与 objective 必须显式写明 `workType`（contract/implementation/verification/review）、唯一 `assigneeRole`、`deliverableKey`、`dependsOn`、`writeSet`、`readSet` 和验收命令。标题标签、workType、角色不一致时，派发前拒绝并由 Captain 修正，不能靠推测标题自动回落到别的成员。
3. 以 `deliverableKey + workType + revisionScope` 检查重复任务；同交付物的同类活跃任务只允许一个 owner。已存在实现任务时不得从遗留种子再派第二个实现 owner。依赖完成不等于允许重复启动。
4. DAG 明确写成 `[契约] → [实现] → [测试] → [复审]`；返工新建/重开明确修复任务后再次测试与复审，不让契约方因依赖解锁接管实现。只有 Captain 能通过团队工具改派/取消任务；本表不是调度器本身，也不是安全权限系统。
5. 实现代码和测试脚本可能同时被不同阶段使用；必须分清“实现方自测”与“测试方独立验证”，同一路径有冲突时串行交接，不靠角色名称提供文件锁。

### 9.3 零破坏边界与合法源码变更

“旧账本零破坏”针对权威基线收录的旧项目账本（例如 `projects/**/{tasks.json,project.json,goal.md,events.jsonl}`）及受保护旧存储，不表示实现源码 SHA256 永远不变。经明确授权的 [relation-store.js](<plugin/dsh-agent-team/src/relation-store.js>) D-1/跨任务校验修复属于合法源码变更；其阶段二基线 hash 改变是预期，但执行方必须逐项列出改动、前后 hash、测试入口和结果，不能把合法改动混称账本破坏，也不能借此豁免实际旧账本逐文件守护。本文 v1 的源码行号是读取当时的快照；实现变更后的定位以交付报告新行号/内容 hash 为准。

v1 封存时与主文件逐字 hash 相同：`BD3B3931F2ACF1DB5326AC3CCA9B910A439C5B6F4ECA2F70BDABF68297301502`。v2 不改业务状态机或175字段的权属，仅更新契约版本标识并增加本节流程规则。

## 8. 本次实测、精确命令与复算方式

本次仅写本文；工具 read/glob/grep 读取必要源与方案，无安装/构建/真实投递。无后台作业。

### E1 匿名 HTTP

工作目录 `D:\技术研发部\agent-team`，PowerShell：

```powershell
try { $r=Invoke-WebRequest -Uri 'http://127.0.0.1:43129/api/agent-team' -Method Get -ErrorAction Stop; 'HTTP='+[int]$r.StatusCode; $r.Content } catch { if ($_.Exception.Response) { 'HTTP='+[int]$_.Exception.Response.StatusCode } else { throw } }; 'NODE='; Get-Command node -ErrorAction SilentlyContinue | Select-Object -ExpandProperty Source
```

原始输出：`HTTP=401`；Node 入口=`C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\.desktop-bin\node.cmd`。首次无 try/catch 的 GET 曾报401异常，随后上述命令明确获取401；未将失败变成 action 通过。

### E2 测试运行及一次失败调查

首次在仓库根执行：

```powershell
node --test plugin/dsh-agent-team/test/command-outcome.test.js plugin/dsh-agent-team/test/org-dispatch.test.js plugin/dsh-agent-team/test/model-dispatch-api.test.js plugin/dsh-agent-team/test/task-acceptance-route.test.js; 'TEST_EXIT='+$LASTEXITCODE; exit $LASTEXITCODE
```

结果44 tests，41 pass / 3 fail，exit=1。调查 [task 测试](<plugin/dsh-agent-team/test/task-acceptance-route.test.js#L19-L22>) 使用 process.cwd() 相对路径：错误为仓库根 `src/index.js` 不存在、fixture 寻找 `D:\agent_team.py`。不是伪造通过，改到测试要求的插件工作目录后复测。

工作目录 `D:\技术研发部\agent-team\plugin\dsh-agent-team`，使用 DSH 提供的 bundled Python（通过 load_workspace_dependencies 获得，未依赖系统 Python）：

```powershell
$env:TEAM_TEST_PYTHON='C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe'; node --test test/command-outcome.test.js test/org-dispatch.test.js test/model-dispatch-api.test.js test/task-acceptance-route.test.js; 'TEST_EXIT='+$LASTEXITCODE; exit $LASTEXITCODE
```

结果 **51 tests / pass 51 / fail 0 / skipped 0 / TEST_EXIT=0**。其中覆盖 management register-before-prompt、command-outcome readOnly、org confirmed/幂等/登记失败拒投、model confirm冻结/超时恢复、task acceptance三源拒绝。全部测试替身/临时fixture；并未运行本文尚待实现的 T3 全套。

### E3 下游证据要求

eng-dev 在实现报告中列出：同一入口的调用命令、schema/row dump、各 requestId 的宿主替身调用计数、前后文件 SHA256、源文件行号与所有失败原因。qa-reviewer 独立重放上述可观察事实，不接受“程序自称 passed”；任何未取到事实写 `unknown + *UnknownReason`。本文不授予对真实宿主发送请求、安装、修改原账本的额外权限。
