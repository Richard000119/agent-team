import test from 'node:test'
import assert from 'node:assert/strict'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { mkdirSync, mkdtempSync, readFileSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { DatabaseSync } from 'node:sqlite'
import { applyMigration, dryRun, migrationStatus, rollbackMigration } from '../scripts/recover-workspace-identity.mjs'
import { canonicalizeHistoricalMissions, HISTORICAL_P0_MISSION_IDS, deriveMissionIdFromEntity } from '../src/project-identity.js'

const workspaceKey = '9fb74ca6-2831-495b-aa4f-3453710a44cd'
const projectId = '55ead5e5-eccb-4f87-bae9-c2acbba63684'
const entities = {
  'workbench-acceptance': 'da86a82e-3daf-4687-8d1d-b00211cc7e1c',
  'workbench-v08': '53a28e33-003c-46c9-8ca7-4ddd132f2531',
  'workbench-v09': '48f7bf2d-f683-4b91-8483-adc1a25a426e',
  'workbench-v10': 'c772c388-a961-4997-a22a-636c35ea2e59',
}
const slugs = Object.keys(entities)
function fixture() {
  const evidence = slugs.map((legacySlug, i) => ({ legacySlug, projectSha256: String(i + 1).repeat(64), createdAt: '2026-11-23T12:00:00+08:00' }))
  const mapping = { schemaVersion: 1, workspaceEnvironment: { workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5' },
    projects: [{ projectId, primaryWorkspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5', workspaceIds: [], status: 'active' }],
    missions: slugs.map(legacySlug => ({ missionId: HISTORICAL_P0_MISSION_IDS[legacySlug].from, missionIdSource: 'mint-unregistered',
      projectId, legacySlug, status: 'active', createdAt: evidence.find(e => e.legacySlug === legacySlug).createdAt,
      source: { derivation: 'mint-unregistered', p0EntityId: null }, p0: null })) }
  const p0 = { available: true, bindings: [{ workspace_key: workspaceKey, project_id: projectId }],
    missions: slugs.map(legacySlug => ({ workspaceKey, locator: `projects/${legacySlug}`, entityId: entities[legacySlug],
      generation: '8fea999b-c3ca-42c6-abdb-87c364bde77f', active: true,
      sourceOrigin: { originCreatedAt: evidence.find(e => e.legacySlug === legacySlug).createdAt,
        originProjectHashAtBinding: evidence.find(e => e.legacySlug === legacySlug).projectSha256 } })) }
  return { mapping, p0, projectEvidence: evidence, decision: { workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5', canonical: 'p0', approvedMissionSlugs: [...slugs] }, receiptId: 'receipt-1' }
}

test('pinned historical mission IDs migrate to P0 authority with an audit trail', () => {
  const input = fixture(), before = structuredClone(input.mapping)
  const result = canonicalizeHistoricalMissions(input)
  assert.deepEqual(input.mapping, before, 'conversion must not mutate the backup mapping')
  assert.equal(result.audit.length, 4)
  for (const mission of result.mapping.missions) {
    assert.equal(mission.missionId, HISTORICAL_P0_MISSION_IDS[mission.legacySlug].to)
    assert.equal(mission.missionId, deriveMissionIdFromEntity({ workspaceKey, entityId: entities[mission.legacySlug] }))
    assert.equal(mission.missionIdMigration.from, before.missions.find(row => row.legacySlug === mission.legacySlug).missionId)
    assert.equal(mission.missionIdMigration.receipt, 'receipt-1')
    assert.equal(mission.p0.entityId, entities[mission.legacySlug])
  }
})

test('conversion rejects missing approval, identity drift, ambiguous P0 and ledger drift', () => {
  for (const mutate of [
    input => { input.decision.approvedMissionSlugs.pop() },
    input => { input.decision.workspaceId = 'another-workspace' },
    input => { input.mapping.missions[0].missionId = '00000000-0000-4000-8000-000000000001' },
    input => { input.p0.missions.push({ ...input.p0.missions[0] }) },
    input => { input.projectEvidence[0].projectSha256 = 'f'.repeat(64) },
    input => { input.p0.bindings[0].project_id = '00000000-0000-4000-8000-000000000002' },
  ]) {
    const input = fixture(); mutate(input)
    assert.throws(() => canonicalizeHistoricalMissions(input))
  }
})

test('recovery CLI never reports an apply when required evidence is missing', () => {
  const script = new URL('../scripts/recover-workspace-identity.mjs', import.meta.url)
  const result = spawnSync(process.execPath, [fileURLToPath(script), '--apply'], { encoding: 'utf8' })
  assert.notEqual(result.status, 0)
  assert.match(result.stderr, /用法/)
})

const sha = bytes => createHash('sha256').update(bytes).digest('hex')
function makeTempWorkspace() {
  const root = mkdtempSync(join(tmpdir(), 'p0-identity-apply-'))
  const backup = join(root, '.agent-team-manager', 'reset-backups', 'snapshot')
  const currentP0Dir = join(root, '.agent-team-workbench-p0')
  const backupP0Dir = join(backup, '.agent-team-workbench-p0')
  for (const dir of [backupP0Dir, currentP0Dir, join(root, 'projects')]) mkdirSync(dir, { recursive: true })
  const original = fixture(), mapping = original.mapping
  const other = Array.from({ length: 8 }, (_, i) => `legacy-${i + 1}`)
  const candidates = ['session-link-review', 'workbench-next']
  for (const slug of [...slugs, ...other, ...candidates]) {
    const dir = join(root, 'projects', slug); mkdirSync(dir)
    const bytes = Buffer.from(JSON.stringify({ slug, created_at: '2026-11-23T12:00:00+08:00', status: 'active', goal: `goal ${slug}` }))
    writeFileSync(join(dir, 'project.json'), bytes)
    const evidence = original.projectEvidence.find(row => row.legacySlug === slug)
    if (evidence) {
      evidence.projectSha256 = sha(bytes)
      original.p0.missions.find(row => row.locator === `projects/${slug}`).sourceOrigin.originProjectHashAtBinding = sha(bytes)
    }
  }
  for (const slug of other) mapping.missions.push({ missionId: randomUUID(), missionIdSource: 'mint-unregistered', projectId,
    legacySlug: slug, status: 'active', createdAt: '2026-11-23T12:00:00+08:00',
    source: { derivation: 'mint-unregistered', p0EntityId: null }, p0: null })
  const mappingPath = join(backup, 'projects__workbench-v10__mappings.json')
  writeFileSync(mappingPath, JSON.stringify(mapping))
  const createDb = path => {
    const db = new DatabaseSync(path)
    db.exec('CREATE TABLE bindings(workspace_key TEXT,project_id TEXT,registry_id TEXT,canonical_path TEXT,revision INTEGER,aliases_json TEXT); CREATE TABLE identities(workspace_key TEXT,kind TEXT,locator TEXT,entity_id TEXT,generation TEXT,active INTEGER,parent_mission_id TEXT,source_origin_json TEXT); CREATE TABLE drafts(id TEXT); CREATE TABLE confirmations(id TEXT)')
    return db
  }
  const currentP0 = join(currentP0Dir, 'p0.sqlite3'), backupP0 = join(backupP0Dir, 'p0.sqlite3')
  createDb(currentP0).close()
  const db = createDb(backupP0)
  db.prepare('INSERT INTO bindings VALUES(?,?,?,?,?,?)').run(workspaceKey, projectId, original.decision.workspaceId, root, 1, '[]')
  const insert = db.prepare('INSERT INTO identities VALUES(?,?,?,?,?,?,?,?)')
  for (const row of original.p0.missions) insert.run(row.workspaceKey, 'mission', row.locator, row.entityId, row.generation, 1, null, JSON.stringify(row.sourceOrigin))
  db.close()
  const decisionPath = join(root, 'authorization.json')
  const decision = { ...original.decision, backupMappingSha256: sha(readFileSync(mappingPath)), backupP0Sha256: sha(readFileSync(backupP0)), currentEmptyP0Sha256: sha(readFileSync(currentP0)) }
  writeFileSync(decisionPath, JSON.stringify(decision))
  return { root, backup, decisionPath, currentP0, backupP0, mappingPath, decision }
}

test('isolated apply writes journal and rollback restores empty P0 without touching ledgers', async () => {
  const f = makeTempWorkspace()
  try {
    const input = { root: f.root, backup: f.backup, decisionPath: f.decisionPath }
    const preview = await dryRun(input)
    assert.deepEqual(preview.counts, { existing: 12, new: 0, adopt: 0, stop: 2 })
    const originalP0 = sha(readFileSync(f.currentP0))
    const ledgers = Object.fromEntries([...slugs, ...Array.from({ length: 8 }, (_, i) => `legacy-${i + 1}`), 'session-link-review', 'workbench-next']
      .map(slug => [slug, sha(readFileSync(join(f.root, 'projects', slug, 'project.json')))]))
    await assert.rejects(applyMigration({ ...input, expectedReceipt: preview.receiptId, pendingCleared: 'wrong', stopCheck() {} }))
    const applied = await applyMigration({ ...input, expectedReceipt: preview.receiptId,
      pendingCleared: 'b1888f9c-9592-441e-80e2-50c99207f664', stopCheck() {} })
    assert.equal(applied.journal.stage, 'completed')
    assert.equal(applied.observed.currentP0, preview.sha256.backupP0)
    assert.equal(applied.observed.mapping, preview.sha256.candidateMapping)
    assert.equal(migrationStatus({ root: f.root, receipt: preview.receiptId }).journal.stage, 'completed')
    const rolled = await rollbackMigration({ root: f.root, receipt: preview.receiptId, stopCheck() {} })
    assert.equal(rolled.journal.stage, 'rolled-back')
    assert.equal(rolled.observed.currentP0, originalP0)
    assert.equal(rolled.observed.mapping, null)
    for (const [slug, digest] of Object.entries(ledgers)) assert.equal(sha(readFileSync(join(f.root, 'projects', slug, 'project.json'))), digest)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test('isolated interrupted apply preserves journal and explicitly rolls back P0', async () => {
  const f = makeTempWorkspace()
  try {
    const input = { root: f.root, backup: f.backup, decisionPath: f.decisionPath }
    const preview = await dryRun(input)
    let checks = 0
    await assert.rejects(applyMigration({ ...input, expectedReceipt: preview.receiptId,
      pendingCleared: 'b1888f9c-9592-441e-80e2-50c99207f664',
      stopCheck() { if (++checks === 4) throw Error('simulated restart') } }), /simulated restart/)
    const interrupted = migrationStatus({ root: f.root, receipt: preview.receiptId })
    assert.equal(interrupted.journal.stage, 'p0-installed')
    assert.equal(interrupted.observed.mapping, null)
    assert.equal(interrupted.observed.currentP0, preview.sha256.backupP0)
    const rolled = await rollbackMigration({ root: f.root, receipt: preview.receiptId, stopCheck() {} })
    assert.equal(rolled.journal.stage, 'rolled-back')
    assert.equal(rolled.observed.currentP0, preview.sha256.currentP0)
    assert.equal(rolled.observed.mapping, null)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})

test('isolated apply refuses SQLite sidecar and mismatched authorization hash', async () => {
  const f = makeTempWorkspace()
  try {
    const input = { root: f.root, backup: f.backup, decisionPath: f.decisionPath }
    const preview = await dryRun(input)
    writeFileSync(f.currentP0 + '-wal', 'active')
    await assert.rejects(applyMigration({ ...input, expectedReceipt: preview.receiptId,
      pendingCleared: 'b1888f9c-9592-441e-80e2-50c99207f664', stopCheck() {} }), /活动日志/)
    rmSync(f.currentP0 + '-wal')
    const decision = JSON.parse(readFileSync(f.decisionPath, 'utf8'))
    decision.backupP0Sha256 = '0'.repeat(64)
    writeFileSync(f.decisionPath, JSON.stringify(decision))
    await assert.rejects(dryRun(input), /备份完整哈希/)
  } finally { rmSync(f.root, { recursive: true, force: true }) }
})
