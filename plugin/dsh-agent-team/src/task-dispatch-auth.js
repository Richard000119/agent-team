import {realpath} from 'node:fs/promises'
import {samePath,sessionDirectoryMatches} from './core.js'
import {createSessionRootStore,createLazySessionRootStore} from './session-root-store.js'
import {createRootSessionService} from './session-root-service.js'
import {sessionModelEvidence} from './session-root-adapter.js'
import {createDurableInspectAdapter} from './session-inspect-durable.js'

const fail=(code,status=403)=>{throw Object.assign(Error(code),{code,status})}
export function createTaskDispatchAuthorization({registry,lookup,controlRoot,authorizeWorkspace}) {
  async function withRoots(run) {
    const store=createLazySessionRootStore({root:controlRoot})
    try{return await run(store,createRootSessionService({registry,lookup,store,authorizeWorkspace}))}finally{store.close()}
  }
  // Re-read synchronously after the final awaited topology lookup. Pin the
  // original endpoint so a same-session rebind cannot inherit this operation.
  function recheckRoot(binding,call={}) {
    const store=createSessionRootStore({root:controlRoot,readOnly:true})
    try{
      const current=store.bySession(binding.sessionId)
      if(!current)fail('ROLE_NOT_BOUND',409)
      if(['bindingId','sessionId','workspaceId','revision','slot','scope'].some(key=>current[key]!==binding[key]))
        throw Object.assign(Error('BINDING_STALE'),{code:'BINDING_STALE',status:409,currentRevision:current.revision})
      const workspace=registry.get(current.workspaceId)
      if(!workspace||(workspace.id!==undefined&&workspace.id!==current.workspaceId)||!(workspace.sessionIds??[]).includes(current.sessionId))fail('WORKSPACE_FORBIDDEN')
      if((registry.archivedSessionIds??[]).includes(current.sessionId))fail('SESSION_ARCHIVED',409)
      return current
    }finally{store.close()}
  }
  const sameBinding=(left,right)=>left&&right&&['bindingId','sessionId','workspaceId','revision','slot','scope'].every(key=>left[key]===right[key])
  // Target resolution can await host inspection. Revalidate the complete
  // session caller endpoint after that work, then synchronously re-read both
  // pinned bindings so revocation/rebind cannot slip into the host call window.
  async function finalRecheck(auth,context,sourceBinding,targetBinding,call={}) {
    if(sourceBinding) {
      const current=await caller(auth,context,null,{...call,requireModel:true})
      if(!sameBinding(sourceBinding,current))fail('BINDING_STALE',409)
      recheckRoot(sourceBinding,{...call,requireModel:true})
    }
    if(targetBinding)recheckRoot(targetBinding,call)
  }
  // Host inspection answers with control-plane events only; a session that really picked a
  // model proves it in its durable log. Reading both here keeps the dispatch gate honest
  // instead of refusing every healthy session with MODEL_REQUIRED.
  const durable=createDurableInspectAdapter({lookup,fail})
  async function root(context,id,call={}) {
    const row=registry.get(context.workspaceId)
    if(!row||(row.id!==undefined&&row.id!==context.workspaceId)||!(row.sessionIds??[]).includes(id))fail('WORKSPACE_FORBIDDEN')
    if((registry.archivedSessionIds??[]).includes(id))fail('SESSION_ARCHIVED',409)
    let header,inspected=null
    const host=lookup('sessionController')
    try{inspected=await durable.inspect(id,call)}catch{inspected=null}
    header=inspected?.meta
    if(!header&&typeof host?.inspect==='function') {
      inspected=await host.inspect(id,call.signal)
      header=inspected?.meta
    }
    if(!header)header=lookup('agents')?.get?.(id)?.session?.header??lookup('sessions')?.get?.(id)?.header??(await lookup('sessionPersistence')?.stat?.(id))?.header??header
    if(!header||header.id!==id)fail('SESSION_NOT_FOUND',404)
    if(header.origin==='subagent'||header.parentSession!==undefined)fail('ROOT_REQUIRED')
    if(!await sessionDirectoryMatches(header.cwd,context.canonicalRoot))fail('WORKSPACE_FORBIDDEN')
    if(call.requireModel===true&&sessionModelEvidence(inspected?.events??[]).modelState!=='ready')fail('MODEL_REQUIRED',409)
    return header
  }
  async function caller(auth,context,command,call={}) {
    if(auth?.kind==='owner')return
    if(auth?.kind!=='session'||!auth.sessionId||!auth.cwd||!auth.originalCwd)fail('IDENTITY_REQUIRED')
    return withRoots(async(store,roots)=>{
      const binding=store.bySession(auth.sessionId)
      if(!binding)fail('ROLE_NOT_BOUND',409)
      // Only commanders dispatch work. A `role:<key>` session is a receiver: it may answer
      // its commander (command_message) but it may never issue a dispatch of its own.
      if(!['overall-commander','project-commander'].includes(binding.slot))fail('MANAGEMENT_FORBIDDEN')
      if(binding.slot!=='overall-commander'&&binding.workspaceId!==context.workspaceId)fail('MANAGEMENT_FORBIDDEN')
      const workspace=registry.get(binding.workspaceId)
      if(!workspace||!samePath(await realpath(workspace.path),await realpath(auth.originalCwd))||!samePath(await realpath(auth.cwd),await realpath(auth.originalCwd)))fail('IDENTITY_REQUIRED')
      // Root ownership is checked without requiring the model to remain ready
      // for a status query. Dispatch's target check applies the model write gate.
      await root({workspaceId:binding.workspaceId,canonicalRoot:await realpath(workspace.path)},auth.sessionId,call)
      const resolved=await roots.resolveBinding(binding.bindingId,binding.revision,{...call,requireModel:call.requireModel===true})
      if(command?.actor?.kind==='session'&&command.actor.sessionId!==auth.sessionId&&binding.slot!=='overall-commander')fail('MANAGEMENT_FORBIDDEN')
      return resolved
    })
  }
  async function boundRoot(context,id,call) {
    await root(context,id,call)
    return withRoots(async(store,roots)=>{
      const binding=store.bySession(id)
      if(!binding)fail('ROLE_NOT_BOUND',409)
      // `role:<key>` slots are dispatchable so a project commander can reuse the sessions
      // it minted; the slot itself still grants no command authority (it never appears in
      // `caller`), and the workspace must match the dispatch context.
      const roleSlot=typeof binding.slot==='string'&&binding.slot.startsWith('role:')
      if(binding.workspaceId!==context.workspaceId||(!roleSlot&&!['overall-commander','project-commander'].includes(binding.slot)))fail('MANAGEMENT_FORBIDDEN')
      return roots.resolveBinding(binding.bindingId,binding.revision,{...call,requireModel:call?.requireModel!==false})
    })
  }
  async function target(auth,context,input,call={}) {
    const sourceBinding=await caller(auth,context,null,{...call,requireModel:true})
    const sourcePath=sourceBinding?registry.get(sourceBinding.workspaceId)?.path:null
    const targetPath=registry.get(context.workspaceId)?.path
    let binding,result
    // 操作者裁定（2026-11-28）：指挥站的总指挥是全局角色（scope='*'），任何工作区都可以
    // 直接向它下发；只有这一个槽位允许跨目录，其余目标仍必须属于签发目录。
    let crossDirectory=false
    if(input.kind==='auto') {
      // Auto routing for the overall commander: the workspace the task belongs to decides
      // which project commander coordinates it. The pick happens here, under the same
      // write gate and model gate as an explicit commander target, and only AFTER the
      // caller was authorized as overall-commander (`caller` above allows the cross
      // workspace read; a project commander still cannot reach another workspace).
      const picked=await commander(context.workspaceId)
      binding=await withRoots((store,roots)=>roots.resolveBinding(picked.bindingId,picked.revision,call))
      if(binding.workspaceId!==context.workspaceId)fail('WORKSPACE_FORBIDDEN')
      result={sessionId:binding.sessionId,mechanism:'session-controller-prompt',bindingId:binding.bindingId,revision:binding.revision,slot:binding.slot,auto:true}
    } else if(input.kind==='commander') {
      binding=await withRoots((store,roots)=>roots.resolveBinding(input.bindingId,input.expectedRevision,call))
      crossDirectory=binding.slot==='overall-commander'&&binding.workspaceId!==context.workspaceId
      if(binding.workspaceId!==context.workspaceId&&!crossDirectory)fail('WORKSPACE_FORBIDDEN')
      result={sessionId:binding.sessionId,mechanism:'session-controller-prompt',bindingId:binding.bindingId,revision:binding.revision,slot:binding.slot}
    } else if(input.kind==='session') {
      await root(context,input.sessionId,{...call,requireModel:true})
      if(auth.kind==='session')binding=await boundRoot(context,input.sessionId,call)
      else binding=await withRoots(async(store,roots)=>{const binding=store.bySession(input.sessionId);return binding?await roots.resolveBinding(binding.bindingId,binding.revision,call):null})
      result={sessionId:input.sessionId,mechanism:'session-controller-prompt',...(binding?{bindingId:binding.bindingId,revision:binding.revision,slot:binding.slot}:{})}
    } else {
      binding=await boundRoot(context,input.rootSessionId,call)
      const descendants=await lookup('subagents')?.listDescendants?.(input.rootSessionId)
      const child=descendants?.find(row=>row.kind==='child'&&row.id===input.childSessionId&&row.parentId===input.parentSessionId&&row.mode==='continuable')
      if(!child||(registry.archivedSessionIds??[]).includes(input.childSessionId))fail('MANAGEMENT_FORBIDDEN')
      // A continuation can only be delivered by its real live parent.
      result={sessionId:input.childSessionId,parentSessionId:input.parentSessionId,rootSessionId:input.rootSessionId,
        mechanism:'subagent-prompt',bindingId:binding.bindingId,revision:binding.revision,slot:binding.slot}
    }
    await finalRecheck(auth,context,sourceBinding,binding,call)
    // Every session-level check below must run against the directory the TARGET session
    // actually lives in: for the station's overseer that is the station, not the
    // workspace that issued the instruction.
    const targetContext=crossDirectory?{workspaceId:binding.workspaceId,canonicalRoot:await realpath(registry.get(binding.workspaceId).path)}:context
    // Trusted in-memory capability only: never serialized into the route,
    // fingerprint, command ledger or owner/tool response.
    return Object.defineProperty(result,'recheckAuthorization',{value:async()=>{
      // Host model evidence can be withdrawn independently of binding revision.
      // Finish every async check before returning the synchronous final gate.
      if(sourceBinding) {
        const workspace=registry.get(sourceBinding.workspaceId)
        if(!workspace)fail('IDENTITY_REQUIRED')
        await root({workspaceId:sourceBinding.workspaceId,canonicalRoot:await realpath(workspace.path)},sourceBinding.sessionId,{...call,requireModel:true})
      }
      const modelSessionId=input.kind==='member'?input.rootSessionId:result.sessionId
      await root(targetContext,modelSessionId,{...call,requireModel:true})
      return ()=>{
        if(!targetPath||!samePath(registry.get(context.workspaceId)?.path??'',targetPath))fail('WORKSPACE_FORBIDDEN')
        if(sourceBinding&&(!sourcePath||!samePath(registry.get(sourceBinding.workspaceId)?.path??'',sourcePath)))fail('IDENTITY_REQUIRED')
        if(sourceBinding)recheckRoot(sourceBinding,{...call,requireModel:true})
        if(binding)recheckRoot(binding,call)
        if(input.kind!=='member'&&!(registry.get(targetContext.workspaceId)?.sessionIds??[]).includes(result.sessionId))fail('WORKSPACE_FORBIDDEN')
        if((registry.archivedSessionIds??[]).includes(result.sessionId))fail('SESSION_ARCHIVED',409)
        call.signal?.throwIfAborted()
      }
    }})
  }
  async function commander(workspaceId) {
    return withRoots(async(store)=>{
      const binding=store.listBindings().find(row=>row.slot==='project-commander'&&row.workspaceId===workspaceId)
      if(!binding)fail('ROLE_NOT_BOUND',409)
      return binding
    })
  }
  async function rootSession(workspaceId,sessionId,call={}) {
    const workspace=registry.get(workspaceId)
    if(!workspace)fail('WORKSPACE_FORBIDDEN',403)
    return boundRoot({workspaceId,canonicalRoot:await realpath(workspace.path)},sessionId,call)
  }
  return {target,read:caller,commander,rootSession,recheckRoot}
}
