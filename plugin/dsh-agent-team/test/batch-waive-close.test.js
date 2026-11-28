import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  OWNER, ALICE, BOB,
  harness, bootstrap, register, submit,
} from './helpers/batch-delivery-fixture.js'

// P1 收口：豁免与关批（契约 §3「豁免/关批」+ §4 batch-waive-target / batch-close）。
// 判据打在 service.request -> store 的真实路径上。

async function reportedTarget(h, { batchId, revision }) {
  const submitted = await submit(h, { batchId, revision })
  assert.equal(submitted.status, 200, JSON.stringify(submitted.body))
  const submissionId = submitted.body.submission.submissionId
  const reviewed = await h.ask({
    action: 'task-review', requestId: 'rev-wc-1', batchId, targetId: 'ws-a',
    expectedRevision: submitted.body.revision, submissionId, decision: 'approved', feedback: '通过',
  }, BOB)
  assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body))
  const reported = await h.ask({
    action: 'batch-report-target', requestId: 'rep-wc-1', batchId, targetId: 'ws-a',
    expectedRevision: reviewed.body.revision, submissionId, reviewId: reviewed.body.review.reviewId,
    reportPath: 'report.md',
  }, ALICE)
  assert.equal(reported.status, 200, JSON.stringify(reported.body))
  return reported.body.revision
}

// ========== batch-waive-target ==========

test('batch-waive-target：记录理由/范围/主体/时间并递增 revision', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h)
    const waived = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-1', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: '目标工作区离线，本轮不交付',
    })
    assert.equal(waived.status, 200, JSON.stringify(waived.body))
    assert.equal(waived.body.revision, revision + 1)
    assert.equal(waived.body.waiver.reason, '目标工作区离线，本轮不交付')
    assert.equal(waived.body.waiver.scope, 'target')
    assert.ok(waived.body.waiver.subject)
    assert.ok(waived.body.waiver.createdAt)

    const board = await h.ask({ action: 'batch-board', batchId })
    const target = board.body.targets[0]
    assert.equal(target.waiver.reason, '目标工作区离线，本轮不交付')
    // 豁免不改写派发与交付状态
    assert.equal(target.delivery.state, 'pending')
    assert.equal(target.unreportedReason, 'NO_SUBMISSION')
    // 提示转向关批
    assert.equal(target.guide.action, 'batch-close')
    assert.match(target.guide.title, /豁免/)
  } finally { h.close() }
})

test('batch-waive-target：同一 requestId 重放返回原豁免，改内容报冲突', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h)
    const first = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-replay', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: '暂缓',
    })
    assert.equal(first.status, 200)
    const again = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-replay', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: '暂缓',
    })
    assert.equal(again.status, 200)
    assert.equal(again.body.replayed, true)
    assert.equal(again.body.revision, first.body.revision)

    const conflict = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-replay', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: '换一个理由',
    })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'REQUEST_ID_CONFLICT')
  } finally { h.close() }
})

test('batch-waive-target：执行者无权豁免', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const denied = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-403', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: '越权尝试',
    }, ALICE)
    assert.equal(denied.status, 403)
    assert.equal(denied.body.error.code, 'MANAGEMENT_FORBIDDEN')
  } finally { h.close() }
})

test('batch-waive-target：已回报的目标不需要豁免', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const rev = await reportedTarget(h, { batchId, revision })
    const waived = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-409', batchId, targetId: 'ws-a',
      expectedRevision: rev, reason: '想作废',
    })
    assert.equal(waived.status, 409)
    assert.equal(waived.body.error.code, 'WAIVE_NOT_NEEDED')
  } finally { h.close() }
})

// ========== batch-close ==========

test('batch-close：缺回报且未豁免时拒绝并列出原因', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h, ['ws-a', 'ws-b'])
    const closed = await h.ask({
      action: 'batch-close', requestId: 'cl-1', batchId, expectedRevision: revision,
    })
    assert.equal(closed.status, 409)
    assert.equal(closed.body.error.code, 'CLOSE_UNSETTLED')
    assert.match(closed.body.error.message, /ws-a/)
    assert.match(closed.body.error.message, /NO_SUBMISSION/)
  } finally { h.close() }
})

test('batch-close：项目指挥（非全批）不能关批', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h)
    const closed = await h.ask({
      action: 'batch-close', requestId: 'cl-403', batchId, expectedRevision: revision,
    }, { kind: 'session', sessionId: 'sess-a', workspaceId: 'ws-a', slot: 'project-commander' })
    assert.equal(closed.status, 403)
    assert.equal(closed.body.error.code, 'MANAGE_ALL_REQUIRED')
  } finally { h.close() }
})

test('batch-close：revision 过期时拒绝', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h)
    const closed = await h.ask({
      action: 'batch-close', requestId: 'cl-rev', batchId, expectedRevision: revision + 5,
    })
    assert.equal(closed.status, 409)
    assert.equal(closed.body.error.code, 'REVISION_CONFLICT')
  } finally { h.close() }
})

test('batch-close：一目标回报、一目标豁免后关批并固定依据', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h, ['ws-a', 'ws-b'])
    const revReported = await reportedTarget(h, { batchId, revision })
    const waived = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-2', batchId, targetId: 'ws-b',
      expectedRevision: revReported, reason: 'ws-b 本轮到期待定，不产出交付',
    })
    assert.equal(waived.status, 200, JSON.stringify(waived.body))

    const closed = await h.ask({
      action: 'batch-close', requestId: 'cl-2', batchId, expectedRevision: waived.body.revision,
      note: '一轮收口',
    })
    assert.equal(closed.status, 200, JSON.stringify(closed.body))
    assert.equal(closed.body.state, 'closed')
    assert.ok(closed.body.closedAt)
    assert.equal(closed.body.decision.note, '一轮收口')
    const kinds = closed.body.decision.targets.map(row => [row.targetId, row.kind])
    assert.deepEqual(kinds, [['ws-a', 'report'], ['ws-b', 'waiver']])
    const waivedRow = closed.body.decision.targets.find(row => row.targetId === 'ws-b')
    assert.equal(waivedRow.waiver.reason, 'ws-b 本轮到期待定，不产出交付')
    assert.equal(waivedRow.unreportedReason, 'NO_SUBMISSION')
    assert.ok(closed.body.decision.basisHash)

    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.body.batch.state, 'closed')
    assert.equal(board.body.batch.closeDecision.basisHash, closed.body.decision.basisHash)
    assert.equal(board.body.targets[0].guide.action, null)
    assert.match(board.body.targets[0].guide.title, /批次已关闭/)
  } finally { h.close() }
})

test('batch-close：采纳的回报必须是当前已通过的回报', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const rev = await reportedTarget(h, { batchId, revision })
    const closed = await h.ask({
      action: 'batch-close', requestId: 'cl-mis', batchId, expectedRevision: rev,
      adopt: [{ targetId: 'ws-a', reportId: 'not-the-current-report' }],
    })
    assert.equal(closed.status, 409)
    assert.equal(closed.body.error.code, 'ADOPTION_MISMATCH')
  } finally { h.close() }
})

test('batch-close：未结算投递只有在显式豁免后才可关批', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h)
    const stamp = '2026-11-29T01:00:00.000Z'
    h.store.tx(() => h.store.insertAttempt({
      batchId, targetId: 'ws-a', attemptNo: 1, workspaceId: 'ws-a', operationId: 'op-unknown-2',
      fingerprint: 'fp-2', status: 'unknown', reservedAt: stamp, updatedAt: stamp,
    }))
    const blocked = await h.ask({
      action: 'batch-close', requestId: 'cl-unknown', batchId, expectedRevision: revision,
    })
    assert.equal(blocked.status, 409)
    assert.equal(blocked.body.error.code, 'ATTEMPT_UNSETTLED')

    const waived = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-unknown', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: '投递结果未知，本轮不继续',
    })
    assert.equal(waived.status, 200, JSON.stringify(waived.body))
    // 原始查证事项保留
    assert.equal(waived.body.waiver.pendingOperationId, 'op-unknown-2')

    const closed = await h.ask({
      action: 'batch-close', requestId: 'cl-unknown-2', batchId, expectedRevision: waived.body.revision,
    })
    assert.equal(closed.status, 200, JSON.stringify(closed.body))
    assert.equal(closed.body.decision.targets[0].pendingOperationId, 'op-unknown-2')
  } finally { h.close() }
})

test('batch-close 后只允许对账、汇总与读取', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h)
    const waived = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-c', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: '关批用例',
    })
    const closed = await h.ask({
      action: 'batch-close', requestId: 'cl-c', batchId, expectedRevision: waived.body.revision,
    })
    assert.equal(closed.status, 200, JSON.stringify(closed.body))

    const dispatch = await h.ask({
      action: 'batch-dispatch-target', requestId: 'd-after', batchId, targetId: 'ws-a',
      expectedRevision: closed.body.revision, text: '关批后再派发',
    })
    assert.equal(dispatch.status, 409)
    assert.equal(dispatch.body.error.code, 'BATCH_CLOSED')

    const submitAfter = await submit(h, { batchId, revision: closed.body.revision })
    assert.equal(submitAfter.status, 409)
    assert.equal(submitAfter.body.error.code, 'BATCH_CLOSED')

    // 读取与汇总仍可用
    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.status, 200)
    assert.equal(board.body.batch.state, 'closed')
    const summary = await h.ask({ action: 'batch-summary', batchId, requestId: 'sum-after' })
    assert.equal(summary.status, 200, JSON.stringify(summary.body))

    // 重复关批幂等
    const replayed = await h.ask({
      action: 'batch-close', requestId: 'cl-c', batchId, expectedRevision: waived.body.revision,
    })
    assert.equal(replayed.status, 200)
    assert.equal(replayed.body.replayed, true)
  } finally { h.close() }
})

test('API 校验：batch-waive-target / batch-close 的字段与取值', async () => {
  const h = harness()
  try {
    const { batchId, revision } = await bootstrap(h)
    const unknown = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-v', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: 'x', extra: 1,
    })
    assert.equal(unknown.status, 400)
    assert.equal(unknown.body.error.code, 'UNKNOWN_FIELD')

    const badScope = await h.ask({
      action: 'batch-waive-target', requestId: 'wv-v', batchId, targetId: 'ws-a',
      expectedRevision: revision, reason: 'x', scope: 'everything',
    })
    assert.equal(badScope.status, 400)
    assert.equal(badScope.body.error.code, 'INVALID_FIELD')

    const badAdopt = await h.ask({
      action: 'batch-close', requestId: 'cl-v', batchId, expectedRevision: revision,
      adopt: [{ targetId: 'ws-a', reportId: 'r', waived: true }],
    })
    assert.equal(badAdopt.status, 400)
    assert.equal(badAdopt.body.error.code, 'INVALID_FIELD')
  } finally { h.close() }
})
