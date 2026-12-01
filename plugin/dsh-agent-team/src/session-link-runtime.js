import {createLazySessionRootStore} from './session-root-store.js'
import {createRootSessionService} from './session-root-service.js'
import {createSessionDelivery} from './session-delivery.js'
import {createCommandMessageStore} from './command-message-store.js'
import {createCommandMessageService} from './command-message-service.js'
import {SESSION_LINK_ACTIONS,registerSessionLinkTools,validateSessionLinkInput,sessionLinkError} from './session-link-tools.js'
import {existsSync} from 'node:fs'
import {join} from 'node:path'

// The action table is the single source of truth: `model-catalog` carries no
// prefix, so a prefix-only test silently dropped it into the generic
// "不支持的操作" branch and the model list could never load.
export const isSessionLinkAction=action=>typeof action==='string' && (action.startsWith('session-root-') || action.startsWith('command-message-') || Object.hasOwn(SESSION_LINK_ACTIONS,action))
const fail=(code,status=503)=>{throw Object.assign(new Error(code),{code,status})}

export function createSessionLinkRuntime({lookup,registry,root,authorizeWorkspace,taskDispatch,batchAcceptance,projectBoard,dispatchEnabled=()=>false,loadTools = ()=>import('@deepseek-ai/dsh-tools')} = {}) {
  let rootStore,messageStore,roots,messages,registration,rootStorageError,messageStorageError,disposed=false
  // WB-NEXT-005 (c1 §2.6 / c3 §1.3): a pure read (inspect/list) against a root
  // whose database does not exist yet opens the READ-ONLY empty view instead of
  // materialising the directory/database. A write method upgrades to the
  // writable open (the only path that creates files).
  let messagesReadOnly=false
  const active=new Set(),lifetime=new AbortController()
  let toolState={available:false,registered:0,names:[],reason:'TOOLS_INITIALIZING'}
  function capabilities() {
    const host=lookup('sessionController')
    const modelReady=typeof lookup('llm')?.resolveCallConfig==='function' && typeof lookup('agentDefaultModel')?.currentSelection==='function'
    const available=!disposed && !rootStorageError && typeof registry?.get==='function' && typeof host?.inspect==='function'
    const messageAvailable=available && !messageStorageError
    const canCreate=available && modelReady && typeof host?.create==='function' && typeof host?.selectModel==='function'
    const canSend=messageAvailable && modelReady && typeof host?.prompt==='function'
    const reason=disposed?'DISPOSED':rootStorageError?'STORAGE_UNAVAILABLE':!available?'HOST_UNAVAILABLE':null
    return {contractVersion:1,
      roots:{available,inspect:available,create:canCreate,bind:available,reason:reason??(!modelReady?'MODEL_SERVICES_UNAVAILABLE':!canCreate?'CREATE_UNAVAILABLE':null)},
      messages:{available:messageAvailable,send:canSend,reply:canSend,inspect:messageAvailable,reconcile:messageAvailable,reason:reason??(messageStorageError?'STORAGE_UNAVAILABLE':!modelReady?'MODEL_SERVICES_UNAVAILABLE':!canSend?'DELIVERY_UNAVAILABLE':null)},
      taskDispatch:{available:!disposed&&!!taskDispatch&&dispatchEnabled(),status:!disposed&&!!taskDispatch,reconcile:!disposed&&!!taskDispatch,reason:disposed?'DISPOSED':!taskDispatch?'DELIVERY_UNAVAILABLE':!dispatchEnabled()?'DISPATCH_DISABLED':null},
      tools:{...toolState,names:[...toolState.names]},
      model:{explicitSelection:!disposed && modelReady && typeof host?.selectModel==='function',changesHostDefault:true,
        catalog:!disposed && typeof host?.modelCatalog==='function'},
      delivery:{atomicRevocation:false,executionTracking:false,executionDefault:'unknown',acceptedMeans:'admitted'}}
  }
  function services(which,method) {
    if (disposed) fail('DISPOSED')
    if (rootStorageError || (which==='messages' && messageStorageError)) fail('STORAGE_UNAVAILABLE')
    const readMethod = which==='roots' ? ['inspect','list'].includes(method) : method==='inspect'
    if (!roots) {
      try {
        if (roots) { try { rootStore?.close() } catch {} ; roots=undefined }
        rootStore=createLazySessionRootStore({root})
        roots=createRootSessionService({lookup,registry,store:rootStore,authorizeWorkspace})
      } catch(error) {
        rootStore?.close();rootStore=roots=undefined
        rootStorageError=error
        fail('STORAGE_UNAVAILABLE')
      }
    }
    if(which==='messages' && (!messages || (messagesReadOnly && !readMethod))){
      try {
        if (messages) { try { messageStore?.close() } catch {} ; messages=undefined }
        messagesReadOnly = readMethod && !existsSync(join(root,'.agent-team-command-messages','messages.sqlite3'))
        messageStore=createCommandMessageStore({root,readOnly:messagesReadOnly})
        messages=createCommandMessageService({store:messageStore,delivery:createSessionDelivery({lookup}),roots})
      } catch(error){
        messageStore?.close();messageStore=messages=undefined;messageStorageError=error
        fail('STORAGE_UNAVAILABLE')
      }
    }
    return {roots,messages}
  }
  async function execute(action,auth,input,call={}) {
    try {
      const spec=validateSessionLinkInput(action,input)
      if(disposed) fail('DISPOSED')
      if (['modelCheck','modelRepair'].includes(spec.method) && auth?.kind !== 'owner') fail('MANAGEMENT_FORBIDDEN',403)
      if (input.workspaceId !== undefined && spec.service !== 'batch' && spec.service !== 'board') {
        if (typeof authorizeWorkspace !== 'function') fail('WORKSPACE_AUTH_UNAVAILABLE')
        const operation = action === 'session-root-ensure' && input.mode === 'existing' || action === 'session-root-unbind' ? 'session-root-bind'
          : action === 'session-root-model-check' ? 'session-root-inspect' : action === 'session-root-model-repair' ? 'session-root-model-repair' : action
        await authorizeWorkspace(input.workspaceId,operation)
      }
      if(spec.service==='batch') {
        if (auth?.kind!=='session') fail('ASSOCIATION_FORBIDDEN',403)
        if (typeof batchAcceptance!=='function') fail('TRACKER_UNAVAILABLE')
        return batchAcceptance(action,auth,input,{signal:call.signal?AbortSignal.any([lifetime.signal,call.signal]):lifetime.signal})
      }
      if(spec.service==='board') {
        if (typeof projectBoard!=='function') fail('TRACKER_UNAVAILABLE')
        return {ok:true,data:await projectBoard(action,auth,input,{signal:call.signal?AbortSignal.any([lifetime.signal,call.signal]):lifetime.signal})}
      }
      if(spec.service==='dispatch') {
        if(typeof taskDispatch!=='function')fail('DELIVERY_UNAVAILABLE')
        return {ok:true,data:await taskDispatch(action,auth,input,{...call,signal:call.signal?AbortSignal.any([lifetime.signal,call.signal]):lifetime.signal})}
      }
      const caps=capabilities()
      // The model catalog only needs the host llm/sessionController seam, not the
      // root storage, so it stays readable even when bindings storage is broken.
      const enabled=action==='model-catalog' ? caps.model.catalog
        : spec.service==='roots' ? (action==='session-root-ensure' && input.mode==='new' ? caps.roots.create : caps.roots.inspect)
        : (['send','reply'].includes(spec.method)?caps.messages.send:caps.messages.inspect)
      if(!enabled) fail(action==='model-catalog'?'MODEL_CATALOG_UNAVAILABLE':spec.service==='roots'?caps.roots.reason??'HOST_UNAVAILABLE':caps.messages.reason??'HOST_UNAVAILABLE')
      const selected=services(spec.service,spec.method)[spec.service]
      const signal=call.signal?AbortSignal.any([lifetime.signal,call.signal]):lifetime.signal
      const data=await selected[spec.method](auth,input,{signal})
      return {ok:true,data}
    } catch(error) {return sessionLinkError(error)}
  }
  function run(action,auth,input,call) {
    const pending=execute(action,auth,input,call)
    active.add(pending);pending.finally(()=>active.delete(pending))
    return pending
  }
  async function request(body,call={}) {
    if (!body || typeof body!=='object' || Array.isArray(body)) return sessionLinkError(Object.assign(Error('INVALID_INPUT'),{code:'INVALID_INPUT',status:400}))
    if (body.contractVersion!==1) return sessionLinkError(Object.assign(Error('CONTRACT_VERSION_REQUIRED'),{code:'CONTRACT_VERSION_REQUIRED',status:400}))
    const {contractVersion,action,sourceBindingId,...input}=body
    if(sourceBindingId!==undefined && (typeof sourceBindingId!=='string'||!sourceBindingId.trim()||sourceBindingId.length>200)) return sessionLinkError(Object.assign(Error('INVALID_SOURCE_BINDING'),{code:'INVALID_SOURCE_BINDING',status:400}))
    return run(action,{kind:'owner',...(sourceBindingId===undefined?{}:{sourceBindingId})},input,call)
  }
  const ready=(async()=>{
    try {
      const tools=lookup('tools')
      if(typeof tools?.register!=='function') fail('TOOLS_UNAVAILABLE')
      if(typeof lookup('workingDirectory')?.get!=='function') fail('WORKING_DIRECTORY_UNAVAILABLE')
      const helper=await loadTools()
      if(disposed) return
      if(typeof helper?.defineTool!=='function') fail('TOOL_HELPER_UNAVAILABLE')
      registration=registerSessionLinkTools({tools,defineTool:helper.defineTool,lookup,registry,run})
      toolState={available:true,registered:registration.names.length,names:registration.names,reason:null}
    } catch(error) {
      toolState={available:false,registered:0,names:[],reason:error.code==='ERR_MODULE_NOT_FOUND'?'TOOL_HELPER_UNAVAILABLE':error.code??'TOOLS_REGISTRATION_FAILED'}
    }
  })()
  let closing
  function close() {
    if(closing) return closing
    disposed=true;lifetime.abort();registration?.close()
    toolState={available:false,registered:0,names:[],reason:'DISPOSED'}
    closing=(async()=>{
      await ready
      registration?.close()
      await Promise.allSettled([...active])
      rootStore?.close();messageStore?.close()
    })()
    return closing
  }
  return {capabilities,request,run,ready,close}
}
