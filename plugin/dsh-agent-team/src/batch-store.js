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
    bumpRevision(batchId, at) {
      open().prepare('UPDATE batches SET revision = revision + 1 WHERE batch_id=?').run(batchId)
      return this.getBatch(batchId).revision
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
  }
  return store
}
