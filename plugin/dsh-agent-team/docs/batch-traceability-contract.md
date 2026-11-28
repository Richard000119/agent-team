# 批次可追踪性契约（P0-1 冻结稿）

状态：**待评审**（2026-11-28）。评审通过后本文件即冻结；之后 P0-2/P0-3/P0-4 只允许**新增可选字段**，不得改名或改变既有字段语义。

对应排期：`WORKBENCH-DEVELOPMENT-PLAN.md` 第 1–2 天「P0 契约与文件规范」。阶段验收条件：*形成可评审的数据流、状态表和目录约定；旧派发仍能查询，未能关联的记录明确显示待关联。*

---

## 0. 范围与非目标

**范围**：把「一次跨项目下发」从非结构化的一串命令，变成可枚举、可关联、可汇总的批次；冻结批次/目标/派发/任务/交付/审核/回报七个实体的字段、唯一键、写入方与状态来源；冻结产物与证据的目录约定。

**非目标**（本阶段不做）：
- 不实现批次 UI、不做批量下发接口（P0-2）。
- 不实现接单动作、不新建任务（P0-3）。
- 不改 tracker 的 `tasks.json` 结构，不迁移旧数据。
- 不引入第二个账本：项目执行状态仍以工作区账本为唯一权威，批次侧只保存引用与快照。

---

## 1. 实体、存放位置与唯一键

| 实体 | 唯一键 | 权威存放位置 | 写入方（唯一） |
| --- | --- | --- | --- |
| **Batch 批次** | `batchId`（uuid v4） | 控制根 `.agent-team-manager/batches/<batchId>/batch.json` | 派发方（owner 或总指挥会话），经由批次接口 |
| **Target 批次目标** | `batchId` + `targetId`（`targetId = workspaceId`） | 同上目录 `targets.json` | 派发方；状态字段由投递与关联动作更新 |
| **Dispatch 派发** | `workspaceId` + `operationId` | 各工作区 `.agent-team-manager/management.json` → `commands[]`（**已有**） | `task-dispatch-service`（写），`manager-store`（持久） |
| **Association 接单关联** | `batchId` + `targetId` + `taskId` | 批次目录 `associations.json` | 接单方：该工作区的项目指挥（P0-3 实现） |
| **Task 任务** | `projects/<slug>/tasks.json` → `tasks[].id` | 工作区账本（**已有**） | tracker CLI（`add-task` / `start-task` / `complete-task` / `review-task`） |
| **Submission 交付** | `taskId` + `submittedAt` | `tasks[].artifacts` + `tasks[].summary` + `tasks[].status='review'`（**已有**） | tracker `complete-task` |
| **Review 审核** | `taskId` + `review.at` | `tasks[].review` / `tasks[].review_history`（**已有**） | tracker `review-task` |
| **Report 回报/结项** | `projectSlug`（项目一份） / `batchId`（批次一份） | `projects/<slug>/reports/final.md`；批次 `.agent-team-manager/batches/<batchId>/summary.md` | 项目指挥（项目结项）；派发方（批次汇总） |

**为什么批次放控制根而不是某个工作区**：批次天然跨工作区；放进任一工作区账本都会让「谁拥有这条批次」依赖签发时的当前工作区，而签发工作区可以中途切换。控制根 `.agent-team-manager/` 已是全局簿记（`workspaces.json` / `org.json` / `outcomes.json` 都在这里），语义一致。

**为什么交付与审核不双写**：`tasks.json` 已经是唯一权威。批次侧只保存**引用快照**（`taskId` + `artifacts` 路径数组 + `summaryHash`），用于汇总与「未回报原因」定位，不复制正文。

---

## 2. 数据流（一次跨项目下发）

```
派发方               控制根                       目标工作区                        接单方
  │                    │                              │                              │
  ├─(1) 建批次 ───────▶ batch.json + targets.json     │                              │
  │                    │                              │                              │
  ├─(2) 逐目标派发 ────┼─────────────────────────────▶ commands[]（已有 task-dispatch）│
  │                    │                              │                              │
  │                    │             (3) 投递对话 ────▶ 指挥站/工作区会话              │
  │                    │                              │                              │
  │                    │        (4) 接单：新建或关联任务 ──────────────────────────▶ associations.json
  │                    │                              │  tasks.json（新任务或关联已有）│
  │                    │        (5) 交付：complete-task ──▶ artifacts + summary        │
  │                    │        (6) 独审：review-task ─────▶ review / review_history    │
  │                    │        (7) 结项：final.md ───────▶ projects/<slug>/reports/    │
  │◀─(8) 汇总 ───────── summary.md（引用各 final.md 与 sha256）                       │
```

每一步的**唯一写入方**见 §1 表格。任何一步失败都不回滚前序步骤：批次与派发是「已发生的事实」，失败只体现在该目标的状态与原因上。

---

## 3. 字段契约

### 3.1 Batch（`batches/<batchId>/batch.json`）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `schemaVersion` | int | 是 | 本稿为 `1` |
| `batchId` | uuid | 是 | 唯一键 |
| `goal` | string | 是 | 一句话目的，供汇总标题使用 |
| `createdAt` | ISO8601 | 是 | |
| `createdBy` | `{kind:'owner'}` \| `{kind:'session',sessionId}` | 是 | 与 Command.actor 同构 |
| `sourceWorkspaceId` | string | 是 | 签发时所在工作区（术语：指挥站或工作区） |
| `status` | `open` \| `closed` | 是 | 仅由「所有目标终态」推导后显式关闭 |
| `closedAt` | ISO8601 | 否 | |

### 3.2 Target（`targets.json`，数组一行一目标）

| 字段 | 类型 | 必填 | 说明 |
| --- | --- | --- | --- |
| `batchId` | uuid | 是 | |
| `targetId` | string | 是 | **本稿取 `workspaceId`**：同一批次对同一工作区最多一个目标；需要多目标请开新批次 |
| `workspaceId` | string | 是 | 目标工作区 |
| `slot` | `project-commander` | 是 | 本期只对项目指挥下发；总指挥作为 `sourceWorkspaceId` 的属主不进入目标表 |
| `bindingId` / `expectedRevision` | string / int | 是 | 派发瞬间的绑定快照，投递前服务端复核，变化即 `BINDING_STALE` |
| `operationId` | uuid | 是 | 对应 `commands[].operationId` |
| `status` | `pending` \| `delivered` \| `linked` \| `submitted` \| `reviewed` \| `reported` \| `skipped` \| `failed` | 是 | 见 §4 |
| `skipReason` | string | 否 | `status=skipped` 时必填：`NOT_INITIALIZED` / `ROLE_NOT_BOUND` / `MODEL_REQUIRED` / `BINDING_STALE` / `USER_SKIPPED` |
| `dispatchStatus` | `reserved` \| `created` \| `submitted` \| `accepted` \| `failed` \| `rejected` \| `unknown` | 是 | 从 `commands[].delivery.status` 派生（只读）。`reserved` 由 manager 预留、`created` 起来自 `DELIVERY_STATUS`，二者都不能被 UI 说成「已送达」 |
| `linkedTaskId` | string | 否 | 接单后写入，来自 Association |
| `lastError` | `{code,message,at}` | 否 | 失败原因原文，供汇总展示 |

### 3.3 Dispatch（扩展 `commands[]`，只**新增可选字段**）

现有字段（**已冻结，不改名**）：`id`、`workspaceId`、`operationId`、`requestId`、`target`、`deliveryTarget`、`text`、`textHash`、`fingerprint`、`taskIdentity`、`actor`、`delivery`、`status`、`createdAt`、`updatedAt`。

新增可选字段：

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `batchId` | uuid | 缺省 = 历史派发，见 §6 |
| `targetId` | string | 缺省同上 |
| `proposedTaskRef` | object | 派发方**建议**的任务（现有 `taskIdentity` 即此语义；保留旧名，新代码读 `taskIdentity` 亦可） |

`taskIdentity` 既有形状：`{workspaceId, projectId, missionId, missionGeneration, taskEntityId, taskGeneration, legacySlug, taskId, unknownReason?}`。未关联任务时 `missionId/taskEntityId` 为 `null` 且 `unknownReason='IDENTITY_UNKNOWN'`，**不得**用假值填充。

### 3.4 Association（`associations.json`）

| 字段 | 类型 | 说明 |
| --- | --- | --- |
| `batchId` / `targetId` / `taskId` | string | 复合唯一键 |
| `workspaceId` / `projectSlug` | string | 定位项目 |
| `mode` | `existing` \| `created` \| `delegated` | 关联已有任务 / 新建任务 / 转派他人执行 |
| `taskRef` | object | 与 `taskIdentity` 同构，接单方确认后的**权威**关联 |
| `confirmedBy` | `{kind,sessionId}` | 接单方会话 |
| `confirmedAt` | ISO8601 | |
| `idempotencyKey` | string | `batchId+targetId+taskId`，重复接单只落一次 |

**派发方的建议 vs 接单方的确认**：二者可不同。契约只承认 `Association.taskRef` 为权威关联；`commands[].taskIdentity` 仅为建议，展示时标注「建议」字样。

### 3.5 Submission / Review（复用 `tasks.json`，不新增字段）

- 交付：`status='review'`、`artifacts[]`（项目内相对路径，必须存在）、`summary`。
- 审核：`review={approved,reviewer,at,feedback}`、`review_history[]`。
- **独审约束**：`review.reviewer` 非空且 `reviewer !== assignee`；`assignee` 为空时视为「无执行人」，不允许审核通过（P0-4 在 tracker 侧强制，本阶段只冻结规则）。

### 3.6 Report

| 载体 | 位置 | 内容要求 |
| --- | --- | --- |
| 项目结项 | `projects/<slug>/reports/final.md` | 【结论】【证据路径】【阻塞项】【下一步建议】四段；首行写明 `taskId` 列表 |
| 批次汇总 | `batches/<batchId>/summary.md` | 逐目标一节：状态、`linkedTaskId`、`final.md` 路径 + `sha256`、未结项原因 |

**回报不以会话文本为权威**：总指挥收到的 `REPORT:` 消息只作为促发信号；数据权威是上述两份文件。

---

## 4. 状态来源（唯一写入方）

| 展示状态 | 唯一来源 | 派生规则 |
| --- | --- | --- |
| 未下发 / 已下发 | `targets[].dispatchStatus` | 由 `commands[].delivery.status` 同步；`reserved/submitted` → `delivered` |
| 已接单 | `targets[].status='linked'` | 存在该目标的 Association |
| 已交付 | `status='submitted'` | `tasks[].status='review'` 且有 `artifacts` |
| 已审核 | `status='reviewed'` | `tasks[].review.approved===true` |
| 已回报 | `status='reported'` | `reports/final.md` 存在且批次汇总已记录其 sha256 |
| 跳过 / 失败 | `status='skipped' / 'failed'` | `skipReason` / `lastError` 必填 |

UI 不得把「会话说完成了」当成任何一档；`delivered` 只表示宿主接受了提示，不等于接单。

---

## 5. 目录与文件约定

```
<workspaceRoot>/
  .agent-team-manager/                     # 控制根：全局簿记
    batches/<batchId>/{batch.json,targets.json,associations.json,summary.md}
    workspaces.json / org.json / management.json / outcomes.json
  projects/<slug>/
    project.json  tasks.json  decisions.json  goal.md  events.jsonl
    artifacts/<task-id>/<file>             # 交付产物（新写入必须按此布局）
    evidence/<task-id>/<file>              # 验证证据（P0-4 起强制）
    review/<task-id>.md                    # 审核意见（P0-4 起强制）
    reports/final.md                       # 项目结项
```

**强制时点**：`artifacts/<task-id>/` 自 P0-4 起在建任务时创建并校验；`evidence/`、`review/` 自 P0-4 起在 `complete-task` / `review-task` 时创建。**本阶段只冻结约定，不改 tracker**；旧任务允许继续使用任意项目内相对路径，保持可读、不迁移（见 §6）。

---

## 6. 历史兼容

1. **无 `batchId` 的派发**：一律视为「历史派发」，在批次视图中归入 `待关联` 分区；**不允许自动推断**批次，只能由 owner 显式补关联（动作 `batch-attach-dispatch`，P0-2 提供）。
2. **旧记录可查询**：保留现有 `task-dispatch-status` / `task-dispatch-reconcile` 原请求查证能力，语义不变；批次只是新增视图，不替代原请求查证。
3. **旧产物路径**：不迁移、不改写；新约定只约束新写入。
4. **schema 版本**：`batch.json.schemaVersion` 缺失或高于已知值 → 批次视图只读并显式提示，不猜测字段。
5. **待关联的展示**：`待关联` 必须是显式状态，不能显示为「未下发」或「进行中」。

---

## 7. 幂等与并发

| 场景 | 规则 |
| --- | --- |
| 重复建批次 | `batchId` 由客户端生成；同 `batchId` 重放返回原批次，payload 指纹不同 → `REQUEST_ID_CONFLICT` |
| 重复派发 | 沿用现有 `workspaceId+operationId` 幂等 + `fingerprint` 冲突检测 |
| 重复接单 | `Association.idempotencyKey` 唯一；第二次请求返回首次结果，不新建 |
| 并发接单 | 以 `targets[].status` 的 CAS（`expectedStatus`）保护；失败返回 `TARGET_STALE` |
| 重开后恢复 | 批次状态全部在磁盘，重启后由文件重建；不以内存为准 |

---

## 8. 验收判据

**P0-1 评审项**（本阶段）：
1. §1 七个实体的唯一键与写入方无歧义，且与附录 A 的实现锚点逐项对得上。
2. §3 字段名与现有 `commands[]`、`tasks.json`、`taskIdentity` 完全一致（只允许新增可选字段）。
3. §5 目录约定明确「新写入强制、旧文件只读兼容」。
4. §6 待关联规则明确「不推断、可显式补关联」。
5. §8 后续各阶段的测试点可由本契约直接推出（P0-2：部分失败/投递未知后重开仍按原请求核对且不重投；P0-3：重复点击/刷新/并发只关联一次、切区不误绑；P0-4：自行执行/转派/退回重提三条路径、独审拒绝自审、总指挥可定位未回报原因）。

**评审通过后**：字段冻结；实现阶段若必须变更，需在本文件追加「修订记录」并说明兼容影响。

---

## 附录 A：实现锚点（现状 vs 需扩展）

| 契约项 | 现状 | 锚点 |
| --- | --- | --- |
| Command 账本 | 已有：reserve / finishDelivery / findCommand | `src/manager-store.js:131-134`，`.agent-team-manager/management.json` → `commands[]` |
| 派发校验与幂等 | 已有：`taskRef` 白名单、`fingerprint`、`REQUEST_ID_CONFLICT` | `src/task-dispatch-service.js:21-43,82-95` |
| 任务身份 | 已有：`{missionId,generation,taskEntityId,taskGeneration,rawTaskId}` | `src/project-identity.js:463-495`，`src/task-dispatch-service.js:89-91` |
| 投递状态 | 已有：`created/accepted/failed/rejected/unknown` | `src/session-delivery.js:34-40` |
| 结局观测 | 已有：claim / turn / settled | `src/command-outcome.js:596-651` |
| 任务账本 | 已有：task 记录与产物校验 | `agent_team.py:310-314`（`_task_record`）、`:397`（`complete-task` 必须有产物）、`:414`（`review-task`） |
| 项目目录 | 已有：`reports/`、`artifacts/` | `agent_team.py:300` |
| **Batch / Target / Association / summary** | **缺失**（本期新增） | 控制根 `batches/<batchId>/` |
| `evidence/`、`review/` 目录 | 缺失（P0-4 强制） | 项目目录下 |

## 附录 B：最小样例

```jsonc
// .agent-team-manager/batches/<batchId>/batch.json
{
  "schemaVersion": 1,
  "batchId": "6f1c…",
  "goal": "三个项目各出一份可核对的交付并汇总",
  "createdAt": "2026-11-28T06:20:00.000Z",
  "createdBy": { "kind": "owner" },
  "sourceWorkspaceId": "0020014b-…",   // 指挥站
  "status": "open"
}
```

```jsonc
// targets.json（一行一目标）
[{
  "batchId": "6f1c…",
  "targetId": "24730db3-…",
  "workspaceId": "24730db3-…",
  "slot": "project-commander",
  "bindingId": "157e8f35-…",
  "expectedRevision": 3,
  "operationId": "9a02…",
  "status": "linked",
  "dispatchStatus": "accepted",
  "linkedTaskId": "WKS-001"
}]
```

```jsonc
// associations.json
[{
  "batchId": "6f1c…", "targetId": "24730db3-…", "taskId": "WKS-001",
  "workspaceId": "24730db3-…", "projectSlug": "workbench-v10",
  "mode": "existing",
  "taskRef": { "workspaceId": "24730db3-…", "missionId": "…", "missionGeneration": 1, "taskEntityId": "…", "taskGeneration": 1, "taskId": "WKS-001" },
  "confirmedBy": { "kind": "session", "sessionId": "session-5bf6…" },
  "confirmedAt": "2026-11-28T07:05:00.000Z",
  "idempotencyKey": "6f1c…:24730db3-…:WKS-001"
}]
```
