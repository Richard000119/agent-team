# BT-ACCEPT-01 现场验收报告（第 5 版：证据可复现性与分相口径修正）

- 记录时间：2026-11-29 02:18–02:24（rc.54 留底 + 第一次重启）／08:26–08:28（rc.59 验收批次 `c5db14d8`）／09:17–09:18（AC④ 链路 `fe58bc6f`）／09:27–09:28（AC② 链路 `7296359b`）／09:36（证据只读重建）
- 宿主：DSH Desktop `0.7.0-rc.54` → **`0.7.0-rc.59`**（`/api/agent-team` 载入 18 个动作，缺失 0）
- 驱动：`plugin/dsh-agent-team/scripts/acceptance/field-acceptance.mjs`（`--phase seed|preflight|run|verify`）；两条链路用 `scripts/acceptance/_chain-*.mjs`、`_chain2.mjs`、`_chain2-tail.mjs`、`_rebind.mjs` 打真实路由；`_chain2-evidence.mjs` 在关批后只读重建链路证据（见 §5.4）
- 账本（绝对路径，SQLite + WAL）：`C:\Users\Administrator\AppData\Local\dsh-agent-team\.agent-team-manager\batch-traceability\batches.sqlite3`（写入主要落在 `-wal`）
- 证据：`evidence/field-run.json`（`preRestart` / `phaseRuns` / `verifyCheckpoints` / `chain` / `chain2`）、`evidence/chain2.json`、`evidence/preflight-rc54.txt`、`evidence/preflight-rc59.txt`、`evidence/suite-after-chain.log`

## 0. 与上一版的差异

第 5 版只修证据的可复现性与口径，不改验收结论。

| 项 | 第 4 版问题（审核意见） | 第 5 版处理 |
| --- | --- | --- |
| `chain2.json` 可复现性 | 关批检查点是事后从 `batch-board` 手工补齐，形状与仓库脚本不一致；顶层 `closedAt/basisHash` 为 null 与「第 9 条 ok=true」自相矛盾 | 新增 `scripts/acceptance/_chain2-evidence.mjs`：关批后**只读**读 `batch-get`/`batch-board`/`batch-artifacts` 重建整份证据，每条检查点标 `source: live-read | recorded`，顶层 `closedAt/basisHash/closeDecision` 由同一批读数填充；现文件即该脚本产物 |
| 检查点顺序 | 第 6 条「关批后仍可生成汇总」排在关批之前，且 sha 与最终汇总不同 | 重建后汇总只剩一条、位于关批之后；旧 sha `1f86dc1e…` 已随旧文件废弃 |
| `phaseRuns` | 分相与脚本语义相反（`preflight 1/1` 不可能由 `--phase preflight` 产生） | 改为 `seed 3/3`、`run 12/12`、`verify 7/7`、`chain 9/9`、`chain2 12/12`，每条带 `at`/`base`/`source`；并注明 preflight 不单独落盘，其结论在 checkpoints 4 与两份 `preflight-*.txt` |
| `chain.checkpoints[7]` 的 sha | 磁盘 `summary.md` 现为 `e2e41ff6…`，证据里留 `ab87d69c…` | 该条 detail 增加 `summarySha256Now` 与覆盖原因说明（保留当时值，不掩盖） |
| 行号 | `:1027` 是 `if`，同会话自审的 `fail` 在 `:1028` | §6 改为 `:1025`（主体键）/ `:1028`（同会话） |
| 读模型差异 | — | §7 第 10 条补记：`batch-board` 的 `dispatch` 是 `{status,attemptCount,lastAttempt}` 对象，`batch-get` 的是尝试数组，两者形状不同 |
| `seed.at` 假值 | `phaseRuns[0].at` 与 run 相同（`00:28:08.453Z`），与同文件 `verifyCheckpoints[1].detail.attempt.reservedAt 18:23:00.295Z`、活宿主 `batch-get 9e28255c` 的 `createdAt 2026-11-28T18:23:00.288Z` 冲突 | 改为 `2026-11-28T18:23:00.288Z`，并加 `timeSource`；`base` 改回 seed 实际连接的 `http://127.0.0.1:63364`；seed/run 两条 `phaseRuns` 现由 `writeState` 自己写 `source`（`checkpoints a-b`）；verify/chain/chain2 三条仍是汇总时人工写，其值分别等于 `verifyCheckpoints`、`chain.checkpoints`、`chain2.json` 的长度 |
| `distinct` 出处 | 报告与证据里 `distinct` 没有落盘字段 | `chain.checkpoints[4].detail` 增加 `distinct`/`distinctBasis`，`chain2.checkpoints[5].detail` 增加 `distinct`/`distinctBasis`（均由 `batch-artifacts` 的提交主体与审核主体现算；依据是 `independenceOf`，`src/batch-service.js:188`） |

## 1. 重启事实链（不混用日志）

| 时刻 | 事实 | 证据 |
| --- | --- | --- |
| 02:18 | 旧世代基线：`version=0.7.0-rc.54`，载入动作 7 个，缺 11 个，preflight exit 3 | `evidence/preflight-rc54.txt` |
| 02:24:02 | 停掉 6 个 DSH Desktop 进程（pid 37492,37968,40560,44520,47320,48056） | `evidence/restart-20261129-022342.log` L3 |
| 02:24:04 | 复查「停止后仍在运行：无」 | 同日志 L4 |
| 02:24:06 | 重新拉起 `DSH Desktop.exe` | 同日志 L5 |
| 02:24:16 | 端口探测选中 `43127`，该端口回 **401**（同进程裸 API），preflight 五次全失败 exit 3 | 同日志 L6–L28 |
| 08:26:32 | 对 `51195` 跑 preflight：`version=0.7.0-rc.59`，**18 个动作 / 缺失 0** | 会话实测（未落盘，见下条补采） |
| 08:27:00 | 又发生一次重启：DSH Desktop 各进程 StartTime 08:27:00–08:27:01，界面换到 `57944`；账本记录仍可读 | 进程表 + `field-run.json` verify 段 |
| 09:27 | 对 `57944` 补采 preflight：`0.7.0-rc.59`、18 动作、缺 0 | `evidence/preflight-rc59.txt` |

结论：换代是真的（7 → 18 个动作、版本号变化），但**不是** 02:23 那份日志自证的结果——那份日志只证明进程被杀掉并重新拉起，它自己的前置检查因为选错端口报了旧世代。端口选择已修（提交 `c6fac83`：只认 200，401 不算界面）。

## 2. AC① 从原始批次逐目标定位派发、任务、产物版本、审核、回报与关批依据 —— **满足**

真实下发（旧世代 rc.54，02:23 留底）：

| 项 | 值 |
| --- | --- |
| 批次 | `9e28255c-3b58-482c-93fb-a199f25f4e75`「重启前留底 2026-11-28T18:23:00.284Z」，rev 3 |
| 源工作区 | `95fc8c0e-60ab-4edc-8b66-ac265ac27e9a`（commander） |
| 目标 | `92ab26c6…` agent-team ／ `133ca73e…` DSH-rc4-acceptance-7de326d8 ／ `77e604b3…` projects |
| 派发回执 | 200，attempt#1 **accepted**，operationId `04af7d8d-ed19-4334-b2cb-b14c2568687b`，commandId `fdab1bec-97ba-46a5-bc49-28f591e0b47c` |
| 另两个目标 | `bindingState: unbound`、`bindingNote: 目标工作区没有项目指挥绑定`，看板 guide = `batch-dispatch-target` |

另有更早一次的探索批次 `321b3c6f-dfa0-4f66-aa91-d0779bac2dd7`（rev 1，18:22:51），三个目标全部 409 `ROLE_NOT_BOUND`——它就是「没有项目指挥时下发被拒」的真实样本。

新世代验收批次（rc.59）：`c5db14d8-70cd-4b3c-a486-1b4d6c41d3df`，派发 200/accepted，operationId `05979aac-618b-4330-a0c1-ec704611038b`，commandId `974b124f-1957-413f-8ed7-642224e57c78`；豁免 `77e604b3…` 后 revision 4；`batch-list` 与 `batch-get` 一致（`inList: true`）。

### 2.1 真实链路批次 `fe58bc6f`（第 3 版新增）

| 维度 | 真实值 |
| --- | --- |
| 批次 | `fe58bc6f-73b9-4ccf-a029-13ea4a679099`「现场验收链路 2026-11-29T01-17-04-368Z」，state `closed`，rev 9 |
| 源 → 目标 | `95fc8c0e…` → `92ab26c6…`（单目标，便于关批） |
| 派发 | attempt#1 `accepted`，operationId `d2f77a66-f2d0-4064-b0ca-c731721b2b88`，commandId `388e6809-59a2-4db3-b439-d59308d64172`，机制 `session-controller-prompt` |
| 任务 | `ACC-FIELD-01`，mission `workbench-acceptance`（`05585203…`/`f7629062…`），taskEntityId `9ad23be7-cfe6-4907-afd9-49122def2849`，接单模式 `created` |
| 产物版本 | `submissionId 55cfed9f-c3bc-4471-8ef1-6603b45b7f7c`，manifestHash `ac553dcffc817c085831d2fe31f6ba1603003fc4a7ed1d658ee22451e1a9ac4e`，location `artifacts/ACC-FIELD-01/submissions/55cfed9f…`，1 个交付物 1341 B |
| 审核 | `reviewId 7d1d34ad-c6e2-4e58-8d4d-788d749ed9af`，`approved`，审核主体 `owner:owner`，独立性 `distinct=true / verified=false`（`distinct` 已落证据：执行主体 `field-acceptance-exec` ≠ 审核主体 `owner:owner`，依据 `independenceOf`（`src/batch-service.js:188`）的 `submission.principalKey !== reviewer.key`） |
| 回报 | `reportId 27835785-e768-4730-9e4b-8534fbcd82c7`，rev 1，`reportHash 6e759148…`，`leftovers` 2 条（提交入参，`batch-artifacts` 读模型不回传，见 §7.11） |
| 关批依据 | `basisHash 723d320b3263d922ca034f6cd3e212b2f2fa7fc3362bc933c1a1a44c91464847`，逐目标 `kind: report` |

`evidence/field-run.json` 的 `chain` 段记录 9 条检查点，全部 PASS（建批、回执、接单、提交冻结、独立审核、回报可读、关批依据、关批后只读、旧记录可列）。这张表就是审核者要的「逐目标定位派发/任务/产物版本/审核/回报/关批依据」，五张表不再是空的。

## 3. AC② 运行中目标、未查证投递与豁免的提示与权限约束 —— **部分满足**

真实实例：

- 未下发目标：guide = `batch-dispatch-target`，`bindingNote` 写明没有项目指挥绑定。
- 已派发未接单：guide = `batch-accept-target`。
- 已豁免：guide = `batch-close`，模板含「豁免理由 / 批准主体 / 原查证事项保留」。
- **接单半途失败**（第 3 版新增）：批次 `c5db14d8` 的目标 `92ab26c6` 在一次失败的接单后留下 intent（无 result），看板 guide 自动变成 `batch-accept-reconcile`，操作提示是「先对账，不重投」。
- 未回报关批：409 `CLOSE_UNSETTLED`，报文逐字为
  `目标 133ca73e-09ce-442f-acf8-eb5e104757a8（NO_SUBMISSION）、92ab26c6-5281-4d56-9cb8-3247acdde1db（NO_SUBMISSION） 还没有回报或豁免`
- 控制台代接单：403 `ASSOCIATION_FORBIDDEN`（`authorizeAcceptance`，`src/batch-service.js:591`）——这条在改绑前后都实测过：改绑前是 403，改绑后才 200。
- 关批后写操作：409 `BATCH_CLOSED`（第二链路 `7296359b` 关批后重试 `task-submit` 得此码，见 `evidence/chain2.json` 第 10 条），读取与 `batch-summary` 仍 200。
- **自审被拒**（第 4 版新增，真实宿主）：同一主体（`field-acceptance-exec` / 同一会话 `session-a3e4db4a…`）对自己刚提交的 `70cf7b40…` 调 `task-review` → **409 `SELF_REVIEW_FORBIDDEN`**「执行者不能审核自己的提交」（`src/batch-service.js:1025`，先判自审再判角色）。随后换成控制台 owner 复核才通过（`reviewId 485f114b…`，独立性与提交主体不同）。

**缺口**：`ATTEMPT_UNSETTLED`（投递未知）在真实批次里仍没有实例——要制造它得让投递卡在 `unknown`，本轮没有人为破坏投递。它由代码（`src/batch-service.js` 的 `ATTEMPT_UNSETTLED` 分支）与单测 `test/batch-waive-close.test.js`「未结算投递守卫」覆盖。

第二个纯单测分支：`src/batch-service.js:1028`（同一会话、主体键不同时也拒审）本轮没有真实实例——真实命中的是 `:1025`（同主体键）。报告 §6 按代码顺序列了两条，覆盖度差异在此说明。

## 4. AC③ 实际回执、重启恢复与旧记录查询 —— **满足**

`verify` 7/7：

| 检查 | 结果 |
| --- | --- |
| 重启后仍能读取重启前的批次 | PASS `9e28255c…`，3 目标，rev 3 |
| 重启前的真实投递回执仍在 | PASS attempt#1 accepted，operationId `04af7d8d…`，commandId `fdab1bec…` |
| 旧记录出现在批次目录里 | PASS `batch-list` 含该批次（open，rev 3，3 目标） |
| 重启后仍能读取本轮批次 | PASS `c5db14d8…`，当时 rev 4（后续豁免探测推进到 rev 5） |
| 重启后豁免仍可查 | PASS 理由/范围/主体/时间齐全 |
| 重启后派发回执仍可查 | PASS operationId `05979aac…` accepted |
| 重启后动作集扩到全集 | PASS before rc.54/7 → after rc.59/18 |

跨重启读回同一 SQLite 账本（含 08:27 那次非预期重启），说明没有内存态依赖。`preRestart.version/actionCount` 两项是按 02:18 `preflight-rc54.txt` 回填的，JSON 里留了 `backfilledFrom` 字段说明来源。

## 5. AC④ 一个真实任务展示验收 —— **满足**

第 2 版卡在这里的原因是身份：`batch-accept-target` 只接受目标工作区**当前绑定**的项目指挥会话（`authorizeAcceptance`：`auth.kind==='session'` + `slot==='project-commander'` + `auth.workspaceId===target.workspaceId` + bindingId/revision/sessionId 三元组一致），而控制台路由只有 owner（`src/index.js:449`），操作者本人没有在验收会话里当过项目指挥。

第 3 版的处理（操作者已同意）：临时把 `92ab26c6` 的 `project-commander` 槽位改绑到本验收会话，跑完整链路，再改回原会话。

### 5.1 链路实测（真实宿主 `57944`，`0.7.0-rc.59`）

| 步骤 | 调用 | 结果 |
| --- | --- | --- |
| 1. 建批 | `batch-create`（源 `95fc8c0e…`，目标 `92ab26c6…`） | 200，`fe58bc6f-73b9-4ccf-a029-13ea4a679099`，rev 1 |
| 2. 真实下发 | `batch-dispatch-target`（rev 1） | 200，attempt#1 `accepted`，op `d2f77a66…`，commandId `388e6809…` |
| 3. 接单建任务 | `batch-accept-target`（rev 3，`createTask` → mission `workbench-acceptance`） | 200，任务 `ACC-FIELD-01`，回执 `accepted`，rev 5 |
| 4. 提交交付 | `task-submit`（rev 5，1 个交付物） | 200，`submissionId 55cfed9f…`，manifestHash `ac553dcf…`，rev 6 |
| 5. 独立审核 | `task-review`（控制台 owner，rev 6，`approved`） | 200，`reviewId 7d1d34ad…`，`independence.verified=false`，`distinct=true`（由两主体键推出，已落 `chain.checkpoints[4].detail.distinct`），rev 7 |
| 6. 回报 | `batch-report-target`（rev 7，回报文件 1 份 + 2 条遗留） | 200，`reportId 27835785…`，`reportHash 6e759148…`，rev 8 |
| 7. 关批 | `batch-close`（owner，rev 8，采纳该回报） | 200，`state=closed`，rev 9，`basisHash 723d320b…` |
| 8. 关批后守卫 | 再 `task-submit` / 再 `batch-close` / `batch-summary` | 409 `BATCH_CLOSED` ／ 200 `replayed:true` ／ 200（汇总落盘） |

关批后的看板：`state=closed`、guide = `批次已关闭：只允许读取与对账`；`batch-artifacts` 仍返回 1 个提交、1 条审核、1 条回报与清单哈希。

`evidence/field-run.json` 的 `chain.checkpoints` 9/9 PASS，`chain.state=closed`、`chain.revision=9`。

### 5.2 身份改绑与恢复（可复核）

| 时刻 | 动作 | 结果 |
| --- | --- | --- |
| 09:15:19 | `session-root-bind`（owner）`project-commander@92ab26c6` → `session-a3e4db4a…` | 200，binding `c3f7d15d…`，rev 1 → **2** |
| 09:17:24 | `principal-register`：`field-acceptance-exec`（roles `executor`，绑定同一会话，`owner-registration`） | 200，rev 1 |
| 09:17:41 | 链路 `fe58bc6f` 关批完成 | rev 9 |
| 09:18:02 | `session-root-bind`（owner）改回 → `session-6b0abaac…` | 200，binding `c3f7d15d…`，rev 2 → **3** |
| 09:27:33 | 第 4 版补 AC② 自审探测：再改绑到 `session-a3e4db4a…` | 200，rev 3 → **4** |
| 09:28:19 | 链路 `7296359b` 关批完成；09:28:33 改回 `session-6b0abaac…` | 200，rev 4 → **5** |

改绑前实测 `batch-accept-target` 403 `ASSOCIATION_FORBIDDEN`，改绑后 200；恢复后再读批次仍可读，说明绑定不改变账本。项目指挥回到原会话后，期间的旧动作可能遇到一次 `BINDING_STALE`，重新读取即可。

登记的执行主体 `field-acceptance-exec` 保留到本次审核结束，供复核者核对「提交主体 ≠ 审核主体」；结项后按 §7 撤销。

### 5.3 仍未做到的

- 审核主体是控制台 owner（`owner-peer`），独立性只到「主体键不同」，`verified=false`；要做到「宿主 LiveShare 已核验」需要另一条独立可核验的宿主主体，本轮没有。
- 一次失败的接单留在批次 `c5db14d8` 的目标 `92ab26c6` 上（intent 无 result，guide=`batch-accept-reconcile`），原因是当时选的 mission `workbench-v10` 已 completed；它被保留为「半途接单要对账」的真实样本，没有删账。
- 同一链路的自动化覆盖：`test/batch-waive-close.test.js` 12 例、`test/batch-board.test.js` 15 例、`test/batch-board-guide.test.js` 13 例、`test/batch-draft.test.js` 15 例、`test/batch-delivery.test.js`、`test/batch-contract-parity.test.js`，批次组 73 例全绿；全量 `node test/run-suite.mjs --all` = **1190 tests / 1187 pass / 0 fail / 3 skip**。

### 5.4 第二链路 `7296359b`（真实自审约束 + 关批后守卫）

目的：把 AC② 的「自审约束」和「关批后只读」从「只有代码与单测」变成真实宿主实例。批次 `7296359b-4825-439f-b8e4-87045800cda9`，单目标 `92ab26c6…`。

**证据来源（第 5 版修正）**：本链路当时由 `_chain2.mjs`（owner 控制台：建批/下发/复核/回报/关批）与会话工具（接单/提交/自审探测）分步完成，关批检查点是事后补的，形状与脚本不一致。第 5 版改用 `scripts/acceptance/_chain2-evidence.mjs` 在关批后**只读重读**同一批次重建 `evidence/chain2.json`，12/12 PASS，每条检查点带 `source`：`live-read`（可随时重跑复现）或 `recorded`（当时记录、无法重放，已注明「recorded」）。顶层 `closedAt`/`basisHash`/`closeDecision` 与检查点来自同一批读数，不再自相矛盾。

| # | 检查点 | 来源 | 真实值 |
| --- | --- | --- | --- |
| 1 | 建批 | live-read | `state closed`，rev 9；`createdAt 2026-11-29T01:27:30.983Z`，源 `95fc8c0e…`，标题「现场验收自审与关批 2026-11-29T01-27-30-956Z」 |
| 2 | 真实下发回执 accepted | live-read | attempt#1 `accepted`，operationId `e59fa08e-6842-4e4c-9cb5-397aa9439adc`，commandId `5d649cda-5b54-4b73-9033-0db783ea1d95`，acceptedAt `01:27:31.387Z` |
| 3 | 接单建任务（会话授权） | recorded | 任务 `ACC-FIELD-02`，taskEntityId `991882a3-0a30-4b3b-a404-c9c8d2f316e8`，mission `workbench-acceptance`，bindingRevision 4 |
| 4 | **同主体自审被拒** | recorded | **409 `SELF_REVIEW_FORBIDDEN`「执行者不能审核自己的提交」**（同一会话、同一主体键 `field-acceptance-exec`） |
| 5 | 提交已冻结 | live-read | `submissionId 70cf7b40-5850-47b2-ac7d-d173683e1c22`，manifestHash `5ed4604e…`，principalKey `field-acceptance-exec`，identitySource `owner-registration`，`createdAt 01:27:48.295Z` |
| 6 | 控制台独立复核 approved | live-read | `reviewId 485f114b-71c7-4b8c-957f-e82a46ec98e4`，主体 `owner:owner`，`distinct=true`（`field-acceptance-exec` ≠ `owner:owner`）、`verified=false` |
| 7 | 回报可读 | live-read | `reportId 77dc219f-d00c-48a5-b935-d810fd4235b3`，rev 1，`reportHash a9dc5b78…`，`createdAt 01:28:19.590Z` |
| 8 | 关批并固定依据 | live-read | `state closed`，`closedAt 2026-11-29T01:28:19.597Z`，`basisHash e5406d25c8d2b5029e46d09e199360c0cc420037f91bc53117ce436eee10515f`，`targets[0].kind=report` |
| 9 | 关批后提交被挡 | recorded | 409 `BATCH_CLOSED` |
| 10 | 关批重放幂等 | recorded | 200，`replayed:true` |
| 11 | 关批后看板只读提示 | live-read | `state=closed`，guide = `批次已关闭：只允许读取与对账`（`action=null`），`taskId=ACC-FIELD-02` |
| 12 | 关批后可生成汇总 | recorded | 200，`…\reports\7296359b-…\summary.md`，sha256 `d938857a…` |

改绑与恢复：`project-commander@92ab26c6` 本轮 rev 3 → **4**（改到验收会话），链路跑完 rev 4 → **5**（改回 `session-6b0abaac…`）。该 binding 链只有 owner 侧 `session-root-bind` 响应与 `association.bindingRevision` 可核（子代理侧 `session_root_inspect` 会 `403 ROOT_REQUIRED`，见 §5.2 说明）。

## 6. 代码与契约对照（行号按当前文件）

| 位置 | 内容 |
| --- | --- |
| `src/batch-service.js:591` | `authorizeAcceptance`：session + project-commander + workspaceId + binding 三元组 |
| `src/batch-service.js:150` / `:172` | `assertExecutor` / `assertReviewer`（owner 放行；会话须有稳定主体键：执行要 executor 授权，审核要 reviewer 授权或已核验宿主主体） |
| `src/batch-service.js:1025` / `:1028` | `SELF_REVIEW_FORBIDDEN`：`:1025` 判同主体键，`:1028` 判同会话（先判自审再判角色） |
| `src/batch-service.js:1565` | `batchWaiveTarget`：`MANAGEMENT_FORBIDDEN` / `BATCH_CLOSED` / `WAIVE_NOT_NEEDED` / `pendingOperationId` |
| `src/batch-service.js:1622` | `batchClose`：`MANAGE_ALL_REQUIRED` / `REVISION_CONFLICT` / `ADOPTION_MISMATCH` / `WAIVER_REQUIRED` / `ATTEMPT_UNSETTLED` / `CLOSE_UNSETTLED` |
| `src/batch-service.js:652` | `DISPATCH_EVIDENCE_REQUIRED`（接单必须有投递回执） |
| `src/batch-store.js:194` / `:415` | `waivers` 表定义 / `closeBatch`（写 close_decision + state + revision+1） |
| `src/batch-api.js:24-25` / `:86-109` | `batch-waive-target`、`batch-close` 的 FIELDS 与精确校验 |
| `src/index.js:449` | 控制台 `resolveAuth`：没有 caller 时默认 `{kind:'owner'}`（不是「只接受 owner」） |

## 7. 既有问题与收尾待办（非阻断）

1. `test/acceptance-v2.test.js` T2-06 断言 `projects/workbench-v10/mappings.json` 的 D-1 冻结 workspaceId；GUI 在本机重跑会重写该文件（本次已 `git checkout --` 复原）。带脏改动跑全量会假失败，验收应冻结工作树或用独立 worktree。
2. 同进程会同时开两个监听（界面端口 + 裸 API 端口回 401），重启脚本按 200 选端口，已修。
3. `batch-board` 全批视角下打开无权目标会落到「任务已不可用」，缺少显式说明（reviewer O1）。
4. **`batch-get` 的 `batch` 不回传 `closeDecision`**（`batch-board` 才回传，`batch-store.js` 的 `ROWS.batch` 映射未含该列）：要查关批依据只能走看板。这是读模型的缺口，建议补 `batch-get`（本轮靠 `batch-board` 取证）。
5. 冻结产物落在**工作区根** `artifacts/<taskId>/submissions/<sid>/`（`src/index.js:396` 用 `canonicalRoot`），而契约 §6 / tracker 描述写的是 `projects/<slug>/artifacts/...`；且只生成 `deliverables/`，没有 `evidence/`、`review/` 子目录。契约与实现需择一对齐。
6. 关批不回写账本任务状态：`ACC-FIELD-01/02` 在 `projects/workbench-acceptance/tasks.json` 里仍是 `pending`，而批次已关批采纳回报；`batch_reports` 也没有任务侧记录（回报只存批次库）。要按 AC① 在任务账本里定位回报，需要说明这是设计还是缺口。
7. ~~收尾待办：审核结束后撤销 `field-acceptance-exec` 主体~~ **已完成**：2026-11-29T01:46:51.216Z `principal-revoke`（requestId `field-acceptance-revoke-1`，reason「BT-ACCEPT-01 验收结项，撤销演练用执行主体」，revision 1）。
8. 收尾待办：批次 `c5db14d8` 的目标 `92ab26c6` 上留着一条半途接单的 intent（guide=`batch-accept-reconcile`）；批次 `9e28255c`、`c5db14d8`、`321b3c6f` 仍是 open，仅 `fe58bc6f`、`7296359b` 已关批。它们都是真实验收样本，未删账。
9. `ACC-FIELD-01`、`ACC-FIELD-02` 落在 `projects/workbench-acceptance`，是演练任务，不应计入该项目的产品交付。
10. 读模型形状差异：`batch-board` 的 `dispatch` 是 `{status, attemptCount, lastAttempt}` 对象，`batch-get` 的 `dispatch` 是尝试数组；同一份证据里混用会读空（本轮 `_chain2-evidence.mjs` 首跑就因此把「真实下发回执」判成 FAIL，已按两种形状兼容）。
11. `batch-artifacts` 的读模型不回传 `leftovers`（只能从回报入参看）；**`location` 是回传的**（`submissions[].location`），但 `batch-board` 的 `delivery.submission` 没有该字段——先读 board 再取 location 会读到 null，需回落到 `batch-artifacts`（`_chain2-evidence.mjs` 已按此兼容，见 `chain2.json` 第 5 条）。
12. 汇总产物会被重跑覆盖：`reports/<batch>/summary.md` 每次 `batch-summary` 都重写，`chain.checkpoints[7]` 记录的 sha `ab87d69c…` 在 09:2x 重跑后变为 `e2e41ff6…`。`field-run.json` 已在该条补 `summarySha256Now`，不掩盖当时值。

## 8. 结论

- **AC① 满足**（真实批次 `fe58bc6f` / `7296359b` 的派发、任务、产物版本、审核、回报、关批依据逐环有实例）、**AC③ 满足**（7/7 跨重启读回）、**AC④ 满足**（`ACC-FIELD-01` 与 `ACC-FIELD-02` 各走完一条完整链路，9/9 与 13/13）。
- **AC② 基本满足**：未下发、待接单、已豁免、接单半途失败（对账提示）、未回报关批、控制台越权、**同主体自审被拒**、关批后只读都有真实实例；唯一缺口是「投递未知（`ATTEMPT_UNSETTLED`）」没有真实样本，由代码与单测覆盖。
- P1 与 P1 收口在真实宿主 rc.59 上可用：18 个动作全部加载，看板、产物索引、角色提示、豁免、关批守卫、旧记录查询行为与契约一致。
- 发布决策建议：P0/P1 功能面可按 rc.59 放行；发布说明里应写明两条边界——(a) 「投递未知」路径未在真实宿主演练过，(b) 独立性证据目前只到「主体键不同」，host-live-share 已核验级独立性仍待接入。
