import { test } from 'node:test'
import assert from 'node:assert/strict'

import { ALICE, BOB, harness, bootstrap, register, submit } from './helpers/batch-delivery-fixture.js'

// BT-P1-01：角色化下发模板与下一步提示，以及批次目录（共享看板的入口）。
// 判据打在 service.request -> store 的真实路径上；模板内容必须来自当前派生状态，
// 展示层不需要另算一套（AC-3）。

async function review(h, { batchId, revision, submissionId, decision = 'approved', caller = BOB, requestId }) {
  const response = await h.ask({
    action: 'task-review', requestId, batchId, targetId: 'ws-a', expectedRevision: revision,
    submissionId, decision, feedback: decision === 'approved' ? '独立审核通过' : '请补齐证据',
  }, caller)
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body
}

async function report(h, { batchId, revision, submissionId, reviewId }) {
  const response = await h.ask({
    action: 'batch-report-target', requestId: 'rep-guide-1', batchId, targetId: 'ws-a',
    expectedRevision: revision, submissionId, reviewId, reportPath: 'report.md',
  }, ALICE)
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body
}

const guideOf = async (h, batchId) => {
  const board = await h.ask({ action: 'batch-board', batchId })
  assert.equal(board.status, 200, JSON.stringify(board.body))
  return board.body.targets[0]
}

test('guide: 未派发目标指向 batch-dispatch-target，模板带批次与目标', async () => {
  const h = harness()
  try {
    const created = await h.ask({
      action: 'batch-create', requestId: 'g-create-1', sourceWorkspaceId: 'ws-src', title: '模板批次',
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }],
    })
    assert.equal(created.status, 200, JSON.stringify(created.body))
    const batchId = created.body.batch.batchId

    const target = await guideOf(h, batchId)
    assert.equal(target.guide.role, 'commander')
    assert.equal(target.guide.action, 'batch-dispatch-target')
    assert.ok(target.guide.nextStep.includes(`expectedRevision=${created.body.batch.revision}`))
    // 模板是给人编辑后回灌派发的正文：多行、含目标编号、不含 CR。
    assert.ok(target.guide.template.split('\n').length >= 4, target.guide.template)
    assert.ok(!target.guide.template.includes('\r'))
    assert.ok(target.guide.template.includes('ws-a'))
    assert.ok(target.guide.template.includes(batchId))
  } finally { h.close() }
})

test('guide: 已接单未提交 -> 执行者 task-submit，模板含任务号与放置路径', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId } = await bootstrap(h)
    const target = await guideOf(h, batchId)
    assert.equal(target.taskId, 'T-ws-a')
    assert.equal(target.guide.role, 'executor')
    assert.equal(target.guide.action, 'task-submit')
    assert.ok(target.guide.template.includes('T-ws-a'))
    assert.ok(target.guide.template.includes('artifacts/T-ws-a/submissions/<submission-id>/deliverables/'))
    assert.ok(target.guide.template.includes('evidence/'))
  } finally { h.close() }
})

test('guide: 已提交 -> 独立审核 task-review，模板写明不能自审', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    assert.equal(submitted.status, 200)

    const target = await guideOf(h, batchId)
    assert.equal(target.delivery.state, 'review_pending')
    assert.equal(target.guide.role, 'reviewer')
    assert.equal(target.guide.action, 'task-review')
    assert.ok(target.guide.template.includes('SELF_REVIEW_FORBIDDEN'))
  } finally { h.close() }
})

test('guide: 要求修改 -> 执行者重做并提交新版本', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    await review(h, {
      batchId, revision: submitted.body.revision, submissionId: submitted.body.submission.submissionId,
      decision: 'changes_requested', requestId: 'rev-guide-rework',
    })

    const target = await guideOf(h, batchId)
    assert.equal(target.delivery.state, 'changes_requested')
    assert.equal(target.guide.role, 'executor')
    assert.equal(target.guide.action, 'task-submit')
    assert.ok(target.guide.title.includes('重做'))
    assert.equal(target.delivery.review.decision, 'changes_requested')
  } finally { h.close() }
})

test('guide: 审核通过未回报 -> 项目指挥 batch-report-target', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    await review(h, {
      batchId, revision: submitted.body.revision, submissionId: submitted.body.submission.submissionId,
      requestId: 'rev-guide-approve',
    })

    const target = await guideOf(h, batchId)
    assert.equal(target.delivery.state, 'approved')
    assert.equal(target.guide.role, 'commander')
    assert.equal(target.guide.action, 'batch-report-target')
    assert.equal(target.unreportedReason, 'REPORT_MISSING')
  } finally { h.close() }
})

test('guide: 已回报 -> 下一步关批（汇总可先核对）', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const reviewed = await review(h, {
      batchId, revision: submitted.body.revision, submissionId: submitted.body.submission.submissionId,
      requestId: 'rev-guide-closed',
    })
    await report(h, {
      batchId, revision: reviewed.revision, submissionId: submitted.body.submission.submissionId,
      reviewId: reviewed.review.reviewId,
    })

    const target = await guideOf(h, batchId)
    assert.equal(target.unreportedReason, null)
    assert.equal(target.guide.action, 'batch-close')
    assert.ok(target.guide.template.includes('report.md'))
    assert.ok(target.guide.nextStep.includes('batch-close'))
  } finally { h.close() }
})

test('guide: 投递结果未知时先查证，不换 requestId 重投', async () => {
  const h = harness()
  try {
    const created = await h.ask({
      action: 'batch-create', requestId: 'g-create-unknown', sourceWorkspaceId: 'ws-src', title: '未知投递',
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }],
    })
    const batchId = created.body.batch.batchId
    const stamp = new Date().toISOString()
    h.store.tx(() => h.store.insertAttempt({
      batchId, targetId: 'ws-a', attemptNo: 1, workspaceId: 'ws-a',
      operationId: 'op-unknown-1', fingerprint: 'fp-1', status: 'unknown',
      reservedAt: stamp, updatedAt: stamp,
    }))

    const target = await guideOf(h, batchId)
    assert.equal(target.dispatch.status, 'unknown')
    assert.equal(target.guide.action, 'batch-reconcile')
    assert.ok(target.guide.nextStep.includes('op-unknown-1'))
    assert.ok(target.guide.title.includes('先查证'))
  } finally { h.close() }
})

test('guide: 批次关闭后只给读取提示，不给写动作', async () => {
  const h = harness()
  try {
    const { batchId } = await bootstrap(h)
    h.store.tx(db => db.prepare("UPDATE batches SET state='closed', closed_at=? WHERE batch_id=?")
      .run(new Date().toISOString(), batchId))

    const target = await guideOf(h, batchId)
    assert.equal(target.guide.action, null)
    assert.ok(target.guide.title.includes('已关闭'))
    assert.ok(target.guide.template.includes(batchId))
  } finally { h.close() }
})

test('batch-list: owner 看到全部批次与目标计数', async () => {
  const h = harness()
  try {
    const one = await h.ask({
      action: 'batch-create', requestId: 'l-create-1', sourceWorkspaceId: 'ws-src', title: '目录批次一',
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }, { targetId: 'ws-b', workspaceId: 'ws-b' }],
    })
    const two = await h.ask({
      action: 'batch-create', requestId: 'l-create-2', sourceWorkspaceId: 'ws-src', title: '目录批次二',
      targets: [{ targetId: 'ws-c', workspaceId: 'ws-c' }],
    })
    assert.equal(one.status, 200)
    assert.equal(two.status, 200)

    const listed = await h.ask({ action: 'batch-list' })
    assert.equal(listed.status, 200, JSON.stringify(listed.body))
    assert.equal(listed.body.scope, 'owner')
    assert.equal(listed.body.batches.length, 2)
    const first = listed.body.batches.find(row => row.batchId === one.body.batch.batchId)
    assert.equal(first.targetCount, 2)
    assert.equal(first.visibleTargetCount, 2)
    assert.equal(first.state, 'open')
    assert.ok(first.title)
  } finally { h.close() }
})

test('batch-list: 项目指挥只看到自己的工作区，可按工作区过滤', async () => {
  const h = harness()
  try {
    await h.ask({
      action: 'batch-create', requestId: 'l-scope-1', sourceWorkspaceId: 'ws-src', title: '范围一',
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }, { targetId: 'ws-b', workspaceId: 'ws-b' }],
    })
    await h.ask({
      action: 'batch-create', requestId: 'l-scope-2', sourceWorkspaceId: 'ws-src', title: '范围二',
      targets: [{ targetId: 'ws-c', workspaceId: 'ws-c' }],
    })
    const commanderB = {
      kind: 'session', sessionId: 'sess-cmd-b', workspaceId: 'ws-b',
      slot: 'project-commander', bindingId: 'bind-ws-b', revision: 1,
    }
    const visible = await h.ask({ action: 'batch-list' }, commanderB)
    assert.equal(visible.status, 200)
    assert.equal(visible.body.scope, 'project-commander')
    assert.equal(visible.body.batches.length, 1)
    assert.equal(visible.body.batches[0].title, '范围一')
    assert.equal(visible.body.batches[0].targetCount, 2)
    assert.equal(visible.body.batches[0].visibleTargetCount, 1, '只统计自己的目标')

    const filtered = await h.ask({ action: 'batch-list', workspaceId: 'ws-c' }, commanderB)
    assert.equal(filtered.status, 200)
    assert.deepEqual(filtered.body.batches, [], '按工作区过滤后看不到别人的批次')
  } finally { h.close() }
})

test('batch-list: 无批次时返回空目录而不是错误', async () => {
  const h = harness()
  try {
    const listed = await h.ask({ action: 'batch-list' })
    assert.equal(listed.status, 200)
    assert.deepEqual(listed.body.batches, [])
  } finally { h.close() }
})

test('batch-list: 非法 workspaceId 返回 INVALID_FIELD', async () => {
  const h = harness()
  try {
    const listed = await h.ask({ action: 'batch-list', workspaceId: '' })
    assert.equal(listed.status, 400)
    assert.equal(listed.body.error.code, 'INVALID_FIELD')
  } finally { h.close() }
})

test('batch-artifacts: 同时返回接单任务号与当前操作提示', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    assert.equal(submitted.status, 200)

    const artifacts = await h.ask({ action: 'batch-artifacts', batchId, targetId: 'ws-a' })
    assert.equal(artifacts.status, 200, JSON.stringify(artifacts.body))
    assert.equal(artifacts.body.taskRef.taskId, 'T-ws-a')
    assert.equal(artifacts.body.guide.role, 'reviewer')
    assert.equal(artifacts.body.guide.action, 'task-review')
    assert.equal(artifacts.body.submissions.length, 1)
  } finally { h.close() }
})
