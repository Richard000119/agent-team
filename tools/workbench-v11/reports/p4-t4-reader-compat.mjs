// P4-004 independent check: does the migrated document (schemaVersion=1, 2 project
// records) still pass the REAL reader (project-identity.js + relation-store.js)?
//
// This is the crux of Captain's K-3 withdrawal (schemaVersion 1->2 was dropped).
// It works on a TEMP copy of a freshly migrated document; the real
// projects/workbench-v10/mappings.json is NEVER touched.
import { readFileSync, writeFileSync, mkdirSync, mkdtempSync, rmSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const REAL = join(REPO, 'projects', 'workbench-v10', 'mappings.json')
const IDENTITY_MOD = join(REPO, 'plugin', 'dsh-agent-team', 'src', 'project-identity.js')
const RELATION_MOD = join(REPO, 'plugin', 'dsh-agent-team', 'src', 'relation-store.js')
const OLD = '9db3a25d-9880-5287-a46b-972ddece09ff'
const NEW = '55ead5e5-eccb-4f87-bae9-c2acbba63684'

const pid = await import(pathToFileURL(IDENTITY_MOD).href)
const rel = await import(pathToFileURL(RELATION_MOD).href)
console.log(`MAPPING_SCHEMA_VERSION (reader pin) = ${pid.MAPPING_SCHEMA_VERSION}`)

const base = JSON.parse(readFileSync(REAL, 'utf8'))

// Build a migrated document in memory exactly as the executor would, but
// WITHOUT bumping schemaVersion (K-3 withdrawn).
const alias = {
  ...base.projects[0],
  generation: 1,
  generationRole: 'historical-alias',
  supersededBy: NEW,
  status: 'archived',
}
const current = {
  projectId: NEW,
  name: null,
  nameUnknownReason: 'PROJECT_NAME_NOT_IN_LEDGER',
  goal: base.projects[0].goal,
  primaryWorkspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5',
  primaryWorkspaceIdSource: 'host:GET /api/agent-team -> workspaces[]',
  primaryWorkspaceIdUnknownReason: null,
  workspaceIds: ['24730db3-5382-4239-b570-8ab946ad1bd5'],
  workspaceIdsUnknownReason: null,
  status: 'active',
  createdAt: base.projects[0].createdAt,
  createdAtUnknownReason: null,
  generation: 2,
  generationRole: 'current',
  supersedes: OLD,
  identityMint: {
    strategy: 'host-authoritative-rebind',
    inputKind: 'host-authoritative-project-id',
    inputValue: `host:p0 bindings.project_id = ${NEW}`,
    note: 'Host-authoritative rebind into a NEW generation.',
    mintedAt: new Date().toISOString(),
  },
  migration: {
    migrationId: 'review-probe-not-real',
    from: OLD, to: NEW,
    reason: 'HOST_AUTHORITATIVE_PROJECT_ID',
    reasonDetail: 'P4-004 independent review probe',
    authority: 'P4-000 §1 D-1',
    migratedAt: new Date().toISOString(),
    scope: 'projects[0].projectId + missions[*].projectId',
    preservedAs: 'projects[0] (generation=1, generationRole=historical-alias)',
  },
  workspaceBinding: {
    hostWorkspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5',
    hostWorkspaceName: 'agent-team',
    hostWorkspaceTracker: true,
    observedAt: new Date().toISOString(),
    sources: [],
    hostRegistryWorkspaceIdSet: ['24730db3-5382-4239-b570-8ab946ad1bd5', 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'],
    p0RegistryWorkspaceId: 'b97b1daf-a1ab-43a4-a607-0c9572b4a241',
    p0BindingConsistency: {
      consistent: false,
      reasonCode: 'P0_BINDING_REGISTRY_PATH_MISMATCH',
      reasonCodes: ['P0_BINDING_REGISTRY_PATH_MISMATCH', 'P0_HOST_NOT_CONNECTED', 'P0_ATTESTATION_UNVERIFIED'],
      detail: {
        p0CanonicalPath: 'D:\\技术研发部\\agent-team',
        p0CanonicalPathWorkspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5',
        p0RegistryWorkspaceId: 'b97b1daf-a1ab-43a4-a607-0c9572b4a241',
        hostInstanceKey: null,
        hostMissingReason: 'unconnected',
        attestationAuthentication: 'unverified',
      },
      operationalReading: {
        routingWorkspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5',
        routingBasis: 'host-authoritative',
        canonicalPathBasis: 'p0 bindings.canonical_path (measured)',
        note: 'Not a consistency verdict.',
      },
      observedAt: new Date().toISOString(),
    },
  },
  source: { system: 'p0-binding', locator: 'p0.sqlite3:bindings.project_id' },
}
const migrated = JSON.parse(JSON.stringify(base))
migrated.schemaVersion = 1                       // K-3 WITHDRAWN — stays 1
migrated.projects = [alias, current]
for (const m of migrated.missions) {
  m.projectId = NEW
  m.projectIdPrevious = OLD
  m.projectIdMigration = { migrationId: 'review-probe-not-real', reason: 'HOST_AUTHORITATIVE_PROJECT_ID', migratedAt: new Date().toISOString() }
  const derived = m.missionIdSource === 'mint-unregistered'
  m.missionIdDerivationInputPrevious = {
    containsProjectId: derived,
    projectId: derived ? OLD : null,
    formula: derived ? 'uuidv5(NAMESPACE, "mission-unregistered:<projectId>/<legacySlug>")' : 'uuidv5(NAMESPACE, "mission:<workspaceKey>/<entityId>")',
    namespace: 'd7f4f0ad-6c1d-4c6f-9d33-2c5f0f8c6a10',
    legacySlug: m.legacySlug,
    note: 'probe',
  }
}
migrated.workspaceEnvironment.workspaceId = '24730db3-5382-4239-b570-8ab946ad1bd5'
migrated.workspaceEnvironment.workspaceIdUnknownReason = null
migrated.stats.projects = 2
migrated.stats.uniqueProjectIds = 2
migrated.stats.currentProjectId = NEW

const tmp = mkdtempSync(join(tmpdir(), 'p4-t4-c19-'))
try {
  mkdirSync(join(tmp, 'projects', 'workbench-v10'), { recursive: true })
  const p = join(tmp, 'projects', 'workbench-v10', 'mappings.json')
  writeFileSync(p, JSON.stringify(migrated, null, 2) + '\n', 'utf8')

  const loaded = pid.loadMappingDocument(p)
  console.log(`[A] schemaVersion=1 migrated doc -> loadMappingDocument: exists=${loaded.exists} corrupt=${JSON.stringify(loaded.corrupt)}`)
  if (loaded.corrupt) { console.log('VERDICT: schemaVersion=1 is REJECTED by the reader'); process.exit(1) }

  const validation = pid.validateMapping(loaded.mapping)
  console.log(`[B] validateMapping ok=${validation.ok} violations=${JSON.stringify(validation.violations)}`)

  const resolver = rel.createMappingResolver(loaded.mapping)
  const missions = resolver.missions()
  const allNew = missions.length === 12 && missions.every(x => x.projectId === NEW)
  console.log(`[C] resolver.missions=${missions.length} allOnNewProjectId=${allNew} legacySlugs=${missions.map(x => x.legacySlug).join(',')}`)

  // D-1 negative: does the reader still resolve the OLD alias id?
  const aliasRec = loaded.mapping.projects.find(p => p.generationRole === 'historical-alias')
  console.log(`[D] alias record present=${!!aliasRec} projectId=${aliasRec?.projectId} supersededBy=${aliasRec?.supersededBy}`)

  // Counterfactual: would schemaVersion=2 be rejected? (proves K-3 withdrawal is right)
  const tmp2 = mkdtempSync(join(tmpdir(), 'p4-t4-c19b-'))
  try {
    mkdirSync(join(tmp2, 'projects', 'workbench-v10'), { recursive: true })
    const m2 = JSON.parse(JSON.stringify(migrated)); m2.schemaVersion = 2
    const p2 = join(tmp2, 'projects', 'workbench-v10', 'mappings.json')
    writeFileSync(p2, JSON.stringify(m2, null, 2) + '\n', 'utf8')
    const l2 = pid.loadMappingDocument(p2)
    console.log(`[E] COUNTERFACTUAL schemaVersion=2 -> exists=${l2.exists} corrupt=${l2.corrupt ? JSON.stringify(l2.corrupt).slice(0,180) : 'null'} mappingNull=${l2.mapping === null}`)
  } finally { rmSync(tmp2, { recursive: true, force: true }) }

  console.log(`\nVERDICT: reader compatibility = ${allNew && validation.ok ? 'CONFIRMED (K-3 withdrawal justified)' : 'REFUTED'}`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
