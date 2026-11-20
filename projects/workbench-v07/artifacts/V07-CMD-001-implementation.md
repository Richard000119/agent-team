# V07-CMD-001 实现说明：命令结局归因后端与 Agent 模型路线暴露

- 任务：V07-CMD-001（engineering / developer，lane1）
- assignee：`V07-CMD-001-developer-lane1`
- 插件：`plugin/dsh-agent-team`，版本常量仍为 `0.5.1`（`package.json` 禁止改）
- 方式：只读解析 `app.asar`；只新增 `src/command-outcome.js`、`test/command-outcome.test.js`，只改 `src/index.js`
- 宿主：`C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar` = 369,424,689 bytes，mtime 2026-10-20 19:15:50；本机 Node v24.17.0
- 证据副本：`projects/workbench-v07/artifacts/V07-CMD-001-host-extracts/`（16 个宿主源文件，字节级从归档只读复制，清单 `_manifest.json`；归档本身未被写入）
- 行号约定：本文所有 `node_modules/@deepseek-ai/...:N` 指**归档内路径**，行号即上述字节级副本的行号

> 前置事实沿用 `projects/workbench-v06/artifacts/V06-RUN-001-host-run-capability.md`（复审 APPROVE）的第 1–7 条，未重新发明。本文只补「本车道实测/复核到的宿主 API 原文」。

---

## 一、结论先行

1. **升级点**：`accepted` 不再是终点。管理动作现在有三段可核验事实链 `registered → claimed(turn) → settled(reason)`，没有走完这条链的一律 `unknown`。
2. **稳定标识是 `sessionId + turn`，不是 runId。** 归约器只用 `(childSessionId, turn)` 定位 `turn/end`，从不引用 runId（`subagent/start|end` 的 runId 每 activation 一个 randomUUID，不持久）。
3. **`agent/inbox/claimed` 是 live-only**，所以订阅必须在 `apply()` 就建好、`register()` 必须在 `control()` 之前。这两条都在测试里可证（§五、§九）。
4. **本次没有伪造任何事件面**：若宿主未提供 `ctx.on`（或注册抛错），订阅标记为不可用，`command-outcome` 明确报 `subscriptionAvailable:false` + 原因，全部结局为 `unknown`。`test/host.test.js`、`test/p0-host.test.js` 的假 ctx 正属此类，所以既有机型仍全绿。
5. **账本与推断分离**：`manager-store` 的 `outcome.status` 恒为 `'unverified'`，逐字未改；真实结局由归约器给出，两者在同一个 JSON 响应里并列（`ledgerOutcome` 与 `resolved`）。
6. **模型路线**：`getAgents()` 每行新增 `route:{provider,model,reasoningEffort?} | null`，来源 `ctx.agents.get(id).options`；取不到就是 `null`，**不用父会话模型填充**，其余字段语义不变。

---

## 二、真实事件 API 证据（路径:行号）

### 2.1 `ctx.on` / `ctx.once` 的真实签名

| 事实 | 证据（归档内路径:行号） |
|---|---|
| `on(name: string \| symbol, listener: (...args) => any, options?: boolean \| EventOptions): () => void` | `node_modules/@deepseek-ai/cordis/src/events.ts:277-302` |
| `once(name: string, listener, options?)` 实现为 `this.on` + 首次调用自注销 | `node_modules/@deepseek-ai/cordis/src/events.ts:304-318` |
| 监听器以 fiber effect 落盘，注销随 fiber 卸载自动完成；`on()` 先 `assertActive()` | `events.ts:254-260`、`:288-294` |
| **事件名不做白名单校验**：直接 `this._hooks[name] ||= []` | `events.ts:299-301` |
| 监听器快照按上下文过滤器筛选：`hook.global \|\| !filter \|\| filter.call(thisArg, hook.ctx)` | `events.ts:171-174` |
| `dispatch(type,args)` 用两次 `args.shift()` 吃掉 `thisArg` 与事件名，**剩余参数才是回调实参** | `events.ts:165-175` |

> 结论：`ctx.on('session/event', (session,event)=>…)` 与 `ctx.on('agent/inbox/claimed', payload=>…)` 是宿主真实支持的注册方式；`ctx.once` 存在但本实现不用（需要持续订阅）。

### 2.2 `session/event` 的签名与载荷

| 事实 | 证据 |
|---|---|
| 每次 `commit()` 派发 `session/event`，回调实参是 `[session, event]` | `node_modules/@deepseek-ai/dsh-session/lib/types/index.js:702-722`（`const callbackArgs=[this,event]` 在 `:714`） |
| 派发键 = `[carrier,'session/event', session, event]`，过滤器按 carrier 的 `[Context.filter]` 判定 | 同上 `:716`、`:721` + `events.ts:171-174` |
| 会话事件形状 `{type, seq, time, data}`；`time` 为 `Date.now()` 毫秒 | `dsh-session/lib/types/index.js:396`、`:655-657`、`:681-683` |
| 监听器异常被逐个包含，不会打断投递 | `dsh-session/lib/types/index.js:311-323` |

### 2.3 `agent/inbox/claimed` 的签名、载荷与 live-only 性质

| 事实 | 证据 |
|---|---|
| `claim(target, turn)` **只** `this.dispatch.emit('agent/inbox/claimed',{message,turn})`，**没有任何 `session.append`** → 不落盘、不可重放 | `node_modules/@deepseek-ai/dsh-agent-loop/lib/index.js:103-111`（emit 在 `:106-109`） |
| 派发器 `this.dispatch = agentEvents(loopCtx, this)`，载荷自动注入 `agent`（= 该成员 Agent） | `dsh-agent-loop/lib/index.js:777`；注入实现 `node_modules/@deepseek-ai/dsh-agent/lib/types/dispatch.js:31-62`（`fused(payload)=> ({...payload, agent})` 在 `:37-42`） |
| 因此回调实参为 **单个对象** `{message, turn, agent}`（`args` 被 `dispatch` 两次 shift 后只剩载荷） | `dispatch.js:44-62` + `events.ts:165-175` |
| `turn/start` 先于 claim 落盘：`session.append('turn/start',{turn})`，随后 `preStep` → `inbox.claim(target, position.turn)` | `dsh-agent-loop/lib/index.js:937-949`（`:945`）、`:956-958`、`:902-906` |
| `agent.id` 与 `childSessionId` 同一标识 | `dsh-agent/lib/types/index.js:346-353`（`get(id)` 注释「the shared agent/session id to look up」） |

### 2.4 作用域准入：无 tag 插件能收到带 scope 的事件

| 事实 | 证据 |
|---|---|
| 载体过滤器：`scopeOf(ctx) === undefined → return true`（untagged 监听者全部收到，含任意 scope 的派发） | `node_modules/@deepseek-ai/dsh-scope/lib/index.js:327-338`（判定在 `:331-334`） |
| 只有 `createScope()` 会写 `[kScope]`（`fiber.ctx.extend({[kScope]:key})`）；root/普通插件 ctx 没有该符号 | `dsh-scope/lib/index.js:229`、`:296-306` |
| 插件 fiber 的 ctx 是 `parent.extend({fiber:this})`（原型继承，不写 `[kScope]`） | `node_modules/@deepseek-ai/cordis/lib/index.js:1052-1054`、`:1704-1710` |
| 插件管理器/加载器**不**使用 `createScope` | 对 `dsh-plugin-manager/lib/index.js`（105,339 B）与 `cordis-plugin-loader/lib/index.js` grep `createScope|kScope|scopeTarget|dsh-scope` → 0 命中 |

> 结论：本插件这类「无 scope tag 的根级宿主插件」在静态代码路径上**应当**收到 `session/event` 与 `agent/inbox/claimed`。但这仍是静态推论（V06-C 类 C1 未点火），因此运行时把「订阅是否可用 + 是否真的收到过事件」做成可观测字段（§七），不假装成功。

### 2.5 七类 `turn/end.reason.kind` 的构造点（本文自证，不引用 V06 的 `_notes`）

| kind | 构造处（归档内路径:行号） | 语义 |
|---|---|---|
| `completed` | `dsh-agent-loop/lib/index.js:966`、`:1165`、`:1167` | 回合正常收束 |
| `blocked` | `dsh-agent-loop/lib/index.js:961` | pre-step 被拒（hook deny / policy），输入被回退 |
| `aborted` | `dsh-agent-loop/lib/index.js:1013-1017` | 取消信号（用户中断/teardown）；`reason: cause` |
| `error` | `dsh-agent-loop/lib/index.js:1019-1026` | 抛错收束；`error` 为 `LlmError.failure` 或 `{message,code}` |
| `max-tokens` | `dsh-agent-loop/lib/index.js:1163` | 步结束原因是 token 上限 |
| `interrupted` | `dsh-session/lib/index.js:898-908` | 崩溃恢复的合成闭合事件（`interruptedTurnClosers`） |
| `forked` | `dsh-session/lib/index.js:927-936`（`:935`） | fork 种子对未闭合回合的合成闭合事件 |

`turn/end` 落盘于 `dsh-agent-loop/lib/index.js:1027-1032`（`session.append('turn/end',{turn,reason})`），因此在 `finally` 里必然发出的前提下，`turn/end` 是**该回合唯一的终态事实**。

### 2.6 `requestId ↔ messageId ↔ turn` 关联链的宿主原文

| 环节 | 证据 |
|---|---|
| `prompt()` 返回 `{messageId}`，不含 run/turn | `node_modules/@deepseek-ai/dsh-subagent/lib/types/index.js:296-336`（返回在 `:329-331`） |
| `source.rpcId = request.requestId`（follow-up `prompt()` 专有） | `dsh-subagent/lib/types/index.js:310-315` |
| `submitAdmitted` 用该 source 建消息、投递给子 Agent、返回 `message.id` | `dsh-subagent/lib/index.js:2217-2233`（`return message.id` 在 `:2232`） |
| 投递真正落到**子** Agent：`local.handle.agent.steer(message)` / `.followup(message)` | `dsh-subagent/lib/index.js:1585-1591` |
| 落箱写 `agent/inbox/spliced {target,start,inserted}`，`inserted` 就是该消息对象（含 `id`/`source.rpcId`），且**是 session.append → 持久** | `dsh-agent-loop/lib/index.js:180-208`（append 在 `:204`，`inserted` 原样写入在 `:196-202`） |
| `prompt()` 之前落箱在途 → 必须在投递前注册（时序证明见 §五） | 同上；`dsh-subagent/lib/index.js:2228`（`deliver` 同步发生在 `submitAdmitted` 内） |

### 2.7 `ctx.agents.get(id).options` 的真实形状

| 事实 | 证据 |
|---|---|
| 服务名 `agents`：`super(ctx,'agents')` | `node_modules/@deepseek-ai/dsh-agent/lib/types/index.js:43` |
| `get(id)` 返回 live agent，id 即 session id | `dsh-agent/lib/types/index.js:346-353` |
| Agent 构造函数保存 `this.options = options` | `dsh-agent-loop/lib/index.js:771-774`（`:774`） |
| `options.provider` / `options.model` / `options.reasoningEffort` 被宿主自己读取 | `dsh-agent-loop/lib/index.js:1179-1185` |
| 宿主自身就从 `agent.options` 取 provider/model | `dsh-agent-loop/lib/index.js:1591-1592`（`context.agent?.options.provider/model`）；`dsh-subagent/lib/index.js:2236`（`const {provider,model}=agent.options`） |

---

## 三、状态机

```
                       register(requestId, childSessionId, …)
                                     │
                                     ▼
                              ┌─────────────┐
                       ┌──────│ registered  │──────┐
                       │      └─────────────┘      │
     agent/inbox/spliced│  （unclaimed 超时）        │ agent/inbox/claimed
     source.rpcId 命中   │   derived:              │  message.id 或 source.rpcId 命中
                       │   claim-timeout        │
                       │   → outcome: unknown   ▼
                       │                 ┌─────────────┐
                       └───────►（不迁移）│  claimed    │
                                         │  turn = N   │
                                         └─────────────┘
                                                │
                              turn/end {turn = N, reason}
                                                │
                                                ▼
                                         ┌─────────────┐
                                         │  settled    │
                                         │  reason.kind│
                                         └─────────────┘
```

- 状态只有三个：`registered`、`claimed`、`settled`，落在 `.agent-team-manager/outcomes.json` 的 `records[*].state`。
- **终态唯一入口**：`settled` 只能由 `turn/end` 且 `event.data.turn === record.turn` 且 `session.id === record.childSessionId` 触发；其它一律忽略并计数。
- **`unknown` 是地板**：`deriveOutcome()` 只有 `state === 'settled'` 才可能给出非 `unknown`；任何未走完链的记录永远 `unknown`。
- 归约器不删记录、不改写历史：`settled` 之后再来的任何事件都不再改动该记录（幂等）。

### 3.1 派生的（非状态机的）`reason` 取值

`state` 之外，`deriveOutcome()` 另给出人可读的 `reason`，用于区分「为什么还是 unknown」：

| `state` | 条件 | `outcome` | `reason` |
|---|---|---|---|
| `settled` | — | 见 §四映射 | `reasonKind`（七类之一；无 kind 则 `null`） |
| 任意 | `subscriptionAvailable === false` | `unknown` | `subscription-unavailable` |
| `claimed` | 无匹配 `turn/end` | `unknown` | `claimed-without-terminal-event` |
| `registered` | 已落箱、未领取 | `unknown` | `delivered-not-claimed` |
| `registered` | 未落箱、未超过 `claimTimeoutMs` | `unknown` | `awaiting-claim` |
| `registered` | 未落箱、已超过 `claimTimeoutMs`（默认 120s） | `unknown` | `claim-timeout` |
| （无记录） | — | `unknown` | `not-registered` |

> `claim-timeout` 与 `awaiting-claim` 都是 `unknown`；超时只是让「一直没被领取」这件事在界面上有个明确说法，**不会**被换算成失败或成功。

---

## 四、事件映射表

### 4.1 消费的事件（只有三条路径会改状态）

| # | 事件 | 通道 / 回调签名 | 匹配条件 | 迁移 | 证据 |
|---|---|---|---|---|---|
| E1 | `agent/inbox/spliced` | `session/event` → `(session,event)`；`event.data.inserted[]` | `session.id === childSessionId` 且某个 `inserted[].source.rpcId === requestId`（或该 `inserted[].id` 已绑定过） | 绑定 `messageId`/`deliveredAt`/`deliveredSeq`，`state` 仍 `registered` | `dsh-agent-loop/lib/index.js:196-204`；`dsh-session/lib/types/index.js:714-721` |
| E2 | `agent/inbox/claimed` | **独立通道** `agent/inbox/claimed` → `(payload)`；`payload={message,turn,agent}` | `payload.agent.id === childSessionId`（缺省时退化为仅按 messageId 匹配）**且**（`message.id === record.messageId` 或 `message.source.rpcId === requestId`）**且** `turn` 为整数 | `registered → claimed`，写 `turn`/`claimedAt` | `dsh-agent-loop/lib/index.js:103-111`；`dsh-agent/lib/types/dispatch.js:37-62` |
| E3 | `turn/end` | `session/event` → `(session,event)`；`event.data={turn,reason}` | `session.id === childSessionId` **且** `record.state === 'claimed'` **且** `event.data.turn === record.turn` | `claimed → settled` | `dsh-agent-loop/lib/index.js:1027-1032` |

### 4.2 明确忽略的事件（永不改变结局，只计数）

| 事件 | 忽略理由 | 证据 |
|---|---|---|
| `subagent/end` / `subagent/start` | epoch 级完成边；一个 epoch 可跨多次投递/多个 turn，无法逐条归因 | `dsh-subagent/lib/index.js:1704`、`:1920-1976`、`:2034`、`:2042` |
| `command/done` / `command/run` | 斜杠命令生命周期，与成员投递无关（`no turn wraps them`） | `dsh-commands/lib/index.js:302-345` |
| `agent/inbox/inserted` / `agent/inbox/discarded` | `inserted` 是 `spliced` 的同批伴随派发；`discarded` 只能证明「未执行」，不能证明成败 | `dsh-agent-loop/lib/index.js:204-206`；`:197-207` |
| `agent/status` / `agent/error` / 其它 | 非终态；`agent/status` 只有 `idle|running` | `dsh-agent-loop/lib/index.js:790-799`、`:876-885` |
| 任何未列出的 `session/event` | 与本命令无关 | — |

被忽略的事件进 `stats.ignoredBy[<label>]` 计数（`ignored:subagent/end`、`turn-end-unmatched`、`spliced-unmatched` …），可在 `command-outcome` 响应里读到，用于证明「不是没收到，而是不该归因」。

### 4.3 `turn/end.reason.kind → 结局`（唯一映射表）

| `kind` | 结局 | 理由 |
|---|---|---|
| `completed` | `succeeded` | 回合正常收束 |
| `aborted` | `interrupted` | 取消信号（用户中断/teardown），工作被打断 |
| `interrupted` | `interrupted` | 崩溃恢复的合成闭合，同样是「没跑完」 |
| `error` | `failed` | 抛错收束 |
| `blocked` | `failed` | pre-step 被拒，输入被回退（宿主注释：declined, not done） |
| `max-tokens` | **`truncated`** | 见下 |
| `forked` | `unknown` | fork 种子的合成闭合，不含任何「本命令完成」语义 |
| 未知 kind（`TurnEndReason` 是 merge-extensible，后端可能新增） | `unknown` | 给不出名字的原因不能当成功；`epochStopReason` 的 `default` 也按失败处理（`dsh-subagent/lib/types/lifecycle.js:98-104`） |
| `reason` 缺失 / 非对象 | `unknown` | 无终态事实 |
| **从未 claimed / 无匹配 `turn/end`** | **`unknown`（永不成功）** | V06 C9：`accepted-but-unclaimed` 不可判成败 |

**为什么 `max-tokens` 映射成 `truncated` 而不是 `unknown`，也不许算成功**：
1. 它是一个**确定发生**的终态事实——宿主真的发出并落盘了 `turn/end`（`dsh-agent-loop/lib/index.js:1163` → `:1029`），信息量为「回合因 token 上限被截断」。
2. 折进 `unknown` 会把这个已知事实丢掉，让「模型输出被截断」和「根本没被领取」在界面上同形，操作者无法区分该重发还是该缩小任务。
3. 折进 `succeeded` 是把未完成的工作报成完成，属于本任务明确禁止的伪造。
4. 因此单列 `truncated`：不是成功、不是失败、不是未知，而是「已执行但结果不完整，需要人工判断是否重发」。它同样**不会**让账本记录变成已验证。

---

## 五、时序证明：注册必须早于投递

### 5.1 为什么必须早

宿主投递路径（全部在一次 `await ctx.subagents.prompt(...)` 内**同步**完成落箱）：

```
prompt()                                   dsh-subagent/lib/types/index.js:296
 └─ source = {kind:'user', rpcId: request.requestId}   :310-315
 └─ deliverSubagentPrompt → manager.queuePrompt/steerPrompt   :330, lib/index.js:3087-3088
     └─ submitAdmitted                     lib/index.js:2217
         ├─ createUserMessage({content, source})   :2219-2222   ← message.id 在这里生成
         ├─ deliver() → 子 Agent steer/followup     :2228, :1589-1590
         │    └─ inbox.splice → session.append('agent/inbox/spliced', {inserted:[message]})   agent-loop:204
         └─ return message.id                        :2232
 └─ prompt() 返回 {messageId}                types/index.js:329-331
```

`agent/inbox/spliced` 在 `prompt()` **返回之前**就已经派发完；`agent/inbox/claimed` 更甚——它是 live-only 派发（无 append），一旦错过就没有任何补偿通道（V06 B8）。所以「先拿到 `messageId` 再订阅」在结构上不可能。

### 5.2 本实现怎么保证

`src/index.js`：

1. `apply()` 里 `const outcomes=createCommandOutcomes({root:config.workspaceRoot})` 后**立即** `outcomes.installSubscription(ctx)`（不是等到某个请求）。测试 `apply() installs both live subscriptions before any request` 断言 `ctx.on` 在 `apply` 期间被调用两次，顺序为 `session/event` → `agent/inbox/claimed`。
2. `dispatch()` 里 `await metadata.reserve(...)` 之后、**`await control(...)` 之前**调用 `outcomes.register({...})`（`src/index.js`，`dispatch` 内 `reserved.existing` 早退分支之后）。

### 5.3 测试怎么证明（不是靠读代码）

`test/command-outcome.test.js` 的 `management dispatch registers before delivery` 用一个**只有先 register 才能收到事件**的假 ctx：

- 假 `subagents.prompt` 在**被调用的同一同步栈内**（即宿主真实行为）依次触发：
  `session/event(agent/inbox/spliced{inserted:[{id,source:{rpcId:requestId}}]})` → `turn/start` → `agent/inbox/claimed{message,turn,agent}`，然后才 `return {messageId}`。
- 先做对照组：在**任何 dispatch 之前**投递一次同形事件（`rpcId:'req-early'`, `turn:99`），然后 `turn/end {turn:99}`。结果 `records` 为空、`stats.ignoredBy['spliced-unmatched']===1`、`stats.ignoredBy['claimed-unmatched']===1` —— 这正是「订阅晚于/注册晚于投递」会发生的事。
- 再做真实 dispatch：由于 `register` 已在 `control()` 之前执行，`prompt()` 内触发的三条边全部命中，`stats.applied===3`（delivered + claimed + settled），`resolved.outcome==='succeeded'`。
- 断言把两侧钉死：真实命令成功（3 次 applied），对照组未命中（各 1 次 unmatched 且**恰好只有 1 次**，说明不是「事件都没收到」而是「注册前收到所以不归因」）。

> 换句话说：如果 `register` 被挪到 `control()` 之后，`prompt()` 内触发的 spliced/claimed 会落到对照组那一侧，测试会看到 `ignoredBy['spliced-unmatched']===2` 且 `resolved.outcome==='unknown'`，立即失败。

---

## 六、持久化与降级策略

### 6.1 文件

- 路径：`<workspaceRoot>/.agent-team-manager/outcomes.json`（与 `manager-store.js` 的 `management.json` 同目录同风格）。
- 形状：

```json
{
  "version": 1,
  "updatedAt": "2026-11-20T…Z",
  "subscription": {"available": true, "mechanism": "ctx.on",
                   "events": ["session/event","agent/inbox/claimed"],
                   "reason": null, "startedAt": "…"},
  "stats": {"sessionEvents": 3, "claimedEvents": 1, "applied": 3, "ignored": 2, "ignoredBy": {"…": 1}, "registered": 1},
  "errors": [{"time":"…","scope":"read","message":"…"}],
  "records": {
    "<workspaceId>\u0000<requestId>": {
      "requestId":"…","commandId":"…","workspaceId":"…","parentSessionId":"…","childSessionId":"…","textHash":"sha256:…",
      "state":"settled","registeredAt":"…","messageId":"…","turn":2,
      "deliveredAt":"…","deliveredSeq":4,"deliverySource":"user","deliveryRpcId":"…","deliveryRpcMatch":true,
      "claimedAt":"…","claimSource":"agent/inbox/claimed",
      "settledAt":"…","settledSeq":11,"outcome":"succeeded","reasonKind":"completed","reasonMapped":true,
      "reasonDetail":{"kind":"completed"}
    }
  }
}
```

### 6.2 原子写与串行化

- 写：`mkdir -p <dir>` → 写 `outcomes-<uuid>.tmp` → `rename(tmp, outcomes.json)`。同目录 rename 在 NTFS 上是原子的，读侧永远看到完整 JSON。
- 所有写走单条 promise 链（`chain = chain.then(...).catch(...)`），不会交错；`.catch` 把写错误收进 `state.errors`（`scope:'write'`），**绝不 reject 到调用方**。
- `register()` / `observe()` 是**同步**改内存 + 异步落盘：保证事件顺序不被 I/O 打乱（`observe` 是同步归约，`persist()` 才异步）。`flush()` 暴露给测试与 `close()`。

### 6.3 上限与幂等

- 记录上限 `limit`（默认 200，`createCommandOutcomes({limit})` 可调）。超限时按「先淘汰已 `settled` 的最旧，再淘汰最旧」的顺序驱逐，**永不驱逐刚写入的那条**。
- `errors` 保留最近 20 条。
- 幂等 1（注册）：`register` 以 `workspaceId\0requestId` 为键；重复注册返回既有记录并带 `duplicate:true`，不新增、不重置 `registeredAt`、`stats.registered` 不增（测试 `same requestId registered twice is one record and one count`）。
- 幂等 2（事件）：同一条事件重复投递（spliced / claimed / turn/end 各重放 3 轮）后，记录逐字不变、`stats.applied` 不增（测试 `redelivering the same events changes nothing and does not inflate counters`）。实现方式：`reduceSpliced` 在写回前做整条记录比对，无差异就 `continue`；`reduceClaimed` 对同 `turn` 的重复 claim 直接 `continue`；`turn/end` 只在 `state === 'claimed'` 时匹配，settled 之后天然不再命中。

### 6.4 损坏降级

- `loadSync()` 读文件：`ENOENT` → 空表；解析失败 / 根不是对象 / `records` 不是对象 → **空表 + 一条 `errors[].scope='read'`**（含「结局存储损坏，已降级为空表」与原始错误摘要），绝不抛穿。
- 逐条 `sanitizeRecord()`：缺 `requestId`/`childSessionId`/`workspaceId` 或类型不对的条目被丢弃；`state` 不在 `{registered,claimed,settled}` 时回落到 `registered`。
- 降级后仍可继续 `register`；下一次成功写入即修复文件（测试 `a corrupt store file degrades to an empty table and records the error`）。

### 6.5 订阅不可用降级

`installSubscription(ctx)`：

| 情形 | 结果 |
|---|---|
| `typeof ctx.on !== 'function'` | `{available:false, mechanism:null, reason:'宿主未提供 ctx.on：无法订阅 session/event 与 agent/inbox/claimed，所有结局只能停在 unknown'}` |
| `ctx.on(...)` 抛错（如 `INACTIVE_EFFECT`） | `{available:false, mechanism:'ctx.on', reason:'订阅注册失败：<原始错误>'}` |
| 两次注册都成功 | `{available:true, mechanism:'ctx.on', events:[...], reason:null}` |

`subscriptionAvailable === false` 时 `deriveOutcome` 一律返回 `unknown` + `reason:'subscription-unavailable'`（即使某条记录已经 `settled` —— 实际上不可能，但优先级上 `settled` 仍然优先展示真实终态，避免降级覆盖已观测事实）。

> `test/host.test.js` 与 `test/p0-host.test.js` 的假 ctx 没有 `on`，正好走这条分支，因此这两个既有机型在新代码下仍然全绿（`host.test.js:75` 的 `first.command.outcome.status === 'unverified'` 未被改动）。

### 6.6 「装完插件不写文件」

`installSubscription()` / 构造存储时不写盘，除非已有记录或已记录读错误（`persistIfDirty()`）。这样 `apply()`（插件加载）没有 I/O 副作用；测试 `apply() installs both live subscriptions…` 用 `stat` 断言 `outcomes.json` 仍是 `ENOENT`。

---

## 七、只读 HTTP 入口 `action:'command-outcome'`

位置：`src/index.js` 的 `POST /api/agent-team` 分支，**在 `resolveWorkspace(...)` 之后**（授权复用既有 `resolveWorkspace`，不做任何写操作）。

- 入参：`{workspaceId, commandId?, limit?}`（`limit` 1–100，默认 20，仅对 `records` 生效）。
- 出参：

```json
{
  "ok": true,
  "workspaceId": "…",
  "readOnly": true,
  "subscription": {"available": true, "mechanism": "ctx.on", "events": [...], "reason": null, "startedAt": "…"},
  "stats": {"sessionEvents": 3, "claimedEvents": 1, "applied": 3, "ignored": 2, "ignoredBy": {...}},
  "commands": [
    {
      "commandId": "…", "requestId": "…", "commandStatus": "accepted",
      "ledgerOutcome": {"status": "unverified", "note": "尚无关联执行结果证据；接收命令不代表完成"},
      "resolved": {
        "state": "settled", "outcome": "succeeded", "reason": "completed",
        "basis": "turn/end", "reasonMapped": true, "turn": 2, "messageId": "…",
        "subscriptionAvailable": true,
        "times": {"registeredAt":"…","deliveredAt":"…","claimedAt":"…","settledAt":"…"},
        "evidence": {"deliveredSeq":4,"claimedSeq":null,"settledSeq":11,
                     "deliverySource":"user","deliveryRpcId":"…",
                     "claimSource":"agent/inbox/claimed",
                     "reasonKind":"completed","reasonDetail":{"kind":"completed"}}
      }
    }
  ],
  "records": [ ...同一 workspace 最近 N 条 derived 记录（新→旧）... ],
  "errors": []
}
```

- `commandId` 有值：只返回该命令；找不到 → `404 管理命令不存在`。无 `commandId`：返回该工作区最近 `limit` 条账本命令（新→旧），每条都并列 `ledgerOutcome`（账本，恒 `unverified`）与 `resolved`（归约器，真实结局）。
- **账本不被改写**：`command.outcome.status` 全程保持 `'unverified'`；`resolved` 是并列的推断视图，不回写 `manager.json`（测试 `command-outcome is read-only…` 连读两次并断言账本字段不变）。
- 授权：非 tracker 工作区（`resolveWorkspace` 里 path 不匹配）→ `403`；未知 `workspaceId` → `403`。
- `GET /api/agent-team` 的 `capabilities` 追加了 `'command-outcome'`（纯附加，既有断言只用 `.includes`）。

---

## 八、Agent 真实模型路线

`getAgents()` 的成员行新增 `route`：

```js
route: {provider, model, reasoningEffort?} | null
```

- 来源：`ctx.agents?.get(row.id)?.options`（§2.7），只取 `provider` / `model` / 可选 `reasoningEffort`，全部为 trim 后的非空字符串才承认。
- `ctx.agents` 未注入、成员不是 live Agent、`options` 缺字段、读取抛错 → 一律 `null`。
- **不使用父会话模型兜底**：`agents` 服务缺失时 `route` 为 `null`，绝不回填 `root` 或 `parentSessionId` 的模型（测试 `agents expose their own model route and never inherit the parent route` 断言所有行 `route.model !== 'parent-m'`）。
- 既有字段不变：`kind`/`id`/`parentId`/`depth`/`mode`/`label`/`activity`/`lastText`/`lastEventTime` 语义与取值逻辑未改；`diagnostics`（非 `kind==='child'` 的行）与 `root` 视图原样保留。

---

## 九、验证与数字

原文输出：`projects/workbench-v07/artifacts/V07-CMD-001-tests-utf8.txt`（30,387 bytes，350 行，含每条命令的 `[exit code: N]`）。

| 命令 | 结果 |
|---|---|
| `node --check src\command-outcome.js` | exit 0 |
| `node --check src\index.js` | exit 0 |
| `node --check test\command-outcome.test.js` | exit 0 |
| `node --test test\command-outcome.test.js` | **22 tests / 22 pass / 0 fail / 0 skipped**，exit 0 |
| `node --test test\*.test.js` | **137 tests / 137 pass / 0 fail / 0 cancelled / 0 skipped / 0 todo**，exit 0 |
| 基线核对：21 个既有测试文件（排除新文件） | **115 pass / 0 fail**，exit 0 |

`115（基线）+ 22（新增）= 137（全量）`。既有断言改动 **0 行**。

新增测试覆盖（22 条，逐条对应任务要求）：

| 要求 | 测试 |
|---|---|
| 注册先于投递 | `management dispatch registers before delivery: events fired inside prompt() still attribute` + `apply() installs both live subscriptions before any request…` |
| spliced→claimed→turn/end 全链路 | `spliced -> claimed -> turn/end closes the chain to succeeded with evidence` |
| 未领取 unknown | `accepted-but-unclaimed stays unknown and times out to claim-timeout, never success`；`an unclaimed dispatch reports unknown through the endpoint and never success` |
| 错误 turn 忽略 | `a turn/end for a different turn or a different session is ignored` |
| 七类 reason 映射 | `seven TurnEndReason kinds map to an explicit verdict…`；`every reason kind driven through the real chain lands on its verdict` |
| 重复事件幂等 | `redelivering the same events changes nothing and does not inflate counters`；`same requestId registered twice is one record and one count` |
| 重启后从磁盘恢复 | `outcomes survive a restart with their evidence and derived verdict` |
| 损坏文件降级 | `a corrupt store file degrades to an empty table and records the error` |
| `subagent/end` 被忽略 | `subagent/end and command/done never settle a claimed command` |
| `command/done` 被忽略 | 同上 |
| 订阅不可用时全 unknown | `no ctx.on means every outcome is unknown with a stated reason`；`a throwing ctx.on is caught and reported, not propagated`；`without ctx.on the host still answers and marks every outcome unknown` |
| （附）绑定/容量 | `claimed is matched by message id when the claim payload carries no rpcId`；`a message with neither rpcId nor a known message id is never attributed`；`the table is bounded…`；`command-outcome is read-only, workspace-authorized…`；`agents expose their own model route…` |

---

## 十、未覆盖边界与已知限制（如实列出）

1. **事件面未点火**：本任务禁止重启 DSH / 装停插件 / 向真实会话发指令，所以「无 tag 根级插件在真实宿主进程内确实收到 `session/event` 与 `agent/inbox/claimed`」仍是**静态代码路径 + 宿主同形先例**（V06 C1），未做一次真实点火。缓解：`command-outcome` 返回 `subscription` 与 `stats.sessionEvents/claimedEvents/applied`，运维能立刻分辨「订阅没建成」与「订阅建成但就是没事件」。**若真实部署里订阅不可达，本实现给出的是全量 `unknown` + 明确原因，不是伪造的成功。**
2. **turn 级粒度，不是「命令级独占」**：一个 `turn` 可以消费多条投递（例如 `steer` 在回合中插入、或队列在下一回合才被领取）。若两条管理命令的 `message` 恰好被同一 `turn` 领取，它们会从同一条 `turn/end` 各自 settled。这是宿主事实（`claimed.turn` 只到 turn 级）而非本实现的近似；`aborted` 也会把该 turn 内所有命令判为 `interrupted`，同样正确但不可细分。
3. **`interrupted` / `forked` 多为合成事件**：`interrupted` 来自崩溃恢复的 `interruptedTurnClosers`（`dsh-session/lib/index.js:898-908`），`forked` 来自 fork 种子的 `buildForkSeed`（`:927-936`）。它们在**日志重建/ reopen 时**产生；若该 append 发生在插件订阅之外（进程重启后、或冷会话根本不 live），`session/event` 收不到，该命令只能停在 `unknown`。**不做事后补读日志的归因**（V06 C2 的窗口问题未解决，跨进程重建未实现）。
4. **`claimed` 无宿主时间戳**：`agent/inbox/claimed` 派发时没有 `time` 字段，`claimedAt` 用的是**归约器观察到该事件的本地墙钟**，不是宿主时间；文档与代码注释都标明了，不要当成宿主事实。`claimedSeq` 恒为 `null`（该事件不落盘，没有 seq）。
5. **`register` 后进程崩溃**：`register()` 同步入内存、异步落盘。若在 `persist()` 完成前进程被杀，磁盘上可能没有该记录，重启后该请求会显示 `not-registered`（而不是伪造一个结局）。`flush()` 仅供测试/关闭时使用；`dispatch` 未 `await` 落盘以保持「注册 → 投递」之间不插入 I/O 等待。
6. **单工作区存储**：存储根是 `config.workspaceRoot`，与 `resolveWorkspace` 的授权范围一致（本版只管理当前工作区）。记录键含 `workspaceId` 前缀，但同一插件实例只服务一个物理目录。
7. **`route` 只反映 `options` 快照**：不读会话持久化的 `request/header.config`，因此「运行中通过 `agent/request` waterfall 改过模型」的成员，`route` 可能仍是创建时的 `options`。若以后要「实际生效路线」，需要走 `dsh-agent-loop/lib/index.js:1178-1195` 的 request header，本任务未做。
8. **`route` 不含 `maxTokens`**：任务要求是 `{provider, model, reasoningEffort?}`，`options.maxTokens`（`:1185`）未暴露，避免扩大契约。
9. **未改前端**：`src/client.js` 禁止改，`capabilities` 里的 `command-outcome` 目前只对 HTTP 调用者可见，控制台 UI 尚未消费它（本任务明确「不产前端」）。
10. **未做跨命令聚合**：`stats` 是实例级计数器，不按工作区切分；`records` 按工作区过滤。若要「某工作区失败率」，需要另闢聚合层，不在本任务范围。

---

## 十一、改动清单

新增：

- `plugin/dsh-agent-team/src/command-outcome.js`（632 行）——纯归约器（`mapTurnEndReason` / `reduceEvent` / `deriveOutcome` / `eventFromSession` / `eventFromClaimed`）+ 持久化存储（`createCommandOutcomes`）。
- `plugin/dsh-agent-team/test/command-outcome.test.js`（653 行，22 tests）。

修改（只此一个既有文件）：

- `plugin/dsh-agent-team/src/index.js`
  - `import { createCommandOutcomes } from './command-outcome.js'`
  - `apply()`：建存储 + `installSubscription(ctx)`（在路由注册之前）+ `capabilities` 追加 `'command-outcome'`
  - 新增 `agentRoute(id)` 与 `getAgents()` 行的 `route` 字段
  - `dispatch()`：`reserved.existing` 早退之后、`control()` 之前 `outcomes.register({…, textHash:sha256(message)})`；成功/失败两条返回都附 `outcome: outcomes.describe(...)`（`command` 结构不变）
  - 新增 `commandOutcome(body,workspace)` 与 `if (body.action === 'command-outcome')` 分支

证据（非产物，供复核）：

- `projects/workbench-v07/artifacts/V07-CMD-001-host-extracts/`（16 个宿主源文件字节级副本 + `_manifest.json`）
- `projects/workbench-v07/tools/asar_extract.py`（只读选择性抽取）
- `projects/workbench-v07/tools/run-tests.ps1`（生成 §九 的原文测试报告）

**未做**：未改 `src/client.js`、`src/evidence-index.js`、`src/management.js`、`src/overview.js`、`lib/`、`package.json`、`scripts/build.mjs`、`cordis.patch.yml`、`README`；未跑 `scripts/build.mjs`；未 `npm install`；未新增依赖；未安装/卸载插件；未改宿主配置；未重启 DSH；未向真实会话发指令；未触碰其它项目目录；git 只用只读命令（`status`）。
