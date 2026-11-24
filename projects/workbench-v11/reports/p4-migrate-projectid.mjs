#!/usr/bin/env node
// P4-001 D-1 projectId identity migration executor.
//
// Executes the field-level specification in
//   projects/workbench-v11/artifacts/P4-001-identity-migration.md  §4.1 - §4.6
// against projects/workbench-v10/mappings.json.
//
// Design constraints (P4-000 §4 / §6):
//   * The OLD projectId is NEVER erased. It is retained as an addressable
//     historical-alias record (generation=1) alongside the NEW current
//     record (generation=2). Both are machine-readable.
//   * missionId values are NOT re-derived (Captain ruling K-1). Only the
//     derivation INPUT is recorded, per mission.
//   * p0 inconsistencies are recorded as known-inconsistency + reason codes
//     taken verbatim from p0's own self-description. Nothing is faked as
//     consistent.
//   * The write is a whole-file rewrite of one file. No JSON+SQLite dual write.
//
// Usage:  node projects/workbench-v11/reports/p4-migrate-projectid.mjs [--dry-run]
//
// Verification (must run AFTER this script):
//   node projects/workbench-v11/reports/p4-criteria.mjs

import { readFileSync, writeFileSync, existsSync, copyFileSync, mkdirSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { randomUUID } from 'node:crypto'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '../../..')
const MAPPING_PATH = join(REPO, 'projects', 'workbench-v10', 'mappings.json')
const BACKUP_DIR = join(REPO, 'projects', 'workbench-v11', 'reports')

const OLD = '9db3a25d-9880-5287-a46b-972ddece09ff'
const NEW = '55ead5e5-eccb-4f87-bae9-c2acbba63684'
const TRACKER_WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const P0_REGISTRY_WS = 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'
const NAMESPACE = 'd7f4f0ad-6c1d-4c6f-9d33-2c5f0f8c6a10'

const DRY = process.argv.includes('--dry-run')
const NOW = new Date().toISOString()

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex')
}

const raw = readFileSync(MAPPING_PATH)
const beforeSha = sha256(raw)
const m = JSON.parse(raw.toString('utf8'))

// ---- idempotence guard: refuse to run twice ------------------------------
if (m.projects.some((p) => p.projectId === NEW)) {
  console.error('ALREADY_MIGRATED: a project with projectId=' + NEW + ' already exists; refusing to run twice.')
  process.exit(2)
}
if (m.schemaVersion !== 1) {
  console.error('UNEXPECTED_SCHEMA_VERSION: ' + m.schemaVersion + ' (expected 1)')
  process.exit(2)
}

// ---- capture pre-migration missionId set (C-14 invariant) ----------------
const missionIdsBefore = m.missions.map((x) => x.missionId).sort()
const missionIdSetBefore = new Set(missionIdsBefore)

// ---- 1. top-level: updatedAt ---------------------------------------------
//
// NOTE ON `schemaVersion` — DO NOT BUMP IT.
//
// An earlier draft of this executor set schemaVersion 1 -> 2 (ruling K-3).
// That ruling was WRONG and has been withdrawn by the Captain on 2026-11-24.
//
// `schemaVersion` is the MAPPING READER'S CONTRACT VERSION, not a free
// description field. `project-identity.js:38` hardcodes
//     export const MAPPING_SCHEMA_VERSION = 1
// and `assertMappingShape` (project-identity.js:740) rejects anything else:
//     throw identityFault('MAPPING_SCHEMA_UNSUPPORTED', 500, ...)
// With schemaVersion=2 the document does not merely look different, it is
// UNREADABLE: `loadMappingDocument` returns `{exists:true, corrupt:{...}}`
// and `mapping` is null — every downstream consumer then fails.
//
// The 2-record `projects[]` shape and all five new fields are fully
// compatible with the reader at schemaVersion=1 (measured: loadMappingDocument
// corrupt=null, validateMapping ok=true with 0 violations, resolver returns 12
// missions all carrying the new projectId).
//
// => The structural change is recorded by the NEW FIELDS themselves
//    (`generation`, `generationRole`, `supersededBy`, `supersedes`,
//    `migration`, `workspaceBinding`, `projectIdPrevious`,
//    `projectIdMigration`, `missionIdDerivationInputPrevious`) plus
//    `stats.currentProjectId`. The version number stays 1 because the
//    reader's contract did not change.
//
// If a future batch genuinely needs a new reader contract, the version bump
// and the reader's `MAPPING_SCHEMA_VERSION` MUST land in the SAME change, with
// the reader taught to accept both versions during migration.
m.updatedAt = NOW

// ---- 2. projects[0] -> historical alias; add projects[1] as current -----
const oldProject = m.projects[0]
if (oldProject.projectId !== OLD) {
  console.error('UNEXPECTED_OLD_PROJECT_ID: ' + oldProject.projectId)
  process.exit(2)
}

// generation 1 / historical-alias: keep every original field verbatim.
const alias = {
  ...oldProject,
  generation: 1,
  generationRole: 'historical-alias',
  supersededBy: NEW,
  status: 'archived',
}
// `identityMint` stays verbatim on purpose: it is the provenance of how the
// old generation was originally minted.

const migrationId = randomUUID()
const current = {
  projectId: NEW,
  name: null,
  nameUnknownReason: 'PROJECT_NAME_NOT_IN_LEDGER',
  goal: oldProject.goal,
  primaryWorkspaceId: TRACKER_WS,
  primaryWorkspaceIdSource:
    'host:GET /api/agent-team -> workspaces[] (agent-team, tracker=true); ' +
    'independently corroborated by desktop-storage.json dsh-agent-team.manager.v1',
  primaryWorkspaceIdUnknownReason: null,
  workspaceIds: [TRACKER_WS],
  workspaceIdsUnknownReason: null,
  status: 'active',
  createdAt: oldProject.createdAt,
  createdAtUnknownReason: null,
  generation: 2,
  generationRole: 'current',
  supersedes: OLD,
  identityMint: {
    strategy: 'host-authoritative-rebind',
    inputKind: 'host-authoritative-project-id',
    inputValue: 'host:p0 bindings.project_id = ' + NEW,
    note:
      'Host-authoritative rebind into a NEW generation. The old generation ' +
      OLD + ' is retained as a historical-alias record; it was NOT rewritten in place.',
    mintedAt: NOW,
  },
  migration: {
    migrationId,
    from: OLD,
    to: NEW,
    reason: 'HOST_AUTHORITATIVE_PROJECT_ID',
    reasonDetail:
      'p0 bindings.project_id (read-only measurement) = ' + NEW +
      '; host workspaces[] semantics aligned.',
    authority: 'P4-000 §1 D-1 (user ruling: option 甲)',
    migratedAt: NOW,
    scope: 'projects[0].projectId + missions[*].projectId (12 references)',
    preservedAs: 'projects[0] (generation=1, generationRole=historical-alias)',
  },
  workspaceBinding: {
    hostWorkspaceId: TRACKER_WS,
    hostWorkspaceName: 'agent-team',
    hostWorkspaceTracker: true,
    observedAt: NOW,
    sources: [
      'P4-000 §2 measurement: GET /api/agent-team -> workspaces[] (agent-team, tracker=true)',
      'measurement: desktop-storage.json -> dsh-agent-team.manager.v1 = {"mode":"project","workspaceId":"' + TRACKER_WS + '"}',
      'measurement: .agent-team-manager/management.json -> taskAcceptances[0].workspaceId = ' + TRACKER_WS,
    ],
    hostRegistryWorkspaceIdSet: [TRACKER_WS, P0_REGISTRY_WS],
    p0RegistryWorkspaceId: P0_REGISTRY_WS,
    p0BindingConsistency: {
      consistent: false,
      reasonCode: 'P0_BINDING_REGISTRY_PATH_MISMATCH',
      reasonCodes: [
        'P0_BINDING_REGISTRY_PATH_MISMATCH',
        'P0_HOST_NOT_CONNECTED',
        'P0_ATTESTATION_UNVERIFIED',
      ],
      detail: {
        p0CanonicalPath: 'D:\\技术研发部\\agent-team',
        p0CanonicalPathWorkspaceId: TRACKER_WS,
        p0RegistryWorkspaceId: P0_REGISTRY_WS,
        hostInstanceKey: null,
        hostMissingReason: 'unconnected',
        attestationAuthentication: 'unverified',
      },
      operationalReading: {
        routingWorkspaceId: TRACKER_WS,
        routingBasis: 'host-authoritative (P4-000 §2 / desktop-storage.json dsh-agent-team.manager.v1)',
        canonicalPathBasis: 'p0 bindings.canonical_path (measured)',
        note:
          'Both sources hold independently but point at different workspaces. ' +
          'This batch does NOT decide which is "correct"; it records the fact and ' +
          'references each by purpose. This is NOT a consistency verdict.',
      },
      observedAt: NOW,
    },
  },
  source: {
    system: 'p0-binding',
    locator: 'p0.sqlite3:bindings.project_id',
  },
}

m.projects = [alias, current]

// ---- 3. missions[*]: projectId + per-mission trace ----------------------
for (const mission of m.missions) {
  if (mission.projectId !== OLD) {
    console.error('UNEXPECTED_MISSION_PROJECT_ID: ' + mission.missionId + ' -> ' + mission.projectId)
    process.exit(2)
  }
  mission.projectId = NEW
  mission.projectIdPrevious = OLD
  mission.projectIdMigration = {
    migrationId,
    reason: 'HOST_AUTHORITATIVE_PROJECT_ID',
    migratedAt: NOW,
  }
  const derived = mission.missionIdSource === 'mint-unregistered'
  mission.missionIdDerivationInputPrevious = {
    containsProjectId: derived,
    projectId: derived ? OLD : null,
    formula: derived
      ? 'uuidv5(NAMESPACE, "mission-unregistered:<projectId>/<legacySlug>")'
      : 'uuidv5(NAMESPACE, "mission:<workspaceKey>/<entityId>")',
    namespace: NAMESPACE,
    legacySlug: mission.legacySlug,
    note: derived
      ? 'The missionId derivation input contained projectId=' + OLD +
        '. This batch does NOT re-derive the missionId (Captain ruling K-1); ' +
        're-deriving under the new projectId would be a separate generation change.'
      : 'This missionId is derived from p0 identities (workspaceKey + entityId) ' +
        'and does not contain projectId; this migration does not affect its identity.',
  }
}

// ---- 4. workspaceEnvironment linkage -------------------------------------
const we = m.workspaceEnvironment
we.workspaceId = TRACKER_WS
we.workspaceIdSource =
  'host:GET /api/agent-team -> workspaces[] (agent-team); ' +
  'desktop-storage.json dsh-agent-team.manager.v1 independently corroborates'
we.workspaceIdUnknownReason = null
we.note =
  (we.note || '') +
  ' 本批已执行该 rebind（见 projects[].migration），旧代际保留为历史别名。'
we.observedAt = NOW

// ---- 5. stats linkage -----------------------------------------------------
m.stats.projects = m.projects.length
m.stats.uniqueProjectIds = new Set(m.projects.map((p) => p.projectId)).size
m.stats.uniqueMissionIds = new Set(m.missions.map((x) => x.missionId)).size
m.stats.currentProjectId = NEW

// ---- 6. invariant assertions BEFORE writing -------------------------------
const missionIdsAfter = m.missions.map((x) => x.missionId).sort()
if (JSON.stringify(missionIdsAfter) !== JSON.stringify(missionIdsBefore)) {
  console.error('MISSION_ID_SET_CHANGED: refusing to write')
  process.exit(1)
}
for (const id of missionIdsAfter) {
  if (!missionIdSetBefore.has(id)) {
    console.error('MISSION_ID_ADDED: ' + id)
    process.exit(1)
  }
}
if (m.missions.length !== 12) {
  console.error('MISSION_COUNT_CHANGED: ' + m.missions.length)
  process.exit(1)
}
if (m.missions.some((x) => x.projectId !== NEW)) {
  console.error('MISSION_PROJECT_ID_NOT_MIGRATED')
  process.exit(1)
}
if (m.projects.filter((p) => p.generationRole === 'current').length !== 1) {
  console.error('CURRENT_GENERATION_COUNT != 1')
  process.exit(1)
}
if (m.projects.filter((p) => p.generationRole === 'historical-alias').length !== 1) {
  console.error('ALIAS_GENERATION_COUNT != 1')
  process.exit(1)
}
if (!m.projects.some((p) => p.projectId === OLD)) {
  console.error('OLD_PROJECT_ID_ERASED: must remain addressable')
  process.exit(1)
}

// ---- 7. write -------------------------------------------------------------
const out = JSON.stringify(m, null, 2) + '\n'
const outSha = sha256(Buffer.from(out, 'utf8'))

console.log('P4-001 D-1 migration executor')
console.log('target : ' + MAPPING_PATH)
console.log('before : sha256=' + beforeSha)
console.log('after  : sha256=' + outSha)
console.log('migratedAt=' + NOW)
console.log('migrationId=' + migrationId)
console.log('projects: 1 -> 2 | missions projectId: 12 -> 12 | missionIds: UNCHANGED (12)')

if (DRY) {
  console.log('DRY_RUN: nothing written')
  process.exit(0)
}

mkdirSync(BACKUP_DIR, { recursive: true })
const backup = join(BACKUP_DIR, 'p4-mappings-pre-migration-' + NOW.replace(/[:.]/g, '-') + '.json')
copyFileSync(MAPPING_PATH, backup)
console.log('backup : ' + backup)

writeFileSync(MAPPING_PATH, out, 'utf8')
console.log('WROTE  : ' + MAPPING_PATH)
