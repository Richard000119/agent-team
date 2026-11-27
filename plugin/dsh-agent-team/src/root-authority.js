import {createSessionRootStore,rootFingerprint} from './session-root-store.js'
import {createRootSessionService} from './session-root-service.js'
import {createSessionRootAdapter} from './session-root-adapter.js'

const fail=(code,status=409)=>{throw Object.assign(Error(code),{code,status})}
// Live inspect only answers for an attached agent. A cold-but-existing root still has an
// authoritative persisted header (id, cwd, origin, parentSession), and both the role
// picker and root binding must work after a restart, so cold sessions fall back to that
// header instead of being silently dropped. A cold session also owns a durable event log:
// its `model/selection` evidence is read back through a read-only persistence handle, so a
// restart never downgrades a bound commander to `model-required` and blocks dispatch.
export function createInspectAdapter({lookup,fail:failure=fail}){
  // Why a durable read produced no evidence is the one thing an operator cannot see from
  // the outside, and a silent `[]` looks exactly like "this session never chose a model".
  // Keep the recent attempts so `session-root-inspect` can explain the degradation.
  const diagnostics=[]
  const note=detail=>{try{diagnostics.push(detail);if(diagnostics.length>20)diagnostics.shift()}catch{/* diagnostics must not fail a read */}}
  // The stored log is the only authority for what this session chose. Read failures are
  // tolerated (the caller degrades to `model-required`), never guessed.
  const persistedEvents=async(persistence,id)=>{
    if(typeof persistence?.open!=='function'){note({step:'unavailable',id});return []}
    let handle
    try{
      handle=await persistence.open(id,'read')
      const slice=await handle.read(0)
      const events=Array.isArray(slice?.events)?slice.events:[]
      note({step:'events',id,count:events.length,eventState:slice?.eventState??null})
      return events
    }catch(error){note({step:'open',id,message:String(error?.message??error).slice(0,300)});return []}
    finally{
      try{await handle?.close?.()}catch{/* handle already gone */}
    }
  }
  const persisted=async id=>{
    try{
      const persistence=lookup('sessionPersistence')
      if(typeof persistence?.stat!=='function'){note({step:'no-persistence',id});return null}
      const row=await persistence.stat(id)
      if(!row?.header){note({step:'no-header',id});return null}
      return {meta:row.header,events:await persistedEvents(persistence,id)}
    }catch(error){note({step:'stat',id,message:String(error?.message??error).slice(0,300)});return null}
  }
  const adapter={async inspect(id,call={}){
    const controller=lookup('sessionController')
    if(typeof controller?.inspect==='function'){
      let live
      try{live=await controller.inspect(id,call.signal)}
      catch(error){
        const cold=await persisted(id)
        if(cold)return cold
        throw error
      }
      // An attached controller answers with control-plane events, but the model selection
      // this session actually chose lives in the durable log. Returning live events alone
      // meant a bound commander that HAD picked a model stayed `model-required` forever and
      // every dispatch failed with MODEL_REQUIRED, so the two slices are unioned: live first
      // for ordering, durable log for the evidence live never carries.
      const cold=await persisted(id)
      const liveEvents=Array.isArray(live?.events)?live.events:[]
      const durable=Array.isArray(cold?.events)?cold.events:[]
      if(!liveEvents.length){
        return cold?{...cold,meta:live?.meta??cold.meta}:live
      }
      if(!durable.length)return live
      return {...live,events:[...durable,...liveEvents],meta:live?.meta??cold?.meta}
    }
    const session=lookup('agents')?.get?.(id)?.session
    if(session?.header)return {meta:session.header,events:[]}
    const cold=await persisted(id)
    if(cold)return cold
    failure('SESSION_NOT_FOUND',404)
  }}
  adapter.diagnostics=diagnostics
  return adapter
}
// Owner-scope provisioning needs the full host boundary: `available`, `create` and
// `selectModel` as well as `inspect`. Composing inspect alone is what made
// `project-commanders-ensure` fail with `adapter.available is not a function`, so the
// authority always exposes the complete adapter surface and degrades to inspect-only
// (never to a guessed creation) when the host lacks the controller.
export function createComposedAdapter({lookup}){
  const inspect=createInspectAdapter({lookup})
  const host=createSessionRootAdapter({lookup})
  const adapter={
    available(){try{return host.available()===true}catch{return false}},
    inspect:(id,call={})=>inspect.inspect(id,call),
    create:(input,call={})=>host.create(input,call),
    selectModel:(input,call={})=>host.selectModel(input,call),
  }
  adapter.diagnostics=inspect.diagnostics
  return adapter
}
// Always open the single control-root authority. Pure reads never create or migrate it.
export function createRootAuthority({controlRoot,registry,lookup,authorizeWorkspace}) {
  async function use(write,run) {
    if(!controlRoot)fail('ROOT_SERVICE_UNAVAILABLE',503)
    const store=createSessionRootStore({root:controlRoot,readOnly:!write})
    const adapter=createComposedAdapter({lookup})
    try{return await run(store,createRootSessionService({registry,lookup,store,adapter,authorizeWorkspace}))}finally{store.close()}
  }
  return {
    // The binding table alone cannot answer "does this commander have a model": the stored
    // value is whatever the ensure operation recorded, and a session that picked a model
    // afterwards keeps reading as `model-required`. Ask the service, which resolves each
    // binding against live + durable evidence.
    inspect:workspaceId=>use(false,async(store,roots)=>{
      let live=null
      try{live=await roots.inspect({kind:'owner'},{...(workspaceId?{workspaceId}:{})})}catch{live=null}
      return {
        bindings:(live?.bindings??[]).length?live.bindings:store.listBindings().map(b=>({...b,modelState:store.modelStateFor(b.sessionId)})),
        slotRevisions:live?.slotRevisions??store.slotRevisions(workspaceId),
      }
    }),
    bound:({workspaceId,sessionId,revision},call={})=>use(false,async(store,roots)=>{
      const binding=store.bySession(sessionId)
      if(!binding)fail('ROLE_NOT_BOUND')
      if(binding.slot==='project-commander' ? binding.scope!==workspaceId : binding.slot!=='overall-commander'||binding.scope!=='*')fail('WORKSPACE_FORBIDDEN',403)
      const resolved=await roots.resolveBinding(binding.bindingId,revision??binding.revision,call)
      const fresh=createSessionRootStore({root:controlRoot,readOnly:true})
      try{
        const current=fresh.bySession(sessionId)
        if(!current || current.bindingId!==resolved.bindingId || current.revision!==resolved.revision)fail('BINDING_STALE')
      }finally{fresh.close()}
      return resolved
    }),
    bind:input=>use(true,(_store,roots)=>roots.bindRoot({kind:'owner'},input)),
    // Owner-scope session creation. Provisioning a project commander for another
    // workspace needs the same explicit model pin a human would use in the picker, so the
    // selection is required here instead of inherited from the host default.
    ensure:input=>use(true,(_store,roots)=>roots.ensureRoot({kind:'owner'},input)),
    unbind:input=>use(true,(_store,roots)=>roots.unbindRoot({kind:'owner'},input)),
    orgWrite:(action,envelope,input)=>use(true,async(store,roots)=>{
      store.reserve({actor:'org-owner',operationId:input.operationId,action,fingerprint:rootFingerprint({action,envelope}),input:envelope})
      return action==='org-bind'?roots.bindRoot({kind:'owner'},input):roots.unbindRoot({kind:'owner'},input)
    }),
  }
}
