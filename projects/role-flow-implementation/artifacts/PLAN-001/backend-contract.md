# Backend contract: 批次交接与后台汇报

**task_id**: PLAN-001  
**状态**: 实施契约；需在开工前由项目指挥确认阶段依赖与文件所有权。  
**依据**: `projects/role-flow-design/artifacts/ROLE-001/design.md`、复审通过的 `plugin/dsh-agent-team/docs/batch-traceability-contract.md`、当前源码与批次任务账本。  
**本文件不是运行时完成声明**。

## 1. 现状、复用与任务链裁定

已有 `batch-store.js` / `batch-service.js` / `batch-api.js` 和 `index.js` 的五个 P0-2 actions：`batch-create`、`batch-dispatch-target`、`batch-get`、`batch-reconcile`、`batch-attach-dispatch`。SQLite `BATCH_SCHEMA_VERSION=1` 的权威表是 `batches`、`targets`、`operations`、`attempts`、`dispatch_links`、`audit`。不能新建平行的 batch service，也不能把任何旧动作重解释成接单、任务完成或审核通过。

`projects/batch-traceability/tasks.json` 中 P0-2（`BT-P0-2`）当前为 `review`，其验收明文将接单/回报/关批排除在本阶段之外；它尚不是完成状态。P0-3（`BT-P0-3`）为 `pending` 且依赖 P0-2，定义 `batch-accept-target`；P0-4（`BT-P0-4`）为 `pending` 且依赖 P0-3，定义提交、审核与目标回报。P0-1 契约已经冻结，§4 已包含后续动作及权限规则。

**任务路径决定**：保留 P0-2 独立审核和原有验收；先完成其 review gate，然后沿用既有 P0-3 → P0-4 依赖实施，不在新项目复制同一接单/审核功能。身份提示词可与 P0-2 review 并行，因为它不依赖批次 schema；不得因为本次授权就把 BT-P0-2 状态手改为 completed。完成 P0-4 后需单独登记/验收聚合唤醒增量（推荐 `BT-P0-5` 或等效任务），而不是悄悄扩写 P0-2 范围。若项目决策者选择在现有 P0-3/P0-4 加入验收项，应更新相应验收并重新评审；不能两种任务记录同时声称同一实现。

现有批次可追踪契约是接口基线。下文只指出它与本次自动协作的集成边界；除经独立裁定的缺口外，不另造新的 P0-3/P0-4 请求形状。

## 2. 权威数据和主体

- Batch store 保存控制面计划、目标、操作幂等键、任务关联、不可变提交/审核/回报引用、关批决定、审计、通知 outbox 和消费回执。
- 对应注册工作区的 tracker 是 task、执行状态、任务提交和审核状态的唯一权威。批次 store 只保存稳定 `taskRef` 与不可变 `submissionId` / `reviewId` 引用及验证结果；不跨库覆盖 `tasks.json`。
- 原 Command/dispatch store 继续作为宿主投递状态权威。attempt 的 `accepted` 只代表原投递协议意义上的宿主接受，不能升级为已领取或已完成。
- 稳定执行/审核主体从受信宿主 caller、当前绑定和 tracker 的可验证身份解析；请求正文中的 `actor`、`senderSessionId`、`reviewerName` 不能授权。无法证明稳定主体时留在 `unverified`，不可推进独审/关批。
- `taskRef` 必须沿用冻结契约字段：workspace ID/key、mission ID/generation、task entity ID/generation、task ID 等。显示用 slug 不能代替稳定实体 ID。
- 提交是独立版本。结论必须绑定当前 `submissionId` 和清单 hash；新提交自动使旧 review/report 不再是当前成功证据。执行主体与审核主体按稳定主体 ID 比较，换会话不能规避自审限制。

## 3. Action、字段与权限矩阵

新公开 action 继续由 `batch-api.js` exact allowlist 校验；身份只从 API 的可信 `call.caller` / binding resolver 取。所有变更 action 都需要 `requestId`、预期 revision（适用时）、对象归属检查、规范化指纹、审计及重放行为。拒绝未知字段和请求体身份字段。

| action | 逻辑输入 | 可执行主体与约束 | authoritative result |
|---|---|---|---|
| `batch-seal`（新增小动作；freeze） | `requestId,batchId,expectedRevision,planRevision,requiredTaskRefs[],decisionRefs[],dispatchPlanRefs[],commanderBindingRef` | 当前总指挥/owner；非空、全引用已解析，固定当前项目指挥绑定快照；seal 后计划不可原位修改 | 不可变 plan revision 与 `sealedAt` |
| `batch-accept-target`（已冻结的 P0-3） | `requestId,batchId,targetId,expectedRevision,associationMode`，且恰有 `taskRef`（existing）或 `createTask`（create）之一 | 目标当前项目指挥；该 target 有原派发且 accepted，或契约认可的可验证唯一领取证据；目标工作区/mission/代数全匹配 | 唯一 `(batchId,targetId)` association 与可恢复创建意图 |
| `task-submit`（已冻结的 P0-4） | `requestId,taskRef,summary,artifacts[]`；每个 artifact 是工作区相对路径，快照清单含相对路径/大小/hash | 当前已授权执行者；重新解析任务和执行主体；冻结文件必须从已验证句柄取字节 | 不可变 `submissionId`、主体 provenance、manifest/hash |
| `task-review`（已冻结的 P0-4） | `requestId,taskRef,submissionId,decision,feedback` | 当前授权 reviewer；核对当前 submission/hash；拒绝同稳定主体自审 | `reviewId` 与 `approved/changes_requested`；只影响所指提交版本 |
| `batch-report-target`（已冻结的 P0-4） | `requestId,batchId,targetId,expectedRevision,taskRef,submissionId,reviewId,reportRef,reportHash,openItems[]` | 当前目标项目指挥；核实上述引用属于同一目标且 submission/review 是当前版本、已通过 | 不可变 report revision；它表示项目正式回报，不表示整个多目标 batch 已关批 |
| `batch-waive-target`（既有契约） | `requestId,batchId,targetId,expectedRevision,reason,waiverScope` | owner/当前总指挥；明确理由、未解决投递仍保留 unknown 事实 | 审计化 waiver；不得伪造完成回报 |
| `batch-close`（既有契约） | `requestId,batchId,expectedRevision,selectedReports[]`，每目标一份当前 report ID 或已批准 waiver ID | owner/当前总指挥；全批权限；未决外部副作用必须安全结算/冻结 | 原 `batches.state` 从 `open` 到 `closed` 的决策，不由运行成功/评审事件隐式关闭 |
| `batch-event-ack`（新增内部/受限动作） | `eventId,requestId,ackKind,reportId?` | 只允许匹配冻结收件 binding 当前有效的项目指挥/总指挥本人提交确认；通知服务不能代为 ack | 业务消费确认/实际报告引用；不能把宿主 prompt accepted 当 ack |

Action 校验仅可接受正式冻结的字段；`batch-seal` 与 `batch-event-ack` 的公开性、命名、精确字段在编码前需作为 P0-5 接口评审内容，不可悄悄添加到现有五动作。已有契约的 P0-3/P0-4 动作以 `batch-traceability-contract.md` 为准；表中只是约束速查。

响应可为 `batch-get` 增加可选只读聚合投影，例如 `{coordination:{planRevision,status,requiredCount,approvedCount,unresolvedCount,evidenceIndex}}`。不改变旧响应字段语义；未知旧目标显示 unknown/unassociated，不自动补成功值。

## 4. Schema v1 → v2 的增量边界

迁移只在已有 `batch-store.js` 的打开边界进行。版本读取后拒绝未来版本写入；v1→v2 先备份再单一事务迁移，迁移可重入、原子、失败回滚。旧表/行/unique constraint/五个 action/operation 重放及 `open|closed` 语义必须原样保留。不能用 `CREATE TABLE IF NOT EXISTS` 后仍把 `meta.schemaVersion=1` 当成迁移完成；写入版本号必须发生在所有迁移成功之后。

新增表/列建议按冻结字段拆分：

| 数据集 | 主键/唯一性 | 最小内容 |
|---|---|---|
| `batch_plans` | `(batch_id,plan_revision)` 唯一 | sealed plan JSON/hash、required task refs、decisions、授权自动派工引用、commander bindingId/revision、主体、时间 |
| `associations` | `(batch_id,target_id)` 唯一 | 稳定 taskRef JSON、accept operation ID、existing/created、旧/现任指挥主体快照 |
| `submissions` | `submission_id` 唯一 | taskRef、稳定执行主体/来源、提交摘要、不可变 manifest/hash、状态和时间 |
| `reviews` | `review_id` 唯一 | submissionId、稳定 reviewer 主体、decision、feedback、主体核验凭据引用、时间 |
| `reports` | `(batch,target,submission,review,report_revision)` 唯一 | 正式报告引用/hash、剩余事项、项目指挥主体、当前版本引用 |
| `decisions` | `(batch_id,decision_id)` 唯一 | 计划决策、waiver/close 选择、理由、决策主体及时间 |
| `outbox` | `event_id` PK + 幂等 `dedupe_key` UNIQUE | eventKind、batch/target/revision、冻结 recipient binding、payload/hash、状态/operationId/次数/结果/时间 |
| `inbox_receipts` | `event_id` + `recipient_binding_revision` UNIQUE | 被授权角色对事件的 ack/reportRef、主体、时间 |
| `processed_source_events` | `source_workspace + source_event_id` UNIQUE | tracker 源事件 ID 与接收时间，供导入去重/回放 |

批次 owner 状态只保留 `open/closed`。计划是否 sealed、协调投影 `unsealed/awaiting_work/attention/ready_for_commander/reported/superseded` 放在独立字段/表，不塞进 attempts 状态，不重解释旧 `state`。通知状态至少 `pending/reserved/accepted/rejected/unknown/acknowledged/superseded`：accepted = 宿主收件，非人类已读；unknown 只能 reconcile 原 event/request ID；不得新建第二条消息覆盖 unknown。

迁移验收：v1 fixture 原样读取和对账、重复打开/迁移、并发首次打开、崩溃点注入、备份可恢复、future-version 拒绝写、各旧 action response compatibility、索引/约束和 version marker 核验；不能安全转换时保持只读并报明确错误。

## 5. 持久事件来源与批次聚合

目前 `agent_team.py` 的 `task.submitted` / `task.reviewed` 是先原子替换 `tasks.json`，再追加 `events.jsonl`；事件没有稳定 ID，也不与权威 JSON 原子提交。因此不能把现有 append 日志直接当 exactly-once 事务 outbox。

实现顺序：

1. 对 tracker 任务的 submit/review 增加稳定 `sourceEventId`、submission/review ID 和关联 taskRef。最好把 `pendingEvents` 与 task 当前状态放同一次 `atomic_json(tasks.json)`；append `events.jsonl` 仅作可读审计。若短期采用 JSONL 兼容路径，消费器必须去重，并可在启动和事件触发时重读 authority ledger 来补失事件；不得仅依赖单次内存 callback。
2. plugin runtime 为已注册工作区建立受限 watcher/ingestor（watcher 只唤醒 reconciliation，不据事件 payload 直接判成功）；启动扫描未处理 source event。它是 DSH 插件后台工作，不是 Commander 回合轮询/推理；插件关闭时 outbox 保留，下一次加载恢复。若宿主没有稳定可运行的 runtime hook，明确 capability unavailable，不能伪称 listener 已工作。
3. ingest 在 batch store 事务插入去重事件和更新对应 aggregate projection。乱序/重复事件按 sourceEventId 丢弃重入，并从 taskRef 读取 tracker 当前最新 submission/review 来算结论；旧 review 不能压过新 submission。
4. 用户预先冻结的 `dispatchPlanRefs` 允许依赖就绪时由确定性调度服务继续派发；未经冻结的任务不能由 watcher 自主生成。缺人、需要变更范围或决策引用时写 `attention` 并通知指挥。
5. 同一 `(workspace,mission,batch,planRevision,target,completionRevision,eventKind,recipientBindingRevision)` 唯一地产生一条 outbox intent。多项 review 并发通过由 store transaction/CAS 聚合，最后一个只提交一条 readiness event。

本次 P0-5/聚合扩展重点事件：`task.submitted`、`task.reviewed`、`decision.recorded`、`target.reported`、`batch.ready_for_commander`、`project.reported`、`batch.closed`。事件只带稳定引用/摘要/证据索引，不把其他工作区敏感产物放入超范围投递内容。

## 6. 指挥官唤醒、忙闲与逐级确认

`session-delivery.js` 仅提供 `sessionController.prompt({requestId,sessionId,mode:'queue',content})`。返回 accepted 说明宿主接纳请求，不等于交付执行、Commander空闲、消息已读或报告已写。`session-link-runtime` 明示 delivery execution tracking 未连接、默认状态 unknown。既有命令消息服务要求可信绑定来源，拒绝请求体自称 sender。不得伪造总指挥/项目指挥的 source binding 来复用人工 command-message。

建议新增 batch 专用 outbox delivery adapter：

- target 取 seal 时记录的 `bindingId + revision + sessionId + role/workspace`；发送前重新验绑定。若绑定变化则 `BINDING_STALE`，保留旧 intent，由新授权主体显式接任并重建 intent；不能静默改投。
- 发给项目指挥的内容为短 `BATCH_READY <eventId>` / `DECISION_REQUIRED <eventId>` 和账本索引。发给总指挥只在各必需 target 已有正式 project report/批准 waiver 后触发，并附摘要索引。每条通知均可按 requestId 查证。
- 使用冻结的唯一 eventId/requestId 调 `sessionController.prompt` queue；outbox 先 claim，再调用，再记录 admitted/unknown/rejected。超时发生在 host call 后是 unknown，不自动生成新 ID重发；只 reconcile 原 ID。并发 outbox worker 用事务 CAS claim，避免重复调用。
- 消息 body 明确标为受限系统事件，记录 `sourceKind='batch-outbox'` 与原工作区/任务/审核引用；它不是某个Commander的本人发言。只有被目标绑定认证的 Commander 调用 ack/report action 才会写业务确认。
- 项目指挥收到聚合完成事件后短回合核定项目级报告，再登记 `batch-report-target` / `project.reported`；tracker 此后按授权计划全部完结并且关批所需所有项目回报齐备，才产生总指挥 outbox。总指挥 ack/close 后留有 receipt。流程因缺少用户决策停止时，醒项目指挥请求决策；不能越级把推荐自动当成批准。
- 向同一 busy session 的 `mode:'queue'` 依宿主排队语义等待其当前回合结束；不要中断、覆盖、并发 prompt。不将 `prompt.accepted` 标成 idle。可读取可信 `session/event` 的 `turn/end` 或 host agent status 观察实际 idle，但没有状态证据就显示 unknown。
- Commander prompt 的行为是处理一个收到的 command/event 后完成报告或分派，然后结束回合，不执行 while/poll/sleep。下一个独立用户任务可接入；pending event 在后台持久排队。

## 7. 所有权、依赖与并行

| 所有权 | 文件/模块 | 约束 |
|---|---|---|
| 身份/CLI coder（当前身份实现已单独派发） | `src/identity-prompts.js`、`agent_team.py::cmd_prompt`、`protocols/agent-rules.md`、`protocols/task-status.md`、`templates/tracker/**` 与提示词测试 | 当前批次实现成员不能同时写 agent_team.py；模板与根文件语义保持一致 |
| 批次存储/service coder | `src/batch-store.js`、`src/batch-service.js`、store/service tests | 先P0-2 approve；按P0-3/P0-4依赖开发；一个owner负责唯一 schema migration |
| 批次API/聚合协调 owner | `src/batch-api.js`、`src/index.js` batch wiring、能力声明、关联 tests | 与 store/service contract 先行冻结；不得触碰同时有改动的 `src/client.js` |
| tracker event ingress/CLI coder | `agent_team.py` 任务状态保存/事件，Python tests，必要时模板副本 | 与身份 coder 的 `agent_team.py` 修改串行交接；必须在同一次认证的 tracker transition 产生可重放 ID |
| host outbox runtime coder | 新 `src/batch-runtime.js`、outbox store integration、session controller delivery seam、runtime tests | 先确认稳定 host lifecycle；不改 command-message source identity，不与 batch store schema owner 并行改同一 store |
| QA/reviewer | 独立测试报告和 host fixture | 不改实现；审核固定提交 hash 与 submissionKey |

可以并行：身份 prompts 和 batch P0-2 独立复核；纯接口契约评审与对根文件无写冲突的 P0-2 review。不能并行：任何同一批次 store/schema 迁移、agent_team.py 的两个改动、batch service + store 的不同实现者对同一 API 无先行契约时的修改。P0-3 与 P0-4 按原依赖串行。完成后 P0-5 outbox integration 依赖其权威记录模型。

## 8. 可直接运行的验收序列

### 单元/模块阶段

- 旧 five-actions tests 在 v1 fixture 与迁移后的 v2 fixture 上继续通过；新增 actions exact field allowlist 拒绝伪造主体、额外属性和错 workspace/task generation。
- 并发 `batch-accept-target` create/existing 竞争仅形成一个 association/任务；注入 tracker 已写入但关联提交未知，按原 request ID 恢复同一 task；未知绝不另建任务。
- task submit 文件清单以冻结 bytes/hash 为准；文件替换、path traversal、重解析点越界拒绝；submission 主体缺失保持 unverified。
- self-review（含同人换session）、旧submission review、新submission hash mismatch 均不得给当前交付通过；changes_requested→新submission→复审正确链接。
- request replay, event duplicate/out-of-order, 同一 target 多 reviewer 并发通过，仅一条 readiness intent；范围变化/重新提交令 projection superseded，旧报告保留但失效。
- outbox 宿主 accepted/timeout/exception/插件崩溃各自落对的状态；后两者按原 requestId reconcile，启动扫描未处理事件不重复通知；收件绑定 change 不向新会话静默重定向。

### 真实 host fixture / E2E

1. 建三个 target 的 P0-2 batch 与受控 project commander binding，冻结任务依赖及 reviewer/decision owner。P0-2 必须先独立 approve。
2. 原投递 command accepted；一个目标明确拒绝，一个 unknown。未解决状态能查，不能被当成已领取/成功，也不能 close。
3. target 对原 dispatch 接单；通过 worker stable identity 提交 artifact snapshot；独立 reviewer 审同一 submission。自审拒绝；改写产物后旧 review 失效。
4. 每一 target 的最后所需审核事件发生时，仅产生一条 project commander readiness intent。Commander 的上一个 turn 结束后，host queue 唤起新的短回合；无会话轮询工具调用。实际 `turn/end` 和 idle 有 host event 证据，受理前不能声称已空闲。
5. project commander 写目标正式报告；只有全部必需 targets 有 current reports/authorized waivers 后，唯一地通知 overall commander。总指挥以真实 binding ack/close；审计保留 eventId/recipient revision/report IDs。
6. 在各阶段杀进程/重载插件、重复和倒序发 source event、accepted后丢响应、unknown reconciliation、指挥换绑及无 `node:sqlite` 的 runtime 下恢复。未确认通知不重发新 requestId；未运行后台插件时事件留存，并在启动恢复。

核验区分 host admitted、turn ended/idle、业务报告完成。任何一个都不能替代另一个。最后在真实 DSH profile 验证事件处理在 plugin runtime；只跑单测不能声称用户要求的后台逐级汇报已可用。

## 9. 风险及决策点

1. **P0-2 当前仍 review**：先完成独立审核/裁决；不能让P0-3依赖被跳过。
2. **tracker task save 与 events.jsonl append 分离且事件无 event ID**：必须扩展为 atomic pending event/outbox 或等价可恢复权威日志；单用 fs.watch 存在漏事件风险。Watcher 必须兼顾启动 reconciliation。
3. **稳定主体来源未完全证实**：P0-4 前在真实 DSH 核验 session→stable principal；未核验不能审核过或关批。
4. **宿主 queue/忙闲准确语义**：prompt accepted 不是空闲，也不是任务完成。host test 如果没有 `turn/end`/agent status，就显示 unknown 并报告缺能力。
5. **系统事件送达身份**：不能通过请求体伪造 role，不能调用现有 command-message as fake commander。专用 sender 在服务端约束范围并记录 sourceKind。
6. **Schema/file ownership**：BT-P0-3/4 既有任务报告阶段分支/基线要求；必须按原要求传递合并基线和review，不在正在审核的 P0-2 工作树里直接污染其他开发者改动。

## 10. 给实现者的文件清单

- 先读：`plugin/dsh-agent-team/docs/batch-traceability-contract.md`、`projects/batch-traceability/tasks.json` 中 `BT-P0-2` 至 `BT-P0-4`、`src/batch-store.js`、`src/batch-service.js`、`src/batch-api.js`、`src/index.js` batch wiring、`src/session-delivery.js`、`src/session-link-runtime.js`、`src/observe.js`、`agent_team.py` 的 `event/save_tasks/cmd_complete/cmd_review`。
- 后端增量：已存在 `plugin/dsh-agent-team/src/batch-store.js`、`batch-service.js`、`batch-api.js`、`index.js`；相应现有 `test/batch-store.test.js` / `test/batch-service.test.js` / batch API tests；schema migration fixtures。
- 运行时适配：建议新增 `plugin/dsh-agent-team/src/batch-runtime.js` + 明确 lifecycle/host seam tests；tracker event authority 变更集中由单一 coder在 `agent_team.py` 负责，含 Python tests 和 `templates/tracker/agent_team.py` 同步。
- 身份 coder当前负责 `src/identity-prompts.js`、prompt/rules/CLI相关文件；本合同的其他成员不可同时修改这些文件。

