# BT-ACCEPT-01 现场验收报告（第 2 版，按审核意见修订）

- 记录时间：2026-11-29 02:18–02:24（rc.54 留底 + 第一次重启）／08:26–08:33（rc.59 验收与复核）
- 宿主：DSH Desktop `0.7.0-rc.54` → **`0.7.0-rc.59`**（重启后 `/api/agent-team` 载入 18 个动作，缺失 0）
- 驱动：`plugin/dsh-agent-team/scripts/acceptance/field-acceptance.mjs`（`--phase seed|preflight|run|verify`）
- 账本（绝对路径，SQLite + WAL）：`C:\Users\Administrator\AppData\Local\dsh-agent-team\.agent-team-manager\batch-traceability\batches.sqlite3`（写入主要落在 `-wal`）

## 0. 与第 1 版的差异（审核改动点）

| 审核意见 | 处理 |
| --- | --- |
| §一 引错重启日志 | 重写：02:23 那次日志只能证明「杀进程 + 重新拉起」，它自己的 preflight 选到 401 端口后 exit=3。换代证据改用 `preflight-rc54.txt`（7 动作）与重启后 preflight（18 动作）。 |
| verify 的换代断言语义为空 | 改成对比重启前留底的动作集：before rc.54/7 → after rc.59/18，并把 `version/actionCount` 写进 `preRestart`。 |
| 数字对不上 | 报告统一按阶段写：seed 3/3、run 12/12、verify 7/7；`field-run.json` 的 `checkpoints` 是 seed+run 累计 15，verify 另有 `verifyCheckpoints` 7 条。 |
| 「自审被拒」名不副实 | 实际返回 404 `SUBMISSION_NOT_FOUND`，已把该检查点改名为「审核入口守卫：无提交时审核被挡」，并写明自审同主体判定由单测覆盖。 |
| AC①/AC④ 表述需降级 | AC① 降为部分满足（真实账本的 associations/submissions/reviews/reports/principals 为空表）；**AC④ 明确写「未满足」**，交发布方裁决。 |
| 小项 | 补第三个批次 `321b3c6f`、绝对账本路径与 WAL、代码行号按当前文件更正。 |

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

## 2. AC① 从原始批次逐目标定位派发、任务、产物版本、审核、回报与关批依据 —— **部分满足**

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

**缺口（审核实测）**：真实账本里 `associations` / `submissions` / `reviews` / `reports` / `principals` 五张表为空，`operations` 只有 `batch-create×3`、`batch-dispatch-target×2`、`batch-waive-target×1`。也就是说「任务、产物版本、审核、回报、关批依据」在真实批次里**零实例**，只有派发与守卫是真跑通的。这一段由自动化用例覆盖（见 §5），不算验收通过。

## 3. AC② 运行中目标、未查证投递与豁免的提示与权限约束 —— **部分满足**

真实实例：

- 未下发目标：guide = `batch-dispatch-target`，`bindingNote` 写明没有项目指挥绑定。
- 已派发未接单：guide = `batch-accept-target`。
- 已豁免：guide = `batch-close`，模板含「豁免理由 / 批准主体 / 原查证事项保留」。
- 未回报关批：409 `CLOSE_UNSETTLED`，报文逐字为
  `目标 133ca73e-09ce-442f-acf8-eb5e104757a8（NO_SUBMISSION）、92ab26c6-5281-4d56-9cb8-3247acdde1db（NO_SUBMISSION） 还没有回报或豁免`
- 控制台代接单：403 `ASSOCIATION_FORBIDDEN`（`authorizeAcceptance`，`src/batch-service.js:591`）。

**缺口**：`ATTEMPT_UNSETTLED`（未查证投递）与 `batch-reconcile` 提示在真实批次里没有实例——本轮没有人为制造「投递未知」，只有代码（`src/batch-service.js` 中 `ATTEMPT_UNSETTLED` 分支）与单测（`test/batch-waive-close.test.js` 的未结算投递用例）。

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

## 5. AC④ 一个真实任务展示验收 —— **未满足（交发布方裁决）**

真实宿主上跑通的是：建批 → 真实下发 → accepted 回执 → 看板 → 豁免 → 关批守卫 → 目录/明细一致。

未跑通的是：接单 → 提交 → 独立审核 → 回报 → 关批（真实账本对应表为空）。

原因写在实现里、也是契约 §7.1 要求的：

1. `batch-accept-target` 必须由目标工作区当前绑定的项目指挥会话调用（`authorizeAcceptance`：`auth.kind === 'session'`、`slot === 'project-commander'`、`auth.workspaceId === target.workspaceId`，且 bindingId/revision/sessionId 与当前绑定一致，否则 `BINDING_STALE`）。
2. 控制台路由只解析 owner 主体（`src/index.js:449`）。
3. 三个验收目标里只有 `92ab26c6`（agent-team）有绑定，绑定会话 `session-6b0abaac-fcf8-4753-be63-51646edfce05`；另外两个未绑定，派发直接 409 `ROLE_NOT_BOUND`。

要补完这条链路，需要该会话的 Agent 主动执行一次接单（或先给另外两个测试工作区绑项目指挥）：

```
batch-accept-target  batchId=c5db14d8-70cd-4b3c-a486-1b4d6c41d3df
                     targetId=92ab26c6-5281-4d56-9cb8-3247acdde1db
                     expectedRevision=4  createTask={workspaceKey,taskId,title,team,role,acceptance}
```

接单之后控制台 owner 可以继续 `task-submit` → `task-review`（换主体）→ `batch-report-target` → `batch-close`。

同一链路的正确性证据：`test/batch-waive-close.test.js` 12 例、`test/batch-board.test.js` 15 例、`test/batch-board-guide.test.js` 13 例、`test/batch-draft.test.js` 15 例、`test/batch-delivery.test.js`、`test/batch-contract-parity.test.js`，批次组 73 例全绿；全量 `node test/run-suite.mjs --all` = **1190 tests / 1187 pass / 0 fail / 3 skip**（审核者与作者各自跑过，数字一致）。

## 6. 代码与契约对照（行号按当前文件）

| 位置 | 内容 |
| --- | --- |
| `src/batch-service.js:591` | `authorizeAcceptance`：session + project-commander + workspaceId + binding 三元组 |
| `src/batch-service.js:138` / `:156` | `assertExecutor` / `assertReviewer`（owner 放行，登记主体按工作区授权） |
| `src/batch-service.js:1565` | `batchWaiveTarget`：`MANAGEMENT_FORBIDDEN` / `BATCH_CLOSED` / `WAIVE_NOT_NEEDED` / `pendingOperationId` |
| `src/batch-service.js:1622` | `batchClose`：`MANAGE_ALL_REQUIRED` / `REVISION_CONFLICT` / `ADOPTION_MISMATCH` / `WAIVER_REQUIRED` / `ATTEMPT_UNSETTLED` / `CLOSE_UNSETTLED` |
| `src/batch-service.js:652` | `DISPATCH_EVIDENCE_REQUIRED`（接单必须有投递回执） |
| `src/batch-service.js:1025` 附近 | `SELF_REVIEW_FORBIDDEN`（同主体自审） |
| `src/batch-store.js:194` / `:415` | `waivers` 表定义 / `closeBatch`（写 close_decision + state + revision+1） |
| `src/batch-api.js:24-25` / `:86-109` | `batch-waive-target`、`batch-close` 的 FIELDS 与精确校验 |
| `src/index.js:449` | 控制台 `resolveAuth` 只给 owner 主体 |

## 7. 既有问题（非阻断）

1. `test/acceptance-v2.test.js` T2-06 断言 `projects/workbench-v10/mappings.json` 的 D-1 冻结 workspaceId；GUI 在本机重跑会重写该文件（本次已 `git checkout --` 复原）。带脏改动跑全量会假失败，验收应冻结工作树或用独立 worktree。
2. 同进程会同时开两个监听（界面端口 + 裸 API 端口回 401），重启脚本按 200 选端口，已修。
3. `batch-board` 全批视角下打开无权目标会落到「任务已不可用」，缺少显式说明（reviewer O1）。

## 8. 结论

- AC③ 满足；AC①、AC② 部分满足（真实实例只到派发/豁免/守卫，任务与回报链零实例）；**AC④ 未满足**。
- P1 与 P1 收口在真实宿主 rc.59 上可用：18 个动作全部加载，看板、产物索引、角色提示、豁免、关批守卫、旧记录查询行为与契约一致。
- 是否放行发布、是否接受「身份约束下由绑定会话补跑接单」作为 AC④ 的补救路径，由发布方裁决。
