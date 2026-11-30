import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, cp, rm, symlink, readdir, readFile } from 'node:fs/promises'
import { existsSync, readdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { runBridge } from '../src/core.js'
import { seedRootBinding } from './helpers/roots-binding.js'

// WB-NEXT-005 — route-level per-root routing through apply().
// CTX-01 (same slug/taskId across two registered roots, no cross-write),
// CTX-02 (forged ID / directory-override fields / registry invalidation),
// CTX-03 (path policy at the route), uninitialized-root pure reads, the
// default single-root compatibility gate, structured rejection codes and
// PYTHON_UNAVAILABLE (c6 §4). All roots are temporary isolated directories.

const REPO = resolve('../..')
const PYTHON = process.env.TEAM_TEST_PYTHON || process.env.DSH_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

async function trackerRoot(prefix, { slug = 'shared', goal = 'goal', initialized = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
  await cp(join(REPO, 'teams'), join(root, 'teams'), { recursive: true })
  const projectDir = join(root, 'projects', slug)
  await mkdir(projectDir, { recursive: true })
  const task = { id: 'T-1', title: 'Audit', team: 'engineering', role: 'developer', status: 'review', depends_on: [], description: 'd', acceptance_criteria: ['a'], artifacts: [], summary: 'done', review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' }, review_history: [] }
  await writeFile(join(projectDir, 'tasks.json'), JSON.stringify({ tasks: [task] }))
  await writeFile(join(projectDir, 'project.json'), JSON.stringify({ slug, goal, status: 'active', created_at: '2026-01-01T00:00:00+00:00' }))
  await writeFile(join(projectDir, 'goal.md'), goal + '\n')
  await writeFile(join(projectDir, 'events.jsonl'), '')
  if (initialized) {
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(join(root, '.agent-team-manager', 'workspace.json'), JSON.stringify({ schemaVersion: 1, enabledAt: new Date().toISOString(), requestId: randomUUID() }))
  }
  return root
}

// Build a host double whose registry holds one row per root, each with its own
// root session and continuable child, so management-dispatch can attribute.
function makeHost({ rows, controlRoot, features, python = PYTHON }) {
  const routes = new Map()
  const map = new Map(rows.map(r => [r.id, r]))
  const registry = { get: id => map.get(id), list: () => [...map.values()], _map: map }
  const headerFor = id => {
    const row = rows.find(r => (r.sessionIds ?? []).includes(id))
    return row ? { cwd: row.path, title: row.title } : null
  }
  const ctx = {
    connection: { fetch: { register: r => routes.set(r.path, r) } },
    workspaceRegistry: registry,
    sessions: { get: id => { const h = headerFor(id); return h ? { header: h, snapshotEvents: () => [] } : undefined } },
    sessionPersistence: { stat: async id => { const h = headerFor(id); return h ? { header: h } : null } },
    subagents: {
      listDescendants: async rootId => {
        const row = rows.find(r => (r.sessionIds ?? []).includes(rootId))
        return row ? [{ kind: 'child', id: 'child-' + row.id, parentId: rootId, mode: 'continuable', label: 'Worker', activity: 'inactive' }] : []
      },
      prompt: async () => ({ messageId: 'msg-1' }),
      interruptByParent: () => {},
    },
    // taskDispatch capability requires roleBind, which probes sessionController.inspect.
    sessionController: { inspect: async id => ({ meta: { id, ...headerFor(id) }, events:[{type:'model/selection',data:{provider:'fixture',model:'model'}}] }), prompt: async () => ({ messageId: 'msg-1' }) },
    logger: { warn: () => {} },
    on: () => () => {},
  }
  apply(ctx, { workspaceRoot: controlRoot, python, ...(features ? { features } : {}) })
  const route = routes.get('/api/agent-team')
  const get = async () => {
    const response = await route.fetch(new Request('http://test/api/agent-team', { method: 'GET' }))
    return { status: response.status, body: await response.json() }
  }
  const post = async body => {
    const response = await route.fetch(new Request('http://test/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
    return { status: response.status, body: await response.json() }
  }
  return { ctx, routes, registry, get, post }
}

const MULTI = { multiWorkspaceLedger: true }

test('collab-status distinguishes no binding from unreadable authority and a damaged enable marker', async () => {
  const enabled = await trackerRoot('route-status-enabled-')
  const disabled = await trackerRoot('route-status-disabled-', { initialized: false })
  const control = await mkdtemp(join(tmpdir(), 'route-status-control-'))
  const rows = [{id:'enabled',path:enabled},{id:'disabled',path:disabled}]
  const host = makeHost({rows,controlRoot:control,features:MULTI})
  const body = {action:'collab-status',workspaceId:'enabled',workspaceIds:['enabled','disabled']}
  try {
    seedRootBinding(control,'enabled','commander')
    const first = await host.post(body)
    assert.equal(first.status,200)
    assert.deepEqual(first.body.rows.map(row => [row.enabled,row.commanderKnown,row.projectCommander?.sessionId]), [
      [true,true,'commander'],[false,true,undefined],
    ])

    await writeFile(join(enabled,'.agent-team-manager','workspace.json'),'invalid json')
    await writeFile(join(control,'.agent-team-session-roots','roots.sqlite3'),'invalid database')
    const broken = await host.post(body)
    assert.equal(broken.status,200)
    assert.deepEqual(broken.body.rows.map(row => [row.enabled,row.commanderKnown,row.projectCommander]), [
      [null,false,null],[false,false,null],
    ])
    assert.deepEqual((await host.post({...body,workspaceIds:[]})).body.rows,[])
  } finally {
    for (const root of [enabled,disabled,control]) await rm(root,{recursive:true,force:true})
  }
})

test('CTX-01: context/attention/snapshot/management-dispatch route by root with same slug/taskId', async () => {
  const rootA = await trackerRoot('route-a-', { goal: 'goal-A' })
  const rootB = await trackerRoot('route-b-', { goal: 'goal-B' })
  const control = await mkdtemp(join(tmpdir(), 'route-control-'))
  const rows = [
    { id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-a'] },
    { id: 'ws-b', title: 'B', path: rootB, sessionIds: ['root-b'] },
  ]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    // context isolation
    assert.equal((await host.post({ action: 'context-save', workspaceId: 'ws-a', context: { goal: 'ctx-A' } })).status, 200)
    assert.equal((await host.post({ action: 'context-save', workspaceId: 'ws-b', context: { goal: 'ctx-B' } })).status, 200)
    assert.equal((await host.post({ action: 'context', workspaceId: 'ws-a' })).body.context.goal, 'ctx-A')
    assert.equal((await host.post({ action: 'context', workspaceId: 'ws-b' })).body.context.goal, 'ctx-B')

    // snapshot isolation: same slug, different goal text per root
    const snapA = await host.post({ action: 'snapshot', workspaceId: 'ws-a' })
    const snapB = await host.post({ action: 'snapshot', workspaceId: 'ws-b' })
    assert.equal(snapA.status, 200); assert.equal(snapB.status, 200)
    assert.equal(snapA.body.projects.find(p => p.slug === 'shared').goal.trim(), 'goal-A')
    assert.equal(snapB.body.projects.find(p => p.slug === 'shared').goal.trim(), 'goal-B')
    assert.equal(snapA.body.initialized, true)

    // attention isolation, aggregated by overview with correct workspaceId
    const itemA = await host.post({ action: 'attention', workspaceId: 'ws-a', operation: 'create', kind: 'blocked', title: 'A-block', detail: 'A', priority: 'P0' })
    const itemB = await host.post({ action: 'attention', workspaceId: 'ws-b', operation: 'create', kind: 'blocked', title: 'B-block', detail: 'B', priority: 'P0' })
    assert.equal(itemA.status, 200); assert.equal(itemB.status, 200)
    const overview = await host.post({ action: 'overview' })
    assert.equal(overview.status, 200)
    const attention = overview.body.attention ?? []
    assert.ok(attention.some(i => i.workspaceId === 'ws-a' && i.title === 'A-block'))
    assert.ok(attention.some(i => i.workspaceId === 'ws-b' && i.title === 'B-block'))

    // management-dispatch on A registers a command in A only
    const unbound = await host.post({
      action: 'management-dispatch', workspaceId: 'ws-a', decisionId: itemA.body.item.id,
      managementAction: 'provide-context', rootSessionId: 'root-a', parentSessionId: 'root-a',
      childSessionId: 'child-ws-a', text: 'use the contract', requestId: 'req-unbound', confirmed: true,
    })
    assert.equal(unbound.status, 409)
    assert.equal(unbound.body.code, 'ROLE_NOT_BOUND')
    // Global roots are the authority even though each business root has its
    // own ledger. Both query targets need real bindings, not an auth stub.
    seedRootBinding(control, 'ws-a', 'root-a')
    seedRootBinding(control, 'ws-b', 'root-b')
    const dispatch = await host.post({
      action: 'management-dispatch', workspaceId: 'ws-a', decisionId: itemA.body.item.id,
      managementAction: 'provide-context', rootSessionId: 'root-a', parentSessionId: 'root-a',
      childSessionId: 'child-ws-a', text: 'use the contract', requestId: 'req-a', confirmed: true,
    })
    assert.equal(dispatch.status, 200, JSON.stringify(dispatch.body))
    const outcomeA = await host.post({ action: 'command-outcome', workspaceId: 'ws-a' })
    const outcomeB = await host.post({ action: 'command-outcome', workspaceId: 'ws-b' })
    assert.equal(outcomeA.body.commands.length, 1)
    assert.equal(outcomeB.body.commands.length, 0)
    assert.ok(existsSync(join(rootA, '.agent-team-manager', 'management.json')))
    // B's manager store holds no command from A (outcomeB above already empty).
    if (existsSync(join(rootB, '.agent-team-manager', 'management.json'))) {
      const bData = JSON.parse(await readFile(join(rootB, '.agent-team-manager', 'management.json'), 'utf8'))
      assert.equal((bData.commands ?? []).length, 0)
    }
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(rootB, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('CTX-02: forged ID and directory-override fields are refused server-side', async () => {
  const rootA = await trackerRoot('route-ctx02-')
  const control = await mkdtemp(join(tmpdir(), 'route-ctx02-control-'))
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-a'] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    const forged = await host.post({ action: 'snapshot', workspaceId: 'forged' })
    assert.equal(forged.status, 403)
    assert.equal(forged.body.code, 'WORKSPACE_FORBIDDEN')
    for (const field of ['root', 'cwd', 'workspacePath', 'workspaceRoot', 'canonicalRoot']) {
      const denied = await host.post({ action: 'snapshot', workspaceId: 'ws-a', [field]: control })
      assert.equal(denied.status, 400, field)
      assert.equal(denied.body.code, 'UNKNOWN_FIELD', field)
    }
    // `path` is refused for a write action but stays legal for the read-only artifact.
    const pathWrite = await host.post({ action: 'command', workspaceId: 'ws-a', path: 'x', argv: ['add-task', 'shared', 'T-2', 't', '--team', 'engineering', '--role', 'developer'] })
    assert.equal(pathWrite.status, 400)
    assert.equal(pathWrite.body.code, 'UNKNOWN_FIELD')
    // Registry invalidation: removed root refused, other roots still readable.
    const rootB = await trackerRoot('route-ctx02-b-')
    host.registry._map.set('ws-b', { id: 'ws-b', title: 'B', path: rootB, sessionIds: ['root-b'] })
    assert.equal((await host.post({ action: 'snapshot', workspaceId: 'ws-b' })).status, 200)
    host.registry._map.delete('ws-a')
    const removed = await host.post({ action: 'snapshot', workspaceId: 'ws-a' })
    assert.equal(removed.status, 403)
    assert.equal((await host.post({ action: 'snapshot', workspaceId: 'ws-b' })).status, 200)
    await rm(rootB, { recursive: true, force: true })
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('CTX-03: route reports path-policy and fs failures with real codes', async () => {
  const control = await mkdtemp(join(tmpdir(), 'route-ctx03-control-'))
  const missing = join(control, 'no-such-root')
  const symRoot = await mkdtemp(join(tmpdir(), 'route-ctx03-sym-'))
  const outside = await mkdtemp(join(tmpdir(), 'route-ctx03-out-'))
  let linked = false
  try { await symlink(outside, join(symRoot, '.agent-team-manager'), 'junction'); linked = existsSync(join(symRoot, '.agent-team-manager')) } catch { linked = false }
  const rows = [
    { id: 'ws-missing', title: 'M', path: missing, sessionIds: [] },
    ...(linked ? [{ id: 'ws-sym', title: 'S', path: symRoot, sessionIds: [] }] : []),
  ]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    const miss = await host.post({ action: 'snapshot', workspaceId: 'ws-missing' })
    assert.equal(miss.status, 403)
    assert.match(miss.body.code, /^WORKSPACE_FORBIDDEN:/)
    if (linked) {
      const sym = await host.post({ action: 'observe', workspaceId: 'ws-sym' })
      assert.equal(sym.status, 403)
      assert.equal(sym.body.code, 'PATH_FORBIDDEN')
    }
  } finally {
    await rm(symRoot, { recursive: true, force: true }); await rm(outside, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('uninitialized root: snapshot is an empty zero-write read; writes are gated', async () => {
  const empty = await mkdtemp(join(tmpdir(), 'route-empty-'))
  const control = await mkdtemp(join(tmpdir(), 'route-empty-control-'))
  const rows = [{ id: 'ws-empty', title: 'E', path: empty, sessionIds: [] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    const snap = await host.post({ action: 'snapshot', workspaceId: 'ws-empty' })
    assert.equal(snap.status, 200)
    assert.deepEqual(snap.body.projects, [])
    assert.equal(snap.body.tracker, false)
    assert.equal(snap.body.initialized, false)
    assert.equal((await host.post({ action: 'observe', workspaceId: 'ws-empty' })).status, 200)
    const write = await host.post({ action: 'command', workspaceId: 'ws-empty', argv: ['create-project', 'x'] })
    assert.equal(write.status, 503)
    assert.equal(write.body.code, 'CAPABILITY_UNAVAILABLE')
    assert.deepEqual(readdirSync(empty), [], 'pure reads and gated writes leave the root empty')
  } finally {
    await rm(empty, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('default flag keeps single-root behaviour (no initialized field, tracker-only writes)', async () => {
  const rootA = await trackerRoot('route-default-a-')
  const rootB = await trackerRoot('route-default-b-')
  const control = rootA   // control root is A: single-root regime
  const rows = [
    { id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-a'] },
    { id: 'ws-b', title: 'B', path: rootB, sessionIds: ['root-b'] },
  ]
  const host = makeHost({ rows, controlRoot: control })   // no features -> default false
  try {
    const snapB = await host.post({ action: 'snapshot', workspaceId: 'ws-b' })
    assert.equal(snapB.status, 200)
    assert.equal(snapB.body.tracker, false)
    assert.equal(snapB.body.initialized, undefined, 'default snapshot shape unchanged')
    const writeB = await host.post({ action: 'command', workspaceId: 'ws-b', argv: ['create-project', 'x'] })
    assert.equal(writeB.status, 403, 'single-root refuses non-tracker writes')
    const snapA = await host.post({ action: 'snapshot', workspaceId: 'ws-a' })
    assert.equal(snapA.status, 200)
    assert.equal(snapA.body.projects.find(p => p.slug === 'shared').goal.trim(), 'goal')
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(rootB, { recursive: true, force: true })
  }
})

test('acceptance rejection carries a structured code while preserving message/status', async () => {
  const rootA = await trackerRoot('route-accept-')
  const control = await mkdtemp(join(tmpdir(), 'route-accept-control-'))
  const rows = [{ id: 'ws-a', title: 'A', path: rootA, sessionIds: ['root-a'] }]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  try {
    const denied = await host.post({ action: 'task-acceptance', workspaceId: 'ws-a', slug: 'shared', taskId: 'NOPE', decision: 'accepted', confirmed: true, requestId: randomUUID(), submissionKey: 'x' })
    assert.equal(denied.status, 404)
    assert.equal(denied.body.code, 'TASK_NOT_FOUND')
    assert.match(denied.body.error, /任务不存在/)
  } finally {
    await rm(rootA, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('runBridge reports PYTHON_UNAVAILABLE (503) when python is missing, not a raw 500', async () => {
  const root = await trackerRoot('route-python-')
  try {
    await assert.rejects(() => runBridge('', join(REPO, 'plugin', 'dsh-agent-team', 'src', 'bridge.py'), root, { action: 'snapshot' }), e => e.code === 'PYTHON_UNAVAILABLE' && e.status === 503)
    await assert.rejects(() => runBridge(undefined, join(REPO, 'plugin', 'dsh-agent-team', 'src', 'bridge.py'), root, { action: 'snapshot' }), e => e.code === 'PYTHON_UNAVAILABLE' && e.status === 503)
  } finally {
    await rm(root, { recursive: true, force: true })
  }
})

test('GET catalog reports tracker:true for every initialized workspace in multiWorkspaceLedger mode', async () => {
  const control = await trackerRoot('route-cat-ctrl-')
  const enabled = await trackerRoot('route-cat-enabled-')
  const uninitialized = await mkdtemp(join(tmpdir(), 'route-cat-empty-'))
  const rows = [
    { id: 'ws-ctrl', title: 'Ctrl', path: control, sessionIds: [] },
    { id: 'ws-enabled', title: 'Enabled', path: enabled, sessionIds: [] },
    { id: 'ws-empty', title: 'Empty', path: uninitialized, sessionIds: [] },
  ]
  const host = makeHost({ rows, controlRoot: control, features: MULTI })
  const legacyHost = makeHost({ rows, controlRoot: control })
  try {
    const multiMeta = await host.get()
    assert.equal(multiMeta.status, 200)
    assert.equal(multiMeta.body.workspaces.find(w => w.id === 'ws-ctrl').tracker, true)
    assert.equal(multiMeta.body.workspaces.find(w => w.id === 'ws-enabled').tracker, true)
    assert.equal(multiMeta.body.workspaces.find(w => w.id === 'ws-enabled').initialized, true)
    assert.equal(multiMeta.body.workspaces.find(w => w.id === 'ws-empty').tracker, false)
    assert.equal(multiMeta.body.workspaces.find(w => w.id === 'ws-empty').initialized, false)

    const legacyMeta = await legacyHost.get()
    assert.equal(legacyMeta.status, 200)
    assert.equal(legacyMeta.body.workspaces.find(w => w.id === 'ws-ctrl').tracker, true)
    assert.equal(legacyMeta.body.workspaces.find(w => w.id === 'ws-enabled').tracker, false)
  } finally {
    await rm(control, { recursive: true, force: true })
    await rm(enabled, { recursive: true, force: true })
    await rm(uninitialized, { recursive: true, force: true })
  }
})
