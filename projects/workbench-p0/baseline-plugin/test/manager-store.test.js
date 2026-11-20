import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {managerStore} from '../src/manager-store.js'
test('management context and commands remain independent, scoped and durable',async()=>{
 const root=await mkdtemp(join(tmpdir(),'team-management-'))
 try{
  const store=managerStore(root)
  await store.saveContext('a',{goal:'Build reliable API',stack:'Node'})
  await store.addDecision('a','Keep existing tracker as source of truth')
  assert.equal((await store.context('b')).goal,undefined)
  assert.equal((await managerStore(root).context('a')).decisions.length,1)
  const input={workspaceId:'a',requestId:'r1',fingerprint:'f1',decisionId:'d1',text:'Retry only after review'}
  const reserved=await Promise.all([store.reserve(input),store.reserve(input)])
  assert.equal(reserved.filter(row=>!row.existing).length,1)
  await assert.rejects(store.reserve({...input,fingerprint:'other'}),/不同命令/)
  const accepted=await store.finish(reserved[0].command.id,{status:'accepted',receipt:{accepted:true}})
  assert.equal(accepted.outcome.status,'unverified')
  assert.equal((await managerStore(root).commands()).length,1)
 }finally{await rm(root,{recursive:true,force:true})}
})
