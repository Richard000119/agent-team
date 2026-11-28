import { createRequire } from 'node:module'
import { mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'

// 契约 §2：批次存储是控制根下的独立 SQLite 文件。同库写入意图、业务对象与审计事件
// 使用事务和唯一约束。
//
// node:sqlite 通过 createRequire 惰性加载：宿主若运行在更旧的 Node 上，这里只让批次
// 动作返回 STORAGE_UNAVAILABLE，绝不在插件 import 阶段炸掉整个包。
let DatabaseSync = null
try {
  ({ DatabaseSync } = createRequire(import.meta.url)('node:sqlite'))
} catch {
  DatabaseSync = null
}

export const BATCH_SCHEMA_VERSION = 1
export const BATCH_STORE_KIND = 'batch-traceability'

/** 契约 §6 规定的批次存储路径。 */
export function batchStorePath(controlRoot) {
  return join(controlRoot, '.agent-team-manager', 'batch-traceability', 'batches.sqlite3')
}

const SCHEMA = [
  `CREATE TABLE IF NOT EXISTS meta(
     key TEXT PRIMARY KEY,
     value TEXT NOT NULL)`,
  // §2 Batch
  `CREATE TABLE IF NOT EXISTS batches(
     batch_id TEXT PRIMARY KEY,
     schema_version INTEGER NOT NULL,
     title TEXT NOT NULL,
     source_workspace_id TEXT NOT NULL,
     creator_subject TEXT NOT NULL,
     creator_kind TEXT NOT NULL,
     created_at TEXT NOT NULL,
     revision INTEGER NOT NULL,
     state TEXT NOT NULL DEFAULT 'open',
     closed_at TEXT,
     close_decision TEXT)`,
  // §2 Target：唯一 (batchId,targetId)
  `CREATE TABLE IF NOT EXISTS targets(
     batch_id TEXT NOT NULL,
     target_id TEXT NOT NULL,
     workspace_id TEXT NOT NULL,
     display_name TEXT,
     commander_binding_id TEXT,
     commander_revision INTEGER,
     binding_state TEXT NOT NULL,
     binding_note TEXT,
     created_at TEXT NOT NULL,
     PRIMARY KEY(batch_id, target_id))`,
  // §2 Operation：每个权威存储内 (action,requestId) 唯一
  `CREATE TABLE IF NOT EXISTS operations(
     action TEXT NOT NULL,
     request_id TEXT NOT NULL,
     subject TEXT NOT NULL,
     fingerprint TEXT NOT NULL,
     batch_id TEXT,
     target_id TEXT,
     stage TEXT NOT NULL,
     result_ref TEXT,
     error_code TEXT,
     error_message TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     PRIMARY KEY(action, request_id))`,
  // §2 Dispatch attempt：唯一 (batchId,targetId,attemptNo)；每条 Command 最多属于一个批次目标
  `CREATE TABLE IF NOT EXISTS attempts(
     batch_id TEXT NOT NULL,
     target_id TEXT NOT NULL,
     attempt_no INTEGER NOT NULL,
     workspace_id TEXT NOT NULL,
     operation_id TEXT NOT NULL,
     fingerprint TEXT NOT NULL,
     status TEXT NOT NULL,
     command_id TEXT,
     dispatch_error_code TEXT,
     dispatch_error_message TEXT,
     reserved_at TEXT NOT NULL,
     updated_at TEXT NOT NULL,
     PRIMARY KEY(batch_id, target_id, attempt_no),
     UNIQUE(workspace_id, operation_id))`,
  // §5.2 每目标只允许一个未结算投递尝试
  `CREATE UNIQUE INDEX IF NOT EXISTS attempts_one_unsettled
     ON attempts(batch_id, target_id)
     WHERE status IN ('reserved','dispatched','unknown')`,
  // §6 历史补关联：只记引用，不触发派发
  `CREATE TABLE IF NOT EXISTS dispatch_links(
     batch_id TEXT NOT NULL,
     target_id TEXT NOT NULL,
     link_id TEXT NOT NULL,
     workspace_id TEXT NOT NULL,
     operation_id TEXT NOT NULL,
     source TEXT NOT NULL,
     original_request_id TEXT,
     reason TEXT,
     subject TEXT NOT NULL,
     created_at TEXT NOT NULL,
     PRIMARY KEY(batch_id, target_id),
     UNIQUE(workspace_id, operation_id))`,
  `CREATE TABLE IF NOT EXISTS associations(
    batch_id TEXT NOT NULL,
    target_id TEXT NOT NULL,
    intent TEXT NOT NULL,
    result TEXT,
    PRIMARY KEY(batch_id,target_id),
    FOREIGN KEY(batch_id,target_id) REFERENCES targets(batch_id,target_id)
  )`,
  `CREATE TABLE IF NOT EXISTS audit(
     event_id TEXT PRIMARY KEY,
     batch_id TEXT,
     target_id TEXT,
     action TEXT NOT NULL,
     subject TEXT NOT NULL,
     request_id TEXT,
     stage TEXT,
     detail TEXT,
     at TEXT NOT NULL)`,
  // §7.1 过渡身份来源：owner 登记受信主体（P0-4 修订新增，只增不改）
  `CREATE TABLE IF NOT EXISTS principals(
     principal_key TEXT PRIMARY KEY,
     label TEXT NOT NULL,
     workspace_id TEXT,
     roles TEXT NOT NULL,
     identity_source TEXT NOT NULL,
     registered_by TEXT NOT NULL,
     session_id TEXT,
     revision INTEGER NOT NULL,
     revoked_at TEXT,
     revoke_reason TEXT,
     note TEXT,
     created_at TEXT NOT NULL,
     updated_at TEXT NOT NULL)`,
  // §5.5 提交：不可变证据版本，同一目标按 seq 递增
  `CREATE TABLE IF NOT EXISTS submissions(
     submission_id TEXT PRIMARY KEY,
     batch_id TEXT NOT NULL,
     target_id TEXT NOT NULL,
     seq INTEGER NOT NULL,
     task_ref TEXT NOT NULL,
     summary TEXT NOT NULL,
     manifest TEXT NOT NULL,
     manifest_hash TEXT NOT NULL,
     location TEXT,
     principal_key TEXT NOT NULL,
     identity_source TEXT NOT NULL,
     independence_verified INTEGER NOT NULL,
     subject TEXT NOT NULL,
     session_id TEXT,
     created_at TEXT NOT NULL,
     request_id TEXT NOT NULL,
     UNIQUE(batch_id, target_id, seq))`,
  // 审核必须对准当前提交与证据哈希；同一提交只允许一次通过
  `CREATE TABLE IF NOT EXISTS reviews(
     review_id TEXT PRIMARY KEY,
     batch_id TEXT NOT NULL,
     target_id TEXT NOT NULL,
     submission_id TEXT NOT NULL,
     decision TEXT NOT NULL,
     feedback TEXT,
     manifest_hash TEXT NOT NULL,
     principal_key TEXT NOT NULL,
     identity_source TEXT NOT NULL,
     independence_verified INTEGER NOT NULL,
     subject TEXT NOT NULL,
     session_id TEXT,
     created_at TEXT NOT NULL,
     request_id TEXT NOT NULL)`,
  `CREATE UNIQUE INDEX IF NOT EXISTS reviews_one_approved
     ON reviews(batch_id, target_id, submission_id)
     WHERE decision = 'approved'`,
  // §3 回报：每个 (batch,target,submission,reportRevision) 至多一条正式回报
  `CREATE TABLE IF NOT EXISTS reports(
     report_id TEXT PRIMARY KEY,
     batch_id TEXT NOT NULL,
     target_id TEXT NOT NULL,
     submission_id TEXT NOT NULL,
     review_id TEXT NOT NULL,
     report_revision INTEGER NOT NULL,
     parent_report_id TEXT,
     report_path TEXT NOT NULL,
     report_hash TEXT NOT NULL,
     leftovers TEXT,
     principal_key TEXT NOT NULL,
     identity_source TEXT NOT NULL,
     subject TEXT NOT NULL,
     created_at TEXT NOT NULL,
     request_id TEXT NOT NULL,
     UNIQUE(batch_id, target_id, submission_id, report_revision))`,
  // §3 豁免：总指挥或授权 owner 显式批准，记录理由、范围、主体、时间。
  // 每个目标最多一条有效豁免；撤销后另记新行（scope 不同），保留历史。
  `CREATE TABLE IF NOT EXISTS waivers(
     batch_id TEXT NOT NULL,
     target_id TEXT NOT NULL,
     reason TEXT NOT NULL,
     scope TEXT NOT NULL,
     subject TEXT NOT NULL,
     pending_operation_id TEXT,
     created_at TEXT NOT NULL,
     PRIMARY KEY(batch_id, target_id))`,
]

const ROWS = {
  batch: row => ({
    batchId: row.batch_id,
    schemaVersion: row.schema_version,
    title: row.title,
    sourceWorkspaceId: row.source_workspace_id,
    creatorSubject: row.creator_subject,
    creatorKind: row.creator_kind,
    createdAt: row.created_at,
    revision: row.revision,
    state: row.state,
    closedAt: row.closed_at,
    closeDecision: row.close_decision,
  }),
  target: row => ({
    batchId: row.batch_id,
    targetId: row.target_id,
    workspaceId: row.workspace_id,
    displayName: row.display_name,
    commanderBindingId: row.commander_binding_id,
    commanderRevision: row.commander_revision,
    bindingState: row.binding_state,
    bindingNote: row.binding_note,
    createdAt: row.created_at,
  }),
  waiver: row => ({
    batchId: row.batch_id,
    targetId: row.target_id,
    reason: row.reason,
    scope: row.scope,
    subject: row.subject,
    pendingOperationId: row.pending_operation_id,
    createdAt: row.created_at,
  }),
  operation: row => ({
    action: row.action,
    requestId: row.request_id,
    subject: row.subject,
    fingerprint: row.fingerprint,
    batchId: row.batch_id,
    targetId: row.target_id,
    stage: row.stage,
    resultRef: row.result_ref,
    errorCode: row.error_code,
    errorMessage: row.error_message,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }),
  attempt: row => ({
    batchId: row.batch_id,
    targetId: row.target_id,
    attemptNo: row.attempt_no,
    workspaceId: row.workspace_id,
    operationId: row.operation_id,
    fingerprint: row.fingerprint,
    status: row.status,
    commandId: row.command_id,
    dispatchErrorCode: row.dispatch_error_code,
    dispatchErrorMessage: row.dispatch_error_message,
    reservedAt: row.reserved_at,
    updatedAt: row.updated_at,
  }),
  link: row => ({
    batchId: row.batch_id,
    targetId: row.target_id,
    linkId: row.link_id,
    workspaceId: row.workspace_id,
    operationId: row.operation_id,
    source: row.source,
    originalRequestId: row.original_request_id,
    reason: row.reason,
    subject: row.subject,
    createdAt: row.created_at,
  }),
  principal: row => ({
    principalKey: row.principal_key,
    label: row.label,
    workspaceId: row.workspace_id,
    roles: JSON.parse(row.roles),
    identitySource: row.identity_source,
    registeredBy: row.registered_by,
    sessionId: row.session_id ?? null,
    revision: row.revision,
    revokedAt: row.revoked_at,
    revokeReason: row.revoke_reason,
    note: row.note,
    createdAt: row.created_at,
    updatedAt: row.updated_at,
  }),
  submission: row => ({
    submissionId: row.submission_id,
    batchId: row.batch_id,
    targetId: row.target_id,
    seq: row.seq,
    taskRef: JSON.parse(row.task_ref),
    summary: row.summary,
    manifest: JSON.parse(row.manifest),
    manifestHash: row.manifest_hash,
    location: row.location,
    principalKey: row.principal_key,
    identitySource: row.identity_source,
    independenceVerified: row.independence_verified === 1,
    subject: row.subject,
    sessionId: row.session_id,
    createdAt: row.created_at,
    requestId: row.request_id,
  }),
  review: row => ({
    reviewId: row.review_id,
    batchId: row.batch_id,
    targetId: row.target_id,
    submissionId: row.submission_id,
    decision: row.decision,
    feedback: row.feedback,
    manifestHash: row.manifest_hash,
    principalKey: row.principal_key,
    identitySource: row.identity_source,
    independenceVerified: row.independence_verified === 1,
    subject: row.subject,
    sessionId: row.session_id,
    createdAt: row.created_at,
    requestId: row.request_id,
  }),
  report: row => ({
    reportId: row.report_id,
    batchId: row.batch_id,
    targetId: row.target_id,
    submissionId: row.submission_id,
    reviewId: row.review_id,
    reportRevision: row.report_revision,
    parentReportId: row.parent_report_id,
    reportPath: row.report_path,
    reportHash: row.report_hash,
    leftovers: row.leftovers ? JSON.parse(row.leftovers) : null,
    principalKey: row.principal_key,
    identitySource: row.identity_source,
    subject: row.subject,
    createdAt: row.created_at,
    requestId: row.request_id,
  }),
}

/** 未结算的投递尝试状态：这些状态下同一目标不允许再开新尝试（契约 §5.2）。 */
export const UNSETTLED_ATTEMPT_STATUSES = ['reserved', 'dispatched', 'unknown']

export function createBatchStore({ controlRoot, file } = {}) {
  const path = file ?? batchStorePath(controlRoot)
  let db = null

  function open() {
    if (db) return db
    if (!DatabaseSync) {
      throw Object.assign(Error('批次存储不可用：当前运行时缺少 node:sqlite'), { code: 'STORAGE_UNAVAILABLE', status: 503 })
    }
    mkdirSync(dirname(path), { recursive: true })
    db = new DatabaseSync(path)
    db.exec('PRAGMA journal_mode = WAL')
    db.exec('PRAGMA foreign_keys = ON')
    for (const statement of SCHEMA) db.exec(statement)
    // 旧库升级：principals 在 rc.55 之前没有 session_id 列（只增列，不改既有数据）。
    // 索引必须排在 ALTER 之后，否则旧形状的库一打开就 no such column（B-5）。
    const columns = db.prepare('PRAGMA table_info(principals)').all().map(row => row.name)
    if (!columns.includes('session_id')) db.exec('ALTER TABLE principals ADD COLUMN session_id TEXT')
    db.exec('CREATE INDEX IF NOT EXISTS principals_session ON principals(session_id)')
    db.prepare('INSERT OR IGNORE INTO meta(key,value) VALUES(?,?)').run('schemaVersion', String(BATCH_SCHEMA_VERSION))
    db.prepare('INSERT OR IGNORE INTO meta(key,value) VALUES(?,?)').run('storeKind', BATCH_STORE_KIND)
    return db
  }

  /** 单一写事务：意图 + 业务对象 + 审计事件一起提交（契约 §2）。 */
  function tx(run) {
    const handle = open()
    handle.exec('BEGIN IMMEDIATE')
    try {
      const result = run(handle)
      handle.exec('COMMIT')
      return result
    } catch (error) {
      try { handle.exec('ROLLBACK') } catch { /* 回滚失败时保留原始错误 */ }
      throw error
    }
  }

  const store = {
    path,
    get kind() { return BATCH_STORE_KIND },
    open,
    close() { if (db) { db.close(); db = null } },
    tx,

    // ---- Batch ----
    insertBatch(batch) {
      open().prepare(`INSERT INTO batches(batch_id,schema_version,title,source_workspace_id,creator_subject,creator_kind,created_at,revision,state)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(
        batch.batchId, batch.schemaVersion, batch.title, batch.sourceWorkspaceId,
        batch.creatorSubject, batch.creatorKind, batch.createdAt, batch.revision, batch.state ?? 'open')
    },
    getBatch(batchId) {
      const row = open().prepare('SELECT * FROM batches WHERE batch_id=?').get(batchId)
      return row ? ROWS.batch(row) : null
    },
    /** 只读批次目录：新批次在前。可见性由服务层按调用方范围裁剪。 */
    listBatches() {
      return open().prepare('SELECT * FROM batches ORDER BY created_at DESC, batch_id DESC').all().map(ROWS.batch)
    },
    bumpRevision(batchId, at) {
      open().prepare('UPDATE batches SET revision = revision + 1 WHERE batch_id=?').run(batchId)
      return this.getBatch(batchId).revision
    },
    /** 关批：同一事务内由调用方补齐每目标决定后落库（契约 §3）。 */
    closeBatch(batchId, decision, closedAt) {
      open().prepare("UPDATE batches SET state='closed', closed_at=?, close_decision=?, revision = revision + 1 WHERE batch_id=?")
        .run(closedAt, decision === null ? null : JSON.stringify(decision), batchId)
      return this.getBatch(batchId)
    },

    // ---- Waiver（§3 豁免）----
    upsertWaiver(waiver) {
      open().prepare(`INSERT INTO waivers(batch_id,target_id,reason,scope,subject,pending_operation_id,created_at)
        VALUES(?,?,?,?,?,?,?)
        ON CONFLICT(batch_id,target_id) DO UPDATE SET
          reason=excluded.reason, scope=excluded.scope, subject=excluded.subject,
          pending_operation_id=excluded.pending_operation_id, created_at=excluded.created_at`).run(
        waiver.batchId, waiver.targetId, waiver.reason, waiver.scope, waiver.subject,
        waiver.pendingOperationId ?? null, waiver.createdAt)
    },
    getWaiver(batchId, targetId) {
      const row = open().prepare('SELECT * FROM waivers WHERE batch_id=? AND target_id=?').get(batchId, targetId)
      return row ? ROWS.waiver(row) : null
    },
    listWaivers(batchId) {
      return open().prepare('SELECT * FROM waivers WHERE batch_id=? ORDER BY target_id').all(batchId).map(ROWS.waiver)
    },
    deleteWaiver(batchId, targetId) {
      open().prepare('DELETE FROM waivers WHERE batch_id=? AND target_id=?').run(batchId, targetId)
    },

    // ---- Target ----
    insertTarget(target) {
      open().prepare(`INSERT INTO targets(batch_id,target_id,workspace_id,display_name,commander_binding_id,commander_revision,binding_state,binding_note,created_at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(
        target.batchId, target.targetId, target.workspaceId, target.displayName ?? null,
        target.commanderBindingId ?? null, target.commanderRevision ?? null,
        target.bindingState, target.bindingNote ?? null, target.createdAt)
    },
    listTargets(batchId) {
      return open().prepare('SELECT * FROM targets WHERE batch_id=? ORDER BY target_id').all(batchId).map(ROWS.target)
    },
    getTarget(batchId, targetId) {
      const row = open().prepare('SELECT * FROM targets WHERE batch_id=? AND target_id=?').get(batchId, targetId)
      return row ? ROWS.target(row) : null
    },

    // ---- Operation ----
    insertOperation(operation) {
      open().prepare(`INSERT INTO operations(action,request_id,subject,fingerprint,batch_id,target_id,stage,result_ref,error_code,error_message,created_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        operation.action, operation.requestId, operation.subject, operation.fingerprint,
        operation.batchId ?? null, operation.targetId ?? null, operation.stage,
        operation.resultRef ?? null, operation.errorCode ?? null, operation.errorMessage ?? null,
        operation.createdAt, operation.updatedAt)
    },
    updateOperation(operation) {
      open().prepare(`UPDATE operations SET stage=?, result_ref=?, error_code=?, error_message=?, updated_at=?
        WHERE action=? AND request_id=?`).run(
        operation.stage, operation.resultRef ?? null, operation.errorCode ?? null, operation.errorMessage ?? null,
        operation.updatedAt, operation.action, operation.requestId)
    },
    getOperation(action, requestId) {
      const row = open().prepare('SELECT * FROM operations WHERE action=? AND request_id=?').get(action, requestId)
      return row ? ROWS.operation(row) : null
    },
    findOperationByResult(resultRef) {
      const row = open().prepare('SELECT * FROM operations WHERE result_ref=?').get(resultRef)
      return row ? ROWS.operation(row) : null
    },

    // ---- Dispatch attempt ----
    nextAttemptNo(batchId, targetId) {
      const row = open().prepare('SELECT MAX(attempt_no) AS n FROM attempts WHERE batch_id=? AND target_id=?').get(batchId, targetId)
      return Number(row?.n ?? 0) + 1
    },
    insertAttempt(attempt) {
      open().prepare(`INSERT INTO attempts(batch_id,target_id,attempt_no,workspace_id,operation_id,fingerprint,status,command_id,dispatch_error_code,dispatch_error_message,reserved_at,updated_at)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        attempt.batchId, attempt.targetId, attempt.attemptNo, attempt.workspaceId, attempt.operationId,
        attempt.fingerprint, attempt.status, attempt.commandId ?? null,
        attempt.dispatchErrorCode ?? null, attempt.dispatchErrorMessage ?? null,
        attempt.reservedAt, attempt.updatedAt)
    },
    updateAttempt(attempt) {
      open().prepare(`UPDATE attempts SET status=?, command_id=?, dispatch_error_code=?, dispatch_error_message=?, updated_at=?
        WHERE batch_id=? AND target_id=? AND attempt_no=?`).run(
        attempt.status, attempt.commandId ?? null, attempt.dispatchErrorCode ?? null,
        attempt.dispatchErrorMessage ?? null, attempt.updatedAt,
        attempt.batchId, attempt.targetId, attempt.attemptNo)
    },
    getAttempt(batchId, targetId, attemptNo) {
      const row = open().prepare('SELECT * FROM attempts WHERE batch_id=? AND target_id=? AND attempt_no=?').get(batchId, targetId, attemptNo)
      return row ? ROWS.attempt(row) : null
    },
    listAttempts(batchId, targetId) {
      const sql = targetId
        ? 'SELECT * FROM attempts WHERE batch_id=? AND target_id=? ORDER BY attempt_no'
        : 'SELECT * FROM attempts WHERE batch_id=? ORDER BY target_id, attempt_no'
      return open().prepare(sql).all(...(targetId ? [batchId, targetId] : [batchId])).map(ROWS.attempt)
    },
    findUnsettledAttempt(batchId, targetId) {
      const placeholders = UNSETTLED_ATTEMPT_STATUSES.map(() => '?').join(',')
      const row = open().prepare(`SELECT * FROM attempts WHERE batch_id=? AND target_id=? AND status IN (${placeholders}) ORDER BY attempt_no DESC LIMIT 1`)
        .get(batchId, targetId, ...UNSETTLED_ATTEMPT_STATUSES)
      return row ? ROWS.attempt(row) : null
    },
    findAttemptByOperation(operationId) {
      const row = open().prepare('SELECT * FROM attempts WHERE operation_id=?').get(operationId)
      return row ? ROWS.attempt(row) : null
    },
    findAttemptByWorkspaceOperation(workspaceId, operationId) {
      const row = open().prepare('SELECT * FROM attempts WHERE workspace_id=? AND operation_id=?').get(workspaceId, operationId)
      return row ? ROWS.attempt(row) : null
    },

    // ---- 历史补关联 ----
    insertDispatchLink(link) {
      open().prepare(`INSERT INTO dispatch_links(batch_id,target_id,link_id,workspace_id,operation_id,source,original_request_id,reason,subject,created_at)
        VALUES(?,?,?,?,?,?,?,?,?,?)`).run(
        link.batchId, link.targetId, link.linkId, link.workspaceId, link.operationId,
        link.source, link.originalRequestId ?? null, link.reason ?? null, link.subject, link.createdAt)
    },
    getDispatchLink(batchId, targetId) {
      const row = open().prepare('SELECT * FROM dispatch_links WHERE batch_id=? AND target_id=?').get(batchId, targetId)
      return row ? ROWS.link(row) : null
    },
    findDispatchLinkByOperation(workspaceId, operationId) {
      const row = open().prepare('SELECT * FROM dispatch_links WHERE workspace_id=? AND operation_id=?').get(workspaceId, operationId)
      return row ? ROWS.link(row) : null
    },

    getAssociation(batchId, targetId) {
      const row = open().prepare('SELECT intent,result FROM associations WHERE batch_id=? AND target_id=?').get(batchId, targetId)
      return row ? { intent: JSON.parse(row.intent), result: row.result ? JSON.parse(row.result) : null } : null
    },
    insertAssociationIntent(batchId, targetId, intent) {
      open().prepare('INSERT INTO associations(batch_id,target_id,intent) VALUES(?,?,?)').run(batchId, targetId, JSON.stringify(intent))
    },
    listPendingAssociations() {
      return open().prepare('SELECT batch_id, target_id FROM associations WHERE result IS NULL').all()
        .map(row => ({ batchId: row.batch_id, targetId: row.target_id }))
    },
    finishAssociation(batchId, targetId, result) {
      return open().prepare('UPDATE associations SET result=? WHERE batch_id=? AND target_id=? AND result IS NULL')
        .run(JSON.stringify(result), batchId, targetId).changes === 1
    },

    // ---- 审计 ----
    insertAudit(event) {
      open().prepare(`INSERT INTO audit(event_id,batch_id,target_id,action,subject,request_id,stage,detail,at)
        VALUES(?,?,?,?,?,?,?,?,?)`).run(
        event.eventId, event.batchId ?? null, event.targetId ?? null, event.action, event.subject,
        event.requestId ?? null, event.stage ?? null,
        event.detail ? JSON.stringify(event.detail) : null, event.at)
    },
    listAudit(batchId) {
      return open().prepare('SELECT * FROM audit WHERE batch_id=? ORDER BY at, event_id').all(batchId)
        .map(row => ({
          eventId: row.event_id, batchId: row.batch_id, targetId: row.target_id, action: row.action,
          subject: row.subject, requestId: row.request_id, stage: row.stage,
          detail: row.detail ? JSON.parse(row.detail) : null, at: row.at,
        }))
    },

    // ---- 受信主体（§7.1）----
    upsertPrincipal(principal) {
      const existing = this.getPrincipal(principal.principalKey)
      if (!existing) {
        open().prepare(`INSERT INTO principals(principal_key,label,workspace_id,roles,identity_source,registered_by,session_id,revision,note,created_at,updated_at)
          VALUES(?,?,?,?,?,?,?,?,?,?,?)`).run(
          principal.principalKey, principal.label, principal.workspaceId ?? null,
          JSON.stringify(principal.roles), principal.identitySource, principal.registeredBy,
          principal.sessionId ?? null, 1, principal.note ?? null, principal.at, principal.at)
        return this.getPrincipal(principal.principalKey)
      }
      open().prepare(`UPDATE principals SET label=?, workspace_id=?, roles=?, identity_source=?, registered_by=?,
          session_id=?, revision=revision+1, note=?, revoked_at=NULL, revoke_reason=NULL, updated_at=? WHERE principal_key=?`).run(
        principal.label, principal.workspaceId ?? null, JSON.stringify(principal.roles),
        principal.identitySource, principal.registeredBy, principal.sessionId ?? existing.sessionId ?? null,
        principal.note ?? null, principal.at, principal.principalKey)
      return this.getPrincipal(principal.principalKey)
    },
    getPrincipal(principalKey) {
      const row = open().prepare('SELECT * FROM principals WHERE principal_key=?').get(principalKey)
      return row ? ROWS.principal(row) : null
    },
    /** 会话绑定查询：同一主体换会话仍归一到同一 principalKey（契约 §7.1）。 */
    getPrincipalBySession(sessionId) {
      if (!sessionId) return null
      const row = open().prepare('SELECT * FROM principals WHERE session_id=? AND revoked_at IS NULL ORDER BY updated_at DESC LIMIT 1').get(sessionId)
      return row ? ROWS.principal(row) : null
    },
    findPrincipalBoundToSession(sessionId, exceptKey) {
      if (!sessionId) return null
      const row = open().prepare('SELECT * FROM principals WHERE session_id=? AND revoked_at IS NULL AND principal_key<>? LIMIT 1')
        .get(sessionId, exceptKey ?? '')
      return row ? ROWS.principal(row) : null
    },
    listPrincipals() {
      return open().prepare('SELECT * FROM principals ORDER BY principal_key').all().map(ROWS.principal)
    },
    revokePrincipal(principalKey, { at, reason, subject }) {
      const changed = open().prepare(`UPDATE principals SET revoked_at=?, revoke_reason=?, updated_at=?
        WHERE principal_key=? AND revoked_at IS NULL`).run(at, reason ?? null, at, principalKey).changes
      if (changed !== 1) return null
      return ROWS.principal(open().prepare('SELECT * FROM principals WHERE principal_key=?').get(principalKey))
    },

    // ---- 提交（§5.5）----
    nextSubmissionSeq(batchId, targetId) {
      const row = open().prepare('SELECT MAX(seq) AS n FROM submissions WHERE batch_id=? AND target_id=?').get(batchId, targetId)
      return Number(row?.n ?? 0) + 1
    },
    insertSubmission(submission) {
      open().prepare(`INSERT INTO submissions(submission_id,batch_id,target_id,seq,task_ref,summary,manifest,manifest_hash,location,
          principal_key,identity_source,independence_verified,subject,session_id,created_at,request_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        submission.submissionId, submission.batchId, submission.targetId, submission.seq,
        JSON.stringify(submission.taskRef), submission.summary, JSON.stringify(submission.manifest),
        submission.manifestHash, submission.location ?? null, submission.principalKey,
        submission.identitySource, submission.independenceVerified ? 1 : 0,
        submission.subject, submission.sessionId ?? null, submission.createdAt, submission.requestId)
    },
    getSubmission(submissionId) {
      const row = open().prepare('SELECT * FROM submissions WHERE submission_id=?').get(submissionId)
      return row ? ROWS.submission(row) : null
    },
    listSubmissions(batchId, targetId) {
      return open().prepare('SELECT * FROM submissions WHERE batch_id=? AND target_id=? ORDER BY seq').all(batchId, targetId)
        .map(ROWS.submission)
    },
    latestSubmission(batchId, targetId) {
      const row = open().prepare('SELECT * FROM submissions WHERE batch_id=? AND target_id=? ORDER BY seq DESC LIMIT 1').get(batchId, targetId)
      return row ? ROWS.submission(row) : null
    },

    // ---- 审核 ----
    insertReview(review) {
      open().prepare(`INSERT INTO reviews(review_id,batch_id,target_id,submission_id,decision,feedback,manifest_hash,
          principal_key,identity_source,independence_verified,subject,session_id,created_at,request_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        review.reviewId, review.batchId, review.targetId, review.submissionId, review.decision,
        review.feedback ?? null, review.manifestHash, review.principalKey, review.identitySource,
        review.independenceVerified ? 1 : 0, review.subject, review.sessionId ?? null,
        review.createdAt, review.requestId)
    },
    getReview(reviewId) {
      const row = open().prepare('SELECT * FROM reviews WHERE review_id=?').get(reviewId)
      return row ? ROWS.review(row) : null
    },
    listReviews(batchId, targetId) {
      return open().prepare('SELECT * FROM reviews WHERE batch_id=? AND target_id=? ORDER BY created_at, review_id')
        .all(batchId, targetId).map(ROWS.review)
    },
    latestReview(batchId, targetId) {
      const row = open().prepare('SELECT * FROM reviews WHERE batch_id=? AND target_id=? ORDER BY created_at DESC, review_id DESC LIMIT 1')
        .get(batchId, targetId)
      return row ? ROWS.review(row) : null
    },

    // ---- 回报 ----
    insertReport(report) {
      open().prepare(`INSERT INTO reports(report_id,batch_id,target_id,submission_id,review_id,report_revision,parent_report_id,
          report_path,report_hash,leftovers,principal_key,identity_source,subject,created_at,request_id)
        VALUES(?,?,?,?,?,?,?,?,?,?,?,?,?,?,?)`).run(
        report.reportId, report.batchId, report.targetId, report.submissionId, report.reviewId,
        report.reportRevision, report.parentReportId ?? null, report.reportPath, report.reportHash,
        report.leftovers ? JSON.stringify(report.leftovers) : null, report.principalKey,
        report.identitySource, report.subject, report.createdAt, report.requestId)
    },
    getReport(reportId) {
      const row = open().prepare('SELECT * FROM reports WHERE report_id=?').get(reportId)
      return row ? ROWS.report(row) : null
    },
    findReportByVersion(batchId, targetId, submissionId, reportRevision) {
      const row = open().prepare(`SELECT * FROM reports WHERE batch_id=? AND target_id=? AND submission_id=? AND report_revision=?`)
        .get(batchId, targetId, submissionId, reportRevision)
      return row ? ROWS.report(row) : null
    },
    listReports(batchId, targetId) {
      return open().prepare('SELECT * FROM reports WHERE batch_id=? AND target_id=? ORDER BY report_revision')
        .all(batchId, targetId).map(ROWS.report)
    },
    /** 回报按提交版本隔离：跨版本不继承上一版的回报与父版本（契约 §3）。 */
    latestReport(batchId, targetId, submissionId) {
      const row = open().prepare(`SELECT * FROM reports WHERE batch_id=? AND target_id=? AND submission_id=?
        ORDER BY report_revision DESC LIMIT 1`).get(batchId, targetId, submissionId)
      return row ? ROWS.report(row) : null
    },
  }
  return store
}
