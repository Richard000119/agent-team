import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp,rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { attentionStore } from '../src/attention.js'
import { managementOverview } from '../src/overview.js'
test('explicit decisions persist, resolve once, and remain scoped to workspace',async()=>{
 const root=await mkdtemp(join(tmpdir(),'team-decisions-'))
 try{
  const store=attentionStore(root)
  const results=await Promise.all(['a','b'].map(workspaceId=>store.mutate(workspaceId,{operation:'create',kind:'decision',title:'Choose scope',detail:'Approve plan A?'})))
  assert.equal((await attentionStore(root).list()).length,2)
  await assert.rejects(store.mutate('b',{operation:'resolve',id:results[0].item.id,response:'yes'}),/不存在/)
  const done=await store.mutate('a',{operation:'resolve',id:results[0].item.id,response:'Plan A approved'})
  assert.equal(done.item.status,'resolved')
  await assert.rejects(store.mutate('a',{operation:'resolve',id:done.item.id,response:'again'}),/已处理/)
 }finally{await rm(root,{recursive:true,force:true})}
})
test('overview keeps explicit decisions separate from tool suggestions and isolates failed projects',async()=>{
 const result=await managementOverview({version:'test',workspaces:[{id:'a',tracker:true},{id:'b'}],items:[{id:'d',workspaceId:'a',kind:'decision',source:'explicit',status:'open'}],observe:async w=>{if(w.id==='b')throw Error('offline');return {summary:{sessions:1,running:1},sessions:[{id:'s',lastText:'Choose? (not a formal decision)',recent:[{type:'tool/result',error:true,text:'failed',time:1}]}]}},readLedger:async()=>({projects:[{slug:'group',tasks:[{id:'T1',title:'Review output',status:'review'},{id:'T2',title:'Blocked',status:'blocked'}]}]})})
 assert.equal(result.attention.filter(a=>a.kind==='decision').length,1)
 assert.equal(result.attention.filter(a=>a.kind==='suggestion').length,1)
 assert.equal(result.attention.filter(a=>a.source==='ledger').length,2)
 assert.equal(result.projects.find(p=>p.id==='b').summary,null)
 assert.equal(result.projects.find(p=>p.id==='b').sessions,null)
 assert.equal(result.projects.find(p=>p.id==='a').sessions[0].id,'s')
 assert.equal(result.projects.find(p=>p.id==='a').sessions[0].recent.length,1)
 assert.equal(result.errors.length,1)
})
