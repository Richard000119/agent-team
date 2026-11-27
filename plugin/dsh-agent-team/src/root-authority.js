import {createSessionRootStore,rootFingerprint} from './session-root-store.js'
import {createRootSessionService} from './session-root-service.js'
import {createSessionRootAdapter} from './session-root-adapter.js'
import {createDurableInspectAdapter} from './session-inspect-durable.js'

const fail=(code,status=409)=>{throw Object.assign(Error(code),{code,status})}
// The durable union lives in `session-inspect-durable.js` so every root-service
// construction site shares it; this wrapper keeps the historical name and error status.
export const createInspectAdapter = ({lookup, fail: failure = fail} = {}) => createDurableInspectAdapter({lookup, fail: failure})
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
