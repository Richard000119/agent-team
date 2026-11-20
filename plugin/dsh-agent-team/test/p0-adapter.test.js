import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdir,writeFile,readFile,rename } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fixture,businessBytes,python } from './helpers/p0-fixture.js'
import { readP0Sources } from '../src/p0-adapter.js'
test('direct workspace reader preserves bytes, unknown fields, history order, manual seven fields and event tail',async()=>{
 const f=await fixture();const before=await businessBytes(f);const s=await readP0Sources({root:f.root,python,workspaceId:'fixture-root'});assert.equal(s.errors.length,0);const m=s.missions[0];assert.equal(m.legacy.tasksDocument.extension.keep,' 顶层 ');assert.deepEqual(m.legacy.tasks[0].review_history,[m.legacy.tasks[0].review,m.legacy.tasks[0].review]);assert.equal(m.legacy.events.length,100);assert.equal(m.legacy.events[0].index,5);assert.equal(m.coverage.events.total,null);for(const [key,value]of Object.entries(f.context))assert.equal(m.legacy.manualContext[key],value);for(const [key,name]of [['metadata','project.json'],['tasks','tasks.json'],['goal','goal.md'],['events','events.jsonl'],['decisions','decisions.json']])assert.equal(m.sources[key].text,f.files[name]);assert.deepEqual(await businessBytes(f),before)
 await mkdir(join(f.root,'projects','broken'));await writeFile(join(f.root,'projects','broken','project.json'),'broken');const partial=await readP0Sources({root:f.root,python,workspaceId:'fixture-root'});assert.equal(partial.missions.length,1);assert.equal(partial.partial,true);assert.ok(partial.errors.length)
 await rename(join(f.root,'agent_team.py'),join(f.root,'agent_team.off'));const stale=await readP0Sources({root:f.root,python,workspaceId:'fixture-root'});assert.equal(stale.stale,true);assert.equal(stale.missions.length,1);assert.equal(stale.observedAt,partial.observedAt)
})
test('same slug roots are independent; created_at and observed missing/reappearance conflict',async()=>{
 const a=await fixture(),b=await fixture();assert.notEqual(a.scope.workspaceKey,b.scope.workspaceKey);assert.notEqual(a.scope.missionIdentity.missionId,b.scope.missionIdentity.missionId)
 const metadata=JSON.parse(a.files['project.json']);metadata.created_at='2099-01-01T00:00:00+00:00';await writeFile(join(a.root,'projects','crm-options','project.json'),JSON.stringify(metadata));let r=await a.store.request('p0-read',a.bootstrap);assert.equal(r.data.missions[0].identityStatus,'identity_conflict');r=await a.call('p0-draft-save',{requestId:randomUUID(),expectedRevision:0,payload:a.payload});assert.equal(r.error.code,'GENERATION_CONFLICT')
 await b.store.request('p0-read',b.bootstrap);await rename(join(b.root,'projects','crm-options'),join(b.root,'hidden'));await b.store.request('p0-read',b.bootstrap);await rename(join(b.root,'hidden'),join(b.root,'projects','crm-options'));r=await b.store.request('p0-read',b.bootstrap);assert.equal(r.data.missions[0].identityStatus,'identity_conflict');r=await b.call('p0-draft-save',{requestId:randomUUID(),expectedRevision:0,payload:b.payload});assert.equal(r.error.code,'GENERATION_CONFLICT')
})
