// P3-002 loop store tests — the single-task closed loop of the workbench phase 3.
//
// Run: node --test test/loop-store.test.js
//
// Every case writes only into a per-run temp root; no repository file is touched and the
// real workspace database is never opened here.
//
// Discipline notes (learned in phase 2, review rounds P2-006/010/011):
//   * The gate under test is always the REAL entry point. The mutation variants call the
//     same exported function the happy path calls — never a private helper — so a
//     mutation cannot pass while the real path leaks (the phase-2 t11 defect).
//   * Counts are taken per requestId / mission / task, never as a whole-table total that
//     could hide historical rows.
//   * Nothing here claims a real host was exercised. The channel is an injected double.
//     T2-07 / T2-12 stay "未在真实宿主验收".

import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'

import {
  ALLOWED_DIR_RELATIVE,
  DATA_VERSION,
  canonicalize,
  createMappingResolver,
  createRelationStore,
  sha256Hex,
  storeFault,
  taskKey,
} from '../src/relation-store.js'
import {
  ALL_UNKNOWN_REASONS,
  ATTEMPT_EXECUTION_STATUS,
  ATTEMPT_TRANSITIONS,
  COMMAND_COMMAND_STATUS,
  COMMAND_TRANSITIONS,
  LOOP_SCHEMA_VERSION,
  REVIEW_VERDICT,
  SUBMISSION_SUBMISSION_STATUS,
  SUBMISSION_TRANSITIONS,
  UNKNOWN_REASONS,
  assertUnknownPaired,
  createLoopStore,
  intentHash,
  normaliseManualDeclaration,
  requireReason,
} from '../src/loop-store.js'
import {
  ID_NAMESPACE as NAMESPACE,
  deriveMissionIdForUnregisteredMission,
  uuidv5,
} from '../src/project-identity.js'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

const fixedNow = () => '2026-11-24T10:00:00.000Z'

/** Two missions sharing ONE projectId, deliberately reusing the same legacy task id. */
function fixtureMapping() {
  const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/p3-002-fixture')
  const missionA = deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
  const missionB = deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v10' })
  return {
    mappingId: 'ff00aa11-2222-4333-8444-555566667777',
    schemaVersion: 1,
    createdAt: fixedNow(),
    updatedAt: fixedNow(),
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: 'WORKSPACE_ID_NOT_HOST_PROVIDED' },
    derivation: { namespace: NAMESPACE },
    projects: [{ projectId, name: null, status: 'active' }],
    missions: [
      { missionId: missionA, projectId, legacySlug: 'workbench-v09', status: 'completed' },
      { missionId: missionB, projectId, legacySlug: 'workbench-v10', status: 'active' },
    ],
  }
}

function makeRoot() {
  const root = mkdtempSync(join(tmpdir(), 'p3002-loop-'))
  mkdirSync(join(root, ALLOWED_DIR_RELATIVE), { recursive: true })
  return root
}

/**
 * A channel double. It records every prompt call so the tests can assert the exact
 * number of deliveries (T3-02 / T3-03 / T3-11).
 */
function makeChannel(behaviour = {}) {
  const calls = []
  return {
    calls,
    prompt(input) {
      calls.push({ requestId: input?.requestId, attemptId: input?.attemptId, at: fixedNow() })
      const fn = behaviour.onPrompt
      if (typeof fn === 'function') return fn(input, calls.length)
      return { status: 'accepted', receiptRef: `receipt-${calls.length}`, outcomeRef: `outcome-${calls.length}` }
    },
  }
}

function openLoop(root, overrides = {}) {
  return createLoopStore({
    root,
    resolver: createMappingResolver(fixtureMapping()),
    now: fixedNow,
    ...overrides,
  })
}

/** Register a plan version so an attempt may reference it (D-1 gate satisfied). */
function registerPlan(store, { planVersionId, missionId, revision = 1, contentHash }) {
  return store.registerPlanReference({
    planVersionId,
    missionId,
    revision,
    contentHash: contentHash ?? `sha256:${planVersionId}-fixture`,
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: 'test/loop-store.test.js#fixture-plan',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
  })
}

/**
 * Build the assignment + attempt for a task. `planVersionId` must already be registered.
 */
function startAttempt(store, { missionId, taskId = 'T-001', planVersionId = 'plan-v1', requestId = 'req-a-1' }) {
  const assignment = store.create('assignment', {
    missionId,
    taskId,
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId: 'session-A' },
    requestId,
  }).record
  const attempt = store.create('attempt', {
    missionId,
    taskId,
    assignmentId: assignment.id,
    planVersionId,
    sessionRef: { kind: 'session', sessionId: 'session-A' },
    requestId: `${requestId}-attempt`,
  }).record
  return { assignment, attempt }
}

/** A submission with real evidence. */
function makeSubmission(store, { missionId, attemptId, requestId, summary = '第一次提交' }) {
  return store.createSubmission({
    missionId,
    attemptId,
    artifactRefs: ['reports/out.txt'],
    verificationEvidence: ['node --test test/loop-store.test.js'],
    summary,
    submittedBy: { kind: 'session', sessionId: 'session-A' },
    requestId,
  }).record
}

/** A review against an exact submissionId. */
function makeReview(store, { missionId, submissionId, verdict = 'approved', requestId, findings }) {
  const result = store.createReview({
    missionId,
    submissionId,
    reviewerRef: { kind: 'external', label: 'reviewer-1' },
    verdict,
    ...(findings ? { findings } : {}),
    requestId,
  })
  return result.record
}

// ---------------------------------------------------------------------------
// T3-12 (part 1) — schema / constants self-consistency
// ---------------------------------------------------------------------------

test('T3-12: 四套状态机的枚举与合法边互不自相矛盾，Task.status 不在本服务枚举内', () => {
  // 四套枚举互不相交且不含 Task.status。
  assert.deepEqual([...ATTEMPT_EXECUTION_STATUS].sort(), ['accepted', 'cancelled', 'created', 'delivering', 'ended', 'failed', 'running', 'unknown'])
  assert.deepEqual([...SUBMISSION_SUBMISSION_STATUS].sort(), ['accepted', 'returned', 'submitted', 'superseded'])
  assert.deepEqual([...COMMAND_COMMAND_STATUS].sort(), ['accepted', 'failed', 'pending', 'unknown'])
  assert.deepEqual([...REVIEW_VERDICT].sort(), ['approved', 'pending', 'rejected'])
  for (const list of [ATTEMPT_EXECUTION_STATUS, SUBMISSION_SUBMISSION_STATUS, COMMAND_COMMAND_STATUS, REVIEW_VERDICT]) {
    assert.ok(!list.includes('done'), 'Task.status 的值不得混入业务状态机')
    assert.ok(!list.includes('status'), 'Task.status 不得混入业务状态机')
  }

  // 每条合法边的两端都是本枚举的成员。
  const check = (enumList, transitions) => {
    for (const [from, tos] of Object.entries(transitions)) {
      assert.ok(enumList.includes(from), `起始状态 ${from} 不在枚举内`)
      for (const to of tos) assert.ok(enumList.includes(to), `目标状态 ${to} 不在枚举内`)
    }
  }
  check(ATTEMPT_EXECUTION_STATUS, ATTEMPT_TRANSITIONS)
  check(SUBMISSION_SUBMISSION_STATUS, SUBMISSION_TRANSITIONS)
  check(COMMAND_COMMAND_STATUS, COMMAND_TRANSITIONS)

  // 终态是冻结的（历史不可改写）。
  for (const terminal of ['ended', 'failed', 'cancelled']) {
    assert.deepEqual([...(ATTEMPT_TRANSITIONS[terminal] ?? [])], [], `${terminal} 必须是冻结终态`)
  }
  assert.deepEqual([...(SUBMISSION_TRANSITIONS.accepted ?? [])], [], 'accepted 的提交不可再流转')
  assert.deepEqual([...(SUBMISSION_TRANSITIONS.superseded ?? [])], [], 'superseded 的提交不可重开')

  // unknown 只能由可归因的新证据收敛（离开 unknown 的边存在）。
  assert.ok(ATTEMPT_TRANSITIONS.unknown.includes('running'))
  assert.ok(ATTEMPT_TRANSITIONS.unknown.includes('ended'))

  // 原因码词表非空且各字段的码值互不混淆。
  assert.ok(ALL_UNKNOWN_REASONS.length > 0)
  assert.ok(UNKNOWN_REASONS.commandUnknownReason.includes('COMMAND_RECEIPT_NOT_PERSISTED'))
  assert.ok(UNKNOWN_REASONS.executionUnknownReason.includes('EVENT_NOT_CORRELATED'))
  for (const list of Object.values(UNKNOWN_REASONS)) {
    for (const code of list) assert.ok(code.trim() !== '', '原因码不得是空串')
  }
})

// ---------------------------------------------------------------------------
// T3-01 — the single-task chain is uniquely resolvable
// ---------------------------------------------------------------------------

test('T3-01: 单任务链路 Assignment→Attempt→CommandLink→Submission→Review 全部唯一可解析且逐跳对齐', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  const taskId = 'T-777'

  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { assignment, attempt } = startAttempt(store, { missionId, taskId })

  // 投递意图先持久化，再调用宿主。
  const intent = { prompt: '做一件事', frozen: true }
  const link = store.persistDeliveryIntent({
    missionId,
    taskId,
    attemptId: attempt.id,
    requestId: 'req-cmd-1',
    channel: 'host-session',
    intent,
    intentEvidenceRef: 'evidence/intent-1.json',
  })
  assert.equal(link.created, true)
  assert.equal(link.link.intentHash, intentHash(intent))

  const channel = makeChannel()
  const delivered = store.deliver({ requestId: 'req-cmd-1', adapter: channel })
  assert.equal(delivered.delivered, true)
  assert.equal(channel.calls.length, 1, '适配器只被调用一次')
  assert.equal(delivered.observation.commandStatus, 'accepted')

  // 逐跳 ID 可解析且全部对齐同一 (mission, task)。
  const submission = makeSubmission(store, { missionId, attemptId: attempt.id, requestId: 'req-sub-1' })
  const review = makeReview(store, { missionId, submissionId: submission.id, requestId: 'req-rev-1' })

  assert.equal(store.get('assignment', assignment.id).missionId, missionId)
  assert.equal(store.get('attempt', attempt.id).missionId, missionId)
  assert.equal(store.get('attempt', attempt.id).taskId, taskId)
  assert.equal(store.get('submission', submission.id).attemptId, attempt.id)
  assert.equal(store.get('review', review.id).submissionId, submission.id)
  assert.equal(store.commandLinks(attempt.id).length, 1)
  assert.equal(store.commandLinks(attempt.id)[0].attemptId, attempt.id)

  // plan 匹配：attempt 的 planVersionId 就是登记的那一版，且 mission 一致。
  const plan = store.relations.getPlanReference('plan-v1', missionId)
  assert.equal(plan.missionId, missionId)
  assert.equal(store.get('attempt', attempt.id).planVersionId, plan.planVersionId)

  // receipt 证据可读。
  const observation = store.commandProjection('req-cmd-1')
  assert.ok(observation.receiptRef, '必须留下回执引用')
  assert.equal(observation.commandStatus, 'accepted')

  // 复合键：任务侧从不使用裸 taskId。
  assert.equal(taskKey(missionId, taskId), `${missionId}::${taskId}`)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-02 — same request does not repeat
// ---------------------------------------------------------------------------

test('T3-02: 同 requestId 同载荷重复投递 → Attempt/command link 各 1 条、适配器 prompt 调用 1 次；异载荷 409 且计数不变', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })
  const channel = makeChannel()

  const intent = { prompt: '同一指令', frozen: true }
  const first = store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-dup', channel: 'host-session', intent })
  assert.equal(first.created, true)

  const before = store.counts()
  const attemptsBefore = store.list('attempt', { missionId }).length

  // 同 requestId + 同载荷 → 返回既有记录，不产生新行。
  const again = store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-dup', channel: 'host-session', intent })
  assert.equal(again.created, false)
  assert.equal(again.idempotent, true)
  assert.equal(again.link.linkId, first.link.linkId)
  assert.equal(store.counts().attemptCommand, before.attemptCommand, '同载荷不得产生新的 command link')
  assert.equal(store.list('attempt', { missionId }).length, attemptsBefore, '同载荷不得产生新的 Attempt')

  // 投递本身也必须幂等：第二次 deliver 不得再调用宿主。
  const d1 = store.deliver({ requestId: 'req-dup', adapter: channel })
  assert.equal(d1.delivered, true)
  const d2 = store.deliver({ requestId: 'req-dup', adapter: channel })
  assert.equal(d2.idempotent, true)
  assert.equal(channel.calls.length, 1, '适配器 prompt 调用次数必须为 1')

  // 异载荷 → 409，且 0 新行、0 投递。
  const beforeConflict = store.counts()
  const attemptsBeforeConflict = store.list('attempt', { missionId }).length
  assert.throws(
    () => store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-dup', channel: 'host-session', intent: { prompt: '另一条指令' } }),
    (err) => err.code === 'REQUEST_ID_CONFLICT' && err.status === 409,
  )
  assert.deepEqual(store.counts(), beforeConflict, '异载荷冲突不得改变任何计数')
  assert.equal(store.list('attempt', { missionId }).length, attemptsBeforeConflict)
  assert.equal(channel.calls.length, 1, '异载荷冲突不得触发投递')

  // 重建服务后重放：仍然不投递（意图行与观察行都在磁盘上）。
  store.close()
  const store2 = openLoop(root)
  const replay = store2.deliver({ requestId: 'req-dup', adapter: channel })
  assert.equal(replay.idempotent, true)
  assert.equal(channel.calls.length, 1, '重建后重放不得再次投递')
  assert.equal(store2.counts().attemptCommand, before.attemptCommand)

  store2.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-03 — receipt lost
// ---------------------------------------------------------------------------

test('T3-03: 替身接收后丢回执 → commandStatus=unknown+非空原因码、Attempt≠ended、重开后 prompt 次数仍为 1', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  // 替身「接收了但丢了回执」：返回一个没有 status 的对象。
  const channel = makeChannel({ onPrompt: () => ({ accepted: true }) })

  store.persistDeliveryIntent({
    missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-lost', channel: 'host-session', intent: { prompt: 'x' },
  })
  const delivered = store.deliver({ requestId: 'req-lost', adapter: channel })

  assert.equal(delivered.observation.commandStatus, 'unknown')
  assert.ok(delivered.commandUnknownReason, '丢回执必须携带非空 commandUnknownReason')
  assert.ok(UNKNOWN_REASONS.commandUnknownReason.includes(delivered.commandUnknownReason), '原因码必须来自冻结词表')
  assert.ok(delivered.commandUnknownReason.trim() !== '', '原因码不得是空串')

  const after = store.get('attempt', attempt.id)
  assert.notEqual(after.payload.executionStatus, 'ended', '回执丢失不得把 Attempt 当成已结束')
  assert.equal(after.payload.executionStatus, 'unknown')
  assert.equal(after.payload.executionUnknownReason, delivered.commandUnknownReason, 'Attempt 必须成对携带原因码')

  // 重开 + status 查询后，prompt 次数仍为 1。
  store.close()
  const store2 = openLoop(root)
  const projection = store2.commandProjection('req-lost')
  assert.equal(projection.commandStatus, 'unknown')
  assert.equal(channel.calls.length, 1, '重开后不得重新投递')
  const reread = store2.get('attempt', attempt.id)
  assert.equal(reread.payload.executionUnknownReason, delivered.commandUnknownReason, '恢复后原因码不得丢失')

  // 人工明确核对前，新 Command = 0。
  assert.equal(store2.counts().attemptCommand, 1)

  store2.close()
  rmSync(root, { recursive: true, force: true })
})

test('T3-03b: 通道抛错 ≠ 未发送 → 记 unknown/DELIVERY_OUTCOME_UNCERTAIN，不得记 failed', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  const channel = makeChannel({ onPrompt: () => { throw new Error('socket reset') } })
  store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-err', channel: 'host-session', intent: { prompt: 'x' } })
  const delivered = store.deliver({ requestId: 'req-err', adapter: channel })

  assert.equal(delivered.observation.commandStatus, 'unknown')
  assert.equal(delivered.commandUnknownReason, 'DELIVERY_OUTCOME_UNCERTAIN')
  const after = store.get('attempt', attempt.id)
  assert.equal(after.payload.executionStatus, 'unknown')
  assert.notEqual(after.payload.executionStatus, 'failed', '传输错误不得断言执行失败')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-04 — missing evidence must not be approved
// ---------------------------------------------------------------------------

test('T3-04: 无验证证据 / 产物不可读时 approved 被拒；新增 approved Review=0、Submission≠accepted、原因码非空串', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  // ① 提交时就没有产物与验证证据 —— 原因码由服务补齐，不允许空串。
  const weak = store.createSubmission({
    missionId,
    attemptId: attempt.id,
    artifactRefs: [],
    verificationEvidence: [],
    summary: '没有证据的提交',
    submittedBy: { kind: 'session', sessionId: 'session-A' },
    requestId: 'req-weak',
  }).record
  assert.equal(weak.payload.artifactUnknownReason, 'ARTIFACT_UNREADABLE')
  assert.equal(weak.payload.verificationUnknownReason, 'VERIFICATION_NOT_PROVIDED')
  assert.ok(weak.payload.artifactUnknownReason.trim() !== '')
  assert.ok(weak.payload.verificationUnknownReason.trim() !== '')

  // ② 对它请求 approved → 必须被拒，且不产生 approved Review。
  const before = store.counts()
  assert.throws(
    () => store.createReview({
      missionId,
      submissionId: weak.id,
      reviewerRef: { kind: 'external', label: 'r' },
      verdict: 'approved',
      requestId: 'req-weak-rev',
    }),
    (err) => err.code === 'EVIDENCE_INCOMPLETE' && err.status === 409,
  )
  assert.equal(store.counts().review, before.review, '被拒的审核不得留下 Review 行')
  assert.equal(store.list('review', { missionId }).filter((r) => r.verdict === 'approved').length, 0)
  assert.notEqual(store.get('submission', weak.id).status, 'accepted')

  // ③ 证据齐备的提交才能被批准，且只影响这一条提交。
  const good = makeSubmission(store, { missionId, attemptId: attempt.id, requestId: 'req-good' })
  const approved = makeReview(store, { missionId, submissionId: good.id, requestId: 'req-good-rev' })
  assert.equal(approved.payload.verdict, 'approved')
  assert.equal(approved.status, 'approved')
  assert.equal(store.get('submission', good.id).status, 'accepted')
  assert.notEqual(store.get('submission', weak.id).status, 'accepted', '不得把其他提交一并 accepted')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-05 — reviewing an old submission must not pollute the new one
// ---------------------------------------------------------------------------

test('T3-05: 审核旧提交 S1 不得改动新提交 S2 的 status/revision/内容 hash', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  const s1 = makeSubmission(store, { missionId, attemptId: attempt.id, requestId: 'req-s1', summary: '第一版' })
  // S1 被退回。
  store.createReview({
    missionId,
    submissionId: s1.id,
    reviewerRef: { kind: 'external', label: 'r' },
    verdict: 'rejected',
    findings: [{ id: 'F1', severity: 'high', problem: '证据不足', requiredFix: '补跑测试' }],
    requestId: 'req-s1-rev',
  })
  assert.equal(store.get('submission', s1.id).payload.submissionStatus, 'returned')

  // 返工产生 S2，supersedesId 指向 S1；S1 变 superseded。
  const rework = store.rework({
    missionId,
    taskId: 'T-001',
    previousSubmissionId: s1.id,
    submission: {
      artifactRefs: ['reports/out-v2.txt'],
      verificationEvidence: ['node --test test/loop-store.test.js'],
      summary: '第二版',
      submittedBy: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-s2',
    },
  })
  const s2 = rework.submission
  assert.equal(s2.supersedesId ?? s2.payload.supersedesId, s1.id)
  assert.equal(store.get('submission', s1.id).payload.submissionStatus, 'superseded')

  // 冻结 S2 的状态/revision/内容指纹。
  const s2Before = store.get('submission', s2.id)
  const s2Status = s2Before.payload.submissionStatus
  const s2Revision = s2Before.revision
  const s2Hash = sha256Hex(canonicalize({
    attemptId: s2Before.payload.attemptId,
    artifactRefs: s2Before.payload.artifactRefs,
    verificationEvidence: s2Before.payload.verificationEvidence,
    summary: s2Before.payload.summary,
  }))

  // 对旧提交 S1 补一条 approved 审核。
  // S1 已经是 superseded：历史结论可以留档，但不得借它把 S1 复活成 accepted
  // （relation-store 的 TRANSITIONS 表禁止 superseded -> accepted），因此本次审核
  // 必须被拒为 409，且不得改动任何提交的状态。
  const s1StatusBeforeLate = store.get('submission', s1.id).payload.submissionStatus
  const s1RevisionBeforeLate = store.get('submission', s1.id).revision
  assert.throws(
    () => store.createReview({
      missionId,
      submissionId: s1.id,
      reviewerRef: { kind: 'external', label: 'r2' },
      verdict: 'approved',
      requestId: 'req-s1-late-rev',
    }),
    (err) => err.code === 'STATUS_TRANSITION_INVALID' && err.status === 409,
  )
  assert.equal(store.get('submission', s1.id).payload.submissionStatus, s1StatusBeforeLate, '被拒的历史审核不得改变 S1')
  assert.equal(store.get('submission', s1.id).revision, s1RevisionBeforeLate, '被拒的历史审核不得改写 S1 的 revision')

  // S2 完全不变。
  const s2After = store.get('submission', s2.id)
  assert.equal(s2After.payload.submissionStatus, s2Status, 'S2 的状态不得被旧提交的审核改变')
  assert.equal(s2After.revision, s2Revision, 'S2 的 revision 不得被旧提交的审核改变')
  const s2HashAfter = sha256Hex(canonicalize({
    attemptId: s2After.payload.attemptId,
    artifactRefs: s2After.payload.artifactRefs,
    verificationEvidence: s2After.payload.verificationEvidence,
    summary: s2After.payload.summary,
  }))
  assert.equal(s2HashAfter, s2Hash, 'S2 的内容 hash 不得改变')

  // 禁止重开 superseded。
  assert.throws(
    () => store.update('submission', s1.id, { expectedRevision: store.get('submission', s1.id).revision, patch: { submissionStatus: 'submitted' } }),
    (err) => err.code === 'STATUS_TRANSITION_INVALID',
  )

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-06 — rework keeps history
// ---------------------------------------------------------------------------

test('T3-06: 退回 → 新 Submission(supersedesId=旧)；需再执行 → 新 Attempt(previousAttemptId=旧)；旧行与旧 hash 不变', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt: a1 } = startAttempt(store, { missionId })

  const s1 = makeSubmission(store, { missionId, attemptId: a1.id, requestId: 'req-s1' })
  const s1Hash = sha256Hex(canonicalize({ summary: s1.payload.summary, artifactRefs: s1.payload.artifactRefs }))
  store.createReview({
    missionId,
    submissionId: s1.id,
    reviewerRef: { kind: 'external', label: 'r' },
    verdict: 'rejected',
    findings: [{ id: 'F1', severity: 'medium', problem: '需要返工', requiredFix: '重做交付' }],
    requestId: 'req-s1-rev',
  })
  assert.equal(store.get('submission', s1.id).payload.submissionStatus, 'returned')

  // 需再执行 → 新 Attempt + 新 Submission。
  const rework = store.rework({
    missionId,
    taskId: 'T-001',
    previousSubmissionId: s1.id,
    rerun: true,
    attempt: { requestId: 'req-a2' },
    submission: {
      artifactRefs: ['reports/out-v2.txt'],
      verificationEvidence: ['node --test test/loop-store.test.js'],
      summary: '返工后',
      submittedBy: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-s2',
    },
  })
  const a2 = rework.attempt
  assert.ok(a2, '需再执行必须产生新 Attempt')
  assert.equal(a2.payload.previousAttemptId, a1.id, '新 Attempt 必须通过 previousAttemptId 关联旧 Attempt')
  assert.notEqual(a2.id, a1.id)

  // 旧 Attempt 不被改写。
  const a1After = store.get('attempt', a1.id)
  assert.equal(a1After.payload.previousAttemptId, null)
  assert.equal(a1After.payload.executionStatus, 'created', '旧 Attempt 不得被就地改写')

  // 旧 Submission 保留并变 superseded，内容 hash 不变。
  const s1After = store.get('submission', s1.id)
  assert.equal(s1After.payload.submissionStatus, 'superseded')
  assert.equal(sha256Hex(canonicalize({ summary: s1After.payload.summary, artifactRefs: s1After.payload.artifactRefs })), s1Hash, '旧提交内容 hash 不得变化')

  // 新 Submission 指向新 Attempt，且 supersedesId 指向旧 Submission。
  const s2 = rework.submission
  assert.equal(s2.payload.attemptId, a2.id)
  assert.equal(s2.supersedesId ?? s2.payload.supersedesId, s1.id)

  // 旧行可查。
  assert.equal(store.list('submission', { missionId }).length, 2)
  assert.equal(store.list('attempt', { missionId }).length, 2)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-06b — cross-task supersedes is refused (the `&&` defect)
// ---------------------------------------------------------------------------

test('T3-06b: 同 mission 不同 task 的提交不得被声明为返工 → 409 且 0 状态变化（旧行仍为 submitted）', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })

  // 任务 A 的提交
  const { attempt: aA } = startAttempt(store, { missionId, taskId: 'T-A', requestId: 'req-aA' })
  const sA = makeSubmission(store, { missionId, attemptId: aA.id, requestId: 'req-sA' })

  // 同 mission 的任务 B 的提交
  const { attempt: aB } = startAttempt(store, { missionId, taskId: 'T-B', requestId: 'req-aB' })
  const sB = makeSubmission(store, { missionId, attemptId: aB.id, requestId: 'req-sB' })

  // 任务 B 的提交试图「取代」任务 A 的提交 —— 同 mission、不同 task。
  const before = store.counts()
  const sAStatusBefore = store.get('submission', sA.id).payload.submissionStatus
  const sARevisionBefore = store.get('submission', sA.id).revision

  assert.throws(
    () => store.create('submission', {
      missionId,
      attemptId: aB.id,
      supersedesId: sA.id,
      artifactRefs: ['reports/x.txt'],
      verificationEvidence: ['evidence'],
      summary: '跨任务返工（应被拒）',
      submittedBy: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-cross-task',
    }),
    (err) => err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409,
  )

  // 0 状态变化
  assert.deepEqual(store.counts(), before, '跨 task 返工不得产生任何新行')
  assert.equal(store.get('submission', sA.id).payload.submissionStatus, sAStatusBefore, '旧提交状态不得变化')
  assert.equal(store.get('submission', sA.id).revision, sARevisionBefore, '旧提交 revision 不得变化')
  assert.equal(store.list('submission', { missionId }).length, 2)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// D-1 — the plan reference gate
// ---------------------------------------------------------------------------

test('D-1: 未登记的 planVersionId 被拒（409 PLAN_REFERENCE_NOT_FOUND）且 0 Attempt 入库、0 投递', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  // 故意不登记 plan-v1。
  const assignment = store.create('assignment', {
    missionId,
    taskId: 'T-001',
    roleId: 'developer',
    executorRef: { kind: 'session', sessionId: 'session-A' },
    requestId: 'req-a',
  }).record

  const before = store.counts()
  const channel = makeChannel()

  assert.throws(
    () => store.create('attempt', {
      missionId,
      taskId: 'T-001',
      assignmentId: assignment.id,
      planVersionId: 'plan-v1',
      sessionRef: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-t',
    }),
    (err) => err.code === 'PLAN_REFERENCE_NOT_FOUND' && err.status === 409,
  )
  assert.equal(store.list('attempt', { missionId }).length, 0, '0 Attempt 入库')
  assert.deepEqual(store.counts(), before, '0 投递、0 新行')

  // 存储直接 API 也必须拒绝绕过（不经过 loop-store 的服务层）。
  const direct = createRelationStore({ root, resolver: createMappingResolver(fixtureMapping()), now: fixedNow })
  assert.throws(
    () => direct.create('attempt', {
      missionId,
      taskId: 'T-001',
      assignmentId: assignment.id,
      planVersionId: 'plan-v1',
      requestId: 'req-t-direct',
    }),
    (err) => err.code === 'PLAN_REFERENCE_NOT_FOUND' && err.status === 409,
  )
  assert.equal(direct.list('attempt', { missionId }).length, 0, '直接 API 同样 0 Attempt 入库')
  direct.close()

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('D-1: 跨 mission 的 planVersionId 被拒（409 REFERENCE_SCOPE_MISMATCH）且 0 Attempt 入库', () => {
  const root = makeRoot()
  const store = openLoop(root)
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
    requestId: 'req-aB',
  }).record

  const before = store.counts()
  assert.throws(
    () => store.create('attempt', {
      missionId: missionB,
      taskId: 'T-001',
      assignmentId: assignmentB.id,
      planVersionId: 'plan-v1',
      requestId: 'req-tB',
    }),
    (err) => err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409,
  )
  assert.equal(store.list('attempt', { missionId: missionB }).length, 0)
  assert.deepEqual(store.counts(), before)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('D-1: 未确认（draft）的计划版本被拒（409 PLAN_NOT_CONFIRMED）且 0 Attempt 入库', () => {
  const root = makeRoot()
  const store = openLoop(root)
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
    requestId: 'req-a',
  }).record

  const before = store.counts()
  assert.throws(
    () => store.create('attempt', {
      missionId,
      taskId: 'T-001',
      assignmentId: assignment.id,
      planVersionId: 'plan-draft',
      requestId: 'req-t',
    }),
    (err) => err.code === 'PLAN_NOT_CONFIRMED' && err.status === 409,
  )
  assert.equal(store.list('attempt', { missionId }).length, 0)
  assert.deepEqual(store.counts(), before)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('D-1: 声明「已确认」但没有声明证据 / 没有未宿主验证原因码时，登记本身被拒', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId

  // ① 没有 confirmationEvidenceRef。
  assert.throws(
    () => store.registerPlanReference({
      planVersionId: 'p-a',
      missionId,
      revision: 1,
      contentHash: 'sha256:a',
      confirmationStatus: 'confirmed',
      source: 'manual',
    }),
    (err) => err.code === 'PLAN_CONFIRMATION_EVIDENCE_REQUIRED' && err.status === 400,
  )
  // ② 有证据但既没声明 hostVerified=true 也没带未宿主验证原因码。
  assert.throws(
    () => store.registerPlanReference({
      planVersionId: 'p-b',
      missionId,
      revision: 1,
      contentHash: 'sha256:b',
      confirmationStatus: 'confirmed',
      confirmationEvidenceRef: 'e://b',
      source: 'manual',
    }),
    (err) => err.code === 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED' && err.status === 400,
  )
  assert.equal(store.relations.listPlanReferences({ missionId }).length, 0, '被拒的登记不得留下行')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('D-1: attempt 声明的 planRevision / planContentHash 与登记不一致 → 409 且 0 Attempt 入库', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId, revision: 3, contentHash: 'sha256:real' })

  const assignment = store.create('assignment', {
    missionId, taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' }, requestId: 'req-a',
  }).record

  // revision 不一致
  assert.throws(
    () => store.create('attempt', {
      missionId, taskId: 'T-001', assignmentId: assignment.id, planVersionId: 'plan-v1',
      planRevision: 2, requestId: 'req-t1',
    }),
    (err) => err.code === 'PLAN_REVISION_MISMATCH' && err.status === 409,
  )
  // contentHash 不一致
  assert.throws(
    () => store.create('attempt', {
      missionId, taskId: 'T-001', assignmentId: assignment.id, planVersionId: 'plan-v1',
      planContentHash: 'sha256:wrong', requestId: 'req-t2',
    }),
    (err) => err.code === 'PLAN_CONTENT_HASH_MISMATCH' && err.status === 409,
  )
  assert.equal(store.list('attempt', { missionId }).length, 0)

  // 一致时通过。
  const ok = store.create('attempt', {
    missionId, taskId: 'T-001', assignmentId: assignment.id, planVersionId: 'plan-v1',
    planRevision: 3, planContentHash: 'sha256:real', requestId: 'req-t3',
  }).record
  assert.equal(ok.payload.planRevision, 3)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-07 — four states are separate
// ---------------------------------------------------------------------------

test('T3-07: 回执 accepted 时 Submission 未批准；Attempt ended 但 Review approved=0；四态快照可分别断言', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  const channel = makeChannel()
  store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-c', channel: 'host-session', intent: { prompt: 'x' } })
  store.deliver({ requestId: 'req-c', adapter: channel })

  // ① 回执 accepted ⇒ Command accepted，但 Attempt 尚未结束，Submission 未批准。
  assert.equal(store.commandProjection('req-c').commandStatus, 'accepted')
  assert.notEqual(store.get('attempt', attempt.id).payload.executionStatus, 'ended')
  assert.equal(store.list('submission', { missionId }).length, 0)

  // 提交后仍未批准。
  const s1 = makeSubmission(store, { missionId, attemptId: attempt.id, requestId: 'req-s' })
  assert.equal(store.get('submission', s1.id).payload.submissionStatus, 'submitted')

  // ② turn-end：Attempt ended，但 Review approved = 0。
  const current = store.get('attempt', attempt.id)
  store.update('attempt', attempt.id, { expectedRevision: current.revision, patch: { executionStatus: 'ended' } })
  assert.equal(store.get('attempt', attempt.id).payload.executionStatus, 'ended')
  assert.equal(store.list('review', { missionId }).filter((r) => r.payload.verdict === 'approved').length, 0,
    'Attempt=ended 不得隐含 Review=approved')

  // ③ 四态快照：Task 原值（本服务不写，恒为 null）、Attempt、Submission、Review 分别可读。
  const snapshot = store.fourStateSnapshot({ missionId, taskId: 'T-001', attemptId: attempt.id, submissionId: s1.id })
  assert.equal(snapshot.taskStatus, null, 'Task.status 属 tracker 权威，本服务不得写、不得推断')
  assert.equal(snapshot.attemptExecutionStatus, 'ended')
  assert.equal(snapshot.submissionStatus, 'submitted')
  assert.equal(snapshot.reviewVerdict, null)

  // ④ 对精确提交审核后，仅该 Submission accepted。
  store.createReview({
    missionId, submissionId: s1.id, reviewerRef: { kind: 'external', label: 'r' }, verdict: 'approved', requestId: 'req-r',
  })
  const after = store.fourStateSnapshot({ missionId, taskId: 'T-001', attemptId: attempt.id, submissionId: s1.id })
  assert.equal(after.submissionStatus, 'accepted')
  assert.equal(after.reviewVerdict, 'approved')
  assert.equal(after.attemptExecutionStatus, 'ended', '审核不得改写 Attempt 状态')
  assert.equal(after.taskStatus, null)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-08 — interruption is not completion
// ---------------------------------------------------------------------------

test('T3-08: 中断但无终止事件 → Attempt unknown+原因码、Task 原值不变、未生成 Review；明确归因取消 → cancelled', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  const channel = makeChannel()
  store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-i', channel: 'host-session', intent: { prompt: 'x' } })
  store.deliver({ requestId: 'req-i', adapter: channel })
  assert.equal(store.commandProjection('req-i').commandStatus, 'accepted')

  // ① 中断：没有终止事件 → unknown + 原因码。
  const cur = store.get('attempt', attempt.id)
  store.update('attempt', attempt.id, {
    expectedRevision: cur.revision,
    patch: { executionStatus: 'unknown', executionUnknownReason: 'EVENT_NOT_CORRELATED' },
  })
  const unknown = store.get('attempt', attempt.id)
  assert.equal(unknown.payload.executionStatus, 'unknown')
  assert.equal(unknown.payload.executionUnknownReason, 'EVENT_NOT_CORRELATED')
  assert.ok(UNKNOWN_REASONS.executionUnknownReason.includes(unknown.payload.executionUnknownReason))
  assert.equal(store.list('review', { missionId }).length, 0, '中断不得生成 Review')
  assert.equal(store.fourStateSnapshot({ missionId, taskId: 'T-001', attemptId: attempt.id }).taskStatus, null)

  // 中断的意图/回执仍可追踪。
  const links = store.commandLinks(attempt.id)
  assert.equal(links.length, 1)
  assert.equal(links[0].intentHash, intentHash({ prompt: 'x' }))
  assert.ok(store.commandProjection('req-i'))

  // ② 明确归因的取消事件 → cancelled。
  const cur2 = store.get('attempt', attempt.id)
  store.update('attempt', attempt.id, { expectedRevision: cur2.revision, patch: { executionStatus: 'cancelled' } })
  const cancelled = store.get('attempt', attempt.id)
  assert.equal(cancelled.payload.executionStatus, 'cancelled')
  assert.equal(store.list('review', { missionId }).length, 0)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-09 — manual association is honest
// ---------------------------------------------------------------------------

test('T3-09: 人工关联含 source=manual/declaredBy/declaredAt/原始引用；读取恢复值相同；不存在 runtimeVerified=true 伪装', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  const declaration = {
    source: 'manual',
    declaredBy: 'human-operator',
    declaredAt: '2026-11-24T10:00:00.000Z',
    artifactRefs: ['reports/manual-linked.txt'],
    evidenceRefs: ['evidence/manual-1.json'],
    sessionRefs: ['session-A'],
  }
  const normalised = normaliseManualDeclaration(declaration)
  assert.equal(normalised.source, 'manual')
  assert.equal(normalised.declaredBy, 'human-operator')
  assert.equal(normalised.declaredAt, '2026-11-24T10:00:00.000Z')
  assert.deepEqual(normalised.artifactRefs, declaration.artifactRefs)

  // 写入后读回，值相同。
  const submission = store.createSubmission({
    missionId,
    attemptId: attempt.id,
    artifactRefs: declaration.artifactRefs,
    verificationEvidence: declaration.evidenceRefs,
    summary: '人工关联提交',
    submittedBy: { kind: 'manual', label: 'human-operator' },
    manualDeclaration: declaration,
    requestId: 'req-manual',
  }).record
  const reread = store.get('submission', submission.id)
  assert.equal(reread.payload.manualDeclaration.source, 'manual')
  assert.equal(reread.payload.manualDeclaration.declaredBy, 'human-operator')
  assert.equal(reread.payload.manualDeclaration.declaredAt, '2026-11-24T10:00:00.000Z')
  assert.deepEqual(reread.payload.manualDeclaration.artifactRefs, declaration.artifactRefs)

  // 伪装 runtimeVerified=true 必须被拒。
  assert.throws(
    () => normaliseManualDeclaration({ ...declaration, runtimeVerified: true }),
    (err) => err.code === 'RUNTIME_VERIFICATION_FORBIDDEN' && err.status === 403,
  )
  // 非 manual 来源不得冒充人工声明。
  assert.throws(
    () => normaliseManualDeclaration({ ...declaration, source: 'host' }),
    (err) => err.code === 'DECLARATION_SOURCE_INVALID' && err.status === 400,
  )

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-10 — the model is never inferred
// ---------------------------------------------------------------------------

test('T3-10: 只有白名单/父模型/selection 时 actualModel=null+原因码；缺 route 有 modelRouteUnknownReason；恢复后不丢原因', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const assignment = store.create('assignment', {
    missionId, taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' }, requestId: 'req-a',
  }).record

  // ① 缺 route ⇒ modelRoute 带原因码（无 provider/model）。
  const attempt = store.create('attempt', {
    missionId, taskId: 'T-001', assignmentId: assignment.id, planVersionId: 'plan-v1',
    modelRoute: { unknownReason: '宿主未提供模型路由' },
    actualModel: null,
    actualModelUnknownReason: 'HOST_ACTUAL_MODEL_UNAVAILABLE',
    requestId: 'req-t',
  }).record
  assert.equal(attempt.payload.modelRoute.provider, undefined)
  assert.equal(attempt.payload.modelRoute.model, undefined)
  assert.equal(attempt.payload.modelRoute.unknownReason, '宿主未提供模型路由')
  assert.equal(attempt.payload.actualModel, null)
  assert.equal(attempt.payload.actualModelUnknownReason, 'HOST_ACTUAL_MODEL_UNAVAILABLE')

  // ② 恢复后原因码仍在。
  store.close()
  const store2 = openLoop(root)
  const reread = store2.get('attempt', attempt.id)
  assert.equal(reread.payload.modelRoute.unknownReason, '宿主未提供模型路由')
  assert.equal(reread.payload.actualModelUnknownReason, 'HOST_ACTUAL_MODEL_UNAVAILABLE')

  store2.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-11 — backend control gates
// ---------------------------------------------------------------------------

test('T3-11: 门禁拒绝时适配器 prompt 调用数=0、库 0 新执行', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const mapping = fixtureMapping()
  const missionId = mapping.missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })
  const channel = makeChannel()

  // ① 角色未绑定：executorRef 既无 sessionId 也无 label。
  assert.throws(
    () => store.create('assignment', {
      missionId, taskId: 'T-003', roleId: 'developer',
      executorRef: { kind: 'session' }, requestId: 'req-unbound',
    }),
    (err) => err.status === 400,
  )
  // ② mission 不在映射内（凭空身份）。
  assert.throws(
    () => store.create('assignment', {
      missionId: 'not-a-mission', taskId: 'T-004', roleId: 'developer',
      executorRef: { kind: 'session', sessionId: 's' }, requestId: 'req-fake',
    }),
    (err) => err.code === 'MISSION_NOT_IN_MAPPING' && err.status === 409,
  )
  // ③ 投递意图的 (missionId, taskId) 与 Attempt 不符。
  assert.throws(
    () => store.persistDeliveryIntent({
      missionId, taskId: 'T-999', attemptId: attempt.id, requestId: 'req-wrong-scope',
      channel: 'host-session', intent: { prompt: 'x' },
    }),
    (err) => err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409,
  )

  // ④ 没有已持久化的意图就调用通道 → 拒绝，且 0 投递。
  assert.throws(
    () => store.deliver({ requestId: 'req-never-persisted', adapter: channel }),
    (err) => err.code === 'INTENT_NOT_PERSISTED' && err.status === 409,
  )
  assert.equal(channel.calls.length, 0, '适配器 prompt 调用次数必须为 0')

  // 库 0 新执行：没有任何 command link。
  assert.equal(store.counts().attemptCommand, 0)

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// T3-12 — recovery, ownership, orphan-free, read-only
// ---------------------------------------------------------------------------

test('T3-12: 重建服务后四表业务字段/原因/关联可复算相同；PRAGMA + payload 键全覆盖；无 orphan', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { assignment, attempt } = startAttempt(store, { missionId })

  const channel = makeChannel()
  store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-c', channel: 'host-session', intent: { prompt: 'x' } })
  store.deliver({ requestId: 'req-c', adapter: channel })
  const submission = makeSubmission(store, { missionId, attemptId: attempt.id, requestId: 'req-s' })
  const review = makeReview(store, { missionId, submissionId: submission.id, requestId: 'req-r' })

  // 重建前的可复算快照。
  const snapshot = {
    assignment: store.get('assignment', assignment.id),
    attempt: store.get('attempt', attempt.id),
    submission: store.get('submission', submission.id),
    review: store.get('review', review.id),
    counts: store.counts(),
  }
  const beforeHash = sha256Hex(canonicalize(snapshot))

  store.close()

  // 重建服务（不重启宿主）。
  const store2 = openLoop(root)
  const snapshot2 = {
    assignment: store2.get('assignment', assignment.id),
    attempt: store2.get('attempt', attempt.id),
    submission: store2.get('submission', submission.id),
    review: store2.get('review', review.id),
    counts: store2.counts(),
  }
  assert.equal(sha256Hex(canonicalize(snapshot2)), beforeHash, '重建后四表业务字段/原因/关联必须完全可复算')

  // PRAGMA：WAL 实际生效，user_version 正确。
  const dbPath = store2.dbPath
  assert.ok(existsSync(dbPath))
  const raw = new DatabaseSync(dbPath, { readOnly: true })
  const journal = raw.prepare('PRAGMA journal_mode').get()
  assert.equal(String(journal.journal_mode).toLowerCase(), 'wal', 'WAL 必须实际生效')
  const version = raw.prepare('PRAGMA user_version').get().user_version
  assert.equal(version, LOOP_SCHEMA_VERSION)
  raw.close()

  // payload 键全覆盖：四类对象的记录必须带上来源/版本/时间戳。
  for (const record of [store2.get('assignment', assignment.id), store2.get('attempt', attempt.id), store2.get('submission', submission.id), store2.get('review', review.id)]) {
    assert.equal(record.source, 'relation-store')
    assert.equal(record.dataVersion, DATA_VERSION)
    assert.ok(record.createdAt, 'createdAt 必须存在')
    assert.ok(record.revision >= 1, 'revision 必须存在')
    assert.ok(record.payload && typeof record.payload === 'object', 'payload 必须存在')
  }

  // 无 orphan：每条子行的父行都存在，且 mission/task 对齐。
  const orphans = []
  for (const a of store2.list('attempt', { missionId })) {
    if (!store2.get('assignment', a.payload.assignmentId)) orphans.push(`attempt ${a.id} → assignment`)
  }
  for (const s of store2.list('submission', { missionId })) {
    if (!store2.get('attempt', s.payload.attemptId)) orphans.push(`submission ${s.id} → attempt`)
  }
  for (const r of store2.list('review', { missionId })) {
    if (!store2.get('submission', r.payload.submissionId)) orphans.push(`review ${r.id} → submission`)
  }
  assert.deepEqual(orphans, [], '不得存在 orphan 行')

  store2.close()
  rmSync(root, { recursive: true, force: true })
})

test('T3-12: CAS 错 revision → 409 且携带 currentRevision、0 变更', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })

  const before = store.get('attempt', attempt.id)
  assert.throws(
    () => store.update('attempt', attempt.id, { expectedRevision: before.revision + 7, patch: { executionStatus: 'running' } }),
    (err) => err.code === 'REVISION_CONFLICT' && err.status === 409 && err.currentRevision === before.revision,
  )
  const after = store.get('attempt', attempt.id)
  assert.equal(after.revision, before.revision, '0 变更')
  assert.equal(after.payload.executionStatus, before.payload.executionStatus, '0 变更')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('T3-12: 旧账本零破坏 —— 整个闭环跑完，projects/ 下 4 类账本文件逐字节不变', () => {
  const root = makeRoot()
  // 在临时根里造一个与真实 projects/ 同形的账本目录，闭环不得写它。
  const projectDir = join(root, 'projects', 'probe-mission')
  mkdirSync(projectDir, { recursive: true })
  const ledgerFiles = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']
  const before = new Map()
  for (const name of ledgerFiles) {
    const p = join(projectDir, name)
    writeFileSync(p, `{"fixture":"${name}"}\n`, 'utf8')
    before.set(name, { hash: sha256Hex(readFileSync(p)), bytes: statSync(p).size })
  }

  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const { attempt } = startAttempt(store, { missionId })
  const channel = makeChannel()
  store.persistDeliveryIntent({ missionId, taskId: 'T-001', attemptId: attempt.id, requestId: 'req-c', channel: 'host-session', intent: { prompt: 'x' } })
  store.deliver({ requestId: 'req-c', adapter: channel })
  const submission = makeSubmission(store, { missionId, attemptId: attempt.id, requestId: 'req-s' })
  store.createReview({ missionId, submissionId: submission.id, reviewerRef: { kind: 'external', label: 'r' }, verdict: 'approved', requestId: 'req-r' })
  store.close()

  // 逐文件 sha256 比对。
  for (const name of ledgerFiles) {
    const p = join(projectDir, name)
    const after = { hash: sha256Hex(readFileSync(p)), bytes: statSync(p).size }
    assert.deepEqual(after, before.get(name), `旧账本 ${name} 不得被改写`)
  }

  // 新库只落在 data/ 下。
  assert.ok(existsSync(join(root, ALLOWED_DIR_RELATIVE)))
  const projectEntries = readdirSync(join(root, 'projects', 'probe-mission')).sort()
  assert.deepEqual(projectEntries, ledgerFiles.slice().sort(), '闭环不得在账本目录里新建文件')

  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// Reason-code pairing gate
// ---------------------------------------------------------------------------

test('原因码配对：空串 / 未登记的值都不得冒充原因码', () => {
  // 空串。
  assert.throws(() => requireReason('commandUnknownReason', ''), (err) => err.code === 'UNKNOWN_REASON_REQUIRED')
  // null / undefined。
  assert.throws(() => requireReason('commandUnknownReason', null), (err) => err.code === 'UNKNOWN_REASON_REQUIRED')
  assert.throws(() => requireReason('commandUnknownReason', undefined), (err) => err.code === 'UNKNOWN_REASON_REQUIRED')
  // 不在词表内。
  assert.throws(() => requireReason('commandUnknownReason', 'BECAUSE_I_SAID_SO'), (err) => err.code === 'UNKNOWN_REASON_INVALID')
  // 合法值。
  assert.equal(requireReason('commandUnknownReason', 'HOST_RECEIPT_MISSING'), 'HOST_RECEIPT_MISSING')

  // 配对门禁：空串不得通过。
  assert.throws(
    () => assertUnknownPaired({ commandUnknownReason: '' }),
    (err) => err.code === 'UNKNOWN_REASON_REQUIRED',
  )
  assert.throws(
    () => assertUnknownPaired({ executionUnknownReason: '   ' }),
    (err) => err.code === 'UNKNOWN_REASON_REQUIRED',
  )
  // 合法配对通过。
  assert.doesNotThrow(() => assertUnknownPaired({ commandUnknownReason: 'HOST_RECEIPT_MISSING' }))
  // 缺字段不报错（缺省即没有 unknown 状态）。
  assert.doesNotThrow(() => assertUnknownPaired({}))
})

// ---------------------------------------------------------------------------
// The gate and the mutation variant must share ONE function
// ---------------------------------------------------------------------------

test('变异体对照：D-1 守门与正常路径调用同一个函数——把守门拆掉，变异体必须变红（否则守门没生效）', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const assignment = store.create('assignment', {
    missionId, taskId: 'T-001', roleId: 'developer', executorRef: { kind: 'session', sessionId: 's' }, requestId: 'req-a',
  }).record

  // 正常路径：已登记 → 通过。
  const ok = store.create('attempt', {
    missionId, taskId: 'T-001', assignmentId: assignment.id, planVersionId: 'plan-v1', requestId: 'req-ok',
  })
  assert.equal(ok.created, true)

  // 变异体：未登记 → 必须被同一个入口拒绝。
  assert.throws(
    () => store.create('attempt', {
      missionId, taskId: 'T-001', assignmentId: assignment.id, planVersionId: 'plan-v1-mutant', requestId: 'req-mutant',
    }),
    (err) => err.code === 'PLAN_REFERENCE_NOT_FOUND' && err.status === 409,
  )
  // 变异体不得留下任何 Attempt 行。
  assert.equal(store.list('attempt', { missionId }).length, 1, '变异体被拒后只应有正常路径那 1 条')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// t5 repair · DEFECT-2 — `rework()` must validate the taskId dimension
//
// The t3 defect: `rework()` compared only `missionId` and never `taskId`, so a caller
// could pass a taskId belonging to a different task and the rework was accepted.
// Captain independently reproduced it (projects/workbench-v11/artifacts/P3-005-captain-confirmed-defects.md).
//
// The `submission` table has NO task_id column — a submission's task identity is derived
// through its attempt. So the previous submission's taskId is resolved through its attempt.
//
// These cases assert on the REAL write path (`store.rework(...)`), never on a helper.
// ---------------------------------------------------------------------------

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
 * Build a mission with TWO real tasks, each with an attempt and a submission.
 * Returns the ids needed to drive a cross-task rework attempt.
 */
function seedTwoTasks(store, missionId) {
  registerPlan(store, { planVersionId: 'plan-v1', missionId })
  const taskA = startAttempt(store, { missionId, taskId: 'T-A', requestId: 'req-aA' })
  const subA = makeSubmission(store, { missionId, attemptId: taskA.attempt.id, requestId: 'req-sA' })
  const taskB = startAttempt(store, { missionId, taskId: 'T-B', requestId: 'req-aB' })
  const subB = makeSubmission(store, { missionId, attemptId: taskB.attempt.id, requestId: 'req-sB' })
  return { taskA, subA, taskB, subB }
}

test('t5-D2: rework 的 taskId 校验 · rerun:false + 错误 taskId → 409，原提交状态不变，0 行新增', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { subA } = seedTwoTasks(store, missionId)

  const before = store.counts()
  const statusBefore = store.get('submission', subA.id).payload.submissionStatus
  const revisionBefore = store.get('submission', subA.id).revision

  // 「随便填一个值」矩阵：空串 / 不存在的任务 / 另一个真实存在的任务 / 空白与大小写变体。
  //
  // 空串被更早的 `need()` 拦下（400 TASK_ID_REQUIRED），其余被 taskId 守门拦下
  // （409 REFERENCE_SCOPE_MISMATCH）。两者都是**硬拒绝**，所以断言的是
  // 「被拒 + 0 行落库 + 状态不变」，而不是某一个特定错误码——
  // 断言错误码会把「以另一个方式被正确拦住」误判成失败。
  const WRONG_TASK_IDS = [
    { label: '空串', value: '' },
    { label: '不存在的任务', value: 'WRONG-TASK' },
    { label: '另一个真实存在的任务 T-B', value: 'T-B' },
    { label: '空白变体', value: ' T-A ' },
    { label: '大小写变体', value: 't-a' },
  ]

  for (const bad of WRONG_TASK_IDS) {
    assert.throws(
      () => store.rework({
        missionId,
        taskId: bad.value,
        previousSubmissionId: subA.id,
        rerun: false,
        submission: {
          artifactRefs: ['reports/out-v2.txt'],
          verificationEvidence: ['node --test test/loop-store.test.js'],
          summary: '跨 task 返工（应被拒）',
          submittedBy: { kind: 'session', sessionId: 'session-A' },
          requestId: 'req-s2',
        },
      }),
      (err) => {
        assert.ok(
          err.status === 409 || err.status === 400,
          `taskId=${JSON.stringify(bad.value)}（${bad.label}）必须被拒绝（4xx），实际 status=${err.status}`,
        )
        assert.ok(
          err.code === 'REFERENCE_SCOPE_MISMATCH' || err.code === 'TASK_ID_REQUIRED',
          `taskId=${JSON.stringify(bad.value)}（${bad.label}）的拒绝码必须是 REFERENCE_SCOPE_MISMATCH 或 TASK_ID_REQUIRED，实际 ${err.code}`,
        )
        return true
      },
      `taskId=${JSON.stringify(bad.value)}（${bad.label}）必须被拒绝`,
    )
  }

  // 0 行落库（每个用例都失败 ⇒ 表内容必须与调用前逐字相同）。
  assert.deepEqual(store.counts(), before, '被拒的返工不得产生任何新行')
  assert.equal(store.get('submission', subA.id).payload.submissionStatus, statusBefore, '原提交状态不得变为 superseded')
  assert.equal(store.get('submission', subA.id).revision, revisionBefore, '原提交 revision 不得变化')
  assert.equal(store.list('submission', { missionId }).length, 2, '仍只有 T-A 与 T-B 各自的 1 条提交')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('t5-D2: rework 的 taskId 校验 · rerun:true + 错误 taskId → 409 且未创建新 Attempt，0 行新增', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { subA } = seedTwoTasks(store, missionId)

  const before = store.counts()
  const attemptsBefore = store.list('attempt', { missionId }).length
  const statusBefore = store.get('submission', subA.id).payload.submissionStatus

  const WRONG_TASK_IDS = [
    { label: '空串', value: '' },
    { label: '不存在的任务', value: 'WRONG-TASK' },
    { label: '另一个真实存在的任务 T-B', value: 'T-B' },
    { label: '空白变体', value: ' T-A ' },
    { label: '大小写变体', value: 't-a' },
  ]

  for (const bad of WRONG_TASK_IDS) {
    assert.throws(
      () => store.rework({
        missionId,
        taskId: bad.value,
        previousSubmissionId: subA.id,
        rerun: true,
        attempt: { requestId: 'req-a2' },
        submission: {
          artifactRefs: ['reports/out-v2.txt'],
          verificationEvidence: ['node --test test/loop-store.test.js'],
          summary: '跨 task 返工（应被拒）',
          submittedBy: { kind: 'session', sessionId: 'session-A' },
          requestId: 'req-s2',
        },
      }),
      (err) => {
        assert.ok(
          err.status === 409 || err.status === 400,
          `taskId=${JSON.stringify(bad.value)}（${bad.label}）必须被拒绝（4xx），实际 status=${err.status}`,
        )
        assert.ok(
          err.code === 'REFERENCE_SCOPE_MISMATCH' || err.code === 'TASK_ID_REQUIRED',
          `taskId=${JSON.stringify(bad.value)}（${bad.label}）的拒绝码必须是 REFERENCE_SCOPE_MISMATCH 或 TASK_ID_REQUIRED，实际 ${err.code}`,
        )
        return true
      },
      `taskId=${JSON.stringify(bad.value)}（${bad.label}）必须被拒绝`,
    )
  }

  // 关键断言：新 Attempt 未被创建（校验必须发生在建 attempt 之前）。
  assert.equal(store.list('attempt', { missionId }).length, attemptsBefore, 'rerun:true 被拒时不得留下新 Attempt')
  assert.deepEqual(store.counts(), before, '被拒的返工不得产生任何新行')
  assert.equal(store.get('submission', subA.id).payload.submissionStatus, statusBefore, '原提交状态不得变为 superseded')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('t5-D2 顺序约束：rerun:true 的 taskId 校验必须由 rework 自己拦下（不得依赖内层 attempt 守门兜底）', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { subA } = seedTwoTasks(store, missionId)

  const attemptsBefore = store.list('attempt', { missionId }).length
  const before = store.counts()

  // 关键：调用方同时给出**与错误 taskId 自洽**的 assignmentId（属于 T-B）。
  // 这样内层的 attempt 守门（assignment/taskId 配对检查）不会替 rework 兜底，
  // 拒绝必须来自 rework 自己的 taskId 守门 —— 并且必须发生在建 attempt 之前。
  const assignmentB = store.list('assignment', { missionId, taskId: 'T-B' })[0]
  assert.ok(assignmentB, 'fixture 必须有 T-B 的 assignment')

  const err = catchError(() => store.rework({
    missionId,
    taskId: 'T-B',
    previousSubmissionId: subA.id,
    rerun: true,
    attempt: { requestId: 'req-a2', assignmentId: assignmentB.id },
    submission: {
      artifactRefs: ['reports/out-v2.txt'],
      verificationEvidence: ['node --test test/loop-store.test.js'],
      summary: '跨 task 返工（应被拒）',
      submittedBy: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-s2',
    },
  }))

  assert.ok(err, '跨 task 返工必须被拒')
  assert.equal(err.code, 'REFERENCE_SCOPE_MISMATCH')
  assert.equal(err.status, 409)

  // 顺序约束的直接证据：拒绝必须由 rework 的 taskId 守门发出 —— 它带
  // `field: 'taskId'` 与 expected/actual 两个任务 id；内层 attempt 守门
  // 只会给出 previousAttemptId / assignmentId 之类的字段，不会给出这一组。
  assert.equal(err.field, 'taskId',
    `拒绝必须来自 rework 的 taskId 守门（err.field=taskId），实际 ${JSON.stringify({ field: err.field, expected: err.expected, actual: err.actual })}`)
  assert.equal(err.expected?.taskId, 'T-A',
    `拒绝详情必须带被返工提交所属的任务 T-A，实际 ${JSON.stringify(err.expected)}`)
  assert.equal(err.actual?.taskId, 'T-B',
    `拒绝详情必须带调用方声明的任务 T-B，实际 ${JSON.stringify(err.actual)}`)

  // 顺序约束的结果证据：新 Attempt 一个都不许有。
  assert.equal(store.list('attempt', { missionId }).length, attemptsBefore,
    'rerun:true 的 taskId 校验必须发生在建 Attempt 之前（被拒时 0 新 Attempt）')
  assert.deepEqual(store.counts(), before, '被拒的返工不得产生任何新行')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('t5-D2: 正确的 taskId → 正常放行（证明不是一律拒绝）· 两个分支都放行', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { subA } = seedTwoTasks(store, missionId)

  // rerun:false + 正确 taskId → 放行。
  const okNoRerun = store.rework({
    missionId,
    taskId: 'T-A',
    previousSubmissionId: subA.id,
    rerun: false,
    submission: {
      artifactRefs: ['reports/out-v2.txt'],
      verificationEvidence: ['node --test test/loop-store.test.js'],
      summary: '返工后（同任务，不需再执行）',
      submittedBy: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-s2',
    },
  })
  assert.ok(okNoRerun.submission, '正确的 taskId 必须放行（rerun:false）')
  assert.equal(okNoRerun.attempt, null, 'rerun:false 不得新建 Attempt')
  assert.equal(store.get('submission', subA.id).payload.submissionStatus, 'superseded', '放行后原提交才变 superseded')

  // rerun:true + 正确 taskId → 放行并建新 Attempt。
  const okRerun = store.rework({
    missionId,
    taskId: 'T-A',
    previousSubmissionId: okNoRerun.submission.id,
    rerun: true,
    attempt: { requestId: 'req-a2' },
    submission: {
      artifactRefs: ['reports/out-v3.txt'],
      verificationEvidence: ['node --test test/loop-store.test.js'],
      summary: '返工后（需再执行）',
      submittedBy: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-s3',
    },
  })
  assert.ok(okRerun.attempt, '正确的 taskId 必须放行（rerun:true）并新建 Attempt')
  assert.equal(okRerun.attempt.payload.taskId, 'T-A', '新 Attempt 的 taskId 必须是被返工提交所属的任务')

  store.close()
  rmSync(root, { recursive: true, force: true })
})

test('t5-D2 变异体对照：rework 的守门与正常路径共用同一个函数——把 taskId 校验去掉，变异体必须变红', () => {
  const root = makeRoot()
  const store = openLoop(root)
  const missionId = fixtureMapping().missions[0].missionId
  const { subA } = seedTwoTasks(store, missionId)

  // 正常路径（同一入口 store.rework）：正确 taskId → 放行。
  const ok = store.rework({
    missionId,
    taskId: 'T-A',
    previousSubmissionId: subA.id,
    rerun: false,
    submission: {
      artifactRefs: ['reports/out-v2.txt'],
      verificationEvidence: ['node --test test/loop-store.test.js'],
      summary: '返工后',
      submittedBy: { kind: 'session', sessionId: 'session-A' },
      requestId: 'req-s2',
    },
  })
  assert.ok(ok.submission, '正常路径必须放行')

  // 变异体：同一个入口，错误 taskId → 必须被同一个守门拦住。
  // 若有人把 taskId 校验从 rework() 里删掉，上面两条 409 断言会立刻转红。
  assert.throws(
    () => store.rework({
      missionId,
      taskId: 'T-B',
      previousSubmissionId: subA.id,
      rerun: false,
      submission: {
        artifactRefs: ['reports/out-v3.txt'],
        verificationEvidence: ['node --test test/loop-store.test.js'],
        summary: '跨 task（应被拒）',
        submittedBy: { kind: 'session', sessionId: 'session-A' },
        requestId: 'req-s3',
      },
    }),
    (err) => err.code === 'REFERENCE_SCOPE_MISMATCH' && err.status === 409,
  )

  store.close()
  rmSync(root, { recursive: true, force: true })
})
