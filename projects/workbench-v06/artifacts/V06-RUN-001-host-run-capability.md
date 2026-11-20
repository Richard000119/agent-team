# V06-RUN-001 宿主 Run 标识与命令完成事件可得性调研（rev.2）

- 任务：V06-RUN-001（engineering / architect，lane1）
- assignee：V06-RUN-001-architect-lane1
- 版本：**rev.2**（按独立复审 REJECT 的两项阻断 + 四项非阻断修订；修订对照见文末「七、rev.2 修订对照」，未改已通过部分：runId 易失、七类 reason、链路闭合、241 文件 hash）
- 方式：全程只读。只读解析 `app.asar`、只读读取会话日志与插件源码；未改宿主、未改 app.asar、未装/停插件、未重启 DSH、未起 server、未改 `plugin/dsh-agent-team/src`。
- 宿主：DSH Desktop `app.asar` = 369,424,689 bytes，mtime 2026-10-20 19:15:50（读取时点 2026-11-20 18:17–18:42 +08:00）
- 宿主版本：`@deepseek-ai/dsh-*` = 0.2.1-rc.2（subagent / session / agent-loop / api-session-controller / commands / scope / tool-cordis）
- 证据根目录：`artifacts/V06-RUN-001-host-extracts/`（241 个文件，均从 app.asar 按字节复制，sha256 清单见 `artifacts/V06-RUN-001-host-extracts/_extract-manifest.json`）；rev.2 补充根目录：`artifacts/V06-RUN-001-host-extracts-rev2/`（15 个文件，仅 `dsh-tool-cordis`，独立 manifest——**不覆盖**上文 241 文件清单，避免破坏已复核的三方 hash）。
- 原始输出：`artifacts/V06-RUN-001-utf8.txt`；结构化证据：`artifacts/V06-RUN-001-evidence.json`
- 归档内路径映射：`artifacts/V06-RUN-001-host-extracts/node_modules/@deepseek-ai/<pkg>/...` 对应 `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar\node_modules\@deepseek-ai\<pkg>/...`；行号即本目录副本的行号（rev2 条目同理，前缀换成 `V06-RUN-001-host-extracts-rev2/`）。
- 时点说明：会话日志为 append-only，本文的 `events/session 数` 是 2026-11-20 18:19–18:25 的采样值，会随后续活动增长（复审 18:38 采样为 791 事件/60 会话，不矛盾）。

> 证据分级说明：**运行时样本** = 本机真实会话日志（`DSH_HOME/sessions/.../session.v4.jsonl.zstd`，zstd 逐帧只读解码）中实际出现的记录；**静态代码路径** = 只读代码与作用域规则可推出、但本任务受只读约束未点火；**契约** = 宿主生成的 typert 契约声明；**全归档检索** = 只读遍历 app.asar 内文本文件的 token 扫描。四类均注明，不混用。

---

## 一、结论先行

1. **与成员执行相关的「Run 标识」只有一个，且是易失的。** 宿主对 subagent 每次 activation 生成 `runId = SubagentRunId(randomUUID())`，只出现在 `subagent/start` / `subagent/end` 两个 Cordis 事件载荷里（`dsh-subagent/lib/types/lifecycle.js:48`）。它不写 descriptor、不进 `subagent/catalog`、不在 `listDescendants` 行里，也不在 `prompt()` 返回值里；冷恢复重新 materialize 会换新 runId。因此它是「本次进程内这次运行」的标识，不是可持久引用的 Run。（另有一个 `tool-workflow/runId`，只属于 workflow 工具运行，与成员无关。）
2. **真正稳定、可持久、可复算的执行标识是 `sessionId + turn`。** `turn/start` 写 `{turn}`，`turn/end` 写 `{turn, reason}`（`dsh-agent-loop/lib/index.js:945,1029-1032`；运行样本：父会话 seq 317/425 `{"turn":1,"reason":{"kind":"completed"}}`）。`TurnEndReason` 有 `completed / aborted / blocked / error / max-tokens / interrupted / forked` 七种（`_notes/TurnEndReasonMap.declaration.txt`）。
3. **「命令投递 → 某回合 → 完成」这条链在现有宿主里可以闭合，不需要宿主新增 API，只需插件自己关联。** 关联键是 `prompt()` 返回的 `messageId` 与请求里的 `requestId`：
   - `prompt()` 返回 `{ messageId }`（`dsh-subagent/lib/types/index.js:329-331`）；
   - 落箱写 `agent/inbox/spliced { target, start, inserted:[UserMessage] }`，`submitAdmitted` 用 `options.source` 建消息并 `return message.id`（`dsh-subagent/lib/index.js:2218-2233`），所以 `inserted[].id = messageId`；`source.rpcId = requestId` 来自 `types/index.js:310-315`（**follow-up `prompt()` 的静态代码路径**；spawn 初始 prompt 走 `lib/index.js:1460` 的 `source={kind:'user'}`，**不带 rpcId**）；
   - `agent/inbox/claimed { message, turn }` 明确「这条消息在第 N 回合被领取执行」（`dsh-agent-loop/lib/index.js:103-110`）；
   - `turn/end { turn, reason }` 给出该回合的结束原因；
   - 异常边界：`prompt()` 返回 messageId 后若消息从未被 claim（activation 先结算/被中断），则既无 `claimed` 也无对应 `turn/end`，Outcome 必须停在 `unknown`（见 C9）。
4. **当前插件是纯轮询，且用了宿主已标记 deprecated 的读法。** 插件 `src` 全目录 grep `ctx.on(|ctx.once(|.subscribe(` **零命中**；`getAgents` 每次 HTTP 请求重新 `listDescendants`，`sessionView` 每次 `session.snapshotEvents()` 全量扫描（`plugin/dsh-agent-team/src/core.js:59`），而 `snapshotEvents` 在宿主里已标注「deprecated，new calls are prohibited」（`dsh-session/lib/types/index.js:566-567,581-583`）。事件层面宿主有 `session/event` 全量流、`agent/status`、`agent/error`、`subagent/start|end` 可订阅，插件一个都没用。
5. **`subagent/end` 是 epoch 级完成边，不能逐条归因到单条命令。** 它在**两条路径**都会触发：显式 `dispose()`（`dsh-subagent/lib/index.js:1704` → `close` → `finishDisposal(activation,true)`），以及**自然结算** `watchLocalSettlement`（`:1920-1976`；`settlementState` 在无自有后代、inbox 无待处理时判 `ready`，`:1943` 走 `close(…finishDisposal(activation,false))`）；两条路径最终都在 `:2042` `observer.settle()`，随后 `resident.delete`（`:2034`）。因此 continuable 子级在「回合结束 + inbox 无待处理 + 无自有后代」时会被结算释放，并不常驻；只有「空闲停放 inbox / 待处理输入 / 自有后代」才保留驻留（`README.zh.md:117-121`、`:209`）。单条/唯一命令场景下 `subagent/end` 可能恰好在完成时触发，但一个 epoch 可跨多条投递/多个 turn，**要逐命令归因仍必须用 `claimed.turn` + `turn/end`**；`subagent/end` 只证明 epoch 结束（`notifySettlement`（`:2047-2062`）是同一结算事实的父会话通知面）。
6. **宿主字面上的「命令完成事件」`command/done` 与工作台的管理动作无关。** 它是斜杠命令生命周期（`command/run` → handler → `command/done { commandId, kind }`），文档明确「Both are direct log-only appends — no turn wraps them」（`dsh-commands/lib/index.js:302-345`）。运行样本：`session-a69e4ca1` 的 `/compact` 一对 `command/run|done`（`commandId=cmd-98891c6d-1`，`kind=error`）。不能用它判定对成员投递的执行结果。
7. **不可得的关键项**：`prompt()`/`listDescendants()`/`Agent.status` 都不给 run/turn/完成状态；`Agent.status` 只有 `idle|running`（`dsh-agent-loop/lib/index.js:790-792`）；事件不重放，插件重载期间错过的完成只能靠读日志补。`turnId`/`executionId` 在**抽取的 144 个宿主 `.js`** 中零命中；全归档另在 `dsh-tool-cordis/lib/types/api-catalog.js` 命中仅有的声明（含 `TurnStartInput.turnId`），全包无实现文件，是否对插件可用待确认（C8）。

---

## 二、表 A：已证实可得

> 「读取时点」均为 2026-11-20 18:17–18:42 +08:00（归档、日志、插件源码同批读取）。行号均指 `artifacts/V06-RUN-001-host-extracts/` 下的字节级副本；`rev2:` 前缀的行号指 `artifacts/V06-RUN-001-host-extracts-rev2/` 下的副本。

| # | 项 | 标识/事件与数据形状 | 证据（路径:行号） | 证实方式 |
|---|---|---|---|---|
| A1 | 回合标识 | `turn/start { turn:number }`；`turn/end { turn:number, reason }`；每 session 自增 | `node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js:945`、`:1029-1032`；样本：父会话 seq 317 `turn=1 completed`、seq 425 `turn=2 completed` | 运行时样本 |
| A2 | 回合结束原因（含失败区分） | `TurnEndReason = completed / aborted{reason} / blocked / error{error} / max-tokens / interrupted / forked` | `_notes/TurnEndReasonMap.declaration.txt:3-11`；`dsh-subagent/lib/types/lifecycle.js:79-105`（`epochStopReason` 映射） | 契约 + 运行时样本 |
| A3 | 命令投递凭证 | `prompt()` 返回 `{ messageId }`（inbox 消息 id），无 run/turn | `dsh-subagent/lib/types/index.js:296-336`（返回在 `:329-331`）；插件调用点 `plugin/dsh-agent-team/src/index.js:93-99`（`ctx.subagents.prompt` 在 **:94**） | 静态代码路径 + 运行样本（`user/message.id`） |
| A4 | 投递落箱事实（持久） | `agent/inbox/spliced { target, start, inserted:[UserMessage] }`，`inserted[].id = messageId`；`source.rpcId = requestId` 仅 follow-up `prompt()` 路径 | 形状/持久化：`_notes/SessionEventMap.declaration.txt:18`，运行样本父会话 seq 5（**客户端** user 消息，`clientTimeZone=Asia/Shanghai`，不是 subagent 投递）；follow-up 的 rpcId：`dsh-subagent/lib/types/index.js:310-315` + `lib/index.js:1561-1566` + `:2218-2233`（后者 `return message.id`）；spawn 初始 prompt 无 rpcId：`lib/index.js:1460` | 运行时样本（形状/持久化）+ 静态代码路径（rpcId 关联） |
| A5 | 命令被某回合领取 | `agent/inbox/claimed { message, turn }` | `dsh-agent-loop/lib/index.js:103-110`；载荷说明 `dsh-agent-loop/README.zh.md:71` | 静态代码路径（未点火；该事件不进 session 日志） |
| A6 | 全量会话事件订阅 | `session/event (session, event)`，含 turn/step/tool/user/assistant/command/subagent/descriptor/catalog 等 | 派发：`dsh-session/lib/types/index.js:308-310`、`:708-722`；类型表：`_notes/SessionEventMap.declaration.txt:3-56`；宿主自身以此订阅：`dsh-api-session-controller/lib/index.js:1719`、`dsh-agent-loop/lib/index.js:976` | 静态代码路径 + 宿主同形先例 |
| A7 | 代理状态/失败事件 | `agent/status {agent,status:running|idle}`、`agent/error {agent,turn,step,error}`，载荷自动注入 `agent` | `dsh-agent-loop/lib/index.js:790-799`、`:876-885`；载荷注入：`dsh-agent/lib/types/dispatch.js:31-74`；宿主订阅先例：`dsh-api-session-controller/lib/index.js:3360-3368`、`dsh-experimental-agent-team/lib/index.js:1466-1469` | 静态代码路径 + 宿主同形先例 |
| A8 | 运行期生命周期事件 | `subagent/start {runId,provider,id,local}`；`subagent/end {…,stopReason,lastAssistantMessage?}`；事件契约 | `dsh-subagent/lib/types/lifecycle.js:47-61`；`dsh-subagent/lib/typert.host.js:1046-1131`；派发含父作用域 carrier：`lifecycle.js:21-38` | 静态代码路径（未点火） |
| A9 | 作用域准入规则（决定插件能否收到） | 无 scope tag 的监听者全收；带 tag 者仅收本 scope 及其祖先 | `dsh-scope/lib/index.js:315-338`（`tag===undefined → true`）；carrier 用法：`dsh-agent/lib/types/dispatch.js:49`、`dsh-session/lib/types/index.js:1014` | 静态代码路径 |
| A10 | 冷会话事件读取 | `sessionPersistence.open(id,'read')` → `handle.read(offset,length)` → `{eventState, events}`，不依赖 live session | `dsh-session-persistence-jsonl/lib/index.js:2482-2518`、`:56-93`；插件已注入该服务：`plugin/dsh-agent-team/src/index.js:18` | 静态代码路径 + 实际用同格式读日志成功（A1/A4 样本来自磁盘） |
| A11 | 轮询可得的回合投影 | `turnBoundary {lastTurn}`（agent-loop 自注册，必然存在）；`subagentTiming {settledMs,active,lastTurnCompleted}`、`subagent identity {mode,label,seq}`（subagent 已由运行样本证实加载）；`turnOutline [{turn,seq,prompt,response}]`（**本部署是否加载该插件未证实**，属部署差异） | `dsh-session-turn-outline/lib/types/projection.js:75-134`；`dsh-subagent/lib/types/projection.js:38-88`、`:142-156`；`turnBoundary` 用法：`dsh-agent-loop/lib/index.js:782` | 静态代码路径 |
| A12 | 工具调用标识 | `tool/call {turn,step,callId,name,arguments}`；`tool/result {turn,step,message,error?}` | 类型：`_notes/SessionEventMap.declaration.txt:13-14`；样本：父会话 seq 22 `callId=call_00_It4cXR3i9BAE0OjUE5gH6283` | 运行时样本 |
| A13 | 成员稳定标识 | `sessionId`（= childId = agent.id），持久、可跨重启 | `dsh-subagent/lib/types/list-children.js:122-157`；运行样本：`subagent/catalog {childId,...}` | 运行时样本 |

**范围外但同形的宿主实现**（作为「插件能这样订阅」的旁证，不作为本项目结论）：`@deepseek-ai/dsh-experimental-agent-team` 在根上下文直接 `ctx.on('agent/created'|'agent/status')`（`dsh-experimental-agent-team/lib/index.js:1466-1469`），`dsh-api-session-controller` 在根上下文 `ctx.on('session/event')` 并向客户端推事件（`:1719`）。这两个包与 `dsh-agent-team` 同属「根级 host 插件」，作用域条件一致。

---

## 三、表 B：证实不可得

| # | 项 | 事实 | 证据（路径:行号） | 证实方式 |
|---|---|---|---|---|
| B1 | `prompt()` 返回 Run/回合标识 | 只返回 `{ messageId }`；`requestId` 不被回显 | `dsh-subagent/lib/types/index.js:329-331`；`dsh-subagent/lib/index.js:3212` | 静态代码路径 + 插件实参对照 |
| B2 | `listDescendants/listChildren` 行含 runId / 完成状态 / 最后回合 | 行 = `{kind,id,parentId,depth,mode,label,activity,hasChildren}`；无 runId、无 stopReason、无 turn | `dsh-subagent/lib/types/list-children.js:99-158`（`:146-151` 组装行） | 静态代码路径 |
| B3 | `Agent.status` 含当前 turn / run | `get status()` 仅 `'idle'|'running'`（maintenance 也归 idle）；无 turn 字段 | `dsh-agent-loop/lib/index.js:790-792`；宿主自己的 `list_agents` 也只暴露 `running|inactive`：`dsh-tool-subagent-control/lib/types/list-agents.js:17-20,31-37` | 静态代码路径 |
| B4 | 全局 `turnId` / `executionId` 类型或字段（**范围已收窄**） | 在**抽取的 144 个宿主 `.js`** 中，`turnId|TurnId|executionId|ExecutionId` **零命中**；`runId` 9 处全在 subagent。全归档扫描（17,175 个文本文件，跳过 2 个 >8MiB）另命中 2 个文件：DevTools 协议字段（无关）与 `dsh-tool-cordis` 的 API 声明（见 C8，按 unknown 处理）。全归档 `runId|RunId` 命中 17 个文件：`dsh-subagent`×2、`dsh-tool-workflow`×3、`dsh-tool-ralph`、`dsh-tool-cordis`、`dsh-hooks-claude-code`、`dsh-session-format-v0-to-v1`、`dsh-session-persistence-jsonl/worker.cjs`、`dsh-client-ui-workflow-run`，另 5 个 OpenAI SDK 文件；除 workflow/ralph 运行外，均与「成员执行 Run」无关 | 抽取集检索：`artifacts/V06-RUN-001-utf8.txt` [6]；全归档检索：`[9]`、`[11]`；类型表 `_notes/SessionEventMap.declaration.txt`；`dsh-session-persistence-jsonl/lib/worker.cjs:7563-7564` | 全归档检索 |
| B5 | 持久化的 `SubagentRunId` | descriptor 只存 `{version,mode,provider,label,agentProvider,agentModel,agentReasoningEffort}`；catalog 只存 `{version,childId,childCreatedAt,mode,label}`；日志中无 runId | `dsh-subagent/lib/types/descriptor.js`（无 runId 字段）；运行样本：本会话 `subagent/descriptor` seq 0、父会话 `subagent/catalog` seq 609/610 | 运行时样本 |
| B6 | 宿主级「管理命令」概念，及 `command/done` 覆盖投递命令 | `command/run|done` 是斜杠命令生命周期，「no turn wraps them」，不覆盖 `subagents.prompt`。运行样本：`session-a69e4ca1` seq 723 `command/run {commandId:"cmd-98891c6d-1", name:"compact", args:"", source:{kind:"user"}}`、seq 724 `command/done {commandId:"cmd-98891c6d-1", kind:"error", text:"Compaction is unavailable because this process has an active compaction, or the agent is not idle."}`——同一 commandId 成对出现，且与成员投递无关 | `dsh-commands/lib/index.js:302-345`；契约 `_notes/SessionEventMap.declaration.txt:29-30`；样本见 `artifacts/V06-RUN-001-utf8.txt` [5] | 契约 + 代码路径 + 运行时样本 |
| B7 | 用 `subagent/end` **逐条归因到具体命令**（**rev.2 修正**） | `subagent/end` 是 **epoch 级**完成边：显式 `dispose()`（`:1704`）与自然结算 `watchLocalSettlement`（`:1920-1976`，`:1943` close）都会走 `finishDisposal` → `settle`（`:2042`），随后 `resident.delete`（`:2034`）；continuable 子级在回合结束且 inbox 为空时会被结算，不再驻留（`README.zh.md:117-121`、`:209`）。因此单条/唯一命令场景下它可能在完成时触发，但一个 epoch 可跨多条投递/多个 turn，**无法逐条区分**。逐命令归因只能用 `claimed.turn` + `turn/end` | `dsh-subagent/lib/index.js:1704,1920-1976,1943,2034,2042`；`dsh-subagent/README.zh.md:117-121`、`:209`；`notifySettlement`：`:2047-2062` | 静态代码路径 |
| B8 | 事件重放 / 补发（插件重载、进程重启后取回错过的完成） | 事件为 live 派发，无回放存储；只能读会话日志重建 | `dsh-session/lib/types/index.js:708-722`（append 时派发）；`dsh-subagent/lib/types/lifecycle.js:21-38` | 静态代码路径 |
| B9 | 从宿主 API 直接取「命令→回合→结果」绑定 | 宿主不提供该绑定；只给离散事实（messageId、claimed.turn、turn/end） | 同 A3/A5/A1；`dsh-subagent` 对外服务定义 `lib/typert.host.js` 无此方法 | 静态代码路径 |

**表 B 范围说明（rev.2）**：B4 的「零命中」只覆盖抽取的 144 个宿主 `.js`；全归档另有 `dsh-tool-cordis` 的 `turnId` 声明，其可得性按 **unknown / 需宿主确认** 记入 **C8**，不作为「已证实不可得」。

**补充说明（B6 的核实过程）**：对 `%DSH_HOME%/sessions` 下 agent-team 全部 59 个会话日志做只读逐帧解码（约 3.9 万条事件，扫描写入原始日志时为 39,123 条）：52 个会话含 `turn/end`；**1 个**会话含 `command/run|done`（`session-a69e4ca1`，即上表 `/compact` 样本，1 对）。这既证明 `command/*` 事件确实会在运行时落盘，也证明它对应「斜杠命令」而非成员投递——该样本发生在 agent 非 idle 时，属于命令被拒，与任何成员执行无关。

---

## 四、表 C：需宿主支持 / 无法确认

| # | 项 | 状态 | 原因与影响 | 证据 |
|---|---|---|---|---|
| C1 | 插件订阅 `session/event` / `agent/status` / `subagent/end` 的实际投递 | **unknown（未点火）** | 本次只读，禁止改插件、禁止重启；作用域规则与宿主同形先例都支持，但「插件进程内实际收到」需另一车道改代码并实测一次 | A6/A7/A9；`plugin/dsh-agent-team/src` 无任何订阅 |
| C2 | 事件在插件 HMR/重载期间的丢失窗口 | **unknown** | 事件不回放（B8）；重载期间 append 的事件不会被补发，只能读日志。宿主未提供 offset 订阅 API | B8 |
| C3 | `subagent/end.stopReason` 在 host teardown / 外部 provider 路径的准确性 | **unknown** | 代码显示由子会话 `turn/end` 折叠（`epochStopReason`）+ `agent/error` 失败记录决定；未实测 teardown 场景 | `dsh-subagent/lib/types/lifecycle.js:79-105`；`dsh-subagent/lib/types/activation.js:54-88` |
| C4 | 跨重启可引用的 Run 标识 | **需宿主支持** | 若 v0.6 账本要「命令 → Run」跨重启对账，需要宿主把 runId 写入 `subagent/descriptor` 或 session 事件，或提供 `prompt` 返回 run/turn | B5、B1 |
| C5 | 宿主级「命令完成事件」（不经插件关联） | **需宿主支持** | 现无「管理命令」实体；要宿主发 `command/...` 语义的完成事件，需要宿主新增，并携带命令 id 与回合 | B6、B9 |
| C6 | `session-query` / projection cache 是否在目标部署加载 | **无法确认（本机已加载）** | `listDescendants` 依赖 `sessionQuery`；插件的冷会话投影依赖 `sessionProjectionCache`。本机可用不代表所有部署可用，插件需运行时探测并降级 | `dsh-subagent/lib/types/list-children.js:67-82`；`plugin/dsh-agent-team/src/observe.js:77` |
| C7 | `snapshotEvents` 的替代路径是否对插件开放 | **需宿主确认/迁移** | 宿主标注 deprecated 且「new calls are prohibited」；建议改用 `session/event` 订阅或 `sessionQuery.observeSession`，但后者未列入插件 inject、未见于插件可用服务清单 | `dsh-session/lib/types/index.js:566-567,581-583`；`dsh-agent-loop/lib/index.js:75-78` |
| C8 | `turnId` 的宿主声明是否对插件可用（**rev.2 新增**） | **unknown / 需宿主确认** | 全归档仅在 `dsh-tool-cordis/lib/types/api-catalog.js` 命中 `PromptSubmitInput.turnId?`、`TurnStartInput{turnId}`、`TurnStartResult{turnId}`、`TurnCompleteInput{turnId,answer,durationMs,isAborted,reason,agentId?,usage?}`，属 `ModEvents`（`session.start/session.end/prompt.submit/turn.start/turn.complete/tool.call/command.run/ui.render`）这套 mod 触发器的类型目录。全归档同 token 扫描 `ModRegister|ModsApi|prompt.submit|turn.complete` 仅命中该 catalog（其余为 OpenAI SDK 无关命中）→ **只有声明、没有实现文件**；无法确认它对应哪个宿主服务、是否对 `dsh-agent-team` 这类 Cordis 插件开放。故不改变「逐命令完成用 turn/end」的结论，但不能再写「全仓无 turnId」 | `rev2:node_modules/@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js:6186-6204`（ModEvents）、`:6506-6509`（PromptSubmitInput）、`:8290-8317`（TurnComplete/TurnStart）；全归档扫描 `artifacts/V06-RUN-001-utf8.txt` [9] |
| C9 | `accepted 但从未 claimed`、也无对应 `turn/end` 的完成判定（**rev.2 新增**） | **unknown（必须停 unknown，不能推断成败）** | `prompt()` 可能返回 messageId 后，消息因 activation 先结算/被中断而从未被 claim：此时没有 `agent/inbox/claimed`、也没有该回合的 `turn/end`。可观测的替代面只有 `agent/inbox/discarded {message}`（`dsh-agent-loop/lib/index.js:205`）与插件侧超时；两者都不能证明「执行成功/失败」，只能证明「未执行/被丢弃」。插件必须保持 `unknown` 并标注原因 | `dsh-agent-loop/lib/index.js:197-207`；链路各环见 A3/A4/A5/A1；`subagent/README.zh.md:121`（失败/未认领的结算语义） |

---

## 五、对 v0.6 的最小绑定建议（只做字段与来源，不改代码）

以「一次管理动作 = 一条 `prompt` 投递」为单位，插件侧可自洽产出：

| 字段 | 来源 | 可得性 |
|---|---|---|
| `requestId` | 插件入参（`index.js:89-93`） | 已有 |
| `childSessionId` | 入参 / `listDescendants` 行 `id` | 已有 |
| `messageId` | `prompt()` 返回值 | 已有 |
| `turn` | `agent/inbox/claimed.turn`（**唯一可靠来源**）；无 `claimed` 时只能按投递顺序与 `turn/start` 时序做启发式，不能声称按 rpcId 匹配（`turn/start` 载荷只有 `{turn}`） | 需订阅/关联 |
| `startedAt` | `turn/start.time` / `claimed` 时点 | 需订阅 |
| `endedAt` | `turn/end.time` | 需订阅 |
| `outcome` | `turn/end.reason.kind` → `completed / aborted / blocked / error / max-tokens / interrupted`；**若从未 claimed / 无该回合 turn/end → `unknown`**（C9） | 需订阅 |
| `epochOutcome` | `subagent/end.stopReason`（epoch 级，不可逐条归因；见 B7） | 需订阅，可选 |
| `runId` | `subagent/end.runId`（仅本次进程内有效） | 可选，且不可持久引用 |
| `evidenceSeq` | 触发判定的事件 `seq`（`turn/start` / `turn/end`） | 需订阅 |

结论：**Outcome 从 `unverified` 升级到 `verified` 在现有宿主上可实现**，代价是插件侧增加事件订阅与「requestId ↔ messageId ↔ turn」关联；不需要宿主新增 API。异常路径（accepted-but-unclaimed）必须保持 `unknown`（C9）。若要求「不依赖插件关联、跨重启仍成立」的 Run/命令完成，则属于宿主能力缺口（C4/C5）；`turnId` 的宿主声明存在但不可用（C8）。

---

## 六、本次实际执行的验证

完整命令原文、exit code、输出摘录与时间见 `artifacts/V06-RUN-001-utf8.txt` 与 `artifacts/V06-RUN-001-evidence.json`。摘要：

1. `python -X utf8 artifacts/V06-RUN-001-tools/asar_read.py list 'node_modules/@deepseek-ai/[^/]+/package\.json$'` → 313 个宿主包（exit 0）。
2. `python -X utf8 artifacts/V06-RUN-001-tools/asar_read.py extract ...` → 17 个包、241 个文件、单一 manifest（exit 0）。归档只读打开，未写入。rev.2 另把 `dsh-tool-cordis` 抽到独立目录 `V06-RUN-001-host-extracts-rev2/`（15 文件，独立 manifest），**不覆盖** 241 文件清单。
3. `python -X utf8 artifacts/V06-RUN-001-tools/verify_evidence.py` → **rev.2 复跑 38 处引用逐行回放 + 每文件 sha256**（35 处 base + 3 处 rev2；输出 `citations=38 (base=35 rev2=3) failures=0`，`manifest cross-check = True`）。
4. `python -X utf8 artifacts/V06-RUN-001-tools/scan_archive.py '<regex>'` → 全归档文本扫描（17,175 文件、跳过 2 个 >8MiB）：`turnId|TurnId|executionId|ExecutionId` 命中 2 文件；`ModRegister|ModsApi|prompt.submit|turn.complete` 命中 5 文件（仅 catalog 为宿主声明，其余为 OpenAI SDK 无关命中）。
5. `node artifacts/V06-RUN-001-tools/inspect_session.js <session.v4.jsonl.zstd> ...` → 逐 zstd 帧只读解码：父会话 628 事件（`turn/end` ×5，含 `{turn,reason}`）、本会话 452 事件（`subagent/descriptor` seq 0）、`agent/inbox/spliced`、`user/message.source.rpcId`、`tool/call.callId` 样本；`scan_sessions.js` 扫 59 会话定位 `command/run|done` 样本。
6. `Select-String -Path plugin\dsh-agent-team\src\*.js -Pattern 'ctx\.on\(|ctx\.once\(|\.subscribe\('` → 零命中（纯轮询证据）。
7. sha256 交叉校验：`dsh-subagent/lib/types/manager.js` = `3f7dd4199579…`，与既有 `projects/workbench-p0/artifacts/model-evidence/source-manifest.json:78-81` 记录一致 → 归档自 2026-11-20 证据批次以来未变。
8. 未执行、也未尝试：安装/卸载插件、改宿主配置、写 app.asar、重启 DSH、起替代 server、修改 `plugin/dsh-agent-team/src`、触碰 `projects/workbench-live-readonly`。

---

## 七、rev.2 修订对照（对复审报告的逐条回应）

| 复审条目 | 类型 | 本版处置 | 落点 |
|---|---|---|---|
| §0.1 / §1.6「`subagent/end` 只在 dispose、不能覆盖单命令」 | **阻断 A** | 改为「epoch 级完成边」：显式 dispose（`:1704`）+ 自然结算（`:1920-1976`→`:1943`→`finishDisposal`→`:2042`，`:2034` `resident.delete`）；continuable 子级回合结束且 inbox 为空会被结算；逐命令归因必须用 `claimed.turn` + `turn/end` | 正文第 5 条；B7；§5 `epochOutcome` 行 |
| §0.2 / §1.7「全仓无 `turnId`/`executionId`」 | **阻断 B** | 收窄为「抽取的 144 个 `.js` 零命中」；新增 C8 记录全归档 `dsh-tool-cordis/lib/types/api-catalog.js` 的 `ModEvents`/`TurnStartInput.turnId` 等声明（仅有声明、无实现文件），并说明不改变「逐命令完成用 turn/end」的结论 | 正文第 7 条；B4；**C8（新增）** |
| §4.1 A4 运行样本误标 | 非阻断 | 明确父会话 seq 5 是**客户端** user 消息（带 `clientTimeZone`），不是 subagent 投递；spawn 初始 prompt 走 `lib/index.js:1460` 的 `source={kind:'user'}`（无 rpcId）；`rpcId=requestId` 标为 follow-up `prompt()` 的**静态代码路径**（`types/index.js:310-315` + `lib/index.js:1561-1566,2218-2233`） | A4 |
| §4.2 A3 行号 | 非阻断 | 改为 `plugin/dsh-agent-team/src/index.js:93-99`，并注明 `ctx.subagents.prompt` 在 **:94** | A3 |
| §4.3 §5 `turn` 来源括注 | 非阻断 | 删掉「`turn/start` 中按 `source.rpcId` 匹配」（该载荷只有 `{turn}`）；改为「以 `claimed.turn` 为准；无 claimed 只能做时序启发式，不能声称按 rpcId 匹配」 | §5 `turn` 行 |
| §4.4 accepted-but-unclaimed | 非阻断 | 新增 C9：无 `claimed`、无 `turn/end` 时必须停在 `unknown`；可观测替代面只有 `agent/inbox/discarded {message}` 与超时，均不能证明成败 | **C9（新增）**；正文第 3 条异常边界 |
| §4.5 `notifySettlement` 辅助面 | 非阻断 | 在 B7/第 5 条注明 `notifySettlement`（`:2047-2062`）是同一 epoch 结算事实的父会话通知面 | 第 5 条；B7 |
| §4.6「runId 仅 subagent」范围 | 非阻断 | B4 注明全归档 `runId` 命中 17 文件（含 workflow/hooks/format/worker），除 workflow 运行外与成员 Run 无关 | B4 |
| §3.3 会话日志 append-only | 建议 | 头部加时点说明：计数为 18:19–18:25 采样值，会随活动增长 | 头部「时点说明」 |

**未改动**（复审已通过）：A1/A2/A5–A13 的事实与行号、B1–B3/B5/B6/B8/B9、runId 易失性、七类 reason、链路闭合、241 文件 hash、只读边界。
