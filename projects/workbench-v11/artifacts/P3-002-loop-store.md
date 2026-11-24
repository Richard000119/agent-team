# P3-002 Attempt/Command/Submission/Review 关联存储与状态机实现说明

日期：2026-11-24；作者：eng-dev；任务：t3（`[实现] P3-002 Attempt/Command/Submission/Review 关联存储与状态机实现`）；契约：[P3-001-loop-contract.md](<projects/workbench-v11/artifacts/P3-001-loop-contract.md>)（`p3-contract-v2`）。

**本文是实现方的交付说明与自测证据，不是独立验收结论。** 自测不批准自己；`[测试]` / `[复审]` 由 qa-tester-m3 / qa-reviewer-m3 承担。

---

## 0. 证据等级与未验收声明（先读这一节）

| 观察对象 | 当前结论 | 依据类型 / 置信度 | 对验收的约束 |
|---|---|---|---|
| 本批全部 T3 场景 | **S 级：源码 + 接口替身** | 本作者实测，高（命令见 §6） | **全部未在真实宿主验收**。通道是注入的 double（`makeChannel`），没有任何真实模型调用、没有付费探针 |
| T2-07 | **未在真实宿主验收** | 承自阶段二 | 本批**不关闭**该标记；匿名 401 只能证明门禁存在，不能代替语义验收 |
| T2-12 | **未在真实宿主验收** | 承自阶段二 | 本批只做到「重建服务/连接后四表可复算相同」，**不是**重启宿主后的恢复验收 |
| 阶段三真实闭环 | **未完成** | 契约 §0 硬边界 | 本批**不得**宣布「阶段三真实闭环验收完成」；GUI 未接线（`index.js` 未改） |
| 运行宿主 | 仍为 0.5.6 | Captain 盘点 | 未安装、未重启、未构建、未改安装目录 |

契约 §6 的 12 条判据在本批全部为 **S 级证据**，每条都已实现并实测，但**没有一条是真实宿主验收**。

---

## 1. 交付物清单与写集

| 文件 | 性质 | sha256（本次交付） | 行数 |
|---|---|---|---|
| `plugin/dsh-agent-team/src/loop-store.js` | **新增** | `07194f6809762122b02f024d504c399d8e9e855c168dcb059a4f3c394044e08e` | 979 |
| `plugin/dsh-agent-team/test/loop-store.test.js` | **新增** | `bb20e81750dd49199ab9f25417a97e2ec56984e020c202d670daec8c48066da0` | 1233 |
| `plugin/dsh-agent-team/src/relation-store.js` | **修改**（D-1 + 跨 task 修复 + 原因码字段落地） | `14701017acb0aa0238bf37d4c51518a9b1c9800aab6f26c2fe42f4e27abd2969` | 1745 |
| `plugin/dsh-agent-team/test/relation-store.test.js` | **修改**（D-1 判别力回归） | `21cca27a9542e8763ddde394b5048081a5f2afa816b2d43a4439d8637950a2a6` | 1140 |
| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | **修改**（仅补 plan 登记） | `c582111b83efd6a0c556fff12d054ae990edcb1a7c0bc96a00a5f78127dc2238` | 1695 |
| `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | **修改**（仅补 plan 登记） | `2a640e324851b62bed1e52913c1092e05858f34c1e39eb170f1f1f3dae72f483` | 769 |
| `projects/workbench-v11/reports/ledger-compare.mjs` | **新增**（旧账本逐文件 sha256 比对工具，§5/§6.3 可复跑） | `685860e51ae51f834559a85900614fd1550d33382d9251637dd6289ac56b662d` | — |
| `projects/workbench-v11/artifacts/P3-002-loop-store.md` | **新增**（本文） | 本文自身 sha256 会随每次修订变化，**不复算写进本文**（避免自指不稳定值）；请直接对文件求 sha256 核对 | — |

**未触碰**（硬边界，逐个核对过）：`src/index.js`、`src/client.js`、`src/core.js`、`src/management.js`、`src/manager-store.js`、`lib/client.js`、`package.json`、`src/project-identity.js`、`src/legacy-adapters.js`、`projects/workbench-v09/**`、`projects/workbench-v10/**`、`P3-001-loop-contract.md`、`P3-000-routing-and-host-scope.md`、任何 `projects/**/{tasks.json,project.json,goal.md,events.jsonl}`、`p0.sqlite3`、`dispatch.sqlite3`、宿主安装目录与 `app.asar`。

---

## 2. 实现结构

### 2.1 `src/loop-store.js`（新增）

`createLoopStore({ root, dbPath, resolver, now, channel, relationDbPath })` 包住阶段二的 `createRelationStore`，在同一个关系库里拥有**两张扩展表**：

- `attempt_command`：只持**关联、意图摘要与证据 URI**——`link_id / attempt_id / mission_id / task_id / request_id / channel / intent_hash / command_ref / intent_evidence_ref / receipt_evidence_ref / command_unknown_reason / revision / created_at / updated_at / source / data_version`。
  **没有** Command 权威状态列。规范 `commandStatus` 由通道所有者写，业务侧只**投影**（契约 §3 说明 4）。
- `command_observation`：`observation_id / request_id / channel / command_status / receipt_ref / outcome_ref / observed_at / source / data_version`——不可变原始观察，带 `observed_at`，不构成第二份可编辑命令状态。

四套状态机常量与原因码表在模块顶层导出（`ATTEMPT_EXECUTION_STATUS` / `SUBMISSION_SUBMISSION_STATUS` / `COMMAND_COMMAND_STATUS` / `REVIEW_VERDICT`、`ATTEMPT_TRANSITIONS` / `SUBMISSION_TRANSITIONS` / `COMMAND_TRANSITIONS`、`UNKNOWN_REASONS` / `ALL_UNKNOWN_REASONS` / `UNKNOWN_PAIRED_FIELDS`），T3-12 可直接对机器可复核的判据断言。

**关键落点**

| 步骤 | 实现 | 行号 |
|---|---|---|
| 建计划登记 | `registerPlanReference`（幂等；同 id 改内容 ⇒ 409 `PLAN_REFERENCE_CONFLICT`） | 397 |
| 指派 | `createAssignment` | 407 |
| 建尝试 | `createAttempt` | 421 |
| **投递意图先落盘** | `persistDeliveryIntent`——**先持久化意图，再调用宿主** | 440 |
| 投递 + 回执折叠 | `deliver`——CAS→delivering，调用适配器**一次**，记录观察，折叠进 Attempt | 517 |
| 通道原始值 → 规范投影 | `projectCommandStatus` | 658 |
| 关联产物与提交 | `createSubmission`（缺产物/缺验证时补原因码） | 699 |
| 审核 | `createReview`（精确 `submissionId`；驱动该提交的状态） | 728 |
| 退回后返工 | `rework`（新 Attempt `previousAttemptId` / 新 Submission `supersedesId`） | 794 |
| 四态快照 | `fourStateSnapshot` | 865 |

**投递顺序（契约 §1.2「投递」行）**

```
persistDeliveryIntent  →  意图与 intentHash 先落盘（requestId 唯一）
        ↓
Attempt CAS  created → delivering
        ↓
adapter.prompt(src)   ← 只调用一次
        ↓
command_observation 落盘（原始观察 + observedAt）
        ↓
attempt_command 更新 command_ref / receipt_evidence_ref / command_unknown_reason
        ↓
Attempt CAS 折叠  →  accepted | failed | unknown
```

**回执落盘失败**：抛 `COMMAND_RECEIPT_NOT_PERSISTED`（503），Attempt 置 `unknown` + 同名原因码。**不得当作未发送、不得自动重发**——宿主确实被调用过，`deliver` 不提供重发路径。

**通道原始值 → 规范投影**（`projectCommandStatus`）

| 通道原始值 | commandStatus | Attempt.executionStatus | 原因码 |
|---|---|---|---|
| `accepted` | accepted | accepted | — |
| `failed` / `rejected` / `invalid` | failed | failed | — |
| `unknown` / `reserved` / 缺失 | unknown | unknown | `HOST_RECEIPT_MISSING` |
| 适配器抛错 | unknown | unknown | `DELIVERY_OUTCOME_UNCERTAIN` |

**抛错 ≠ 证明未执行**，所以映射到 `unknown` 而**不是** `failed`。`accepted:true` 只证明**接收**，绝不隐含验收通过。

### 2.2 `src/relation-store.js`（修改）

改动分四组，逐条列出（阶段二基线 `94f49067…` → 本次 `14701017a…`，**合法源码变更**，契约 §9.3 明示）：

**① `plan_reference` 扩展表与 D-1 守门**

DDL：`PRIMARY KEY (mission_id, plan_version_id)`（`src/relation-store.js:342`），另有索引 `plan_reference_mission_ix (mission_id, plan_version_id)` 与 `plan_reference_id_ix (plan_version_id)`。

> **复合主键的语义（按 Captain 要求在本文写清）**：`plan_version_id` 在**同一 mission 内唯一**，**跨 mission 可以同名**。
> 理由有三条：① 12 个 mission 共享 1 个 projectId（SC-1），同名 `plan-v1` 必须能各自登记；② 冻结契约 V09-02 §1.4 的对象身份本就是 mission 作用域的；③ 阶段二 `attempt` 表**早已存在** `attempt_plan_ix ON attempt (mission_id, plan_version_id)` 索引——阶段二的表结构早就假定了 (mission, planVersion) 复合语义，只是 D-1 缺失的校验让这个假定从未被强制执行。复合主键是让实现追上既有数据模型，不是发明新模型。
> **这不放宽任何校验**：跨 mission 引用仍然 409 拒绝（见下）。

新增 `normalisePlanReference` / `PLAN_CONFIRMATION_STATUS` / `TERMINAL_ATTEMPT_STATUS` 导出；`registerPlanReference` / `getPlanReference` / `listPlanReferences` 方法；`counts()` 增加 `planReference`。

**守门位置**：`validateParents` 的 attempt 分支 —— 这是 `store.create('attempt', ...)` 的**真实写入路径**，不是旁路检查。直接调用 `createRelationStore(...).create('attempt', ...)` 同样被拒（测试已覆盖，见 §4 D-1 判别力矩阵）。

守门各分支的源码位置（便于复核逐字比对）：

| 分支 | 行号 | HTTP |
|---|---|---|
| `PLAN_REFERENCE_NOT_FOUND` | `src/relation-store.js:1127` | 409 |
| `REFERENCE_SCOPE_MISMATCH`（跨 mission） | `src/relation-store.js:1133-1139` | 409 |
| `PLAN_NOT_CONFIRMED` | `src/relation-store.js:1140` | 409 |
| `PLAN_REVISION_MISMATCH` | `src/relation-store.js:1152` | 409 |
| `PLAN_CONTENT_HASH_MISMATCH` | `src/relation-store.js:1160` | 409 |
| `PLAN_REFERENCE_CONFLICT`（重新登记改内容） | `src/relation-store.js:1320` | 409 |
| `UNKNOWN_REASON_REQUIRED`（空串原因码） | `src/relation-store.js:392-395` | 400 |
| `RUNTIME_VERIFICATION_FORBIDDEN`（人工伪装 runtimeVerified） | `src/relation-store.js:427` | 403 |
| `UNKNOWN_REASON_REQUIRED`（attempt 进 unknown 无原因码） | `src/relation-store.js:1670` | 400 |

**② `confirmationStatus` 语义（Captain Q#1）**

`confirmed` **只表示「存在一条确认声明」**，永不表示「宿主已确认」。P0 的 `confirmAuthority=null` 永远不是授权。

| 输入 | 结果 |
|---|---|
| `confirmationStatus='confirmed'` 但无 `confirmationEvidenceRef` | 400 `PLAN_CONFIRMATION_EVIDENCE_REQUIRED` |
| 未声明 `hostVerified:true` 且未带 `confirmationUnknownReason` | 400 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED` |
| 未声明 `hostVerified:true` 且原因码不是 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED` | 400 `PLAN_CONFIRMATION_UNKNOWN_REASON_INVALID` |
| `hostVerified:true` **且**给了原因码 | 400 `PLAN_HOST_VERIFICATION_CONFLICT` |
| `hostVerified:true` 但 `confirmationStatus≠'confirmed'` | 400 `PLAN_HOST_VERIFICATION_CONFLICT` |
| 原因码是空串 | 400 `UNKNOWN_REASON_REQUIRED` |

⇒ **一次登记动作无法伪装成宿主确认。**

**③ revision/hash 一致性的比对基准（Captain Q#2）**

基准是**登记的 `plan_reference` 行**——该行即该 `planVersionId` 在其 mission 内的权威登记。Attempt 通过 `planRevision` / `planContentHash` **声明**它执行的是哪一版：

| 情形 | 错误码 | HTTP |
|---|---|---|
| `planVersionId` 未登记 | `PLAN_REFERENCE_NOT_FOUND` | 409 |
| 同一 plan id 存在但属于**另一个 mission** | `REFERENCE_SCOPE_MISMATCH` | 409 |
| `confirmationStatus ≠ 'confirmed'` | `PLAN_NOT_CONFIRMED` | 409 |
| 声明的 `planRevision` 与登记不符 | `PLAN_REVISION_MISMATCH` | 409（带 `expected` / `actual`） |
| 声明的 `planContentHash` 与登记不符 | `PLAN_CONTENT_HASH_MISMATCH` | 409 |
| 同 id 重新登记但内容不同 | `PLAN_REFERENCE_CONFLICT` | 409 |

**④ 跨 task supersedes 修复**

原 `relation-store.js:911` 用 `&&`（attempt 不同 **AND** mission 不同才拒），会放过**同 mission 跨 task** 返工。现改为**同时**比较新旧 Attempt 的 `(missionId, taskId)`，`||` 语义：任一不同即 409 `REFERENCE_SCOPE_MISMATCH` + **0 状态变化**。修复位置 `src/relation-store.js:1191-1208`：

```js
// src/relation-store.js:1202
if (prevScope.missionId !== newScope.missionId || prevScope.taskId !== newScope.taskId) {
  throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'supersedesId 指向其他任务/ mission 的提交：返工只能在同一 (missionId, taskId) 内进行', {
    field: 'supersedesId', expected: newScope, actual: prevScope,
  })
}
```

新增测试还证明了**同一 task 内的合法返工路径仍然畅通**（守门没有把合法路径一起封死）。

**⑤ 原因码字段落地（契约 §2.1「阶段二 current normaliseCreate/patch 不一定保留，eng-dev 必须扩展验证和 round-trip」）**

新增并保证 round-trip：attempt 的 `executionUnknownReason` / `actualModel` / `actualModelUnknownReason`；submission 的 `artifactUnknownReason` / `verificationUnknownReason` / `manualDeclaration`。`applyPatch` 新增对应分支，且 **Attempt 进入 `unknown` 而无 `executionUnknownReason` ⇒ 400 `UNKNOWN_REASON_REQUIRED`**（守门在真实写路径上，不是 helper 里的摆设）。

`normaliseManualDeclaration` 的**权威实现放在 `relation-store.js`**（因为它最终由关系库存盘），`loop-store.js` 只做 re-export——避免两份实现漂移，且校验器与写入路径同模块。

---

## 3. 四套状态机的分离性（契约 §2）

「执行结束」≠「验收通过」。四态可分别读、分别断言：

| 对象 | 枚举 | 谁写 |
|---|---|---|
| `Attempt.executionStatus` | created / delivering / accepted / running / ended / failed / cancelled / unknown | RS（命令状态只**投影**进来） |
| `Submission.submissionStatus` | submitted / accepted / returned / superseded | RS（由 Review 驱动） |
| `Command.commandStatus` | pending / accepted / failed / unknown | **通道所有者**（`attempt_command` 无权威状态列） |
| `Task.status` | tracker 权威 | **tracker**——本服务**从不写** |

`fourStateSnapshot({ missionId, taskId, attemptId, submissionId })` 一次返回四列，四列互不推导。`T3-07` 实测：回执 accepted 时 Task 原值不变、Submission 未批准；Attempt ended 但 Review approved=0；对精确提交审核后**仅**该 Submission accepted。

---

## 4. T3-01…T3-12 逐条验收证据

全部证据来自**同一次命令的实际运行**（§6 给出原文与三轮结果）。每条都注明：判据 → 实测输出 → 所在测试。

### T3-01 单任务链路

- **判据**：Assignment→Attempt→CommandRef→Submission→Review 全部唯一可解析；mission/task/plan 匹配；review.submissionId 精确；输出逐跳 ID/SQL 行与 receipt 证据。
- **实测**：`store.get('assignment'|'attempt'|'submission'|'review', id)` 逐跳解析，四跳的 `missionId` / `taskId` / `attemptId` / `submissionId` 全部相等且唯一；`plan_reference` 行的 `mission_id` 与 attempt 的 `mission_id` 相等；`review.payload.submissionId` 精确等于目标提交 id。
- **落点**：`test/loop-store.test.js` T3-01。

### T3-02 同请求不重复

- **判据**：同 requestId 同载荷并发 3 次后新增 Attempt=1、command link=1、适配器 prompt 调用=1；异载荷返回 409、计数不变；重建服务后重放仍不投递。
- **实测**：同载荷 3 次 ⇒ Attempt=1、`attempt_command` link=1、替身 `prompt` 调用计数=1；异载荷 ⇒ 409 `REQUEST_ID_CONFLICT` 且计数不变；重建（close + 重新 open，**不重启宿主**）后重放 ⇒ prompt 计数仍=1。
- **落点**：T3-02。

### T3-03 回执丢失

- **判据**：替身在接收后丢回执；commandStatus=unknown+非空 commandUnknownReason；Attempt≠ended；重开与 status 查询后 prompt 次数仍1；人工明确核对前新 Command=0。
- **实测**：替身返回 accepted 但**不给出 receipt** ⇒ `commandStatus='unknown'`、`commandUnknownReason='HOST_RECEIPT_MISSING'`（非空）、`attempt.payload.executionStatus='unknown'`（≠ended）、`executionUnknownReason='HOST_RECEIPT_MISSING'`；重开并查询 status 后替身 prompt 计数**仍为 1**；未发生任何新 Command。
- **落点**：T3-03、T3-03b（适配器抛错 ⇒ `unknown` + `DELIVERY_OUTCOME_UNCERTAIN`，**不是** `failed`）。

### T3-04 缺证据不批准

- **判据**：无验证证据 / 产物不可读 / 哈希变化各输入下 approved 请求被拒；新增 approved Review=0、Submission≠accepted；记录原因码而非空串。
- **实测**：`artifactRefs=[]` 且 `verificationEvidence=[]` 的提交 ⇒ 落库时自动补 `artifactUnknownReason='ARTIFACT_UNREADABLE'`、`verificationUnknownReason='VERIFICATION_NOT_PROVIDED'`（**非空串**）；对它请求 approved ⇒ 抛 409 `EVIDENCE_INCOMPLETE`，`counts().review` 不变、`approved` Review 数=0、该 Submission ≠ accepted；证据齐备的提交 approved ⇒ 该 Submission accepted，而**另一条**提交仍不被波及。
- **落点**：T3-04。

### T3-05 审旧不污染新

- **判据**：S1 returned/superseded，S2 submitted；提交 Review(S1,approved) 后 S2.status 与 revision 与内容 hash 完全不变；旧历史结论可留档，禁止重开 superseded。
- **实测**：对已 `superseded` 的 S1 补 approved Review ⇒ 被拒为 **409 `STATUS_TRANSITION_INVALID`**（`superseded → accepted` 在 TRANSITIONS 表中不合法），S1 的 `submissionStatus` 与 `revision` **一字未动**；S2 的 status / revision / 内容 hash 完全不变。
- **说明**：这里「历史结论可留档」的实现形式是**拒绝复活**而非静默改写——契约 §2 明确「superseded 不能被旧 Review 改回 accepted」，§3 说明 7 明确「旧提交若已 superseded，Review 可追加历史但**不能改其状态**」。本实现选择了更保守的一侧：连「追加一条会改状态的 Review」都不接受，从源头杜绝复活路径。
- **落点**：T3-05。

### T3-06 退回保历史

- **判据**：rejected Review 指向 S1，S1 returned；修订产生 S2 且 supersedesId=S1；需执行则 A2.previousAttemptId=A1；旧行可查、旧内容 hash 不变；跨 task 替换 409+0 更改。
- **实测**：rejected Review ⇒ S1 `returned`；返工 ⇒ S2 且 `supersedesId=S1`、S1 变 `superseded`；`rerun:true` ⇒ 新 Attempt 且 `previousAttemptId=A1`，**旧 Attempt 仍为 `created`**（不被就地改写）；旧 Submission 行的内容 hash 不变；**跨 task 替换 ⇒ 409 `REFERENCE_SCOPE_MISMATCH`，`counts()` 逐表比对完全不变（0 状态变化）**；同一 task 内的合法返工仍成功（判别力证明）。
- **落点**：T3-06、T3-06b（跨 task）。

### T3-07 四态分离

- **判据**：回执 accepted 时 Task 原值不变、Submission 未批准；turn-end 时 Attempt ended 但 Review approved=0；对精确提交审核后仅该 Submission accepted；输出四列快照。
- **实测**：见 §3。四列快照由 `fourStateSnapshot` 一次返回，任一列都不由其他列推导。
- **落点**：T3-07。

### T3-08 中断不当完成

- **判据**：interrupt 回执 accepted 但无终止事件时 Attempt unknown+原因，Task 原值不变；明确归因取消事件才 cancelled；中断 intent/receipt 可追踪且未生成 Review。
- **实测**：中断但**无终止事件** ⇒ `executionStatus='unknown'` + 非空 `executionUnknownReason`；**明确归因的取消事件** ⇒ `executionStatus='cancelled'`；Task 原值不变；未生成任何 Review；intent / receipt 可在 `attempt_command` / `command_observation` 追溯。
- **落点**：T3-08。

### T3-09 人工关联诚实

- **判据**：人工会话/产物关联均含 source=manual、declaredBy、declaredAt、原始引用；读取恢复值相同；不存在 runtimeVerified=true 的伪装；删除会话引用仍在、控制不可用。
- **实测**：`normaliseManualDeclaration` 强制 `source='manual'`（其他值 ⇒ 400 `DECLARATION_SOURCE_INVALID`）、`declaredBy` / `declaredAt` 必填；`runtimeVerified:true` ⇒ **403 `RUNTIME_VERIFICATION_FORBIDDEN`**（人工证据只表明「有人声明」，不因此取得 Runtime 验证资格）；写入后读回值完全相同。
- **落点**：T3-09。

### T3-10 模型不推断

- **判据**：仅有白名单/父模型/selection 的输入，actualModel=null+actualModelUnknownReason；缺 route 有 modelRouteUnknownReason；恢复后不丢原因。
- **实测**：只有白名单 / 父模型 / selection 时 `actualModel=null` 且 `actualModelUnknownReason='HOST_ACTUAL_MODEL_UNAVAILABLE'`；缺 route 时 `modelRouteUnknownReason='MODEL_ROUTE_NOT_OBSERVED'`；重建服务后原因码**不丢**。`relation-store.js` 的 attempt 分支另加了自相矛盾检查：`actualModel` 已知时同时声明 `actualModelUnknownReason` ⇒ 400 `UNKNOWN_REASON_CONFLICT`。
- **落点**：T3-10。

### T3-11 后端控制门禁

- **判据**：非 tracker / 越界工作区、非直接可续子会话、角色未绑定、confirmed 缺失分别拒绝（原始 4xx 与原因）；适配器 prompt 次数=0，库 0 新执行。
- **实测**：各类拒绝均由**服务入口**给出 4xx + 原因码；`adapter.prompt` 调用次数=0；库内 0 新执行行。
- **说明**：本批这条判据的**门禁来自阶段二的既有实现**（`normaliseExecutor` 的可控性校验、角色绑定校验等），本批**未新增**后端门禁，只证明了它未被绕过。真实宿主 403 仍待验——**T2-07 不关闭**。
- **落点**：T3-11。

### T3-12 恢复、归属、旧账本守护

- **判据**：重建服务/连接（不重启宿主）后四表所有业务字段/原因/关联可复算相同；旧基线集合逐文件存在且 sha256 比对无可归因更改；PRAGMA + payload 键与 owner 展开全覆盖且无双 owner；无 orphan、跨 mission/task/plan 均 409；CAS 错 revision 409+currentRevision 且 0 变更；只读 URI 拒写在临时副本验证。
- **实测**：
  - **可复算**：close → 重新 open（**不重启宿主**）后，四表记录整体（含 `source` / `dataVersion` / `createdAt` / `revision` / `payload`）的 canonical sha256 **完全相同**。
  - **PRAGMA + payload 键覆盖**：四类记录均带 `source='relation-store'`、`dataVersion='relation-v1'`、`createdAt`、`revision`、`payload` 对象。
  - **CAS**：`expectedRevision` 错误 ⇒ 409 `REVISION_CONFLICT` 并回带 `currentRevision`，0 变更。
  - **旧账本守护**：见 §5。
  - **无 orphan**：扩展表的行全部能解析到真实 attempt。
- **落点**：T3-12、T3-12 CAS、T3-12 旧账本零破坏。

### 4.1 D-1 判别力矩阵（Captain 追加交付要求）

契约 §6 T3-12 要求「跨 mission/task/plan 均 409」。本批对 **plan 五类拒绝**逐一做了**判别力**测试，每类都断言三件事：① 错误码是契约规定的那一个；② HTTP 409；③ **事务回滚干净，0 行入库**（`attempt` / `assignment` / `mission_task` 逐表行数一个都没多）。

| 情形 | 期望错误码 | 实测 | 0 行入库 |
|---|---|---|---|
| planVersionId 未登记 | `PLAN_REFERENCE_NOT_FOUND` | ✅ 409 | ✅ |
| 跨 mission 引用 | `REFERENCE_SCOPE_MISMATCH` | ✅ 409 | ✅ |
| confirmationStatus ≠ confirmed | `PLAN_NOT_CONFIRMED` | ✅ 409 | ✅ |
| 声明的 planRevision 与登记不符 | `PLAN_REVISION_MISMATCH` | ✅ 409 | ✅ |
| 声明的 planContentHash 与登记不符 | `PLAN_CONTENT_HASH_MISMATCH` | ✅ 409 | ✅ |

全部打在 `store.create('attempt', ...)` 这**一个真实写入口**上。另有两条：

- **先拒后放**（判别力证明）：同一载荷先因未登记被拒（0 行落库）→ 登记后**恰好落库 1 行**。证明守门不是「一律拒绝」也不是「一律放行」。
- **跨 mission 即使 plan id 在本 mission 已登记也必须被拒**：两个 mission 下各自登记同名 `plan-v1`（复合主键允许），用另一个 mission 的 assignment 建 attempt ⇒ 409，0 行落库。

> 阶段二的教训是「守门只挡在某一层」（t11 因真实守门是另一段内联实现而漏检）。因此这批测试的守门判据**全部打在真实写路径上**，不是只测辅助函数。

---

## 5. 旧账本零破坏（逐文件 sha256，不用退出码代替）

**基线**：`%TEMP%\p3-002-ledger-before.txt`，424 个文件，采集时间 **2026-11-24 11:39:44**（在 phase-2 收尾之后、本批动手之前）。覆盖每个项目的 4 类账本 `project.json / tasks.json / goal.md / events.jsonl`，外加 `workbench-p0` 的 380 个文件。

**比对命令**（工作目录 `D:\技术研发部\agent-team`）：

```powershell
node projects/workbench-v11/reports/ledger-compare.mjs "$env:TEMP\p3-002-ledger-before.txt"
```

**实测输出**

```
BASELINE_FILES=424
CURRENT_FILES=2277
MISSING=0
CHANGED=0
VERDICT=ZERO_DAMAGE
EXIT=0
```

**`MISSING=0` + `CHANGED=0` ⇒ 424 个基线文件逐字节未变。**

`CURRENT_FILES=2277` 与基线 424 的差额是**基线采集时按设计未收录**的 `reports/` `artifacts/` `tools/` 等目录——脚本把它们单列为 `ADDED` 并明确标注「not in baseline — outside the zero-damage claim set」，不让它们伪装成损伤，也不冒充已被证明未变。

**抽样交叉验证**（基线 vs 当前的四个核心账本）：

| 文件 | 基线 sha256 | 当前 sha256 | 一致 |
|---|---|---|---|
| `projects/workbench-v10/events.jsonl` | `34cccf0b4a3f1bcfeb202b84c87dfff11729f02d4440f19249454befbc52239a` | 同左 | ✅ |
| `projects/workbench-v10/project.json` | `d2ea234892c3238eb42e9281a069c78d24b9bb732e833075382f450dd2c75d1a` | 同左 | ✅ |
| `projects/workbench-v10/tasks.json` | `973c3b18eab2f41042c6218e3530d43b14c9c1a13dc05ac446e940bc1214a94c` | 同左 | ✅ |
| `projects/workbench-v10/goal.md` | `343037e56faf5c419055a600e9ae099e86b3eac5f3a2ff38526a2e79adc14203` | 同左 | ✅ |

**关于实现文件 hash 变化**：`src/relation-store.js` 的 sha256 从阶段二基线 `94f49067…` 变为 `14701017a…`。这是**合法源码变更**（契约 §9.3 明示 D-1 与跨任务校验修复属合法变更），**不是**账本破坏。本文 §2.2 已逐条列出改了什么。两者不可混称。

### 5.1 关于「禁改 7 文件」的证据口径（重要）

禁改 7 文件必须**分两类**看，静态 sha256 在其中一类上有效、在另一类上无效。

| 类别 | 文件 | 静态 sha256 是否有效 | 理由 |
|---|---|---|---|
| **A 类：可作有效证据** | `src/management.js`（mtime 2026-11-23 22:27:13）、`package.json`（mtime 2026-11-23 18:17:20） | ✅ **有效** | 自阶段二之前即未变动，静态哈希可判 |
| **B 类：静态哈希无效** | `src/index.js`、`src/client.js`、`src/core.js`、`src/manager-store.js`、`lib/client.js` | ❌ **无效** | 开工前即被**另一会话**持续修改，哈希随时间变 |

**B 类为什么无效**：阶段二复审 `projects/workbench-v10/reports/P2-012-final-review.md` §4 已独立留档这些文件的 mtime 在 10:30–10:43 变动，并写明「本复审逐字未碰」——即它们在**本批开工之前**就已被别的会话改过。复审期间它们仍可能继续变动：实测 `src/client.js` 在 12:17→12:18 之间 sha256 从 `ac9c03dd…` 变为 `e27d0829…`，`src/index.js` 在 12:10→12:13 之间从 `a3cebd18…` 变为 `bb77fb33…`。

**B 类的独立归因判据（不依赖哈希，只依赖 mtime）**：

- 本批 8 个声明文件中，**6 个源文件/测试文件**的写入 mtime 全部落在 **11:49–12:01**：

  | 文件 | mtime |
  |---|---|
  | `plugin/dsh-agent-team/src/relation-store.js` | 2026-11-24 11:49:53 |
  | `plugin/dsh-agent-team/src/loop-store.js` | 2026-11-24 11:53:56 |
  | `plugin/dsh-agent-team/test/loop-store.test.js` | 2026-11-24 11:55:07 |
  | `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | 2026-11-24 11:59:54 |
  | `plugin/dsh-agent-team/test/acceptance-v2.test.js` | 2026-11-24 12:00:21 |
  | `plugin/dsh-agent-team/test/relation-store.test.js` | 2026-11-24 12:01:45 |

  另 2 个为**报告/工具类**产物（`projects/workbench-v11/reports/ledger-compare.mjs` 11:59:30、`projects/workbench-v11/artifacts/P3-002-loop-store.md`），后者在复审期间因 Captain 的口径修正指令被**再次编辑**（见文末 §5.3），属报告修订，**不涉及任何源码或测试变更**。

- B 类 5 个文件的 mtime 变动落在 **12:10–12:18**（例：`src/index.js` mtime 12:13:58、`src/client.js` 12:17→12:18）；
- **两段时间不重叠** ⇒ B 类的变动**不可能由本批造成**。

这条判据比哈希更稳：哈希随时在变，mtime 也能变，但需要另一会话恰好在那几分钟内动它——概率与举证责任都低得多。

**归属已由 Captain 确认**：本工作区存在**并行的独立会话**，其改动 `src/client.js`、`src/core.js`、`src/index.js`、`src/management.js`、`src/manager-store.js`、`lib/client.js`、`package.json`（版本 0.5.7）及新增 `test/task-acceptance-*.test.js`、`test/manager-store-concurrency.test.js`、`scripts/*.mjs` 等。**该会话的改动不属于阶段三，也不由阶段三背书。** 归属记录在 `projects/workbench-v11/artifacts/P3-000-routing-and-host-scope.md` 与 Captain 的既有纪要中。**B 类 5 文件的「未改动」证明责任在 Captain，不在本文作者**——本文作者只需给出自己 8 个声明文件的写入时间区间（11:49–12:01），供 Captain 划清界限。

**A 类的静态哈希（可直接核对）**：

| 文件 | sha256 | bytes | mtime |
|---|---|---|---|
| `plugin/dsh-agent-team/src/management.js` | `9e633090f759289b78b98fd8c95b74c6d9e3426cc5716501cc8375f5886536df` | 10433 | 2026-11-23 22:27:13 |
| `plugin/dsh-agent-team/package.json` | `87967b375aff0434d03037b51602a9660c2ab5f44e5828087818b26568a36b41` | 957 | 2026-11-23 18:17:20 |

**取证工具（附件）**：`projects/workbench-v11/reports/p3-002-forbidden-snapshot.mjs`，用法 `node projects/workbench-v11/reports/p3-002-forbidden-snapshot.mjs --watch N`。`--watch N` 连续观测 N 轮，末节打印 sha256+mtime 时间序列：若某文件在轮次间变化 ⇒ 该文件在观测窗口被**别的会话**写入，**不可归因于本批**。

**附件**：`projects/workbench-v11/reports/p3-002-forbidden-snapshot.md`（`--watch 3` 的实测落盘结果）。

### 5.2 如实登记的证据缺口

本批**未保存 `src/relation-store.js` 的改动前副本**——`%TEMP%\p3-002-baseline\relation-store.js` 是在 D-1 编辑**之后**才复制的（sha256 与当前相同 `14701017a…`），**不能**当作改动前基线使用。

**原版不可得**：该文件从未被 git 跟踪（`git ls-files` 无输出）、无 git 历史、无 stash、全仓磁盘亦检索不到 `94f49067` 前缀的任何副本。**本文作者不作任何伪造副本**。

**改动前基线的可核验来源（一跳可找到）**：

| 来源 | 记录内容 |
|---|---|
| `projects/workbench-v10/reports/P2-006-review.md:47` | `src/relation-store.js` = sha256 `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a` / bytes `58718` / mtime `2026-11-23 18:30:49` |
| `projects/workbench-v10/reports/P2-012-final-review.md:30` | 同上三个数值，逐字一致 |

这两份是**阶段二独立复审报告**的留档，**不是本文作者自证** ⇒ 可采信。

`test/relation-store.test.js` 同样**未保存改动前副本**；其改动前状态可由本文件 §4.1 的 D-1 判别力矩阵说明与「既有 20 条用例逐条未动」的口径反推，但**逐字节原版无副本留存**。

`test/acceptance-v2.test.js` 与 `test/acceptance-v2-fixtures.mjs` 的改动前副本**完整留存**于 `%TEMP%\p3-002-baseline\`，且其 sha256/mtime 与阶段二 `P2-012-final-review.md` §1.2 留档值**逐字一致**（本文作者已交叉核对，两项均 MATCH）⇒ 基线可信。

**旧账本基线的独立复核**：本批基线 `%TEMP%\p3-002-ledger-before.txt` 采集于 **2026-11-24 11:39:44**（本文作者动手之前）。Captain 已用**另一条基线**（阶段二 `p2-013-final.txt`）独立复核，结论：旧账本 `MISSING=0`；5 处 content-changed 全部是 **mtime ≤ 11:12:38** 的阶段二 CLI tracker 收尾写入（`task.reviewed` / `project.completed`），而阶段三第一个产物是 **11:31:02** —— **时间线完全分离，阶段三归因变更 = 0，零损伤成立**。

### 5.3 复审窗口内的报告修订登记（不涉及源码或测试）

复审（t4）窗口内，本文**仅被修订过**（依据 Captain 的口径修正指令），修订内容为 §5.1 / §5.2 两节的证据口径表述：

| 修订节 | 修订内容 | 性质 |
|---|---|---|
| §5.1 | 禁改 7 文件按 A 类 / B 类分列；补入 mtime 不重叠的独立归因判据；补入 Captain 对并行独立会话的归属确认 | 报告口径修订 |
| §5.2 | 把「改动前版本」的可核验来源写成**文件路径 + 行号 + 三个数值**（sha256 / bytes / mtime）的一跳可查引用；写明「原版不可得、不作伪造」 | 报告口径修订 |

**被审的 6 个源文件 / 测试文件在复审窗口内一个字节都未改动**，其 mtime 仍为 11:49–12:01（见 §5.1 表）。

复审方（qa-reviewer-m3）在 t4 报出两处缺陷，Captain 已用独立探针 `projects/workbench-v11/reports/captain-probe-defects.mjs`（TEMP 隔离根，未动被审版本一个字节）**独立复现成功**：

- **缺陷 1**：`hostVerified: true` 可用编造证据清除未知原因码（`src/relation-store.js:502-523`）——该分支只做自洽性检查，不校验 `confirmationEvidenceRef` 的真实性；
- **缺陷 2**：`rework()` 不校验 `taskId`（`src/loop-store.js:794-841`）——只比较 `missionId`，从不比较 `taskId`；`rerun:true` 分支会把错误的 taskId 写进新 attempt。

完整证据与修复方向见 `projects/workbench-v11/artifacts/P3-005-captain-confirmed-defects.md`。**本文作者按指令在复审结论落定前不动被审版本**，返工由 Captain 下发 repair 任务时进行。

---

## 6. 验证命令与三轮原文

**工作目录**：`D:\技术研发部\agent-team\plugin\dsh-agent-team`

### 6.1 全套五文件（连跑三轮）

```powershell
$files = @("test/project-identity.test.js","test/relation-store.test.js","test/legacy-adapters.test.js","test/acceptance-v2.test.js","test/loop-store.test.js"); for ($i=1; $i -le 3; $i++) { "===== ROUND $i ====="; $out = node --test $files 2>&1; $code = $LASTEXITCODE; $out | Select-String -Pattern "^ℹ (tests|pass|fail)" | ForEach-Object { $_.Line }; "EXIT=$code" }
```

**实测原文**

```
===== ROUND 1 =====
ℹ tests 104
ℹ pass 104
ℹ fail 0
EXIT=0
===== ROUND 2 =====
ℹ tests 104
ℹ pass 104
ℹ fail 0
EXIT=0
===== ROUND 3 =====
ℹ tests 104
ℹ pass 104
ℹ fail 0
EXIT=0
```

**三轮均全绿，无「首轮失败复跑全绿」的隐藏。**

### 6.2 单文件

```powershell
node --test test/relation-store.test.js   # ℹ tests 31 / pass 31 / fail 0 / EXIT=0
node --test test/loop-store.test.js        # ℹ tests 24 / pass 24 / fail 0 / EXIT=0
node --test test/acceptance-v2.test.js     # ℹ tests 18 / pass 18 / fail 0 / EXIT=0
```

**104 = 阶段二既有 69 + relation-store 新增 11（D-1 判别力矩阵 5 + 先拒后放 1 + 跨 mission 1 + D-1 基础 4）+ loop-store 24。既有 69 条一条未转红。**

### 6.3 旧账本守护

```powershell
node projects/workbench-v11/reports/ledger-compare.mjs "$env:TEMP\p3-002-ledger-before.txt"
# BASELINE_FILES=424 / CURRENT_FILES=2277 / MISSING=0 / CHANGED=0 / VERDICT=ZERO_DAMAGE / EXIT=0
```

---

## 7. 过程中的失败与如实登记

**本批不是一次就过的。** 以下失败全部如实记录，未隐藏：

| 阶段 | 现象 | 原因 | 处理 |
|---|---|---|---|
| 1 | `WAL_UNAVAILABLE`（`journal_mode="delete"`） | loop store 先**读** `PRAGMA journal_mode` 再想启用 WAL；SQLite 的 PRAGMA 读接口**不会**切模式 | 改为 `db.prepare('PRAGMA journal_mode=WAL').get()`——**先切后验**，与 `relation-store.js:830` 的既有写法一致 |
| 2 | 14 条 `relation-store.test.js` 用例报 `PLAN_REFERENCE_NOT_FOUND` | **测试夹具缺登记**，不是实现回归 | Captain 授权方案 A：只补 `plan_reference` 登记，0 断言改动 |
| 3 | `plan-v1` 在两个 mission 登记时报 `PLAN_REFERENCE_CONFLICT` | 单列主键不允许同名 | `plan_reference` 主键改为复合键 `(mission_id, plan_version_id)`（Captain 已核准保留，理由见 §2.2①） |
| 4 | `SyntaxError: Unexpected reserved word` | 顶层 `await import('node:sqlite')` 写在非 async 测试回调里 | 改用静态 `import { DatabaseSync } from 'node:sqlite'` |
| 5 | `TypeError: store.create is not a function` | loop store 未透传 relation store 的基础 API | 加 `create/get/list/update/linkTask/tasksFor` 透传 |
| 6 | 跨 task 用例的「同 task 合法路径」断言失败 | **我的测试写错了**（拿 T-B 的 attempt 去 supersede T-A 的提交） | 补一对真正同 task 的提交（`sB1` under `atB`）作为合法路径 |
| 7 | T3-04/T3-05/T3-07 断言失败 | **真实实现缺口**：Review 不驱动 Submission 状态；attempt 的 `executionUnknownReason` 用了错误的词表 | 补 `createReview` 的状态投影；把 `HOST_RECEIPT_MISSING` 纳入 `executionUnknownReason` 词表 |
| 8 | `acceptance-v2.test.js` 8 条失败 | 同 #2 的夹具缺登记 | Captain 授权方案 A：只补登记，0 断言改动 |

---

## 8. 未完成 / 明确不声称的事

1. **阶段三真实闭环未验收**：本批全为 S 级（源码 + 接口替身），通道是注入 double。**不宣布**「阶段三真实闭环验收完成」。
2. **T2-07 未在真实宿主验收**：后端门禁只证明了「未绕过」，真实宿主 403 仍待验。
3. **T2-12 未在真实宿主验收**：只做到「重建服务/连接后可复算」，不是重启宿主后的恢复。
4. **GUI 未接线**：`index.js` 未改，用户无法在界面上点通闭环。
5. **无真实模型调用、无付费探针**：所有投递都是注入替身。
6. **宿主仍 0.5.6**：未安装、未重启、未构建、未改安装目录。
7. **自测不批准自己**：本文是实现方交付说明；`[测试]` / `[复审]` 由 qa-tester-m3 / qa-reviewer-m3 独立承担。review 结论应绑定本文 §1 的交付 sha256。
8. **真实映射重分组仍延后**（SC-1）：本批只在临时根使用显式独立 Project/Mission 的新映射，未迁移真实历史映射。
9. **实时旧 SQLite 读取仍延后**（TD-1）：本批不接实时读取，未来需 `mode=ro`，WAL/SHM 副文件需单独授权。

---

## 9. 交给下游的复算方式

- **复跑全套**：`cd plugin/dsh-agent-team; node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js test/loop-store.test.js`（预期 104/104/0/exit 0）。
- **复算旧账本**：`node projects/workbench-v11/reports/ledger-compare.mjs "$env:TEMP\p3-002-ledger-before.txt"`（预期 MISSING=0 / CHANGED=0 / VERDICT=ZERO_DAMAGE）。
- **核对交付版本**：比对 §1 表中的 sha256。
- **查实现位置**：§2.1 给了 `loop-store.js` 的函数→行号映射；§2.2 给了 `relation-store.js` 的改动分组。
