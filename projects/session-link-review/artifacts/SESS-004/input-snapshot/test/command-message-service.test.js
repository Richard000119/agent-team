import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createCommandMessageStore} from '../src/command-message-store.js'
import {createCommandMessageService} from '../src/command-message-service.js'
import {createSessionDelivery} from '../src/session-delivery.js'

// The command communication service is the ONLY place that decides who may
// send what to whom. These tests drive the real service entry point with a
// fake host delivery channel - they do not test a helper in isolation.

const OVERALL = 'overall-commander'
const PROJECT = 'project-commander'

// The organization bindings, expressed the way the plugin resolves them:
// a session id -> its role, and a target selector -> its endpoint.
function makeBindings() {
  return {
    overall: {role: OVERALL, workspaceId: null, sessionId: 'sess-overall'},
    projectA: {role: PROJECT, workspaceId: 'ws-a', sessionId: 'sess-proj-a'},
    projectB: {role: PROJECT, workspaceId: 'ws-b', sessionId: 'sess-proj-b'},
    stranger: {role: null, workspaceId: 'ws-c', sessionId: 'sess-stranger'},
    subagent: {role: null, workspaceId: 'ws-a', sessionId: 'sess-sub'},
  }
}

function makeHarness({hostPrompt = async () => ({accepted: true})} = {}) {
  const root = mkdtempSync(join(tmpdir(), 'cmd-msg-'))
  const store = createCommandMessageStore({root})
  const calls = []
  const delivery = createSessionDelivery({
    lookup: (name) => (name === 'sessionController' ? {prompt: async (req, signal) => {
      calls.push({request: req, signal})
      return hostPrompt(req, signal)
    }} : undefined),
  })
  const bindings = makeBindings()

  const bySession = new Map()
  for (const binding of Object.values(bindings)) {
    if (binding.role) bySession.set(binding.sessionId, binding)
  }

  const service = createCommandMessageService({
    store,
    delivery,
    resolveCallerRole: async (sessionId) => bySession.get(sessionId) ?? null,
    resolveCommanderEndpoint: async (target) => {
      if (target === 'overall' || target === 'commander') return bindings.overall
      if (target.startsWith('project:')) {
        const key = `project${target.slice('project:'.length).toUpperCase()}`
        const found = bindings[key]
        return found?.role ? found : null
      }
      return null
    },
  })

  return {
    service, store, calls, bindings,
    cleanup: () => { store.close(); rmSync(root, {recursive: true, force: true}) },
  }
}

const content = '请汇报当前阻塞项。'

test('the overall commander can send to a bound project commander', async () => {
  const h = makeHarness()
  try {
    const {message} = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      kind: 'request',
      content,
      idempotencyKey: 'k1',
    })
    assert.equal(message.senderRole, OVERALL)
    assert.equal(message.recipientRole, PROJECT)
    assert.equal(message.recipientSessionId, 'sess-proj-a')
    assert.equal(message.deliveryStatus, 'accepted')
    assert.equal(h.calls.length, 1)
    assert.equal(h.calls[0].request.sessionId, 'sess-proj-a')
    assert.equal(h.calls[0].request.mode, 'queue')
    // The requestId must be the stable message id, so the host can
    // deduplicate a repeated delivery of the same instruction.
    assert.equal(h.calls[0].request.requestId, message.messageId)
    // The delivered payload must state the source and mark the body as data.
    const text = h.calls[0].request.content[0].text
    assert.match(text, /\[指挥通信\]/)
    assert.match(text, /来源角色：总指挥/)
    assert.match(text, /外部输入/)
  } finally { h.cleanup() }
})

test('a project commander can reply, and the reply goes back to the ORIGINAL sender session', async () => {
  const h = makeHarness()
  try {
    const sent = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    const {message: reply} = await h.service.reply({
      callerSessionId: 'sess-proj-a',
      replyTo: sent.message.messageId,
      content: '验收完成两项，剩余一项被测试环境阻塞。',
      idempotencyKey: 'r1',
    })
    assert.equal(reply.replyTo, sent.message.messageId)
    assert.equal(reply.threadId, sent.message.threadId, 'the reply joins the same thread')
    assert.equal(reply.recipientSessionId, 'sess-overall')
    assert.equal(h.calls.length, 2)
    assert.equal(h.calls[1].request.sessionId, 'sess-overall')

    // The original now knows it was answered - but "replied" is NOT "accepted".
    const original = h.store.get(sent.message.messageId)
    assert.equal(original.reviewStatus, 'replied')
    assert.notEqual(original.reviewStatus, 'accepted')
  } finally { h.cleanup() }
})

test('a rebinding does not redirect an old reply to the new commander session', async () => {
  const h = makeHarness()
  try {
    const sent = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    // Simulate the overall commander being rebound to a NEW session.
    h.bindings.overall.sessionId = 'sess-overall-new'
    const {message: reply} = await h.service.reply({
      callerSessionId: 'sess-proj-a',
      replyTo: sent.message.messageId,
      content: 'late answer',
      idempotencyKey: 'r1',
    })
    // The reply must still go to the session the request actually came from.
    assert.equal(reply.recipientSessionId, 'sess-overall')
    assert.equal(h.calls[1].request.sessionId, 'sess-overall')
  } finally { h.cleanup() }
})

test('a project commander cannot send to another project commander', async () => {
  const h = makeHarness()
  try {
    await assert.rejects(
      () => h.service.send({
        callerSessionId: 'sess-proj-a',
        target: 'project:B',
        content,
        idempotencyKey: 'k1',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_CROSS_PROJECT_DENIED' && e.status === 403,
      'project A -> project B must be refused',
    )
    assert.equal(h.calls.length, 0, 'a refused send must not reach the host')
  } finally { h.cleanup() }
})

test('an ordinary session cannot use the command channel', async () => {
  const h = makeHarness()
  try {
    await assert.rejects(
      () => h.service.send({
        callerSessionId: 'sess-stranger',
        target: 'project:A',
        content,
        idempotencyKey: 'k1',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_NOT_A_COMMANDER' && e.status === 403,
      'a non-commander session must be refused',
    )
    assert.equal(h.calls.length, 0)
  } finally { h.cleanup() }
})

test('a session cannot claim a commander identity through the request body', async () => {
  const h = makeHarness()
  try {
    // The request tries to assert the sender identity. The service must
    // ignore those fields completely and use the trusted caller identity.
    await assert.rejects(
      () => h.service.send({
        callerSessionId: 'sess-stranger',
        target: 'project:A',
        content,
        idempotencyKey: 'k1',
        senderSessionId: 'sess-overall',
        senderRole: OVERALL,
        isOverallCommander: true,
        declaredBy: '总指挥',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_NOT_A_COMMANDER' && e.status === 403,
      'a self-declared commander identity must not be honoured',
    )
    assert.equal(h.calls.length, 0)
  } finally { h.cleanup() }
})

test('a bound project commander cannot escalate itself to overall commander through the request body', async () => {
  // This is the dangerous spoof: the caller IS a legitimate commander, so the
  // identity lookup SUCCEEDS - and then it tries to claim a higher role.
  // Without the body being ignored, project A could reach project B by
  // declaring itself the overall commander.
  const h = makeHarness()
  try {
    await assert.rejects(
      () => h.service.send({
        callerSessionId: 'sess-proj-a',
        target: 'project:B',
        content,
        idempotencyKey: 'k1',
        senderSessionId: 'sess-overall',
        senderRole: OVERALL,
        isOverallCommander: true,
        declaredBy: '总指挥',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_CROSS_PROJECT_DENIED' && e.status === 403,
      'a project commander must not be able to declare itself the overall commander',
    )
    assert.equal(h.calls.length, 0, 'the refused send must not reach the host')
  } finally { h.cleanup() }
})

test('the recorded sender role is the trusted one, never the declared one', async () => {
  const h = makeHarness()
  try {
    const {message} = await h.service.send({
      callerSessionId: 'sess-proj-a',
      target: 'overall',
      content,
      idempotencyKey: 'k1',
      // The body claims to be the overall commander.
      senderSessionId: 'sess-overall',
      senderRole: OVERALL,
    })
    assert.equal(message.senderRole, PROJECT,
      'the ledger must record the TRUSTED role, not the declared one')
    assert.equal(message.senderSessionId, 'sess-proj-a',
      'the ledger must record the TRUSTED sender session')
    assert.equal(message.recipientSessionId, 'sess-overall')
  } finally { h.cleanup() }
})

test('a non-recipient cannot reply to someone else message', async () => {
  const h = makeHarness()
  try {
    const sent = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    // Project B is a commander, but not the recipient of that message.
    await assert.rejects(
      () => h.service.reply({
        callerSessionId: 'sess-proj-b',
        replyTo: sent.message.messageId,
        content: '插话',
        idempotencyKey: 'r1',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_REPLY_NOT_ALLOWED' && e.status === 403,
      'a third party must not be able to reply into another conversation',
    )
    assert.equal(h.calls.length, 1, 'the refused reply must not reach the host')
  } finally { h.cleanup() }
})

test('the original sender cannot reply to its own request', async () => {
  const h = makeHarness()
  try {
    const sent = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    await assert.rejects(
      () => h.service.reply({
        callerSessionId: 'sess-overall',
        replyTo: sent.message.messageId,
        content: '自问自答',
        idempotencyKey: 'r1',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_REPLY_NOT_ALLOWED' && e.status === 403,
      'the sender must not be able to reply to its own request',
    )
  } finally { h.cleanup() }
})

test('the same idempotency key with the same body returns the original message and does not deliver again', async () => {
  const h = makeHarness()
  try {
    const first = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    const second = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    assert.equal(second.message.messageId, first.message.messageId)
    assert.equal(second.replayed, true)
    assert.equal(h.calls.length, 1, 'a replay must not deliver to the host again')
  } finally { h.cleanup() }
})

test('the same idempotency key with a DIFFERENT body is a conflict', async () => {
  const h = makeHarness()
  try {
    await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    await assert.rejects(
      () => h.service.send({
        callerSessionId: 'sess-overall',
        target: 'project:A',
        content: '换了内容',
        idempotencyKey: 'k1',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_IDEMPOTENCY_CONFLICT' && e.status === 409,
      'the same key with a different body must conflict',
    )
    assert.equal(h.calls.length, 1)
  } finally { h.cleanup() }
})

test('a host rejection is recorded as a failure, not as an acceptance', async () => {
  const h = makeHarness({hostPrompt: async () => ({accepted: false})})
  try {
    const {message} = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    assert.equal(message.deliveryStatus, 'failed')
    assert.equal(message.failureCode, 'DELIVERY_NOT_ACCEPTED')
    assert.notEqual(message.deliveryStatus, 'accepted')
  } finally { h.cleanup() }
})

test('a host exception is recorded as a failure and never as an acceptance', async () => {
  const h = makeHarness({hostPrompt: async () => { throw new Error('host refused') }})
  try {
    const {message} = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    assert.equal(message.deliveryStatus, 'failed')
    assert.equal(message.failureCode, 'DELIVERY_REJECTED')
  } finally { h.cleanup() }
})

test('the message is persisted even when the delivery fails', async () => {
  const h = makeHarness({hostPrompt: async () => { throw new Error('host refused') }})
  try {
    const {message} = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    const stored = h.store.get(message.messageId)
    assert.ok(stored, 'a failed delivery must still leave a message record')
    assert.equal(stored.deliveryStatus, 'failed')
    assert.ok(stored.attempts.length >= 1, 'the attempt must be recorded')
  } finally { h.cleanup() }
})

test('a project commander cannot see a thread it does not participate in', async () => {
  const h = makeHarness()
  try {
    await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    const visible = await h.service.list({callerSessionId: 'sess-proj-b'})
    assert.equal(visible.length, 0, 'project B must not see project A thread')
    const visibleA = await h.service.list({callerSessionId: 'sess-proj-a'})
    assert.equal(visibleA.length, 1, 'project A must see its own thread')
  } finally { h.cleanup() }
})

test('a message outside the caller scope cannot be read', async () => {
  const h = makeHarness()
  try {
    const sent = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    await assert.rejects(
      () => h.service.get({callerSessionId: 'sess-proj-b', messageId: sent.message.messageId}),
      (e) => e.code === 'COMMAND_MESSAGE_NOT_VISIBLE' && e.status === 403,
      'a message outside the scope must not be readable',
    )
  } finally { h.cleanup() }
})

test('only the sender may record a review decision, and the decision is separate from a reply', async () => {
  const h = makeHarness()
  try {
    const sent = await h.service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    // The recipient may not close its own request.
    await assert.rejects(
      () => h.service.review({
        callerSessionId: 'sess-proj-a',
        messageId: sent.message.messageId,
        decision: 'accepted',
      }),
      (e) => e.code === 'COMMAND_MESSAGE_REVIEW_NOT_ALLOWED' && e.status === 403,
      'the recipient must not be able to accept its own work',
    )
    const reviewed = await h.service.review({
      callerSessionId: 'sess-overall',
      messageId: sent.message.messageId,
      decision: 'accepted',
      note: '已复查',
    })
    assert.equal(reviewed.reviewStatus, 'accepted')
    assert.equal(reviewed.deliveryStatus, 'accepted')
  } finally { h.cleanup() }
})

test('a missing host sessionController degrades to a recorded failure', async () => {
  const root = mkdtempSync(join(tmpdir(), 'cmd-msg-nohost-'))
  const store = createCommandMessageStore({root})
  try {
    const delivery = createSessionDelivery({lookup: () => undefined})
    const service = createCommandMessageService({
      store,
      delivery,
      resolveCallerRole: async () => ({role: OVERALL, workspaceId: null, sessionId: 'sess-overall'}),
      resolveCommanderEndpoint: async () => ({role: PROJECT, workspaceId: 'ws-a', sessionId: 'sess-proj-a'}),
    })
    const {message} = await service.send({
      callerSessionId: 'sess-overall',
      target: 'project:A',
      content,
      idempotencyKey: 'k1',
    })
    assert.equal(message.deliveryStatus, 'failed')
    assert.equal(message.failureCode, 'SESSION_CONTROLLER_UNAVAILABLE')
  } finally {
    store.close()
    rmSync(root, {recursive: true, force: true})
  }
})
