import { test } from 'node:test'
import { DatabaseSync } from 'node:sqlite'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { runBridge } from '../src/core.js'
import { fixture, python } from './helpers/p0-fixture.js'

import { createBatchStore } from '../src/batch-store.js'
import { createBatchService } from '../src/batch-service.js'
import { createBatchApi } from '../src/batch-api.js'
import { createSessionLinkRuntime } from '../src/session-link-runtime.js'

// 守门判据打在真实执行路径上：生产路由走的就是 api.handle() -> service.request() -> store，
// 本用例调用同一条链路，不测任何旁路辅助函数。

const OWNER = { kind: 'owner' }
const OVERALL = { kind: 'session', sessionId: 'sess-oc', workspaceId: 'ws-hq', slot: 'overall-commander' }
const COMMANDER_A = { kind: 'session', sessionId: 'sess-a', workspaceId: 'ws-a', slot: 'project-commander' }

function harness(resolveAcceptanceTask) {
  const root = mkdtempSync(join(tmpdir(), 'batch-service-'))
  const store = createBatchStore({ controlRoot: root })
  const targets = new Map([
    ['ws-a', { workspaceId: 'ws-a', displayName: '工作区 A', commander: { bindingId: 'bind-a', revision: 3, sessionId: 'sess-a' }, bindingState: 'bound' }],
    ['ws-b', { workspaceId: 'ws-b', displayName: '工作区 B', commander: { bindingId: 'bind-b', revision: 1, sessionId: 'sess-b' }, bindingState: 'bound' }],
    ['ws-c', { workspaceId: 'ws-c', displayName: '工作区 C', commander: { bindingId: 'bind-c', revision: 1, sessionId: 'sess-c' }, bindingState: 'bound' }],
    ['ws-d', { workspaceId: 'ws-d', displayName: '工作区 D', commander: null, bindingState: 'unbound', bindingNote: '目标工作区没有项目指挥绑定' }],
  ])
  const calls = []
  const commands = new Map()
  const plans = new Map()
  const claims = new Map()
  const service = createBatchService({
    store,
    resolveAcceptanceTask,
    readClaim: async (workspaceId, operationId) => claims.get(workspaceId + '|' + operationId),
    resolveTarget: async workspaceId => targets.get(workspaceId) ?? null,
    resolveCaller: async sessionId => (sessionId === 'sess-a' ? COMMANDER_A : null),
    dispatch: async request => {
      calls.push(request)
      const plan = plans.get(request.workspaceId)
      if (plan) return plan(request)
      return { status: 'accepted', accepted: true, commandId: `cmd-${calls.length}` }
    },
    readCommand: async (workspaceId, operationId) => commands.get(`${workspaceId}|${operationId}`) ?? null,
  })
  const api = createBatchApi({ service, resolveAuth: async (_body, call) => call?.caller ?? OWNER })
  const close = () => { store.close(); rmSync(root, { recursive: true, force: true }) }
  return { root, store, service, api, calls, commands, plans, claims, targets, close }
}

const createBody = (requestId, targets = [{ targetId: 'ws-a', workspaceId: 'ws-a' }]) => ({
  action: 'batch-create', requestId, sourceWorkspaceId: 'ws-src', title: '批次标题', targets,
})

async function createBatch(api, requestId = 'create-1', targets) {
  const response = await api.handle(createBody(requestId, targets), { caller: OWNER })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body
}

async function currentRevision(api, batchId) {
  const response = await api.handle({ action: 'batch-get', batchId }, { caller: OWNER })
  assert.equal(response.status, 200, JSON.stringify(response.body))
  return response.body.batch.revision
}

test('batch-create 记录真实目标快照与项目指挥绑定', async () => {
  const h = harness()
  try {
    const body = await createBatch(h.api, 'create-1', [
      { targetId: 'ws-a', workspaceId: 'ws-a' },
      { targetId: 'ws-b', workspaceId: 'ws-b' },
    ])
    assert.equal(body.batch.title, '批次标题')
    assert.equal(body.targets.length, 2)
    assert.equal(body.targets[0].commanderBindingId, 'bind-a')
    assert.equal(body.targets[0].commanderRevision, 3)
    assert.equal(body.batch.revision, 1)
  } finally { h.close() }
})

test('batch-create 同一 requestId 与同一指纹重放返回原批次', async () => {
  const h = harness()
  try {
    const first = await createBatch(h.api, 'create-1')
    const second = await h.api.handle(createBody('create-1'), { caller: OWNER })
    assert.equal(second.status, 200)
    assert.equal(second.body.replayed, true)
    assert.equal(second.body.batch.batchId, first.batch.batchId)
    assert.equal(second.body.targets.length, first.targets.length)
  } finally { h.close() }
})

test('batch-create 同一 requestId 指纹冲突时拒绝，且不泄露原操作内容', async () => {
  const h = harness()
  try {
    await createBatch(h.api, 'create-1')
    const conflict = await h.api.handle({ ...createBody('create-1'), title: '另一个标题' }, { caller: OWNER })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'REQUEST_ID_CONFLICT')
    assert.ok(!JSON.stringify(conflict.body.error).includes('批次标题'), '错误信息泄露了原操作内容')
    assert.ok(!JSON.stringify(conflict.body.error).includes('batch-'), '错误信息泄露了原操作标识')
  } finally { h.close() }
})

test('batch-dispatch-target 成功派发并登记 attempt 与 operationId', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api)
    const response = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: 1, text: '派发正文',
    }, { caller: OWNER })
    assert.equal(response.status, 200, JSON.stringify(response.body))
    assert.equal(response.body.status, 'accepted')
    assert.equal(response.body.attemptNo, 1)
    assert.ok(response.body.operationId)
    assert.equal(h.calls.length, 1)
    assert.equal(h.calls[0].operationId, response.body.operationId)
    assert.equal(h.calls[0].text, '派发正文')
    assert.deepEqual(h.calls[0].target, { kind: 'commander', bindingId: 'bind-a', expectedRevision: 3 })
  } finally { h.close() }
})

test('同一 requestId 重放派发返回原尝试且不产生第二次投递', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api)
    const body = {
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: 1, text: '派发正文',
    }
    const first = await h.api.handle(body, { caller: OWNER })
    const second = await h.api.handle(body, { caller: OWNER })
    assert.equal(second.status, 200)
    assert.equal(second.body.replayed, true)
    assert.equal(second.body.operationId, first.body.operationId)
    assert.equal(h.calls.length, 1, '重放不得产生第二次投递')
  } finally { h.close() }
})

test('同一 requestId 换正文触发请求 ID 冲突，且真实前置已经登记', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api)
    const body = {
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: 1, text: '派发正文',
    }
    const first = await h.api.handle(body, { caller: OWNER })
    assert.equal(first.status, 200)
    const conflict = await h.api.handle({ ...body, text: '改了正文的另一个意图' }, { caller: OWNER })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'REQUEST_ID_CONFLICT')
    assert.equal(h.calls.length, 1, '冲突不得触发投递')
  } finally { h.close() }
})

test('同一目标的未结算投递尝试阻止第二次投递', async () => {
  const h = harness()
  try {
    h.plans.set('ws-b', () => ({ status: 'unknown', accepted: false, failureCode: 'DELIVERY_TIMEOUT' }))
    const created = await createBatch(h.api, 'create-1', [{ targetId: 'ws-b', workspaceId: 'ws-b' }])
    const first = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-b', expectedRevision: 1, text: '正文',
    }, { caller: OWNER })
    assert.equal(first.body.status, 'unknown')
    const second = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-2', batchId: created.batch.batchId,
      targetId: 'ws-b', expectedRevision: await currentRevision(h.api, created.batch.batchId), text: '正文',
    }, { caller: OWNER })
    assert.equal(second.status, 409)
    assert.equal(second.body.error.code, 'ATTEMPT_UNSETTLED')
    assert.equal(second.body.error.operationId, first.body.operationId)
    assert.equal(h.calls.length, 1, '未结算目标不得产生第二次投递')
  } finally { h.close() }
})

test('预期修订号不一致时拒绝并回告当前修订号', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api)
    const response = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: 999, text: '正文',
    }, { caller: OWNER })
    assert.equal(response.status, 409)
    assert.equal(response.body.error.code, 'REVISION_MISMATCH')
    assert.equal(response.body.error.currentRevision, 1)
    assert.equal(h.calls.length, 0)
  } finally { h.close() }
})

test('目标项目指挥绑定变更后要求按新绑定重新确认', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api)
    h.targets.set('ws-a', { workspaceId: 'ws-a', displayName: '工作区 A', commander: { bindingId: 'bind-a', revision: 9, sessionId: 'sess-a' }, bindingState: 'bound' })
    const response = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: 1, text: '正文',
    }, { caller: OWNER })
    assert.equal(response.status, 409)
    assert.equal(response.body.error.code, 'BINDING_STALE')
    assert.equal(h.calls.length, 0)
  } finally { h.close() }
})

test('没有项目指挥绑定的目标被明确拒绝', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api, 'create-1', [{ targetId: 'ws-d', workspaceId: 'ws-d' }])
    assert.equal(created.targets[0].bindingState, 'unbound')
    const response = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-d', expectedRevision: 1, text: '正文',
    }, { caller: OWNER })
    assert.equal(response.status, 409)
    assert.equal(response.body.error.code, 'ROLE_NOT_BOUND')
    assert.equal(h.calls.length, 0)
  } finally { h.close() }
})

test('中断后按原 operationId 查证补齐状态，且不产生第二次投递', async () => {
  const h = harness()
  try {
    h.plans.set('ws-c', request => {
      // 宿主已接收并登记了 Command，但批次侧在收到回执前中断。
      h.commands.set(`${request.workspaceId}|${request.operationId}`, { id: 'cmd-real', status: 'accepted' })
      throw Object.assign(Error('模拟投递过程中断'), { code: 'DELIVERY_EXCEPTION' })
    })
    const created = await createBatch(h.api, 'create-1', [{ targetId: 'ws-c', workspaceId: 'ws-c' }])
    const dispatched = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-c', expectedRevision: 1, text: '正文',
    }, { caller: OWNER })
    assert.equal(dispatched.status, 200)
    assert.equal(dispatched.body.status, 'unknown')
    const operationId = dispatched.body.operationId
    assert.equal(h.calls.length, 1)

    const reconciled = await h.api.handle({ action: 'batch-reconcile', operationId }, { caller: OWNER })
    assert.equal(reconciled.status, 200, JSON.stringify(reconciled.body))
    assert.equal(reconciled.body.status, 'accepted')
    assert.equal(reconciled.body.commandId, 'cmd-real')
    assert.equal(reconciled.body.operationId, operationId)
    assert.equal(h.calls.length, 1, '查证不得产生第二次投递')

    const again = await h.api.handle({ action: 'batch-reconcile', operationId }, { caller: OWNER })
    assert.equal(again.body.replayed, true)
    assert.equal(h.calls.length, 1)
  } finally { h.close() }
})

test('Command 已登记但宿主结果未知时只查证、不新发、保留 unknown', async () => {
  const h = harness()
  try {
    h.plans.set('ws-c', request => {
      h.commands.set(`${request.workspaceId}|${request.operationId}`, { id: 'cmd-real', status: 'submitted' })
      throw Object.assign(Error('模拟投递过程中断'), { code: 'DELIVERY_EXCEPTION' })
    })
    const created = await createBatch(h.api, 'create-1', [{ targetId: 'ws-c', workspaceId: 'ws-c' }])
    const dispatched = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-c', expectedRevision: 1, text: '正文',
    }, { caller: OWNER })
    assert.equal(dispatched.body.status, 'unknown')
    const reconciled = await h.api.handle({ action: 'batch-reconcile', operationId: dispatched.body.operationId }, { caller: OWNER })
    assert.equal(reconciled.body.status, 'unknown')
    assert.equal(reconciled.body.commandId, 'cmd-real')
    assert.equal(h.calls.length, 1, '查证不得产生第二次投递')
  } finally { h.close() }
})

test('批次已预留但 Command 未登记时保留原 operationId，且不据此新发', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api)
    // 在批次事务写入预留后、写入结算结果前注入一次存储故障，模拟中断。
    const realUpdate = h.store.updateAttempt.bind(h.store)
    let broken = true
    h.store.updateAttempt = attempt => {
      if (broken) { broken = false; throw Object.assign(Error('模拟结算写入失败'), { code: 'STORAGE_UNAVAILABLE' }) }
      return realUpdate(attempt)
    }
    const dispatched = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: 1, text: '正文',
    }, { caller: OWNER })
    assert.equal(dispatched.status, 503)
    const stored = h.store.listAttempts(created.batch.batchId, 'ws-a')[0]
    assert.equal(stored.status, 'reserved')
    assert.equal(h.calls.length, 1)

    const reconciled = await h.api.handle({ action: 'batch-reconcile', operationId: stored.operationId }, { caller: OWNER })
    assert.equal(reconciled.status, 200)
    assert.equal(reconciled.body.status, 'reserved')
    assert.equal(reconciled.body.errorCode, 'COMMAND_NOT_REGISTERED')
    assert.equal(h.calls.length, 1, '查证不得产生第二次投递')

    const retry = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-2', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: await currentRevision(h.api, created.batch.batchId), text: '正文',
    }, { caller: OWNER })
    assert.equal(retry.status, 409)
    assert.equal(retry.body.error.code, 'ATTEMPT_UNSETTLED')
    assert.equal(h.calls.length, 1, '未登记的预留不得成为新发依据')
  } finally { h.close() }
})

test('越权查询被拒：部分可见调用方看不到其它目标的正文、错误、数量与汇总', async () => {
  const h = harness()
  try {
    h.plans.set('ws-b', () => ({ status: 'rejected', accepted: false, failureCode: 'WORKSPACE_FORBIDDEN', failureMessage: '目标工作区拒绝接收' }))
    const created = await createBatch(h.api, 'create-1', [
      { targetId: 'ws-a', workspaceId: 'ws-a' },
      { targetId: 'ws-b', workspaceId: 'ws-b' },
      { targetId: 'ws-c', workspaceId: 'ws-c' },
    ])
    await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-b', expectedRevision: 1, text: '工作区 B 的机密正文',
    }, { caller: OWNER })

    const scoped = await h.api.handle({ action: 'batch-get', batchId: created.batch.batchId }, { caller: COMMANDER_A })
    assert.equal(scoped.status, 200)
    assert.equal(scoped.body.targets.length, 1)
    assert.equal(scoped.body.targets[0].targetId, 'ws-a')
    assert.equal(scoped.body.totalTargetCount, 1, '数量必须按同一范围过滤')
    assert.equal(scoped.body.summary.targets, 1)
    assert.deepEqual(scoped.body.truncatedTargetIds, [])
    const dump = JSON.stringify(scoped.body)
    assert.ok(!dump.includes('ws-b'), '泄露了不可见目标')
    assert.ok(!dump.includes('ws-c'), '泄露了不可见目标')
    assert.ok(!dump.includes('机密正文'), '泄露了不可见目标的正文')
    assert.ok(!dump.includes('WORKSPACE_FORBIDDEN'), '泄露了不可见目标的错误')
    assert.ok(!dump.includes('拒绝接收'), '泄露了不可见目标的错误正文')

    const forbidden = await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-2', batchId: created.batch.batchId,
      targetId: 'ws-b', expectedRevision: 1, text: '正文',
    }, { caller: COMMANDER_A })
    assert.equal(forbidden.status, 403)
    assert.equal(forbidden.body.error.code, 'MANAGEMENT_FORBIDDEN')
    assert.equal(h.calls.length, 1)

    const deniedCreate = await h.api.handle(createBody('create-9'), { caller: COMMANDER_A })
    assert.equal(deniedCreate.status, 403)
    assert.equal(deniedCreate.body.error.code, 'MANAGEMENT_FORBIDDEN')
  } finally { h.close() }
})

test('越权查证被拒且不泄露不可见目标是否存在', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api, 'create-1', [
      { targetId: 'ws-a', workspaceId: 'ws-a' },
      { targetId: 'ws-b', workspaceId: 'ws-b' },
    ])
    const forbidden = await h.api.handle({ action: 'batch-reconcile', batchId: created.batch.batchId, targetId: 'ws-b' }, { caller: COMMANDER_A })
    assert.equal(forbidden.status, 403)
    assert.equal(forbidden.body.error.code, 'WORKSPACE_FORBIDDEN')
    const unknown = await h.api.handle({ action: 'batch-reconcile', operationId: 'never-existed' }, { caller: COMMANDER_A })
    assert.equal(unknown.status, 403)
    assert.equal(unknown.body.error.code, 'WORKSPACE_FORBIDDEN')
    assert.equal(unknown.body.error.code, forbidden.body.error.code, '不可见与不存在必须不可区分')
  } finally { h.close() }
})

test('历史补关联只记引用，不触发派发', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api, 'create-1', [{ targetId: 'ws-b', workspaceId: 'ws-b' }])
    const attached = await h.api.handle({
      action: 'batch-attach-dispatch', requestId: 'a-1', batchId: created.batch.batchId,
      targetId: 'ws-b', workspaceId: 'ws-b', operationId: 'legacy-op-1', originalRequestId: 'legacy-req-1',
      reason: '补录历史派发',
    }, { caller: OWNER })
    assert.equal(attached.status, 200, JSON.stringify(attached.body))
    assert.equal(attached.body.dispatched, false)
    assert.equal(attached.body.link.operationId, 'legacy-op-1')
    assert.equal(h.calls.length, 0, '补关联不得触发派发')

    const replay = await h.api.handle({
      action: 'batch-attach-dispatch', requestId: 'a-1', batchId: created.batch.batchId,
      targetId: 'ws-b', workspaceId: 'ws-b', operationId: 'legacy-op-1', originalRequestId: 'legacy-req-1',
      reason: '补录历史派发',
    }, { caller: OWNER })
    assert.equal(replay.body.replayed, true)

    const mismatch = await h.api.handle({
      action: 'batch-attach-dispatch', requestId: 'a-2', batchId: created.batch.batchId,
      targetId: 'ws-b', workspaceId: 'ws-a', operationId: 'legacy-op-2',
    }, { caller: OWNER })
    assert.equal(mismatch.status, 409)
    assert.equal(mismatch.body.error.code, 'TARGET_MISMATCH')
  } finally { h.close() }
})

test('历史补关联拒绝归属不符、已有冲突尝试与已归其他批次', async () => {
  const h = harness()
  try {
    const created = await createBatch(h.api, 'create-1', [
      { targetId: 'ws-a', workspaceId: 'ws-a' },
      { targetId: 'ws-b', workspaceId: 'ws-b' },
    ])
    // 已归其他批次
    const other = await createBatch(h.api, 'create-2', [{ targetId: 'ws-b', workspaceId: 'ws-b' }])
    await h.api.handle({
      action: 'batch-attach-dispatch', requestId: 'a-1', batchId: other.batch.batchId,
      targetId: 'ws-b', workspaceId: 'ws-b', operationId: 'legacy-op-1',
    }, { caller: OWNER })
    const cross = await h.api.handle({
      action: 'batch-attach-dispatch', requestId: 'a-2', batchId: created.batch.batchId,
      targetId: 'ws-b', workspaceId: 'ws-b', operationId: 'legacy-op-1',
    }, { caller: OWNER })
    assert.equal(cross.status, 409)
    assert.equal(cross.body.error.code, 'DISPATCH_ALREADY_LINKED')

    // 已有冲突尝试
    h.plans.set('ws-a', () => ({ status: 'unknown', accepted: false, failureCode: 'DELIVERY_TIMEOUT' }))
    await h.api.handle({
      action: 'batch-dispatch-target', requestId: 'd-1', batchId: created.batch.batchId,
      targetId: 'ws-a', expectedRevision: 1, text: '正文',
    }, { caller: OWNER })
    const conflict = await h.api.handle({
      action: 'batch-attach-dispatch', requestId: 'a-3', batchId: created.batch.batchId,
      targetId: 'ws-a', workspaceId: 'ws-a', operationId: 'legacy-op-9',
    }, { caller: OWNER })
    assert.equal(conflict.status, 409)
    assert.equal(conflict.body.error.code, 'ATTEMPT_CONFLICT')

    // 只有 owner 能补关联
    const denied = await h.api.handle({
      action: 'batch-attach-dispatch', requestId: 'a-4', batchId: created.batch.batchId,
      targetId: 'ws-b', workspaceId: 'ws-b', operationId: 'legacy-op-4',
    }, { caller: OVERALL })
    assert.equal(denied.status, 403)
    assert.equal(denied.body.error.code, 'MANAGEMENT_FORBIDDEN')
  } finally { h.close() }
})

test('未知动作与非法字段被拒绝', async () => {
  const h = harness()
  try {
    const unknown = await h.api.handle({ action: 'batch-unknown' }, { caller: OWNER })
    assert.equal(unknown.status, 400)
    assert.equal(unknown.body.error.code, 'INVALID_FIELD')
    const badField = await h.api.handle({ action: 'batch-get', batchId: 'x', auth: { kind: 'owner' } }, { caller: OWNER })
    assert.equal(badField.status, 400)
    assert.equal(badField.body.error.code, 'UNKNOWN_FIELD')
  } finally { h.close() }
})

test('接单中断保留原意图，重开数据库沿原创建标识恢复', async t => {
  const workspace = await fixture()
  t.after(() => rmSync(workspace.root, { recursive: true, force: true }))
  const bridge = fileURLToPath(new URL('../src/bridge.py', import.meta.url))
  const { workspaceKey, missionIdentity } = workspace.scope
  let taskEntityId
  let interrupt = true
  let allowInterruption
  let trackerCommitted
  const didCommit = new Promise(resolve => { trackerCommitted = resolve })
  const allowFailure = new Promise(resolve => { allowInterruption = resolve })
  const h = harness(async ({ workspaceId, creationId, mode, selection }) => {
    const { taskRef } = await runBridge(python, bridge, workspace.root, {
      action: 'batch-resolve-task', workspaceId: workspace.scope.workspaceId, creationId, mode,
      selection: { ...selection, ...(mode === 'existing' ? { workspaceId: workspace.scope.workspaceId } : {}) },
    })
    if (!taskRef) return null
    taskEntityId ??= taskRef.taskEntityId
    assert.equal(taskRef.taskEntityId, taskEntityId)
    if (interrupt) {
      trackerCommitted()
      await allowFailure
      throw Error('tracker committed before interruption')
    }
    return { ...taskRef, workspaceId }
  })
  try {
    const { batch } = await createBatch(h.api)
    const dispatched = await h.api.handle({
      action: 'batch-dispatch-target', batchId: batch.batchId, targetId: 'ws-a',
      requestId: 'dispatch-accept', expectedRevision: batch.revision, text: 'go',
    })
    assert.equal(dispatched.status, 200, JSON.stringify(dispatched.body))
    const attempt = h.store.listAttempts(batch.batchId, 'ws-a')[0]
    h.commands.set('ws-a|' + attempt.operationId, { id: 'cmd-a', workspaceId: 'ws-a', operationId: attempt.operationId, deliveryTarget: { sessionId: 'sess-a' }, delivery: { status: 'accepted' } })
    const request = {
      action: 'batch-accept-target', batchId: batch.batchId, targetId: 'ws-a',
      requestId: 'accept-1', expectedRevision: await currentRevision(h.api, batch.batchId),
      createTask: { workspaceKey, missionId: missionIdentity.missionId, missionGeneration: missionIdentity.generation,
        taskId: 'T1', title: 'Task', team: 'engineering', role: 'developer', acceptance: 'check' },
    }
    const caller = { ...COMMANDER_A, bindingId: 'bind-a', revision: 3 }
    assert.equal((await h.api.handle(request)).status, 403)
    const foreignRef = {
      workspaceId: 'ws-b', workspaceKey: 'key-b', missionId: 'm-b', missionGeneration: '1',
      taskEntityId: 't-b', taskGeneration: '1', taskId: 'T1',
    }
    const { createTask, ...base } = request
    const foreign = await h.api.handle({ ...base, taskRef: foreignRef }, { caller })
    assert.equal(foreign.body.error.code, 'TASK_BINDING_UNAVAILABLE')
    const stale = await h.api.handle(request, { caller: { ...caller, revision: 2 } })
    assert.equal(stale.body.error.code, 'BINDING_STALE')
    const first = h.api.handle(request, { caller })
    await didCommit
    const competitor = await h.api.handle({ ...request, requestId: 'accept-2' }, { caller })
    assert.equal(competitor.body.stage, 'reserved')
    const conflict = await h.api.handle({ ...request, requestId: 'accept-3', createTask: { ...createTask, taskId: 'T2' } }, { caller })
    assert.equal(conflict.body.error.code, 'ASSOCIATION_CONFLICT')
    allowInterruption()
    assert.equal((await first).status, 503)
    h.store.close()
    interrupt = false
    // Reproduce the task-ledger commit surviving while the P0 identity transaction rolls back.
    const taskPath = join(workspace.root, 'projects', 'crm-options', 'tasks.json')
    const committedLedger = readFileSync(taskPath, 'utf8')
    const identityDb = new DatabaseSync(join(workspace.root, '.agent-team-workbench-p0', 'p0.sqlite3'))
    try {
      identityDb.prepare('DELETE FROM identities WHERE entity_id=?').run(taskEntityId)
    } finally { identityDb.close() }
    taskEntityId = null
    await h.service.recoverAcceptances()
    assert.equal(readFileSync(taskPath, 'utf8'), committedLedger)
    assert.equal(h.store.getAssociation(batch.batchId, 'ws-a').result.taskRef.taskEntityId, taskEntityId)
    const result = await h.api.handle(request, { caller })
    assert.equal(result.status, 200, JSON.stringify(result.body))
    assert.equal(result.body.association.taskRef.taskId, 'T1')
    assert.equal(result.body.association.taskRef.taskEntityId, taskEntityId)
    const ledger = JSON.parse(readFileSync(join(workspace.root, 'projects', 'crm-options', 'tasks.json'), 'utf8'))
    assert.equal(ledger.tasks.filter(task => task.id === 'T1').length, 1)
    const replay = await h.api.handle(request, { caller })
    assert.deepEqual(replay.body.association, result.body.association)

    const next = await createBatch(h.api, 'link-create')
    const nextDispatch = await h.api.handle({
      action: 'batch-dispatch-target', batchId: next.batch.batchId, targetId: 'ws-a',
      requestId: 'link-dispatch', expectedRevision: next.batch.revision, text: 'go',
    })
    assert.equal(nextDispatch.status, 200)
    const nextAttempt = h.store.listAttempts(next.batch.batchId, 'ws-a')[0]
    h.commands.set('ws-a|' + nextAttempt.operationId, {
      id: 'cmd-b', workspaceId: 'ws-a', operationId: nextAttempt.operationId,
      deliveryTarget: { sessionId: 'sess-a' }, delivery: { status: 'unknown' },
    })
    h.claims.set('ws-a|' + nextAttempt.operationId, {
      workspaceId: 'ws-a', requestId: nextAttempt.operationId, commandId: 'cmd-b', childSessionId: 'sess-a',
      times: { claimedAt: '2026-11-28T00:00:00Z' }, evidence: { claimedSeq: 5, claimSource: 'agent/inbox/claimed' },
    })
    const linked = await h.api.handle({
      ...base, batchId: next.batch.batchId, requestId: 'link-accept',
      expectedRevision: await currentRevision(h.api, next.batch.batchId),
      taskRef: result.body.association.taskRef,
    }, { caller })
    assert.equal(linked.status, 200, JSON.stringify(linked.body))
    assert.equal(linked.body.association.mode, 'existing')
    assert.equal(linked.body.association.receipt.kind, 'claim')
    assert.deepEqual(linked.body.association.taskRef, result.body.association.taskRef)

  } finally { allowInterruption(); h.close() }
})

test('接单工具只把宿主执行上下文解析出的会话传给服务', async t => {
  const root = mkdtempSync(join(tmpdir(), 'batch-tool-'))
  const agent = { id: 'sess-a', session: { header: { id: 'sess-a', cwd: root } } }
  const names = new Map()
  const calls = []
  const host = {
    tools: { register(def) { names.set(def.name, def); return () => names.delete(def.name) } },
    agents: { get: id => id === agent.id ? agent : null },
    workingDirectory: { get: () => root },
  }
  const registry = { list: () => [{ id: 'ws-a', path: root, sessionIds: [agent.id] }] }
  const runtime = createSessionLinkRuntime({
    root, registry, lookup: key => host[key], loadTools: async () => ({ defineTool: def => def }),
    batchAcceptance: async (action, auth, input) => { calls.push({ action, auth, input }); return { ok: true } },
  })
  t.after(async () => { await runtime.close(); rmSync(root, { recursive: true, force: true }) })
  await runtime.ready
  const tool = names.get('batch_accept_target')
  assert.ok(tool)
  const input = { batchId: 'batch-a', targetId: 'ws-a', requestId: 'accept-1', expectedRevision: 1 }
  assert.equal((await runtime.request({ ...input, contractVersion: 1, action: 'batch-accept-target' })).status, 403)
  assert.equal(JSON.parse(await tool.execute({ ...input, sessionId: 'sess-a' }, { agent })).ok, false)
  assert.equal(JSON.parse(await tool.execute(input, { agent: structuredClone(agent) })).ok, false)
  assert.equal(JSON.parse(await tool.execute(input, { agent })).ok, true)
  assert.equal(calls.length, 1)
  assert.equal(calls[0].auth.sessionId, agent.id)
  assert.deepEqual(calls[0].input, input)
})

test('查证仅补记可核实结果，显式接管沿用原创建标识并记录两代绑定', async t => {
  const workspace = await fixture()
  t.after(() => rmSync(workspace.root, { recursive: true, force: true }))
  const bridge = fileURLToPath(new URL('../src/bridge.py', import.meta.url))
  const { workspaceKey, missionIdentity } = workspace.scope
  const tasksPath = join(workspace.root, 'projects', 'crm-options', 'tasks.json')
  const calls = []
  const h = harness(async intent => {
    calls.push(intent)
    if (intent.mode === 'created' && intent.bindingId === 'bind-a') return null
    const { taskRef } = await runBridge(python, bridge, workspace.root, {
      action: 'batch-resolve-task', ...intent, workspaceId: workspace.scope.workspaceId,
    })
    return taskRef ? { ...taskRef, workspaceId: 'ws-a' } : null
  })
  try {
    const { batch } = await createBatch(h.api)
    const dispatch = await h.api.handle({
      action: 'batch-dispatch-target', batchId: batch.batchId, targetId: 'ws-a',
      requestId: 'dispatch-accept', expectedRevision: batch.revision, text: 'go',
    })
    assert.equal(dispatch.status, 200)
    const attempt = h.store.listAttempts(batch.batchId, 'ws-a')[0]
    h.commands.set('ws-a|' + attempt.operationId, {
      id: 'cmd-a', workspaceId: 'ws-a', operationId: attempt.operationId,
      deliveryTarget: { sessionId: 'sess-a' }, delivery: { status: 'accepted' },
    })
    const original = { ...COMMANDER_A, bindingId: 'bind-a', revision: 3 }
    const successor = { ...COMMANDER_A, sessionId: 'sess-next', bindingId: 'bind-next', revision: 4 }
    const accept = {
      action: 'batch-accept-target', batchId: batch.batchId, targetId: 'ws-a',
      requestId: 'accept-1', expectedRevision: await currentRevision(h.api, batch.batchId),
      createTask: { workspaceKey, missionId: missionIdentity.missionId, missionGeneration: missionIdentity.generation,
        taskId: 'T1', title: 'Task', team: 'engineering', role: 'developer', acceptance: 'check' },
    }
    assert.equal((await h.api.handle(accept, { caller: original })).status, 409)
    const creationId = calls[0].creationId
    h.targets.get('ws-a').commander = { bindingId: successor.bindingId, revision: successor.revision, sessionId: successor.sessionId }
    const reconcile = { action: 'batch-accept-reconcile', batchId: batch.batchId, targetId: 'ws-a' }
    assert.equal((await h.api.handle(reconcile, { caller: original })).body.error.code, 'BINDING_STALE')
    assert.equal((await h.api.handle(reconcile)).status, 403)
    const before = readFileSync(tasksPath, 'utf8')
    await h.service.recoverAcceptances()
    assert.equal((await h.api.handle(reconcile, { caller: successor })).body.stage, 'needs-recovery')
    assert.deepEqual(calls.map(call => call.mode), ['created', 'recover', 'recover'])
    assert.equal(readFileSync(tasksPath, 'utf8'), before)
    const takeover = { ...reconcile, requestId: 'takeover-1', takeover: true }
    const finished = await h.api.handle(takeover, { caller: successor })
    assert.equal(finished.status, 200, JSON.stringify(finished.body))
    assert.equal(finished.body.association.takeover.bindingRevision, 4)
    assert.equal(finished.body.association.bindingRevision, 3)
    assert.ok(calls.every(call => call.creationId === creationId))
    const replay = await h.api.handle(takeover, { caller: successor })
    assert.deepEqual(replay.body.association, finished.body.association)
    assert.equal(calls.filter(call => call.mode === 'created').length, 2)
    assert.equal(JSON.parse(readFileSync(tasksPath, 'utf8')).tasks.filter(task => task.id === 'T1').length, 1)
    const ledger = h.store.listAudit(batch.batchId)
    const entry = ledger.find(event => event.stage === 'takeover')
    assert.equal(entry.detail.previous.sessionId, original.sessionId)
    assert.equal(entry.detail.current.sessionId, successor.sessionId)
  } finally { h.close() }
})
