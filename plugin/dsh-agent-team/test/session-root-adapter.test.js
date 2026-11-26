import test from 'node:test'
import assert from 'node:assert/strict'
import {createSessionRootAdapter,sessionModelEvidence} from '../src/session-root-adapter.js'

test('missing host services fail closed and never use a fallback transport',async()=>{
  const adapter=createSessionRootAdapter({lookup:()=>undefined})
  assert.equal(adapter.available(),false)
  await assert.rejects(async()=>adapter.create({}),e=>e.code==='HOST_UNAVAILABLE')
  await assert.rejects(async()=>adapter.inspect('a'),e=>e.code==='HOST_UNAVAILABLE')
})

test('aborted before call never enters create, inspect or model selection',async()=>{
  let calls=0
  const controller=new AbortController();controller.abort()
  const adapter=createSessionRootAdapter({lookup:()=>({create(){calls++},inspect(){calls++},selectModel(){calls++}})})
  for(const run of [()=>adapter.create({}, {signal:controller.signal}),()=>adapter.inspect('a',{signal:controller.signal}),()=>adapter.selectModel({}, {signal:controller.signal})]) await assert.rejects(run)
  assert.equal(calls,0)
})

test('creation timeout ends waiting but does not claim to cancel host creation',async()=>{
  let complete,received
  const adapter=createSessionRootAdapter({timeoutMs:15,lookup:()=>({create(input){received=input;return new Promise(resolve=>{complete=resolve})}})})
  await assert.rejects(adapter.create({workspaceId:'w',sessionId:'preallocated'}),e=>e.code==='HOST_OUTCOME_UNKNOWN')
  assert.deepEqual(received,{workspaceId:'w',sessionId:'preallocated'})
  complete({sessionId:'preallocated'})
  await new Promise(resolve=>setImmediate(resolve))
})

test('abort after entering host is unknown and inspect receives a genuine signal',async()=>{
  const control=new AbortController();let received
  const adapter=createSessionRootAdapter({lookup:()=>({inspect(_id,signal){received=signal;return new Promise(()=>{})}})})
  const promise=adapter.inspect('a',{signal:control.signal});control.abort()
  await assert.rejects(promise,e=>e.code==='HOST_OUTCOME_UNKNOWN')
  assert.ok(received instanceof AbortSignal);assert.equal(received.aborted,true)
})


test('rc2 model evidence mirrors pending and last-used projection; invalid latest intent is not historic ready',()=>{
  const select=data=>({type:'model/selection',data}),request=config=>({type:'request/header',data:{header:{config}}})
  const a={provider:'p',model:'a'},b={provider:'p',model:'b'}
  assert.equal(sessionModelEvidence([]).modelState,'model-required')
  assert.deepEqual(sessionModelEvidence([select(a),request(a),request(b)]).selection,b)
  assert.deepEqual(sessionModelEvidence([request(b),select(a)]).selection,a)
  assert.equal(sessionModelEvidence([select(a),select({})]).modelState,'model-required')
})
