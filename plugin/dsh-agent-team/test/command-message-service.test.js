import test from 'node:test'
import assert from 'node:assert/strict'
import {createCommandMessageService, renderMessage} from '../src/command-message-service.js'
import {auth, request, harness as baseHarness} from './command-message-fixtures.mjs'

// Standalone roots must implement the same mandatory synchronous final gate.
function harness(t, options) {
  const h = baseHarness(t, options)
  h.roots.recheckBinding = (id, revision, endpoint) => {
    const binding = h.roots.bindings[id]
    const reject = code => { throw Object.assign(Error(code), {code}) }
    if (!binding) reject('BINDING_NOT_FOUND')
    if (binding.invalid) reject(binding.invalid)
    if (binding.revision !== revision || ['bindingId','revision','sessionId','workspaceId','slot'].some(key => binding[key] !== endpoint[key])) reject('BINDING_STALE')
    return {...binding}
  }
  return h
}

test('v1 persists source/target/revision and uses stable message ID with real AbortSignal', async t => {
  const h = harness(t)
  const {message} = await h.service.send(auth('sa'), request())
  assert.equal(message.deliveryState, 'accepted')
  assert.equal(message.executionState, 'unknown')
  assert.equal(message.responseState, 'pending')
  assert.equal(message.target.revision, 1)
  assert.equal(message.target.sessionId, 'sb')
  assert.equal(message.source.bindingId, 'a')
  assert.equal(h.calls[0].request.requestId, message.messageId)
  assert.equal(h.calls[0].request.mode, 'queue')
  assert.ok(h.calls[0].signal instanceof AbortSignal)
  assert.equal(message.attempts.length, 1)
  assert.equal(message.attempts[0].status, 'accepted')
  assert.match(renderMessage(message), /command_message_reply/)
})

for (const endpoint of ['a', 'b']) test(`final synchronous gate catches ${endpoint} binding revocation after preparation`, async t => {
  const h = harness(t), deliver = h.delivery.deliver
  h.delivery.deliver = input => deliver({...input, prepareDispatch: async () => {
    const gate = await input.prepareDispatch()
    h.roots.bindings[endpoint].revision++
    return gate
  }})
  const {message} = await h.service.send(auth('sa'), request())
  assert.equal(message.deliveryState, 'rejected')
  assert.equal(message.failureCode, 'BINDING_STALE')
  assert.equal(h.calls.length, 0)
  // A rebind invalidates the pinned payload. Retrying the SAME request id must never
  // reach the host again, but the two endpoints surface it differently: a stale
  // target revision still matches the stored record and replays its rejection, while
  // a changed source snapshot no longer matches and is refused as a key conflict.
  if (endpoint === 'b') {
    const replay = await h.service.send(auth('sa'), request())
    assert.equal(replay.replayed, true)
    assert.equal(replay.message.deliveryState, 'rejected')
  } else {
    await assert.rejects(h.service.send(auth('sa'), request()), error => error.code === 'IDEMPOTENCY_CONFLICT')
  }
  assert.equal(h.calls.length, 0)
})

for (const endpoint of ['a', 'b']) test(`final preparation catches ${endpoint} model withdrawal in scheduling window`, async t => {
  const h = harness(t), deliver = h.delivery.deliver
  h.delivery.deliver = input => {
    h.roots.bindings[endpoint].modelState = 'model-required'
    return deliver(input)
  }
  const {message} = await h.service.send(auth('sa'), request())
  assert.equal(message.deliveryState, 'rejected')
  assert.equal(message.failureCode, 'MODEL_REQUIRED')
  assert.equal(h.calls.length, 0)
})

test('missing final roots support fails closed and reply shares final preparation', async t => {
  const h = harness(t)
  const original = await h.service.send(auth('sa'), request())
  const deliver = h.delivery.deliver
  h.delivery.deliver = input => {
    h.roots.bindings.a.modelState = 'model-required'
    return deliver(input)
  }
  const reply = await h.service.reply(auth('sb'), {requestId:'final-reply', replyToMessageId:original.message.messageId, body:'reply'})
  assert.equal(reply.message.failureCode, 'MODEL_REQUIRED')
  assert.equal(reply.message.deliveryState, 'rejected')
  assert.equal(h.calls.length, 1)
  h.roots.bindings.a.modelState = 'ready'
  delete h.roots.recheckBinding
  const denied = await h.service.send(auth('sa'), request('unsupported'))
  assert.equal(denied.message.failureCode, 'HOST_UNAVAILABLE')
  assert.equal(h.calls.length, 1)
})

test('legacy single-object API rejects body identity even with legacy resolvers', async t => {
  const h = harness(t)
  const legacy = createCommandMessageService({store: h.store, delivery: h.delivery,
    resolveCallerRole: async () => ({role: 'overall-commander', sessionId: 'sa'})})
  for (const method of ['send', 'reply', 'list', 'get', 'review']) {
    await assert.rejects(() => legacy[method]({callerSessionId: 'sa', ...request()}), {code: 'IDENTITY_REQUIRED'})
  }
  assert.equal(h.calls.length, 0)
})

test('forged identity fields are refused for a legitimate source', async t => {
  const h = harness(t)
  for (const field of ['senderRole','senderSessionId','callerSessionId','actor','sourceBindingId']) {
    await assert.rejects(() => h.service.send(auth('sb'), request('spoof', {[field]: 'sa'})), {code: 'IDENTITY_REQUIRED'})
  }
  assert.equal(h.calls.length, 0)
})

test('owner on behalf is explicit and owner without source selection fails', async t => {
  const h = harness(t)
  await assert.rejects(() => h.service.send({kind: 'owner'}, request()), {code: 'IDENTITY_REQUIRED'})
  const {message} = await h.service.send({kind: 'owner', sourceBindingId: 'a'}, request())
  assert.equal(message.actor.kind, 'owner-on-behalf')
  assert.match(h.calls[0].request.content[0].text, /owner-on-behalf/)
})

test('fresh source failures reject unbound/subagent/archived/outside workspace', async t => {
  const h = harness(t)
  await assert.rejects(() => h.service.send(auth('stranger'), request()), {code: 'ROOT_REQUIRED'})
  for (const code of ['ROOT_REQUIRED','WORKSPACE_FORBIDDEN','SESSION_NOT_FOUND']) {
    h.roots.bindings.a.invalid = code
    await assert.rejects(() => h.service.send(auth('sa'), request()), {code})
  }
  assert.equal(h.calls.length, 0)
})

test('direction matrix denies project-to-project and source mismatch', async t => {
  const h = harness(t)
  await assert.rejects(() => h.service.send(auth('sb'), request('x', {targetBindingId: 'c'})), {code: 'COMMAND_MESSAGE_CROSS_PROJECT_DENIED'})
  h.roots.resolveSource = async () => ({...h.roots.bindings.a})
  await assert.rejects(() => h.service.send(auth('sb'), request()), {code: 'IDENTITY_REQUIRED'})
  assert.equal(h.calls.length, 0)
})

test('unknown or inconsistent role slots fail closed instead of bypassing direction policy', async t => {
  const h = harness(t)
  h.roots.bindings.b.slot = 'arbitrary-role'
  await assert.rejects(() => h.service.send(auth('sa'), request()), {code: 'BINDING_INVALID'})
  h.roots.bindings.b.slot = 'project-commander'
  h.roots.bindings.b.role = 'overall-commander'
  await assert.rejects(() => h.service.send(auth('sa'), request()), {code: 'BINDING_INVALID'})
  assert.equal(h.calls.length, 0)
})

test('same key/body replays, changed body/target/revision/conversation/kind conflicts', async t => {
  const h = harness(t)
  const first = await h.service.send(auth('sa'), request())
  const replay = await h.service.send(auth('sa'), request())
  assert.equal(replay.replayed, true)
  assert.equal(replay.message.messageId, first.message.messageId)
  h.roots.bindings.b.revision = 2
  for (const change of [{body: 'different'}, {targetBindingId: 'c'}, {expectedRevision: 2}, {kind: 'notice'}, {conversationId: first.message.conversationId}]) {
    await assert.rejects(() => h.service.send(auth('sa'), request('k1', change)), {code: 'IDEMPOTENCY_CONFLICT'})
  }
  const oldReplay = await h.service.send(auth('sa'), request())
  assert.equal(oldReplay.message.target.revision, 1)
  assert.equal(h.calls.length, 1)
})

test('same key replying to another original conflicts even if body is identical', async t => {
  const h = harness(t)
  const first = await h.service.send(auth('sa'), request('one'))
  const second = await h.service.send(auth('sa'), request('two'))
  const reply = id => ({requestId: 'reply', replyToMessageId: id, body: 'done'})
  await h.service.reply(auth('sb'), reply(first.message.messageId))
  await assert.rejects(() => h.service.reply(auth('sb'), reply(second.message.messageId)), {code: 'IDEMPOTENCY_CONFLICT'})
  assert.equal(h.calls.length, 3)
})

test('only original recipient can reply; self and third party cannot inject', async t => {
  const h = harness(t)
  const sent = await h.service.send(auth('sa'), request())
  for (const id of ['sa','sc']) {
    await assert.rejects(() => h.service.reply(auth(id), {requestId: 'r', replyToMessageId: sent.message.messageId, body: 'injection'}))
  }
  assert.equal(h.calls.length, 1)
})

test('reply persists before return delivery and does not overwrite manual review', async t => {
  const h = harness(t, {hostPrompt: async req => { if (req.sessionId === 'sa') throw Error('disconnected'); return {accepted: true} }})
  const sent = await h.service.send(auth('sa'), request())
  await h.service.review(auth('sa'), {messageId: sent.message.messageId, decision: 'accepted', note: 'manual'})
  const {message} = await h.service.reply(auth('sb'), {requestId: 'r', replyToMessageId: sent.message.messageId, body: 'done'})
  assert.equal(message.kind, 'reply')
  assert.equal(message.deliveryState, 'unknown')
  const original = h.store.get(sent.message.messageId)
  assert.equal(original.responseState, 'replied')
  assert.equal(original.reviewStatus, 'accepted')
  assert.match(renderMessage(message), /默认无需回复/)
  assert.doesNotMatch(renderMessage(message), /如需回复/)
})

test('rebound original sender never redirects reply; reply remains even when fresh check rejects', async t => {
  const h = harness(t)
  const sent = await h.service.send(auth('sa'), request())
  h.roots.bindings.a.sessionId = 'sa-new'; h.roots.bindings.a.revision = 2
  const result = await h.service.reply(auth('sb'), {requestId: 'r', replyToMessageId: sent.message.messageId, body: 'late'})
  assert.equal(result.message.target.sessionId, 'sa')
  assert.equal(result.message.deliveryState, 'rejected')
  assert.equal(h.store.get(sent.message.messageId).responseState, 'replied')
  assert.equal(h.calls.length, 1)
})

test('fresh validation immediately before dispatch catches rebind after reservation', async t => {
  const h = harness(t)
  const create = h.store.create
  h.store.create = input => { const result = create(input); h.roots.bindings.b.revision = 2; h.roots.bindings.b.sessionId = 'new-b'; return result }
  const {message} = await h.service.send(auth('sa'), request())
  assert.equal(message.deliveryState, 'rejected')
  assert.equal(message.failureCode, 'BINDING_STALE')
  assert.equal(message.target.sessionId, 'sb')
  assert.equal(h.calls.length, 0)
})

test('source revision changes after reservation are rejected before host invocation', async t => {
  const h = harness(t)
  const create = h.store.create
  h.store.create = input => { const result = create(input); h.roots.bindings.a.revision = 2; return result }
  const {message} = await h.service.send(auth('sa'), request())
  assert.equal(message.deliveryState, 'rejected')
  assert.equal(message.failureCode, 'BINDING_STALE')
  assert.equal(h.calls.length, 0)
})

for (const [name, hostPrompt, code] of [
  ['exception', async () => { throw Error('network') }, 'DELIVERY_EXCEPTION'],
  ['unconfirmed result', async () => ({accepted: false}), 'DELIVERY_NOT_ACCEPTED'],
  ['timeout', async () => new Promise(() => {}), 'DELIVERY_TIMEOUT'],
]) test(`${name} is durable unknown and replay never retries`, async t => {
  const h = harness(t, {hostPrompt, timeoutMs: 20})
  const first = await h.service.send(auth('sa'), request())
  assert.equal(first.message.deliveryState, 'unknown')
  assert.equal(first.message.failureCode, code)
  assert.equal((await h.service.send(auth('sa'), request())).replayed, true)
  assert.equal(h.calls.length, 1)
})

test('host admission followed by local write failure stays unknown and never resends', async t => {
  const h = harness(t)
  const record = h.store.recordDelivery
  h.store.recordDelivery = () => { throw Error('disk full') }
  const result = await h.service.send(auth('sa'), request())
  assert.equal(result.message.deliveryState, 'unknown')
  h.store.recordDelivery = record
  await h.service.send(auth('sa'), request())
  assert.equal(h.calls.length, 1)
})

test('write failure including recovery leaves durable dispatching and explicit unknown error', async t => {
  const h = harness(t)
  const recover = h.store.recover
  h.store.recordDelivery = () => { throw Error('db unavailable') }
  h.store.recover = () => { throw Error('db unavailable') }
  await assert.rejects(() => h.service.send(auth('sa'), request()), {code: 'DELIVERY_PERSISTENCE_UNKNOWN'})
  h.store.recover = recover
  const replay = await h.service.send(auth('sa'), request())
  assert.equal(replay.message.deliveryState, 'unknown')
  assert.equal((await h.service.reconcile(auth('sa'), {messageId: replay.message.messageId})).message.deliveryState, 'unknown')
  assert.equal(h.calls.length, 1)
})

test('concurrent identical service sends elect one host call', async t => {
  const h = harness(t, {hostPrompt: async () => { await new Promise(resolve => setTimeout(resolve, 20)); return {accepted: true} }})
  const results = await Promise.all(Array.from({length: 10}, () => h.service.send(auth('sa'), request())))
  assert.equal(new Set(results.map(r => r.message.messageId)).size, 1)
  assert.equal(h.calls.length, 1)
})

test('reconcile only positive matching admission evidence, retains seq, never executes', async t => {
  let evidence = null
  const h = harness(t, {hostPrompt: async () => { throw Error('unknown') }, readEvidence: async () => evidence})
  const sent = await h.service.send(auth('sa'), request())
  const input = {messageId: sent.message.messageId}
  assert.equal((await h.service.reconcile(auth('sa'), input)).message.deliveryState, 'unknown')
  evidence = {sessionId: 'wrong', requestId: sent.message.messageId, accepted: true}
  assert.equal((await h.service.reconcile(auth('sa'), input)).message.deliveryState, 'unknown')
  evidence = {sessionId: 'sb', requestId: sent.message.messageId, accepted: true, seq: 7, type: 'user/message'}
  const accepted = await h.service.reconcile(auth('sa'), input)
  assert.equal(accepted.message.deliveryState, 'accepted')
  assert.equal(accepted.message.executionState, 'unknown')
  assert.equal(accepted.message.events.at(-1).eventData.seq, 7)
  assert.equal(accepted.message.attempts.length, 1, 'reconcile must not invent another host attempt')
  assert.equal(h.calls.length, 1)
})

test('inspect visibility and manual review remain scoped to participants/sender', async t => {
  const h = harness(t)
  const sent = await h.service.send(auth('sa'), request())
  assert.equal((await h.service.inspect(auth('sc'), {})).items.length, 0)
  assert.equal((await h.service.inspect(auth('sb'), {})).items.length, 1)
  await assert.rejects(() => h.service.inspect(auth('sc'), {messageId: sent.message.messageId}), {code: 'COMMAND_MESSAGE_NOT_VISIBLE'})
  await assert.rejects(() => h.service.reconcile(auth('sc'), {messageId: sent.message.messageId}), {code: 'COMMAND_MESSAGE_NOT_VISIBLE'})
  await assert.rejects(() => h.service.review(auth('sb'), {messageId: sent.message.messageId, decision: 'accepted'}), {code: 'COMMAND_MESSAGE_REVIEW_NOT_ALLOWED'})
})

test('same sender session rebound at a new revision cannot review its historical endpoint',async t=>{
  const h=harness(t),sent=await h.service.send(auth('sa'),request())
  const before=h.store.get(sent.message.messageId)
  h.roots.bindings.a.revision++
  await assert.rejects(h.service.review(auth('sa'),{messageId:sent.message.messageId,decision:'accepted'}),{code:'BINDING_STALE'})
  assert.deepEqual(h.store.get(sent.message.messageId),before)
})

test('body limit, model readiness and self delivery fail before host', async t => {
  const h = harness(t)
  await assert.rejects(() => h.service.send(auth('sa'), request('big', {body: 'x'.repeat(30001)})))
  h.roots.bindings.b.modelState = 'model-required'
  await assert.rejects(() => h.service.send(auth('sa'), request()), {code: 'MODEL_REQUIRED'})
  await assert.rejects(() => h.service.send(auth('sa'), request('self', {targetBindingId: 'a'})), {code: 'SELF_DELIVERY_DENIED'})
  assert.equal(h.calls.length, 0)
})

test('hop and rate limits are persisted; replay does not consume a slot', async t => {
  const h = harness(t, {storeOptions: {rateLimit: 2, maxHop: 2}})
  const first = await h.service.send(auth('sa'), request('one'))
  await h.service.send(auth('sa'), request('one'))
  const second = await h.service.reply(auth('sb'), {requestId: 'two', replyToMessageId: first.message.messageId, body: 'answer'})
  await assert.rejects(() => h.service.reply(auth('sa'), {requestId: 'three', replyToMessageId: second.message.messageId, body: 'again'}), {code: 'CONVERSATION_HOP_LIMIT'})
  await h.service.send(auth('sa'), request('new-thread'))
  await assert.rejects(() => h.service.send(auth('sa'), request('too-many')), {code: 'MESSAGE_RATE_LIMIT'})
  assert.equal(h.calls.length, 3)
})
