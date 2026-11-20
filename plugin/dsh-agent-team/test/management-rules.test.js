import test from 'node:test'
import assert from 'node:assert/strict'
import { decorateAttention, projectHealth } from '../src/management.js'
import { summarizeSession, observeWorkspace } from '../src/observe.js'
import { managementOverview } from '../src/overview.js'

const event=(seq,type,data={},time=seq)=>({seq,type,data,time})
const live=events=>({seq:events.length,header:{},isOwnSeq:seq=>seq>0,snapshotEvents:()=>events})

test('priority is rule based, manual legal overrides survive, no automatic P0',()=>{
 for(const [kind,priority] of Object.entries({blocked:'P1',decision:'P2',review:'P2',data:'P1',suggestion:'P3'})){
  const result=decorateAttention({id:'i',kind,source:'observation',priority:'P0',seq:4})
  assert.equal(result.priority,priority);assert.ok(result.reason);assert.ok(result.suggestedAction)
  assert.equal(result.evidence.source,'observation');assert.equal(result.evidence.seq,4)
 }
 for(const priority of ['P0','P1','P2','P3'])assert.equal(decorateAttention({kind:'blocked',source:'explicit',priority}).priority,priority)
 assert.equal(decorateAttention({kind:'blocked',source:'explicit',priority:'urgent'}).priority,'P1')
})

test('health preserves unknown dimensions and derives only visible ledger/observation facts',()=>{
 const unknown=projectHealth({},undefined).dimensions
 assert.ok(unknown.every(d=>d.status==='unknown'))
 const health=projectHealth({summary:{},sessions:[{loaded:true,recent:[{type:'tool/result',error:true}]}]}, {projects:[{tasks:[{status:'blocked'},{status:'review'},{status:'completed',review:{approved:true,reviewer:'qa',at:'2026-11-19'}}]}]}).dimensions
 assert.equal(health.find(d=>d.key==='task').status,'attention')
 assert.match(health.find(d=>d.key==='task').reason,/1 个阻塞，1 个待验收/)
 assert.equal(health.find(d=>d.key==='execution').status,'attention')
 assert.equal(health.find(d=>d.key==='collaboration').status,'unknown')
 assert.equal(health.find(d=>d.key==='delivery').source,'ledger:task.review')
 assert.equal(projectHealth({summary:{},sessions:[{loaded:false}]},{}).dimensions.find(d=>d.key==='data').status,'attention')
 assert.equal(projectHealth({summary:{},partial:true},{}).dimensions.find(d=>d.key==='data').status,'attention')
})

test('execution uses own actual calls, correlates results and never guesses phases from prose',()=>{
 const events=[event(0,'tool/call',{name:'inherited',callId:'old'}),event(1,'turn/start'),event(2,'assistant/message',{message:{content:[{type:'text',text:'planning testing reviewing'},{type:'tool-call',id:'a',name:'pwsh'}]}}),event(3,'tool/call',{name:'pwsh',callId:'a'})]
 let row=summarizeSession(live(events),'running')
 assert.equal(row.execution.phase,'tool_calling');assert.equal(row.execution.latestTool.name,'pwsh')
 assert.equal(row.metrics.toolCalls,1);assert.equal(row.execution.turnStartedAt,1)
 assert.equal(row.recent.at(-1).seq,3);assert.equal(row.recent.at(-1).toolName,'pwsh')
 events.push(event(4,'tool/result',{message:{source:{kind:'tool',callId:'a'},isError:true,content:[{type:'text',text:'error'}]}}))
 row=summarizeSession(live(events),'running')
 assert.equal(row.execution.phase,'working');assert.equal(row.execution.latestTool.error,true)
 assert.equal(row.recent.at(-1).toolName,'pwsh');assert.equal(row.execution.task,null);assert.equal(row.execution.runId,null)
 assert.equal(summarizeSession(live(events),'idle').execution.phase,'idle')
 assert.equal(summarizeSession(null,'running').execution.phase,'unknown')
 assert.equal(summarizeSession(live([event(1,'assistant/message',{message:{content:[{type:'text',text:'testing'}]}})])).execution.phase,'unknown')
})

test('parallel calls remain calling until every actual call completes; own turns reset pending state',()=>{
 const events=[event(1,'turn/start'),event(2,'tool/call',{name:'a',callId:'a'}),event(3,'tool/call',{name:'b',callId:'b'}),event(4,'tool/result',{message:{source:{callId:'b'}}})]
 assert.equal(summarizeSession(live(events),'running').execution.phase,'tool_calling')
 events.push(event(5,'turn/end'))
 assert.equal(summarizeSession(live(events)).execution.phase,'idle')
 events.push(event(6,'turn/start'))
 assert.equal(summarizeSession(live(events)).execution.phase,'working')
})

test('overview decorates every attention and resolved item, limits recent, exposes health and execution',async()=>{
 const recent=Array.from({length:20},(_,i)=>event(i+1,'tool/result'))
 recent.at(-1).error=true
 const result=await managementOverview({version:'test',workspaces:[{id:'w',tracker:true}],items:[{id:'m',workspaceId:'w',kind:'decision',status:'open',source:'explicit'},{id:'r',workspaceId:'w',kind:'review',status:'resolved',source:'explicit'}],observe:async()=>({summary:{},sessions:[{id:'s',loaded:true,recent,execution:{phase:'working'}}]}),readLedger:async()=>({projects:[{tasks:[{id:'T',status:'blocked'}]}]})})
 assert.ok(result.attention.every(item=>item.priority && item.evidence))
 assert.equal(result.resolved[0].priority,'P2')
 assert.equal(result.projects[0].sessions[0].recent.length,12)
 assert.equal(result.projects[0].sessions[0].execution.phase,'working')
 assert.equal(result.projects[0].health.dimensions.length,5)
})

test('existing observation cache invalidates on seq/status without host mutation',async()=>{
 let scans=0;let status='running'
 const session={...live([event(1,'turn/start')]),snapshotEvents(){scans++;return [event(1,'turn/start')]}}
 const ctx={workspaceRegistry:{get:()=>({sessionIds:['s']})},sessions:{get:()=>session},get:name=>name==='agents'?{get:()=>({status})}:undefined}
 const first=await observeWorkspace(ctx,{id:'w'});await observeWorkspace(ctx,{id:'w'})
 assert.equal(scans,1);assert.equal(first.sessions[0].execution.phase,'working')
 status='idle';const next=await observeWorkspace(ctx,{id:'w'})
 assert.equal(scans,2);assert.equal(next.sessions[0].execution.phase,'idle');assert.equal('execution' in session,false)
})
