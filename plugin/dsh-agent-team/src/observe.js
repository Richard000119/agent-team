import { sessionView } from './core.js'

// Data-layer text window. Anything longer than this loses its head, so the
// renderer must be able to say so: every windowed field carries `chars`
// (original length) and `truncated` (whether the head was dropped).
const TEXT_LIMIT = 2000

function contentInfo(content) {
  const joined = typeof content === 'string' ? content
    : Array.isArray(content) ? content.filter(p=>p.type==='text' && typeof p.text==='string').map(p=>p.text).join('\n')
    : ''
  const text = joined.length > TEXT_LIMIT ? joined.slice(-TEXT_LIMIT) : joined
  return { text, chars: joined.length, truncated: text.length < joined.length }
}
// Tool-call arguments are a separate channel from tool output: the renderer
// folds them independently. Head-slice, because the command name and the first
// arguments are the informative part.
function argsInfo(data) {
  const raw = data?.args ?? data?.input ?? data?.arguments ?? null
  if (raw == null) return { text: '', chars: 0, truncated: false }
  const all = typeof raw === 'string' ? raw : JSON.stringify(raw, null, 2)
  const text = all.length > TEXT_LIMIT ? all.slice(0, TEXT_LIMIT) : all
  return { text, chars: all.length, truncated: text.length < all.length }
}
const observations=new WeakMap()

const ms = value => { const n = typeof value === 'number' ? value : Date.parse(value ?? ''); return Number.isFinite(n) ? n : null }
function durationMs(from, to) {
  const a = ms(from), b = ms(to)
  return a == null || b == null || b < a ? null : b - a
}

// Pair `tool/call` with its `tool/result` by callId. Unpaired results stay as
// their own entries (an orphan result is evidence of a window cut, not noise).
function buildChain(windowEvents) {
  const items = []; const byCallId = new Map()
  windowEvents.forEach((event, index) => {
    const base = { seq: event.seq ?? null, time: event.time ?? null }
    if (event.type === 'tool/call') {
      const item = { kind:'tool', key:`tool-${event.toolId ?? 'x'}-${event.seq ?? index}`, name:event.toolName ?? null, id:event.toolId ?? null, ...base,
        argsText:event.argsText ?? '', argsChars:event.argsChars ?? 0, argsTruncated:Boolean(event.argsTruncated),
        text:'', chars:0, truncated:false, error:Boolean(event.error), pending:true, duration:null }
      if (event.toolId != null) byCallId.set(event.toolId, item)
      items.push(item); return
    }
    if (event.type === 'tool/result') {
      const item = event.toolId != null ? byCallId.get(event.toolId) : null
      if (item && item.pending) {
        item.text = event.text ?? ''; item.chars = event.chars ?? item.text.length; item.truncated = Boolean(event.truncated)
        item.error = Boolean(event.error); item.pending = false
        item.duration = durationMs(item.time, event.time)
        return
      }
      items.push({ kind:'tool-result', key:`res-${event.toolId ?? 'x'}-${event.seq ?? index}`, name:event.toolName ?? null, id:event.toolId ?? null, ...base,
        argsText:'', argsChars:0, argsTruncated:false, text:event.text ?? '', chars:event.chars ?? 0, truncated:Boolean(event.truncated),
        error:Boolean(event.error), pending:false, duration:null })
      return
    }
    items.push({ kind:'event', key:`evt-${event.seq ?? index}-${index}`, type:event.type, ...base,
      argsText:'', argsChars:0, argsTruncated:false, text:event.text ?? '', chars:event.chars ?? 0, truncated:Boolean(event.truncated),
      error:Boolean(event.error), pending:false, duration:null })
  })
  return items
}

// Merge adjacent same-name tool calls into one run so the collapsed chain
// reads as a call sequence, not as a log dump.
function groupChain(items) {
  const groups = []
  for (const item of items) {
    const runnable = item.kind === 'tool' || item.kind === 'tool-result'
    const last = groups[groups.length - 1]
    if (runnable && last && last.kind === 'tool-run' && last.name === (item.name ?? null)) {
      last.items.push(item); last.count += 1; continue
    }
    if (runnable && last && (last.kind === 'tool' || last.kind === 'tool-result') && last.name === (item.name ?? null)) {
      groups[groups.length - 1] = { kind:'tool-run', key:`run-${item.name ?? 'tool'}-${last.seq ?? last.key}`, name:item.name ?? null, count:2, items:[last, item] }
      continue
    }
    groups.push(item)
  }
  return groups
}

// The observation cache is keyed on `live.seq`. Its hit path used to hand the
// SAME view object (and the same `limitations` array) to every caller, so a
// single downstream write would poison the next round. Return copies instead:
// the cache becomes read-only for everyone downstream.
function copyEntry(item) { return item && typeof item === 'object' ? { ...item } : item }
function cloneView(view) {
  if (!view) return view
  const execution = view.execution
    ? { ...view.execution, limitations: [...(Array.isArray(view.execution.limitations) ? view.execution.limitations : [])] }
    : view.execution
  const recent = Array.isArray(view.recent) ? view.recent.map(copyEntry) : view.recent
  const recentGroups = Array.isArray(view.recentGroups)
    ? view.recentGroups.map(group => group && group.kind === 'tool-run'
      ? { ...group, items: group.items.map(copyEntry) }
      : copyEntry(group))
    : view.recentGroups
  return { ...view, metrics: view.metrics ? { ...view.metrics } : view.metrics, recent, recentGroups, execution }
}

export function summarizeSession(session, status, snapshot = session?.snapshotEvents?.() ?? []) {
  const baseLimitations=['只观察已载入会话的自身事件，不加载冷会话','没有任务/Run 绑定，不从文本推断规划、测试或审核阶段']
  if (!session) return { ...sessionView(null), loaded:false, metrics:{messages:0,toolCalls:0,toolResults:0}, recent:[], recentGroups:[], execution:{phase:'unknown',source:'unknown',latestTool:null,turnStartedAt:null,task:null,runId:null,limitations:[...baseLimitations]} }
  const ownKnown=typeof session.isOwnSeq==='function' || !(session.header?.parentSession || session.header?.origin==='subagent')
  const events=typeof session.isOwnSeq==='function' ? snapshot.filter(event=>session.isOwnSeq(event.seq)) : ownKnown ? snapshot : []
  // Copy-on-write: a limitation is never appended to a shared array.
  const limitations = ownKnown ? [...baseLimitations] : [...baseLimitations,'宿主未提供自身事件过滤，子会话事件不可确认']
  const execution={phase:'unknown',source:'unknown',latestTool:null,turnStartedAt:null,task:null,runId:null,limitations}
  const metrics={messages:0,toolCalls:0,toolResults:0}; const windowEvents=[]
  const calls=new Map();const pending=new Set();const counted=new Set();let active=null
  for (const event of events) {
    const content=event.type==='user/message' ? event.data?.content : event.data?.message?.content ?? event.data?.content
    const info=contentInfo(content)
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
      const toolNames=event.type==='assistant/message' && Array.isArray(content) ? content.filter(p=>p.type==='tool-call').map(p=>p.name).filter(Boolean) : toolName ? [toolName] : []
      const args=event.type==='tool/call' ? argsInfo(event.data) : {text:'',chars:0,truncated:false}
      windowEvents.push({type:event.type,seq:event.seq,time,text:info.text,chars:info.chars,truncated:info.truncated,error:Boolean(event.data?.error || event.data?.message?.isError),toolName:toolName ?? toolNames.at(-1) ?? null,toolNames,toolId,
        argsText:args.text,argsChars:args.chars,argsTruncated:args.truncated})
      if(windowEvents.length>12) windowEvents.shift()
    }
  }
  // `recent` keeps its flat, backward-compatible shape; `recentGroups` is the
  // paired + run-merged view (12 raw events → 8 calls/events → 7 entries).
  const recent=windowEvents.map(({argsText,argsChars,argsTruncated,...event})=>event)
  const recentGroups=groupChain(buildChain(windowEvents))
  if(['idle','inactive'].includes(status)){execution.phase='idle';execution.source='agent.status'}
  else if(pending.size && active!==false){execution.phase='tool_calling';execution.source='own:tool/call'}
  else if(status==='running' || active===true){execution.phase='working';execution.source=status==='running'?'agent.status':'own:turn/start'}
  else if(active===false){execution.phase='idle';execution.source='own:turn/end'}
  const view=sessionView({snapshotEvents:()=>events})
  return {...view,activity:status === undefined ? view.activity : status==='running'?'running':'idle',loaded:true,metrics,recent,recentGroups,execution}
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
      if (cached && Number.isInteger(live.seq) && cached.seq===live.seq && cached.status===status) view=cloneView(cached.view)
      else {
        view=summarizeSession(live,status)
        if (live) observations.set(live,{seq:live.seq,status,view:cloneView(view)})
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
