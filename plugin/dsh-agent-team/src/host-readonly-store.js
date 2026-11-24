// P4-02 host wiring — READ-ONLY accessor for the phase-3 stores.
//
// WHY THIS MODULE EXISTS
// ----------------------
// The phase-3 stores (`relation-store.js`, `loop-store.js`) are WRITE stores.
// `createRelationStore()` does three things that are unacceptable for a
// read-only host route:
//
//   1. `mkdirSync(dirname(dbPath), { recursive: true })`  — creates the directory
//   2. `new DatabaseSync(dbPath)`                          — CREATES the file if absent
//   3. `tx.exec(SCHEMA_SQL)`                              — `CREATE TABLE IF NOT EXISTS`
//
// So merely opening the store against the workspace root materialises
// `projects/workbench-v10/data/relations.sqlite3` (+ `-wal`, `-shm`) INSIDE the
// user's version-controlled repository. A route whose whole promise is
// "read-only" must not do that.
//
// WHAT THIS MODULE DOES
// ---------------------
// It opens the existing databases through a SQLite read-only URI:
//
//     file:<abs path>?mode=ro&immutable=1
//
// * `mode=ro`    — the handle refuses writes ("attempt to write a readonly
//                  database"). On a WAL database a plain `mode=ro` handle would
//                  still create the `-shm`/`-wal` shadow files.
// * `immutable=1` — tells SQLite the file cannot change, so no WAL shadow files
//                  are created and no recovery/checkpoint is attempted.
//
// The file is NEVER created: a missing database raises `RELATION_DB_NOT_FOUND`
// (or `LOOP_DB_NOT_FOUND`), which the route surfaces as a real HTTP status.
// A missing database is NOT silently reported as "an empty store" — that would
// hide the fact that there is nothing to read.
//
// The row shapes returned here are byte-identical to the ones the write store
// returns (`rowToRecord` / `planReferenceToRecord` / `linkRowToRecord` /
// `observationRowToRecord`), so the route's read semantics do not change with
// this module — only the way the database is opened.
//
// This module performs NO model call and NO write of any kind.

import { DatabaseSync } from 'node:sqlite'
import { existsSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

import { ALLOWED_DIR_RELATIVE, DEFAULT_DB_RELATIVE, storeFault } from './relation-store.js'

/** The loop store's own database file name, relative to the allowed data dir. */
export const DEFAULT_LOOP_DB_RELATIVE = join(ALLOWED_DIR_RELATIVE, 'loop.sqlite3')

/** The four relation object kinds, in the order the write store declares them. */
export const KINDS = Object.freeze(['assignment', 'attempt', 'submission', 'review'])

const KIND_META = Object.freeze({
  assignment: Object.freeze({ table: 'assignment', idColumn: 'assignment_id', idKey: 'assignmentId' }),
  attempt: Object.freeze({ table: 'attempt', idColumn: 'attempt_id', idKey: 'attemptId' }),
  submission: Object.freeze({ table: 'submission', idColumn: 'submission_id', idKey: 'submissionId' }),
  review: Object.freeze({ table: 'review', idColumn: 'review_id', idKey: 'reviewId' }),
})

// ---------------------------------------------------------------------------
// Row mappers — kept byte-identical to the write store's mappers so the route
// returns the same shape whichever backend opened the database.
// ---------------------------------------------------------------------------

function parsePayload(value) {
  return typeof value === 'string' ? JSON.parse(value) : structuredClone(value)
}

function rowToRecord(kind, row) {
  const meta = KIND_META[kind]
  return {
    kind,
    id: row[meta.idColumn],
    revision: row.revision,
    status: row.status,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
    source: row.source,
    dataVersion: row.data_version,
    requestId: row.request_id,
    missionId: row.mission_id,
    ...(kind === 'assignment' ? { taskId: row.task_id, roleId: row.role_id } : {}),
    ...(kind === 'attempt' ? { taskId: row.task_id, assignmentId: row.assignment_id, planVersionId: row.plan_version_id, previousAttemptId: row.previous_attempt_id } : {}),
    ...(kind === 'submission' ? { attemptId: row.attempt_id, supersedesId: row.supersedes_id } : {}),
    ...(kind === 'review' ? { submissionId: row.submission_id } : {}),
    payload: parsePayload(row.payload),
  }
}

function planReferenceToRecord(row) {
  return {
    planVersionId: row.plan_version_id,
    missionId: row.mission_id,
    revision: row.revision,
    contentHash: row.content_hash,
    confirmationStatus: row.confirmation_status,
    confirmationEvidenceRef: row.confirmation_evidence_ref ?? null,
    confirmationUnknownReason: row.confirmation_unknown_reason ?? null,
    supersedesPlanVersionId: row.supersedes_plan_version_id ?? null,
    source: row.source,
    dataVersion: row.data_version,
    createdAt: row.created_at,
  }
}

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

// ---------------------------------------------------------------------------
// Read-only open
// ---------------------------------------------------------------------------

/**
 * Open an existing SQLite database read-only.
 *
 * The file MUST already exist. A missing file is an explicit, reportable
 * condition (`code` carries the caller's error code) — it is never created.
 *
 * @param {string} absPath absolute path of the database file
 * @param {string} missingCode error code to raise when the file does not exist
 * @param {string} label human name used in the error message
 * @returns {DatabaseSync}
 */
function openReadOnly(absPath, missingCode, label) {
  if (!existsSync(absPath)) {
    throw storeFault(missingCode, 404, `${label} 不存在：${absPath}；只读路径不会创建数据库文件`)
  }
  let stat = null
  try {
    stat = statSync(absPath)
  } catch {
    stat = null
  }
  if (!stat || stat.size === 0) {
    throw storeFault(missingCode, 404, `${label} 是空文件：${absPath}；只读路径不会重建数据库`)
  }
  // `mode=ro&immutable=1`:
  //   mode=ro    -> the handle refuses every write
  //   immutable=1 -> SQLite treats the file as unchanging, so it never creates
  //                 the -wal / -shm shadow files and never checkpoints.
  const uri = `file:${absPath.replace(/\\/g, '/')}?mode=ro&immutable=1`
  try {
    const handle = new DatabaseSync(uri)
    // Confirm the handle really is read-only before any query runs. This is the
    // assertion that makes "read-only" a property of the handle, not a promise.
    handle.exec('PRAGMA query_only=ON;')
    return handle
  } catch (err) {
    throw storeFault('STORE_UNREADABLE', 503, `无法以只读方式打开 ${label}：${err.message}`, { path: absPath })
  }
}

// ---------------------------------------------------------------------------
// The read-only store
// ---------------------------------------------------------------------------

/**
 * Create a read-only view over the relation + loop databases.
 *
 * @param {object} options
 * @param {string} options.root      the workspace root (used only to locate the files)
 * @param {string} [options.relationDbPath] absolute path of the relation database
 * @param {string} [options.loopDbPath]     absolute path of the loop database
 * @returns {object} the read-only store
 */
export function createReadOnlyStore(options = {}) {
  const root = resolve(options.root)
  const relationDbPath = resolve(options.relationDbPath ?? join(root, DEFAULT_DB_RELATIVE))
  const loopDbPath = resolve(options.loopDbPath ?? join(root, DEFAULT_LOOP_DB_RELATIVE))

  let relationHandle = null
  let loopHandle = null
  let closed = false

  function connect() {
    if (closed) throw storeFault('STORE_CLOSED', 503, '只读存储已关闭')
    if (!relationHandle) relationHandle = openReadOnly(relationDbPath, 'RELATION_DB_NOT_FOUND', '关联数据库')
    return relationHandle
  }

  function connectLoop() {
    if (closed) throw storeFault('STORE_CLOSED', 503, '只读存储已关闭')
    if (!loopHandle) loopHandle = openReadOnly(loopDbPath, 'LOOP_DB_NOT_FOUND', '循环数据库')
    return loopHandle
  }

  /** Is the relation database present on disk? */
  function relationPresent() {
    return existsSync(relationDbPath) && statSync(relationDbPath).size > 0
  }

  /** Is the loop database present on disk? */
  function loopPresent() {
    return existsSync(loopDbPath) && statSync(loopDbPath).size > 0
  }

  /**
   * The explicit "there is no database yet" marker.
   *
   * This is NOT a silent empty set: the response says the database does not
   * exist and names the path it looked at, so a caller can tell "nothing has
   * been written yet" apart from "there are zero records".
   */
  function absentMarker(which) {
    const path = which === 'loop' ? loopDbPath : relationDbPath
    return {
      databasePresent: false,
      database: { kind: which, path, exists: false, bytes: 0 },
      note: which === 'loop'
        ? '循环数据库尚不存在；只读路径不会创建它，也就不会在版本库内落地任何文件。'
        : '关联数据库尚不存在；只读路径不会创建它，也就不会在版本库内落地任何文件。',
    }
  }

  const store = {
    root,
    relationDbPath,
    loopDbPath,
    readOnly: true,

    relationPresent,
    loopPresent,
    absentMarker,

    /**
     * List relation records, or the explicit "database absent" marker when no
     * database exists yet. The marker is never a bare empty array — the caller
     * is told the database does not exist and where it looked.
     */
    listOrAbsent(kind, filter = {}) {
      if (!relationPresent()) return absentMarker('relation')
      return store.list(kind, filter)
    },

    /** Row counts, or the explicit absence marker. */
    countsOrAbsent() {
      if (!relationPresent()) return absentMarker('relation')
      return store.counts()
    },

    /** Plan references, or the explicit absence marker. */
    planReferencesOrAbsent(filter = {}) {
      if (!relationPresent()) return absentMarker('relation')
      return store.listPlanReferences(filter)
    },

    /** The four-state snapshot, or the explicit absence marker. */
    fourStateOrAbsent(scope) {
      if (!relationPresent()) return absentMarker('relation')
      return store.fourStateSnapshot(scope)
    },

    /** The command projection, or the explicit absence marker. */
    commandProjectionOrAbsent(requestId) {
      if (!loopPresent()) return absentMarker('loop')
      return store.commandProjection(requestId)
    },

    /** The delivery links, or the explicit absence marker. */
    commandLinksOrAbsent(attemptId) {
      if (!loopPresent()) return absentMarker('loop')
      return store.commandLinks(attemptId)
    },

    /** Loop + relation counts, or the explicit absence marker. */
    loopCountsOrAbsent() {
      if (!relationPresent() && !loopPresent()) return absentMarker('relation')
      if (!loopPresent()) return { ...absentMarker('loop'), relationCounts: store.countsOrAbsent() }
      if (!relationPresent()) return { ...absentMarker('relation'), loopCounts: { attemptCommand: 0, commandObservation: 0 } }
      return store.loopCounts()
    },

    /** Read one relation record by id. */
    get(kind, id) {
      if (!KINDS.includes(kind)) throw storeFault('KIND_UNKNOWN', 400, `未知对象类型 ${kind}`)
      const meta = KIND_META[kind]
      const row = connect().prepare(`SELECT * FROM ${meta.table} WHERE ${meta.idColumn} = ?`).get(id)
      if (!row) throw storeFault('NOT_FOUND', 404, `${kind} ${id} 不存在`, { kind, id })
      return rowToRecord(kind, row)
    },

    /**
     * List relation records. The filter semantics are identical to the write
     * store's `list()` — including `FILTER_REQUIRED` / `MISSION_REQUIRED`.
     */
    list(kind, filter = {}) {
      if (!KINDS.includes(kind)) throw storeFault('KIND_UNKNOWN', 400, `未知对象类型 ${kind}`)
      const meta = KIND_META[kind]
      const where = []
      const params = []
      const map = {
        missionId: 'mission_id',
        taskId: 'task_id',
        status: 'status',
        assignmentId: 'assignment_id',
        attemptId: 'attempt_id',
        submissionId: 'submission_id',
        planVersionId: 'plan_version_id',
        previousAttemptId: 'previous_attempt_id',
      }
      for (const [k, column] of Object.entries(map)) {
        if (filter[k] === undefined || filter[k] === null) continue
        where.push(`${column} = ?`)
        params.push(String(filter[k]))
      }
      if (!filter.all) {
        if (!where.length) throw storeFault('FILTER_REQUIRED', 400, 'list 必须带过滤条件（至少 missionId），或用 all:true 显式全量')
        if (!filter.missionId) throw storeFault('MISSION_REQUIRED', 400, 'list 必须带 missionId（任务身份含 mission 范围）')
      }
      const sql = `SELECT * FROM ${meta.table}${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at ASC, ${meta.idColumn} ASC`
      return connect().prepare(sql).all(...params).map((r) => rowToRecord(kind, r))
    },

    /** Row counts per relation table. */
    counts() {
      const handle = connect()
      const out = {}
      for (const kind of KINDS) out[kind] = handle.prepare(`SELECT COUNT(*) AS n FROM ${KIND_META[kind].table}`).get().n
      out.missionTask = handle.prepare('SELECT COUNT(*) AS n FROM mission_task').get().n
      out.planReference = handle.prepare('SELECT COUNT(*) AS n FROM plan_reference').get().n
      return out
    },

    /** Read one plan reference. */
    getPlanReference(planVersionId, missionId) {
      if (missionId === undefined || missionId === null) {
        throw storeFault('MISSION_REQUIRED', 400, 'getPlanReference 必须带 missionId（planVersionId 在 mission 范围内才有效）')
      }
      const row = connect().prepare('SELECT * FROM plan_reference WHERE mission_id=? AND plan_version_id=?').get(String(missionId), String(planVersionId))
      if (!row) throw storeFault('NOT_FOUND', 404, `plan_reference ${planVersionId} 在 mission ${missionId} 下不存在`, { planVersionId, missionId })
      return planReferenceToRecord(row)
    },

    /** List plan references. */
    listPlanReferences(filter = {}) {
      const where = []
      const params = []
      if (filter.missionId !== undefined && filter.missionId !== null) {
        where.push('mission_id = ?')
        params.push(String(filter.missionId))
      }
      if (filter.confirmationStatus !== undefined && filter.confirmationStatus !== null) {
        where.push('confirmation_status = ?')
        params.push(String(filter.confirmationStatus))
      }
      if (!filter.all) {
        if (!filter.missionId) throw storeFault('FILTER_REQUIRED', 400, 'listPlanReferences 必须带 missionId（或 all:true 显式全量）')
      }
      const sql = `SELECT * FROM plan_reference${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at ASC, plan_version_id ASC`
      return connect().prepare(sql).all(...params).map(planReferenceToRecord)
    },

    /** The canonical Command projection for a requestId (read-only). */
    commandProjection(requestId) {
      const row = connectLoop().prepare('SELECT * FROM command_observation WHERE request_id=?').get(requestId)
      if (!row) return null
      return observationRowToRecord(row)
    },

    /** All delivery links for an attempt. */
    commandLinks(attemptId) {
      return connectLoop().prepare('SELECT * FROM attempt_command WHERE attempt_id=? ORDER BY created_at ASC, link_id ASC').all(attemptId).map(linkRowToRecord)
    },

    /** The four-state snapshot for one attempt. */
    fourStateSnapshot({ missionId, taskId, attemptId, submissionId }) {
      const attempt = attemptId ? store.get('attempt', attemptId) : null
      const submission = submissionId ? store.get('submission', submissionId) : null
      const reviews = submission
        ? store.list('review', { missionId, submissionId: submission.id })
        : []
      return {
        taskStatus: null,
        taskStatusNote: 'Task.status 属 tracker 权威，本服务不写不推断',
        attemptExecutionStatus: attempt ? attempt.payload.executionStatus : null,
        submissionStatus: submission ? submission.payload.submissionStatus : null,
        reviewVerdict: reviews.length ? reviews[reviews.length - 1].payload.verdict : null,
        reviewCount: reviews.length,
      }
    },

    /** Loop + relation row counts. */
    loopCounts() {
      const handle = connectLoop()
      return {
        attemptCommand: handle.prepare('SELECT COUNT(*) AS n FROM attempt_command').get().n,
        commandObservation: handle.prepare('SELECT COUNT(*) AS n FROM command_observation').get().n,
        ...store.counts(),
      }
    },

    /** Inspect the two database files WITHOUT opening them. */
    inspect() {
      const describe = (abs) => ({
        path: abs,
        exists: existsSync(abs),
        bytes: existsSync(abs) ? statSync(abs).size : 0,
        readOnly: true,
      })
      return {
        relation: describe(relationDbPath),
        loop: describe(loopDbPath),
        closed,
      }
    },

    close() {
      for (const handle of [relationHandle, loopHandle]) {
        if (!handle) continue
        try { handle.close() } catch { /* ignore */ }
      }
      relationHandle = null
      loopHandle = null
      closed = true
    },
  }

  return store
}
