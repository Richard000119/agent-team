import { test } from 'node:test'
import assert from 'node:assert/strict'

import {
  OWNER, BOB,
  harness, bootstrap, register, submit,
} from './helpers/batch-delivery-fixture.js'

// 独立复核回归（契约 §7.1）：会话绑定、同会话切权、owner 提交复核、回报按提交版本隔离。
// 这些用例对应复核报告 B-1 与 B-2 的实测反例，修复前分别是 200 approved 与「回报串版」。

test('task-review 同一会话换成指挥槽位仍判自审', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'], 'ws-a', { sessionId: 'sess-alice' })
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)

    // 会话绑定：请求不带主体键，仍解析回 user:alice
    const sessionOnly = { kind: 'session', sessionId: 'sess-alice', workspaceId: 'ws-a' }
    const submitted = await submit(h, { batchId, revision, caller: sessionOnly })
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body))
    assert.equal(submitted.body.submission.principalKey, 'user:alice')

    // 同一会话换槽位：仍判自审，不再走「总指挥免登记」
    const commander = { kind: 'session', sessionId: 'sess-alice', workspaceId: 'ws-a', slot: 'overall-commander' }
    const denied = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, commander)
    assert.equal(denied.status, 409)
    assert.equal(denied.body.error.code, 'SELF_REVIEW_FORBIDDEN')

    // 未绑定的另一场会话没有审核角色
    const stranger = await h.ask({
      action: 'task-review', requestId: 'rev-2', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, { kind: 'session', sessionId: 'sess-alice-2', workspaceId: 'ws-a' })
    assert.equal(stranger.status, 403)
    assert.equal(stranger.body.error.code, 'PRINCIPAL_REQUIRED')

    // 另一个登记审核主体可以通过，并给出独立性依据
    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-3', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
    assert.equal(approved.body.independence.reviewerPrincipalKey, 'user:bob')
    assert.equal(approved.body.independence.distinct, true)
    assert.equal(approved.body.independence.verified, false)
  } finally { h.close() }
})

test('task-review owner 提交不能被控制台或指挥槽位自行复核', async () => {
  const h = harness()
  try {
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const submitted = await submit(h, { batchId, revision, caller: OWNER })
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body))
    assert.equal(submitted.body.submission.identitySource, 'owner-peer')

    const self = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, OWNER)
    assert.equal(self.status, 409)
    assert.equal(self.body.error.code, 'SELF_REVIEW_FORBIDDEN')

    const slot = await h.ask({
      action: 'task-review', requestId: 'rev-2', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, { kind: 'session', sessionId: 'sess-oc', workspaceId: 'ws-hq', slot: 'overall-commander' })
    assert.equal(slot.status, 403)
    assert.equal(slot.body.error.code, 'PRINCIPAL_REQUIRED')

    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-3', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
  } finally { h.close() }
})

test('一个会话只能绑定一个受信主体', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'], 'ws-a', { sessionId: 'sess-shared' })
    const denied = await h.ask({
      action: 'principal-register', requestId: 'reg-bob', principalKey: 'user:bob',
      label: 'bob', workspaceId: 'ws-a', roles: ['reviewer'], sessionId: 'sess-shared',
    })
    assert.equal(denied.status, 409)
    assert.equal(denied.body.error.code, 'SESSION_ALREADY_BOUND')
  } finally { h.close() }
})

test('未绑定会话与保留前缀都不能造出可审核主体', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'], 'ws-a', { sessionId: 'sess-alice' })
    const { batchId, revision } = await bootstrap(h)

    // 保留前缀只由服务端按来源生成：外部登记 session:/owner: 等于伪造会话或 owner 身份
    for (const key of ['session:unknown', 'owner:root']) {
      const denied = await h.ask({
        action: 'principal-register', requestId: `reg-${key}`, principalKey: key,
        label: key, workspaceId: 'ws-a', roles: ['reviewer'],
      })
      assert.equal(denied.status, 400, JSON.stringify(denied.body))
      assert.equal(denied.body.error.code, 'INVALID_FIELD')
    }

    // 没有绑定也没有主体键的会话不能提交：不允许用共享常量顶替主体
    const orphan = await submit(h, { batchId, revision, caller: { kind: 'session', sessionId: 'sess-orphan', workspaceId: 'ws-a' } })
    assert.equal(orphan.status, 403, JSON.stringify(orphan.body))
    assert.equal(orphan.body.error.code, 'PRINCIPAL_REQUIRED')

    // 无会话号的匿名调用同样拿不到主体
    const anonymous = await submit(h, { batchId, revision, caller: { kind: 'session' } })
    assert.equal(anonymous.status, 403, JSON.stringify(anonymous.body))
    assert.equal(anonymous.body.error.code, 'PRINCIPAL_REQUIRED')
  } finally { h.close() }
})

test('回报与未回报状态按提交版本隔离，不继承上一版回报', async () => {
  const h = harness()
  try {
    await register(h, 'user:alice', ['executor'])
    await register(h, 'user:bob', ['reviewer'])
    const { batchId, revision } = await bootstrap(h)
    const first = await submit(h, { batchId, revision })
    const approved1 = await h.ask({
      action: 'task-review', requestId: 'rev-1', batchId, targetId: 'ws-a',
      expectedRevision: first.body.revision, submissionId: first.body.submission.submissionId, decision: 'approved',
    }, BOB)
    const report1 = await h.ask({
      action: 'batch-report-target', requestId: 'report-1', batchId, targetId: 'ws-a',
      expectedRevision: approved1.body.revision, submissionId: first.body.submission.submissionId,
      reviewId: approved1.body.review.reviewId, reportPath: 'report.md',
    })
    assert.equal(report1.status, 200, JSON.stringify(report1.body))

    // 第二版提交通过审核但尚未回报：上一版回报不得算作这一版
    const second = await submit(h, { batchId, revision: report1.body.revision, requestId: 'sub-2', summary: '第二版' })
    assert.equal(second.status, 200, JSON.stringify(second.body))
    const approved2 = await h.ask({
      action: 'task-review', requestId: 'rev-2', batchId, targetId: 'ws-a',
      expectedRevision: second.body.revision, submissionId: second.body.submission.submissionId, decision: 'approved',
    }, BOB)
    assert.equal(approved2.status, 200, JSON.stringify(approved2.body))

    const pending = await h.ask({ action: 'batch-get', batchId })
    assert.equal(pending.status, 200, JSON.stringify(pending.body))
    const delivery = pending.body.targets[0].delivery
    assert.equal(delivery.state, 'approved')
    assert.equal(delivery.submission.submissionId, second.body.submission.submissionId)
    assert.equal(delivery.report, null)

    const summary1 = await h.ask({ action: 'batch-summary', batchId, requestId: 'sum-1' })
    assert.deepEqual(summary1.body.summary.unreported, [{ targetId: 'ws-a', reason: 'REPORT_MISSING' }])

    // 新提交版本的首版回报独立编号，父版本为空
    const report2 = await h.ask({
      action: 'batch-report-target', requestId: 'report-2', batchId, targetId: 'ws-a',
      expectedRevision: approved2.body.revision, submissionId: second.body.submission.submissionId,
      reviewId: approved2.body.review.reviewId, reportPath: 'report-v2.md',
    })
    assert.equal(report2.status, 200, JSON.stringify(report2.body))
    assert.equal(report2.body.report.reportRevision, 1)
    assert.equal(report2.body.report.parentReportId, null)

    const summary2 = await h.ask({ action: 'batch-summary', batchId, requestId: 'sum-2' })
    assert.deepEqual(summary2.body.summary.unreported, [])
  } finally { h.close() }
})

test('目标绑定的项目指挥必须先登记主体才能交付，且不能自己复核', async () => {
  const h = harness()
  try {
    await register(h, 'user:bob', ['reviewer'], 'ws-a')
    const { batchId, revision } = await bootstrap(h)

    // 指挥槽位在接单口径里已授权，但交付需要可追溯主体：未登记的指挥槽位被拒（N-19 现状）
    const commander = {
      kind: 'session', sessionId: 'sess-ws-a', workspaceId: 'ws-a',
      slot: 'project-commander', bindingId: 'bind-ws-a', revision: 1,
    }
    const denied = await submit(h, { batchId, revision, caller: commander })
    assert.equal(denied.status, 403, JSON.stringify(denied.body))
    assert.equal(denied.body.error.code, 'PRINCIPAL_REQUIRED')

    // 同一会话按 §7.1 登记主体后即可交付
    await register(h, 'user:dana', ['executor'], 'ws-a', { sessionId: 'sess-ws-a' })
    const submitted = await submit(h, { batchId, revision, caller: commander, summary: '指挥登记后交付' })
    assert.equal(submitted.status, 200, JSON.stringify(submitted.body))

    // 该会话不能拿自己当审核人；登记审核人可复核，独立性依据标注未核验
    const selfReview = await h.ask({
      action: 'task-review', requestId: 'rev-cmd', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId,
      decision: 'approved',
    }, commander)
    assert.equal(selfReview.status, 409, JSON.stringify(selfReview.body))
    assert.equal(selfReview.body.error.code, 'SELF_REVIEW_FORBIDDEN')

    const approved = await h.ask({
      action: 'task-review', requestId: 'rev-bob', batchId, targetId: 'ws-a',
      expectedRevision: submitted.body.revision, submissionId: submitted.body.submission.submissionId,
      decision: 'approved',
    }, BOB)
    assert.equal(approved.status, 200, JSON.stringify(approved.body))
    assert.equal(approved.body.independence.identitySource, 'owner-registration')
    assert.equal(approved.body.independence.verified, false)
    assert.equal(approved.body.independence.distinct, true)
  } finally { h.close() }
})
