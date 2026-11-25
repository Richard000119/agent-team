# P4-011 D-3 — 单次真实模型调用：投递路径已验证，模型侧未完成

> 状态：**D-3 已执行**（用户 2026-11-25 明确授权动用唯一 1 次额度）。
> 裁定：**部分通过** —— 投递链路端到端验证通过；模型侧未产生结果，不得记为「闭环完成」。
> 额度：**已用 1 / 1**，无重试。

---

## 0. 一句话结论

宿主 HTTP **写入**路由与**模型投递**链路在真机上全部走通（catalog → task-source → prepare → confirm → status 全部 200），
`confirm` 被宿主接受并签发了 `dispatchId` 与 `childId`；但被派生的子会话
`4119ae10-deee-4b91-bb39-2bf29adedb59` **在宿主中不存在**（工作区投影无、owner 的 13 个后代中无、
harness sessions 目录无、任何 session projection 文件无引用），账本五态**零变化**。

因此 D-3 的诚实结论是契约预留的那一档：**「投递路径已验证、模型侧未完成」**。

---

## 1. 执行记录（按时间顺序，单次）

| 步骤 | action | HTTP | 结果 |
|---|---|---|---|
| 1 | `task-source` | 200 | `taskVersionToken = sha256:a6a5da29407637c2e27f5be48da3f757b0c0c328b6339ce1b1a4a6244ba1fb1e` |
| 2 | `prepare` | 200 | `previewId=0d386404-4a17-4f73-8291-a0fcff1a280d`，`previewHash=2f4a59ff…87e9a3` |
| 3 | **`confirm`** | **200** | **`dispatchId=c3e9bdd6-8dbd-4a8c-b497-3c8cf8c9a0a1`，`childId=4119ae10-deee-4b91-bb39-2bf29adedb59`** |
| 4 | `status` | 200 | `status='unknown'`，`hostRequestModel=null`，`verificationStatus='unavailable'`，`supplierExecution='unknown'` |

### 1.1 选择与绑定（全部为宿主返回值，非本地推测）

- **选择**：`{provider:'localhost', model:'MiniMax-M3'}` —— 即 P4-005 §5 唯一授权的路由。
  禁用路由 `qwen-token-plan-cn/deepseek-v4.1-flash` **未被使用**。
- **catalog**：`status='ready'`，`allowedRoutes` 含 `localhost/MiniMax-M3`；
  catalog 分组 `localhost` 内确有模型 id `MiniMax-M3`。
- **owner 根会话**：`session-849f01da-8d5a-4927-902b-65ad02d2a30e`
  （标题「MiniMax-M3迁移验收与修复完善」）。这是宿主 `overview` 动作认定的、
  属于工作区 `24730db3-5382-4239-b570-8ab946ad1bd5` 且被 `createHostReadAuth` 接受的会话。
- **mission / task**：`team-smoke` / `PROD-001`，身份
  `{missionId: dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57, generation: 2b5fb11a-7f2d-4ef8-bb0e-018c2b319348}`，
  task entity `1b280030-64f1-4eeb-b018-66b7db021662`。
- **prompt 是真的**：2098 字符，携带真实 `taskRef`、`project`（slug `team-smoke`）、
  真实 `task`（title / acceptance_criteria / artifacts / review_history）、真实 `goalText`；
  `promptHash = sha256:c03fe1417b918d095b2b7e66218a846938827d8e7253af4d45723c677d77fc59`。
- **sourceEvidence**：`bindingRevision=2`，三个来源文件 sha256 与仓库中实际文件一致
  （`project.json c3971dbe…`、`tasks.json fbba8355…`、`goal.md 241580e8…`）。

---

## 2. 已证明（PASS）

| # | 判据 | 证据 |
|---|---|---|
| 1 | 宿主写入路由可用 | `P4-011-host-write-route-probe.mjs` 5/5 PASS |
| 2 | 读取路由可用 | `P4-011-post-write-verify.mjs` 12 PASS / 0 FAIL |
| 3 | 12/12 mission 已登记 | `P4-011-d3-preflight.mjs` exit 0，`registered 12 / unregistered 0` |
| 4 | dispatch 全链路可达 | catalog→task-source→prepare→confirm→status 全部 200 |
| 5 | 授权模型确实被选中并回执 | `expected={provider:localhost,model:MiniMax-M3}` |
| 6 | 真实提示词构造成功 | 2098 字符真实任务载荷，`promptHash` 已固定 |
| 7 | confirm 被宿主接受并落库 | dispatch 记录 + occupancy 行写入 dispatch.sqlite3 |

---

## 3. 未证明 / 已证否（不得记为通过）

| # | 判据 | 观测 |
|---|---|---|
| 1 | 子会话已生成 | **证否**：宿主任何地方都没有 `4119ae10…` |
| 2 | 五态（指派→执行→提交→审核→验收）已跑通 | **证否**：账本 0 变化 |
| 3 | 模型侧产生回执 | **证否**：`status='unknown'`，`hostRequestModel=null` |
| 4 | 供应商真实执行可核验 | **证否**：`verificationStatus='unavailable'`，`supplierExecution='unknown'` |

### 3.1 四条独立取证路径（均为只读）

1. **工作区投影**：宿主 `overview` 返回该工作区 18 个会话，其中无 `4119ae10…`。
2. **owner 后代**：`agents` 动作返回 13 个后代，全部是既有 AgentTeams 成员（label 形如
   `agent-teams:workbench-v12-phase4-wiring:*`），activity 全部 `inactive`；无 `4119ae10…`。
3. **harness 会话目录**：`%APPDATA%\dsh-desktop\harness\sessions` 全树无以该 id 命名的目录/文件。
4. **session projection**：任何 `session_projcache/sessions/*.json` 都未引用该 id。

### 3.2 时间维度也已排除

分派时刻 `createdAt=1795575071429`（10:51:11）。此后宿主报告中 `lastEventTime ≥ 分派时刻` 的会话只有 2 个，
分别是本会话与另一会话，**均不是被派生的子会话**。故不存在「子会话以别的 id 生成」的可能。

### 3.3 账本零变化（分派前后 sha256 逐文件比对）

```
SAME    projects/team-smoke/project.json
SAME    projects/team-smoke/tasks.json
SAME    projects/team-smoke/goal.md
SAME    projects/team-smoke/events.jsonl
SAME    projects/team-smoke/decisions.json
SAME    .agent-team-workbench-p0/p0.sqlite3
changed = 0
```

---

## 4. 原因分析（区分「已定位」与「待查」）

### 4.1 已定位（源码级）

- **请求 id 冲突**：首次 `confirm` 复用 `prepare` 的 requestId ⇒ `REQUEST_ID_CONFLICT`。
  该异常抛在 `model-dispatch-store.js:38`（`recover()`），而 `adapter.dispatch()` 在
  `model-dispatch-api.js:52` 才被调用 ⇒ **该次失败未消耗模型额度**（事后核验：dispatch 表无记录、occupancy 为空）。
  改用独立 requestId 后第二次 `confirm` 才真正派发。**这是本次唯一的额度消耗点。**
- **回执永不落终态**：插件在 `confirm` 接受后**不再回写** dispatch 记录的 `status`。
  `model-dispatch-api.js` 中无任何 `store.update(...)` 调用 ⇒ 句柄永远停在 `'unknown'`，
  `hostRequestModel` 永远 `null`。**因此 `status` 字段不能作为成功判据**，它是设计缺口而非本次故障。

### 4.2 待查（需要宿主侧信息，当前不可得）

- **子会话为何未生成**：`ctx.subagents.startActivation(spec)` 返回后宿主未落地会话。
  宿主日志 `harness.log` 在分派窗口内被 rate-limit 丢弃大量消息
  （`dsh-desktop-log-bridge: dropped 145/159/204/166 message(s) over the rate limit`），
  **失败日志可能已被丢弃**。宿主核心在 `app.asar` 内，按项目边界不修改安装包，故未进一步取证。
- 可疑方向（**未验证，不作为结论**）：
  (a) 深度上限——`createHostDispatchContext` 取 `ctx.subagents.resolveMaxDepth()`，
      而 `AGENTS.md` 记载本安装为「一层子会话深度上限」；owner 已有 13 个 depth=1 后代，
      新派生 child 是否撞上深度/并发上限未知；
  (b) `provider:'spawn'` 后端在该宿主上是否真正可用；
  (c) `dispatchTimeoutMs=30000`（默认）下宿主是否在超时后静默丢弃。

### 4.3 一处需要更正的既往结论

P4-003 曾断言「宿主有真实子会话派生能力」（依据是 AgentTeams 成员本身即由 `subagent` 派生）。
该证据支持「DSH 的 `subagent` 工具可派生子会话」，但**不支持**「插件经 `ctx.subagents.startActivation`
的这条模型分派派生路径在真机上可用」。二者是不同的调用路径，本次后者证否。

---

## 5. 对 D-3 判定的最终裁定

| 项 | 裁定 |
|---|---|
| 投递路径（catalog→task-source→prepare→confirm→status） | ✅ **已验证** |
| 授权模型被选中并被宿主接受 | ✅ **已验证** |
| 真实任务提示词构造 | ✅ **已验证** |
| 子会话落地并执行 | ❌ **未发生** |
| 五态闭环 | ❌ **未发生** |
| 额度 | 1 / 1 已用，**未重试**（一次 REQUEST_ID_CONFLICT 不计额度，已由源码+库表双重证明） |

**综合：L-2 关闭；D-3 部分通过（投递已证、模型侧未成）；闭环尚未成立。**

按 P4-005 §3.2「1 次失败即停、不重试」，**本批不再发起第二次调用**。

---

## 6. 下一步建议（按代价排序，均需用户拍板）

1. **提高宿主日志保真度再复现**：`harness.log` 的 rate-limit 正在丢弃失败现场。
   调整日志级别/限额后重跑同一路径，才能拿到 `startActivation` 的真实报错。
   —— 但会触发第 2 次模型调用，需重新授权。
2. **在宿主侧做一次纯本地的派生探针**（不发模型请求）：直接调用 `ctx.subagents.startActivation`
   以一个极短提示词派生一个空子会话，验证「插件的这条派生路径本身」是否可用。
   **此路径不消耗模型额度**，可优先做。
3. **宿主重启后再验**：当前宿主 PID 18368 早于 L-12 部署，且日志能力受限；
   重启可能同时解决「新代码未生效」与「日志噪音」两个变量。**需用户操作，重启会终止本会话。**
4. **若 (2) 也证否**：说明 `ctx.subagents.startActivation` 在本安装上不可用，
   应回到「由 Commander 用 `subagent` 工具直接派生 Worker」的产品路径（AGENTS.md §4 的既定做法），
   而非继续在插件内推进模型分派。

---

## 7. 证据清单

| 文件 | 作用 |
|---|---|
| `tools/workbench-v11/reports/P4-011-d3-owner-probe.mjs` | 定位 owner 根会话 + 读 catalog（0 额度） |
| `tools/workbench-v11/reports/P4-011-d3-task-source-probe.mjs` | 摸清 `taskRef` / `choice` 真实字段（0 额度） |
| `tools/workbench-v11/reports/P4-011-d3-prepare.mjs` | 构造并保存 preview（0 额度） |
| `tools/workbench-v11/reports/P4-011-d3-confirm.mjs` | ★ 唯一 1 次真实调用（confirm） |
| `tools/workbench-v11/reports/P4-011-d3-verify-child.mjs` | 核验子会话是否落地 |
| `tools/workbench-v11/reports/P4-011-d3-find-child.mjs` | 在 owner 后代中核验子会话 |
| `tools/workbench-v11/reports/P4-011-d3-postmortem.mjs` | 四路取证 + 时间维度排除 |
| `tools/workbench-v11/reports/P4-011-d3-preflight.mjs` | D-3 前置条件（0 额度） |
| `tools/workbench-v11/reports/P4-011-host-write-route-probe.mjs` | 宿主写入路由 5/5 |
| `tools/workbench-v11/reports/P4-011-post-write-verify.mjs` | L-2 写入后 12 项复验 |

## 8. 关键标识（供复现）

```
owner root session   session-849f01da-8d5a-4927-902b-65ad02d2a30e
workspaceId          24730db3-5382-4239-b570-8ab946ad1bd5
workspaceKey         9fb74ca6-2831-495b-aa4f-3453710a44cd
missionId            dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57
missionGeneration    2b5fb11a-7f2d-4ef8-bb0e-018c2b319348
taskEntityId         1b280030-64f1-4eeb-b018-66b7db021662
taskId               PROD-001
dispatchId           c3e9bdd6-8dbd-4a8c-b497-3c8cf8c9a0a1
childId (未落地)      4119ae10-deee-4b91-bb39-2bf29adedb59
prepare requestId    d3-9c1f5a20-7e4d-4b83-a6c9-2f05b7e14d68
confirm requestId    d3-b4708e31-6a29-4c57-8d10-9e3c62a70b15
taskVersionToken     sha256:a6a5da29407637c2e27f5be48da3f757b0c0c328b6339ce1b1a4a6244ba1fb1e
previewId            0d386404-4a17-4f73-8291-a0fcff1a280d
previewHash          2f4a59ff327b6a5c6320e140ddbd8c68d020242ae0bbbee9a7ffeac88587e9a3
promptHash           sha256:c03fe1417b918d095b2b7e66218a846938827d8e7253af4d45723c677d77fc59
```
