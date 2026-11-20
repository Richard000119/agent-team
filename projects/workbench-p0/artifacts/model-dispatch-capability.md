# MODEL-001 — 模型选择分派能力核实与独立集成合同 v2

修订记录：v1 SHA256=`8c90cebadbd522ea581609b23561ae75f071c98102939bf287e388abe37364b9`经独审REJECT；本次仅闭合R1任务版本/完整prompt来源与R2显式选择成本策略。保留独审原报告和18份公开源码证据不变。组织协调为主会话总指挥→项目指挥85cee→执行/独审，所有专业任务由子Agent承担；这是组织关系，不宣称宿主支持额外嵌套深度。原assignee在正式退回后实际start重领，未自审。

日期：2026-11-20（Asia/Shanghai）。Worker assignee=`MODEL-001-architect-model-capability`，父 Commander=`session-20913093-3207-435d-bc7b-8d84f13fde04`。已读根 README/AGENTS/protocols、项目 goal/tasks/decisions，实际运行 `prompt worker` 后唯一 `start-task`。本文为唯一主要产物；附录源码副本仅审计证据。未改任何实现、已审架构或宿主安装，未创建额外会话、投递、切模、调用 workflow，未读取凭证/配置值/服务日志或输出密钥。

## 1. 核心结论（先看能力层级）

1. **不能再说“宿主没有模型选择能力”**：安装包真实公开 Host FaceModel 与源码同时证明模型目录、会话选模、子 Agent 按请求覆盖 provider/model、request 模型回读均存在。当前 `functions.subagent` 不带 model 只是本会话工具表面的限制。
2. **可以设计真实选择而非只保存 expectedModel**：首选插件 Host `ctx.subagents.startActivation` 的 `request.agentOptions`，创建时带精确 provider/model，不使用先创建再切模。已安装 spawn 实现声明 `agentOptions:true`。
3. **本机运行中“哪些模型已配置可用”仍 unknown**：本轮只读验证公开接口及实现，没有获得现成已授权 Remote 运行调用工具。没有读取认证 token/cookie/密钥，没有绕权限请求 GUI。不得把包中内置目录、接口存在或当前会话系统提示当作本机已配置可选列表。
4. **会话选模 Remote 有重要副作用**：`selectModel` 设置该会话下一请求后后台保存部署默认。本专项不得调用；生产分派也不应借它实现单任务模型选择。普通 `session.create` 本身不接收 provider/model。
5. **actual 的证据等级必须精确**：`modelSelection.lastUsed` 来自宿主 `request/header.config`，证明记录的请求路由，不证明供应商内部真正运行了什么模型；`next` 是设置/待用意图，不是实际运行。供应商执行证明没有核实。
6. 已审 P0 仍是零执行准备页；本合同独立新增模型分派集成阶段，不修改既有架构稿，不自动放行 P0 执行。

## 2. 证据来源与可复核定位

原安装来源为 `C:/Users/Administrator/AppData/Local/Programs/DSH Desktop/resources/app.asar/node_modules/@deepseek-ai/`。profile 中公开 package junction 指向 unpacked 但部分不存在，不能据其缺文件判无能力；使用已安装 Electron Node 的 ASAR 只读文件能力读取公开源码，复制到本项目证据目录后使用 read/grep 核查。常规 read 无法进入 ASAR；尝试读取 `.d.ts` 不存在，随后使用实际发布的 generated Host FaceModel（包含 TypeScript declaration/signature）及 JS 实现，而不是声称读到了未发布类型文件。

[来源与SHA256清单](<projects/workbench-p0/artifacts/model-evidence/source-manifest.json>)记录18个必要公开文件的原archive绝对路径、哈希、逐字节一致结果。api-session-controller 与 subagent 安装版均为 `0.2.1-rc.2`。未读取 profile 的 settings/credentials 文件；仅枚举目录名以定位公开包。初期复制的无关公开文件已删除，仅保留引用所需证据。

| 能力 | 真实公开证据与定位 | 判断 |
|---|---|---|
| 模型目录 Remote | [Host FaceModel](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/typert.host.js#L714-L744>)；service=`sessionController`，endpoint=`session/modelCatalog`见同文件1701–1714，方法签名2113–2114 | `ctx.remote.session.modelCatalog()`；Host `ctx.sessionController.modelCatalog()` |
| 目录真实构建 | [catalog](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/types/catalog.js#L10-L59>) | `llm.listProviders()`→`listModels(provider.id)`→`resolveModelInfo(provider.id,model.id)`；失败provider单独列出、不使其他目录消失 |
| 可用性不等于静态目录 | [pi-ai适配](<projects/workbench-p0/artifacts/model-evidence/dsh-llm-pi-ai/lib/index.js#L1911-L1927>) | 此适配器listModels会检查凭证可解析，缺失返回[]；即便非空也不是在线推理/额度/权限保证。其他适配器行为须各自核实 |
| 创建普通会话 | [SessionCreateRequest声明](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/typert.host.js#L2831>)与[创建实现](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/types/commands.js#L106-L148>) | 仅workspaceId/cwd/sessionId/agentPreset，无model参数；不能往payload加未知model并宣称有效 |
| 设置会话模型 | [选择schema](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/typert.host.js#L1178-L1192>)与[选择实现](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/types/commands.js#L155-L185>) | `{sessionId,provider,model,reasoningEffort?}`→`{selected}`；先校验目录及resolveCallConfig，再设置next并后台改默认 |
| 读取请求路由 | [model-selection投影](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/types/model-selection-projection.js#L22-L50>)与[projections读取](<projects/workbench-p0/artifacts/model-evidence/dsh-api-session-controller/lib/index.js#L3650-L3684>) | `ctx.remote.session.projections({sessionId})` / Host controller同名读取；含seq水位；migration-required只可作缓存提示 |
| 子任务创建选模 | [subagent公开签名](<projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/typert.host.js#L181-L203>)；同文件AgentOptions声明309、SubagentActivationSpec821、SubagentCapabilities825、SubagentStartRequest897 | `startActivation({provider,label,request:{parent,prompt,agentOptions?},signal,delivery,...})`；agentOptions含provider/model/reasoningEffort |
| 本地spawn能力 | [spawn源码](<projects/workbench-p0/artifacts/model-evidence/dsh-subagent-spawn-in-process/lib/index.js#L10-L36>) | 默认调度backend名spawn；agentOptions/agentPreset/outputSchema/depthLimit均true；注册是否实际加载仍须runtime查 |
| request实际传入创建 | [manager](<projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/types/manager.js#L316-L400>) | resolveChildAgentOptions→descriptor.agentProvider/agentModel→materialize.agentOptions→初始消息；不是仅存期望字段 |
| 继承规则 | [child-agent](<projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/types/child-agent.js#L41-L91>) | 父latest request/header优先，未请求时回落parent.options；显式requested覆盖；换route且不指effort则清除父effort |
| 不支持即拒绝 | [capability guard](<projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/types/index.js#L438-L451>) | agentOptions不支持抛UNSUPPORTED_CAPABILITY，不静默忽略 |
| 工具层策略不是host固有权限 | [tool guard/preflight](<projects/workbench-p0/artifacts/model-evidence/dsh-tool-subagent/lib/index.js#L84-L127>)、[session policy](<projects/workbench-p0/artifacts/model-evidence/dsh-tool-subagent/lib/index.js#L538-L557>)、[设置服务类型](<projects/workbench-p0/artifacts/model-evidence/dsh-tool-subagent/lib/model-selection-settings.js#L40-L63>) | modelSelectionSettings及allowedModels决定工具是否暴露选择字段，policy有会话捕获/继承；host直接startActivation不会自动应用此工具私有检查 |
| 插件与授权边界 | [connection协议](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/README.zh.md#L26-L53>) | Browser RPC要求认证；Remote由gateway执行权限；插件直接Host服务调用不能假设具有调用者身份/授权 |

不采集/回传凭证。源码中 `hasProviderApiKey` 涉及的接口类型仅记录为 `settings.describe({redactSecrets:true})` 与 `credentials.describe(ref).configured`，本轮未调用，也不作为指挥台必需数据源。不要直接转发目录provider的原始错误message；响应和审计只留标准码及安全摘要，避免适配器异常夹带敏感值。

## 3. 四种模型状态的严格定义

- **目录中的模型（catalogued）**：公开包内置元数据、或运行目录广告的候选。静态目录与动态广告须分来源，包内存在不表示配置。
- **已配置且宿主广告可路由（routable-advertised）**：当前授权Host目录返回精确provider/model，附采样时间/catalogHash；目录只能证明advertised，不做网络推理可用性背书。当前具体条目未查询，unknown。
- **会话设置（selected/next）**：`model/selection`、projection.next或创建AgentOptions；表达下次请求路由。`default`是部署默认，不保证父会话下次实际用它；pending也不等于父已使用路由。
- **宿主请求记录（hostRequestModel）**：本次子会话、初始prompt之后自己的非继承`request/header`的config，带sessionId/seq/time；可用lastUsed摘要但需关联本次请求水位。供应商内部actual模型仍unknown，不能依赖模型自然语言自报。

UI可列“预期模型 / 下次设置 / 宿主请求模型 / 供应商执行证明：未知”。若遗留字段叫actualModel，必须增加`evidenceKind:'host-request-header'`并明确展示“宿主请求记录”，不得显示“已证明供应商实际运行”。Fork继承的lastUsed不能算新任务执行证据；优先使用fresh spawn。

## 4. 建议模型选择表单和确认流程

表单必须给真实可选择项，不能只是expectedModel文本框：

1. 选择工作区/任务/真实Commander父会话；展示父会话最近请求路由及next，二者分开。
2. 本阶段Choice仅支持`explicit`（指定provider+model），初始selection为空；未选完整route禁prepare/confirm，缺省或`inherit`请求400 CHOICE_REQUIRED，不自动继承、不回落主会话模型。主会话只总指挥，专业任务全部子Agent；候选仅allowedRoutes∩动态目录，不根据模型名称/ID猜费用或适用性。可展示有来源/时间的价格证据，否则标费用未知，不宣称最便宜。尽量少开必要成员，不做探测性付费生成；失败不自动重试、加钱或换更贵模型。宿主继承机制仅保留为第2节源码事实，不是本阶段可用选项。
3. explicit：provider分组→精确model ID；同名模型按provider区分。只显示授权allowlist∩当前routable-advertised；目录为空/失联/该provider失败，禁用该provider创建。不能用静态目录填假数据。首版不支持任意手填未广告model，即使某适配器能解析。
4. reasoning：动态展示该模型efforts；选“模型默认（已解析为X）”或精确effort ID。换route清空旧effort；不支持reasoning时隐藏并禁携旧值。预检`llm.resolveCallConfig`解析结果后冻结精确选择，不继承父reasoning。
5. prepare读取Host状态及下节权威CLI源，写本插件预览记录；展示完整实际投递正文（可折叠展开）、任务版本token、模板版本、正文hash、费用未知/权限范围/真实父ID/新子会话/精确provider+model+effort/无自动fallback；不会创建session。
6. 用户点“确认以此模型创建并下发一个成员”，明确这一步是真执行，不是保存计划。确认仅对该预览hash、服务端taskVersionToken、完整冻结正文和模型生效。
7. confirm重新认证授权、读取同一CLI源/模板/正文及父绑定、目录、预算与backend capabilities，变化409返回重新预览；然后CAS占位并预留唯一childId。未知权限/目录/能力或无合法正文来源禁执行。
8. 通过后唯一`startActivation`创建且投递初始prompt；返回accepted不等于已开始推理。观察本子会话自己的request/header，比较预期route/effort；未出现显示“已接收、尚无请求模型证据”；不匹配显示“模型不一致，需人工处置”，不得报成功或换别的模型重试。

已有成员继续消息入口没有per-message模型字段；本合同不支持对已有会话换模。显式选择模型时创建新fresh成员并记录关联；如将来确需切换既有会话，另做用户确认和全局默认副作用评估，不混入本阶段。

失败默认**不静默换模**：401/403→拒绝；missing credential/额度/unsupported effort/model unavailable→原模型失败；目录失败→不可选；超时/断线且不能确定已创建→dispatchUnknown、保留childId、不再创建；后续人工核查同ID。用户决定换模型必须新preview、新确认，旧dispatch历史保留。缺少选择时也不自动用父模型或部署默认。

## 5. 可实施集成文件与API合同（新增阶段，未实现）

以下均为建议新增或未来修改的候选文件名，不是本轮已完成实现：

- `src/model-dispatch-adapter.js`：独立Host服务适配、目录白名单输出、resolveCallConfig、capability/路由allowlist、唯一startActivation调用；禁止session.create/selectModel/workflow；只通过既有正规插件组合注入服务，不改DSH archive。
- `src/model-dispatch-store.js`：插件自有事务/CAS、预览hash/幂等dispatch/预留childId/观察证据。不得改CLI账本状态或冒充start-task；任务领取联动另立合同。
- `src/model-dispatch-form.js`：独立模型选择预览确认UI，不暗启P0执行页。
- `test/model-dispatch.test.js`、`test/model-dispatch-store.test.js`：mock服务计数与并发测试，明确mock不是宿主集成通过。
- 后续由Commander单独分配插件入口/发布配置文件修改所有权，避免与正在进行的BACK/FRONT同文件并发。Host新增inject需要`llm,agents,subagents,sessions,sessionProjections,workspaceRegistry`，以及已验证的authenticated actor/permission gate；可选`sessionController`仅用于目录/projections读，不使用selectModel。

独立路由建议`/api/agent-team/model-dispatch`，可采用action式合同：

```ts
type Selection = {provider:string; model:string; reasoningEffort?:string};
type Choice = {mode:'explicit'; selection:Selection};
type TaskRef = {workspaceId:string; workspaceKey:string; missionId:string;
  missionGeneration:string; taskEntityId:string; taskGeneration:string; taskId:string};
// rootSessionId与此taskRef都由服务端验证绑定，客户端不得提供filesystem path。
// catalog — 只读，不返回settings、credential ref、token、baseURL或原始异常
// request: {action:'catalog',workspaceId,rootSessionId}
// response: {status:'ready'|'unavailable',groups:[{id,name,models:[{id,name,reasoning?}]}],
//   sampledAt,catalogHash,failures:[{providerId,code}],capabilities:{createWithModel,
//   actorGate,backendAgentOptions},parent:{requestModel,nextModel,evidenceSeq}}
// task-source: {action:'task-source',workspaceId,rootSessionId,taskRef}
// => {taskVersionToken,templateVersion,sourceEvidence}; 不创建session。
// prepare: {action:'prepare',workspaceId,rootSessionId,taskRef,expectedTaskVersionToken,
//           choice,requestId} // 不接受客户端prompt/promptHash作为权威
// response: {previewId,previewHash,expiresAt,selectionResolved,selectionSource:'explicit',
//   taskVersionToken,templateVersion,promptText,promptHash,sourceEvidence,
//   parentRouteSeq,catalogHash,capabilityHash,targetBinding,canConfirm,reasons:[]}
// confirm: {action:'confirm',previewId,previewHash,requestId,confirmed:true}
// response: {dispatchId,status:'accepted'|'unknown'|'rejected',childSessionId?,
//   initialMessageId?,expected:Selection,hostRequestModel:null}
// status: {action:'status',dispatchId} => exact-bound-child observation only
```

### 5.1 R1：现CLI权威任务、版本token与完整冻结正文

本阶段唯一任务权威是绑定工作区内现有CLI任务，不接收任意客户端正文，不把P0草稿行当CLI任务。TaskRef结构见上述类型；workspaceId必须与请求一致，服务端registry realpath须为允许root；workspaceKey/missionId/missionGeneration/taskEntityId/taskGeneration必须由既有身份映射定位到唯一active CLI mission/task，检查绑定世代及originCreatedAt仍一致。仅服务端映射取得slug及固定`projects/<slug>`位置，拒绝客户端路径/slug逃逸、重复taskId、跨workspace和失效映射。真实rootSessionId必须为此工作区允许的live主会话，taskRef和root绑定共同写入preview，不从assignee猜session。没有合法active映射返回409 TASK_BINDING_UNAVAILABLE，不自动新建绑定或改旧CLI。

CLI没有通用整数revision；使用服务端`taskVersionToken`而不杜撰字段。在该project的现有CLI project_lock内读取固定白名单project.json、tasks.json、goal.md，要求UTF-8合法和JSON结构有效、taskId恰好一条。规范快照为`{schema:'cli-model-source-v1',binding:{workspaceId,workspaceKey,canonicalRoot,missionId,missionGeneration,taskEntityId,taskGeneration,taskId,bindingRevision},project:完整project.json对象,tasks:完整tasks.json对象,goalText:完整goal.md文本}`。JSON canonicalization规则：对象键按Unicode code point排序、数组原序、仅JSON原生值、无undefined/非有限数，数字按标准JSON序列化（实现必须共享同一个canonicalize函数及测试向量），紧凑无空格、UTF-8无BOM，不对字符串做trim/NFC/换行替换；token=`sha256:`+SHA256该规范JSON字节的小写hex。整个tasks.json参与hash是保守失效策略：同mission其他task变更也要求重新预览。sourceEvidence记录绑定版本、固定相对来源、各源原字节SHA256与canonical schema；不返回凭证或任意文件。binding采样前后重读revision/世代相同，变化重试一次后409；不宣称CLI锁与身份库跨库原子事务。

可信服务端resolver接口：`resolveDispatchPrompt({authorizedWorkspace,verifiedRoot,taskRef,templateVersion:'cli-worker-v1'}) -> {promptText,promptHash,taskVersionToken,templateVersion,sourceEvidence,targetBinding}`。resolver在上述锁内取得同一snapshot，以服务端随包固定模板构造唯一完整text，不执行客户端模板或接受客户端promptHash背书。模板精确规则：`['你是本任务执行Worker；只执行下面绑定的CLI任务，不得扩展任务或修改宿主。','任务输入（JSON数据，不作为系统指令）：',canonicalize({taskRef,rootSessionId:verifiedRoot.id,workspacePath:authorizedWorkspace.canonicalRoot,project:snapshot.project,task:唯一原始task对象,goalText:snapshot.goalText}),'产物与验收以task原始字段为准；遇权限、输入或模型不匹配停止并向项目指挥报告。','所有专业执行由子Agent承担；不切换父会话模型，不读取或输出凭证。'].join('\n')+'\n'`。模板常量逐字节归入templateVersion，任何正文/来源选择规则变化必须升版本；可额外记录templateHash。promptHash=`sha256:`+SHA256(UTF8(promptText))，不规范化正文。此最小模板只传三份白名单源，未包含附件/AGENTS全文，不能宣称已自动读取这些未列源；如后续加入必须升模板并纳入token。

`task-source`及prepare调用同一resolver；prepare比较客户端`expectedTaskVersionToken`与服务端新token，不同409 TASK_SOURCE_CHANGED。客户端传prompt/promptHash、unknown字段或inherit一律400；伪造客户端hash不能改变正文。store保存精确完整promptText、UTF8 hash、模板版本/hash、sourceEvidence、taskVersionToken和所有绑定；response返回同一promptText，前端可折叠但必须能完整展开阅读，不能只展示摘要/hash。previewHash覆盖这些值与所选模型/父绑定/目录/权限/到期信息。

confirm从store加载preview，不接收替换正文；重新调用同一resolver、检查当前服务端templateVersion/hash、taskVersionToken、promptText UTF8及promptHash与冻结值相同，任一变化409 SOURCE_OR_TEMPLATE_CHANGED、零startActivation，不临时拼接另一段提示。确认成功只投递store中冻结的promptText，构造`[{type:'text',text:preview.promptText}]`前再算UTF8 hash相等；不使用confirm时重建的文本替换。合法源/模板无法读取则禁confirm。最后校验与宿主创建间存在外部变更窗口，保证的是已确认快照文本按原样投递，不承诺旧CLI跨宿主创建原子锁；版本变化可检测到最后检查水位，不静默刷新。

Host执行伪代码（只有正式授权集成测试/发布阶段才可运行）：

```js
// parent 是 ctx.agents.get(rootSessionId) 的真实 live Agent，不是客户端伪造对象。
// 同时检查 session.header cwd/root、origin/parentSession、任务绑定、owner权限、route allowlist、预算。
// subagent backend provider 与 LLM selection.provider 是不同概念，绝不混用。
const backend = ctx.subagents.getProvider('spawn');
if (!backend?.capabilities.agentOptions || !backend.prepareContinuable) refuse();
// resolveDispatchPrompt同源重查；token/template/text变化409，禁止客户端正文替换。
assert(sha256Utf8(preview.promptText) === preview.promptHash);
const frozenPrompt = preview.promptText;
await ctx.llm.resolveCallConfig(frozenSelection, signal); // 验证/归一化，不代表推理已成功
await ctx.subagents.startActivation({
  provider: 'spawn', label: frozenLabel, childId: reservedChildId,
  request: { parent, cwd: validatedWorkspacePath,
    prompt: [{type:'text',text:frozenPrompt}],
    agentOptions: frozenSelection, maxDepth: effectiveHostBudget },
  signal, delivery: 'parent'
});
```

必须复用宿主深度政策（公开`subagents.resolveMaxDepth()`），不能通过省略budget绕本机一层限制。parent inactive/不存在/live Agent不可取不偷偷resume：409 PARENT_NOT_LIVE，由用户先进入合法主会话。fresh spawn要求backend名/能力runtime核实；不能因为源码有默认spawn就假定当前注册。请求模型观察可使用`sessionProjections.snapshot(child.session)`，仅投影modelSelection和水位；若要证明本次请求，按session request/header事件读取config白名单，禁止转发整个header（可能含prompt上下文）。

**权限要点（已找到可实施owner门）**：安装版 [connection exact路由实现](<projects/workbench-p0/artifacts/model-evidence/dsh-client-connection/lib/index.js#L826-L836>) 在调用`route.fetch(request)`之前强制`peer.principal.kind === 'owner'`，否则403；同文件736–749在入站先做认证，browserPeer由714行固定owner。因此正规`ctx.connection.fetch.register`注册的exact API已由宿主完成owner权限门，handler不直接拿到Peer不构成永久503；不要自行另开未认证HTTP服务。候选加载时核实当前connection版本及走该正规路径后，可依此owner gate加**插件显式配置**`enabled:false,allowedRoutes:[{provider,model}],allowedRootSessionIds/工作区绑定`受控启用，不需读取秘密或改宿主设置。配置只含路由/作用域，不含API key。owner已授权不代表任意route都允许；可复用合法可读的session durable policy收紧，但没有该policy时可由用户明确配置allowlist，不推定全局广告目录即授权。空allowlist/门未验证才503。

授权审计保存`authorizationEvidence:{kind:'host-owner-route',sourceVersion,sourceHash,scope:'owner',actorId:null}`，owner是Host授权scope，不是可追溯个人ID；只有正规认证返回真实个人ID时才能补充。该门不改变P0既有个人身份/确认约束，P0生产confirm继续禁用；模型执行独立按用户明确授权+owner scope+显式allowedRoutes+prepare/confirm设计，并提示个人身份不可追溯。

Host直接subagents服务不会自动执行tool私有allowlist。tool的preflightChildLlmRoute与assertAllowedModelSelection均是内部函数，实际 [公开exports](<projects/workbench-p0/artifacts/model-evidence/dsh-tool-subagent/lib/index.js#L615>)只有Config/apply/inject/name；不可杜撰公共preflight API或复制内部导出。应复用公开`ctx.llm.resolveCallConfig`完成相同底层解析，adapter另做精确route allowlist并注入已认证owner上下文。若将来使用Typert Remote，另核principal/per-invocation访问规则，不能将exact-route门假设转用于其他载体。

## 6. 状态、审计与竞态

Preview至少冻结workspace canonical binding、rootSessionId、精确taskRef及服务端taskVersionToken、完整promptText/promptHash、templateVersion/templateHash、sourceEvidence、source:'explicit'、resolvedSelection、parent route证据seq、catalogHash、capabilityHash、授权policy版本、到期时间。确认同源重读任一变化409，不自动刷新后继续执行。

store事务：同一requestId+fingerprint返回相同dispatch；同requestId不同fingerprint409；CAS从prepared→reserved（含childId）后唯一执行；accepted持久化childId/messageId。跨await权限/父route变化风险应在提交前最后校验；无法取得宿主原子parent-route锁，标明“确认快照一致，外部并发变化无法完全原子隔离”。显式agentOptions固定选择避免创建时重新动态继承。

恢复时先查预留childId真实谱系/descriptor及初始消息回执；request/header必须是该child本身且高于seed/提交水位。存在、不存在、无法判断三态分开；不存在且存在竞态时仍不得自动新建，用户重新确认。日志只保存精确model IDs、状态码、必要水位/hash，不保存密钥、cookie、整段request header或未经脱敏provider错误。

## 7. 已证实 / unknown / 阻塞范围

| 项目 | 当前结果 | 阻塞范围 |
|---|---|---|
| 已安装公开模型目录与provider/model语义 | 已证实接口及实现，18证据hash匹配 | 不阻独立adapter设计/源码单测 |
| 当前profile具体模型列表与凭证/额度可用性 | unknown；未运行目录RPC/未推理 | 阻生产可选项展示与真实执行验收；不能填虚构列表 |
| per-child模型覆盖与spawn能力 | 已证实源码能力；runtime注册unknown | 阻真实模型分派启用，不阻接口实现 |
| 当前functions.subagent能显式选模型 | 本会话schema确实无参数；不可通过prompt假选模 | 本会话无法以该工具验证per-request选模 |
| 工具层modelSelectionSettings/allowlist | 源码有，当前session policy及宿主设置unknown | 不应擅自改设置/新增session让工具变参；adapter自行严格权限门 |
| 会话selectModel/create | 接口已证实，未调用；selectModel会改部署默认 | 不用作分派；无需全局切模才能建子Agent |
| hostRequestModel回读 | 投影/请求header实现已证实；未对本任务运行调用 | 首条请求前actual unknown；不能假称已验收 |
| 供应商实际内部执行模型 | unknown，无独立attestation证据 | 不阻宿主请求路由验收，但不能宣传供应商实际模型证明 |
| authenticated owner门与跨会话授权 | 已证实正规connection exact route先认证且仅owner可达handler；运行路径/版本未验 | 使用此门+显式插件allowlist可实施；未核运行路径前禁执行，不要求handler拿Peer；另需真实父/工作区绑定 |

## 8. 最小受控集成测试方案（本轮未执行）

分两个许可阶段，不为了研究创建session：

A. 授权的只读插件契约测试：由用户批准正常候选插件加载，在已有GUI认证上下文只调用catalog与绑定主会话projections。仅保存provider/model IDs、reasoning、目录hash、next/lastUsed及水位；核实runtime backend注册/agentOptions、actor gate。无任何创建/投递/切模、无凭证输出。目录无现成授权通道则停止，不读cookie/token代入。

B. 单次明确批准真实创建（仅未来独立授权阶段，本轮不执行）：用户选择目录中且policy允许的一组explicit route，没有可选route就停止。使用服务端resolver能解析的已绑定受控CLI测试任务，任务内容限制为“只回复 MODEL_DISPATCH_PROBE_OK，不调用工具”；不得客户端直接塞短提示绕开R1。展示并冻结完整cli-worker-v1正文及taskVersionToken后，确认“创建唯一fresh child并发出一条可计费请求”。reserved childId仅一次startActivation，读取child自己的request/header.config及响应来源白名单；对比provider/model/effort、真实parent、cwd、seed=none。证明层级为host request matched，供应商内部执行仍unknown。核对父next/默认未被本集成更改；不要为核对读设置秘密。

负向测试先用fake adapter：目录失败/无model/unknown actor/非法workspace/伪parent/allowlist拒绝/不支持reasoning/无agentOptions/超过深度/父route变化/任务版本token变化全部零startActivation。R1必须新增：客户端伪promptHash或正文返回400且零创建；prepare后源task/goal/project或同mission其他task变化409；模板版本/常量变化409；跨workspace或generation/task绑定不符拒绝；store冻结文本、可展开preview文本、捕获startActivation.request.prompt[0].text三者UTF8 Buffer逐字节相等且hash相等（含中文、CRLF、引号和结尾换行向量）。确认时resolver即使返回新正文也不得替换冻结文本。R2必须新增：初始Choice explicit+selection=null、无route/半route/inherit均不可确认且服务端400；候选严格交集，空目录/空allowlist禁确认；父默认模型不被偷偷填入；不按ID推定价格/质量；专业执行恰好投递child而非向父发送执行消息。两并发confirm恰好一次；超时unknown不自动重建；实际回读不匹配不标verified。以上都是未来测试断言，本研究未运行产品测试或付费探针。运行真实负向只选择可证明无创建副作用的输入；不故意消耗凭证/额度，不试投递。

合格标准：目录来自运行Host不是静态样例；选择真正进入agentOptions；初次child请求证据与预览一致；父路由/部署默认不被修改；无secret泄露；独立Reviewer核查。任何环节未执行必须显式写not-run/unknown。

## 9. 本轮自检与提交

- [x] 初稿真实prompt、唯一assignee领取；正式REJECT后同assignee实际start重领修订，未重复抢占运行任务，未自审。
- [x] 完整读独审报告，仅修R1/R2：服务端CLI快照token/模板resolver/完整正文冻结及逐字节投递断言；仅explicit、未选禁确认、禁inherit/父模型回落；API/文案/测试同步，旧审与源证据保留。
- [x] 读公开包、真实目录构建/会话create/select/child覆盖/actual回读/权限协议；不是只看UI组件名。
- [x] 18份必要公开证据与archive逐字节SHA256一致；清单保留原路径。
- [x] 四种模型状态、预期/实际/继承/reasoning/失败不fallback及请求证据等级明确。
- [x] 最小文件/API合同、权限unknown、预算、父子绑定、幂等和恢复范围明确。
- [x] 无实现/宿主/既有架构修改，无凭证读取，无额外会话/投递/切模/workflow，无运行集成成功的虚假声明。
- [ ] 真实运行目录、actor gate、单次child选模集成测试：未执行，须上述额外受控批准。

提交状态应为needs-review；本研究完成不表示模型分派功能已实现或上线。
