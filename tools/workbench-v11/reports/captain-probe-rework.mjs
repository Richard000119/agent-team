// Captain 独立复核 · 返工后（t5）验证：缺陷 2 的 rerun:true 分支 + 0 行落库。
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const rs = await import('../../../plugin/dsh-agent-team/src/relation-store.js')
const loop = await import('../../../plugin/dsh-agent-team/src/loop-store.js')
const pi = await import('../../../plugin/dsh-agent-team/src/project-identity.js')

const NAMESPACE = pi.ID_NAMESPACE
const { uuidv5 } = pi
const fixedNow = () => '2026-11-24T10:00:00.000Z'

function fixtureMapping() {
  const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/p3-captain-rework')
  const missionA = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
  const missionB = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v10' })
  return {
    mappingId: 'ff00aa11-2222-4333-8444-555566667777', schemaVersion: 1,
    createdAt: fixedNow(), updatedAt: fixedNow(),
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: 'WORKSPACE_ID_NOT_HOST_PROVIDED' },
    derivation: { namespace: NAMESPACE },
    projects: [{ projectId, name: null, status: 'active' }],
    missions: [
      { missionId: missionA, projectId, legacySlug: 'workbench-v09', status: 'completed' },
      { missionId: missionB, projectId, legacySlug: 'workbench-v10', status: 'active' },
    ],
  }
}

const root = mkdtempSync(join(tmpdir(), 'captain-rework-'))
mkdirSync(join(root, 'projects/workbench-v10/data'), { recursive: true })
const mapping = fixtureMapping()
const resolver = rs.createMappingResolver(mapping)
const store = rs.createRelationStore({ root, resolver, now: fixedNow })
const M1 = mapping.missions[0].missionId

function seed() {
  store.registerPlanReference({
    planVersionId: 'plan-v1', missionId: M1, revision: 1, contentHash: 'h1',
    confirmationStatus: 'confirmed', confirmationEvidenceRef: 'decl',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED', source: 'manual',
  })
  const assignment = store.create('assignment', {
    missionId: M1, taskId: 'T-A', roleId: 'dev',
    executorRef: { kind: 'session', sessionId: 'S1' }, requestId: 'r-a1',
  }).record
  const attempt = store.create('attempt', {
    missionId: M1, taskId: 'T-A', assignmentId: assignment.id,
    planVersionId: 'plan-v1', sessionRef: { kind: 'session', sessionId: 'S1' }, requestId: 'r-a2',
  }).record
  const sub = store.create('submission', {
    missionId: M1, attemptId: attempt.id, artifactRefs: ['a.md'],
    verificationEvidence: ['node --test'], summary: '第一次提交',
    submittedBy: { kind: 'session', sessionId: 'S1' }, requestId: 'r-a3',
  }).record
  return { assignment, attempt, sub }
}

const ls = loop.createLoopStore({ root, resolver, now: fixedNow })

function counts() {
  const c = store.counts()
  return { attempt: c.attempt, submission: c.submission, assignment: c.assignment, missionTask: c.missionTask }
}

// ---- 场景 A：rerun:false + 错误 taskId ----
console.log('=== A. rerun:false + 错误 taskId ===')
{
  const { sub } = seed()
  const before = counts()
  const beforeStatus = store.get('submission', sub.id).payload?.submissionStatus ?? store.get('submission', sub.id).status
  try {
    ls.rework({
      missionId: M1, taskId: 'WRONG-TASK', previousSubmissionId: sub.id, rerun: false,
      submission: { artifactRefs: ['b.md'], verificationEvidence: ['node --test'], summary: 'x', submittedBy: { kind: 'session', sessionId: 'S1' } },
    })
    console.log('  结果：未拒绝  ==> FAIL')
  } catch (e) {
    const after = counts()
    const afterStatus = store.get('submission', sub.id).payload?.submissionStatus ?? store.get('submission', sub.id).status
    console.log('  结果：被拒 =', e.code)
    console.log('  原提交状态 before/after =', beforeStatus, '/', afterStatus, afterStatus === beforeStatus ? '✓ 未变' : '✗ 变了')
    console.log('  行数 before/after =', JSON.stringify(before), '/', JSON.stringify(after),
      (after.attempt === before.attempt && after.submission === before.submission) ? '✓ 0 行新增' : '✗ 有新增')
  }
}

// ---- 场景 B：rerun:true + 错误 taskId（关键：不得建 attempt）----
console.log('')
console.log('=== B. rerun:true + 错误 taskId （关键：不得建 attempt） ===')
{
  const { attempt } = seed()
  const before = counts()
  try {
    ls.rework({
      missionId: M1, taskId: 'WRONG-TASK', previousSubmissionId: store.get('submission', before.submission === undefined ? '' : '')?.id, rerun: true,
    })
    console.log('  结果：未拒绝  ==> FAIL')
  } catch (e) {
    console.log('  结果：被拒 =', e.code, e.code === 'TASK_ID_REQUIRED' ? '(注意：这是参数缺失而非作用域不符)' : '✓ 作用域不符')
  }
}

// ---- 场景 B2：rerun:true + 错误 taskId（完整参数）----
console.log('')
console.log('=== B2. rerun:true + 错误 taskId（完整参数，考察是否建了 attempt） ===')
{
  const { attempt, sub } = seed()
  const before = counts()
  try {
    ls.rework({
      missionId: M1, taskId: 'WRONG-TASK', previousSubmissionId: sub.id, rerun: true,
      attempt: { assignmentId: undefined },
      submission: { artifactRefs: ['b.md'], verificationEvidence: ['node --test'], summary: 'x', submittedBy: { kind: 'session', sessionId: 'S1' } },
    })
    console.log('  结果：未拒绝  ==> FAIL')
  } catch (e) {
    const after = counts()
    console.log('  结果：被拒 =', e.code)
    console.log('  attempt 行数 before/after =', before.attempt, '/', after.attempt, after.attempt === before.attempt ? '✓ 未建新 attempt' : '✗ 建了新 attempt（脏记录落库）')
    console.log('  submission 行数 before/after =', before.submission, '/', after.submission, after.submission === before.submission ? '✓ 0 行新增' : '✗ 有新增')
    const old = store.get('submission', sub.id)
    console.log('  原提交状态 =', old.payload?.submissionStatus ?? old.status, '(应为 submitted，未被 superseded)')
  }
}

// ---- 场景 C：正确 taskId 应放行 ----
console.log('')
console.log('=== C. 正确 taskId 应放行（证明不是一律拒绝） ===')
{
  const { sub } = seed()
  try {
    const out = ls.rework({
      missionId: M1, taskId: 'T-A', previousSubmissionId: sub.id, rerun: false,
      submission: { artifactRefs: ['b.md'], verificationEvidence: ['node --test'], summary: 'x', submittedBy: { kind: 'session', sessionId: 'S1' } },
    })
    console.log('  结果：放行 ✓  newSubmission =', out.submission?.id?.slice(0, 12))
  } catch (e) {
    console.log('  结果：被拒 =', e.code, '==> FAIL（误伤）')
  }
}

rmSync(root, { recursive: true, force: true, maxRetries: 3 })
