# V06-RUN-001 独立复审报告

- 复审标签：`V06-RUN-001-reviewer-lane1r`
- 复审对象：`workbench-v06` / `V06-RUN-001`「宿主 Run 标识与命令完成事件可得性调研」
- 作者标签：`V06-RUN-001-architect-lane1`
- 复审时点：2026-11-20T18:30–18:40+08:00（每条证据的采样时刻见正文与附录）
- 复审方式：只读。独立解析安装包 `app.asar`、独立解码会话日志、只读 grep 宿主副本与插件源码；未改 `src/test/lib/账本/作者产物/抽取物`，未安装/停用/重启宿主，未起替代 server，未向真实会话发指令，未触碰 `projects/workbench-live-readonly`。除本报告的探针与原始输出外，本次只写入了 `review-task` 的审核结论。
- 复审产物：
  - 独立只读探针：[v06-run-001-review-probe.mjs](../artifacts/v06-run-001-review-probe.mjs)
  - 探针原始输出：[v06-run-001-review-utf8.txt](../artifacts/v06-run-001-review-utf8.txt)（2026-11-20T18:38:14+08:00，exit 0，122,087 bytes / 1,067 行；文中以 `[节号]` 引用该文件）

## 0. 结论

**REJECT（需最小修订后再审）。**

作者提交的**主体骨架经独立复算成立**：`runId` 的易失性描述、`turn/start|end` 与七类 `reason`、`prompt()→messageId→spliced.id→claimed.turn→turn/end` 的代码闭合链、插件零事件订阅、`command/done` 只属斜杠命令、241 个抽取物的 sha256、只读边界，均与安装包/日志逐条对得上。任务要求的 8 个核对点中，**6 个通过、2 个存在可复现的实质错误**：

1. **（阻断）B7 与正文第 5 条、summary 对 `subagent/end` 的定性错误。** 作者写「`observer.settle()` 只在 activation dispose 时调用」「continuable 成员在一次 prompt 完成后仍常驻，不会 settle」。但宿主同时存在**自然结算**路径：`watchLocalSettlement()`（`dsh-subagent/lib/index.js:1920-1976`）在本地 Agent 空闲、inbox 无待处理、无自有后代时判定 `ready`，经 `close(activation, () => finishDisposal(activation, false))`（`:1943`）走同一 `finishDisposal` → `observer.settle()`（`:2042`），随后 `resident.delete(childId)`（`:2034`）。宿主 README《Activation 结算》（`dsh-subagent/README.zh.md:117-121`）与 `:209`（只有「空闲停放 inbox」才保留驻留）也明确这一点。结论：**continuable 子级在回合结束且 inbox 为空时会被结算并释放，不再驻留；`subagent/end` 是 epoch 级完成边，不是「只在 dispose」**。它不是单条命令级信号（一个 epoch 可跨多条投递/多个 turn），但「单条/唯一命令」场景下 `subagent/end` 确实会在完成时触发，因此「单条命令完成必须用 `turn/end`、`subagent/end` 不能覆盖普通成员投递」的表述过强且论据错误。这是「命令完成事件可得性」的核心表格项，属实质错误。
2. **（阻断）B4「全仓无 `turnId`/`executionId`」在全归档范围不成立。** 作者实际只扫描了自己抽取的 144 个 `.js`；对整包 26,602 个文件做同 token 扫描，命中 `node_modules/@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js`：`PromptSubmitInput{turnId?: string}`、`TurnStartInput{turnId: string}`、`TurnCompleteInput{turnId: string; answer; durationMs; isAborted; reason:'answer'|'aborted'|'error'; agentId?; usage?}`（[22]）。该 catalog 恰是团队上一轮 CAP 复审用来认定 `SubagentRunInfo/SubagentRunEndInfo` 已声明的同一文件，不能一边把它当宿主契约、一边对它里的 `turnId` 写「全仓零命中」。应把零命中限定为「抽取的 144 个 .js」，并把该 catalog 条目列入 unknown/需宿主确认（因为全归档只有声明、没有可执行实现文件）。
3. 另有 4 处**非阻断**的证据标注/行号问题（见 §4），不影响主线结论，但建议同批修正。

除上述两点外，未见链路断裂、hash 不符、范围越界或只读破坏。修订量很小：改 B7 与 B4 两行及其连带的结论句（正文第 5 条、§1 第 5 条、summary、§5 的 `outcome` 行），不需要重跑抽取或重做实验。

## 1. 独立复算证据（命令原文 + 输出摘录 + 时点）

### 1.1 安装包身份与 241 个抽取物复算

命令（2026-11-20T18:38:14+08:00，`C:\nvm4w\nodejs\node.exe` v24.13.0）：

```
& C:\nvm4w\nodejs\node.exe projects\workbench-v06\artifacts\v06-run-001-review-probe.mjs
```

输出摘录（[0][1]）：

```
asarBytes=369424689 filesInArchive=26602
asarMtimeLocal=Tue Oct 20 2026 19:15:50 GMT+0800
manifest.count=241 files.length=241 readAt=2026-11-20T18:24:36+0800 archiveBytes=369424689
sha256(archive)==manifest: 241/241; bytes: 241/241; disk sha: 241/241; absent=0
mismatches=0
SPOT .../dsh-subagent/lib/types/lifecycle.js: archiveSha=82cbd9e9fcd5d401a9979aacfe13ca13d6ca16f126e0f27cd20789fc8f268043
SPOT .../dsh-subagent/lib/types/manager.js: archiveSha=3f7dd4199579b2555acf59482d84dc567cf69ad32271435996fd370a2d1ecdba
```

- 241 条 manifest 条目**逐条**同时与 `app.asar` 字节、抽取副本字节、manifest sha256 三方一致（不是抽查）。
- 作者点名的 `dsh-subagent/lib/types/manager.js` = `3f7dd4199579…`，与作者证据一致。
- `app.asar` 长度 369,424,689 bytes、mtime `2026-10-20 19:15:50`，与作者读取时一致 → 本次/作者均未写归档。
- 作者自带的 `verify_evidence.py` 只读复跑（2026-11-20T18:39+08:00）：`# citations=29 failures=0`、`manifest cross-check: every citation file is present in manifest = True`，exit 0。该工具只打印，不写盘。

### 1.2 runId：每 activation `randomUUID()`、不落 descriptor/catalog、不进 listDescendants、不由 prompt 返回

独立路径与行号（抽取副本，均以真实 Node 读文件后按行打印，[5][7]）：

| 事实 | 独立证据 |
|---|---|
| 每 activation 生成 | `dsh-subagent/lib/types/lifecycle.js:47-48`：`export function createActivationObserver(...)` → `const identity = { runId: SubagentRunId(randomUUID()), provider, id: childId, local: false }` |
| 每次 materialize 都会新建 observer | `dsh-subagent/lib/index.js:1834` `this.host.observeActivation(provider, childId, parent)`；`:3307-3308` `observeActivation() { return createActivationObserver(this.emitLifecycle, provider, childId, parent) }`；`:1865` `observer.start(...)`。冷恢复走 `coldResume→materialize`（`:2141-2189`），因此会换新 runId |
| 不写 descriptor | `dsh-subagent/lib/index.js:1404-1411` 的 `snapshotSubagentDescriptor({mode,provider,label,agentProvider?,agentModel?,agentReasoningEffort?})` 无 runId；`lib/types/descriptor.js` 全文无 `runId` |
| 不进 catalog | `establishCatalogChild(parent.session, childHeader, descriptor)`（`:1465`）只带 child header 与 descriptor；运行样本 `subagent/catalog`（父会话 seq609/610）只有 `{version,childId,childCreatedAt,mode,label}` |
| 不在 listDescendants 行 | `lib/types/list-children.js:146-151` 组装行 `{...identity, kind:'child', parentId, depth, activity, hasChildren}`，identity 来自 catalog 条目，无 runId |
| 不由 prompt 返回 | `lib/types/index.js:329-331` 只 `return { messageId: ... }`；`:296-315` 只把 `requestId` 写进 `source.rpcId`，不回显请求；运行实现 `lib/index.js:3212` 同形 |
| 持久日志无 runId | 独立解码 agent-team 全部会话日志：`sessions=60 totalEvents=41054 ... eventsWithRunId=0`（[15]）；`subagent/descriptor` 样本无 runId（[14]） |

结论：**作者第 1 条成立**（runId 是进程内、每 activation 的随机标识；可持久复算的是 sessionId+turn）。补充：作者所说的「冷恢复换新 runId」也成立，且与本报告 §0.1 的自然结算结论互相印证（每次冷恢复都是一次新 activation）。

### 1.3 turn/start、turn/end 与七类 reason

- `turn/start`：`dsh-agent-loop/lib/index.js:945` `this.session.append("turn/start", { turn })`。
- `turn/end`：同文件 `:1029-1032` `this.session.append("turn/end", { turn, reason: turnEnds })`，位于 `finally`，异常/中止路径也会落记录（`:1010-1026` 给出 `aborted` / `error`）。
- 七类 reason：`TurnEndReasonMap` 的声明 `completed / aborted{reason} / blocked / error{error} / max-tokens / interrupted / forked`。声明实际存在于 `dsh-api-session-controller/lib/typert.host.js`（该文件为超长 JSON 行，rg 默认会当二进制跳过；用 Node `String.includes` 复算 `containsTurnEndReasonMap=true`，[4]）。`_notes/TurnEndReasonMap.declaration.txt:3-11` 内容与之一致；`dsh-subagent/lib/types/lifecycle.js:79-105` 的 `epochStopReason()` 对 `max-tokens/aborted/interrupted/error/blocked/completed/undefined/default` 的折叠也与七类闭合。
- 父会话 seq317/425 **可复核**：作者读取时父会话为 628 events；本次实时读取已增长到 791 events（同一 append-only 日志，旧 seq 不变）。独立输出（[14]）：

```
-- session-1e000b49-f0d5-478c-8f5c-a80f1eab4dd1: bytes=746839 frames=455 events=791
 seq317: type=turn/end data={"turn":1,"reason":{"kind":"completed"}}
 seq425: type=turn/end data={"turn":2,"reason":{"kind":"completed"}}
```

结论：**作者第 2 条成立**。顺带说明：会话在作者读取后继续增长，作者的 `events=628`/`59 个会话`/`52 个含 turn/end` 是 18:19–18:25 的时点值；本次为 791/60/55，属实时增长而非错误，作者已注明读取时点，可接受。

### 1.4 闭合链路（重点核查项）：prompt → messageId → spliced → claimed → turn/end

逐环独立核实：

1. **`prompt()` 返回 `{messageId}`**：`dsh-subagent/lib/types/index.js:296-336`，返回在 `:329-331`；运行实现 `dsh-subagent/lib/index.js:3212`。`messageId` 来自 `deliverSubagentPrompt` → `queuePrompt`（`:1561-1566`）或 `steerPrompt`（`:1577-1582`）。
2. **落箱的 `inserted[].id` 就是该 messageId**：`queuePrompt/steerPrompt` 把 `source` 放进 options；`submitAdmitted`（`:2218-2232`）用 `createUserMessage({content, source: options.source})` 建消息，`deliver()` 把它 splice 进子 agent inbox，并 `return message.id`。同一对象、同一个 id，**不是两次生成**。
3. **`source.rpcId = requestId`**：`dsh-subagent/lib/types/index.js:310-315` 构造 `source = {kind:'user', rpcId: request.requestId, ...}`；`submitAdmitted:2219-2221` 原样写入消息。
4. **`agent/inbox/claimed {message, turn}` 给领取回合**：`dsh-agent-loop/lib/index.js:103-110`，`claim(target, turn)` 对每条被领取消息 `dispatch.emit("agent/inbox/claimed", {message, turn})`；payload 由 `agentEvents()`（`dsh-agent/lib/types/dispatch.js:31-42`）自动注入 `agent`，因此订阅端收到 `{message, turn, agent}`。
5. **`turn/end {turn, reason}` 给该回合结果**：见 §1.3。

**运行样本的可复核性边界（重要，但不构成链路断裂）**：
- 作者 A4 引的「父会话 seq 5」是**客户端 user 消息**（`source={kind:'user', rpcId:6f56ac32-…, clientTimeZone:'Asia/Shanghai'}`），它证明 `agent/inbox/spliced` 的 `inserted[].id`/`source.rpcId` 字段形状与持久化，但**不是** subagent `prompt()` 投递的样本。
- 本次对全部 60 个会话扫描：`splicedEvents=1609`，其中 `insertedWithRpcId=46`，全部是 `clientTimeZone` 存在的客户端/浏览器投递（[23]）。而 **spawn 的初始 prompt** 走的是 `dsh-subagent/lib/index.js:1460` 的 `source: { kind: "user" }`，**不带 rpcId**（本次复审自己的会话 seq5 `source={"kind":"user"}`、被复审作者会话 b3d5bd32 seq5 同形，[20]）。
- 因此「`inserted[].source.rpcId = requestId`」在**插件管理动作所走的 follow-up `prompt()` 路径**上是**代码可证**（`types/index.js:310-315` + `lib/index.js:1561-1566` + `2218-2232`），但作者并未提供该路径的运行样本。结论仍成立，但证据等级应写成「静态代码路径」，而不是用 seq5 客户端样本暗示已实测 follow-up。
- 另一个真实边界：`agent/inbox/claimed` **不进会话日志**（本次 41,054 条持久事件中 `claimedEvents=0`，[15]）。因此「messageId→turn」的关联只能在**投递前已订阅**的进程中成立；插件重载/进程重启后无法补关联（作者 C2 已写事件不回放）。这不是链路不存在，但属于「已验证 Outcome」的运行时前提，建议在结论句里显式写出。

结论：**作者第 3 条「链路可闭合、不需宿主新 API」成立**；但「`turn/end.reason` 是唯一可靠完成信号」这一强断言需要按 §0.1 修正（`subagent/end` 也能在 epoch 级、包括单条命令场景覆盖完成；`turn/end` 的独特价值是**逐回合、可归因、可持久**，不是「唯一会触发的信号」）。

### 1.5 事件能力：插件零订阅；宿主确有可订阅事件

- 插件 `plugin/dsh-agent-team/src` 全目录（16 个 `.js/.mjs/.cjs/.ts` 文件）正则 `ctx\.on\(|ctx\.once\(|\.subscribe\(|addListener\(`：**0 命中**（[13]）。
- 宿主可订阅事件（独立路径）：
  - `session/event`：`dsh-session/lib/types/index.js:708-722`，`commit()` 以 `[entry.carrier, 'session/event', this, event]` 派发，回调签名 `(session, event)`；宿主先例 `dsh-api-session-controller/lib/index.js:1719`、`:3368`，`dsh-agent-loop/lib/index.js:976`。
  - `agent/status`：`dsh-agent-loop/lib/index.js:798` `dispatch.emit("agent/status", {status})`，payload 注入 `agent`；宿主先例 `dsh-api-session-controller/lib/index.js:3362-3364` 以 `({agent,status})` 解构。
  - `agent/error`：`dsh-agent-loop/lib/index.js:880-884` `{turn, step, error}` + 注入 `agent`；先例 `:3365-3367`。
  - `subagent/start|end`：`dsh-subagent/lib/types/lifecycle.js:47-61`，`start` 发 `identity`（含 runId），`settle({stopReason, output})` 发 `subagent/end`。
  - 作用域准入：`dsh-scope/lib/index.js:327-338`，`scopeOf(ctx)===undefined` → `true`（无 tag 的根级监听者全收），带 tag 者仅收本 scope 及祖先。
- 结论：**作者第 4 条成立**。其「可订阅 ≠ 已生效」的边界也保留在 A6/A7/A8 的 `note` 与 C1 `unknown` 中，未把静态可得写成已点火。

### 1.6 反例：`command/done` 只属斜杠命令；`subagent/end` 不是「只在 dispose」

**`command/done`（作者 B6，成立）**：
- `dsh-commands/lib/index.js:302-345` 文档与实现：`command/run` 在 handler 前 append，`command/done` 在结算后 append，「Both are direct log-only appends — no turn wraps them」；payload `{commandId, kind}`。
- 运行样本：`session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9` seq723 `command/run {commandId:"cmd-98891c6d-1", name:"compact", args:"", source:{kind:"user"}}`、seq724 `command/done {commandId:"cmd-98891c6d-1", kind:"error", text:"Compaction is unavailable because this process has an active compaction, or the agent is not idle."}`。全 60 个会话中 `withCommandEvents=1`、`command/run=1`、`command/done=1`，无其他命令对（[15]）。
- 结论：`command/*` 确属斜杠命令生命周期，不覆盖 `subagents.prompt` 投递。

**`subagent/end`（作者 B7，错误）**：
- `dsh-subagent/lib/index.js:1920-1976`：`watchLocalSettlement()` 在 `agent.whenIdle()` 后调用 `settlementState()`；`settlementState` 仅在 `ownedChildren.size>0` 或 `inbox.nextTurn/nextStep` 非空时 `wait`，否则 `ready`（`:1969-1975`）；`ready` 时 `close(activation, () => this.finishDisposal(activation, false))`（`:1943`）。
- `finishDisposal` 内 `resident.delete(childId)`（`:2034`）、`activation.observer.settle(terminal)`（`:2042`）。显式 `dispose()` 走 `:1704` 的同一条 `finishDisposal(activation, true)`；外部 activation 的 run 自然结束走 `:1883`。
- 宿主 README《Activation 结算》（`dsh-subagent/README.zh.md:117-121`）：「本地 Agent 活动、待处理输入及所拥有的后代均结束后，管理器在最终 Session flush 后重新验证活动状态并关闭准入」；`:209` 只说明「待处理的注入上下文」会让 child 及其祖先继续驻留。
- 结论：**`subagent/end` 在 activation 自然结算与显式 dispose 两条路径都会触发；continuable 子级在回合结束且 inbox 为空时并不驻留**。它是 **epoch 级**完成边：一个 epoch 内可能 claim 多条投递/多个 turn，所以不能按「命令」逐条归因；但「单条/唯一命令」场景下它确实会在完成时触发，因而不能写成「只在 dispose、不能覆盖普通成员投递」。作者需要把 B7 与正文第 5 条改成上述准确表述，并把「单条命令必须用 turn/end」改为「**要逐命令归因**必须用 `claimed.turn` + `turn/end`；`subagent/end` 只能证明该 activation epoch 结束」。

### 1.7 全归档 token 扫描：B4 的范围问题

命令逻辑：遍历 `app.asar` 中所有 `.js/.cjs/.mjs/.ts/.json`（≤8 MiB）文本，正则 `\b(turnId|TurnId|executionId|ExecutionId)\b`，输出 [16]：

```
/turnId|TurnId|executionId|ExecutionId/ -> 2 file(s)
  node_modules/@deepseek-ai/dsh-experimental-inspector/lib/devtools/chunks/common-Bs7hSOUj.js
  node_modules/@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js
/runId|RunId/ -> 17 file(s)
```

命中上下文 [22]：
- `dsh-experimental-inspector` 的 `turnId` 是 DevTools 协议节点字段（`a.turnId = n.turnId`），与成员/回合无关，可不计入。
- `dsh-tool-cordis/lib/types/api-catalog.js` 是**宿主类型声明目录**，其中确实有 `PromptSubmitInput.turnId?`、`TurnStartInput{turnId}`、`TurnCompleteInput{turnId, answer, durationMs, isAborted, reason:'answer'|'aborted'|'error', agentId?, usage?}`。全归档只有该 catalog 含这些名字，没有任何可执行实现文件声明它们（独立全包搜索只命中这一个文件），因此它是否对插件可用仍是 unknown，不能据此说宿主已有可用的 `turnId` 服务；但它足以推翻「全仓无 `turnId` 类型/字段」的绝对表述。
- `runId` 的 17 个文件包含 `dsh-tool-workflow`（作者已说明属 workflow 工具运行）、`dsh-hooks-claude-code`、`dsh-session-format-v0-to-v1`、`dsh-session-persistence-jsonl/worker.cjs` 等，与作者的「runId 仅 subagent」表述在全归档口径下也不严格；作者抽取的 144 个 `.js` 内确实只有 `dsh-subagent` 两处 `runId` 属性（[5b]）。建议把 B4 的两句都限定为「抽取的 144 个宿主 `.js` 中」，并把 catalog 命中单列为未知/需宿主确认。

### 1.8 只读边界

- `git status --short`（2026-11-20T18:36 前后，只读）：
  - `A plugin/dsh-agent-team/src/evidence-index.js`、`M plugin/dsh-agent-team/src/index.js`、`A plugin/dsh-agent-team/test/evidence-index.test.js`，mtime 18:19:04 / 18:19:08 / 18:22:49；内容主题是 V06-EVID-001 的 evidence 索引与只读路由，且 18:36:13 的 HEAD 提交正是「V06-EVID-001 独立复审 APPROVE」。→ **属另一车道，与 RUN-001 无关**，作者陈述成立。
  - `projects/workbench-live-readonly` 有 `M events.jsonl / reports/root-directive-defects.md / tasks.json` 与大量 `?? LIVE-002/003-*`；这些是 LIVE-002/003 车道在跑。独立扫描 RUN-001 作者会话 b3d5bd32 的 28 次 `write/edit` 调用：**全部落在 `projects/workbench-v06/artifacts/V06-RUN-001-*`**，没有一次写 `workbench-live-readonly`、插件、宿主配置或账本（[21]）。
  - 作者会话 78 次 `bash/pwsh` 中未见 `plugin install/uninstall`、`Stop-Process/Stop-Service`、重启 DSH、起 server 的命令；仅只读打开 `~/.dsh/settings.yaml` 与 profiles 目录（seq353）。→ **未装停插件、未改配置、未重启、未起 server**。
- `app.asar` mtime 仍为 `2026-10-20 19:15:50`，长度 369,424,689 bytes → **未写**。
- 本次复审自身只写了 `artifacts/v06-run-001-review-probe.mjs`、`artifacts/v06-run-001-review-utf8.txt`、本报告，以及最后的 `review-task` 审核结论；未改任何作者产物/抽取物/源码。

## 2. 逐条核对表（按要求逐条给结论）

| # | 核对点 | 结论 | 独立证据（路径:行号 / 输出节） |
|---|---|---|---|
| 1 | `subagent/start\|end` 的 runId 是否每 activation `randomUUID()`、不写 descriptor/catalog、不在 `listDescendants` 行、不由 `prompt()` 返回 | **通过** | `lifecycle.js:47-48`；`lib/index.js:1834,1865,3307-3308`（每 materialize 新建）；`1404-1411` + `descriptor.js` 无 runId；`1465` catalog 不带；`list-children.js:146-151` 行字段无 runId；`types/index.js:329-331`/`lib/index.js:3212` 只回 messageId；日志 `eventsWithRunId=0`（[5][7][15]） |
| 2 | `turn/start{turn}`、`turn/end{turn,reason}` 是否存在；七类 reason 是否完整准确；seq317/425 能否复核 | **通过** | `agent-loop/lib/index.js:945`、`:1029-1032`、`:1010-1026`；`TurnEndReasonMap` 七类（`typert.host.js` 声明，`_notes/...:3-11`；`lifecycle.js:79-105`）；父会话实时 seq317=`turn:1 completed`、seq425=`turn:2 completed`（[8][14]；作者读时 628 events，本次 791，seq 稳定） |
| 3 | 闭合链路：`prompt(){messageId}`、spliced `inserted[].id`=messageId、`source.rpcId`=requestId、`claimed{message,turn}`、`turn/end.reason` 是否唯一可靠完成信号 | **前半通过；末句需修正** | `types/index.js:296-336/310-315`；`lib/index.js:1561-1566,2218-2232,3212`；`claimed` `agent-loop/lib/index.js:103-110`；运行片段 [20][23]。链路成立；但「唯一可靠」应改为「逐回合/可归因的可靠信号」，`subagent/end` 也是 completion 边（§0.1） |
| 4 | `src` 全目录 `ctx.on/ctx.once/.subscribe` 是否零命中；宿主是否有 `session/event`、`agent/status`、`agent/error`、`subagent/start\|end` 可订阅 | **通过** | 插件 16 文件 0 命中（[13]）；`dsh-session/lib/types/index.js:708-722`；`agent-loop/lib/index.js:798,880`；`lifecycle.js:47-61`；作用域 `dsh-scope/lib/index.js:327-338`（[10]） |
| 5 | 反例：`command/done` 是否只属斜杠命令；`subagent/end` 是否只在 activation dispose；它们能否覆盖普通成员投递 | **`command/done` 通过；`subagent/end` 不通过** | `commands/lib/index.js:302-345`；样本 seq723/724（[11][15]）；`subagent` 自然结算 `lib/index.js:1920-1976,1943,2034,2042` + `README.zh.md:117-121,209`（[17]）。`subagent/end` 会覆盖「单条/唯一命令」的完成，只是不能逐条归因 |
| 6 | 241 个文件是否逐个 sha256 与当前 app.asar 一致；app.asar mtime 是否仍为 2026-10-20 19:15:50 | **通过** | 241/241（archive、manifest、disk 三方一致），`mismatches=0`；`manager.js=3f7dd419…`；mtime `2026-10-20 19:15:50`，bytes 369,424,689（[0][1]） |
| 7 | 只读边界：plugin 的 M/?? 是否与本次无关；是否触碰 `workbench-live-readonly`；是否装停插件/改配置/重启/起 server | **通过** | git status：`evidence-index.js/index.js/test` 属 V06-EVID-001（18:19，HEAD 18:36 提交）；RUN-001 作者 28 次 write/edit 全在 `V06-RUN-001-*`；78 次 shell 无 install/restart/server；仅只读 settings（[21]） |
| 8 | 诚实性：unknown 是否覆盖真实不确定处；有没有把「事件可订阅」写成「事件已生效」 | **基本通过，但 B7 是「把错误写成确定」** | C1/C2/C3/C6/C7 与 A6/A7/A8 的 `note` 保留「未点火」边界，好；但 B7 对 `subagent/end` 给了错误确定性，而不是 unknown/待实测；B4 的「全仓零命中」超出实际扫描范围（[16][17][22]） |

## 3. 最小修订清单（复审阻断项）

1. **改 B7（含正文第 5 条、§1 第 5 条、summary）**：将
   「`observer.settle()` 只在该 activation 被 dispose 时调用；continuable 成员在一次 prompt 完成后仍常驻，不会 settle；单条命令完成必须用 turn/end」
   改为准确表述并补行号：
   - `subagent/end` 在 **activation 结算**时触发：显式 `dispose()`（`index.js:1704`）与**自然结算** `watchLocalSettlement→settlementState→close→finishDisposal`（`:1920-1976`、`:1943`、`:2042`）两条路径都会 `settle`。
   - continuable 子级在回合结束、inbox 无待处理、无自有后代时会被结算并 `resident.delete`（`:2034`），**不再驻留**；只有「空闲停放 inbox/待处理输入/自有后代」会保留（`README.zh.md:119,209`）。
   - 因此 `subagent/end.stopReason` 是 **epoch 级**完成信号：单条/唯一命令场景可覆盖，但不能区分同一 epoch 内的多条投递/多个 turn；要**逐命令归因**仍需 `agent/inbox/claimed.turn` + `turn/end`（作者 §5 的字段表本身不变，只需改「唯一/不能覆盖」的定性）。
   - 连带把正文第 5 条标题/首句（「不能当单条命令完成用」）与 summary 中「subagent/end 只在 activation dispose 触发」一并改掉。
2. **改 B4 的范围表述**：把「144 个宿主 `.js` 全量检索零命中 / 全仓无 `turnId`/`executionId`」限定为**抽取的 144 个 `.js`**；补一行「全归档扫描另命中 `dsh-tool-cordis/lib/types/api-catalog.js` 的 `PromptSubmitInput.turnId?`/`TurnStartInput.turnId`/`TurnCompleteInput.turnId`，但全包无实现文件，是否对插件可用待确认」，并把该项从「证实不可得」降级为 **unknown/需宿主确认**（不影响 C4「跨重启持久 run 标识」这一 needs-host 结论）。
3. 改完后**不需要重做抽取、哈希或会话实验**；B1–B3/B5/B6/B8/B9 与 A1–A13 的其余行不需要改动。建议作者在 report 的「读取时点」旁注明会话日志为 append-only、计数会随后续活动增长（作者已有时点，补一句即可）。

## 4. 非阻断建议

1. **A4 的运行样本标注**：父会话 seq5 是**客户端** user 消息（带 `clientTimeZone`），不是 subagent `prompt()` 投递；spawn 的初始 prompt 走 `lib/index.js:1460` 的 `source:{kind:'user'}`（无 rpcId）。建议把 A4 的「运行样本」降为「事件形状/持久化样本」，把「rpcId=requestId」明确标为 **follow-up prompt 的静态代码路径**（`types/index.js:310-315` + `lib/index.js:1561-1566,2218-2232`）。本次扫描到 46 条带 rpcId 的 spliced，均为客户端投递（[23]），可作为「字段确实落盘」的旁证，但不能替代 follow-up 实测。
2. **A3 行号**：`plugin/dsh-agent-team/src/index.js` 的 `ctx.subagents.prompt(...)` 在 **:94**，:93 是 `pendingIds.has(key)` 检查；建议改为 `:93-99`。
3. **§5 的 `turn` 来源括注**：「或 `turn/start.data.turn` 中第一条 `source.rpcId` 匹配的回合」不成立——`turn/start` 载荷只有 `{turn}`，没有 `source.rpcId`；应写成「以 `claimed.turn` 为准；无 claimed 时只能按投递顺序与 `turn/start` 时序做启发式，不能声称匹配 rpcId」。
4. **补一条「已接受但未被领取」的边界**：`prompt()` 可能返回 messageId 而消息因 activation 先结算/中断而未被 claim（无 `claimed`、无 `turn/end`）。建议在 unknown/C 表加一行「accepted-but-unclaimed 的完成判定」，或说明插件用 `agent/inbox/discarded`（`agent-loop/lib/index.js:205`）与超时兜底。这是「闭环」在异常路径上的真实缺口，不改也会误导实现者。
5. **可选的辅助完成信号**：`notifySettlement()`（`dsh-subagent/lib/index.js:2047-2062`）会向父 Session 投递一条结算通知消息；它与 `subagent/end` 同源，可在 B7 修订时作为「epoch 结束」的另一个可观测面提一句（不改变 turn/end 作为逐命令信号的结论）。
6. **B4 的 `runId` 表述**：全归档 `runId|RunId` 命中 17 个文件（含 `dsh-tool-workflow`、`dsh-hooks-claude-code`、`worker.cjs` 等）。作者的「runId 仅 subagent」在**抽取集 + 成员语境**成立；建议同样限定范围，避免被理解为全包唯一。

## 5. 未核实项（与我方边界）

1. **插件进程内实际收到 `session/event`/`agent/status`/`subagent/end`/`agent/inbox/claimed`**：本次与作者一样未点火（禁止改插件/重启），只做静态作用域与宿主先例核对。作者 C1 的 unknown 如实；本报告不把它升级为已验证。
2. **`agent/inbox/claimed` 对根级无 tag 插件监听者的实际投递**：作用域规则（`dsh-scope/lib/index.js:327-338`）与宿主内部 `ctx.on("agent/inbox/claimed")`（`dsh-subagent/lib/index.js:1862`，位于 agent 自己的 scope）支持，但根插件跨 scope 收该 agent 事件的运行时行为未实测。
3. **`dsh-tool-cordis/lib/types/api-catalog.js` 中 `TurnStartInput/TurnCompleteInput` 的实现与可达性**：全包只有声明、无实现文件；无法确认它对应哪个宿主服务、是否对 `dsh-agent-team` 这类插件开放。故本报告只据此推翻「零命中」，不据此声称「宿主已有可用 turnId」。
4. **事件在插件 HMR/重载窗口的丢失量**：事件不回放（B8/C2），窗口大小未实测；本次未制造重载。
5. **`snapshotEvents` 的替代路径（`sessionQuery.observeSession`）是否在插件 inject 面开放**：作者 C7 标「需宿主确认」；本次只读核对 `dsh-session/lib/types/index.js:566-567` 的 deprecated 文本与 `dsh-agent-loop/lib/index.js:75-78` 的注入，未做插件侧注入实验。

## 附录：执行命令与时点

| 时点（+08:00） | 命令 | 结果 |
|---|---|---|
| 18:30–18:38 | `& C:\nvm4w\nodejs\node.exe projects\workbench-v06\artifacts\v06-run-001-review-probe.mjs`（最终跑 18:38:14） | exit 0；stdout→`artifacts/v06-run-001-review-utf8.txt` 122,087 bytes / 1,067 行 |
| 18:36 | `git status --short`、`git log -1` | 只读；HEAD `37e57be`（V06-EVID-001 APPROVE，18:36:13） |
| 18:39 | `& <bundled python> -X utf8 projects\workbench-v06\artifacts\V06-RUN-001-tools\verify_evidence.py` | exit 0；`# citations=29 failures=0` |
| 18:38 | `Get-Item ...\app.asar` | 369,424,689 bytes；`2026-10-20 19:15:50` |
| 18:31–18:39 | 只读 grep/read：`dsh-subagent`、`dsh-agent-loop`、`dsh-session`、`dsh-scope`、`dsh-commands` 抽取副本与 `plugin/dsh-agent-team/src` | 见正文路径:行号 |

> 说明：本报告对作者产物的所有判断均来自上述独立复算；作者 `V06-RUN-001-utf8.txt` 仅用于对照其声明，不以其输出作为独立证据。会话日志为 append-only，计数随时点增长；本报告引用的是 2026-11-20T18:38 的采样值。
