# 独立审核：PLAN-001 后端实施契约

**结论：REJECT（修订依赖门禁与数据权威边界后重新提交）**

审核对象：`projects/role-flow-implementation/artifacts/PLAN-001/backend-contract.md`。本次审查的是实施契约，不是源码实现。

## 阻断项

### 1. 实施任务允许绕开既有 BT-P0-3 / BT-P0-4 链

合同第 1 节正确写明 P0-3 依赖 P0-2、P0-4 依赖 P0-3，且聚合唤醒应在 P0-4 后另行登记；批次账本也确实保留该序列。但 `projects/role-flow-implementation/tasks.json` 中 `BACKEND-001` 和 `RUNTIME-001` 都只依赖 `PLAN-001`。因此 PLAN-001 一经审核，后端聚合/运行时实施就能启动，即使现有 BT-P0-3 和 BT-P0-4 仍 pending。`BACKEND-001` 的聚合存储范围还包括 P0-3/P0-4 的 association、submission、review、report 记录，实际会提前实现既有阶段能力。

需要增加能被调度器实际执行的门禁：保留 P0-2→P0-3→P0-4 原任务链，并在 BT-P0-4 审核通过/Released 后才开放 P0-5 聚合唤醒与运行时接线。若项目任务板不能表示跨项目依赖，应把 P0-3、P0-4 与 P0-5 明确拆分并要求前置任务的可验证完成证据；仅在设计正文写顺序不够。

### 2. 批次库权威边界与拟议 schema 内容矛盾

第 2 节称工作区 tracker 是任务、执行状态、提交和审核状态的唯一权威，批次库只保存稳定 `taskRef`、`submissionId` / `reviewId` 等引用及验证结果；但第 4 节拟议的 `submissions` 表又存提交摘要、执行主体、manifest/hash、状态，`reviews` 表存审核主体、decision、feedback 等业务字段。这会在批次库形成第二份提交/审核记录，且未定义其与 tracker 状态冲突时的唯一裁决规则。该矛盾同时模糊 P0-5 与既有 P0-3/P0-4 的数据范围。

应选择并写清一种模型：P0-3/P0-4 的 tracker 记录为唯一权威，批次库仅保存版本化不可变引用和必要校验投影；或明确哪些记录由批次库拥有、tracker 仅有引用，并提供原子提交/恢复及冲突处理协议。不能同时声称两处都是权威。

## 需同步修正的事实

合同第 1 节和第 9 节称 BT-P0-2“当前为 review”，但当前 `projects/batch-traceability/tasks.json` 显示 BT-P0-2 已 `completed` 且 `review.approved=true`；BT-P0-3、BT-P0-4 仍 `pending`，依赖分别为 BT-P0-2、BT-P0-3。P0-2 review gate 已通过，合同应改为当前状态，避免要求再次完成或手动改状态。

## 已核验且表述准确的部分

- P0-2 五个现有 action、v1 schema 基线及旧动作不可重解释的边界准确。
- P0-3 的 `batch-accept-target`、P0-4 的提交/独审/目标回报与原契约角色和阶段相符；不得新项目复制同一能力的原则明确。
- P0-5 功能目标基本可辨：批次冻结、聚合投影、持久 outbox/inbox、事件通知及逐级确认；`batch-seal` 与受限 `batch-event-ack` 明确标成新增且要求接口评审。应保持 P0-5 不代替 P0-3/P0-4。
- tracker 目前先写 `tasks.json` 再追加无稳定 ID 的 JSONL 事件这一可靠性缺口被正确识别；合同提出权威事务记录、可重放事件、启动 reconciliation 和事件 ID 去重。
- 身份从受信 caller/binding 解析、拒绝请求体自称角色、稳定主体阻止换 session 绕过自审，均明确。
- outbox 先持久入队、通知 accepted 不代表业务确认、unknown 只查原 request/event ID、不盲目重发；绑定变更需显式接任。
- 指挥会话不轮询；host queue accepted、turn ended、实际 idle 与业务完成被分开，缺少 host 状态证据时保留 unknown。插件关闭时事件留存、启动恢复，不声称离线推理仍运行。

修订以上两个阻断项并同步 P0-2 状态后，可重新审核。本结论不评价任何未实现功能的运行结果。