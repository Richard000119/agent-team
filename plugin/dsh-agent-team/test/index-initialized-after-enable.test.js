import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, cp, writeFile, readFile, rm } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

// Regression guard: the global workspace index must describe the state AFTER the
// write, not the probe taken before workspace-enable ran. A fresh enable used to
// leave `initialized:false` in <control>/.agent-team-manager/workspaces.json while
// workspace-status reported true, so the index contradicted the live probe and only
// a manual rebuild repaired it.

const REPO = resolve('../..')
const PYTHON = process.env.TEAM_TEST_PYTHON || process.env.DSH_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

function makeHost({ rows, controlRoot }) {
  const routes = new Map()
  const map = new Map(rows.map(r => [r.id, r]))
  const ctx = {
    connection: { fetch: { register: r => routes.set(r.path, r) } },
    workspaceRegistry: { get: id => map.get(id), list: () => [...map.values()] },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async () => null },
    subagents: { listDescendants: async () => [], prompt: async () => ({ messageId: 'm' }), interruptByParent: () => {} },
    sessionController: { inspect: async id => ({ meta: { id } }), prompt: async () => ({ messageId: 'm' }) },
    logger: { warn: () => {} },
    on: () => () => {},
  }
  apply(ctx, { workspaceRoot: controlRoot, python: PYTHON, features: { multiWorkspaceLedger: true, unifiedDispatch: true } })
  const route = routes.get('/api/agent-team')
  return async body => {
    const response = await route.fetch(new Request('http://t/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
    return { status: response.status, body: await response.json() }
  }
}

const indexRow = async (control, id) => {
  const file = join(control, '.agent-team-manager', 'workspaces.json')
  assert.equal(existsSync(file), true, 'enable must write the index')
  const index = JSON.parse(await readFile(file, 'utf8'))
  return index.workspaces.find(row => row.workspaceId === id)
}

test('batch enable records initialized:true in the global index', async () => {
  const control = await mkdtemp(join(tmpdir(), 'idx-control-'))
  const root = await mkdtemp(join(tmpdir(), 'idx-ws-'))
  await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
  try {
    const post = makeHost({ rows: [{ id: 'ws', path: root, sessionIds: [] }], controlRoot: control })
    const before = await post({ action: 'workspace-status', workspaceId: 'ws' })
    assert.equal(before.body.workspace.initialized, false)

    const enabled = await post({ action: 'workspaces-ensure', workspaceId: 'ws', workspaceIds: ['ws'] })
    assert.equal(enabled.status, 200, JSON.stringify(enabled.body))
    assert.equal(enabled.body.rows[0].status, 'enabled')

    const after = await post({ action: 'workspace-status', workspaceId: 'ws' })
    assert.equal(after.body.workspace.initialized, true)

    const row = await indexRow(control, 'ws')
    assert.equal(row.initialized, true, 'the index must agree with workspace-status')
    assert.equal(row.enabledAt, after.body.workspace.enabledAt)
    assert.equal(row.trackerVersion, after.body.workspace.trackerVersion)
  } finally {
    await rm(control, { recursive: true, force: true })
    await rm(root, { recursive: true, force: true })
  }
})

test('an existing index is corrected on the replay path too', async () => {
  const control = await mkdtemp(join(tmpdir(), 'idx2-control-'))
  const root = await mkdtemp(join(tmpdir(), 'idx2-ws-'))
  await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
  try {
    const post = makeHost({ rows: [{ id: 'ws', path: root, sessionIds: [] }], controlRoot: control })
    assert.equal((await post({ action: 'workspace-enable', workspaceId: 'ws', requestId: 'one', confirmed: true })).status, 200)
    // Forge the stale shape the old code wrote, then replay: the replay must repair it.
    const file = join(control, '.agent-team-manager', 'workspaces.json')
    const index = JSON.parse(await readFile(file, 'utf8'))
    index.workspaces = index.workspaces.map(row => ({ ...row, initialized: false }))
    await writeFile(file, JSON.stringify(index))

    const replay = await post({ action: 'workspace-enable', workspaceId: 'ws', requestId: 'one', confirmed: true })
    assert.equal(replay.status, 200, JSON.stringify(replay.body))
    assert.equal(replay.body.replayed, true)
    assert.equal((await indexRow(control, 'ws')).initialized, true, 'a replay repairs a stale index entry')
  } finally {
    await rm(control, { recursive: true, force: true })
    await rm(root, { recursive: true, force: true })
  }
})
