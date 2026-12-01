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
  // P1 只读共享批次看板：项目指挥与本工作区绑定角色（role:*）可读本工作区范围的批次与进展。
  'batch-list':{service:'batch',tool:'batch_list_read',keys:['workspaceId'],required:[]},
  'batch-board':{service:'batch',tool:'batch_board_read',keys:['batchId'],required:['batchId']},
  // P0-4：交付与独审必须从会话主体发起，否则登记授权在生产不可达（契约 §7.1）。
  'task-submit':{service:'batch',tool:'batch_task_submit',keys:['requestId','batchId','targetId','expectedRevision','summary','artifacts'],required:['requestId','batchId','targetId','expectedRevision','summary']},
  'task-review':{service:'batch',tool:'batch_task_review',keys:['requestId','batchId','targetId','expectedRevision','submissionId','decision','feedback'],required:['requestId','batchId','targetId','expectedRevision','submissionId','decision']},
  'batch-report-target':{service:'batch',tool:'batch_report_target',keys:['requestId','batchId','targetId','expectedRevision','submissionId','reviewId','reportPath','reportRevision','leftovers'],required:['requestId','batchId','targetId','expectedRevision','submissionId','reviewId','reportPath']},
  // 登记与汇总属于 owner 管理面，只留给工作台/owner，不注册成模型工具。
  'principal-register':{service:'batch',tool:null,keys:['requestId','principalKey','label','workspaceId','roles','identitySource','sessionId','note'],required:['requestId','principalKey','label','workspaceId','roles']},
  'principal-revoke':{service:'batch',tool:null,keys:['requestId','principalKey','reason'],required:['requestId','principalKey']},
  'batch-summary':{service:'batch',tool:null,keys:['batchId','requestId'],required:['batchId','requestId']},
  // 共享项目任务板（只读）与阶段进展上报（写入）：项目指挥与本工作区所有角色均可使用。
  'project-board':{service:'board',method:'read',tool:'project_board_read',keys:['workspaceId','slug','taskId','includeHistory'],required:[]},
  'task-progress':{service:'board',method:'progress',tool:'task_progress_update',keys:['workspaceId','slug','taskId','stage','note','percent','artifactPaths'],required:['slug','taskId','note']},
  'task-dispatch':{service:'dispatch',tool:'task_dispatch',keys:['workspaceId','operationId','target','text','taskRef','confirmed','clientTimeZone','expectedBoardRevision'],required:['workspaceId','operationId','target','text','confirmed']},
  'task-dispatch-status':{service:'dispatch',tool:'task_dispatch_status',keys:['workspaceId','operationId'],required:['workspaceId','operationId']},
  'task-dispatch-reconcile':{service:'dispatch',tool:'task_dispatch_reconcile',keys:['workspaceId','operationId'],required:['workspaceId','operationId']},
})
const failure = (code,status = 400) => Object.assign(new Error(code),{code,status})
// 每个批次动作的用途各不同，工具描述必须是动作自己的，避免模型把复核当接单调用。
const BATCH_DESCRIPTIONS = Object.freeze({
  'batch-accept-target': '由当前项目指挥接单，新建账本任务或关联已有稳定任务引用。',
  'batch-accept-reconcile': '对未确认的接单结果做查证或显式接管；只在下发结果未知时使用。',
  'batch-list': '只读查询当前可见范围内的协作批次列表（项目指挥与本工作区绑定角色仅见本工作区目标）。',
  'batch-board': '只读查询指定批次的共享看板（派发/接单/提交/审核/回报阶段与下一步指引）。',
  'task-submit': '提交交付：冻结证据清单并登记提交版本。提交后只能由另一主体审核，换会话不改变主体身份。',
  'task-review': '审核当前提交版本：approved 或 changes_requested。执行者本人（含同一会话切权）会被判自审拒绝。',
  'batch-report-target': '在审核通过后回报交付结果；同一提交版本内按修订号更正，跨版本不继承。',
  'principal-register': '登记受信执行/审核主体（owner 管理面），可绑定会话使其跨入口归一到同一主体。',
  'principal-revoke': '撤销受信主体；撤销后其提交与审核立即失效。',
  'batch-summary': '生成批次汇总并固定采纳版本，逐目标列出未回报原因。',
})
const BOARD_DESCRIPTIONS = Object.freeze({
  'project-board': '只读查看本工作区共享项目任务板：任务列表、状态、当前阶段/进展说明、阻塞依赖、角色实时运行态与可见批次。省略 workspaceId 默认查当前工作区。',
  'task-progress': '上报任务当前执行阶段与中间进展（stage/note/percent/artifactPaths），写入任务账本供工作台和同项目所有角色实时查看。不改变任务终态。',
})
export function sessionLinkError(error) {
  const status = Number.isInteger(error?.status) && error.status >= 400 && error.status <= 599 ? error.status : 500
  return {
    ok: false,
    error: {
      code: error?.code ?? 'SESSION_LINK_FAILED',
      message: String(error?.message ?? '会话服务不可用').slice(0, 500),
      ...(Number.isSafeInteger(error?.currentRevision) ? { currentRevision: error.currentRevision } : {}),
      ...(error?.details && typeof error.details === 'object' ? { details: error.details } : {}),
    },
    status,
  }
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
  let member=false, matchedWorkspaceId=null
  for (const workspace of registry.list?.()??[]) {
    if (!(workspace.sessionIds??[]).includes(agent.id)) continue
    try {if (samePath(await realpath(workspace.path),originalPath)) {member=true;matchedWorkspaceId=workspace.id??null;break}} catch { /* invalid registered path */ }
  }
  if (!member) throw failure('WORKSPACE_FORBIDDEN',403)
  return {kind:'session',sessionId:agent.id,cwd:currentPath,originalCwd:originalPath,...(matchedWorkspaceId?{workspaceId:matchedWorkspaceId}:{})}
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
          : key==='artifacts' ? {type:'array',items:{type:'object',additionalProperties:false,properties:{path:{type:'string',required:true},role:{type:'string'}}}}
          : key==='artifactPaths' ? {type:'array',items:{type:'string'}}
          : key==='leftovers' ? {type:'array',items:{type:'string'}}
          : key==='roles' ? {type:'array',items:{type:'string'},required:true}
          : ['confirmed','takeover','deliverIdentity','includeHistory'].includes(key) ? {type:'boolean'}
          : {type:['expectedRevision','limit','reportRevision','percent'].includes(key)?'number':'string'}
        if (spec.required.includes(key)) parameters[key].required=true
      }
      const definition=defineTool({
        name:spec.tool,
        description:spec.service==='roots' ? '管理或查询已登记工作区的普通根会话。新建显式选模会保存宿主默认模型；绑定需要授权。'
          : spec.service==='dispatch' ? '持久登记、下发或查证原任务指令。confirmed:true 才真实投递；可传 project_board_read 返回的 expectedBoardRevision 防过时快照派发；若存在未读下游回执或目标任务已完成会自动 409 拦截并返回最新快照。unknown 只能按原 operationId 查证，禁止新 ID 重投。accepted 不代表验收。'
          : spec.service==='batch' ? BATCH_DESCRIPTIONS[action]
          : spec.service==='board' ? BOARD_DESCRIPTIONS[action]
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
