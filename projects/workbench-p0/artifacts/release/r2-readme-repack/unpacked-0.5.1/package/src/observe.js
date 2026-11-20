import { sessionView } from './core.js'

function contentText(content) {
  if (typeof content === 'string') return content.slice(-2000)
  if (!Array.isArray(content)) return ''
  return content.filter(p=>p.type==='text' && typeof p.text==='string').map(p=>p.text).join('\n').slice(-2000)
}
const observations=new WeakMap()

export function summarizeSession(session, status, snapshot = session?.snapshotEvents?.() ?? []) {
  const execution={phase:'unknown',source:'unknown',latestTool:null,turnStartedAt:null,task:null,runId:null,limitations:['只观察已载入会话的自身事件，不加载冷会话','没有任务/Run 绑定，不从文本推断规划、测试或审核阶段']}
  if (!session) return { ...sessionView(null), loaded:false, metrics:{messages:0,toolCalls:0,toolResults:0}, recent:[],execution }
  const ownKnown=typeof session.isOwnSeq==='function' || !(session.header?.parentSession || session.header?.origin==='subagent')
  const events=typeof session.isOwnSeq==='function' ? snapshot.filter(event=>session.isOwnSeq(event.seq)) : ownKnown ? snapshot : []
  if(!ownKnown)execution.limitations.push('宿主未提供自身事件过滤，子会话事件不可确认')
  const metrics={messages:0,toolCalls:0,toolResults:0}; const recent=[]
  const calls=new Map();const pending=new Set();const counted=new Set();let active=null
  for (const event of events) {
    const content=event.type==='user/message' ? event.data?.content : event.data?.message?.content ?? event.data?.content
    if (event.type==='user/message' || event.type==='assistant/message') metrics.messages++
    const time=event.time ?? event.at ?? null
    let toolName=null;let toolId=null
    if(event.type==='turn/start'){active=true;execution.turnStartedAt=time;pending.clear()}
    if(event.type==='turn/end'){active=false;pending.clear()}
    if(event.type==='step/end')pending.clear()
    if(event.type==='assistant/message' && Array.isArray(content))for(const part of content.filter(p=>p.type==='tool-call')){
      if(!counted.has(part.id)){metrics.toolCalls++;counted.add(part.id)}
      calls.set(part.id,{name:part.name ?? null,id:part.id ?? null,time})
    }
    // Local SessionEventMap schema: tool/call.data.name/callId;
    // result.message.source.callId (also toolCallId), result.message.isError.
    if(event.type==='tool/call'){
      toolId=event.data?.callId ?? null;toolName=event.data?.name ?? null
      if(!counted.has(toolId)){metrics.toolCalls++;counted.add(toolId)}
      const tool={name:toolName,id:toolId,time};calls.set(toolId,tool)
      execution.latestTool=tool;pending.add(toolId)
    }
    if(event.type==='tool/result'){
      metrics.toolResults++;toolId=event.data?.message?.source?.callId ?? event.data?.message?.toolCallId ?? null
      toolName=calls.get(toolId)?.name ?? null
      if(!execution.latestTool || execution.latestTool.id===toolId)execution.latestTool={name:toolName,id:toolId,time:execution.latestTool?.time ?? time,error:Boolean(event.data?.error || event.data?.message?.isError)}
      pending.delete(toolId)
    }
    if (['user/message','assistant/message','tool/call','tool/result','turn/start','turn/end'].includes(event.type)) {
      const text=contentText(content)
      const toolNames=event.type==='assistant/message' && Array.isArray(content) ? content.filter(p=>p.type==='tool-call').map(p=>p.name).filter(Boolean) : toolName ? [toolName] : []
      recent.push({type:event.type,seq:event.seq,time,text,error:Boolean(event.data?.error || event.data?.message?.isError),toolName:toolName ?? toolNames.at(-1) ?? null,toolNames,toolId})
      if(recent.length>12) recent.shift()
    }
  }
  if(['idle','inactive'].includes(status)){execution.phase='idle';execution.source='agent.status'}
  else if(pending.size && active!==false){execution.phase='tool_calling';execution.source='own:tool/call'}
  else if(status==='running' || active===true){execution.phase='working';execution.source=status==='running'?'agent.status':'own:turn/start'}
  else if(active===false){execution.phase='idle';execution.source='own:turn/end'}
  const view=sessionView({snapshotEvents:()=>events})
  return {...view,activity:status === undefined ? view.activity : status==='running'?'running':'idle',loaded:true,metrics,recent,execution}
}
export async function observeWorkspace(ctx, workspace) {
  const entity=ctx.workspaceRegistry.get(workspace.id)
  const ids=[...new Set(entity?.sessionIds ?? [])]
  const sessions=[]; const errors=[]
  const agentService=ctx.get?.('agents')
  for(const id of ids) {
    try {
      const live=ctx.sessions.get(id)
      const header=live?.header ?? (await ctx.sessionPersistence.stat(id))?.header
      if(!header) continue
      const status=agentService?.get(id)?.status
      const cached=live && observations.get(live)
      let view
      if (cached && Number.isInteger(live.seq) && cached.seq===live.seq && cached.status===status) view=cached.view
      else {
        view=summarizeSession(live,status)
        if (live) observations.set(live,{seq:live.seq,status,view})
      }
      let projection
      try { projection=live ? ctx.get?.('sessionProjections')?.cachedSnapshot(live) : ctx.get?.('sessionProjectionCache')?.cachedSnapshot(header) } catch { /* title cache is optional */ }
      sessions.push({id,title:projection?.values?.title || header.title || id,parentId:header.parentSession ?? null,origin:header.origin ?? 'main',...view})
    } catch(error) {errors.push({id,error:error.message})}
  }
  sessions.sort((a,b)=>(b.activity==='running')-(a.activity==='running') || (Number(b.lastEventTime)||0)-(Number(a.lastEventTime)||0))
  const summary={sessions:sessions.length,loaded:0,running:0,idle:0,inactive:0,messages:0,toolCalls:0,toolResults:0}
  for(const row of sessions){summary.loaded+=Number(row.loaded);summary[row.activity]++;for(const key of ['messages','toolCalls','toolResults'])summary[key]+=row.metrics[key]}
  return {ok:true,observedAt:new Date().toISOString(),summary,sessions,errors}
}
