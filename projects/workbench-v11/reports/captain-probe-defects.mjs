// Captain 独立复核：验证 qa-reviewer-m3 报出的两处缺陷是否真实存在。
// 只读探针：在 TEMP 根建独立库，不触碰被审版本与真实账本。
import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'

const rs = await import('../../../plugin/dsh-agent-team/src/relation-store.js')
const loop = await import('../../../plugin/dsh-agent-team/src/loop-store.js')
const pi = await import('../../../plugin/dsh-agent-team/src/project-identity.js')

const NAMESPACE = pi.ID_NAMESPACE
const { uuidv5 } = pi
const ALLOWED_DIR_RELATIVE = 'projects/workbench-v10/data'

const fixedNow = () => '2026-11-24T10:00:00.000Z'

function fixtureMapping() {
  const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/p3-002-captain-probe')
  const missionA = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
  const missionB = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v10' })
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
  const root = mkdtempSync(join(tmpdir(), 'captain-probe-'))
  mkdirSync(join(root, ALLOWED_DIR_RELATIVE), { recursive: true })
  return root
}

const root = makeRoot()
const mapping = fixtureMapping()
const resolver = rs.createMappingResolver(mapping)
const store = rs.createRelationStore({ root, resolver, now: fixedNow })
const M1 = mapping.missions[0].missionId

// ---------- 缺陷 1：hostVerified:true 可用编造的证据清除未知原因码 ----------
console.log('=== 缺陷 1 探针：hostVerified:true + 编造证据 ===')
try {
  const rec = store.registerPlanReference({
    planVersionId: 'plan-host-fake',
    missionId: M1,
    revision: 1,
    contentHash: 'hash-host-fake',
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: '编造的证据：从未发生过的宿主确认 #99999',
    hostVerified: true,
    source: 'manual',
    // 故意不给 confirmationUnknownReason
  })
  const pr = rec.planReference
  console.log('结果：接受登记 = TRUE')
  console.log('  confirmationUnknownReason =', pr?.confirmationUnknownReason)
  console.log('  confirmationEvidenceRef  =', pr?.confirmationEvidenceRef)
  console.log('  >>> 判定：DEFECT-1 CONFIRMED — 编造证据即可清除未知原因码，登记看起来像宿主确认')
} catch (e) {
  console.log('结果：被拒 =', e.code, e.message)
  console.log('  >>> 判定：缺陷不成立')
}

// 对照：同样内容但不声明 hostVerified
console.log('')
console.log('=== 对照组：同样内容但不声明 hostVerified ===')
try {
  const rec = store.registerPlanReference({
    planVersionId: 'plan-host-fake-2',
    missionId: M1,
    revision: 1,
    contentHash: 'hash-host-fake-2',
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: '编造的证据 #99999',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
  })
  console.log('结果：接受登记 = TRUE，confirmationUnknownReason =', rec.planReference?.confirmationUnknownReason)
  console.log('  >>> 期望行为：保留未知原因码')
} catch (e) {
  console.log('结果：被拒 =', e.code, e.message)
}

// ---------- 缺陷 2：rework 不校验 taskId ----------
console.log('')
console.log('=== 缺陷 2 探针：rework 的 taskId 未核对 ===')
try {
  store.registerPlanReference({
    planVersionId: 'plan-v1', missionId: M1, revision: 1, contentHash: 'h1',
    confirmationStatus: 'confirmed', confirmationEvidenceRef: 'decl',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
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

  const ls = loop.createLoopStore({ root, resolver, now: fixedNow })
  const out = ls.rework({
    missionId: M1,
    taskId: 'WRONG-TASK',
    previousSubmissionId: sub.id,
    rerun: false,
    submission: {
      artifactRefs: ['b.md'], verificationEvidence: ['node --test'], summary: '返工提交',
      submittedBy: { kind: 'session', sessionId: 'S1' },
    },
  })
  const newSub = out.submission ?? out
  console.log('结果：rework 成功 = TRUE')
  console.log('  新提交 taskId =', newSub.payload?.taskId)
  console.log('  被 supersede 的原提交 taskId =', sub.payload?.taskId)
  const old = store.get('submission', sub.id)
  console.log('  原提交现状态 =', old.payload?.submissionStatus ?? old.status)
  console.log('  >>> 判定：DEFECT-2 CONFIRMED — taskId 未核对，跨 task 返工被接受')
} catch (e) {
  console.log('结果：被拒 =', e.code, e.message)
  console.log('  >>> 判定：缺陷不成立')
} finally {
  rmSync(root, { recursive: true, force: true })
}
