import test from 'node:test'
import assert from 'node:assert/strict'
import { summarizeSession,observeWorkspace } from '../src/observe.js'
test('observation counts own visible messages and tools, preserves recent activity',()=>{
 const events=[{seq:0,type:'assistant/message',data:{message:{content:[{type:'text',text:'inherited'}]}}},{seq:1,time:1,type:'user/message',data:{content:[{type:'text',text:'task'}]}},{seq:2,time:2,type:'assistant/message',data:{message:{content:[{type:'tool-call',id:'x'},{type:'text',text:'working'}]}}},{seq:3,time:3,type:'tool/result',data:{message:{content:[{type:'text',text:'done'}]}}}]
 const row=summarizeSession({snapshotEvents:()=>events,isOwnSeq:seq=>seq>0},'running')
 assert.deepEqual(row.metrics,{messages:2,toolCalls:1,toolResults:1})
 assert.equal(row.activity,'running');assert.equal(row.recent[0].text,'task')
 assert.equal(row.lastText,'working')
})
test('unchanged loaded sessions reuse observation while running status invalidates cache',async()=>{
 let scans=0;let status='running'
 const live={seq:1,header:{cwd:'root'},snapshotEvents:()=>{scans++;return []}}
 const ctx={workspaceRegistry:{get:()=>({sessionIds:['live']})},sessions:{get:()=>live},get:name=>name==='agents'?{get:()=>({status})}:undefined}
 await observeWorkspace(ctx,{id:'w'});await observeWorkspace(ctx,{id:'w'})
 assert.equal(scans,1)
 status='idle';const result=await observeWorkspace(ctx,{id:'w'})
 assert.equal(scans,2);assert.equal(result.summary.idle,1)
})

test('workspace observation never loads cold sessions and excludes unrelated ids',async()=>{
 let stats=0
 const ctx={workspaceRegistry:{get:()=>({sessionIds:['live','cold','live']})},sessions:{get:id=>id==='live'?{header:{cwd:'root'},snapshotEvents:()=>[]}:undefined},sessionPersistence:{stat:async()=>{stats++;return {header:{cwd:'root'}}}},get:()=>({get:()=>({status:'running'})})}
 const result=await observeWorkspace(ctx,{id:'w'})
 assert.equal(stats,1);assert.equal(result.summary.sessions,2);assert.equal(result.summary.running,1)
 assert.equal(result.summary.inactive,1);assert.equal(result.summary.loaded,1)
 assert.equal(result.sessions.find(r=>r.id==='cold').loaded,false)
})
