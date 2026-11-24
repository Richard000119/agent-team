// Relation store for the workbench phase 2 (P2-003): one independent SQLite extension
// database holding the four new objects Assignment / Attempt / Submission / Review.
//
// Contract anchors
//   V09-05 D-5  : new objects go to a *new* transactional SQLite extension library with
//                 `PRAGMA journal_mode=WAL`, a revision column and a unique requestId
//                 index; p0.sqlite3 / dispatch.sqlite3 are never merged or modified;
//                 the legacy ledgers stay authoritative and are never written here.
//   V09-02 §1.6 : Assignment = assignmentId, taskId, roleId, executorRef, assignmentStatus
//   V09-02 §1.7 : Attempt    = attemptId, taskId, assignmentId, planVersionId, sessionRef,
//                 executionStatus, modelRoute, previousAttemptId
//   V09-02 §1.8 : Submission = submissionId, attemptId, artifactRefs[], verificationEvidence[],
//                 summary, submittedBy
//   V09-02 §1.9 : Review     = reviewId, submissionId, reviewerRef, verdict, findings[]
//   V09-02 §2   : reference direction is one-way (Task->Assignment->Attempt->Submission->Review);
//                 "Task 归属 + 任务身份含 mission 范围" — therefore the task side of every
//                 link is the composite (missionId, taskId), never a bare taskId.
//   V09-04 T2-03/T2-04/T2-14 : same requestId + same payload -> first result; same requestId
//                 + different payload -> 409 and zero new records.
//   V09-04 T2-05 : update must carry expectedRevision; mismatch -> 409 with currentRevision.
//   V09-04 T2-08/T2-09/T3-06 : retry = new Attempt (old row untouched, superseded/replaced),
//                 rework = new Submission, superseded rows keep their row and status.
//   V09-04 T2-13 : a corrupted database is never silently overwritten: reads degrade with an
//                 explicit error, writes first back the corrupt file up to `*.corrupt-<stamp>`,
//                 and a failed backup refuses the write.
//
// Hard boundaries enforced by this module:
//   * The database path must live under <root>/projects/workbench-v10/data/ (never next to
//     p0.sqlite3 / dispatch.sqlite3, never inside a legacy ledger directory).
//   * No legacy ledger file name may be used as a database path.
//   * Nothing here touches the host process, the UI, or any dispatch/delivery path.
//   * The module is deliberately NOT imported by src/index.js (phase 2 does not wire it to
//     the host); it is a library plus tests only.
//
// Identity reuse (constraint 2 from the captain): projectId / missionId are never minted
// here. A caller passes a mapping document loaded from P2-002's mappings.json
// (src/project-identity.js) via `createMappingResolver`; every missionId written must be
// present in that mapping, otherwise MISSION_NOT_IN_MAPPING is raised.

import { createHash, randomUUID } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, lstatSync, mkdirSync, readFileSync, statSync, unlinkSync } from 'node:fs'
import { dirname, join, resolve, sep } from 'node:path'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Schema version stored in `PRAGMA user_version`. */
export const RELATION_SCHEMA_VERSION = 1

/** dataVersion written on every row; bump when a row's meaning (not shape) changes. */
export const DATA_VERSION = 'relation-v1'

/** The four relation tables, in reference order. */
export const KINDS = Object.freeze(['assignment', 'attempt', 'submission', 'review'])

/** Default location: <root>/projects/workbench-v10/data/relations.sqlite3 */
export const DEFAULT_DB_RELATIVE = join('projects', 'workbench-v10', 'data', 'relations.sqlite3')

/** The store may only be created under this directory (relative to root). */
export const ALLOWED_DIR_RELATIVE = join('projects', 'workbench-v10', 'data')

/** Pre-existing SQLite stores that this module must never open or write. */
export const FORBIDDEN_DB_NAMES = Object.freeze(['p0.sqlite3', 'dispatch.sqlite3'])

/** Legacy ledger file names: never a database path, never a written target (T2-01). */
export const LEDGER_FILE_NAMES = Object.freeze(['project.json', 'tasks.json', 'goal.md', 'events.jsonl'])

/** Status vocabularies (V09-02 §1.6~§1.9 + §5.2 status table). */
export const STATUS = Object.freeze({
  assignment: Object.freeze(['assigned', 'revoked', 'superseded']),
  attempt: Object.freeze(['created', 'delivering', 'accepted', 'running', 'ended', 'failed', 'cancelled', 'unknown']),
  submission: Object.freeze(['submitted', 'accepted', 'returned', 'superseded']),
  review: Object.freeze(['pending', 'approved', 'rejected']),
})

/** Attempt statuses that mean "this attempt is over" — a retry then must link `previousAttemptId`. */
export const TERMINAL_ATTEMPT_STATUS = Object.freeze(['ended', 'failed', 'cancelled'])

/**
 * PlanVersion confirmation states (V09-02 §1.4: draft / confirmed / superseded / cancelled).
 * Only `confirmed` may back an Attempt (P3-002 D-1).
 */
export const PLAN_CONFIRMATION_STATUS = Object.freeze(['draft', 'confirmed', 'superseded', 'cancelled'])

const SEVERITY = Object.freeze(['blocker', 'high', 'medium', 'low'])

/** Parent foreign-key columns, per table, used by referential validation. */
const PARENTS = Object.freeze({
  attempt: Object.freeze(['assignmentId', 'planVersionId']),
  submission: Object.freeze(['attemptId']),
  review: Object.freeze(['submissionId']),
})

// ---------------------------------------------------------------------------
// Errors
// ---------------------------------------------------------------------------

/**
 * Build a structured store error. Every error carries `code` (stable, testable) and
 * `status` (an HTTP-like number so the future route layer can map it 1:1).
 */
export function storeFault(code, status, message, extra = {}) {
  return Object.assign(new Error(message), { code, status }, extra)
}

// ---------------------------------------------------------------------------
// Canonical JSON + hashing (mirrors src/p0-contract.js canonicalize so a future
// requestId fingerprint stays byte-compatible with the rest of the plugin)
// ---------------------------------------------------------------------------

function cmp(a, b) {
  return a < b ? -1 : a > b ? 1 : 0
}

export function canonicalize(value) {
  const seen = new Set()
  function encode(v) {
    if (v === null || typeof v === 'boolean' || typeof v === 'string') return JSON.stringify(v)
    if (typeof v === 'number' && Number.isSafeInteger(v)) return Object.is(v, -0) ? '0' : String(v)
    if (typeof v !== 'object' || seen.has(v)) throw new TypeError('canonical-v1 accepts JSON and safe integers only')
    if (!Array.isArray(v) && Object.getPrototypeOf(v) !== Object.prototype && Object.getPrototypeOf(v) !== null) {
      throw new TypeError('plain JSON object required')
    }
    seen.add(v)
    const result = Array.isArray(v)
      ? `[${Array.from(v, encode).join(',')}]`
      : `{${Object.keys(v)
          .sort(cmp)
          .map((k) => `${JSON.stringify(k)}:${encode(v[k])}`)
          .join(',')}}`
    seen.delete(v)
    return result
  }
  return encode(value)
}

export function sha256Hex(value) {
  return createHash('sha256').update(value, 'utf8').digest('hex')
}

// ---------------------------------------------------------------------------
// Identity resolution (P2-002 mapping — no fifth key system)
// ---------------------------------------------------------------------------

/**
 * Wrap a P2-002 mapping document (already loaded by `loadMappingDocument`) into the
 * resolver the store uses to validate missionId and derive task keys.
 *
 * @param {object|null} mapping
 * @param {{ now?: () => string }} [opts]
 */
export function createMappingResolver(mapping, { now = () => new Date().toISOString() } = {}) {
  if (!mapping || !Array.isArray(mapping.missions)) {
    throw storeFault('MAPPING_REQUIRED', 409, '缺少 P2-002 映射文档：missionId 必须来自 project-identity 映射，不得在此处新生成')
  }
  const byMission = new Map()
  for (const m of mapping.missions) {
    if (typeof m?.missionId !== 'string' || !m.missionId) continue
    byMission.set(m.missionId, { missionId: m.missionId, projectId: m.projectId, legacySlug: m.legacySlug })
  }
  return {
    source: 'plugin/dsh-agent-team/src/project-identity.js (P2-002 mappings.json)',
    mappingId: mapping.mappingId ?? null,
    schemaVersion: mapping.schemaVersion ?? null,
    mappedAt: now(),
    /** @returns {{missionId:string, projectId:string, legacySlug:string}} */
    requireMission(missionId) {
      const found = byMission.get(missionId)
      if (!found) {
        throw storeFault('MISSION_NOT_IN_MAPPING', 409, `missionId ${missionId} 不在 P2-002 映射表中；拒绝凭空写入未登记身份`, {
          missionId,
        })
      }
      return found
    },
    hasMission(missionId) {
      return byMission.has(missionId)
    },
    missions() {
      return [...byMission.values()]
    },
  }
}

/**
 * Task-side logical key. V09-02 §2: "Task 归属 + 任务身份含 mission 范围".
 * A bare taskId is **not** unique across missions (12 missions share one projectId today
 * and their legacy task ids like T-001 / QA-001 collide), so the key is the pair.
 */
export function taskKey(missionId, taskId) {
  if (typeof missionId !== 'string' || !missionId) {
    throw storeFault('MISSION_REQUIRED', 400, '缺少 missionId：taskId 在多个 mission 间会重名，任务键必须含 mission 范围')
  }
  if (typeof taskId !== 'string' || !taskId) throw storeFault('TASK_ID_REQUIRED', 400, '缺少 taskId')
  return `${missionId}::${taskId}`
}

// ---------------------------------------------------------------------------
// Path guards
// ---------------------------------------------------------------------------

function guardDbPath(root, dbPath) {
  const rootAbs = resolve(root)
  const abs = resolve(rootAbs, dbPath)
  const base = abs.split(/[\\/]/).pop()
  if (FORBIDDEN_DB_NAMES.includes(base)) {
    throw storeFault('PATH_FORBIDDEN', 403, `拒绝使用既有库 ${base}：新对象必须落在独立扩展库，绝不合并 p0.sqlite3 / dispatch.sqlite3`)
  }
  if (LEDGER_FILE_NAMES.includes(base)) {
    throw storeFault('PATH_FORBIDDEN', 403, `拒绝把旧账本 ${base} 当作数据库路径（T2-01 旧账本零写入）`)
  }
  const allowedDir = resolve(rootAbs, ALLOWED_DIR_RELATIVE)
  const rel = abs.startsWith(rootAbs + sep) ? abs.slice(rootAbs.length + 1) : null
  if (!rel) throw storeFault('PATH_FORBIDDEN', 403, `数据库路径 ${abs} 不在工作区内`)
  if (!abs.startsWith(allowedDir + sep)) {
    throw storeFault('PATH_FORBIDDEN', 403, `数据库路径必须位于 ${ALLOWED_DIR_RELATIVE}${sep} 下；拒绝写入 ${rel}`)
  }
  return abs
}

function readSnapshotBytes(abs) {
  try {
    return readFileSync(abs)
  } catch {
    return null
  }
}

// ---------------------------------------------------------------------------
// Schema
// ---------------------------------------------------------------------------

const COMMON_COLUMNS = `
  revision      INTEGER NOT NULL,
  created_at    TEXT    NOT NULL,
  updated_at    TEXT    NOT NULL,
  source        TEXT    NOT NULL,
  data_version  TEXT    NOT NULL,
  request_id    TEXT,
  status        TEXT    NOT NULL,
  payload       TEXT    NOT NULL
`

/**
 * Table DDL. Foreign keys are declared in-table (so they survive an ATTACH into another
 * connection) and additionally checked in `validateParents` on every write, because SQLite
 * only enforces FKs when `PRAGMA foreign_keys=ON` is set on the connection.
 *
 * Task linkage: `assignment` references `mission_task(mission_id, task_id)` — a composite
 * unique index — so the task side is scoped by mission (captain constraint 1).
 */
const SCHEMA_SQL = `
CREATE TABLE IF NOT EXISTS mission_task (
  mission_id  TEXT NOT NULL,
  task_id     TEXT NOT NULL,
  created_at  TEXT NOT NULL,
  PRIMARY KEY (mission_id, task_id)
) WITHOUT ROWID;

CREATE TABLE IF NOT EXISTS assignment (
  assignment_id TEXT PRIMARY KEY,
  mission_id    TEXT NOT NULL,
  task_id       TEXT NOT NULL,
  role_id       TEXT NOT NULL,
  executor_kind TEXT NOT NULL,
  executor_id   TEXT,
  controllable  INTEGER NOT NULL,
  ${COMMON_COLUMNS},
  FOREIGN KEY (mission_id, task_id) REFERENCES mission_task (mission_id, task_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS assignment_task_ix ON assignment (mission_id, task_id);
CREATE INDEX IF NOT EXISTS assignment_role_ix ON assignment (mission_id, role_id);
CREATE UNIQUE INDEX IF NOT EXISTS assignment_request_ux ON assignment (request_id) WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS attempt (
  attempt_id          TEXT PRIMARY KEY,
  task_id             TEXT NOT NULL,
  mission_id          TEXT NOT NULL,
  assignment_id       TEXT NOT NULL,
  plan_version_id     TEXT NOT NULL,
  previous_attempt_id TEXT,
  session_ref         TEXT,
  model_route         TEXT,
  ${COMMON_COLUMNS},
  FOREIGN KEY (mission_id, task_id) REFERENCES mission_task (mission_id, task_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY (assignment_id) REFERENCES assignment (assignment_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY (previous_attempt_id) REFERENCES attempt (attempt_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS attempt_mission_task_ix ON attempt (mission_id, task_id);
CREATE INDEX IF NOT EXISTS attempt_assignment_ix ON attempt (assignment_id);
CREATE INDEX IF NOT EXISTS attempt_plan_ix ON attempt (mission_id, plan_version_id);
CREATE INDEX IF NOT EXISTS attempt_previous_ix ON attempt (previous_attempt_id);
CREATE UNIQUE INDEX IF NOT EXISTS attempt_request_ux ON attempt (request_id) WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS submission (
  submission_id   TEXT PRIMARY KEY,
  attempt_id      TEXT NOT NULL,
  mission_id      TEXT NOT NULL,
  supersedes_id   TEXT,
  submitted_by    TEXT,
  ${COMMON_COLUMNS},
  FOREIGN KEY (attempt_id) REFERENCES attempt (attempt_id) ON UPDATE RESTRICT ON DELETE RESTRICT,
  FOREIGN KEY (supersedes_id) REFERENCES submission (submission_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS submission_attempt_ix ON submission (attempt_id);
CREATE INDEX IF NOT EXISTS submission_mission_ix ON submission (mission_id);
CREATE UNIQUE INDEX IF NOT EXISTS submission_request_ux ON submission (request_id) WHERE request_id IS NOT NULL;

CREATE TABLE IF NOT EXISTS review (
  review_id     TEXT PRIMARY KEY,
  submission_id TEXT NOT NULL,
  mission_id    TEXT NOT NULL,
  reviewer_kind TEXT NOT NULL,
  reviewer_id   TEXT,
  verdict       TEXT NOT NULL,
  ${COMMON_COLUMNS},
  FOREIGN KEY (submission_id) REFERENCES submission (submission_id) ON UPDATE RESTRICT ON DELETE RESTRICT
);
CREATE INDEX IF NOT EXISTS review_submission_ix ON review (submission_id);
CREATE UNIQUE INDEX IF NOT EXISTS review_request_ux ON review (request_id) WHERE request_id IS NOT NULL;

-- P3-002 / D-1: plan_reference is the read-only snapshot of a source plan (or a manually
-- declared plan). It records WHICH plan version an Attempt is allowed to reference.
-- Before this table existed, attempt.plan_version_id was NOT NULL and required by the
-- input validator but never checked against any parent row, so an arbitrary string could
-- enter the database (D-1). Now every attempt must point at a registered plan version
-- that belongs to the same mission and carries a confirmation declaration.
CREATE TABLE IF NOT EXISTS plan_reference (
  plan_version_id            TEXT NOT NULL,
  mission_id                 TEXT NOT NULL,
  revision                   INTEGER NOT NULL,
  content_hash               TEXT NOT NULL,
  confirmation_status        TEXT NOT NULL,
  confirmation_evidence_ref  TEXT,
  confirmation_unknown_reason TEXT,
  supersedes_plan_version_id TEXT,
  source                     TEXT NOT NULL,
  data_version               TEXT NOT NULL,
  created_at                 TEXT NOT NULL,
  PRIMARY KEY (mission_id, plan_version_id)
);
CREATE INDEX IF NOT EXISTS plan_reference_mission_ix ON plan_reference (mission_id, plan_version_id);
CREATE INDEX IF NOT EXISTS plan_reference_id_ix ON plan_reference (plan_version_id);
`

const KIND_META = Object.freeze({
  assignment: Object.freeze({ table: 'assignment', idColumn: 'assignment_id', idKey: 'assignmentId' }),
  attempt: Object.freeze({ table: 'attempt', idColumn: 'attempt_id', idKey: 'attemptId' }),
  submission: Object.freeze({ table: 'submission', idColumn: 'submission_id', idKey: 'submissionId' }),
  review: Object.freeze({ table: 'review', idColumn: 'review_id', idKey: 'reviewId' }),
})

// ---------------------------------------------------------------------------
// Payload validation (the `payload` JSON column holds the contract fields)
// ---------------------------------------------------------------------------

function need(value, code, message) {
  if (value === undefined || value === null || value === '') throw storeFault(code, 400, message)
  return value
}

function optionalRef(value, key) {
  if (value === undefined || value === null) return null
  if (typeof value !== 'object' || Array.isArray(value)) throw storeFault('REF_INVALID', 400, `${key} 必须是对象 {kind, sessionId?, label?} 或 null`)
  const kind = value.kind
  const kinds = ['session', 'external', 'manual']
  if (!kinds.includes(kind)) throw storeFault('REF_INVALID', 400, `${key}.kind 必须是 ${kinds.join('/')}，收到 ${JSON.stringify(kind)}`)
  const out = { kind }
  if (value.sessionId !== undefined && value.sessionId !== null) out.sessionId = String(value.sessionId)
  if (value.label !== undefined && value.label !== null) out.label = String(value.label)
  if (kind !== 'manual' && !out.sessionId && !out.label) {
    throw storeFault('REF_INVALID', 400, `${key} kind=${kind} 时必须有 sessionId 或 label（不允许空引用）`)
  }
  return out
}

function stringArray(value, code, key) {
  if (value === undefined || value === null) return []
  if (!Array.isArray(value) || value.some((v) => typeof v !== 'string')) throw storeFault(code, 400, `${key} 必须是字符串数组`)
  return [...value]
}

/**
 * An optional paired reason code (P3-001 §2.1).
 *
 * A reason code is either absent (there is no unknown state) or a NON-EMPTY frozen code.
 * `null` / `''` may never impersonate a determined value: an empty string is a 400, not a
 * silent "no reason".
 */
export function optionalReason(value, field, expectedCode) {
  if (value === undefined || value === null) return expectedCode ?? null
  if (typeof value !== 'string' || value.trim() === '') {
    throw storeFault('UNKNOWN_REASON_REQUIRED', 400, `${field} 不得是空串；未知必须附带非空原因码`, { field })
  }
  return value
}

/**
 * A manual declaration must say who declared it and when (P3-001 §2.1 / §3).
 *
 * It lives here (not in the loop service) because the relation store is what actually
 * persists it — the loop service only re-exports it.
 */
export function normaliseManualDeclaration(declaration, { field = 'declaration' } = {}) {
  if (declaration === undefined || declaration === null) return null
  if (typeof declaration !== 'object' || Array.isArray(declaration)) {
    throw storeFault('DECLARATION_INVALID', 400, `${field} 必须是对象 {source, declaredBy, declaredAt, ...}`)
  }
  const source = need(declaration.source, 'DECLARATION_SOURCE_REQUIRED', `${field}.source 必须是非空字符串`)
  if (source !== 'manual') {
    throw storeFault('DECLARATION_SOURCE_INVALID', 400, `${field}.source 必须是 manual（人工声明）；其他来源不得冒充人工声明`, { field })
  }
  const declaredBy = need(declaration.declaredBy, 'DECLARATION_DECLARED_BY_REQUIRED', `${field}.declaredBy 必须是非空字符串`)
  const declaredAt = need(declaration.declaredAt, 'DECLARATION_DECLARED_AT_REQUIRED', `${field}.declaredAt 必须是非空字符串`)
  const out = { source, declaredBy, declaredAt }
  for (const key of ['artifactRefs', 'evidenceRefs', 'sessionRefs']) {
    if (declaration[key] === undefined || declaration[key] === null) continue
    if (!Array.isArray(declaration[key]) || declaration[key].some((v) => typeof v !== 'string' || !v)) {
      throw storeFault('DECLARATION_INVALID', 400, `${field}.${key} 必须是非空字符串数组`)
    }
    out[key] = [...declaration[key]]
  }
  // A manual declaration never grants runtime verification.
  if (declaration.runtimeVerified === true) {
    throw storeFault('RUNTIME_VERIFICATION_FORBIDDEN', 403, `${field}.runtimeVerified=true 不可由人工声明得出；人工证据只表明「有人声明」`, { field })
  }
  return out
}

function normaliseExecutor(ref) {
  const r = optionalRef(ref, 'executorRef')
  if (!r) throw storeFault('EXECUTOR_REQUIRED', 400, 'assignment 必须给出 executorRef（谁执行）')
  // V09-02 §1.6: only session refs owned by the host are controllable.
  return { ...r, controllable: r.kind === 'session' }
}

function normaliseModelRoute(route) {
  if (route === undefined || route === null) return null
  if (typeof route !== 'object' || Array.isArray(route)) throw storeFault('MODEL_ROUTE_INVALID', 400, 'modelRoute 必须是对象或 null')
  const out = {}
  if (typeof route.provider === 'string' && route.provider) out.provider = route.provider
  if (typeof route.model === 'string' && route.model) out.model = route.model
  if (typeof route.reasoningEffort === 'string' && route.reasoningEffort) out.reasoningEffort = route.reasoningEffort
  if (!out.provider || !out.model) {
    // V09-02 §1.7: "可为 null 并附原因" — an empty route without a reason is not allowed.
    if (typeof route.unknownReason !== 'string' || !route.unknownReason) {
      throw storeFault('UNKNOWN_REASON_REQUIRED', 400, 'modelRoute 缺 provider/model 时必须附 unknownReason，不能用空对象冒充')
    }
    out.unknownReason = route.unknownReason
  }
  return out
}

/**
 * Normalise a plan_reference registration request (P3-002 D-1).
 *
 * A plan reference is a *read-only snapshot* of a source plan (or a manually declared
 * plan). It never writes P0. The confirmation fact comes from an explicit declaration
 * evidence reference — the batch can only prove "a declaration exists", never that the
 * host confirmed it (P3-001 §2.1: `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`).
 *
 * @returns {{columns: object, payload: object}}
 */
export function normalisePlanReference(input) {
  const src = input && typeof input === 'object' ? input : {}
  const planVersionId = need(src.planVersionId, 'PLAN_VERSION_REQUIRED', 'plan_reference 必须带 planVersionId')
  const missionId = need(src.missionId, 'MISSION_REQUIRED', 'plan_reference 必须带 missionId')
  const revision = src.revision
  if (!Number.isSafeInteger(revision) || revision < 1) {
    throw storeFault('PLAN_REVISION_INVALID', 400, 'plan_reference.revision 必须是 >= 1 的整数（V09-02 §1.4 单调递增）')
  }
  const contentHash = need(src.contentHash, 'PLAN_CONTENT_HASH_REQUIRED', 'plan_reference 必须带 contentHash（计划内容指纹，用于防止拿错版本）')
  const confirmationStatus = need(src.confirmationStatus, 'PLAN_CONFIRMATION_STATUS_REQUIRED', 'plan_reference 必须带 confirmationStatus')
  if (!PLAN_CONFIRMATION_STATUS.includes(confirmationStatus)) {
    throw storeFault('PLAN_CONFIRMATION_STATUS_INVALID', 400, `confirmationStatus 必须是 ${PLAN_CONFIRMATION_STATUS.join('/')}，收到 ${confirmationStatus}`)
  }
  // A confirmed plan MUST carry a declaration evidence reference. A plan that cannot prove
  // its confirmation is `draft`, not `confirmed` (P3-001 §2.1).
  const confirmationEvidenceRef = src.confirmationEvidenceRef === undefined || src.confirmationEvidenceRef === null
    ? null
    : String(src.confirmationEvidenceRef)
  if (confirmationStatus === 'confirmed' && !confirmationEvidenceRef) {
    throw storeFault('PLAN_CONFIRMATION_EVIDENCE_REQUIRED', 400, 'confirmationStatus=confirmed 必须带 confirmationEvidenceRef（无证据不得冒充已确认）')
  }
  // unknown + reason must be a pair: an empty string is not a reason.
  const confirmationUnknownReason = src.confirmationUnknownReason === undefined || src.confirmationUnknownReason === null
    ? null
    : String(src.confirmationUnknownReason)
  if (confirmationUnknownReason !== null && confirmationUnknownReason.trim() === '') {
    throw storeFault('UNKNOWN_REASON_REQUIRED', 400, 'confirmationUnknownReason 不能是空串（空串不得冒充原因码）')
  }
  // --- Semantics of `confirmationStatus` (P3-001 §2.1 / §5, Captain question 1) ---
  // `confirmed` means ONLY: "a confirmation DECLARATION exists for this plan version, and
  // the declaration names an evidence reference". It does NOT mean the host confirmed the
  // plan. P0's `confirmAuthority=null` is never treated as authorization, and this batch
  // can only verify "a declaration exists" — it cannot verify a runtime confirmation.
  //
  // --- t5 repair · the `hostVerified` channel is INTENTIONALLY CLOSED -----------------
  //
  // t3 shipped a `hostVerified: true` input that, together with any caller-authored
  // `confirmationEvidenceRef`, cleared `confirmationUnknownReason`. Because the evidence
  // reference is free text, one hand-written registration could make a record look like a
  // host confirmation (Captain independently reproduced this; see
  // projects/workbench-v11/artifacts/P3-005-captain-confirmed-defects.md).
  //
  // This batch is a source-level + stubbed-interface batch: there is NO real host
  // confirmation to obtain, so keeping a caller-controlled `hostVerified` switch is more
  // dangerous than having none — it manufactures the illusion that host confirmation is
  // available. The channel is therefore closed, deliberately, not by omission.
  //
  // Consequence: EVERY `confirmed` registration carries the unknown reason code
  // `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`, because a hand-made declaration can never be
  // host-verified. Passing `hostVerified` at all is REJECTED (400) rather than silently
  // ignored, so a caller can never believe it cleared the unknown state.
  //
  // How a future wiring batch re-opens it: it must introduce a host-side write path that
  // produces a machine-verifiable credential (e.g. a host-signed receipt id) and validate
  // that credential's existence and provenance before it may clear the unknown reason code.
  // A caller-supplied boolean is never sufficient. The placeholder below is the single
  // place that decision is made, so re-opening has exactly one site to change.
  if (src.hostVerified !== undefined && src.hostVerified !== null) {
    throw storeFault(
      'PLAN_HOST_VERIFICATION_UNSUPPORTED',
      400,
      'hostVerified 通道在本批次已有意关闭：本批是源码 + 接口替身级，没有可校验的真实宿主确认。'
        + '手工登记永远只能产出「声明」，因此 confirmationUnknownReason 必须保留 PLAN_CONFIRMATION_NOT_HOST_VERIFIED。'
        + '未来接线批次须由宿主侧写入路径产生可验证凭据（宿主签名的回执 id）并校验其存在性与来源，才可重新开启该通道；'
        + '调用方自填的布尔值永远不足以清除未知原因码。',
      { field: 'hostVerified' },
    )
  }
  if (confirmationStatus === 'confirmed') {
    if (!confirmationUnknownReason) {
      throw storeFault(
        'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
        400,
        'confirmationStatus=confirmed 只表示「存在确认声明」；未声明 hostVerified=true 时必须带 confirmationUnknownReason=PLAN_CONFIRMATION_NOT_HOST_VERIFIED（不得让登记动作看起来等于宿主确认）',
        { field: 'confirmationUnknownReason', reason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED' },
      )
    } else if (confirmationUnknownReason !== 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED') {
      throw storeFault('PLAN_CONFIRMATION_UNKNOWN_REASON_INVALID', 400, '未声明 hostVerified=true 时，confirmationUnknownReason 必须是 PLAN_CONFIRMATION_NOT_HOST_VERIFIED', {
        field: 'confirmationUnknownReason',
        reason: confirmationUnknownReason,
      })
    }
  }
  const supersedesPlanVersionId = src.supersedesPlanVersionId === undefined || src.supersedesPlanVersionId === null
    ? null
    : String(src.supersedesPlanVersionId)
  return {
    columns: {
      plan_version_id: planVersionId,
      mission_id: missionId,
      revision,
      content_hash: contentHash,
      confirmation_status: confirmationStatus,
      confirmation_evidence_ref: confirmationEvidenceRef,
      confirmation_unknown_reason: confirmationUnknownReason,
      supersedes_plan_version_id: supersedesPlanVersionId,
    },
    payload: {
      planVersionId,
      missionId,
      revision,
      contentHash,
      confirmationStatus,
      confirmationEvidenceRef,
      confirmationUnknownReason,
      supersedesPlanVersionId,
    },
  }
}

/**
 * Validate + normalise a create request for one kind.
 * @returns {{ids: object, columns: object, payload: object}}
 */
export function normaliseCreate(kind, input, resolver) {
  if (!KINDS.includes(kind)) throw storeFault('KIND_UNKNOWN', 400, `未知对象类型 ${kind}`)
  const src = input && typeof input === 'object' ? input : {}
  const base = {
    requestId: src.requestId === undefined || src.requestId === null ? null : need(String(src.requestId), 'REQUEST_ID_INVALID', 'requestId 必须是非空字符串'),
    source: src.source === undefined || src.source === null ? 'relation-store' : need(String(src.source), 'SOURCE_REQUIRED', 'source 必须是非空字符串'),
    // Business payload only. A generated id is *not* part of the request fingerprint:
    // submitting the same requestId with the same payload twice must return the first
    // result (T2-03/T2-04), and the safest way to guarantee that is to let the first write
    // own the id. An explicitly supplied id IS part of the fingerprint.
    fingerprintBasis: {},
  }
  if (base.requestId !== null && base.requestId.length > 200) throw storeFault('REQUEST_ID_INVALID', 400, 'requestId 过长')
  const givenId = (key) => {
    const raw = src[key]
    if (raw === undefined || raw === null) return null
    const value = need(String(raw), 'ID_INVALID', `${key} 必须是非空字符串`)
    base.fingerprintBasis[key] = value
    return value
  }

  if (kind === 'assignment') {
    const missionId = need(src.missionId, 'MISSION_REQUIRED', 'assignment 必须带 missionId')
    resolver.requireMission(missionId)
    const taskId = need(src.taskId, 'TASK_ID_REQUIRED', 'assignment 必须带 taskId')
    const roleId = need(src.roleId, 'ROLE_ID_REQUIRED', 'assignment 必须带 roleId')
    const executor = normaliseExecutor(src.executorRef)
    base.fingerprintBasis = {
      ...base.fingerprintBasis,
      missionId,
      taskId,
      roleId,
      executorRef: { kind: executor.kind, ...(executor.sessionId ? { sessionId: executor.sessionId } : {}), ...(executor.label ? { label: executor.label } : {}), controllable: executor.controllable },
      ...(src.note === undefined ? {} : { note: String(src.note) }),
      assignmentStatus: 'assigned',
    }
    const payload = {
      assignmentId: givenId('assignmentId') ?? randomUUID(),
      missionId,
      taskId,
      roleId,
      executorRef: { kind: executor.kind, ...(executor.sessionId ? { sessionId: executor.sessionId } : {}), ...(executor.label ? { label: executor.label } : {}), controllable: executor.controllable },
      assignmentStatus: 'assigned',
      ...(src.note === undefined ? {} : { note: String(src.note) }),
    }
    return {
      ids: { assignmentId: payload.assignmentId },
      id: payload.assignmentId,
      columns: {
        assignment_id: payload.assignmentId,
        mission_id: missionId,
        task_id: taskId,
        role_id: roleId,
        executor_kind: executor.kind,
        executor_id: executor.sessionId ?? executor.label ?? null,
        controllable: executor.controllable ? 1 : 0,
        status: payload.assignmentStatus,
      },
      payload,
      base,
    }
  }

  if (kind === 'attempt') {
    const missionId = need(src.missionId, 'MISSION_REQUIRED', 'attempt 必须带 missionId')
    resolver.requireMission(missionId)
    const taskId = need(src.taskId, 'TASK_ID_REQUIRED', 'attempt 必须带 taskId')
    const assignmentId = need(src.assignmentId, 'ASSIGNMENT_ID_REQUIRED', 'attempt 必须带 assignmentId（引用方向 Task->Assignment->Attempt）')
    const planVersionId = need(src.planVersionId, 'PLAN_VERSION_REQUIRED', 'attempt 必须带 planVersionId（V09-02 §1.4 不变量）')
    // P3-002 §5 D-1: the attempt DECLARES which revision/hash of the plan it executes.
    // When supplied they are compared against the registered plan_reference; a mismatch
    // is a 409 (an attempt must not silently execute a different plan version).
    const planRevision = src.planRevision === undefined || src.planRevision === null ? null : src.planRevision
    if (planRevision !== null && (!Number.isSafeInteger(planRevision) || planRevision < 1)) {
      throw storeFault('PLAN_REVISION_INVALID', 400, 'planRevision 必须是 >= 1 的整数（V09-02 §1.4）')
    }
    const planContentHash = src.planContentHash === undefined || src.planContentHash === null ? null : String(src.planContentHash)
    const previousAttemptId = src.previousAttemptId === undefined || src.previousAttemptId === null ? null : String(src.previousAttemptId)
    const sessionRef = optionalRef(src.sessionRef, 'sessionRef')
    const modelRoute = normaliseModelRoute(src.modelRoute)
    // P3-001 §2.1 / T3-10: the ACTUAL model is never inferred from a whitelist, a parent
    // model or a selection. It is either known (host reported it) or unknown with a
    // paired reason code — `null`/`''` may never impersonate a determined value.
    const actualModel = src.actualModel === undefined || src.actualModel === null ? null : String(src.actualModel)
    const actualModelUnknownReason = src.actualModelUnknownReason === undefined || src.actualModelUnknownReason === null
      ? (actualModel === null ? 'HOST_ACTUAL_MODEL_UNAVAILABLE' : null)
      : String(src.actualModelUnknownReason)
    if (actualModelUnknownReason !== null && actualModelUnknownReason.trim() === '') {
      throw storeFault('UNKNOWN_REASON_REQUIRED', 400, 'actualModelUnknownReason 不得是空串；未知必须附带非空原因码', { field: 'actualModelUnknownReason' })
    }
    if (actualModel !== null && actualModelUnknownReason !== null) {
      throw storeFault('UNKNOWN_REASON_CONFLICT', 400, 'actualModel 已知时不得同时声明 actualModelUnknownReason', { field: 'actualModelUnknownReason' })
    }
    base.fingerprintBasis = {
      ...base.fingerprintBasis,
      missionId,
      taskId,
      assignmentId,
      planVersionId,
      planRevision,
      planContentHash,
      previousAttemptId,
      sessionRef,
      modelRoute,
      actualModel,
      actualModelUnknownReason,
      executionStatus: 'created',
    }
    const payload = {
      attemptId: givenId('attemptId') ?? randomUUID(),
      missionId,
      taskId,
      assignmentId,
      planVersionId,
      planRevision,
      planContentHash,
      sessionRef,
      executionStatus: 'created',
      modelRoute,
      actualModel,
      actualModelUnknownReason,
      previousAttemptId,
    }
    return {
      ids: { attemptId: payload.attemptId },
      id: payload.attemptId,
      columns: {
        attempt_id: payload.attemptId,
        mission_id: missionId,
        task_id: taskId,
        assignment_id: assignmentId,
        plan_version_id: planVersionId,
        previous_attempt_id: previousAttemptId,
        session_ref: sessionRef ? canonicalize(sessionRef) : null,
        model_route: modelRoute ? canonicalize(modelRoute) : null,
        status: payload.executionStatus,
      },
      payload,
      base,
    }
  }

  if (kind === 'submission') {
    const attemptId = need(src.attemptId, 'ATTEMPT_ID_REQUIRED', 'submission 必须带 attemptId')
    const missionId = need(src.missionId, 'MISSION_REQUIRED', 'submission 必须带 missionId')
    resolver.requireMission(missionId)
    const supersedesId = src.supersedesId === undefined || src.supersedesId === null ? null : String(src.supersedesId)
    const artifactRefs = stringArray(src.artifactRefs, 'ARTIFACT_REFS_INVALID', 'artifactRefs')
    const verificationEvidence = stringArray(src.verificationEvidence, 'EVIDENCE_INVALID', 'verificationEvidence')
    const submittedBy = optionalRef(src.submittedBy, 'submittedBy')
    // P3-001 §2.1: an artifact that cannot be read and a verification that was not
    // provided MUST be recorded as a paired reason code — never as a silent empty list.
    const artifactUnknownReason = optionalReason(src.artifactUnknownReason, 'artifactUnknownReason', 'ARTIFACT_UNREADABLE')
    const verificationUnknownReason = optionalReason(src.verificationUnknownReason, 'verificationUnknownReason', 'VERIFICATION_NOT_PROVIDED')
    // P3-001 §3: a manual association must say so (source/declaredBy/declaredAt/refs).
    const manualDeclaration = src.manualDeclaration === undefined || src.manualDeclaration === null
      ? null
      : normaliseManualDeclaration(src.manualDeclaration)
    base.fingerprintBasis = {
      ...base.fingerprintBasis,
      missionId,
      attemptId,
      supersedesId,
      artifactRefs,
      verificationEvidence,
      summary: src.summary === undefined ? '' : String(src.summary),
      submittedBy,
      artifactUnknownReason,
      verificationUnknownReason,
      manualDeclaration,
      submissionStatus: 'submitted',
    }
    const payload = {
      submissionId: givenId('submissionId') ?? randomUUID(),
      missionId,
      attemptId,
      artifactRefs,
      verificationEvidence,
      summary: src.summary === undefined ? '' : String(src.summary),
      submittedBy,
      artifactUnknownReason,
      verificationUnknownReason,
      manualDeclaration,
      submissionStatus: 'submitted',
      supersedesId,
    }
    return {
      ids: { submissionId: payload.submissionId },
      id: payload.submissionId,
      columns: {
        submission_id: payload.submissionId,
        attempt_id: attemptId,
        mission_id: missionId,
        supersedes_id: supersedesId,
        submitted_by: submittedBy ? canonicalize(submittedBy) : null,
        status: payload.submissionStatus,
      },
      payload,
      base,
    }
  }

  // review
  const submissionId = need(src.submissionId, 'SUBMISSION_ID_REQUIRED', 'review 必须带 submissionId（不存在“审核整个任务”的落库形态）')
  const missionId = need(src.missionId, 'MISSION_REQUIRED', 'review 必须带 missionId')
  resolver.requireMission(missionId)
  const reviewer = optionalRef(src.reviewerRef, 'reviewerRef')
  if (!reviewer) throw storeFault('REVIEWER_REQUIRED', 400, 'review 必须给出 reviewerRef')
  const verdict = need(src.verdict, 'VERDICT_REQUIRED', 'review 必须给出 verdict')
  if (!['pending', 'approved', 'rejected'].includes(verdict)) throw storeFault('VERDICT_INVALID', 400, `verdict 必须是 pending/approved/rejected，收到 ${verdict}`)
  const findings = Array.isArray(src.findings) ? src.findings : []
  const normalisedFindings = findings.map((f, i) => {
    if (!f || typeof f !== 'object') throw storeFault('FINDING_INVALID', 400, `findings[${i}] 必须是对象`)
    const severity = f.severity ?? 'medium'
    if (!SEVERITY.includes(severity)) throw storeFault('FINDING_INVALID', 400, `findings[${i}].severity 必须是 ${SEVERITY.join('/')}`)
    return {
      id: need(f.id ?? `f${i + 1}`, 'FINDING_INVALID', `findings[${i}].id`),
      severity,
      problem: need(f.problem, 'FINDING_INVALID', `findings[${i}].problem`),
      ...(f.requiredFix === undefined ? {} : { requiredFix: String(f.requiredFix) }),
      resolved: f.resolved === true,
    }
  })
  if ((verdict === 'rejected' || verdict === 'pending') && normalisedFindings.length === 0) {
    throw storeFault('FINDINGS_REQUIRED', 400, `${verdict} 结论必须给出 findings（不许用空结论掩盖问题）`)
  }
  base.fingerprintBasis = {
    ...base.fingerprintBasis,
    missionId,
    submissionId,
    reviewerRef: reviewer,
    verdict,
    findings: normalisedFindings,
  }
  const payload = {
    reviewId: givenId('reviewId') ?? randomUUID(),
    missionId,
    submissionId,
    reviewerRef: reviewer,
    verdict,
    findings: normalisedFindings,
  }
  return {
    ids: { reviewId: payload.reviewId },
    id: payload.reviewId,
    columns: {
      review_id: payload.reviewId,
      submission_id: submissionId,
      mission_id: missionId,
      reviewer_kind: reviewer.kind,
      reviewer_id: reviewer.sessionId ?? reviewer.label ?? null,
      verdict,
      status: verdict,
    },
    payload,
    base,
  }
}

// ---------------------------------------------------------------------------
// Row (de)serialisation
// ---------------------------------------------------------------------------

/**
 * Parse a stored payload. Some runtimes hand back the TEXT column already parsed, so accept
 * both shapes instead of assuming one. `kind` is used only to sanity-check the result.
 */
function parsePayload(value, kind) {
  const parsed = typeof value === 'string' ? JSON.parse(value) : structuredClone(value)
  return parsed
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

// ---------------------------------------------------------------------------
// The store
// ---------------------------------------------------------------------------

/**
 * Create (or open) the relation store.
 *
 * @param {{
 *   root: string,
 *   dbPath?: string,
 *   resolver: object,
 *   now?: () => string,
 *   corruptStamp?: () => string,
 *   backupCorrupt?: (sourceAbs: string, targetAbs: string) => void,
 * }} options
 */
export function createRelationStore(options = {}) {
  const root = resolve(need(options.root, 'ROOT_REQUIRED', '必须给出工作区 root'))
  const dbPath = guardDbPath(root, options.dbPath ?? DEFAULT_DB_RELATIVE)
  const resolver = need(options.resolver, 'MAPPING_REQUIRED', '必须给出 P2-002 映射解析器（createMappingResolver）')
  const now = options.now ?? (() => new Date().toISOString())
  const corruptStamp = options.corruptStamp ?? (() => now().replace(/[:.]/g, '-'))
  const backupCorrupt = options.backupCorrupt ?? ((from, to) => copyFileSync(from, to))

  mkdirSync(dirname(dbPath), { recursive: true })
  if (existsSync(dbPath) && lstatSync(dbPath).isSymbolicLink()) {
    throw storeFault('PATH_FORBIDDEN', 403, '数据库路径是符号链接，拒绝打开（可能指向既有库）')
  }

  /** Corrupt state: set when the file could not be read as a database. */
  let corrupt = null
  let stat0 = null
  try {
    stat0 = statSync(dbPath)
  } catch {
    stat0 = null
  }
  if (stat0 && stat0.size > 0 && !hasValidHeader(dbPath)) {
    corrupt = { detectedAt: now(), message: 'file header is not a SQLite database', bytes: stat0.size }
  }

  /** @type {import('node:sqlite').DatabaseSync|null} */
  let db = null
  let closed = false
  let walVerified = false

  function hasValidHeader(abs) {
    try {
      const head = readFileSync(abs).subarray(0, 16).toString('latin1')
      return head === 'SQLite format 3\u0000'
    } catch {
      return false
    }
  }

  function open() {
    const fresh = !existsSync(dbPath) || statSync(dbPath).size === 0
    const handle = new DatabaseSync(dbPath)
    try {
      handle.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;')
      const mode = handle.prepare('PRAGMA journal_mode=WAL').get()
      walVerified = String(mode?.journal_mode ?? '').toLowerCase() === 'wal'
      if (!walVerified) throw storeFault('WAL_UNAVAILABLE', 503, `无法启用 WAL：journal_mode=${JSON.stringify(mode)}`)
      const version = handle.prepare('PRAGMA user_version').get().user_version
      if (!fresh && version !== 0 && version !== RELATION_SCHEMA_VERSION) {
        throw storeFault('SCHEMA_UNSUPPORTED', 503, `关系库 user_version=${version}，本模块只支持 ${RELATION_SCHEMA_VERSION}`)
      }
      transaction(handle, (tx) => {
        tx.exec(SCHEMA_SQL.replaceAll('${COMMON_COLUMNS}', COMMON_COLUMNS))
        // A table whose declared foreign keys do not resolve makes every later write fail
        // with a bare "foreign key mismatch"; surface that here as an explicit schema error.
        try {
          tx.prepare('PRAGMA foreign_key_check').all()
        } catch (err) {
          if (err instanceof Error && /foreign key mismatch/i.test(err.message)) {
            throw storeFault('SCHEMA_INVALID', 503, `关系库外键定义不一致：${err.message}`)
          }
          throw err
        }
        tx.exec(`PRAGMA user_version=${RELATION_SCHEMA_VERSION}`)
      })
    } catch (err) {
      try {
        handle.close()
      } catch {
        /* ignore */
      }
      if (err instanceof Error && err.code === 'ERR_SQLITE_ERROR' && /not a database|malformed/i.test(err.message)) {
        corrupt = corrupt ?? { detectedAt: now(), message: err.message, bytes: statSync(dbPath).size }
        throw corruptFault()
      }
      throw err
    }
    return handle
  }

  function corruptFault() {
    return storeFault('STORE_CORRUPT', 503, `关系库损坏（${corrupt?.message}）：读取已降级，写入需先备份为 *.corrupt-<时间戳>`, {
      corruptPath: dbPath,
      detectedAt: corrupt?.detectedAt ?? null,
      retryable: true,
    })
  }

  function connect() {
    if (closed) throw storeFault('STORE_CLOSED', 503, '关系库已关闭')
    if (corrupt) throw corruptFault()
    if (db && corruptedNow()) {
      try {
        db.close()
      } catch {
        /* ignore */
      }
      db = null
      return connect()
    }
    if (!db) db = open()
    return db
  }

  /** Detect "the bytes on disk stopped being a SQLite database" (external corruption). */
  function corruptedNow() {
    try {
      if (statSync(dbPath).size === 0) return false
      const ok = hasValidHeader(dbPath)
      if (!ok) corrupt = { detectedAt: now(), message: 'file header is not a SQLite database', bytes: statSync(dbPath).size }
      return !ok
    } catch {
      return false
    }
  }

  /**
   * The connection used for writes. On Windows, WAL readers holding a plain shared lock make
   * `BEGIN IMMEDIATE` fail with SQLITE_BUSY instantly; taking the write lock with
   * `BEGIN EXCLUSIVE` (which SQLite retries for `busy_timeout`) yields the same isolation
   * semantics while respecting the timeout. Plain reads still use the shared connection.
   */
  function connectForWrite() {
    if (closed) throw storeFault('STORE_CLOSED', 503, '关系库已关闭')
    if (corrupt) throw corruptFault()
    // A tracked read handle is still open: probe it, then take the single write connection
    // so we follow the same corruption-degradation path as reads.
    connect()
    return openWriteHandle()
  }

  function openWriteHandle() {
    const handle = new DatabaseSync(dbPath)
    try {
      handle.exec('PRAGMA busy_timeout=5000; PRAGMA foreign_keys=ON; PRAGMA synchronous=FULL;')
      const mode = handle.prepare('PRAGMA journal_mode=WAL').get()
      if (String(mode?.journal_mode ?? '').toLowerCase() !== 'wal') {
        throw storeFault('WAL_UNAVAILABLE', 503, `无法启用 WAL：journal_mode=${JSON.stringify(mode)}`)
      }
    } catch (err) {
      try {
        handle.close()
      } catch {
        /* ignore */
      }
      if (err instanceof Error && err.code === 'ERR_SQLITE_ERROR' && /not a database|malformed/i.test(err.message)) {
        corrupt = corrupt ?? { detectedAt: now(), message: err.message, bytes: statSync(dbPath).size }
        throw corruptFault()
      }
      throw err
    }
    return handle
  }

  function transaction(handle, fn) {
    handle.exec('BEGIN IMMEDIATE')
    try {
      const out = fn(handle)
      handle.exec('COMMIT')
      return out
    } catch (err) {
      try {
        handle.exec('ROLLBACK')
      } catch {
        /* rollback of an aborted transaction can itself fail */
      }
      throw err
    }
  }

  /** Run `fn` inside one exclusive write transaction on a temporary write connection. */
  function write(fn) {
    const handle = connectForWrite()
    try {
      return transaction(handle, fn)
    } finally {
      try {
        handle.close()
      } catch {
        /* ignore */
      }
    }
  }

  function findRequest(kind, requestId) {
    const meta = KIND_META[kind]
    const handle = connect()
    const row = handle.prepare(`SELECT * FROM ${meta.table} WHERE request_id = ?`).get(requestId) ?? null
    if (!row) return null
    // node:sqlite returns TEXT columns as strings; hand back the parsed payload so callers
    // compare business objects, never the raw JSON text.
    const parsed = typeof row.payload === 'string' ? { ...row, payload: parsePayload(row.payload) } : row
    return parsed
  }

  /**
   * Idempotency gate (T2-03 / T2-04 / T2-14).
   * Same requestId + same fingerprint -> the first result. Same requestId + a different
   * fingerprint -> 409 and *no* record is produced.
   */
  function idempotency(kind, base, fingerprint) {
    if (base.requestId === null) return { hit: null }
    const row = findRequest(kind, base.requestId)
    if (!row) return { hit: null }
    // Compare the caller's business payload only; server-owned columns (request_id/status/
    // revision/generated ids) are not part of the request fingerprint.
    const priorBasis = fingerprintBasisOf(kind, parsePayload(row.payload, kind))
    const inputBasis = { ...base.fingerprintBasis }
    if (inputBasis.executorRef) inputBasis.executorRef = { ...inputBasis.executorRef, controllable: inputBasis.executorRef.kind === 'session' }
    const priorFingerprint = sha256Hex(`${kind}\u0000${canonicalize(priorBasis)}`)
    const inputFingerprint = sha256Hex(`${kind}\u0000${canonicalize(inputBasis)}`)
    if (priorFingerprint !== inputFingerprint) {
      throw storeFault('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于不同载荷；拒绝覆盖并保持 0 条新记录', {
        requestId: base.requestId,
        kind,
        firstRecordId: row[KIND_META[kind].idColumn],
      })
    }
    return { hit: rowToRecord(kind, row) }
  }

  /** Referential checks that must hold on every write (independent of PRAGMA foreign_keys). */
  function validateParents(kind, columns, payload, tx) {
    const handle = tx ?? connect()
    if (kind === 'assignment') {
      const existing = handle.prepare('SELECT 1 AS ok FROM mission_task WHERE mission_id=? AND task_id=?').get(columns.mission_id, columns.task_id)
      if (!existing) {
        throw storeFault('TASK_NOT_LINKED', 409, `任务键（${columns.mission_id} / ${columns.task_id}）未登记；请先调用 linkTask，避免跨 mission 串号`, {
          missionId: columns.mission_id,
          taskId: columns.task_id,
        })
      }
      return
    }
    if (kind === 'attempt') {
      const a = handle.prepare('SELECT * FROM assignment WHERE assignment_id=?').get(columns.assignment_id)
      if (!a) throw storeFault('PARENT_NOT_FOUND', 409, `assignmentId ${columns.assignment_id} 不存在`, { field: 'assignmentId' })
      if (a.mission_id !== columns.mission_id || a.task_id !== columns.task_id) {
        throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'attempt 的 (missionId, taskId) 与所指 assignment 不一致', {
          field: 'assignmentId',
          expected: { missionId: a.mission_id, taskId: a.task_id },
        })
      }
      // --- P3-002 / D-1: planVersionId must point at a REGISTERED, CONFIRMED plan version
      // of the SAME mission. Before this check the column was NOT NULL and required by the
      // input validator but never verified against any parent row, so an arbitrary string
      // could enter the database. This is the real write path (store.create), so the UI,
      // the CLI and any direct API caller are all covered by one gate.
      // The lookup is scoped by (mission_id, plan_version_id): the plan version id is only
      // unique inside a mission, exactly like the task side of every other link.
      const plan = handle.prepare('SELECT * FROM plan_reference WHERE mission_id=? AND plan_version_id=?').get(columns.mission_id, columns.plan_version_id)
      if (!plan) {
        // Distinguish "not registered at all" from "registered under another mission" so
        // the refusal reason is never ambiguous.
        const other = handle.prepare('SELECT mission_id FROM plan_reference WHERE plan_version_id=? AND mission_id<>?').get(columns.plan_version_id, columns.mission_id)
        if (other) {
          throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, `planVersionId ${columns.plan_version_id} 属于其他 mission；不得跨 mission 引用计划版本`, {
            field: 'planVersionId',
            planVersionId: columns.plan_version_id,
            expected: { missionId: columns.mission_id },
            actual: { missionId: other.mission_id },
          })
        }
        throw storeFault('PLAN_REFERENCE_NOT_FOUND', 409, `planVersionId ${columns.plan_version_id} 未在 plan_reference 注册；不得引用未登记的计划版本`, {
          field: 'planVersionId',
          planVersionId: columns.plan_version_id,
        })
      }
      if (plan.mission_id !== columns.mission_id) {
        throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'planVersionId 指向其他 mission 的计划版本', {
          field: 'planVersionId',
          expected: { missionId: plan.mission_id },
          actual: { missionId: columns.mission_id },
        })
      }
      if (plan.confirmation_status !== 'confirmed') {
        throw storeFault('PLAN_NOT_CONFIRMED', 409, `planVersionId ${columns.plan_version_id} 的确认状态为 ${plan.confirmation_status}，未确认的计划不得作为执行依据`, {
          field: 'planVersionId',
          confirmationStatus: plan.confirmation_status,
        })
      }
      // --- "revision / hash 一致" (P3-001 §5): the attempt declares which revision/hash of
      // the plan it executes; when it declares them they MUST equal the registered ones.
      // This is a comparison against the registered plan_reference row (the mission-level
      // authority for that plan version) — not against a free-floating mission baseline.
      const declaredRevision = payload.planRevision ?? null
      const declaredHash = payload.planContentHash ?? null
      if (declaredRevision !== null && declaredRevision !== plan.revision) {
        throw storeFault('PLAN_REVISION_MISMATCH', 409, `planRevision ${declaredRevision} 与登记的计划版本 revision ${plan.revision} 不一致；不得执行拿错的计划版本`, {
          field: 'planRevision',
          expected: plan.revision,
          actual: declaredRevision,
          planVersionId: columns.plan_version_id,
        })
      }
      if (declaredHash !== null && declaredHash !== plan.content_hash) {
        throw storeFault('PLAN_CONTENT_HASH_MISMATCH', 409, `planContentHash 与登记的计划版本内容指纹不一致；不得执行拿错的计划版本`, {
          field: 'planContentHash',
          expected: plan.content_hash,
          actual: declaredHash,
          planVersionId: columns.plan_version_id,
        })
      }
      // A confirmed plan without a declaration evidence reference is not confirmed enough.
      if (!plan.confirmation_evidence_ref) {
        throw storeFault('PLAN_CONFIRMATION_EVIDENCE_REQUIRED', 409, `planVersionId ${columns.plan_version_id} 缺少确认声明证据；无证据不得当作已确认`, {
          field: 'planVersionId',
        })
      }
      if (columns.previous_attempt_id) {
        const prev = handle.prepare('SELECT * FROM attempt WHERE attempt_id=?').get(columns.previous_attempt_id)
        if (!prev) throw storeFault('PARENT_NOT_FOUND', 409, `previousAttemptId ${columns.previous_attempt_id} 不存在`, { field: 'previousAttemptId' })
        if (prev.mission_id !== columns.mission_id || prev.task_id !== columns.task_id) {
          throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'previousAttemptId 指向其他任务/ mission 的尝试', { field: 'previousAttemptId' })
        }
      }
      return
    }
    if (kind === 'submission') {
      const at = handle.prepare('SELECT * FROM attempt WHERE attempt_id=?').get(columns.attempt_id)
      if (!at) throw storeFault('PARENT_NOT_FOUND', 409, `attemptId ${columns.attempt_id} 不存在`, { field: 'attemptId' })
      if (at.mission_id !== columns.mission_id) {
        throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'submission 的 missionId 与所指 attempt 不一致', { field: 'attemptId' })
      }
      if (columns.supersedes_id) {
        const prev = handle.prepare('SELECT * FROM submission WHERE submission_id=?').get(columns.supersedes_id)
        if (!prev) throw storeFault('PARENT_NOT_FOUND', 409, `supersedesId ${columns.supersedes_id} 不存在`, { field: 'supersedesId' })
        // --- P3-002: the old code used `&&` here, which let a submission of ANOTHER task
        // in the SAME mission supersede this one (true && false === false). The scope of a
        // rework is the (missionId, taskId) pair of the attempts, so BOTH must match.
        // `||` is the correct "any difference rejects" semantics (same as previousAttemptId).
        const prevAttempt = handle.prepare('SELECT mission_id, task_id FROM attempt WHERE attempt_id=?').get(prev.attempt_id)
        const newAttempt = handle.prepare('SELECT mission_id, task_id FROM attempt WHERE attempt_id=?').get(columns.attempt_id)
        const prevScope = prevAttempt ? { missionId: prevAttempt.mission_id, taskId: prevAttempt.task_id } : null
        const newScope = newAttempt ? { missionId: newAttempt.mission_id, taskId: newAttempt.task_id } : null
        if (!prevScope || !newScope) {
          throw storeFault('PARENT_NOT_FOUND', 409, 'supersedesId 的前后 Attempt 不存在，无法核对返工范围', { field: 'supersedesId' })
        }
        if (prevScope.missionId !== newScope.missionId || prevScope.taskId !== newScope.taskId) {
          throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'supersedesId 指向其他任务/ mission 的提交：返工只能在同一 (missionId, taskId) 内进行', {
            field: 'supersedesId',
            expected: newScope,
            actual: prevScope,
          })
        }
        if (prev.status !== 'submitted' && prev.status !== 'returned') {
          throw storeFault('SUPERSEDE_INVALID_STATUS', 409, `只有 submitted/returned 的提交可被返工替换，当前状态 ${prev.status}`, { currentStatus: prev.status })
        }
      }
      return
    }
    // review
    const sub = handle.prepare('SELECT * FROM submission WHERE submission_id=?').get(columns.submission_id)
    if (!sub) throw storeFault('PARENT_NOT_FOUND', 409, `submissionId ${columns.submission_id} 不存在`, { field: 'submissionId' })
    if (sub.mission_id !== columns.mission_id) {
      throw storeFault('REFERENCE_SCOPE_MISMATCH', 409, 'review 的 missionId 与所指 submission 不一致', { field: 'submissionId' })
    }
    const attempt = handle.prepare('SELECT session_ref FROM attempt WHERE attempt_id=?').get(sub.attempt_id)
    const submitter = sub.submitted_by ? JSON.parse(sub.submitted_by) : null
    const reviewer = payload.reviewerRef
    // V09-02 §1.9 rule: an independent review cannot be made by the same execution identity.
    if (reviewer?.sessionId && submitter?.sessionId && reviewer.sessionId === submitter.sessionId) {
      throw storeFault('REVIEWER_IS_SUBMITTER', 403, '审核者不能与该次提交的执行者相同（V09-02 §1.9 / 方案 §四.3）', {
        sessionId: reviewer.sessionId,
        attemptSession: attempt ? JSON.parse(attempt.session_ref ?? 'null') : null,
      })
    }
  }

  function insert(kind, prepared, tx) {
    const meta = KIND_META[kind]
    const cols = prepared.columns
    const stamp = now()
    const columnNames = [...Object.keys(cols), 'revision', 'created_at', 'updated_at', 'source', 'data_version', 'request_id', 'status', 'payload']
    const values = [
      ...Object.values(cols),
      1,
      stamp,
      stamp,
      prepared.base.source,
      DATA_VERSION,
      prepared.base.requestId,
      cols.status,
      canonicalize(prepared.payload),
    ]
    const placeholders = columnNames.map(() => '?').join(',')
    const handle = tx ?? connect()
    handle
      .prepare(`INSERT INTO ${meta.table} (${columnNames.join(',')}) VALUES (${placeholders})`)
      .run(...values)
  }

  const store = {
    root,
    dbPath,
    schemaVersion: RELATION_SCHEMA_VERSION,
    dataVersion: DATA_VERSION,
    resolver,

    /** WAL is enabled on the live connection (verified, not assumed). */
    journalMode() {
      if (corrupt) return { journalMode: null, wal: false, degraded: true, reason: 'STORE_CORRUPT' }
      try {
        return { journalMode: connect().prepare('PRAGMA journal_mode').get().journal_mode, wal: true, degraded: false, reason: null }
      } catch (err) {
        return { journalMode: null, wal: false, degraded: true, reason: err.code ?? 'STORE_UNREADABLE' }
      }
    },

    /** Is the on-disk file currently unreadable as a database? */
    inspect() {
      const exists = existsSync(dbPath)
      const bytes = exists ? statSync(dbPath).size : 0
      return { path: dbPath, exists, bytes, corrupt: corrupt !== null, corruptInfo: corrupt, closed }
    },

    linkTask(missionId, taskId) {
      resolver.requireMission(missionId)
      const key = taskKey(missionId, taskId)
      return write((handle) => {
        const existing = handle.prepare('SELECT 1 AS ok FROM mission_task WHERE mission_id=? AND task_id=?').get(missionId, taskId)
        if (existing) return { missionId, taskId, key, created: false }
        handle.prepare('INSERT INTO mission_task (mission_id, task_id, created_at) VALUES (?,?,?)').run(missionId, taskId, now())
        return { missionId, taskId, key, created: true }
      })
    },

    tasksFor(missionId) {
      return connect().prepare('SELECT task_id FROM mission_task WHERE mission_id=? ORDER BY task_id').all(missionId).map((r) => r.task_id)
    },

    /**
     * P3-002 / D-1: register a plan version reference.
     *
     * A plan reference is the ONLY thing an `attempt.plan_version_id` may point at. It is a
     * read-only snapshot of a source plan (or a manually declared plan) — it never writes
     * P0 and it never fabricates a plan that does not exist.
     *
     * Idempotency: re-registering the same planVersionId with the same content is a no-op
     * (returns `created:false`); re-registering it with DIFFERENT content is a 409
     * (a plan version is immutable — a content change means a NEW planVersionId).
     *
     * @param {object} input
     */
    registerPlanReference(input) {
      resolver.requireMission(need(input?.missionId, 'MISSION_REQUIRED', 'plan_reference 必须带 missionId'))
      const prepared = normalisePlanReference(input)
      const cols = prepared.columns
      return write((handle) => {
        const existing = handle.prepare('SELECT * FROM plan_reference WHERE mission_id=? AND plan_version_id=?').get(cols.mission_id, cols.plan_version_id)
        if (existing) {
          const same = existing.revision === cols.revision
            && existing.content_hash === cols.content_hash
            && existing.confirmation_status === cols.confirmation_status
            && (existing.confirmation_evidence_ref ?? null) === (cols.confirmation_evidence_ref ?? null)
          if (!same) {
            throw storeFault('PLAN_REFERENCE_CONFLICT', 409, `planVersionId ${cols.plan_version_id} 已登记且内容不同；计划版本不可改写，内容变更须使用新的 planVersionId`, {
              planVersionId: cols.plan_version_id,
              field: 'planVersionId',
            })
          }
          return { created: false, planReference: planReferenceToRecord(existing) }
        }
        const stamp = now()
        handle.prepare(
          `INSERT INTO plan_reference (plan_version_id, mission_id, revision, content_hash, confirmation_status,
             confirmation_evidence_ref, confirmation_unknown_reason, supersedes_plan_version_id, source, data_version, created_at)
           VALUES (?,?,?,?,?,?,?,?,?,?,?)`,
        ).run(
          cols.plan_version_id,
          cols.mission_id,
          cols.revision,
          cols.content_hash,
          cols.confirmation_status,
          cols.confirmation_evidence_ref,
          cols.confirmation_unknown_reason,
          cols.supersedes_plan_version_id,
          String(input?.source ?? 'relation-store'),
          DATA_VERSION,
          stamp,
        )
        const row = handle.prepare('SELECT * FROM plan_reference WHERE mission_id=? AND plan_version_id=?').get(cols.mission_id, cols.plan_version_id)
        if (!row) throw storeFault('STORE_WRITE_LOST', 503, '写入后读不到 plan_reference；拒绝静默丢失数据')
        return { created: true, planReference: planReferenceToRecord(row) }
      })
    },

    /**
     * Read one plan reference. The plan version id is scoped to a mission, so the mission
     * is required: the same id string may legitimately exist under two missions.
     */
    getPlanReference(planVersionId, missionId) {
      if (missionId === undefined || missionId === null) {
        throw storeFault('MISSION_REQUIRED', 400, 'getPlanReference 必须带 missionId（planVersionId 在 mission 范围内唯一）')
      }
      const row = connect().prepare('SELECT * FROM plan_reference WHERE mission_id=? AND plan_version_id=?').get(String(missionId), String(planVersionId))
      if (!row) throw storeFault('NOT_FOUND', 404, `plan_reference ${planVersionId} 在 mission ${missionId} 下不存在`, { planVersionId, missionId })
      return planReferenceToRecord(row)
    },

    /** List plan references. `missionId` is required unless `all:true`. */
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
        if (!filter.missionId) throw storeFault('FILTER_REQUIRED', 400, 'listPlanReferences 必须带 missionId（或用 all:true 显式全量）')
      }
      const sql = `SELECT * FROM plan_reference${where.length ? ` WHERE ${where.join(' AND ')}` : ''} ORDER BY created_at ASC, plan_version_id ASC`
      return connect().prepare(sql).all(...params).map(planReferenceToRecord)
    },

    /**
     * Create one record. Idempotent per requestId.
     * @returns {{created: boolean, record: object, idempotent: boolean}}
     */
    create(kind, input) {
      if (!KINDS.includes(kind)) throw storeFault('KIND_UNKNOWN', 400, `未知对象类型 ${kind}`)
      const prepared = normaliseCreate(kind, input, resolver)
      const fingerprint = sha256Hex(`${kind}\u0000${canonicalize(prepared.base.fingerprintBasis)}`)
      return write((tx) => {
        const prior = idempotency(kind, prepared.base, fingerprint)
        if (prior.hit) return { created: false, record: prior.hit, idempotent: true }
        if (kind === 'assignment') {
          const existing = tx.prepare('SELECT 1 AS ok FROM mission_task WHERE mission_id=? AND task_id=?').get(prepared.columns.mission_id, prepared.columns.task_id)
          if (!existing) tx.prepare('INSERT INTO mission_task (mission_id, task_id, created_at) VALUES (?,?,?)').run(prepared.columns.mission_id, prepared.columns.task_id, now())
        }
        validateParents(kind, prepared.columns, prepared.payload, tx)
        insert(kind, prepared, tx)
        const row = tx.prepare(`SELECT * FROM ${KIND_META[kind].table} WHERE ${KIND_META[kind].idColumn} = ?`).get(prepared.id)
        if (!row) throw storeFault('STORE_WRITE_LOST', 503, `写入后读不到 ${kind} ${prepared.id}；拒绝静默丢失数据`)
        return { created: true, record: rowToRecord(kind, row), idempotent: false }
      })
    },

    /** Read one record by id. */
    get(kind, id) {
      if (!KINDS.includes(kind)) throw storeFault('KIND_UNKNOWN', 400, `未知对象类型 ${kind}`)
      const meta = KIND_META[kind]
      const row = connect().prepare(`SELECT * FROM ${meta.table} WHERE ${meta.idColumn} = ?`).get(id)
      if (!row) throw storeFault('NOT_FOUND', 404, `${kind} ${id} 不存在`, { kind, id })
      return rowToRecord(kind, row)
    },

    /** Read by requestId (used by idempotent retries and by the future route layer). */
    getByRequestId(kind, requestId) {
      if (!KINDS.includes(kind)) throw storeFault('KIND_UNKNOWN', 400, `未知对象类型 ${kind}`)
      const row = findRequest(kind, requestId)
      return row ? rowToRecord(kind, row) : null
    },

    /**
     * List records. Filters: missionId (required unless `all`), taskId, assignmentId,
     * attemptId, submissionId, status, planVersionId.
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

    /**
     * Update a record with optimistic concurrency (T2-05).
     *
     * @param {'assignment'|'attempt'|'submission'|'review'} kind
     * @param {string} id
     * @param {{expectedRevision: number, patch: object, requestId?: string}} input
     */
    update(kind, id, input = {}) {
      if (!KINDS.includes(kind)) throw storeFault('KIND_UNKNOWN', 400, `未知对象类型 ${kind}`)
      const meta = KIND_META[kind]
      const expectedRevision = input.expectedRevision
      if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) {
        throw storeFault('EXPECTED_REVISION_REQUIRED', 400, 'update 必须带整数 expectedRevision（V09-04 T2-05：禁止 last-write-wins）')
      }
      const patch = input.patch
      if (!patch || typeof patch !== 'object' || Array.isArray(patch)) throw storeFault('PATCH_REQUIRED', 400, 'update 必须给 patch 对象')
      return write((tx) => {
        const row = tx.prepare(`SELECT * FROM ${meta.table} WHERE ${meta.idColumn} = ?`).get(id)
        if (!row) throw storeFault('NOT_FOUND', 404, `${kind} ${id} 不存在`, { kind, id })
        if (row.revision !== expectedRevision) {
          throw storeFault('REVISION_CONFLICT', 409, `修订冲突：期望 revision=${expectedRevision}，当前 revision=${row.revision}`, {
            kind,
            id,
            expectedRevision,
            currentRevision: row.revision,
            currentStatus: row.status,
          })
        }
        const current = rowToRecord(kind, row)
        const nextPayload = applyPatch(kind, current, patch)
        const nextStatus = statusFromPatch(kind, current, patch)
        assertTransition(kind, current.status, nextStatus)
        if (nextStatus !== current.status) nextPayload[statusField(kind)] = nextStatus
        const stamp = now()
        const updatedPayload = canonicalize(nextPayload)
        tx.prepare(`UPDATE ${meta.table} SET revision = revision + 1, updated_at = ?, status = ?, payload = ? WHERE ${meta.idColumn} = ? AND revision = ?`)
          .run(stamp, nextStatus, updatedPayload, id, expectedRevision)
        const written = tx.prepare(`SELECT * FROM ${meta.table} WHERE ${meta.idColumn} = ?`).get(id)
        if (!written) throw storeFault('STORE_WRITE_LOST', 503, `更新后读不到 ${kind} ${id}；拒绝静默丢失数据`)
        return { record: rowToRecord(kind, written), previousRevision: expectedRevision }
      })
    },

    /** Row counts per table (evidence helper for tests / reports). */
    counts() {
      const handle = connect()
      const out = {}
      for (const kind of KINDS) out[kind] = handle.prepare(`SELECT COUNT(*) AS n FROM ${KIND_META[kind].table}`).get().n
      out.missionTask = handle.prepare('SELECT COUNT(*) AS n FROM mission_task').get().n
      out.planReference = handle.prepare('SELECT COUNT(*) AS n FROM plan_reference').get().n
      return out
    },

    /**
     * Write-back-free health probe. Never mutates.
     * @returns {{ok: boolean, code?: string, corruptPath?: string}}
     */
    probe() {
      try {
        connect().prepare('SELECT COUNT(*) AS n FROM assignment').get()
        return { ok: true }
      } catch (err) {
        return { ok: false, code: err.code ?? 'STORE_UNREADABLE', corruptPath: err.code === 'STORE_CORRUPT' ? dbPath : undefined }
      }
    },

    /**
     * T2-13: back a corrupted file up before any write, then rebuild a fresh schema.
     * Refuses (409) when the backup itself fails — the corrupt bytes are never lost.
     *
     * @returns {{backupPath: string, bytes: number}}
     */
    recoverCorrupt() {
      if (!corrupt) {
        if (!existsSync(dbPath)) return { backupPath: null, bytes: 0, recovered: false }
        if (!corruptedNow()) throw storeFault('STORE_NOT_CORRUPT', 409, '关系库当前未损坏，无需恢复')
      }
      const bytes = existsSync(dbPath) ? statSync(dbPath).size : 0
      const stamp = corruptStamp()
      const backupPath = `${dbPath}.corrupt-${stamp}`
      try {
        backupCorrupt(dbPath, backupPath)
        const verify = readSnapshotBytes(backupPath)
        if (!verify || verify.length !== bytes) throw new Error(`备份字节数不一致（期望 ${bytes}）`)
      } catch (err) {
        throw storeFault('STORE_CORRUPT_BACKUP_FAILED', 409, `损坏的关系库无法备份（${backupPath}），拒绝写入: ${err.message}`, {
          backupPath,
          corruptPath: dbPath,
        })
      }
      // Only after a verified backup: drop the unreadable bytes and rebuild.
      if (db) {
        try {
          db.close()
        } catch {
          /* ignore */
        }
        db = null
      }
      unlinkSync(dbPath)
      corrupt = null
      connect()
      return { backupPath, bytes, recovered: true }
    },

    close() {
      if (db) {
        try {
          db.exec('PRAGMA wal_checkpoint(TRUNCATE)')
        } catch {
          /* checkpoint is best effort */
        }
        try {
          db.close()
        } catch {
          /* ignore */
        }
        db = null
      }
      closed = true
    },
  }

  return store
}

/**
 * Project a `plan_reference` row into the shape callers read. The `unknown` field is kept
 * paired with its reason code — a null reason with a non-null unknown status is refused
 * at registration time, never silently produced here.
 */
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

/**
 * Project a stored payload back to the fields a caller actually supplies, so a retry can be
 * compared with the request that created the row. The server-generated id is excluded and
 * every other key keeps the exact shape the caller-side basis uses.
 */
function fingerprintBasisOf(kind, payload) {
  const out = {}
  const idKey = KIND_META[kind].idKey
  const keys = Object.keys(payload).sort()
  for (let i = 0; i < keys.length; i += 1) {
    const key = keys[i]
    if (key === idKey) continue
    out[key] = payload[key]
  }
  return out
}

function statusField(kind) {
  return { assignment: 'assignmentStatus', attempt: 'executionStatus', submission: 'submissionStatus', review: 'verdict' }[kind]
}

/** Copy immutable fields and apply the (small, typed) patch surface per kind. */
function applyPatch(kind, current, patch) {
  const next = structuredClone(current.payload)
  const immutable = new Set(['assignmentId', 'attemptId', 'submissionId', 'reviewId', 'missionId', 'taskId', 'createdAt', 'revision'])
  for (const key of Object.keys(patch)) {
    if (immutable.has(key)) throw storeFault('FIELD_IMMUTABLE', 400, `${kind}.${key} 不可修改（身份字段不可覆盖）`)
  }
  if (kind === 'assignment') {
    if (patch.roleId !== undefined) {
      throw storeFault('FIELD_IMMUTABLE', 400, 'roleId 不可就地修改：换角色必须产生新 Assignment（V09-02 §1.6）')
    }
    if (patch.executorRef !== undefined) throw storeFault('FIELD_IMMUTABLE', 400, 'executorRef 不可就地修改：换人必须产生新 Assignment（V09-04 T2-09）')
    if (patch.note !== undefined) next.note = String(patch.note)
  } else if (kind === 'attempt') {
    for (const key of ['assignmentId', 'planVersionId', 'previousAttemptId', 'previousAttempt']) {
      if (patch[key] !== undefined) {
        throw storeFault('FIELD_IMMUTABLE', 400, `attempt.${key} 不可修改：重试/改计划必须产生新 Attempt（V09-04 T2-08/T2-09）`)
      }
    }
    if (patch.sessionRef !== undefined) next.sessionRef = optionalRef(patch.sessionRef, 'sessionRef')
    if (patch.modelRoute !== undefined) next.modelRoute = normaliseModelRoute(patch.modelRoute)
    // P3-001 §2.1: an attempt that is `unknown` MUST carry a paired reason code; a
    // determined status may not keep a stale one. The reason code is part of the
    // payload, so it must survive the patch round-trip.
    if (patch.executionUnknownReason !== undefined) {
      if (patch.executionUnknownReason === null) next.executionUnknownReason = null
      else {
        const reason = String(patch.executionUnknownReason)
        if (reason.trim() === '') {
          throw storeFault('UNKNOWN_REASON_REQUIRED', 400, 'executionUnknownReason 不得是空串；未知必须附带非空原因码', { field: 'executionUnknownReason' })
        }
        next.executionUnknownReason = reason
      }
    }
    if (patch.actualModel !== undefined) next.actualModel = patch.actualModel === null ? null : String(patch.actualModel)
    if (patch.actualModelUnknownReason !== undefined) {
      if (patch.actualModelUnknownReason === null) next.actualModelUnknownReason = null
      else {
        const reason = String(patch.actualModelUnknownReason)
        if (reason.trim() === '') {
          throw storeFault('UNKNOWN_REASON_REQUIRED', 400, 'actualModelUnknownReason 不得是空串；未知必须附带非空原因码', { field: 'actualModelUnknownReason' })
        }
        next.actualModelUnknownReason = reason
      }
    }
    // An `unknown` execution status without a reason code is never acceptable.
    const wantedExecution = patch.status ?? patch.executionStatus
    if (wantedExecution === 'unknown' && (next.executionUnknownReason === undefined || next.executionUnknownReason === null)) {
      throw storeFault('UNKNOWN_REASON_REQUIRED', 400, 'attempt 进入 unknown 必须附带 executionUnknownReason', { field: 'executionUnknownReason' })
    }
  } else if (kind === 'submission') {
    for (const key of ['attemptId', 'supersedesId']) {
      if (patch[key] !== undefined) throw storeFault('FIELD_IMMUTABLE', 400, `submission.${key} 不可修改：返工必须产生新 Submission（V09-04 T3-06）`)
    }
    if (patch.summary !== undefined) next.summary = String(patch.summary)
    if (patch.artifactRefs !== undefined) next.artifactRefs = stringArray(patch.artifactRefs, 'ARTIFACT_REFS_INVALID', 'artifactRefs')
    if (patch.verificationEvidence !== undefined) {
      next.verificationEvidence = stringArray(patch.verificationEvidence, 'EVIDENCE_INVALID', 'verificationEvidence')
    }
  } else if (kind === 'review') {
    for (const key of ['submissionId', 'reviewerRef']) {
      if (patch[key] !== undefined) throw storeFault('FIELD_IMMUTABLE', 400, `review.${key} 不可修改：审核对象与审核者不可改写（V09-02 §1.9）`)
    }
    if (patch.findings !== undefined) next.findings = normaliseFindings(patch.findings)
  }
  return next
}

function normaliseFindings(findings) {
  if (!Array.isArray(findings)) throw storeFault('FINDING_INVALID', 400, 'findings 必须是数组')
  return findings.map((f, i) => {
    if (!f || typeof f !== 'object') throw storeFault('FINDING_INVALID', 400, `findings[${i}] 必须是对象`)
    const severity = f.severity ?? 'medium'
    if (!SEVERITY.includes(severity)) throw storeFault('FINDING_INVALID', 400, `findings[${i}].severity 必须是 ${SEVERITY.join('/')}`)
    return {
      id: need(f.id ?? `f${i + 1}`, 'FINDING_INVALID', `findings[${i}].id`),
      severity,
      problem: need(f.problem, 'FINDING_INVALID', `findings[${i}].problem`),
      ...(f.requiredFix === undefined ? {} : { requiredFix: String(f.requiredFix) }),
      resolved: f.resolved === true,
    }
  })
}

function statusFromPatch(kind, current, patch) {
  const field = statusField(kind)
  const wanted = patch.status ?? patch[field]
  if (wanted === undefined) return current.status
  if (!STATUS[kind].includes(wanted)) {
    throw storeFault('STATUS_INVALID', 400, `${kind} 状态必须是 ${STATUS[kind].join('/')}，收到 ${wanted}`)
  }
  return wanted
}

/** Legal transitions only (V09-02 §5.2 + V09-04 T2-08/T2-09/T3-06). */
const TRANSITIONS = Object.freeze({
  assignment: { assigned: ['revoked', 'superseded'], revoked: [], superseded: [] },
  attempt: {
    // `created` may be closed directly (e.g. a submission made outside a tracked delivery
    // lifecycle); it can never return to an active state afterwards.
    created: ['delivering', 'running', 'failed', 'cancelled', 'unknown', 'ended'],
    delivering: ['accepted', 'running', 'failed', 'cancelled', 'unknown', 'ended'],
    accepted: ['running', 'ended', 'failed', 'cancelled', 'unknown'],
    running: ['ended', 'failed', 'cancelled', 'unknown'],
    // terminal states are frozen: history must not be rewritten
    ended: [],
    failed: [],
    cancelled: [],
    unknown: ['running', 'ended', 'failed', 'cancelled'],
  },
  submission: { submitted: ['accepted', 'returned', 'superseded'], accepted: [], returned: ['superseded'], superseded: [] },
  review: { pending: ['approved', 'rejected'], approved: [], rejected: [] },
})

function assertTransition(kind, from, to) {
  if (from === to) return
  const legal = TRANSITIONS[kind][from]
  if (!legal || !legal.includes(to)) {
    throw storeFault('STATUS_TRANSITION_INVALID', 409, `${kind} 不允许 ${from} -> ${to}`, { kind, from, to })
  }
}

// Re-exported for tests that need to assert path-guard behaviour without opening a store.
export const __internal = Object.freeze({ guardDbPath, PARENTS, TRANSITIONS, SEVERITY, KIND_META, fingerprintBasisOf })