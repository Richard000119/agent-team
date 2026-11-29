// Probe: reproduce the batch "enable collaboration" path and inspect what the
// global workspace index records. Read-only w.r.t. the real installation: every
// root here is a TEMPORARY directory.
//   node scripts/probe-batch-enable.mjs
import { mkdtemp, mkdir, cp, writeFile, readFile, rm } from 'node:fs/promises'
import { existsSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'

const REPO = resolve('../..')
const PYTHON = process.env.TEAM_TEST_PYTHON ||
  join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')
const { apply } = await import(pathToFileURL(resolve('src/index.js')).href)

async function trackerRoot(prefix, { initialized = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), prefix))
  await cp(join(REPO, 'agent_team.py'), join(root, 'agent_team.py'))
  await cp(join(REPO, 'teams'), join(root, 'teams'), { recursive: true })
  if (initialized) {
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(join(root, '.agent-team-manager', 'workspace.json'), JSON.stringify({ schemaVersion: 1, enabledAt: new Date().toISOString(), requestId: 'seed' }))
  }
  return root
}

function makeHost({ rows, controlRoot }) {
  const routes = new Map()
  const map = new Map(rows.map(r => [r.id, r]))
  const ctx = {
    connection: { fetch: { register: r => routes.set(r.path, r) } },
    workspaceRegistry: { get: id => map.get(id), list: () => [...map.values()] },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async () => null },
    subagents: { listDescendants: async () => [], prompt: async () => ({ messageId: 'msg-1' }), interruptByParent: () => {} },
    sessionController: { inspect: async id => ({ meta: { id } }), prompt: async () => ({ messageId: 'msg-1' }) },
    logger: { warn: (...args) => console.log('  [warn]', ...args) },
    on: () => () => {},
  }
  apply(ctx, { workspaceRoot: controlRoot, python: PYTHON, features: { multiWorkspaceLedger: true, unifiedDispatch: true } })
  const route = routes.get('/api/agent-team')
  return async body => {
    const response = await route.fetch(new Request('http://test/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
    return { status: response.status, body: await response.json() }
  }
}

const control = await mkdtemp(join(tmpdir(), 'probe-control-'))
const root = await trackerRoot('probe-ws-', { initialized: false })
const id = 'ws-probe'
const post = makeHost({ rows: [{ id, path: root, sessionIds: [] }], controlRoot: control })
const indexFile = join(control, '.agent-team-manager', 'workspaces.json')
const show = label => {
  if (!existsSync(indexFile)) { console.log(label, 'INDEX MISSING'); return }
  const index = JSON.parse(readFileSync(indexFile, 'utf8'))
  for (const row of index.workspaces) console.log(label, JSON.stringify({ workspaceId: row.workspaceId, initialized: row.initialized, enabledAt: row.enabledAt, trackerVersion: row.trackerVersion, capabilities: row.capabilities }))
}

try {
  console.log('\n== 1. workspace-status before enable ==')
  console.log(JSON.stringify((await post({ action: 'workspace-status', workspaceId: id })).body.workspace))

  console.log('\n== 2. batch enable (workspaces-ensure) ==')
  const batch = await post({ action: 'workspaces-ensure', workspaceId: id, workspaceIds: [id] })
  console.log('status', batch.status, JSON.stringify(batch.body.rows ?? batch.body))
  show('index after batch enable:')

  console.log('\n== 3. workspace-status after enable ==')
  console.log(JSON.stringify((await post({ action: 'workspace-status', workspaceId: id })).body.workspace))

  console.log('\n== 4. batch enable again (idempotency) ==')
  const again = await post({ action: 'workspaces-ensure', workspaceId: id, workspaceIds: [id] })
  console.log('status', again.status, JSON.stringify(again.body.rows ?? again.body))
  show('index after replay:')

  console.log('\n== 5. enable with commanders in one gesture ==')
  const withCmd = await post({ action: 'workspaces-ensure', workspaceId: id, workspaceIds: [id], selection: { provider: 'localhost', model: 'MiniMax-M3' }, withCommanders: true })
  console.log('status', withCmd.status, JSON.stringify({ rows: withCmd.body.rows, commanders: withCmd.body.commanders }))
} finally {
  await rm(control, { recursive: true, force: true })
  await rm(root, { recursive: true, force: true })
}
