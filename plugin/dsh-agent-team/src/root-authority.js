import {createSessionRootStore,rootFingerprint} from './session-root-store.js'
import {createRootSessionService} from './session-root-service.js'

const fail=(code,status=409)=>{throw Object.assign(Error(code),{code,status})}
// Always open the single control-root authority. Pure reads never create or migrate it.
export function createRootAuthority({controlRoot,registry,lookup,authorizeWorkspace}) {
  async function use(write,run) {
    if(!controlRoot)fail('ROOT_SERVICE_UNAVAILABLE',503)
    const store=createSessionRootStore({root:controlRoot,readOnly:!write})
    const adapter={async inspect(id,call={}){
      if(typeof lookup('sessionController')?.inspect==='function')return lookup('sessionController').inspect(id,call.signal)
      const session=lookup('agents')?.get?.(id)?.session
      if(!session?.header)fail('SESSION_NOT_FOUND',404)
      return {meta:session.header,events:[]}
    }}
    try{return await run(store,createRootSessionService({registry,lookup,store,adapter,authorizeWorkspace}))}finally{store.close()}
  }
  return {
    inspect:workspaceId=>use(false,(store)=>({bindings:store.listBindings().map(b=>({...b,modelState:store.modelStateFor(b.sessionId)})),slotRevisions:store.slotRevisions(workspaceId)})),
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
    unbind:input=>use(true,(_store,roots)=>roots.unbindRoot({kind:'owner'},input)),
    orgWrite:(action,envelope,input)=>use(true,async(store,roots)=>{
      store.reserve({actor:'org-owner',operationId:input.operationId,action,fingerprint:rootFingerprint({action,envelope}),input:envelope})
      return action==='org-bind'?roots.bindRoot({kind:'owner'},input):roots.unbindRoot({kind:'owner'},input)
    }),
  }
}
