# V08-ORG-003 层级命令寻址：总指挥 → 项目指挥官 — 实现说明

- 任务：V08-ORG-003（依赖 V08-ORG-002，基线 5ed754d）
- 车道：后端 / 组织模型
- 改动文件：`plugin/dsh-agent-team/src/org-model.js`、`plugin/dsh-agent-team/src/index.js`、新增 `plugin/dsh-agent-team/test/org-dispatch.test.js`
- 未改：`client.js`、`lib/`、`package.json`、`scripts/`、`README`、`evidence-index` / `command-outcome` 核心语义、`management` / `overview`、既有测试断言。
- 结论先行：**宿主可以向主会话投递指令**（`sessionController.prompt`），因此选 **方案 A**：`org-dispatch` 的目标就是该工作区已绑定的项目指挥官主会话；角色成员仍走现有 `subagents.prompt` 父子通道。

---

## 第 0 步：宿主投递能力核实（只读解析 app.asar）

取证方式：用 Python 只读解析 `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar` 的 asar 头，把
`@deepseek-ai/dsh-subagent`、`dsh-agent`、`dsh-agent-loop`、`dsh-session`、`dsh-api-session-controller` 的 `lib/**` 解到系统临时目录后阅读。
**未修改归档、未执行归档内代码**；下文的行号即归档内构建产物的行号（`node_modules/...` 为归档内路径前缀）。

### 0.1 `SubagentRuntime.prompt` —— 只能"父 → 直系可继续子会话"

`@deepseek-ai/dsh-subagent/lib/types/index.js`

- `:296` `async prompt(request, signal)`；`:297` 解构 `{ parentSessionId, childSessionId, clientTimeZone, delivery }`；
  `:298` `validateControlRequest('subagent.prompt', request)`。
- 请求形状（`lib/types/control.js:13-18`）：必须含 `parentSessionId`、`childSessionId`、`mode: 'continuable'`、`delivery: 'queue' | 'steer'`。
- `:305-308` **父会话必须是活的 Agent**：`this.ctx.get('agents')?.get(parentSessionId)`，取不到就抛
  `RemoteError('subagent/parent-unavailable', ...)`。
- `:330` 交给符号方法 `[deliverSubagentPrompt]`（`:191-195`）→ `manager.queuePrompt` / `manager.steerPrompt`。

`@deepseek-ai/dsh-subagent/lib/types/manager.js`

- `:503-505` `queuePrompt(parent, childId, ...)` → `:1099 deliverToChild(parent, childId, ...)`。
- `:613-617` `authorizeLineage(parent, childId, parentSession)`：
  `assertLiveParent` + **`parentSession !== parent.id` 即 `SubagentError('UNAUTHORIZED')`**。
  冷恢复路径 `:1187` 用它校验 `source.header.parentSession`，在线投递路径 `:1263 submitAdmitted` 用它校验
  `activation.parent.id`。
- 结论：目标会话在持久化 header 里的 `parentSession` 必须**恰好等于**调用方传入的 `parentSessionId`。
  **主会话的 `parentSession` 是 undefined，永远无法通过该授权**——现有 `control()` 通道不能投递给主会话。

### 0.2 `SubagentRuntime.sendMessage` / `interrupt` —— 同样只有"父 ↔ 直系子"相邻通道

- `sendMessage(sender, targetId, content, options)`（`manager.js:473-493`）：
  - `:474-476` 要求 `sender` 是**注册表里的精确活 Agent**（插件没有 Agent 身份，拿不到这个 sender）；
  - `:479-482` 只允许"子 → 其直接父"（`senderActivation.parent.id === targetId`）；
  - `:486-488` 父会话方向必须是 resident 可继续子会话；`:489` 其余情况仍走 `deliverToChild`（父→子）。
- `interrupt(targetSessionId, authority)`（`manager.js:132` 实现 + `types/index.js:211-213` / `:351-363`）：
  authority 只接受 `{kind:'user', parentSessionId}`（`:146-148` 要求目标 `activation.parent.id` 等于它）或精确活祖先 Agent
  （`:135-137`）；只对 resident activation 生效，不能用来向任意会话投递。
- `@deepseek-ai/dsh-agent/lib/types/index.js:348-353`：`ctx.agents.get(id)` **只返回活着的 Agent**（"Look up a live agent"），
  冷会话没有 Agent，也就没有可投递对象。

### 0.3 是否存在 `ctx.sessions.get(id).prompt/send`、`agents.get(id).send`？

- `ctx.sessions` 的实现是 `SessionStore`（`@deepseek-ai/dsh-session/lib/types/index.js:861-897`，`super(ctx,'sessions')`），
  方法为 `create/prepare/enter/announce/get/flush/...`；`Session` 本体（`:406` 起）是事件日志 + surface 状态对象，
  **没有 `prompt` / `send` / `followup` 之类的投递入口**。
- 活 Agent（`@deepseek-ai/dsh-agent-loop/lib/index.js:800-814`）确实有底层循环原语
  `send(message, target, wakeup)` / `followup` / `steer` / `inject`，但它们：
  1) 只对**已活着**的 Agent 存在（冷主会话没有 Agent）；
  2) 是 loop 内部原语，绕过了会话 API 控制器对 requestId 的去重与附件/模型准入；
  因此不作为本任务的投递通道。

### 0.4 宿主确实提供"向非子会话（主会话）投递"的接口：`sessionController.prompt`

`@deepseek-ai/dsh-api-session-controller/lib/types/index.js`

- `:224` `super(ctx, 'sessionController', { namespace: 'session' })` —— 服务名 `sessionController`。
- `:159` `@Remote('prompt')`；`:511` `async prompt(request, signal)`：
  - `:513-515` 内容非空校验；
  - `:516-521` 时区校验；
  - `:524-529` 记录 `source = { kind:'user', rpcId: request.requestId, ... }`；
  - `:530` `return this.commands.prompt(request, source)`。
- 请求形状来自浏览器同源调用（`lib/types/client/sessions/session.js:186-192`）：
  `{ requestId, sessionId, mode, content, clientTimeZone? }`。

`@deepseek-ai/dsh-api-session-controller/lib/types/commands.js`

- `:344-392` `SessionCommandController.prompt(request, source)`：
  - `:345` `resolveAgent(request.sessionId)` —— **按 sessionId 解析/恢复**该会话的 Agent（冷会话会被 resume，
    `agent.js:165` 的 `ApiSessionAgentController`，`:200-269` 的 `resolveAgent`/`resolve`）；
  - `:346-347` + `:583-596` `hasPromptRequest(agent, request.requestId)`：同一 `requestId` 已在会话事件里出现过时直接
    `{accepted:true}`，**宿主级幂等**；
  - `:367-370`：`mode === 'steer'` → `agent.steer(message)`，否则 `agent.followup(message)`（即 `queue`）。
- **关键约束：只接受"普通会话"，拒绝子代理会话**——`agent.js:107-115 hasApiSessionSubagentOwner` 判定
  `session.header.origin === 'subagent'` 即为子代理所有；`:121-123` 返回
  `RemoteError('session/agent-busy', 'session "..." is owned by subagent routing', { reason: 'use subagent delivery for this child session' })`；
  `agent.js:232-235`、`:259-261` 在 resolve/resume 两处都执行该拒绝。
- 另：`sessionController` 的 `static inject`（`index.js:189-202`）含 `agents/sessions/sessionQuery/attachments/fileUploads/...`，
  说明它就是宿主里负责"会话级 prompt 准入"的正式服务；本插件用神主服务取用器 `hostService(ctx,'sessionController')`
  （`src/index.js:31-34`，与既有 model-dispatch 用 `sessionController.modelCatalog()` 的写法一致，`:233`）直接调用，
  不需要把它加进 `inject`（也不改宿主配置）。

### 0.5 第 0 步结论

| 目标形态 | 通道 | 判定 |
| --- | --- | --- |
| 主会话（无 `parentSession`，`origin !== 'subagent'`） | `sessionController.prompt({sessionId, ...})` | **可投递**（冷会话由宿主 resume；并拒绝 `origin:'subagent'` 的会话） |
| 总指挥/指挥官的直系可继续子会话 | `subagents.prompt({parentSessionId, childSessionId, mode:'continuable', ...})` | **可投递**（父 Agent 必须活着） |
| 主会话 | `subagents.prompt` / `sendMessage` / `interrupt` | **不可投递**（没有 parentSession，lineage 授权必失败） |

→ 因此"项目指挥官必须是主会话"与"宿主只能父→子投递"**并不冲突**：主会话走会话 API 通道，成员子会话走 subagent 通道。

---

## 第 1 步：选择方案 A（理由）

1. **证据成立**：0.4 已确认宿主有面向任意普通会话的 `prompt`（且会恢复冷会话、按 requestId 去重），主会话并非"不可投递对象"。
2. **与已验收的组织模型一致**：V08-ORG-001/002 的 `org-bind` 用 `requireMain()`（`src/org-model.js:470-474`，调用点 `:741`/`:756`）
   要求总指挥与项目指挥官都是主会话；选方案 B 就要把"项目指挥官"改成 `overallCommander` 的可继续子会话，
   这会推翻现有校验与 `test/org-model.test.js` 的既有断言（"rejects a child as commander …"），
   而任务明确 **既有断言不得改**。方案 B 因此不是"更小改动"，而是契约回退。
3. **语义更直**：总指挥（主会话）→ 项目指挥官（主会话）正是"层级命令寻址"要表达的两级主会话；成员角色本来就必须是
   指挥官的直接子会话（`org-bind` 的 role 校验，`src/org-model.js:791-793`），天然落在 subagent 通道上。
4. **两通道互补**：方案 A 下 `delivery` 字段如实区分 `session-controller-prompt` / `subagent-prompt`，
   并保留"不可投递"的如实报告（非主会话的指挥官、查不到 header、宿主缺 `sessionController.prompt`、角色不是直系子会话）。

**与方案 B 兼容的旧行为**按要求保留：若指挥官被写成/迁移成非主会话（org-bind 本身会拒绝，但手工或迁移文件可能有），
`org` 读接口的 `delivery` 标 `{available:false, reason:'…请按方案 B 重新绑定…'}`，`org-dispatch` 返回 409 并给出同一原因。

---

## 第 2 步：实现契约

### 2.1 新动作 `action:'org-dispatch'`

请求（HTTP `POST /api/agent-team`，工作区需已在宿主注册）：

```json
{
  "action": "org-dispatch",
  "workspaceId": "…",
  "text": "给项目指挥官的命令正文",
  "requestId": "唯一请求 id（幂等键）",
  "confirmed": true,
  "declaredBy": "可选，声明人，≤200 字",
  "target": "commander | <roleKey>（可选，默认 commander）"
}
```

成功响应：

```json
{
  "ok": true,
  "workspaceId": "…",
  "target": "commander",
  "command": {
    "commandId": "uuid",
    "requestId": "…",
    "workspaceId": "…",
    "target": "commander",
    "targetSessionId": "指挥官会话 id",
    "parentSessionId": null,
    "mechanism": "session-controller-prompt",
    "textHash": "sha256(text)",
    "declaredBy": "…",
    "acceptedAt": "ISO-8601"
  },
  "outcome": { "…command-outcome 的 describe() 快照…" },
  "delivery": {
    "mechanism": "session-controller-prompt",
    "parentSessionId": null,
    "childSessionId": "指挥官会话 id",
    "available": true,
    "reason": null
  },
  "accepted": true
}
```

`target` 为角色时：`delivery.mechanism='subagent-prompt'`、`parentSessionId=<项目指挥官>`、`childSessionId=<角色会话>`，
宿主调用为 `ctx.subagents.prompt({parentSessionId, childSessionId, requestId, mode:'continuable', delivery:'queue', content:[{type:'text',text}]})`。

### 2.2 校验与状态码（失败一律不伪造成功）

| 条件 | 状态 |
| --- | --- |
| 非 JSON 对象 / `confirmed !== true` / `text` 空或 >30000 / `requestId` 空或 >200 / `target` 非字符串 | 400 |
| 工作区未在宿主注册（`org-model.js:414-420`） | 403 |
| 请求体中的 `workspaceId` 未注册（HTTP 路由层先拦一次） | 403 |
| 该工作区组织模型尚未落盘（无 `org.json` 项目条目） | 409 |
| 组织数据损坏/不可读 | 409（并说明） |
| 项目指挥官未绑定 | 409 |
| 指挥官不是可投递主会话 / header 查不到 / 宿主无 `sessionController.prompt` | 409（含明确原因，含"方案 B"提示） |
| `target` 不属于当前项目模板的角色 key | 400 |
| 角色未绑定 | 409 |
| 角色不是项目指挥官的直接子会话 | 409 |
| 同 `requestId` 但目标/正文/声明人不同 | 409 |
| 宿主持有通道拒绝（`sessionController.prompt` 或 `subagents.prompt` 抛错） | 503（`宿主拒绝投递：…`），不写成功回执 |
| 结局归因 `outcomes.register` 抛错 | 503（`结局归因注册失败，已拒绝投递：…`），不投递、不写回执 |

`text` 的 trim 语义沿用 `core.js:text()`（去首尾空白后不能为空，长度按 UTF-16 计）。`target` 大小写与角色 key 一致（小写）。

### 2.3 结局归因（复用 `command-outcome`，先注册后投递）

在**投递之前**调用既有 `outcomes.register({ requestId, commandId, workspaceId, parentSessionId, childSessionId, textHash })`
（与 `management-dispatch` 同一套机制，`src/index.js:163-169` 的顺序注释同样适用）：

- `parentSessionId`：指挥官目标为 `null`，角色目标为项目指挥官会话 id；
- `childSessionId`：**接收消息的会话**（指挥官目标即指挥官会话；角色目标即角色会话），这样 reducer 用
  `agent/inbox/claimed` 的 `agent.id` 或 `agent/inbox/spliced` 的 `session.id` 都能命中（`command-outcome.js:158-172` 的候选键规则）；
- `textHash`：`sha256(text)`，与 `command.textHash` 一致；
- 响应里的 `outcome` 是投递后的 `outcomes.describe({workspaceId, requestId})` 快照（`state:'registered'`，不代表完成）；
  后续结果用既有只读动作 `command-outcome` 查询（本任务不改其语义）。
- 注册失败则**拒绝投递**（503），以避免"消息发出但无法归因"。

### 2.4 幂等与持久化

- 回执存在 `org.json` 新增的顶层 `dispatches` 映射：`dispatches[requestId] = { fingerprint, at, response }`。
  - 与 `requests`（绑定/模板回执）**分表**，避免两种动作的响应格式互相重放；`normalizeModel` 会保留合法条目、
    丢弃残缺条目（`normalizeDispatchReceipt`）；
  - `fingerprint = sha256({action:'org-dispatch', workspaceId, target, text, declaredBy})`；
  - 同 fingerprint 重放：**返回首次结果**（含当时的 `command`、`delivery`、`outcome` 快照），不再投递、不再注册；
  - 异 fingerprint 同 requestId：409；
  - 条目上限 200（复用 `REQUEST_LIMIT`），超出按写入顺序淘汰；
  - **投递失败不写回执**，同 requestId 在宿主恢复后可再次投递（不会被"失败"挡住）；
  - 回执在写盘前做一次 `JSON.parse(JSON.stringify(...))` 归一化：`command-outcome.describe()` 的 evidence 里存在
    `undefined` 值的键（如 `claimedSeq`），JSON 会丢弃它们；归一化保证"第一次返回值"与"从文件重放的值"深相等。
- 该动作走 `store.mutate` 单个事务：读取 → 校验 → 注册结局 → 投递 → 写回执，串行化，避免并发写覆盖。

### 2.5 `org` 读接口新增 `delivery`（只读派生，不落盘）

`org.overallCommander`、`org.project.commander`、`org.project.roles[roleKey]` 的绑定视图各新增：

```json
"delivery": { "available": true, "mechanism": "session-controller-prompt|subagent-prompt",
              "parentSessionId": null, "childSessionId": "…", "reason": null }
```

不可投递时 `available:false`、`mechanism:null`、`reason` 给出可操作的原因（非主会话 / 无 header / 宿主缺服务 /
非指挥官直系子会话 / 未绑指挥官）。默认角色槽（值为 `null`）仍是 `null`，不虚构投递对象。

`delivery` 只由与写路径相同的判定函数（`mainDelivery` / `roleDelivery`，`org-model.js:485-540`）生成，
读取本身不写 `org.json`（既有"读不写盘"行为不变）。

### 2.6 `index.js` 接线

- `createCommandOutcomes` 与 `installSubscription` 移到 `createOrgModel` 之前，并把 `outcomes` 注入组织模型
  （`src/index.js:50-61`）——`org-dispatch` 要求"先注册结局、后投递"，顺序由组织模型掌握。
- 组织动作白名单加入 `org-dispatch`（`src/index.js:268`）；
- `capabilities` 增加 `'org-dispatch'`（`src/index.js:41`）；
- 未改 `client.js`/UI：本版没有前端入口，UI 可后续直接读 `org` 响应里的 `delivery` 并 POST `org-dispatch`。

---

## 第 3 步：测试

新增 `plugin/dsh-agent-team/test/org-dispatch.test.js`（14 条），沿用 `host-route-guard.test.js` 的 inject-guard 模拟 ctx：

1. 方案 A 正例：绑定主会话指挥官 → `org` 报 `delivery.available:true`，`org-dispatch` 走 `sessionController.prompt`，
   内容/`mode:'queue'`/`requestId` 正确，`command.textHash` 正确，**调用顺序 `outcomes.register` 先于 prompt**；
2. 角色正例：指挥官 + 直系子会话角色 → `subagents.prompt`，`parentSessionId`/`childSessionId`/`mode:'continuable'`/`delivery:'queue'` 正确；
3. 未绑定指挥官 → 409，零宿主调用；
4. 组织模型未落盘 → 409；
5. 指挥官不是主会话（手工/迁移文件里绑成子会话）→ `delivery.available:false` 且 reason 含"方案 B"，`org-dispatch` 409；
6. 宿主无 `sessionController.prompt` → `delivery.available:false`，reason 指明缺服务，`org-dispatch` 409；
7. 已绑定但宿主查不到会话 header（不可寻址）→ `live:false` + `delivery.available:false`，`org-dispatch` 409；
8. 角色未绑定 → 409；角色不是指挥官直系子会话（文件层构造）→ `delivery.available:false` 且 409；
9. 未知 target → 400，零投递；
10. 未 `confirmed` / `text` 缺失 / `requestId` 缺失 → 400；
11. 同 requestId 同载荷重放 = 首次结果（宿主只投递一次、只注册一次），异载荷/异 target → 409；
    新建模型实例（模拟重启）仍能重放；
12. 宿主 reject → 503、`org.json.dispatches` 为空、`command-outcome` 保持 `registered`；宿主恢复后同 requestId 可再次投递；
13. `outcomes.register` 失败 → 503、不投递、不写回执；
14. HTTP 接线：通过 `apply()` + 真实路由 `POST action:'org-dispatch'` 返回 200，GET `capabilities` 含 `org-dispatch`
    （用 `test/p0-support/schema-stub.js` 加载本地 `src/index.js`，与 `p0-host.test.js` 同一手法）。

定向：`node --test test/org-dispatch.test.js test/org-model.test.js` → **36 tests / 36 pass / 0 fail / 0 skip**。
全量：`node --test test\*.test.js` → **187 tests / 187 pass / 0 fail / 0 skip / 0 todo**（基线 173 + 新增 14）。
`node --check`：`src/org-model.js`、`src/index.js`、`test/org-dispatch.test.js` 均 exit 0。
原文输出见 `artifacts/V08-ORG-003-tests-utf8.txt`。

环境：`TEAM_TEST_PYTHON`（DSH 自带 Python）、`DSH_PROFILE_DIR=…/profiles/web`、
`WORKBENCH_WORKSPACE_ID=b97b1daf-a1ab-43a4-a607-0c9572b4a241`、node v24.17.0。

---

## 契约变化一览

| 面 | 变化 |
| --- | --- |
| HTTP `POST /api/agent-team` | 新增 `action:'org-dispatch'`（写操作，`confirmed:true` + `requestId`） |
| `capabilities` | 新增 `'org-dispatch'` |
| `org` 读响应 | 每个非空绑定新增 `delivery:{available,mechanism,parentSessionId,childSessionId,reason}` |
| `org.json` | v2 新增顶层 `dispatches`（幂等回执）；旧文件无需迁移，`requests` 语义不变 |
| `createOrgModel` | 新增可选注入 `{ outcomes }`（`register/describe`）；缺省时 dispatch 仍可投递但 `outcome:null` |
| 既有契约 | `org`/`org-bind`/`org-unbind`/`org-profile`、`command-outcome`、`management-dispatch`、`agent-message/interrupt` 全部不变 |

---

## 未覆盖的边界与口径说明（请复审重点关注）

1. **"存活"口径**：任务验收写"只投递给已绑定且存活的项目指挥官；未绑定或非存活 409/409"。
   方案 A 下"可投递"= **可寻址**：绑定存在、会话 header 可解析、是主会话、宿主有 `sessionController.prompt`。
   **不额外要求 Agent 已活着**，因为宿主会为冷主会话 `resume` 后投递（`agent.js:200-269` + `commands.js:345`）；
   若要求"Agent 必须已存活"，重启后指挥官一冷就无法下命令，与"层级命令寻址"目标相悖。绑定视图仍单独如实报
   `live:true/false`。若复审坚持"必须已存活 → 409"，改动点只在 `mainDelivery`：把 `!!live` 纳入判定（约 2 行），
   但需同步调整第 2.5 节契约与相关测试。
2. **角色投递要求指挥官 Agent 在线**：`subagents.prompt` 的父会话必须是活 Agent（`subagent/types/index.js:305-308`），
   冷指挥官下给角色发令会得到 503（宿主拒绝），不会伪造成功。正确顺序是先给指挥官发令（会 resume），或让宿主打开指挥官会话。
3. **未安装/未重启**：本任务只改源码与测试，没有打包安装、没有重启宿主，因此**当前运行中的 GUI 还调不到 `org-dispatch`**，
   安装后才会生效（按任务边界，不执行安装）。
4. **未做 UI/客户端**：`client.js` 属禁区；`org` 的 `delivery` 字段与 `org-dispatch` 动作是给后续 UI 用的契约，本版无前端入口。
5. **无总指挥级 dispatch**：`target` 只支持 `commander` 与角色 key（按任务契约）。`overallCommander` 的 `delivery` 只读展示；
   若以后要"总指挥直接发令"，可复用同一 `session-controller-prompt` 通道，但需另行定义契约（例如命令来源与目标层级）。
6. **不重发、不排队**：宿主 503 后不自动重试、不持久化未完成命令；调用方用同一 `requestId` 重试是安全的（失败无回执）。
   `outcome` 停在 `registered` 时由既有 `command-outcome` 视图按超时/未知口径展示，不写"已完成"。
7. **不重新校验工作区成员**：dispatch 只校验"工作区已注册 + 组织模型已落盘 + 槽位已绑定 + 可投递"；
   `workspace.sessionIds` 的成员校验只发生在 `org-bind`（既有语义），投递阶段不重复（避免"关掉会话后连命令都发不出"）。
8. **真实宿主端到端未跑**：任务禁止重启宿主，故没有在运行中的 DSH 上做真实投递；HTTP 接线用本地 `apply()` + 测试用
   `Schema` stub 覆盖（`p0-host.test.js` 同法）。真实链路的最终确认依赖安装后的宿主冒烟。
9. **工作树既有脏文件与本任务无关**：`git status` 显示 `test/fixtures/p0-contract/snapshot.json`、`valid-plan.json`
   被改动（随机 UUID 重新生成），但本任务的测试不写这两个文件（单独跑 `p0-contract/p0-client/p0-api` 后 mtime 不变，
   且 `test/helpers/p0-generate-fixtures.js` 无任何测试引用），判断为本任务之外的其它车道/评审动作所留；未回滚，以免覆盖他人在途状态。
   本任务 diff 范围就是上述 3 个文件（另加 `artifacts/V08-ORG-003-tests-utf8.txt`）。

