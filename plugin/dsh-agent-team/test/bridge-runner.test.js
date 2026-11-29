import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, writeFileSync, utimesSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createBridgeRunner, snapshotFingerprint } from '../src/bridge-runner.js'

function createLedgerWorkspace(t) {
  const root = mkdtempSync(join(tmpdir(), 'bridge-cache-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  writeFileSync(join(root, 'agent_team.py'), '# tracker\n')
  const proj = join(root, 'projects', 'demo')
  mkdirSync(proj, { recursive: true })
  const past = (Date.now() - 5000) / 1000
  for (const [name, content] of [
    ['project.json', JSON.stringify({ slug: 'demo', goal: 'g' })],
    ['tasks.json', JSON.stringify({ tasks: [{ id: 'T-1', status: 'pending' }] })],
    ['goal.md', '# Goal\n'],
    ['events.jsonl', '{"type":"created"}\n'],
  ]) {
    const file = join(proj, name)
    writeFileSync(file, content)
    utimesSync(file, past, past)
  }
  utimesSync(join(root, 'agent_team.py'), past, past)
  utimesSync(proj, past, past)
  utimesSync(join(root, 'projects'), past, past)
  return { root, proj }
}

test('createBridgeRunner serves unchanged snapshots from cache and returns isolated clones', async t => {
  const { root, proj } = createLedgerWorkspace(t)
  let bridgeCalls = 0
  const runner = createBridgeRunner({
    python: 'py',
    bridge: 'bridge.py',
    execBridge: async (_py, _bridge, _ws, payload) => {
      bridgeCalls += 1
      return { ok: true, projects: [{ slug: 'demo', tasks: [{ id: 'T-1', status: 'pending' }] }], errors: [], call: bridgeCalls, action: payload.action }
    },
  })

  const first = await runner.run(root, { action: 'snapshot' })
  assert.equal(bridgeCalls, 1)
  first.projects[0].tasks[0].userAcceptance = { state: 'mutated' }

  const second = await runner.run(root, { action: 'snapshot' })
  assert.equal(bridgeCalls, 1, 'unchanged ledger must hit snapshot cache without spawning Python')
  assert.equal(second.projects[0].tasks[0].userAcceptance, undefined, 'cached snapshot must be deep-cloned')

  // External disk write (e.g. team.cmd CLI) immediately changes fingerprint and misses cache.
  writeFileSync(join(proj, 'tasks.json'), JSON.stringify({ tasks: [{ id: 'T-1', status: 'completed' }] }))
  const third = await runner.run(root, { action: 'snapshot' })
  assert.equal(bridgeCalls, 2, 'external ledger write must invalidate snapshot cache')
  assert.equal(third.call, 2)
})

test('mutating command invalidates snapshot cache and snapshots with errors are never cached', async t => {
  const { root } = createLedgerWorkspace(t)
  let bridgeCalls = 0
  let failOnce = true
  const runner = createBridgeRunner({
    python: 'py',
    bridge: 'bridge.py',
    execBridge: async (_py, _bridge, _ws, payload) => {
      bridgeCalls += 1
      if (payload.action === 'snapshot' && failOnce) {
        failOnce = false
        return { ok: true, projects: [], errors: [{ slug: 'broken', error: 'bad json' }] }
      }
      return { ok: true, projects: [], errors: [] }
    },
  })

  await runner.run(root, { action: 'snapshot' })
  assert.equal(bridgeCalls, 1)
  await runner.run(root, { action: 'snapshot' })
  assert.equal(bridgeCalls, 2, 'snapshot carrying errors must not be cached')
  await runner.run(root, { action: 'snapshot' })
  assert.equal(bridgeCalls, 2, 'clean snapshot is cached')
  await runner.run(root, { action: 'command', argv: ['add-task', 'demo', 'T-2'] })
  assert.equal(bridgeCalls, 3)
  await runner.run(root, { action: 'snapshot' })
  assert.equal(bridgeCalls, 4, 'command must invalidate cached snapshot')
})

test('createBridgeRunner enforces unified concurrency cap across all bridge actions', async t => {
  const { root } = createLedgerWorkspace(t)
  const releases = []
  const runner = createBridgeRunner({
    python: 'py',
    bridge: 'bridge.py',
    maxConcurrent: 2,
    execBridge: () => new Promise(resolve => releases.push(() => resolve({ ok: true, projects: [], errors: [] }))),
  })

  const p1 = runner.run(root, { action: 'artifact', slug: 'demo', path: 'goal.md' })
  const p2 = runner.run(root, { action: 'artifact', slug: 'demo', path: 'goal.md' })
  await assert.rejects(
    runner.run(root, { action: 'snapshot' }),
    error => error.status === 429 && /工作区请求较多/.test(error.message),
  )
  for (const fn of releases) fn()
  await Promise.all([p1, p2])
  assert.equal(runner.stats().active, 0)
})

test('snapshotFingerprint returns null when tracker is absent (never creates files)', t => {
  const empty = mkdtempSync(join(tmpdir(), 'bridge-empty-'))
  t.after(() => rmSync(empty, { recursive: true, force: true }))
  assert.equal(snapshotFingerprint(empty), null)
})
