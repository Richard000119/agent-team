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
import { withIdentity } from './identity-prompts.js'
import Schema from '@deepseek-ai/schemastery'
import { fileURLToPath } from 'node:url'
import { join, resolve as resolvePath, relative as relativePath, dirname, sep } from 'node:path'
import { homedir } from 'node:os'
import { realpath } from 'node:fs/promises'
import { mkdirSync, readFileSync, copyFileSync, writeFileSync, statSync, realpathSync } from 'node:fs'
import { fail, text, readBody, sameRealPath, resolveWorkspace, resolveAnyWorkspace, sessionView, lastAssistantText } from './core.js'
import { createBridgeRunner } from './bridge-runner.js'
import { buildProjectBoard, buildProgressCommandArgv, formatBoardDigest } from './project-board.js'
import { createResultRelayCoordinator } from './relay-coordinator.js'
import { reportText } from './report-text.js'
import { describePythonResolution } from './python-resolver.js'
import { withSessionInspect } from './session-inspect-compat.js'
import { createBackgroundSweeps } from './background-sweeps.js'
import { createCollabHandlers } from './collab-handlers.js'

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
const ledgerSyncSchema = Schema.boolean ? { ledgerSync: Schema.object({ enabled: Schema.boolean().default(false), wake: Schema.boolean().default(false) }).default({ enabled: false, wake: false }) } : {}
export const Config = Schema.object({workspaceRoot:Schema.string(),python:Schema.string(),...featuresSchema,...modelDispatchSchema,...principalProbeSchema,...ledgerSyncSchema})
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
  const bridgeRunner = createBridgeRunner({ python, bridge, maxConcurrent: 4 })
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
    projectBoard:(...args)=>handleProjectBoard(...args),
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
  // Automatic upstream result relay: when a session-dispatched command settles
  // (`turn/end`), deliver a concise structured summary back to the caller session
  // (e.g., role session -> project commander, project commander -> overall commander).
  // Uses session-delivery directly (never task_dispatch) and records idempotent
  // callback status per (workspaceId, requestId) so it can never loop or double-send.
  // Automatic upstream result relay with busy-commander coalescing & live board snapshot:
  // when a worker settles while its caller (e.g. commander) is busy running its own turn,
  // defer and coalesce receipts instead of stuffing stale t0 snapshots into next-turn;
  // flush once on caller turn/end with the FRESH board snapshot, or inline on mid-turn dispatch.
  let outcomeSubscriptionAvailable = false
  async function extractSessionReply(sessionId) {
    try {
      const live = ctx.sessions?.get?.(sessionId)
      if (live) {
        const textValue = lastAssistantText(live.snapshotEvents?.() ?? [], 1800)
        if (textValue) return textValue
      }
    } catch { /* fall through to inspect */ }
    try {
      const inspected = await serviceOf(ctx, 'sessionController')?.inspect?.(sessionId)
      const textValue = lastAssistantText(inspected?.events ?? [], 1800)
      if (textValue) return textValue
    } catch { /* best effort */ }
    return ''
  }
  const relayCoordinator = createResultRelayCoordinator({
    canDeferOnBusy: () => outcomeSubscriptionAvailable === true,
    isCallerBusy: sessionId => {
      try { return ctx.sessions?.status?.(sessionId) === 'running' } catch { return false }
    },
    extractReply: extractSessionReply,
    readBoardSummary: async workspaceId => {
      try {
        const board = await handleProjectBoard('project-board', { kind: 'owner' }, { workspaceId })
        return formatBoardDigest(board)
      } catch { return null }
    },
    deliver: payload => createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver(payload),
    logger: ctx.logger,
  })
  const relayCommandResult = payload => relayCoordinator.onSettled(payload)
  const outcomes=createCommandOutcomes({root:workspaceRoot,onSettled:relayCommandResult})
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
  // Session dispatch routes by the selected workspace even when legacy ledger
  // views remain single-root. Its per-root outcome stores need subscriptions in
  // both regimes; pure subscription does not initialize a target workspace.
  {
    try{
      if(typeof ctx.on==='function'){
        ctx.on('session/event',(session,event)=>{
          for(const listener of outcomeListeners.get('session/event'))listener(session,event)
          if(event?.type==='turn/end' && typeof session?.id==='string') void relayCoordinator.onCallerIdle(session.id)
        })
        ctx.on('agent/inbox/claimed',payload=>{for(const listener of outcomeListeners.get('agent/inbox/claimed'))listener(payload)})
        outcomeSubscriptionAvailable=true
      }
    }catch(error){ctx.logger?.warn?.('shared outcome subscription unavailable: %s',error.message)}
  }
  const subscribeOutcomes=table=>{
    table.setOnSettled?.(relayCommandResult)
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
    checkFreshness:async({auth,context,input,taskIdentity})=>{
      const readLiveBoard=async()=>{
        try{
          const snap=await bridgeRunner.run(context.canonicalRoot,{action:'snapshot'})
          const board=buildProjectBoard({
            workspaceId:context.workspaceId,
            workspaceTitle:ctx.workspaceRegistry.get(context.workspaceId)?.title||context.workspaceId,
            snapshot:{...snap,tracker:true},
          })
          return {snap,board,digest:formatBoardDigest(board)}
        }catch{return null}
      }
      if(auth?.kind==='session'&&auth.sessionId&&relayCoordinator.peekPending(auth.sessionId).length>0){
        const pendingRelays=relayCoordinator.consumePendingInline(auth.sessionId)
        const live=await readLiveBoard()
        throw Object.assign(
          fail(`当前会话有 ${pendingRelays.length} 条新到达的下游回执尚未消化（已内联返回回执摘要与最新任务板快照），本次派发已拦截以避免按过时快照浪费 token；请核对后重新决定是否派发。`,409,'UNREAD_RELAYS_PENDING'),
          {details:{pendingRelays,boardRevision:live?.board?.boardRevision??null,boardDigest:live?.digest??null}},
        )
      }
      if(!input.expectedBoardRevision&&!(auth?.kind==='session'&&input.taskRef?.taskId))return
      const live=await readLiveBoard()
      if(!live)return
      if(auth?.kind==='session'&&input.taskRef?.taskId){
        const slug=taskIdentity?.legacySlug||input.taskRef.legacySlug||''
        const projects=Array.isArray(live.snap?.projects)?live.snap.projects:[]
        const matchedProj=slug?projects.find(p=>p.slug===slug):projects.find(p=>Array.isArray(p.tasks)&&p.tasks.some(t=>t.id===input.taskRef.taskId))
        const matchedTask=matchedProj?.tasks?.find(t=>t.id===input.taskRef.taskId)
        if(matchedTask&&(matchedTask.status==='completed'||matchedTask.status==='cancelled')){
          const code=matchedTask.status==='completed'?'TASK_ALREADY_COMPLETED':'TASK_CANCELLED'
          throw Object.assign(
            fail(`任务 ${matchedTask.id} 当前状态已为 ${matchedTask.status}，已拦截按过时快照的重复派发。`,409,code),
            {details:{boardRevision:live.board.boardRevision,task:{id:matchedTask.id,status:matchedTask.status,stage:matchedTask.stage||'',summary:matchedTask.summary||'',artifacts:matchedTask.artifacts||[],review:matchedTask.review||null},boardDigest:live.digest}},
          )
        }
      }
      if(input.expectedBoardRevision&&live.board.boardRevision!==input.expectedBoardRevision){
        throw Object.assign(
          fail(`任务板快照已过期（期望 ${input.expectedBoardRevision}，当前最新 ${live.board.boardRevision}），本次派发已拦截；请核对最新任务板状态后再决定是否派发。`,409,'BOARD_SNAPSHOT_STALE'),
          {details:{expectedBoardRevision:input.expectedBoardRevision,currentBoardRevision:live.board.boardRevision,boardDigest:live.digest}},
        )
      }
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
        const result=await bridgeRunner.run(context.canonicalRoot,{action:'batch-resolve-task',workspaceId,mode,selection,creationId})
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
      const result=await bridgeRunner.run(context.canonicalRoot,{action:'batch-task-submit',taskRef,entry})
      return result?.record??null
    },
    recordReview:async({workspaceId,taskRef,entry,signal})=>{
      const context=await contexts.resolveContext(workspaceId,'batch-task-review')
      signal?.throwIfAborted()
      const result=await bridgeRunner.run(context.canonicalRoot,{action:'batch-task-review',taskRef,entry})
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
  async function handleProjectBoard(action, auth, input = {}, call = {}) {
    const isSession = auth?.kind === 'session'
    const caller = isSession && auth.sessionId ? await batchService.resolveCaller(auth.sessionId) : null
    const callerWorkspaceId = caller?.workspaceId || auth?.workspaceId || null
    const allowCrossWorkspace = !isSession || caller?.slot === 'overall-commander'
    let targetWorkspaceId
    if (input.workspaceId !== undefined && input.workspaceId !== null && String(input.workspaceId).trim() !== '') {
      targetWorkspaceId = text(input.workspaceId, 'workspaceId', 200)
      if (!allowCrossWorkspace && (!callerWorkspaceId || callerWorkspaceId !== targetWorkspaceId)) {
        throw fail('当前角色会话只能访问所属工作区的项目任务板', 403, 'WORKSPACE_FORBIDDEN')
      }
    } else if (callerWorkspaceId) {
      targetWorkspaceId = callerWorkspaceId
    } else {
      throw fail('缺少 workspaceId', 400, 'INVALID_FIELD')
    }
    if (action === 'task-progress') {
      const ws = await routeStores({ workspaceId: targetWorkspaceId }, 'task-progress')
      const actor = isSession
        ? (caller?.slot || `session:${auth.sessionId || 'unknown'}`)
        : (typeof input.by === 'string' && input.by.trim() ? input.by.trim() : 'owner')
      const argv = buildProgressCommandArgv(input, actor)
      const result = await bridgeRunner.run(ws.workspace.path, { action: 'command', argv })
      if (!result?.ok) {
        throw fail(result?.error || '更新任务进展失败', 400, 'PROGRESS_UPDATE_FAILED')
      }
      return {
        workspaceId: ws.workspace.id,
        slug: String(input.slug).trim(),
        taskId: String(input.taskId).trim(),
        updatedBy: actor,
        output: result.output || '',
      }
    }
    if (action !== 'project-board') throw fail('不支持的看板操作', 400, 'INVALID_ACTION')
    let ws = null
    let snap = { projects: [], errors: [], tracker: false }
    try {
      ws = await routeStores({ workspaceId: targetWorkspaceId }, 'project-board')
      if (!multi()) {
        const isTracker = await sameRealPath(ws.workspace.path, workspaceRoot)
        if (isTracker) {
          snap = await bridgeRunner.run(ws.workspace.path, { action: 'snapshot' })
          snap.tracker = true
        }
      } else {
        snap = await bridgeRunner.run(ws.workspace.path, { action: 'snapshot' })
        snap.tracker = true
      }
    } catch (error) {
      if (multi() && error?.code === 'CAPABILITY_UNAVAILABLE' && error?.reasons?.ledgerRead === 'TRACKER_ABSENT') {
        const registeredRow = ctx.workspaceRegistry.get(targetWorkspaceId)
        ws = { workspace: { id: targetWorkspaceId, title: registeredRow?.title || targetWorkspaceId, path: registeredRow?.path || '' } }
        snap = { projects: [], errors: [], tracker: false }
      } else {
        throw error
      }
    }
    const workspace = ws.workspace
    let observation = null
    try { observation = await observeWorkspace(ctx, workspace) } catch { observation = null }
    let bindings = []
    try {
      const rootStore = createSessionRootStore({ root: workspaceRoot, readOnly: true })
      try { bindings = rootStore.listBindings(workspace.id) } finally { rootStore.close() }
    } catch { bindings = [] }
    const batches = []
    try {
      const batchCaller = isSession ? (caller ?? { kind: 'session', sessionId: auth.sessionId ?? null }) : { kind: 'owner' }
      const listed = await batchApi.handle({ action: 'batch-list', workspaceId: workspace.id }, { ...call, caller: batchCaller })
      const rows = listed.ok && Array.isArray(listed.body?.batches) ? listed.body.batches : []
      const sorted = [...rows].sort((a, b) => Number(a?.state === 'closed') - Number(b?.state === 'closed')).slice(0, 5)
      for (const row of sorted) {
        const detail = await batchApi.handle({ action: 'batch-board', batchId: row.batchId }, { ...call, caller: batchCaller })
        if (!detail.ok) continue
        const wsTargets = (detail.body?.targets ?? []).filter(t => t.workspaceId === workspace.id).map(t => ({
          targetId: t.targetId,
          taskId: t.taskId || t.association?.taskRef?.taskId || null,
          dispatchStatus: t.dispatch?.status || 'pending',
          deliveryState: t.delivery?.state || 'pending',
          unreportedReason: t.unreportedReason || null,
          nextRole: t.guide?.role || null,
          nextStep: t.guide?.nextStep || null,
        }))
        if (wsTargets.length) {
          batches.push({
            batchId: row.batchId,
            title: row.title,
            state: row.state,
            revision: row.revision,
            targets: wsTargets,
          })
        }
      }
    } catch { /* batch projection is supplementary */ }
    return buildProjectBoard({
      workspaceId: workspace.id,
      workspaceTitle: workspace.title,
      snapshot: snap,
      bindings,
      observation,
      batches,
      pendingRelays: isSession && auth.sessionId ? relayCoordinator.peekPending(auth.sessionId) : [],
      slug: input.slug ?? null,
      taskId: input.taskId ?? null,
      includeHistory: input.includeHistory === true,
    })
  }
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
    const list=ctx.workspaceRegistry.list()
    if(multi()){
      return Promise.all(list.map(async w=>{
        try{
          const context=await contexts.resolveContext(w.id,'workspace-status')
          return {
            id:w.id,
            title:w.title,
            path:w.path,
            tracker:Boolean(context.initialized && context.capabilities.ledgerRead),
            initialized:context.initialized===true,
            writable:context.writable===true,
            ...(context.identity?{identity:context.identity}:{}),
          }
        }catch{
          return {id:w.id,title:w.title,path:w.path,tracker:false,initialized:false,writable:false}
        }
      }))
    }
    const root=await realpath(workspaceRoot)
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
      const result=await managementOverview({workspaces,observe:w=>observeWorkspace(ctx,w),readLedger:w=>bridgeRunner.run(w.path,{action:'snapshot'}),items,version})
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
  function dispatchStoreFor() {
    modelStore ??= createDispatchStore({ root: workspaceRoot })
    return modelStore
  }
  const collabHandlers = createCollabHandlers({ ctx, workspaceRoot, multi, contexts, lifecycle, serviceOf })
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

  const backgroundSweeps = createBackgroundSweeps({
    ctx,
    config,
    workspaceRoot,
    multi,
    contexts,
    serviceOf,
    dispatchStoreFor,
    bridgeRunner,
    onRetryCallback: relayCommandResult,
    callModelDispatch: async body => {
      const response = await modelDispatchRoute.fetch(new Request('http://local/api/agent-team/model-dispatch', {
        method: 'POST',
        headers: { 'Content-Type': 'application/json' },
        body: JSON.stringify(body),
      }))
      return { status: response.status, body: await response.json() }
    },
  })
  ctx.effect?.(() => backgroundSweeps.start())
  ctx.connection.fetch.register({
    path:'/api/agent-team',methods:['GET','POST'],requestBody:'buffered',
    async fetch(request) {
      try {
        if (request.method==='GET') {
          const workspaces = await workspacesList()
          const aiDraftCapability=await aiDraft.probe()
          return Response.json({ok:true,version,capabilities:[...capabilities,'auto-decision','task-dispatch-status','task-dispatch-reconcile',...(flags.unifiedDispatch?['task-dispatch']:[]),'batch-create','batch-dispatch-target','batch-get','batch-reconcile','batch-attach-dispatch'],features:{...flags},taskDispatch:{enabled:flags.unifiedDispatch===true,status:true,reconcile:true,reason:flags.unifiedDispatch?null:'DISPATCH_DISABLED'},batch:{actions:batchApi.capabilities.actions,objectLevelAuthorization:true,recoveryByOperationId:true},ledgerSync:backgroundSweeps.ledgerSyncWake.capabilities(),sessionLink:sessionLink.capabilities(),p0:p0.capabilities,aiDraft:aiDraftCapability,workspaces,defaultWorkspaceId:workspaces.find(w=>w.tracker)?.id ?? workspaces[0]?.id ?? null}, {headers})
        }
        let body
        try { body = await readBody(request) } catch(error) {
          const response=await p0.handle(null)
          response.body.error.code=error.status===413?'BODY_TOO_LARGE':'INVALID_JSON'
          return Response.json(response.body,{status:error.status===413?413:400,headers})
        }
        if (body.action === 'ledger-wake-recover') {
          const rejectWake = (code, status) => Response.json({ ok: false, error: { code } }, { status, headers })
          const statusByCode = {
            WORKSPACE_FORBIDDEN: 403,
            PATH_FORBIDDEN: 403,
            WAKE_DISABLED: 503,
            SYNC_STATE_NOT_FOUND: 404,
            SYNC_STATE_INVALID: 409,
            WAKE_RECOVERY_FORBIDDEN: 409,
            BINDING_STALE: 409,
          }
          try {
            const { workspaceId, requestId, expectedTarget } = body
            if (typeof workspaceId !== 'string' || !workspaceId.trim()
              || typeof requestId !== 'string' || !requestId.trim()
              || !expectedTarget || typeof expectedTarget !== 'object'
              || typeof expectedTarget.sessionId !== 'string' || !expectedTarget.sessionId.trim()
              || !Number.isInteger(expectedTarget.revision) || expectedTarget.revision < 0) {
              return rejectWake('INVALID_FIELD', 400)
            }
            const data = await backgroundSweeps.ledgerSyncWake.recover({
              workspaceId: workspaceId.trim(),
              requestId: requestId.trim(),
              expectedTarget: { sessionId: expectedTarget.sessionId.trim(), revision: expectedTarget.revision },
            })
            return Response.json({ ok: true, data }, { headers })
          } catch (error) {
            const knownCode = Object.hasOwn(statusByCode, error?.message) ? error.message : null
            const code = knownCode ?? (error?.code === 'ENOENT' ? 'SYNC_STATE_NOT_FOUND' : 'WAKE_RECOVERY_FAILED')
            return rejectWake(code, statusByCode[code] ?? 409)
          }
        }
        if(['task-dispatch','task-dispatch-status','task-dispatch-reconcile'].includes(body.action)){
          const {action,...input}=body
          try{return Response.json(await runTaskDispatch(action,{kind:'owner'},input,{signal:request.signal}),{headers})}
          catch(error){return Response.json({ok:false,error:{code:error.code??'STORAGE_UNAVAILABLE',message:error.message,...(error.capability?{capability:error.capability}:{}),...(error.reasons?{reasons:error.reasons}:{}),...(error.details?{details:error.details}:{})},status:error.status??503,...(error.command?{command:error.command}:{})},{status:error.status??503,headers})}
        }
        if(['project-board','task-progress'].includes(body.action)){
          const {action,...input}=body
          try{return Response.json({ok:true,...await handleProjectBoard(action,{kind:'owner'},input,{signal:request.signal})},{headers})}
          catch(error){return Response.json({ok:false,error:{code:error.code??'STORAGE_UNAVAILABLE',message:error.message}},{status:error.status??503,headers})}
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
          return Response.json(await collabHandlers.collabStatus(body, registered), { headers })
        }
        if (body.action === 'auto-decision-status') {
          return Response.json(await backgroundSweeps.autoDecision.status(registered.id), { headers })
        }
        if (body.action === 'auto-decision-config') {
          return Response.json(await backgroundSweeps.autoDecision.configure(registered.id, body.policy ?? body), { headers })
        }
        if (body.action === 'auto-decision-run') {
          return Response.json(await backgroundSweeps.autoDecision.runCycle(registered.id, {
            force: body.force !== false,
            slug: typeof body.slug === 'string' && body.slug.trim() ? body.slug.trim() : null,
            taskId: typeof body.taskId === 'string' && body.taskId.trim() ? body.taskId.trim() : null,
          }), { headers })
        }
        if (body.action === 'project-commanders-ensure' || body.action === 'workspaces-ensure') {
          return Response.json(await collabHandlers.ensureWorkspacesOrCommanders(body), { headers })
        }
        if (body.action === 'workspaces-disable') {
          return Response.json(await collabHandlers.disableWorkspaces(body), { headers })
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
          const snapshot = await bridgeRunner.run(workspace.path,{action:'snapshot'})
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
        const result = await bridgeRunner.run(workspace.path,{action:body.action,argv:body.argv,slug:body.slug,path:body.path})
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
