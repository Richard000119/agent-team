import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {readFile} from 'node:fs/promises';
import {draftContextOptions} from '../src/draft-editor.js';
import {draftEditorFixture} from './draft-editor-fixture.mjs';

test('selected P0 task/file choices travel through actual HTTP, enter model context and sanitized audit only when chosen',async t=>{
 const h=await draftEditorFixture(t),choices=draftContextOptions(h.snapshot,'a',h.scope);assert.equal(choices.tasks.length,1);assert.deepEqual(choices.contexts.filter(row=>!row.reason).map(row=>row.locator),['projects/demo/goal.md','projects/demo/tasks.json','manual:goal']);
 const request={requestId:randomUUID(),workspaceId:'a',kind:'command-message',editorRevision:7,input:JSON.stringify({intent:'handover',targetHint:'not-authority'}),taskRefs:[choices.tasks[0]],allowedContextRefs:['projects/demo/goal.md'],missionScope:h.scope};
 const result=await h.post({contractVersion:1,action:'ai-draft-generate',...request});assert.equal(result.status,200,JSON.stringify(result.body));assert.deepEqual(result.body.data.contextRefs,['projects/demo/goal.md','projects/demo/tasks.json#DEP-1']);assert.equal(result.body.data.proposal.references[0],'projects/demo/goal.md');
 const sent=JSON.stringify(h.calls[0].messages.input);assert.match(sent,/SELECTED_GOAL_A/);assert.match(sent,/SELECTED_TASK_A/);assert.doesNotMatch(sent,/UNSELECTED_PRIVATE_SENTINEL_A|FOREIGN_SENTINEL_B/);
 const audit=await h.audit();assert.equal(audit[0].requestId,request.requestId);assert.equal(audit[0].workspaceId,'a');assert.deepEqual(audit[0].contextRefs,result.body.data.contextRefs);assert.equal(audit[0].modelRoute,'isolated-provider/actual-route');assert.equal(audit[0].promptHash.length>0,true);assert.equal('input' in audit[0],false);assert.equal(JSON.stringify(audit[0]).includes('SELECTED_GOAL_A'),false);
});

test('selected manual background enters actual model input and audit retains metadata without body',async t=>{
 const h=await draftEditorFixture(t),options=draftContextOptions(h.snapshot,'a');assert.equal(options.contexts.find(row=>row.locator==='manual:goal').reason,'');
 const result=await h.post({contractVersion:1,action:'ai-draft-generate',requestId:randomUUID(),workspaceId:'a',kind:'command-message',editorRevision:2,input:'{}',taskRefs:[],allowedContextRefs:['manual:goal'],missionScope:h.scope});assert.equal(result.status,200,JSON.stringify(result.body));assert.match(JSON.stringify(h.calls[0].messages.input),new RegExp(h.manualValue));assert.deepEqual(result.body.data.contextRefs,['manual:goal']);assert.equal(result.body.data.contextEvidence[0].ref,'manual:goal');assert.equal(JSON.stringify(await h.audit()).includes(h.manualValue),false);
});

test('unreadable and sensitive candidates explain refusal and missing HTTP source identifies the exact selection',async t=>{
 const h=await draftEditorFixture(t),options=draftContextOptions(h.snapshot,'a');assert.ok(options.contexts.find(row=>row.locator.endsWith('.env')).reason.includes('不在允许范围'));assert.ok(options.contexts.find(row=>row.locator.endsWith('missing.md')).reason.includes('不可读取'));
 const response=await h.post({contractVersion:1,action:'ai-draft-generate',requestId:randomUUID(),workspaceId:'a',kind:'task',editorRevision:0,input:'draft',taskRefs:[],allowedContextRefs:['projects/demo/goal.md','projects/demo/missing.md']});assert.equal(response.status,403);assert.equal(response.body.error.fields[0].path,'/allowedContextRefs/1');assert.equal(response.body.error.fields[0].ref,'projects/demo/missing.md');assert.equal(h.calls.length,0);
});

test('actual route returns machine rejection and preserves the exact old identity scope without model call',async t=>{
 const h=await draftEditorFixture(t),bad={requestId:randomUUID(),workspaceId:'a',kind:'task',editorRevision:2,input:'draft',taskRefs:[{...h.ref,taskGeneration:randomUUID()}],allowedContextRefs:[]};const response=await h.post({contractVersion:1,action:'ai-draft-generate',...bad});assert.equal(response.status,403);assert.equal(response.body.error.code,'CONTEXT_REF_FORBIDDEN');assert.equal(h.calls.length,0);
});

test('same selected request ID is idempotent and a changed body conflicts through HTTP',async t=>{
 const h=await draftEditorFixture(t),body={contractVersion:1,action:'ai-draft-generate',requestId:randomUUID(),workspaceId:'a',kind:'task',editorRevision:0,input:'one',taskRefs:[],allowedContextRefs:['projects/demo/goal.md'],missionScope:h.scope};const first=await h.post(body),replay=await h.post(body);assert.equal(first.status,200);assert.deepEqual(replay.body.data,first.body.data);assert.equal(h.calls.length,1);const conflict=await h.post({...body,input:'two'});assert.equal(conflict.status,409);assert.equal(conflict.body.error.code,'DRAFT_REQUEST_CONFLICT');
});
