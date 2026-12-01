import test from 'node:test'
import assert from 'node:assert/strict'
import { createResultRelayCoordinator } from '../src/relay-coordinator.js'
import { computeBoardRevision, buildProjectBoard, formatBoardDigest } from '../src/project-board.js'
import { createTaskDispatchService } from '../src/task-dispatch-service.js'
import { sessionLinkError } from '../src/session-link-tools.js'

function mockRecord(overrides = {}) {
  return {
    workspaceId: 'ws-1',
    requestId: 'req-1',
    commandId: 'cmd-1',
    childSessionId: 'sess-dev',
    callerSessionId: 'sess-cmd',
    targetSlot: 'role:dev',
    outcome: 'succeeded',
    reasonKind: 'completed',
    turn: 1,
    callback: null,
    ...overrides,
  }
}

test('busy commander defers and coalesces multiple worker relays, flushing ONCE on idle with fresh board snapshot', async () => {
  let commanderBusy = true
  let liveStage = 't0-old'
  const delivered = []
  const callbackRecords = []
  const table = { recordCallback: row => callbackRecords.push(row) }

  const coordinator = createResultRelayCoordinator({
    canDeferOnBusy: () => true,
    isCallerBusy: id => id === 'sess-cmd' && commanderBusy,
    extractReply: async id => (id === 'sess-dev' ? '已修复快照冲突 bug' : '已补齐回归测试'),
    readBoardSummary: async () => `工作区：ws-1 | boardRevision=${liveStage}`,
    deliver: async payload => {
      delivered.push(payload)
      return { status: 'accepted', accepted: true }
    },
  })

  // Worker 1 & Worker 2 both finish while commander is busy executing its own turn.
  const r1 = await coordinator.onSettled({ record: mockRecord({ requestId: 'req-1', childSessionId: 'sess-dev', targetSlot: 'role:dev' }), table })
  const r2 = await coordinator.onSettled({ record: mockRecord({ requestId: 'req-2', childSessionId: 'sess-qa', targetSlot: 'role:qa' }), table })

  assert.equal(r1.status, 'deferred')
  assert.equal(r2.status, 'deferred')
  assert.equal(delivered.length, 0, 'must not stuff stale receipts into next-turn while commander is running')
  assert.equal(coordinator.peekPending('sess-cmd').length, 2)
  assert.deepEqual(callbackRecords.map(c => c.status), ['deferred', 'deferred'])

  // Meanwhile, ledger advances to latest state before commander finishes its turn.
  liveStage = 't2-fresh-rev'
  commanderBusy = false

  // Commander finishes its turn -> single coalesced relay with FRESH board snapshot.
  const flushed = await coordinator.onCallerIdle('sess-cmd')
  assert.equal(flushed.ok, true)
  assert.equal(flushed.count, 2)
  assert.equal(delivered.length, 1, '2 deferred worker receipts coalesce into 1 commander wakeup')
  assert.match(delivered[0].text, /coalesced=2/)
  assert.match(delivered[0].text, /已修复快照冲突 bug/)
  assert.match(delivered[0].text, /已补齐回归测试/)
  assert.match(delivered[0].text, /boardRevision=t2-fresh-rev/, 'must embed FRESH snapshot at delivery time, not stale t0')
  assert.equal(coordinator.peekPending('sess-cmd').length, 0)
  assert.equal(callbackRecords.filter(c => c.status === 'delivered').length, 2)
})

test('idle commander receives immediate relay with live board snapshot', async () => {
  const delivered = []
  const coordinator = createResultRelayCoordinator({
    canDeferOnBusy: () => true,
    isCallerBusy: () => false,
    extractReply: async () => '【结论】修复完成',
    readBoardSummary: async () => '工作区：ws-1 | boardRevision=abc123',
    deliver: async payload => {
      delivered.push(payload)
      return { status: 'accepted', accepted: true }
    },
  })

  const res = await coordinator.onSettled({ record: mockRecord(), table: { recordCallback: () => {} } })
  assert.equal(res.ok, true)
  assert.equal(delivered.length, 1)
  assert.match(delivered[0].text, /boardRevision=abc123/)
})

test('mid-turn consumePendingInline delivers receipts inline and suppresses duplicate turn/end flush', async () => {
  let commanderBusy = true
  const delivered = []
  const callbacks = []
  const coordinator = createResultRelayCoordinator({
    canDeferOnBusy: () => true,
    isCallerBusy: () => commanderBusy,
    extractReply: async () => '角色A已修复并提交',
    deliver: async payload => {
      delivered.push(payload)
      return { status: 'accepted', accepted: true }
    },
  })

  await coordinator.onSettled({ record: mockRecord({ requestId: 'req-inline' }), table: { recordCallback: row => callbacks.push(row) } })
  assert.equal(delivered.length, 0)

  const inlined = coordinator.consumePendingInline('sess-cmd')
  assert.equal(inlined.length, 1)
  assert.equal(inlined[0].requestId, 'req-inline')
  assert.match(inlined[0].excerpt, /角色A已修复/)
  assert.equal(callbacks.at(-1)?.status, 'delivered')
  assert.equal(callbacks.at(-1)?.callbackRequestId, 'result-relay-inline:req-inline')

  // Later when commander finishes turn, nothing is left to re-deliver.
  commanderBusy = false
  await coordinator.onCallerIdle('sess-cmd')
  assert.equal(delivered.length, 0)
})

test('computeBoardRevision changes immediately when task stage, progress, or status updates', () => {
  const snap1 = {
    projects: [{
      slug: 'p1',
      metadata: { status: 'active' },
      tasks: [{ id: 'T1', status: 'in_progress', stage: '实现', progress_note: '初版', updated_at: '2026-12-01T10:00:00Z' }],
    }],
  }
  const snap2 = {
    projects: [{
      slug: 'p1',
      metadata: { status: 'active' },
      tasks: [{ id: 'T1', status: 'in_progress', stage: '自测', progress_note: '已修复快照问题', updated_at: '2026-12-01T10:05:00Z' }],
    }],
  }
  const rev1 = computeBoardRevision(snap1)
  const rev2 = computeBoardRevision(snap2)
  assert.equal(rev1.length, 16)
  assert.notEqual(rev1, rev2)

  const board = buildProjectBoard({ workspaceId: 'ws-1', workspaceTitle: '研发区', snapshot: snap2 })
  assert.equal(board.boardRevision, rev2)
  const digest = formatBoardDigest(board)
  assert.match(digest, new RegExp(`boardRevision=${rev2}`))
  assert.match(digest, /T1 \[in_progress\/自测\]/)
})

test('task-dispatch-service freshness guard intercepts stale snapshot & unread relays BEFORE reservation or delivery', async () => {
  let reserveCalls = 0
  let deliverCalls = 0
  let boardRev = 'rev-latest-9999'
  let pendingCount = 1

  const dispatcher = createTaskDispatchService({
    resolveContext: async workspaceId => ({
      workspaceId,
      canonicalRoot: '/tmp/ws',
      stores: {
        manager: {
          findCommand: async () => null,
          reserve: async payload => {
            reserveCalls += 1
            return { existing: false, command: { id: 'cmd-1', ...payload, status: 'reserved' } }
          },
          finishDelivery: async (_id, patch) => ({ id: 'cmd-1', workspaceId, operationId: 'op-ok', ...patch }),
          commands: async () => [],
        },
        outcomes: {
          registerDurable: async () => {},
          describe: () => ({ state: 'registered', outcome: 'unknown' }),
        },
      },
    }),
    authorizeRead: async () => {},
    authorizeTarget: async () => ({
      mechanism: 'session-controller-prompt',
      sessionId: 'sess-worker',
      slot: 'role:dev',
    }),
    checkFreshness: async ({ auth, input }) => {
      if (auth.kind === 'session' && pendingCount > 0) {
        pendingCount = 0
        throw Object.assign(new Error('存在未读下游回执'), {
          code: 'UNREAD_RELAYS_PENDING',
          status: 409,
          details: { pendingRelays: [{ requestId: 'req-fix', excerpt: '已修复' }], boardRevision: boardRev },
        })
      }
      if (input.expectedBoardRevision && input.expectedBoardRevision !== boardRev) {
        throw Object.assign(new Error('任务板快照已过期'), {
          code: 'BOARD_SNAPSHOT_STALE',
          status: 409,
          details: { expectedBoardRevision: input.expectedBoardRevision, currentBoardRevision: boardRev },
        })
      }
    },
    delivery: {
      deliver: async () => {
        deliverCalls += 1
        return { status: 'accepted', accepted: true }
      },
    },
  })

  const sessionAuth = { kind: 'session', sessionId: 'sess-cmd' }
  const baseInput = {
    workspaceId: 'ws-1',
    operationId: 'op-1',
    target: { kind: 'session', sessionId: 'sess-worker' },
    text: '按旧快照去修 bug',
    confirmed: true,
    expectedBoardRevision: 'rev-old-0001',
  }

  // 1. Mid-turn unread relay intercepts before reserving or delivering.
  await assert.rejects(
    () => dispatcher.request('task-dispatch', sessionAuth, baseInput),
    err => {
      assert.equal(err.code, 'UNREAD_RELAYS_PENDING')
      assert.equal(err.status, 409)
      const serialized = sessionLinkError(err)
      assert.equal(serialized.error.details.boardRevision, boardRev)
      assert.equal(serialized.error.details.pendingRelays.length, 1)
      return true
    },
  )
  assert.equal(reserveCalls, 0)
  assert.equal(deliverCalls, 0)

  // 2. Retry with still-stale expectedBoardRevision -> intercepted with BOARD_SNAPSHOT_STALE.
  await assert.rejects(
    () => dispatcher.request('task-dispatch', sessionAuth, baseInput),
    err => {
      assert.equal(err.code, 'BOARD_SNAPSHOT_STALE')
      assert.equal(err.status, 409)
      assert.equal(err.details.currentBoardRevision, boardRev)
      return true
    },
  )
  assert.equal(reserveCalls, 0)
  assert.equal(deliverCalls, 0)

  // 3. Retry with fresh expectedBoardRevision -> succeeds cleanly.
  const ok = await dispatcher.request('task-dispatch', sessionAuth, {
    ...baseInput,
    operationId: 'op-ok',
    expectedBoardRevision: boardRev,
  })
  assert.equal(ok.ok, true)
  assert.equal(reserveCalls, 1)
  assert.equal(deliverCalls, 1)
  await dispatcher.close()
})
