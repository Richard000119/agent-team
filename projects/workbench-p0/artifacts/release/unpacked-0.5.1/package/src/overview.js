import { decorateAttention, projectHealth } from './management.js'

export async function managementOverview({workspaces,observe,readLedger,items,version}) {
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
   const failed=session.recent?.filter(event=>event.type==='tool/result' && event.error).at(-1)
   if(failed) attention.push({id:`suggestion:${workspace.id}:${session.id}:${failed.seq ?? failed.time}`,workspaceId:workspace.id,kind:'suggestion',source:'observation',status:'open',title:'最近工具返回错误，建议查看',detail:failed.text || '工具返回错误；不代表整个项目失败',sessionId:session.id,seq:failed.seq ?? null,time:failed.time ?? null})
  }
  const latest=observed?.sessions?.filter(row=>row.lastText).sort((a,b)=>(Number(b.lastEventTime)||0)-(Number(a.lastEventTime)||0))[0]
  const project={...workspace,summary:observed?.summary ?? null,lastText:latest?.lastText || '',lastEventTime:latest?.lastEventTime ?? null,sessions:observed?.sessions?.map(({id,title,activity,loaded,lastText,lastEventTime,metrics,parentId,execution,recent})=>({id,title,activity,loaded,lastText,lastEventTime,metrics,parentId,execution,recent:(recent ?? []).slice(-12)})) ?? null,attention:attention.map(decorateAttention),errors:observed?.errors ?? [],partial:observed?.partial ?? observed?.coverage==='partial',...(!observed?{error:'本次观察失败，运行状态未知'}:{})}
  project.health=projectHealth(project,ledger)
  projects.push(project)
 }
 projects.sort((a,b)=>b.attention.filter(x=>x.kind!=='suggestion').length-a.attention.filter(x=>x.kind!=='suggestion').length || (b.summary?.running||0)-(a.summary?.running||0))
 return {ok:true,version,observedAt:new Date().toISOString(),projects,attention:projects.flatMap(p=>p.attention),resolved:items.filter(item=>item.status==='resolved').slice(-100).reverse().map(decorateAttention),errors}
}
