import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, readFile, readdir, cp, symlink, rm, realpath } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'
import { randomUUID } from 'node:crypto'
import { createWorkspaceContextFactory, CAPABILITIES, OPERATION_CAPABILITY, REASON_KEYS } from '../src/workspace-context.js'
import { createSessionRootStore } from '../src/session-root-store.js'
import { createCommandMessageStore } from '../src/command-message-store.js'
import { createDispatchStore } from '../src/model-dispatch-store.js'

// WB-NEXT-005 — workspace-context factory + per-root store isolation.
// Covers CTX-01 (two registered roots, same slug/taskId, no cross-write),
// CTX-02 (forged ID / arbitrary path / registry invalidation, no bypass write),
// CTX-03 (case/8.3 merge, symlink refusal, explicit fs code), pure-read zero-write
// and the read-only open modes of the three sqlite stores (c1 §2.6).
//
// Every root is a TEMPORARY isolated directory; the real projects/ ledger is
// never touched.

const REPO = resolve('../..')
const PYTHON = process.env.TEAM_TEST_PYTHON || process.env.DSH_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')

async function tempRoot(prefix) {
  return mkdtemp(join(tmpdir(), prefix))
}

// A registered tracker root: real tracker script + teams + projects + the
// workspace.json enable marker (006 writes it; 005 reads it, c3 §1.1).
async function trackerRoot(prefix, { initialized = true } = {}) {
  const root = await tempRoot(prefix)
  await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
  await cp(join(REPO, 'teams'), join(root, 'teams'), { recursive: true })
  await mkdir(join(root, 'projects'), { recursive: true })
  if (initialized) {
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(join(root, '.agent-team-manager', 'workspace.json'), JSON.stringify({ schemaVersion: 1, enabledAt: new Date().toISOString(), requestId: randomUUID() }))
  }
  return root
}

function makeRegistry(rows) {
  const map = new Map(rows.map(r => [r.id, r]))
  return { get: id => map.get(id), list: () => [...map.values()], _map: map }
}

function makeFactory(registry, controlRoot, { flags = {}, lookup = () => undefined, subscribe = true } = {}) {
  return createWorkspaceContextFactory({
    registry, controlRoot, python: PYTHON, bridge: join(REPO, 'plugin', 'dsh-agent-team', 'src', 'bridge.py'),
    lookup, flags: { multiWorkspaceLedger: true, ...flags },
    logger: { warn: () => {} },
    subscribeOutcomes: subscribe ? table => table.installSubscription({ on: () => {} }) : undefined,
  })
}

const taskRef = { workspaceKey: 'wk-shared', missionId: 'mission-shared', missionGeneration: 'mg', taskEntityId: 'task-shared', taskGeneration: 'tg', taskId: 'T-1' }

test('CTX-01: two registered roots with same slug/taskId keep manager/attention/outcomes/dispatch isolated', async () => {
  const rootA = await trackerRoot('ctx01-a-')
  const rootB = await trackerRoot('ctx01-b-')
  const control = await tempRoot('ctx01-control-')
  const registry = makeRegistry([
    { id: 'ws-a', title: 'A', path: rootA, sessionIds: [] },
    { id: 'ws-b', title: 'B', path: rootB, sessionIds: [] },
  ])
  const factory = makeFactory(registry, control)
  try {
    const a = await factory.resolveContext('ws-a', 'context-save')
    const b = await factory.resolveContext('ws-b', 'context-save')
    assert.notEqual(a.canonicalRoot, b.canonicalRoot)

    // manager: same workspace-local slug/taskId, distinct roots.
    await a.stores.manager.saveContext('ws-a', { goal: 'goal-A' })
    await b.stores.manager.saveContext('ws-b', { goal: 'goal-B' })
    assert.equal((await a.stores.manager.context('ws-a')).goal, 'goal-A')
    assert.equal((await b.stores.manager.context('ws-b')).goal, 'goal-B')
    const reserveA = await a.stores.manager.reserve({ workspaceId: 'ws-a', requestId: 'req-1', fingerprint: 'fp', action: 'x', target: {}, text: 't' })
    const reserveB = await b.stores.manager.reserve({ workspaceId: 'ws-b', requestId: 'req-1', fingerprint: 'fp', action: 'x', target: {}, text: 't' })
    assert.notEqual(reserveA.command.id, reserveB.command.id)
    assert.equal((await a.stores.manager.commands()).length, 1)
    assert.equal((await b.stores.manager.commands()).length, 1)
    assert.ok(existsSync(join(rootA, '.agent-team-manager', 'management.json')))
    assert.ok(existsSync(join(rootB, '.agent-team-manager', 'management.json')))

    // attention: same kind/title, isolated items.
    const itemA = await a.stores.attention.mutate('ws-a', { operation: 'create', kind: 'decision', title: 'same', detail: 'A' })
    const itemB = await b.stores.attention.mutate('ws-b', { operation: 'create', kind: 'decision', title: 'same', detail: 'B' })
    assert.notEqual(itemA.item.id, itemB.item.id)
    assert.deepEqual((await a.stores.attention.list()).map(i => i.detail), ['A'])
    assert.deepEqual((await b.stores.attention.list()).map(i => i.detail), ['B'])

    // outcomes: same requestId under different workspaceId, isolated tables.
    a.stores.outcomes.register({ workspaceId: 'ws-a', requestId: 'req-1', childSessionId: 'child', parentSessionId: 'root', textHash: 'h' })
    b.stores.outcomes.register({ workspaceId: 'ws-b', requestId: 'req-1', childSessionId: 'child', parentSessionId: 'root', textHash: 'h' })
    await a.stores.outcomes.flush()
    await b.stores.outcomes.flush()
    assert.equal(a.stores.outcomes.list({ workspaceId: 'ws-a' }).length, 1)
    assert.equal(b.stores.outcomes.list({ workspaceId: 'ws-b' }).length, 1)
    assert.equal(a.stores.outcomes.get({ workspaceId: 'ws-b', requestId: 'req-1' }), null)
    assert.ok(existsSync(join(rootA, '.agent-team-manager', 'outcomes.json')))
    assert.ok(existsSync(join(rootB, '.agent-team-manager', 'outcomes.json')))

    // dispatch: identical stable taskRef occupancy is independent per root.
    // prepare and reserve use DISTINCT requestIds (the api flow: prepare vs confirm).
    const preview = { taskRef, selectionResolved: { provider: 'p', model: 'm' }, workspaceId: 'ws-a', rootSessionId: 'r' }
    const pa = a.stores.dispatch.prepare('prep-a', 'fp-prep-a', { ...preview, workspaceId: 'ws-a' })
    const pb = b.stores.dispatch.prepare('prep-b', 'fp-prep-b', { ...preview, workspaceId: 'ws-b' })
    const ra = a.stores.dispatch.reserve(pa.previewId, 'res-a', 'fp-res-a')
    const rb = b.stores.dispatch.reserve(pb.previewId, 'res-b', 'fp-res-b')
    assert.equal(ra.created, true)
    assert.equal(rb.created, true)
    assert.notEqual(ra.dispatch.dispatchId, rb.dispatch.dispatchId)
    assert.ok(existsSync(join(rootA, '.agent-team-model-dispatch', 'dispatch.sqlite3')))
    assert.ok(existsSync(join(rootB, '.agent-team-model-dispatch', 'dispatch.sqlite3')))
    // A second occupancy on the SAME root conflicts; the other root is unaffected.
    const pa2 = a.stores.dispatch.prepare('prep-a2', 'fp-prep-a2', { ...preview, workspaceId: 'ws-a' })
    assert.throws(() => a.stores.dispatch.reserve(pa2.previewId, 'res-a2', 'fp-res-a2'), /PENDING_DISPATCH_EXISTS/)
  } finally {
    await factory.close()
    await rm(rootA, { recursive: true, force: true }); await rm(rootB, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('CTX-01: P0 bindings register per root with independent workspaceKey', async () => {
  const rootA = await trackerRoot('ctx01-p0a-')
  const rootB = await trackerRoot('ctx01-p0b-')
  const control = await tempRoot('ctx01-p0control-')
  const registry = makeRegistry([
    { id: 'ws-a', title: 'A', path: rootA, sessionIds: [] },
    { id: 'ws-b', title: 'B', path: rootB, sessionIds: [] },
  ])
  const factory = makeFactory(registry, control)
  try {
    const a = await factory.resolveContext('ws-a', 'p0-bind')
    const b = await factory.resolveContext('ws-b', 'p0-bind')
    const bootstrap = id => ({ contractVersion: 1, workspaceId: id, workspaceKey: null, missionIdentity: null })
    const readA = await a.stores.p0.request('p0-read', bootstrap('ws-a'))
    const readB = await b.stores.p0.request('p0-read', bootstrap('ws-b'))
    assert.equal(readA.ok, true); assert.equal(readB.ok, true)
    const bind = (store, id, read) => store.request('p0-bind', { ...bootstrap(id), mode: 'register', requestId: randomUUID(), expectedRevision: 0, candidateHash: read.data.bindingCandidateHash, attestation: { label: 'isolated', statement: '仅隔离测试登记' }, previousWorkspaceKey: null, targetSlug: null })
    const boundA = await bind(a.stores.p0, 'ws-a', readA)
    const boundB = await bind(b.stores.p0, 'ws-b', readB)
    assert.equal(boundA.ok, true, JSON.stringify(boundA))
    assert.equal(boundB.ok, true, JSON.stringify(boundB))
    assert.notEqual(boundA.data.binding.workspaceKey, boundB.data.binding.workspaceKey)
    assert.ok(existsSync(join(rootA, '.agent-team-workbench-p0', 'p0.sqlite3')))
    assert.ok(existsSync(join(rootB, '.agent-team-workbench-p0', 'p0.sqlite3')))
    // Each root only sees its own binding.
    const rereadA = await a.stores.p0.request('p0-read', bootstrap('ws-a'))
    assert.equal(rereadA.data.binding.registryWorkspaceId, 'ws-a')
  } finally {
    await factory.close()
    await rm(rootA, { recursive: true, force: true }); await rm(rootB, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('CTX-02: forged ID, ID mismatch and arbitrary path are refused with no bypass write', async () => {
  const rootA = await trackerRoot('ctx02-a-')
  const control = await tempRoot('ctx02-control-')
  const registry = makeRegistry([{ id: 'ws-a', title: 'A', path: rootA, sessionIds: [] }])
  const factory = makeFactory(registry, control)
  try {
    await assert.rejects(() => factory.resolveContext('forged', 'snapshot'), e => e.code === 'WORKSPACE_FORBIDDEN' && e.status === 403)
    // An arbitrary directory string is not a registry ID -> refused.
    await assert.rejects(() => factory.resolveContext(rootA, 'snapshot'), e => e.code === 'WORKSPACE_FORBIDDEN' && e.status === 403)
    // A record contradicting the requested ID is refused.
    registry._map.set('mismatch', { id: 'other', path: rootA })
    await assert.rejects(() => factory.resolveContext('mismatch', 'snapshot'), e => e.code === 'WORKSPACE_FORBIDDEN' && e.status === 403)
    // Unknown operation -> INVALID_ACTION.
    await assert.rejects(() => factory.resolveContext('ws-a', 'not-an-operation'), e => e.code === 'INVALID_ACTION' && e.status === 400)
    // Registry invalidation: once removed and invalidated, the root is refused.
    const before = await factory.resolveContext('ws-a', 'context')
    assert.ok(before.stores.manager)
    registry._map.delete('ws-a')
    factory.invalidate('ws-a')
    await assert.rejects(() => factory.resolveContext('ws-a', 'context'), e => e.code === 'WORKSPACE_FORBIDDEN' && e.status === 403)
    // No bypass write happened on the refused paths.
    assert.deepEqual(readdirSync(rootA).filter(n => n.startsWith('.agent-team')), ['.agent-team-manager'])
  } finally {
    await factory.close()
    await rm(rootA, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('CTX-03: case-equivalent and 8.3 spellings merge to one canonical root and shared stores', async () => {
  const rootA = await trackerRoot('ctx03-a-')
  const control = await tempRoot('ctx03-control-')
  const canonical = await realpath(rootA)
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: [] }]
  // Only assert case-merge when the volume actually resolves the case-equivalent
  // spelling to the same canonical root (a case-sensitive dev volume cannot).
  let caseEquivalent = false
  if (process.platform === 'win32') {
    const upper = rootA.toUpperCase()
    const upperReal = await realpath(upper).catch(() => null)
    if (upperReal && upperReal.toLowerCase() === canonical.toLowerCase()) {
      rows.push({ id: 'ws-a-upper', title: 'AU', path: upper, sessionIds: [] })
      caseEquivalent = true
    }
  }
  // 8.3 short spelling, when the filesystem exposes one that resolves equally.
  let short = null
  if (process.platform === 'win32') {
    try {
      const out = execFileSync('cmd', ['/c', 'for %I in ("' + rootA + '") do @echo %~sI'], { encoding: 'utf8' }).trim()
      if (out && out !== rootA) {
        const shortReal = await realpath(out).catch(() => null)
        if (shortReal && shortReal.toLowerCase() === canonical.toLowerCase()) short = out
      }
    } catch { short = null }
  }
  if (short) rows.push({ id: 'ws-a-short', title: 'AS', path: short, sessionIds: [] })
  const registry = makeRegistry(rows)
  const factory = makeFactory(registry, control)
  try {
    const base = await factory.resolveContext('ws-a', 'context-save')
    await base.stores.manager.saveContext('ws-a', { goal: 'shared' })
    assert.equal(base.canonicalRoot, canonical)
    if (caseEquivalent) {
      const viaUpper = await factory.resolveContext('ws-a-upper', 'context')
      assert.equal(viaUpper.canonicalRoot, base.canonicalRoot)
      assert.equal(viaUpper.stores, base.stores, 'case-equivalent IDs share one store bundle')
      assert.equal((await viaUpper.stores.manager.context('ws-a')).goal, 'shared')
    }
    if (short) {
      const viaShort = await factory.resolveContext('ws-a-short', 'context')
      assert.equal(viaShort.canonicalRoot, base.canonicalRoot)
      assert.equal(viaShort.stores, base.stores, '8.3 spelling shares one store bundle')
    }
    // Two registry IDs pointing at the identical root always share one bundle.
    registry._map.set('ws-a-twin', { id: 'ws-a-twin', title: 'Twin', path: rootA, sessionIds: [] })
    const twin = await factory.resolveContext('ws-a-twin', 'context')
    assert.equal(twin.stores, base.stores)
    assert.equal(twin.workspaceId, 'ws-a-twin', 'workspaceId is preserved per request')
  } finally {
    await factory.close()
    await rm(rootA, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('CTX-03: symlinked store directory is PATH_FORBIDDEN; missing path keeps the fs code', async () => {
  const control = await tempRoot('ctx03-control-')
  const rootC = await tempRoot('ctx03-sym-')
  const outside = await tempRoot('ctx03-outside-')
  let linked = false
  try {
    await symlink(outside, join(rootC, '.agent-team-manager'), 'junction')
    linked = existsSync(join(rootC, '.agent-team-manager'))
  } catch { linked = false }
  const registry = makeRegistry([
    { id: 'ws-c', title: 'C', path: rootC, sessionIds: [] },
    { id: 'ws-missing', title: 'M', path: join(control, 'does-not-exist'), sessionIds: [] },
  ])
  const factory = makeFactory(registry, control)
  try {
    if (linked) {
      await assert.rejects(() => factory.resolveContext('ws-c', 'observe'), e => e.code === 'PATH_FORBIDDEN' && e.status === 403)
    }
    // A permission / fs failure is reported with the underlying code, never as
    // an identity success (CTX-03).
    await assert.rejects(() => factory.resolveContext('ws-missing', 'observe'), e => {
      assert.equal(e.status, 403)
      assert.match(e.code, /^WORKSPACE_FORBIDDEN:/)
      assert.ok(e.code.length > 'WORKSPACE_FORBIDDEN:'.length)
      return true
    })
  } finally {
    await factory.close()
    await rm(rootC, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('pure reads on an uninitialized root create no directory, database or WAL', async () => {
  const rootB = await tempRoot('ctx-zero-')   // empty: no tracker, no marker
  const control = await tempRoot('ctx-zero-control-')
  const registry = makeRegistry([{ id: 'ws-b', title: 'B', path: rootB, sessionIds: [] }])
  const factory = makeFactory(registry, control)
  try {
    await factory.resolveContext('ws-b', 'observe')
    await factory.resolveContext('ws-b', 'workspace-status')
    await factory.resolveContext('ws-b', 'agents')
    await factory.listWorkspaces()
    assert.deepEqual(readdirSync(rootB), [], 'pure reads must leave the root empty')
    // The read-only sqlite opens never materialise storage either.
    const roots = createSessionRootStore({ root: rootB, readOnly: true })
    assert.equal(roots.absent, true); assert.deepEqual(roots.listBindings(), []); roots.close()
    const messages = createCommandMessageStore({ root: rootB, readOnly: true })
    assert.equal(messages.absent, true); assert.deepEqual(messages.list({ sessionIds: ['x'] }), []); messages.close()
    const dispatch = createDispatchStore({ root: rootB, readOnly: true })
    assert.equal(dispatch.absent, true); assert.equal(dispatch.get('x'), null); dispatch.close()
    assert.deepEqual(readdirSync(rootB), [], 'read-only opens must leave the root empty')
  } finally {
    await factory.close()
    await rm(rootB, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('read-only sqlite handles refuse writes; the writable open still creates storage', async () => {
  const root = await tempRoot('ctx-ro-')
  const roots = createSessionRootStore({ root, readOnly: true })
  assert.throws(() => roots.bind('actor', 'op', {}), e => e.code === 'STORAGE_UNAVAILABLE')
  roots.close()
  const messages = createCommandMessageStore({ root, readOnly: true })
  assert.throws(() => messages.create({}), e => e.code === 'STORAGE_UNAVAILABLE')
  messages.close()
  const dispatch = createDispatchStore({ root, readOnly: true })
  assert.throws(() => dispatch.prepare('r', 'f', {}), e => e.code === 'STORAGE_UNAVAILABLE')
  dispatch.close()
  assert.deepEqual(readdirSync(root), [])
  // Writable open is the only path that creates files.
  const writable = createDispatchStore({ root })
  assert.ok(existsSync(join(root, '.agent-team-model-dispatch', 'dispatch.sqlite3')))
  writable.close()
  await rm(root, { recursive: true, force: true })
})

test('capabilities matrix, 18 reason keys and the R1 special probe', async () => {
  const rootA = await trackerRoot('ctx-cap-')
  const empty = await tempRoot('ctx-cap-empty-')
  const control = await tempRoot('ctx-cap-control-')
  const registry = makeRegistry([
    { id: 'ws-a', title: 'A', path: rootA, sessionIds: [] },
    { id: 'ws-empty', title: 'E', path: empty, sessionIds: [] },
  ])
  assert.equal(CAPABILITIES.length, 6)
  assert.equal(REASON_KEYS.length, 18)
  assert.equal(OPERATION_CAPABILITY.artifact, 'ledgerRead', 'R1 adds artifact gating')
  const factory = makeFactory(registry, control, { lookup: () => undefined })
  try {
    const a = await factory.resolveContext('ws-a', 'workspace-status')
    assert.equal(a.capabilities.ledgerRead, true)
    assert.equal(a.capabilities.ledgerWrite, true)
    assert.equal(a.initialized, true)
    // No host services -> sessionCreate/roleBind unavailable with reason keys.
    assert.equal(a.capabilities.sessionCreate, false)
    assert.equal(a.reasons.sessionCreate, 'HOST_UNAVAILABLE')
    assert.equal(a.capabilities.aiDraft, false)
    assert.equal(a.reasons.aiDraft, 'AI_DRAFT_DISABLED')
    for (const key of CAPABILITIES) assert.ok(key in a.reasons)
    assert.ok('identity' in a.reasons)
    // Uninitialized empty root: ledgerWrite gate reports WORKSPACE_NOT_INITIALIZED
    // for a normal write, but the R1 special probe admits workspace-enable.
    await assert.rejects(() => factory.resolveContext('ws-empty', 'command'), e => e.code === 'CAPABILITY_UNAVAILABLE' && e.reasons.ledgerRead === 'TRACKER_ABSENT')
    const enable = await factory.resolveContext('ws-empty', 'workspace-enable')
    assert.equal(enable.initialized, false)
    assert.equal(enable.writable, true)
    const apply = await factory.resolveContext('ws-empty', 'workspace-migration-apply')
    assert.equal(apply.initialized, false)
    // Initialized tracker root without the marker is NOT initialized (c3 §1.1).
    const noMarker = await trackerRoot('ctx-cap-nomarker-', { initialized: false })
    registry._map.set('ws-nomarker', { id: 'ws-nomarker', title: 'N', path: noMarker, sessionIds: [] })
    await assert.rejects(() => factory.resolveContext('ws-nomarker', 'command'), e => e.code === 'WORKSPACE_NOT_INITIALIZED' && e.status === 409)
    await rm(noMarker, { recursive: true, force: true })
  } finally {
    await factory.close()
    await rm(rootA, { recursive: true, force: true }); await rm(empty, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('rc2 session ensure and bind share initialized gate independently of multi-ledger flag', async () => {
  const root = await trackerRoot('ctx-rc2-bind-', {initialized:false})
  const control = await tempRoot('ctx-rc2-control-')
  const registry = makeRegistry([{id:'target',path:root,sessionIds:[]}])
  const host = {inspect(){},create(){},selectModel(){}}
  const factory = makeFactory(registry,control,{flags:{multiWorkspaceLedger:false},lookup:name=>({sessionController:host,llm:{resolveCallConfig(){}},agentDefaultModel:{currentSelection(){}}})[name]})
  try {
    for (const action of ['session-root-ensure','session-root-bind']) {
      await assert.rejects(factory.resolveContext('target',action),e=>e.code==='WORKSPACE_NOT_INITIALIZED')
    }
    assert.equal(existsSync(join(control,'.agent-team-session-roots')),false)
    await mkdir(join(root,'.agent-team-manager'),{recursive:true})
    await writeFile(join(root,'.agent-team-manager','workspace.json'),JSON.stringify({schemaVersion:1}))
    for (const action of ['session-root-ensure','session-root-bind']) {
      const context = await factory.resolveContext('target',action)
      assert.equal(context.initialized,true)
      assert.equal(context.workspaceId,'target')
    }
  } finally {
    await factory.close()
    await rm(root,{recursive:true,force:true}); await rm(control,{recursive:true,force:true})
  }
})

test('mapping identity is read per root and never fabricated on a missing mapping', async () => {
  const rootA = await trackerRoot('ctx-map-')
  const control = await tempRoot('ctx-map-control-')
  const registry = makeRegistry([{ id: 'ws-a', title: 'A', path: rootA, sessionIds: [] }])
  const factory = makeFactory(registry, control)
  try {
    const a = await factory.resolveContext('ws-a', 'relation-read')
    assert.equal(a.stores.mapping, null)
    assert.equal(a.identity.projectId, null)
    assert.equal(a.reasons.identity, 'MAPPING_NOT_FOUND')
    assert.equal(a.stores.hostReadonly.relationPresent(), false)
    assert.deepEqual(readdirSync(rootA).filter(n => n.startsWith('.agent-team')), ['.agent-team-manager'])
  } finally {
    await factory.close()
    await rm(rootA, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})