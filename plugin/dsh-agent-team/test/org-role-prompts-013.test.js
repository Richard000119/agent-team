import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile} from 'node:fs/promises'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {dispatchFixture} from './task-dispatch-fixtures.mjs'

const prompt=(extra={})=>({roleKey:'backend',responsibilities:['职责 中文\r\n|'],inputs:['用户确认'],artifacts:['代码'],reporting:{to:'commander',cadence:'完成后'},constraints:['只生成草稿'],...extra})
const request=(id,extra={})=>({action:'org-profile',workspaceId:'a',requestId:id,profileId:'dev',confirmed:true,...extra})
const provenance=id=>({draftRequestId:randomUUID(),kind:'role-prompt',modelRoute:'configured/model',generatedAt:'2026-11-26T00:00:00Z',adoptedAt:'2026-11-26T00:01:00Z',targetOperationId:id})
const snapshot=async path=>readFile(path).catch(e=>{if(e.code==='ENOENT')return null;throw e})

test('013 real org-profile HTTP saves full prompt and provenance, reopens, and leaves roots/tasks/messages/models untouched',async t=>{
 const h=await dispatchFixture(t);await h.bind()
 let modelCalls=0;h.services.llm.resolveCallConfig=async()=>{modelCalls++;throw Error('unexpected model')}
 const paths=['.agent-team-session-roots/roots.sqlite3','.agent-team-manager/management.json','.agent-team-manager/outcomes.json','projects/demo/tasks.json'].map(p=>join(h.a.path,p))
 const before=await Promise.all(paths.map(snapshot))
 const body=request('normal-role-save',{rolePrompts:{backend:prompt({provenance:provenance('normal-role-save')})}})
 const saved=await h.post(body)
 assert.equal(saved.status,200,JSON.stringify(saved.body));assert.equal(saved.body.changed,true);assert.equal(saved.body.requestId,body.requestId)
 assert.deepEqual(saved.body.org.project.rolePrompts.backend,body.rolePrompts.backend)
 assert.equal(saved.body.entry.requestId,body.requestId)
 const replay=await h.post(body);assert.equal(replay.body.replayed,true);assert.deepEqual(replay.body.org.project.rolePrompts,body.rolePrompts)
 await h.close();const reopened=await dispatchFixture(t,{rootPath:h.base});const view=await reopened.post({action:'org',workspaceId:'a'})
 assert.deepEqual(view.body.org.project.rolePrompts,body.rolePrompts)
 assert.deepEqual(await Promise.all(paths.map(snapshot)),before);assert.equal(h.prompts.length+reopened.prompts.length,0);assert.equal(modelCalls,0)
})
test('013 old omitted map and explicit empty map preserve prompts; retired prompts remain history and never auto restore',async t=>{
 const h=await dispatchFixture(t),p=prompt()
 await h.post(request('seed',{rolePrompts:{backend:p}}))
 assert.deepEqual((await h.post(request('old-client'))).body.org.project.rolePrompts.backend,p)
 assert.deepEqual((await h.post(request('empty-map',{rolePrompts:{}}))).body.org.project.rolePrompts.backend,p)
 const removed=await h.post(request('remove',{profileId:'custom',roles:[{key:'qa',label:'质量'}]}))
 assert.deepEqual(removed.body.org.project.rolePrompts,{})
 assert.deepEqual(removed.body.org.project.rolePromptHistory.map(x=>[x.roleKey,x.prompt,x.authority]),[['backend',p,'history']])
 const restored=await h.post(request('restore'))
 assert.deepEqual(restored.body.org.project.rolePrompts,{});assert.equal(restored.body.org.project.rolePromptHistory.length,1)
 assert.equal(restored.body.org.project.roles.backend,null)
 assert.equal(h.prompts.length,0)
})
test('013 legacy file without extensions reads empty maps; old no-map replay remains byte-equivalent',async t=>{
 const h=await dispatchFixture(t),body=request('legacy-client')
 const first=await h.post(body),again=await h.post(body)
 assert.deepEqual(again,first)
 const path=join(h.a.path,'.agent-team-manager/org.json'),data=JSON.parse(await readFile(path,'utf8'))
 delete data.projects.a.rolePrompts;delete data.projects.a.rolePromptHistory;await writeFile(path,JSON.stringify(data))
 const view=await h.post({action:'org',workspaceId:'a'});assert.deepEqual(view.body.org.project.rolePrompts,{});assert.deepEqual(view.body.org.project.rolePromptHistory,[])
})
test('013 prompt and provenance enter fingerprint, and operation ID binds only explicit real save',async t=>{
 const h=await dispatchFixture(t),p=prompt({provenance:provenance('actual-save')})
 assert.equal((await h.post(request('wrong-save',{rolePrompts:{backend:p}}))).body.code,'TARGET_OPERATION_MISMATCH')
 assert.equal((await h.post(request('actual-save',{rolePrompts:{backend:p}}))).status,200)
 const changed=structuredClone(p);changed.provenance.adoptedAt='2026-11-26T00:02:00Z'
 assert.equal((await h.post(request('actual-save',{rolePrompts:{backend:changed}}))).status,409)
 assert.equal((await h.post(request('preserve-source',{rolePrompts:{backend:p}}))).status,200)
 const edited=structuredClone(p);edited.constraints=['edited']
 assert.equal((await h.post(request('edited',{rolePrompts:{backend:edited}}))).body.code,'TARGET_OPERATION_MISMATCH')
 edited.provenance.targetOperationId='edited'
 assert.equal((await h.post(request('edited',{rolePrompts:{backend:edited}}))).status,200)
})
test('013 strict role prompt validation refuses malformed, orphan, excessive and unknown provenance fields atomically',async t=>{
 const h=await dispatchFixture(t);await h.post(request('valid',{rolePrompts:{backend:prompt()}}))
 const path=join(h.a.path,'.agent-team-manager/org.json'),before=await readFile(path)
 const invalid=[{unknown:prompt()}, {backend:prompt({roleKey:'frontend'})}, {backend:prompt({reporting:{to:'',cadence:'daily'}})}, {backend:prompt({inputs:Array(21).fill('x')})}, {backend:prompt({provenance:{...provenance('bad'),operationState:'local'}})}, {backend:prompt({provenance:{...provenance('bad'),adoptedAt:'2020-01-01T00:00:00Z'}})}, {backend:prompt({extra:true})}, {backend:prompt({responsibilities:Array(3).fill('x'.repeat(25000))})}]
 for(const [i,rolePrompts]of invalid.entries()){
  const result=await h.post(request('invalid-'+i,{rolePrompts}));assert.ok([400,413].includes(result.status),JSON.stringify(result));assert.deepEqual(await readFile(path),before)
 }
 assert.equal(h.prompts.length,0)
})
