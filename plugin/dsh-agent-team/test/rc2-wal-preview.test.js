import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, readdirSync, rmSync, realpathSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname } from 'node:path'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { collectObjects, createWorkspaceLifecycle } from '../src/workspace-lifecycle.js'

const tree = root => readdirSync(root, { withFileTypes: true }).sort((a, b) => a.name.localeCompare(b.name)).flatMap(row => {
  const file = join(root, row.name)
  return row.isDirectory() ? [[row.name, 'directory'], ...tree(file).map(([name, hash]) => [`${row.name}/${name}`, hash])] : [[row.name, createHash('sha256').update(readFileSync(file)).digest('hex')]]
})
// Snapshots must be observed in a directory this file owns alone: other test files
// running concurrently exercise the same reader, so a shared tmpdir listing would
// report their live snapshots as our leak.
const SNAPSHOT_ROOT = realpathSync(mkdtempSync(join(tmpdir(), 'rc2-wal-snapshot-root-')))
process.env.DSH_SQLITE_PREVIEW_ROOT = SNAPSHOT_ROOT
const temps = () => readdirSync(SNAPSHOT_ROOT).filter(name => name.startsWith('dsh-sqlite-preview-')).sort()
function fixture(t) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'rc2-wal-fixture-')))
  const root = join(parent, 'target'), controlRoot = join(parent, 'control')
  mkdirSync(root); mkdirSync(controlRoot)
  // Credentials must never be opened/copied by observation (tree hashes them only).
  writeFileSync(join(root, 'credentials.json'), '{"fixture":"not-a-real-secret"}')
  const project = join(root, 'projects', 'legacy')
  mkdirSync(project, { recursive: true })
  writeFileSync(join(project, 'project.json'), JSON.stringify({ slug: 'legacy', goal: 'WAL fixture', status: 'active', created_at: '2026-01-01T00:00:00Z' }))
  writeFileSync(join(project, 'tasks.json'), '{"tasks":[]}')
  writeFileSync(join(project, 'events.jsonl'), '')
  const file = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  mkdirSync(dirname(file))
  const db = new DatabaseSync(file)
  db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
    CREATE TABLE bindings(workspace_key TEXT, project_id TEXT, registry_id TEXT, canonical_path TEXT, revision INTEGER, aliases_json TEXT);
    CREATE TABLE identities(workspace_key TEXT, kind TEXT, locator TEXT, entity_id TEXT, generation TEXT, active INTEGER, parent_mission_id TEXT, source_origin_json TEXT);
    CREATE TABLE drafts(id TEXT); CREATE TABLE confirmations(id TEXT); PRAGMA user_version=1;
    PRAGMA wal_checkpoint(TRUNCATE);`)
  // Commit AFTER checkpoint; leave this writer open until teardown.
  db.prepare('INSERT INTO bindings VALUES(?,?,?,?,?,?)').run('wk-wal', 'project-wal', 'ws-wal', root, 1, '[]')
  db.prepare('INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)').run('wk-wal', 'mission', 'projects/legacy', 'entity-wal', 'gen-wal', 1, null, '{}')
  assert.ok(existsSync(`${file}-wal`))
  assert.ok(readFileSync(`${file}-wal`).length > 32)
  const lifecycle = createWorkspaceLifecycle({ controlRoot, contexts: { invalidate() {}, resolveContext: async () => ({ canonicalRoot: root, workspaceId: 'ws-wal', writable: true, initialized: false }) } })
  t.after(() => { db.close(); assert.equal(realpathSync(parent), parent); rmSync(parent, { recursive: true }) })
  const preview = () => lifecycle.request({ action: 'workspace-migration-preview', workspaceId: 'ws-wal', migrationId: 'wal-preview' })
  const enable = (identityDecision, requestId = 'wal-enable') => lifecycle.request({ action: 'workspace-enable', workspaceId: 'ws-wal', requestId, confirmed: true, ...(identityDecision ? { identityDecision } : {}) })
  return { root, controlRoot, db, file, preview, enable }
}

test('RC2 WAL: lifecycle preview sees committed WAL with zero target/control writes, then enable succeeds', async t => {
  const f = fixture(t)
  const before = tree(f.root), control = tree(f.controlRoot), scratch = temps()
  const inventory = collectObjects(f.root, { strict: true }).find(row => row.kind === 'p0')
  assert.equal(inventory.counts.bindings, 1)
  assert.equal(inventory.counts.identities, 1)
  const preview = await f.preview()
  assert.equal(preview.importPreview.adopted, 1, JSON.stringify(preview))
  assert.equal(preview.importPreview.stopped.length, 0)
  assert.deepEqual(tree(f.root), before, 'preview must not mutate DB/WAL/shm or create any target files')
  assert.deepEqual(tree(f.controlRoot), control, 'preview must not create any control files')
  assert.deepEqual(temps(), scratch, 'private snapshots are cleaned')
  const enabled = await f.enable()
  assert.equal(enabled.ok, true)
  assert.ok(existsSync(join(f.root, '.agent-team-manager', 'workspace.json')))
  assert.deepEqual(temps(), scratch)
})

test('RC2 WAL: external committed changes invalidate explicit preview registration', async t => {
  const f = fixture(t)
  await f.enable()
  const dir = join(f.root, 'projects', 'new-one')
  mkdirSync(dir)
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ slug: 'new-one', goal: 'new', status: 'active', created_at: '2026-01-01T00:00:00Z' }))
  writeFileSync(join(dir, 'tasks.json'), '{"tasks":[]}')
  const pre = await f.preview()
  assert.deepEqual(pre.identityRegistration.candidates.map(row => row.legacySlug), ['new-one'])
  f.db.exec("UPDATE bindings SET revision=revision+1")
  await assert.rejects(f.enable({ fingerprint: pre.identityRegistration.fingerprint, newProjectSlugs: ['new-one'] }, 'wal-register'), error => error.code === 'OBSERVATION_CHANGED')
  const fresh = await f.preview()
  const registered = await f.enable({ fingerprint: fresh.identityRegistration.fingerprint, newProjectSlugs: ['new-one'] }, 'wal-register-fresh')
  assert.equal(registered.ok, true, 'fresh WAL-aware registration must succeed')
})

test('RC2 WAL: changes during a copied snapshot read reject and clean temporary files', t => {
  const f = fixture(t)
  const scratch = temps()
  const original = DatabaseSync.prototype.prepare
  let injected = false
  DatabaseSync.prototype.prepare = function (sql, ...args) {
    const result = original.call(this, sql, ...args)
    if (this !== f.db && sql === 'SELECT COUNT(*) AS n FROM bindings' && !injected) {
      injected = true
      f.db.exec('UPDATE bindings SET revision=revision+1')
    }
    return result
  }
  try {
    assert.throws(() => collectObjects(f.root, { strict: true }), error => error.code === 'OBSERVATION_CHANGED')
    assert.equal(injected, true)
    // Only assert THIS observation leaked nothing new: a sibling test file running
    // concurrently may legitimately own its own snapshot directory at any instant.
    const before = new Set(scratch)
    assert.deepEqual(temps().filter(dir => !before.has(dir)), [], 'rejected observations must clean snapshots too')
  } finally { DatabaseSync.prototype.prepare = original }
})
