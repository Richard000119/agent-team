# 现场下发说明：第二链路（自审约束与关批只读守卫）

- 记录时间：2026-11-29T09:49（Asia/Shanghai）
- 工作区：`D:\06_personal\agent-team`（workspaceId `92ab26c6-5281-4d56-9cb8-3247acdde1db`）
- 对应批次：`7296359b-4825-439f-b8e4-87045800cda9`「现场验收自审与关批 2026-11-29T01:27:30-956Z」，源工作区 `95fc8c0e-60ab-4edc-8b66-ac265ac27e9a`
- 投递回执：`batch-dispatch-target` 200，attempt#1 `accepted`，operationId `e59fa08e-6842-4e4c-9cb5-397aa9439adc`，commandId `5d649cda-5b54-4b73-9033-0db783ea1d95`，reservedAt `01:27:30.997Z`，acceptedAt `01:27:31.387Z`
- 账本任务：`ACC-FIELD-02`（本文件是它的交付物）

## 这条指令要验证什么，结果如何

1. **自审约束**：验收会话（`field-acceptance-exec`）提交 `submissionId 70cf7b40-5850-47b2-ac7d-d173683e1c22`（`manifestHash 5ed4604e…`）后，用**同一主体**调 `task-review` → **409 `SELF_REVIEW_FORBIDDEN`「执行者不能审核自己的提交」**。判定点：`src/batch-service.js:1025`（主体键相同）。
2. **换主体可审**：控制台 owner（`owner:owner`，主体键不同）复核 → `reviewId 485f114b-71c7-4b8c-957f-e82a46ec98e4`，approved；独立性 `distinct=true`、`verified=false`、`identitySource=owner-peer`。
3. **关批后只读守卫**：`batch-close` 后（`closedAt 2026-11-29T01:28:19.597Z`，rev 9，`basisHash e5406d25c8d2b5029e46d09e199360c0cc420037f91bc53117ce436eee10515f`），再 `task-submit` → **409 `BATCH_CLOSED`**；同一 `requestId` 再关批 → 200 `replayed:true`；`batch-board` 的 guide 变为 `批次已关闭：只允许读取与对账`（action `null`）。
4. **读取仍可用**：关批后 `batch-board`／`batch-artifacts`／`batch-summary` 均 200，汇总文件 `…\reports\7296359b-…\summary.md`。

## 证据在哪

| 证据 | 位置 |
| --- | --- |
| 批次账本（SQLite + WAL，绝对路径） | `C:\Users\Administrator\AppData\Local\dsh-agent-team\.agent-team-manager\batch-traceability\batches.sqlite3` |
| 自审 409、关批后写操作 409、`replayed:true` 的落盘记录 | `projects/batch-traceability/artifacts/BT-ACCEPT-01/evidence/chain2.json`：**#4** 自审 409 `SELF_REVIEW_FORBIDDEN`、**#9** 关批后 409 `BATCH_CLOSED`、**#10** `replayed:true`（三条均 `source: recorded`） |
| 逐目标与关批依据 | `batch-board`（`7296359b`）→ `closeDecision.targets`、`basisHash` |
| 验收档案 | `projects/batch-traceability/artifacts/BT-ACCEPT-01/acceptance-report.md` §5.4 |

**口径说明**：账本只记成功提交的操作——本链路三处 409／`replayed` 的 requestId 在 `operations` 表为 0 命中（该表仅 1 条 error_code 非空行，是另一条 `batch-accept-target`/`field-chain-accept-1`/`TASK_BINDING_UNAVAILABLE`，与本链路无关），audit 里也没有 reject/fail/conflict 阶段。因此这三处原始报文以 `chain2.json` 的 `recorded` 检查点为准；账本侧可复核的是 attempt `accepted`、submission/review/report 三行、`state=closed` 与关批决定的 `basisHash`。

## 边界

- 接单与提交确实由 `field-acceptance-exec` 完成；本文件只做登记与索引，不重复执行链路，也未改动批次账本。
- 写入范围仅 `projects/workbench-acceptance/`。
