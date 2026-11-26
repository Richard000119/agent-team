# SESS-002 宿主契约与冻结接口

日期：2026-11-25（Asia/Shanghai）。执行身份：普通 Codex 会话、assignee `codex-host-contract`；不是 DSH 会话身份。只读取证；未调用 create、ensureSession、prompt、startActivation、模型接口，未安装、重启、提交或推送。SESS-002 的完成是静态契约交付，真实加载与工具可见性留给 SESS-008。

## 结论

普通根会话创建、冷读取、恢复后 prompt、工具注册均有本机宿主实现，可推进 SESS-003/004。必须复用并修正现有 `session-delivery.js`、`command-message-store.js`、`command-message-service.js`，不再新建平行的 session-link 消息栈。已有模块并未满足崩溃恢复与身份边界全部要求，不能原样接线发布。

两个关键陷阱：

1. `ensureSession({folder,sessionId})` 是 Desktop **前端导航/工作台归属服务**，不是后端保证复用服务。保存 ID 找不到会新建；只合并进行中的同参 Promise，完成后删键。
2. `sessionController.create({workspaceId,sessionId})` 只复用符合条件的空白普通会话。ID 不存在时能按给定 ID 创建；ID 已存在但已开始 turn、归档或不符合工作区复用条件时，可能**另建 minted ID**。不能用它打开已有非空根会话，也不能用重复 create 解决未知结果。

## 证据、来源与可重复读取

本目录 `extract-host.cjs` 以 `fs.openSync(...,'r')` 读取已安装 app.asar 的目录和指定模块字节，写本目录 `host-source/`；没有 import/执行宿主代码。`source-manifest.json` 保存每个提取文件 SHA256、大小、源归档路径和采样时间。共 603 文件，约 7 MB。它是取证副本，不是运行依赖；发布不包含本目录。再次执行会读取当前安装，因此审核以现有 manifest/hash 为准。

以下缩写都相对于本目录 `host-source/`，行号为此次提取文本：

| 缩写 | 文件/关键行 | 已核实事实 |
|---|---|---|
| SC | `dsh-api-session-controller/lib/index.js` | 128–135 子会话所有权；210 起 resolve/resume；280–287 createSession；289–333 模型选择；454–505 claim；534–570 blank/create；795–826 create；995–1034 prompt；1198–1209 去重；1665/1700 page/follow；3412 inspect；3455 create；3593 prompt |
| ST | `dsh-api-session-controller/lib/typert.host.js` | 2831 CreateRequest、2835 CreateValue、2867 FollowRequest、2891 Inspection、2923 PageRequest、2959 PromptRequest；完整声明可直接检索名字 |
| WB | `desktop-workbenches/client.js:1147–1207` | createOwnedSession、ensureSession 的前端行为 |
| LOOP | `dsh-agent-loop/lib/index.js:80–110,800–812` | durable inbox、live claimed、queue followup/steer |
| TOOLS | `dsh-tools/lib/index.js:838–870` | defineTool 参数验证和 execute(args,exec) |
| TOOL-EX | `dsh-tool-subagent/lib/index.js:173–201,382–444,489–493` | ctx.tools.register(defineTool)、output.render、可信 exec.agent、注册释放 |
| CONN | `dsh-client-connection/lib/index.js:648–672,818–848` | Peer principal；exact Fetch route 在进入插件前检查 owner；handler 只收到 Request |
| WD | `dsh-working-directory/lib/index.js:32–38,75–79` | 当前工作目录 projection，以及 workingDirectory.get(session) |

仓库指定的 `plugin-research/out/main/index.js` SHA256 为 `54FA07455B71FFFAF3B013A337BB5553E525F6C4E85413B55191A9A9B7D85253`。其中 8939/8942 是 UI RPC 映射，12732、12850–12858 是 Repair Agent 的 create/prompt 消费示例；**不包含后端实现**，也不是主会话身份认证入口，因此继续只读提取 app.asar 取证。历史 `projects/workbench-p0/artifacts/model-evidence/` 仅作线索，结论依据本轮提取副本。

## 精确宿主服务形状（不是设计猜测）

通过 Cordis `ctx.get('sessionController')` 取服务；直接 `ctx.sessionController` 需要 inject 声明。项目已有 `hostService(ctx,name)` 可以复用。缺服务 fail closed；不得落到 subagents 或 startActivation。

```ts
sessionController.create(request: {
  workspaceId?: string; cwd?: string; sessionId?: string; agentPreset?: string;
}): Promise<{sessionId: string; agentPreset?: string}>;
// workspaceId 和 cwd 互斥；没有 operationId/title/model 参数。

sessionController.inspect(sessionId: string, signal?: AbortSignal): Promise<{
  meta: SessionHeader; inheritedEventCount: number; events: readonly SessionEvent[];
}>;
sessionController.prompt(request: {
  requestId: string; sessionId: string; mode: 'queue'|'steer';
  content: readonly [{type:'text'; text:string}]; clientTimeZone?: string;
}, signal: AbortSignal): Promise<{accepted:true}>;
sessionController.selectModel(request: {
  sessionId: string; provider: string; model: string; reasoningEffort?: string;
}): Promise<{selected:{provider:string; model:string; reasoningEffort?:string}}>;
sessionController.modelCatalog(): Promise<ModelCatalog>;
sessionController.page(request: {
  address:{kind:'session';sessionId:string}; throughSeq:number;
  beforeSeq?:number; maxMessages?:number;
  turnWindow?:{minMessages:number;minTurns:number};
}, signal:AbortSignal): Promise<{records:unknown[];hasMore:boolean}>;
sessionController.follow(request: {
  address:{kind:'session';sessionId:string}; assistantStream?:true;
  maxMessages?:number; turnWindow?:{minMessages:number;minTurns:number};
}, signal:AbortSignal): AsyncIterable<unknown>;
```

`inspect` 是 backend helper，attached 返回 header/snapshotEvents，否则 persistence/query 冷读；不会恢复 Agent。`resolveAgent` 会恢复 Agent，因此不作为绑定、查询或可用性探针。`page/follow` 的返回帧按 ST/源码解析，不猜 history/events RPC。FollowRequest **没有 afterCursor 参数**；记录本地 seq，重开收到 snapshot 后自行按 seq 合并。page 的 throughSeq 为已知快照尾序号，空日志 -1。

根会话验证比宿主更严格：header.id 等于指定 ID、header.cwd 与已登记 workspace.path 经 realpath 比较一致、非 archived、工作区明确含该 ID；拒绝 `origin==='subagent'` **或任何 parentSession**。宿主自己的 parentSession 检查还依赖 live ownership，插件不依赖这个较宽松条件。当前目录 WD 与 header.cwd 分开记录：header 决定会话所属工作区；有效 cwd 来自可信 Agent 的 workingDirectory，不从工具正文获取。

## 创建/复用/查证语义

### existing

必须提供 sessionId；只 inspect + 验证当前工作区成员/header + 事务绑定。不存在、读取失败、归档、越界或子会话均返回明确错误，不创建、不导航、不自动恢复。重复 operationId 同参返回原操作；同 ID 异参 409。绑定已经变化时旧 operationId 仍返回历史结果并标识其 revision，不偷偷重绑。

### new

事务先保存 operationId、完整规范参数 hash、requestedSessionId=`session-<随机UUID>`、workspaceId、state=reserved。调用前写 state=dispatching。首次只调用一次 `create({workspaceId,sessionId:requestedSessionId,agentPreset?})`。宿主支持 caller-supplied ID，但不是创建操作的幂等保证。

收到真实结果：保存 returnedSessionId；与 requestedSessionId 不同则 `unknown/CREATE_ID_CHANGED`，保留两者供查证，禁止静默绑定。相同则 inspect 验证后保存 created 状态，再执行独立的 CAS bind；绑定失败不能再创建。`session/workspace-attach-failed` 带 sessionId：已产生会话，记录该 ID，不能算未创建。

超时、断连、创建后本地落盘失败、重启残留 dispatching → unknown。通过已保存的 requestedSessionId 冷 inspect 查证，且须 header/cwd/工作区/preset 匹配；已存在可恢复为 created 并继续绑定。不存在只说明此刻未观察到（创建可能仍在进行），**不能自动重复 create**。意外 minted ID 若未收到返回，无法凭标题可靠查回；保持 unknown。没有跨插件进程的宿主 create 锁或事务回执。不要复用前端 ensureSession 的 Promise Map 充当持久幂等。

title 是插件显示元数据；本阶段不映射到未经契约确认的创建参数。若后续支持宿主 rename，应拆为创建成功后的独立操作，不能让 rename 失败触发再创建。

## 模型配置

SC selectionFor 的优先级：持久 modelSelection.pending → 最近 requestHeader.config → agentDefaultModel.currentSelection()。新会话并不继承调用者模型，默认采用宿主 deployment default；空白会话如果尚未选模型，其默认值可能在首次请求前变化。已有会话按自身模型选择继续。

冻结应用 policy：`existing` 只允许 `modelPolicy:'preserve'`，不调用 selectModel。`new` 要求 `modelPolicy:'explicit'` 和 provider/model（effort 可选）；UI可以把当前 catalog.default 展示为预选，用户/工具参数必须明确提交，不能暗中抄调用者或选择 groups[0]。创建成功后显式 selectModel，记录 normalized selection 后才允许发送。selectModel 内部会在后台保存**全局默认值**，这是已核实的宿主副作用，UI/文档必须说明；若产品拒绝该副作用，降级为创建后显示 `model-required`，由用户在 DSH 设置后继续，不能另造参数跳过。模型选择失败保留已创建 ID，不再创建。新建的 agentPreset 可能缺失工具挂载，首次实现使用宿主默认 preset 或显式已验证 preset；工具可见性尚须真实验收。

## prompt：忙、闲、冷、去重与取消

| 情况 | 源码语义 | 应用可宣称 |
|---|---|---|
| idle queue | followup → next-turn inbox → wakeDriver | accepted，仅 admission |
| busy queue | next-turn 持久 inbox 排队，不 steer 正在执行步骤 | accepted/queued，不能宣称已执行 |
| cold | resolveAgent 去重恢复普通 Agent，随后 followup | 恢复可能失败；成功也仅 accepted |
| caller signal 已 aborted | prompt 入口 throwIfAborted | 若适配器尚未调用宿主，可判 rejected/cancelled-before-dispatch |
| 调用后 abort/timeout | signal 只在 prompt 入口检查，没有中途撤销 admission 的保证 | unknown；不能宣称目标未收到 |

hasPromptRequest 在**该目标 Agent**的 inbox.nextTurn/nextStep 与 `session.snapshotEvents()` 的 user/message.source.rpcId 查找。无 TTL 字段；依赖日志保留/恢复，不是全局持久 request 索引，不比较 payload hash。检查发生在异步 admission **之前且之外**，并发同 requestId 文本调用可能一起通过检查；不能证明 exactly-once。删除/改写历史、队列被取消而未产生 user/message 等情况下不能保证终身去重。

适配器必须总传真正 AbortSignal。稳定 requestId 使用消息 ID，同参重放由插件事务索引短路；unknown不自动重发。宿主重复请求即使正文不同也可能 accepted，所以异参冲突必须在插件内拦截。普通异常、网络断开、非标准返回都不自动等价于明确拒绝。只有调用前验证失败或已核实的 admission 前错误可记 rejected。曾调用宿主后的取消/未知异常默认 unknown。

## 事件和恢复

`ctx.on('session/event',(session,event)=>...)` 提供 durable 事件；inbox splice 保存 inserted[].source.rpcId，user/message 也保存 rpcId，可用 (目标sessionId,rpcId) 关联消息。日志查证发现对应消息只能证明 admission，不自动证明工作完成。

`agent/inbox/claimed` 来自 LOOP claim 的 live dispatch，payload message/turn，经 Agent carrier 附加 agent；必须提前订阅并立即持久化。它本身不在历史中，重启后不能凭 turn/end 猜某条消息被 claimed。已有 `src/command-outcome.js` 有该事件和 session/event 的关联逻辑可参考/复用，不再造内存-only观察器。对 unknown 的恢复：查见匹配的 inbox splice/user/message 可改 accepted 并保存 event seq；查不见保持 unknown。如有稳定实时 claimed 证据可单独记 execution=claimed/running；终结事件须同 turn、session、消息关联，不能把所有 turn/end 分配给最后一条消息。

显式 `replyToMessageId` 的反向端点验证通过并把回复写入消息事务后，原消息可记 response=replied；回复送回对端的 delivery 单独记录，失败也不能抹去已存在的回复。不得借此修改 task ledger/review。队列、接收和状态通知不触发自动回复。

## 工具身份和 HTTP 边界

宿主工具注册是 `ctx.tools.register(defineTool({...execute(args,exec)}))`，不是插件 HTTP 或子代理工具。TOOL-EX 直接使用 `exec.agent`；TOOLS wrapper 只把 JSON args 验证后与可信 exec 分开传入。使用 `exec.agent.id`、`exec.agent.session.header`，验证 ID 一致且根会话，cwd 从 `workingDirectory.get(exec.agent.session)` 读取；若服务不可用可记录 header.cwd 为原始 cwd，但不可声称它是当前 cwd。从已登记 bindings 查询角色，角色字符串本身不是授权。拒绝 args.senderSessionId/callerSessionId/senderRole/actor 等身份字段。

exact Fetch route 的 peer.principal 在 CONN 检查 owner 后才调用插件；插件 handler **没有 session principal**，也没有可靠的当前活动会话 header。`Origin`、Referer、body.sessionId、UI selected session 都不能当作模型调用者身份。

冻结两种可信应用 context：工具路径 `{kind:'session',sessionId,cwd,originalCwd}` 从 exec 构造；HTTP 路径 `{kind:'owner',sourceBindingId}` 只在受 owner 保护的 exact route 内构造，sourceBindingId 是操作者选择的路由，不是“已认证调用会话”。服务再次解析/验证 binding，消息 actor 记录 owner-on-behalf；UI必须显示人工代发。若产品要求 HTTP 等同模型会话来源，则该能力 unavailable，需新增宿主签发上下文后才能打开。HTTP不接受直接的 sender session/role，避免混淆。会话能力只要求已登记受支持 workspace，与 tracker ledger 写权限分开门控。

接线示例（设计示例，未在宿主执行）：

```js
import {defineTool} from '@deepseek-ai/dsh-tools'
// tools 与 workingDirectory 应通过明确可选服务/宿主 registry 解析。
const unregister = tools.register(defineTool({
  name:'command_message_send', description:'向已绑定普通会话发送请求。',
  parameters:{
    requestId:{type:'string',required:true},
    targetBindingId:{type:'string',required:true},
    expectedRevision:{type:'number',required:true},
    body:{type:'string',required:true},
  },
  output:{schema:{type:'string'},render:(_args,result)=>[{type:'text',text:result}]},
  async execute(args,exec) {
    const agent = exec.agent
    if (!agent || agent.id !== agent.session.header.id) throw Error('IDENTITY_REQUIRED')
    // authFromExecution must reject subagents and unregistered workspaces;
    // never spread args over this context.
    const auth = await authFromExecution(agent, workingDirectory)
    return JSON.stringify(await messages.send(auth,args,{signal:exec.signal}))
  },
}))
ctx.effect(()=>unregister)
```

`@deepseek-ai/dsh-tools` 在本插件 package.json 尚未声明；SESS-005 应补兼容 peerDependency、验证实际可 resolve，且 tools 缺失只关闭该能力不破坏原插件。全局注册不证明所有 preset 的模型都能看到工具，必须在 SESS-008 核实，不用 UI 通过替代。

## 后续任务共用的冻结应用接口 v1

以下是**待实现应用 API**，不是宿主字段；SESS-003/004 按此协作，005/006只消费。`Auth` 是后端生成对象，不能从网络 JSON 或工具 args 直接反序列化。

```ts
type Auth =
 | {kind:'session';sessionId:string;cwd:string;originalCwd:string}
 | {kind:'owner';sourceBindingId?:string};
type Call = {signal?:AbortSignal};
type Binding = {bindingId:string;workspaceId:string;slot:string;
  sessionId:string;revision:number;modelState:'ready'|'model-required'};

// SESS-003: createRootSessionService({lookup,registry,store,...})
roots.ensureRoot(auth:Auth, input:{operationId:string;workspaceId:string;
  mode:'new'|'existing';sessionId?:string;title?:string;agentPreset?:string;
  modelPolicy:'preserve'|'explicit';
  selection?:{provider:string;model:string;reasoningEffort?:string}}, call?:Call)
 : Promise<{operation:RootOperation;sessionId:string|null;replayed:boolean}>;
roots.bindRoot(auth:Auth,input:{operationId:string;workspaceId:string;slot:string;
  sessionId:string;expectedRevision:number},call?:Call)
 : Promise<{binding:Binding;replayed:boolean}>;
// expectedRevision 0 means first bind; CAS mismatch is 409 BINDING_STALE.
roots.resolveBinding(bindingId:string,expectedRevision?:number,call?:Call)
 : Promise<Binding>; // fresh header + registry + archive + model readiness validation
roots.resolveSource(auth:Auth,call?:Call): Promise<Binding>;
roots.inspect(auth:Auth,input:{operationId?:string;bindingId?:string},call?:Call)
 : Promise<{operation?:RootOperation;binding?:Binding}>;

// SESS-004: evolve createCommandMessageService (one message service).
messages.send(auth:Auth,input:{requestId:string;targetBindingId:string;
  expectedRevision:number;body:string;conversationId?:string;kind?:'request'|'notice'},call?:Call)
 : Promise<{message:Message;replayed:boolean}>;
messages.reply(auth:Auth,input:{requestId:string;replyToMessageId:string;body:string},call?:Call)
 : Promise<{message:Message;replayed:boolean}>;
messages.inspect(auth:Auth,input:{messageId?:string;conversationId?:string;limit?:number},call?:Call)
 : Promise<{items:Message[]}>;
messages.reconcile(auth:Auth,input:{messageId:string},call?:Call)
 : Promise<{message:Message}>; // read evidence; never retries prompt

// Extend existing createSessionDelivery; only this file invokes prompt.
delivery.deliver({requestId,sessionId,text,signal,mode:'queue'})
 : Promise<{status:'accepted'|'rejected'|'unknown';
   accepted:boolean;failureCode:string|null;failureMessage:string|null}>;
```

RootOperation：operationId、fingerprint、mode、workspaceId、requestedSessionId、sessionId、state=`reserved|dispatching|created|rejected|unknown`、selection、error、timestamps。new 的 created 不代表绑定成功；模型未ready仍保留 created 与 model-required。

Message：messageId、conversationId（兼容旧 threadId）、requestId、replyToMessageId、source/target binding快照（稳定sessionId/workspaceId/revision）、actor、body、fingerprint、deliveryState=`reserved|dispatching|accepted|rejected|unknown`、executionState=`unknown|claimed|running|ended`、responseState=`pending|replied`、attempts/events、timestamps。未收到关联事件 execution 永远 unknown。旧 deliveryStatus/reviewStatus 可保留为兼容输出，但 UI 不以 reviewStatus=accepted 宣称任务已通过。

不允许把 binding 数据库写锁持有到网络返回。003 保存独立 root operations/bindings SQLite；004 的消息 SQLite 保存 bindings 快照。messages 调用 roots.resolveSource/resolveBinding，先固定 revision，再在真正投递前复核；已预留消息保持原路由，revision改变时拒绝或unknown，绝不能改发新会话。CAS 与两个数据库不是跨库事务，检查后发生重绑仍可能投递到已固定的旧session，这一竞态必须留档；若要求重绑后绝无旧端点投递，需要005采用共同短期 dispatch lease/串行化机制，不能声称靠两次检查即原子。

owner 创建/首次绑定可不提供 sourceBindingId（由 owner 管理授权验证目标工作区）；messages.send/reply/inspect/reconcile 则必须选定 sourceBindingId 并解析为有效端点。工具入口始终要求可验证的 exec.agent，初次绑定可用该根身份，不要求它在操作前已有角色绑定；会话的管理权限要单独授权，不因可调用工具就自动获得任意绑定写权。

必需错误码：IDENTITY_REQUIRED、ROOT_REQUIRED、WORKSPACE_FORBIDDEN、SESSION_NOT_FOUND、BINDING_STALE、MODEL_REQUIRED、IDEMPOTENCY_CONFLICT（409）、HOST_UNAVAILABLE（503）、CREATE_ID_CHANGED、DELIVERY_TIMEOUT。owner和session均需可见性过滤。长度限额保留 30000 字符；conversation hop 上限建议 8、每来源每分钟30条，跨进程事务实施；同会话回发拒绝。reply不自动要求再回复。

HTTP v1 action 建议统一：`session-root-ensure|session-root-bind|session-root-inspect|command-message-send|command-message-reply|command-message-inspect|command-message-reconcile`。JSON `{contractVersion:1,action,...input,sourceBindingId}`；服务层 input 删去 transport字段。响应 `{ok:true,data}` 或 `{ok:false,error:{code,message},status}`，HTTP与工具共享上述服务；工具返回相同JSON文本。能力开关 roots/messages/tools 分项，缺工具就 tools=false，不把UI可用写成完整可用。

## unavailable 与进入下一阶段的门槛

| 能力 | 状态/降级 |
|---|---|
| 当前 DSH 进程已加载此插件及全部服务 | 未验证；SESS-008记录进程/包hash、真实工具可见性 |
| 跨进程/终身宿主 exactly-once | unavailable；本地事务短路，unknown查证，不自动重发 |
| 取消正在 admission 的 prompt 并证明未接收 | unavailable；调用后取消→unknown |
| 已有非空会话 create 必定复用 | 不支持；inspect+bind |
| 从普通HTTP认证为某个模型会话 | unavailable；仅owner显式代发，actor留痕 |
| 历史恢复已丢失的 claimed事件 | unavailable；持久化已观察证据，未观察保持unknown |
| 新会话按调用者模型自动继承 | 不支持；显式选路由，或保留model-required等待DSH选择 |
| 创建未知结果按标题自动定位、自动重建 | unavailable；预留ID查证，不存在也不自动再建 |
| 真实busy/cold、A→B→A和重启后恢复 | 未执行；SESS-008，不用mock替代 |

本任务没有阻止003/004的全局宿主缺口；上述能力必须以降级/unknown明确实现。若005不能加载 tools 或取得 exec.agent，则普通会话工具入口为硬阻断，不能用HTTP或前端假造会话来源通过验收。SESS-001仍是实现前置；本任务不修改它的状态。
