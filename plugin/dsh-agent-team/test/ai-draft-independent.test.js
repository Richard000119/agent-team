import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp, readdir, rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createAiDraftService} from '../src/ai-draft-service.js'
import {createAiDraftRoute} from '../src/ai-draft-route.js'
import {collectDraftText} from '../src/ai-draft-host.js'

const request = (patch={}) => ({requestId:randomUUID(),workspaceId:'alpha',kind:'command-message',editorRevision:0,input:'A human message',taskRefs:[],allowedContextRefs:[],...patch})
const output = () => JSON.stringify({proposal:{intent:'follow-up',targetHint:{},body:'Please report progress',expectedOutcome:'A progress report',references:[]},missingInformation:[]})
const deferred = () => {let resolve;const promise=new Promise(done=>{resolve=done});return {promise,resolve}}

async function setup(t, options={}) {
  const root=await mkdtemp(join(tmpdir(),'ai-independent-'))
  const services=[]
  let calls=0,allowed=true
  const host={available:()=>true,resolveModel:async()=>({modelRoute:'configured/model'}),runModel:async(...args)=>{calls++;return options.run ? options.run(...args) : output()}}
  const resolveContext=async workspaceId=>{
    if(!allowed)throw Object.assign(Error('WORKSPACE_FORBIDDEN'),{code:'WORKSPACE_FORBIDDEN',status:403})
    return {workspaceId,canonicalRoot:root,roles:[]}
  }
  function open(patch={}){const service=createAiDraftService({host,resolveContext,flags:{aiDraft:true},auditRoot:root,...options,...patch});services.push(service);return service}
  t.after(async()=>{await Promise.allSettled(services.map(service=>service.close()));await rm(root,{recursive:true,force:true})})
  return {root,open,get calls(){return calls},revoke(){allowed=false}}
}

test('independent: status and cancel for an unknown request are pure reads',async t=>{
  const f=await setup(t),service=f.open(),id=randomUUID()
  const before=await readdir(f.root)
  for(const method of ['status','cancel'])await assert.rejects(service[method](id,'alpha'),error=>error.code==='DRAFT_NOT_FOUND'&&error.status===404)
  assert.deepEqual(await readdir(f.root),before)
  assert.equal(f.calls,0)
})

test('independent: real route refuses other-workspace status and cancellation without disclosing the result',async t=>{
  const f=await setup(t),service=f.open(),input=request()
  await service.generate(input)
  const route=createAiDraftRoute({service})
  for(const action of ['ai-draft-status','ai-draft-cancel']){
    const response=await route.handle(new Request('http://local/api/agent-team/ai-draft',{method:'POST',body:JSON.stringify({action,contractVersion:1,requestId:input.requestId,workspaceId:'beta'})}))
    assert.equal(response.status,404)
    const body=await response.json()
    assert.equal(body.error.code,'DRAFT_NOT_FOUND')
    assert.equal(body.data,undefined)
    assert.doesNotMatch(JSON.stringify(body),/Please report progress/)
  }
  assert.equal((await service.status(input.requestId,'alpha')).state,'ok')
  assert.equal(f.calls,1)
})

test('independent: request property order does not change idempotency and replay values cannot poison stored results',async t=>{
  const f=await setup(t),service=f.open(),input=request()
  const first=await service.generate(input)
  first.proposal.body='Caller mutation'
  const reordered=Object.fromEntries(Object.entries(input).reverse())
  assert.equal((await service.generate(reordered)).proposal.body,'Please report progress')
  const status=await service.status(input.requestId,'alpha');status.result.proposal.body='Status mutation'
  assert.equal((await service.status(input.requestId,'alpha')).result.proposal.body,'Please report progress')
  await service.close()
  const reopened=f.open()
  const durable=await reopened.generate(reordered);durable.proposal.body='Reopened caller mutation'
  assert.equal((await reopened.generate(input)).proposal.body,'Please report progress')
  const durableStatus=await reopened.status(input.requestId,'alpha');durableStatus.result.proposal.body='Reopened status mutation'
  assert.equal((await reopened.status(input.requestId,'alpha')).result.proposal.body,'Please report progress')
  assert.equal(f.calls,1)
})

test('independent: expired result bodies preserve the durable fingerprint and never regenerate after reopen',async t=>{
  let now=1
  const f=await setup(t,{maxRecords:1,clock:()=>now++}),service=f.open(),first=request(),second=request()
  await service.generate(first);await service.generate(second);await service.close()
  const recovered=f.open()
  const state=await recovered.status(first.requestId,'alpha')
  assert.equal(state.state,'failed');assert.equal(state.error.code,'DRAFT_RESULT_EXPIRED');assert.equal(state.result,undefined)
  await assert.rejects(recovered.generate(first),error=>error.code==='DRAFT_RESULT_EXPIRED'&&error.status===409)
  await assert.rejects(recovered.generate({...first,input:'a different payload'}),error=>error.code==='DRAFT_REQUEST_CONFLICT')
  assert.equal(f.calls,2)
})

test('independent: two instances racing one request reserve only one inference',async t=>{
  const entered=deferred(),finish=deferred()
  const f=await setup(t,{run:async()=>{entered.resolve();await finish.promise;return output()}})
  const a=f.open(),b=f.open(),input=request()
  const first=a.generate(input);const second=b.generate(input)
  const settled=Promise.allSettled([first,second])
  await entered.promise
  // Wait for the losing reservation while the single inference is still held.
  const loser=await Promise.race([first,second].map(promise=>promise.then(()=>({kind:'unexpected success'}),error=>({kind:'rejected',error}))))
  assert.equal(loser.kind,'rejected');assert.equal(loser.error.code,'DRAFT_OUTCOME_UNKNOWN')
  const state=await b.status(input.requestId,'alpha')
  assert.equal(state.state,'pending')
  finish.resolve()
  const results=await settled
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1)
  const rejected=results.find(result=>result.status==='rejected')
  assert.equal(rejected.reason.code,'DRAFT_OUTCOME_UNKNOWN')
  assert.equal(f.calls,1)
  assert.equal((await b.status(input.requestId,'alpha')).state,'ok')
})

test('independent: failed provider result remains sanitized and cannot be retried by replay after reopen',async t=>{
  const f=await setup(t,{run:async()=>{throw Error('private provider credential=sample')}}),service=f.open(),input=request()
  await assert.rejects(service.generate(input),error=>error.code==='MODEL_GENERATION_FAILED')
  await service.close()
  const recovered=f.open()
  const status=await recovered.status(input.requestId,'alpha')
  assert.equal(status.state,'failed')
  assert.doesNotMatch(JSON.stringify(status),/private|credential|sample/)
  await assert.rejects(recovered.generate(input),error=>error.code==='MODEL_GENERATION_FAILED')
  assert.equal(f.calls,1)
})

test('independent: workspace authorization is rechecked before cached replay and status',async t=>{
  const f=await setup(t),service=f.open(),input=request()
  await service.generate(input);f.revoke()
  for(const operation of [()=>service.generate(input),()=>service.status(input.requestId,'alpha'),()=>service.cancel(input.requestId,'alpha')])await assert.rejects(operation(),error=>error.code==='WORKSPACE_FORBIDDEN')
  assert.equal(f.calls,1)
})

test('independent: a request already cancelled by its caller never reaches inference or publishes a result',async t=>{
  const f=await setup(t),service=f.open(),input=request(),controller=new AbortController()
  controller.abort()
  await assert.rejects(service.generate(input,{signal:controller.signal}),error=>error.code==='DRAFT_CANCELLED')
  const status=await service.status(input.requestId,'alpha')
  assert.equal(status.state,'cancelled');assert.equal(status.result,undefined);assert.equal(f.calls,0)
})

test('independent: host collector enforces output limits and ignores data after the terminal finish',async()=>{
  async function* oversized(){yield {type:'text-delta',index:0,text:'x'.repeat(100001)};yield {type:'finish',reason:{kind:'stop'}}}
  await assert.rejects(collectDraftText(oversized()),error=>error.code==='DRAFT_SCHEMA_INVALID'&&error.status===422)
  async function* terminal(){yield {type:'block-end',index:0,block:{type:'text',text:'safe'}};yield {type:'finish',reason:{kind:'stop'}};yield {type:'text-delta',index:1,text:'late malicious data'}}
  assert.equal(await collectDraftText(terminal()),'safe')
})
