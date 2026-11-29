import { test } from 'node:test'
import assert from 'node:assert/strict'

import { harness, bootstrap } from './helpers/batch-delivery-fixture.js'

// 现场排查（projects/batch-traceability/reports/field-diagnosis-2026-11-29.md）的三处修复：
// 1) 看板要如实带出目标工作区当前的项目指挥，派发前提不能只藏在接口错误码里；
// 2) 没有项目指挥时，下一步提示要说清 ROLE_NOT_BOUND，而不是让人反复点“派发”；
// 3) batch-get 与 batch-board 共用同一份关批依据（closeDecision）。

test('batch-board: 目标行带出实时项目指挥', async () => {
  const h = harness()
  try {
    const { batchId } = await bootstrap(h)
    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.status, 200, JSON.stringify(board.body))
    const row = board.body.targets.find(target => target.targetId === 'ws-a')
    assert.deepEqual(row.commander, {
      sessionId: 'sess-ws-a', bindingId: 'bind-ws-a', revision: 1, modelState: null,
    })
    assert.notEqual(row.guide.title, '目标工作区还没有项目指挥：先绑定再下发')
  } finally { h.close() }
})

test('batch-board: 目标工作区没有项目指挥时给出绑定提示而不是派发提示', async () => {
  const h = harness()
  try {
    const { batchId } = await bootstrap(h, ['ws-a', 'ws-b'], [])
    // 模拟现场：目标工作区当前没有项目指挥绑定。
    h.targets.get('ws-a').commander = null
    const board = await h.ask({ action: 'batch-board', batchId })
    assert.equal(board.status, 200, JSON.stringify(board.body))
    const row = board.body.targets.find(target => target.targetId === 'ws-a')
    assert.equal(row.commander, null)
    assert.equal(row.guide.action, null)
    assert.equal(row.guide.title, '目标工作区还没有项目指挥：先绑定再下发')
    assert.match(row.guide.nextStep, /ROLE_NOT_BOUND/)
    assert.match(row.guide.template, /batch-dispatch-target 返回 409 ROLE_NOT_BOUND/)
    // 有指挥的目标不受影响。
    const other = board.body.targets.find(target => target.targetId === 'ws-b')
    assert.ok(other.commander)
    assert.notEqual(other.guide.title, '目标工作区还没有项目指挥：先绑定再下发')
  } finally { h.close() }
})

test('batch-get: 关批后与看板返回同一份 closeDecision', async () => {
  const h = harness()
  try {
    const { batchId } = await bootstrap(h)
    const board = await h.ask({ action: 'batch-board', batchId })
    const revision = board.body.batch.revision
    const decision = {
      closedAt: '2026-11-29T02:00:00.000Z',
      subject: 'owner:owner',
      note: '现场排查：关批依据要能被 batch-get 读到',
      targets: [{ targetId: 'ws-a', kind: 'waiver', waiver: { reason: '排查用' } }],
      basisHash: 'hash-fixture',
    }
    h.store.tx(db => db.prepare('UPDATE batches SET state = ?, closed_at = ?, close_decision = ? WHERE batch_id = ?')
      .run('closed', decision.closedAt, JSON.stringify(decision), batchId))

    const got = await h.ask({ action: 'batch-get', batchId })
    assert.equal(got.status, 200, JSON.stringify(got.body))
    assert.equal(got.body.batch.state, 'closed')
    assert.deepEqual(got.body.batch.closeDecision, decision)
    assert.equal(got.body.batch.revision, revision)

    const after = await h.ask({ action: 'batch-board', batchId })
    assert.deepEqual(after.body.batch.closeDecision, decision)
  } finally { h.close() }
})
