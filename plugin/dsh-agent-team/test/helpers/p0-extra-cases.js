import test from 'node:test'
import assert from 'node:assert/strict'
import { randomUUID } from 'node:crypto'
import { readFile,writeFile,rename,cp } from 'node:fs/promises'
import { p0Store } from '../../src/p0-store.js'
import { python } from './p0-fixture.js'
import { join } from 'node:path'
import { fixture,freezeValid } from './p0-fixture.js'
import { probe,pythonProbe } from './p0-probe.js'
test('copy requires reconciliation, fork changes UUID and move requires absent old root',async()=>{
 const source=await fixture();const target=await fixture();await cp(join(source.root,'.agent-team-workbench-p0'),join(target.root,'.agent-team-workbench-p0'),{recursive:true,force:true});let read=await target.store.request('p0-read',target.bootstrap);assert.equal(read.data.identityStatus,'identity_conflict')
 const bind={...target.bootstrap,workspaceKey:source.scope.workspaceKey,mode:'move',requestId:randomUUID(),expectedRevision:1,candidateHash:read.data.bindingCandidateHash,attestation:{label:'fixture','statement':'仅测试副本迁移'},previousWorkspaceKey:source.scope.workspaceKey,targetSlug:null}
 let r=await target.store.request('p0-bind',bind);assert.equal(r.error.code,'IDENTITY_RECONCILIATION_REQUIRED');r=await target.store.request('p0-bind',{...bind,mode:'restore',requestId:randomUUID()});assert.equal(r.error.code,'IDENTITY_RECONCILIATION_REQUIRED')
 r=await target.store.request('p0-bind',{...bind,mode:'fork',requestId:randomUUID()});assert.equal(r.ok,true);assert.notEqual(r.data.binding.workspaceKey,source.scope.workspaceKey)
 const moved=source.root+'-moved';await rename(source.root,moved);const store=p0Store({root:moved,python});read=await store.request('p0-read',source.bootstrap);r=await store.request('p0-bind',{...bind,...source.bootstrap,workspaceKey:source.scope.workspaceKey,mode:'move',requestId:randomUUID(),candidateHash:read.data.bindingCandidateHash});assert.equal(r.ok,true);assert.equal(r.data.binding.workspaceKey,source.scope.workspaceKey);assert.equal(r.data.binding.pathAliases.length,1);assert.ok(r.data.binding.pathAliases[0].toLowerCase().endsWith(source.root.split('\\').at(-1).toLowerCase()))
})
// Imported by p0-store.test.js; all mutations target newly created temporary roots.
test('unknown schema and truncated isolated database are preserved, never rebuilt',async()=>{
 for(const mode of ['schema-high','truncate']){
  const f=await fixture();const path=join(f.root,'.agent-team-workbench-p0','p0.sqlite3');if(mode==='schema-high')await probe(f.root,'schema-high');else await writeFile(path,Buffer.from('broken sqlite fixture'))
  const before=await readFile(path);const r=await f.call('p0-draft-get');assert.equal(r.ok,false);assert.equal(r.error.code,mode==='schema-high'?'SCHEMA_UNSUPPORTED':'STORAGE_CORRUPT');assert.deepEqual(await readFile(path),before)
 }
})
test('confirmation survives precommit killed mutation; postcommit confirmation is recovered exactly once',async()=>{
 const f=await fixture();const v=await freezeValid(f);const request={...f.scope,action:'p0-plan-confirm',draftId:f.draftId,requestId:randomUUID(),expectedRevision:v.draft.revision,planRevision:v.draft.planRevision,payloadHash:v.preview.payloadHash,acknowledgement:'local-plan-only-not-executed',_authority:{canConfirmLocalPlans:true,actor:{kind:'human',id:'fixture-human',evidenceRef:'fixture:local-test-only'}}}
 let child=pythonProbe(f.root,'after-commit',request);await child.barrier;child.child.kill();await child.done;let r=await f.call('p0-draft-get');assert.ok(r.data.confirmation);const cid=r.data.confirmation.id,rev=r.data.revision
 const p=structuredClone(v.payload);p.tasks[0].description+='变';child=pythonProbe(f.root,'before-commit',{...f.scope,action:'p0-draft-save',draftId:f.draftId,requestId:randomUUID(),expectedRevision:rev,payload:p});await child.barrier;child.child.kill();await child.done;r=await f.call('p0-draft-get');assert.equal(r.data.confirmation.id,cid);assert.equal(r.data.revision,rev);const inspection=await probe(f.root,'inspect');assert.equal(inspection.counts.confirmations,1);assert.equal(inspection.integrity,'ok')
})
