import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,rm,realpath} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash,randomUUID} from 'node:crypto'
import {fixture,businessBytes} from './helpers/p0-fixture.js'
import {createAiDraftService} from '../src/ai-draft-service.js'
import {createAiDraftRoute} from '../src/ai-draft-route.js'
import {createAiDraftHost} from '../src/ai-draft-host.js'
import {canonicalize} from '../src/p0-contract.js'
const hash=v=>createHash('sha256').update(canonicalize(v)).digest('hex')
const req=patch=>({requestId:randomUUID(),workspaceId:'fixture-root',kind:'task',editorRevision:1,input:'013_INPUT_SENTINEL',taskRefs:[],allowedContextRefs:[],...patch})
async function setup(t,useAdapter=false){
 const f=await fixture();let calls=0,messages=null,modelResolutions=0
 const context={workspaceId:'fixture-root',canonicalRoot:await realpath(f.root),stores:{p0:f.store},roles:[{key:'backend'}]}
 const output=()=>JSON.stringify({proposal:{title:'Draft',goal:'Goal',scope:'Scope',acceptanceCriteria:[],dependsOnCandidates:[]},missingInformation:[]})
 const host=useAdapter?createAiDraftHost({lookup:key=>({
  agentDefaultModel:{currentSelection:()=>({provider:'configured',model:'model'})},
  sessionController:{modelCatalog:async()=>[{id:'configured',models:[{id:'model'}]}]},
  llm:{resolveCallConfig:async selection=>{modelResolutions++;return selection},prepareCall:async config=>({config,stream:async function*(options){
   calls++;assert.equal(options.provider,'configured');assert.equal(options.messages.length,1);assert.equal(options.messages[0].source.kind,'dsh-agent-team-draft')
   messages={system:options.system,input:options.messages[0].content[0].text}
   yield {type:'block-end',index:0,block:{type:'text',text:output()}};yield {type:'finish',reason:{kind:'stop'}}
  }})},
 })[key]}):{available:()=>true,resolveModel:async()=>{modelResolutions++;return {modelRoute:'configured/model'}},runModel:async(_m,input)=>{calls++;messages=input;return output()}}
 const make=()=>createAiDraftService({host,resolveContext:async()=>context,flags:{aiDraft:true},auditRoot:f.root})
 const service=make();t.after(async()=>{await service.close();await rm(f.root,{recursive:true,force:true})})
 return {f,context,service,make,get calls(){return calls},get messages(){return messages},get modelResolutions(){return modelResolutions}}
}
async function save(f){const s=await f.call('p0-draft-save',{requestId:randomUUID(),expectedRevision:0,payload:f.payload});assert.equal(s.ok,true,JSON.stringify(s));return s.data}
const auditPath=f=>join(f.root,'.agent-team-manager/ai-draft-audit.json')
test('013 real P0 manual selected values reach model exactly; audit stores only locator/hash metadata and business bytes stay unchanged',async t=>{
 const h=await setup(t),before=await businessBytes(h.f)
 const refs=['manual:goal','manual:architecture'],result=await h.service.generate(req({allowedContextRefs:refs}))
 const sent=JSON.parse(h.messages.input)
 assert.deepEqual(sent.context,refs.map(locator=>({locator,text:h.f.context[locator.slice(7)]})))
 assert.doesNotMatch(h.messages.input,/stack 中文|knownIssues 中文|decisions/)
 assert.deepEqual(result.contextRefs,refs);assert.equal(result.contextEvidence[0].sha256,hash(h.f.context.goal))
 const audit=JSON.parse(await readFile(auditPath(h.f),'utf8'))
 assert.equal(audit[0].promptHash,hash(h.messages));assert.deepEqual(audit[0].contextEvidence,result.contextEvidence)
 assert.doesNotMatch(JSON.stringify(audit),/013_INPUT_SENTINEL|goal 中文|architecture 中文|system|responsibilities/)
 assert.deepEqual(await businessBytes(h.f),before);assert.equal(h.calls,1)
})
test('013 actual P0 saved draft preview hash differs from payload hash; full and background locators ingest real payload/revision without changing P0 semantics',async t=>{
 const h=await setup(t,true),saved=await save(h.f),before=await businessBytes(h.f)
 assert.notEqual(saved.payloadHash,hash(saved.payload));assert.equal(saved.payloadHash,saved.source.sha256)
 const full='draft:'+h.f.draftId
 const result=await h.service.generate(req({allowedContextRefs:[full,full+'/background']}))
 assert.deepEqual(JSON.parse(h.messages.input).context,[{locator:full,content:saved.payload,revision:saved.revision},{locator:full+'/background',content:saved.payload.background,revision:saved.revision}])
 assert.equal(result.contextEvidence[0].sourceHash,saved.payloadHash);assert.equal(result.contextEvidence[0].sha256,hash(saved.payload));assert.equal(result.contextEvidence[1].sha256,hash(saved.payload.background))
 const current=await h.f.call('p0-draft-get');assert.equal(current.data.revision,saved.revision);assert.equal(current.data.payloadHash,saved.payloadHash)
 const audit=JSON.parse(await readFile(auditPath(h.f),'utf8'));assert.equal(audit[0].promptHash,hash(h.messages));assert.deepEqual(audit[0].contextEvidence,result.contextEvidence);assert.doesNotMatch(JSON.stringify(audit),/背景|缺口|013_INPUT_SENTINEL|expectedDeliverables/)
 assert.deepEqual(await businessBytes(h.f),before)
})
test('013 mixed selected batch fails atomically with accurate safe index; fields survive route, status, replay and restart',async t=>{
 const h=await setup(t),request=req({allowedContextRefs:['manual:goal','manual:unsupported']}),route=createAiDraftRoute({service:h.service})
 const response=await route.handle(new Request('http://test/api/agent-team/ai-draft',{method:'POST',body:JSON.stringify({contractVersion:1,action:'ai-draft-generate',...request})})),body=await response.json()
 const fields=[{path:'/allowedContextRefs/1',code:'CONTEXT_REF_FORBIDDEN',ref:'manual:unsupported'}]
 assert.equal(response.status,403);assert.deepEqual(body.error,{code:'CONTEXT_REF_FORBIDDEN',message:'CONTEXT_REF_FORBIDDEN',fields})
 const state=await h.service.status(request.requestId,request.workspaceId);assert.deepEqual(state.error.fields,fields)
 state.error.fields[0].code='MUTATED';assert.deepEqual((await h.service.status(request.requestId,request.workspaceId)).error.fields,fields)
 await assert.rejects(h.service.generate(request),e=>{assert.deepEqual(e.fields,fields);return e.code==='CONTEXT_REF_FORBIDDEN'})
 await h.service.close();const restarted=h.make();try{await assert.rejects(restarted.generate(request),e=>{assert.deepEqual(e.fields,fields);return e.status===403});assert.deepEqual((await restarted.status(request.requestId,request.workspaceId)).error.fields,fields)}finally{await restarted.close()}
 assert.equal(h.calls,0);assert.equal(h.modelResolutions,0);await assert.rejects(readFile(auditPath(h.f)),{code:'ENOENT'})
})
test('013 bad/absolute/sensitive refs and malformed task selection give bounded per-item reasons without body/path echoes',async t=>{
 const h=await setup(t)
 for(const ref of ['C:/Users/private.txt','projects/crm-options/.env','projects/crm-options/secrets/data.txt','projects/crm-options/../material.txt','draft:bad-id']){
  const route=createAiDraftRoute({service:h.service}),r=await route.handle(new Request('http://test',{method:'POST',body:JSON.stringify({contractVersion:1,action:'ai-draft-generate',...req({allowedContextRefs:[ref]})})})),b=await r.json()
  assert.equal(b.error.fields[0].path,'/allowedContextRefs/0');assert.equal(b.error.fields[0].code,b.error.code)
  if(!ref.startsWith('draft:'))assert.equal('ref'in b.error.fields[0],false)
  assert.doesNotMatch(JSON.stringify(b),/C:\/Users|\.env|secrets\/data|material\.txt/)
 }
 await assert.rejects(h.service.generate(req({taskRefs:[{taskId:'BODY_SECRET_SENTINEL'}]})),e=>{assert.deepEqual(e.fields,[{path:'/taskRefs/0',code:'INVALID_FIELD'}]);return e.code==='INVALID_FIELD'})
 assert.equal(h.calls,0)
})
test('013 actual P0 stale draft refuses before model/audit with exact selected locator index',async t=>{
 const h=await setup(t);await save(h.f)
 await writeFile(join(h.f.root,'projects/crm-options/goal.md'),'# changed source\n')
 const actual=await h.f.call('p0-draft-get');assert.equal(actual.data.stale,true)
 await assert.rejects(h.service.generate(req({allowedContextRefs:['draft:'+h.f.draftId]})),e=>e.code==='CONTEXT_REF_FORBIDDEN'&&e.fields[0].path==='/allowedContextRefs/0')
 assert.equal(h.calls,0);await assert.rejects(readFile(auditPath(h.f)),{code:'ENOENT'})
})
test('013 real getter response with wrong identity/revision/source hash is refused rather than silently omitting selected draft',async t=>{
 const h=await setup(t);await save(h.f);const actual=h.f.store.request.bind(h.f.store)
 for(const mutation of ['identity','revision','sourceHash']){
  h.context.stores.p0={request:async(action,input)=>{
   const r=await actual(action,input)
   if(action==='p0-draft-get'&&r.ok){if(mutation==='identity')r.data.missionIdentity.generation=randomUUID();if(mutation==='revision')r.data.revision=0;if(mutation==='sourceHash')r.data.source.sha256='0'.repeat(64)}
   return r
  }}
  await assert.rejects(h.service.generate(req({allowedContextRefs:['draft:'+h.f.draftId]})),e=>e.code==='CONTEXT_REF_FORBIDDEN'&&e.fields[0].path==='/allowedContextRefs/0')
 }
 assert.equal(h.calls,0);assert.equal(h.modelResolutions,0)
})
