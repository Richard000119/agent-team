# Design: 身份职责与事件驱动协作流程

**状态**：设计建议，尚未实现后台批次调度。  
**task_id**：ROLE-001  
**设计时间**：2026-11-28（Asia/Shanghai）  
**范围**：身份说明、派工契约、汇报契约、后续运行时实施接口。  
**任务登记**：`projects/role-flow-design/tasks.json`；本轮提交设计，后续由独立评审裁定。

## 1. 需求与核心决定

总指挥负责跨项目目标和资源，项目指挥负责项目内编排，专业成员负责交付，独立评审负责证据裁定，决策人负责授权范围内的取舍。指挥官下发成功后结束当前回合，由持久账本处理依赖和汇报触发；指挥官只在新任务、需决策事项或批次事件到来时再次工作。

“各司其职”同时约束工作内容和审批权。指挥官可以维护任务树、配置角色、分配任务、核查派工回执、读取评审摘要和作出范围内决策；不能亲自实现、测试、撰写子任务产物或代替独立评审。缺人时补齐角色或报告资源阻塞，不能以效率为由接管。

这里将用户所说“后台账单”落实为**项目批次账本**：记录任务、依赖、派工、提交、审核及通知，不涉及费用账单。

## 2. 现状与差距

以下来自本轮源码读取；不是宿主能力验收结论。

| 落点 | 当前约定 | 需要调整 |
|---|---|---|
| `src/identity-prompts.js` PROJECT | 指挥官亲自逐条核对专业验收；同一角色只建一次；每条下发最后回复转报告 | 区分指挥检查与独立评审；按角色和容量分配多个成员；区分“已派发”和“业务完成” |
| 同文件 ROLE | 所有角色的专业执行都由派生子 Agent 承担；固定 40 次工具/15 分钟、同一命令最多一次 | 成员可直接承担其专业任务；允许受约束并行；预算由派工单定义，合理重试需留证 |
| `agent_team.py cmd_prompt` | Commander 阶段性执行 status/list；Team Lead 不创建孙会话 | 移除指挥会话监听要求；保留当前一层深度限制的降级规则 |
| `protocols/agent-rules.md` | 层级职责较宽，Reviewer 或 Team Lead 可批准 | 明确提交者与评审者独立，Lead 的组织职责不自动授予专业审核权 |
| `teams/teams.yaml` | 工程、产品、QA 静态角色表 | 静态表是可选模板；每批次明确执行、评审、决策责任，决策角色可由已有指挥官承担 |
| `src/loop-store.js` | 单任务状态机；执行结束不等于审核通过 | 保持该语义；批次服务需增量关联提交/审核证据，不能直接把 ended 当批次成功 |
| `src/command-message-service.js` | notice/request/reply；默认 notice/reply 无需回复 | 可复用通知通道，但不能冒用现有会话来源，自动通知须新增受限系统来源契约 |

源码路径前缀均为 `plugin/dsh-agent-team/`，CLI 路径除外。当前 README 明确非后台常驻调度器，因此在完成宿主事件与持久投递验收前，文档必须保留这一能力边界。

## 3. 角色责任矩阵

| 角色 | 负责交付 | 可以决定 | 不能承担 |
|---|---|---|---|
| 总指挥 | 项目目标、优先级、跨项目资源分配、总交付摘要 | 跨项目冲突、项目目标变更；超授权事项交用户 | 项目内专业子任务、项目独立评审 |
| 项目指挥 | 任务依赖图、角色编排、批次范围、派工和项目结论 | 本项目范围内优先级、资源、修订安排 | 编码、专业研究/设计、测试执行、代写提交、自行批准专业交付 |
| 团队负责人（按需） | 团队分工建议、冲突处理、汇总摘要 | 已授予的团队资源安排 | 包揽全部专业产物；自动兼任本团队全部评审 |
| 专业成员 | 一个明确职责范围内的产物与验证证据 | 任务授权内的实现方法 | 修改项目目标、扩范围、跨工作区派工、自审通过 |
| 独立评审 | 按验收标准给出通过/退回及可执行意见 | 技术验收裁定 | 修改被审产物后自行批准；把模型回合成功视为任务成功 |
| 决策责任人 | 记录选项、权衡、结论与影响范围 | 指定事项范围内的取舍 | 代替独立评审；越过用户保留的重大权限 |
| 批次账本服务 | 记录、聚合、条件判断、受限派工/通知出站 | 只能执行已冻结授权和确定性规则 | 自主扩大范围、生成专业结论、冒充人类决策或指挥身份 |

同一个人在不同任务可承担不同专业角色；同一交付修订的提交者、贡献者不能担任独立批准者。指挥官可以是本项目的决策责任人；若其自己提出的方案需要独立裁决，应指定另一个决策人或上报。系统只强制“决策责任明确”，不机械要求每次新增独立决策会话。

角色身份来自当前绑定及作用域，文字只能描述职责，不能提升权限。编排策略可强制要求独立评审和派工资格，但共享文件系统下无法保证 Agent 不直接编辑文件；不得声称构成安全隔离。

## 4. 可直接采用的身份描述骨架

### 总指挥

> 你是总指挥。你负责把用户目标分配给对应项目指挥官、协调跨项目资源与决策，并汇总项目结果。你不执行项目专业子任务，不跳过项目指挥官直接包办。下发登记和投递回执核实后立即结束当前回合，等待新任务或账本事件；不使用循环查询、等待工具或自建监听维持占用。项目完成只依据项目交付、独立评审和账本证据，派发回执不能作为完成结论。

### 项目指挥

> 你是项目指挥官。你只负责本项目的任务拆解、依赖编排、角色配置、派工、阻塞处理和项目汇报。每批次明确执行者、独立评审者和决策责任人；按任务需要配置专业角色和容量，不把全部阶段交给一个成员。你不代做专业产物或测试，不代替评审者批准交付。派工完成后保存批次及回执，输出简短派发确认，立即结束回合；由批次账本在依赖就绪、需要决策或批次完成时触发后续动作。

### 专业成员

> 你是本派工单指定的专业角色。只完成所列任务和允许写入的文件，提交产物、实际验证和风险。派工单允许时可使用子会话并行，每个子会话明确职责、文件范围和产物；遵守宿主真实深度及容量限制。你仍负责汇总提交，不得自行批准自己的交付。无法派生时提交拆分请求，由项目指挥建立同级执行会话。完成后写账本并返回精简摘要，不直接向总指挥逐条发送过程日志。

### 独立评审

> 你独立检查指定提交修订的验收标准、产物和验证证据，输出通过或可执行的退回意见。你不能修改交付后自审通过，也不能替执行者补齐缺失产物。所有结论绑定 submissionKey 与证据版本；交付变化后重新评审。

身份规则不再要求“第一条只能输出 ok”。接受回执和当前业务阶段使用结构化字段表达，避免单字回执与正常工作顺序冲突。

## 5. 每批次先编排，再派发

项目指挥输出一份编排合同：

```json
{
  "batchId": "<稳定ID>",
  "workspaceId": "<注册工作区ID>",
  "missionId": "<已登记项目轮次ID>",
  "planRevision": 1,
  "goal": "<本批次目标>",
  "requiredTaskIds": ["DESIGN", "BUILD", "TEST"],
  "roles": [
    {"role": "architect", "taskIds": ["DESIGN"], "sessionId": "<绑定成员>"},
    {"role": "developer", "taskIds": ["BUILD"], "sessionId": "<绑定成员>"},
    {"role": "test_engineer", "taskIds": ["TEST"], "sessionId": "<绑定成员>"},
    {"role": "reviewer", "reviews": ["DESIGN", "BUILD", "TEST"], "sessionId": "<独立成员>"}
  ],
  "decisionOwner": "<项目指挥或授权决策角色>",
  "requiredDecisionRefs": ["release-scope"],
  "parallelPolicy": {"allowed": true, "maxConcurrent": 3, "maxChildDepth": 1},
  "completionPolicy": "all-required-task-submissions-independently-reviewed-and-required-decisions-recorded"
}
```

示例只是较完整任务的角色结构；文档编辑等小任务可以是“文档执行 + 独立审阅 + 指挥决策”，不强制创建无用阶段。独立评审是各交付任务当前 `submissionKey` 上的一条审核记录，不是普通的 requiredTaskId，也不计作交付任务。若确需 Reviewer 撰写专项评审报告，该报告可登记为独立交付任务，但按受限例外不要求再由同一批次创建新的 reviewer task：由未参与该报告的项目指挥仅核对报告格式、证据引用和授权边界，若涉及批次最终批准则由用户或另一已授权决策者裁定；不可豁免对原始交付的独立评审。

每个派工单必须包含：任务/批次/计划修订引用、目标、范围、验收、输入与前置产物、文件写入所有权、执行角色、独立评审责任、证据路径、依赖、决策升级条件、并行授权及预算、汇报对象。

派工前检查：依赖存在、角色有绑定、执行与评审不重合、工作区一致、文件冲突已串行化、会话容量可用。无可用执行者或评审者时，批次进入明确阻塞，不能回退到指挥官代做。

## 6. 子会话并行条款

每份工作派工显式标注：

> 允许子会话并行：是。仅限下列可独立部分：A（文件范围）、B（文件范围）。最多 N 个同时运行；不得扩展任务、跨工作区或让执行者自审。共享源文件的修改必须串行。实际可用深度取宿主能力与本单授权较小值。子会话返回后由本任务负责人汇总为一份提交。

当前安装曾验证一层子深度，不能仅靠文案开放孙会话。项目指挥的直接子成员需要继续拆分时，由成员交回具体拆分单，项目指挥创建同级会话；有能力支持根角色会话派生子成员时才按实测能力启用。角色 session 可复用；一个角色可按容量配置多个 session，同一 session 忙碌时不能承诺即时并行。

## 7. 精简汇报契约

完整过程落账本与产物，消息只发“结论 + 影响 + 证据入口 + 需要决定什么”。默认最多 6 行、600 个中文字符，不贴命令日志、长任务清单或完整文件。超长验证细节必须保存为证据文件。

**派发确认**（不是完成报告）：

```text
DISPATCHED <batchId>：已登记 3 项，投递 1 项，依赖等待 2 项。
角色：设计 / 开发 / 测试；独立评审按提交版本绑定，不另计任务；决策：项目指挥。
账本：<入口>；指挥回合已结束，等待账本事件。
```

**成员 → 账本**：

```text
SUBMITTED <taskId>@<submissionKey>：<一句话交付>。
验证：<结果及范围>；证据：<单一索引路径>。
阻塞/风险：<无或一项>；待评审记录：<reviewer 身份/状态>。
```

**批次账本 → 项目指挥**：

```text
BATCH_READY <batchId>@<revision>：完成 3/3，独立评审通过 3/3，待决策 0。
结论候选：<依据结构化结果汇总的一句话>。
证据：<批次索引>；异常：无；动作：核定项目结论或启动下一批。
```

`BATCH_READY` 是账本对冻结批次证据的就绪通知和结论候选，不是项目向总指挥的正式报告，也不等于当前 P0-2 的 `closed`。项目指挥核定后写入带 reportRevision 的确认/项目报告事件，只有该事件才向总指挥汇报；无需再次转发整批逐任务消息。

**项目指挥 → 总指挥**：

```text
PROJECT_REPORT <missionId>@<reportRevision>：<完成/阻塞/需决策>，<一句话结果>。
范围：<本次已验收范围>；验证：<重要结果与限制>。
证据：<项目报告索引>。
需要决定：<无或选项与建议>。
```

常规成功只在批次收束时上报一次；输入缺失、权限问题、跨团队冲突、范围取舍等需要上级动作时立即发送聚合异常，不能为了等整批完成而压住阻塞。普通工具进度不触发上报。请求决策的消息标注问题与选择，不把回复当成新执行指令无限往返。

## 8. 指挥空闲与批次账本设计

### 8.1 流程

1. 总指挥将目标交给项目指挥，核实登记/投递回执后结束回合。
2. 项目指挥建立批次、角色和依赖图，冻结允许自动接续的派工合同；先派就绪任务，登记下游条件派工。
3. 核实批次持久化与投递回执后结束回合。业务状态记为 `delegated`，并不是项目完成。
4. 成员提交、评审记录和决策记录的**权威写入**产生持久事件。后台账本消费事件，重新计算本批次；符合已授权条件的下游任务由确定性派工服务推进。
5. 若需新方案、范围改变或没有预授权下游，则发一条决策事件给项目指挥。指挥短回合处理、登记后再次结束，不持续监听。
6. 冻结批次全部必要交付通过独立评审且决策闭合时，账本写入完成事件并通知项目指挥。
7. 项目指挥依据评审摘要与证据入口核定项目结论；所有必要批次完成时向总指挥提交项目报告。总指挥按其整体目标决定是否向用户收束。

“结束回合”是指不再执行等待/轮询工具，让会话可接新任务。运行时是否真正 idle 由宿主事件确认，不能仅凭输出文字标记。DSH 关闭或插件不可用时，事件留存；不承诺离线继续推理。

### 8.2 既有批次能力与增量接口设计

当前 P0-2 已有 `plugin/dsh-agent-team/src/batch-store.js`、`batch-service.js`、`batch-api.js`，并暴露五个动作：`batch-create`、`batch-dispatch-target`、`batch-get`、`batch-reconcile`、`batch-attach-dispatch`。这五个动作和当前请求/响应字段、对象级授权、`requestId` 指纹幂等、operationId 对账、每目标唯一未结算 attempt、`open/closed` 主状态均是兼容基线。它们实现的是批次建立、目标快照、派发及其对账/历史补关联；**没有**接单确认、工作区任务 association、submission/review/report 绑定、全批完成判断、完成事件、批次 seal/close 决策或后台唤醒。

后续阶段须在现有模块内增量演进，不新建同路径模块：

| 兼容面 | P0-2 现状 | 后续增量边界 |
|---|---|---|
| API 白名单 | `batch-api.js` 仅接受上述五个 action，精确校验每个 action 的字段 | 经独立契约评审后以新增 action/可选字段扩展白名单；旧动作的必填字段、语义、错误和响应不可改变。不得把 `batch-get`/`reconcile` 当业务接单或完成确认 |
| SQLite schema | `BATCH_SCHEMA_VERSION=1`；`batches`、`targets`、`operations`、`attempts`、`dispatch_links`、`audit` | 提议 schema v2 以事务式、可重入迁移**新增**计划/目标任务关联、submission/review/report/close 引用及 outbox/inbox 所需表和索引。保留现有表、行、唯一键和状态值；迁移前备份，失败回滚，迁移后验证旧查询/对账，再切新写入 |
| 批次生命周期 | `batches.state` 当前 `open` 或 `closed`；初始 open，关批语义不承担任务审核聚合 | 继续以 `open/closed` 表示是否可作批次业务写入。seal/计划修订作为新增字段或版本化计划记录；等待、需关注、可报告等是新增聚合投影，不能重解释成既有 state 值。只有显式且授权的关批决定才把 open 改为 closed |
| 投递状态 | `attempts.status` 批次投递状态与宿主 Command 状态分开；保留已实现转换和 operationId | 不增加“已领取/已完成”含义到 accepted；接单、执行提交、审核结论在各自业务记录中保存并引用原派发，不改写 attempt 状态 |
| Tracker/Command | P0-2 保存派发引用；Command 与 tracker 各自为权威 | 新表保存稳定引用和版本，不跨库复制或覆盖 Command/Task 状态。旧批次缺少任务/提交/审核引用时保持未关联或未核验，不反向补造成功 |

建议的后续新增逻辑动作可采用现有批次可追踪契约中定义的 `batch-accept-target`、`task-submit`、`task-review`、`batch-report-target`、`batch-close`、`batch-waive-target`；确切字段先冻结再实现。P0-2 的 `batch-attach-dispatch` 仍只补历史派发引用，不派发、不接单。通知 outbox/inbox 是新增持久协议，不冒充现有 API 动作。schema v2 迁移须对已存在 v1 批次、并发打开、崩溃恢复、重复迁移及备份回滚做回归；发现无法安全解释的数据时只读保留并报告，不自动升级其业务结论。

以下是**拟议的增量业务接口形状**，不表示当前 service 已实现这些方法：

```typescript
interface BatchKey {
  workspaceId: string;
  missionId: string;
  batchId: string;
  planRevision: number;
}
interface BatchService {
  seal(input: BatchKey & {taskRefs: TaskRef[]; decisions: DecisionRef[];
    dispatchPlanRefs: string[]; commanderBindingRef: BindingRef;
    requestId: string; expectedRevision: number}): BatchSnapshot;
  ingest(event: AuthorityEvent): BatchSnapshot;
  inspect(key: BatchKey): BatchSnapshot;
}
interface BatchSnapshot {
  key: BatchKey;
  revision: number;
  /** Existing persisted lifecycle; P0-2 remains open/closed. */
  ledgerState: 'open' | 'closed';
  /** New aggregate projection, computed from versioned plan and evidence records. */
  coordinationStatus: 'unsealed' | 'awaiting_work' | 'attention'
    | 'ready_for_commander' | 'reported' | 'superseded';
  requiredCount: number;
  approvedCount: number;
  unresolvedCount: number;
  evidenceIndex: string;
}
interface BatchOutbox {
  enqueue(event: BatchEvent): NotificationIntent;
  dispatch(intentId: string): Promise<DeliveryReceipt>;
  reconcile(intentId: string): Promise<DeliveryReceipt>;
}
```

TaskRef 使用 `(missionId, taskId, submissionKey)`，不得仅用 taskId。绑定引用包含 bindingId/revision；通知不得在指挥换绑后悄悄改投新会话。新指挥接续需显式记录接管，再生成新投递意图。

`src/batch-store.js`、`src/batch-service.js`、`src/batch-api.js` 是已有 P0-2 模块；不得新建同路径副本。本设计建议只增量扩展既有 store/service/API：在 v1 SQLite 结构上事务迁移，添加版本化计划/任务关联、提交与审核引用、回报/关批记录和出站事件所需结构；在 API 精确白名单里追加经评审的新动作。保留原五动作、所有旧字段语义、操作重放、operationId 查证和 `open/closed` 状态兼容；上方 `coordinationStatus` 是新增聚合投影，和 persisted `ledgerState` 分开。`src/batch-runtime.js`（宿主事件订阅、受限唤醒/投递）仍是新增建议。当前代码没有 P0-3/P0-4 接单/接收回报、全批关批判定、完成事件和后台唤醒。复用既有 message/dispatch 的幂等和查证，不由批次层写 Command 或 Task 权威状态。

### 8.3 完成门槛

批次必须先 seal，冻结必要任务及计划修订，避免“当前 0 个任务所以已完成”。每个必要交付任务的当前 submissionKey 必须有由不同稳定主体作出的通过审核记录（review record）；评审者是交付责任角色，不是 requiredTaskId。必要决策已记录；必需产物存在且对应提交版本；无 unresolved 状态。只读“任务 completed”不够，必须核对其审核版本关联。专项评审报告如作为必需交付，适用上段有限终止例外；它不能代替原交付的审核，也不能由报告作者自批。

cancelled、failed、blocked、unknown 不是成功。明确取消必需任务需由授权决策建立新计划修订并重新 seal；不能靠删除失败项把原批次变绿。新增任务、范围变化、重新提交都令旧汇总失效；已发完成通知保留历史，追加 superseded/需复核事件，不能改写已发消息。

### 8.4 事件、投递与恢复

- 权威业务写入与事件出站在同一存储事务内提交；跨 JSON/SQLite 时先在原账本持久记录带事件 ID 的变更，再由可重放桥接器导入，不以“写完后在内存发事件”保证可靠性。
- 批次聚合按事件 ID 去重，采用 revision/CAS；输入乱序时重新读取权威状态，不由旧事件覆盖新提交。
- 每个完成通知使用唯一键 `(workspaceId, missionId, batchId, planRevision, completionRevision, recipientBindingRevision, eventKind)`，重复事件和重启不重复建立投递意图。
- 消息投递为持久出站 + 至少一次处理；接收端用 eventId 幂等登记。不能宣称跨宿主 exactly-once。accepted 只表示宿主接收，指挥处理并写回 acknowledged/reportId 才表示业务消费。
- 已知失败可按冻结重试预算重试同一意图；unknown 只按原 operationId 查证，不自动新建消息。确认未投递后才允许依既定恢复策略继续。
- 指挥忙碌时保留队列，宿主有明确安全排队能力才投递；不能打断或覆盖正在执行的另一目标。多事件按批次聚合，异常保持可见。
- 宿主启动后恢复 outbox、订阅提交/审核/决策事件；后台基础设施可做持久队列调度与丢失事件补偿，但不让指挥会话轮询，也不创建监控推理回合。
- 系统通知采用受限服务身份，仅能把既有授权批次事件送到冻结上级，不借用正文自称的指挥身份；必须保留来源、绑定代际和关联业务事件。
- 前端分别显示“已派发 / 批次业务进度 / 指挥会话忙闲 / 通知投递状态”，不能用一枚完成标识混合四者。

## 9. 实施阶段与并行边界

| 阶段 | 责任角色 | 产物/文件 | 依赖与并行 |
|---|---|---|---|
| A 规则裁定 | 架构师 + 独立评审 + 项目决策人 | 本设计、规则决策记录 | 先冻结职责与自动接续授权 |
| B 身份文案 | 文档/提示词成员 | `identity-prompts.js`、`protocols/agent-rules.md`、CLI `cmd_prompt`、`teams.yaml`；对应 templates 同步 | 可与 C 并行，但不能提前宣称自动汇报可用 |
| C 批次状态底座 | 存储/后端成员 | 增量扩展现有 `batch-store.js`、`batch-service.js`、`batch-api.js` 与 schema；增加 P0-3 接单关联及 P0-4 提交/审核/回报引用、关批规则、outbox 与兼容测试 | 保留 P0-2 五动作和其现有读写语义；文件所有权与 D 分开 |
| D 宿主事件/投递 | 运行时成员 | 新增 batch-runtime、服务通知身份和 outbox 消费；接入宿主事件与既有 session-delivery/message | 契约冻结后可先做适配层，端到端集成依赖 C；P0-2 目前没有接单、完成事件、关批或后台唤醒 |
| E 展示与使用文档 | 前端成员、文档成员 | 批次与回执展示、能力标记、说明 | 共享前端文件修改串行；文档与实现可并行 |
| F 验证 | QA 与独立 Reviewer | 故障注入、权限/版本/去重证据，真实宿主验收报告 | 提交后验证；Reviewer 不改代码 |
| G 决策与交付 | 项目指挥/总指挥 | 简短结论、能力开关与保留限制 | 独立通过后裁定，不由执行者自批 |

本轮只交付 A 的设计建议。B 属于身份与协议改动，C–F 属于真实后台能力建设，必须有独立任务和验收；不能把本设计写成已经启用的运行说明。当前 P0-2 的批次对象仅有 `open/closed`，target 绑定快照、operation、dispatch attempt（批次态 `reserved/dispatched/accepted/rejected/unknown`）、历史 dispatch link 和审计；它没有任务 association、submission/review/report、seal、完成聚合、关批决策或 outbox。新增目标状态如 `sealed/running/attention/ready_for_commander/reported` 均为提案，不能冒充当前 API 状态；建议先保持既有 `open/closed` 兼容，对聚合阶段另设字段/子表，只有 P0-4 显式关批才更新既有 `closed`，经版本迁移后再考虑扩展主状态枚举。

## 10. 可验收标准

- [ ] 三类指挥提示词均明确禁止代做专业子任务，缺角色时不会转为自己执行。
- [ ] 每份非平凡编排单可定位执行角色、独立评审角色、决策责任人；同修订提交者无法自审批准。
- [ ] 派工单有明确并行许可、文件范围、容量与实际深度；一层宿主下不会尝试创建孙会话。
- [ ] 同角色可配置多个成员，忙碌会话不被虚构为空闲并行资源。
- [ ] 指挥下发结束后无等待/轮询工具占用；宿主有真实 idle 证据；仍能接受下一条独立目标。
- [ ] 依赖推进由冻结派工合同与后台事件完成；需要新决策时才唤醒指挥。
- [ ] 同一批次最后两项并发通过评审，只建立一次完成意图；重复/乱序事件无重复业务消费。
- [ ] unknown、失败、取消、空批次、旧提交评审均不能触发成功完成。
- [ ] 指挥换绑、服务重启、投递 accepted 后崩溃、回执 unknown 都保留可查状态，不盲目重发。
- [ ] 项目内多批次并行不会互相误结算；跨 mission 同 taskId 不串账。
- [ ] 常规过程无逐任务上级刷屏；汇报默认 6 行/600 字以内，完整证据可定位。
- [ ] 新提交能使旧报告过期并触发复核通知；历史报告不被覆盖。
- [ ] 用户保留的验收/授权仍独立存在，技术审核和指挥报告不冒充用户最终验收。
- [ ] 自动批次能力未接线或宿主关闭时，产品显示不可用/待恢复，不承诺后台仍在运行。

## 11. 给后续实现者的输入

优先读取 `plugin/dsh-agent-team/src/identity-prompts.js`、`src/session-root-service.js`、`src/root-authority.js`、`src/task-dispatch-service.js`、`src/command-message-service.js`、`src/command-message-store.js`、`src/loop-store.js`、`src/relation-store.js`，以及 `agent_team.py` 的 `cmd_prompt`、`protocols/agent-rules.md`、`protocols/task-status.md`、`teams/teams.yaml`。

提示词测试应验证“职责边界、派发与业务完成的差异、并行降级和精简汇报”这些行为契约；底座测试应覆盖并发、重放、修订、权限和故障恢复。无需为纯措辞的每个句子建立快照断言。

现有工作树含其它前端修改，后续成员必须基于当前状态限定文件所有权，不覆盖或回滚无关变更。模板中的 tracker 和 prompt 副本须同步检查，防止新工作区启用后重新产生旧规则。

