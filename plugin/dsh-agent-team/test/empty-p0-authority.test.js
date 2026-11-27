// Regression: a workspace whose plugin state was reset must still be enable-able.
//
// `workspace-reset-plugin-state` leaves an EMPTY P0 store behind (file present, zero
// bindings, zero identity rows). Before this fix that store was reported as
// "unavailable" (P0_STORE_MISSING_BINDING), every project directory became a STOP row
// and the candidate list stayed empty — so `workspace-enable` could never succeed while
// the identity files were gone: a reset → enable deadlock reported as IMPORT_INCOMPLETE.
//
// The distinction that matters is provable emptiness vs unreadability:
//   * absent store            → nothing was ever minted here → first backfill may mint;
//   * readable, zero rows     → same, provable emptiness      → first backfill may mint;
//   * rows but no binding     → a binding may have been lost  → still refuses;
//   * unreadable/corrupt      → may hold identities           → still refuses.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdirSync, mkdtempSync, readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { tmpdir } from 'node:os'
import { DatabaseSync } from 'node:sqlite'
import { buildImportPlan, commitImportPlanSafe, isEmptyP0Authority, readP0MissionIdentities } from '../src/project-identity.js'

const WORKSPACE_ID = '24730db3-5382-4239-b570-8ab946ad1bd5'
const ENV = { workspaceId: WORKSPACE_ID, source: 'host:registry' }
const CREATED_AT = '2026-11-27T10:00:00+08:00'
// The mapping document must live under projects/workbench-v10/, so that directory is
// always one of the observed project directories (exactly like the real workspace).
const MAPPING_SLUG = 'workbench-v10'

function makeRoot(slugs) {
  const root = mkdtempSync(join(tmpdir(), 'p0-empty-authority-'))
  mkdirSync(join(root, 'projects'), { recursive: true })
  mkdirSync(join(root, '.agent-team-workbench-p0'), { recursive: true })
  for (const slug of new Set([...slugs, MAPPING_SLUG])) {
    const dir = join(root, 'projects', slug)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'project.json'), JSON.stringify({ slug, created_at: CREATED_AT, status: 'active', goal: `goal ${slug}` }))
    writeFileSync(join(dir, 'tasks.json'), JSON.stringify({ updated_at: CREATED_AT, tasks: [] }))
  }
  return root
}

const mappingPathOf = root => join(root, 'projects', MAPPING_SLUG, 'mappings.json')

function makeP0(path, { bindings = [], identities = [] } = {}) {
  const db = new DatabaseSync(path)
  db.exec('CREATE TABLE bindings (workspace_key TEXT, project_id TEXT, registry_id TEXT, canonical_path TEXT, revision INTEGER)')
  db.exec('CREATE TABLE identities (workspace_key TEXT, kind TEXT, locator TEXT, entity_id TEXT, generation TEXT, active INTEGER, parent_mission_id TEXT, source_origin_json TEXT)')
  for (const row of bindings) {
    db.prepare('INSERT INTO bindings VALUES (?,?,?,?,?)').run(row.workspace_key, row.project_id, row.registry_id ?? null, row.canonical_path ?? null, row.revision ?? 1)
  }
  for (const row of identities) {
    db.prepare('INSERT INTO identities VALUES (?,?,?,?,?,?,?,?)').run(row.workspace_key, 'mission', row.locator, row.entity_id, row.generation ?? null, row.active ?? 1, null, null)
  }
  db.close()
}

function reader(path) {
  const db = new DatabaseSync(path, { readOnly: true })
  return { readSql: async (sql, params = []) => db.prepare(sql).all(...params), close: () => db.close() }
}

function planFor({ root, p0Path, readSql, identityDecision = null }) {
  return buildImportPlan({ root, p0DbPath: p0Path, readSql, mappingPath: mappingPathOf(root), env: ENV, identityDecision })
}

const stopCount = plan => plan.rows.filter(row => row.action === 'stop').length

test('a readable but empty P0 store counts as an empty authority, not as unavailable', async () => {
  const root = makeRoot(['alpha'])
  const p0Path = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  makeP0(p0Path)
  const { readSql, close } = reader(p0Path)
  try {
    const p0 = await readP0MissionIdentities(p0Path, readSql, {})
    assert.equal(p0.available, false)
    assert.equal(p0.unknownReason, 'P0_STORE_MISSING_BINDING')
    assert.equal(p0.empty, true, 'zero bindings + zero identities must be reported as provably empty')
    assert.equal(isEmptyP0Authority(p0), true)
  } finally { close() }
})

test('reset state (empty mapping + empty P0) mints the first backfill instead of stopping', async () => {
  const root = makeRoot(['alpha', 'beta'])
  const p0Path = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  makeP0(p0Path)
  const { readSql, close } = reader(p0Path)
  try {
    const plan = await planFor({ root, p0Path, readSql })
    assert.equal(plan.rows.length, 3, 'alpha, beta and the mapping directory itself')
    assert.equal(stopCount(plan), 0, 'no directory may be stopped by an empty authority')
    assert.deepEqual(plan.rows.map(row => row.action), ['new', 'new', 'new'])
    assert.equal(plan.identityRegistration.candidates.length, 0, 'first backfill mints directly; no confirmation list is needed')
    await commitImportPlanSafe(plan)
    const mapping = JSON.parse(readFileSync(mappingPathOf(root), 'utf8'))
    assert.equal(mapping.missions.length, 3, 'every directory must be registered')
    assert.equal(mapping.projects.length, 1, 'one workspace keeps exactly one project (V09-02 §5.2 C3)')
    assert.equal(new Set(mapping.missions.map(row => row.projectId)).size, 1)
  } finally { close() }
})

test('an absent P0 store is also an empty authority', async () => {
  const root = makeRoot(['alpha'])
  const p0Path = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  const plan = await planFor({ root, p0Path, readSql: null })
  assert.equal(plan.p0.unknownReason, 'P0_STORE_ABSENT')
  assert.equal(plan.p0.empty, true)
  assert.equal(stopCount(plan), 0)
})

test('identity rows without a binding still stop: a binding may have been lost', async () => {
  const root = makeRoot(['alpha'])
  const p0Path = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  makeP0(p0Path, { identities: [{ workspace_key: 'other', locator: 'projects/alpha', entity_id: 'e-1' }] })
  const { readSql, close } = reader(p0Path)
  try {
    const p0 = await readP0MissionIdentities(p0Path, readSql, {})
    assert.equal(p0.empty, false)
    assert.equal(isEmptyP0Authority(p0), false)
    const plan = await planFor({ root, p0Path, readSql })
    assert.equal(stopCount(plan), 2, 'alpha and the mapping directory both refuse')
    await assert.rejects(() => commitImportPlanSafe(plan), (error) => error.code === 'IMPORT_INCOMPLETE')
  } finally { close() }
})

test('an unreadable P0 store still stops instead of minting a second identity', async () => {
  const root = makeRoot(['alpha'])
  const p0Path = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  writeFileSync(p0Path, 'not a sqlite database')
  const { readSql, close } = reader(p0Path)
  try {
    const p0 = await readP0MissionIdentities(p0Path, readSql, {})
    assert.equal(p0.unknownReason, 'P0_STORE_UNREADABLE')
    assert.equal(p0.empty, false)
    const plan = await planFor({ root, p0Path, readSql })
    assert.equal(stopCount(plan), 2)
  } finally { close() }
})

test('a non-empty mapping over an empty P0 offers explicit candidates that the decision can confirm', async () => {
  const root = makeRoot(['alpha', 'beta'])
  const p0Path = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
  makeP0(p0Path)
  // Existing mapping registers `alpha` and the mapping directory itself; `beta` is ambiguous.
  const projectId = '11111111-1111-4111-8111-111111111111'
  writeFileSync(mappingPathOf(root), JSON.stringify({
    schemaVersion: 1,
    workspaceEnvironment: { workspaceId: WORKSPACE_ID },
    projects: [{ projectId, primaryWorkspaceId: WORKSPACE_ID, workspaceIds: [], status: 'active' }],
    missions: ['alpha', MAPPING_SLUG].map((legacySlug, index) => ({
      missionId: `22222220-2222-4222-8222-22222222222${index}`, missionIdSource: 'mint-unregistered',
      projectId, legacySlug, status: 'active', createdAt: CREATED_AT,
      source: { derivation: 'mint-unregistered', p0EntityId: null }, p0: null,
    })),
  }, null, 2))
  const { readSql, close } = reader(p0Path)
  try {
    const preview = await planFor({ root, p0Path, readSql })
    assert.deepEqual(preview.rows.filter(row => row.action === 'stop').map(row => row.legacySlug), ['beta'])
    assert.deepEqual(preview.identityRegistration.candidates.map(row => row.legacySlug), ['beta'], 'an empty authority must still offer the explicit confirmation path')
    const confirmed = await planFor({
      root, p0Path, readSql,
      identityDecision: { fingerprint: preview.identityRegistration.fingerprint, newProjectSlugs: ['beta'] },
    })
    assert.equal(stopCount(confirmed), 0, 'confirming the candidate must clear the stop row')
    assert.equal(confirmed.rows.find(row => row.legacySlug === 'beta').missionIdSource, 'explicit-new-project')
  } finally { close() }
})
