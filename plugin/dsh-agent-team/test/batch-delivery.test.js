import { test } from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

import { createBatchService } from '../src/batch-service.js'
import {
  OWNER, ALICE, ALICE_OTHER_SESSION, BOB, CAROL,
  harness, bootstrap, register, submit, taskRefFor,
} from './helpers/batch-delivery-fixture.js'

// P0-4 交付、独审、回报与过渡身份来源（契约 §7.1）。
// 判据打在真实链路上：api.handle -> service.request -> store，外加服务注入的端口。
// 夹具见 helpers/batch-delivery-fixture.js；接单关联由 store 直接铺好，本文件不复测 P0-3。

test('principal-register 登记受信主体，重复登记递增修订号且来源标为登记', async () => {
  const h = harness()
  try {
    const first = await register(h, 'user:alice', ['executor'])
    assert.equal(first.revision, 1)
    assert.equal(first.identitySource, 'owner-registration')
    assert.deepEqual(first.roles, ['executor'])
    const second = await h.ask({
      action: 'principal-register', requestId: 'reg-alice-2', principalKey: 'user:alice',
      label: 'Alice', workspaceId: 'ws-a', roles: ['executor', 'reviewer'],
    })
    assert.equal(second.status, 200, JSON.stringify(second.body))
    assert.equal(second.body.principal.revision, 2)
    assert.deepEqual(second.body.principal.roles, ['executor', 'reviewer'])
  } finally { h.close() }
})

test('task-submit 冻结证据清单、登记提交版本并写入任务账本', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const response = await submit(h, { batchId, revision })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    const { submission } = response.body
    assert.equal(submission.seq, 1)
    assert.equal(submission.manifest.length, 2)
    assert.equal(submission.identitySource, 'owner-registration')
    assert.equal(submission.independenceVerified, false)
    assert.equal(h.ledger.submissions.length, 1)
    assert.equal(h.ledger.submissions[0].manifestHash, submission.manifestHash)

    const got = await h.ask({ action: 'batch-get', batchId })
    const target = got.body.targets.find(row => row.targetId === 'ws-a')
    assert.equal(target.delivery.state, 'review_pending')
    assert.equal(target.delivery.submission.manifestHash, submission.manifestHash)
  } finally { h.close() }
})

test('task-submit 目标未关联任务时拒绝，且不冻结证据', async () => {
  const h = harness()
  try {
    await register(h, 'user:carol', ['executor'], 'ws-b')
    const { batchId } = await bootstrap(h, ['ws-a', 'ws-b'], ['ws-a'])
    const response = await h.ask({
      action: 'task-submit', requestId: 'sub-1', batchId, targetId: 'ws-b', expectedRevision: 1,
      summary: '越界提交', artifacts: [],
    }, CAROL)
    assert.equal(response.status, 409)
    assert.equal(response.body.error.code, 'ASSOCIATION_REQUIRED')
  } finally { h.close() }
})

test('task-review 同一主体换会话仍判自审', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor', 'reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const submissionId = submitted.body.submission.submissionId
    const review = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId, decision: 'approved',
    }, ALICE_OTHER_SESSION)
    assert.equal(review.status, 409)
    assert.equal(review.body.error.code, 'SELF_REVIEW_FORBIDDEN')
    assert.equal(h.ledger.reviews.length, 0)
  } finally { h.close() }
})

test('task-review 审核旧提交版本被拒，并给出当前版本', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const first = await submit(h, { batchId, revision, summary: '第一版', requestId: 'sub-1' })
    const second = await submit(h, { batchId, revision: first.body.revision, summary: '第二版', requestId: 'sub-2' })
    const review = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: second.body.revision, submissionId: first.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(review.status, 409)
    assert.equal(review.body.error.code, 'SUBMISSION_STALE')
    assert.equal(review.body.error.currentSubmissionId, second.body.submission.submissionId)
  } finally { h.close() }
})

test('退回后重提可复审，通过时标注独立性依据为登记未核验', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const first = await submit(h, { batchId, revision })
    const rejected = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: first.body.revision, submissionId: first.body.submission.submissionId,
      decision: 'changes_requested', feedback: '补一条证据',
    }, BOB)
    assert.equal(rejected.status, 200, JSON.stringify(rejected.body))
    assert.equal(rejected.body.independence.distinct, true)
    assert.equal(rejected.body.independence.verified, false)

    const mid = await h.ask({ action: 'batch-get', batchId })
    assert.equal(mid.body.targets[0].delivery.state, 'changes_requested')

    writeFileSync(join(h.project, 'out.txt'), 'v2 修订后的交付正文\n')
    const second = await submit(h, { batchId, revision: rejected.body.revision, summary: '按反馈修订', requestId: 'sub-2' })
    assert.equal(second.status, 200, JSON.stringify(second.body))
    assert.notEqual(second.body.submission.manifestHash, first.body.submission.manifestHash)

    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-2', batchId, targetId: 'ws-a',
      expectedRevision: second.body.revision, submissionId: second.body.submission.submissionId,
      decision: 'approved', feedback: '证据齐全',
    }, BOB)
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
    const got = await h.ask({ action: 'batch-get', batchId })
    const delivery = got.body.targets[0].delivery
    assert.equal(delivery.state, 'approved')
    assert.deepEqual(delivery.independenceBasis, { identitySource: 'owner-registration', verified: false })
    assert.equal(h.ledger.reviews.length, 2)
  } finally { h.close() }
})

test('task-review 对已通过的提交版本再次通过被拒', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const first = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    const second = await h.ask({
      action: 'task-review', requestId: 'rev-2', batchId, targetId: 'ws-a',
      expectedRevision: first.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(second.status, 409)
    assert.equal(second.body.error.code, 'REVIEW_CONFLICT')
  } finally { h.close() }
})

test('principal-revoke 撤销后执行人不能再提交', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const revoked = await h.ask({ action: 'principal-revoke', requestId: 'revoke-1', principalKey: 'user:alice', reason: '轮换' })
    assert.equal(revoked.status, 200, JSON.stringify(revoked.body))
    assert.ok(revoked.body.principal.revokedAt)
    const denied = await submit(h, { batchId, revision })
    assert.equal(denied.status, 403)
    assert.ok(['PRINCIPAL_REQUIRED', 'PRINCIPAL_ROLE_MISSING'].includes(denied.body.error.code))
  } finally { h.close() }
})

test('登记范围外的工作区拒绝执行', async () => {
  const h = harness()
  try {
    await register(h, 'user:carol', ['executor'], 'ws-b')
    const { batchId, revision } = await bootstrap(h)
    const denied = await submit(h, { batchId, revision, caller: CAROL })
    assert.equal(denied.status, 403)
    assert.ok(['PRINCIPAL_REQUIRED', 'PRINCIPAL_ROLE_MISSING'].includes(denied.body.error.code))
  } finally { h.close() }
})

test('batch-report-target 未通过审核不能回报', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const report = await h.ask({
      action: 'batch-report-target', requestId: 'report-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId,
      reviewId: 'no-review', reportPath: 'report.md',
    })
    assert.equal(report.status, 404)
    assert.equal(report.body.error.code, 'REVIEW_NOT_FOUND')
  } finally { h.close() }
})

test('batch-report-target 幂等重放、同版本异内容冲突、更正生成新修订', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision })
    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    const base = {
      action: 'batch-report-target', batchId, targetId: 'ws-a', requestId: 'report-1',
      expectedRevision: approved.body.revision, submissionId: submitted.body.submission.submissionId,
      reviewId: approved.body.review.reviewId, reportPath: 'report.md',
    }
    const first = await h.ask(base)
    assert.equal(first.status, 200, JSON.stringify(first.body))
    assert.equal(first.body.report.reportRevision, 1)
    const replay = await h.ask(base)
    assert.equal(replay.status, 200)
    assert.equal(replay.body.replayed, true)
    assert.equal(replay.body.report.reportId, first.body.report.reportId)

    // 同版本、不同内容：必须换修订号，不允许静默覆盖
    const conflict = await h.ask({
      ...base, requestId: 'report-conflict', expectedRevision: first.body.revision,
      reportPath: 'report-v2.md', reportRevision: 1,
    })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'REPORT_CONFLICT')

    const corrected = await h.ask({
      ...base, requestId: 'report-2', expectedRevision: first.body.revision,
      reportPath: 'report-v2.md', reportRevision: 2,
    })
    assert.equal(corrected.status, 200, JSON.stringify(corrected.body))
    assert.equal(corrected.body.report.reportRevision, 2)
    assert.equal(corrected.body.report.parentReportId, first.body.report.reportId)
  } finally { h.close() }
})

test('batch-summary 固定采纳版本并逐目标列出未回报原因', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    await register(h, 'user:carol', ['executor'], 'ws-b')
    const { batchId, revision } = await bootstrap(h, ['ws-a', 'ws-b'])
    const submitted = await submit(h, { batchId, revision })
    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    await h.ask({
      action: 'batch-report-target', requestId: 'report-1', batchId, targetId: 'ws-a',
      expectedRevision: approved.body.revision, submissionId: submitted.body.submission.submissionId,
      reviewId: approved.body.review.reviewId, reportPath: 'report.md',
    })
    const pending = await h.ask({
      action: 'task-submit', requestId: 'sub-b', batchId, targetId: 'ws-b',
      expectedRevision: approved.body.revision + 1, summary: 'B 交付待审',
      artifacts: [{ path: 'out.txt' }],
    }, CAROL)
    assert.equal(pending.status, 200, JSON.stringify(pending.body))

    const summary = await h.ask({ action: 'batch-summary', batchId, requestId: 'sum-1' })
    assert.equal(summary.status, 200, JSON.stringify(summary.body))
    assert.deepEqual(summary.body.summary.unreported, [{ targetId: 'ws-b', reason: 'REVIEW_PENDING' }])
    const markdown = readFileSync(summary.body.summary.path, 'utf8')
    assert.match(markdown, /未回报目标/)
    assert.match(markdown, /REVIEW_PENDING/)
    assert.match(markdown, /owner-registration（未核验）/)
    assert.match(markdown, /T-ws-a/)
  } finally { h.close() }
})

test('tracker 写入失败时提交保留批次侧记录并标为待恢复', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    const { batchId, revision } = await bootstrap(h)
    h.ledger.failures.recordSubmission = 1
    const failed = await submit(h, { batchId, revision })
    assert.equal(failed.status, 503)
    const got = await h.ask({ action: 'batch-get', batchId })
    assert.equal(got.body.targets[0].delivery.state, 'review_pending')
    // 原 requestId 重放：同一提交版本，不再新增提交
    const replay = await submit(h, { batchId, revision })
    assert.equal(replay.status, 200, JSON.stringify(replay.body))
    assert.equal(replay.body.replayed, true)
    assert.equal(h.store.listSubmissions(batchId, 'ws-a').length, 1)
  } finally { h.close() }
})

test('未注入交付端口时不外露交付动作', async () => {
  const h = harness()
  try {
    const bare = createBatchService({
      store: h.store,
      resolveTarget: async () => null,
      dispatch: async () => ({ status: 'accepted' }),
    })
    assert.ok(!bare.actions.includes('task-submit'))
    assert.ok(!bare.actions.includes('batch-report-target'))
    assert.ok(bare.actions.includes('batch-get'))
    await assert.rejects(bare.request('task-submit', OWNER, {}), error => error.code === 'TRACKER_UNAVAILABLE')
  } finally { h.close() }
})
