import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { pollEvery } from '../src/poll-scheduler.js'
import { apply } from '../src/index.js'
import { createDispatchStore } from '../src/model-dispatch-store.js'
import { createRootAuthority } from '../src/root-authority.js'

test('pollEvery skips overlapping ticks while a slow task is in flight', async () => {
  let tickFn = null
  let cleared = false
  let calls = 0
  let release
  const stop = pollEvery('slow-job', 1000, async () => {
    calls += 1
    await new Promise(resolve => { release = resolve })
  }, {
    setIntervalFn: fn => { tickFn = fn; return 42 },
    clearIntervalFn: id => { assert.equal(id, 42); cleared = true },
  })

  tickFn()
  tickFn()
  tickFn()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls, 1, 'overlapping ticks must be skipped while inFlight')

  release()
  await new Promise(resolve => setImmediate(resolve))
  await new Promise(resolve => setImmediate(resolve))

  tickFn()
  await new Promise(resolve => setImmediate(resolve))
  assert.equal(calls, 2, 'next tick runs once previous tick settled')
  release()
  stop()
  assert.equal(cleared, true)
})

test('pollEvery logs repeated failures with the same code once until recovery', async () => {
  let tickFn = null
  const warnings = []
  let mode = 'fail-a'
  const stop = pollEvery('flaky-job', 1000, async () => {
    if (mode === 'fail-a') throw Object.assign(new Error('disk busy'), { code: 'E_BUSY' })
    if (mode === 'fail-b') throw Object.assign(new Error('offline'), { code: 'E_NET' })
  }, {
    logger: { warn: (...args) => warnings.push(args) },
    setIntervalFn: fn => { tickFn = fn; return 1 },
    clearIntervalFn: () => {},
  })

  const flush = async () => { await new Promise(r => setImmediate(r)); await new Promise(r => setImmediate(r)) }
  tickFn(); await flush()
  tickFn(); await flush()
  assert.equal(warnings.length, 1, 'same error code must not spam logs')

  mode = 'fail-b'
  tickFn(); await flush()
  assert.equal(warnings.length, 2, 'new error code is logged')

  mode = 'ok'
  tickFn(); await flush()
  mode = 'fail-b'
  tickFn(); await flush()
  assert.equal(warnings.length, 3, 'same error code logs again after recovery')
  stop()
})

test('multiWorkspaceLedger reportToCommander reads from the target workspace dispatch store, not control root', async t => {
  const base = mkdtempSync(join(tmpdir(), 'report-multi-'))
  const disposers = []
  t.after(async () => {
    for (const fn of disposers) { try { await fn() } catch { /* ignore */ } }
    rmSync(base, { recursive: true, force: true })
  })
  const controlRoot = join(base, 'control')
  const projectRoot = join(base, 'project-a')
  mkdirSync(controlRoot, { recursive: true })
  mkdirSync(join(projectRoot, '.agent-team-manager'), { recursive: true })
  writeFileSync(join(projectRoot, '.agent-team-manager', 'workspace.json'), '{}')
  writeFileSync(join(projectRoot, 'agent_team.py'), '# fixture')

  // Seed a preview + accepted dispatch strictly in projectRoot's dispatch store (absent from controlRoot).
  const seeded = createDispatchStore({ root: projectRoot })
  const taskRef = {
    workspaceId: 'ws-a',
    workspaceKey: 'wk-a',
    missionId: 'm-1',
    missionGeneration: '1',
    taskEntityId: 't-1',
    taskGeneration: '1',
    taskId: 'T-1',
  }
  const preview = seeded.prepare('req-prepare', 'fp-prepare', {
    workspaceId: 'ws-a',
    rootSessionId: 'cmd-1',
    taskRef,
    binding: { workspaceId: 'ws-a', rootSessionId: 'cmd-1', slot: 'project-commander' },
    selectionResolved: { provider: 'p', model: 'm' },
  })
  const { dispatch } = seeded.reserve(preview.previewId, 'req-confirm', 'fp-confirm')
  seeded.update(dispatch.dispatchId, { status: 'accepted', role: 'backend' })
  seeded.close()

  const routes = new Map()
  const delivered = []
  const wsRow = { id: 'ws-a', title: 'Project A', path: projectRoot, sessionIds: ['cmd-1'] }
  const ctx = {
    connection: { fetch: { register: route => routes.set(route.path, route) } },
    workspaceRegistry: {
      get: id => id === 'ws-a' ? wsRow : undefined,
      list: () => [wsRow],
      archivedSessionIds: [],
    },
    sessions: { get: id => id === 'cmd-1' ? { id: 'cmd-1', workspaceId: 'ws-a' } : undefined },
    sessionPersistence: { stat: async () => null },
    subagents: {},
    agents: { get: () => undefined },
    sessionController: {
      inspect: async sessionId => {
        if (sessionId === 'cmd-1') return { meta: { id: 'cmd-1', workspaceId: 'ws-a', cwd: projectRoot }, events: [] }
        if (sessionId === dispatch.childId) {
          return {
            meta: { id: sessionId, workspaceId: 'ws-a' },
            events: [
              { type: 'assistant/message', data: { content: 'worker completed task T-1' } },
              { type: 'turn/end', data: { reason: { kind: 'completed' } } },
            ],
          }
        }
        return null
      },
      prompt: async req => { delivered.push(req); return { accepted: true, messageId: 'm-ack' } },
    },
    effect: fn => { const clean = fn(); if (typeof clean === 'function') disposers.push(clean) },
    on: () => () => {},
    logger: { warn: () => {} },
  }

  const authority = createRootAuthority({
    controlRoot,
    registry: ctx.workspaceRegistry,
    lookup: key => ctx[key],
    authorizeWorkspace: async () => ({ workspaceId: 'ws-a', canonicalRoot: projectRoot }),
  })
  await authority.bind({
    operationId: 'bind-cmd-1',
    workspaceId: 'ws-a',
    slot: 'project-commander',
    sessionId: 'cmd-1',
    expectedRevision: 0,
  })

  apply(ctx, {
    workspaceRoot: controlRoot,
    python: process.execPath,
    features: { multiWorkspaceLedger: true },
    modelDispatch: { enabled: false, allowedWorkspaceIds: ['ws-a'], allowedRootSessionIds: ['cmd-1'] },
  })

  const route = routes.get('/api/agent-team/model-dispatch')
  assert.ok(route, 'model-dispatch route must be registered')
  const res = await route.fetch(new Request('http://local/api/agent-team/model-dispatch', {
    method: 'POST',
    headers: { 'Content-Type': 'application/json' },
    body: JSON.stringify({ action: 'status', dispatchId: dispatch.dispatchId }),
  }))
  const body = await res.json()
  assert.equal(res.status, 200, JSON.stringify(body))
  assert.equal(body.ok, true)
  assert.equal(body.data.reportReason, undefined, 'must not fail with DISPATCH_NOT_FOUND from wrong store')
  assert.ok(Number.isFinite(body.data.reportDeliveredAt), 'reportDeliveredAt must be recorded on target workspace store')
  assert.equal(delivered.length, 1)
  assert.equal(delivered[0].sessionId, 'cmd-1')
  assert.match(delivered[0].content?.[0]?.text, /worker completed task T-1/)
})
