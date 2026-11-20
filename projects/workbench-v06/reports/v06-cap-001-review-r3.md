# V06-CAP-001 rev.3 窄幅复审报告

- 复审标签：`V06-CAP-001-reviewer-lane2r`
- 复审对象：`workbench-v06` / `V06-CAP-001` rev.3
- 复审时点：2026-11-20T18:53–18:56+08:00
- 范围：只核 rev.2 复审的 A14 单一阻断项 + 4 条顺手建议 + 2 条无回退项；未重做整份调研。
- 方式：只读；解析 `app.asar`、只读产物/账本、用绝对路径 Node 复跑 rev.3 探针；未改作者产物、未碰 `workbench-live-readonly`、未 git add/commit。
- 结论：**APPROVE**（非阻断建议 1 条：`generated_at_basis` 的 md mtime 陈旧）。

## 1. A14 四项逐条

| # | 检查 | 结论 | 独立证据（asar 实读） |
|---|---|---|---|
| 1 | `list()` 为 `AgentPreset[]`，字段 `{id,name?,description?,order?,broken?}`，无 `isDefault`、有 `order` | **通过** | `typert.host.js:187` name `list`；`:188` `async list(): Promise<AgentPreset[]>`；`:292` name `AgentPreset`；`:293` declaration 含 `order?`、不含 `isDefault` |
| 2 | `isDefault` 分两条链路：`remoteExportList()` → `AgentPresetRoster` → `AgentPresetRow`；`compositionInventory()` → `AgentPresetComposition` | **通过** | `:194/195` `remoteExportList(): Promise<AgentPresetRoster>`（wire `agentPresets/list`）；`:312/313` `AgentPresetRoster={presets: AgentPresetRow[]}`；`:316/317` `AgentPresetRow={id,isDefault,name?,description?,broken?}`；`:264/265` `compositionInventory(): Promise<AgentPresetComposition[]>`；`:296/297` `AgentPresetComposition={id,name?,isDefault,broken?,rows[]}` |
| 3 | `inspectCompositions()` 为 `AgentPresetInspection[]`；`entryId/moduleName/enabled/condition/fiberState` 只归 `compositionInventory()` 的 `AgentPresetCompositionRow` | **通过** | `:180` name `inspectCompositions`；`:181` `inspectCompositions(ctx?: Context): AgentPresetInspection[]`；`:308/309` `AgentPresetInspection={id,modules[{moduleName,baseUrl?,useHostBase}],leakedServices[]}`；`:300/301` `AgentPresetCompositionRow` 仅由 `:264/265` 的 `compositionInventory()` 返回 |
| 4 | 行号全部 name 行；探针同时输出 `name_line`/`kind_line`；偏移修掉 | **通过** | name 行：key 161、list 187、remoteExportList 194、readDocument 208、inspectCompositions 180、compositionInventory 264、composedPreset 229；kind 行：186/193/207/179/263/228。复跑探针：每个成员均输出 `name_line` 与 `kind_line`（如 list 187/186、readDocument 208/207、inspectCompositions 180/179、compositionInventory 264/263、composedPreset 229/228），旧的 `line` 偏移已消失 |

## 2. 顺手项

| 项 | 结论 | 证据 |
|---|---|---|
| `AgentRegistry` 补入 §2.4/A21 与 L2/L3；H2 缩窄 | **通过** | §2.4 表新增行；A21（`dsh-agent/lib/types/index.js:33,351,362,369,378`）；L2 改用 `ctx.agents.list()` 归组；H2 明确写「capacity / queued / manager slots，不再要求 live 计数」 |
| `load.hasProgressingDescendants` 标 `blocking:true` | **通过** | md §8 `{value,method:'waitForChildren',blocking:true}`；evidence `minimal_field_set` 同 |
| `generated_at` / `generated_at_basis` 自洽 | **大体通过（1 处非阻断）** | `generated_at=18:53:00` 晚于 4 个产物 mtime（md 18:52:19、probe 18:51:56、utf8 18:52:01、ledger 18:37:46）；但 `generated_at_basis` 引的 md mtime 写成 `18:50:36`（实际 18:52:19），且 `generated_at` 晚于 evidence 自身 mtime `18:52:25`。核心不变量成立，建议改 basis 的 md 时间并说明自身 mtime |
| `self_check` 口径 | **通过** | `scope` 明确只校验 `artifact_index` 的 4 个产物；`not_self_proven` 明确 evidence 不列自身 sha；`artifact_index` evidence 行也写「intentionally excludes its own hash」 |
| 账本时点说明 | **通过** | §7 明写 18:32=23、18:37:46=25、18:47:39=26（16/10，v06 3 条），差额为 V06-RUN-001 18:40:37 退回；未定性为造假 |

## 3. 无回退抽查

1. **B5 15/14 方法清单**：复跑 rev.3 探针 `services.subagents=15/14`；`list(): string[]` 只返回 provider 名；`waitForChildren` boolean join、`drain*` 拆除的描述未变。**通过**。
2. **B10 已删/H3 措辞**：`rev.2` 修订表与 `B` 表脚注仍写 B10 删除；H3 仍写「持久/可查询 outcome 投影」，不是「导出类型」；`api-catalog.js:7812/7820/7843-7844`、`lifecycle.js:48,52,54-58` 引用未变。**通过**。

## 4. 账本复算

我的复算时点：**2026-11-20T18:53:52+08:00**（只读遍历，跳过 `workbench-live-readonly`）：

| 项目 | 任务 | 审核 | 通过/退回 | 单标签最多 |
|---|---|---|---|---|
| workbench-p0 | 9 | 16 | 9 / 7 | 4（MODEL-003） |
| workbench-upgrade | 5 | 6 | 5 / 1 | 2（UI-001） |
| team-smoke | 1 | 1 | 1 / 0 | 1 |
| workbench-v06 | 4 | 5 | 2 / 3 | 2 |
| todo-api | 4 | 0 | 0 / 0 | — |
| **合计** | **23** | **28** | **17 / 11** | **4** |

- 作者 §7 的三个时点数字均正确：18:32=23、18:37:46=25、18:47:39=26。
- 我在 18:53:52 复算为 28，差额来自 18:48:30 本任务 rev.2 退回与随后 V06-RUN-001 的复审记录（v06 由 3 条增至 5 条）；**属正常增长，不是造假**。
- 「单标签最多 4 条」仍成立；28 条仍不足以做统计结论。

## 5. 非阻断建议

1. 修改 evidence `generated_at_basis` 的 md mtime：`18:50:36` → 实际 `18:52:19`；并说明 `generated_at=18:53:00` 与 evidence 自身 mtime `18:52:25` 的关系（按惯例 `generated_at` 不应晚于自身 mtime，若是有意取整请注明）。
2. `V06-CAP-001-utf8.txt` 与 `agent-fields.md` 的 sha 在 `artifact_index` 中均已核对一致（md `55bc5d8c…`、probe `f6b58610…`、utf8 `46471e8e…`、ledger `63feea4b…`）；无需改。
3. §7 的「26（v06 3 条）」是 18:47:39 时点；若要给读者当前值，建议写成「截至 18:53:52 为 28（v06 5 条）」或明确「本文不改那组数」。

## 6. 未核实

- `agentPresets.list/remoteExportList/readDocument/compositionInventory/inspectCompositions` 的运行时返回：未在活宿主 ctx 调用（只读约束），挂载/签名由安装包确认。
- `subagent/start|end` 是否实际投递到本插件 `ctx.on`：未点火。
- 真实会话 `/api/agent-team` 仍 401。
