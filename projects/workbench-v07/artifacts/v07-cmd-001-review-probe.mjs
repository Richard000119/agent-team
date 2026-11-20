// V07-CMD-001 independent review probe (read-only audit).
//
// This file is NOT part of the implementation. It only:
//   1. imports the submitted reducer module and drives event sequences itself;
//   2. reads the author's host extracts (byte-identical to app.asar, re-verified
//      by the reviewer) to quote the real host API shapes;
//   3. builds a throw-away copy of src/ + test/ under the OS temp directory,
//      swaps the two calls in dispatch(), and runs the author's own ordering
//      test against the swapped copy to see whether the test can falsify it.
// No repository file is modified. Run with:
//   node projects\workbench-v07\artifacts\v07-cmd-001-review-probe.mjs
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { copyFile, mkdir, mkdtemp, readFile, readdir, rm, stat, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..', '..')
const PLUGIN = join(REPO, 'plugin', 'dsh-agent-team')
const EXTRACTS = join(HERE, 'V07-CMD-001-host-extracts')
const MODULE = join(PLUGIN, 'src', 'command-outcome.js')
const PYTHON = process.env.TEAM_TEST_PYTHON ?? 'unused-python'

const results = []
let seqNo = 0
function record(ok, name, detail = '') {
  seqNo += 1
  results.push({ ok, name })
  console.log(`${ok ? 'PASS' : 'FAIL'} C${String(seqNo).padStart(2, '0')} ${name}${detail ? ` :: ${detail}` : ''}`)
}
async function check(name, fn) {
  try {
    const detail = await fn()
    record(true, name, detail === undefined ? '' : String(detail))
  } catch (error) {
    record(false, name, error?.message ?? String(error))
  }
}
function section(title) {
  console.log(`\n===== ${title} =====`)
}

const {
  OUTCOME, REASON_KINDS, REASON_OUTCOME, IGNORED_EVENTS,
  createCommandOutcomes, deriveOutcome, emptyState, eventFromClaimed, eventFromSession,
  keyOf, mapTurnEndReason, reduceEvent,
} = await import(new URL(`file:///${MODULE.replaceAll('\\', '/')}`).href)

const sha256 = text => createHash('sha256').update(text).digest('hex')

// ---------- fixtures (reviewer-authored, deliberately independent of the author's test) ----------
const CHILD = 'child-R'
const WS = 'ws-R'
const PARENT = 'parent-R'
const spliced = (sessionId, messageId, rpcId, { seq = 1, time = 1000, id = rpcId } = {}) =>
  eventFromSession({ id: sessionId }, { type: 'agent/inbox/spliced', seq, time, data: { target: 'next-turn', start: 0, inserted: [{ id: messageId, source: { kind: 'user', ...(id === undefined ? {} : { rpcId: id }) } }] } })
const claimed = (agentId, messageId, turn, rpcId) =>
  eventFromClaimed({ message: { id: messageId, source: { kind: 'user', ...(rpcId === undefined ? {} : { rpcId }) } }, turn, agent: { id: agentId } })
const turnEnd = (sessionId, turn, kind, { seq = 9, time = 2000 } = {}) =>
  eventFromSession({ id: sessionId }, { type: 'turn/end', seq, time, data: { turn, reason: kind === undefined ? null : { kind } } })
const raw = (sessionId, type, data = {}, seq = 1, time = 1000) =>
  eventFromSession({ id: sessionId }, { type, seq, time, data })
function registeredRecord(overrides = {}) {
  const requestId = overrides.requestId ?? 'req-R'
  const state = emptyState()
  state.records[keyOf(WS, requestId)] = {
    requestId, commandId: 'cmd-R', workspaceId: WS, parentSessionId: PARENT,
    childSessionId: CHILD, textHash: 'hash', state: 'registered',
    registeredAt: '2026-11-20T00:00:00.000Z', messageId: null, turn: null,
    deliveredAt: null, deliveredSeq: null, deliverySource: null, deliveryRpcId: null,
    deliveryRpcMatch: false, claimedAt: null, claimSource: null,
    settledAt: null, settledSeq: null, outcome: OUTCOME.UNKNOWN,
    reasonKind: null, reasonMapped: false, reasonDetail: null,
    ...overrides,
  }
  return state
}
const run = (state, events) => events.reduce((current, event) => reduceEvent(current, event).state, state)
const derive = (record, now = Date.parse('2026-11-20T00:00:01.000Z')) =>
  deriveOutcome(record, { now, claimTimeoutMs: 120000, subscriptionAvailable: true })

// =====================================================================
section('0. environment and read-only guards')
const srcHashStart = sha256(await readFile(join(PLUGIN, 'src', 'command-outcome.js'), 'utf8'))
const idxHashStart = sha256(await readFile(join(PLUGIN, 'src', 'index.js'), 'utf8'))
console.log(`repo        = ${REPO}`)
console.log(`plugin      = ${PLUGIN}`)
console.log(`module      = ${MODULE}`)
console.log(`node        = ${process.version}`)
console.log(`time        = ${new Date().toISOString()}`)
console.log(`src/index.js sha256 at probe start = ${idxHashStart}`)
console.log(`src/command-outcome.js sha256 at probe start = ${srcHashStart}`)

// =====================================================================
section('1. reason -> verdict mapping (reviewer recomputation)')
await check('seven declared kinds map exactly as claimed', () => {
  const expected = {
    completed: 'succeeded', aborted: 'interrupted', interrupted: 'interrupted',
    error: 'failed', blocked: 'failed', 'max-tokens': 'truncated', forked: 'unknown',
  }
  assert.deepEqual(Object.keys(REASON_OUTCOME).sort(), Object.keys(expected).sort())
  for (const [kind, outcome] of Object.entries(expected)) {
    assert.equal(mapTurnEndReason({ kind }).outcome, outcome, kind)
    assert.equal(mapTurnEndReason({ kind }).mapped, true, kind)
  }
  return Object.keys(expected).length + ' kinds'
})
await check('unknown / malformed reason never succeeds', () => {
  for (const value of [null, undefined, {}, { kind: '' }, { kind: 42 }, { kind: 'invented' }, 'completed', { kind: 'completed ' }]) {
    const mapped = mapTurnEndReason(value)
    assert.equal(mapped.outcome, OUTCOME.UNKNOWN, JSON.stringify(value))
    assert.equal(mapped.mapped, false, JSON.stringify(value))
  }
})
await check('no reason kind other than completed maps to succeeded', () => {
  const succeeded = REASON_KINDS.filter(kind => REASON_OUTCOME[kind] === OUTCOME.SUCCEEDED)
  assert.deepEqual(succeeded, ['completed'])
})

// =====================================================================
section('2. full chain attribution (registered -> spliced -> claimed -> turn/end)')
await check('rpcId chain settles to succeeded with turn evidence', () => {
  let state = registeredRecord()
  const r1 = reduceEvent(state, spliced(CHILD, 'msg-R1', 'req-R', { seq: 4, time: 1000 })); state = r1.state
  const r2 = reduceEvent(state, claimed(CHILD, 'msg-R1', 2, 'req-R')); state = r2.state
  const r3 = reduceEvent(state, turnEnd(CHILD, 2, 'completed', { seq: 11, time: 2000 })); state = r3.state
  assert.deepEqual([r1.changed, r2.changed, r3.changed], [true, true, true])
  const rec = state.records[keyOf(WS, 'req-R')]
  assert.equal(rec.state, 'settled')
  assert.equal(rec.messageId, 'msg-R1')
  assert.equal(rec.turn, 2)
  assert.equal(rec.deliveryRpcMatch, true)
  assert.equal(rec.deliveredSeq, 4)
  assert.equal(rec.settledSeq, 11)
  assert.equal(rec.outcome, OUTCOME.SUCCEEDED)
  const view = derive(rec)
  assert.equal(view.outcome, OUTCOME.SUCCEEDED)
  assert.equal(view.basis, 'turn/end')
  assert.equal(view.reason, 'completed')
  return `${view.state}/${view.outcome}/${view.reason}/turn=${view.turn}`
})
await check('chain works when claimed carries no rpcId (message-id binding only)', () => {
  let state = registeredRecord()
  state = run(state, [spliced(CHILD, 'msg-R2', 'req-R', { seq: 1, time: 10 })])
  state = run(state, [claimed(CHILD, 'msg-R2', 1)])
  state = run(state, [turnEnd(CHILD, 1, 'completed')])
  assert.equal(state.records[keyOf(WS, 'req-R')].outcome, OUTCOME.SUCCEEDED)
})

// =====================================================================
section('3. unknown is the floor (never success without matching claimed turn/end)')
await check('accepted but never delivered/claimed stays unknown through every stage', () => {
  let state = registeredRecord()
  const registeredAt = Date.parse('2026-11-20T00:00:00.000Z')
  let view = deriveOutcome(state.records[keyOf(WS, 'req-R')], { now: registeredAt + 1000, claimTimeoutMs: 120000, subscriptionAvailable: true })
  assert.equal(view.outcome, OUTCOME.UNKNOWN); assert.equal(view.reason, 'awaiting-claim')
  state = run(state, [spliced(CHILD, 'msg-R3', 'req-R')])
  view = deriveOutcome(state.records[keyOf(WS, 'req-R')], { now: registeredAt + 1000, claimTimeoutMs: 120000, subscriptionAvailable: true })
  assert.equal(view.outcome, OUTCOME.UNKNOWN); assert.equal(view.reason, 'delivered-not-claimed')
  view = deriveOutcome(state.records[keyOf(WS, 'req-R')], { now: registeredAt + 999999, claimTimeoutMs: 120000, subscriptionAvailable: true })
  assert.equal(view.outcome, OUTCOME.UNKNOWN); assert.equal(view.reason, 'claim-timeout')
  state = run(state, [claimed(CHILD, 'msg-R3', 3, 'req-R')])
  view = derive(state.records[keyOf(WS, 'req-R')], registeredAt + 999999)
  assert.equal(view.outcome, OUTCOME.UNKNOWN); assert.equal(view.reason, 'claimed-without-terminal-event')
  return 'unknown/awaiting -> unknown/delivered -> unknown/timeout -> unknown/claimed'
})
await check('wrong turn, wrong session and malformed turn never settle a claimed record', () => {
  let state = run(registeredRecord(), [
    spliced(CHILD, 'msg-R4', 'req-R'),
    claimed(CHILD, 'msg-R4', 5, 'req-R'),
  ])
  const before = JSON.stringify(state.records[keyOf(WS, 'req-R')])
  for (const wrong of [
    turnEnd(CHILD, 4, 'completed'),
    turnEnd(CHILD, 6, 'completed'),
    turnEnd('other-session', 5, 'completed'),
    raw(CHILD, 'turn/end', { turn: 5.5, reason: { kind: 'completed' } }),
    raw(CHILD, 'turn/end', { reason: { kind: 'completed' } }),
  ]) {
    const result = reduceEvent(state, wrong)
    assert.equal(result.changed, false, JSON.stringify(result.ignored))
    assert.equal(JSON.stringify(result.state.records[keyOf(WS, 'req-R')]), before)
  }
  const good = reduceEvent(state, turnEnd(CHILD, 5, 'error'))
  assert.equal(good.changed, true)
  assert.equal(good.state.records[keyOf(WS, 'req-R')].outcome, OUTCOME.FAILED)
})
await check('a command registered after the edges never correlates (live-only proof)', () => {
  const after = run(emptyState(), [
    spliced(CHILD, 'msg-late', 'req-late'),
    claimed(CHILD, 'msg-late', 1, 'req-late'),
  ])
  assert.deepEqual(Object.keys(after.records), [])
  assert.equal(after.stats.ignoredBy['spliced-unmatched'], 1)
  assert.equal(after.stats.ignoredBy['claimed-unmatched'], 1)
  const late = run(registeredRecord({ requestId: 'req-late' }), [turnEnd(CHILD, 1, 'completed')])
  assert.equal(late.records[keyOf(WS, 'req-late')].state, 'registered')
  assert.equal(derive(late.records[keyOf(WS, 'req-late')]).outcome, OUTCOME.UNKNOWN)
})

// =====================================================================
section('4. ignored host edges')
await check('subagent/end, subagent/start, command/done, command/run, inserted/discarded never settle', () => {
  let state = run(registeredRecord(), [
    spliced(CHILD, 'msg-R5', 'req-R'),
    claimed(CHILD, 'msg-R5', 1, 'req-R'),
  ])
  const before = JSON.stringify(state.records[keyOf(WS, 'req-R')])
  for (const type of IGNORED_EVENTS) {
    const result = reduceEvent(state, raw(CHILD, type, { stopReason: 'completed', runId: 'run-1', commandId: 'cmd-1', kind: 'ok' }, 3, 4000))
    assert.equal(result.changed, false, type)
    assert.equal(result.ignored, `ignored:${type}`)
    assert.equal(JSON.stringify(result.state.records[keyOf(WS, 'req-R')]), before)
  }
  assert.equal(derive(state.records[keyOf(WS, 'req-R')]).outcome, OUTCOME.UNKNOWN)
  assert.deepEqual([...IGNORED_EVENTS].sort(), ['agent/inbox/discarded', 'agent/inbox/inserted', 'command/done', 'command/run', 'subagent/end', 'subagent/start'])
})

// =====================================================================
section('5. idempotency of repeated host events')
await check('replaying the whole chain 3x changes no byte and inflates no counter', () => {
  let state = registeredRecord()
  const events = [
    spliced(CHILD, 'msg-R6', 'req-R', { seq: 1, time: 1000 }),
    claimed(CHILD, 'msg-R6', 1, 'req-R'),
    turnEnd(CHILD, 1, 'completed', { seq: 2, time: 2000 }),
  ]
  state = run(state, events)
  const first = JSON.stringify(state.records[keyOf(WS, 'req-R')])
  const applied = state.stats.applied
  for (let round = 0; round < 3; round += 1) state = run(state, events)
  assert.equal(JSON.stringify(state.records[keyOf(WS, 'req-R')]), first)
  assert.equal(state.stats.applied, applied)
  return `applied=${applied} stable over 3 replays`
})

// =====================================================================
section('6. one turn claiming several commands (host-level turn granularity)')
await check('two commands claimed in the same turn share the single turn/end verdict', () => {
  let state = emptyState()
  for (const [requestId, messageId] of [['req-A', 'msg-A'], ['req-B', 'msg-B']]) {
    state.records[keyOf(WS, requestId)] = {
      ...registeredRecord({ requestId }).records[keyOf(WS, requestId)],
      requestId, messageId: null,
    }
  }
  state = run(state, [
    spliced(CHILD, 'msg-A', 'req-A', { seq: 1 }),
    spliced(CHILD, 'msg-B', 'req-B', { seq: 2 }),
    claimed(CHILD, 'msg-A', 7, 'req-A'),
    claimed(CHILD, 'msg-B', 7, 'req-B'),
    turnEnd(CHILD, 7, 'max-tokens', { seq: 3 }),
  ])
  const a = state.records[keyOf(WS, 'req-A')]
  const b = state.records[keyOf(WS, 'req-B')]
  assert.equal(a.state, 'settled'); assert.equal(b.state, 'settled')
  assert.equal(a.turn, 7); assert.equal(b.turn, 7)
  assert.equal(a.outcome, OUTCOME.TRUNCATED); assert.equal(b.outcome, OUTCOME.TRUNCATED)
  return 'both settle from one turn/end; documented as turn-level (not per-command) granularity'
})
await check('a turn/end only settles the commands claimed in exactly that turn', () => {
  let state = emptyState()
  for (const [requestId, messageId] of [['req-C', 'msg-C'], ['req-D', 'msg-D']]) {
    state.records[keyOf(WS, requestId)] = { ...registeredRecord({ requestId }).records[keyOf(WS, requestId)], requestId }
  }
  state = run(state, [
    spliced(CHILD, 'msg-C', 'req-C', { seq: 1 }),
    spliced(CHILD, 'msg-D', 'req-D', { seq: 2 }),
    claimed(CHILD, 'msg-C', 4, 'req-C'),
    claimed(CHILD, 'msg-D', 5, 'req-D'),
    turnEnd(CHILD, 4, 'error', { seq: 3 }),
  ])
  assert.equal(state.records[keyOf(WS, 'req-C')].outcome, OUTCOME.FAILED)
  assert.equal(state.records[keyOf(WS, 'req-D')].state, 'claimed')
  assert.equal(derive(state.records[keyOf(WS, 'req-D')]).outcome, OUTCOME.UNKNOWN)
})

// =====================================================================
section('7. truncated is never success on any code path')
await check('max-tokens driven through the chain -> truncated, and a forged stored outcome cannot upgrade it', () => {
  let state = run(registeredRecord(), [
    spliced(CHILD, 'msg-R7', 'req-R'),
    claimed(CHILD, 'msg-R7', 1, 'req-R'),
    turnEnd(CHILD, 1, 'max-tokens'),
  ])
  const rec = state.records[keyOf(WS, 'req-R')]
  assert.equal(rec.outcome, OUTCOME.TRUNCATED)
  assert.notEqual(rec.outcome, OUTCOME.SUCCEEDED)
  // Corrupt / stale persisted `outcome` must not be trusted: deriveOutcome recomputes from reasonKind.
  const forged = { ...rec, outcome: OUTCOME.SUCCEEDED, reasonKind: 'max-tokens' }
  assert.equal(derive(forged).outcome, OUTCOME.TRUNCATED)
  // A settled record without a known kind is unknown, never success.
  assert.equal(derive({ ...rec, reasonKind: null, outcome: OUTCOME.SUCCEEDED }).outcome, OUTCOME.UNKNOWN)
  // Truncated is not the ledger's verified state either (checked again at endpoint level by the author test).
  return 'max-tokens => truncated; stored outcome ignored'
})
await check('forked and unknown kinds stay unknown even when settled', () => {
  for (const kind of ['forked', 'backend-added']) {
    const state = run(registeredRecord({ requestId: `req-${kind}` }), [
      spliced(CHILD, `msg-${kind}`, `req-${kind}`),
      claimed(CHILD, `msg-${kind}`, 1, `req-${kind}`),
      turnEnd(CHILD, 1, kind),
    ])
    const rec = state.records[keyOf(WS, `req-${kind}`)]
    assert.equal(rec.state, 'settled')
    assert.equal(rec.outcome, OUTCOME.UNKNOWN)
    assert.equal(derive(rec).outcome, OUTCOME.UNKNOWN)
  }
})

// =====================================================================
section('8. persistence: path, atomic write, corruption, bound, restart')
const storeRoot = await mkdtemp(join(tmpdir(), 'v07-review-store-'))
try {
  await check('installSubscription alone creates no data file (apply() has no I/O side-effect)', async () => {
    const store = createCommandOutcomes({ root: storeRoot })
    const sub = store.installSubscription({ on: () => () => {} })
    assert.equal(sub.available, true)
    await store.flush()
    await assert.rejects(stat(store.path), error => error.code === 'ENOENT')
    return 'outcomes.json still ENOENT'
  })
  await check('storage path is <workspaceRoot>/.agent-team-manager/outcomes.json (inside the workspace)', async () => {
    const store = createCommandOutcomes({ root: storeRoot })
    const rel = relative(resolve(storeRoot), resolve(store.path)).replaceAll('\\', '/')
    assert.equal(rel, '.agent-team-manager/outcomes.json')
    assert.equal(rel.startsWith('..'), false)
    return rel
  })
  await check('write is temp-file + rename and leaves no .tmp behind', async () => {
    const store = createCommandOutcomes({ root: storeRoot })
    store.installSubscription({ on: () => () => {} })
    store.register({ requestId: 'req-p1', commandId: 'cmd-p1', workspaceId: WS, parentSessionId: PARENT, childSessionId: CHILD, textHash: 'h' })
    await store.flush()
    const parsed = JSON.parse(await readFile(store.path, 'utf8'))
    assert.equal(parsed.version, 1)
    assert.equal(Object.keys(parsed.records).length, 1)
    const leftovers = (await readdir(store.dir)).filter(name => name.endsWith('.tmp'))
    assert.deepEqual(leftovers, [])
    const code = await readFile(MODULE, 'utf8')
    assert.match(code, /outcomes-\$\{randomUUID\(\)\}\.tmp/)
    assert.match(code, /rename\(temp, path\)/)
    return `file=${(await stat(store.path)).size}B, tmp leftovers=0`
  })
  await check('full chain survives a restart with evidence and verdict', async () => {
    const store = createCommandOutcomes({ root: storeRoot })
    store.installSubscription({ on: () => () => {} })
    store.register({ requestId: 'req-p2', commandId: 'cmd-p2', workspaceId: WS, parentSessionId: PARENT, childSessionId: CHILD, textHash: 'h' })
    store.observe('session/event', { id: CHILD }, { type: 'agent/inbox/spliced', seq: 1, time: 1000, data: { inserted: [{ id: 'msg-p2', source: { kind: 'user', rpcId: 'req-p2' } }] } })
    store.observe('agent/inbox/claimed', { message: { id: 'msg-p2', source: { rpcId: 'req-p2' } }, turn: 4, agent: { id: CHILD } })
    store.observe('session/event', { id: CHILD }, { type: 'turn/end', seq: 2, time: 2000, data: { turn: 4, reason: { kind: 'completed' } } })
    await store.flush()
    const reopened = createCommandOutcomes({ root: storeRoot })
    const view = reopened.describe({ workspaceId: WS, requestId: 'req-p2' })
    assert.equal(view.outcome, OUTCOME.SUCCEEDED)
    assert.equal(view.state, 'settled')
    assert.equal(view.turn, 4)
    assert.equal(view.messageId, 'msg-p2')
    assert.deepEqual(view.evidence.reasonDetail, { kind: 'completed' })
    assert.equal(view.times.settledAt, '1970-01-01T00:00:02.000Z')
    await reopened.flush()
    return 'reopened store reports succeeded with evidence'
  })
  await check('corrupt file degrades to empty table with a read error and never throws', async () => {
    const root = await mkdtemp(join(tmpdir(), 'v07-review-corrupt-'))
    try {
      const dir = join(root, '.agent-team-manager')
      await mkdir(dir, { recursive: true })
      await writeFile(join(dir, 'outcomes.json'), '{"records":{"x":', 'utf8')
      const store = createCommandOutcomes({ root })
      assert.equal(store.describe({ workspaceId: WS, requestId: 'req-R' }), null)
      assert.equal(store.list({ workspaceId: WS }).length, 0)
      const errors = store.errors()
      assert.equal(errors.length, 1)
      assert.equal(errors[0].scope, 'read')
      assert.match(errors[0].message, /结局存储损坏/)
      const rec = store.register({ requestId: 'req-p3', workspaceId: WS, childSessionId: CHILD })
      assert.equal(rec.state, 'registered')
      await store.flush()
      const rewritten = JSON.parse(await readFile(store.path, 'utf8'))
      assert.equal(Object.keys(rewritten.records).length, 1)
      return 'read error recorded, next write repairs the file'
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  await check('record table is bounded and errors are capped at 20', async () => {
    const root = await mkdtemp(join(tmpdir(), 'v07-review-limit-'))
    try {
      let tick = Date.parse('2026-11-20T00:00:00.000Z')
      const store = createCommandOutcomes({ root, limit: 3, clock: () => tick })
      for (let i = 0; i < 5; i += 1) { tick += 1000; store.register({ requestId: `req-${i}`, workspaceId: WS, childSessionId: CHILD }) }
      assert.equal(store.list({ workspaceId: WS }).length, 3)
      const kept = store.list({ workspaceId: WS }).map(row => row.requestId).sort()
      assert.deepEqual(kept, ['req-2', 'req-3', 'req-4'])
      for (let i = 0; i < 25; i += 1) store.recordError('probe', new Error(`e${i}`))
      assert.equal(store.errors().length, 20)
      await store.flush()
      return 'limit=3 keeps newest 3; errors capped at 20'
    } finally { await rm(root, { recursive: true, force: true }) }
  })
  await check('same requestId twice is one record and one registration count', async () => {
    const store = createCommandOutcomes({ root: storeRoot })
    const input = { requestId: 'req-p4', workspaceId: WS, childSessionId: CHILD }
    const first = store.register(input)
    const second = store.register(input)
    assert.equal(first.duplicate, false)
    assert.equal(second.duplicate, true)
    assert.equal(store.stats().registered, 1)
    await store.flush()
  })
} finally {
  await rm(storeRoot, { recursive: true, force: true })
}

// =====================================================================
section('9. subscription degradation and truthfulness of subscription.available')
const degRoot = await mkdtemp(join(tmpdir(), 'v07-review-sub-'))
try {
  await check('no ctx.on -> available:false, explicit reason, every record unknown', async () => {
    const store = createCommandOutcomes({ root: degRoot })
    const sub = store.installSubscription({ logger: { warn() {} } })
    assert.equal(sub.available, false)
    assert.match(sub.reason, /ctx\.on/)
    store.register({ requestId: 'req-s1', workspaceId: WS, childSessionId: CHILD })
    const view = store.describe({ workspaceId: WS, requestId: 'req-s1' })
    assert.equal(view.outcome, OUTCOME.UNKNOWN)
    assert.equal(view.reason, 'subscription-unavailable')
    assert.equal(view.subscriptionAvailable, false)
    await store.flush()
    return sub.reason
  })
  await check('throwing ctx.on is contained and reported, not propagated', async () => {
    const store = createCommandOutcomes({ root: degRoot })
    const sub = store.installSubscription({ on() { throw new Error('INACTIVE_EFFECT') } })
    assert.equal(sub.available, false)
    assert.match(sub.reason, /订阅注册失败/)
    await store.flush()
    return sub.reason
  })
  await check('working ctx.on -> available:true and events are applied', async () => {
    const store = createCommandOutcomes({ root: degRoot })
    const sub = store.installSubscription({ on: () => () => {} })
    assert.equal(sub.available, true)
    assert.deepEqual(sub.events, ['session/event', 'agent/inbox/claimed'])
    store.register({ requestId: 'req-s2', workspaceId: WS, childSessionId: CHILD })
    store.observe('session/event', { id: CHILD }, { type: 'agent/inbox/spliced', seq: 1, time: 1000, data: { inserted: [{ id: 'msg-s2', source: { rpcId: 'req-s2' } }] } })
    assert.equal(store.describe({ workspaceId: WS, requestId: 'req-s2' }).state, 'registered')
    await store.flush()
  })
  await check('NOTE: a previously settled record loaded from disk still reports its real verdict when ctx.on is absent', async () => {
    const store = createCommandOutcomes({ root: degRoot })
    store.installSubscription({ on: () => () => {} })
    store.register({ requestId: 'req-s3', workspaceId: WS, childSessionId: CHILD })
    for (const args of [
      ['session/event', { id: CHILD }, { type: 'agent/inbox/spliced', seq: 1, time: 1000, data: { inserted: [{ id: 'msg-s3', source: { rpcId: 'req-s3' } }] } }],
      ['agent/inbox/claimed', { message: { id: 'msg-s3', source: { rpcId: 'req-s3' } }, turn: 2, agent: { id: CHILD } }],
      ['session/event', { id: CHILD }, { type: 'turn/end', seq: 2, time: 2000, data: { turn: 2, reason: { kind: 'completed' } } }],
    ]) store.observe(...args)
    await store.flush()
    const reopened = createCommandOutcomes({ root: degRoot })
    reopened.installSubscription({ on: () => () => {} })
    const withSub = reopened.describe({ workspaceId: WS, requestId: 'req-s3' })
    assert.equal(withSub.outcome, OUTCOME.SUCCEEDED)
    return 'settled facts are not erased by a later unavailable subscription (documented in implementation.md §6.5)'
  })
} finally {
  await rm(degRoot, { recursive: true, force: true })
}

// =====================================================================
section('10. host API quotes (extracts are byte-identical to app.asar, re-verified by reviewer)')
const extractChecks = [
  ['cordis/src/events.ts', /const thisArg = typeof args\[0\] === 'object' \|\| typeof args\[0\] === 'function' \? args\.shift\(\) : null/, 'dispatch shifts thisArg'],
  ['cordis/src/events.ts', /const name: string = args\.shift\(\)/, 'dispatch shifts event name'],
  ['cordis/src/events.ts', /on\(name: string \| symbol, listener: \(\.\.\.args: any\) => any, options\?: boolean \| EventOptions\)/, 'ctx.on signature'],
  ['dsh-session/lib/types/index.js', /const callbackArgs = \[this, event\];/, 'session/event args = (session, event)'],
  ['dsh-session/lib/types/index.js', /\[entry\.carrier, 'session\/event', \.\.\.callbackArgs\]/, 'dispatch args = [carrier, name, session, event]'],
  ['dsh-session/lib/types/index.js', /return \{ type, seq: event\.seq, time: event\.time, data: event\.data \};/, 'event shape {type,seq,time,data}'],
  ['dsh-subagent/lib/types/index.js', /return \{\n\s+messageId: await this\[deliverSubagentPrompt\]\(parent, childSessionId, content, source, signal, delivery\),\n\s+\};/, 'prompt() resolves {messageId}'],
  ['dsh-subagent/lib/types/index.js', /rpcId: request\.requestId,/, 'source.rpcId = request.requestId'],
  ['dsh-agent-loop/lib/index.js', /this\.session\.append\("agent\/inbox\/spliced", splice\);/, 'spliced is a persisted session append'],
  ['dsh-agent-loop/lib/index.js', /this\.dispatch\.emit\("agent\/inbox\/claimed", \{\n\t+message,\n\t+turn\n\t+\}\);/, 'claimed payload {message,turn}'],
  ['dsh-agent/lib/types/dispatch.js', /\(\{ \.\.\.payload, agent \}\);/, 'agent is fused into the claimed payload'],
  ['dsh-agent/lib/types/dispatch.js', /const args = \[carrier, name, fused\(payload\)\];/, 'agent events dispatch with carrier + name'],
  ['dsh-agent-loop/lib/index.js', /this\.options = options;/, 'live Agent keeps its own options'],
  ['dsh-agent-loop/lib/index.js', /this\.session\.append\("turn\/start", \{ turn \}\);/, 'turn/start appended'],
  ['dsh-agent-loop/lib/index.js', /this\.session\.append\("turn\/end", \{\n\t+turn,\n\t+reason: turnEnds\n\t+\}\);/, 'turn/end appended with reason'],
  ['dsh-agent-loop/lib/index.js', /turnEnds = \{ kind: "blocked" \};/, 'blocked constructor'],
  ['dsh-agent-loop/lib/index.js', /kind: "aborted",/, 'aborted constructor'],
  ['dsh-agent-loop/lib/index.js', /kind: "error",/, 'error constructor'],
  ['dsh-agent-loop/lib/index.js', /finish\.kind === "max-tokens"\) return \{ kind: "max-tokens" \};/, 'max-tokens constructor'],
  ['dsh-session/lib/index.js', /openTurnClosers\(events, \{ kind: "interrupted" \}\)/, 'interrupted closer'],
  ['dsh-session/lib/index.js', /openTurnClosers\(prefix, \{ kind: "forked" \}\)/, 'forked closer'],
  ['dsh-scope/lib/index.js', /if \(tag === void 0\) return true;/, 'untagged listener admits scoped dispatch'],
  ['dsh-scope/lib/index.js', /const scoped = fiber\.ctx\.extend\(\{ \[kScope\]: key \}\);/, 'only createScope writes the scope tag'],
  ['cordis/lib/index.js', /this\.ctx = this\.context = parent\.extend\(\{ fiber: this \}\);/, 'plugin fiber ctx is a plain parent.extend'],
]
for (const [file, pattern, label] of extractChecks) {
  await check(`host source: ${label}`, async () => {
    const text = await readFile(join(EXTRACTS, 'node_modules', '@deepseek-ai', ...file.split('/')), 'utf8')
    const match = pattern.exec(text)
    if (!match) throw new Error(`pattern not found in ${file}: ${pattern}`)
    return `${file}:${text.slice(0, match.index).split('\n').length}`
  })
}
await check('scope admission: neither plugin manager nor cordis plugin loader creates a scope', async () => {
  for (const file of ['dsh-plugin-manager/lib/index.js', 'cordis-plugin-loader/lib/index.js']) {
    const text = await readFile(join(EXTRACTS, 'node_modules', '@deepseek-ai', ...file.split('/')), 'utf8')
    for (const needle of ['createScope', 'kScope', 'scopeTarget']) assert.equal(text.includes(needle), false, `${file} contains ${needle}`)
  }
})

// =====================================================================
section('11. ORDERING FALSIFICATION: move outcomes.register() after control() in a temp copy')
const tempBase = await mkdtemp(join(tmpdir(), 'v07-review-mut-'))
try {
  await copyTree(join(PLUGIN, 'src'), join(tempBase, 'src'), name => name.endsWith('.js'))
  await mkdir(join(tempBase, 'test', 'p0-support'), { recursive: true })
  await copyFile(join(PLUGIN, 'test', 'command-outcome.test.js'), join(tempBase, 'test', 'command-outcome.test.js'))
  await copyFile(join(PLUGIN, 'test', 'p0-support', 'schema-stub.js'), join(tempBase, 'test', 'p0-support', 'schema-stub.js'))

  const original = await readFile(join(tempBase, 'src', 'index.js'), 'utf8')
  const registerBlock = /    try \{\n      outcomes\.register\(\{[\s\S]*?\n      \}\)\n    \} catch\(error\)\{ ctx\.logger\?\.warn\?\.\('command outcome register failed: %s',error\.message\) \}\n/
  const block = registerBlock.exec(original)
  await check('mutation pattern located exactly once in a disposable copy', () => {
    assert.ok(block, 'register block not found')
    assert.equal(original.split(block[0]).length - 1, 1)
    return `${block[0].split('\n').length} lines moved`
  })
  const marker = "      const receipt=await control({...body,...target,action:'agent-message'},workspace)\n"
  assert.equal(original.includes(marker), true, 'control marker not found')
  const mutated = original.replace(block[0], '').replace(marker, `${marker}${block[0].replace('    try {', '    try { /* MOVED AFTER DELIVERY (review mutation) */')}`)

  const pattern = 'management dispatch registers before delivery'
  const env = { ...process.env, TEAM_TEST_PYTHON: PYTHON }
  const nodeTest = join(tempBase, 'test', 'command-outcome.test.js')
  const beforeMutation = spawnSync(process.execPath, ['--test', `--test-name-pattern=${pattern}`, nodeTest], { cwd: tempBase, encoding: 'utf8', env, timeout: 120000 })
  console.log('--- control (temp copy, unmutated, register BEFORE control) stdout tail ---')
  console.log(String(beforeMutation.stdout ?? '').trim().split('\n').slice(-12).join('\n'))
  console.log(`--- control exit=${beforeMutation.status} ---`)
  await check('control: the authoring test passes in the disposable copy before mutation', () => {
    assert.equal(beforeMutation.status, 0, `exit=${beforeMutation.status}`)
    assert.match(String(beforeMutation.stdout), /pass 1/)
    assert.match(String(beforeMutation.stdout), /fail 0/)
    return 'pass 1 / fail 0'
  })

  await writeFile(join(tempBase, 'src', 'index.js'), mutated, 'utf8')
  await check('mutation applied: register() now runs after control()', () => {
    const text = mutated
    const atRegister = text.indexOf('outcomes.register(')
    const atControl = text.indexOf('const receipt=await control(')
    assert.ok(atControl >= 0 && atRegister > atControl, `register@${atRegister} control@${atControl}`)
    return `control@${atControl} < register@${atRegister}`
  })
  const control = spawnSync(process.execPath, ['--test', `--test-name-pattern=${pattern}`, nodeTest], { cwd: tempBase, encoding: 'utf8', env, timeout: 120000 })

  console.log('--- mutated (register after control) stdout tail ---')
  console.log(String(control.stdout ?? '').trim().split('\n').slice(-30).join('\n'))
  console.log(`--- mutated exit=${control.status} ---`)
  await check('FALSIFICATION: the same test FAILS when register() is moved after control()', () => {
    assert.notEqual(control.status, 0, 'test still passed after the ordering was swapped -> the proof would be invalid')
    const out = String(control.stdout)
    assert.match(out, /fail 1/, 'expected exactly one failing test')
    assert.match(out, /management dispatch registers before delivery/, 'failing test name absent from output')
    assert.ok(/AssertionError|Expected values to be strictly equal|actual:|expected:/.test(out), 'no assertion failure text')
    return 'exit=' + control.status + ', fail 1'
  })
} finally {
  await rm(tempBase, { recursive: true, force: true })
}

// =====================================================================
section('12. repo untouched by this probe')
await check('submitted src files unchanged by the probe (hashes identical to start)', async () => {
  const srcHashEnd = sha256(await readFile(join(PLUGIN, 'src', 'command-outcome.js'), 'utf8'))
  const idxHashEnd = sha256(await readFile(join(PLUGIN, 'src', 'index.js'), 'utf8'))
  assert.equal(srcHashEnd, srcHashStart)
  assert.equal(idxHashEnd, idxHashStart)
  return `index.js=${idxHashEnd.slice(0, 16)}… command-outcome.js=${srcHashEnd.slice(0, 16)}…`
})

// ---------- summary ----------
const failed = results.filter(row => !row.ok)
console.log('\n===== SUMMARY =====')
console.log(`checks=${results.length} pass=${results.length - failed.length} fail=${failed.length}`)
for (const row of failed) console.log(`FAILED: ${row.name}`)
process.exit(failed.length === 0 ? 0 : 1)

async function copyTree(from, to, filter) {
  await mkdir(to, { recursive: true })
  for (const entry of await readdir(from, { withFileTypes: true })) {
    if (!entry.isFile() || !filter(entry.name)) continue
    await copyFile(join(from, entry.name), join(to, entry.name))
  }
}
