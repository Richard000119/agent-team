import {createModelDispatchAdapter,createCliPromptResolver,createHostReadAuth,createHostDispatchContext} from './model-dispatch-adapter.js'
import {createDispatchStore} from './model-dispatch-store.js'
import {createModelDispatchApi} from './model-dispatch-api.js'
import { createP0Api } from './p0-api.js'
import { p0Store } from './p0-store.js'
import { managerStore } from './manager-store.js'
import { createCommandOutcomes } from './command-outcome.js'
import { createOrgModel } from './org-model.js'
import { createSessionLinkRuntime,isSessionLinkAction } from './session-link-runtime.js'
import {createTaskDispatchService} from './task-dispatch-service.js'
import {createTaskDispatchAuthorization} from './task-dispatch-auth.js'
import {createBatchStore} from './batch-store.js'
import {createBatchService} from './batch-service.js'
import {createBatchApi} from './batch-api.js'
import {mountPrincipalProbe} from './batch-principal-probe.js'
import {createRootAuthority} from './root-authority.js'
import {appendResult,advanceCursor,readCommands,resolveTaskRef} from './worker-queue.js'
import {createSessionRootStore} from './session-root-store.js'
import {createSessionDelivery} from './session-delivery.js'
import { createHash } from 'node:crypto'
import { attentionStore } from './attention.js'
import { taskSubmissionKey, taskAcceptanceView } from './management.js'
import { managementOverview } from './overview.js'
import { observeWorkspace } from './observe.js'
import { readEvidenceIndex } from './evidence-index.js'
import { createAiDraftHost } from './ai-draft-host.js'
import { createAiDraftService } from './ai-draft-service.js'
import { createAiDraftRoute } from './ai-draft-route.js'
// P4-02 host wiring: the phase-3 relation / loop / identity libraries become
// reachable from the host for the first time. They are opened lazily and
// READ-ONLY: the new `relation-read` / `loop-read` actions never call a write
// entry point, never touch P0 and never issue a model call.
//
// The read-only route deliberately does NOT use `createRelationStore()` /
// `createLoopStore()`: those are WRITE stores — they mkdir the data directory,
// CREATE the database file and run `CREATE TABLE IF NOT EXISTS` at connect
// time, which would materialise a database inside the user's repository on a
// purely read request. `host-readonly-store.js` opens the existing databases
// through `file:...?mode=ro&immutable=1` instead: it never creates, never
// writes, and never creates the WAL shadow files.
import { createMappingResolver, KINDS } from './relation-store.js'
import { createReadOnlyStore } from './host-readonly-store.js'
import { loadMappingDocument, DEFAULT_MAPPING_PATH } from './project-identity.js'
import { createWorkspaceContextFactory } from './workspace-context.js'
import { createWorkspaceLifecycle } from './workspace-lifecycle.js'
import { identityText, withIdentity } from './identity-prompts.js'
import Schema from '@deepseek-ai/schemastery'
import { fileURLToPath } from 'node:url'
import { join, resolve as resolvePath, relative as relativePath, dirname, sep } from 'node:path'
import { homedir } from 'node:os'
import { realpath } from 'node:fs/promises'
import { appendFileSync, mkdirSync, readFileSync, copyFileSync, writeFileSync, statSync, realpathSync } from 'node:fs'
import { randomUUID } from 'node:crypto'
import { fail, text, readBody, sameRealPath, resolveWorkspace, resolveAnyWorkspace, runBridge, sessionView, lastAssistantText } from './core.js'
import { reportText } from './report-text.js'
import { createDurableInspectAdapter } from './session-inspect-durable.js'
import { describePythonResolution } from './python-resolver.js'
import { withSessionInspect } from './session-inspect-compat.js'
import { pollEvery as schedulePoll } from './poll-scheduler.js'

export const name = 'dsh-agent-team'
export const inject = ['connection', 'workspaceRegistry', 'sessions', 'sessionPersistence', 'subagents']
// P0-4 交付面只认工作区内的相对路径：冻结证据与读回报都不允许跳出工作区根。
function resolveInsideRoot(root, candidate) {
  if (typeof candidate !== 'string' || !candidate.trim()) throw fail('路径不能为空', 400, 'INVALID_FIELD')
  const target = resolvePath(root, candidate)
  const prefix = root.endsWith(sep) ? root : `${root}${sep}`
  if (target !== root && !target.startsWith(prefix)) throw fail('路径越出工作区', 400, 'INVALID_FIELD')
  // 词法判据挡不住 junction/symlink：再按真实路径比一次，越界一律拒绝。
  let realRoot, realTarget
  try {
    realRoot = realpathSync(root)
    realTarget = realpathSync(target)
  } catch {
    throw fail('路径不存在或不可读', 400, 'INVALID_FIELD')
  }
  const realPrefix = realRoot.endsWith(sep) ? realRoot : `${realRoot}${sep}`
  if (realTarget !== realRoot && !realTarget.startsWith(realPrefix)) throw fail('路径越出工作区', 400, 'INVALID_FIELD')
  return realTarget
}
function toPosixPath(value) { return value.split(sep).join('/') }
const modelDispatchSchema=Schema.boolean&&Schema.array?{modelDispatch:Schema.object({enabled:Schema.boolean().default(false),allowedRoutes:Schema.array(Schema.object({provider:Schema.string().required(),model:Schema.string().required()})).default([]),allowedRootSessionIds:Schema.array(Schema.string()).default([]),allowedWorkspaceIds:Schema.array(Schema.string()).default([]),notifyMode:Schema.string().default('failures'),reportBody:Schema.boolean().default(true)}).default({enabled:false,allowedRoutes:[],allowedRootSessionIds:[],allowedWorkspaceIds:[],notifyMode:'failures',reportBody:true})}:{}
// An omitted ledger flag keeps explicit roots in single-root compatibility mode.
const featuresSchema=Schema.boolean?{features:Schema.object({multiWorkspaceLedger:Schema.boolean(),unifiedCommandEntry:Schema.boolean().default(true),unifiedDispatch:Schema.boolean().default(false),aiDraft:Schema.boolean().default(false)}).default({unifiedCommandEntry:true,unifiedDispatch:false,aiDraft:false})}:{}
const principalProbeSchema=Schema.boolean&&Schema.array?{batchPrincipalProbe:Schema.object({
  enabled:Schema.boolean().default(false),
  workspaceIds:Schema.array(Schema.string()).default([]),
  grants:Schema.array(Schema.object({
    principalKey:Schema.string().required(),workspaceId:Schema.string().required(),
    batchId:Schema.string().required(),targetId:Schema.string().required(),
    canSubmit:Schema.boolean().default(false),canReview:Schema.boolean().default(false),
  })).default([]),
})}:{}
export const Config = Schema.object({workspaceRoot:Schema.string(),python:Schema.string(),...featuresSchema,...modelDispatchSchema,...principalProbeSchema})
const bridge = fileURLToPath(new URL('./bridge.py', import.meta.url))

// Resolve a host service without tripping cordis' inject guard. A direct
// `ctx.<service>` access throws "cannot get property X without inject" when the
// service is not declared; `ctx.get(name)` reads the registry directly. Plain
// object contexts (tests, older hosts) have no `get`, so fall back to the
// property access that such contexts do support.
function hostService(ctx, name) {
  try { const viaGet = typeof ctx.get === 'function' ? ctx.get(name) : undefined; if (viaGet) return viaGet } catch { /* fall through */ }
  try { return ctx[name] } catch { return undefined }
}

// The role-binding surface reads one host view: `sessionController.inspect(id)`.
// Hosts that register the session registry by RPC name only (`list`/`events`/
// `state`, no `inspect`) would otherwise fail every read with HOST_UNAVAILABLE,
// so the compatibility layer composes the same `{meta, events}` view here — the
// single boundary every caller goes through. Native `inspect` passes through
// untouched, and the lookup given to the layer deliberately skips this wrapper
// so the agent fallback cannot recurse.
function sessionService(ctx) {
  return withSessionInspect(hostService(ctx, 'sessionController'), {
    lookup: (key) => hostService(ctx, key),
    // Surface the composed-view gaps once per read: a session that binds to
    // WORKSPACE_FORBIDDEN must be able to say whether the host omitted cwd.
    diagnose: (kind, detail) => { try { ctx.logger?.warn?.('dsh-agent-team: %s %s', kind, JSON.stringify(detail)) } catch { /* logging must not fail a read */ } },
  })
}

function serviceOf(ctx, name) {
  return name === 'sessionController' ? sessionService(ctx) : hostService(ctx, name)
}

export function apply(ctx, config) {
  if (config.batchPrincipalProbe?.enabled === true) {
    let disposed = false
    let scope
    const mounting = Promise.all([import('@deepseek-ai/dsh-typert-protocol'), import('@deepseek-ai/dsh-typert-protocol/remote-info'), import('zod')])
      .then(([protocol, remoteInfo, zod]) => {
        if (!disposed) scope = mountPrincipalProbe(ctx, { registry: ctx.workspaceRegistry, ...config.batchPrincipalProbe }, { protocol, remoteInfo, z: zod.z })
        return scope
      })
      .catch(error => ctx.logger?.warn?.('dsh-agent-team: batch principal probe unavailable: %s', error.code ?? error.name))
    ctx.effect?.(() => async () => {
      disposed = true
      await mounting
      await scope?.dispose?.()
    })
  }
  const headers = {'cache-control':'no-store'}
  const configuredRoot = config.workspaceRoot?.trim()
  const workspaceRoot = configuredRoot || join(
    process.platform === 'win32'
      ? process.env.LOCALAPPDATA || join(homedir(), 'AppData', 'Local')
      : process.env.XDG_DATA_HOME || join(homedir(), '.local', 'share'),
    'dsh-agent-team',
  )
  if (!configuredRoot) mkdirSync(workspaceRoot, { recursive: true, mode: 0o700 })
  const { python, source } = describePythonResolution(config.python)
  if (!python || (config.python && source !== 'config' && source !== 'config-path')) {
    ctx.logger?.warn?.('dsh-agent-team: Python resolution selected %s (%s)', python || '<none>', source)
  }
  let calls = 0
  let taskDispatcher
  const version=JSON.parse(readFileSync(fileURLToPath(new URL('../package.json', import.meta.url)), 'utf8')).version
  const sessionLink=createSessionLinkRuntime({lookup:key=>serviceOf(ctx,key),registry:ctx.workspaceRegistry,root:workspaceRoot,
    authorizeWorkspace:async(workspaceId,operation)=>contexts.resolveContext(workspaceId,operation),
    batchAcceptance:async(action,auth,input,call)=>{
      const caller=await batchService.resolveCaller(auth.sessionId)
      // 未绑定的会话也必须带上会话号：否则主体会坍缩成共享常量，换会话就能自审（契约 §7）。
      const fallback={kind:'session',sessionId:auth.sessionId??null}
      const result=await batchApi.handle({...input,action},{...call,caller:caller??fallback})
      return result.ok?{ok:true,data:result.body}:{...result.body,status:result.status}
    },
    taskDispatch:(...args)=>runTaskDispatch(...args),dispatchEnabled:()=>flags.unifiedDispatch===true})
  ctx.effect?.(()=>()=>sessionLink.close())
  // Evidence class of the RESPONSE ITSELF, per the data model's T|C|D|U enum
  // (projects/workbench-upgrade/artifacts/requirements.md §1):
  //   T = real tool output from this run; C = static source check;
  //   D = design target;             U = unverified.
  //
  // The scope object below is only ever produced by a live in-host dispatch of
  // these routes, so the response IS real tool output => 'T'. It is derived
  // here rather than hardcoded, because the previous literal
  // ('module-level') was true only before the host loaded the plugin and
  // silently became a false statement afterwards. A derived value cannot rot
  // that way: it is computed from the fact that this code is running.
  // `evidenceLevelBasis` states the reason in the payload, so a reader never
  // has to trust the letter.
  const scopeEvidence={evidenceLevel:'T',evidenceLevelBasis:'host-dispatch: this scope is emitted by a live in-host request dispatch of relation-read / loop-read'}
  const capabilities=['task-acceptance','observe','overview','attention','management-actions','project-context','execution-details','p0-contract-v1','command-outcome','org-model','org-dispatch']
  // Production authority is deliberately unconnected; no HTTP/config switch enables it.
  const plans=p0Store({root:workspaceRoot,python})
  const p0=createP0Api({resolveAuthorizedWorkspace:id=>resolveWorkspace(ctx.workspaceRegistry,id,workspaceRoot),store:plans,readSources:async workspaceId=>{
    const result=await plans.request('p0-read',{contractVersion:1,workspaceId,workspaceKey:null,missionIdentity:null})
    if(!result.ok)throw Object.assign(new Error('SOURCE_READ_FAILED'),{code:'SOURCE_READ_FAILED',status:503})
    return result.data
  }})
  const metadata=managerStore(workspaceRoot)
  // Outcome attribution is subscribed in apply(), never in a request handler:
  // `agent/inbox/claimed` is a live-only dispatch (dsh-agent-loop/lib/index.js:103-111)
  // with no persistence, so a subscription created after delivery can never see it.
  // It is created before the org model because `org-dispatch` must register the
  // attribution BEFORE the prompt is delivered, and the org model owns that order.
  const outcomes=createCommandOutcomes({root:workspaceRoot})
  ctx.effect?.(()=>()=>outcomes.close())
  try { outcomes.installSubscription(ctx) } catch(error){ ctx.logger?.warn?.('command outcome subscription unavailable: %s',error.message) }
  // Explicit organization bindings (overall commander / project commander / the
  // roles of the project's selected profile). The role set comes from the profile,
  // never from a fixed list. Host services go through hostService so an undeclared
  // cordis service is reached via ctx.get instead of throwing on property access.
  const org=createOrgModel({root:workspaceRoot,controlRoot:workspaceRoot,service:name=>hostService(ctx,name),outcomes,dispatchTask:(...args)=>dispatchOrg(...args),authorizeWorkspace:(id,action)=>contexts.resolveContext(id,action)})
  const store=attentionStore(workspaceRoot)
  // WB-NEXT-005 (c1 §2, c3 §4): incremental feature flags. Default
  // multiWorkspaceLedger=false keeps the single-root behaviour compatible.
  const flags={unifiedCommandEntry:true,unifiedDispatch:false,aiDraft:false,...(config.features??{}),multiWorkspaceLedger:config.features?.multiWorkspaceLedger??!configuredRoot}
  const multi=()=>flags.multiWorkspaceLedger===true
  // Shared ctx.on outcome subscription (c4 §2.6): ONE host subscription, installed
  // here in apply(), fans out to every opened per-root outcomes table. Attribution
  // isolation comes from the per-root table partition (each table only holds its
  // own registered records) + the topology check before register + host-unique
  // childSessionId/messageId — the events themselves carry no workspaceId
  // (005 review S3). An empty table never persists (pure reads stay zero-write).
  // Listeners are kept PER CHANNEL (005 review S2) and the seam returns a
  // remover so close/invalidate detaches the table's listeners (005 review S1).
  const outcomeListeners=new Map([['session/event',new Set()],['agent/inbox/claimed',new Set()]])
  let outcomeSubscriptionAvailable=false
  // Session dispatch routes by the selected workspace even when legacy ledger
  // views remain single-root. Its per-root outcome stores need subscriptions in
  // both regimes; pure subscription does not initialize a target workspace.
  {
    try{
      if(typeof ctx.on==='function'){
        ctx.on('session/event',(session,event)=>{for(const listener of outcomeListeners.get('session/event'))listener(session,event)})
        ctx.on('agent/inbox/claimed',payload=>{for(const listener of outcomeListeners.get('agent/inbox/claimed'))listener(payload)})
        outcomeSubscriptionAvailable=true
      }
    }catch(error){ctx.logger?.warn?.('shared outcome subscription unavailable: %s',error.message)}
  }
  const subscribeOutcomes=table=>{
    if(outcomeSubscriptionAvailable)table.installSubscription({on:(name,listener)=>{
      const set=outcomeListeners.get(name)
      if(!set)return undefined
      set.add(listener)
      return ()=>set.delete(listener)
    }})
    else table.installSubscription(undefined)
  }
  const contexts=createWorkspaceContextFactory({registry:ctx.workspaceRegistry,controlRoot:workspaceRoot,python,bridge,lookup:key=>serviceOf(ctx,key),flags,logger:ctx.logger,subscribeOutcomes})
  ctx.effect?.(()=>()=>contexts.close())
  // WB-NEXT-006 (c2 §1.2D, c3): workspace enable / migration lifecycle. The five
  // workspace-* actions resolve through the same context factory (R1 special probe
  // for enable/apply); roots/messages stay global and are never touched here.
  const lifecycle=createWorkspaceLifecycle({registry:ctx.workspaceRegistry,contexts,controlRoot:workspaceRoot,version,flags,logger:ctx.logger})
  // Per-root org models / mapping resolvers are keyed by the store bundle identity,
  // so an invalidated+reopened context never reuses a stale outcomes reference.
  const rootOrgModels=new WeakMap()
  const rootResolvers=new WeakMap()
  function orgFor(context){
    let model=rootOrgModels.get(context.stores)
    if(!model){model=createOrgModel({root:context.canonicalRoot,controlRoot:workspaceRoot,service:name=>hostService(ctx,name),outcomes:context.stores.outcomes,dispatchTask:(...args)=>dispatchOrg(...args),authorizeWorkspace:(id,action)=>contexts.resolveContext(id,action)});rootOrgModels.set(context.stores,model)}
    return model
  }
  // AI drafts are a separate, read-only model capability. Resolve every
  // workspace by registry identity and use its own project profile; the route
  // never accepts model URLs, credentials, role lists, or directory paths.
  const aiDraftHost=createAiDraftHost({lookup:key=>serviceOf(ctx,key)})
  const aiDraft=createAiDraftService({
    host:aiDraftHost,flags,auditRoot:workspaceRoot,
    resolveContext:async(workspaceId,operation)=>{
      const context=await contexts.resolveContext(workspaceId,operation)
      if(operation==='ai-draft-generate'){
        const view=await orgFor(context).view(workspaceId)
        context.roles=view.org?.project?.profile?.roles??[]
      }
      return context
    },
  })
  const aiDraftRoute=createAiDraftRoute({service:aiDraft})
  ctx.effect?.(()=>()=>aiDraft.close())
  function hostStoresFor(context){
    const mapping=context.stores.mapping
    if(!mapping){
      const code=context.reasons?.identity==='MAPPING_UNREADABLE'?'MAPPING_UNREADABLE':'MAPPING_NOT_FOUND'
      throw Object.assign(new Error(code==='MAPPING_UNREADABLE'?'映射文档不可读':`映射文档不存在：${DEFAULT_MAPPING_PATH}`),{code,status:503})
    }
    let resolver=rootResolvers.get(mapping)
    if(!resolver){resolver=createMappingResolver(mapping);rootResolvers.set(mapping,resolver)}
    return {root:context.canonicalRoot,mappingPath:join(context.canonicalRoot,DEFAULT_MAPPING_PATH),mapping,relations:context.stores.hostReadonly,loop:context.stores.hostReadonly,resolver}
  }
  // Resolve the workspace + per-root stores for a ledger route. Under the default
  // flag the legacy single-root resolution and global stores are used unchanged;
  // under multiWorkspaceLedger the context factory routes by canonical root.
  async function routeStores(body,operation,{legacy='tracker'}={}){
    if(operation==='command-outcome' || operation==='overview') {
      const context=await contexts.resolveContext(body.workspaceId,operation)
      const row=ctx.workspaceRegistry.get(context.workspaceId)
      return {workspace:{id:context.workspaceId,title:row?.title,path:context.canonicalRoot},stores:context.stores,context}
    }
    if(multi()){
      const context=await contexts.resolveContext(body.workspaceId,operation)
      const row=ctx.workspaceRegistry.get(context.workspaceId)
      return {workspace:{id:context.workspaceId,title:row?.title,path:context.canonicalRoot},stores:context.stores,context}
    }
    const registeredRow=ctx.workspaceRegistry.get(body.workspaceId)
    const workspace=legacy==='any'?await resolveAnyWorkspace(ctx.workspaceRegistry,body.workspaceId)
      :legacy==='none'?{id:registeredRow?.id,title:registeredRow?.title,path:registeredRow?.path}
      :await resolveWorkspace(ctx.workspaceRegistry,body.workspaceId,workspaceRoot)
    return {workspace,stores:{manager:metadata,attention:store,outcomes,p0:plans},context:null}
  }
  const taskAuth=createTaskDispatchAuthorization({registry:ctx.workspaceRegistry,lookup:key=>serviceOf(ctx,key),controlRoot:workspaceRoot,authorizeWorkspace:(id,action)=>contexts.resolveContext(id,action)})
  taskDispatcher=createTaskDispatchService({
    resolveContext:async(workspaceId,action,call)=>{
      const legacyRoute=call?.legacyRoute
      // Session control targets the selected authorized workspace regardless of
      // the legacy task-ledger routing flag. Stores remain rooted at that target.
      const context=await contexts.resolveContext(workspaceId,legacyRoute??action)
      const row=ctx.workspaceRegistry.get(workspaceId)
      const ws={workspace:{id:workspaceId,title:row?.title,path:context.canonicalRoot},stores:context.stores,context}
      return {workspaceId,canonicalRoot:ws.workspace.path,stores:ws.stores,identity:ws.context?.identity}
    },
    authorizeTarget:(...args)=>taskAuth.target(...args),authorizeRead:(...args)=>taskAuth.read(...args),
    validateTaskRef:async(context,ref,target)=>{
      const verified=await createCliPromptResolver({python,root:context.canonicalRoot,workspaceId:context.workspaceId})({taskRef:ref,
        rootSessionId:target.rootSessionId??target.sessionId,verifiedRoot:context.canonicalRoot,authorizedWorkspace:{root:context.canonicalRoot}})
      const identity=context.identity??(await contexts.resolveContext(context.workspaceId,'task-dispatch-status')).identity
      if(ref.projectId!==undefined&&ref.projectId!==identity?.projectId)throw fail('任务项目身份未核实',409,'TASK_BINDING_UNAVAILABLE')
      if(ref.legacySlug!==undefined&&!Object.hasOwn(verified.sourceEvidence.sources,`projects/${ref.legacySlug}/tasks.json`))throw fail('任务分组身份未核实',409,'TASK_BINDING_UNAVAILABLE')
      return {workspaceId:context.workspaceId,projectId:identity?.projectId??null,missionId:ref.missionId,
        missionGeneration:ref.missionGeneration,taskEntityId:ref.taskEntityId,taskGeneration:ref.taskGeneration,legacySlug:ref.legacySlug??'',taskId:ref.taskId,unknownReason:identity?.projectId?null:'IDENTITY_UNKNOWN'}
    },
    delivery:createSessionDelivery({lookup:key=>serviceOf(ctx,key)}),
    memberPrompt:(request,signal)=>ctx.subagents.prompt(request,signal),
  })
  ctx.effect?.(()=>()=>taskDispatcher.close())
  async function runTaskDispatch(action,auth,input,call={}){
    if(action==='task-dispatch'&&flags.unifiedDispatch!==true&&!call.legacyRoute&&!call.batchDispatch)throw fail('统一任务下发尚未开启',503,'DISPATCH_DISABLED')
    return taskDispatcher.request(action,auth,input,call)
  }
  // 批次可追踪性 P0-2：批次存储在控制根下的独立 SQLite 里（契约 §2/§6）。
  // 批次服务只做批次侧的意图、预留、查证与对象级授权；真正的投递仍然走既有
  // 派发服务（task-dispatch-service），批次侧只保留 (workspaceId, operationId) 引用。
  const batchStore=createBatchStore({controlRoot:workspaceRoot})
  const batchService=createBatchService({
    store:batchStore,
    resolveTarget:async workspaceId=>{
      const row=ctx.workspaceRegistry.get(workspaceId)
      if(!row)return null
      let commander=null
      let bindingNote=null
      try{const binding=await taskAuth.commander(workspaceId);commander={bindingId:binding.bindingId,revision:binding.revision,sessionId:binding.sessionId,slot:binding.slot}}
      catch{bindingNote='目标工作区没有项目指挥绑定'}
      return {workspaceId,displayName:row.title??workspaceId,commander,bindingState:commander?'bound':'unbound',bindingNote}
    },
    resolveCaller:async sessionId=>{
      const store=createSessionRootStore({root:workspaceRoot,readOnly:true})
      try{
        const binding=store.bySession(sessionId)
        if(!binding)return null
        return {kind:'session',sessionId:binding.sessionId,workspaceId:binding.workspaceId,slot:binding.slot,scope:binding.scope,revision:binding.revision,bindingId:binding.bindingId}
      }finally{store.close()}
    },
    dispatch:async request=>{
      const result=await runTaskDispatch('task-dispatch',{kind:'owner'},{workspaceId:request.workspaceId,operationId:request.operationId,
        target:request.target,text:request.text,confirmed:true},{batchDispatch:true})
      const command=result?.command??null
      const status=['accepted','rejected','unknown'].includes(command?.status)?command.status:'unknown'
      return {status,accepted:status==='accepted',commandId:command?.id??null,
        failureCode:status==='accepted'?null:(command?.error?.code??(status==='unknown'?'DISPATCH_RESULT_UNKNOWN':'DISPATCH_REJECTED')),
        failureMessage:status==='accepted'?null:(command?.error?.message??null)}
    },
    resolveAcceptanceTask:async({workspaceId,mode,selection,creationId,bindingId,bindingRevision,sessionId,signal})=>{
      const context=await contexts.resolveContext(workspaceId,mode==='created'?'batch-accept-target':'task-dispatch-status')
      if(mode==='created'){
        const binding=await taskAuth.commander(workspaceId)
        if(binding.bindingId!==bindingId||binding.revision!==bindingRevision||binding.sessionId!==sessionId)throw fail('项目指挥绑定已变化',409,'BINDING_STALE')
        taskAuth.recheckRoot(binding)
      }
      signal?.throwIfAborted()
      try {
        const result=await runBridge(python,bridge,context.canonicalRoot,{action:'batch-resolve-task',workspaceId,mode,selection,creationId})
        return result.taskRef
      } catch(error) {
        if(error.status===400)throw fail('任务引用或创建结果需要核实',409,'TASK_BINDING_UNAVAILABLE')
        throw error
      }
    },
    readClaim:async(workspaceId,operationId)=>{
      const context=await contexts.resolveContext(workspaceId,'task-dispatch-status')
      return context.stores.outcomes.describe({workspaceId,requestId:operationId})
    },
    readCommand:async(workspaceId,operationId)=>{
      const context=await contexts.resolveContext(workspaceId,'task-dispatch-status')
      return context.stores.manager.findCommand(workspaceId,operationId)
    },
    // P0-4 交付面端口（契约 §6/§7.1）：冻结证据版本、把提交与审核写进任务账本、
    // 读回报证据的哈希、把批次汇总落到控制根。
    freezeArtifacts:async({workspaceId,taskRef,submissionId,files,signal})=>{
      const context=await contexts.resolveContext(workspaceId,'batch-task-submit')
      signal?.throwIfAborted()
      const root=context.canonicalRoot
      const taskId=taskRef?.taskId
      if(!taskId)throw fail('任务引用缺少任务 ID',409,'TASK_BINDING_UNAVAILABLE')
      const base=join(root,'artifacts',taskId,'submissions',submissionId)
      const manifest=[]
      for(const item of files??[]){
        const source=resolveInsideRoot(root,item.path)
        if(!statSync(source).isFile())throw fail('清单条目不是文件',400,'INVALID_FIELD')
        const role=item.role==='evidence'?'evidence':'deliverables'
        const destinationDir=join(base,role)
        mkdirSync(destinationDir,{recursive:true})
        // 保留源文件在工作区内的相对路径，避免不同目录下的同名文件互相覆盖。
        const destination=join(destinationDir,...toPosixPath(relativePath(root,source)).split('/'))
        mkdirSync(dirname(destination),{recursive:true})
        copyFileSync(source,destination)
        const bytes=readFileSync(destination)
        manifest.push({path:toPosixPath(relativePath(root,destination)),role:item.role==='evidence'?'evidence':'deliverable',
          sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length})
      }
      signal?.throwIfAborted()
      manifest.sort((a,b)=>a.path<b.path?-1:a.path>b.path?1:0)
      return {manifest,manifestHash:createHash('sha256').update(JSON.stringify(manifest)).digest('hex'),
        location:toPosixPath(relativePath(root,base))}
    },
    recordSubmission:async({workspaceId,taskRef,entry,signal})=>{
      const context=await contexts.resolveContext(workspaceId,'batch-task-submit')
      signal?.throwIfAborted()
      const result=await runBridge(python,bridge,context.canonicalRoot,{action:'batch-task-submit',taskRef,entry})
      return result?.record??null
    },
    recordReview:async({workspaceId,taskRef,entry,signal})=>{
      const context=await contexts.resolveContext(workspaceId,'batch-task-review')
      signal?.throwIfAborted()
      const result=await runBridge(python,bridge,context.canonicalRoot,{action:'batch-task-review',taskRef,entry})
      return result?.record??null
    },
    readEvidenceFile:async({workspaceId,path,signal})=>{
      const context=await contexts.resolveContext(workspaceId,'batch-report-target')
      signal?.throwIfAborted()
      const source=resolveInsideRoot(context.canonicalRoot,path)
      const bytes=readFileSync(source)
      if(bytes.length>2_000_000)throw fail('回报证据过大',413,'REPORT_UNREADABLE')
      return {path:toPosixPath(relativePath(context.canonicalRoot,source)),
        sha256:createHash('sha256').update(bytes).digest('hex'),size:bytes.length}
    },
    writeSummary:async({batchId,markdown})=>{
      const directory=join(workspaceRoot,'.agent-team-manager','batch-traceability','reports',batchId)
      mkdirSync(directory,{recursive:true})
      const file=join(directory,'summary.md')
      writeFileSync(file,markdown,'utf8')
      return {path:file,sha256:createHash('sha256').update(markdown,'utf8').digest('hex')}
    },
  })
  const batchApi=createBatchApi({
    service:batchService,
    // 主体只来自宿主注入的可信上下文；请求体永远不承载身份字段（传输层白名单已拒绝）。
    resolveAuth:async(_body,call)=>call?.caller??{kind:'owner'},
  })
  // 无前缀的批次动作：交付与受信主体管理都必须能从控制台调用（契约 §7.1）。
  const BATCH_CONSOLE_ACTIONS=new Set(['principal-register','principal-revoke','task-submit','task-review','batch-report-target','batch-summary'])
  const acceptanceLifetime = new AbortController()
  const acceptanceRecovery = Promise.resolve().then(() => batchService.recoverAcceptances({ signal: acceptanceLifetime.signal }))
    .catch(error => ctx.logger?.warn?.('dsh-agent-team: batch acceptance recovery unavailable: %s', error.code ?? 'RECOVERY_FAILED'))
  ctx.effect?.(()=>async()=>{acceptanceLifetime.abort();await acceptanceRecovery;batchStore.close()})
  async function dispatchOrg(body,project){
    const binding=await taskAuth.commander(body.workspaceId)
    const key=body.target||'commander'
    let target
    if(key==='commander')target={kind:'commander',bindingId:binding.bindingId,expectedRevision:binding.revision}
    else{
      if(!project.profile.roles.some(role=>role.key===key))throw fail('目标不是当前项目模板角色',400,'INVALID_FIELD')
      const member=project.roles[key]
      if(!member)throw fail('组织角色尚未绑定',409,'ORG_ROLE_NOT_BOUND')
      target={kind:'member',rootSessionId:binding.sessionId,parentSessionId:binding.sessionId,childSessionId:member.sessionId}
    }
    return runTaskDispatch('task-dispatch',{kind:'owner'},{workspaceId:body.workspaceId,operationId:body.requestId,
      target,text:body.text,confirmed:body.confirmed},{legacyRoute:'org-dispatch'})
  }
  // WB-NEXT-005 (c2 §1.3, c7 #7): model-dispatch stores route by canonical root.
  // catalog/task-source/prepare carry workspaceId; confirm/status do not (frozen
  // field sets), so their root is located by scanning the registered roots for the
  // durable preview/dispatch record — a restart-safe lookup, not an in-memory index.
  async function resolveDispatchContext(body){
    const action=body?.action
    if(['catalog','task-source','prepare'].includes(action)){
      const operation=action==='catalog'?'model-catalog':action==='task-source'?'task-dispatch-status':'task-dispatch'
      return contexts.resolveContext(body.workspaceId,operation)
    }
    const recordId=action==='confirm'?body?.previewId:body?.dispatchId
    // 005 review S4: a transient storage fault on the root that HOLDS the record
    // must not be read as "record does not exist". Aggregate scan faults; a clean
    // scan with no match still yields the 404 stub below.
    const scanFaults=[]
    for(const row of ctx.workspaceRegistry.list()){
      let context
      try{context=await contexts.resolveContext(row.id,'task-dispatch-status')}catch{continue}
      try{
        if(context.stores.dispatch.get(recordId))return action==='confirm'?await contexts.resolveContext(row.id,'task-dispatch'):context
      }catch(error){
        if(error?.code==='STORAGE_UNAVAILABLE'||error?.code==='SCHEMA_UNSUPPORTED'||typeof error?.code==='string'&&/^(E[A-Z]+|SQLITE)/.test(error.code))scanFaults.push({workspaceId:row.id,code:error.code,message:error.message})
        continue
      }
    }
    if(scanFaults.length>0)throw Object.assign(new Error(`分派记录扫描遇到存储故障，无法确认记录不存在：${scanFaults.map(f=>`${f.workspaceId}:${f.code}`).join('、')}`),{code:'STORAGE_UNAVAILABLE',status:503,scanFaults})
    const absent=code=>{throw Object.assign(new Error(code),{code,status:code==='DISPATCH_NOT_FOUND'?404:code==='PREVIEW_NOT_FOUND'?404:503})}
    return {canonicalRoot:workspaceRoot,stores:{dispatch:{get:()=>null,recover:()=>absent('PREVIEW_NOT_FOUND'),prepare:()=>absent('STORAGE_UNAVAILABLE'),reserve:()=>absent('STORAGE_UNAVAILABLE'),update:()=>absent('DISPATCH_NOT_FOUND'),close(){}}}}
  }
  let overviewFlight
  async function workspacesList(){
    const root=await realpath(workspaceRoot)
    const list=ctx.workspaceRegistry.list()
    const trackerFlags=await Promise.all(list.map(w=>sameRealPath(w.path,root)))
    return list.map((w,index)=>({id:w.id,title:w.title,path:w.path,tracker:trackerFlags[index]}))
  }
  function overview(){
    if(overviewFlight)return overviewFlight
    overviewFlight=(async()=>{
      let items=[],storeError
      const workspaces=await workspacesList()
      if(multi()){
        // Global aggregation: per-root read-only attention/commands, errors isolated
        // per root so one unavailable workspace never blanks the whole overview.
        for(const w of workspaces){
          try{const c=await contexts.resolveContext(w.id,'overview');items.push(...await c.stores.attention.list())}
          catch{ /* per-root isolation */ }
        }
      }else{
        try { items=await store.list() } catch(error){storeError=error.message}
      }
      const result=await managementOverview({workspaces,observe:w=>observeWorkspace(ctx,w),readLedger:w=>runBridge(python,bridge,w.path,{action:'snapshot'}),items,version})
      if(storeError){
        result.attention.unshift({id:'data:attention-store',kind:'data',source:'observation',status:'open',title:'管理事项记录读取失败',detail:storeError,priority:'P1',reason:'管理数据不可用',suggestedAction:'检查管理事项存储并重新观察',evidence:{source:'management-store'}})
        result.errors.push({error:storeError})
      }
      try {
        const commands=[]
        for(const w of workspaces){
          try{const c=await contexts.resolveContext(w.id,'overview');commands.push(...await c.stores.manager.commands())}
          catch(error){result.errors.push({workspaceId:w.id,error:`管理命令记录读取失败：${error.message}`})}
        }
        result.commands=commands
      } catch(error){result.commands=[];result.errors.push({error:`管理命令记录读取失败：${error.message}`})}
      return result
    })().finally(()=>{overviewFlight=null})
    return overviewFlight
  }
  async function authorizeRoot(id, workspace) {
    text(id,'rootSessionId',200)
    const session = ctx.sessions.get(id)
    const header = session?.header ?? (await ctx.sessionPersistence.stat(id))?.header
    if (!header || !await sameRealPath(header.cwd, workspace.path)) throw fail('Commander 会话不属于已选择工作区',403)
    if (header.origin === 'subagent' || header.parentSession) throw fail('请选择主会话，而不是成员会话')
    return {session,header}
  }
  // Real per-agent model route, read from the live Agent's own options
  // (dsh-agent-loop/lib/index.js:774 stores `this.options`; :1180-1185 reads
  // provider/model/reasoningEffort). A missing live agent or incomplete options
  // yields null — the parent's route is never substituted.
  function agentRoute(id) {
    let options
    // `ctx.agents` would throw "cannot get property agents without inject" on a
    // context that does not declare it; the service-agnostic getter degrades to
    // undefined instead, so an unavailable service yields null rather than an error.
    try { options = hostService(ctx, 'agents')?.get?.(id)?.options } catch { return null }
    if (!options || typeof options !== 'object' || Array.isArray(options)) return null
    const provider = typeof options.provider === 'string' ? options.provider.trim() : ''
    const model = typeof options.model === 'string' ? options.model.trim() : ''
    if (!provider || !model) return null
    const route = {provider, model}
    const effort = typeof options.reasoningEffort === 'string' ? options.reasoningEffort.trim() : ''
    if (effort) route.reasoningEffort = effort
    return route
  }
  async function getAgents(rootSessionId, workspace) {
    const {session,header} = await authorizeRoot(rootSessionId,workspace)
    const rows = await ctx.subagents.listDescendants(rootSessionId)
    const agents = []; const diagnostics = []
    for (const row of rows) {
      if (row.kind !== 'child') { diagnostics.push(row); continue }
      const live = ctx.sessions.get(row.id)
      const view = sessionView(live)
      agents.push({...row,...view,activity:live ? view.activity : row.activity === 'running' ? 'running':'inactive',route:agentRoute(row.id)})
    }
    return {ok:true, agents, diagnostics, root:{id:rootSessionId,title:header.title ?? 'Commander',...sessionView(session)}}
  }
  async function control(body, workspace) {
    const parentSessionId = text(body.parentSessionId,'parentSessionId',200)
    const childSessionId = text(body.childSessionId,'childSessionId',200)
    const rootSessionId = body.rootSessionId || parentSessionId
    const rootCall={requireModel:body.action!=='agent-interrupt'}
    const binding=await taskAuth.rootSession(workspace.id,rootSessionId,rootCall)
    const topology = await getAgents(rootSessionId,workspace)
    const child = topology.agents.find(row=>row.id===childSessionId && row.parentId===parentSessionId)
    if (!child || child.mode !== 'continuable') throw fail('仅可控制当前 Commander 下可继续执行的真实成员',403)
    taskAuth.recheckRoot(binding,rootCall)
    if (body.action === 'agent-interrupt') {
      ctx.subagents.interruptByParent(childSessionId,parentSessionId,'continuable')
      return {ok:true,accepted:true,notice:'已提交中断请求，不代表任务已完成'}
    }
    return runTaskDispatch('task-dispatch',{kind:'owner'},{workspaceId:workspace.id,
      operationId:text(body.requestId,'requestId',200),target:{kind:'member',rootSessionId,parentSessionId,childSessionId},
      text:body.text,confirmed:true,clientTimeZone:body.clientTimeZone},
      {legacyRoute:'agent-message',intent:{action:'agent-message',delivery:body.delivery==='steer'?'steer':'queue'}})
  }
  async function dispatch(body,registered,ws){
    if(body.confirmed!==true)throw fail('请明确确认执行对象和指令',400,'CONFIRM_REQUIRED')
    const workspace=ws.workspace
    const items=await ws.stores.attention.list()
    const decision=items.find(row=>row.id===body.decisionId&&row.workspaceId===workspace.id)
    if(!decision)throw fail('管理事项不存在',404)
    if(!['provide-context','request-rework'].includes(body.managementAction))throw fail('不支持的管理动作')
    return runTaskDispatch('task-dispatch',{kind:'owner'},{workspaceId:workspace.id,
      operationId:text(body.requestId,'requestId',200),target:{kind:'member',rootSessionId:body.rootSessionId,parentSessionId:body.parentSessionId,childSessionId:body.childSessionId},
      text:body.text,confirmed:true,clientTimeZone:body.clientTimeZone},
      {legacyRoute:'management-dispatch',intent:{decisionId:decision.id,action:body.managementAction}})
  }

  // Read-only outcome view. The ledger record keeps `outcome.status:'unverified'`
  // (an accepted command is not a completed one) and the reducer verdict is
  // returned beside it, so an inferred result is never written into the ledger.
  async function commandOutcome(body, workspace, stores={manager:metadata,outcomes}) {
    const limit = Math.min(Math.max(Number.isInteger(body.limit) ? body.limit : 20, 1), 100)
    const commands = (await stores.manager.commands()).filter(row => row.workspaceId === workspace.id)
    let selected
    if (body.commandId !== undefined && body.commandId !== null) {
      const id = text(body.commandId, 'commandId', 200)
      const command = commands.find(row => row.id === id)
      if (!command) throw fail('管理命令不存在', 404)
      selected = [command]
    } else selected = commands.slice(-limit).reverse()
    return {
      ok: true,
      workspaceId: workspace.id,
      readOnly: true,
      subscription: stores.outcomes.subscription(),
      stats: stores.outcomes.stats(),
      commands: selected.map(command => ({
        commandId: command.id,
        requestId: command.requestId,
        commandStatus: command.status,
        ledgerOutcome: command.outcome ?? null,
        resolved: stores.outcomes.describe({workspaceId: workspace.id, requestId: command.requestId})
      })),
      records: stores.outcomes.list({workspaceId: workspace.id, limit}),
      errors: stores.outcomes.errors()
    }
  }
  // ---------------------------------------------------------------------------
  // P4-02 host wiring — READ-ONLY views over the phase-3 stores.
  //
  // These are the FIRST host-side entry points into relation-store.js /
  // loop-store.js / project-identity.js. The phase-2 header of relation-store.js
  // says the module is "deliberately NOT imported by src/index.js"; this batch is
  // the batch that changes that, and it changes it in ONE direction only:
  //
  //   * READ-ONLY. Only `get` / `list` / `listPlanReferences` / `inspect` /
  //     `journalMode` / `counts` / `fourStateSnapshot` / `commandProjection` /
  //     `commandLinks` are reachable. No `create` / `update` / `linkTask` /
  //     `registerPlanReference` / `deliver` / `rework` call is made from the
  //     host path, so the route can never mutate the ledger, P0 or the stores.
  //   * ZERO MODEL CALLS. No model route is resolved and no dispatch happens.
  //   * REAL ENTRY POINTS. The route calls the phase-3 modules' own functions;
  //     it does not re-implement their logic.
  //   * REAL ERROR CODES. A store fault (PLAN_REFERENCE_NOT_FOUND,
  //     PLAN_HOST_VERIFICATION_UNSUPPORTED, PLAN_CONFIRMATION_EVIDENCE_REQUIRED,
  //     REFERENCE_SCOPE_MISMATCH, MISSION_NOT_IN_MAPPING, ...) is surfaced with
  //     its own `code` and `status` — it is never flattened into a 200.
  // ---------------------------------------------------------------------------
  let hostStores = null
  function openHostStores() {
    if (hostStores) return hostStores
    const root = workspaceRoot
    // The mapping document is the identity authority. If it is missing or
    // corrupt the route reports that fact; it never fabricates identities.
    const mappingPath = join(root, DEFAULT_MAPPING_PATH)
    const loaded = loadMappingDocument(mappingPath)
    if (!loaded.exists) throw Object.assign(new Error(`映射文档不存在：${DEFAULT_MAPPING_PATH}`), { code: 'MAPPING_NOT_FOUND', status: 503 })
    if (loaded.corrupt) throw Object.assign(new Error(`映射文档不可读：${loaded.corrupt.message}`), { code: 'MAPPING_UNREADABLE', status: 503 })
    const resolver = createMappingResolver(loaded.mapping)
    // READ-ONLY accessor. It opens the existing databases through a SQLite
    // read-only URI and NEVER creates them — a missing database surfaces as
    // RELATION_DB_NOT_FOUND / LOOP_DB_NOT_FOUND instead of being materialised
    // inside the workspace.
    const store = createReadOnlyStore({ root })
    hostStores = { root, mappingPath, mapping: loaded.mapping, relations: store, loop: store, resolver }
    return hostStores
  }
  ctx.effect?.(() => () => {
    // `relations` and `loop` are the SAME read-only store, so it is closed once.
    try { hostStores?.relations?.close?.() } catch { /* ignore */ }
    hostStores = null
  })
  // Translate a store fault into the HTTP response, preserving the real code and
  // status. A fault without a numeric status is a 503 (the store is not usable),
  // never a silent 200.
  //
  // The code is NEVER generic when the underlying error carries one. A plain
  // `text()` validation failure (a missing/blank field) has no code of its own,
  // so it is classified as INVALID_FIELD rather than being reported as a store
  // outage — otherwise a caller's typo would look like the store is broken.
  function storeFaultResponse(error) {
    const status = Number.isSafeInteger(error?.status) ? error.status : 503
    let code = typeof error?.code === 'string' && error.code ? error.code : null
    if (!code) {
      // Classify a code-less failure by what it actually is, so the caller is
      // never told "the store is broken" for what is really a bad request.
      if (status === 400) code = 'INVALID_FIELD'
      else if (status === 403) code = 'WORKSPACE_FORBIDDEN'
      else if (status === 404) code = 'NOT_FOUND'
      else code = 'STORE_UNAVAILABLE'
    }
    const payload = { code, message: error?.message || '关系存储不可用' }
    for (const key of ['missionId', 'planVersionId', 'field', 'kind', 'id', 'currentRevision', 'taskId', 'submissionId', 'attemptId']) {
      if (error?.[key] !== undefined && error?.[key] !== null) payload[key] = error[key]
    }
    return Response.json({ ok: false, readOnly: true, error: payload }, { status, headers })
  }
  // `relation-read`: a read-only view over the four relation objects plus the
  // plan references. The scope is the tracker workspace — the relation store
  // lives under the tracker's own projects/workbench-v10/data/ directory.
  async function relationRead(body, workspace, stores) {
    const kind = body.kind === undefined || body.kind === null ? null : text(body.kind, 'kind', 40)
    if (kind !== null && !KINDS.includes(kind)) throw Object.assign(new Error(`未知对象类型 ${kind}`), { code: 'KIND_UNKNOWN', status: 400 })
    const scope = { workspaceId: workspace.id, readOnly: true, wiring: 'P4-02-host-wiring', ...scopeEvidence }
    // `plan-reference` reads a plan version reference. The mission scope is
    // mandatory: the same planVersionId may exist under two missions.
    if (body.view === 'plan-reference') {
      const missionId = text(body.missionId, 'missionId', 200)
      if (body.planVersionId === undefined || body.planVersionId === null) {
        const all = stores.relations.planReferencesOrAbsent({ missionId })
        return Response.json({ ok: true, ...scope, view: 'plan-reference', missionId, planReferences: all }, { headers })
      }
      const planVersionId = text(body.planVersionId, 'planVersionId', 200)
      if (!stores.relations.relationPresent()) {
        // The database does not exist yet. Report that fact explicitly rather
        // than as an empty set or a bare 404 — and never create it.
        return Response.json({ ok: true, ...scope, view: 'plan-reference', missionId, planVersionId, planReference: null, ...stores.relations.absentMarker('relation') }, { headers })
      }
      const planReference = stores.relations.getPlanReference(planVersionId, missionId)
      return Response.json({ ok: true, ...scope, view: 'plan-reference', missionId, planVersionId, planReference }, { headers })
    }
    // `mission` reads the identity scope: which missions the mapping registers.
    if (body.view === 'mission') {
      const missionId = body.missionId === undefined || body.missionId === null ? null : text(body.missionId, 'missionId', 200)
      const missions = missionId === null
        ? stores.resolver.missions()
        : [stores.resolver.requireMission(missionId)]
      return Response.json({ ok: true, ...scope, view: 'mission', missionId, missions }, { headers })
    }
    // The default view: the four relation objects. `all:true` is an explicit
    // opt-out of the mission filter — the store itself refuses an unfiltered
    // `list` with FILTER_REQUIRED.
    const filter = { all: body.all === true }
    if (body.missionId !== undefined && body.missionId !== null) filter.missionId = text(body.missionId, 'missionId', 200)
    if (body.taskId !== undefined && body.taskId !== null) filter.taskId = text(body.taskId, 'taskId', 200)
    if (body.status !== undefined && body.status !== null) filter.status = text(body.status, 'status', 40)
    if (body.attemptId !== undefined && body.attemptId !== null) filter.attemptId = text(body.attemptId, 'attemptId', 200)
    if (body.submissionId !== undefined && body.submissionId !== null) filter.submissionId = text(body.submissionId, 'submissionId', 200)
    if (body.assignmentId !== undefined && body.assignmentId !== null) filter.assignmentId = text(body.assignmentId, 'assignmentId', 200)
    if (body.planVersionId !== undefined && body.planVersionId !== null) filter.planVersionId = text(body.planVersionId, 'planVersionId', 200)
    if (kind !== null) {
      const records = stores.relations.listOrAbsent(kind, filter)
      return Response.json({ ok: true, ...scope, kind, filter, records }, { headers })
    }
    // No kind requested: all four object kinds, each through the same real
    // `list` entry point.
    if (!stores.relations.relationPresent()) {
      return Response.json({ ok: true, ...scope, kind: null, filter, records: null, counts: null, ...stores.relations.absentMarker('relation') }, { headers })
    }
    const records = {}
    for (const k of KINDS) records[k] = stores.relations.list(k, filter)
    return Response.json({ ok: true, ...scope, kind: null, filter, records, counts: stores.relations.counts() }, { headers })
  }
  // `loop-read`: the read-only view over the loop store — the four-state
  // snapshot, the command projection and the per-table counts.
  async function loopRead(body, workspace, stores) {
    const scope = { workspaceId: workspace.id, readOnly: true, wiring: 'P4-02-host-wiring', ...scopeEvidence }
    if (body.view === 'four-state') {
      const missionId = text(body.missionId, 'missionId', 200)
      const taskId = text(body.taskId, 'taskId', 200)
      const snapshot = stores.relations.fourStateOrAbsent({
        missionId,
        taskId,
        attemptId: body.attemptId === undefined || body.attemptId === null ? undefined : text(body.attemptId, 'attemptId', 200),
        submissionId: body.submissionId === undefined || body.submissionId === null ? undefined : text(body.submissionId, 'submissionId', 200),
      })
      return Response.json({ ok: true, ...scope, view: 'four-state', missionId, taskId, snapshot }, { headers })
    }
    if (body.view === 'command-projection') {
      const requestId = text(body.requestId, 'requestId', 200)
      const projection = stores.relations.commandProjectionOrAbsent(requestId)
      return Response.json({ ok: true, ...scope, view: 'command-projection', requestId, projection }, { headers })
    }
    if (body.view === 'command-links') {
      const attemptId = text(body.attemptId, 'attemptId', 200)
      const links = stores.relations.commandLinksOrAbsent(attemptId)
      return Response.json({ ok: true, ...scope, view: 'command-links', attemptId, links }, { headers })
    }
    if (body.view === 'inspect') {
      const inspected = stores.relations.inspect()
      return Response.json({
        ok: true,
        ...scope,
        view: 'inspect',
        loop: inspected.loop,
        relation: inspected.relation,
        counts: stores.relations.loopCountsOrAbsent(),
        mappingPath: stores.mappingPath,
      }, { headers })
    }
    // The default view: the counts plus the two database files' metadata.
    return Response.json({ ok: true, ...scope, view: 'summary', counts: stores.relations.loopCountsOrAbsent(), inspect: stores.relations.inspect() }, { headers })
  }
  // The official Connection exact-route registry enforces owner before this handler.
  // Model-only dependencies remain optional; the existing plugin still loads.
  let modelStore
  ctx.effect?.(()=>()=>{modelStore?.close()})
  // Connection's exact Fetch registry admits owner peers before invoking fetch.
  // HTTP Auth is owner-on-behalf; it never asserts a model session identity.
  ctx.connection.fetch.register({
    path:'/api/agent-team/session-link',methods:['GET','POST'],requestBody:'buffered',
    async fetch(request) {
      if(request.method==='GET')return Response.json({ok:true,data:{capabilities:sessionLink.capabilities()}},{headers})
      let body
      try{body=await readBody(request)}catch(error){const status=error.status===413?413:400;return Response.json({ok:false,error:{code:status===413?'BODY_TOO_LARGE':'INVALID_JSON',message:error.message},status},{status,headers})}
      const result=await sessionLink.request(body,{signal:request.signal})
      return Response.json(result,{status:result.ok?200:result.status,headers})
    }
  })
  ctx.connection.fetch.register({
    path:aiDraftRoute.path,methods:aiDraftRoute.methods,requestBody:aiDraftRoute.requestBody,
    async fetch(request){
      return aiDraftRoute.handle(request)
    }
  })
  // Report sweep: every finished worker delivers one summary to its project commander.
  // Pull-only reporting (status query) left finished workers unreported whenever nobody
  // clicked the button, which is exactly what the operator observed.
  // Pointer receipts (B) batched into a 60 s digest (C): the commander receives one
  // short line per finished worker instead of a full transcript slice, and up to 10
  // lines are merged into a single message. Full detail stays in the ledger + report file.
  // Background polls: never overlap (a slow tick is skipped, not stacked) and never fail
  // silently. Repeated failures with the same code are logged once until the poll recovers.
  const pollEvery = (name, ms, task) => schedulePoll(name, ms, task, { logger: ctx.logger })
  // Single-root sweep shares the route's handle (closed by the effect above); per-workspace
  // sweep handles are cached here and closed when the plugin scope is disposed.
  const reportWorkStores = new Map()
  ctx.effect?.(() => () => {
    for (const store of reportWorkStores.values()) { try { store.close?.() } catch { /* already closed */ } }
    reportWorkStores.clear()
  })
  function dispatchStoreFor() {
    modelStore ??= createDispatchStore({ root: workspaceRoot })
    return modelStore
  }
  // Receipts are written to a file by default ("quiet"). Injecting a message into the
  // commander session wakes its model, so push is opt-in via modelDispatch.notifyMode:
  //   quiet    - nothing is pushed (file only)
  //   failures - failures are pushed, successes stay in the file  (default)
  //   push     - every receipt is pushed as before
  function receiptFile() {
    const dir = join(workspaceRoot, '.agent-team-model-dispatch')
    mkdirSync(dir, { recursive: true })
    return join(dir, 'receipts.jsonl')
  }
  function appendReceipt(record) {
    appendFileSync(receiptFile(), JSON.stringify({ ...record, at: new Date().toISOString() }) + '\n', 'utf8')
  }
  async function sweepModelReports() {
    const mode = String(config.modelDispatch?.notifyMode ?? 'failures')
    const reportBody = config.modelDispatch?.reportBody !== false
    let stores
    if (typeof multi === 'function' && multi()) {
      let scopes = []
      try {
        const roots = createSessionRootStore({ root: workspaceRoot, readOnly: true })
        try { scopes = [...new Set(roots.listBindings().filter(row => row.slot === 'project-commander').map(row => row.scope))] } finally { roots.close() }
      } catch { scopes = [] }
      stores = []
      for (const scope of scopes) {
        try {
          const base = ctx.workspaceRegistry.get(scope)?.path ?? workspaceRoot
          let store = reportWorkStores.get(base)
          if (!store) { store = createDispatchStore({ root: base }); reportWorkStores.set(base, store) }
          stores.push(store)
        } catch { /* a broken workspace must not stop the others */ }
      }
    } else {
      stores = [dispatchStoreFor()]
    }
    const controller = serviceOf(ctx, 'sessionController')
    for (const store of stores) {
      if (typeof store.listKind !== 'function') continue
      for (const dispatch of store.listKind('dispatch')) {
        if (!dispatch || dispatch.reportDeliveredAt) continue
        const preview = store.get(dispatch.previewId)
        const commanderSessionId = preview?.binding?.rootSessionId ?? null
        if (dispatch.status === 'failed') {
          const line = '[FAIL] ' + String(preview?.taskRef?.taskId ?? dispatch.taskId ?? '?') + ' ' + String(dispatch.errorCode ?? 'FAILED')
          try { appendReceipt({ kind: 'fail', receipt: line, dispatchId: dispatch.dispatchId, role: dispatch.role ?? null }) } catch { /* file best effort */ }
          try { store.update(dispatch.dispatchId, { reportDeliveredAt: Date.now(), receipt: line }) } catch { continue }
          if ((mode === 'failures' || mode === 'push') && commanderSessionId) {
            try { await createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver({ requestId: 'fail-' + dispatch.dispatchId, sessionId: commanderSessionId, text: line }) } catch { /* delivery best effort */ }
          }
          continue
        }
        if (dispatch.status !== 'accepted' || !dispatch.childId) continue
        let events = []
        try { events = (await controller.inspect(dispatch.childId))?.events ?? [] } catch { continue }
        if (![...events].reverse().some(event => event?.type === 'turn/end')) continue
        const line = (dispatch.role ? dispatch.role + '：' : '') + 'ok'
        const body = lastAssistantText(events, 4000)
        try { appendReceipt({ kind: 'ok', receipt: line, dispatchId: dispatch.dispatchId, role: dispatch.role ?? null, task: preview?.taskRef?.taskId ?? null, reportChars: body.length }) } catch { /* file best effort */ }
        try { store.update(dispatch.dispatchId, { reportDeliveredAt: Date.now(), receipt: line, reportChars: body.length }) } catch { continue }
        if (mode === 'push' && commanderSessionId) {
          try { await createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver({ requestId: 'ack-' + dispatch.dispatchId, sessionId: commanderSessionId, text: line }) } catch { /* delivery best effort */ }
        }
        // The report is pushed on its own schedule: `notifyMode` governs the terse receipt,
        // while `reportBody` governs whether the commander receives the finished content.
        if (reportBody !== false && commanderSessionId) {
          try {
            await createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver({ requestId: 'report-' + dispatch.dispatchId, sessionId: commanderSessionId, text: reportText(dispatch, preview, body) })
            try { store.update(dispatch.dispatchId, { reportBodyDeliveredAt: Date.now() }) } catch { /* record best effort */ }
          } catch { /* delivery best effort */ }
        }
      }
    }
  }
  // Legacy facades (org-dispatch / management-dispatch / agent-message) never create a
  // model-dispatch row, so the sweep above cannot report their child's answer back. The
  // outcome registry does record every dispatched command's parent and child session, so
  // the same report is derived from there — one report per request, written down so a
  // restart does not repeat it.
  const durableInspect = createDurableInspectAdapter({ lookup: name => serviceOf(ctx, name) })
  const legacyReportPath = join(workspaceRoot, '.agent-team-model-dispatch', 'legacy-reports.jsonl')
  const legacyReported = new Set()
  try {
    for (const line of readFileSync(legacyReportPath, 'utf8').split(/\r?\n/)) {
      if (line.trim()) { try { legacyReported.add(JSON.parse(line).key) } catch { /* torn line */ } }
    }
  } catch { /* first run */ }
  async function sweepLegacyReports() {
    if (config.modelDispatch?.reportBody === false) return
    let ids = []
    try { ids = (ctx.workspaceRegistry?.list?.() ?? []).map(row => row.id).filter(id => typeof id === 'string') } catch { return }
    for (const id of ids) {
      let outcomes
      try { outcomes = (await contexts.resolveContext(id, 'command-outcome'))?.stores?.outcomes } catch { continue }
      if (typeof outcomes?.list !== 'function') continue
      let rows = []
      try { rows = outcomes.list({ workspaceId: id, limit: 20 }) } catch { continue }
      for (const record of rows) {
        if (!record?.parentSessionId || !record?.childSessionId) continue
        if (record.state !== 'settled') continue
        const key = id + ':' + record.requestId
        if (legacyReported.has(key)) continue
        let events = []
        try { events = (await durableInspect.inspect(record.childSessionId, {}))?.events ?? [] } catch { continue }
        if (![...events].reverse().some(event => event?.type === 'turn/end')) continue
        const body = lastAssistantText(events, 4000)
        const taskId = record.taskIdentity?.taskId || record.requestId
        legacyReported.add(key)
        try {
          await createSessionDelivery({ lookup: name => serviceOf(ctx, name) }).deliver({
            requestId: 'legacy-report-' + record.requestId,
            sessionId: record.parentSessionId,
            text: reportText({ taskId, role: null, target: { kind: 'auto' }, childId: record.childSessionId }, null, body),
          })
          try { mkdirSync(join(workspaceRoot, '.agent-team-model-dispatch'), { recursive: true }); appendFileSync(legacyReportPath, JSON.stringify({ key, requestId: record.requestId, workspaceId: id, at: Date.now() }) + '\n') } catch { /* marker best effort */ }
        } catch { legacyReported.delete(key) }
      }
    }
  }
  ctx.effect?.(() => {
    const stopModel = pollEvery('model-report-sweep', 15000, sweepModelReports)
    const stopLegacy = pollEvery('legacy-report-sweep', 15000, sweepLegacyReports)
    return () => { stopModel(); stopLegacy() }
  })
  const modelDispatchRoute = {
    path:'/api/agent-team/model-dispatch',methods:['POST'],requestBody:'buffered',
    async fetch(request){
      const rejected=(code,status,details={})=>Response.json({ok:false,error:{code,message:'Model dispatch request rejected',...details}},{status,headers})
      const settings=config.modelDispatch??{}
      let body
      try{body=await readBody(request)}catch(error){return rejected(error.status===413?'BODY_TOO_LARGE':'INVALID_JSON',error.status===413?413:400)}
      // Reading the model list is not a dispatch. The operator needs the catalog (and the
      // status of a dispatched request) before and without enabling model dispatch, so the
      // read-only actions stay open; every write action still requires the flag.
      const readOnlyModelActions=new Set(['catalog','task-source','status'])
      if(settings.enabled!==true&&!readOnlyModelActions.has(body?.action))return rejected('DISPATCH_DISABLED',503)
      // The host's startActivation consumes `signal` unconditionally
      // (dsh-subagent materialize(): `inputs.signal.throwIfAborted()`), so an
      // undefined signal throws TypeError before the child session exists.
      // Forward a real signal, and cancel the pending activation when the
      // client disconnects.
      const dispatchAbort=new AbortController()
      request.signal?.addEventListener('abort',()=>dispatchAbort.abort(request.signal.reason),{once:true})
      // Resolve host services through the service-agnostic getter: a direct
      // `ctx.agents` / `ctx.llm` property access throws on a context that does not
      // declare the service in `inject`, which surfaced as DISPATCH_UNAVAILABLE.
      const services={agents:hostService(ctx,'agents'),sessionController:serviceOf(ctx,'sessionController'),llm:hostService(ctx,'llm'),sessionProjections:hostService(ctx,'sessionProjections')}
      if(!services.agents?.get)return rejected('MODEL_SERVICES_UNAVAILABLE',503)
      try{
        const scope={ctx,controlRoot:workspaceRoot,authorizeWorkspace:(id,action)=>contexts.resolveContext(id,action),allowedRoutes:settings.allowedRoutes??[],allowedRootSessionIds:settings.allowedRootSessionIds??[],allowedWorkspaceIds:settings.allowedWorkspaceIds??[],resolveAuthorizedWorkspace:async id=>{const w=await resolveAnyWorkspace(ctx.workspaceRegistry,id);return {...w,root:w.path}}}
        const readAuth=createHostReadAuth(scope)
        // Check visible scope before opening storage on fresh requests. Confirm/status
        // authorize the stored preview before returning any persistent handle.
        if(body?.action!=='confirm'&&body?.action!=='status')await readAuth(body??{})
        let dispatchRoot=workspaceRoot,dispatchStore
        if(multi()){
          const resolved=await resolveDispatchContext(body)
          dispatchRoot=resolved.canonicalRoot
          dispatchStore=resolved.stores.dispatch
        }else{
          modelStore??=createDispatchStore({root:workspaceRoot})
          dispatchStore=modelStore
        }
        const adapter=createModelDispatchAdapter({enabled:true,allowedRoutes:scope.allowedRoutes,catalog:()=>services.sessionController.modelCatalog(),resolveCallConfig:(selection,signal)=>services.llm.resolveCallConfig(selection,signal),startActivation:spec=>ctx.subagents.startActivation(spec),workspaceRoot:dispatchRoot})
        const context=async input=>{if(!services.llm?.resolveCallConfig||!services.sessionController?.modelCatalog||!services.sessionProjections?.stateOf||!ctx.subagents?.startActivation||!ctx.subagents?.getProvider||!ctx.subagents?.resolveMaxDepth)throw Object.assign(new Error('MODEL_SERVICES_UNAVAILABLE'),{code:'MODEL_SERVICES_UNAVAILABLE',status:503});return createHostDispatchContext({...scope,enabled:true,ownerEvidence:{kind:'host-owner-route',scope:'owner'}})(input)}
        // A top-level worker needs host session creation + model selection; without them
        // fall back to subagent activation so the route still works on older hosts.
        const canRootWorker=typeof services.sessionController?.create==='function'&&typeof services.sessionController?.selectModel==='function'&&typeof createSessionDelivery==='function'
        const api=createModelDispatchApi({store:dispatchStore,adapter,readAuth,resolveContext:context,resolveDispatchPrompt:async input=>createCliPromptResolver({python,root:dispatchRoot,workspaceId:input.taskRef?.workspaceId})(input),signal:dispatchAbort.signal,startWorker:canRootWorker?async({workspaceId,sessionId,prompt,selection,requestId,role})=>{
          // Top-level worker: create the root session, pin the explicit model, then prompt it.
          const created=await services.sessionController.create({workspaceId,sessionId})
          const actual=created?.sessionId??sessionId
          if(created?.sessionId&&created.sessionId!==sessionId)throw Object.assign(new Error('CREATE_ID_CHANGED'),{code:'CREATE_ID_CHANGED'})
          await services.sessionController.selectModel({sessionId:actual,...selection})
          const outcome=await createSessionDelivery({lookup:key=>serviceOf(ctx,key)}).deliver({requestId,sessionId:actual,text:withIdentity(prompt,{slot:'role:'+(typeof role==='string'&&role.trim()?role.trim():'member'),vars:{workspaceId,workspacePath:dispatchRoot,roleName:typeof role==='string'&&role.trim()?role.trim():'执行成员'}}),signal:dispatchAbort.signal})
          if(outcome.status!=='accepted')throw Object.assign(new Error(outcome.failureMessage||'DELIVERY_REJECTED'),{code:outcome.failureCode||'DELIVERY_REJECTED'})
          // Identity: bind the worker to a role slot (identity only; never command authority).
          let roleBound=false,roleError=null
          if(typeof role==='string'&&role.trim()){
            try{
              const authority=createRootAuthority({controlRoot:workspaceRoot,registry:ctx.workspaceRegistry,lookup:key=>serviceOf(ctx,key),authorizeWorkspace:(id,action)=>contexts.resolveContext(id,action)})
              const slot=`role:${role.trim()}`
              const snapshot=await authority.inspect(workspaceId)
              const existing=(snapshot.bindings??[]).find(row=>row.slot===slot&&row.scope===workspaceId)
              await authority.bind({operationId:`role-${actual}`,workspaceId,slot,sessionId:actual,expectedRevision:existing?.revision??0})
              roleBound=true
            }catch(error){roleError=error?.code||error?.message||'ROLE_BIND_FAILED'}
          }
          return {sessionId:actual,roleBound,roleError}
        }:null,reportToCommander:async({dispatchId,sessionId,role,commanderSessionId})=>{
          if(!commanderSessionId)return {delivered:false,reason:'NO_COMMANDER'}
          let events=[]
          try{const snapshot=await serviceOf(ctx,'sessionController').inspect(sessionId);events=snapshot?.events??[]}catch{return {delivered:false,reason:'INSPECT_UNAVAILABLE'}}
          const ended=[...events].reverse().find(event=>event?.type==='turn/end')
          if(!ended)return {delivered:false,reason:'STILL_RUNNING'}
          // Read the SAME store the dispatch was written to (per-workspace under multiWorkspaceLedger).
          const store=dispatchStore
          const dispatch=store.get(dispatchId)
          if(!dispatch)return {delivered:false,reason:'DISPATCH_NOT_FOUND'}
          const preview=store.get(dispatch.previewId)
          const text=reportText({...dispatch,childId:dispatch.childId??sessionId},preview,lastAssistantText(events,4000))
          const outcome=await createSessionDelivery({lookup:key=>serviceOf(ctx,key)}).deliver({requestId:`report-${dispatchId}`,sessionId:commanderSessionId,text})
          return outcome.status==='accepted'?{delivered:true,chars:text.length}:{delivered:false,reason:outcome.failureCode||'DELIVERY_REJECTED'}
        },childStatus:async childId=>{
          // `unknown` must be re-checkable against the host: a reserved child id that was
          // never created is a failure, not an open-ended unknown.
          try{if(hostService(ctx,'agents')?.get?.(childId))return 'present'}catch{ /* not live */ }
          try{if(ctx.sessions?.get?.(childId))return 'present'}catch{ /* not registered */ }
          try{const row=await serviceOf(ctx,'sessionPersistence')?.stat?.(childId);return row?'present':'absent'}catch{return 'unknown'}
        }})
        const result=await api.request(body)
        return Response.json(result,{status:result.ok?200:result.status??503,headers})
      }catch(error){return rejected(['OWNER_REQUIRED','SCHEMA_UNSUPPORTED','ROLE_NOT_BOUND','BINDING_STALE','BINDING_NOT_FOUND','MODEL_REQUIRED','SESSION_ARCHIVED','ROOT_REQUIRED','WORKSPACE_FORBIDDEN','STORAGE_UNAVAILABLE','ROOT_SERVICE_UNAVAILABLE'].includes(error.code)?error.code:'DISPATCH_UNAVAILABLE',error.status??503,Number.isSafeInteger(error.currentRevision)?{currentRevision:error.currentRevision}:{})}
    }
  }
  ctx.connection.fetch.register(modelDispatchRoute)

  // Commander queue: a bound commander appends a dispatch request; the plugin drives the
  // SAME owner route, so identity resolution, freezing, authorization and receipts are not
  // duplicated here. The cursor advances only after every line got a recorded result.
  async function processDispatchQueue() {
    const { entries, offset, ends } = readCommands(workspaceRoot)
    if (!entries.length) return
    const call = async body => {
      const response = await modelDispatchRoute.fetch(new Request('http://local/api/agent-team/model-dispatch', { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body) }))
      return { status: response.status, body: await response.json() }
    }
    const defaults = config.modelDispatch ?? {}
    // Record one result, then move the cursor past exactly that line: a slow prepare/confirm
    // or a crash mid-batch never makes a later tick re-dispatch an already-recorded entry.
    const appendResultAt = (index, result) => { appendResult(workspaceRoot, result); advanceCursor(workspaceRoot, ends[index]) }
    for (const [index, entry] of entries.entries()) {
      try {
        if (entry.op !== 'dispatch-worker') { appendResultAt(index, { op: entry.op, ok: false, error: 'UNSUPPORTED_OP' }); continue }
        const resolved = resolveTaskRef(workspaceRoot, { slug: entry.slug, taskId: entry.taskId })
        if (resolved.error) { appendResultAt(index, { op: entry.op, ok: false, error: resolved.error, slug: entry.slug, taskId: entry.taskId }); continue }
        const workspaceId = resolved.taskRef.workspaceId
        const roots = createSessionRootStore({ root: workspaceRoot, readOnly: true })
        let binding
        try { binding = roots.listBindings().find(row => row.slot === 'project-commander' && row.scope === workspaceId) } finally { roots.close() }
        if (!binding) { appendResultAt(index, { op: entry.op, ok: false, error: 'COMMANDER_NOT_BOUND', workspaceId, slug: entry.slug, taskId: entry.taskId }); continue }
        const rootSessionId = binding.sessionId
        const source = await call({ action: 'task-source', workspaceId, rootSessionId, taskRef: resolved.taskRef })
        if (source.status !== 200) { appendResultAt(index, { op: entry.op, ok: false, error: source.body?.error?.code ?? 'TASK_SOURCE_FAILED', slug: entry.slug, taskId: entry.taskId }); continue }
        const allowed = Array.isArray(defaults.allowedRoutes) ? defaults.allowedRoutes : []
        const selection = entry.model && entry.model.provider && entry.model.model ? entry.model : allowed[0]
        if (!selection) { appendResultAt(index, { op: entry.op, ok: false, error: 'ROUTE_NOT_ALLOWED', slug: entry.slug, taskId: entry.taskId }); continue }
        const prepared = await call({ action: 'prepare', workspaceId, rootSessionId, taskRef: resolved.taskRef, role: entry.role ?? '', promptExtra: entry.promptExtra ?? '', expectedTaskVersionToken: source.body.data.taskVersionToken, choice: { mode: 'explicit', selection }, requestId: randomUUID() })
        if (prepared.status !== 200) { appendResultAt(index, { op: entry.op, ok: false, error: prepared.body?.error?.code ?? 'PREPARE_FAILED', slug: entry.slug, taskId: entry.taskId }); continue }
        const preview = prepared.body.data
        const confirmed = await call({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: randomUUID(), confirmed: true })
        appendResultAt(index, { op: entry.op, ok: confirmed.status === 200, dispatchId: confirmed.body?.data?.dispatchId ?? null, childId: confirmed.body?.data?.childId ?? null, role: entry.role ?? null, error: confirmed.status === 200 ? null : (confirmed.body?.error?.code ?? 'CONFIRM_FAILED'), slug: entry.slug, taskId: entry.taskId })
      } catch (error) {
        appendResultAt(index, { op: entry.op, ok: false, error: error?.code ?? 'QUEUE_FAILED', message: error?.message ?? String(error), slug: entry.slug ?? null, taskId: entry.taskId ?? null })
      }
    }
    advanceCursor(workspaceRoot, offset)
  }
  ctx.effect?.(() => pollEvery('dispatch-queue', 10000, processDispatchQueue))
  ctx.connection.fetch.register({
    path:'/api/agent-team',methods:['GET','POST'],requestBody:'buffered',
    async fetch(request) {
      try {
        if (request.method==='GET') {
          const workspaces = await workspacesList()
          const aiDraftCapability=await aiDraft.probe()
          return Response.json({ok:true,version,capabilities:[...capabilities,'task-dispatch-status','task-dispatch-reconcile',...(flags.unifiedDispatch?['task-dispatch']:[]),'batch-create','batch-dispatch-target','batch-get','batch-reconcile','batch-attach-dispatch'],features:{...flags},taskDispatch:{enabled:flags.unifiedDispatch===true,status:true,reconcile:true,reason:flags.unifiedDispatch?null:'DISPATCH_DISABLED'},batch:{actions:batchApi.capabilities.actions,objectLevelAuthorization:true,recoveryByOperationId:true},sessionLink:sessionLink.capabilities(),p0:p0.capabilities,aiDraft:aiDraftCapability,workspaces,defaultWorkspaceId:workspaces.find(w=>w.tracker)?.id ?? workspaces[0]?.id ?? null}, {headers})
        }
        let body
        try { body = await readBody(request) } catch(error) {
          const response=await p0.handle(null)
          response.body.error.code=error.status===413?'BODY_TOO_LARGE':'INVALID_JSON'
          return Response.json(response.body,{status:error.status===413?413:400,headers})
        }
        if(['task-dispatch','task-dispatch-status','task-dispatch-reconcile'].includes(body.action)){
          const {action,...input}=body
          try{return Response.json(await runTaskDispatch(action,{kind:'owner'},input,{signal:request.signal}),{headers})}
          catch(error){return Response.json({ok:false,error:{code:error.code??'STORAGE_UNAVAILABLE',message:error.message,...(error.capability?{capability:error.capability}:{}),...(error.reasons?{reasons:error.reasons}:{})},status:error.status??503,...(error.command?{command:error.command}:{})},{status:error.status??503,headers})}
        }
        // 批次动作走同一服务：既含 batch-* 前缀，也含交付/主体管理这些无前缀动作。
        // 会话侧另经 session-link 工具走同一条 handle，这里保留 owner 控制台入口。
        if(typeof body.action==='string'&&(body.action.startsWith('batch-')||BATCH_CONSOLE_ACTIONS.has(body.action))){
          const batchResult=await batchApi.handle(body,{signal:request.signal})
          return Response.json(batchResult.body,{status:batchResult.status,headers})
        }
        if(isSessionLinkAction(body.action)){
          const result=await sessionLink.request(body,{signal:request.signal})
          return Response.json(result,{status:result.ok?200:result.status,headers})
        }
        if(typeof body.action==='string'&&body.action.startsWith('p0-')){
          if(multi()){
            // P0 routes by canonical root (c2 §1.2B). The per-root p0 store keeps
            // its observed-missing state; the API wrapper is built per request.
            const operation=body.action
            let resolvedStore=null
            const api=createP0Api({
              resolveAuthorizedWorkspace:async id=>{
                const c=await contexts.resolveContext(id,operation)
                resolvedStore=c.stores.p0
                const row=ctx.workspaceRegistry.get(id)
                return {id:c.workspaceId,title:row?.title,path:c.canonicalRoot}
              },
              store:{request:(action,input)=>resolvedStore.request(action,input)},
              readSources:async workspaceId=>{
                const result=await resolvedStore.request('p0-read',{contractVersion:1,workspaceId,workspaceKey:null,missionIdentity:null})
                if(!result.ok)throw Object.assign(new Error('SOURCE_READ_FAILED'),{code:'SOURCE_READ_FAILED',status:503})
                return result.data
              }
            })
            const response=await api.handle(body)
            return Response.json(response.body,{status:response.status,headers})
          }
          const response=await p0.handle(body)
          return Response.json(response.body,{status:response.status,headers})
        }
        // WB-NEXT-005 (c1 §2.1, c6 G2): a request body must never carry a directory
        // write target. The workspace root comes only from the registry via
        // resolveContext. `path` stays legal solely for the read-only artifact action
        // (a project-relative file, validated inside bridge.py).
        if(multi()){
          for(const key of ['root','cwd','workspacePath','workspaceRoot','canonicalRoot']){
            if(key in body)throw fail('请求不得携带目录写入目标字段；工作区由注册表解析。',400,'UNKNOWN_FIELD')
          }
          if('path' in body && body.action!=='artifact')throw fail('请求不得携带目录写入目标字段；工作区由注册表解析。',400,'UNKNOWN_FIELD')
        }
        // WB-NEXT-006 (c3 §1–3): enable / migration lifecycle routes. Available in
        // both flag regimes (they are new actions, not a change to single-root
        // ledger routing); authorization is the context factory's own gate.
        if(typeof body.action==='string'&&body.action.startsWith('workspace-')){
          return Response.json(await lifecycle.request(body),{headers})
        }
        if(body.action==='overview')return Response.json(await overview(),{headers})
        const registered = ctx.workspaceRegistry.get(text(body.workspaceId,'workspaceId',200))
        if (!registered) throw fail('未知工作区',403,'WORKSPACE_FORBIDDEN')
        // P4-02 host wiring: read-only views over the phase-3 stores. Under the
        // default flag they stay tracker-scoped; under multiWorkspaceLedger they
        // resolve the per-root hostReadonly + mapping (c2 §1.2A, c7 #8/#9).
        if (body.action === 'collab-status') {
          // One read that answers "is this workspace collaborating, and does it already have
          // a commander?" for the whole portfolio. bindings live in a single control-root
          // store, so every workspace's slots come from one inspect instead of N reads.
          const authority = createRootAuthority({controlRoot:workspaceRoot,registry:ctx.workspaceRegistry,lookup:key=>serviceOf(ctx,key),authorizeWorkspace:(id,action)=>contexts.resolveContext(id,action)})
          const ids = [...new Set(Array.isArray(body.workspaceIds)
            ? body.workspaceIds.filter(id=>typeof id==='string'&&id)
            : ctx.workspaceRegistry.list().map(row=>row.id))]
          const bindings = await authority.inspect(registered.id).then(result => result.bindings).catch(() => null)
          const slotRow = row => row ? {sessionId:row.sessionId,bindingId:row.bindingId??null,revision:row.revision??null,modelState:row.modelState??null,workspaceId:row.workspaceId??null} : null
          const sessionPresent = async sessionId => {
            if (typeof sessionId !== 'string' || !sessionId) return false
            try { if (ctx.sessions?.get?.(sessionId)) return true } catch { /* not registered live */ }
            try { const stat = await ctx.sessionPersistence?.stat?.(sessionId); return Boolean(stat?.header) } catch { return false }
          }
          // 总指挥的作用域是 `*`：它对所有工作区生效，不能只在它登记时所在的那一行出现。
          const recordedOverall = Array.isArray(bindings) ? bindings.find(row=>row.slot==='overall-commander') : null
          const overallReal = recordedOverall ? await sessionPresent(recordedOverall.sessionId) : false
          const overallBinding = overallReal ? recordedOverall : null
          // unbound：从未设置；session-missing：有绑定记录但会话在本机不存在；
          // ready：绑定与会话都能核实。三种情况在界面上必须能区分。
          const overallState = !recordedOverall ? 'unbound' : (overallReal ? 'ready' : 'session-missing')
          const rows = await Promise.all(ids.map(async id => {
            const registryRow = ctx.workspaceRegistry.get(id)
            let enabled = null, enabledAt = null, authorized = false
            try {
              const {workspace} = await lifecycle.request({action:'workspace-status',workspaceId:id})
              authorized = workspace?.authorized === true
              if (authorized && !workspace.markerError && typeof workspace.initialized === 'boolean') {
                enabled = workspace.initialized
                enabledAt = enabled ? workspace.enabledAt ?? null : null
              }
            } catch { /* unreadable status is unknown */ }
            const commanderKnown = authorized && Array.isArray(bindings)
            return {
              workspaceId:id,
              title:registryRow?.title ?? null,
              path:registryRow?.canonicalRoot ?? registryRow?.path ?? null,
              enabled, enabledAt, commanderKnown,
              projectCommander:commanderKnown ? slotRow(bindings.find(row=>row.slot==='project-commander'&&row.workspaceId===id)) : null,
              overallCommander:commanderKnown ? slotRow(overallBinding) : null,
              // 指挥站在哪一行、以及其它工作区是否也能看见总指挥，要分开表达。
              overallStation:overallBinding?.workspaceId ?? null,
              overallState,
              station:Boolean(overallBinding && overallBinding.workspaceId === id),
            }
          }))
          return Response.json({ok:true,workspaceId:body.workspaceId,rows},{headers})
        }
        if (body.action === 'project-commanders-ensure' || body.action === 'workspaces-ensure') {
          if (!multi()) throw fail('多工作区模式未开启', 400, 'MULTI_REQUIRED')
          const requestedIds = Array.isArray(body.workspaceIds) ? body.workspaceIds.filter(id=>typeof id==='string'&&id) : []
          const targetIds = requestedIds.length ? requestedIds : ctx.workspaceRegistry.list().map(row=>row.id)
          // Provision one project commander per workspace from a single gesture. Each
          // workspace gets its own explicit model pin. Operation ids are derived from the
          // workspace id *and* the requested selection, so repeating the same gesture replays
          // idempotently while choosing a different model is a new operation instead of an
          // IDEMPOTENCY_CONFLICT against the earlier one.
          const COMMANDER_CODE_TEXT = {
            IDEMPOTENCY_CONFLICT: '该工作区已用不同参数创建过项目指挥；同一参数重复点击是幂等回放，换模型请重新选择后再提交。',
            MODEL_REQUIRED: '该指挥会话的模型尚未就绪，请先在「角色绑定」里确认模型。',
            ROLE_NOT_BOUND: '该工作区还没有项目指挥绑定。',
            ENSURE_FAILED: '项目指挥会话未创建成功。',
            SESSION_NOT_FOUND: '会话刚创建时宿主还没把它写到磁盘，校验读不到；稍等几秒重试一次。若持续出现，请重启 DSH 后再试。',
            MODEL_SELECTION_UNKNOWN: '会话日志里还没看到这次模型选择，稍后重试即可。',
            CREATE_ID_CHANGED: '宿主给回了另一个会话 ID（目标会话已存在或被占用），已停止以免覆盖它。',
          }
          const ensureProjectCommanders = async ({ selection, workspaceIds, replace = false, title = '项目指挥', deliverIdentity = false }) => {
            if (!selection || typeof selection.provider !== 'string' || typeof selection.model !== 'string') throw fail('INVALID_FIELD', 400, 'INVALID_FIELD')
            // Salted per attempt generation: an operation id whose create+verify already
            // ended `unknown` must not be replayed forever, otherwise one transient
            // SESSION_NOT_FOUND would poison the same parameter set permanently.
            const digest = createHash('sha256').update([selection.provider, selection.model, selection.reasoningEffort ?? '', title, 'v2'].join('|')).digest('hex').slice(0, 10)
            const authority = createRootAuthority({controlRoot:workspaceRoot,registry:ctx.workspaceRegistry,lookup:key=>serviceOf(ctx,key),authorizeWorkspace:(id,action)=>contexts.resolveContext(id,action)})
            const ids = Array.isArray(workspaceIds) ? workspaceIds.filter(id=>typeof id==='string'&&id) : targetIds
            // A newly bound commander starts as a blank session: binding grants authority but
            // tells the session nothing about it. When asked, the same gesture delivers the
            // project-commander descriptor as the session's first message, so the identity a
            // human sees in the workbench is also the identity the session was told about.
            const deliverIdentityText = async (id, sessionId) => {
              if (deliverIdentity !== true || !sessionId) return null
              try {
                const record = ctx.workspaceRegistry.get(id) ?? {}
                const text = identityText('project-commander', {
                  workspaceId: id,
                  workspaceTitle: record.title ?? record.name ?? id,
                  workspacePath: record.path ?? id,
                })
                const outcome = await createSessionDelivery({lookup:key=>serviceOf(ctx,key)}).deliver({requestId:'pc-identity-'+id+'-'+digest, sessionId, text})
                return {status:outcome.status, ...(outcome.failureCode ? {code:outcome.failureCode} : {})}
              } catch (error) {
                return {status:'failed', code:String(error?.code ?? error?.message ?? error)}
              }
            }
            const rows = []
            for (const id of ids) {
              const row = {workspaceId:id}
              try {
                const snapshot = await authority.inspect(id)
                const existing = (snapshot.bindings??[]).find(binding=>binding.slot==='project-commander'&&binding.workspaceId===id)??null
                if (existing && replace !== true) {
                  rows.push({...row,status:'kept',sessionId:existing.sessionId,bindingId:existing.bindingId,revision:existing.revision,modelState:existing.modelState??null,identity:await deliverIdentityText(id,existing.sessionId)})
                  continue
                }
                const revision = Number.isSafeInteger(snapshot.slotRevisions?.['project-commander:'+id]) ? snapshot.slotRevisions['project-commander:'+id] : 0
                let sessionId = existing?.sessionId ?? null, modelState = existing?.modelState ?? null
                if (!sessionId) {
                  const ensured = await authority.ensure({operationId:'pc-ensure-'+id+'-'+digest,workspaceId:id,mode:'new',modelPolicy:'explicit',selection,title})
                  if (!ensured?.sessionId || !['created','dispatching'].includes(ensured.operation?.state)) throw Object.assign(new Error(ensured?.operation?.error?.message||'项目指挥官会话未创建'),{code:ensured?.operation?.error?.code||'ENSURE_FAILED'})
                  sessionId = ensured.sessionId
                  modelState = ensured.operation?.modelState ?? null
                }
                const bound = await authority.bind({operationId:'pc-bind-'+id+'-'+digest,workspaceId:id,slot:'project-commander',sessionId,expectedRevision:revision})
                rows.push({...row,status:'bound',sessionId,bindingId:bound?.binding?.bindingId??null,revision:bound?.binding?.revision??null,modelState,identity:await deliverIdentityText(id,sessionId)})
              } catch (error) {
                const code=error?.code??null
                rows.push({...row,status:'failed',code,message:COMMANDER_CODE_TEXT[code]??error?.message??String(error)})
              }
            }
            return rows
          }
          if (body.action === 'project-commanders-ensure') {
            const rows = await ensureProjectCommanders({selection:body.selection,workspaceIds:body.workspaceIds,replace:body.replace===true,title:body.title??'项目指挥',deliverIdentity:body.deliverIdentity===true})
            return Response.json({ok:true,workspaceId:body.workspaceId,rows},{headers})
          }
          // Batch enable: preview → enable per workspace, independent rows, no cross-row
          // rollback. A workspace that is already enabled is `kept`, and a preview that
          // reports a path violation is `blocked` — enabling it would write to a forbidden
          // root, so it is never attempted.
          const rows = []
          for (const id of targetIds) {
            const row = {workspaceId:id}
            try {
              const status = await lifecycle.request({action:'workspace-status',workspaceId:id})
              if (status.workspace?.initialized === true) {
                rows.push({...row,status:'enabled',kept:true,initialized:true,enabledAt:status.workspace.enabledAt??null,requestId:status.workspace.requestId??null})
                continue
              }
              const preview = await lifecycle.request({action:'workspace-migration-preview',workspaceId:id,migrationId:'batch-'+id})
              const blockers = (preview.conflicts??[]).filter(conflict=>['PATH_FORBIDDEN','PATH_UNAVAILABLE'].includes(conflict.kind))
              if (blockers.length) {
                rows.push({...row,status:'blocked',code:blockers[0].kind,message:blockers.map(conflict=>conflict.message).filter(Boolean).join('；')||'预检存在阻断冲突',conflicts:blockers})
                continue
              }
              const registration = preview.identityRegistration ?? null
              const identityDecision = registration?.fingerprint
                ? {fingerprint:registration.fingerprint,newProjectSlugs:(registration.candidates??[]).map(candidate=>candidate.legacySlug).filter(slug=>typeof slug==='string'&&slug)}
                : null
              const enabled = await lifecycle.request({action:'workspace-enable',workspaceId:id,requestId:'batch-enable-'+id,confirmed:true,...(identityDecision?{identityDecision}:{})})
              rows.push({...row,status:'enabled',kept:false,initialized:enabled.workspace?.initialized===true,enabledAt:enabled.workspace?.enabledAt??null,requestId:enabled.workspace?.requestId??null,import:enabled.import??null,notice:enabled.notice??null})
            } catch (error) {
              rows.push({...row,status:'failed',code:error?.code??null,message:error?.message??String(error)})
            }
          }
          let commanders = null
          if (body.withCommanders === true) {
            const ready = rows.filter(row=>row.status==='enabled').map(row=>row.workspaceId)
            commanders = ready.length ? await ensureProjectCommanders({selection:body.selection,workspaceIds:ready,replace:body.replace===true,title:body.title??'项目指挥',deliverIdentity:body.deliverIdentity===true}) : []
          }
          return Response.json({ok:true,workspaceId:body.workspaceId,rows,commanders},{headers})
        }
        if (body.action === 'relation-read' || body.action === 'loop-read') {
          try {
            let workspace,stores
            if(multi()){
              const context=await contexts.resolveContext(body.workspaceId,body.action)
              workspace={id:context.workspaceId,title:registered.title,path:context.canonicalRoot}
              stores=hostStoresFor(context)
            }else{
              workspace=await resolveWorkspace(ctx.workspaceRegistry, registered.id, workspaceRoot)
              stores=openHostStores()
            }
            const result = body.action === 'relation-read'
              ? await relationRead(body, workspace, stores)
              : await loopRead(body, workspace, stores)
            return result
          } catch (error) {
            return storeFaultResponse(error)
          }
        }
        // Organization surface: org.json is per-root organization information under
        // multiWorkspaceLedger (c7 #6); session authorization stays roots-based (011).
        if (['org','org-bind','org-unbind','org-profile','org-dispatch','org-reconcile','org-abandon'].includes(body.action)) {
          const model=multi()?orgFor(await contexts.resolveContext(body.workspaceId,body.action)):org
          return Response.json(await model.request(body),{headers})
        }
        if(body.action==='management-dispatch'){
          const ws=await routeStores(body,'management-dispatch')
          return Response.json(await dispatch(body,registered,ws),{headers})
        }
         if(body.action==='context'){
           const ws=await routeStores(body,'context',{legacy:'none'})
           return Response.json({ok:true,context:await ws.stores.manager.context(ws.workspace.id)},{headers})
         }
         if(['context-save','context-decision'].includes(body.action)){
           const ws=await routeStores(body,body.action)
           const context=body.action==='context-save'?await ws.stores.manager.saveContext(ws.workspace.id,body.context):await ws.stores.manager.addDecision(ws.workspace.id,body.text)
           return Response.json({ok:true,context},{headers})
         }
         if(body.action==='attention'){
           const ws=await routeStores(body,'attention',{legacy:'none'})
           return Response.json(await ws.stores.attention.mutate(ws.workspace.id,body),{headers})
         }
        if (body.action === 'task-acceptance') {
          // The acceptance record belongs to the resolved workspace ledger. Under
          // the default flag `resolveWorkspace` refuses any non-tracker root; under
          // multiWorkspaceLedger the context factory routes by canonical root.
          const ws = await routeStores(body,'task-acceptance')
          const workspace = ws.workspace
          const snapshot = await runBridge(python,bridge,workspace.path,{action:'snapshot'})
          const project = snapshot.projects?.find(row=>row.slug===body.slug)
          const task = project?.tasks?.find(row=>row.id===body.taskId)
          if(!task)throw fail('任务不存在或账本不可读',404,'TASK_NOT_FOUND')
          // The acceptance state must be READABLE at write time. The client
          // refuses to submit when the record could not be projected, but the
          // client is not a boundary: the store may have failed when the
          // snapshot was produced and recovered by the time this request
          // arrives. The write must join the SAME three sources the
          // projection joins — the task ledger, the acceptance records and
          // the evidence index — and refuse if any of them is unreadable.
          let acceptanceRecords=null
          let evidence=null
          try{
            acceptanceRecords=await ws.stores.manager.taskAcceptances(workspace.id,body.slug)
            evidence=await readEvidenceIndex({workspacePath:workspace.path,slug:body.slug})
          }catch(error){
            throw fail('该任务的验收记录无法读取，请刷新后重试',409,'ACCEPTANCE_RECORD_UNREADABLE')
          }
          if(!Array.isArray(acceptanceRecords))throw fail('该任务的验收记录无法读取，请刷新后重试',409,'ACCEPTANCE_RECORD_UNREADABLE')
          if(!evidence||!Array.isArray(evidence.tasks))throw fail('该任务的验收记录无法读取，请刷新后重试',409,'ACCEPTANCE_RECORD_UNREADABLE')
          const taskEvidence=evidence.tasks.find(row=>row.id===task.id)
          if(taskEvidence?.artifacts?.some(row=>row.status!=='ok'))throw fail('交付原文未完整核实，暂不能验收',409,'ARTIFACT_UNVERIFIED')
          if(body.submissionKey!==taskSubmissionKey(task,taskEvidence))throw fail('任务提交或交付原文已变化，请刷新后重新验收',409,'SUBMISSION_STALE')
          const receipt=await ws.stores.manager.recordTaskAcceptance({...body,workspaceId:workspace.id})
          return Response.json({ok:true,receipt},{headers})
        }
        const selected = {id:registered.id,title:registered.title,path:registered.path}
        if (body.action === 'observe') {
          const context=multi()?await contexts.resolveContext(body.workspaceId,'observe'):null
          const target=context?{id:context.workspaceId,title:registered.title,path:context.canonicalRoot}:selected
          return Response.json(await observeWorkspace(ctx,target),{headers})
        }
        if(!multi()){
          const isTracker = await sameRealPath(registered.path, workspaceRoot)
          if (body.action === 'snapshot' && !isTracker) return Response.json({ok:true,projects:[],errors:[],tracker:false},{headers})
          if (body.action === 'evidence') {
            // Read-only artifact evidence: only the tracker workspace may expose it, and
            // the slug must resolve inside <workspace>/projects. Never writes or rebuilds.
            if (!isTracker) throw fail('产物证据索引仅支持团队工作区', 403)
            const evidenceWorkspace = await resolveWorkspace(ctx.workspaceRegistry, body.workspaceId, workspaceRoot)
            try {
              const result = await readEvidenceIndex({ workspacePath: evidenceWorkspace.path, slug: text(body.slug, 'slug', 200) })
              return Response.json({ ...result, workspaceId: evidenceWorkspace.id }, { headers })
            } catch (error) {
              if (typeof error?.status === 'number') throw fail(error.message, error.status)
              throw error
            }
          }
        }
        if (body.action === 'agents') {
          const context=multi()?await contexts.resolveContext(body.workspaceId,'agents'):null
          const target=context?{id:context.workspaceId,title:registered.title,path:context.canonicalRoot}:selected
          return Response.json(await getAgents(text(body.rootSessionId,'rootSessionId',200),target),{headers})
        }
        // Control plane (delivery / interruption / outcome view) and the ledger
        // bridge actions resolve through routeStores: legacy single-root under the
        // default flag, per-canonical-root under multiWorkspaceLedger.
        let ws
        try{
          ws=await routeStores(body,body.action,{legacy:['agent-message','agent-interrupt','command-outcome'].includes(body.action)?'any':'tracker'})
        }catch(error){
          // c3 §1.3 / c7 #12: an uninitialized root's snapshot is an explicit empty
          // read (initialized:false), never a created file. TRACKER_ABSENT is the
          // only capability failure that degrades to that empty snapshot.
          if(multi()&&body.action==='snapshot'&&error.code==='CAPABILITY_UNAVAILABLE'&&error.reasons?.ledgerRead==='TRACKER_ABSENT')
            return Response.json({ok:true,projects:[],errors:[],tracker:false,initialized:false},{headers})
          throw error
        }
        const workspace=ws.workspace
        if (body.action === 'evidence') {
          try {
            const result = await readEvidenceIndex({ workspacePath: workspace.path, slug: text(body.slug, 'slug', 200) })
            return Response.json({ ...result, workspaceId: workspace.id }, { headers })
          } catch (error) {
            if (typeof error?.status === 'number') throw fail(error.message, error.status, error.code)
            throw error
          }
        }
        if (body.action === 'command-outcome') return Response.json(await commandOutcome(body,workspace,ws.stores),{headers})
        if (body.action === 'agent-message' || body.action === 'agent-interrupt') return Response.json(await control(body,workspace),{headers})
        if (!['snapshot','command','artifact'].includes(body.action)) throw fail('不支持的操作')
        if (calls>=4) throw fail('工作区请求较多，请稍后再试',429)
        calls++
        try {
          const result = await runBridge(python,bridge,workspace.path,{action:body.action,argv:body.argv,slug:body.slug,path:body.path})
          if(body.action==='snapshot' && result.projects){
            for(const project of result.projects){
              try {
                const records=await ws.stores.manager.taskAcceptances(workspace.id,project.slug)
                const evidence=await readEvidenceIndex({workspacePath:workspace.path,slug:project.slug})
                project.tasks=project.tasks.map(task=>({...task,userAcceptance:taskAcceptanceView(task,records,evidence.tasks.find(row=>row.id===task.id))}))
              }catch(error){
                // The projection failed. The tasks must NOT be left without a
                // userAcceptance field: the client reads "approved but no
                // acceptance record" as "pending your decision", so a missing
                // field would make an UNKNOWN state look like an approved one.
                // Write the field explicitly as null so the client can tell
                // "not projected" apart from "not accepted yet".
                project.acceptanceError=error.message
                project.tasks=(project.tasks||[]).map(task=>({...task,userAcceptance:null}))
              }
            }
          }
          if(body.action==='snapshot'&&multi())result.initialized=ws.context?.initialized===true
          return Response.json(result,{headers})
        } finally {calls--}
      } catch(error) {
        ctx.logger?.warn?.('team request failed: %s',error.message)
        // c6 G8: preserve the real code+status; never flatten a refusal to 200.
        // The legacy `error` message string is kept so existing assertions stay
        // valid; the stable machine code rides beside it (c6 §1.2, GUARD-01).
        const payload={ok:false,error:error.message || '团队工具不可用'}
        if(typeof error.code==='string'&&error.code)payload.code=error.code
        if(Number.isSafeInteger(error.currentRevision))payload.currentRevision=error.currentRevision
        if(error.operationId)payload.operationId=error.operationId
        if(error.rootResult)payload.rootResult=error.rootResult
        if(error.reasons)payload.reasons=error.reasons
        return Response.json(payload,{status:error.status || 500,headers})
      }
    }
  })
}
