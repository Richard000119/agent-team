# V06-CAP-001 Agent 能力字段、负载与历史成功率来源调研（rev.3）

- 任务：V06-CAP-001（engineering / architect）
- 执行标签：`V06-CAP-001-architect-lane2`
- 性质：**只读调研**。未修改 `plugin/dsh-agent-team/src` 任何文件，未改宿主配置/app.asar，未重启 DSH，未向任何真实会话发送指令，未触碰 `projects/workbench-live-readonly`，未 git add/commit。
- 本版：**rev.3**，针对 rev.2 窄幅复审（`reports/v06-cap-001-review-r2.md`，reviewer `V06-CAP-001-reviewer-lane2r`）的 **A14 单一阻断项 + 4 条顺手建议**做窄幅修订；B10/H3、B5、B4、账本数字、apiShape、缺席扫描、supersedes、artifact_index 均按复审结论保持不动。
- 说明：只写本次亲自复核过的结论；复核不到的写 `unknown`，不用推断顶替实测。行号约定：`name` 行 / `declaration` 行 / `signature` 行分别注明；preset 成员行号一律给 **name 行**（kind 行少 1）。

## 0. rev.3 修订对照（本次窄幅复审，逐条映射）

| 复审条目 | rev.2 的错误 | rev.3 的写法 | 新证据（name 行 / declaration 行） |
|---|---|---|---|
| §2.1 / 清单 1 | 「`agentPresets.list()` 返回 `id/isDefault/name/description/broken`」 | `list(): Promise<AgentPreset[]>`；`AgentPreset = {id, name?, description?, order?, broken?}` ——**无 `isDefault`、有 `order`** | registry `typert.host.js:187`（name）/:188（signature）；`:292`（name）/:293（declaration） |
| §2.1 后半 / 清单 1 | 把 `isDefault` 归给 `list()` | `isDefault` 在**另一层**：`AgentPresetRow`（`:316` name /`:317` decl）由 `remoteExportList()`（`:194` name /`:195` signature，wire `agentPresets/list`）返回的 `AgentPresetRoster`（`:312` name /`:313` decl = `{presets: AgentPresetRow[]}`）提供；`AgentPresetComposition`（`:296` name /`:297` decl）也含 `isDefault`，由 `compositionInventory()` 提供。**两条链路分开写** | 同上 |
| §2.2 / 清单 2 | 「组合行经 `inspectCompositions()/compositionInventory()`，行=`entryId/moduleName/enabled/condition/fiberState`」 | `inspectCompositions(): AgentPresetInspection[]`（`:180` name）＝ `{id, modules[{moduleName, baseUrl?, useHostBase}], leakedServices[]}`（`:308` name /`:309` decl）；**`entryId/moduleName/enabled/condition/fiberState` 只属于 `compositionInventory()`**（`:264` name /`:265` signature）返回的 `AgentPresetCompositionRow`（`:300` name /`:301` decl） | 同左 |
| §2.3 / 清单 3 | A14 引 `:161,186,207,179,263`，其中 186/207/179/263 是 **kind 行**；`composedPreset` 写 228 | 全部改 **name 行**：key `:161`、`list` `:187`、`readDocument` `:208`、`inspectCompositions` `:180`、`compositionInventory` `:264`、`composedPreset` `:229`（kind 行分别为 186/207/179/263/228） | 探针 `services.agentPresets.members[].name_line`（本次已修正行号计算并把 `kind_line` 一并输出） |
| §5.1 / 清单 4 | 未提 `ctx.agents` 注册表 | 补 `dsh-agent/lib/types/index.js`：`AgentRegistry`（`:33`）、`get`（`:351`）、`isOwnedBy`（`:362`）、`list`（`:369`，doc 明写 "All live agents, in registration order"）、`roots`（`:378`，doc "All live top-level agents"）、default（`:469`）→ **live 计数可派生**；**H2 缩窄为 capacity/queued/manager slots** | 探针新增 target（sha `cc5de4b1…`，22357B） |
| §5.2 / 清单 5 | `load.hasProgressingDescendants` 未标阻塞 | 加 `blocking:true`（`waitForChildren` 是 join，会等待） | `typert.host.js:207` |
| §5.3 | `generated_at=18:44:00` 早于文件 mtime=18:43:18？实为晚于但未说明 | `generated_at` 改为本次实际封版时刻（≥ 两文件 mtime），并在 evidence 加 `generated_at_basis` 说明 | §9、evidence `generated_at_basis` |
| §4 / 清单 5 | 「自校验」口径不清 | 明确：自校验只针对 `artifact_index` 里 **4 个被引用产物**；**evidence.json 不列自身 sha**，不做自证 | evidence `self_check` |
| §3 备注 | 账本数字随时点增长未强调 | 增加「账本数字随审核增长，均标注采样时点」：本文 18:37:46 = 25 条（16/9），复审 18:47:39 = 26 条（16/10），差额为 V06-RUN-001 18:40:37 退回记录 | §7 |

### rev.2 修订记录（已通过，保留备查）

| 复审条目 | 原结论（rev.1） | rev.2 结论 |
|---|---|---|
| 3.1 | `subagent/start\|end` 载荷未声明 / unknown | 载荷已声明且运行期可得（`api-catalog.js:7804,7808,7812,7820,7840,7843-7844`；`lifecycle.js:47,48,52,54-58`）；缺的是持久/可查询 outcome 投影 |
| 3.2 | `SubagentRuntime` 只有 7 个方法 | 15 条目 / 14 唯一名（`typert.host.js:186…284`）；仍无占用计数器 |
| 3.3 | 预设内容不可得 | per-agent 语义能力不可得；preset 组合可读（本 rev.3 修正其字段归属） |
| 3.4 | Run 绑定不可得 | B4a task ID 不可得 / B4b Run ID 运行期可得不持久 |
| 3.5 | 单标签最多 3 条 | 最多 4 条（MODEL-003），总数带采样时点 |
| 3.6 | A4/L5/扫描面 | A4 unknown 走 diagnostics；L5 无权威计数器；扫描 72 文件 / 7 根目录 |

## 0.1 结论摘要（rev.3）

1. **能力字段分两层。** per-agent **语义能力**（技能、擅长任务、能力分类、有效工具集）**不可得**；**preset 组合可读**，但要按三条不同链路区分：
   - `agentPresets.list(): AgentPreset[]` → `{id, name?, description?, order?, broken?}`（**preset 元数据，无 isDefault**）；
   - `agentPresets.remoteExportList(): AgentPresetRoster` → `{presets: AgentPresetRow[]}`，`AgentPresetRow={id, isDefault, name?, description?, broken?}`（wire 名 `agentPresets/list`）；
   - `agentPresets.compositionInventory(): AgentPresetComposition[]` → `{id, name?, isDefault, broken?, rows[]}`，`rows: AgentPresetCompositionRow={entryId, moduleName, enabled, condition?, fiberState?}`（**组合行的唯一来源**）；
   - `agentPresets.inspectCompositions(): AgentPresetInspection[]` → `{id, modules[{moduleName, baseUrl?, useHostBase}], leakedServices[]}`（模块/泄漏服务视图，**不是**组合行）。
   **组合 ≠ 语义能力**，不得由 preset 名或模块名推断"会什么"。
2. **负载：有权威 live 注册表，但没有占用/排队计数器。** `AgentRegistry`（`dsh-agent/lib/types/index.js:33`）的 `list()` 明写 "All live agents, in registration order"、`roots()` "All live top-level agents"，`get/isOwnedBy` 可按 id/owner 取；因此 **live Agent 计数可派生**（非专用计数器）。缺口缩窄为 **capacity / queued / manager slots**（`maxActiveSubagents` 只是 volatile 上限，默认 8；`waitForChildren` 是 boolean join）。
3. **历史成功率只能到 assignee 标签粒度**；账本数字随审核增长，引用必须带采样时点：本文 18:37:46 = 25 条（16 通过/9 退回），复审 18:47:39 = 26 条（16/10），差额是 V06-RUN-001 在 18:40:37 的退回记录。**23/25/26 条都不足以做统计结论**（单标签最多 4 条）。
4. **Run 维度可用但不能当任务成功率**：`runId/stopReason` 运行期可得、不持久、按 activation 结算。
5. **分配建议边界不变**：只能按 `mode/label/agentPreset/preset 组合/route/activity/live 与 running 计数/标签级账本/最近 run 结果` 排序；不能按"能力匹配"或"成功率择优"。

## 1. 方法与证据分级

| 级别 | 含义 | 复现方式 |
|---|---|---|
| **M** 宿主契约实测 | 探针直接解析安装包 `app.asar`，读出类型声明、服务成员清单、实现源码 | `C:\nvm4w\nodejs\node.exe artifacts\V06-CAP-001-probe.mjs`（§9） |
| **R** 运行实测 | 用假 ctx 调**安装副本**插件的真实路由处理函数，得到 HTTP 200 与逐字段键名 | 同一探针第二段 `apiShape` |
| **C** 调用点代码 | 读源码确认字段如何拼装/消费 | 文件路径 + 行号 + sha |
| **L** 账本实测 | 解析 `projects/**/tasks.json` 统计 | §9 命令 4 |
| **U** unknown | 本次没有拿到可复现证据 | 显式标注（§10） |

边界（影响结论适用范围）：

- **路由需 owner 凭据**：匿名 `GET http://127.0.0.1:43129/api/agent-team` 返回 **HTTP 401**（2026-11-20T18:20:19+08:00）。本车道不取凭据、不向真实会话发指令，故**无真实会话响应样本**；§2.2 的 R 级证据只用注入式假 ctx（与 `test/host.test.js:17-26` 同款）。
- **运行副本 ≠ 工作树**：安装副本 `src/index.js` sha256=`126d4d82…`（10284B）≠ 工作树 `de3f3697…`（16016B，另一车道于 18:36:13 提交）；两者 `getAgents` 逻辑逐字相同。涉 `src/index.js` 行号以安装副本为准。
- **宿主版本只记不判**：结论绑定本次解析的 asar（369424689B，探针 2026-11-20T18:52:01+08:00 采样）。

## 2. 现有 API 实际返回的字段

### 2.1 宿主 `ctx.subagents.listDescendants(rootSessionId)` 的行契约（M）

来源：`@deepseek-ai/dsh-subagent/lib/types/list-children.js`（sha `df570fd2…`）、`lib/typert.host.js`（sha `58e34812…`）、`lib/types/catalog.js`（sha `d0486f6f…`）。

- 子行：`list-children.js:146` 剥掉 `createdAt`；`:148` 写 `kind:'child', parentId, depth`；`:149` 写 `activity: sessions.get(entry.id) === undefined ? 'inactive' : 'running'`；`:150` 写 `hasChildren`。
- **`mode==='unknown'` 不会成为 `agents[]` 行**：`list-children.js:142-144` 把它推进 `diagnostic`（`reason:'unsupported'`）。
- 诊断行：`:139`（`corrupt|unavailable`）、`:143`（`unsupported`）。
- 类型：`typert.host.js:836`（name 行）`SubagentCatalogRow = {id, activity:'running'|'inactive'} & ({mode:'one-shot',label?} | {mode:'external',label?} | {mode:'continuable',label})`；`:840`（name 行）`SubagentDescendantListEntry`；`:828`（name 行）`SubagentCatalogEntry`；方法签名 `:242-250`。
- 目录来源：`catalog.js:11-32`（四分支 zod）、`:60-67` 折叠 `{id, createdAt, ...descriptor}`。**没有**能力/模型/任务/成功率字段。

### 2.2 本插件 `POST /api/agent-team {action:'agents'}` 实测响应（R）

探针对**安装副本**注入假 ctx（1 活且在跑、1 活已收尾、1 external、1 diagnostic），真实调用路由（2026-11-20T18:52:01+08:00，exit 0）：

```
HTTP 200
顶层键: ok, agents, diagnostics, root
agents[] 键: id, kind, parentId, depth, mode, label(仅当存在), hasChildren, activity, lastText, lastEventTime
diagnostics[] 键: kind, id, parentId, depth, reason
root 键: id, title, activity, lastText, lastEventTime
activity 三态: 未闭合 turn/start → running；有 turn/end → idle；无活会话 → inactive
```

拼装点（C）：安装副本 `src/index.js:53-63`（工作树 `src/index.js:67-78`）；`activity` 覆盖规则 `:61`/`:75`。`sessionView`：`src/core.js:57-80`（`lastText` `:62-74`；`running` `:75-78`；`lastEventTime` `:79`；两侧 sha 同 `62e5e3eb…`）。路由分发：安装副本 `:134`，工作树 `:198`。

### 2.3 客户端实际渲染读取的字段（C）

安装副本 `src/client.js:635-644`（工作树 `src/client.js:1408-1419`）：`agents[]` 读 `id`、`label`、`activity`、`mode`、`lastEventTime`、`lastText`、`parentId`；`diagnostics[]` 整体 `asText`；`root` 读 `title`、`activity`。根会话下拉来自浏览器会话 store（`client.js:1189`，只用 `id/parentId/cwd/title|displayTitle`，**不含**运行状态）。

### 2.4 宿主**另有**的信号（本插件未用/未返回）（M）

| 信号 | 宿主位置（name/declaration 行） | 说明 |
|---|---|---|
| `ctx.agents.get(id).status` ∈ `'idle'\|'running'` | `typert.host.js:296`（Agent name）/`:297`（decl）/`:312`（AgentStatus name）/`:313`（decl） | `getAgents` 未用；仅 `observe.js:68` 用过一次 |
| `agent.options = {provider, model, reasoningEffort, maxTokens, subagentDepth}` | `typert.host.js:308`（AgentOptions name）/`:309`（decl） | 可读但未返回前端；`model-dispatch-adapter.js:85,94` 已读 `options.provider/model` |
| **`ctx.agents.list()` / `roots()` / `get(id)` / `isOwnedBy(id,owner)`** | `dsh-agent/lib/types/index.js:33`（`AgentRegistry` class）、`:351 get`、`:362 isOwnedBy`、`:369 list`、`:378 roots`、`:469 default` | **权威 live 注册表**：`list()` doc "All live agents, in registration order"、`roots()` doc "All live top-level agents"；计数可由 `list()` 派生，但**不是专用占用计数器**，也不含 queued/capacity |
| `Inbox = {nextTurn, nextStep, ...}` | `typert.host.js:512`（name） | 唯一可量化的积压信号；仅活 Agent |
| `subagent/start` / `subagent/end` 事件 | `typert.host.js:1127`/`:1064`（name）；载荷 `api-catalog.js:7812,7820`；发出点 `lifecycle.js:48,52,55` | 带 `runId/provider/id/local/stopReason`，**不持久** |
| 会话列表行 `running`/`agentAvailable`/`updatedAt` | `dsh-api-session-controller/lib/types/list.js:96-105`（`:101` 即 `agents.get(id)?.status === 'running'`） | 现成权威运行状态投影，插件未接 |
| `ctx.sessions.list()` 全部活会话 | `dsh-session/lib/types/index.js:1165` | 插件已注入 `sessions`，可数活会话 |
| preset 元数据 / 组合行 / 模块视图 | registry `typert.host.js:161`（key）、`:187 list`、`:194 remoteExportList`、`:208 readDocument`、`:180 inspectCompositions`、`:264 compositionInventory`、`:229 composedPreset` | 字段归属见 §0.1 第 1 条；**scope=preset** |

**`SubagentRuntime` 完整成员清单（15 条目 / 14 唯一名，探针实测 name 行）**

| 行 | 成员 | 对"负载"判断的含义 |
|---|---|---|
| 186 | `resolveMaxDepth(configured?)` | 深度策略（含 `'provider-managed'`），与占用无关 |
| 193 / 200 | `startActivation` ×2（重载） | 启动子会话；无返回值计数 |
| 207 | `async waitForChildren(parent): Promise<boolean>` | **boolean join**，会等待；不是查询，不能当实时表盘 |
| 214 | `sendMessage(...)` | 投递；可增加目标 inbox 积压，但不提供计数 |
| 221 | `interrupt(...)` | fire-and-return，不影响占用计数 |
| 228 | `drainDescendants(parents)` | 拆除期批量释放，不是查询 |
| 235 | `drainChildren(parent, childIds)` | 按 id 释放常驻子会话 |
| 242 | `listChildren(parentSessionId)` | 持久目录，含已结束 |
| 249 | `listDescendants(rootSessionId)` | 持久递归目录（`getAgents` 唯一列表接口） |
| 256 | `prompt(request, signal)` | 浏览器侧投递 |
| 263 | `interruptByParent(...)` | 本插件中断入口 |
| 270 | `registerProvider(provider)` | 注册 provider |
| 277 | `getProvider(name)` | 取 provider |
| 284 | `list(): string[]` | **provider 名**，不是 Agent 列表 |

## 3. 表 1｜可得（今天就能拿到，且证据可复现）

| # | 字段 | 结论 | 数据来源 / 证据（路径:行 + 级别） | 时点 |
|---|---|---|---|---|
| A1 | `agents[].id`（SessionId） | 可得 | `list-children.js:148`（M）；`index.js:61`/工作树`:75` 透传（C）；R 实测 | 2026-11-20T18:52:01+08:00 |
| A2 | `agents[].parentId`、`agents[].depth` | 可得 | `list-children.js:148`（M）；R | 同上 |
| A3 | `agents[].kind`（`child`/`diagnostic`） | 可得（诊断行被 `index.js:58`/`:72` 分流） | M + C | 同上 |
| A4 | `agents[].mode` ∈ `one-shot`/`continuable`/`external` | 可得（创建时冻结、持久化）；**`unknown` 不进 `agents[]`，走 `diagnostics[].reason='unsupported'`** | `catalog.js:11-32`（M）；`list-children.js:142-144`（M）；R 实测 3 种取值 | 同上 |
| A5 | `agents[].label` | 部分可得：`continuable` 必有；其余可缺（R 实测 one-shot 行无 `label`） | `catalog.js:11-32`（M）；R | 同上 |
| A6 | `agents[].hasChildren` | 可得（仅存在性） | `list-children.js:150`（M）；R | 同上 |
| A7 | `agents[].activity`（三态） | 可得，定义=本会话事件里存在未闭合 turn | `core.js:75-78`（C，两侧同 sha）；R | 同上 |
| A8 | `agents[].lastText` | 可得（最后一条 assistant 文本，≤2000 字） | `core.js:62-74`（C）；R | 同上 |
| A9 | `agents[].lastEventTime` | 可得（无活会话为 `null`） | `core.js:79`（C）；R | 同上 |
| A10 | `root.{id,title,activity,lastText,lastEventTime}` | 可得 | `index.js:63`/工作树`:77`（C）；R | 同上 |
| A11 | `diagnostics[].{kind,id,parentId,depth,reason}` | 可得（`corrupt/unsupported/unavailable`） | `list-children.js:139,143`（M）；R | 同上 |
| A12 | `Agent.status ∈ {idle,running}`（活 Agent） | **可得但当前未使用** | `typert.host.js:312`（name）/`:313`（decl）（M）；`observe.js:68`（C） | 同上 |
| A13 | `route {provider,model,reasoningEffort,maxTokens,subagentDepth}` | **可得但当前未返回**（`ctx.agents.get(id).options`，仅活 Agent） | `typert.host.js:308`（name）/`:309`（decl）（M）；`model-dispatch-adapter.js:85,94`（C） | 同上 |
| A14 | `session.header.agentPreset`（名称）＋ **preset 元数据 / roster / 组合行 / 模块视图** | 名称可得（可 `undefined`）。四层分别：`list(): AgentPreset[]`=`{id,name?,description?,order?,broken?}`；`remoteExportList(): AgentPresetRoster`=`{presets: AgentPresetRow[]}`，`AgentPresetRow={id,isDefault,name?,description?,broken?}`；`compositionInventory(): AgentPresetComposition[]`=`{id,name?,isDefault,broken?,rows[]}`，`rows=AgentPresetCompositionRow={entryId,moduleName,enabled,condition?,fiberState?}`；`inspectCompositions(): AgentPresetInspection[]`=`{id,modules[{moduleName,baseUrl?,useHostBase}],leakedServices[]}` | `child-agent.js:107-121`（M）；`dsh-web-app/cordis.patch.yml:585-589`（M）；registry `typert.host.js:161,187,194,208,180,264,229`（均 name 行）+ 类型 `:292/:293, :312/:313, :316/:317, :296/:297, :300/:301, :308/:309`（M）；`dsh-agent-preset/lib/index.js:10,25`（M） | 同上 |
| A15 | 会话行 `running`/`agentAvailable`/`updatedAt` | 可得（宿主投影，插件未接） | `list.js:96-105`（M） | 同上 |
| A16 | 活会话清单 `ctx.sessions.list()` | 可得（插件已注入 `sessions`） | `dsh-session/lib/types/index.js:1165`（M）；`src/index.js:18`（C） | 同上 |
| A17 | 账本 `status/assignee/artifacts/review_history[{approved,reviewer,feedback,at}]/block_reason` | 可得（规模见 §7） | `agent_team.py:246-298`（C）；`projects/**/tasks.json`（L） | 2026-11-20T18:37:46+08:00 |
| A18 | 排队积压 `inbox.nextTurn.length + nextStep.length` | 可得（仅活 Agent） | `typert.host.js:512`（M） | 2026-11-20T18:52:01+08:00 |
| A19 | **run 级结果**：`{runId, provider, id, local}` / 结束时 `+ stopReason`（+可选 `lastAssistantMessage`） | **可得（运行期事件，不持久）** | `api-catalog.js:7812,7820,7843-7844`（M）；`lifecycle.js:48,52,54-58`（M） | 同上 |
| A20 | `waitForChildren(parent): boolean`（是否 join 到推进中的后代） | 可得但**非计数、且阻塞** | `typert.host.js:207`（M） | 同上 |
| A21 | **live Agent 清单** `ctx.agents.list()`（以及 `roots()`/`get(id)`/`isOwnedBy`） | 可得（权威注册表，计数需自行派生） | `dsh-agent/lib/types/index.js:33,351,362,369,378`（M）；插件经 `ctx.get('agents')` 已可达（`observe.js:62,68`，C） | 同上 |

## 4. 表 2｜不可得（宿主当前没有该字段/接口，不许推断）

| # | 想拿的东西 | 结论 | 证据 | 时点 |
|---|---|---|---|---|
| B1 | **per-agent 语义能力**：技能、擅长任务、能力分类、任务类型适配 | **不可得**（`SubagentCatalogRow`/`Agent`/`AgentOptions` 三处契约均无；preset 组合只到"模块/插件行"） | `typert.host.js:836,297,309`（M）；缺席扫描 72 文件 5 命中（§9） | 2026-11-20T18:52:01+08:00 |
| B2 | per-agent 工具集/工具白名单的**有效视图** | 不可得：`composition.toolFilter` 只作用于子 ctx（`child-agent.js:166-167`），不进目录/header/options；preset 组合行看不到"该 agent 实际可用工具清单" | `child-agent.js:166-167`（M）；R 行键无 `tools` | 同上 |
| B3 | Agent 级成功率/完成率（持久聚合） | **不可得（无持久/可查询 outcome 投影）**：run 事件有 `stopReason`，但仅事件期、重启即失、按 activation 结算 | `api-catalog.js:7812,7843-7844`（M）；`lifecycle.js:54-58`（M） | 同上 |
| B4a | **task ID 绑定**（任务↔会话/agent） | **不可得**：宿主无任务概念；账本无 session-id 字段 | `agent_team.py:246-268`（C）；R 行键无 `task` | 2026-11-20T18:37:46+08:00 |
| B4b | Run ID 绑定 | **运行期可得、不持久**：`subagent/start`=`{runId,provider,id,local}` | `lifecycle.js:48,52`（M）；`api-catalog.js:7820`（M） | 2026-11-20T18:52:01+08:00 |
| B5 | **占用/排队/容量**（capacity / queued / manager slots） | **不可得**：14 个方法无计数器；`maxActiveSubagents` 是 volatile 上限（默认 8）；`waitForChildren` 是 boolean join。**注意**：live Agent 数本身可由 `AgentRegistry.list()` 派生（A21），缺口仅在于「容量/排队/槽位」 | `typert.host.js:186-285`（M）；`dsh-subagent/lib/types/index.js:76`（M）；`dsh-agent/lib/types/index.js:369`（M） | 同上 |
| B6 | 实时负载/上下文/token 压力 | 不可得：audited surface 内无 usage/context/token 字段 | 缺席扫描（M，§9） | 同上 |
| B7 | 细分状态（等审批/等工具/阻塞） | 不可得：`AgentStatus` 仅 `'idle'\|'running'` | `typert.host.js:313`（M） | 同上 |
| B8 | 账本 `assignee`→真实会话 ID 的结构化映射 | 不可得：仅自由文本；CLI 无该字段、无改写命令 | `agent_team.py:249-255`（C）；反例 §7 | 2026-11-20T18:37:46+08:00 |
| B9 | 真实会话上的 `/api/agent-team` 响应样本 | **本次不可得**：匿名 401；不取凭据、不发指令 | §9 命令 2 | 2026-11-20T18:20:19+08:00 |

## 5. 表 3｜需宿主支持（插件侧自己做不到）

| # | 需要宿主提供什么 | 现状与阻塞点 | 建议形态 |
|---|---|---|---|
| H1 | **per-agent 语义能力声明**：技能标签、擅长任务类型、能力分类，或"该 agent 实际可用工具集"的有效视图 | preset **组合**已可读（`compositionInventory` 给组合行、`inspectCompositions` 给模块/泄漏服务），但都是"组合了什么"，不是"能干什么"；目录条目无 capability | 扩展 `SubagentCatalogEntry` 带 `capability` 摘要；或暴露 per-child 的 `agentPreset` + 生效 toolFilter 只读视图 |
| H2 | **容量/排队/槽位**：`capacity`、`queued`、`manager slots`（**不再要求"live 计数"**——`AgentRegistry.list()` 已能派生 live Agent 数） | 14 个方法无占用计数器；`maxActiveSubagents` 只是 volatile 上限；`waitForChildren` 是 join 原语 | `SubagentRuntime.getCapacity(parentSessionId)`（或把 `queued`/`slots` 放进 `listDescendants` 行） |
| H3 | **持久/可查询的 outcome 投影**（按 sessionId 的完成/失败/中断计数或 run 历史） | 载荷已声明且运行期可得（`runId/stopReason`），但**不持久**、按 activation 结算 | 按 sessionId 的持久 outcome 汇总（不是"导出类型"） |
| H4 | 状态细分（等审批/等工具/限流/阻塞） | `AgentStatus` 二值 | 扩 `AgentStatus` 或 `agent.activity:{phase,reason}` |
| H5 | **task ID 归属** | task ID 宿主无、账本无；Run ID 运行期已有，不在诉求内 | 宿主 `Agent.taskRef`；或账本 `start-task --session-id`（产品改动，另一条线） |
| H6 | 冷会话最终 route/preset 读取 | `options` 只在活 Agent | 按 sessionId 的只读 route/preset 投影 |

## 6. "负载"的候选定义、来源与偏差（rev.3）

| 定义 | 数据来源 | 偏差 / 结论 |
|---|---|---|
| **L1 历史委派数** | `listDescendants(root)` 行数（含已结束、含 `external`） | 持久目录：含历史与已结束成员。**不能叫并发** |
| **L2 活着的子会话数** | 目录行 + `sessions.get(id) !== undefined`；`ctx.sessions.list()`；或 **`ctx.agents.list()` 按 `header.parentSession`/`roots()` 归组** | 活壳≠在跑（崩溃/挂起仍算活）；`AgentRegistry.list()` 是权威 live 清单，但计数需派生 |
| **L3 运行中子会话数（推荐主指标）** | `ctx.agents.get(id).status==='running'`（`typert.host.js:313`）/ `list.js:101` 投影；插件 `activity` 是事件侧近似（`core.js:75-78`） | 二值、瞬时、无历史；`idle` ≠ 完成；冷会话读不到 status |
| **L4 排队积压** | `inbox.nextTurn.length + nextStep.length`（`typert.host.js:512`） | 仅活 Agent；不持久；=待处理消息数 |
| **L5 容量占用** | 上限 `maxActiveSubagents`（默认 8，`volatile`）+ **非权威分子 L2/L3** | **无权威计数器**；L3 可作非权威分子，百分比只能标 `derived:true` 展示，或按产品决策不展示；`waitForChildren` 的 boolean 只作 `hasProgressingDescendants`（且 **blocking:true**） |

建议负载字段：`load:{runningDescendants, liveDescendants, inboxQueued, capacityCap, derived:true, stage:'manager-slots-not-exposed', source, sampledAt}`。

## 7. "历史成功率"：账本可算到什么程度，可归因边界在哪

**可算（L）**：`review_history[]` = `{approved:boolean, reviewer:string, feedback:string, at:ISO}`（`agent_team.py:284`）；`reviewer` 自由文本，禁止自审（`:279`）。

实测（`V06-CAP-001-ledger-stats.txt`，2026-11-20T18:37:46+08:00）：

| 项目 | 任务 | 有 assignee | 标签 | 审核条 | 通过/退回 | 有审核的任务 | 单标签最多 |
|---|---|---|---|---|---|---|---|
| workbench-p0 | 9（全 completed） | 9 | 9 | 16 | 9 / 7 | 9 | **4（MODEL-003-frontend-worker-session-a69e4ca1）** |
| workbench-upgrade | 5（全 completed） | 5 | 5 | 6 | 5 / 1 | 5 | 2（UI-001-researcher-87f51141） |
| team-smoke | 1（completed） | 1 | 1 | 1 | 1 / 0 | 1 | 1 |
| workbench-v06 | 3（completed 1 / in_progress 1 / review 1） | 3 | 3 | **2** | 1 / 1 | 2 | 1 |
| todo-api | 4（pending） | 0 | 0 | 0 | 0 / 0 | 0 | — |
| **合计** | 22 | 18 | 18 | **25** | 16 / 9 | 17 | **4** |

**账本数字随审核增长，引用必须带采样时点**：

- 复审 18:32 = **23** 条（v06 当时 0）；本文 18:37:46 = **25** 条；窄幅复审 18:47:39 = **26** 条（16/10，v06 3 条）。差额来自 V06-RUN-001 在 18:40:37 的退回记录（v06 任务数 3→4）。**不是造假，也不再改动本文那组数**。
- **23 / 25 / 26 条都不足以做任何统计结论**（单标签最多 4 条，且 16 条里大量是同任务多轮返修）。

**标签含 session 片段的口径（两种，分开写）**：

| 口径 | workbench-p0 | workbench-upgrade | 说明 |
|---|---|---|---|
| 含**完整 UUID** | 3 / 9（ARCH-001、INTEGRATE-001、QA-001） | 3 / 5（ENG-001、QA-001、UX-001） | INTEGRATE-001 的片段是**根会话**完整 ID |
| 含**任意 8 位十六进制**片段 | 4 / 9（+MODEL-003 的 `a69e4ca1`） | 5 / 5（+PROD-001 `90211e34`、UI-001 `87f51141`） | MODEL-003 的片段同样指向根会话 |

**可归因边界**：

1. 粒度只能是**标签**：`assignee` 由 `start-task --assignee` 原样写入（`agent_team.py:249-255`），`complete-task`/`review-task` 无会话 ID 入口（`:260-287`），CLI 无改 assignee 命令。
2. 映射**两例证伪、一例成立**：MODEL-003（`reports/model-003-review.md:10`；`reports/model-selection-resumed-project-command.md:170`）、INTEGRATE-001（`reports/integrate-001-review.md:6`；同报告 `:321`）、ARCH-001 正例（`reports/arch-001-review.md:7`）。**无法用规则判定**，不给"映射正确率"。
3. "最近"可算但窗口要显式：`review_history[].at` 是 ISO；`events.jsonl` 有 `task.started/submitted/reviewed`（`agent_team.py:90-92`、`:256,269,286`）。

写法：`successRate:{scope:'assignee-label', window:'last-N-reviews', approved, reviewed, sampledAt, attribution:'label-only'}`；`labelEmbedsSessionFragment:{kind:'full-uuid'|'hex8', isRootSession:true|'unverified'}`，仍不当作身份。

## 8. v0.6 能力档案最小字段集（rev.3）

原则：每个字段要么有宿主/账本出处，要么显式 `null` + `source:'unknown'`；不得由 label/preset 名推断能力。

必需：

| 字段 | 来源 | 缺失时 |
|---|---|---|
| `sessionId` | A1 | 无 |
| `parentId` + `depth` | A2 | 无 |
| `mode` | A4 | `'unknown'`（并说明该行其实会走 diagnostics） |
| `label` | A5 | `null` + `labelSource:'delegator-text'` |
| `liveness:{activity, statusSource:'session-events'\|'agent.status'\|'unknown', lastEventTime}` | A7/A9/A12 | `activity:'inactive'`、`statusSource:'unknown'` |
| `load:{runningDescendants, liveDescendants, inboxQueued, capacityCap, derived:true, source, sampledAt}` | L3/L2/L4/L5 + A21 | 全 `null` + `source:'unknown'`；不显示未标 `derived` 的百分比 |

建议（可得就填，不可得显式 null）：

| 字段 | 来源 | 说明 |
|---|---|---|
| `agentPreset` | A14 | 仅名称，不推能力 |
| `capability.presetComposition:{id, name, isDefault, broken?, rows[{entryId, moduleName, enabled, condition?, fiberState?}], source:'agentPresets.compositionInventory'}` | A14 `compositionInventory()` | **rows 的唯一来源**；`isDefault` 来自 `AgentPresetComposition`；YAML 条件表达式只原样展示不解析 |
| `capability.presetRoster:{presets:[{id, isDefault, name?, description?, broken?}], source:'agentPresets/remoteExportList'}` | A14 `remoteExportList()` | `isDefault` 的另一条来源（wire `agentPresets/list`） |
| `capability.presetMetadata:{id, name?, description?, order?, broken?, source:'agentPresets.list'}` | A14 `list()` | **无 isDefault**（`order` 用于排序） |
| `capability.presetModules:{id, modules[{moduleName, baseUrl?, useHostBase}], leakedServices[], source:'agentPresets.inspectCompositions'}` | A14 `inspectCompositions()` | 模块/泄漏服务视图，**不要**用它填组合行 |
| `route:{provider, model, reasoningEffort, maxTokens}` | A13 | 仅活 Agent；冷会话 `null`（或折 `request/header`，未验证） |
| `runOutcome:{runId, stopReason, activationScoped:true, durable:false, observedAt}` | A19 | 最近一次 run 结果；**不得**写成任务成功率 |
| `load.hasProgressingDescendants:{value:boolean, method:'waitForChildren', blocking:true}` | A20 | join 语义，会阻塞，不能当采样 |
| `ledger:{assigneeLabel, openTasks, inProgressTasks, reviewTasks, lastReviewAt, recentApproved, recentRejected, attribution:'assignee-label'}` | A17 + §7 | 按标签关联，不跨项目聚合 |
| `capability.observed:{messageCount, toolCallCount, lastToolName, lastToolError}` | `observe.js:16-49` | 仅"已载入会话"，标 `scope:'own-events-only'` |
| `capability.semantic` | **恒为 `null`** | 直到 H1 落地；`null` 表达"未知"，禁止填推断值 |
| `diagnostics[]` | A11 | 让"读不到"可见 |

明确**不要**出现：`skills[]`、`strengths[]`、`bestFor[]`、`loadPercent`（未标 `derived`）、`successRate`（非标签口径）、把 `stopReason` 当任务成败、`availableAt/ETA`。

## 9. 复现命令与结果（rev.3）

| # | 命令（cwd = `D:\技术研发部\agent-team`） | 退出码 | 结果 |
|---|---|---|---|
| 1 | `agent_team.py start-task workbench-v06 V06-CAP-001 --assignee V06-CAP-001-architect-lane2`（blocked→再启动） | 0 | `已启动 V06-CAP-001`（rev.3 修订开始） |
| 2 | `Invoke-WebRequest GET http://127.0.0.1:43129/api/agent-team` | 0 | **HTTP 401**（需 owner 凭据；不取凭据 → 真实样本 unknown） |
| 3 | `C:\nvm4w\nodejs\node.exe projects\workbench-v06\artifacts\V06-CAP-001-probe.mjs` | 0 | 2026-11-20T18:52:01+08:00；**13** 个宿主文件全命中（rev.2 的 12 个 + `dsh-agent/lib/types/index.js`）；`services.subagents`=15/14（name 行）；`services.agentPresets`=15 成员且**同时输出 name_line/kind_line**；缺席扫描 72 文件/5 命中；`apiShape` HTTP 200 |
| 4 | 账本统计（bundled python 只读遍历，跳过 `workbench-live-readonly`） | 0 | 2026-11-20T18:37:46+08:00；产出 `V06-CAP-001-ledger-stats.txt`（§7 表；**数字随审核增长，带采样时点**） |
| 5 | `git status --porcelain` + `git log/hash-object` | 0 | 本车道写入仅 `projects/workbench-v06/`；`plugin/` 无条目（另一车道已于 18:36:13 提交）；`workbench-live-readonly` 改动非本车道 |

- **node 坑（务必沿用）**：本会话 `ELECTRON_RUN_AS_NODE=1`，PATH 的 `node` 是 Electron 劫持版，读 `app.asar` 会 `ENOENT`；必须用 `C:\nvm4w\nodejs\node.exe`。
- 探针约束：`app.asar` 以 `'r'` 只读打开；第二段只 import **安装副本**并注入假 ctx，不连接运行中的 host、不建立真实会话通信、不写任何文件。

## 10. 未验证 / unknown 清单（rev.3）

1. **真实会话 `/api/agent-team` 响应样本**：401 阻断，仍 unknown。
2. **`subagent/start|end` 是否真的投递到本插件 `ctx.on`**：声明与发出点已核实，投递未点火。
3. **preset 四个接口的运行时返回**（`list`/`remoteExportList`/`readDocument`/`compositionInventory`/`inspectCompositions`）：挂载与签名由安装包确认，**未在活宿主 ctx 调用**；实际返回内容未逐项验证。
4. **`ctx.agents.list()/roots()` 在插件注入上下文中的可调用性**：`observe.js:62,68` 证明 `ctx.get('agents')` 可达且能 `get(id).status`，但 `list()/roots()` 未在活宿主调用。
5. **冷会话 `agentPreset`/最终 route 重读**：只确认写入路径（`child-agent.js:107-121`）。
6. **`waitForChildren` 在真实父 Agent 上的返回**：未调用（会阻塞）。
7. 工作树 `src/index.js` 行号可能漂移（15123B→16016B，18:36:13 已由另一车道提交）；以 sha 与安装副本行号为准。

## 11. 自校验口径（回应复审 §4）

- 本文与 evidence 的「自校验」**只指** `artifact_index` 里被引用的 **4 个产物**（agent-fields.md、probe.mjs、utf8.txt、ledger-stats.txt）的 `sha256` 与字节数逐字节一致。
- **evidence.json 不列自身 sha、不做自身自证**；复核者需自行 `Get-FileHash` / `sha256sum` 该文件。
- `generated_at` 为本次封版时刻（见 evidence `generated_at_basis`），保证不早于两文件的 mtime。
