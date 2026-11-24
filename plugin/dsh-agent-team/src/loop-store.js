// Loop store for the workbench phase 3 (P3-002): the single-task closed loop.
//
// Contract anchors
//   P3-001 §1.1  : the closed-loop data flow. Assignment -> Attempt -> attempt_command
//                  (intent persisted BEFORE the host call) -> receipt / unknown ->
//                  Submission -> Review. Every step is separately readable.
//   P3-001 §2    : FOUR independent state machines.
//                    Attempt.executionStatus   = created/delivering/accepted/running/ended/failed/cancelled/unknown
//                    Submission.submissionStatus = submitted/accepted/returned/superseded
//                    Command.commandStatus     = pending/accepted/failed/unknown   (read-only projection)
//                    Task.status               = tracker-owned; THIS SERVICE NEVER WRITES IT.
//                  "执行结束 ≠ 验收通过": an Attempt that reached `ended` does NOT imply a
//                  Review with verdict `approved`; the four states are separately readable
//                  and separately assertable.
//   P3-001 §2.1  : every unknown carries a reason code from the frozen vocabulary.
//                  null / empty string may never impersonate a determined value.
//   P3-001 §3    : field-level ownership. `attempt_command` holds only the association, the
//                  intent digest and evidence URIs. It NEVER stores an authoritative copy of
//                  Command.status/receipt/outcome — the channel owner writes those.
//   P3-001 §3.8  : requestId is mandatory; same key + same payload returns the first result;
//                  different payload -> 409 with zero new rows. Every mutable row carries
//                  expectedRevision; mismatch -> 409 carrying currentRevision.
//   P3-001 §5    : D-1 — an Attempt may only reference a registered, confirmed plan version of
//                  the same mission. The gate lives in the relation store's own write path,
//                  so a direct store API call cannot bypass it.
//
// Hard boundaries enforced by this module:
//   * Task.status is never written. The tracker owns it (P3-001 §2).
//   * Command status is never written here. The channel owner writes it; this service only
//     projects it (P3-001 §1.2 "不跨 JSON/SQLite 双写 Command.status").
//   * The delivery intent is persisted BEFORE the host is called. If the receipt cannot be
//     persisted afterwards the attempt is marked `COMMAND_RECEIPT_NOT_PERSISTED` — a missing
//     receipt is NOT treated as "never sent", and nothing is ever auto-resent.
//   * No host call is made by this module. The caller injects a channel adapter (a test
//     double in this batch); this module only decides when to call it and how to record
//     what came back.
//
// Identity: mission/task are always the pair (missionId, taskId). A bare taskId is not
// unique across missions (12 missions share one projectId today), so the task side of
// every link is the composite key.

import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, statSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'

import {
  ALLOWED_DIR_RELATIVE,
  DATA_VERSION,
  canonicalize,
  createRelationStore,
  sha256Hex,
  storeFault,
  taskKey,
} from './relation-store.js'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Schema version for the loop extension tables (separate from RELATION_SCHEMA_VERSION). */
export const LOOP_SCHEMA_VERSION = 1

/** Default location of the loop extension database. */
export const DEFAULT_LOOP_DB_RELATIVE = join(ALLOWED_DIR_RELATIVE, 'loop.sqlite3')

/**
 * The four independent state machines (P3-001 §2). These are the ONLY legal values.
 * Task.status is deliberately absent: the tracker owns it and this service never writes it.
 */
export const ATTEMPT_EXECUTION_STATUS = Object.freeze([
  'created', 'delivering', 'accepted', 'running', 'ended', 'failed', 'cancelled', 'unknown',
])

export const SUBMISSION_SUBMISSION_STATUS = Object.freeze(['submitted', 'accepted', 'returned', 'superseded'])

export const COMMAND_COMMAND_STATUS = Object.freeze(['pending', 'accepted', 'failed', 'unknown'])

export const REVIEW_VERDICT = Object.freeze(['pending', 'approved', 'rejected'])

/** Legal Attempt edges (P3-001 §2). `unknown` is a state, not a verdict. */
export const ATTEMPT_TRANSITIONS = Object.freeze({
  created: Object.freeze(['delivering', 'accepted', 'running', 'ended', 'failed', 'cancelled', 'unknown']),
  delivering: Object.freeze(['accepted', 'failed', 'unknown']),
  accepted: Object.freeze(['running', 'ended', 'failed', 'cancelled', 'unknown']),
  running: Object.freeze(['ended', 'failed', 'cancelled', 'unknown']),
  ended: Object.freeze([]),
  failed: Object.freeze([]),
  cancelled: Object.freeze([]),
  // unknown is only ever left via attributable new evidence.
  unknown: Object.freeze(['running', 'ended', 'failed', 'cancelled']),
})

/** Legal Submission edges (P3-001 §2). `superseded` is frozen. */
export const SUBMISSION_TRANSITIONS = Object.freeze({
  submitted: Object.freeze(['accepted', 'returned', 'superseded']),
  accepted: Object.freeze([]),
  returned: Object.freeze(['superseded']),
  superseded: Object.freeze([]),
})

/** Legal Command projection edges (P3-001 §2). */
export const COMMAND_TRANSITIONS = Object.freeze({
  pending: Object.freeze(['accepted', 'failed', 'unknown']),
  accepted: Object.freeze([]),
  failed: Object.freeze([]),
  unknown: Object.freeze([]),
})

/**
 * The frozen reason-code vocabulary (P3-001 §2.1). An unknown field MUST carry one of
 * these. An empty string is not a reason code.
 */
export const UNKNOWN_REASONS = Object.freeze({
  commandUnknownReason: Object.freeze([
    'HOST_RECEIPT_MISSING', 'COMMAND_RECEIPT_NOT_PERSISTED', 'DELIVERY_OUTCOME_UNCERTAIN',
  ]),
  executionUnknownReason: Object.freeze([
    'EVENT_SUBSCRIPTION_UNAVAILABLE', 'EVENT_NOT_CORRELATED', 'SESSION_UNAVAILABLE',
    // The host accepted the command but never handed back a receipt, so the execution
    // state cannot be determined — the execution side records the SAME cause as the
    // command side, because it is the same missing fact.
    'HOST_RECEIPT_MISSING', 'DELIVERY_OUTCOME_UNCERTAIN', 'COMMAND_RECEIPT_NOT_PERSISTED',
  ]),
  modelRouteUnknownReason: Object.freeze(['MODEL_ROUTE_NOT_OBSERVED']),
  actualModelUnknownReason: Object.freeze(['HOST_ACTUAL_MODEL_UNAVAILABLE']),
  artifactUnknownReason: Object.freeze(['ARTIFACT_UNREADABLE']),
  verificationUnknownReason: Object.freeze(['VERIFICATION_NOT_PROVIDED']),
  confirmationUnknownReason: Object.freeze(['PLAN_CONFIRMATION_NOT_HOST_VERIFIED']),
  hostCapabilityUnknownReason: Object.freeze(['HOST_NOT_EXERCISED']),
  workspaceIdUnknownReason: Object.freeze(['WORKSPACE_ID_NOT_HOST_PROVIDED']),
})

/** All reason codes in one flat list (used by the validation gate). */
export const ALL_UNKNOWN_REASONS = Object.freeze(
  Object.values(UNKNOWN_REASONS).flatMap((list) => [...list]),
)

/**
 * Fields that carry an `unknown` state and therefore REQUIRE a paired reason code.
 * The pair is mandatory: `null` and `''` may never impersonate a determined value.
 */
export const UNKNOWN_PAIRED_FIELDS = Object.freeze([
  'commandUnknownReason',
  'executionUnknownReason',
  'modelRouteUnknownReason',
  'actualModelUnknownReason',
  'artifactUnknownReason',
  'verificationUnknownReason',
  'confirmationUnknownReason',
  'hostCapabilityUnknownReason',
  'workspaceIdUnknownReason',
])

// ---------------------------------------------------------------------------
// Helpers
// ---------------------------------------------------------------------------

function need(value, code, message) {
  if (value === undefined || value === null || value === '') throw storeFault(code, 400, message)
  return value
}

/** A non-empty reason code, drawn from the frozen vocabulary. */
export function requireReason(field, value) {
  const text = need(value, 'UNKNOWN_REASON_REQUIRED', `${field} 必须携带非空原因码`)
  if (typeof text !== 'string' || text.trim() === '') {
    throw storeFault('UNKNOWN_REASON_REQUIRED', 400, `${field} 不得是空串（空串不得冒充原因码）`)
  }
  if (!ALL_UNKNOWN_REASONS.includes(text)) {
    throw storeFault('UNKNOWN_REASON_INVALID', 400, `${field}=${text} 不在冻结原因码词表内`, { field, reason: text })
  }
  return text
}

/**
 * The unknown/reason pairing gate. Every payload that may carry an unknown state goes
 * through here, so a missing or empty reason code is refused at the write path rather
 * than being silently dropped on the way in.
 */
export function assertUnknownPaired(payload, { fields = UNKNOWN_PAIRED_FIELDS } = {}) {
  for (const field of fields) {
    const value = payload?.[field]
    if (value === undefined || value === null) continue
    requireReason(field, value)
  }
  return payload
}

/**
 * A manual declaration must say who declared it and when (P3-001 §2.1).
 *
 * The canonical implementation lives in `relation-store.js` — that is where the
 * declaration is actually persisted, so the validator must sit on the same module as
 * the write path. This is a re-export, not a second copy.
 */
export { normaliseManualDeclaration } from './relation-store.js'

// ---------------------------------------------------------------------------
// attempt_command extension table
// ---------------------------------------------------------------------------

/**
 * The attempt_command extension table (P3-001 §3, owner RS).
 *
 * It holds ONLY: the association to the attempt, the requestId, the channel name, the
 * intent digest, and evidence URIs. It deliberately has NO `status` column for the
 * command itself — the canonical Command.commandStatus is owned by the channel and is
 * only ever PROJECTED here (P3-001 §3 note 4).
 */
const LOOP_SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS attempt_command (
  link_id                  TEXT PRIMARY KEY,
  attempt_id               TEXT NOT NULL,
  mission_id               TEXT NOT NULL,
  task_id                  TEXT NOT NULL,
  request_id               TEXT NOT NULL,
  channel                  TEXT NOT NULL,
  intent_hash              TEXT NOT NULL,
  command_ref              TEXT,
  intent_evidence_ref      TEXT,
  receipt_evidence_ref     TEXT,
  command_unknown_reason   TEXT,
  revision                 INTEGER NOT NULL,
  created_at               TEXT NOT NULL,
  updated_at               TEXT NOT NULL,
  source                   TEXT NOT NULL,
  data_version             TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS attempt_command_attempt_ix ON attempt_command (attempt_id);
CREATE INDEX IF NOT EXISTS attempt_command_request_ix ON attempt_command (request_id);
CREATE UNIQUE INDEX IF NOT EXISTS attempt_command_request_ux ON attempt_command (request_id);
`

/**
 * The canonical Command projection is NOT stored as an authoritative copy. It is derived
 * from the channel owner's own record at read time. This table only records the
 * *observation* of that projection plus the evidence URI.
 */
const COMMAND_PROJECTION_SQL = `
CREATE TABLE IF NOT EXISTS command_observation (
  observation_id   TEXT PRIMARY KEY,
  request_id       TEXT NOT NULL,
  channel          TEXT NOT NULL,
  command_status   TEXT NOT NULL,
  receipt_ref      TEXT,
  outcome_ref      TEXT,
  observed_at      TEXT NOT NULL,
  source           TEXT NOT NULL,
  data_version     TEXT NOT NULL
);
CREATE INDEX IF NOT EXISTS command_observation_request_ix ON command_observation (request_id);
CREATE UNIQUE INDEX IF NOT EXISTS command_observation_request_ux ON command_observation (request_id);
`

// ---------------------------------------------------------------------------
// The loop store
// ---------------------------------------------------------------------------

/**
 * Create the loop store.
 *
 * @param {{
 *   root: string,
 *   dbPath?: string,
 *   resolver: object,
 *   now?: () => string,
 *   channel?: { status(requestId: string): {status: string, receiptRef?: string, outcomeRef?: string} },
 * }} options
 */
export function createLoopStore(options = {}) {
  const root = resolve(need(options.root, 'ROOT_REQUIRED', '必须给出工作区 root'))
  const dbPath = resolve(root, options.dbPath ?? DEFAULT_LOOP_DB_RELATIVE)
  const now = options.now ?? (() => new Date().toISOString())
  const channel = options.channel ?? null

  // The relation store owns the four business tables. It is the ONLY write path for
  // Assignment / Attempt / Submission / Review (P3-001 §3 owner RS).
  const relations = createRelationStore({
    root,
    resolver: need(options.resolver, 'MAPPING_REQUIRED', '必须给出 P2-002 映射解析器（createMappingResolver）'),
    dbPath: options.relationDbPath,
    now,
  })

  mkdirSync(dirname(dbPath), { recursive: true })
  let db = null
  let closed = false

  function connect() {
    if (closed) throw storeFault('STORE_CLOSED', 503, '闭环库已关闭')
    if (!db) {
      db = new DatabaseSync(dbPath)
      db.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;')
      // WAL must be *switched on* first, then verified by reading it back (the phase-2
      // lesson: never trust the declaration, measure the effective mode).
      const mode = db.prepare('PRAGMA journal_mode=WAL').get()
      if (String(mode?.journal_mode ?? '').toLowerCase() !== 'wal') {
        throw storeFault('WAL_UNAVAILABLE', 503, `无法启用 WAL：journal_mode=${JSON.stringify(mode?.journal_mode)}`)
      }
      const version = db.prepare('PRAGMA user_version').get().user_version
      if (version !== 0 && version !== LOOP_SCHEMA_VERSION) {
        throw storeFault('SCHEMA_UNSUPPORTED', 503, `闭环库 user_version=${version}，本模块只支持 ${LOOP_SCHEMA_VERSION}`)
      }
      db.exec('BEGIN IMMEDIATE')
      try {
        db.exec(LOOP_SCHEMA_SQL)
        db.exec(COMMAND_PROJECTION_SQL)
        db.exec(`PRAGMA user_version=${LOOP_SCHEMA_VERSION}`)
        db.exec('COMMIT')
      } catch (err) {
        try {
          db.exec('ROLLBACK')
        } catch {
          /* ignore */
        }
        throw err
      }
    }
    return db
  }

  function transaction(fn) {
    const handle = connect()
    handle.exec('BEGIN IMMEDIATE')
    try {
      const out = fn(handle)
      handle.exec('COMMIT')
      return out
    } catch (err) {
      try {
        handle.exec('ROLLBACK')
      } catch {
        /* ignore */
      }
      throw err
    }
  }

  // -- helpers ---------------------------------------------------------------

  function linkRowToRecord(row) {
    return {
      kind: 'attempt_command',
      id: row.link_id,
      linkId: row.link_id,
      attemptId: row.attempt_id,
      missionId: row.mission_id,
      taskId: row.task_id,
      requestId: row.request_id,
      channel: row.channel,
      intentHash: row.intent_hash,
      commandRef: row.command_ref ?? null,
      intentEvidenceRef: row.intent_evidence_ref ?? null,
      receiptEvidenceRef: row.receipt_evidence_ref ?? null,
      commandUnknownReason: row.command_unknown_reason ?? null,
      revision: row.revision,
      createdAt: row.created_at,
      updatedAt: row.updated_at,
      source: row.source,
      dataVersion: row.data_version,
    }
  }

  function observationRowToRecord(row) {
    return {
      kind: 'command_observation',
      id: row.observation_id,
      observationId: row.observation_id,
      requestId: row.request_id,
      channel: row.channel,
      commandStatus: row.command_status,
      receiptRef: row.receipt_ref ?? null,
      outcomeRef: row.outcome_ref ?? null,
      observedAt: row.observed_at,
      source: row.source,
      dataVersion: row.data_version,
    }
  }

  /** The composite task key. A bare taskId is never used. */
  function scopeOf(missionId, taskId) {
    return { missionId, taskId, key: taskKey(missionId, taskId) }
  }

  function requireAttempt(attemptId) {
    const attempt = relations.get('attempt', attemptId)
    return attempt
  }

  // -- plan reference --------------------------------------------------------

  /**
   * Register a plan version reference (P3-001 §5 D-1). The relation store owns the table;
   * this is a thin pass-through so the loop service has one entry point.
   */
  function registerPlanReference(input) {
    return relations.registerPlanReference(input)
  }

  // -- assignment ------------------------------------------------------------

  /**
   * Step 1 — 指派. Creates the Assignment row. Changing the executor produces a NEW
   * assignment row; the old one is never rewritten (P3-001 §1.2).
   */
  function createAssignment(input) {
    return relations.create('assignment', input)
  }

  // -- attempt ---------------------------------------------------------------

  /**
   * Step 2 — 建尝试. Creates the Attempt row.
   *
   * The plan reference gate lives in the relation store's own `validateParents`, so a
   * direct `relations.create('attempt', ...)` call cannot bypass it either (D-1).
   * An unregistered / cross-mission / unconfirmed planVersionId yields 409 and leaves
   * zero Attempt rows and zero deliveries.
   */
  function createAttempt(input) {
    return relations.create('attempt', input)
  }

  // -- delivery intent -------------------------------------------------------

  /**
   * Step 3a — 投递意图先持久化.
   *
   * The intent row is written BEFORE the channel is called. requestId is mandatory and
   * unique: a repeated requestId with the same intent returns the existing link (no new
   * row, no second delivery); a repeated requestId with a DIFFERENT intent is a 409 with
   * zero new rows and zero deliveries.
   *
   * @param {{
   *   missionId: string, taskId: string, attemptId: string, requestId: string,
   *   channel: string, intent: object, intentEvidenceRef?: string,
   * }} input
   */
  function persistDeliveryIntent(input) {
    const src = input && typeof input === 'object' ? input : {}
    const missionId = need(src.missionId, 'MISSION_REQUIRED', '投递意图必须带 missionId')
    const taskId = need(src.taskId, 'TASK_ID_REQUIRED', '投递意图必须带 taskId')
    const attemptId = need(src.attemptId, 'ATTEMPT_ID_REQUIRED', '投递意图必须带 attemptId')
    const requestId = need(src.requestId, 'REQUEST_ID_REQUIRED', '投递意图必须带 requestId（契约 §3.8：requestId 必填）')
    const channelName = need(src.channel, 'CHANNEL_REQUIRED', '投递意图必须带 channel')
    const intent = src.intent
    if (!intent || typeof intent !== 'object' || Array.isArray(intent)) {
      throw storeFault('INTENT_INVALID', 400, 'intent 必须是对象（冻结的投递意图）')
    }
    const intentHash = sha256Hex(canonicalize(intent))

    const attempt = requireAttempt(attemptId)
    if (attempt.missionId !== missionId || attempt.payload.taskId !== taskId) {
      throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, '投递意图的 (missionId, taskId) 与所指 attempt 不一致', {
        field: 'attemptId',
        expected: { missionId: attempt.missionId, taskId: attempt.payload.taskId },
      })
    }

    return transaction((tx) => {
      const existing = tx.prepare('SELECT * FROM attempt_command WHERE request_id=?').get(requestId)
      if (existing) {
        if (existing.intent_hash !== intentHash || existing.attempt_id !== attemptId || existing.channel !== channelName) {
          throw storeFault('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于不同的投递意图；拒绝覆盖并保持 0 条新记录、0 次投递', {
            requestId,
            firstLinkId: existing.link_id,
          })
        }
        return { created: false, idempotent: true, link: linkRowToRecord(existing) }
      }
      const stamp = now()
      const linkId = `cmd-${sha256Hex(`${channelName}\u0000${requestId}`).slice(0, 32)}`
      tx.prepare(
        `INSERT INTO attempt_command (link_id, attempt_id, mission_id, task_id, request_id, channel, intent_hash,
           command_ref, intent_evidence_ref, receipt_evidence_ref, command_unknown_reason, revision,
           created_at, updated_at, source, data_version)
         VALUES (?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`,
      ).run(
        linkId,
        attemptId,
        missionId,
        taskId,
        requestId,
        channelName,
        intentHash,
        src.commandRef === undefined || src.commandRef === null ? null : String(src.commandRef),
        src.intentEvidenceRef === undefined || src.intentEvidenceRef === null ? null : String(src.intentEvidenceRef),
        null,
        null,
        1,
        stamp,
        stamp,
        String(src.source ?? 'loop-store'),
        DATA_VERSION,
      )
      const row = tx.prepare('SELECT * FROM attempt_command WHERE link_id=?').get(linkId)
      if (!row) throw storeFault('STORE_WRITE_LOST', 503, '写入后读不到 attempt_command 意图行；拒绝静默丢失数据')
      return { created: true, idempotent: false, link: linkRowToRecord(row) }
    })
  }

  /**
   * Step 3b — 调用通道并记录回执。
   *
   * The channel adapter is injected. This method:
   *   1. requires a persisted intent for this requestId (the intent MUST already exist),
   *   2. flips the Attempt to `delivering` with a CAS,
   *   3. calls the channel exactly once,
   *   4. records the channel owner's Command projection as an observation (NOT as an
   *      authoritative second copy),
   *   5. flips the Attempt to `accepted` / `failed` / `unknown` based on the receipt.
   *
   * Never auto-resends. If the receipt cannot be persisted the attempt is marked with
   * `COMMAND_RECEIPT_NOT_PERSISTED` — a missing receipt is NOT "never sent".
   */
  function deliver(input) {
    const src = input && typeof input === 'object' ? input : {}
    const requestId = need(src.requestId, 'REQUEST_ID_REQUIRED', '投递必须带 requestId')
    const adapter = src.adapter ?? channel
    if (!adapter || typeof adapter.prompt !== 'function') {
      throw storeFault('CHANNEL_ADAPTER_REQUIRED', 400, '必须注入受支持通道适配器（adapter.prompt）')
    }

    const link = transaction((tx) => {
      const row = tx.prepare('SELECT * FROM attempt_command WHERE request_id=?').get(requestId)
      if (!row) throw storeFault('INTENT_NOT_PERSISTED', 409, `requestId ${requestId} 没有已持久化的投递意图；不得先调用宿主再补写意图`, { requestId })
      return row
    })

    // The intent must already be on disk before the host is called.
    const attemptId = link.attempt_id
    const attempt = requireAttempt(attemptId)

    // A second delivery of the same requestId must not call the host again.
    const alreadyObserved = connect().prepare('SELECT * FROM command_observation WHERE request_id=?').get(requestId)
    if (alreadyObserved) {
      return {
        delivered: false,
        idempotent: true,
        link: linkRowToRecord(link),
        observation: observationRowToRecord(alreadyObserved),
        attempt: requireAttempt(attemptId),
      }
    }

    // CAS the attempt to `delivering`.
    const delivering = relations.update('attempt', attemptId, {
      expectedRevision: attempt.revision,
      patch: { executionStatus: 'delivering' },
    })

    let receipt = null
    let failure = null
    try {
      receipt = adapter.prompt(src)
    } catch (err) {
      failure = err
    }
    if (receipt && typeof receipt.then === 'function') {
      // The delivery path is synchronous by design (a real adapter would be awaited by
      // the caller); a promise is refused rather than silently treated as a missing receipt.
      throw storeFault('CHANNEL_ADAPTER_ASYNC_UNSUPPORTED', 500, '本批通道替身必须同步返回；异步适配器需先在调用方 await')
    }

    // The channel owner's own projection. This service only READS it.
    let commandStatus = null
    let receiptRef = null
    let outcomeRef = null
    if (receipt && typeof receipt === 'object') {
      commandStatus = receipt.status ?? receipt.commandStatus ?? null
      receiptRef = receipt.receiptRef ?? receipt.receipt ?? null
      outcomeRef = receipt.outcomeRef ?? receipt.outcome ?? null
    }

    // Map the channel's raw values onto the canonical projection (P3-001 §2).
    const projection = projectCommandStatus({ commandStatus, receipt, failure })

    let persisted = true
    let persistError = null
    try {
      transaction((tx) => {
        const stamp = now()
        tx.prepare(
          `INSERT INTO command_observation (observation_id, request_id, channel, command_status, receipt_ref, outcome_ref, observed_at, source, data_version)
           VALUES (?,?,?,?,?,?,?,?,?)`,
        ).run(
          `obs-${sha256Hex(`${link.channel}\u0000${requestId}`).slice(0, 32)}`,
          requestId,
          link.channel,
          projection.status,
          receiptRef === null || receiptRef === undefined ? null : String(receiptRef),
          outcomeRef === null || outcomeRef === undefined ? null : String(outcomeRef),
          stamp,
          String(src.source ?? 'loop-store'),
          DATA_VERSION,
        )
        tx.prepare(
          `UPDATE attempt_command SET revision = revision + 1, updated_at = ?, command_ref = COALESCE(?, command_ref),
             receipt_evidence_ref = COALESCE(?, receipt_evidence_ref), command_unknown_reason = ? WHERE link_id = ?`,
        ).run(stamp, projection.commandRef ?? null, projection.receiptEvidenceRef ?? null, projection.unknownReason ?? null, link.link_id)
      })
    } catch (err) {
      persisted = false
      persistError = err
    }

    if (!persisted) {
      // The receipt could not be persisted. The delivery DID happen (the host was called),
      // so this is NOT "never sent" and it must NOT be auto-resent.
      const reason = 'COMMAND_RECEIPT_NOT_PERSISTED'
      const current = requireAttempt(attemptId)
      relations.update('attempt', attemptId, {
        expectedRevision: current.revision,
        patch: { executionStatus: 'unknown', executionUnknownReason: reason },
      })
      throw storeFault('COMMAND_RECEIPT_NOT_PERSISTED', 503, `通道已调用但回执落盘失败（${persistError?.message ?? '未知错误'}）；标记为 ${reason}，不得当作未发送、不得自动重发`, {
        requestId,
        attemptId,
        commandUnknownReason: reason,
        cause: persistError?.message ?? null,
      })
    }

    // Fold the projection into the Attempt.
    const current = requireAttempt(attemptId)
    const patch = { executionStatus: projection.attemptStatus }
    if (projection.executionUnknownReason) patch.executionUnknownReason = projection.executionUnknownReason
    const after = relations.update('attempt', attemptId, {
      expectedRevision: current.revision,
      patch,
    })

    return {
      delivered: true,
      idempotent: false,
      link: linkRowToRecord(link),
      observation: {
        requestId,
        channel: link.channel,
        commandStatus: projection.status,
        receiptRef: receiptRef ?? null,
        outcomeRef: outcomeRef ?? null,
      },
      attempt: after.record,
      commandUnknownReason: projection.unknownReason ?? null,
    }
  }

  /**
   * Map a raw channel result onto the canonical Command projection (P3-001 §2).
   *
   * - `accepted:true` only proves RECEIPT. It is never a verdict on the work.
   - A thrown error is NOT proof that nothing happened -> `unknown`, not `failed`.
   - Only an explicit input-validation / control-capability refusal (with a confirmed
     "not called" count) is `failed`.
   */
  function projectCommandStatus({ commandStatus, receipt, failure }) {
    if (failure) {
      // A transport error does not prove the host never executed the command.
      return {
        status: 'unknown',
        attemptStatus: 'unknown',
        unknownReason: 'DELIVERY_OUTCOME_UNCERTAIN',
        executionUnknownReason: 'DELIVERY_OUTCOME_UNCERTAIN',
      }
    }
    const raw = typeof commandStatus === 'string' ? commandStatus : null
    if (raw === 'accepted') {
      return { status: 'accepted', attemptStatus: 'accepted', unknownReason: null, executionUnknownReason: null }
    }
    if (raw === 'failed' || raw === 'rejected' || raw === 'invalid') {
      return { status: 'failed', attemptStatus: 'failed', unknownReason: null, executionUnknownReason: null }
    }
    if (raw === 'unknown' || raw === 'reserved') {
      return {
        status: 'unknown',
        attemptStatus: 'unknown',
        unknownReason: 'HOST_RECEIPT_MISSING',
        executionUnknownReason: 'HOST_RECEIPT_MISSING',
      }
    }
    // No usable status at all -> the receipt is missing.
    return {
      status: 'unknown',
      attemptStatus: 'unknown',
      unknownReason: 'HOST_RECEIPT_MISSING',
      executionUnknownReason: 'HOST_RECEIPT_MISSING',
    }
  }

  /**
   * Step 4 — 关联产物与提交.
   *
   * The submission points at an exact attempt and carries artifact references plus
   * verification evidence. When the artifact cannot be read or the verification was not
   * provided, the paired reason code is recorded instead of a fake success.
   */
  function createSubmission(input) {
    const src = input && typeof input === 'object' ? input : {}
    const artifactRefs = Array.isArray(src.artifactRefs) ? [...src.artifactRefs] : []
    const verificationEvidence = Array.isArray(src.verificationEvidence) ? [...src.verificationEvidence] : []
    const payload = {
      ...src,
      artifactRefs,
      verificationEvidence,
    }
    // T3-04: a submission without readable artifacts / without verification must carry the
    // paired reason code rather than pretending the evidence exists.
    if (artifactRefs.length === 0 && !payload.artifactUnknownReason) {
      payload.artifactUnknownReason = 'ARTIFACT_UNREADABLE'
    }
    if (verificationEvidence.length === 0 && !payload.verificationUnknownReason) {
      payload.verificationUnknownReason = 'VERIFICATION_NOT_PROVIDED'
    }
    assertUnknownPaired(payload)
    const submission = relations.create('submission', payload)
    return submission
  }

  /**
   * Step 5 — 审核. The Review MUST point at an exact submissionId.
   *
   * There is deliberately no "review the latest submission" form: the submissionId is
   * required and must exist. Reviewing an OLD submission never changes the status,
   * revision or content of a NEWER submission (T3-05).
   */
  function createReview(input) {
    const src = input && typeof input === 'object' ? input : {}
    need(src.submissionId, 'SUBMISSION_ID_REQUIRED', 'review 必须指向精确 submissionId（不存在「审核最新一条」的隐式指针）')
    const verdict = need(src.verdict, 'VERDICT_REQUIRED', 'review 必须给出 verdict')
    if (!REVIEW_VERDICT.includes(verdict)) {
      throw storeFault('VERDICT_INVALID', 400, `verdict 必须是 ${REVIEW_VERDICT.join('/')}，收到 ${verdict}`)
    }
    const target = relations.get('submission', src.submissionId)
    if (target.missionId !== src.missionId) {
      throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'review 的 missionId 与目标提交不一致', {
        field: 'submissionId',
        expected: { missionId: target.missionId },
        actual: { missionId: src.missionId },
      })
    }
    // T3-04: approved requires complete evidence and an independent identity. The
    // submission must not carry an "unreadable artifact" / "no verification" reason.
    if (verdict === 'approved') {
      const p = target.payload
      if (Array.isArray(p.artifactRefs) && p.artifactRefs.length === 0) {
        throw storeFault('EVIDENCE_INCOMPLETE', 409, '缺证据不批准：目标提交没有可读产物，拒绝签发 approved', {
          field: 'artifactRefs',
          artifactUnknownReason: 'ARTIFACT_UNREADABLE',
        })
      }
      if (Array.isArray(p.verificationEvidence) && p.verificationEvidence.length === 0) {
        throw storeFault('EVIDENCE_INCOMPLETE', 409, '缺证据不批准：目标提交没有验证证据，拒绝签发 approved', {
          field: 'verificationUnknownReason',
          verificationUnknownReason: 'VERIFICATION_NOT_PROVIDED',
        })
      }
    }
    // The Review drives the Submission status — but ONLY for the exact submission it
    // points at (T3-05: an old submission's review must not touch a newer one).
    //   approved -> accepted ; rejected -> returned ; pending -> unchanged.
    // The transition is guarded by the relation store's own TRANSITIONS table, so a
    // review of an already-accepted / superseded submission is refused (409) rather
    // than silently rewriting history.
    const nextSubmissionStatus = verdict === 'approved' ? 'accepted'
      : verdict === 'rejected' ? 'returned'
        : null
    const review = relations.create('review', src)
    if (nextSubmissionStatus !== null) {
      relations.update('submission', src.submissionId, {
        expectedRevision: target.revision,
        patch: { status: nextSubmissionStatus },
      })
    }
    return {
      ...review,
      submissionStatus: nextSubmissionStatus === null ? target.status : nextSubmissionStatus,
    }
  }

  /**
   * Step 6 — 退回后的返工.
   *
   * Two distinct shapes, both required by the contract:
   *   - 只修交付 -> a NEW Submission with supersedesId = the old id; the old row is kept
   *     and moved to `superseded`.
   *   - 需再执行 -> a NEW Attempt with previousAttemptId = the old id (the old attempt is
   *     NOT rewritten), then a new Submission on top of it.
   *
   * The old rows are never modified in place, and the cross-task guard lives in the
   * relation store's own write path.
   */
  function rework(input) {
    const src = input && typeof input === 'object' ? input : {}
    const missionId = need(src.missionId, 'MISSION_REQUIRED', '返工必须带 missionId')
    const taskId = need(src.taskId, 'TASK_ID_REQUIRED', '返工必须带 taskId')
    const previousSubmissionId = need(src.previousSubmissionId, 'SUBMISSION_ID_REQUIRED', '返工必须指向被退回的 submissionId')
    const previous = relations.get('submission', previousSubmissionId)
    if (previous.missionId !== missionId) {
      throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, '返工的 missionId 与被退回提交不一致', { field: 'previousSubmissionId' })
    }

    // --- t5 repair · the taskId dimension must be checked too --------------------
    //
    // t3 compared only `missionId` and never `taskId`, so a caller could pass a taskId
    // belonging to a different task and the rework was accepted (Captain independently
    // reproduced this; see projects/workbench-v11/artifacts/P3-005-captain-confirmed-defects.md).
    //
    // The `submission` table has NO task_id column: a submission's task identity is
    // derived through its attempt. So the previous submission's taskId is resolved by
    // reading its attempt, and BOTH dimensions of the composite key are compared.
    //
    // This check MUST run before the `rerun: true` branch creates a new attempt —
    // otherwise the wrong taskId is written into the new attempt and the dirty record
    // is already persisted by the time the error would be raised.
    const previousAttemptId = need(previous.payload.attemptId, 'ATTEMPT_ID_REQUIRED', '被退回的提交必须挂在某个 attempt 上')
    const previousAttempt = relations.get('attempt', previousAttemptId)
    const previousTaskId = previousAttempt.payload.taskId
    if (previousTaskId !== taskId) {
      throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, '返工的 taskId 与被退回提交所属任务不一致', {
        field: 'taskId',
        expected: { missionId: previousAttempt.missionId, taskId: previousTaskId },
        actual: { missionId, taskId },
      })
    }

    let attemptId = previousAttemptId
    let newAttempt = null
    if (src.rerun === true) {
      const oldAttempt = previousAttempt
      newAttempt = relations.create('attempt', {
        ...src.attempt,
        missionId,
        taskId,
        assignmentId: src.attempt?.assignmentId ?? oldAttempt.payload.assignmentId,
        planVersionId: src.attempt?.planVersionId ?? oldAttempt.payload.planVersionId,
        previousAttemptId: oldAttempt.id,
      }).record
      attemptId = newAttempt.id
    }

    const submission = relations.create('submission', {
      ...src.submission,
      missionId,
      attemptId,
      supersedesId: previousSubmissionId,
    }).record

    // The old submission keeps its row and moves to `superseded`.
    const old = relations.get('submission', previousSubmissionId)
    if (old.status === 'submitted' || old.status === 'returned') {
      relations.update('submission', previousSubmissionId, {
        expectedRevision: old.revision,
        patch: { submissionStatus: 'superseded' },
      })
    }

    return {
      attempt: newAttempt,
      submission,
      previousSubmissionId,
      supersededSubmissionId: previousSubmissionId,
    }
  }

  // -- observation / projection ---------------------------------------------

  /**
   * Read the canonical Command projection for a requestId. The channel owns it; this is a
   * read-only projection over the observed record.
   */
  function commandProjection(requestId) {
    const row = connect().prepare('SELECT * FROM command_observation WHERE request_id=?').get(requestId)
    if (!row) return null
    return observationRowToRecord(row)
  }

  /** All delivery links for an attempt. */
  function commandLinks(attemptId) {
    return connect().prepare('SELECT * FROM attempt_command WHERE attempt_id=? ORDER BY created_at ASC, link_id ASC').all(attemptId).map(linkRowToRecord)
  }

  /**
   * The four-state snapshot for one attempt (T3-07). All four are separately readable:
   * the tracker Task status, the Attempt execution status, the Submission status and the
   * Review verdict. None of them is a substitute for another.
   */
  function fourStateSnapshot({ missionId, taskId, attemptId, submissionId }) {
    const attempt = attemptId ? relations.get('attempt', attemptId) : null
    const submission = submissionId ? relations.get('submission', submissionId) : null
    const reviews = submission
      ? relations.list('review', { missionId, submissionId: submission.id })
      : []
    return {
      taskStatus: null, // tracker-owned; this service never writes or mirrors it
      taskStatusNote: 'Task.status 属 tracker 权威，本服务不写不推断',
      attemptExecutionStatus: attempt ? attempt.payload.executionStatus : null,
      submissionStatus: submission ? submission.payload.submissionStatus : null,
      reviewVerdict: reviews.length ? reviews[reviews.length - 1].payload.verdict : null,
      reviewCount: reviews.length,
    }
  }

  /** Row counts per table — evidence helper. */
  function counts() {
    const handle = connect()
    return {
      attemptCommand: handle.prepare('SELECT COUNT(*) AS n FROM attempt_command').get().n,
      commandObservation: handle.prepare('SELECT COUNT(*) AS n FROM command_observation').get().n,
      ...relations.counts(),
    }
  }

  const store = {
    root,
    dbPath,
    relationDbPath: relations.dbPath,
    schemaVersion: LOOP_SCHEMA_VERSION,
    dataVersion: DATA_VERSION,
    relations,
    resolver: relations.resolver,

    registerPlanReference,
    createAssignment,
    createAttempt,
    persistDeliveryIntent,
    deliver,
    createSubmission,
    createReview,
    rework,
    commandProjection,
    commandLinks,
    fourStateSnapshot,
    counts,

    /** The relation store's own API, so a caller can reach the real write path. */
    create: (kind, input) => relations.create(kind, input),
    get: (kind, id) => relations.get(kind, id),
    list: (kind, filter) => relations.list(kind, filter),
    update: (kind, id, input) => relations.update(kind, id, input),
    linkTask: (missionId, taskId) => relations.linkTask(missionId, taskId),
    tasksFor: (missionId) => relations.tasksFor(missionId),

    inspect() {
      return {
        path: dbPath,
        exists: existsSync(dbPath),
        bytes: existsSync(dbPath) ? statSync(dbPath).size : 0,
        closed,
        relationDbPath: relations.dbPath,
      }
    },

    close() {
      if (db) {
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
        } catch {
          /* best effort */
        }
        try {
          db.close()
        } catch {
          /* ignore */
        }
        db = null
      }
      relations.close()
      closed = true
    },
  }

  return store
}

// ---------------------------------------------------------------------------
// Shared helpers exported for tests / the report
// ---------------------------------------------------------------------------

/** Hash a submission's content so a review can be bound to an exact fingerprint. */
export function submissionFingerprint(submission) {
  const p = submission.payload ?? submission
  return sha256Hex(canonicalize({
    attemptId: p.attemptId,
    artifactRefs: p.artifactRefs ?? [],
    verificationEvidence: p.verificationEvidence ?? [],
    summary: p.summary ?? '',
  }))
}

/** Hash a delivery intent (the frozen prompt/intent digest). */
export function intentHash(intent) {
  return sha256Hex(canonicalize(intent))
}

export const __internal = Object.freeze({
  ATTEMPT_TRANSITIONS,
  SUBMISSION_TRANSITIONS,
  COMMAND_TRANSITIONS,
  UNKNOWN_REASONS,
  ALL_UNKNOWN_REASONS,
  projectCommandStatus: null,
})
