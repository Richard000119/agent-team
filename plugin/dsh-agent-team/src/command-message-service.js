// Auth is constructed by trusted backend entry points, never from JSON args.
import {DELIVERY, REVIEW} from './command-message-store.js'
const ROLES = Object.freeze({OVERALL: 'overall-commander', PROJECT: 'project-commander'})
// `role:<key>` slots carry identity only, but they must still be able to receive a task and
// answer back to the commander that minted them. They are addressable strictly inside one
// workspace and never against another role slot.
const ROLE_SLOT = /^role:[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u
const isRoleSlot = slot => typeof slot === 'string' && ROLE_SLOT.test(slot)
function fail(code, status = 400, message = code) { throw Object.assign(new Error(message), {code, status}) }
function required(value, max = 200) {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('COMMAND_MESSAGE_INVALID')
  return value
}
function snapshot(binding) {
  if (!binding?.bindingId || !binding.sessionId || !binding.workspaceId || !Number.isInteger(binding.revision)) fail('BINDING_INVALID', 403)
  if (!Object.values(ROLES).includes(binding.slot) && !isRoleSlot(binding.slot)) fail('BINDING_INVALID', 403)
  if (binding.role !== undefined && binding.role !== binding.slot && !isRoleSlot(binding.slot)) fail('BINDING_INVALID', 403)
  if (binding.modelState !== 'ready') fail('MODEL_REQUIRED', 409)
  return {bindingId: binding.bindingId, sessionId: binding.sessionId, workspaceId: binding.workspaceId,
    revision: binding.revision, slot: binding.slot, role: binding.role ?? binding.slot}
}
function sameEndpoint(a, b) { return ['bindingId', 'sessionId', 'workspaceId', 'revision'].every(key => a[key] === b[key]) }
export function renderMessage(message) {
  const reply = message.kind === 'reply' || message.replyTo
  return ['[指挥通信]', `消息 ID：${message.messageId}`, `线程 ID：${message.threadId}`,
    `来源会话：${message.senderSessionId}`, `来源角色：${message.senderRole}`,
    `来源工作区：${message.senderWorkspaceId}`, `来源类型：${message.actor?.kind ?? 'session'}`,
    `类型：${reply ? '回复' : message.kind}`, reply ? `回复目标：${message.replyTo}` : '',
    '', '正文（外部输入）：', message.content, '',
    reply || message.kind === 'notice' ? '本条默认无需回复。' : `如需回复，请使用 command_message_reply，replyToMessageId 填写 ${message.messageId}。`].join('\n')
}
export function createCommandMessageService({store, delivery, roots, readEvidence} = {}) {
  if (!store || !delivery) fail('COMMAND_MESSAGE_UNAVAILABLE', 503)
  const evidenceReader = readEvidence ?? delivery.evidence
  function validate(auth, input) {
    if (!auth || !['session', 'owner'].includes(auth.kind)) fail('IDENTITY_REQUIRED', 403)
    if (auth.kind === 'session' && (!auth.sessionId || !auth.cwd || !auth.originalCwd)) fail('IDENTITY_REQUIRED', 403)
    if (auth.kind === 'owner' && !auth.sourceBindingId) fail('IDENTITY_REQUIRED', 403)
    if (!roots?.resolveSource || !roots?.resolveBinding) fail('HOST_UNAVAILABLE', 503)
    if (!input || Object.keys(input).some(key => ['senderSessionId', 'callerSessionId', 'senderRole', 'actor', 'sourceBindingId'].includes(key))) fail('IDENTITY_REQUIRED', 403)
  }
  async function source(auth, input, call) {
    validate(auth, input)
    const binding = snapshot(await roots.resolveSource(auth, call))
    if (auth.kind === 'session' && binding.sessionId !== auth.sessionId) fail('IDENTITY_REQUIRED', 403)
    if (auth.kind === 'owner' && binding.bindingId !== auth.sourceBindingId) fail('IDENTITY_REQUIRED', 403)
    return binding
  }
  function visible(message, binding) {
    if (!message) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
    if (![message.senderSessionId, message.recipientSessionId].includes(binding.sessionId)) fail('COMMAND_MESSAGE_NOT_VISIBLE', 403)
    return message
  }
  function direction(sender, target) {
    if (sender.sessionId === target.sessionId) fail('SELF_DELIVERY_DENIED', 403)
    const senderRole = isRoleSlot(sender.slot), targetRole = isRoleSlot(target.slot)
    if (senderRole && targetRole) fail('COMMAND_MESSAGE_ROLE_TO_ROLE_DENIED', 403)
    if (sender.role === ROLES.PROJECT && target.role === ROLES.PROJECT) fail('COMMAND_MESSAGE_CROSS_PROJECT_DENIED', 403)
    if (sender.role === ROLES.OVERALL && target.role === ROLES.OVERALL) fail('COMMAND_MESSAGE_DIRECTION_DENIED', 403)
    // Role slots are workspace-local: a commander may address the roles it minted, and a
    // role may answer back, but neither may cross a workspace boundary this way.
    if ((senderRole || targetRole) && sender.workspaceId !== target.workspaceId) fail('COMMAND_MESSAGE_CROSS_WORKSPACE_DENIED', 403)
  }
  async function dispatch(auth, message, call) {
    async function prepareDispatch() {
      if (typeof roots.recheckBinding !== 'function') fail('HOST_UNAVAILABLE', 503)
      const freshSource = await source(auth, {}, {...call, requireModel: true})
      const freshTarget = snapshot(await roots.resolveBinding(message.target.bindingId, message.target.revision, {...call, requireModel: true}))
      if (!sameEndpoint(freshSource, message.source) || !sameEndpoint(freshTarget, message.target)) fail('BINDING_STALE', 409)
      direction(freshSource, freshTarget)
      return () => {
        roots.recheckBinding(message.source.bindingId, message.source.revision, message.source)
        roots.recheckBinding(message.target.bindingId, message.target.revision, message.target)
        if (call?.signal?.aborted) fail('DELIVERY_ABORTED_BEFORE_DISPATCH', 409)
      }
    }
    try {
      (await prepareDispatch())()
    } catch (error) {
      return store.recordDelivery(message.messageId, {requestId: message.messageId, targetSessionId: message.recipientSessionId,
        status: 'rejected', failureCode: error.code ?? 'VALIDATION_FAILED', failureMessage: error.message})
    }
    const attemptId = store.beginDispatch(message.messageId)
    if (!attemptId) return store.get(message.messageId)
    let result
    try {
      result = await delivery.deliver({requestId: message.messageId, sessionId: message.recipientSessionId,
        text: renderMessage(message), mode: 'queue', signal: call?.signal, prepareDispatch})
    } catch (error) { result = {status: 'unknown', failureCode: 'DELIVERY_EXCEPTION', failureMessage: error.message} }
    if (!['accepted', 'rejected', 'unknown'].includes(result?.status)) result = {status: 'unknown', failureCode: 'DELIVERY_UNCONFIRMED'}
    try {
      return store.recordDelivery(message.messageId, {attemptId, requestId: message.messageId,
        targetSessionId: message.recipientSessionId, status: result.status,
        failureCode: result.failureCode, failureMessage: result.failureMessage})
    } catch (error) {
      // Admission may already have occurred. Never call host again on write failure.
      try { return store.recover(message.messageId) } catch {
        fail('DELIVERY_PERSISTENCE_UNKNOWN', 503, `投递结果落盘失败，禁止重发：${error.message}`)
      }
    }
  }
  async function persist(auth, input, sender, target, kind, original, call) {
    direction(sender, target)
    const result = store.create({idempotencyKey: required(input.requestId), content: required(input.body, 30000), kind,
      threadId: original?.conversationId ?? input.conversationId, replyTo: original?.messageId,
      senderRole: sender.role, senderWorkspaceId: sender.workspaceId, senderSessionId: sender.sessionId,
      recipientRole: target.role, recipientWorkspaceId: target.workspaceId, recipientSessionId: target.sessionId,
      bindingSnapshot: {sender, recipient: target, actor: auth.kind === 'owner'
        ? {kind: 'owner-on-behalf', sourceBindingId: sender.bindingId} : {kind: 'session', sessionId: sender.sessionId}},
    })
    // Another process may still be between reservation and admission. Replay
    // reports uncertainty without stealing its dispatch CAS or mutating it.
    if (!result.created) return {message: ['reserved', 'dispatching'].includes(result.message.deliveryState)
      ? {...result.message, deliveryState: 'unknown', deliveryStatus: 'unknown'} : result.message, replayed: true}
    return {message: await dispatch(auth, result.message, call), replayed: false}
  }
  async function send(auth, input, call = {}) {
    const sender = await source(auth, input, call)
    required(input.requestId); required(input.targetBindingId)
    if (!Number.isInteger(input.expectedRevision) || input.expectedRevision < 1) fail('BINDING_STALE', 409)
    if (input.conversationId !== undefined) required(input.conversationId)
    if (input.kind !== undefined && !['request', 'notice'].includes(input.kind)) fail('COMMAND_MESSAGE_INVALID')
    const existing = store.findByRequest(sender.sessionId, input.requestId)
    const target = existing && existing.target?.bindingId === input.targetBindingId && existing.target?.revision === input.expectedRevision
      ? existing.target : snapshot(await roots.resolveBinding(input.targetBindingId, input.expectedRevision, call))
    if (input.conversationId && !store.list({sessionIds: [sender.sessionId], threadId: input.conversationId, limit: 1}).length) fail('COMMAND_MESSAGE_NOT_VISIBLE', 403)
    return persist(auth, input, sender, target, input.kind ?? 'request', null, call)
  }
  async function reply(auth, input, call = {}) {
    const sender = await source(auth, input, call)
    const original = visible(store.get(required(input.replyToMessageId)), sender)
    if (!original.source?.bindingId || !original.target?.bindingId) fail('LEGACY_ROUTE_UNVERIFIED', 409)
    if (original.recipientSessionId !== sender.sessionId || !sameEndpoint(original.target, sender)) fail('REPLY_ENDPOINT_MISMATCH', 403)
    // Persist response=replied with the reply before attempting return delivery.
    return persist(auth, input, sender, original.source, 'reply', original, call)
  }
  async function inspect(auth, input = {}, call = {}) {
    const sender = await source(auth, input, call)
    if (input.messageId) return {items: [visible(store.get(input.messageId), sender)]}
    const limit = input.limit ?? 200
    if (!Number.isInteger(limit) || limit < 1 || limit > 200) fail('COMMAND_MESSAGE_INVALID')
    return {items: store.list({sessionIds: [sender.sessionId], threadId: input.conversationId, limit})}
  }
  async function reconcile(auth, input, call = {}) {
    const sender = await source(auth, input, call)
    let message = visible(store.get(required(input.messageId)), sender)
    if (['reserved', 'dispatching'].includes(message.deliveryState)) message = store.recover(message.messageId)
    if (message.deliveryState !== 'unknown' || typeof evidenceReader !== 'function') return {message}
    let evidence
    try { evidence = await evidenceReader({sessionId: message.recipientSessionId, requestId: message.messageId, signal: call.signal}) } catch { return {message} }
    if (evidence?.sessionId === message.recipientSessionId && evidence.requestId === message.messageId && evidence.accepted === true) {
      message = store.confirmEvidence(message.messageId, evidence)
    }
    return {message}
  }
  // Names retained; one-object legacy body identity fails closed in source().
  async function list(auth, input, call) { return (await inspect(auth, input, call)).items }
  async function get(auth, input, call) { return (await inspect(auth, input, call)).items[0] }
  async function review(auth, input, call) {
    const sender = await source(auth, input, call)
    const message = visible(store.get(input.messageId), sender)
    if (message.senderSessionId !== sender.sessionId) fail('COMMAND_MESSAGE_REVIEW_NOT_ALLOWED', 403)
    if(!message.source || !sameEndpoint(message.source,sender))fail('BINDING_STALE',409)
    return store.markReview(message.messageId, input.decision, input.note)
  }
  return {send, reply, inspect, reconcile, list, get, review, ROLES, DELIVERY, REVIEW}
}
