import test from 'node:test'
import {seedRootBinding} from './helpers/roots-binding.js'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, writeFile, cp, rm, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { pathToFileURL } from 'node:url'
import { createWorkspaceContextFactory } from '../src/workspace-context.js'

// WB-NEXT-006 — 005 code-review S1 regression (mandatory before wiring invalidate):
//   * the shared outcomes fan-out listeners are REMOVED on close/invalidate;
//   * a stale (closed) outcomes table can never observe or persist again, so an
//     old snapshot can never overwrite a reopened root's outcomes.json;
//   * listeners do not accumulate across invalidate/reopen cycles.
// All roots are temporary isolated directories; the real projects/ ledger is never touched.

const REPO = resolve('../..')
const PYTHON = process.env.TEAM_TEST_PYTHON || process.env.DSH_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

async function trackerRoot(prefix) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
  await cp(join(REPO, 'teams'), join(root, 'teams'), { recursive: true })
  await mkdir(join(root, 'projects'), { recursive: true })   // empty: import is a no-op
  await mkdir(join(root, '.agent-team-manager'), { recursive: true })
  await writeFile(join(root, '.agent-team-manager', 'workspace.json'), JSON.stringify({ schemaVersion: 1, enabledAt: new Date().toISOString(), requestId: randomUUID() }))
  return root
}

const claimed = (requestId, messageId, turn, agentId) => ({ message: { id: messageId, source: { rpcId: requestId } }, turn, agent: { id: agentId } })
const turnEnd = (sessionId, turn, seq) => [{ id: sessionId }, { type: 'turn/end', seq, time: Date.now(), data: { turn, reason: { kind: 'completed' } } }]

test('factory disposal waits for outcome disk drain, including a root already invalidated',async () => {
  const root=await trackerRoot('s1-drain-')
  const row={id:'ws-drain',path:root}
  const factory=createWorkspaceContextFactory({registry:{get:()=>row,list:()=>[row]},controlRoot:root,python:PYTHON,
    flags:{multiWorkspaceLedger:true},logger:{warn(){}}})
  let release
  const gate=new Promise(resolve=>{release=resolve})
  try {
    const context=await factory.resolveContext(row.id,'context-save'),table=context.stores.outcomes
    table.register({workspaceId:row.id,requestId:'drain',childSessionId:'child'})
    const close=table.close
    table.close=()=>{const flushed=close();return Promise.all([flushed,gate])}
    factory.invalidate(row.id) // Detaches now, but drain must survive cache removal.
    let settled=false
    const disposing=factory.close().then(()=>{settled=true})
    await new Promise(resolve=>setImmediate(resolve))
    assert.equal(settled,false,'dispose must await the invalidated table persistence')
    release();await disposing
    const records=Object.values(JSON.parse(await readFile(join(root,'.agent-team-manager','outcomes.json'),'utf8')).records)
    assert.equal(records[0].requestId,'drain')
    await rm(root,{recursive:true,force:true})
    await new Promise(resolve=>setImmediate(resolve))
    await assert.rejects(readFile(join(root,'.agent-team-manager','outcomes.json')),{code:'ENOENT'})
  } finally {release();await factory.close();await rm(root,{recursive:true,force:true})}
})

test('S1: invalidate/close remove fan-out listeners; a stale table never overwrites the reopened snapshot', async () => {
  const root = await trackerRoot('s1-factory-')
  const control = await mkdtemp(join(tmpdir(), 's1-factory-control-'))
  const registry = { get: id => (id === 'ws-a' ? { id: 'ws-a', title: 'A', path: root } : undefined), list: () => [{ id: 'ws-a', title: 'A', path: root }] }
  // The same per-channel seam index.js installs, with a real remover.
  const listeners = new Map([['session/event', new Set()], ['agent/inbox/claimed', new Set()]])
  const factory = createWorkspaceContextFactory({
    registry, controlRoot: control, python: PYTHON, bridge: join(REPO, 'plugin', 'dsh-agent-team', 'src', 'bridge.py'),
    flags: { multiWorkspaceLedger: true }, logger: { warn: () => {} },
    subscribeOutcomes: table => table.installSubscription({
      on: (name, listener) => { const set = listeners.get(name); if (!set) return undefined; set.add(listener); return () => set.delete(listener) },
    }),
  })
  const sizes = () => [...listeners.values()].map(set => set.size)
  try {
    const first = await factory.resolveContext('ws-a', 'context-save')
    first.stores.outcomes.register({ workspaceId: 'ws-a', requestId: 'r1', childSessionId: 'child-a', parentSessionId: 'root-a', textHash: 'h1' })
    await first.stores.outcomes.flush()
    assert.deepEqual(sizes(), [1, 1], 'one listener per channel after open')

    factory.invalidate('ws-a')
    assert.deepEqual(sizes(), [0, 0], 'invalidate removes the fan-out listeners')

    const second = await factory.resolveContext('ws-a', 'context-save')
    second.stores.outcomes.register({ workspaceId: 'ws-a', requestId: 'r2', childSessionId: 'child-a', parentSessionId: 'root-a', textHash: 'h2' })
    await second.stores.outcomes.flush()
    assert.deepEqual(sizes(), [1, 1], 'reopen installs exactly one listener per channel (no accumulation)')

    // The stale table is inert: it neither reduces nor persists.
    const stale = first.stores.outcomes
    assert.deepEqual(stale.observe('session/event', ...turnEnd('child-a', 1, 9)), { changed: false, ignored: 'closed' })
    assert.throws(() => stale.register({ workspaceId: 'ws-a', requestId: 'rX', childSessionId: 'child-a' }), e => e.code === 'STORAGE_UNAVAILABLE')

    // Deliver real events through the fan-out: only the reopened table settles.
    for (const listener of listeners.get('agent/inbox/claimed')) listener(claimed('r2', 'm-r2', 7, 'child-a'))
    for (const listener of listeners.get('session/event')) listener(...turnEnd('child-a', 7, 10))
    await second.stores.outcomes.flush()
    const disk = JSON.parse(await readFile(join(root, '.agent-team-manager', 'outcomes.json'), 'utf8'))
    const keys = Object.keys(disk.records)
    assert.equal(keys.length, 2, 'the old snapshot must not overwrite the new records')
    assert.ok(keys.some(k => k.endsWith('r1')))
    const r2 = disk.records[keys.find(k => k.endsWith('r2'))]
    assert.equal(r2.state, 'settled')
    assert.equal(r2.outcome, 'succeeded')

    // Repeated invalidate/reopen cycles never accumulate listeners.
    for (let i = 0; i < 3; i += 1) {
      factory.invalidate('ws-a')
      assert.deepEqual(sizes(), [0, 0])
      await factory.resolveContext('ws-a', 'context-save')
      assert.deepEqual(sizes(), [1, 1])
    }
  } finally {
    await factory.close()
    assert.deepEqual(sizes(), [0, 0], 'close removes every fan-out listener')
    await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})

test('S1 (route level): migration-apply invalidates the root; later events settle in the new table without lost updates', async () => {
  const root = await trackerRoot('s1-route-')
  const control = await mkdtemp(join(tmpdir(), 's1-route-control-'))
  const rows = [{ id: 'ws-a', title: 'A', path: root, sessionIds: ['root-a'] }]
  const map = new Map(rows.map(r => [r.id, r]))
  const routes = new Map()
  const hostListeners = new Map()
  const headerFor = id => { const row = rows.find(r => (r.sessionIds ?? []).includes(id)); return row ? { cwd: row.path, title: row.title } : null }
  const ctx = {
    connection: { fetch: { register: r => routes.set(r.path, r) } },
    workspaceRegistry: { get: id => map.get(id), list: () => [...map.values()] },
    sessions: { get: id => { const h = headerFor(id); return h ? { header: h, snapshotEvents: () => [] } : undefined } },
    sessionPersistence: { stat: async id => { const h = headerFor(id); return h ? { header: h } : null } },
    subagents: {
      listDescendants: async () => [{ kind: 'child', id: 'child-ws-a', parentId: 'root-a', mode: 'continuable', label: 'W', activity: 'inactive' }],
      prompt: async () => ({ messageId: 'msg-1' }), interruptByParent: () => {},
    },
    sessionController: { inspect: async id => ({ meta: { id,...headerFor(id) }, events:[{type:'model/selection',data:{provider:'fixture',model:'model'}}] }), prompt: async () => ({ messageId: 'msg-1' }) },
    logger: { warn: () => {} },
    on: (name, fn) => { const list = hostListeners.get(name) ?? []; list.push(fn); hostListeners.set(name, list); return () => { const l = hostListeners.get(name); const i = l.indexOf(fn); if (i >= 0) l.splice(i, 1) } },
  }
  seedRootBinding(control,'ws-a','root-a')
  apply(ctx, { workspaceRoot: control, python: PYTHON, features: { multiWorkspaceLedger: true } })
  const route = routes.get('/api/agent-team')
  const post = async body => { const response = await route.fetch(new Request('http://test/api/agent-team', { method: 'POST', body: JSON.stringify(body) })); return { status: response.status, body: await response.json() } }
  const emit = (name, ...args) => { for (const fn of hostListeners.get(name) ?? []) fn(...args) }
  const dispatch = async requestId => {
    const item = await post({ action: 'attention', workspaceId: 'ws-a', operation: 'create', kind: 'decision', title: `d-${requestId}`, detail: 'x', priority: 'P1' })
    assert.equal(item.status, 200)
    const result = await post({
      action: 'management-dispatch', workspaceId: 'ws-a', decisionId: item.body.item.id, managementAction: 'provide-context',
      rootSessionId: 'root-a', parentSessionId: 'root-a', childSessionId: 'child-ws-a', text: 'go', requestId, confirmed: true,
    })
    assert.equal(result.status, 200, JSON.stringify(result.body))
  }
  try {
    // Host subscriptions installed once in apply(): the legacy global outcomes
    // table plus the shared per-root fan-out. The count must NOT grow per root.
    const baselineSession = hostListeners.get('session/event').length
    const baselineClaimed = hostListeners.get('agent/inbox/claimed').length
    assert.ok(baselineSession >= 1 && baselineClaimed >= 1)

    await dispatch('r1')
    const preview = await post({ action: 'workspace-migration-preview', workspaceId: 'ws-a', migrationId: 'mig-s1' })
    assert.equal(preview.status, 200, JSON.stringify(preview.body))
    const applied = await post({ action: 'workspace-migration-apply', workspaceId: 'ws-a', migrationId: 'mig-s1', confirmed: true })
    assert.equal(applied.status, 200, JSON.stringify(applied.body))   // apply invalidates ws-a

    await dispatch('r2')
    // Settle BOTH commands through the live fan-out. If a stale listener survived
    // invalidate, its pre-r2 snapshot would overwrite outcomes.json and drop r2.
    emit('agent/inbox/claimed', claimed('r1', 'm-r1', 3, 'child-ws-a'))
    emit('session/event', ...turnEnd('child-ws-a', 3, 21))
    emit('agent/inbox/claimed', claimed('r2', 'm-r2', 4, 'child-ws-a'))
    emit('session/event', ...turnEnd('child-ws-a', 4, 22))
    await new Promise(r => setTimeout(r, 150))
    const disk = JSON.parse(await readFile(join(root, '.agent-team-manager', 'outcomes.json'), 'utf8'))
    const records = Object.values(disk.records)
    assert.equal(records.length, 2, 'no lost update: both r1 and r2 survive invalidate/reopen')
    for (const record of records) {
      assert.equal(record.state, 'settled')
      assert.equal(record.outcome, 'succeeded')
    }
    // The host subscription count is unchanged (fan-out installed once, not per root).
    assert.equal(hostListeners.get('session/event').length, baselineSession)
    assert.equal(hostListeners.get('agent/inbox/claimed').length, baselineClaimed)
  } finally {
    await rm(root, { recursive: true, force: true }); await rm(control, { recursive: true, force: true })
  }
})
