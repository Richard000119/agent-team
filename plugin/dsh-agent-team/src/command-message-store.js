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
  RESERVED: 'reserved',
  DISPATCHING: 'dispatching',
  ACCEPTED: 'accepted',
  FAILED: 'failed',
  REJECTED: 'rejected',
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
export function messageFingerprint({senderSessionId, target, kind, content, replyTo = null, threadId = null, source = null}) {
  return sha256(canonical({
    senderSessionId,
    target,
    kind,
    content,
    replyTo, threadId, source,
  }))
}

export function createCommandMessageStore({root, maxHop = 8, rateLimit = 30, clock = () => Date.now(), readOnly = false} = {}) {
  if (typeof root !== 'string' || !root) {
    throw fail('COMMAND_MESSAGE_STORE_INVALID', 500, '消息账本缺少根目录')
  }
  root = realpathSync(root)
  const directory = join(root, '.agent-team-command-messages')
  const file = join(directory, 'messages.sqlite3')
  // WB-NEXT-005 (c1 §2.6): read-only open never mkdirs/creates/WALs. A missing
  // file returns an empty view + reason; writes refuse on a read-only handle.
  if (readOnly) {
    const refused = () => fail('STORAGE_UNAVAILABLE', 503)
    if (existsSync(directory) && lstatSync(directory).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
    if (!existsSync(file)) return {
      readOnly: true, absent: true, reason: 'STORE_ABSENT', close() {},
      create: refused, findByRequest: () => null, beginDispatch: refused, recover: refused,
      confirmEvidence: refused, recordDelivery: refused, markReplied: refused, markReview: refused,
      list: () => [], get: () => null, thread: () => [],
    }
  } else {
    mkdirSync(directory, {recursive: true})
    if (lstatSync(directory).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
  }

  const db = readOnly ? new DatabaseSync(`file:${file.replace(/\\/g, '/')}?mode=ro&immutable=1`) : new DatabaseSync(file)
  // Enclose every step after allocation, including initial PRAGMA/BEGIN and
  // post-migration statement preparation. A throwing factory cannot hand its
  // handle to the runtime's normal dispose path.
  try {
  if (readOnly) {
    // No migration on a read-only handle: a pre-v2 database is reported, not
    // silently upgraded (c3 §3.2). v2 is the current readable schema.
    db.exec('PRAGMA query_only=ON;')
    const version = db.prepare('PRAGMA user_version').get().user_version
    if (version !== 2) fail('SCHEMA_UNSUPPORTED', 503)
  } else {
  db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE;')
  db.exec('BEGIN IMMEDIATE')
  try {
  const version = db.prepare('PRAGMA user_version').get().user_version
  if (![0, 1, 2].includes(version)) fail('SCHEMA_UNSUPPORTED', 503)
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
  if (version < 2) db.exec(`ALTER TABLE messages ADD COLUMN response_state TEXT NOT NULL DEFAULT 'pending';
    ALTER TABLE messages ADD COLUMN execution_state TEXT NOT NULL DEFAULT 'unknown';
    ALTER TABLE messages ADD COLUMN hop INTEGER NOT NULL DEFAULT 1;
    UPDATE messages SET response_state='replied' WHERE review_status='replied'
      OR EXISTS(SELECT 1 FROM message_events WHERE message_events.message_id=messages.message_id AND event_type='replied');`)
  // The original adapter wrote `failed` even after invoking prompt (abort,
  // exception, unconfirmed receipt). Its status/code alone cannot prove that
  // admission did not happen. Preserve the original receipt before any later
  // positive reconciliation clears failure fields. Also handles existing v2 DBs.
  const legacyFailures = db.prepare(`SELECT * FROM messages WHERE delivery_status='failed'
    AND NOT EXISTS(SELECT 1 FROM message_events WHERE message_events.message_id=messages.message_id
      AND event_type='legacy-delivery-unverified')`).all()
  for (const row of legacyFailures) {
    db.prepare('INSERT INTO message_events VALUES(?,?,?,?,?)').run(randomUUID(), row.message_id,
      'legacy-delivery-unverified', canonical({deliveryStatus: row.delivery_status,
        failureCode: row.failure_code, failureMessage: row.failure_message, deliveredAt: row.delivered_at,
        canonicalState: 'unknown', reason: 'LEGACY_FAILURE_NO_PRE_DISPATCH_PROOF'}), new Date(clock()).toISOString())
  }
  db.exec('PRAGMA user_version=2;')
  db.exec('COMMIT')
  } catch (error) { try { db.exec('ROLLBACK') } catch { /* preserve the primary initialization error */ } throw error }
  }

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
      conversationId: row.thread_id,
      replyTo: row.reply_to,
      replyToMessageId: row.reply_to,
      idempotencyKey: row.idempotency_key,
      requestId: row.idempotency_key,
      fingerprint: row.fingerprint,
      senderRole: row.sender_role,
      senderWorkspaceId: row.sender_workspace_id,
      senderSessionId: row.sender_session_id,
      recipientRole: row.recipient_role,
      recipientWorkspaceId: row.recipient_workspace_id,
      recipientSessionId: row.recipient_session_id,
      bindingSnapshot: JSON.parse(row.binding_snapshot),
      source: JSON.parse(row.binding_snapshot).sender,
      target: JSON.parse(row.binding_snapshot).recipient,
      actor: JSON.parse(row.binding_snapshot).actor,
      kind: row.kind,
      content: row.content,
      body: row.content,
      deliveryStatus: row.delivery_status,
      deliveryState: row.delivery_status === 'created' ? 'reserved' : row.delivery_status === 'failed' ? 'unknown' : row.delivery_status,
      responseState: row.response_state,
      executionState: row.execution_state,
      hop: row.hop,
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
    if (readOnly) fail('STORAGE_UNAVAILABLE', 503)
    const idempotencyKey = text(input.idempotencyKey, '幂等键', MAX_IDEMPOTENCY)
    const content = text(input.content, '消息正文', MAX_CONTENT)
    const senderSessionId = text(input.senderSessionId, '发送方会话', 200)
    const recipientSessionId = text(input.recipientSessionId, '接收方会话', 200)
    const kind = input.kind ?? 'request'
    if (!['notice', 'request', 'reply'].includes(kind)) fail('COMMAND_MESSAGE_INVALID', 400)
    const target = input.bindingSnapshot?.recipient ?? input.target ?? {sessionId: recipientSessionId}
    const fingerprint = messageFingerprint({
      senderSessionId, target, kind, content, source: input.bindingSnapshot?.sender ?? null,
      replyTo: input.replyTo ?? null, threadId: input.threadId ?? null,
    })

    return transaction(() => {
      const existing = selectByIdempotency.get(senderSessionId, idempotencyKey)
      if (existing) {
        if (existing.fingerprint !== fingerprint) {
          throw fail('IDEMPOTENCY_CONFLICT', 409,
            '同一幂等键已用于一条内容不同的消息。')
        }
        return {message: readMessage(existing.message_id), created: false}
      }

      if (senderSessionId === recipientSessionId) fail('SELF_DELIVERY_DENIED', 403)
      const recent = db.prepare('SELECT COUNT(*) AS count FROM messages WHERE sender_session_id=? AND created_at>=?')
        .get(senderSessionId, new Date(clock() - 60000).toISOString()).count
      if (recent >= rateLimit) fail('MESSAGE_RATE_LIMIT', 429)
      const previous = input.replyTo ? readMessage(input.replyTo) : null
      if (input.replyTo && (!previous || previous.recipientSessionId !== senderSessionId || previous.senderSessionId !== recipientSessionId || previous.threadId !== input.threadId)) fail('REPLY_ENDPOINT_MISMATCH', 403)
      const tail = input.threadId ? db.prepare('SELECT MAX(hop) AS hop FROM messages WHERE thread_id=?').get(input.threadId).hop : 0
      const hop = (tail ?? 0) + 1
      if (hop > maxHop) fail('CONVERSATION_HOP_LIMIT', 429)

      const messageId = randomUUID()
      const threadId = input.threadId ?? messageId
      const now = new Date(clock()).toISOString()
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
        DELIVERY.RESERVED, REVIEW.PENDING, now, null, null, null,
      )
      db.prepare('UPDATE messages SET hop=? WHERE message_id=?').run(hop, messageId)
      if (previous) markRepliedInternal(previous.messageId, messageId)
      recordEvent(messageId, 'created', {
        kind, threadId, replyTo: record.replyTo,
        senderSessionId, recipientSessionId,
      })
      return {message: readMessage(messageId), created: true}
    })
  }

  // CAS claim is committed before network I/O. Only its winner may invoke host.
  function beginDispatch(messageId) {
    if (readOnly) fail('STORAGE_UNAVAILABLE', 503)
    return transaction(() => {
      const row = selectMessage.get(messageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      if (!['created', 'reserved'].includes(row.delivery_status)) return null
      const attemptId = randomUUID()
      db.prepare('UPDATE messages SET delivery_status=? WHERE message_id=?').run('dispatching', messageId)
      db.prepare('INSERT INTO delivery_attempts VALUES(?,?,?,?,?,?,?,?)').run(
        attemptId, messageId, messageId, row.recipient_session_id, 'dispatching', null, null, new Date(clock()).toISOString())
      recordEvent(messageId, 'dispatching', {attemptId})
      return attemptId
    })
  }

  function recover(messageId) {
    if (readOnly) fail('STORAGE_UNAVAILABLE', 503)
    return transaction(() => {
      const row = selectMessage.get(messageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      if (['created', 'reserved', 'dispatching'].includes(row.delivery_status)) {
        db.prepare("UPDATE messages SET delivery_status='unknown', failure_code='RECOVERY_REQUIRED' WHERE message_id=?").run(messageId)
        db.prepare("UPDATE delivery_attempts SET status='unknown',failure_code='RECOVERY_REQUIRED' WHERE message_id=? AND status='dispatching'").run(messageId)
        recordEvent(messageId, 'recovery', {status: 'unknown'})
      }
      return readMessage(messageId)
    })
  }

  function confirmEvidence(messageId, evidence) {
    if (readOnly) fail('STORAGE_UNAVAILABLE', 503)
    return transaction(() => {
      const row = selectMessage.get(messageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      if (evidence.sessionId !== row.recipient_session_id || evidence.requestId !== messageId || evidence.accepted !== true) fail('EVIDENCE_MISMATCH', 409)
      db.prepare("UPDATE messages SET delivery_status='accepted',delivered_at=?,failure_code=NULL,failure_message=NULL WHERE message_id=?")
        .run(new Date(clock()).toISOString(), messageId)
      recordEvent(messageId, 'admission-evidence', evidence)
      return readMessage(messageId)
    })
  }

  /** Record one delivery attempt and move the message's delivery status. */
  function recordDelivery(messageId, {requestId, targetSessionId, status, failureCode, failureMessage, attemptId, evidence}) {
    if (readOnly) fail('STORAGE_UNAVAILABLE', 503)
    return transaction(() => {
      const row = selectMessage.get(messageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      if (targetSessionId !== row.recipient_session_id || requestId !== messageId) fail('ATTEMPT_MISMATCH', 409)
      if (!['accepted','rejected','unknown'].includes(status)) fail('DELIVERY_STATUS_INVALID', 400)
      // A late timeout may not erase already persisted admission evidence.
      if (row.delivery_status === 'accepted' && status !== 'accepted') return readMessage(messageId)
      const now = new Date().toISOString()
      if (attemptId) {
        const attempt = db.prepare('SELECT * FROM delivery_attempts WHERE attempt_id=? AND message_id=?').get(attemptId, messageId)
        if (!attempt || attempt.target_session_id !== targetSessionId || attempt.request_id !== requestId) fail('ATTEMPT_MISMATCH', 409)
        db.prepare('UPDATE delivery_attempts SET status=?,failure_code=?,failure_message=? WHERE attempt_id=?')
          .run(status, failureCode ?? null, failureMessage ?? null, attemptId)
      } else db.prepare('INSERT INTO delivery_attempts VALUES(?,?,?,?,?,?,?,?)').run(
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
        evidence: evidence ?? null,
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
  function markRepliedInternal(originalMessageId, replyMessageId) {
      const row = selectMessage.get(originalMessageId)
      if (!row) fail('COMMAND_MESSAGE_NOT_FOUND', 404)
      db.prepare("UPDATE messages SET response_state='replied', review_status=CASE WHEN review_status IN ('accepted','rejected') THEN review_status ELSE 'replied' END WHERE message_id=?").run(originalMessageId)
      recordEvent(originalMessageId, 'replied', {replyMessageId})
      return readMessage(originalMessageId)
  }
  function markReplied(originalMessageId, replyMessageId) {
    if (readOnly) fail('STORAGE_UNAVAILABLE', 503)
    return transaction(() => markRepliedInternal(originalMessageId, replyMessageId))
  }

  /** Record an explicit review decision made by a reviewer. */
  function markReview(messageId, decision, note) {
    if (readOnly) fail('STORAGE_UNAVAILABLE', 503)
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
    readOnly,
    absent: false,
    close() { db.close() },
    create,
    findByRequest(senderSessionId, key) { return rowToMessage(selectByIdempotency.get(senderSessionId, key)) },
    beginDispatch,
    recover,
    confirmEvidence,
    recordDelivery,
    markReplied,
    markReview,
    list,
    get,
    thread,
  }
  } catch (error) {
    // Closing never deletes/rebuilds the file. Keep the original error even if
    // cleanup also fails, rather than masking its diagnostic with a close error.
    try { db.close() } finally { throw error }
  }
}
