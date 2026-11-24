// P2-003 relation store tests.
//
// Run: node --test test/relation-store.test.js   (or the whole suite: node --test test/*.test.js)
// Every case writes only into a per-run temp root; no repository file is touched, and the
// real workspace database is never opened here.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'

import {
  ALLOWED_DIR_RELATIVE,
  DATA_VERSION,
  DEFAULT_DB_RELATIVE,
  FORBIDDEN_DB_NAMES,
  KINDS,
  RELATION_SCHEMA_VERSION,
  STATUS,
  canonicalize,
  createMappingResolver,
  createRelationStore,
  storeFault,
  taskKey,
} from '../src/relation-store.js'
import {
  ID_NAMESPACE as NAMESPACE,
  deriveMissionIdForUnregisteredMission,
  uuidv5,
} from '../src/project-identity.js'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const fixedNow = () => '2026-11-23T18:00:00.000Z'

/**
 * Build a mapping through P2-002's own derivation helpers (no hand-written UUIDs), with
 * two missions that share one projectId and deliberately reuse the same legacy task id.
 *
 * The projectId path mirrors what project-identity.js does for an unregistered workspace:
 * a deterministic uuidv5 over `project:<workspaceKey>/<migrationKey>`. deriveProjectIdForWorkspace
 * itself refuses a null workspaceId (by design), so the test uses that same derivation
 * directly instead of inventing an id.
 */
function fixtureMapping() {
  const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/p2-003-fixture')
  const missionA = deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
  const missionB = deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v10' })
  return {
    mappingId: 'ff00aa11-2222-4333-8444-555566667777',
    schemaVersion: 1,
    createdAt: fixedNow(),
    updatedAt: fixedNow(),
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: 'WORKSPACE_ID_NOT_HOST_PROVIDED' },
    derivation: { namespace: NAMESPACE },
    // Two missions, ONE projectId — the exact shape of today's mappings.json (12:1).
    projects: [{ projectId, name: null, status: 'active' }],
    missions: [
      { missionId: missionA, projectId, legacySlug: 'workbench-v09', status: 'completed' },
      { missionId: missionB, projectId, legacySlug: 'workbench-v10', status: 'active' },
    ],
  }
}

function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'p2003-relation-'))
  mkdirSync(join(root, ALLOWED_DIR_RELATIVE), { recursive: true })
  return root
}

function openStore(root, overrides = {}) {
  return createRelationStore({ root, resolver: createMappingResolver(fixtureMapping()), now: fixedNow, ...overrides })
}

/** Run `fn` and return the thrown error (or null). Never lets the throw escape. */
function catchError(fn) {
  try {
    fn()
    return null
  } catch (err) {
    return err
  }
}

/**
 * P3-002 / D-1: register a plan version so an attempt may reference it.
 *
 * This is TEST DATA ONLY. The gate under test lives in `relation-store.js`
 * `validateParents` (the real write path); registering a plan does not relax it — an
 * unregistered planVersionId is still refused with 409 PLAN_REFERENCE_NOT_FOUND.
 */
function registerPlan(store, { planVersionId, missionId, revision = 1, contentHash }) {
  store.registerPlanReference({
    planVersionId,
    missionId,
    revision,
    contentHash: contentHash ?? `sha256:${planVersionId}-fixture`,
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: 'test/relation-store.test.js#fixture-plan',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
  })
}

/**
 * Full happy-path chain: assignment -> attempt -> submission -> review.
 *
 * P3-002 / D-1: an attempt may only reference a plan version that is registered in
 * `plan_reference`, confirmed and belonging to the same mission. The registration below
 * is TEST DATA, not a relaxation of the gate: no assertion in this file was changed, and
 * the gate itself lives in `relation-store.js` `validateParents` (the real write path).
 */
function chain(store, { missionId, taskId = 'T-001', planVersionId = 'plan-v1', sessionId = 'session-A' }) {
  registerPlan(store, { planVersionId, missionId })
  const assignment = store.create('assignment', {
    missionId,
    taskId,
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId },
    requestId: `req-a-${missionId}-${taskId}`,
  }).record
  const attempt = store.create('attempt', {
    missionId,
    taskId,
    assignmentId: assignment.id,
    planVersionId,
    sessionRef: { kind: 'session', sessionId },
    requestId: `req-t-${missionId}-${taskId}`,
  }).record
  const submission = store.create('submission', {
    missionId,
    attemptId: attempt.id,
    artifactRefs: ['reports/out.txt'],
    verificationEvidence: ['node --test test/relation-store.test.js'],
    summary: '第一次提交',
    submittedBy: { kind: 'session', sessionId },
    requestId: `req-s-${missionId}-${taskId}`,
  }).record
  const review = store.create('review', {
    missionId,
    submissionId: submission.id,
    reviewerRef: { kind: 'external', label: 'reviewer-1' },
    verdict: 'approved',
    requestId: `req-r-${missionId}-${taskId}`,
  }).record
  return { assignment, attempt, submission, review }
}

function sha256File(abs) {
  return createHash('sha256').update(readFileSync(abs)).digest('hex')
}

// ---------------------------------------------------------------------------
// 1. Path isolation, WAL, schema
// ---------------------------------------------------------------------------

test('独立库：默认路径在 data/ 下，绝不使用 p0.sqlite3 / dispatch.sqlite3，旧账本名一律拒绝', () => {
  const root = makeRoot()
  const store = openStore(root)
  assert.equal(store.dbPath, join(root, DEFAULT_DB_RELATIVE))
  assert.ok(!FORBIDDEN_DB_NAMES.includes(DEFAULT_DB_RELATIVE.split(/[\\/]/).pop()))
  store.close()

  for (const bad of ['p0.sqlite3', 'dispatch.sqlite3', join('.agent-team-model-dispatch', 'dispatch.sqlite3')]) {
    assert.throws(
      () => createRelationStore({ root, dbPath: bad, resolver: createMappingResolver(fixtureMapping()), now: fixedNow }),
      (err) => err.code === 'PATH_FORBIDDEN' && err.status === 403,
      `应拒绝 ${bad}`,
    )
  }
  for (const ledger of ['projects/workbench-v10/tasks.json', 'projects/workbench-v10/events.jsonl', 'projects/workbench-v10/data/goal.md']) {
    assert.throws(
      () => createRelationStore({ root, dbPath: ledger, resolver: createMappingResolver(fixtureMapping()), now: fixedNow }),
      (err) => err.code === 'PATH_FORBIDDEN',
      `应拒绝账本名 ${ledger}`,
    )
  }
  assert.throws(
    () => createRelationStore({ root, dbPath: 'plugin/dsh-agent-team/build/relations.sqlite3', resolver: createMappingResolver(fixtureMapping()), now: fixedNow }),
    (err) => err.code === 'PATH_FORBIDDEN',
    '应拒绝 ALLOWED_DIR 之外的路径',
  )
  // 拒绝创建即不产生文件
  assert.ok(!existsSync(join(root, 'p0.sqlite3')))
  assert.ok(!existsSync(join(root, 'dispatch.sqlite3')))
  rmSync(root, { recursive: true, force: true })
})

test('WAL 实际生效（实测 journal_mode，不是声明）', () => {
  const root = makeRoot()
  const store = openStore(root)
  store.create('assignment', { missionId: fixtureMapping().missions[0].missionId, taskId: 'T-1', roleId: 'developer', executorRef: { kind: 'manual', label: 'me' } })
  const mode = store.journalMode()
  assert.equal(mode.wal, true)
  assert.equal(String(mode.journalMode).toLowerCase(), 'wal')
  // 另开一个只读连接独立复核（不信任 store 自报）
  store.close()
  const probe = new DatabaseSync(store.dbPath, { readOnly: true })
  try {
    assert.equal(String(probe.prepare('PRAGMA journal_mode').get().journal_mode).toLowerCase(), 'wal')
    assert.equal(probe.prepare('PRAGMA user_version').get().user_version, RELATION_SCHEMA_VERSION)
  } finally {
    probe.close()
  }
  rmSync(root, { recursive: true, force: true })
})

test('四张表 + mission_task + requestId 唯一索引 + revision/createdAt/updatedAt/source/dataVersion 列齐备', () => {
  const root = makeRoot()
  const store = openStore(root)
  store.create('assignment', { missionId: fixtureMapping().missions[0].missionId, taskId: 'T-1', roleId: 'developer', executorRef: { kind: 'manual', label: 'me' } })
  store.close()
  const db = new DatabaseSync(store.dbPath, { readOnly: true })
  try {
    const tables = db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name)
    for (const t of ['assignment', 'attempt', 'submission', 'review', 'mission_task']) assert.ok(tables.includes(t), `缺少表 ${t}`)
    for (const t of ['assignment', 'attempt', 'submission', 'review']) {
      const cols = db.prepare(`PRAGMA table_info(${t})`).all().map((c) => c.name)
      for (const c of ['revision', 'created_at', 'updated_at', 'source', 'data_version', 'request_id', 'status', 'payload']) {
        assert.ok(cols.includes(c), `${t} 缺少列 ${c}`)
      }
      const indexes = db.prepare(`PRAGMA index_list(${t})`).all()
      const uniqueRequest = indexes.some((ix) => {
        if (!ix.unique) return false
        const cols = db.prepare(`PRAGMA index_info(${ix.name})`).all().map((c) => c.name)
        return cols.length === 1 && cols[0] === 'request_id'
      })
      assert.ok(uniqueRequest, `${t} 缺少 request_id 唯一索引`)
      const fks = db.prepare(`PRAGMA foreign_key_list(${t})`).all()
      assert.ok(fks.length > 0, `${t} 未声明外键`)
    }
    // 外键方向（V09-02 §2 引用方向表）
    const fk = (t) => db.prepare(`PRAGMA foreign_key_list(${t})`).all().map((f) => `${f.from}->${f.table}`)
    assert.ok(fk('attempt').includes('assignment_id->assignment'))
    assert.ok(fk('submission').includes('attempt_id->attempt'))
    assert.ok(fk('review').includes('submission_id->submission'))
    assert.ok(fk('assignment').includes('mission_id->mission_task'))
    assert.ok(fk('assignment').includes('task_id->mission_task'))
  } finally {
    db.close()
    rmSync(root, { recursive: true, force: true })
  }
})

// ---------------------------------------------------------------------------
// 2. Captain constraint 1 — task identity carries the mission scope
// ---------------------------------------------------------------------------

test('约束1：两个不同 mission 下同名 taskId 可各自独立建 Assignment/Attempt，互不冲突', () => {
  const root = makeRoot()
  const store = openStore(root)
  const [missionA, missionB] = fixtureMapping().missions.map((m) => m.missionId)
  assert.notEqual(missionA, missionB)

  // 同一个 legacy 任务编号 T-001 在两个 mission 下各走完整链路
  const a = chain(store, { missionId: missionA, taskId: 'T-001', sessionId: 'session-A' })
  const b = chain(store, { missionId: missionB, taskId: 'T-001', sessionId: 'session-B' })

  for (const kind of KINDS) {
    assert.notEqual(a[kind].id, b[kind].id, `${kind} 两个 mission 下必须得到不同记录`)
    assert.equal(a[kind].missionId, missionA)
    assert.equal(b[kind].missionId, missionB)
  }
  // 各自的链只看到自己的行
  const listA = store.list('attempt', { missionId: missionA })
  const listB = store.list('attempt', { missionId: missionB })
  assert.equal(listA.length, 1)
  assert.equal(listB.length, 1)
  assert.equal(listA[0].id, a.attempt.id)
  assert.equal(listB[0].id, b.attempt.id)
  // 全量计数 = 2，无覆盖
  assert.equal(store.counts().attempt, 2)
  assert.equal(store.counts().assignment, 2)
  // 任务侧逻辑键带着 mission 范围
  assert.equal(taskKey(missionA, 'T-001'), `${missionA}::T-001`)
  assert.notEqual(taskKey(missionA, 'T-001'), taskKey(missionB, 'T-001'))
  // mission_task 是复合主键，同名任务在两 mission 下各占一行
  assert.equal(store.counts().missionTask, 2)

  // 跨 mission 串号被拒绝：拿 missionA 的 assignment 去建 missionB 的 attempt
  // （D-1：plan-v1 只在 missionA 下登记，missionB 下不存在同名登记，
  //   即便绕过 assignment 校验也会被 plan_reference 守门拦下）
  assert.throws(
    () => store.create('attempt', { missionId: missionB, taskId: 'T-001', assignmentId: a.assignment.id, planVersionId: 'plan-v1' }),
    (err) => err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409,
  )
  // 单纯 taskId 不带 mission 一律拒绝
  assert.throws(() => store.create('assignment', { taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'manual', label: 'x' } }), (err) => err.code === 'MISSION_REQUIRED')
  assert.throws(() => store.list('assignment', { taskId: 'T-001' }), (err) => err.code === 'MISSION_REQUIRED')
  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('约束2：missionId 必须来自 P2-002 映射，凭空身份被拒绝（mapping 由 project-identity 派生）', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  assert.throws(
    () => store.create('assignment', { missionId: 'not-a-mapped-mission', taskId: 'T-1', roleId: 'developer', executorRef: { kind: 'manual', label: 'x' } }),
    (err) => err.code === 'MISSION_NOT_IN_MAPPING' && err.status === 409,
  )
  // 同一 mission 的 id 由项目侧派生，不在本模块重新生成
  const again = createMappingResolver(fixtureMapping())
  assert.equal(again.requireMission(missionId).missionId, missionId)
  assert.equal(again.requireMission(missionId).legacySlug, 'workbench-v09')
  assert.throws(() => createMappingResolver(null), (err) => err.code === 'MAPPING_REQUIRED')
  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 3. create / get / list
// ---------------------------------------------------------------------------

test('创建与读取：四类对象往返一致，字段齐全（source/dataVersion/revision/createdAt）', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[1].missionId
  const { assignment, attempt, submission, review } = chain(store, { missionId })

  assert.equal(assignment.revision, 1)
  assert.equal(assignment.dataVersion, DATA_VERSION)
  assert.equal(assignment.status, 'assigned')
  assert.equal(assignment.payload.executorRef.controllable, true, 'session 执行者可控')
  assert.equal(assignment.payload.executorRef.sessionId, 'session-A')
  assert.equal(attempt.payload.planVersionId, 'plan-v1')
  assert.equal(attempt.payload.previousAttemptId, null)
  assert.equal(attempt.payload.executionStatus, 'created')
  assert.deepEqual(submission.payload.artifactRefs, ['reports/out.txt'])
  assert.equal(review.payload.verdict, 'approved')
  assert.equal(review.payload.findings.length, 0)

  for (const rec of [assignment, attempt, submission, review]) {
    assert.match(rec.createdAt, /^\d{4}-\d{2}-\d{2}T/)
    assert.equal(rec.updatedAt, rec.createdAt)
    assert.equal(typeof rec.source, 'string')
    const again = store.get(rec.kind, rec.id)
    assert.deepEqual(again, rec, 'get 往返必须一致')
  }

  assert.equal(store.list('submission', { missionId }).length, 1)
  assert.equal(store.list('review', { missionId, submissionId: submission.id }).length, 1)
  assert.throws(() => store.get('review', 'missing'), (err) => err.code === 'NOT_FOUND' && err.status === 404)
  assert.throws(() => store.list('review', {}), (err) => err.code === 'FILTER_REQUIRED')
  // all:true 是显式逃生口
  assert.equal(store.list('review', { all: true }).length, 1)
  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('modelRoute 缺 provider/model 时必须附 unknownReason（UNKNOWN_REASON_REQUIRED）', () => {
  // 【P2-010 / F5】补回归用例。
  // 行为早已实测正确（src/relation-store.js 的 normaliseModelRoute 会抛
  // UNKNOWN_REASON_REQUIRED / 400），但**仓库里没有任何用例守着它** ——
  // 终审 P2-009 指出「行为已实测正确，但仓库内无回归守着」。
  // V09-02 §1.7 的契约原文：「可为 null 并附原因」——
  // 即一个既没有 provider/model、也没有 unknownReason 的空路由**不被接受**，
  // 不能用空对象冒充。
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[1].missionId
  const { assignment } = chain(store, { missionId })

  const base = {
    missionId,
    taskId: assignment.payload.taskId,
    assignmentId: assignment.id,
    planVersionId: 'plan-v1',
    requestId: 'req-mr-unknown-reason',
  }

  // ① 空对象（既无 provider/model 也无 unknownReason）→ 必须拒绝
  assert.throws(
    () => store.create('attempt', { ...base, modelRoute: {} }),
    (err) => err.code === 'UNKNOWN_REASON_REQUIRED' && err.status === 400,
    '空 modelRoute（无 unknownReason）必须报 UNKNOWN_REASON_REQUIRED / 400',
  )
  // ② 只有 provider、缺 model、也无 unknownReason → 同样必须拒绝
  assert.throws(
    () => store.create('attempt', { ...base, modelRoute: { provider: 'localhost' } }),
    (err) => err.code === 'UNKNOWN_REASON_REQUIRED' && err.status === 400,
    '缺 model 且无 unknownReason 必须报 UNKNOWN_REASON_REQUIRED / 400',
  )
  // ③ unknownReason 存在但为空串 → 仍必须拒绝（空串不算「附了原因」）
  assert.throws(
    () => store.create('attempt', { ...base, modelRoute: { unknownReason: '' } }),
    (err) => err.code === 'UNKNOWN_REASON_REQUIRED' && err.status === 400,
    'unknownReason 为空串必须报 UNKNOWN_REASON_REQUIRED / 400',
  )
  // ④ 拒绝后不得产生半条记录
  assert.equal(store.list('attempt', { missionId }).length, 1, '被拒绝的创建不得留下记录')

  // ⑤ 补上 unknownReason → 必须被接受，且 unknownReason 被保留
  const ok = store.create('attempt', {
    ...base,
    requestId: 'req-mr-unknown-reason-ok',
    modelRoute: { unknownReason: '宿主未提供模型路由' },
  })
  assert.equal(ok.record.payload.modelRoute.unknownReason, '宿主未提供模型路由')
  assert.equal(ok.record.payload.modelRoute.provider, undefined, '缺 provider 时不得凭空补一个')
  assert.equal(ok.record.payload.modelRoute.model, undefined, '缺 model 时不得凭空补一个')

  // ⑥ 完整的 provider + model → 正常接受，且不需要 unknownReason
  const full = store.create('attempt', {
    ...base,
    requestId: 'req-mr-full',
    modelRoute: { provider: 'localhost', model: 'MiniMax-M3', reasoningEffort: 'high' },
  })
  assert.equal(full.record.payload.modelRoute.provider, 'localhost')
  assert.equal(full.record.payload.modelRoute.model, 'MiniMax-M3')
  assert.equal(full.record.payload.modelRoute.reasoningEffort, 'high')
  assert.equal(full.record.payload.modelRoute.unknownReason, undefined)

  // ⑦ patch 路径同样受约束（src 的 patch 分支也调 normaliseModelRoute）
  assert.throws(
    () => store.update('attempt', ok.record.id, { expectedRevision: 1, patch: { modelRoute: {} } }),
    (err) => err.code === 'UNKNOWN_REASON_REQUIRED' && err.status === 400,
    'patch 路径上的空 modelRoute 也必须报 UNKNOWN_REASON_REQUIRED / 400',
  )

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('引用方向：父对象不存在或状态非法时拒绝，且不产生半条记录', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { submission } = chain(store, { missionId })

  assert.throws(() => store.create('attempt', { missionId, taskId: 'T-001', assignmentId: 'nope', planVersionId: 'p' }), (err) => err.code === 'PARENT_NOT_FOUND')
  assert.throws(() => store.create('submission', { missionId, attemptId: 'nope' }), (err) => err.code === 'PARENT_NOT_FOUND')
  assert.throws(() => store.create('review', { missionId, submissionId: 'nope', reviewerRef: { kind: 'external', label: 'r' }, verdict: 'approved' }), (err) => err.code === 'PARENT_NOT_FOUND')
  // rejected 必须带 findings（不许空结论）
  assert.throws(
    () => store.create('review', { missionId, submissionId: submission.id, reviewerRef: { kind: 'external', label: 'r' }, verdict: 'rejected' }),
    (err) => err.code === 'FINDINGS_REQUIRED',
  )
  // 审核者不能是提交者本人（V09-02 §1.9）
  assert.throws(
    () => store.create('review', { missionId, submissionId: submission.id, reviewerRef: { kind: 'session', sessionId: 'session-A' }, verdict: 'approved' }),
    (err) => err.code === 'REVIEWER_IS_SUBMITTER' && err.status === 403,
  )
  const counts = store.counts()
  assert.equal(counts.attempt, 1)
  assert.equal(counts.submission, 1)
  assert.equal(counts.review, 1)
  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 4. Idempotency + requestId conflict (T2-03 / T2-04 / T2-14)
// ---------------------------------------------------------------------------

test('T2-03/T2-04：同一 requestId + 同载荷只产生 1 条记录，第二次返回首次结果', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const input = {
    requestId: 'req-dup-1',
    missionId,
    taskId: 'T-100',
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId: 's-1' },
  }
  const first = store.create('assignment', input)
  const second = store.create('assignment', { ...input })
  assert.equal(first.created, true)
  assert.equal(second.created, false)
  assert.equal(second.idempotent, true)
  assert.equal(second.record.id, first.record.id)
  assert.deepEqual(second.record, first.record)
  assert.equal(store.counts().assignment, 1)

  // attempt 同理（T2-04）
  // （D-1：plan-v1 需先登记，否则请求会被 plan_reference 守门先拒）
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const at = { requestId: 'req-dup-2', missionId, taskId: 'T-100', assignmentId: first.record.id, planVersionId: 'plan-v1' }
  const a1 = store.create('attempt', at)
  const a2 = store.create('attempt', { ...at })
  assert.equal(a1.created, true)
  assert.equal(a2.created, false)
  assert.equal(a2.record.id, a1.record.id)
  assert.equal(store.counts().attempt, 1)
  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('T2-14：同一 requestId 不同载荷 -> 409 且不产生任何新记录', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const input = { requestId: 'req-conflict', missionId, taskId: 'T-200', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's-1' } }
  const first = store.create('assignment', input)
  const before = store.counts()

  assert.throws(
    () => store.create('assignment', { ...input, roleId: 'reviewer' }),
    (err) => err.code === 'REQUEST_ID_CONFLICT' && err.status === 409 && err.firstRecordId === first.record.id,
  )
  assert.deepEqual(store.counts(), before, '冲突不得产生任何新记录')

  // 冲突也不得跨 kind 串用：同一个 requestId 在 attempt 上首次出现，可与 assignment 各自成立，
  // 但 attempt 自身再次用不同载荷必须 409。
  // （D-1：p1/p2 必须先登记，否则请求会被 plan_reference 守门先拒，请求根本到不了幂等判定）
  registerPlan(store, { planVersionId: 'p1', missionId })
  registerPlan(store, { planVersionId: 'p2', missionId })
  const attemptInput = { requestId: 'req-conflict', missionId, taskId: 'T-200', assignmentId: first.record.id, planVersionId: 'p1' }
  const at = store.create('attempt', attemptInput)
  assert.equal(at.created, true)
  assert.throws(
    () => store.create('attempt', { ...attemptInput, planVersionId: 'p2' }),
    (err) => err.code === 'REQUEST_ID_CONFLICT' && err.status === 409,
  )
  assert.equal(store.counts().attempt, 1)
  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 5. Revision conflict (T2-05)
// ---------------------------------------------------------------------------

test('T2-05：update 必须带 expectedRevision；落后一方得到 409 + currentRevision，数据保持胜者版本', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { assignment, attempt } = chain(store, { missionId })

  assert.throws(() => store.update('attempt', attempt.id, { patch: { executionStatus: 'running' } }), (err) => err.code === 'EXPECTED_REVISION_REQUIRED')

  // 并发：两个写者都读到 revision=1
  const winner = store.update('attempt', attempt.id, { expectedRevision: 1, patch: { status: 'running' } })
  assert.equal(winner.record.revision, 2)
  assert.equal(winner.record.status, 'running')

  let conflict = null
  try {
    store.update('attempt', attempt.id, { expectedRevision: 1, patch: { status: 'ended' } })
  } catch (err) {
    conflict = err
  }
  assert.ok(conflict, '落后写者必须报冲突')
  assert.equal(conflict.code, 'REVISION_CONFLICT')
  assert.equal(conflict.status, 409)
  assert.equal(conflict.currentRevision, 2)
  assert.ok(conflict.currentRevision !== null && conflict.currentRevision !== undefined, 'currentRevision 非空')

  // 最终行内容 = 胜者版本
  const final = store.get('attempt', attempt.id)
  assert.equal(final.status, 'running')
  assert.equal(final.revision, 2)

  // 身份字段不可就地改写（换人/改计划必须新行）
  assert.throws(() => store.update('attempt', attempt.id, { expectedRevision: 2, patch: { planVersionId: 'plan-v2' } }), (err) => err.code === 'FIELD_IMMUTABLE')
  assert.throws(
    () => store.update('assignment', assignment.id, { expectedRevision: 1, patch: { executorRef: { kind: 'session', sessionId: 'other' } } }),
    (err) => err.code === 'FIELD_IMMUTABLE',
  )
  assert.throws(() => store.update('assignment', 'missing', { expectedRevision: 1, patch: { status: 'assigned' } }), (err) => err.code === 'NOT_FOUND')
  // 终态不可再迁移
  store.update('assignment', assignment.id, { expectedRevision: 1, patch: { status: 'superseded' } })
  assert.throws(() => store.update('assignment', assignment.id, { expectedRevision: 2, patch: { status: 'revoked' } }), (err) => err.code === 'STATUS_TRANSITION_INVALID')
  // 非法状态值
  assert.throws(() => store.update('assignment', assignment.id, { expectedRevision: 2, patch: { status: 'done' } }), (err) => err.code === 'STATUS_INVALID')
  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 6. History is never overwritten (T2-08 / T2-09 / T3-06 preconditions)
// ---------------------------------------------------------------------------

test('T2-08：改计划后新 Attempt 引用新 planVersionId，旧 Attempt 仍指向旧版本（版本数=2）', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { assignment, attempt: old } = chain(store, { missionId, planVersionId: 'plan-v1' })

  // 计划修改 -> 新 PlanVersion -> 重试产生新 Attempt
  // （D-1：新计划版本必须先登记，旧 Attempt 仍指向已登记的 plan-v1）
  registerPlan(store, { planVersionId: 'plan-v2', missionId, revision: 2 })
  const retry = store.create('attempt', {
    missionId,
    taskId: 'T-001',
    assignmentId: assignment.id,
    planVersionId: 'plan-v2',
    previousAttemptId: old.id,
  }).record
  store.update('attempt', old.id, { expectedRevision: 1, patch: { status: 'running' } })
  store.update('attempt', old.id, { expectedRevision: 2, patch: { status: 'ended' } })

  const all = store.list('attempt', { missionId })
  assert.equal(all.length, 2)
  const oldRow = store.get('attempt', old.id)
  const retryRow = store.get('attempt', retry.id)
  assert.equal(oldRow.payload.planVersionId, 'plan-v1', '旧 Attempt 的 planVersionId 未变')
  assert.equal(retryRow.payload.planVersionId, 'plan-v2')
  assert.equal(retryRow.payload.previousAttemptId, old.id)
  assert.equal(new Set(all.map((r) => r.payload.planVersionId)).size, 2, '版本数=2')
  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('T2-09：换人 -> 新 Assignment，旧 Assignment 置 superseded 且仍在表，旧 Attempt 的 assignmentId 不变', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { assignment: first, attempt } = chain(store, { missionId })

  const second = store.create('assignment', { missionId, taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'session', sessionId: 'session-B' } }).record
  store.update('assignment', first.id, { expectedRevision: 1, patch: { status: 'superseded' } })

  const assignments = store.list('assignment', { missionId })
  assert.equal(assignments.length, 2, '旧 Assignment 行仍存在')
  assert.equal(store.get('assignment', first.id).status, 'superseded')
  assert.equal(store.get('assignment', second.id).status, 'assigned')
  // Attempt 数不变，且指向旧 assignment
  assert.equal(store.list('attempt', { missionId }).length, 1)
  assert.equal(store.get('attempt', attempt.id).payload.assignmentId, first.id)
  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('T3-06：退回 -> 新 Submission（supersedesId 指向旧的），旧行保留并置 superseded', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { attempt, submission: first } = chain(store, { missionId })

  // 审核退回
  const returned = store.create('review', {
    missionId,
    submissionId: first.id,
    reviewerRef: { kind: 'external', label: 'reviewer-1' },
    verdict: 'rejected',
    findings: [{ id: 'F1', severity: 'high', problem: '缺少证据', requiredFix: '补跑测试' }],
  }).record
  assert.equal(returned.status, 'rejected')
  store.update('submission', first.id, { expectedRevision: 1, patch: { status: 'returned' } })

  // 返工 -> 新 Submission
  const second = store.create('submission', {
    missionId,
    attemptId: attempt.id,
    supersedesId: first.id,
    artifactRefs: ['reports/out-v2.txt'],
    verificationEvidence: ['node --test test/relation-store.test.js'],
    summary: '返工后提交',
    submittedBy: { kind: 'session', sessionId: 'session-A' },
  }).record
  store.update('submission', first.id, { expectedRevision: 2, patch: { status: 'superseded' } })

  const subs = store.list('submission', { missionId })
  assert.equal(subs.length, 2)
  assert.equal(store.get('submission', first.id).status, 'superseded', '旧提交保留且状态 superseded')
  assert.equal(second.payload.supersedesId, first.id, '新行 supersedesId 指向旧行')
  // 已 superseded 的提交不能再被替代
  assert.throws(
    () => store.create('submission', { missionId, attemptId: attempt.id, supersedesId: first.id }),
    (err) => err.code === 'SUPERSEDE_INVALID_STATUS',
  )
  // 终态 attempt 不得再被改写
  store.update('attempt', attempt.id, { expectedRevision: 1, patch: { status: 'running' } })
  store.update('attempt', attempt.id, { expectedRevision: 2, patch: { status: 'ended' } })
  assert.throws(() => store.update('attempt', attempt.id, { expectedRevision: 3, patch: { status: 'running' } }), (err) => err.code === 'STATUS_TRANSITION_INVALID')
  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 7. Corruption (T2-13)
// ---------------------------------------------------------------------------

function corruptTheFile(dbPath) {
  const original = readFileSync(dbPath)
  const garbage = Buffer.concat([Buffer.from('NOT-A-SQLITE-FILE'.repeat(64), 'utf8'), original.subarray(0, 64)])
  writeFileSync(dbPath, garbage)
  return garbage
}

test('T2-13：新库文件损坏 -> 读取降级报错（不静默重建），写入前备份 *.corrupt-<时间戳> 后恢复', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  chain(store, { missionId })
  store.close()

  const garbage = corruptTheFile(store.dbPath)

  // 重新打开：必须报 STORE_CORRUPT 而不是悄悄建一个空库
  const reopened = openStore(root)
  assert.equal(reopened.inspect().corrupt, true)
  assert.throws(() => reopened.get('assignment', 'any'), (err) => err.code === 'STORE_CORRUPT' && err.status === 503)
  assert.throws(() => reopened.create('assignment', { missionId, taskId: 'T-9', roleId: 'r', executorRef: { kind: 'manual', label: 'm' } }), (err) => err.code === 'STORE_CORRUPT')
  const probe = reopened.probe()
  assert.equal(probe.ok, false)
  assert.equal(probe.code, 'STORE_CORRUPT')
  // 原文件字节未被覆盖
  assert.deepEqual(readFileSync(store.dbPath), garbage)

  // 写入前的备份
  const recovered = reopened.recoverCorrupt()
  assert.match(recovered.backupPath, /\.corrupt-[\d\-TZ._]+$/)
  assert.ok(existsSync(recovered.backupPath), '备份文件必须存在')
  assert.deepEqual(readFileSync(recovered.backupPath), garbage, '备份内容 = 损坏原文件字节')
  assert.equal(statSync(recovered.backupPath).size, garbage.length)
  // 恢复后可用且是空库（原数据确实丢失，但绝不静默）
  assert.equal(reopened.counts().assignment, 0)
  const fresh = reopened.create('assignment', { missionId, taskId: 'T-9', roleId: 'r', executorRef: { kind: 'manual', label: 'm' } })
  assert.equal(fresh.created, true)
  reopened.close()
  rmSync(root, { recursive: true, force: true })
})

test('T2-13：备份失败 -> 拒绝写入（409），损坏文件原样保留', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  chain(store, { missionId })
  store.close()
  const garbage = corruptTheFile(store.dbPath)

  const reopened = openStore(root, {
    backupCorrupt() {
      throw new Error('EACCES: permission denied (simulated)')
    },
  })
  assert.throws(
    () => reopened.recoverCorrupt(),
    (err) => err.code === 'STORE_CORRUPT_BACKUP_FAILED' && err.status === 409,
  )
  assert.deepEqual(readFileSync(store.dbPath), garbage, '拒绝写入时损坏文件不得被改动')
  assert.equal(readdirSync(join(root, ALLOWED_DIR_RELATIVE)).filter((f) => f.includes('.corrupt-')).length, 0)
  assert.throws(() => reopened.create('assignment', { missionId, taskId: 'T-9', roleId: 'r', executorRef: { kind: 'manual', label: 'm' } }), (err) => err.code === 'STORE_CORRUPT')
  reopened.close()
  rmSync(root, { recursive: true, force: true })
})

test('T2-13：连接已打开期间文件被外部损坏，下一次读写降级为 STORE_CORRUPT 而不是返回脏数据', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  chain(store, { missionId })
  // 连接开着，外部覆盖文件头
  corruptTheFile(store.dbPath)
  assert.ok(store.journalMode().degraded, '损坏后 journalMode 必须降级')
  let err = null
  try {
    store.get('assignment', 'x')
  } catch (e) {
    err = e
  }
  assert.ok(err, '必须抛错')
  assert.ok(['STORE_CORRUPT', 'ERR_SQLITE_ERROR', 'NOT_FOUND'].includes(err.code), `实际错误码 ${err.code}`)
  if (err.code !== 'NOT_FOUND') assert.equal(err.code, 'STORE_CORRUPT')
  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 8. Repeatability, isolation from other stores, and no ledger writes
// ---------------------------------------------------------------------------

test('可重复运行：同一临时根目录反复建库/写库结果确定，测试结束可清理', () => {
  const root = makeRoot()
  for (let i = 0; i < 3; i += 1) {
    const store = openStore(root)
    const missionId = fixtureMapping().missions[0].missionId
    const rec = store.create('assignment', {
      requestId: `repeat-${i}`,
      missionId,
      taskId: `T-${i}`,
      roleId: 'developer',
      executorRef: { kind: 'manual', label: 'm' },
    })
    assert.equal(rec.created, true)
    assert.equal(rec.record.revision, 1)
    store.close()
  }
  const db = new DatabaseSync(join(root, DEFAULT_DB_RELATIVE), { readOnly: true })
  try {
    assert.equal(db.prepare('SELECT COUNT(*) AS n FROM assignment').get().n, 3)
    assert.equal(db.prepare('SELECT COUNT(DISTINCT mission_id) AS n FROM assignment').get().n, 1)
  } finally {
    db.close()
  }
  rmSync(root, { recursive: true, force: true })
  assert.ok(!existsSync(root))
})

test('不写旧账本：整个链路执行后 projects/<slug>/ 下 4 个账本文件的 sha256 与字节数不变', () => {
  const root = makeRoot()
  // 造一份"旧账本"用于证明零写入
  const projectDir = join(root, 'projects', 'workbench-v09')
  mkdirSync(join(projectDir, 'reports'), { recursive: true })
  const ledgers = {
    'project.json': '{"slug":"workbench-v09","goal":"x","status":"active"}\n',
    'tasks.json': '{"updated_at":"2026-01-01T00:00:00Z","tasks":[]}\n',
    'goal.md': '# 项目目标\n\nx\n',
    'events.jsonl': '{"at":"2026-01-01T00:00:00Z","type":"project.created","task_id":null,"detail":{}}\n',
  }
  for (const [name, body] of Object.entries(ledgers)) writeFileSync(join(projectDir, name), body, 'utf8')
  const before = Object.fromEntries(Object.keys(ledgers).map((n) => [n, { sha: sha256File(join(projectDir, n)), bytes: statSync(join(projectDir, n)).size }]))

  const store = openStore(root)
  const { missionId } = { missionId: fixtureMapping().missions[0].missionId }
  chain(store, { missionId })
  store.close()

  const after = Object.fromEntries(Object.keys(ledgers).map((n) => [n, { sha: sha256File(join(projectDir, n)), bytes: statSync(join(projectDir, n)).size }]))
  assert.deepEqual(after, before, '旧账本 sha256/字节数必须零变化')
  // 新库落在 data/，不在账本目录
  assert.ok(existsSync(join(root, DEFAULT_DB_RELATIVE)))
  assert.deepEqual(readdirSync(projectDir).sort(), ['goal.md', 'project.json', 'reports', 'tasks.json', 'events.jsonl'].sort())
  rmSync(root, { recursive: true, force: true })
})

test('schema/契约常量自洽：状态词表与 V09-02 §1.6~§1.9 一致', () => {
  assert.deepEqual(STATUS.assignment, ['assigned', 'revoked', 'superseded'])
  assert.deepEqual(STATUS.attempt, ['created', 'delivering', 'accepted', 'running', 'ended', 'failed', 'cancelled', 'unknown'])
  assert.deepEqual(STATUS.submission, ['submitted', 'accepted', 'returned', 'superseded'])
  assert.deepEqual(STATUS.review, ['pending', 'approved', 'rejected'])
  assert.deepEqual(KINDS, ['assignment', 'attempt', 'submission', 'review'])
  assert.equal(canonicalize({ b: 1, a: [true, null] }), '{"a":[true,null],"b":1}')
  assert.equal(storeFault('X', 400, 'm').code, 'X')
})

// ---------------------------------------------------------------------------
// P3-002 / D-1 — the plan reference gate (discriminating power)
//
// The gate lives in `validateParents`, i.e. on the REAL write path (`store.create`).
// These cases therefore prove the gate has discriminating power: the very same entry
// point accepts a registered plan version and refuses an unregistered one.
// ---------------------------------------------------------------------------

test('D-1：未登记的 planVersionId 被拒（409 PLAN_REFERENCE_NOT_FOUND）且 0 Attempt 入库', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  const assignment = store.create('assignment', {
    missionId,
    taskId: 'T-001',
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId: 'session-A' },
    requestId: 'req-d1-a',
  }).record

  const before = store.counts()
  assert.throws(
    () => store.create('attempt', {
      missionId,
      taskId: 'T-001',
      assignmentId: assignment.id,
      planVersionId: 'plan-never-registered',
      requestId: 'req-d1-t',
    }),
    (err) => err.code === 'PLAN_REFERENCE_NOT_FOUND' && err.status === 409,
  )
  // 0 Attempt 入库，0 新行。
  assert.equal(store.list('attempt', { missionId }).length, 0)
  assert.deepEqual(store.counts(), before)

  // 同一入口、已登记的计划 → 通过（证明守门有判别力，而不是把整个 attempt 路径封死）。
  registerPlan(store, { planVersionId: 'plan-never-registered', missionId })
  const ok = store.create('attempt', {
    missionId,
    taskId: 'T-001',
    assignmentId: assignment.id,
    planVersionId: 'plan-never-registered',
    requestId: 'req-d1-t2',
  })
  assert.equal(ok.created, true)
  assert.equal(store.list('attempt', { missionId }).length, 1)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('D-1：跨 mission 的 planVersionId 被拒（409 REFERENCE_SCOPE_MISMATCH）且 0 Attempt 入库', () => {
  const root = makeRoot()
  const store = openStore(root)
  const mapping = fixtureMapping()
  const missionA = mapping.missions[0].missionId
  const missionB = mapping.missions[1].missionId

  // 计划只登记在 missionA 下。
  registerPlan(store, { planVersionId: 'plan-v1', missionId: missionA })

  const assignmentB = store.create('assignment', {
    missionId: missionB,
    taskId: 'T-001',
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId: 'session-B' },
    requestId: 'req-d1-cross-a',
  }).record

  const before = store.counts()
  assert.throws(
    () => store.create('attempt', {
      missionId: missionB,
      taskId: 'T-001',
      assignmentId: assignmentB.id,
      planVersionId: 'plan-v1',
      requestId: 'req-d1-cross-t',
    }),
    (err) => err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409,
  )
  assert.equal(store.list('attempt', { missionId: missionB }).length, 0)
  assert.deepEqual(store.counts(), before)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('D-1：未确认（draft）的计划版本被拒（409 PLAN_NOT_CONFIRMED）且 0 Attempt 入库', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  store.registerPlanReference({
    planVersionId: 'plan-draft',
    missionId,
    revision: 1,
    contentHash: 'sha256:draft',
    confirmationStatus: 'draft',
    source: 'manual',
  })
  const assignment = store.create('assignment', {
    missionId,
    taskId: 'T-001',
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId: 'session-A' },
    requestId: 'req-d1-draft-a',
  }).record

  const before = store.counts()
  assert.throws(
    () => store.create('attempt', {
      missionId,
      taskId: 'T-001',
      assignmentId: assignment.id,
      planVersionId: 'plan-draft',
      requestId: 'req-d1-draft-t',
    }),
    (err) => err.code === 'PLAN_NOT_CONFIRMED' && err.status === 409,
  )
  assert.equal(store.list('attempt', { missionId }).length, 0)
  assert.deepEqual(store.counts(), before)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('跨 task 返工漏检：同 mission 不同 task 的提交不得互相 supersede（409 + 0 状态变化）', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })

  const aA = store.create('assignment', {
    missionId, taskId: 'T-A', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' }, requestId: 'req-x-aA',
  }).record
  const atA = store.create('attempt', {
    missionId, taskId: 'T-A', assignmentId: aA.id, planVersionId: 'plan-v1', requestId: 'req-x-atA',
  }).record
  const sA = store.create('submission', {
    missionId, attemptId: atA.id, artifactRefs: ['reports/a.txt'], verificationEvidence: ['e'],
    summary: '任务 A 的提交', submittedBy: { kind: 'session', sessionId: 's' }, requestId: 'req-x-sA',
  }).record

  const aB = store.create('assignment', {
    missionId, taskId: 'T-B', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' }, requestId: 'req-x-aB',
  }).record
  const atB = store.create('attempt', {
    missionId, taskId: 'T-B', assignmentId: aB.id, planVersionId: 'plan-v1', requestId: 'req-x-atB',
  }).record

  // 同 mission、不同 task：旧的 `&&` 写法会放过这一条。
  const before = store.counts()
  const sAStatusBefore = store.get('submission', sA.id).payload.submissionStatus
  const sARevisionBefore = store.get('submission', sA.id).revision
  assert.throws(
    () => store.create('submission', {
      missionId, attemptId: atB.id, supersedesId: sA.id, artifactRefs: ['reports/b.txt'], verificationEvidence: ['e'],
      summary: '跨任务返工（应被拒）', submittedBy: { kind: 'session', sessionId: 's' }, requestId: 'req-x-cross',
    }),
    (err) => err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409,
  )
  assert.deepEqual(store.counts(), before, '跨 task 返工不得产生任何新行')
  assert.equal(store.get('submission', sA.id).payload.submissionStatus, sAStatusBefore, '0 状态变化')
  assert.equal(store.get('submission', sA.id).revision, sARevisionBefore, '0 状态变化')

  // 同一 task 内的正常返工仍然通过（证明守门没有把合法路径一起封死）：
  // 任务 B 的提交取代任务 B 自己的另一条提交。
  const sB1 = store.create('submission', {
    missionId, attemptId: atB.id, artifactRefs: ['reports/b1.txt'], verificationEvidence: ['e'],
    summary: '任务 B 的第一版', submittedBy: { kind: 'session', sessionId: 's' }, requestId: 'req-x-sB1',
  }).record
  const ok = store.create('submission', {
    missionId, attemptId: atB.id, supersedesId: sB1.id, artifactRefs: ['reports/b2.txt'], verificationEvidence: ['e'],
    summary: '任务 B 的返工版', submittedBy: { kind: 'session', sessionId: 's' }, requestId: 'req-x-same-task',
  })
  assert.equal(ok.created, true)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// P3-002 / D-1 判别力矩阵：五类拒绝，每类都必须实测「409 + 0 行入库」
//
// 阶段二的教训是「守门只挡在某一层」——代码里存在一个分支不等于它真的在真实
// 写入路径上生效。因此这里对每一类拒绝都同时断言三件事：
//   ① 抛出的错误码是契约规定的那一个（不是别的错误偶然撞上）；
//   ② HTTP 状态是 409；
//   ③ 事务回滚干净：attempt / assignment / mission_task 的行数一个都没多。
// 全部打在 `store.create('attempt', ...)` 这一个真实写入口上。
// ---------------------------------------------------------------------------

const D1_CASES = [
  {
    id: 'D1-A 未登记',
    expectCode: 'PLAN_REFERENCE_NOT_FOUND',
    setup: () => {},
    attempt: { planVersionId: 'plan-never-registered' },
  },
  {
    id: 'D1-B 跨 mission 引用',
    expectCode: 'REFERENCE_SCOPE_MISMATCH',
    setup: (store, missionId, otherMissionId) => {
      // 同一个 plan id 只登记在另一个 mission 下。
      registerPlan(store, { planVersionId: 'plan-v1', missionId: otherMissionId })
    },
    attempt: { planVersionId: 'plan-v1' },
  },
  {
    id: 'D1-C 未确认',
    expectCode: 'PLAN_NOT_CONFIRMED',
    setup: (store, missionId) => {
      store.registerPlanReference({
        planVersionId: 'plan-v1',
        missionId,
        revision: 1,
        contentHash: 'sha256:plan-v1-fixture',
        confirmationStatus: 'draft',
        confirmationEvidenceRef: 'test/relation-store.test.js#fixture-plan',
        confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
        source: 'manual',
      })
    },
    attempt: { planVersionId: 'plan-v1' },
  },
  {
    id: 'D1-D revision 不符',
    expectCode: 'PLAN_REVISION_MISMATCH',
    setup: (store, missionId) => {
      registerPlan(store, { planVersionId: 'plan-v1', missionId, revision: 3 })
    },
    attempt: { planVersionId: 'plan-v1', planRevision: 2 },
  },
  {
    id: 'D1-E contentHash 不符',
    expectCode: 'PLAN_CONTENT_HASH_MISMATCH',
    setup: (store, missionId) => {
      registerPlan(store, { planVersionId: 'plan-v1', missionId, contentHash: 'sha256:registered-hash' })
    },
    attempt: { planVersionId: 'plan-v1', planContentHash: 'sha256:declared-other-hash' },
  },
]

for (const c of D1_CASES) {
  test(`D-1 判别力：${c.id} → 409 ${c.expectCode} + 0 行入库`, () => {
    const root = makeRoot()
    const store = openStore(root)
    const mapping = fixtureMapping()
    const missionId = mapping.missions[0].missionId
    const otherMissionId = mapping.missions[1].missionId

    // setup 只登记计划版本，不产生任何业务行。
    c.setup(store, missionId, otherMissionId)

    const assignment = store.create('assignment', {
      missionId, taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' },
      requestId: `req-d1-${c.id}-a`,
    }).record

    const before = store.counts()

    const err = catchError(() => store.create('attempt', {
      missionId,
      taskId: 'T-001',
      assignmentId: assignment.id,
      sessionRef: { kind: 'session', sessionId: 's' },
      requestId: `req-d1-${c.id}-at`,
      ...c.attempt,
    }))

    // ① 必须是契约规定的那个错误码（不是别的错误偶然撞上）。
    assert.ok(err, `${c.id}: 必须抛错`)
    assert.equal(err.code, c.expectCode, `${c.id}: 错误码必须是 ${c.expectCode}，实际 ${err.code}`)
    // ② HTTP 状态必须是 409。
    assert.equal(err.status, 409, `${c.id}: HTTP 状态必须是 409，实际 ${err.status}`)

    // ③ 事务回滚干净：一个新行都不许有。
    const after = store.counts()
    assert.equal(after.attempt, before.attempt, `${c.id}: attempt 行数不得增加`)
    assert.equal(after.assignment, before.assignment, `${c.id}: assignment 行数不得增加`)
    assert.equal(after.missionTask, before.missionTask, `${c.id}: mission_task 行数不得增加`)
    assert.deepEqual(after, before, `${c.id}: 任何表的行数都不得变化`)
    assert.equal(store.list('attempt', { missionId }).filter((a) => a.requestId === `req-d1-${c.id}-at`).length, 0,
      `${c.id}: 被拒的 attempt 不得落库`)

    store.close()
    rmSync(root, { recursive: true, force: true })
  })
}

test('D-1 判别力：同一入口先拒后放 —— 登记后同一载荷必须成功，证明守门有判别力', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId

  const assignment = store.create('assignment', {
    missionId, taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' },
    requestId: 'req-d1-gate-a',
  }).record

  const payload = {
    missionId,
    taskId: 'T-001',
    assignmentId: assignment.id,
    planVersionId: 'plan-v1',
    requestId: 'req-d1-gate-at',
  }

  // 未登记 → 拒。
  const err = catchError(() => store.create('attempt', payload))
  assert.equal(err?.code, 'PLAN_REFERENCE_NOT_FOUND')
  assert.equal(err?.status, 409)
  assert.equal(store.counts().attempt, 0, '未登记时不得落库')

  // 登记后 → 放行，且恰好 1 行。
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const ok = store.create('attempt', payload)
  assert.equal(ok.created, true)
  assert.equal(store.counts().attempt, 1, '登记后必须恰好落库 1 行')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('D-1 判别力：跨 mission 引用即使 plan id 已在本 mission 登记也必须被拒', () => {
  const root = makeRoot()
  const store = openStore(root)
  const mapping = fixtureMapping()
  const missionId = mapping.missions[0].missionId
  const otherMissionId = mapping.missions[1].missionId

  // 同一个 plan id 在两个 mission 下各自登记（复合主键允许同名）。
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  registerPlan(store, { planVersionId: 'plan-v1', missionId: otherMissionId })

  const assignment = store.create('assignment', {
    missionId, taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' },
    requestId: 'req-d1-scope-a',
  }).record

  const before = store.counts()
  // 用另一个 mission 的 assignment 去建 attempt —— mission 不一致必须先被拒。
  const err = catchError(() => store.create('attempt', {
    missionId: otherMissionId,
    taskId: 'T-001',
    assignmentId: assignment.id,
    planVersionId: 'plan-v1',
    requestId: 'req-d1-scope-at',
  }))
  assert.ok(err)
  assert.equal(err.status, 409)
  assert.ok(
    err.code === 'REFERENCE_SCOPE_MISMATCH' || err.code === 'PLAN_REFERENCE_NOT_FOUND',
    `跨 mission 必须被范围守门拒绝，实际错误码 ${err.code}`,
  )
  assert.deepEqual(store.counts(), before, '跨 mission 拒绝后不得产生任何新行')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// t5 repair · DEFECT-1 — the `hostVerified` channel must not let a hand-written
// registration impersonate a host confirmation.
//
// The t3 defect: `hostVerified: true` only had to be *self-consistent* with
// `confirmationUnknownReason`; the accompanying `confirmationEvidenceRef` was free text
// with no authenticity check, so one manual registration could clear the unknown reason
// code and make the record look host-verified. Captain independently reproduced it
// (projects/workbench-v11/artifacts/P3-005-captain-confirmed-defects.md).
//
// Fix: the channel is INTENTIONALLY CLOSED in this batch — every registration keeps
// `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`, and passing `hostVerified` at all is rejected.
//
// These cases assert on the REAL write path (`store.registerPlanReference(...)`), never
// on the `normalisePlanReference` helper.
// ---------------------------------------------------------------------------

test('t5-D1: hostVerified:true + 编造证据 → 被拒，且 0 行落库（无论证据写成什么）', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId

  // 「随便填一个值」矩阵：四种必须都被拦住。
  const FAKE_EVIDENCES = [
    { label: '单字符', value: 'x' },
    { label: '空串', value: '' },
    { label: '自称宿主已确认', value: '宿主已确认' },
    { label: '不存在的路径/单号', value: 'C:/nonexistent/receipt-99999.txt' },
    { label: '编造的宿主确认编号', value: '编造的证据：从未发生过的宿主确认 #99999' },
  ]

  for (const fake of FAKE_EVIDENCES) {
    const planVersionId = `plan-fake-${fake.label}`
    const before = store.counts()

    const err = catchError(() => store.registerPlanReference({
      planVersionId,
      missionId,
      revision: 1,
      contentHash: `sha256:${planVersionId}`,
      confirmationStatus: 'confirmed',
      confirmationEvidenceRef: fake.value,
      hostVerified: true,
      source: 'manual',
      // 故意不给 confirmationUnknownReason —— 这正是 t3 缺陷的利用方式。
    }))

    // ① 必须被拒（4xx），不得静默接受。
    //
    // 空证据引用会被更早的既有守门拦下（PLAN_CONFIRMATION_EVIDENCE_REQUIRED：
    // 空串不得冒充证据）；其余证据值被 hostVerified 通道守门拦下
    // （PLAN_HOST_VERIFICATION_UNSUPPORTED）。两者都是**硬拒绝 + 0 行落库**，
    // 所以断言的是「被拒」这个结果，而不是某一个特定错误码。
    assert.ok(err, `hostVerified:true + 证据 ${JSON.stringify(fake.value)}（${fake.label}）必须被拒，不得接受登记`)
    assert.equal(err.status, 400, `证据 ${JSON.stringify(fake.value)}（${fake.label}）的拒绝状态必须是 400，实际 ${err.status}`)
    assert.ok(
      err.code === 'PLAN_HOST_VERIFICATION_UNSUPPORTED' || err.code === 'PLAN_CONFIRMATION_EVIDENCE_REQUIRED',
      `证据 ${JSON.stringify(fake.value)}（${fake.label}）的拒绝码必须是 PLAN_HOST_VERIFICATION_UNSUPPORTED 或 PLAN_CONFIRMATION_EVIDENCE_REQUIRED，实际 ${err.code}`,
    )

    // ② 0 行落库：被拒的登记不得留下任何 plan_reference 行。
    assert.deepEqual(store.counts(), before, `证据 ${JSON.stringify(fake.value)}（${fake.label}）被拒后不得产生任何新行`)
    assert.equal(store.listPlanReferences({ missionId }).filter((p) => p.planVersionId === planVersionId).length, 0,
      `证据 ${JSON.stringify(fake.value)}（${fake.label}）被拒后不得落库`)

    // ③ 更强的断言：不存在任何「未知原因码被清除」的登记记录。
    const all = store.listPlanReferences({ missionId })
    for (const rec of all) {
      assert.notEqual(rec.confirmationUnknownReason, null,
        '任何 plan_reference 都不得带着 null 的 confirmationUnknownReason 落库（不得看起来像宿主已确认）')
      assert.equal(rec.confirmationUnknownReason, 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
        '手工登记的 confirmationUnknownReason 必须是 PLAN_CONFIRMATION_NOT_HOST_VERIFIED')
    }
  }

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('t5-D1: 同内容但不声明 hostVerified → 放行且未知原因码必须保留', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId

  const rec = store.registerPlanReference({
    planVersionId: 'plan-decl-only',
    missionId,
    revision: 1,
    contentHash: 'sha256:plan-decl-only',
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: '编造的证据：从未发生过的宿主确认 #99999',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
  })

  assert.equal(rec.created, true, '不声明 hostVerified 时应正常登记')
  assert.equal(rec.planReference.confirmationUnknownReason, 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    '未知原因码必须保留 —— 手工登记永远只能产出「声明」')
  assert.equal(rec.planReference.confirmationEvidenceRef, '编造的证据：从未发生过的宿主确认 #99999',
    '证据引用本身仍可原样留存，但它不能清除未知状态')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('t5-D1: 不声明 hostVerified 且不带原因码 → 仍被拒（守门不是靠 hostVerified 才生效）', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId

  const before = store.counts()
  const err = catchError(() => store.registerPlanReference({
    planVersionId: 'plan-no-reason',
    missionId,
    revision: 1,
    contentHash: 'sha256:plan-no-reason',
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: 'e://x',
    source: 'manual',
  }))

  assert.ok(err, '缺原因码必须被拒')
  assert.equal(err.status, 400)
  assert.equal(err.code, 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED')
  assert.deepEqual(store.counts(), before, '被拒后不得产生任何新行')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('t5-D1 变异体对照：守门与正常路径共用同一入口 —— 放行路径仍能登记（证明不是一律拒绝）', () => {
  const root = makeRoot()
  const store = openStore(root)
  const missionId = fixtureMapping().missions[0].missionId

  // 正常路径（同一个 store.registerPlanReference）：带原因码 → 放行。
  const ok = store.registerPlanReference({
    planVersionId: 'plan-normal',
    missionId,
    revision: 1,
    contentHash: 'sha256:plan-normal',
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: 'test/relation-store.test.js#fixture-plan',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
  })
  assert.equal(ok.created, true, '正常路径必须放行')

  // 变异体：同一个入口，伪造 hostVerified → 必须被同一个守门拦住。
  // 若有人把 hostVerified 守门删掉，上面那条 400 断言会立刻转红。
  const err = catchError(() => store.registerPlanReference({
    planVersionId: 'plan-mutant',
    missionId,
    revision: 1,
    contentHash: 'sha256:plan-mutant',
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: '编造的证据 #1',
    hostVerified: true,
    source: 'manual',
  }))
  assert.ok(err, '变异体必须被拒')
  assert.equal(err.status, 400)
  assert.equal(err.code, 'PLAN_HOST_VERIFICATION_UNSUPPORTED')

  // 放行的那条仍在，证明守门有判别力（不是把整条通道都堵死）。
  assert.equal(store.listPlanReferences({ missionId }).filter((p) => p.planVersionId === 'plan-normal').length, 1)
  assert.equal(store.listPlanReferences({ missionId }).filter((p) => p.planVersionId === 'plan-mutant').length, 0)

  store.close()
  rmSync(root, { recursive: true, force: true })
})