import {createHash} from 'node:crypto'
import {canonical} from './model-dispatch-adapter.js'
import {identitySlotOf, withIdentity} from './identity-prompts.js'

const fail = (code,status=400,message=code) => {throw Object.assign(Error(message),{code,status})}
const hash = value => createHash('sha256').update(value).digest('hex')
const object = value => value && typeof value === 'object' && !Array.isArray(value)
const field = (value, max=200) => {
  if(typeof value!=='string'||!value.trim()||value.length>max)fail('INVALID_FIELD')
  return value
}
const shape = (value, keys) => {if(!object(value)||Object.keys(value).some(key=>!keys.includes(key)))fail('UNKNOWN_FIELD')}
const targetKeys = {
  // `auto` carries no identity by design: the route resolves the project commander of the
  // dispatch workspace itself, so a stale client pick cannot target the wrong workspace.
  auto:['kind'],
  commander:['kind','bindingId','expectedRevision'],
  member:['kind','rootSessionId','parentSessionId','childSessionId'],
  session:['kind','sessionId'],
}
export function validateDispatchInput(action, input) {
  if(action==='task-dispatch') {
    shape(input,['workspaceId','operationId','target','text','taskRef','confirmed','clientTimeZone','expectedBoardRevision'])
    if(input.confirmed!==true)fail('CONFIRM_REQUIRED')
    const keys=targetKeys[input.target?.kind]
    if(!keys)fail('INVALID_FIELD')
    shape(input.target,keys)
    for(const key of keys.filter(key=>key!=='kind')) {
      if(key==='expectedRevision') {if(!Number.isSafeInteger(input.target[key])||input.target[key]<1)fail('BINDING_STALE',409)}
      else field(input.target[key])
    }
    field(input.text,30000)
    if(input.clientTimeZone!==undefined)field(input.clientTimeZone,100)
    if(input.expectedBoardRevision!==undefined)field(input.expectedBoardRevision,64)
    if(input.taskRef!==undefined) {
      shape(input.taskRef,['workspaceId','workspaceKey','projectId','missionId','missionGeneration','taskEntityId','taskGeneration','legacySlug','taskId'])
      for(const key of ['workspaceId','workspaceKey','missionId','missionGeneration','taskEntityId','taskGeneration','taskId'])field(input.taskRef[key])
      for(const key of ['projectId','legacySlug'])if(input.taskRef[key]!==undefined)field(input.taskRef[key])
      if(input.taskRef.workspaceId!==input.workspaceId)fail('TASK_BINDING_UNAVAILABLE',409)
    }
  } else if(['task-dispatch-status','task-dispatch-reconcile'].includes(action))shape(input,['workspaceId','operationId'])
  else fail('INVALID_ACTION')
  field(input.workspaceId);field(input.operationId)
}

/** One durable dispatch pipeline for owner HTTP, session tools and legacy facades.
 * resolveContext owns workspace capability/initialization and per-root stores;
 * authorizeTarget/Read are trusted backend callbacks, never supplied by JSON.
 */
export function createTaskDispatchService({resolveContext,authorizeTarget,authorizeRead,validateTaskRef,checkFreshness,delivery,memberPrompt,timeoutMs=30000}) {
  const active=new Set(),lifetime=new AbortController()
  let closed=false
  function response(context,command,replayed=false) {
    const outcome=context.stores.outcomes.describe({workspaceId:command.workspaceId,requestId:command.operationId??command.requestId})
    // submitted may belong to a live process or to a crashed one. Neither a
    // replay nor a query can prove which, and neither may acquire delivery.
    const status=command.status==='submitted'?'unknown':command.status
    return {ok:true,command:{...command,status},outcome,delivery:command.delivery??{status,accepted:status==='accepted'},
      replayed,notice:status==='unknown'?'下发结果未核实；仅按原 operationId 查证，不会自动重发。':'宿主接收不代表回合完成或任务验收。'}
  }
  async function execute(action,auth,input,call={}) {
    validateDispatchInput(action,input)
    if(closed)fail('DISPOSED',503)
    const signal=call.signal?AbortSignal.any([lifetime.signal,call.signal]):lifetime.signal
    const context=await resolveContext(input.workspaceId,action,call)
    const {manager,outcomes}=context.stores
    await authorizeRead(auth,context,null,{signal})
    const existing=await manager.findCommand(input.workspaceId,input.operationId)
    if(action!=='task-dispatch') {
      if(!existing)fail('OPERATION_NOT_FOUND',404)
      await authorizeRead(auth,context,existing,{signal})
      let command=existing
      if(action==='task-dispatch-reconcile'&&['submitted','unknown'].includes(command.status)) {
        // Evidence inspection uses only the ORIGINAL durable route and rpc id.
        let evidence
        try{evidence=await delivery.evidence({sessionId:command.deliveryTarget.sessionId,requestId:command.operationId,signal})}catch{/* absence stays unknown */}
        if(evidence?.accepted===true&&evidence.sessionId===command.deliveryTarget.sessionId&&evidence.requestId===command.operationId) {
          command=await manager.finishDelivery(command.id,{status:'accepted',delivery:{status:'accepted',accepted:true,evidence},receipt:{accepted:true,evidence}})
        }
      }
      return response(context,command,true)
    }
    const fingerprint=hash(canonical({workspaceId:input.workspaceId,target:input.target,text:input.text,taskRef:input.taskRef??null,...(call.intent?{intent:call.intent}:{})}))
    if(existing) {
      await authorizeRead(auth,context,existing,{signal})
      if(existing.fingerprint!==fingerprint)fail('REQUEST_ID_CONFLICT',409)
      return response(context,existing,true)
    }
    const target=await authorizeTarget(auth,context,input.target,{signal})
    const taskIdentity=input.taskRef
      ?await validateTaskRef(context,input.taskRef,target,{signal})
      :{workspaceId:input.workspaceId,projectId:context.identity?.projectId??null,missionId:null,missionGeneration:null,taskEntityId:null,taskGeneration:null,legacySlug:'',taskId:'',unknownReason:'IDENTITY_UNKNOWN'}
    if (typeof checkFreshness === 'function') {
      await checkFreshness({ auth, context, input, target, taskIdentity, signal })
    }
    const textHash=hash(input.text)
    const reserved=await manager.reserve({...call.intent,workspaceId:input.workspaceId,operationId:input.operationId,requestId:input.operationId,
      target:input.target,deliveryTarget:target,text:input.text,textHash,fingerprint,taskIdentity,
      actor:auth.kind==='owner'?{kind:'owner'}:{kind:'session',sessionId:auth.sessionId},delivery:{status:'reserved',accepted:false}})
    if(reserved.existing) {
      // Another caller may have won the reservation after our first read.
      // Apply the same record-level read gate as the ordinary replay path.
      await authorizeRead(auth,context,reserved.command,{signal})
      return response(context,reserved.command,true)
    }
    let command=reserved.command
    let prepareDispatch
    try {
      if(typeof outcomes.registerDurable!=='function')fail('STORAGE_UNAVAILABLE',503)
      await outcomes.registerDurable({workspaceId:input.workspaceId,requestId:input.operationId,commandId:command.id,
        childSessionId:target.sessionId,parentSessionId:target.parentSessionId??null,
        callerSessionId:auth.kind==='session'&&typeof auth.sessionId==='string'?auth.sessionId:null,
        targetSlot:typeof target.slot==='string'&&target.slot?target.slot:null,
        textHash,taskIdentity})
      // Async persistence is a rebind/cancellation window: re-authorize the
      // original route immediately before touching the host.
      const fresh=await authorizeTarget(auth,context,input.target,{signal})
      if(canonical(fresh)!==canonical(target))fail('BINDING_STALE',409)
      prepareDispatch=async()=>{
        const gates=[]
        if(target.recheckAuthorization)gates.push(await target.recheckAuthorization())
        if(fresh.recheckAuthorization)gates.push(await fresh.recheckAuthorization())
        return ()=>{
          for(const gate of gates)gate?.()
          if(signal.aborted)fail('DELIVERY_ABORTED_BEFORE_DISPATCH',409)
        }
      }
      // Complete asynchronous model revalidation before entering the delivery
      // scheduler. The returned gate is purely synchronous at the host edge.
      const finalGate=await prepareDispatch()
      finalGate()
    } catch(error) {
      error.command=await manager.finishDelivery(command.id,{status:'rejected',delivery:{status:'rejected',accepted:false,failureCode:error.code??'STORAGE_UNAVAILABLE'},error:{code:error.code??'STORAGE_UNAVAILABLE',message:error.message}})
      throw error
    }
    let result
    // Identity travels ONLY with the FIRST instruction delivered to a (sessionId, slot)
    // pair. Subsequent dispatches to the same session & slot send the raw task body
    // directly, saving tokens and keeping the conversation clean.
    const slotKey = typeof target.slot === 'string' && target.slot ? target.slot : identitySlotOf(input.target?.kind)
    const roleName = slotKey.startsWith('role:') ? slotKey.slice(5)
      : (typeof input.target?.role === 'string' ? input.target.role : null)
    let identityAlreadyDelivered = false
    try {
      const priorCommands = typeof manager.commands === 'function' ? await manager.commands() : []
      identityAlreadyDelivered = Array.isArray(priorCommands) && priorCommands.some(row => {
        if (!row || row.id === command.id || row.status !== 'accepted') return false
        if (row.deliveryTarget?.sessionId !== target.sessionId) return false
        const priorSlot = typeof row.deliveryTarget?.slot === 'string' && row.deliveryTarget.slot
          ? row.deliveryTarget.slot
          : identitySlotOf(row.target?.kind)
        return priorSlot === slotKey
      })
    } catch { /* best effort: fall back to attaching identity */ }
    const deliveryText = identityAlreadyDelivered
      ? input.text
      : withIdentity(input.text,{slot:slotKey,vars:{
          workspaceId:input.workspaceId,
          workspaceTitle:context?.title??context?.canonicalRoot??input.workspaceId,
          workspacePath:context?.canonicalRoot??input.workspaceId,
          roleName,
          slug:taskIdentity?.legacySlug||null,
          taskId:input.taskRef?.taskId??null,
        }})
    if(target.mechanism==='session-controller-prompt') {
      try{result=await delivery.deliver({requestId:input.operationId,sessionId:target.sessionId,text:deliveryText,signal,prepareDispatch})}
      catch(error){result={status:'unknown',accepted:false,failureCode:'DELIVERY_EXCEPTION',failureMessage:error.message}}
    } else {
      const controller=new AbortController()
      const forward=()=>controller.abort(signal.reason)
      signal.addEventListener('abort',forward,{once:true})
      if(signal.aborted)forward()
      let timer,onAbort
      let invoked=false
      try {
        const resultHost=await Promise.race([
          Promise.resolve().then(async()=>{
            controller.signal.throwIfAborted()
            if(typeof memberPrompt!=='function')fail('DELIVERY_UNAVAILABLE',503)
            const finalGate=await prepareDispatch()
            finalGate()
            controller.signal.throwIfAborted()
            invoked=true
            return memberPrompt({parentSessionId:target.parentSessionId,childSessionId:target.sessionId,requestId:input.operationId,
              mode:'continuable',delivery:call.intent?.delivery==='steer'?'steer':'queue',content:[{type:'text',text:deliveryText}],clientTimeZone:input.clientTimeZone},controller.signal)
          }),
          new Promise((_,reject)=>{onAbort=()=>reject(Error('delivery aborted'));controller.signal.addEventListener('abort',onAbort,{once:true});timer=setTimeout(()=>controller.abort(Error('delivery timeout')),timeoutMs)}),
        ])
        const admitted=!controller.signal.aborted&&(resultHost?.accepted===true||typeof resultHost?.messageId==='string')
        result={status:admitted?'accepted':'unknown',accepted:admitted,receipt:resultHost}
      } catch(error){result={status:invoked?'unknown':'rejected',accepted:false,failureCode:invoked?'DELIVERY_EXCEPTION':error.code??'DELIVERY_ABORTED_BEFORE_DISPATCH',failureMessage:error.message}}
      finally{clearTimeout(timer);signal.removeEventListener('abort',forward);if(onAbort)controller.signal.removeEventListener('abort',onAbort)}
    }
    if(!['accepted','rejected','unknown'].includes(result?.status))result={status:'unknown',accepted:false}
    try {
      command=await manager.finishDelivery(command.id,{status:result.status,delivery:result,receipt:{accepted:result.status==='accepted',recordedAt:new Date().toISOString(),...(result.receipt?{host:result.receipt}:{})}})
    } catch(error) {
      // The reservation still prevents re-delivery, including in another process.
      command={...command,status:'unknown',delivery:{status:'unknown',accepted:false,failureCode:'DELIVERY_PERSISTENCE_UNKNOWN'},error:{code:'DELIVERY_PERSISTENCE_UNKNOWN',message:error.message}}
    }
    return response(context,command)
  }
  function request(...args){const task=execute(...args);active.add(task);task.then(()=>active.delete(task),()=>active.delete(task));return task}
  async function close(){closed=true;lifetime.abort();await Promise.allSettled([...active])}
  return {request,close}
}
