# 现场排查：总指挥无会话、只有下发没有回执、功能核对

- 时间：2026-11-29T11:40（Asia/Shanghai）
- 宿主：`http://127.0.0.1:49422`，`version 0.7.0-rc.59`
- 方法：只读——`roots.sqlite3` 与批次账本 `batches.sqlite3` 用 `mode=ro` 打开；宿主用 `scripts/gui-api-probe.mjs` 的 `hostClient` 走真实 `/api/agent-team`；会话文件按目录核对。本轮未写入任何运行时数据。

## 一、总指挥「没有会话」

**现象**：界面上的总指挥指向一个会话，但那个会话里没有对话；在 agent-team 页面上等于看不到总指挥。

**证据**

1. `roots.sqlite3` 的 `bindings` 只有一条总指挥：
   - `binding_id b2640a36-ee94-40bc-8ed8-23e2c819702e`，`slot overall-commander`，`scope *`，`session_id session-820b5059-7e97-44ec-8200-a2a5be2919e3`，`revision 1`
   - `value` 里 `"workspaceId":"95fc8c0e-60ab-4edc-8b66-ac265ac27e9a"`（即 `D:\06_personal\commander`，指挥站）
2. 该会话文件 `%APPDATA%\dsh-desktop\harness\sessions\--D-06_personal-commander--\session-820b5059-…` **只有 1 字节**（空会话；读取被宿主进程锁住，说明它确实开着）。对比同机其它绑定会话：`6b0abaac` 1.22MB、`bf41406d` 430KB、`a3e4db4a` 4.15MB。
3. 来源线索：`roots.sqlite3` 的 `operations` 里 820b5059 反复出现——首次是 2026-11-27 `ensure` 且 `mode:"existing"`（直接拿一个已存在的空会话当总指挥），随后 `project-commander` 与 `overall-commander` 反复 bind/unbind。像是早期在作者宿主上摆好的空壳被沿用。

**根因（两处，互相独立）**

- **显示作用域缺陷**：`src/index.js:1217`
  ```js
  overallCommander:commanderKnown ? slotRow(bindings.find(row=>row.slot==='overall-commander'&&row.workspaceId===id)) : null,
  ```
  总指挥恒按「绑定值里的 workspaceId 等于当前行」匹配。它的 `scope` 是 `*`（全局），却只在 `95fc8c0e` 那一行出现；`92ab26c6`（agent-team）行永远是 `null`。前端 `src/client.js:1089` `const overallRow = collabRows?.find(row => row.overallCommander)` 因此只能取到 `commander` 那一行——在 agent-team 页面上看起来「没有总指挥」。
- **空会话无提示**：会话是否为空的判定不存在，`modelState` 只反映模型选择，所以 1 字节的空会话照样显示「就绪」。

## 二、任务「只有下发，没有回执」

**证据（批次账本）**：5 个批次、11 个目标、**attempts 只有 4 条**，全部 `accepted`，且全部针对同一个目标 `92ab26c6`；其余 7 个目标从未产生 attempt。

| 批次 | 目标 | 状态 |
| --- | --- | --- |
| `7296359b` closed | `92ab26c6` | 全链路完成（提交/审核/回报/关批） |
| `fe58bc6f` closed | `92ab26c6` | 全链路完成 |
| `c5db14d8` open | `92ab26c6` | accepted，但接单意图无结果 → guide「接单结果未落定：先对账」 |
| `c5db14d8` open | `133ca73e` / `77e604b3` | 从未派发（后者已豁免） |
| `9e28255c` open | `92ab26c6` | accepted，无接单 → guide「接单：把已到达的指令关联成账本任务」 |
| `9e28255c` open | `133ca73e` / `77e604b3` | 从未派发 |
| `321b3c6f` open | `133ca73e` / `77e604b3` / `95fc8c0e` | 从未派发（`321b3c6f` 就是首次 seed，三目标全 409 `ROLE_NOT_BOUND`） |

**根因**

- **A. 目标工作区没有项目指挥**：`batch-dispatch-target` 经 `assertManage` 后要求 `live.commander`，没有就 409 `ROLE_NOT_BOUND`（已实测）。而 `roots.sqlite3` 里有 **6 条 `pc-ensure-*` 停在 `dispatching`**（`95fc8c0e`、`133ca73e`、`92ab26c6`×2、`77e604b3`、`77c79316`、`1e7c75b1`、`3fab41a7`），另有 1 条 `92ab26c6` 为 `unknown`——一次「一键为所有工作区建项目指挥」的批量动作没有结算，会话没建成、绑定也就没有。于是派发在 UI 上停在「未下发」。
- **B. 派发成功但没人接单**：`batch-dispatch-target` 只把指令投到目标会话，接单是另一动作。`9e28255c/92ab26c6` 就停在这一步。`c5db14d8/92ab26c6` 更早的一次接单用了已 `completed` 的 mission `workbench-v10`，被映射成 `TASK_BINDING_UNAVAILABLE`，留下「有意图、无结果」的半条记录。
- **C. 提示缺失（产品缺陷）**：`guideFor` 的派发/接单分支没有「目标工作区未绑定项目指挥」这一态，也不复述 `ROLE_NOT_BOUND`。用户看到的是「派发指令」「接单」，真实阻塞原因没有出现在看板上。

## 三、开发排期功能核对

**服务端动作**：`capabilities.batch.actions` 18 个齐全（`batch-create` … `batch-close`）。**账本里真跑过的**：

| 动作 | 次数 | 备注 |
| --- | --- | --- |
| `batch-create` | 5 | |
| `batch-dispatch-target` | 4 | 全部 accepted |
| `batch-accept-target` | 3 | 1 条 `needs-recovery`（mission completed 那次） |
| `task-submit` / `task-review` / `batch-report-target` | 2 / 2 / 2 | 两条链路 |
| `batch-close` | 2 | 含一次 `replayed:true` |
| `batch-waive-target` | 1 | |
| `principal-register` / `principal-revoke` | 1 / 1 | |

**只读接口本轮实测**：`batch-list`、`batch-board`、`batch-get`、`batch-artifacts`（`7296359b` → 1 个提交、`taskRef=ACC-FIELD-02`）、`batch-summary`（落盘 `…\.agent-team-manager\batch-traceability\reports\7296359b-…\summary.md`）均 200。

**从未在现场跑过**：`batch-reconcile`、`batch-attach-dispatch`、`batch-accept-reconcile`——只有单测，没有真实报文。

**已知读模型缺陷**：`batch-get` 的 `batch` 不含 `closeDecision`（只有 `batch-board` 有）；`batch-get` 的 `dispatch` 是数组、`batch-board` 是 `{status,attemptCount,lastAttempt}` 对象——同一实体两种形状，容易让调用方写错（验收时已经踩过一次）。

## 建议的修复顺序

1. **显示**：`src/index.js:1216-1217` 让 `scope:'*'` 的总指挥跨工作区呈现（或单独给全局字段），并在绑定行上区分「会话为空 / 会话不存在」。
2. **提示**：`guideFor` 增加「目标工作区未绑定项目指挥」分支（读 target 行的 `commander_binding_id/binding_state` + 实时会话），并把 `ROLE_NOT_BOUND` 作为该目标的阻塞原因展示；`batch-dispatch-target` 的失败码也应落到目标行上，而不是只回一次 409。
3. **数据**：6 条卡在 `dispatching` 的 `pc-ensure-*` 需要结算——同 operationId 重放 `workspaces-ensure`（同模型选择是幂等回放，会走 `reconcile`）或提供显式放弃入口；结算后再给缺指挥的工作区补绑，`c5db14d8` 的接单意图用 `batch-accept-reconcile` 收口。
4. **一致性**：`batch-get` 补 `closeDecision`，并统一 `dispatch` 形状。
