import {realpath,stat} from 'node:fs/promises'
import {samePath} from './core.js'

// `tool:null` marks an operator-only action that the UI needs but a model session
// must not gain a new tool for: it validates and routes through the same action
// table, yet registerSessionLinkTools() skips it.
export const SESSION_LINK_ACTIONS = Object.freeze({
  'session-root-ensure':{service:'roots',method:'ensureRoot',tool:'session_root_ensure',keys:['operationId','workspaceId','mode','sessionId','title','agentPreset','modelPolicy','selection'],required:['operationId','workspaceId','mode','modelPolicy']},
  'session-root-bind':{service:'roots',method:'bindRoot',tool:'session_root_bind',keys:['operationId','workspaceId','slot','sessionId','expectedRevision','deliverIdentity'],required:['operationId','workspaceId','slot','sessionId','expectedRevision']},
  'session-root-unbind':{service:'roots',method:'unbindRoot',tool:null,keys:['operationId','workspaceId','slot','sessionId','bindingId','expectedRevision'],required:['operationId','workspaceId','slot','sessionId','bindingId','expectedRevision']},
  'session-root-inspect':{service:'roots',method:'inspect',tool:'session_root_inspect',keys:['operationId','bindingId','workspaceId'],required:[]},
  'session-root-abandon':{service:'roots',method:'abandonRoot',tool:null,keys:['operationId','workspaceId'],required:['operationId']},
  'session-root-list':{service:'roots',method:'list',tool:null,keys:['workspaceId'],required:['workspaceId']},
  'model-catalog':{service:'roots',method:'catalog',tool:'model_catalog',keys:['workspaceId'],required:['workspaceId']},
  'session-root-model-check':{service:'roots',method:'modelCheck',tool:null,keys:['workspaceId','sessionId'],required:['workspaceId','sessionId']},
  'session-root-model-repair':{service:'roots',method:'modelRepair',tool:null,keys:['workspaceId','sessionId','operationId','selection'],required:['workspaceId','sessionId','operationId','selection']},
  'command-message-send':{service:'messages',method:'send',tool:'command_message_send',keys:['requestId','targetBindingId','expectedRevision','body','conversationId','kind'],required:['requestId','targetBindingId','expectedRevision','body']},
  'command-message-reply':{service:'messages',method:'reply',tool:'command_message_reply',keys:['requestId','replyToMessageId','body'],required:['requestId','replyToMessageId','body']},
  'command-message-inspect':{service:'messages',method:'inspect',tool:'command_message_inspect',keys:['messageId','conversationId','limit'],required:[]},
  'command-message-reconcile':{service:'messages',method:'reconcile',tool:'command_message_reconcile',keys:['messageId'],required:['messageId']},
  'command-message-review':{service:'messages',method:'review',tool:null,keys:['messageId','decision','note'],required:['messageId','decision']},
  'batch-accept-reconcile':{service:'batch',tool:'batch_accept_reconcile',keys:['batchId','targetId','requestId','takeover'],required:['batchId','targetId']},
  'batch-accept-target':{service:'batch',tool:'batch_accept_target',keys:['requestId','batchId','targetId','expectedRevision','taskRef','createTask'],required:['requestId','batchId','targetId','expectedRevision']},
  'task-dispatch':{service:'dispatch',tool:'task_dispatch',keys:['workspaceId','operationId','target','text','taskRef','confirmed','clientTimeZone'],required:['workspaceId','operationId','target','text','confirmed']},
  'task-dispatch-status':{service:'dispatch',tool:'task_dispatch_status',keys:['workspaceId','operationId'],required:['workspaceId','operationId']},
  'task-dispatch-reconcile':{service:'dispatch',tool:'task_dispatch_reconcile',keys:['workspaceId','operationId'],required:['workspaceId','operationId']},
})
const failure = (code,status = 400) => Object.assign(new Error(code),{code,status})
export function sessionLinkError(error) {
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : 500
  return {ok:false,error:{code:error?.code ?? 'SESSION_LINK_FAILED',message:String(error?.message ?? '会话服务不可用').slice(0,500),...(Number.isSafeInteger(error?.currentRevision)?{currentRevision:error.currentRevision}:{})},status}
}
export function validateSessionLinkInput(action,input) {
  const spec=SESSION_LINK_ACTIONS[action]
  if (!spec) throw failure('UNKNOWN_ACTION')
  if (!input || typeof input!=='object' || Array.isArray(input)
    || Object.keys(input).some(key=>!spec.keys.includes(key))) throw failure('INVALID_INPUT')
  if (spec.required.some(key=>!Object.hasOwn(input,key))) throw failure('INVALID_INPUT')
  return spec
}

// Only scheduler-owned execution context is admitted here. JSON args never reach Auth.
export async function sessionAuthFromExecution(exec,lookup,registry) {
  const agent=exec?.agent,header=agent?.session?.header
  if (!agent || typeof agent.id!=='string' || header?.id!==agent.id) throw failure('IDENTITY_REQUIRED',403)
  if (header.origin==='subagent' || header.parentSession!==undefined) throw failure('ROOT_REQUIRED',403)
  const live=lookup('agents')
  if (typeof live?.get==='function' && live.get(agent.id)!==agent) throw failure('IDENTITY_REQUIRED',403)
  if ((registry.archivedSessionIds??[]).includes(agent.id)) throw failure('SESSION_ARCHIVED',403)
  const directory=lookup('workingDirectory')
  if (typeof directory?.get!=='function') throw failure('WORKING_DIRECTORY_UNAVAILABLE',503)
  const cwd=await directory.get(agent.session)
  let originalPath,currentPath
  try {
    originalPath=await realpath(header.cwd);currentPath=await realpath(cwd)
    if (!(await stat(currentPath)).isDirectory()) throw Error('not a directory')
  } catch {throw failure('IDENTITY_REQUIRED',403)}
  let member=false
  for (const workspace of registry.list?.()??[]) {
    if (!(workspace.sessionIds??[]).includes(agent.id)) continue
    try {if (samePath(await realpath(workspace.path),originalPath)) {member=true;break}} catch { /* invalid registered path */ }
  }
  if (!member) throw failure('WORKSPACE_FORBIDDEN',403)
  return {kind:'session',sessionId:agent.id,cwd:currentPath,originalCwd:originalPath}
}

export function registerSessionLinkTools({tools,defineTool,lookup,registry,run}) {
  const removers=[]
  const stop=()=>{for (const remove of removers.splice(0).reverse()) {try {remove()} catch { /* finish other registrations */ }}}
  try {
    for (const [action,spec] of Object.entries(SESSION_LINK_ACTIONS)) {
      // Operator-only actions carry tool:null and must not widen the model's toolset.
      if (!spec.tool) continue
      const parameters={}
      for (const key of spec.keys) {
        parameters[key]=key==='selection' ? {type:'object',additionalProperties:false,properties:{provider:{type:'string',required:true},model:{type:'string',required:true},reasoningEffort:{type:'string'}}}
          : key==='target' ? {type:'object',additionalProperties:false,properties:{kind:{type:'string',required:true},bindingId:{type:'string'},expectedRevision:{type:'number'},rootSessionId:{type:'string'},parentSessionId:{type:'string'},childSessionId:{type:'string'},sessionId:{type:'string'}}}
          : key==='taskRef' ? {type:'object',additionalProperties:false,properties:Object.fromEntries(['workspaceId','workspaceKey','projectId','missionId','missionGeneration','taskEntityId','taskGeneration','legacySlug','taskId'].map(name=>[name,{type:'string'}]))}
          : key==='createTask' ? {type:'object',additionalProperties:false,properties:Object.fromEntries(['workspaceKey','missionId','missionGeneration','taskId','title','team','role','acceptance','description','dependsOn'].map(name=>[name,{type:'string',...(!['description','dependsOn'].includes(name)?{required:true}:{})}]))}
          : ['confirmed','takeover'].includes(key) ? {type:'boolean'}
          : {type:['expectedRevision','limit'].includes(key)?'number':'string'}
        if (spec.required.includes(key)) parameters[key].required=true
      }
      const definition=defineTool({
        name:spec.tool,
        description:spec.service==='roots' ? '管理或查询已登记工作区的普通根会话。新建显式选模会保存宿主默认模型；绑定需要授权。'
          : spec.service==='dispatch' ? '持久登记、下发或查证原任务指令。confirmed:true 才真实投递；unknown 只能按原 operationId 查证，禁止新 ID 重投。accepted 不代表验收。'
          : spec.service==='batch' ? '由当前项目指挥接单，新建账本任务或关联已有稳定任务引用。'
          : '向已绑定普通会话发送或查询持久消息。accepted仅表示接收；unknown不得自动重发。',
        parameters,
        output:{schema:{type:'string'},render:(_args,value)=>[{type:'text',text:value}]},
        async execute(args,exec) {
          try {
            validateSessionLinkInput(action,args)
            const auth=await sessionAuthFromExecution(exec,lookup,registry)
            return JSON.stringify(await run(action,auth,args,{signal:exec.signal}))
          } catch(error) {return JSON.stringify(sessionLinkError(error))}
        },
      })
      const unregister=tools.register(definition)
      if (typeof unregister!=='function') throw failure('TOOLS_LIFECYCLE_UNAVAILABLE',503)
      removers.push(unregister)
    }
  } catch(error) {stop();throw error}
  return {names:Object.values(SESSION_LINK_ACTIONS).map(spec=>spec.tool).filter(Boolean),close:stop}
}
