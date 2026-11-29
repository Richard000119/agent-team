import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createCommandOutcomes } from '../src/command-outcome.js'

test('settled command with callerSessionId fires onSettled once and persists callback receipt', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-relay-'))
  try {
    const fired = []
    const outcomes = createCommandOutcomes({
      root: dir,
      onSettled: async ({ record, table }) => {
        fired.push(record)
        table.recordCallback({
          workspaceId: record.workspaceId,
          requestId: record.requestId,
          status: 'delivered',
          callbackRequestId: `result-relay:${record.requestId}`,
          summaryExcerpt: '【结论】已完成 BU-01 根因分析',
        })
      },
    })
    await outcomes.registerDurable({
      workspaceId: 'ws-1',
      requestId: 'op-1',
      commandId: 'cmd-1',
      childSessionId: 'session-analyst',
      parentSessionId: null,
      callerSessionId: 'session-proj-cmd',
      targetSlot: 'role:analyst',
      textHash: 'abc',
    })
    outcomes.observe('session/event', { id: 'session-analyst' }, {
      type: 'agent/inbox/spliced',
      seq: 1,
      time: Date.now(),
      data: { inserted: [{ id: 'msg-1', source: { kind: 'user', rpcId: 'op-1' } }] },
    })
    outcomes.observe('agent/inbox/claimed', {
      agent: { id: 'session-analyst' },
      message: { id: 'msg-1', source: { rpcId: 'op-1' } },
      turn: 1,
    })
    outcomes.observe('session/event', { id: 'session-analyst' }, {
      type: 'turn/end',
      seq: 2,
      time: Date.now(),
      data: { turn: 1, reason: { kind: 'completed' } },
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    await outcomes.flush()

    assert.equal(fired.length, 1)
    assert.equal(fired[0].callerSessionId, 'session-proj-cmd')
    assert.equal(fired[0].targetSlot, 'role:analyst')
    assert.equal(fired[0].outcome, 'succeeded')

    const described = outcomes.describe({ workspaceId: 'ws-1', requestId: 'op-1' })
    assert.equal(described.callerSessionId, 'session-proj-cmd')
    assert.equal(described.targetSlot, 'role:analyst')
    assert.equal(described.callback?.status, 'delivered')
    assert.equal(described.callback?.requestId, 'result-relay:op-1')
    assert.match(described.callback?.summaryExcerpt || '', /BU-01/)

    // Replaying turn/end must never fire a duplicate callback.
    outcomes.observe('session/event', { id: 'session-analyst' }, {
      type: 'turn/end',
      seq: 2,
      time: Date.now(),
      data: { turn: 1, reason: { kind: 'completed' } },
    })
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(fired.length, 1)

    // Callback status survives restart.
    await outcomes.close()
    const reloaded = createCommandOutcomes({ root: dir })
    const afterRestart = reloaded.describe({ workspaceId: 'ws-1', requestId: 'op-1' })
    assert.equal(afterRestart.callback?.status, 'delivered')
    assert.equal(afterRestart.callerSessionId, 'session-proj-cmd')
    await reloaded.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})

test('owner dispatch (callerSessionId=null) and self-dispatch do not fire onSettled', async () => {
  const dir = mkdtempSync(join(tmpdir(), 'dsh-relay-noop-'))
  try {
    const fired = []
    const outcomes = createCommandOutcomes({
      root: dir,
      onSettled: ({ record }) => fired.push(record),
    })
    await outcomes.registerDurable({
      workspaceId: 'ws-1',
      requestId: 'op-owner',
      commandId: 'cmd-owner',
      childSessionId: 'session-cmd',
      callerSessionId: null,
      targetSlot: 'project-commander',
      textHash: 'h1',
    })
    await outcomes.registerDurable({
      workspaceId: 'ws-1',
      requestId: 'op-self',
      commandId: 'cmd-self',
      childSessionId: 'session-cmd',
      callerSessionId: 'session-cmd',
      targetSlot: 'project-commander',
      textHash: 'h2',
    })
    for (const [idx, reqId] of ['op-owner', 'op-self'].entries()) {
      const turn = idx + 1
      outcomes.observe('session/event', { id: 'session-cmd' }, {
        type: 'agent/inbox/spliced',
        seq: turn * 10 + 1,
        time: Date.now(),
        data: { inserted: [{ id: `msg-${turn}`, source: { kind: 'user', rpcId: reqId } }] },
      })
      outcomes.observe('agent/inbox/claimed', {
        agent: { id: 'session-cmd' },
        message: { id: `msg-${turn}`, source: { rpcId: reqId } },
        turn,
      })
      outcomes.observe('session/event', { id: 'session-cmd' }, {
        type: 'turn/end',
        seq: turn * 10 + 2,
        time: Date.now(),
        data: { turn, reason: { kind: 'completed' } },
      })
    }
    await new Promise(resolve => setTimeout(resolve, 20))
    assert.equal(fired.length, 0)
    await outcomes.close()
  } finally {
    rmSync(dir, { recursive: true, force: true })
  }
})
