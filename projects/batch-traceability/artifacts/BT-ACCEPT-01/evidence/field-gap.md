# BT-ACCEPT-01 现场勘察（重启前）

采集时间：2026-11-29 01:57 (+08:00)
采集方式：`scripts/_probe-accept.mjs` 用宿主同款签名 cookie 直接打真实路由 `/api/agent-team`（不是夹具），因此下面是运行中 DSH 的真实应答。

## 1. 运行中的插件落后于分支

`GET /api/agent-team` → 200，`version: 0.7.0-rc.54`，能力表里只有

```
task-acceptance, observe, overview, attention, management-actions, project-context,
execution-details, p0-contract-v1, command-outcome, org-model, org-dispatch,
task-dispatch-status, task-dispatch-reconcile, task-dispatch,
batch-create, batch-dispatch-target, batch-get, batch-reconcile, batch-attach-dispatch
```

`batch.actions` 也停在 P0-2：

```
batch-create, batch-dispatch-target, batch-get, batch-reconcile,
batch-attach-dispatch, batch-accept-target, batch-accept-reconcile
```

缺 P0-3/P0-4/P1 的动作：`task-submit`、`task-review`、`batch-summary`、`batch-report-target`、`batch-waive-target`、`batch-close`、`batch-list`、`batch-board`、`batch-artifacts`。

实测三连（都返回 400 `INVALID_FIELD`，即旧层不认识这个动作）：

```
batch-list     -> 400 {"ok":false,"error":{"code":"INVALID_FIELD"}}
batch-board    -> 400 {"ok":false,"error":{"code":"INVALID_FIELD"}}
batch-summary  -> 400 {"ok":false,"error":{"code":"INVALID_FIELD"}}
```

分支现状：`codex/p1-board-index` / `2e25af3` / `dsh-agent-team@0.7.0-rc.58`。

结论：**当前分支无法在运行中的宿主里做现场验收**——交付、独审、回报、豁免、关批这半条链在跑着的版本里根本不存在。这不是代码问题，是装载问题。

## 2. 装载位点已定位（只读）

```
%APPDATA%\dsh-desktop\harness\profiles\desktop\node_modules\dsh-agent-team
  → Junction 到 ...\profiles\.generations\live\dsh-agent-team+0.7.0-rc.54+bf0151f345b6\node_modules\dsh-agent-team
```

已用 `npm.cmd pack` 打出候选包：`plugin/dsh-agent-team/dsh-agent-team-0.7.0-rc.58.tgz`（prepack 已跑 `node scripts/build.mjs`，`lib/client.js` 含 `BatchBoard`）。装进 profile 会生成新一代 generation，**必须重启 DSH 才加载**；我不能重启自己所在的会话。

## 3. 现场已确认可用的东西（重启后直接复用）

`collab-status` 真实返回了宿主注册表与指挥官绑定，例如：

```
95fc8c0e-…  commander                      D:\06_personal\commander           overallCommander  session-820b5059-… binding b2640a36-… rev 1 modelState ready
92ab26c6-…  agent-team                     D:\06_personal\agent-team          projectCommander  session-6b0abaac-… 
133ca73e-…  DSH-rc4-acceptance-7de326d8   …\Temp\DSH-rc4-acceptance-7de326d8 （无指挥官）
```

即：宿主里已经有带项目指挥官的工作区可作为真实派发目标，注册→绑定→派发→回执这条路走的是宿主真实服务，不是夹具。

## 4. 重启后要跑的三目标演练（一步一条命令）

1. `batch-create`（真实三目标）→ `batch-list` / `batch-board` 核对每行 `guide` 的下一步提示；
2. 目标 A 真实 `batch-dispatch-target`（拿到宿主 accepted 回执与 operationId），目标 B 保持未下发（看板应提示"需下发"），目标 C 走 `batch-waive-target` 并核对豁免理由与权限（非指挥主体应被 403）；
3. 目标 A 接单成真实任务 → 在真实工作区写 deliverables/evidence → `task-submit` → 独立主体 `task-review`（自审必须被拒）→ `batch-report-target` → `batch-summary` → `batch-close`；
4. 重启恢复：另起一个进程重读 `batch-get`/`batch-board`，与上一步的结果比对；
5. 旧记录查询：对旧版本留下的 operationId 走 `batch-reconcile`，确认"未知不等于失败"的查证路径，并确认查不到时的明确错误码。

## 5. 需要操作者做的一件事

装当前构建并重启 DSH（我不能重启自己所在的会话）。重启后我用一条命令按第 4 节跑完全程并把回执落成证据。
