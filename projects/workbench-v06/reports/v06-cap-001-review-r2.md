# V06-CAP-001 rev.2 窄幅复审报告

- 复审标签：`V06-CAP-001-reviewer-lane2r`
- 复审对象：`workbench-v06` / `V06-CAP-001` rev.2（作者标签 `V06-CAP-001-architect-lane2`）
- 复审时点：2026-11-20T18:43–18:48+08:00
- 范围：只核 rev.1 的 5 个阻断项 + rev.2 新断言；未重做整份调研。
- 方式：只读。解析 `app.asar`、只读源码/账本/报告、用绝对路径 Node 复跑 rev.2 探针；未改作者产物、未碰 `workbench-live-readonly`、未 git add/commit。
- 复审产物：本报告；复跑输出未另存（使用作者 `V06-CAP-001-utf8.txt` 与临时 stdout）。

## 0. 结论

**REJECT（窄幅，1 个残留阻断项）。**

5 个阻断项中 **4 个完全通过**，第 3 项 A14/H1 的**主体拆分通过**（per-agent 语义能力不可得 / preset 组合可读），但 rev.2 新引入的 **API 与字段归属有两处可复现错误**，且 preset 成员行号是 `"kind"` 行而非 `"name"` 行。其余新断言（apiShape 200、缺席扫描 72/5、supersedes 4 sha、artifact_index 4 sha）均通过。

## 1. 5 个阻断项逐条

| # | 阻断项 | 结论 | 独立核验 |
|---|---|---|---|
| 1 | B10/unknown#2/H3 载荷 | **通过** | `api-catalog.js:7804`（SubagentResult.stopReason）、`:7808`（SubagentRun）、`:7812`（RunEndInfo）、`:7820`（RunInfo）、`:7840`（StopReason）、`:7843-7844`（StopReasonMap）行号与内容一致；`lifecycle.js:47,48,52,54-58` 逐行一致；五类 `completed|aborted|error|max-tokens|refusal` 确认。B10 已删，H3 改为「无持久/可查询 outcome 投影」正确。 |
| 2 | B5 方法清单/负载解释 | **通过**（另见非阻断建议） | `typert.host.js` 的 `services.subagents` 实测 15 条目/14 唯一名；行号 186/193/200/207/214/221/228/235/242/249/256/263/270/277/284 全部命中 `"name"` 行；`startActivation` 193/200 两个重载；`list(): string[]` 只返回 provider 名；`waitForChildren` 返回 boolean join、`drain*` 拆除、无专用计数器——解释成立。 |
| 3 | A14/H1 preset | **部分通过（残留）** | 挂载 `dsh-web-app/cordis.patch.yml:585-589` 真实存在；`agentPresets` 15 成员、`readDocument`/`compositionInventory` 存在；两层拆分成立。但 `list()` 字段与 `inspectCompositions()` 返回形状写错（见 §2），成员行号是 kind 行（见 §2）。 |
| 4 | B4 task/Run | **通过** | B4a task ID 不可得、B4b Run ID 运行期可得不持久；`lifecycle.js:48,52` 与 `api-catalog.js:7820` 一致；`observe.js:11` 只在「已删除」说明中出现，不再当宿主缺失证据。 |
| 5 | 账本数字 | **通过（时点差异）** | 作者 18:37:46 的 p0 16:9/7、upgrade 6:5/1、team-smoke 1:1/0、v06 2:1/1、todo-api 0、合计 25、单标签最多 4 全部复算一致（见 §3）。 |

## 2. A14/H1 的残留错误（阻断）

### 2.1 `list()` 返回字段写错

- 报告 §0.1/A14 称「`agentPresets.list()`（`id/isDefault/name/description/broken`）」。
- 实际 `typert.host.js:187-188`：`async list(): Promise<AgentPreset[]>`；`:292-293` `AgentPreset = {id, name?, description?, order?, broken?}` —— **没有 `isDefault`，有 `order`**。
- `isDefault` 在 `AgentPresetRow`（`:316-317`），由 `remoteExportList()`（`:194-195`，wire `agentPresets/list`）返回 `AgentPresetRoster`（`:312-313`）；`compositionInventory()` 的 `AgentPresetComposition`（`:296-297`）也有 `isDefault`。
- 结论：「`list()` 返回 isDefault」不成立；应改为 `list()` 返回 `AgentPreset`，`isDefault` 走 `remoteExportList()/agentPresets/list` 或 `compositionInventory()`。

### 2.2 `inspectCompositions()` 返回形状写错

- 报告 A14 称「组合经 `inspectCompositions()/compositionInventory()`（行=`entryId/moduleName/enabled/condition/fiberState`）」。
- 实际 `inspectCompositions(): AgentPresetInspection[]`（`:179-181`），`AgentPresetInspection = {id, modules:[{moduleName, baseUrl?, useHostBase}], leakedServices:string[]}`（`:308-309`）——**不是** `AgentPresetCompositionRow`。
- `entryId/moduleName/enabled/condition/fiberState` 是 `AgentPresetCompositionRow`（`:300-301`），只由 `compositionInventory(): Promise<AgentPresetComposition[]>`（`:263-265`）返回。
- 结论：`inspectCompositions()` 不能给出「组合行」；应把行形状只归给 `compositionInventory()`，`inspectCompositions()` 单独描述为模块/泄漏服务视图。

### 2.3 成员行号是 `"kind"` 行

- 报告 A14 引 `:161,186,207,179,263`；其中 186/207/179/263 实际是 `"kind": "method"` 行，`"name"` 行分别为 **187（list）/208（readDocument）/180（inspectCompositions）/264（compositionInventory）**；`composedPreset` 的 name 行是 229（报告/证据写 228）。
- 证据 `probe_output...agentPresets.members` 的 `line` 也整体是 kind 行（如 165/172/179/186），与 `subagents` 块的 name 行不一致；这是探针 `serviceMembers` 的行号计算偏移。
- 修订：统一为 `"name"` 行（187/208/180/264/229），或明确标注 `line_role:'kind'`；挂载行 585-589 不用改。

## 3. 账本复算

我的复算时点：**2026-11-20T18:47:39+08:00**（只读遍历 `projects/*/tasks.json`，跳过 `workbench-live-readonly`）：

| 项目 | 任务 | 审核 | 通过/退回 | 单标签最多 |
|---|---|---|---|---|
| workbench-p0 | 9 | 16 | 9 / 7 | 4（MODEL-003） |
| workbench-upgrade | 5 | 6 | 5 / 1 | 2（UI-001） |
| team-smoke | 1 | 1 | 1 / 0 | 1 |
| workbench-v06 | 4 | 3 | 1 / 2 | 1 |
| todo-api | 4 | 0 | 0 / 0 | — |
| **合计** | **23** | **26** | **16 / 10** | **4** |

- 作者 18:37:46 的 25 条（16/9）与我的 26 条（16/10）差 1 条，差额是 **V06-RUN-001 在 18:40:37 的退回记录**（v06 从 3 任务/2 审核变为 4 任务/3 审核，新增 V06-HEALTH-001 无审核）。**差值可解释，不是造假**。
- 作者「23 条（18:32）→ 25 条（18:37）」的时点说明与我的复算一致；「单标签最多 4 条」正确。

## 4. rev.2 新断言抽查

| 断言 | 结论 | 证据 |
|---|---|---|
| `apiShape` HTTP 200，agents 行键与 rev.1 一致 | **通过** | 我复跑 rev.2 探针（18:45:21+08:00）：`status=200`，行键仍为 `activity,depth,hasChildren,id,kind,label?,lastEventTime,lastText,mode,parentId` |
| 缺席扫描 72 文件 / 5 命中且均为噪声 | **通过** | 复跑：`filesScanned=72 hits=5`；5 项为 `.load`、`SubagentProvider.capabilities`×2、`NO_START_CAPABILITIES`、`DirectoryPickerCapability`，均非 per-agent 能力 |
| `supersedes` 记 rev.1 4 个 sha | **通过** | 4 个值与 rev.1 evidence 的 artifact_index 逐字一致：`fb77fec9…`、`5b20b98c…`、`26e5aea0…`、`dda9c104…` |
| 证据文件 sha256 自校验 | **部分通过** | `artifact_index` 4 个 sha 与实际逐字节一致（md `ba09d257…`、probe `57ad0616…`、utf8 `a9e12762…`、ledger `63feea4b…`）；evidence.json **自身没有列自身 sha**，也没有独立的 canonical 自校验字段——若「自校验」指自身，请说明校验方式；若指 4 个附件，则通过。 |

## 5. 非阻断建议（不据此拒绝）

1. **补 `ctx.agents` 注册表**：`dsh-agent/lib/types/index.js:33,351,362,369,378` 的 `AgentRegistry` 提供 `get/isOwnedBy/list/roots`；`list()` 返回全部活 Agent，`status` 可取。它是 live-agent 的**权威注册表**（count 可由 list 派生），但不是专用占用计数器、也不含 queued/capacity。建议在 §2.4/L2/L3 加入该来源，并把 H2 缩窄为「capacity/queued/manager slots」，避免读者以为连活 Agent 数都拿不到。
2. **`load.hasProgressingDescendants`** 已标注 `method:'waitForChildren'`，建议再加 `blocking:true`，因为它是 join 调用而非采样。
3. **`generated_at` 与 mtime**：evidence.json `generated_at=18:44:00`，文件 mtime=18:43:18；建议一致或注明生成时刻。
4. **A14 的 `inspectCompositions` 用途**：它适合展示「模块/泄漏服务」，不适合作为 `capability.presetComposition` 的 rows 来源；`compositionInventory()` 才是 rows 来源（§8 已正确使用后者）。

## 6. 最小修订清单（改完可再审）

1. A14/§0.1：`list()` 返回 `AgentPreset {id,name?,description?,order?,broken?}`；`isDefault` 只归 `remoteExportList()/agentPresets/list` 的 `AgentPresetRow` 或 `compositionInventory()` 的 `AgentPresetComposition`。
2. A14/§0.1：`inspectCompositions()` 返回 `AgentPresetInspection {id, modules[{moduleName,baseUrl?,useHostBase}], leakedServices[]}`；`entryId/moduleName/enabled/condition/fiberState` 只归 `compositionInventory()` 的 `AgentPresetCompositionRow`。
3. A14/证据：preset 成员行号改为 name 行 187/208/180/264/229（或标注 kind 行）；`composedPreset` 228→229。
4. （建议）§2.4/L2/L3 补 `ctx.agents.list()/roots()/isOwnedBy`，H2 措辞缩窄为 capacity/queued/slots。
5. （建议）evidence 自校验若指自身，补 canonical 校验说明；若指 4 附件，已在 §4 通过。

## 7. 未核实

- `agentPresets.list/readDocument/compositionInventory/inspectCompositions` 的运行时返回：未在活 ctx 调用（只读约束），挂载/签名由安装包与 profile 配置确认。
- `subagent/start|end` 是否实际投递到本插件 `ctx.on`：未点火。
- `ctx.agents.list()/roots()` 是否在本插件注入上下文中可直接调用：`observe.js` 用 `ctx.get('agents')`，服务存在；未在活宿主调用。
- 真实会话 `/api/agent-team` 样本仍 401。
