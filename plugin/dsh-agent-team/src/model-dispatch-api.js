import {canonical,sha256,fail,validateChoice} from './model-dispatch-adapter.js'
const fields={catalog:['workspaceId','rootSessionId'],'task-source':['workspaceId','rootSessionId','taskRef'],prepare:['workspaceId','rootSessionId','taskRef','expectedTaskVersionToken','choice','requestId'],confirm:['previewId','previewHash','requestId','confirmed'],status:['dispatchId'],cancel:['dispatchId']}
export function createModelDispatchApi({store,adapter,authorize,readAuth,resolveContext,resolveDispatchPrompt,now=Date.now,ttlMs=300000,dispatchTimeoutMs=30000,signal=null,childStatus=null,startWorker=null,reportToCommander=null,}) {
 const fingerprint=x=>sha256(canonical(x))
 const normalizeExtra=value=>{if(value===undefined||value===null||value==='')return null;if(typeof value!=='string')fail('INVALID_FIELD',400);const text=value.trim();if(!text)return null;if(text.length>4000)fail('INVALID_FIELD',400);if(/[\u0000-\u0008\u000b\u000c\u000e-\u001f]/.test(text))fail('INVALID_FIELD',400);return text}
 const normalizeRole=value=>{if(value===undefined||value===null||value==='')return null;if(typeof value!=='string')fail('INVALID_FIELD',400);const role=value.trim();if(!role||role.length>60||/[\u0000-\u001f]/.test(role))fail('INVALID_FIELD',400);return role}
 async function authorized(input){const check=readAuth??authorize;if(!check||!(await check(input)))fail('OWNER_REQUIRED',403)}
 async function createCapabilities(input){return resolveContext(input)}
 async function source(input,c){return resolveDispatchPrompt({...c,taskRef:input.taskRef,role:input.role,promptExtra:input.promptExtra,templateVersion:'cli-worker-v4'})}
 const publicPreview=p=>{const {contextFingerprint,binding,...rest}=p;return {...rest,targetBinding:{workspaceId:p.workspaceId,rootSessionId:p.rootSessionId,taskRef:p.taskRef}}}
 async function boundPreview(p){if(!p)fail('PREVIEW_NOT_FOUND',404);await authorized(p)}
 return {async request(input){try{
  if(!input||typeof input!=='object'||Array.isArray(input)||JSON.stringify(input).length>65536||!fields[input.action])fail('INVALID_ACTION')
  // `role` is an optional identity field; absent means "no role bound".
  const optional={prepare:['role','promptExtra']}
  if(Object.keys(input).some(k=>k!=='action'&&!fields[input.action].includes(k)&&!(optional[input.action]||[]).includes(k)))fail('UNKNOWN_FIELD')
  for(const k of fields[input.action])if(!(k in input))fail('MISSING_FIELD')
  if(['prepare','confirm'].includes(input.action)&&(typeof input.requestId!=='string'||!input.requestId||input.requestId.length>200))fail('REQUEST_ID_REQUIRED')
  if(input.action==='catalog'){
   await authorized(input)
   return {ok:true,data:{...await adapter.catalog(),binding:{workspaceId:input.workspaceId,rootSessionId:input.rootSessionId},price:'unknown',supplierExecution:'unknown'}}
  }
  if(input.action==='task-source'){
   await authorized(input);const c=await createCapabilities(input),s=await source(input,c)
   return {ok:true,data:{taskVersionToken:s.taskVersionToken,templateVersion:s.templateVersion,sourceEvidence:s.sourceEvidence}}
  }
  if(input.action==='prepare'){
   const requested=validateChoice(input.choice);await authorized(input)
   const c=await createCapabilities(input),selection=await adapter.resolveSelection(requested)
   if(c.parentPolicy&&!c.parentPolicy.some(r=>r.provider===selection.provider&&r.model===selection.model))fail('ROUTE_NOT_ALLOWED',403)
   const role=normalizeRole(input.role)
   const promptExtra=normalizeExtra(input.promptExtra)
   const s=await source({...input,role,promptExtra},c)
   if(s.taskVersionToken!==input.expectedTaskVersionToken)fail('SOURCE_OR_TEMPLATE_CHANGED',409)
   const preview={catalogHash:adapter.catalog?sha256(JSON.stringify(await adapter.catalog())):null,workspaceId:input.workspaceId,rootSessionId:input.rootSessionId,taskRef:input.taskRef,role:role??null,promptExtra:promptExtra??null,slug:s.slug??null,reportPath:s.reportPath??null,selectionResolved:selection,selectionSource:'explicit',...s,contextFingerprint:c.fingerprint,binding:c.binding??{workspaceId:input.workspaceId,rootSessionId:input.rootSessionId},expiresAt:now()+ttlMs}
   return {ok:true,data:publicPreview(store.prepare(input.requestId,fingerprint(input),preview))}
  }
  if(input.action==='confirm'){
   if(input.confirmed!==true)fail('CONFIRM_REQUIRED')
   const p=store.get(input.previewId)
   await boundPreview(p)
   if(p.previewHash!==input.previewHash)fail('PREVIEW_HASH_MISMATCH',409)
   // Authorization precedes every handle lookup. Recovery deliberately bypasses
   // all creation-only dependencies, source reads, expiration and catalog RPCs.
   const prior=store.recover(p.previewId,input.requestId,fingerprint(input))
   if(prior)return {ok:true,data:prior}
   const c=await createCapabilities(p)
   if(c.fingerprint!==p.contextFingerprint||now()>p.expiresAt)fail('SOURCE_OR_TEMPLATE_CHANGED',409)
   const s=await source(p,c)
   for(const key of ['taskVersionToken','templateVersion','templateHash','promptText','promptHash'])if(s[key]!==p[key])fail('SOURCE_OR_TEMPLATE_CHANGED',409)
   if(p.promptHash!==`sha256:${sha256(Buffer.from(p.promptText,'utf8'))}`)fail('SOURCE_OR_TEMPLATE_CHANGED',409)
   if(adapter.catalog&&sha256(JSON.stringify(await adapter.catalog()))!==p.catalogHash)fail('SOURCE_OR_TEMPLATE_CHANGED',409)
   if(canonical(await adapter.resolveSelection(p.selectionResolved))!==canonical(p.selectionResolved))fail('SOURCE_OR_TEMPLATE_CHANGED',409)
   if((await createCapabilities(p)).fingerprint!==c.fingerprint)fail('BINDING_STALE',409)
   const {dispatch,created}=store.reserve(p.previewId,input.requestId,fingerprint(input))
   if(!created)return {ok:true,data:dispatch}
   if((await createCapabilities(p)).fingerprint!==c.fingerprint)fail('BINDING_STALE',409)
   let timedOut=false
   try{
    // The dispatch must be cancellable from BOTH sides: a client disconnect
    // (the caller-supplied `signal`) and an internal timeout. Promise.race
    // alone only settles the race - it does NOT stop the adapter, so the host
    // could keep creating the child session after the response had returned.
    // An internal controller is composed with the caller's signal so the
    // signal actually handed to adapter.dispatch is aborted on either path.
    const controller=new AbortController()
    const abort=reason=>{if(!controller.signal.aborted)controller.abort(reason)}
    if(signal){if(signal.aborted)abort(signal.reason);else signal.addEventListener('abort',()=>abort(signal.reason),{once:true})}
    let timer
    const beforeActivation=async()=>{
     try{
      controller.signal.throwIfAborted()
      if((await createCapabilities(p)).fingerprint!==c.fingerprint)fail('BINDING_STALE',409)
      controller.signal.throwIfAborted()
     }catch(error){error.activationAuthorizationRejected=true;throw error}
    }
    // Plan B: the worker is a TOP-LEVEL session (visible in the sidebar, with its own
    // task identity), not a subagent of the commander. startWorker creates and prompts
    // it; the subagent path below remains only as a fallback for isolated tests.
    if(typeof startWorker==='function'){
     const workerSessionId=`session-${dispatch.childId}`
     const worker=await startWorker({workspaceId:p.workspaceId,sessionId:workerSessionId,prompt:p.promptText,selection:p.selectionResolved,requestId:input.requestId,role:p.role??null})
     const actual=worker?.sessionId??workerSessionId
     if(controller.signal.aborted)return {ok:true,data:store.get(dispatch.dispatchId)}
     const accepted=store.update(dispatch.dispatchId,{status:'accepted',childId:actual,workerKind:'root-session',role:p.role??null,roleBound:worker?.roleBound===true,roleError:worker?.roleError??null,slug:p.slug??null,reportPath:p.reportPath??null})
     return {ok:true,data:accepted}
    }
    const result=await Promise.race([adapter.dispatch({parent:c.parent,cwd:c.cwd,prompt:p.promptText,selection:p.selectionResolved,childId:dispatch.childId,maxDepth:c.maxDepth,label:'model-dispatch:'+String(p.taskRef?.taskId??'task').slice(0,80),signal:controller.signal,beforeActivation}),new Promise((_,reject)=>{timer=setTimeout(()=>{timedOut=true;abort(new Error('dispatch timeout'));reject(Object.assign(new Error('dispatch timeout'),{code:'DISPATCH_TIMEOUT'}))},dispatchTimeoutMs)})]).finally(()=>clearTimeout(timer))
    if(result?.childId!==dispatch.childId)throw new Error('child mismatch')
    // A cancelled dispatch must never be recorded as `accepted`. The adapter
    // may still resolve with the pre-reserved childId after the abort (that is
    // what a host that observes the cancellation and returns a receipt does),
    // and the childId check alone would then record a delivery that was
    // explicitly cancelled.
    if(controller.signal.aborted)return {ok:true,data:store.get(dispatch.dispatchId)}
    return {ok:true,data:store.update(dispatch.dispatchId,{status:'accepted'})}
   }catch(error){if(error.activationAuthorizationRejected)throw error
    // A failed activation must not vanish into `unknown`: record the concrete code so the
    // operator (and the harness log) can tell a model/backend failure from a timeout.
    const code=typeof error?.code==='string'&&error.code?error.code:(timedOut?'DISPATCH_TIMEOUT':'ACTIVATION_FAILED')
    const message=(typeof error?.message==='string'?error.message:String(error)).slice(0,300)
    try{console.warn(`[dsh-agent-team] model dispatch failed dispatchId=${dispatch.dispatchId} code=${code} message=${message}`)}catch{}
    // Occupancy is kept after a failure on purpose: a timed-out activation can still
    // create a child on the host. The operator releases it explicitly (cancel) or the
    // status query releases it once the host proves the child is absent.
    return {ok:true,data:store.update(dispatch.dispatchId,{status:'failed',errorCode:code,errorMessage:message})}
   }
  }
  if(input.action==='cancel'){
   const d=store.get(input.dispatchId)
   if(!d){await authorized(input);fail('DISPATCH_NOT_FOUND',404)}
   await boundPreview(store.get(d.previewId))
   const data=store.release?store.release(d.dispatchId):store.update(d.dispatchId,{status:'failed',errorCode:'OPERATOR_ABANDONED'})
   return {ok:true,data:{...data,supplierExecution:'unknown'}}
  }
  if(input.action==='status'){
   const d=store.get(input.dispatchId)
   // Do not reveal whether a handle exists to unauthorized callers.
   if(!d){await authorized(input);fail('DISPATCH_NOT_FOUND',404)}
   await boundPreview(store.get(d.previewId))
   // `unknown` is not a verdict: ask the host whether the reserved child actually exists.
   let hostChild='unknown'
   try{if(typeof childStatus==='function')hostChild=await childStatus(d.childId)}catch{hostChild='unknown'}
   const patch={}
   if(d.status!=='accepted'&&d.status!=='failed'){
    if(hostChild==='present')patch.status='accepted'
    else if(hostChild==='absent'){patch.status='failed';patch.errorCode='CHILD_NOT_FOUND'}
   }
   const data=Object.keys(patch).length?store.update(d.dispatchId,patch):d
   if(data.status==='failed'){try{store.release?.(d.dispatchId)}catch{ /* occupancy cleanup is best effort */ }}
   let current=store.get(d.dispatchId)??data
   // Report once the worker has finished (turn/end) and has not reported yet.
   if(current.status==='accepted'&&!current.reportDeliveredAt&&typeof reportToCommander==='function'){
    try{
     const outcome=await reportToCommander({dispatchId:current.dispatchId,sessionId:current.childId,role:current.role??null,commanderSessionId:(store.get(d.previewId)?.binding?.rootSessionId??null)})
     if(outcome?.delivered)current=store.update(current.dispatchId,{reportDeliveredAt:Date.now()})
     else if(outcome?.reason)current={...current,reportReason:outcome.reason}
    }catch{ /* reporting is best effort and never blocks status */ }
   }
   return {ok:true,data:{...current,hostRequestModel:null,verificationStatus:'unavailable',supplierExecution:'unknown',hostChild}}
  }
 }catch(error){
  const codes=['ROLE_NOT_BOUND','BINDING_STALE','BINDING_NOT_FOUND','MODEL_REQUIRED','SESSION_ARCHIVED','WORKSPACE_FORBIDDEN','ROOT_REQUIRED','ROOT_SERVICE_UNAVAILABLE','STORAGE_UNAVAILABLE','SCHEMA_UNSUPPORTED','PARENT_NOT_LIVE','DEPTH_UNAVAILABLE','BINDING_REQUIRED','INVALID_ACTION','INVALID_FIELD','UNKNOWN_FIELD','MISSING_FIELD','REQUEST_ID_REQUIRED','OWNER_REQUIRED','CHOICE_REQUIRED','ROUTE_NOT_ALLOWED','SOURCE_OR_TEMPLATE_CHANGED','PREVIEW_NOT_FOUND','PREVIEW_HASH_MISMATCH','CONFIRM_REQUIRED','REQUEST_ID_CONFLICT','DISPATCH_NOT_FOUND','PENDING_DISPATCH_EXISTS','DISPATCH_DISABLED','BACKEND_UNAVAILABLE','TASK_BINDING_UNAVAILABLE']
  const code=codes.includes(error.code)?error.code:'DISPATCH_UNAVAILABLE'
  return {ok:false,status:error.status??503,error:{code,message:'Model dispatch request rejected',...(Number.isSafeInteger(error.currentRevision)?{currentRevision:error.currentRevision}:{}),...(code==='PENDING_DISPATCH_EXISTS'?{dispatchId:error.dispatchId}:{})}}
 }}}
}
