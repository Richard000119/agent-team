// P4-02 — Question A guard: the read-only route must NOT create any file under
// <root>/projects/workbench-v10/data/.
//
// The guard is written against the REAL route execution path: it calls the
// installed plugin's registered `/api/agent-team` fetch handler with a
// `relation-read` / `loop-read` body, then asserts the data dir is still empty.
//
// This is the decisive check for captain's question A: SQLite's
// `CREATE TABLE IF NOT EXISTS` runs at connect time, so merely opening the
// store against the workspace root materialises a database inside the repo.
const path = require('path')
const fs = require('fs')
const os = require('os')

const INSTALLED = process.env.P4_INSTALLED
const WORKSPACE = process.env.P4_WORKSPACE

function log(...a) { console.log(...a) }
function assert(cond, label) {
  if (!cond) { log('ASSERT_FAIL', label); process.exit(1) }
  log('ASSERT_OK', label)
}

async function main() {
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'p4-roguard-'))
  fs.mkdirSync(path.join(tmpRoot, 'projects', 'workbench-v10'), { recursive: true })
  fs.copyFileSync(
    path.join(WORKSPACE, 'projects', 'workbench-v10', 'mappings.json'),
    path.join(tmpRoot, 'projects', 'workbench-v10', 'mappings.json'),
  )
  const dataDir = path.join(tmpRoot, 'projects', 'workbench-v10', 'data')

  const idxUrl = 'file:///' + path.resolve(INSTALLED, 'src', 'index.js').replace(/\\/g, '/')
  const mod = await import(idxUrl)

  const routes = []
  const ctx = {
    workspaceRegistry: {
      list: () => [{ id: 'ws', title: 'tracker', path: tmpRoot }],
      get: (id) => (id === 'ws' ? { id: 'ws', title: 'tracker', path: tmpRoot } : undefined),
    },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async () => undefined },
    subagents: { listDescendants: async () => [], prompt: async () => ({}), interruptByParent: () => {} },
    connection: { fetch: { register: (r) => routes.push(r) } },
    effect: () => {},
    logger: { warn: (...a) => log('WARN', ...a) },
  }
  mod.apply(ctx, { workspaceRoot: tmpRoot, python: 'python' })

  const team = routes.find(r => r.path === '/api/agent-team')
  assert(!!team, 'route registered')

  const call = async (body) => {
    const req = new Request('http://127.0.0.1/api/agent-team', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
    })
    const res = await team.fetch(req)
    let json = null
    try { json = await res.json() } catch { /* ignore */ }
    return { status: res.status, json }
  }

  const MISSION = '3c1ceafe-bca1-5dda-8990-48cfccdce176'

  // ---- the guard: after every read-only call the data dir must be empty ---
  const dataDirListing = () => (fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : [])
  assert(dataDirListing().length === 0, 'data/ absent-or-empty BEFORE any route call')

  const calls = [
    { action: 'relation-read', workspaceId: 'ws', missionId: MISSION },
    { action: 'relation-read', workspaceId: 'ws', kind: 'attempt', missionId: MISSION },
    { action: 'relation-read', workspaceId: 'ws', view: 'mission' },
    { action: 'relation-read', workspaceId: 'ws', view: 'plan-reference', missionId: MISSION },
    { action: 'loop-read', workspaceId: 'ws' },
    { action: 'loop-read', workspaceId: 'ws', view: 'inspect' },
    { action: 'loop-read', workspaceId: 'ws', view: 'four-state', missionId: MISSION, taskId: 'probe' },
  ]
  for (const body of calls) {
    const r = await call(body)
    const files = dataDirListing()
    log('CALL', JSON.stringify(body), '=> status', r.status, '| data/ =', JSON.stringify(files))
    assert(r.status === 200, 'call returns 200: ' + JSON.stringify(body))
    assert(files.length === 0, 'data/ STILL EMPTY after: ' + JSON.stringify(body) + ' (found ' + JSON.stringify(files) + ')')
  }

  assert(dataDirListing().length === 0, 'data/ empty after ALL read-only route calls')

  // Whole-tree check: nothing at all was created under the workspace root.
  const walk = (dir, out = []) => {
    for (const e of fs.readdirSync(dir, { withFileTypes: true })) {
      const p = path.join(dir, e.name)
      if (e.isDirectory()) walk(p, out)
      else out.push(path.relative(tmpRoot, p))
    }
    return out
  }
  const tree = walk(tmpRoot)
  log('WORKSPACE_TREE_AFTER_READS', JSON.stringify(tree))
  assert(tree.length === 1 && tree[0] === path.join('projects', 'workbench-v10', 'mappings.json'),
    'the ONLY file in the workspace root is the mapping document we copied in')
  assert(!tree.some(f => f.includes('data')), 'no data/ artefact anywhere under the workspace root')

  log('READ_ONLY_NO_WRITE_GUARD_PASSED')

  // =========================================================================
  // Requirement 4: with a PRE-POPULATED, NON-EMPTY database the read path
  // must return the real content — proving it is not merely returning empty
  // sets (and not merely reporting "absent").
  // =========================================================================
  log('--- part 2: pre-populated non-empty database ---')

  const { createRelationStore, createMappingResolver } =
    await import('file:///' + path.resolve(INSTALLED, 'src', 'relation-store.js').replace(/\\/g, '/'))
  const { loadMappingDocument } =
    await import('file:///' + path.resolve(INSTALLED, 'src', 'project-identity.js').replace(/\\/g, '/'))

  const loaded = loadMappingDocument(path.join(tmpRoot, 'projects', 'workbench-v10', 'mappings.json'))
  const resolver = createMappingResolver(loaded.mapping)
  // A WRITE store — used ONLY to seed content, exactly as phase 3 does.
  const seed = createRelationStore({ root: tmpRoot, resolver })
  const mission = resolver.missions()[0]
  const created = seed.create('assignment', {
    missionId: mission.missionId,
    taskId: 'TASK-READONLY-PROBE',
    roleId: 'reviewer',
    executorRef: { kind: 'manual', label: 'probe-actor' },
    controllable: true,
    requestId: 'p4-readonly-seed-1',
  })
  seed.close()
  log('SEEDED assignment =', created.record.id, 'in', seed.dbPath)

  const dataFilesBefore = fs.readdirSync(dataDir).sort()
  log('DATA_FILES_BEFORE_READS', JSON.stringify(dataFilesBefore))
  assert(dataFilesBefore.includes('relations.sqlite3'), 'a relations.sqlite3 now exists')
  const shaBefore = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(dataDir, 'relations.sqlite3'))).digest('hex')

  const readRes = await call({ action: 'relation-read', workspaceId: 'ws', kind: 'assignment', missionId: mission.missionId })
  log('READ_STATUS', readRes.status)
  log('READ_BODY', JSON.stringify(readRes.json).slice(0, 700))
  assert(readRes.status === 200, 'read of a populated database returns 200')
  assert(Array.isArray(readRes.json.records) && readRes.json.records.length === 1,
    'the populated record is actually returned (not an empty set)')
  assert(readRes.json.records[0].id === created.record.id, 'the returned record is the seeded one')
  assert(readRes.json.records[0].missionId === mission.missionId, 'the record carries its mission')

  // The read must not have mutated the database.
  const dataFilesAfter = fs.readdirSync(dataDir).sort()
  const shaAfter = require('crypto').createHash('sha256').update(fs.readFileSync(path.join(dataDir, 'relations.sqlite3'))).digest('hex')
  log('DATA_FILES_AFTER_READS', JSON.stringify(dataFilesAfter))
  log('SHA_BEFORE', shaBefore.slice(0, 32), 'SHA_AFTER', shaAfter.slice(0, 32))
  assert(shaBefore === shaAfter, 'the database bytes are UNCHANGED by the read')
  assert(!dataFilesAfter.some(f => f.endsWith('-wal') || f.endsWith('-shm')),
    'no -wal / -shm shadow file was created by the read (immutable=1)')

  log('READ_ONLY_POPULATED_GUARD_PASSED')
}

main().catch((e) => { log('HARNESS_ERROR', e && e.stack ? e.stack : e); process.exit(1) })
