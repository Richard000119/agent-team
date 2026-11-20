# V06-CAP-001 独立复审报告

- 复审标签：`V06-CAP-001-reviewer-lane2r`
- 复审对象：`workbench-v06` / `V06-CAP-001`「Agent 能力字段、负载与历史成功率来源调研」
- 作者标签：`V06-CAP-001-architect-lane2`
- 复审时点：2026-11-20T18:26–18:35+08:00（命令与采样时刻见附录）
- 复审方式：只读。解析安装包 `app.asar`、只读源码/账本/报告、用绝对路径 Node 复跑作者探针；未手改 src/test/lib/账本/产物（仅按收尾要求用 `review-task --reject` 写入审核结论），未安装/重启宿主，未向真实会话发指令，未触碰 `projects/workbench-live-readonly`。
- 复审产物：
  - 只读探针：[v06-cap-001-review-probe.mjs](../artifacts/v06-cap-001-review-probe.mjs)
  - 探针原始输出：[v06-cap-001-review-utf8.txt](../artifacts/v06-cap-001-review-utf8.txt)（2026-11-20T18:34:00+08:00，exit 0）

## 0. 结论

**REJECT（需修订后再审）。**

作者的字段主体（`SubagentCatalogRow`、`AgentOptions`、`Agent.status`、`Inbox`、`getAgents` 拼装、账本 16/9/7 等）经独立复核成立，探针也可复现。但本次调研的核心表格里有 **4 处可复现的实质错误**，其中 3 处属于「宿主明明有、作者写成不可得/未声明」，会直接误导 v0.6 的能力档案与 H1/H3/H5 需求：

1. **`subagent/start|end` 的载荷并非「未声明/unknown」**：`SubagentRunInfo`、`SubagentRunEndInfo`、`SubagentStopReasonMap` 在安装包内完整声明，且 `lifecycle.js` 实际构造并发出 `runId/provider/id/local/stopReason`。作者却写「未在本版本导出声明」「payload=unknown」，并据此把 H3 的诉求写成「导出这两个类型」。
2. **`SubagentRuntime` 不是「只有 7 个方法」**：宿主 `typert.host.js` 的 `subagents` 服务声明有 **15 个成员条目（14 个唯一名，`startActivation` 两个重载）**；作者只列了 `listChildren` 之后的 7 个条目，漏掉前 8 个条目（7 个唯一名）。其「`list()` 只返回 provider 名、不返回 Agent 列表」的结论仍成立，但方法清单写错。
3. **「预设内容不可得」不成立**：`agentPresets` 服务在本 web 部署被显式挂载（`dsh-web-app/cordis.patch.yml:585-589`），其 `list()` 返回 `id/isDefault/name/description/broken`，`readDocument()` 返回预设内容（子插件清单 YAML），另有 `composedPreset`/`serviceFor`。作者把「`agentPreset` 名称可得、内容不可得」写成事实，只在 unknown 里保留「服务是否挂载」，但该问题可从安装包配置直接确认。
4. **「Agent→Run 绑定不可得」混淆了 task ID 与 Run ID**：`subagent/start` 载荷即含 `runId` + 子会话 `id`，`subagent/end` 还带 `stopReason`；task ID 确实不存在，但 Run 绑定在运行期可得（不持久）。作者用 `observe.js` 自己的 limitation 文本当作宿主缺失的证据，属循环引用。

另有 1 处数字错误：§7 称「单标签最多 3 条」，实际 `MODEL-003` 有 4 条审核（作者自己的 `ledger-stats` 也显示 4，但正文写 3）。样本极小、不能做统计结论的判断本身正确。

## 1. 独立复算证据（命令原文 + 输出摘录 + 时点）

### 1.1 作者探针复跑（点 8）

```
cd D:\技术研发部\agent-team
C:\nvm4w\nodejs\node.exe projects\workbench-v06\artifacts\V06-CAP-001-probe.mjs
```

- 时点：2026-11-20T10:29:44.310Z（=18:29:44+08:00）；**exit 0**
- 摘录：`archiveBytes=369424689`；`files=7 present=7`；`absenceScan filesScanned=59 hits=2`；`apiShape.available=true httpStatus=200`；`agents` 行键与作者 §2.2 完全一致。
- 结论：作者探针可复现，字段键/命中行/HTTP 200 与提交件一致；PATH 里的 `node` 确为 Electron 劫持版（`ELECTRON_RUN_AS_NODE=1`），必须用绝对路径。

### 1.2 安装包契约独立解析（点 1、2、3）

```
cd D:\技术研发部\agent-team
C:\nvm4w\nodejs\node.exe projects\workbench-v06\artifacts\v06-cap-001-review-probe.mjs
```

- 时点：2026-11-20T18:34:00+08:00；**exit 0**；输出见 `v06-cap-001-review-utf8.txt`。
- `app.asar` sha 采样 369424689 B；`typert.host.js` sha256 `58e34812…` 与作者一致。
- `SubagentCatalogRow`（`typert.host.js:836-837`）逐字：`{id, activity:'running'|'inactive'} & ({mode:'one-shot',label?}|{mode:'external',label?}|{mode:'continuable',label})` —— **确为 id/activity/mode/label**。
- `AgentOptions`（`:308-309`）逐字：`provider? / model? / reasoningEffort? / maxTokens? / subagentDepth?` —— **确为路线+预算**。
- `Agent`（`:296-297`）：6 个数据字段 + 7 个方法，数据字段与作者一致。
- `SubagentRuntime`（`:181-288`，`exportName` 在 `:182`）：成员条目 15 个：
  `resolveMaxDepth 186, startActivation 193, startActivation 200, waitForChildren 207, sendMessage 214, interrupt 221, drainDescendants 228, drainChildren 235, listChildren 242, listDescendants 249, prompt 256, interruptByParent 263, registerProvider 270, getProvider 277, list 284`；
  `list(): string[]`（`:285`）返回 provider 名。**作者只列了 242 之后的 7 个，漏掉 186–235 的 7 个条目。**
- `SubagentRunInfo`/`SubagentRunEndInfo`：
  - `dsh-tool-cordis/lib/types/api-catalog.js:7811-7812`（`SubagentRunEndInfo`：`runId, provider, id, local, stopReason, lastAssistantMessage?`）
  - `:7819-7820`（`SubagentRunInfo`：`runId, provider, id, local`）
  - `:7843-7844`（`SubagentStopReasonMap`：`completed | aborted | error | max-tokens | refusal`）
  - `dsh-subagent/lib/types/lifecycle.js:48-59` 实际构造：`{runId: randomUUID(), provider, id: childId, local}`，`subagent/end` 追加 `stopReason` 与可选 `lastAssistantMessage`。
  - 因此 **B10「unknown」、未知清单第 2 条、H3 的「payload 未声明」均不成立**。
- `agentPresets`：
  - `dsh-web-app/cordis.patch.yml:585-589` 挂载 `@deepseek-ai/dsh-agent-preset-registry`（`default: standard`）；当前 GUI 正是 web profile。
  - `dsh-agent-preset-registry/lib/typert.host.js:41-56`（`agentPresets/list` → `id/isDefault/name/description/broken`）、`:19-24,57-89`（`agentPresets/read` → `{agentPreset,content(YAML),name,description}`）、`:161-239`（`list/readDocument/composedPreset/serviceFor` 等）。
  - `dsh-agent-preset/lib/index.js:10,25`：`inject=["agentPresets"]`，并 `agentPresets.register(config)`。
  - 因此 **A14「预设内容不可得」、§0.3、H1 的「预设内容不可读」不成立**；至少 preset 级工具/插件组合是可读的，缺的是 per-agent 的能力语义（技能/擅长任务）。
- `list-children.js:142-144`：`unknown` 模式进入 `diagnostic`（`reason:'unsupported'`），不会成为 `agents[]` 的 child 行；A4 把 `unknown` 列进 `agents[].mode` 属轻微不准确。

### 1.3 账本复算（点 5）

用捆绑 Python 只读遍历 `projects/*/tasks.json`，跳过 `workbench-live-readonly`：

```
<bundled python> -X utf8 -  # 内联脚本，见附录 A
```

- 时点：2026-11-20T18:32+08:00
- 摘录（与作者 `ledger-stats` 一致）：
  - `workbench-p0`：9 任务 / 9 assignee / 16 审核 / 9 通过 / 7 退回；`tasks_with_review` 9 个；**单标签最多 4 条（MODEL-003）**。
  - `workbench-upgrade`：5 / 5 / 6 / 5 / 1；单标签最多 2 条。
  - `team-smoke`：1 / 1 / 1 / 1 / 0；`todo-api`：4 任务 / 0 assignee / 0 审核；`workbench-v06`：3 任务 / 3 assignee / 0 审核（复审时 3 条均 `review`；作者采样 18:23:17 时为 3 条 `in_progress`，与 `events.jsonl` 时间线一致）。
- 三个例子逐条实读成立：
  - MODEL-003：`projects/workbench-p0/reports/model-003-review.md:10` 明写标签是根会话片段、真实作者 `4349ba0a…`；
  - INTEGRATE-001：`projects/workbench-p0/reports/integrate-001-review.md:6` 明写标签含根会话完整 ID、作者真实 session `debe2859…`；
  - ARCH-001：`projects/workbench-p0/reports/arch-001-review.md:7` 明写账本 assignee 与 Worker 真实 session 一致（正面案例）。
  - 另核对 `projects/workbench-p0/reports/model-selection-resumed-project-command.md` 的 §11.1 / §15：与上述两例一致。
- 样本量：全部项目合计 23 条审核（p0 16 + upgrade 6 + team-smoke 1），单标签最多 4 条；**不足以支撑任何成功率/显著性结论**，作者「只做 last-N 展示」的结论成立。作者「最多 3 条」应改为「最多 4 条」。
- 标签含 session 片段的口径需要写清：按「完整 UUID」计 p0=3、upgrade=3；按「任意 8 位十六进制片段」计 p0=4（MODEL-003 的 `a69e4ca1`）、upgrade=5。作者表中写 3/3，却又用 MODEL-003 的 8 位片段作反例，口径不一致。

### 1.4 只读性与范围（点 6）

```
cd D:\技术研发部\agent-team
git status --porcelain
git diff --stat
git diff -- plugin/dsh-agent-team/src/index.js
```

- 时点：2026-11-20T18:27+08:00
- 摘录：`M plugin/dsh-agent-team/src/index.js`（+14 行，内容为 `readEvidenceIndex` 与 `evidence` 只读路由，属 EVID-001 车道）；`?? plugin/dsh-agent-team/src/evidence-index.js`；`?? plugin/dsh-agent-team/test/evidence-index.test.js`；`?? projects/workbench-v06/`；`M/?? projects/workbench-live-readonly/…`（另一车道，未触碰）。
- `src/client.js` 未被修改；`lib/client.js` 未被修改（`git status` 无该文件，mtime 15:40:04，早于本车道 18:15 启动）；`src/index.js` 的 `getAgents` 函数体与安装副本逐字相同（安装 `:53-64`、工作树 `:67-78`，sha 同为 `2df3c89d…`），改动只在 `evidence` 路由。
- 作者探针源码不含 `writeFile/appendFile/mkdir/rename/unlink/copyFile/createWriteStream` 或网络写；只 `open(…,'r')` + `readFile`。第二段 import 安装副本并 `apply(fakeCtx)`，`apply` 仅注册路由并构造惰性 store（不写盘）；`attentionStore`/`managerStore` 仅在 `mutate` 时写盘，`agents` 路径不触发；`authorizeRoot` 只 `realpath` 与读 session。就探针本身而言**只读成立**。
- 宿主进程：`DSH Desktop` 最早 StartTime=9:22:13；18:20/18:23/18:27 的进程是同一宿主生命周期内的子进程，**未见 18:15 后重启主进程的证据**。
- 未发现向真实会话发指令的痕迹；但「未发送」是负命题，无法从 git/日志完全证明（见 §5）。

### 1.5 401 与诚实性（点 7）

- 作者对 `GET http://127.0.0.1:43129/api/agent-team` 的 401 处理如实：md §1、B9、§10.1 与 evidence `unknowns` 均标注「真实会话样本不可得」，没有拿假 ctx 的 200 冒充真实会话。**这一点通过。**
- 但 unknown 清单本身不完整/不准确：第 2 条「payload 字段未声明」是错误断言（应删除并改为已核实）；第 4 条「agentPresets 服务是否挂载」可以从 `cordis.patch.yml` 与 web-app patch 直接确认，不应只留 unknown。

## 2. 逐条核对表

| # | 复核点 | 结论 | 关键证据 |
|---|---|---|---|
| 1 | `SubagentCatalogRow` 只有 id/activity/mode/label | **成立** | `typert.host.js:836-837` 逐字确认 |
| 1 | `SubagentRuntime` 只有 7 个方法、`list()` 不返回 Agent | **不成立（方法数错）**：15 条目/14 唯一名；`list(): string[]` 正确 | `typert.host.js:183-288`；`list` 在 `:284-285` |
| 1 | `AgentOptions` 只有路线+预算 | **成立** | `typert.host.js:308-309` |
| 2 | 能力/技能/工具集声明不可得 | **部分不成立**：per-agent 语义能力不可得；preset 级组合/工具清单可读 | `agentPresets/list|read`（registry `:41-89`）；web-app patch `:585-589` |
| 2 | Agent 级成功率不可得 | **结论可保留（无持久聚合），证据须改**：run 级 `stopReason` 事件存在 | api-catalog `:7811-7820`；lifecycle `:48-59` |
| 2 | 任务/Run 绑定不可得 | **task ID 成立；Run 绑定不成立** | `subagent/start` 带 `runId`+`id`；`observe.js:11` 只是插件自身 limitation |
| 2 | 权威占用计数不可得 | **成立**（无公开计数器；`maxActiveSubagents` 只是上限） | `types/index.js:76,99`；作者 B5 结论对，但方法清单错 |
| 3 | H1–H6 是否各对应具体缺失接口 | **基本成立，但 H1/H3/H5 前提错误**：H2/H4/H6 干净；H1 的 preset 描述已存在；H3 不是「类型未声明」而是「未持久化/不可查询」；H5 的 Run ID 已存在 | 见 §0、§1.2 |
| 4 | L1–L5 与「不显示负载百分比」自洽 | **大体自洽**；L5「分子宿主不提供」表述过强：L3 可派生出非权威分子，缺的是权威计数器；「不显示百分比」作为产品决策可保留 | 作者 §6 表；`typert.host.js:285`；`types/index.js:76` |
| 5 | 账本数字与三例 | **数字可复算、三例成立**；「单标签最多 3 条」错（实际 4）；片段口径 3/3 与 8 位片段反例不一致 | §1.3 |
| 6 | 探针只读、未改 src/配置/未重启/未发指令 | **探针只读成立；src 改动属他车道；无重启证据；未发指令无法完全证明** | `git status/diff`；进程 StartTime；探针源码 |
| 7 | 401 导致真实样本 unknown 是否如实 | **401 处理如实**；unknown 清单不完整（payload 类型其实已声明） | 作者 md §1/B9/§10.1；api-catalog |
| 8 | 用绝对路径 Node 复跑 | **通过，exit 0，结论可重现** | §1.1 |

## 3. 阻断问题与最小修订清单

按优先级排序；前 4 条必须改，改完可再审。

1. **修正 B10 / 未知清单第 2 条 / H3 的 payload 断言。**
   - 事实：`SubagentRunEndInfo = {runId, provider, id, local, stopReason, lastAssistantMessage?}`，`SubagentRunInfo = {runId, provider, id, local}`，`stopReason ∈ {completed, aborted, error, max-tokens, refusal}`；声明在 `@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js:7811-7821, 7843-7844`，发出在 `@deepseek-ai/dsh-subagent/lib/types/lifecycle.js:48-59`。
   - 修订：把「未声明/unknown」改为「已声明、运行期可得、但不持久化」；H3 的 `blocked_by` 改为「没有持久/可查询的 outcome 投影（重启即失，且 `subagent/end` 按 activation 而非按任务结算）」，`suggested_shape` 改为「按 sessionId 的持久 outcome 汇总」，不要写「导出这两个类型」。
2. **修正 B5 / `host_contract_facts` 的 `SubagentRuntime` 方法清单。**
   - 事实：15 个成员条目（14 个唯一名）；完整清单见 §1.2。
   - 修订：保留「`list()` 只返回 provider 名、没有返回 Agent 列表的方法、没有公开占用计数器」；删除「只有 7 个方法」；把 `waitForChildren` 的 `boolean` 语义作为「非计数的存活信号」注明。
3. **修正能力结论与 H1。**
   - 事实：`agentPresets` 服务在 web profile 挂载（`dsh-web-app/cordis.patch.yml:585-589`），`list()` 返回 preset 元数据，`readDocument()` 返回 preset 内容（子插件清单 YAML），`composedPreset(ctx)` 可读活 Agent 的 preset。
   - 修订：A14 改为「`agentPreset` 名称可得；preset 元数据与内容可经 `agentPresets.list/read` 读取（scope=preset，非 per-agent 能力语义）」；H1 缩窄为「per-agent 技能/擅长任务/能力分类」，或明确「preset 组合只读视图已存在」。`capability.declared` 恒 null 的说法要改成「直到 H1 的语义能力落地；`capability.presetComposition` 可先填」。
4. **修正 B4 的 task/Run 混淆。**
   - 修订：拆成 B4a「task ID 绑定不可得」与 B4b「Run ID 绑定：`subagent/start` 可得（runId+child id），但仅在事件期，不持久」。`observe.js:11` 只能证明插件自身未实现，不能证明宿主缺失。
5. **修正账本统计细节。**
   - 「单标签最多 3 条」→「最多 4 条（MODEL-003）」；明确「标签含 session 片段」的判定口径（完整 UUID 3/3；任意 8 位 hex 4/5），或只保留一种口径并同步 §7 例子。
6. **（建议）修正 A4 与 L5 的措辞。**
   - A4：`unknown` 模式在 `agents[]` 不会出现（`list-children.js:142-144` 走 diagnostic），请从 A4 取值中移除或加脚注。
   - L5：把「分子宿主不提供」改为「无权威计数器；L3 可作非权威分子；因此百分比只能在标注 `derived` 时展示，或按产品决策不展示」。

## 4. 非阻断建议

1. **能力档案增加 preset 维度**：`capability.preset:{agentPreset, description, compositionSource:'agentPresets.read', scope:'preset-only'}`；不要由 preset 名推断技能，但可以展示其插件/工具清单（需注明 YAML `!!js` 表达式不解析、只读展示）。
2. **成功率增加运行期 run 维度**：`runOutcome:{runId, stopReason, activationScoped:true, durable:false}`；与账本的 `assignee-label` 口径分开，避免把 activation 结果当成任务成功率。
3. **负载字段**：在 `load` 里加 `derived:true` 与 `sampledAt`；把 `waitForChildren` 的 boolean 作为 `hasProgressingDescendants` 之类的非计数信号，不参与百分比。
4. **缺席扫描范围**：作者 59 文件/4 根目录的扫描不能支撑「宿主全局没有能力字段」；至少补 `dsh-agent-preset-registry`、`dsh-agent-preset`、`dsh-tool-cordis`，或把结论限定为「audited surface 内没有」。
5. **`capabilities` 正则**：`/capabilit(y|ies)"/` 只匹配带引号的 `capabilities"`，会漏 `capabilities:`；若保留扫描，建议改为 `/capabilit(y|ies)\s*[:=]/`，并说明命中的 provider feature flag 与 UI devtools 噪声。
6. **行号约定**：`Agent`/`AgentOptions`/`AgentStatus` 作者给的是 `declaration` 行（297/309/313），`SubagentCatalogRow` 给的是 `name` 行（836）；建议统一注明「name 行」或「declaration 行」，减少后续漂移争议。

## 5. 未核实项

1. **`agentPresets.list()/readDocument()` 的运行时返回**：未在活的宿主 ctx 中调用（只读约束、未 import 宿主）；「服务被挂载」由 `dsh-web-app/cordis.patch.yml:585-589` 与 `dsh-agent-preset` 的 `inject` 证明，但实际返回内容与 preset 是否含工具插件未逐项验证。
2. **`subagent/start|end` 是否真的能到达插件 `ctx.on`**：事件声明与发出点已核实；本部署的 scoped dispatch 是否把事件投递给本插件未点火验证（作者 unknown 中「运行时事件投递未点火」同类限制）。
3. **真实会话 `/api/agent-team action:agents` 响应**：仍为 401，未取得样本；作者标 unknown 正确。
4. **作者是否触碰 `workbench-live-readonly`**：git status 显示该目录有改动，但无法从时间线/内容归因到本车道；未读取其内容（边界）。只能确认「本车道产物在 `projects/workbench-v06/`」。
5. **主进程是否重启**：最早 `DSH Desktop` 进程 StartTime=9:22:13，未发现 18:15 后的主进程重启；但 Electron 多进程下未逐一核对 main PID，属间接证据。
6. **冷会话 `agentPreset`/route 重读**：作者标 unknown，本次未复核持久化落盘路径。

## 附录 A：账本复算脚本（只读）

```
<bundled python> -X utf8 - <<'PY'
import json,glob,os,re,collections
root=r"D:\技术研发部\agent-team\projects"
skip={"workbench-live-readonly"}
for p in sorted(glob.glob(os.path.join(root,"*","tasks.json"))):
    slug=os.path.basename(os.path.dirname(p))
    if slug in skip: continue
    d=json.load(open(p,encoding="utf-8")); tasks=d.get("tasks",[])
    revs=[(t.get("id"),r) for t in tasks for r in (t.get("review_history") or [])]
    by=collections.Counter(t.get("assignee") for t in tasks if t.get("review_history"))
    print(slug, "tasks",len(tasks),"assignees",len({t.get("assignee") for t in tasks if t.get("assignee")}),
          "reviews",len(revs),"approved",sum(1 for _,r in revs if r.get("approved") is True),
          "rejected",sum(1 for _,r in revs if r.get("approved") is False),
          "max_per_label",max(by.values()) if by else 0)
PY
```

输出摘录（2026-11-20T18:32+08:00）：

```
workbench-p0      tasks 9 assignees 9 reviews 16 approved 9 rejected 7 max_per_label 4
workbench-upgrade tasks 5 assignees 5 reviews 6  approved 5 rejected 1 max_per_label 2
workbench-v06     tasks 3 assignees 3 reviews 0  approved 0 rejected 0 max_per_label 0
team-smoke        tasks 1 assignees 1 reviews 1  approved 1 rejected 0 max_per_label 1
todo-api          tasks 4 assignees 0 reviews 0  approved 0 rejected 0 max_per_label 0
```

## 附录 B：作者探针复跑输出摘录（2026-11-20T18:29:44+08:00）

```
EXIT=0
at=2026-11-20T10:29:44.310Z
archiveBytes=369424689
files=7 present=7
scanned=59 hits=2
apiShape.available=True status=200 keys=agents,diagnostics,ok,root
session-child-live -> activity,depth,hasChildren,id,kind,label,lastEventTime,lastText,mode,parentId
session-child-quiet -> activity,depth,hasChildren,id,kind,lastEventTime,lastText,mode,parentId
external-run-1 -> activity,depth,hasChildren,id,kind,label,lastEventTime,lastText,mode,parentId
```

## 附录 C：本次复审未改动清单

- 未手改：`plugin/dsh-agent-team/src/**`、`test/**`、`lib/**`、`projects/*/tasks.json`、`projects/*/events.jsonl`、作者 5 个产物。仅按收尾要求执行 `review-task --reject`，其固有写入为 `V06-CAP-001` 的 `status=blocked`、`review`、`review_history[0]` 与 `task.reviewed` 事件。
- 未做：`git add/commit/clean/checkout`、安装、重启宿主、向真实会话发指令、读取 `projects/workbench-live-readonly` 内容。
- 仅新增：本报告 + 我的只读探针 + 其原始输出（均在 `projects/workbench-v06/` 下）。
