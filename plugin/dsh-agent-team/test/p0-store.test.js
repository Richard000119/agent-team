import './helpers/p0-extra-cases.js'
import test from 'node:test'
import assert from 'node:assert/strict'
import { fork } from 'node:child_process'
import { randomUUID,createHash } from 'node:crypto'
import { writeFile,readFile,mkdir,copyFile,rename } from 'node:fs/promises'
import { join } from 'node:path'
import { fixture,freezeValid,python,businessBytes } from './helpers/p0-fixture.js'
import { p0Store } from '../src/p0-store.js'
import { pythonProbe,probe } from './helpers/p0-probe.js'
const save=(f,rev,p=f.payload,id=randomUUID())=>f.call('p0-draft-save',{requestId:id,expectedRevision:rev,payload:p})
function worker(){const child=fork(new URL('./helpers/p0-process.js',import.meta.url),[],{stdio:['ignore','ignore','inherit','ipc']});const ready=new Promise(r=>child.once('message',r));return {child,ready,run(message){return new Promise(r=>{child.once('message',m=>r(m.result));child.send(message)})}}}
test('persistent CAS across independent Node→Python processes; third process reads single version',async()=>{
 const f=await fixture();assert.equal((await save(f,0)).data.revision,1);const before=await probe(f.root,'inspect');const a=worker(),b=worker();await Promise.all([a.ready,b.ready]);const base={root:f.root,python,action:'p0-draft-save',input:{...f.scope,draftId:f.draftId,expectedRevision:1,payload:f.payload}}
 const results=await Promise.all([a.run({...base,input:{...base.input,requestId:randomUUID()}}),b.run({...base,input:{...base.input,requestId:randomUUID()}})]);assert.equal(results.filter(r=>r.ok).length,1);assert.equal(results.find(r=>!r.ok).error.code,'REVISION_CONFLICT');const c=worker();await c.ready;const read=await c.run({root:f.root,python,action:'p0-draft-get',input:{...f.scope,draftId:f.draftId}});assert.equal(read.data.revision,2);assert.deepEqual(read.data.payload,f.payload);const after=await probe(f.root,'inspect');assert.equal(after.counts.draft_versions,before.counts.draft_versions+1);assert.equal(after.integrity,'ok')
})
test('full preview/confirm/idempotency/cancel/history/source invalidation and legacy business zero writes',async()=>{
 const f=await fixture();const before=await businessBytes(f);const v=await freezeValid(f);const id=randomUUID();let confirm=await f.call('p0-plan-confirm',{requestId:id,expectedRevision:v.draft.revision,planRevision:v.draft.planRevision,payloadHash:v.preview.payloadHash,acknowledgement:'local-plan-only-not-executed'});assert.equal(confirm.ok,true,JSON.stringify(confirm));const rev=confirm.data.draft.revision;const cid=confirm.data.confirmation.id
 const retry=await f.call('p0-plan-confirm',{requestId:id,expectedRevision:v.draft.revision,planRevision:v.draft.planRevision,payloadHash:v.preview.payloadHash,acknowledgement:'local-plan-only-not-executed'});assert.equal(retry.replayed,true);assert.equal(retry.currentRevision,rev)
 const duplicate=await f.call('p0-plan-confirm',{requestId:randomUUID(),expectedRevision:rev,planRevision:v.draft.planRevision,payloadHash:v.preview.payloadHash,acknowledgement:'local-plan-only-not-executed'});assert.equal(duplicate.data.confirmation.id,cid);assert.equal(duplicate.data.draft.revision,rev)
 const mismatch=await f.call('p0-plan-confirm',{requestId:id,expectedRevision:rev,planRevision:99,payloadHash:v.preview.payloadHash,acknowledgement:'local-plan-only-not-executed'});assert.equal(mismatch.error.code,'REQUEST_ID_CONFLICT')
 let r=await save(f,rev,v.payload);assert.equal(r.data.planRevision,v.draft.planRevision);assert.equal(r.data.confirmation.id,cid)
 const p=structuredClone(v.payload);p.tasks[2].description+='变更';r=await save(f,r.data.revision,p);assert.equal(r.data.planRevision,v.draft.planRevision+1);assert.equal(r.data.effectiveConfirmation,null);assert.ok(r.data.confirmationHistory.some(x=>x.id===cid));assert.ok(r.data.confirmationHistory.some(x=>x.kind==='invalidated'))
 const validate=await f.call('p0-plan-validate',{expectedRevision:r.data.revision});confirm=await f.call('p0-plan-confirm',{requestId:randomUUID(),expectedRevision:r.data.revision,planRevision:r.data.planRevision,payloadHash:validate.data.payloadHash,acknowledgement:'local-plan-only-not-executed'});assert.equal(confirm.ok,true)
 const cancel=await f.call('p0-plan-cancel',{requestId:randomUUID(),expectedRevision:confirm.data.draft.revision,confirmationId:confirm.data.confirmation.id,reason:' 本地取消 |\n'});assert.equal(cancel.data.draft.effectiveConfirmation,null);assert.ok(cancel.data.draft.confirmationHistory.some(x=>x.kind==='cancelled'))
 const exported=await f.call('p0-export',{expectedRevision:cancel.data.draft.revision});assert.equal(createHash('sha256').update(exported.data.content).digest('hex'),exported.data.sha256)
 assert.deepEqual(await businessBytes(f),before)
 await writeFile(join(f.root,'projects','crm-options','goal.md'),'不同目标');r=await f.call('p0-plan-validate',{expectedRevision:cancel.data.draft.revision});assert.equal(r.error.code,'SOURCE_CHANGED');const draft=await f.call('p0-draft-get');assert.equal(draft.data.stale,true)
})
test('production authority unavailable, injected actor cannot be self-reported; strict shape guards',async()=>{
 const f=await fixture({authority:false});const s=await save(f,0);assert.equal(s.ok,true)
 const r=await f.call('p0-plan-confirm',{requestId:randomUUID(),expectedRevision:1,planRevision:1,payloadHash:s.data.payloadHash,acknowledgement:'local-plan-only-not-executed',_authority:{canConfirmLocalPlans:true,actor:{kind:'human',id:'fake',evidenceRef:'fake'}}});assert.equal(r.error.code,'CONFIRM_AUTHORITY_UNAVAILABLE')
 const bad=structuredClone(f.payload);bad.tasks=[];bad.actualModel='fake';assert.equal((await save(f,1,bad)).error.code,'UNKNOWN_FIELD')
 const foreign=await fixture();assert.equal((await f.store.request('p0-draft-get',{...foreign.scope,draftId:f.draftId})).error.code,'IDENTITY_REQUIRED')
})
test('actual Python process kill at BEGIN/pre-COMMIT/post-COMMIT recovers integrity and exactly-once request',async()=>{
 const f=await fixture();await save(f,0);let revision=1
 for(const mode of ['begin','before-commit','after-commit']){
  const requestId=randomUUID();const input={...f.scope,action:'p0-draft-save',draftId:f.draftId,requestId,expectedRevision:revision,payload:f.payload};const proc=pythonProbe(f.root,mode,input);await proc.barrier;proc.child.kill();await proc.done
  const inspect=await probe(f.root,'inspect');assert.equal(inspect.integrity,'ok');assert.deepEqual(inspect.fk,[])
  const request=await f.store.request('p0-request-get',{...f.scope,requestId});if(mode==='after-commit'){revision++;assert.equal(request.ok,true);assert.equal(request.data.result.data.revision,revision)}else{assert.equal(request.error.code,'REQUEST_NOT_FOUND')}
  assert.equal((await f.call('p0-draft-get')).data.revision,revision)
 }
})
test('readback failure yields unknown but original request recovers; IO/FULL rollback; busy lock; backup restore',async()=>{
 const f=await fixture();const v=await freezeValid(f);const req={...f.scope,action:'p0-plan-confirm',draftId:f.draftId,requestId:randomUUID(),expectedRevision:v.draft.revision,planRevision:v.draft.planRevision,payloadHash:v.preview.payloadHash,acknowledgement:'local-plan-only-not-executed',_authority:{canConfirmLocalPlans:true,actor:{kind:'human',id:'fixture-human',evidenceRef:'fixture:local-test-only'}}}
 const failed=await probe(f.root,'readback-fail',req);assert.equal(failed.error.code,'STORAGE_RESULT_UNKNOWN');const recovered=await f.store.request('p0-request-get',{...f.scope,requestId:req.requestId});assert.equal(recovered.ok,true);let rev=recovered.data.result.data.draft.revision
 for(const mode of ['full','ioerr']){const fail=await probe(f.root,mode,{...f.scope,action:'p0-draft-save',draftId:f.draftId,requestId:randomUUID(),expectedRevision:rev,payload:v.payload});assert.equal(fail.ok,false);assert.equal(fail.status,503);assert.equal((await f.call('p0-draft-get')).data.revision,rev)}
 const busy=pythonProbe(f.root,'busy');await busy.barrier;const locked=await save(f,rev,v.payload);assert.equal(locked.error.code,'STORAGE_BUSY');busy.release();await busy.done
 const manifest=await probe(f.root,'backup');const raw=await readFile(join(f.root,'.agent-team-workbench-p0','backups','fixture-p0.sqlite3'));assert.equal(createHash('sha256').update(raw).digest('hex'),manifest.sha256)
 const restore=await fixture();await writeFile(join(restore.root,'.agent-team-workbench-p0','p0.sqlite3'),raw);const inspect=await probe(restore.root,'inspect');assert.equal(inspect.integrity,'ok');assert.deepEqual(inspect.counts,manifest.counts);assert.deepEqual(inspect.revisions,manifest.revisions);assert.deepEqual(inspect.confirmations,manifest.confirmations);assert.equal((await restore.store.request('p0-read',restore.bootstrap)).data.identityStatus,'identity_conflict')
})
