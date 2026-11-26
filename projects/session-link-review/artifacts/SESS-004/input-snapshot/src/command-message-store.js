// The command-message ledger.
//
// This is an INDEPENDENT store. It does not write into the organization
// binding store, the task ledger, the p0 store, or any project directory:
// communication records are their own fact, and mixing them into another
// store would couple two unrelated lifecycles.
//
// Three record kinds:
//
//   messages          the immutable message body + routing snapshot
//   delivery_attempts every host delivery attempt, with its outcome
//   message_events    the audit trail (created / delivered / replied / ...)
//
// Two invariants matter most:
//
//   1. IDEMPOTENCY. The same trusted sender + the same idempotency key +
//      the same payload returns the ORIGINAL message and does not deliver
//      again. The same key with a DIFFERENT payload is a conflict. The
//      idempotency record is written BEFORE the host is called, so a crash
//      between "message recorded" and "host called" cannot produce a second
//      delivery of the same instruction.
//
//   2. IMMUTABLE ROUTING. The sender, the recipient, their roles and their
//      binding snapshot are frozen at creation time. A later rebinding must
//      NOT silently redirect an existing message - a reply to an old message
//      goes back to the session it actually came from.

import {DatabaseSync} from 'node:sqlite'
import {randomUUID, canonical, sha256, fail} from './model-dispatch-adapter.js'
import {mkdirSync, realpathSync, lstatSync, existsSync} from 'node:fs'
import {join} from 'node:path'

/** The delivery half of the status. Never claims more than the host admitted. */
export const DELIVERY = Object.freeze({
  CREATED: 'created',
  ACCEPTED: 'accepted',
  FAILED: 'failed',
  UNKNOWN: 'unknown',
})

/** The review half of the status. Only a reviewer can move it to `accepted`. */
export const REVIEW = Object.freeze({
  PENDING: 'pending',
  REPLIED: 'replied',
  ACCEPTED: 'accepted',
  REJECTED: 'rejected',
})

const MAX_CONTENT = 30000
const MAX_IDEMPOTENCY = 200

function text(value, label, max) {
  if (typeof value !== 'string' || !value.trim()) {
    throw fail('COMMAND_MESSAGE_INVALID', 400, `${label}不能为空`)
  }
  if (value.length > max) {
    throw fail('COMMAND_MESSAGE_INVALID', 400, `${label}过长`)
  }
  return value
}

/** The fingerprint that decides whether a replay carries the same payload. */
export function messageFingerprint({senderSessionId, target, kind, content}) {
  return sha256(canonical({
    senderSessionId,
    target,
    kind,
    content,
  }))
}

export function createCommandMessageStore({root} = {}) {
  if (typeof root !== 'string' || !root) {
    throw fail('COMMAND_MESSAGE_STORE_INVALID', 500, '消息账本缺少根目录')
  }
  root = realpathSync(root)
  const directory = join(root, '.agent-team-command-messages')
  mkdirSync(directory, {recursive: true})
  if (lstatSync(directory).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
  const file = join(directory, 'messages.sqlite3')
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)

  const db = new DatabaseSync(file)
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE;')
  const version = db.prepare('PRAGMA user_version').get().user_version
  if (version !== 0 && version !== 1) fail('SCHEMA_UNSUPPORTED', 503)
  if (version === 0 && db.prepare("SELECT name FROM sqlite_master WHERE type='table'").get()) {
    fail('SCHEMA_UNSUPPORTED', 503)
  }
  db.exec(`CREATE TABLE IF NOT EXISTS messages(
    message_id TEXT PRIMARY KEY,
    thread_id TEXT NOT NULL,
    reply_to TEXT,
    idempotency_key TEXT NOT NULL,
    fingerprint TEXT NOT NULL,
    sender_role TEXT NOT NULL,
    sender_workspace_id TEXT,
    sender_session_id TEXT NOT NULL,
    recipient_role TEXT NOT NULL,
    recipient_workspace_id TEXT,
    recipient_session_id TEXT NOT NULL,
    binding_snapshot TEXT NOT NULL,
    kind TEXT NOT NULL,
    content TEXT NOT NULL,
    delivery_status TEXT NOT NULL,
    review_status TEXT NOT NULL,
    created_at TEXT NOT NULL,
    delivered_at TEXT,
    failure_code TEXT,
    failure_message TEXT
  );
  CREATE TABLE IF NOT EXISTS delivery_attempts(
    attempt_id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    request_id TEXT NOT NULL,
    target_session_id TEXT NOT NULL,
    status TEXT NOT NULL,
    failure_code TEXT,
    failure_message TEXT,
    created_at TEXT NOT NULL
  );
  CREATE TABLE IF NOT EXISTS message_events(
    event_id TEXT PRIMARY KEY,
    message_id TEXT NOT NULL,
    event_type TEXT NOT NULL,
    event_data TEXT NOT NULL,
    created_at TEXT NOT NULL
  );
  CREATE UNIQUE INDEX IF NOT EXISTS messages_sender_idempotency
    ON messages(sender_session_id, idempotency_key);
  CREATE INDEX IF NOT EXISTS messages_thread ON messages(thread_id);
  PRAGMA user_version=1;`)

  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try {
      const result = fn()
      db.exec('COMMIT')
      return result
    } catch (error) {
      db.exec('ROLLBACK')
      throw error
    }
  }

  const rowToMessage = (row) => {
    if (!row) return null
    return {
      messageId: row.message_id,
      threadId: row.thread_id,
      replyTo: row.reply_to,
      idempotencyKey: row.idempotency_key,
      fingerprint: row.fingerprint,
      senderRole: row.sender_role,
      senderWorkspaceId: row.sender_workspace_id,
      senderSessionId: row.sender_session_id,
      recipientRole: row.recipient_role,
      recipientWorkspaceId: row.recipient_workspace_id,
      recipientSessionId: row.recipient_session_id,
      bindingSnapshot: JSON.parse(row.binding_snapshot),
      kind: row.kind,
      content: row.content,
      deliveryStatus: row.delivery_status,
      reviewStatus: row.review_status,
      createdAt: row.created_at,
      deliveredAt: row.delivered_at,
      failureCode: row.failure_code,
      failureMessage: row.failure_message,
    }
  }

  const selectMessage = db.prepare('SELECT * FROM messages WHERE message_id=?')
  const selectByIdempotency = db.prepare(
    'SELECT * FROM messages WHERE sender_session_id=? AND idempotency_key=?')

  function readMessage(messageId) {
    const row = selectMessage.get(messageId)
    if (!row) return null
    const message = rowToMessage(row)
    message.attempts = db.prepare(
      'SELECT * FROM delivery_attempts WHERE message_id=? ORDER BY created_at ASC'
    ).all(messageId).map((a) => ({
      attemptId: a.attempt_id,
      requestId: a.request_id,
      targetSessionId: a.target_session_id,
      status: a.status,
      failureCode: a.failure_code,
      failureMessage: a.failure_message,
      createdAt: a.created_at,
    }))
    message.events = db.prepare(
      'SELECT * FROM message_events WHERE message_id=? ORDER BY created_at ASC'
    ).all(messageId).map((e) => ({
      eventId: e.event_id,
      eventType: e.event_type,
      eventData: JSON.parse(e.event_data),
      createdAt: e.created_at,
    }))
    return message
  }

  function recordEvent(messageId, eventType, eventData) {
    db.prepare('INSERT INTO message_events VALUES(?,?,?,?,?)').run(
      randomUUID(), messageId, eventType, canonical(eventData), new Date().toISOString())
  }

  /**
   * Create a message, or return the existing one for a replay.
   *
   * The idempotency record is committed here, BEFORE any host call. That
   * ordering is what makes a crash between "recorded" and "delivered" safe:
   * the retry finds the recorded message instead of creating a second one.
   */
  function create(input) {
    const idempotencyKey = text(input.idempotencyKey, '幂等键', MAX_IDEMPOTENCY)
    const content = text(input.content, '消息正文', MAX_CONTENT)
    const senderSessionId = text(input.senderSessionId, '发送方会话', 200)
    const recipientSessionId = text(input.recipientSessionId, '接收方会话', 200)
    const kind = input.kind === 'notice' ? 'notice' : 'request'
    const target = input.target ?? null
    const fingerprint = messageFingerprint({
      senderSessionId, target, kind, content,
    })

    return transaction(() => {
      const existing = selectByIdempotency.get(senderSessionId, idempotencyKey)
      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          throw fail('COMMAND_MESSAGE_IDEMPOTENCY_CONFLICT', 409,
            '同一幂等键已用于一条内容不同的消息。')
        }
        return {message: readMessage(existing.message_id), created: false}
      }

      const messageId = randomUUID()
      const threadId = input.threadId ?? messageId
      const now = new Date().toISOString()
      const bindingSnapshot = canonical(input.bindingSnapshot ?? {})
      const record = {
        messageId,
        threadId,
        replyTo: input.replyTo ?? null,
        idempotencyKey,
        fingerprint,
        senderRole: input.senderRole,
        senderWorkspaceId: input.senderWorkspaceId ?? null,
        senderSessionId,
        recipientRole: input.recipientRole,
        recipientWorkspaceId: input.recipientWorkspaceId ?? null,
        recipientSessionId,
        kind,
        content,
        deliveryStatus: DELIVERY.CREATED,
        reviewStatus: REVIEW.PENDING,
        createdAt: now,
        deliveredAt: null,
        failureCode: null,
        failureMessage: null,
      }
      db.prepare(`INSERT INTO messages(
        message_id,thread_id,reply_to,idempotency_key,fingerprint,
        sender_role,sender_workspace_id,sender_session_id,
        recipient_role,recipient_workspace_id,recipient_session_id,
        binding_snapshot,kind,content,delivery_status,review_status,
        created_at,delivered_at,failure_code,failure_message
      ) VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        messageId, threadId, record.replyTo, idempotencyKey, fingerprint,
        record.senderRole, record.senderWorkspaceId, senderSessionId,
        record.recipientRole, record.recipientWorkspaceId, recipientSessionId,
        bindingSnapshot, kind, content,
        DELIVERY.CREATED, REVIEW.PENDING, now, null, null, null,
      )
      recordEvent(messageId, 'created', {
        kind, threadId, replyTo: record.replyTo,
        senderSessionId, recipientSessionId,
      })
      return {message: readMessage(messageId), created: true}
    })
  }

  /** Record one delivery attempt and move the message's delivery status. */
  function recordDelivery(messageId, {requestId, targetSessionId, status, failureCode, failureMessage}) {
    return transaction(() => {
      const row = selectMessage.get(messageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      const now = new Date().toISOString()
      db.prepare('INSERT INTO delivery_attempts VALUES(?,?,?,?,?,?,?,?)').run(
        randomUUID(), messageId, requestId, targetSessionId, status,
        failureCode ?? null, failureMessage ?? null, now,
      )
      db.prepare(`UPDATE messages SET delivery_status=?, delivered_at=?,
        failure_code=?, failure_message=? WHERE message_id=?`).run(
        status,
        status === DELIVERY.ACCEPTED ? now : row.delivered_at,
        failureCode ?? null,
        failureMessage ?? null,
        messageId,
      )
      recordEvent(messageId, 'delivery', {
        status, requestId, targetSessionId, failureCode: failureCode ?? null,
      })
      return readMessage(messageId)
    })
  }

  /**
   * Move the review status of the ORIGINAL message when a reply arrives.
   * The reply itself is a new message; the original only learns that it was
   * answered. `replied` never means `accepted` - a reply is evidence that
   * the target responded, not that the work passed review.
   */
  function markReplied(originalMessageId, replyMessageId) {
    return transaction(() => {
      const row = selectMessage.get(originalMessageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      db.prepare('UPDATE messages SET review_status=? WHERE message_id=?').run(
        REVIEW.REPLIED, originalMessageId)
      recordEvent(originalMessageId, 'replied', {replyMessageId})
      return readMessage(originalMessageId)
    })
  }

  /** Record an explicit review decision made by a reviewer. */
  function markReview(messageId, decision, note) {
    return transaction(() => {
      const row = selectMessage.get(messageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      if (decision !== REVIEW.ACCEPTED && decision !== REVIEW.REJECTED) {
        throw fail('COMMAND_MESSAGE_INVALID', 400, '复查结论只能是 accepted 或 rejected。')
      }
      db.prepare('UPDATE messages SET review_status=? WHERE message_id=?').run(
        decision, messageId)
      recordEvent(messageId, 'review', {decision, note: note ?? null})
      return readMessage(messageId)
    })
  }

  /**
   * List the messages a session may see. The scope is decided by the
   * SERVICE, not here: this function only filters by the session ids the
   * service has already authorized.
   */
  function list({sessionIds, threadId, limit = 200} = {}) {
    const ids = Array.isArray(sessionIds) ? sessionIds.filter(Boolean) : []
    if (!ids.length) return []
    const placeholders = ids.map(() => '?').join(',')
    const rows = threadId
      ? db.prepare(`SELECT message_id FROM messages
          WHERE (sender_session_id IN (${placeholders}) OR recipient_session_id IN (${placeholders}))
            AND thread_id=? ORDER BY created_at DESC LIMIT ?`)
        .all(...ids, ...ids, threadId, limit)
      : db.prepare(`SELECT message_id FROM messages
          WHERE sender_session_id IN (${placeholders}) OR recipient_session_id IN (${placeholders})
          ORDER BY created_at DESC LIMIT ?`)
        .all(...ids, ...ids, limit)
    return rows.map((r) => readMessage(r.message_id))
  }

  function get(messageId) {
    return readMessage(messageId)
  }

  /** Every message in a thread, oldest first - the shape a UI renders. */
  function thread(threadId) {
    return db.prepare('SELECT message_id FROM messages WHERE thread_id=? ORDER BY created_at ASC')
      .all(threadId).map((r) => readMessage(r.message_id))
  }

  return {
    close() { db.close() },
    create,
    recordDelivery,
    markReplied,
    markReview,
    list,
    get,
    thread,
  }
}
