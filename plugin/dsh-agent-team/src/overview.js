import { decorateAttention, projectHealth } from './management.js'
import { readEvidenceIndex } from './evidence-index.js'
import { evaluateTaskPreflight } from './auto-decision.js'

const COUNT_KEYS=['total','ok','missing','invalidPath','unreadable','tooLarge']
const TASK_KEYS=['total','declared','covered','complete','noDeclared','invalidDeclaration']

function emptyEvidenceSummary() {
 return {total:0,ok:0,missing:0,invalidPath:0,unreadable:0,tooLarge:0,tasks:{total:0,declared:0,covered:0,complete:0,noDeclared:0,invalidDeclaration:0},coverage:null,artifactCoverage:null}
}

function addCounts(target,source,keys) {
 for(const key of keys){const value=source?.[key];if(typeof value==='number' && Number.isFinite(value)) target[key]+=value}
}

function finalizeEvidenceSummary(summary) {
 const declared=summary.tasks.declared;const covered=summary.tasks.covered;const total=summary.total
 summary.coverage=declared?Math.round((covered/declared)*10000)/10000:null
 summary.artifactCoverage=total?Math.round((summary.ok/total)*10000)/10000:null
 return summary
}

// Read the artifact evidence index for every ledger project (slug) of a tracker
// workspace and merge the per-project indexes into one shape for projectHealth.
// A project whose index cannot be read keeps evidence:null and is reported in
// `unavailable`, so the health reason can say "证据不可得" without faking zeros.
async function collectEvidence({workspace,ledger,readEvidence}) {
 const result={ok:true,observedAt:null,tasks:[],projects:[],unavailable:[],summary:emptyEvidenceSummary()}
 const groups=Array.isArray(ledger?.projects)?ledger.projects:null
 if(!groups){
  result.ok=false
  result.ledgerIncomplete=true
  result.unavailable.push({slug:null,error:'账本不完整：缺少 projects 数组'})
  finalizeEvidenceSummary(result.summary)
  return result
 }
 const slugs=[];const seen=new Set()
 for(const group of groups){
  const slug=group?.slug
  if(typeof slug!=='string' || !slug || seen.has(slug))continue
  seen.add(slug);slugs.push(slug)
 }
 for(const slug of slugs){
  try{
   const index=await readEvidence({workspacePath:workspace.path,slug})
   result.projects.push({slug,evidence:index})
   if(!result.observedAt && index?.observedAt)result.observedAt=index.observedAt
   for(const task of Array.isArray(index?.tasks)?index.tasks:[])result.tasks.push({...task,slug})
   addCounts(result.summary,index?.summary,COUNT_KEYS)
   addCounts(result.summary.tasks,index?.summary?.tasks,TASK_KEYS)
  }catch(error){
   result.ok=false
   const message=error?.message ?? String(error)
   result.projects.push({slug,evidence:null,error:message})
   result.unavailable.push({slug,error:message})
  }
 }
 finalizeEvidenceSummary(result.summary)
 return result
}

export async function managementOverview({workspaces,observe,readLedger,items,version,readEvidence=readEvidenceIndex}) {
 const projects=[];const errors=[]
 for(const workspace of workspaces){
  const attention=items.filter(item=>item.workspaceId===workspace.id && item.status==='open')
  let observed;let ledger
  try {observed=await observe(workspace)}catch(error){
   attention.push({id:`data:${workspace.id}`,workspaceId:workspace.id,kind:'data',source:'observation',status:'open',title:'会话观察失败',detail:error.message})
   errors.push({workspaceId:workspace.id,error:error.message})
  }
  for(const error of observed?.errors ?? [])attention.push({id:`data:${workspace.id}:${error.id}`,workspaceId:workspace.id,kind:'data',source:'observation',status:'open',title:'会话读取失败',detail:`${error.id}: ${error.error}`})
  if(workspace.tracker){
   try {
    ledger=await readLedger(workspace)
    for(const group of ledger.projects ?? [])for(const task of group.tasks ?? []){
     if(!['review','blocked'].includes(task.status))continue
     attention.push({id:`ledger:${workspace.id}:${group.slug}:${task.id}:${task.status}`,workspaceId:workspace.id,kind:task.status,source:'ledger',status:'open',title:`${task.id} · ${task.title}`,detail:task.block_reason || task.summary || '请进入任务详情查看验收条件和记录',slug:group.slug,taskId:task.id})
    }
    for(const error of ledger.errors ?? [])attention.push({id:`ledger-error:${workspace.id}:${error.slug}`,workspaceId:workspace.id,kind:'data',source:'ledger',status:'open',title:'任务账本读取失败',detail:error.error})
   }catch(error){ledger={errors:[{error:error.message}]};attention.push({id:`ledger-error:${workspace.id}`,workspaceId:workspace.id,kind:'data',source:'ledger',status:'open',title:'任务账本读取失败',detail:error.message})}
  }
  for(const session of observed?.sessions ?? []){
   // Harness records aborted calls as errors. Keep the raw result in the session
   // history, but do not surface the cancellation as a failure suggestion.
   const failed=session.recent?.findLast(event=>event.type==='tool/result' && event.error
    && !/^(?:Error:\s*)?tool call aborted$/i.test(event.text?.trim() ?? ''))
   if(failed) attention.push({id:`suggestion:${workspace.id}:${session.id}:${failed.seq ?? failed.time}`,workspaceId:workspace.id,kind:'suggestion',source:'observation',status:'open',title:'最近工具返回错误，建议查看',detail:failed.text || '工具返回错误；不代表整个项目失败',sessionId:session.id,seq:failed.seq ?? null,time:failed.time ?? null})
  }
  // Evidence is only collected for tracker workspaces; a non-tracker workspace
  // keeps evidence `undefined` so projectHealth stays on the v0.5 code path and
  // performs no extra IO. A ledger without a projects array has no slugs to read,
  // so collectEvidence reports `ok:false` without IO instead of fabricating zero
  // coverage; ledger errors never block readable slugs and never add IO by
  // themselves (they are reported, not retried).
  let evidence
  if(workspace.tracker)evidence=await collectEvidence({workspace,ledger,readEvidence})
  if(workspace.tracker && Array.isArray(ledger?.projects)){
   const taskByKey=new Map()
   const reviewCountBySlug=new Map()
   for(const group of ledger.projects){
    const slug=group?.slug
    if(!slug || !Array.isArray(group.tasks))continue
    let revCnt=0
    for(const task of group.tasks){
     if(task?.status==='review'){revCnt+=1;taskByKey.set(`${slug}:${task.id}`,task)}
    }
    reviewCountBySlug.set(slug,revCnt)
   }
   for(const item of attention){
    if(item.source!=='ledger' || item.kind!=='review' || !item.slug || !item.taskId)continue
    const task=taskByKey.get(`${item.slug}:${item.taskId}`)
    if(!task)continue
    const taskEvidence=evidence?.tasks?.find(row=>row.slug===item.slug && row.id===item.taskId) ?? null
    try{
     item.preflight=await evaluateTaskPreflight({workspacePath:workspace.path,slug:item.slug,task,taskEvidence,slugTaskCount:reviewCountBySlug.get(item.slug)||1})
    }catch{ /* best effort read-only preflight */ }
   }
  }
  const latest=observed?.sessions?.filter(row=>row.lastText).sort((a,b)=>(Number(b.lastEventTime)||0)-(Number(a.lastEventTime)||0))[0]
  const project={...workspace,summary:observed?.summary ?? null,lastText:latest?.lastText || '',lastEventTime:latest?.lastEventTime ?? null,sessions:observed?.sessions?.map(({id,title,activity,loaded,lastText,lastEventTime,metrics,parentId,execution,recent})=>({id,title,activity,loaded,lastText,lastEventTime,metrics,parentId,execution,recent:(recent ?? []).slice(-12)})) ?? null,attention:attention.map(decorateAttention),errors:observed?.errors ?? [],partial:observed?.partial ?? observed?.coverage==='partial',...(!observed?{error:'本次观察失败，运行状态未知'}:{})}
  project.health=projectHealth(project,ledger,evidence)
  projects.push(project)
 }
 projects.sort((a,b)=>b.attention.filter(x=>x.kind!=='suggestion').length-a.attention.filter(x=>x.kind!=='suggestion').length || (b.summary?.running||0)-(a.summary?.running||0))
 return {ok:true,version,observedAt:new Date().toISOString(),projects,attention:projects.flatMap(p=>p.attention),resolved:items.filter(item=>item.status==='resolved').slice(-100).reverse().map(decorateAttention),errors}
}
