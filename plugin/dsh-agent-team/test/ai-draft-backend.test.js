import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createAiDraftService,readAiDraftContext} from '../src/ai-draft-service.js'
import {createAiDraftHost,collectDraftText} from '../src/ai-draft-host.js'
import {createAiDraftRoute} from '../src/ai-draft-route.js'

const request=(kind='command-message',extra={})=>({requestId:randomUUID(),workspaceId:'ws-1',kind,editorRevision:1,input:'请整理',taskRefs:[],allowedContextRefs:[],...extra})
const proposal=(kind='command-message',overrides={})=>kind==='task'?{title:'A',goal:'G',scope:'S',acceptanceCriteria:['A'],dependsOnCandidates:[],...overrides}:kind==='role-prompt'?{roleKey:'developer',responsibilities:['R'],inputs:['I'],artifacts:['A'],reporting:{to:'lead',cadence:'daily'},constraints:['C'],...overrides}:{intent:'dispatch',targetHint:{},body:'B',expectedOutcome:'E',references:[],...overrides}
const fixture=async({run=async()=>JSON.stringify({proposal:proposal(),missingInformation:[]}),root=null,timeoutMs=60000}={})=>{
  const temp=root??await mkdtemp(join(tmpdir(),'ai-draft-'))
  const ctx={workspaceId:'ws-1',canonicalRoot:temp,identity:{projectId:'project-1'},roles:[{key:'developer'}],stores:{mapping:{missions:[{projectId:'project-1',missionId:'mission-1'}]}}}
  const host={available:()=>true,resolveModel:async()=>({modelRoute:'provider/model'}),runModel:run}
  const service=createAiDraftService({host,resolveContext:async(id)=>{assert.equal(id,'ws-1');return ctx},flags:{aiDraft:true},auditRoot:temp,timeoutMs})
  return {temp,ctx,host,service}
}

test('host adapter consumes only completed text and passes resolved config into the live call',async()=>{
  const calls=[]
  const lookup=name=>({
    llm:{resolveCallConfig:async selection=>selection,prepareCall:async(config,signal)=>{calls.push({config,signal});return {config:{...config,resolved:true},stream:async function* (options){calls.push({options});yield {type:'block-start',index:0,blockType:'text'};yield {type:'text-delta',index:0,text:'{"ok":'};yield {type:'block-end',index:0,block:{type:'text',text:'{"ok":true}'}};yield {type:'finish',reason:{kind:'stop'}}}}}},
    sessionController:{modelCatalog:async()=>({groups:[{id:'provider',models:[{id:'model'}]}]})},agentDefaultModel:{currentSelection:()=>({provider:'provider',model:'model'})}
  })[name]
  const adapter=createAiDraftHost({lookup});const model=await adapter.resolveModel(new AbortController().signal)
  assert.equal(model.modelRoute,'provider/model')
  assert.equal(await adapter.runModel(model,{system:'system',input:'safe'},new AbortController().signal),'{"ok":true}')
  assert.equal(calls[1].options.resolved,true);assert.equal(calls[1].options.messages[0].content[0].text,'safe')
})

test('model collector refuses missing/non-stop finish and duplicate completion',async()=>{
  async function* noFinish(){yield {type:'text-delta',index:0,text:'x'}}
  async function* max(){yield {type:'finish',reason:{kind:'max-tokens'}}}
  async function* duplicate(){yield {type:'finish',reason:{kind:'stop'}};yield {type:'finish',reason:{kind:'stop'}}}
  await assert.rejects(collectDraftText(noFinish()),e=>e.code==='MODEL_GENERATION_FAILED')
  await assert.rejects(collectDraftText(max()),e=>e.code==='MODEL_GENERATION_FAILED')
  await assert.rejects(collectDraftText(duplicate()),e=>e.code==='MODEL_GENERATION_FAILED')
})

test('all three schemas generate only validated, side-effect-free proposals',async()=>{
  for(const kind of ['task','role-prompt','command-message']){
    const f=await fixture({run:async()=>JSON.stringify({proposal:proposal(kind),missingInformation:[]})})
    try{const result=await f.service.generate(request(kind));assert.equal(result.kind,kind);assert.equal(result.status,'ok');assert.equal(result.modelRoute,'provider/model');assert.equal(result.contextRefs.length,0)}finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
  }
})

test('malformed schema, fabricated roles, and unselected references are rejected or removed',async()=>{
  const f=await fixture({run:async()=>JSON.stringify({proposal:proposal('role-prompt',{roleKey:'admin'}),missingInformation:[]})})
  try{await assert.rejects(f.service.generate(request('role-prompt')),e=>e.code==='DRAFT_SCHEMA_INVALID')}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
  const g=await fixture({run:async()=>JSON.stringify({proposal:proposal('command-message',{references:['manual:not-selected']}),missingInformation:[]})})
  try{const result=await g.service.generate(request());assert.deepEqual(result.proposal.references,[]);assert.ok(result.missingInformation.length)}finally{await g.service.close();await rm(g.temp,{recursive:true,force:true})}
})

test('command draft preserves raw and escaped model line breaks while still validating the schema',async()=>{
  const body='正文 "标题"\\路径\r\n\r\n- 第一项\n- 第二项'
  const output=JSON.stringify({proposal:proposal('command-message',{body}),missingInformation:[]},null,2)
  const raw=output.replace('\\r\\n\\r\\n','\r\n\r\n').replace('第一项\\n','第一项\n')
  const f=await fixture({run:async(_model,messages)=>{
    const input=JSON.parse(messages.input).input
    assert.equal(input,body)
    return raw
  }})
  try{const result=await f.service.generate(request('command-message',{input:body}));assert.equal(result.proposal.body,body)}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
  const malformed=await fixture({run:async()=>raw.replace('"dispatch"','"invalid"')})
  try{await assert.rejects(malformed.service.generate(request()),e=>e.code==='DRAFT_SCHEMA_INVALID')}
  finally{await malformed.service.close();await rm(malformed.temp,{recursive:true,force:true})}
})

test('explicit context rejects secret paths, traversal, symlinks, and accepts a bounded selected file',async()=>{
  const root=await mkdtemp(join(tmpdir(),'ai-context-'));await mkdir(join(root,'projects','demo'),{recursive:true});await writeFile(join(root,'projects','demo','goal.md'),'goal')
  const context={canonicalRoot:root,roles:[]}
  try{
    assert.equal((await readAiDraftContext(context,{workspaceId:'ws-1',kind:'task',taskRefs:[],allowedContextRefs:['projects/demo/goal.md']})).content[0].text,'goal')
    await (await import('node:fs/promises')).symlink(join(root,'projects','demo'),join(root,'projects','alias'),process.platform==='win32'?'junction':'dir')
    await assert.rejects(readAiDraftContext(context,{workspaceId:'ws-1',kind:'task',taskRefs:[],allowedContextRefs:['projects/alias/goal.md']}),e=>e.code==='PATH_FORBIDDEN')
    for(const ref of ['projects/demo/.env','projects/../outside','C:\\\\outside'])await assert.rejects(readAiDraftContext(context,{workspaceId:'ws-1',kind:'task',taskRefs:[],allowedContextRefs:[ref]}),e=>['CONTEXT_REF_FORBIDDEN','PATH_FORBIDDEN'].includes(e.code))
  }finally{await rm(root,{recursive:true,force:true})}
})

test('durable idempotency returns completed result and prevents replay after restart',async()=>{
  const f=await fixture();const input=request();let calls=0;f.host.runModel=async()=>{calls++;return JSON.stringify({proposal:proposal(),missingInformation:[]})}
  try{
    const result=await f.service.generate(input);assert.equal((await f.service.generate(input)).requestId,result.requestId);assert.equal(calls,1)
    await f.service.close()
    const second=createAiDraftService({host:f.host,resolveContext:async()=>f.ctx,flags:{aiDraft:true},auditRoot:f.temp})
    try{assert.equal((await second.generate(input)).requestId,result.requestId);assert.equal(calls,1);await assert.rejects(second.generate({...input,input:'different'}),e=>e.code==='DRAFT_REQUEST_CONFLICT');assert.equal((await second.status(input.requestId,'ws-1')).state,'ok')}
    finally{await second.close()}
  }finally{await rm(f.temp,{recursive:true,force:true})}
})

test('cancelled or timed out inference never publishes a late result',async()=>{
  const f=await fixture({timeoutMs:15,run:async()=>new Promise(resolve=>setTimeout(()=>resolve(JSON.stringify({proposal:proposal(),missingInformation:[]})),40))})
  const input=request();try{await assert.rejects(f.service.generate(input),e=>e.code==='DRAFT_TIMEOUT');await new Promise(resolve=>setTimeout(resolve,45));assert.equal((await f.service.status(input.requestId,'ws-1')).state,'failed');assert.notEqual((await f.service.status(input.requestId,'ws-1')).result?.status,'ok')}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('route validates contract and scopes status by workspace while retaining error status',async()=>{
  const f=await fixture();const route=createAiDraftRoute({service:{...f.service,status:(id,workspaceId)=>{if(workspaceId!=='ws-1')throw Object.assign(Error('DRAFT_NOT_FOUND'),{code:'DRAFT_NOT_FOUND',status:404});return f.service.status(id,workspaceId)}}})
  const post=async body=>{const response=await route.handle(new Request('http://local/api/agent-team/ai-draft',{method:'POST',body:JSON.stringify(body)}));return {status:response.status,body:await response.json()}}
  try{assert.equal((await post({contractVersion:2,action:'ai-draft-generate'})).status,400);const input=request();await f.service.generate(input);assert.equal((await post({contractVersion:1,action:'ai-draft-status',workspaceId:'other',requestId:input.requestId})).status,404);assert.equal((await post({contractVersion:1,action:'ai-draft-generate',...request('task',{input:'x'.repeat(13000)})})).status,400)}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('concurrent identical requests share one model call',async()=>{
  let calls=0
  const f=await fixture({run:async()=>{calls++;await new Promise(resolve=>setTimeout(resolve,10));return JSON.stringify({proposal:proposal(),missingInformation:[]})}})
  try{const input=request();const result=await Promise.all([f.service.generate(input),f.service.generate({...input})]);assert.equal(calls,1);assert.deepEqual(result[0],result[1])}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('explicit cancellation signals the real model seam and cannot publish late success',async()=>{
  let entered,finish;const started=new Promise(resolve=>{entered=resolve})
  const f=await fixture({run:async(model,messages,signal)=>{entered(signal);return new Promise(resolve=>{finish=()=>resolve(JSON.stringify({proposal:proposal(),missingInformation:[]}))})}})
  const input=request();const pending=f.service.generate(input);const rejected=assert.rejects(pending,e=>e.code==='DRAFT_CANCELLED')
  try{const signal=await started;assert.equal((await f.service.cancel(input.requestId,'ws-1')).cancelled,true);assert.equal(signal.aborted,true);finish();await rejected;assert.equal((await f.service.status(input.requestId,'ws-1')).state,'cancelled')}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('new revision cancels a previous request while preserving the original editor revision',async()=>{
  let entered;const started=new Promise(resolve=>{entered=resolve});let count=0
  const f=await fixture({run:async()=>{if(++count===1){entered();return new Promise(()=>{})}return JSON.stringify({proposal:proposal(),missingInformation:[]})}})
  const first=request(),pending=f.service.generate(first);const rejected=assert.rejects(pending,e=>e.code==='EDITOR_REVISION_STALE')
  try{await started;const second=await f.service.generate(request('command-message',{editorRevision:0}));await rejected;assert.equal(second.editorRevision,0);assert.equal((await f.service.status(first.requestId,'ws-1')).state,'stale')}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('capability probe requires an actual default model and does not persist files',async()=>{
  const f=await fixture()
  try{assert.equal(f.service.capabilities().available,false);assert.equal((await f.service.probe()).available,true);assert.deepEqual(await (await import('node:fs/promises')).readdir(f.temp),[]);f.host.resolveModel=async()=>{throw Object.assign(Error('SECRET'),{code:'MODEL_CATALOG_UNAVAILABLE'})};const caps=await f.service.probe();assert.equal(caps.available,false);assert.equal(caps.reason,'MODEL_CATALOG_UNAVAILABLE');assert.equal(caps.modelRoute,null)}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('model exceptions are sanitized in response status and persisted errors',async()=>{
  const f=await fixture({run:async()=>{throw Error('SECRET provider token xyz')}})
  const input=request();try{await assert.rejects(f.service.generate(input),e=>e.code==='MODEL_GENERATION_FAILED'&&!/SECRET|token/.test(e.message));assert.doesNotMatch(JSON.stringify(await f.service.status(input.requestId,'ws-1')),/SECRET|token/)}
  finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('recovered pending reservation is unknown and cannot be cancelled or regenerated by a new instance',async()=>{
  let entered;const started=new Promise(resolve=>{entered=resolve})
  const f=await fixture({run:async()=>{entered();return new Promise(()=>{})}})
  const input=request();const pending=f.service.generate(input);const rejected=assert.rejects(pending,e=>e.code==='DRAFT_CANCELLED')
  try{
    await started;let calls=0
    const second=createAiDraftService({host:{...f.host,runModel:async()=>{calls++;return '{}'}},resolveContext:async()=>f.ctx,flags:{aiDraft:true},auditRoot:f.temp})
    try{const state=await second.status(input.requestId,'ws-1');assert.equal(state.state,'pending');assert.equal(state.error.code,'DRAFT_OUTCOME_UNKNOWN');await assert.rejects(second.generate(input),e=>e.code==='DRAFT_OUTCOME_UNKNOWN');assert.equal((await second.cancel(input.requestId,'ws-1')).cancelled,false);assert.equal(calls,0)}finally{await second.close()}
  }finally{await f.service.close();await rejected;await rm(f.temp,{recursive:true,force:true})}
})

test('frozen dependency injection seams remain usable without a fake host model implementation',async()=>{
  const temp=await mkdtemp(join(tmpdir(),'ai-seams-'));let calls=0
  const service=createAiDraftService({lookup:key=>key==='agentDefaultModel'?{currentSelection:()=>({provider:'p',model:'m'})}:undefined,catalog:async()=>[{id:'p',models:[{id:'m'}]}],resolveCallConfig:async selection=>selection,runModel:async()=>{calls++;return JSON.stringify({proposal:proposal(),missingInformation:[]})},resolveContext:async()=>({workspaceId:'ws-1',canonicalRoot:temp}),flags:{aiDraft:true},auditRoot:temp})
  try{assert.equal((await service.generate(request())).modelRoute,'p/m');assert.equal(calls,1)}finally{await service.close();await rm(temp,{recursive:true,force:true})}
})

test('entry registers the real draft route, advertises default model, and accepts registered non-tracker workspaces',async()=>{
  const {apply}=await import('../src/index.js');const control=await mkdtemp(join(tmpdir(),'ai-entry-control-')),other=await mkdtemp(join(tmpdir(),'ai-entry-other-'))
  const routes=new Map(),effects=[];let calls=0
  const ctx={connection:{fetch:{register:route=>routes.set(route.path,route)}},workspaceRegistry:{get:id=>id==='other'?{id,path:other,title:'B'}:undefined,list:()=>[{id:'other',path:other,title:'B'}]},sessions:{get:()=>undefined},sessionPersistence:{stat:async()=>null},subagents:{},agentDefaultModel:{currentSelection:()=>({provider:'p',model:'m'})},llm:{resolveCallConfig:async selection=>selection,prepareCall:async config=>({config,stream:async function*(){calls++;yield {type:'block-end',index:0,block:{type:'text',text:JSON.stringify({proposal:proposal(),missingInformation:[]})}};yield {type:'finish',reason:{kind:'stop'}}}})},sessionController:{modelCatalog:async()=>[{id:'p',models:[{id:'m'}]}]},effect:fn=>effects.push(fn()),on:()=>()=>{},logger:{warn:()=>{}}}
  try{
    apply(ctx,{workspaceRoot:control,python:'configured-python',features:{aiDraft:true}})
    const get=await routes.get('/api/agent-team').fetch(new Request('http://local/api/agent-team'))
    const data=await get.json();assert.equal(data.aiDraft.available,true);assert.equal(data.aiDraft.modelRoute,'p/m');assert.equal(data.workspaces[0].tracker,false)
    const route=routes.get('/api/agent-team/ai-draft');assert.deepEqual(route.methods,['POST']);assert.equal(route.requestBody,'buffered')
    const post=async body=>{const response=await route.fetch(new Request('http://local/api/agent-team/ai-draft',{method:'POST',body:typeof body==='string'?body:JSON.stringify(body)}));return {status:response.status,body:await response.json()}}
    const result=await post({contractVersion:1,action:'ai-draft-generate',...request('command-message',{workspaceId:'other'})});assert.equal(result.status,200);assert.equal(result.body.data.proposal.body,'B');assert.equal(calls,1)
    const denied=await post({contractVersion:1,action:'ai-draft-generate',...request('command-message',{workspaceId:'forged'})});assert.equal(denied.status,403);assert.equal(denied.body.error.code,'WORKSPACE_FORBIDDEN');assert.equal(calls,1)
    assert.equal((await post('{broken')).status,400);assert.equal((await post('x'.repeat(1000001))).status,413)
    assert.deepEqual(await (await import('node:fs/promises')).readdir(other),[])
  }finally{for(const effect of effects.reverse())await effect?.();await rm(control,{recursive:true,force:true});await rm(other,{recursive:true,force:true})}
})

test('stable task references use real identity generations and discard fabricated dependency candidates',async()=>{
  const {DatabaseSync}=await import('node:sqlite');const {realpath,readFile}=await import('node:fs/promises');const temp=await mkdtemp(join(tmpdir(),'ai-task-context-')),root=await realpath(temp)
  const ref={workspaceId:'ws-1',workspaceKey:randomUUID(),missionId:randomUUID(),missionGeneration:randomUUID(),taskEntityId:randomUUID(),taskGeneration:randomUUID(),taskId:'T-1'}
  await mkdir(join(root,'.agent-team-workbench-p0'));await mkdir(join(root,'projects','demo'),{recursive:true})
  const at='2026-11-26T00:00:00Z';await writeFile(join(root,'projects','demo','project.json'),JSON.stringify({slug:'demo',created_at:at}));await writeFile(join(root,'projects','demo','tasks.json'),JSON.stringify({tasks:[{id:'T-1',created_at:at,title:'selected'}]}))
  const db=new DatabaseSync(join(root,'.agent-team-workbench-p0','p0.sqlite3'));db.exec('CREATE TABLE bindings(record_json TEXT);CREATE TABLE identities(workspace_key TEXT,entity_id TEXT,generation TEXT,kind TEXT,active INTEGER,parent_mission_id TEXT,locator TEXT,source_origin_json TEXT)')
  db.prepare('INSERT INTO bindings VALUES(?)').run(JSON.stringify({registryWorkspaceId:'ws-1',workspaceKey:ref.workspaceKey,canonicalPath:root}))
  const insert=db.prepare('INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)');insert.run(ref.workspaceKey,ref.missionId,ref.missionGeneration,'mission',1,null,'projects/demo',JSON.stringify({currentStatus:'active',originCreatedAt:at}));insert.run(ref.workspaceKey,ref.taskEntityId,ref.taskGeneration,'task',1,ref.missionId,ref.missionId+'/T-1',JSON.stringify({currentStatus:'active',originCreatedAt:at}));db.close()
  const service=createAiDraftService({host:{available:()=>true,resolveModel:async()=>({modelRoute:'p/m'}),runModel:async()=>JSON.stringify({proposal:proposal('task',{dependsOnCandidates:[{taskRef:ref,reason:'real'},{taskRef:{...ref,taskId:'FAKE'},reason:'fabricated'}]}),missingInformation:[]})},resolveContext:async()=>({workspaceId:'ws-1',canonicalRoot:root}),flags:{aiDraft:true},auditRoot:root})
  try{const result=await service.generate(request('task',{taskRefs:[ref]}));assert.equal(result.proposal.dependsOnCandidates.length,1);assert.equal(result.proposal.dependsOnCandidates[0].taskRef.taskId,'T-1');assert.ok(result.missingInformation.length);assert.equal((await service.status(result.requestId)).state,'ok');await assert.rejects(service.generate(request('task',{taskRefs:[{...ref,taskGeneration:randomUUID()}]})),e=>e.code==='CONTEXT_REF_FORBIDDEN');const audit=JSON.parse(await readFile(join(root,'.agent-team-manager','ai-draft-audit.json'),'utf8'));assert.equal(audit[0].contextRefs[0],'projects/demo/tasks.json#T-1');assert.equal(typeof audit[0].promptHash,'string');assert.equal('input' in audit[0],false)}
  finally{await service.close();await rm(root,{recursive:true,force:true})}
})

test('model collector handles multiple blocks, ignores reasoning, duplicate ends, and late deltas',async()=>{
  async function* chunks(){yield {type:'block-start',index:1,blockType:'reasoning'};yield {type:'text-delta',index:1,text:'private'};yield {type:'block-end',index:1,block:{type:'reasoning',text:'private'}};yield {type:'block-start',index:3,blockType:'text'};yield {type:'text-delta',index:3,text:'A'};yield {type:'block-end',index:3,block:{type:'text',text:'A'}};yield {type:'block-end',index:3,block:{type:'text',text:'BAD'}};yield {type:'text-delta',index:3,text:'BAD'};yield {type:'block-end',index:2,block:{type:'text',text:'B'}};yield {type:'finish',reason:{kind:'stop'}}}
  assert.equal(await collectDraftText(chunks()),'AB')
  for(const reason of ['error','aborted']){async function* failure(){yield {type:'finish',reason:{kind:reason}}}await assert.rejects(collectDraftText(failure()),e=>e.code===(reason==='aborted'?'DRAFT_CANCELLED':'MODEL_GENERATION_FAILED'))}
})

test('invalid JSON and all malformed proposal kinds are recoverable schema failures',async()=>{
  for(const kind of ['task','role-prompt','command-message']){
    for(const output of ['not JSON',JSON.stringify({proposal:{},missingInformation:[]})]){
      const f=await fixture({run:async()=>output});try{await assert.rejects(f.service.generate(request(kind)),e=>e.code==='DRAFT_SCHEMA_INVALID');assert.deepEqual(await (await import('node:fs/promises')).readdir(f.temp),['.agent-team-manager'])}finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
    }
  }
})

test('default model failures never fall back or disclose raw catalog errors',async()=>{
  const catalog=async()=>[{id:'p',models:[{id:'m'}]}]
  for(const selection of [null,{provider:'other',model:'m'},{provider:'p',model:'m',reasoningEffort:'unavailable'}]){
    let calls=0;const adapter=createAiDraftHost({lookup:name=>({llm:{resolveCallConfig:async x=>x,prepareCall:async()=>{calls++}},sessionController:{modelCatalog:catalog},agentDefaultModel:{currentSelection:()=>selection}})[name]})
    await assert.rejects(adapter.resolveModel(),e=>['MODEL_REQUIRED','MODEL_CATALOG_UNAVAILABLE'].includes(e.code));assert.equal(calls,0)
  }
  assert.equal(createAiDraftHost({lookup:()=>undefined}).available(),false)
})

test('bounded concurrency and disabled feature return stable errors before model calls',async()=>{
  const f=await fixture();await f.service.close();let entered;const started=new Promise(resolve=>{entered=resolve});let calls=0
  const service=createAiDraftService({host:{...f.host,runModel:async()=>{calls++;entered();return new Promise(()=>{})}},resolveContext:async()=>f.ctx,flags:{aiDraft:true},auditRoot:f.temp,maxInflight:1})
  const pending=service.generate(request());const rejected=assert.rejects(pending,e=>e.code==='DRAFT_CANCELLED')
  try{await started;await assert.rejects(service.generate(request()),e=>e.code==='RATE_LIMITED'&&e.status===429);assert.equal(calls,1)}finally{await service.close();await rejected;await rm(f.temp,{recursive:true,force:true})}
  const disabled=await fixture();await disabled.service.close();const off=createAiDraftService({host:disabled.host,resolveContext:async()=>disabled.ctx,flags:{aiDraft:false},auditRoot:disabled.temp})
  try{assert.equal((await off.probe()).reason,'AI_DRAFT_DISABLED');await assert.rejects(off.generate(request()),e=>e.code==='AI_DRAFT_DISABLED');assert.deepEqual(await (await import('node:fs/promises')).readdir(disabled.temp),[])}finally{await off.close();await rm(disabled.temp,{recursive:true,force:true})}
})

test('R2: every generate boundary returns an isolated clone for initial, concurrent, replay, and status results',async()=>{
  const f=await fixture();const input=request()
  try{
    const [first,concurrent]=await Promise.all([f.service.generate(input),f.service.generate({...input})])
    first.proposal.body='first mutation';first.contextRefs.push('fake');concurrent.missingInformation.push('second mutation')
    assert.equal(concurrent.proposal.body,'B');assert.deepEqual(concurrent.contextRefs,[])
    const replay=await f.service.generate(input);assert.equal(replay.proposal.body,'B');assert.deepEqual(replay.missingInformation,[]);assert.deepEqual(replay.contextRefs,[])
    const status=await f.service.status(input.requestId,'ws-1');status.result.proposal.body='status mutation'
    assert.equal((await f.service.generate(input)).proposal.body,'B')
  }finally{await f.service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('R2: deterministic close at the durable-reservation boundary prevents inference and settles its owned reservation',async()=>{
  const f=await fixture();await f.service.close();let service,closing,modelCalls=0,resolves=0,closeTriggered=false
  service=createAiDraftService({host:{available:()=>true,resolveModel:async()=>{resolves++;return {modelRoute:'p/m'}},runModel:async()=>{modelCalls++;return JSON.stringify({proposal:proposal(),missingInformation:[]})}},resolveContext:async()=>f.ctx,flags:{aiDraft:true},auditRoot:f.temp,clock:()=>{if(!closeTriggered){closeTriggered=true;closing=service.close()}return Date.now()}})
  const input=request()
  try{
    await assert.rejects(service.generate(input),e=>e.code==='DRAFT_CANCELLED')
    await closing
    assert.equal(modelCalls,0);assert.equal(resolves,0);assert.equal(service.capabilities().available,false)
    const recovered=createAiDraftService({host:f.host,resolveContext:async()=>f.ctx,flags:{aiDraft:true},auditRoot:f.temp})
    try{const state=await recovered.status(input.requestId,'ws-1');assert.equal(state.state,'cancelled');assert.equal(state.error.code,'DRAFT_CANCELLED');await assert.rejects(recovered.generate(input),e=>e.code==='DRAFT_CANCELLED')}
    finally{await recovered.close()}
  }finally{await service.close();await rm(f.temp,{recursive:true,force:true})}
})

test('R2: close waits for preparation and a held authorization cannot reopen the journal after close',async()=>{
  const f=await fixture();await f.service.close();let release,entered;const gate=new Promise(resolve=>{release=resolve}),started=new Promise(resolve=>{entered=resolve});let modelCalls=0
  const service=createAiDraftService({host:{...f.host,runModel:async()=>{modelCalls++;return '{}'}},resolveContext:async()=>{entered();await gate;return f.ctx},flags:{aiDraft:true},auditRoot:f.temp})
  const pending=service.generate(request()),rejected=assert.rejects(pending,e=>e.code==='AI_DRAFT_DISABLED')
  try{await started;let closeFinished=false;const closing=service.close().then(()=>{closeFinished=true});await Promise.resolve();assert.equal(closeFinished,false);release();await closing;await rejected;assert.equal(closeFinished,true);assert.equal(modelCalls,0);assert.deepEqual(await (await import('node:fs/promises')).readdir(f.temp),[])}
  finally{release();await service.close();await rejected;await rm(f.temp,{recursive:true,force:true})}
})
