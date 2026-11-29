# 契约 §4 收口：`batch-waive-target` 与 `batch-close`

取证时间：2026-11-29 02:1x（Asia/Shanghai）

## 为什么补这两个动作

对照 `docs/batch-traceability-contract.md`：

- §4 动作表（`docs/batch-traceability-contract.md:81`）列有 `batch-attach-dispatch` / `batch-waive-target` / `batch-close`；
- §3（`:61`、`:63`、`:65`）要求豁免记录「理由、范围、主体、时间」，关批为每个目标选定当前回报或显式豁免，同一事务校验 revision 与目标快照，投递未知只有显式豁免才可关批；
- 现场验收（`:147`）要求「运行中目标、未查证投递和豁免各有明确提示及权限约束」。

实现前 `src/batch-api.js` 的 `FIELDS` 与 `src/batch-service.js` 的 `ACTIONS` 都不含这两个动作，因此 P0/P1 链路只能走到「回报」，无法关批，BT-ACCEPT-01 的 AC①（关批依据）与 AC②（豁免提示）无证据可取。

## 做了什么

存储（`src/batch-store.js`）

- 新增 `waivers` 表：`batch_id` / `target_id` / `reason` / `scope` / `subject` / `pending_operation_id` / `created_at`，主键 `(batch_id,target_id)`，配 `ROWS.waiver` 映射。
- 新增方法 `upsertWaiver` / `getWaiver` / `listWaivers` / `deleteWaiver` / `closeBatch(batchId, decision, closedAt)`（写 `state='closed'`、`closed_at`、`close_decision`，并 `revision = revision + 1`）。

服务（`src/batch-service.js`）

- `batchWaiveTarget(auth, input)`：要求管理权限（`MANAGEMENT_FORBIDDEN`），批次关闭后拒绝（`BATCH_CLOSED`），已回报目标拒绝（`WAIVE_NOT_NEEDED`，避免用豁免覆盖既有证据）；同一 `requestId` 重放返回原豁免、内容不同报 `REQUEST_ID_CONFLICT`；写入时把 `findUnsettledAttempt` 的 `operationId` 记进 `pendingOperationId`，投递未知的查证事项因此保留到关批之后。
- `batchClose(auth, input)`：要求全批权限（`MANAGE_ALL_REQUIRED`），校验 `expectedRevision`（`REVISION_CONFLICT`），逐目标派生当前证据：
  - 有正式回报 → 采纳为 `kind:'report'`，快照 `reportId`/`reportRevision`/`reportHash`/`reportPath`/`submissionId`/`reviewId`/独立性依据；
  - 有豁免无回报 → `kind:'waiver'`，带理由、主体、时间与 `unreportedReason`；
  - 有未结算投递且未豁免 → `ATTEMPT_UNSETTLED`，拒绝并列出 `operationId`；
  - 两样都没有 → `CLOSE_UNSETTLED`，消息逐个列出目标与未回报原因；
  - `adopt` 里的 `reportId` 必须就是当前已通过的回报，否则 `ADOPTION_MISMATCH`。
  - 通过后同一事务写操作记录、`closeBatch` 与审计，返回 `decision.basisHash`（关批依据指纹）。
- `guideFor` 增豁免分支：已豁免目标提示「等齐其余目标后关批」，并带上原查证事项；闭环目标从「生成汇总」改为「关批（可先用 batch-summary 核对）」。
- `batchBoard` 每目标附 `waiver`，批次附 `closeDecision`（解析后对象）。

传输（`src/batch-api.js`）

- `FIELDS` 增两项；校验覆盖必填文本、`expectedRevision`、`scope ∈ {target,batch}`、`adopt` 是数组且每项只给 `reportId` 或 `waived:true` 之一、未知字段拒绝。

界面（`src/client.js`）

- 批次看板每行显示豁免（范围 / 批准主体 / 理由 / 保留的查证事项）；
- 新增「关批」区块：全部目标都有回报或豁免时出现按钮，点击按当前看板派生 `adopt` 调 `batch-close`；已关闭批次展示关批依据（关闭时间、决定主体、依据哈希、逐目标采纳回报或豁免）。
- `lib/client.js` 已重建（`node scripts/build.mjs`）。

## 验证

- 新增 `test/batch-waive-close.test.js`：12 用例，覆盖豁免记录与 revision、重放/冲突、越权、已回报拒绝、关批缺证据、非全批拒绝、revision 过期、一回报一豁免关批并固定依据、采纳错配、未结算投递的守卫与豁免后关批、关批后只读、API 字段校验。`node --test test/batch-waive-close.test.js` → 12 pass / 0 fail。
- 批次相关六文件合跑：73 pass / 0 fail。
- 全量：`node test/run-suite.mjs --all` → tests 1190 / pass 1187 / fail 0 / skipped 3（日志 `waive-close-suite.log`）。

## 现场验收驱动与当前阻塞

新增 `scripts/acceptance/field-acceptance.mjs`：

- `--phase preflight`：读 `GET /api/agent-team`，核对 18 个动作是否装载，缺失即退出码 3 并列出缺失项。
- `--phase run`：真实宿主三目标演练（建批次、真实下发核对回执、未下发目标提示、显式豁免、关批守卫、自审守卫、旧记录查询），结果写 `field-run.json`。
- `--phase verify`：重启后重新读取同一批次，核对重启恢复与旧记录。

当前宿主仍是 `0.7.0-rc.54`（进程内已加载的模块），preflight 实测：

```
host http://127.0.0.1:63364 -> 200 version=0.7.0-rc.54
载入动作 7 个；缺失 11 个
MISSING principal-register, principal-revoke, task-submit, task-review, batch-report-target,
        batch-summary, batch-board, batch-artifacts, batch-list, batch-waive-target, batch-close
EXIT=3
```

> 下面这段是**重启前的计划稿**，假设界面仍在 63364。实际执行按验收报告 §1 的时间线换了端口：`seed` 跑在 `http://127.0.0.1:63364`（rc.54），`preflight`/`run`/`verify` 跑在 `http://127.0.0.1:57944`（rc.59）。

本构建已打成 `dsh-agent-team-0.7.0-rc.59.tgz` 并安装，世代提升为 `dsh-agent-team+0.7.0-rc.59+266b9badb20a`，`application: restart-required`。**重启 DSH 后**依次跑：

```
node scripts/acceptance/field-acceptance.mjs --phase preflight --base http://127.0.0.1:63364
node scripts/acceptance/field-acceptance.mjs --phase run       --base http://127.0.0.1:63364
# 再重启一次，核对恢复
node scripts/acceptance/field-acceptance.mjs --phase verify    --base http://127.0.0.1:63364
```

## 已知边界

- 控制台路由只有 owner 主体（`src/index.js:449 resolveAuth`），因此独立审核只能由 session 主体的 `task-review` 完成；`run` 阶段对自审只做「必须被拒」的负向取证，正向的独立审核仍需一次带会话主体的实测（`BT-ACCEPT-01` 的 session-link 步骤）。
- 豁免不删除投递记录：`pendingOperationId` 保留，关批后仍可 `batch-reconcile`。
- 关批后补交付另建批次，当前未提供「补救批次」联动字段，只在汇总里保留原批次引用。
