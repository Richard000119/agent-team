# BT-ACCEPT-01 现场验收报告（第 3 版，补跑 AC④ 真实链路）

- 记录时间：2026-11-29 02:18–02:24（rc.54 留底 + 第一次重启）／08:26–08:33（rc.59 验收与复核）／09:17–09:18（AC④ 接单→提交→审核→回报→关批）
- 宿主：DSH Desktop `0.7.0-rc.54` → **`0.7.0-rc.59`**（重启后 `/api/agent-team` 载入 18 个动作，缺失 0）
- 驱动：`plugin/dsh-agent-team/scripts/acceptance/field-acceptance.mjs`（`--phase seed|preflight|run|verify`）；AC④ 链路用 `scripts/acceptance/_chain-*.mjs` 直接打真实路由
- 账本（绝对路径，SQLite + WAL）：`C:\Users\Administrator\AppData\Local\dsh-agent-team\.agent-team-manager\batch-traceability\batches.sqlite3`（写入主要落在 `-wal`）
- 证据：`evidence/field-run.json`（`preRestart` / `phaseRuns` / `verifyCheckpoints` / **`chain`**）、`evidence/preflight-rc54.txt`、`evidence/full-suite.log`

## 0. 与上一版的差异

第 2 版按第 1 次审核意见修订（引证、口径、检查点命名）。第 3 版只补一件事：**AC④ 的真实链路补跑**，并把 AC① 从「部分满足」升到「满足」。

| 项 | 第 2 版 | 第 3 版 |
| --- | --- | --- |
| AC① | 部分满足（账本 associations/submissions/reviews/reports 为空表） | **满足**：真实批次 `fe58bc6f` 里接单、提交、审核、回报、关批逐环有实例（§2.1） |
| AC④ | 未满足，交发布方裁决 | **满足**：真实任务 `ACC-FIELD-01` 走完 接单→提交→独立审核→回报→关批（§5） |
| AC② | 部分满足 | 部分满足，但补了一个真实 `batch-accept-reconcile` 提示实例（§3） |
| 改动 | — | 临时把项目指挥槽位改绑到验收会话，链路跑完立即改回原会话（§5.2） |

## 1. 重启事实链（不再混用日志）

| 时刻 | 事实 | 证据 |
| --- | --- | --- |
| 02:18 | 旧世代基线：`version=0.7.0-rc.54`，载入动作 7 个，缺 11 个，preflight exit 3 | `evidence/preflight-rc54.txt` |
| 02:24:02 | 停掉 6 个 DSH Desktop 进程（pid 37492,37968,40560,44520,47320,48056） | `evidence/restart-20261129-022342.log` L3 |
| 02:24:04 | 复查「停止后仍在运行：无」 | 同日志 L4 |
| 02:24:06 | 重新拉起 `DSH Desktop.exe` | 同日志 L5 |
| 02:24:16 | 端口探测选中 `43127`，该端口回 **401**（同进程裸 API），preflight 五次全失败 exit 3 | 同日志 L6–L28 |
| 08:26:32 | 对 `51195` 跑 preflight：`version=0.7.0-rc.59`，**18 个动作 / 缺失 0** | 本机实测（会话 m01229 附近） |
| 08:27:00 | 又发生一次重启：所有 DSH Desktop 进程 StartTime 均为 08:27:00–08:27:01，界面换到 `57944`；账本记录仍可读 | 进程表 + `field-run.json` verify 段 |
| 08:33 | 对 `57944` 再跑 preflight：`0.7.0-rc.59`、18 动作、缺 0 | `field-run.json` run 阶段第 1 条检查点 |

结论：换代是真的（7 → 18 个动作、版本号变化），但**不是** 02:23 那份日志自证的结果——那份日志只证明了进程被杀掉并重新拉起，而它自己的前置检查因为选错端口报了旧世代。端口选择已修（提交 `c6fac83`：只认 200，401 不算界面）。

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
| 审核 | `reviewId 7d1d34ad-c6e2-4e58-8d4d-788d749ed9af`，`approved`，审核主体 `owner:owner`，独立性 `distinct=true / verified=false` |
| 回报 | `reportId 27835785-e768-4730-9e4b-8534fbcd82c7`，rev 1，`reportHash 6e759148…`，`leftovers` 2 条 |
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
- 关批后写操作：409 `BATCH_CLOSED`（链路结束后重试 `task-submit` 得此码），读取与 `batch-summary` 仍 200。

**缺口**：`ATTEMPT_UNSETTLED`（投递未知）在真实批次里仍没有实例——要制造它得让投递卡在 `unknown`，本轮没有人为破坏投递。它由代码（`src/batch-service.js` 的 `ATTEMPT_UNSETTLED` 分支）与单测 `test/batch-waive-close.test.js`「未结算投递守卫」覆盖。

## 4. AC③ 实际回执、重启恢复与旧记录查询 —— **满足**

`verify` 7/7：

| 检查 | 结果 |
| --- | --- |
| 重启后仍能读取重启前的批次 | PASS `9e28255c…`，3 目标，rev 3 |
| 重启前的真实投递回执仍在 | PASS attempt#1 accepted，operationId `04af7d8d…`，commandId `fdab1bec…` |
| 旧记录出现在批次目录里 | PASS `batch-list` 含该批次（open，rev 3，3 目标） |
| 重启后仍能读取本轮批次 | PASS `c5db14d8…`，rev 4 |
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
| 5. 独立审核 | `task-review`（控制台 owner，rev 6，`approved`） | 200，`reviewId 7d1d34ad…`，`independence.distinct=true`、`verified=false`，rev 7 |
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
| 09:17:41 | 链路关批完成 | `fe58bc6f` rev 9 |
| 09:18:02 | `session-root-bind`（owner）改回 → `session-6b0abaac…` | 200，binding `c3f7d15d…`，rev 2 → **3** |

改绑前实测 `batch-accept-target` 403 `ASSOCIATION_FORBIDDEN`，改绑后 200；恢复后再读批次仍可读，说明绑定不改变账本。项目指挥回到原会话后，期间的旧动作可能遇到一次 `BINDING_STALE`，重新读取即可。

登记的执行主体 `field-acceptance-exec` 保留到本次审核结束，供复核者核对「提交主体 ≠ 审核主体」；结项后按 §7 撤销。

### 5.3 仍未做到的

- 审核主体是控制台 owner（`owner-peer`），独立性只到「主体键不同」，`verified=false`；要做到「宿主 LiveShare 已核验」需要另一条独立可核验的宿主主体，本轮没有。
- 一次失败的接单留在批次 `c5db14d8` 的目标 `92ab26c6` 上（intent 无 result，guide=`batch-accept-reconcile`），原因是当时选的 mission `workbench-v10` 已 completed；它被保留为「半途接单要对账」的真实样本，没有删账。
- 同一链路的自动化覆盖：`test/batch-waive-close.test.js` 12 例、`test/batch-board.test.js` 15 例、`test/batch-board-guide.test.js` 13 例、`test/batch-draft.test.js` 15 例、`test/batch-delivery.test.js`、`test/batch-contract-parity.test.js`，批次组 73 例全绿；全量 `node test/run-suite.mjs --all` = **1190 tests / 1187 pass / 0 fail / 3 skip**。

## 6. 代码与契约对照（行号按当前文件）

| 位置 | 内容 |
| --- | --- |
| `src/batch-service.js:591` | `authorizeAcceptance`：session + project-commander + workspaceId + binding 三元组 |
| `src/batch-service.js:150` / `:172` | `assertExecutor` / `assertReviewer`（owner 放行；会话须有稳定主体键：执行要 executor 授权，审核要 reviewer 授权或已核验宿主主体） |
| `src/batch-service.js:1565` | `batchWaiveTarget`：`MANAGEMENT_FORBIDDEN` / `BATCH_CLOSED` / `WAIVE_NOT_NEEDED` / `pendingOperationId` |
| `src/batch-service.js:1622` | `batchClose`：`MANAGE_ALL_REQUIRED` / `REVISION_CONFLICT` / `ADOPTION_MISMATCH` / `WAIVER_REQUIRED` / `ATTEMPT_UNSETTLED` / `CLOSE_UNSETTLED` |
| `src/batch-service.js:652` | `DISPATCH_EVIDENCE_REQUIRED`（接单必须有投递回执） |
| `src/batch-service.js:1025` 附近 | `SELF_REVIEW_FORBIDDEN`（同主体自审） |
| `src/batch-store.js:194` / `:415` | `waivers` 表定义 / `closeBatch`（写 close_decision + state + revision+1） |
| `src/batch-api.js:24-25` / `:86-109` | `batch-waive-target`、`batch-close` 的 FIELDS 与精确校验 |
| `src/index.js:449` | 控制台 `resolveAuth` 只给 owner 主体 |

## 7. 既有问题与收尾待办（非阻断）

1. `test/acceptance-v2.test.js` T2-06 断言 `projects/workbench-v10/mappings.json` 的 D-1 冻结 workspaceId；GUI 在本机重跑会重写该文件（本次已 `git checkout --` 复原）。带脏改动跑全量会假失败，验收应冻结工作树或用独立 worktree。
2. 同进程会同时开两个监听（界面端口 + 裸 API 端口回 401），重启脚本按 200 选端口，已修。
3. `batch-board` 全批视角下打开无权目标会落到「任务已不可用」，缺少显式说明（reviewer O1）。
4. 收尾待办：审核结束后撤销 `field-acceptance-exec` 主体（`principal-revoke`），避免执行授权长期留在验收会话上。
5. 收尾待办：批次 `c5db14d8` 的目标 `92ab26c6` 上留着一条半途接单的 intent（guide=`batch-accept-reconcile`）。它是真实样本，未删账；如果要把它结掉，由项目指挥跑一次 `batch-accept-reconcile` 并把结果写进该批次历史。
6. 现场验收任务 `ACC-FIELD-01` 落在 `projects/workbench-acceptance`，是演练任务，不应计入该项目的产品交付。

## 8. 结论

- **AC① 满足**（真实批次 `fe58bc6f` 的派发/任务/产物版本/审核/回报/关批依据逐环有实例）、**AC③ 满足**（7/7 跨重启读回）、**AC④ 满足**（真实任务 `ACC-FIELD-01` 走完接单→提交→独立审核→回报→关批，9/9 检查点）。
- **AC② 部分满足**：未下发、待接单、已豁免、接单半途失败（对账提示）、未回报关批、控制台越权、关批后只读都有真实实例；只剩「投递未知（`ATTEMPT_UNSETTLED`）」没有真实样本，由代码与单测覆盖。
- P1 与 P1 收口在真实宿主 rc.59 上可用：18 个动作全部加载，看板、产物索引、角色提示、豁免、关批守卫、旧记录查询行为与契约一致。
- 发布决策建议：P0/P1 功能面可按 rc.59 放行；发布说明里应写明两条边界——(a) 「投递未知」路径未在真实宿主演练过，(b) 独立性证据目前只到「主体键不同」，host-live-share 已核验级独立性仍待接入。
