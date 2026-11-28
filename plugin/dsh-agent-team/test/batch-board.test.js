import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  OWNER, ALICE, BOB,
  harness, bootstrap, register, submit, taskRefFor,
} from './helpers/batch-delivery-fixture.js'

// P1 共享看板与产物索引（契约 §3/§4 派生状态汇总 + AC-1/AC-3）。
// 看板数据来自各权威来源（批次存储、提交、审核、回报），不在展示层另算一套。
// 判据打在 service.request -> store 的真实路径上。

// ========== batch-board ==========

test('batch-board 返回空批次的全局看板', async () => {
  const h = harness()
  try {
    const created = await h.ask({
      action: 'batch-create', requestId: 'b-1', sourceWorkspaceId: 'ws-src', title: '看板批次',
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }],
    })
    assert.equal(created.status, 200)
    const batchId = created.body.batch.batchId

    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.status, 200, JSON.stringify(board.body))
    assert.equal(board.body.batch.batchId, batchId)
    assert.equal(board.body.batch.state, 'open')
    assert.equal(board.body.visibleTargetCount, 1)
    assert.equal(board.body.targets.length, 1)

    const target = board.body.targets[0]
    assert.equal(target.targetId, 'ws-a')
    // 无派发
    assert.equal(target.dispatch.status, 'pending')
    assert.equal(target.dispatch.attemptCount, 0)
    assert.equal(target.dispatch.lastAttempt, null)
    // 无关联
    assert.equal(target.association, null)
    // 无交付
    assert.equal(target.delivery.state, 'pending')
    assert.equal(target.delivery.submission, null)
    assert.equal(target.delivery.review, null)
    assert.equal(target.delivery.report, null)
    // 未回报原因
    assert.equal(target.unreportedReason, 'NO_SUBMISSION')
  } finally { h.close() }
})

test('batch-board 有目标关联但无提交时显示 review_pending', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)

    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.status, 200)
    const target = board.body.targets[0]
    // 有关联
    assert.ok(target.association)
    assert.equal(target.association.mode, 'created')
    assert.ok(target.association.taskRef)
    // 无提交
    assert.equal(target.delivery.state, 'pending')
    assert.equal(target.unreportedReason, 'NO_SUBMISSION')
  } finally { h.close() }
})

test('batch-board 有提交审核回报的完整看板', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)

    // 提交
    const submitted = await submit(h, { batchId, revision })
    assert.equal(submitted.status, 200)
    const submissionId = submitted.body.submission.submissionId
    const rev2 = submitted.body.revision

    // 审核通过
    const reviewed = await h.ask({
      action: 'task-review', requestId: 'rev-board-1', batchId, targetId: 'ws-a',
      expectedRevision: rev2, submissionId, decision: 'approved', feedback: '看板审核通过',
    }, BOB)
    assert.equal(reviewed.status, 200, JSON.stringify(reviewed.body))
    const reviewId = reviewed.body.review.reviewId
    const rev3 = reviewed.body.revision

    // 回报
    const reported = await h.ask({
      action: 'batch-report-target', requestId: 'rep-board-1', batchId, targetId: 'ws-a',
      expectedRevision: rev3, submissionId, reviewId, reportPath: 'report.md',
    }, ALICE)
    assert.equal(reported.status, 200, JSON.stringify(reported.body))

    // 看板查询
    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.status, 200)
    const target = board.body.targets[0]

    assert.equal(target.delivery.state, 'approved')
    assert.equal(target.delivery.submission.submissionId, submissionId)
    assert.equal(target.delivery.submission.seq, 1)
    assert.ok(target.delivery.submission.manifestHash)
    assert.equal(target.delivery.review.reviewId, reviewId)
    assert.equal(target.delivery.review.decision, 'approved')
    assert.equal(target.delivery.review.feedback, '看板审核通过')
    assert.ok(target.delivery.report)
    assert.equal(target.delivery.report.reportRevision, 1)
    assert.ok(target.delivery.report.reportHash)
    assert.equal(target.delivery.independenceBasis.identitySource, 'owner-registration')
    assert.equal(target.delivery.independenceBasis.verified, false)
    assert.equal(target.unreportedReason, null)
  } finally { h.close() }
})

test('batch-board 多目标混合状态', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId } = await bootstrap(h, ['ws-a', 'ws-b'], ['ws-a'])

    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.status, 200)
    assert.equal(board.body.targets.length, 2)
    assert.equal(board.body.visibleTargetCount, 2)

    const a = board.body.targets.find(t => t.targetId === 'ws-a')
    const b = board.body.targets.find(t => t.targetId === 'ws-b')
    assert.ok(a.association, 'ws-a 已关联')
    assert.equal(b.association, null, 'ws-b 未关联')
    assert.equal(a.unreportedReason, 'NO_SUBMISSION')
    assert.equal(b.unreportedReason, 'NO_SUBMISSION')
  } finally { h.close() }
})

test('batch-board 对不可见目标不返回数据（项目指挥范围）', async () => {
  const h = harness()
  try {
    const created = await h.ask({
      action: 'batch-create', requestId: 'b-scope', sourceWorkspaceId: 'ws-src', title: '范围测试',
      targets: [
        { targetId: 'ws-a', workspaceId: 'ws-a' },
        { targetId: 'ws-b', workspaceId: 'ws-b' },
      ],
    })
    const batchId = created.body.batch.batchId

    // 项目指挥只能看到自己的工作区
    const commander = {
      kind: 'session', sessionId: 'sess-cmd-a', workspaceId: 'ws-a',
      slot: 'project-commander', bindingId: 'bind-ws-a', revision: 1,
    }
    const board = await h.ask({ action: 'batch-board', batchId }, commander)
    assert.equal(board.status, 200)
    assert.equal(board.body.visibleTargetCount, 1)
    assert.equal(board.body.targets.length, 1)
    assert.equal(board.body.targets[0].targetId, 'ws-a')
  } finally { h.close() }
})

test('batch-board 不存在的批次返回 404', async () => {
  const h = harness()
  try {
    const board = await h.ask({ action: 'batch-board', batchId: 'no-such-batch' })
    assert.equal(board.status, 404)
    assert.equal(board.body.error.code, 'BATCH_NOT_FOUND')
  } finally { h.close() }
})

// ========== batch-artifacts ==========

test('batch-artifacts 返回指定目标的所有提交产物清单', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)

    const submitted = await submit(h, { batchId, revision })
    assert.equal(submitted.status, 200)

    const artifacts = await h.ask({
      action: 'batch-artifacts', batchId, targetId: 'ws-a',
    })
    assert.equal(artifacts.status, 200, JSON.stringify(artifacts.body))
    assert.equal(artifacts.body.batchId, batchId)
    assert.equal(artifacts.body.targetId, 'ws-a')
    assert.equal(artifacts.body.submissions.length, 1)

    const sub = artifacts.body.submissions[0]
    assert.equal(sub.seq, 1)
    assert.ok(sub.manifest.length >= 2)
    assert.ok(sub.manifestHash)
    // manifest 中每个条目包含路径、哈希、大小
    for (const entry of sub.manifest) {
      assert.ok(entry.path)
      assert.ok(entry.sha256)
      assert.ok(typeof entry.size === 'number')
    }
    assert.deepEqual(sub.reviews, [])
    assert.deepEqual(sub.reports, [])
  } finally { h.close() }
})

test('batch-artifacts 按 submissionId 过滤', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)

    const s1 = await submit(h, { batchId, revision, requestId: 'sub-filter-1' })
    const sub1Id = s1.body.submission.submissionId
    const s2 = await submit(h, { batchId, revision: s1.body.revision, requestId: 'sub-filter-2', summary: '第二版' })
    const sub2Id = s2.body.submission.submissionId

    // 不过滤：两条
    const all = await h.ask({ action: 'batch-artifacts', batchId, targetId: 'ws-a' })
    assert.equal(all.body.submissions.length, 2)

    // 过滤：只拿第二条
    const filtered = await h.ask({ action: 'batch-artifacts', batchId, targetId: 'ws-a', submissionId: sub2Id })
    assert.equal(filtered.status, 200)
    assert.equal(filtered.body.submissions.length, 1)
    assert.equal(filtered.body.submissions[0].submissionId, sub2Id)
  } finally { h.close() }
})

test('batch-artifacts 包含审核与回报信息', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)

    const submitted = await submit(h, { batchId, revision })
    const submissionId = submitted.body.submission.submissionId

    const reviewed = await h.ask({
      action: 'task-review', requestId: 'rev-art-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId, decision: 'approved',
    }, BOB)
    const reviewId = reviewed.body.review.reviewId

    const reported = await h.ask({
      action: 'batch-report-target', requestId: 'rep-art-1', batchId, targetId: 'ws-a',
      expectedRevision: reviewed.body.revision, submissionId, reviewId, reportPath: 'report.md',
    }, ALICE)

    const artifacts = await h.ask({
      action: 'batch-artifacts', batchId, targetId: 'ws-a',
    })
    assert.equal(artifacts.status, 200)
    const sub = artifacts.body.submissions[0]
    assert.equal(sub.reviews.length, 1)
    assert.equal(sub.reviews[0].reviewId, reviewId)
    assert.equal(sub.reviews[0].decision, 'approved')
    assert.equal(sub.reports.length, 1)
    assert.equal(sub.reports[0].reportRevision, 1)
    assert.ok(sub.reports[0].reportHash)
  } finally { h.close() }
})

test('batch-artifacts 不可见目标返回 403', async () => {
  const h = harness()
  try {
    const created = await h.ask({
      action: 'batch-create', requestId: 'b-art-scope', sourceWorkspaceId: 'ws-src', title: '产物范围',
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }, { targetId: 'ws-b', workspaceId: 'ws-b' }],
    })
    const batchId = created.body.batch.batchId

    const commander = {
      kind: 'session', sessionId: 'sess-cmd-b', workspaceId: 'ws-b',
      slot: 'project-commander', bindingId: 'bind-ws-b', revision: 1,
    }
    const artifacts = await h.ask({ action: 'batch-artifacts', batchId, targetId: 'ws-a' }, commander)
    assert.equal(artifacts.status, 403)
    assert.equal(artifacts.body.error.code, 'WORKSPACE_FORBIDDEN')
  } finally { h.close() }
})

test('batch-artifacts 目标不存在返回 404', async () => {
  const h = harness()
  try {
    const created = await h.ask({
      action: 'batch-create', requestId: 'b-art-404', sourceWorkspaceId: 'ws-src', title: '产物 404',
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }],
    })
    const batchId = created.body.batch.batchId

    const artifacts = await h.ask({ action: 'batch-artifacts', batchId, targetId: 'ws-no' })
    assert.equal(artifacts.status, 404)
    assert.equal(artifacts.body.error.code, 'TARGET_NOT_FOUND')
  } finally { h.close() }
})

// ========== API 校验 ==========

test('batch-board 缺少 batchId 返回 INVALID_FIELD', async () => {
  const h = harness()
  try {
    const r = await h.ask({ action: 'batch-board' })
    assert.equal(r.status, 400)
    assert.equal(r.body.error.code, 'INVALID_FIELD')
  } finally { h.close() }
})

test('batch-artifacts 缺少 targetId 返回 INVALID_FIELD', async () => {
  const h = harness()
  try {
    const r = await h.ask({ action: 'batch-artifacts', batchId: 'x' })
    assert.equal(r.status, 400)
    assert.equal(r.body.error.code, 'INVALID_FIELD')
  } finally { h.close() }
})

// ========== 多行草稿保留 ==========

test('batch-create 多行标题按原格式保留', async () => {
  const h = harness()
  try {
    // 标题最长 200，含换行
    const title = '第一行\n第二行\n第三行'
    const created = await h.ask({
      action: 'batch-create', requestId: 'ml-1', sourceWorkspaceId: 'ws-src', title,
      targets: [{ targetId: 'ws-a', workspaceId: 'ws-a' }],
    })
    assert.equal(created.status, 200)
    assert.equal(created.body.batch.title, title, '多行标题按原格式保留')

    // board 也应保留
    const board = await h.ask({ action: 'batch-board', batchId: created.body.batch.batchId })
    assert.equal(board.body.batch.title, title)
  } finally { h.close() }
})

test('task-submit 多行摘要按原格式保留', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const summary = '第一行摘要\n- 要点一\n- 要点二\n\n结尾段落'
    const submitted = await submit(h, { batchId, revision, summary })
    assert.equal(submitted.status, 200)
    assert.equal(submitted.body.submission.summary, summary, '多行摘要按原格式保留')

    // artifacts 查询也应保留
    const artifacts = await h.ask({ action: 'batch-artifacts', batchId, targetId: 'ws-a' })
    assert.equal(artifacts.body.submissions[0].summary, summary)
  } finally { h.close() }
})
