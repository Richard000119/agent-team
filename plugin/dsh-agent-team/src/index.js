import {createModelDispatchAdapter,createCliPromptResolver,createHostReadAuth,createHostDispatchContext} from './model-dispatch-adapter.js'
import {createDispatchStore} from './model-dispatch-store.js'
import {createModelDispatchApi} from './model-dispatch-api.js'
import { createP0Api } from './p0-api.js'
import { p0Store } from './p0-store.js'
import { managerStore } from './manager-store.js'
import { createCommandOutcomes } from './command-outcome.js'
import { createOrgModel } from './org-model.js'
import { createHash } from 'node:crypto'
import { attentionStore } from './attention.js'
import { managementOverview } from './overview.js'
import { observeWorkspace } from './observe.js'
import { readEvidenceIndex } from './evidence-index.js'
import Schema from '@deepseek-ai/schemastery'
import { fileURLToPath } from 'node:url'
import { realpath } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import { fail, text, readBody, samePath, resolveWorkspace, resolveAnyWorkspace, runBridge, sessionView } from './core.js'

export const name = 'dsh-agent-team'
export const inject = ['connection', 'workspaceRegistry', 'sessions', 'sessionPersistence', 'subagents']
const modelDispatchSchema=Schema.boolean&&Schema.array?{modelDispatch:Schema.object({enabled:Schema.boolean().default(false),allowedRoutes:Schema.array(Schema.object({provider:Schema.string().required(),model:Schema.string().required()})).default([]),allowedRootSessionIds:Schema.array(Schema.string()).default([]),allowedWorkspaceIds:Schema.array(Schema.string()).default([])}).default({enabled:false,allowedRoutes:[],allowedRootSessionIds:[],allowedWorkspaceIds:[]})}:{}
export const Config = Schema.object({workspaceRoot:Schema.string().required(),python:Schema.string().required(),...modelDispatchSchema})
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

export function apply(ctx, config) {
  const headers = {'cache-control':'no-store'}
  let calls = 0
  const pendingIds = new Map()
  const version='0.5.6'
  const capabilities=['observe','overview','attention','management-actions','project-context','execution-details','p0-contract-v1','command-outcome','org-model','org-dispatch']
  // Production authority is deliberately unconnected; no HTTP/config switch enables it.
  const plans=p0Store({root:config.workspaceRoot,python:config.python})
  const p0=createP0Api({resolveAuthorizedWorkspace:id=>resolveWorkspace(ctx.workspaceRegistry,id,config.workspaceRoot),store:plans,readSources:async workspaceId=>{
    const result=await plans.request('p0-read',{contractVersion:1,workspaceId,workspaceKey:null,missionIdentity:null})
    if(!result.ok)throw Object.assign(new Error('SOURCE_READ_FAILED'),{code:'SOURCE_READ_FAILED',status:503})
    return result.data
  }})
  const metadata=managerStore(config.workspaceRoot)
  // Outcome attribution is subscribed in apply(), never in a request handler:
  // `agent/inbox/claimed` is a live-only dispatch (dsh-agent-loop/lib/index.js:103-111)
  // with no persistence, so a subscription created after delivery can never see it.
  // It is created before the org model because `org-dispatch` must register the
  // attribution BEFORE the prompt is delivered, and the org model owns that order.
  const outcomes=createCommandOutcomes({root:config.workspaceRoot})
  try { outcomes.installSubscription(ctx) } catch(error){ ctx.logger?.warn?.('command outcome subscription unavailable: %s',error.message) }
  // Explicit organization bindings (overall commander / project commander / the
  // roles of the project's selected profile). The role set comes from the profile,
  // never from a fixed list. Host services go through hostService so an undeclared
  // cordis service is reached via ctx.get instead of throwing on property access.
  const org=createOrgModel({root:config.workspaceRoot,service:name=>hostService(ctx,name),outcomes})
  const store=attentionStore(config.workspaceRoot)
  let overviewFlight
  async function workspacesList(){
    const root=await realpath(config.workspaceRoot)
    return ctx.workspaceRegistry.list().map(w=>({id:w.id,title:w.title,path:w.path,tracker:samePath(w.path,root)}))
  }
  function overview(){
    if(overviewFlight)return overviewFlight
    overviewFlight=(async()=>{
      let items=[],storeError
      try { items=await store.list() } catch(error){storeError=error.message}
      const result=await managementOverview({workspaces:await workspacesList(),observe:w=>observeWorkspace(ctx,w),readLedger:w=>runBridge(config.python,bridge,w.path,{action:'snapshot'}),items,version})
      if(storeError){
        result.attention.unshift({id:'data:attention-store',kind:'data',source:'observation',status:'open',title:'管理事项记录读取失败',detail:storeError,priority:'P1',reason:'管理数据不可用',suggestedAction:'检查管理事项存储并重新观察',evidence:{source:'management-store'}})
        result.errors.push({error:storeError})
      }
      try { result.commands=await metadata.commands() } catch(error){result.commands=[];result.errors.push({error:`管理命令记录读取失败：${error.message}`})}
      return result
    })().finally(()=>{overviewFlight=null})
    return overviewFlight
  }
  async function authorizeRoot(id, workspace) {
    text(id,'rootSessionId',200)
    const session = ctx.sessions.get(id)
    const header = session?.header ?? (await ctx.sessionPersistence.stat(id))?.header
    if (!header || !samePath(await realpath(header.cwd), workspace.path)) throw fail('Commander 会话不属于已选择工作区',403)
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
    const topology = await getAgents(rootSessionId,workspace)
    const child = topology.agents.find(row=>row.id===childSessionId && row.parentId===parentSessionId)
    if (!child || child.mode !== 'continuable') throw fail('仅可控制当前 Commander 下可继续执行的真实成员',403)
    if (body.action === 'agent-interrupt') {
      ctx.subagents.interruptByParent(childSessionId,parentSessionId,'continuable')
      return {ok:true,accepted:true,notice:'已提交中断请求，不代表任务已完成'}
    }
    const message = text(body.text,'消息',30000)
    const requestId = text(body.requestId,'requestId',200)
    const key = `${parentSessionId}/${childSessionId}/${requestId}`
    if (pendingIds.has(key)) return pendingIds.get(key)
    const promise = ctx.subagents.prompt({parentSessionId,childSessionId,requestId, mode:'continuable',delivery:body.delivery==='steer'?'steer':'queue',content:[{type:'text',text:message}],clientTimeZone:body.clientTimeZone},new AbortController().signal).then(value=>({ok:true,accepted:true,...value}))
    pendingIds.set(key,promise)
    // Keep a bounded idempotency window; rejection is surfaced and may be retried.
    promise.catch(()=>pendingIds.delete(key))
    if (pendingIds.size>500) pendingIds.delete(pendingIds.keys().next().value)
    return promise
  }
  async function dispatch(body,registered){
    if(body.confirmed!==true)throw fail('请明确确认执行对象和指令')
    const workspace=await resolveWorkspace(ctx.workspaceRegistry,registered.id,config.workspaceRoot)
    const items=await store.list()
    const decision=items.find(row=>row.id===body.decisionId&&row.workspaceId===workspace.id)
    if(!decision)throw fail('管理事项不存在',404)
    if(!['provide-context','request-rework'].includes(body.managementAction))throw fail('不支持的管理动作')
    const message=text(body.text,'执行指令',30000),requestId=text(body.requestId,'requestId',200)
    const target={rootSessionId:text(body.rootSessionId,'rootSessionId',200),parentSessionId:text(body.parentSessionId,'parentSessionId',200),childSessionId:text(body.childSessionId,'childSessionId',200)}
    const topology=await getAgents(target.rootSessionId,workspace)
    if(!topology.agents.some(row=>row.id===target.childSessionId&&row.parentId===target.parentSessionId&&row.mode==='continuable'))throw fail('目标不属于当前项目可控制的真实成员',403)
    const fingerprint=createHash('sha256').update(JSON.stringify({decisionId:decision.id,action:body.managementAction,target,text:message})).digest('hex')
    const reserved=await metadata.reserve({workspaceId:workspace.id,decisionId:decision.id,action:body.managementAction,target,text:message,requestId,fingerprint})
    if(reserved.existing)return {ok:true,command:reserved.command,notice:'已存在同一命令；不会重复下发。submitted表示结果尚未确认。'}
    // Register the outcome BEFORE control() delivers the prompt. `agent/inbox/spliced`
    // and `agent/inbox/claimed` are live-only edges, so a reducer that learns the
    // requestId after delivery can never attribute a turn to this command.
    // The order is asserted by test/command-outcome.test.js.
    try {
      outcomes.register({
        requestId,
        commandId:reserved.command.id,
        workspaceId:workspace.id,
        parentSessionId:target.parentSessionId,
        childSessionId:target.childSessionId,
        textHash:createHash('sha256').update(message).digest('hex')
      })
    } catch(error){ ctx.logger?.warn?.('command outcome register failed: %s',error.message) }
    try{
      const receipt=await control({...body,...target,action:'agent-message'},workspace)
      const command=await metadata.finish(reserved.command.id,{status:'accepted',receipt:{accepted:receipt.accepted===true,recordedAt:new Date().toISOString()}})
      return {ok:true,command,outcome:outcomes.describe({workspaceId:workspace.id,requestId})}
    }catch(error){
      const command=await metadata.finish(reserved.command.id,{status:'unknown',error:error.message})
      return {ok:true,command,notice:'下发结果未确认，请核查目标会话；不会自动重发。',outcome:outcomes.describe({workspaceId:workspace.id,requestId})}
    }
  }
  // Read-only outcome view. The ledger record keeps `outcome.status:'unverified'`
  // (an accepted command is not a completed one) and the reducer verdict is
  // returned beside it, so an inferred result is never written into the ledger.
  async function commandOutcome(body, workspace) {
    const limit = Math.min(Math.max(Number.isInteger(body.limit) ? body.limit : 20, 1), 100)
    const commands = (await metadata.commands()).filter(row => row.workspaceId === workspace.id)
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
      subscription: outcomes.subscription(),
      stats: outcomes.stats(),
      commands: selected.map(command => ({
        commandId: command.id,
        requestId: command.requestId,
        commandStatus: command.status,
        ledgerOutcome: command.outcome ?? null,
        resolved: outcomes.describe({workspaceId: workspace.id, requestId: command.requestId})
      })),
      records: outcomes.list({workspaceId: workspace.id, limit}),
      errors: outcomes.errors()
    }
  }
  // The official Connection exact-route registry enforces owner before this handler.
  // Model-only dependencies remain optional; the existing plugin still loads.
  let modelStore
  ctx.effect?.(()=>()=>{modelStore?.close()})
  ctx.connection.fetch.register({
    path:'/api/agent-team/model-dispatch',methods:['POST'],requestBody:'buffered',
    async fetch(request){
      const rejected=(code,status)=>Response.json({ok:false,error:{code,message:'Model dispatch request rejected'}},{status,headers})
      const settings=config.modelDispatch??{}
      if(settings.enabled!==true)return rejected('DISPATCH_DISABLED',503)
      let body
      try{body=await readBody(request)}catch(error){return rejected(error.status===413?'BODY_TOO_LARGE':'INVALID_JSON',error.status===413?413:400)}
      // Resolve host services through the service-agnostic getter: a direct
      // `ctx.agents` / `ctx.llm` property access throws on a context that does not
      // declare the service in `inject`, which surfaced as DISPATCH_UNAVAILABLE.
      const services={agents:hostService(ctx,'agents'),sessionController:hostService(ctx,'sessionController'),llm:hostService(ctx,'llm'),sessionProjections:hostService(ctx,'sessionProjections')}
      if(!services.agents?.get)return rejected('MODEL_SERVICES_UNAVAILABLE',503)
      try{
        const scope={ctx,allowedRoutes:settings.allowedRoutes??[],allowedRootSessionIds:settings.allowedRootSessionIds??[],allowedWorkspaceIds:settings.allowedWorkspaceIds??[],resolveAuthorizedWorkspace:async id=>{const w=await resolveAnyWorkspace(ctx.workspaceRegistry,id);return {...w,root:w.path}}}
        const readAuth=createHostReadAuth(scope)
        // Check visible scope before opening storage on fresh requests. Confirm/status
        // authorize the stored preview before returning any persistent handle.
        if(body?.action!=='confirm'&&body?.action!=='status')await readAuth(body??{})
        modelStore??=createDispatchStore({root:config.workspaceRoot})
        const adapter=createModelDispatchAdapter({enabled:true,allowedRoutes:scope.allowedRoutes,catalog:()=>services.sessionController.modelCatalog(),resolveCallConfig:(selection,signal)=>services.llm.resolveCallConfig(selection,signal),startActivation:spec=>ctx.subagents.startActivation(spec),workspaceRoot:config.workspaceRoot})
        const context=async input=>{if(!services.llm?.resolveCallConfig||!services.sessionController?.modelCatalog||!services.sessionProjections?.stateOf||!ctx.subagents?.startActivation||!ctx.subagents?.getProvider||!ctx.subagents?.resolveMaxDepth)throw Object.assign(new Error('MODEL_SERVICES_UNAVAILABLE'),{code:'MODEL_SERVICES_UNAVAILABLE',status:503});return createHostDispatchContext({...scope,enabled:true,ownerEvidence:{kind:'host-owner-route',scope:'owner'}})(input)}
        const api=createModelDispatchApi({store:modelStore,adapter,readAuth,resolveContext:context,resolveDispatchPrompt:async input=>createCliPromptResolver({python:config.python,root:config.workspaceRoot,workspaceId:input.taskRef?.workspaceId})(input)})
        const result=await api.request(body)
        return Response.json(result,{status:result.ok?200:result.status??503,headers})
      }catch(error){return rejected(['OWNER_REQUIRED','SCHEMA_UNSUPPORTED'].includes(error.code)?error.code:'DISPATCH_UNAVAILABLE',error.status??503)}
    }
  })
  ctx.connection.fetch.register({
    path:'/api/agent-team',methods:['GET','POST'],requestBody:'buffered',
    async fetch(request) {
      try {
        if (request.method==='GET') {
          const workspaces = await workspacesList()
          return Response.json({ok:true,version,capabilities,p0:p0.capabilities,workspaces,defaultWorkspaceId:workspaces.find(w=>w.tracker)?.id ?? workspaces[0]?.id ?? null}, {headers})
        }
        let body
        try { body = await readBody(request) } catch(error) {
          const response=await p0.handle(null)
          response.body.error.code=error.status===413?'BODY_TOO_LARGE':'INVALID_JSON'
          return Response.json(response.body,{status:error.status===413?413:400,headers})
        }
        if(typeof body.action==='string'&&body.action.startsWith('p0-')){
          const response=await p0.handle(body)
          return Response.json(response.body,{status:response.status,headers})
        }
        if(body.action==='overview')return Response.json(await overview(),{headers})
        const registered = ctx.workspaceRegistry.get(text(body.workspaceId,'workspaceId',200))
        if (!registered) throw fail('未知工作区',403)
        // Organization surface: explicit project profile + session bindings
        // consumed by command addressing. Read-only `org`; `org-bind` /
        // `org-unbind` / `org-profile` / `org-dispatch` require confirmed:true
        // plus an idempotent requestId.
        if (['org','org-bind','org-unbind','org-profile','org-dispatch'].includes(body.action)) return Response.json(await org.request(body),{headers})
        if(body.action==='management-dispatch')return Response.json(await dispatch(body,registered),{headers})
         if(body.action==='context')return Response.json({ok:true,context:await metadata.context(registered.id)},{headers})
         if(['context-save','context-decision'].includes(body.action)){
           await resolveWorkspace(ctx.workspaceRegistry,registered.id,config.workspaceRoot)
           const context=body.action==='context-save'?await metadata.saveContext(registered.id,body.context):await metadata.addDecision(registered.id,body.text)
           return Response.json({ok:true,context},{headers})
         }
         if(body.action==='attention') return Response.json(await store.mutate(registered.id,body),{headers})
        const selected = {id:registered.id,title:registered.title,path:registered.path}
        if (body.action === 'observe') return Response.json(await observeWorkspace(ctx,selected),{headers})
        const isTracker = samePath(registered.path,await realpath(config.workspaceRoot))
        if (body.action === 'snapshot' && !isTracker) return Response.json({ok:true,projects:[],errors:[],tracker:false},{headers})
        if (body.action === 'evidence') {
          // Read-only artifact evidence: only the tracker workspace may expose it, and
          // the slug must resolve inside <workspace>/projects. Never writes or rebuilds.
          if (!isTracker) throw fail('产物证据索引仅支持团队工作区', 403)
          const evidenceWorkspace = await resolveWorkspace(ctx.workspaceRegistry, body.workspaceId, config.workspaceRoot)
          try {
            const result = await readEvidenceIndex({ workspacePath: evidenceWorkspace.path, slug: text(body.slug, 'slug', 200) })
            return Response.json({ ...result, workspaceId: evidenceWorkspace.id }, { headers })
          } catch (error) {
            if (typeof error?.status === 'number') throw fail(error.message, error.status)
            throw error
          }
        }
        if (body.action === 'agents') return Response.json(await getAgents(text(body.rootSessionId,'rootSessionId',200),selected),{headers})
        // Control plane (delivery / interruption / outcome view) belongs to the
        // workspace the operator selected; the task ledger stays tracker-only.
        const workspace = ['agent-message','agent-interrupt','command-outcome'].includes(body.action)
          ? await resolveAnyWorkspace(ctx.workspaceRegistry,body.workspaceId)
          : await resolveWorkspace(ctx.workspaceRegistry,body.workspaceId,config.workspaceRoot)
        if (body.action === 'command-outcome') return Response.json(await commandOutcome(body,workspace),{headers})
        if (body.action === 'agent-message' || body.action === 'agent-interrupt') return Response.json(await control(body,workspace),{headers})
        if (!['snapshot','command','artifact'].includes(body.action)) throw fail('不支持的操作')
        if (calls>=4) throw fail('工作区请求较多，请稍后再试',429)
        calls++
        try {
          const result = await runBridge(config.python,bridge,workspace.path,{action:body.action,argv:body.argv,slug:body.slug,path:body.path})
          return Response.json(result,{headers})
        } finally {calls--}
      } catch(error) {
        ctx.logger?.warn?.('team request failed: %s',error.message)
        return Response.json({ok:false,error:error.message || '团队工具不可用'},{status:error.status || 500,headers})
      }
    }
  })
}
