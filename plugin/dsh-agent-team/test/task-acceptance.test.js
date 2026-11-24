import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir,writeFile} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {managerStore} from '../src/manager-store.js'
import {taskSubmissionKey,taskAcceptanceView} from '../src/management.js'

// A task with a verified artifact: the acceptance may be recorded.
const deliveredTask = {
  id:'T-1',title:'Audit',description:'d',acceptance_criteria:['a'],
  artifacts:['artifacts/out.md'],summary:'done',review:{approved:true,reviewer:'r',at:'2026-01-01T00:00:00Z'},
}
const deliveredEvidence = {artifacts:[{path:'artifacts/out.md',status:'ok',sha256:'abc'}]}

test('user acceptance is recorded explicitly, independently and durably',async()=>{
  const root=await mkdtemp(join(tmpdir(),'team-accept-'))
  try{
   const store=managerStore(root)
   const base={workspaceId:'ws',slug:'proj',taskId:'T-1',submissionKey:'k1',decision:'accepted',note:'ok',requestId:'r1',confirmed:true}
   // Without an explicit confirmation the store refuses to record anything.
   await assert.rejects(store.recordTaskAcceptance({...base,confirmed:false}),/确认/)
   // Only the two supported decisions are accepted.
   await assert.rejects(store.recordTaskAcceptance({...base,decision:'maybe'}),/结论/)
   const receipt=await store.recordTaskAcceptance(base)
   assert.equal(receipt.decision,'accepted')
   assert.equal(receipt.identityVerified,false)
   assert.equal(receipt.source,'workbench-explicit-request')
   // The record survives a new store instance (durable, not in-memory).
   const rows=await managerStore(root).taskAcceptances('ws','proj')
   assert.equal(rows.length,1)
   assert.equal(rows[0].taskId,'T-1')
   // Other workspaces and slugs never see it.
   assert.equal((await managerStore(root).taskAcceptances('other','proj')).length,0)
   assert.equal((await managerStore(root).taskAcceptances('ws','other')).length,0)
  }finally{await rm(root,{recursive:true,force:true})}
 })

test('the same requestId replays idempotently but refuses a different payload',async()=>{
  const root=await mkdtemp(join(tmpdir(),'team-accept-'))
  try{
   const store=managerStore(root)
   const input={workspaceId:'ws',slug:'proj',taskId:'T-1',submissionKey:'k1',decision:'accepted',note:'ok',requestId:'r1',confirmed:true}
   const [a,b]=await Promise.all([store.recordTaskAcceptance(input),store.recordTaskAcceptance(input)])
   assert.equal(a.id,b.id)
   assert.equal((await store.taskAcceptances('ws','proj')).length,1)
   await assert.rejects(store.recordTaskAcceptance({...input,decision:'changes_requested'}),/请求ID/)
   assert.equal((await store.taskAcceptances('ws','proj')).length,1)
  }finally{await rm(root,{recursive:true,force:true})}
 })

test('acceptance is bound to the submitted facts and detects a changed submission',async()=>{
  const key=taskSubmissionKey(deliveredTask,deliveredEvidence)
  const sameKey=taskSubmissionKey({...deliveredTask},deliveredEvidence)
  assert.equal(key,sameKey)
  // Changing the artifact bytes changes the key, so an old acceptance goes stale.
  const changedKey=taskSubmissionKey(deliveredTask,{artifacts:[{path:'artifacts/out.md',status:'ok',sha256:'different'}]})
  assert.notEqual(key,changedKey)
  // Changing the review outcome also changes the key.
  const reviewKey=taskSubmissionKey({...deliveredTask,review:{approved:false}},deliveredEvidence)
  assert.notEqual(key,reviewKey)

  const record={workspaceId:'ws',slug:'proj',taskId:'T-1',submissionKey:key,decision:'accepted',at:'2026-01-01T00:00:00Z'}
  const view=taskAcceptanceView(deliveredTask,[record],deliveredEvidence)
  assert.equal(view.stale,false)
  assert.equal(view.latest.decision,'accepted')
  const staleView=taskAcceptanceView(deliveredTask,[{...record,submissionKey:'old-key'}],deliveredEvidence)
  assert.equal(staleView.stale,true)
  // No record yet is not stale, and no decision exists.
  const fresh=taskAcceptanceView(deliveredTask,[],deliveredEvidence)
  assert.equal(fresh.stale,false)
  assert.equal(fresh.latest,null)
 })

test('acceptance notes are bounded and non-string notes are ignored',async()=>{
  const root=await mkdtemp(join(tmpdir(),'team-accept-'))
  try{
   const store=managerStore(root)
   await assert.rejects(store.recordTaskAcceptance({workspaceId:'ws',slug:'p',taskId:'T',submissionKey:'k',decision:'accepted',note:'x'.repeat(4001),requestId:'r1',confirmed:true}),/4000/)
   const receipt=await store.recordTaskAcceptance({workspaceId:'ws',slug:'p',taskId:'T',submissionKey:'k',decision:'accepted',note:42,requestId:'r2',confirmed:true})
   assert.equal(receipt.note,'')
  }finally{await rm(root,{recursive:true,force:true})}
 })

test('the acceptance record never touches the tracker ledger',async()=>{
  const root=await mkdtemp(join(tmpdir(),'team-accept-'))
  try{
   const projectDir=join(root,'projects','proj')
   await mkdir(projectDir,{recursive:true})
   const ledger=join(projectDir,'tasks.json')
   await writeFile(ledger,JSON.stringify({tasks:[deliveredTask]}),'utf8')
   const before=await import('node:fs/promises').then(m=>m.readFile(ledger,'utf8'))
   const store=managerStore(root)
   await store.recordTaskAcceptance({workspaceId:'ws',slug:'proj',taskId:'T-1',submissionKey:'k1',decision:'accepted',note:'',requestId:'r1',confirmed:true})
   const after=await import('node:fs/promises').then(m=>m.readFile(ledger,'utf8'))
   assert.equal(before,after)
  }finally{await rm(root,{recursive:true,force:true})}
 })
