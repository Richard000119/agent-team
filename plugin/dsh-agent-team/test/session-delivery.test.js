import test from 'node:test'
import assert from 'node:assert/strict'
import {createSessionDelivery} from '../src/session-delivery.js'
const input = {requestId: 'm1', sessionId: 's1', text: 'hello'}
test('pre-abort and unavailable host are rejected without prompt', async () => {
  let calls = 0
  const delivery = createSessionDelivery({lookup: () => ({prompt: () => { calls++; return {accepted: true} }})})
  assert.equal((await delivery.deliver({...input, signal: AbortSignal.abort()})).status, 'rejected')
  assert.equal(calls, 0)
  assert.equal((await createSessionDelivery().deliver(input)).failureCode, 'HOST_UNAVAILABLE')
})
test('abort after prompt starts resolves unknown even if host ignores signal', async () => {
  const abort = new AbortController()
  const delivery = createSessionDelivery({lookup: () => ({prompt: () => {
    abort.abort(); return new Promise(() => {})
  }})})
  const result = await delivery.deliver({...input, signal: abort.signal})
  assert.equal(result.status, 'unknown')
  assert.equal(result.failureCode, 'DELIVERY_ABORTED')
})
test('late accepted after timeout does not change returned unknown', async () => {
  let resolve
  const delivery = createSessionDelivery({timeoutMs: 10, lookup: () => ({prompt: () => new Promise(r => { resolve = r })})})
  const result = await delivery.deliver(input)
  resolve({accepted: true})
  assert.equal(result.status, 'unknown')
  assert.equal(result.failureCode, 'DELIVERY_TIMEOUT')
})
test('cold inspect admission matches session and rpcId; turn/end cannot imply acceptance', async () => {
  let events = [{type: 'turn/end', data: {source: {rpcId: 'm1'}}}]
  const delivery = createSessionDelivery({lookup: () => ({prompt() {}, inspect: async () => ({meta: {id: 's1'}, events})})})
  assert.equal(await delivery.evidence(input), null)
  events = [{type: 'agent/inbox/spliced', seq: 10, data: {inserted: [{source: {rpcId: 'm1'}}]}}]
  assert.equal((await delivery.evidence(input)).seq, 10)
  assert.equal(await delivery.evidence({...input, requestId: 'other'}), null)
})
