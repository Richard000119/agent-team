import {randomUUID} from 'node:crypto'
import {realpath, stat} from 'node:fs/promises'
import {samePath, sessionDirectoryMatches} from './core.js'
import {createSessionRootAdapter, rootError, sessionModelEvidence} from './session-root-adapter.js'
// The default adapter must read the durable log: `session-link-runtime` and
// `task-dispatch-auth` build this service without passing one, and a plain host adapter
// reports `model-required` for any session whose selection only lives on disk.
import {createDurableInspectAdapter, rootInspectError} from './session-inspect-durable.js'
import {rootFingerprint} from './session-root-store.js'
import {createSessionDelivery} from './session-delivery.js'
import {withIdentity} from './identity-prompts.js'

const fail = (code,status = 400,message = code) => { throw rootError(code,status,message) }
const field = (value,name,limit = 200) => {
  if (typeof value !== 'string' || !value.trim() || value.length > limit) fail(`INVALID_${name}`)
  return value.trim()
}
const optional = (value,name,limit) => value === undefined ? undefined : field(value,name,limit)
function shape(input,keys) {
  if (!input || typeof input !== 'object' || Array.isArray(input)
    || Object.keys(input).some(key => !keys.includes(key))) fail('INVALID_INPUT')
}
const missing = error => ['session/not-found','SESSION_NOT_FOUND','SESSION_QUERY_SESSION_NOT_FOUND'].includes(error?.code)
const errorData = error => ({code:error?.code ?? 'HOST_OUTCOME_UNKNOWN',message:String(error?.message ?? error).slice(0,500)})

export function createRootSessionService({lookup,registry,store,authorizeWorkspace,adapter} = {}) {
  if (!adapter) {
    // Every construction site that omits an adapter still has to read the durable log:
    // the plain host adapter answers with control-plane events only, so inspect reported
    // `model-required` for sessions whose selection was on disk and dispatch refused them.
    const host = createSessionRootAdapter({lookup})
    const durable = createDurableInspectAdapter({lookup, fail: rootInspectError})
    adapter = {...host, inspect: (sessionId, call = {}) => durable.inspect(sessionId, call)}
    adapter.diagnostics = durable.diagnostics
  }
  if (!registry?.get || !store) fail('ROOT_SERVICE_UNAVAILABLE',503)
  function identity(auth) {
    if (auth?.kind === 'owner') return 'owner'
    if (auth?.kind !== 'session') fail('IDENTITY_REQUIRED',403)
    return `session:${field(auth.sessionId,'SESSION_ID')}`
  }
  // The operator console also settles operations another actor reserved: org-bind/org-unbind
  // are reserved by `org-owner`, so an owner read may fall back to a lookup across actors.
  // A session identity only ever reads the operations it reserved itself.
  function readOperation(auth,operationId) {
    const id = field(operationId,'OPERATION_ID')
    const own = store.getOperation(identity(auth),id)
    if (own || auth?.kind !== 'owner') return own
    return store.findOperation(id)
  }
  async function workspace(id,operation = 'session-root-inspect') {
    if (typeof authorizeWorkspace !== 'function') fail('WORKSPACE_AUTH_UNAVAILABLE',503)
    await authorizeWorkspace(id,operation)
    const item = registry.get(id)
    if (!item) fail('WORKSPACE_FORBIDDEN',403,'注册表中不存在该工作区；请先在 DSH 中打开它')
    // The registry is keyed by workspace id, but a returned record is not obliged
    // to carry that id back (the persisted rows hold only path/title/sessionIds).
    // Treating a missing `id` as a mismatch rejected every real workspace, so use
    // the requested id as the identity unless the record contradicts it.
    if (item.id !== undefined && item.id !== id) fail('WORKSPACE_FORBIDDEN',403,'工作区身份与注册表记录不符')
    if (typeof item.path !== 'string' || !item.path) fail('WORKSPACE_FORBIDDEN',403,'注册表记录缺少工作区路径')
    let path
    try {
      path = await realpath(item.path)
      if (!(await stat(path)).isDirectory()) fail('WORKSPACE_FORBIDDEN',403,'注册的工作区路径不是目录')
    } catch (error) {
      // Do not re-wrap our own outcome. The earlier blanket catch turned every
      // probe failure (EPERM on a locked directory, EACCES, a transient fs error)
      // into a bare WORKSPACE_FORBIDDEN, which hid the real cause from operators
      // and from tests alike. Only an unexpected fs failure stays
      // WORKSPACE_FORBIDDEN, and it now names the underlying code.
      if (error?.code === 'WORKSPACE_FORBIDDEN') throw error
      fail(`WORKSPACE_FORBIDDEN:${error?.code ?? 'FS_PROBE_FAILED'}`,403)
    }
    return {...item,id,path}
  }
  async function validateRoot(workspaceId,sessionId,call = {}) {
    call.signal?.throwIfAborted()
    const w = await workspace(workspaceId)
    // Membership is evidence only when the registry actually publishes the list.
    // A record that omits `sessionIds` says nothing about the session, and the
    // old strict test turned that silence into a denial of every real session.
    // Deny only on a contradiction: a published list without this session.
    const listed = Array.isArray(w.sessionIds) ? w.sessionIds.includes(sessionId) : undefined
    if (listed === false) fail('WORKSPACE_FORBIDDEN',403,'该会话不在这个工作区的会话列表中')
    if ((registry.archivedSessionIds ?? []).includes(sessionId)) fail('SESSION_ARCHIVED',409)
    let inspected
    try { inspected = await adapter.inspect(sessionId,call) }
    catch (error) { if (missing(error)) fail('SESSION_NOT_FOUND',404); throw error }
    const header = inspected?.meta
    if (!header || header.id !== sessionId) fail('SESSION_NOT_FOUND',404)
    if (header.origin === 'subagent' || header.parentSession !== undefined) fail('ROOT_REQUIRED',403)
    if (listed === undefined && header.cwd === undefined) fail('WORKSPACE_FORBIDDEN',403,'无法核验会话归属')
    if (!await sessionDirectoryMatches(header.cwd,w.path)) fail('WORKSPACE_FORBIDDEN',403,`会话目录与该工作区不一致（会话 ${header.cwd}，工作区 ${w.path}）`)
    return {workspace:w,header,events:inspected.events ?? []}
  }
  // Which model a session is on is a durable fact about that session, so the session's
  // own log is the authority. The selectModel echo is only a copy of the request, and
  // hosts are free to answer with no echo at all; either way the log decides. When the
  // host has not published the event yet the echo still stands in, but a selection we
  // never asked for is never accepted, and nothing is invented when both are silent.
  async function confirmSelection(workspaceId,sessionId,wanted,echo,call = {}) {
    const info = await validateRoot(workspaceId,sessionId,call)
    const evidence = sessionModelEvidence(info.events)
    const matches = value => Boolean(value)
      && value.provider === wanted.provider && value.model === wanted.model
      && (wanted.reasoningEffort === undefined || value.reasoningEffort === wanted.reasoningEffort)
    if (matches(evidence.selection)) return evidence.selection
    const echoed = echo?.selected ?? echo?.data?.selected ?? null
    if (matches(echoed)) return echoed
    const seen = evidence.selection ? `${evidence.selection.provider}/${evidence.selection.model}` : '无'
    const count = Array.isArray(info.events) ? info.events.length : 0
    fail('MODEL_SELECTION_UNKNOWN',503,`模型未确认：请求 ${wanted.provider}/${wanted.model}；会话日志证据 ${seen}（读到 ${count} 条事件）；宿主回执 ${echoed ? `${echoed.provider}/${echoed.model}` : '无'}`)
  }
  // A blank session becomes visible to the host only after its first durable write, and
  // that write can lag the selectModel echo. Retry the verification window instead of
  // failing a session the host already accepted.
  const sleep=ms=>new Promise(resolve=>setTimeout(resolve,ms))
  async function settleRoot(workspaceId,sessionId,wanted,echo,call = {},attempts = 8) {
    let last
    for (let index = 0; index < attempts; index += 1) {
      try { return await confirmSelection(workspaceId,sessionId,wanted,echo,call) }
      catch (error) {
        last = error
        if (error?.code !== 'SESSION_NOT_FOUND' && error?.code !== 'MODEL_SELECTION_UNKNOWN') break
        await sleep(150 + index * 100)
        call.signal?.throwIfAborted()
      }
    }
    throw last
  }
  // `modelPolicy:'inherit'` reads the caller's own confirmed route. It exists because an
  // agent caller cannot see the model catalog when it is asked to create a role session:
  // forcing an explicit provider/model would make role creation impossible from a tool.
  async function inheritedSelection(auth,call = {}) {
    let sessionId = null, workspaceId = null
    if (auth?.kind === 'session') {
      const binding = store.bySession(auth.sessionId)
      if (!binding) fail('MANAGEMENT_FORBIDDEN',403)
      sessionId = binding.sessionId; workspaceId = binding.workspaceId
    } else if (auth?.kind === 'owner' && auth.sourceBindingId) {
      const binding = store.getBinding(auth.sourceBindingId)
      if (binding) { sessionId = binding.sessionId; workspaceId = binding.workspaceId }
    }
    if (!sessionId) fail('CHOICE_REQUIRED',400,'inherit 需要调用方本身是已绑定会话')
    const info = await validateRoot(workspaceId,sessionId,call)
    const evidence = sessionModelEvidence(info.events)
    if (!evidence.selection) fail('CHOICE_REQUIRED',400,'调用方会话还没有确认模型，无法 inherit')
    return evidence.selection
  }
  async function validatedBinding(id,revision,call = {},requireModel = true) {
    let binding = store.getBinding(field(id,'BINDING_ID'))
    if (!binding) fail('BINDING_NOT_FOUND',404)
    if (revision !== undefined && (!Number.isSafeInteger(revision) || revision !== binding.revision)) throw Object.assign(rootError('BINDING_STALE',409),{currentRevision:binding.revision})
    await workspace(binding.workspaceId,requireModel ? 'session-root-bind' : 'session-root-inspect')
    const info = await validateRoot(binding.workspaceId,binding.sessionId,call)
    const fresh=store.getBinding(binding.bindingId)
    if(!fresh || fresh.revision!==binding.revision || fresh.sessionId!==binding.sessionId) fail('BINDING_STALE',409)
    binding = {...binding,modelState:sessionModelEvidence(info.events).modelState}
    if (requireModel && binding.modelState !== 'ready') fail('MODEL_REQUIRED',409)
    return binding
  }
  async function source(auth,call = {},requireModel = true) {
    identity(auth)
    let binding
    if (auth.kind === 'owner') binding = await validatedBinding(auth.sourceBindingId,undefined,call,requireModel)
    else {
      binding = store.bySession(auth.sessionId)
      if (!binding) fail('MANAGEMENT_FORBIDDEN',403)
      binding = await validatedBinding(binding.bindingId,undefined,call,requireModel)
      if (typeof auth.cwd !== 'string' || typeof auth.originalCwd !== 'string') fail('IDENTITY_REQUIRED',403)
      let original
      try { original = await realpath(auth.originalCwd) } catch { fail('IDENTITY_REQUIRED',403) }
      const w = await workspace(binding.workspaceId)
      if (!samePath(original,w.path)) fail('IDENTITY_REQUIRED',403)
    }
    return binding
  }
  async function management(auth,slot,call,workspaceId) {
    identity(auth)
    if (auth.kind === 'owner') return null
    const binding = await source(auth,call,false)
    if (slot === 'overall-commander') fail('MANAGEMENT_FORBIDDEN',403)
    if (binding.slot === 'overall-commander') return binding
    // A project commander may mint identity only inside its own workspace, and only in
    // `role:<key>` slots (`slot === undefined` means "create a session here, bind later").
    // Commander slots stay with the overall commander, so this delegation cannot escalate
    // and a project commander can never reach another workspace's roots.
    if (binding.slot === 'project-commander') {
      const sameWorkspace = typeof workspaceId === 'string' && workspaceId === binding.workspaceId
      const roleSlot = slot === undefined || (typeof slot === 'string' && ROLE_SLOT.test(slot))
      if (sameWorkspace && roleSlot) return binding
    }
    fail('MANAGEMENT_FORBIDDEN',403)
  }
  // Bootstrap exception: the FIRST overall-commander binding must be creatable from a
  // session identity, or no tool caller can ever establish one (management() would
  // only accept a session that is already overall-commander, and the HTTP owner route
  // is not reachable from a tool). Admission is deliberately narrow and self-only:
  // the store must hold no binding at all, and the caller may bind ONLY itself into
  // the global overall slot. Every later binding goes back through management().
  async function bootstrap(auth,slot,workspaceId,sessionId) {
    if (auth.kind !== 'session') return false
    if (slot !== 'overall-commander') return false
    if (sessionId !== auth.sessionId) return false
    if ((store.listBindings() ?? []).length !== 0) return false
    if(store.slotRevisions(workspaceId)['overall-commander:*']!==0)return false
    // validateRoot performs the remaining admission checks and needs no help from this
    // exception: it rejects subagent/parented sessions (ROOT_REQUIRED), archived ids,
    // sessions missing from the workspace, and any header cwd that is not the named
    // workspace's realpath. An earlier duplicate ROOT_REQUIRED check here was dead
    // code that a mutation test could not kill; it is deliberately absent.
    await validateRoot(workspaceId,sessionId)
    return true
  }
  function reserve(auth,operationId,action,input,extra = {}) {
    return store.reserve({actor:identity(auth),operationId,fingerprint:rootFingerprint({action,input}),
      action,input,...extra})
  }
  const result = (operation,replayed) => ({operation,sessionId:operation.sessionId ?? null,replayed})
  // Organization writes reserve under the `org-owner` actor (root-authority.js:66) and are
  // settled by the org model, not by this service. One that threw before the store wrote the
  // binding used to stay `reserved` forever: nothing could commit it and `abandonRoot`
  // refused every action it did not recognise. Reconciling reads the slot that the write
  // targeted and says what is actually there — absence proves "not bound now", never
  // "was never bound", which is why a missing binding lands on `unknown`.
  function reconcileOrgWrite(op) {
    const slot = op.input?.slot
    const workspaceId = op.input?.workspaceId
    if (typeof slot !== 'string' || typeof workspaceId !== 'string') return op
    const scope = slot === 'overall-commander' ? '*' : workspaceId
    const current = store.listBindings().find(binding => binding.slot === slot && binding.scope === scope) ?? null
    const patch = value => store.update(op.actor,op.operationId,value,{expectedVersion:op.version ?? 0})
    if (op.action === 'org-bind') {
      if (current && current.sessionId === op.input?.sessionId) {
        return patch({state:'created',binding:current,sessionId:current.sessionId,error:null})
      }
      return patch({state:'unknown',error:current
        ? {code:'ORG_SLOT_CHANGED',message:`槽位「${slot}」现在绑定的是会话 ${current.sessionId}，与这次请求的 ${op.input?.sessionId} 不同；宿主写入了别的绑定，请重新读取后再决定。`}
        : {code:'ORG_WRITE_UNVERIFIED',message:`槽位「${slot}」当前没有绑定，这次组织写入既可能没执行、也可能执行后被再次改写；查证只证明「现在没有」，确认可以放弃时可作废。`}})
    }
    if (op.action === 'org-unbind') {
      const bindingId = op.input?.bindingId
      const still = typeof bindingId === 'string' ? store.getBinding(bindingId) : null
      if (!still) {
        return patch({state:'created',revoked:{...(bindingId ? {bindingId} : {}),slot,workspaceId,revoked:true},error:null})
      }
      return patch({state:'unknown',error:{code:'ORG_UNBIND_UNVERIFIED',message:`绑定 ${bindingId} 仍然存在，撤销请求可能没执行；重新读取后再决定重试或作废。`}})
    }
    return op
  }
  async function reconcile(op,call) {
    if (['org-bind','org-unbind'].includes(op.action)) {
      return ['reserved','dispatching','unknown'].includes(op.state) ? reconcileOrgWrite(op) : op
    }
    // No host mutation on replay. Absence is not proof a timed-out create stopped.
    if (!['dispatching','unknown'].includes(op.state) || op.action !== 'ensure' || op.input.mode !== 'new') return op
    try {
      const info = await validateRoot(op.input.workspaceId,op.requestedSessionId,call)
      if (op.input.agentPreset !== undefined && info.header.agentPreset !== op.input.agentPreset) fail('CREATE_IDENTITY_MISMATCH',409)
      const {selection} = sessionModelEvidence(info.events)
      // `inherit` has no recorded selection to compare against: any confirmed route counts.
      const wanted = op.input.selection
      const ready = selection && (!wanted || ['provider','model','reasoningEffort'].every(key => selection[key] === wanted[key]))
      return store.update(op.actor,op.operationId,{state:'created',sessionId:op.requestedSessionId,
        modelState:ready ? 'ready' : 'model-required',selection:ready ? selection : null,error:null},
      {expectedVersion:op.version ?? 0})
    } catch (error) {
      return store.update(op.actor,op.operationId,{state:'unknown',error:errorData(error)},
        {expectedVersion:op.version ?? 0})
    }
  }
  async function ensureRoot(auth,input,call = {}) {
    shape(input,['operationId','workspaceId','mode','sessionId','title','agentPreset','modelPolicy','selection'])
    const normalized = {operationId:field(input.operationId,'OPERATION_ID'),workspaceId:field(input.workspaceId,'WORKSPACE_ID'),mode:input.mode,modelPolicy:input.modelPolicy}
    if (!['new','existing'].includes(input.mode)) fail('INVALID_MODE')
    for (const key of ['sessionId','title','agentPreset']) {
      const value = optional(input[key],key,key === 'title' ? 500 : 200)
      if (value !== undefined) normalized[key] = value
    }
    if (input.mode === 'existing') {
      if (!normalized.sessionId || input.modelPolicy !== 'preserve' || input.selection !== undefined || input.agentPreset !== undefined) fail('INVALID_MODEL_POLICY')
    } else {
      if (input.sessionId !== undefined || !['explicit','inherit'].includes(input.modelPolicy)) fail('INVALID_MODEL_POLICY')
      if (input.modelPolicy === 'inherit') {
        // Inherited selection: the caller's own confirmed model becomes the new session's
        // model. Resolved after reservation, so the fingerprint stays stable even though the
        // concrete route may change when the caller re-selects later.
        if (input.selection !== undefined) fail('INVALID_MODEL_POLICY')
      } else {
        shape(input.selection,['provider','model','reasoningEffort'])
        normalized.selection = {provider:field(input.selection.provider,'PROVIDER'),model:field(input.selection.model,'MODEL')}
        if (input.selection.reasoningEffort !== undefined) normalized.selection.reasoningEffort = field(input.selection.reasoningEffort,'EFFORT')
      }
    }
    const authority = await management(auth,undefined,call,normalized.workspaceId)
    await workspace(normalized.workspaceId,input.mode === 'existing' ? 'session-root-bind' : 'session-root-ensure')
    call.signal?.throwIfAborted()
    const reserved = reserve(auth,normalized.operationId,'ensure',normalized,
      {requestedSessionId:input.mode === 'new' ? `session-${randomUUID()}` : normalized.sessionId})
    let op = reserved.operation
    if (op.state !== 'reserved') return result(await reconcile(op,call),true)
    if (!store.claim(op.actor,op.operationId,authority)) return result(store.getOperation(op.actor,op.operationId),true)
    // Missing services cannot trigger any alternate creation transport.
    if (input.mode === 'new' && !adapter.available()) {
      op = store.update(op.actor,op.operationId,{state:'rejected',error:{code:'HOST_UNAVAILABLE'}})
      return result(op,!reserved.created)
    }
    if (input.mode === 'existing') {
      try {
        const info = await validateRoot(normalized.workspaceId,normalized.sessionId,call)
        const {modelState} = sessionModelEvidence(info.events)
        op = store.update(op.actor,op.operationId,{state:'created',sessionId:normalized.sessionId,modelState,error:null})
      } catch (error) {
        op = store.update(op.actor,op.operationId,{state:'rejected',error:errorData(error)})
      }
      return result(op,!reserved.created)
    }
    let receipt
    try {
      receipt = await adapter.create({workspaceId:normalized.workspaceId,sessionId:op.requestedSessionId,
        ...(normalized.agentPreset ? {agentPreset:normalized.agentPreset} : {})},call)
      if (receipt?.sessionId !== op.requestedSessionId) {
        return result(store.update(op.actor,op.operationId,{state:'unknown',sessionId:receipt?.sessionId ?? null,
          error:{code:'CREATE_ID_CHANGED'}}),!reserved.created)
      }
      // A blank session has neither an attached agent nor a persisted log yet, so the host
      // answers inspect/stat for it with `SESSION_NOT_FOUND` until the first durable write
      // lands. The create receipt is the authoritative proof of creation, so verification
      // moves after `selectModel` (that first write) instead of rejecting a session the
      // host just accepted.
      // Record positive creation before model selection. A selection failure cannot recreate it.
      op = store.update(op.actor,op.operationId,{state:'created',sessionId:receipt.sessionId,modelState:'model-required',error:null})
    } catch (error) {
      const partial = error?.details?.sessionId ?? error?.data?.sessionId
      op = store.update(op.actor,op.operationId,{state:'unknown',sessionId:receipt?.sessionId ?? partial ?? null,error:errorData(error)})
      return result(op,!reserved.created)
    }
    try {
      const selection = normalized.selection ?? await inheritedSelection(auth,call)
      const selected = await adapter.selectModel({sessionId:op.sessionId,...selection},call)
      const confirmed = await settleRoot(normalized.workspaceId,op.sessionId,selection,selected,call)
      if (normalized.agentPreset !== undefined) {
        const info = await validateRoot(normalized.workspaceId,op.sessionId,call)
        if (info.header.agentPreset !== normalized.agentPreset) fail('CREATE_IDENTITY_MISMATCH',409)
      }
      op = store.update(op.actor,op.operationId,{modelState:'ready',selection:confirmed,error:null,
        modelSideEffect:'host-default-selection-save'})
    } catch (error) {
      op = store.update(op.actor,op.operationId,{modelState:'model-required',error:errorData(error)})
    }
    return result(op,!reserved.created)
  }
  // Role slots carry IDENTITY only (`role:<key>`): bound() still authorizes dispatch
  // solely through the two commander slots, so a role binding can never grant command.
  const ROLE_SLOT=/^role:[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u
  function slotOf(input){const slot=input.slot;if(typeof slot==='string'&&(['overall-commander','project-commander'].includes(slot)||ROLE_SLOT.test(slot)))return slot;fail('INVALID_SLOT')}
  // A binding is an authority write; the session it points at learns nothing from it. Tell
  // the session what it now is, once, with the same descriptor the dispatch path injects:
  // an overall commander bound by a human must be able to answer "who am I" without anyone
  // pasting the rules into its composer. Replays reuse one requestId, so a retried bind
  // cannot stack identity blocks.
  async function tellIdentity(binding, workspaceId) {
    const sessionId = binding?.sessionId
    if (typeof sessionId !== 'string' || !sessionId) return null
    try {
      const slot = typeof binding.slot === 'string' && binding.slot ? binding.slot : 'role'
      let row = null
      try { row = await workspace(binding.workspaceId ?? workspaceId, 'session-root-bind') } catch { row = null }
      const text = withIdentity('', {slot, vars: {
        workspaceId: binding.workspaceId ?? workspaceId ?? '',
        workspaceTitle: row?.title ?? binding.workspaceId ?? workspaceId ?? '',
        workspacePath: row?.path ?? '',
        roleName: slot.startsWith('role:') ? slot.slice(5) : null,
        slug: null,
        taskId: null,
      }})
      const outcome = await createSessionDelivery({lookup}).deliver({requestId:`bind-identity-${binding.bindingId ?? sessionId}`,sessionId,text})
      return outcome?.status === 'accepted' ? {status:'accepted'} : {status:outcome?.status ?? 'rejected',...(outcome?.failureCode ? {code:outcome.failureCode} : {})}
    } catch (error) {
      return {status:'failed',code:String(error?.code ?? error?.message ?? error)}
    }
  }
  async function bindRoot(auth,input,call = {}) {
    shape(input,['operationId','workspaceId','slot','sessionId','expectedRevision','deliverIdentity'])
    const normalized = {operationId:field(input.operationId,'OPERATION_ID'),workspaceId:field(input.workspaceId,'WORKSPACE_ID'),
      slot:slotOf(input),sessionId:field(input.sessionId,'SESSION_ID'),expectedRevision:input.expectedRevision}
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 0) fail('INVALID_REVISION')
    await workspace(normalized.workspaceId,'session-root-bind')
    const bootstrapped = await bootstrap(auth,normalized.slot,normalized.workspaceId,normalized.sessionId)
    const authority = bootstrapped ? null : await management(auth,input.slot,call,normalized.workspaceId)
    const reservation = reserve(auth,normalized.operationId,'bind',normalized)
    // Explicit opt-in: the form that binds a commander asks for the descriptor, while a
    // programmatic bind (tests, tools) must not turn an authority write into a chat message.
    const tell = input.deliverIdentity === true
    if (reservation.operation.binding) return {binding:reservation.operation.binding,replayed:true,...(tell?{identity:await tellIdentity(reservation.operation.binding,normalized.workspaceId)}:{})}
    const info = await validateRoot(normalized.workspaceId,normalized.sessionId,call)
    const saved = store.bind(identity(auth),normalized.operationId,{...normalized,modelState:sessionModelEvidence(info.events).modelState},authority)
    return tell ? {...saved,identity:await tellIdentity(saved?.binding ?? saved,normalized.workspaceId)} : saved
  }
  async function unbindRoot(auth,input,call={}) {
    shape(input,['operationId','workspaceId','slot','sessionId','bindingId','expectedRevision'])
    const normalized={operationId:field(input.operationId,'OPERATION_ID'),workspaceId:field(input.workspaceId,'WORKSPACE_ID'),slot:slotOf(input),
      sessionId:field(input.sessionId,'SESSION_ID'),bindingId:field(input.bindingId,'BINDING_ID'),expectedRevision:input.expectedRevision}
    if(!Number.isSafeInteger(input.expectedRevision)||input.expectedRevision<0)fail('INVALID_REVISION')
    const authority=await management(auth,input.slot,call)
    await workspace(normalized.workspaceId,'session-root-bind')
    const reservation=reserve(auth,normalized.operationId,'unbind',normalized)
    if(reservation.operation.revoked)return {revoked:reservation.operation.revoked,replayed:true}
    // Revocation must remain possible for archived/dead/model-required roots.
    return store.unbind(identity(auth),normalized.operationId,normalized,authority)
  }
  const canInspectBinding = (caller, binding) => !caller
    || caller.slot === 'overall-commander'
    || caller.bindingId === binding.bindingId
    || (caller.slot === 'project-commander' && binding.workspaceId === caller.workspaceId && String(binding.slot ?? '').startsWith('role:'))
  async function inspect(auth,input,call = {}) {
    shape(input,['operationId','bindingId','workspaceId'])
    identity(auth)
    let caller
    if (auth.kind === 'session') caller = await source(auth,call,false)
    const output = {}
    if (input.operationId === undefined && input.bindingId === undefined) {
      const workspaceId = input.workspaceId === undefined ? caller?.workspaceId : field(input.workspaceId,'WORKSPACE_ID')
      if (workspaceId) await workspace(workspaceId)
      if (caller && caller.slot !== 'overall-commander' && workspaceId !== caller.workspaceId) fail('READ_FORBIDDEN',403)
      const revisions = store.slotRevisions(workspaceId)
      output.slotRevisions = caller && caller.slot !== 'overall-commander'
        ? {[`project-commander:${caller.workspaceId}`]:revisions[`project-commander:${caller.workspaceId}`]}
        : revisions
    }
    if (input.operationId === undefined && input.bindingId === undefined) {
      output.bindings = await Promise.all(store.listBindings().filter(binding => canInspectBinding(caller, binding))
        .map(async binding => {
          await workspace(binding.workspaceId)
          let modelState = 'model-required'
          try { modelState = sessionModelEvidence((await validateRoot(binding.workspaceId,binding.sessionId,call)).events).modelState }
          catch (error) { if (error?.status === 403 && error.code !== 'ROOT_REQUIRED') throw error }
          return {...binding,modelState}
        }))
    }
    if (input.operationId !== undefined) {
      const op = readOperation(auth,input.operationId)
      if (!op) fail('OPERATION_NOT_FOUND',404)
      await workspace(op.input.workspaceId)
      output.operation = await reconcile(op,call)
    }
    if (input.bindingId !== undefined) {
      const binding = store.getBinding(field(input.bindingId,'BINDING_ID'))
      if (!binding) fail('BINDING_NOT_FOUND',404)
      if (!canInspectBinding(caller, binding)) fail('READ_FORBIDDEN',403)
      await workspace(binding.workspaceId)
      // Inspect remains usable for explaining stale/archived bindings; it does not authorize delivery.
      let modelState = 'model-required'
      try { modelState = sessionModelEvidence((await validateRoot(binding.workspaceId,binding.sessionId,call)).events).modelState }
      catch (error) { if (error?.status === 403 && error.code !== 'ROOT_REQUIRED') throw error }
      output.binding = {...binding,modelState}
    }
    if (Array.isArray(adapter.diagnostics) && adapter.diagnostics.length) output.diagnostics = adapter.diagnostics.slice(-8)
    return output
  }
  // Operator read: the current workspace's ordinary ROOT sessions, so the UI can
  // offer a pick list instead of asking the operator to type a session id. Only
  // roots are listed (subagents never become commanders), and each row is
  // inspected through the same host adapter validateRoot uses.
  async function list(auth,input,call = {}) {
    shape(input,['workspaceId'])
    identity(auth)
    const w = await workspace(field(input.workspaceId,'WORKSPACE_ID'),'session-root-list')
    const inspected = lookup('sessionController')
    if (typeof inspected?.inspect !== 'function') fail('HOST_UNAVAILABLE',503)
    const archived = new Set(registry.archivedSessionIds ?? [])
    const bound = new Map()
    for (const binding of store.listBindings() ?? []) bound.set(binding.sessionId,{bindingId:binding.bindingId,slot:binding.slot,revision:binding.revision})
    // The host registry may withhold `sessionIds` (it is a hint, never an authority), and
    // an empty hint must not make the picker permanently unusable. Fall back to the
    // sessions service catalogue in that case, and always include sessions that already
    // hold a binding so re-binding the current commander stays possible.
    const sessionIds = [...new Set(w.sessionIds ?? [])]
    if (!sessionIds.length) {
      try {
        const listed = lookup('sessions')
        const raw = typeof listed?.list === 'function' ? await listed.list() : null
        for (const row of (Array.isArray(raw) ? raw : raw?.sessions ?? [])) {
          const id = typeof row === 'string' ? row : row?.id ?? row?.sessionId
          if (typeof id === 'string' && id) sessionIds.push(id)
        }
      } catch { /* registry-only listing */ }
    }
    for (const sessionId of bound.keys()) if (!sessionIds.includes(sessionId)) sessionIds.push(sessionId)
    // The header carries no title: DSH titles live in the session projection (live agent
    // -> sessionProjections, cold session -> sessionProjectionCache). Without this the
    // picker showed raw session ids only, which made choosing a commander impossible.
    const titleFor = meta => {
      if (typeof meta.title === 'string' && meta.title.trim()) return meta.title.trim()
      try {
        const live = lookup('agents')?.get?.(meta.id)?.session ?? null
        const snapshot = live
          ? lookup('sessionProjections')?.cachedSnapshot?.(live)
          : lookup('sessionProjectionCache')?.cachedSnapshot?.(meta)
        const projected = snapshot?.values?.title
        if (typeof projected === 'string' && projected.trim()) return projected.trim()
      } catch { /* title stays unknown; the id is still shown */ }
      return null
    }
    const rows = []
    for (const sessionId of [...new Set(sessionIds)]) {
      if (archived.has(sessionId)) continue
      let snapshot,meta
      try { snapshot = await adapter.inspect(sessionId,call);meta = snapshot?.meta } catch (error) {
        if (error?.status === 403 || /forbidden|denied|permission/i.test(error?.code ?? '')) throw error
        continue
      }
      if (!meta || meta.id !== sessionId) continue
      if (meta.origin === 'subagent' || meta.parentSession !== undefined) continue
      if (!await sessionDirectoryMatches(meta.cwd,w.path)) continue
      rows.push({sessionId,title:titleFor(meta) ?? sessionId,
        cwd:w.path,modelState:sessionModelEvidence(snapshot.events).modelState,binding:bound.get(sessionId) ?? null})
    }
    rows.sort((a,b) => (a.binding ? 1 : 0) - (b.binding ? 1 : 0) || a.title.localeCompare(b.title))
    return {workspaceId:w.id,path:w.path,sessions:rows}
  }
  // Operator read: the host model catalog drives the UI's provider/model selects,
  // so the operator never has to type a route by hand. Shape is normalized here
  // and nowhere else; the raw host result stays unexposed.
  async function catalog(auth,input,call = {}) {
    shape(input,['workspaceId'])
    identity(auth)
    await workspace(field(input.workspaceId,'WORKSPACE_ID'),'model-catalog')
    const host = lookup('sessionController')
    if (typeof host?.modelCatalog !== 'function') fail('MODEL_CATALOG_UNAVAILABLE',503)
    let raw
    try { raw = await host.modelCatalog() } catch (error) { fail('MODEL_CATALOG_UNAVAILABLE',503) }
    const groups = (Array.isArray(raw) ? raw : raw?.groups ?? []).flatMap(group => {
      if (!group || typeof group.id !== 'string') return []
      const models = (group.models ?? []).flatMap(model => {
        if (!model || typeof model.id !== 'string') return []
        const efforts = (model.reasoning?.efforts ?? []).flatMap(e => e && typeof e.id === 'string' ? [{id:e.id,name:typeof e.name === 'string' && e.name ? e.name : e.id}] : [])
        return [{id:model.id,name:typeof model.name === 'string' && model.name ? model.name : model.id,
          efforts,defaultEffort:typeof model.reasoning?.defaultEffort === 'string' ? model.reasoning.defaultEffort : null}]
      })
      return [{id:group.id,name:typeof group.name === 'string' && group.name ? group.name : group.id,models}]
    })
    return {contractVersion:1,groups,changesHostDefault:true}
  }
  async function modelCheck(auth,input,call = {}) {
    shape(input,['workspaceId','sessionId'])
    if (identity(auth) !== 'owner') fail('MANAGEMENT_FORBIDDEN',403)
    const workspaceId = field(input.workspaceId,'WORKSPACE_ID'), sessionId = field(input.sessionId,'SESSION_ID')
    const info = await validateRoot(workspaceId,sessionId,call)
    return {workspaceId,sessionId,...sessionModelEvidence(info.events),changesHostDefault:false}
  }
  async function modelRepair(auth,input,call = {}) {
    shape(input,['workspaceId','sessionId','operationId','selection'])
    if (identity(auth) !== 'owner') fail('MANAGEMENT_FORBIDDEN',403)
    const workspaceId = field(input.workspaceId,'WORKSPACE_ID'),sessionId = field(input.sessionId,'SESSION_ID')
    const operationId = field(input.operationId,'OPERATION_ID')
    shape(input.selection,['provider','model','reasoningEffort'])
    const selection = {provider:field(input.selection.provider,'PROVIDER'),model:field(input.selection.model,'MODEL')}
    if (input.selection.reasoningEffort !== undefined) selection.reasoningEffort = field(input.selection.reasoningEffort,'EFFORT')
    await workspace(workspaceId,'session-root-model-repair')
    await validateRoot(workspaceId,sessionId,call)
    // Explicit operator intent only; never replay a timed-out selectModel mutation.
    const reserved = reserve(auth,operationId,'model-repair',{workspaceId,sessionId,selection})
    let op = reserved.operation
    if (op.state !== 'reserved') return result(op,true)
    if (!store.claim(op.actor,op.operationId)) return result(store.getOperation(op.actor,op.operationId),true)
    try {
      const receipt = await adapter.selectModel({sessionId,...selection},call)
      const confirmed = await confirmSelection(workspaceId,sessionId,selection,receipt,call)
      op = store.update(op.actor,op.operationId,{state:'created',sessionId,modelState:'ready',selection:confirmed,error:null,modelSideEffect:'host-default-selection-save'})
    } catch (error) {
      op = store.update(op.actor,op.operationId,{state:'unknown',sessionId,modelState:'model-required',error:errorData(error)})
    }
    return result(op,false)
  }
  // Operator escape hatch: an attempt that can never be resolved (the host
  // created a session and then stopped publishing it, or the process died
  // mid-dispatch) used to freeze the whole panel, because "uncertain" blocks
  // every other action and nothing could clear it. Abandoning rewrites only the
  // local record: any host session is left untouched and its id stays in the
  // returned operation, so the operator can still bind or delete it by hand.
  // A committed creation is never abandonable — that receipt must be bound or
  // have its model repaired, and destroying it would lose the only proof.
  const unenforceableOrgMessage = op => ['org-bind','org-unbind'].includes(op.action)
    ? '组织写操作结果无法核实，已作废本地记录；宿主上的绑定没有被改动，需要时请重新读取后再操作'
    : null
  async function abandonRoot(auth,input,call = {}) {
    shape(input,['operationId','workspaceId'])
    identity(auth)
    const op = readOperation(auth,input.operationId)
    if (!op) fail('OPERATION_NOT_FOUND',404)
    const workspaceId = op.input?.workspaceId ?? optional(input.workspaceId,'WORKSPACE_ID')
    if (!workspaceId) fail('INVALID_WORKSPACE_ID')
    await workspace(workspaceId,'session-root-abandon')
    call.signal?.throwIfAborted()
    if (op.state === 'created') fail('OPERATION_ALREADY_CREATED',409)
    if (op.binding) fail('OPERATION_ALREADY_BOUND',409)
    if (op.revoked) fail('OPERATION_ALREADY_REVOKED',409)
    if (op.state === 'rejected') return {operation:op,abandoned:false}
    const unknownCreation = op.action === 'ensure' && op.input?.mode === 'new' && op.state === 'unknown'
    const uncommittedBinding = op.action === 'bind' && op.state === 'reserved'
    // Organization writes are reserved by root-authority.js and settled by the org model, so a
    // failure between the two leaves no binding and no verdict. They are abandonable while
    // unsettled, and the reason says the host binding was left alone.
    const unsettledOrg = ['org-bind','org-unbind'].includes(op.action)
      && ['reserved','dispatching','unknown'].includes(op.state)
    if (!unknownCreation && !uncommittedBinding && !unsettledOrg) fail('OPERATION_NOT_ABANDONABLE',409)
    const operation = store.update(op.actor,op.operationId,{
      state:'rejected',
      error:{code:'ABANDONED_BY_OPERATOR',message:unenforceableOrgMessage(op)??'操作结果无法核实，已作废本地记录；宿主会话未被删除'},
      abandonedAt:new Date().toISOString(),
      // Recorded, not resolved: a session may exist, and the operator needs to know.
      mayHaveHostSession:typeof (op.sessionId ?? op.requestedSessionId) === 'string',
    },{expectedVersion:op.version ?? 0, rejectVersionConflict:true})
    return {operation,abandoned:true}
  }
  // Last synchronous binding CAS after asynchronous host/model preparation.
  // No awaits or host calls: the caller invokes this in the same stack as prompt.
  function recheckBinding(id,revision,expectedEndpoint) {
    const binding = store.getBinding(field(id,'BINDING_ID'))
    if (!binding) fail('BINDING_NOT_FOUND',404)
    if (!Number.isSafeInteger(revision) || binding.revision !== revision || !expectedEndpoint
      || ['bindingId','revision','sessionId','workspaceId','slot'].some(key => binding[key] !== expectedEndpoint[key])
      || (expectedEndpoint.role !== undefined && expectedEndpoint.role !== binding.slot)) fail('BINDING_STALE',409)
    const w = registry.get(binding.workspaceId)
    if (!w || (w.id !== undefined && w.id !== binding.workspaceId) || typeof w.path !== 'string' || !w.path) fail('WORKSPACE_FORBIDDEN',403,'注册表中不存在该工作区或记录缺少路径')
    // Same rule as validateRoot: only a published list that omits the session is a
    // contradiction. A registry that withholds `sessionIds` is not a denial.
    if (Array.isArray(w.sessionIds) && !w.sessionIds.includes(binding.sessionId)) fail('WORKSPACE_FORBIDDEN',403,'该会话不在这个工作区的会话列表中')
    if ((registry.archivedSessionIds ?? []).includes(binding.sessionId)) fail('SESSION_ARCHIVED',409)
    return {...binding}
  }
  return {ensureRoot,bindRoot,unbindRoot,inspect,list,catalog,modelCheck,modelRepair,abandonRoot,recheckBinding,
    resolveBinding:(id,revision,call) => validatedBinding(id,revision,call,call?.requireModel!==false),
    resolveSource:(auth,call) => source(auth,call)}
}
