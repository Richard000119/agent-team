# BT-ACCEPT-01 现场验收报告

- 验收时间：2026-11-29 02:23（旧世代留底） / 08:27（新世代验收）
- 宿主：DSH Desktop 0.7.0-rc.54 → **0.7.0-rc.59**（重启后 `/api/agent-team` 载入 18 个动作，缺失 0）
- 界面端口：重启后 `http://127.0.0.1:57944`（脚本当时选到 43127 是同进程裸 API 端口，回 401，已修脚本只认 200）
- 驱动：`plugin/dsh-agent-team/scripts/acceptance/field-acceptance.mjs`（`--phase seed|preflight|run|verify`）
- 原始数据：`evidence/field-run.json`（checkpoints + preRestart）、`evidence/restart-20261129-022342.log`、`evidence/restart-done.json`

## 一、重启是真的发生了

| 证据 | 内容 |
| --- | --- |
| 停止 | `[02:24:02] 停止 DSH Desktop（6 个进程，pid 37492,37968,40560,44520,47320,48056）` |
| 核对 | `[02:24:04] 停止后仍在运行：无` |
| 启动 | `[02:24:06] 启动 …\DSH Desktop.exe`，新进程起于 02:24:06 |
| 世代 | 启动器按 `.generations/desired.json` 把 junction 重指 `dsh-agent-team+0.7.0-rc.59+266b9badb20a` |
| 结果 | 重启前 7 个动作 / 缺 11 个 → 重启后 **18 个动作 / 缺 0 个** |

上一轮（02:21）重启失败的原因也定位了：脚本由 DSH 工具子进程拉起，`Stop-Process` 把自身进程树一起结束，日志停在「停止 DSH Desktop」那行。本轮改用 `Invoke-CimMethod Win32_Process Create` 拉起（父进程是 WMI 服务），不再连坐。这条写进了脚本头注释。

## 二、AC① 从原始批次逐目标定位派发、任务、产物、审核、回报与关批依据

真实下发（旧世代 rc.54，重启前留底）：

| 项 | 值 |
| --- | --- |
| 批次 | `9e28255c-3b58-482c-93fb-a199f25f4e75`「重启前留底 2026-11-28T18:23:00.284Z」 |
| 源工作区 | `95fc8c0e-60ab-4edc-8b66-ac265ac27e9a`（commander） |
| 目标 | `92ab26c6…` agent-team ／ `133ca73e…` DSH-rc4-acceptance-7de326d8 ／ `77e604b3…` projects |
| 派发回执 | `batch-dispatch-target` 200，attempt#1 **accepted**，operationId `04af7d8d-ed19-4334-b2cb-b14c2568687b`，commandId `fdab1bec-97ba-46a5-bc49-28f591e0b47c` |
| 未下发目标 | `133ca73e…` / `77e604b3…`：`bindingState: unbound`，看板提示 `batch-dispatch-target` |

新世代验收批次：

| 项 | 值 |
| --- | --- |
| 批次 | `c5db14d8-70cd-4b3c-a486-1b4d6c41d3df`「现场验收 2026-11-28T…Z」 |
| 派发 | 200，attempt#1 accepted，operationId `05979aac-618b-4330-a0c1-ec704611038b`，commandId `974b124f-1957-413f-8ed7-642224e57c78` |
| 看板 | `batch-board` 返回 3 目标、`scope: owner`、`visibleTargetCount 3` |
| 豁免后 | revision 4，目标 `77e604b3…` 的 waiver 可见，`guide.action = batch-close` |
| 目录 | `batch-list` 与 `batch-get` 一致（`inList: true`，state open，revision 4） |

`run` 12/12 通过，`verify` 7/7 通过。

## 三、AC② 运行中目标、未查证投递与豁免的提示与权限约束

- 未下发目标：看板给出 `guide.action = batch-dispatch-target` 与下一步说明；`bindingNote` 直接写「目标工作区没有项目指挥绑定」。
- 已派发未接单：`guide.action = batch-accept-target`；接收方必须有命令投递回执（`DISPATCH_EVIDENCE_REQUIRED`）。
- 未结算投递：`batch-close` 返回 409 `ATTEMPT_UNSETTLED`「目标 X、Y 仍有未结算的投递尝试；先查证结算，或显式豁免后再关批」；未知投递时 guide 强制先 `batch-reconcile`，并写明「未知不等于失败，不得换 requestId 重投」。
- 未回报/未豁免：`batch-close` 返回 409 `CLOSE_UNSETTLED`，实际报文：
  `目标 133ca73e-09ce-442f-acf8-eb5e104757a8（NO_SUBMISSION）、92ab26c6-5281-4d56-9cb8-3247acdde1db（NO_SUBMISSION） 还没有回报或豁免`
- 豁免：`batch-waive-target` 记录理由、范围（target/batch）、主体（owner）、时间，并在有未结算投递时保留 `pendingOperationId`；已回报的目标再豁免被拒 `WAIVE_NOT_NEEDED`。
- 权限：控制台 owner 可管理；登记的执行者/审核者按工作区授权判定（`assertExecutor` / `assertReviewer`）；非全批可见主体关批被拒 `MANAGE_ALL_REQUIRED`；自审被拒（见 §五边界）。

## 四、AC③ 实际回执、重启恢复与旧记录查询

| 检查 | 结果 |
| --- | --- |
| 重启后仍能读取重启前的批次 | PASS：`9e28255c…`，3 目标，revision 3 |
| 重启前的真实投递回执仍在 | PASS：attempt#1 accepted，operationId `04af7d8d…`，commandId `fdab1bec…` |
| 旧记录出现在批次目录里 | PASS：`batch-list` 含 `9e28255c…`（open，rev 3，3 目标） |
| 重启后仍能读取本轮批次 | PASS：`c5db14d8…`，revision 4 |
| 重启后豁免仍可查 | PASS：理由/范围/主体/时间齐全 |
| 重启后派发回执仍可查 | PASS：operationId `05979aac…` accepted |
| 宿主已换新世代 | PASS：0.7.0-rc.59，18 动作 |

账本文件：`.agent-team-manager/batch-traceability/batches.sqlite3`（SQLite，重启后同一文件读回同一批记录，说明没有内存态依赖）。

## 五、AC④ 一个真实任务展示验收 —— 已做到哪一步，边界在哪

真实链路的**前半段**已用真实宿主证明：建批 → 真实下发 → accepted 回执 → 看板 → 豁免 → 关批守卫 → 目录/明细一致。

**未能用真实任务跑完整条 `接单 → 提交 → 独立审核 → 回报 → 关批`**，原因在实现本身且是契约要求的：

1. `batch-accept-target` 必须由**目标工作区当前绑定的项目指挥会话**调用（`authorizeAcceptance`：`auth.kind === 'session'`、`slot === 'project-commander'`、`auth.workspaceId === target.workspaceId`，且 bindingId/revision/sessionId 三者与当前绑定一致，否则 `BINDING_STALE`）。
2. 控制台路由只解析到 owner 主体（`src/index.js:449` `resolveAuth: async (_body, call) => call?.caller ?? { kind: 'owner' }`），拿不到会话主体。
3. 三个验收目标里只有 `92ab26c6`（agent-team）有项目指挥绑定，绑定会话是 `session-6b0abaac-fcf8-4753-be63-51646edfce05`；另外两个目标 `bindingState: unbound`，派发直接 409 `ROLE_NOT_BOUND`。

因此真实“接单”必须由该会话的 Agent 主动执行；控制台强行代接单会被 `ASSOCIATION_FORBIDDEN` / `BINDING_STALE` 拒绝——这是 P0-1 就定下的身份约束，不是本次回归。

同一段链路的正确性由自动化用例覆盖：`test/batch-waive-close.test.js`（12 例）、`test/batch-board.test.js`（15 例）、`test/batch-board-guide.test.js`（13 例）、`test/batch-delivery.test.js`、`test/batch-draft.test.js`（15 例）、`test/batch-contract-parity.test.js`，批次组 73 例全绿；全量 `node test/run-suite.mjs --all` = **1190 tests / 1187 pass / 0 fail / 3 skip**。

要把真实链路补完，只需让 agent-team 的项目指挥会话执行一次接单（或在另外两个测试工作区先绑项目指挥），命令：

```
# 由绑定会话执行（会话内工具，不是控制台）
batch-accept-target  batchId=c5db14d8-70cd-4b3c-a486-1b4d6c41d3df
                     targetId=92ab26c6-5281-4d56-9cb8-3247acdde1db
                     expectedRevision=4  createTask={workspaceKey,taskId,title,team,role,acceptance}
```

接单后控制台 owner 可继续 `task-submit` → `task-review`（换主体）→ `batch-report-target` → `batch-close`。

## 六、本次顺带发现的既有问题（非阻断，交发布决策）

1. `test/acceptance-v2.test.js` T2-06 断言 `projects/workbench-v10/mappings.json` 的 `workspaceEnvironment.workspaceId` 为 D-1 冻结值；GUI 在本机新路径重跑会重写该文件（本次已 `git checkout --` 复原）。凡共享工作区带脏改动跑全量都会假失败，验收时应冻结工作树或独立 worktree。
2. 重启时若同进程另开裸 API 监听（如 43127），端口探测会把它当界面（回 401）。已修为只认 200。
3. `batch-board` 的“全批视角”里，若打开的是自己无权访问的目标，前端会落到「任务已不可用」而不是显式说明（reviewer O1）。

## 七、结论

- P1（BT-P1-01）与 P1 收口（豁免/关批）在真实宿主 rc.59 上可用：18 个动作全部加载，看板、产物索引、角色提示、豁免、关批守卫、旧记录查询均按契约行为。
- AC③ 三条硬证据（实际回执 / 重启恢复 / 旧记录）全部 PASS。
- AC④ 的完整“真实任务闭环”受身份约束限制，需要绑定会话执行接单；控制台侧一切可做的步骤均已实测通过。
