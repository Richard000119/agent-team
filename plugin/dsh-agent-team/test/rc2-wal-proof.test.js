import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, copyFileSync, existsSync, realpathSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { createWorkspaceLifecycle } from '../src/workspace-lifecycle.js'

const hash = file => createHash('sha256').update(readFileSync(file)).digest('hex')
function fixture(t) {
  const parent = realpathSync(mkdtempSync(join(tmpdir(), 'rc2-wal-proof-')))
  const source = join(parent, 'source.sqlite3'), root = join(parent, 'target'), controlRoot = join(parent, 'control')
  mkdirSync(root); mkdirSync(controlRoot)
  mkdirSync(join(root, 'projects', 'legacy'), { recursive: true })
  const ledger = join(root, 'projects', 'legacy', 'tasks.json')
  writeFileSync(join(root, 'projects', 'legacy', 'project.json'), JSON.stringify({ slug: 'legacy', goal: 'fixture', status: 'active', created_at: '2026-01-01T00:00:00Z' }))
  writeFileSync(ledger, '{"tasks":[]}')
  mkdirSync(join(root, '.agent-team-workbench-p0'))
  const file = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  const db = new DatabaseSync(source)
  try {
    db.exec(`PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;
      CREATE TABLE bindings(workspace_key TEXT,project_id TEXT,registry_id TEXT,canonical_path TEXT,revision INTEGER,aliases_json TEXT);
      CREATE TABLE identities(workspace_key TEXT,kind TEXT,locator TEXT,entity_id TEXT,generation TEXT,active INTEGER,parent_mission_id TEXT,source_origin_json TEXT);
      CREATE TABLE drafts(id TEXT); CREATE TABLE confirmations(id TEXT); PRAGMA user_version=1; PRAGMA wal_checkpoint(TRUNCATE);`)
    db.prepare('INSERT INTO bindings VALUES(?,?,?,?,?,?)').run('wk', 'project', 'ws', root, 1, '[]')
    db.prepare('INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)').run('wk', 'mission', 'projects/legacy', 'entity', 'generation', 1, null, '{}')
    // Import DB+WAL without keeping ANY connection to the target database open.
    copyFileSync(source, file); copyFileSync(`${source}-wal`, `${file}-wal`)
  } finally { db.close() }
  t.after(() => {
    assert.equal(realpathSync(parent), parent)
    assert.equal(parent.startsWith(join(realpathSync(tmpdir()), 'rc2-wal-proof-')), true)
    rmSync(parent, { recursive: true })
  })
  const fresh = () => createWorkspaceLifecycle({ controlRoot, contexts: { invalidate() {}, resolveContext: async () => ({ canonicalRoot: root, workspaceId: 'ws', writable: true, initialized: existsSync(join(root, '.agent-team-manager', 'workspace.json')) }) } })
  const preview = () => fresh().request({ action: 'workspace-migration-preview', workspaceId: 'ws' })
  const recovery = () => fresh().request({ action: 'workspace-migration-preview', workspaceId: 'ws', enableRequestId: 'lost-response' })
  const checkpoint = join(root, '.agent-team-manager', 'migrations', 'enable-lost-response', 'checkpoint.json')
  const mapping = join(root, 'projects', 'workbench-v10', 'mappings.json')
  return { root, file, ledger, mapping, checkpoint, fresh, preview, recovery }
}
async function enable(f) {
  assert.ok(existsSync(`${f.file}-wal`))
  const before = hash(f.file), wal = hash(`${f.file}-wal`)
  const pre = await f.preview()
  assert.equal(pre.importPreview.adopted, 1)
  assert.equal(hash(f.file), before)
  assert.equal(hash(`${f.file}-wal`), wal, 'preview preserves the imported WAL')
  const payload = { action: 'workspace-enable', workspaceId: 'ws', requestId: 'lost-response', confirmed: true, identityDecision: { fingerprint: pre.identityRegistration.fingerprint, newProjectSlugs: [] } }
  const accepted = await f.fresh().request(payload)
  assert.equal(accepted.ok, true)
  assert.equal(existsSync(`${f.file}-wal`), false, 'commit lock closes the final connection and checkpoints WAL')
  assert.notEqual(hash(f.file), before, 'checkpoint physically changed DB while preserving logical identity')
  return payload
}

for (const preparedOnly of [false, true]) {
  test(`RC2 WAL proof: last close checkpoint permits lost-response restart (${preparedOnly ? 'prepared' : 'committed'} proof)`, async t => {
    const f = fixture(t), payload = await enable(f)
    const record = JSON.parse(readFileSync(f.checkpoint, 'utf8'))
    const prepared = record.steps.find(row => row.step === 'identity-prepared').detail
    const proof = record.steps.find(row => row.step === 'identity').detail.recoveryProof
    for (const item of [prepared, proof]) {
      assert.ok(item.p0Fingerprint)
      assert.equal(Object.hasOwn(item, 'p0DataFingerprint'), false)
      assert.equal(Object.hasOwn(item, 'p0FileFingerprint'), false)
    }
    if (preparedOnly) {
      record.steps = record.steps.filter(row => row.step !== 'identity')
      record.stage = 'in-progress'
      writeFileSync(f.checkpoint, JSON.stringify(record))
    }
    const mapping = hash(f.mapping), ledger = hash(f.ledger)
    const recovery = await f.recovery()
    assert.equal(recovery.recovery.identityCommitted, true)
    assert.equal(recovery.recovery.safeReplay, true)
    assert.deepEqual(recovery.recovery.payload, payload)
    const replay = await f.fresh().request(payload)
    assert.equal(replay.ok, true)
    assert.equal(replay.replayed, true)
    assert.equal(hash(f.mapping), mapping)
    assert.equal(hash(f.ledger), ledger)
  })
}

for (const drift of ['active', 'generation', 'entity', 'binding', 'mapping', 'ledger']) {
  test(`RC2 WAL proof: restarted recovery rejects ${drift} drift after checkpoint`, async t => {
    const f = fixture(t), payload = await enable(f)
    if (drift === 'mapping') writeFileSync(f.mapping, `${readFileSync(f.mapping, 'utf8')}\n`)
    else if (drift === 'ledger') writeFileSync(f.ledger, '{"tasks":[],"drift":true}')
    else {
      const db = new DatabaseSync(f.file)
      try {
        db.exec({ active: 'UPDATE identities SET active=0', generation: "UPDATE identities SET generation='changed'", entity: "UPDATE identities SET entity_id='changed'", binding: 'UPDATE bindings SET revision=revision+1' }[drift])
      } finally { db.close() }
    }
    const recovery = await f.recovery()
    assert.equal(recovery.recovery.identityCommitted, false)
    assert.equal(recovery.recovery.safeReplay, false)
    await assert.rejects(f.fresh().request(payload), error => error.code === 'OBSERVATION_CHANGED')
  })
}

for (const drift of ['checkpoint', 'active', 'generation', 'binding', 'ledger']) {
  test(`RC2 WAL proof: registration preflight ${drift === 'checkpoint' ? 'accepts physical checkpoint' : `rejects logical ${drift} drift`}`, async t => {
    const f = fixture(t)
    const pre = await f.preview()
    const db = new DatabaseSync(f.file)
    try {
      if (drift === 'ledger') writeFileSync(f.ledger, '{"tasks":[],"drift":true}')
      else db.exec({ checkpoint: 'PRAGMA wal_checkpoint(TRUNCATE)', active: 'UPDATE identities SET active=0', generation: "UPDATE identities SET generation='changed'", binding: 'UPDATE bindings SET revision=revision+1' }[drift])
    } finally { db.close() }
    // Only a connection to the target can checkpoint its WAL. The ledger-only
    // drift below never opens the database, so asserting WAL absence there would
    // test nothing about drift.
    if (drift !== 'ledger') assert.equal(existsSync(`${f.file}-wal`), false)
    const freshPre = await f.preview()
    assert.equal(freshPre.identityRegistration.fingerprint === pre.identityRegistration.fingerprint, drift === 'checkpoint')
    const request = f.fresh().request({ action: 'workspace-enable', workspaceId: 'ws', requestId: 'preflight', confirmed: true, identityDecision: { fingerprint: pre.identityRegistration.fingerprint, newProjectSlugs: [] } })
    if (drift === 'checkpoint') assert.equal((await request).ok, true)
    else await assert.rejects(request, error => error.code === 'OBSERVATION_CHANGED')
  })
}
