// P4-001 · D-1 projectId migration criteria runner (C-1 .. C-19).
//
// Replaces the jq-based "核验手段" column of P4-001 §5.1, which was NOT executable
// on this machine (Get-Command jq -> not found; an unexecutable criterion is no
// criterion). This runner uses node only (node v24.17.0 present) and runs every
// criterion in ONE invocation.
//
//   usage: node projects/workbench-v11/reports/p4-criteria.mjs [mappingsPath]
//
// READ-ONLY. It never writes to the mapping file, to p0, or to any old ledger.
// Exit code: 0 = all criteria PASS, 1 = at least one FAIL, 2 = harness error.
//
// Criterion semantics (see P4-001 §5.1 for the full table):
//   C-1 .. C-16, C-19 : structural criteria on the mapping document
//   C-6               : old projectId must NOT appear in any CURRENT projectId slot
//   C-7               : old projectId MUST still be present as alias / provenance
//                        (C-6 and C-7 are a BIDIRECTIONAL pair: a one-way "0 hits"
//                        check would wrongly pass a file that merely erased its
//                        history. See P4-001 §5.2.)
//   C-17              : p0 zero-damage  (value-level comparison, NOT a hash of an
//                        unknown serialization — P4-000 §9's per-table hashes were
//                        produced by a method we could not reproduce, so comparing
//                        them would be an unfalsifiable claim. Instead we compare the
//                        ACTUAL ROW VALUES against a value-level baseline captured
//                        read-only before any change.)
//   C-18              : old-ledger zero-damage (sha256 + mtime per file)
//
// Evidence that the criteria have discriminating power: run this against the
// PRE-migration state — the migration-related criteria MUST fail there.

import { createHash } from 'node:crypto'
import { readFileSync, existsSync, statSync, unlinkSync, writeFileSync, mkdtempSync, mkdirSync } from 'node:fs'
import { join, resolve, dirname, relative } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { spawnSync } from 'node:child_process'
import { tmpdir } from 'node:os'

const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..', '..')
const MAPPINGS = process.argv[2]
  ? resolve(process.argv[2])
  : join(REPO, 'projects', 'workbench-v10', 'mappings.json')
const EVIDENCE = join(HERE, 'P4-001-evidence')
const P0_BASELINE = join(EVIDENCE, 'p0-baseline-values.json')
const LEDGER_BASELINE = join(EVIDENCE, 'old-ledger-baseline.json')
const P0_DB = join(REPO, '.agent-team-workbench-p0', 'p0.sqlite3')

const NEW_ID = '55ead5e5-eccb-4f87-bae9-c2acbba63684'
const OLD_ID = '9db3a25d-9880-5287-a46b-972ddece09ff'
const HOST_WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const P0_REGISTRY_WS = 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'

const results = []
let harnessError = null

function record(id, ok, actual, expected) {
  results.push({ id, ok, actual, expected })
}
function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex')
}

// ---------------------------------------------------------------- load mapping
let doc = null
try {
  doc = JSON.parse(readFileSync(MAPPINGS, 'utf8'))
} catch (e) {
  harnessError = `MAPPINGS_PARSE_ERROR: ${e.message}`
}

// ---------------------------------------------------------------- C-1 .. C-16, C-19
if (doc) {
  await runStructuralCriteria(doc)
}

// async because C-19 exercises the real reader modules (which are imported
// dynamically), so it must be awaited before the report is printed.
async function runStructuralCriteria(doc) {
  const projects = Array.isArray(doc.projects) ? doc.projects : []
  const missions = Array.isArray(doc.missions) ? doc.missions : []
  const current = projects.filter((p) => p && p.generationRole === 'current')
  const alias = projects.filter((p) => p && p.generationRole === 'historical-alias')
  // C-1  projects[] length == 2
  record('C-1', projects.length === 2, `projects.length=${projects.length}`, 2)

  // C-2  exactly one 'current' record, and its projectId is the authoritative one
  const currentIds = current.map((p) => p.projectId)
  record(
    'C-2',
    current.length === 1 && currentIds[0] === NEW_ID,
    `currentCount=${current.length} currentProjectId=${JSON.stringify(currentIds)}`,
    `currentCount=1 currentProjectId=${JSON_IDS(NEW_ID)}`
  )

  // C-3  exactly one 'historical-alias' record, and its projectId is the old one
  const aliasIds = alias.map((p) => p.projectId)
  record(
    'C-3',
    alias.length === 1 && aliasIds[0] === OLD_ID,
    `aliasCount=${alias.length} aliasProjectId=${JSON.stringify(aliasIds)}`,
    `aliasCount=1 aliasProjectId=${JSON_IDS(OLD_ID)}`
  )

  // C-4  no mission still points at the old projectId
  const staleMissions = missions.filter((m) => m && m.projectId === OLD_ID)
  const nonNewMissions = missions.filter((m) => !m || m.projectId !== NEW_ID)
  record(
    'C-4',
    nonNewMissions.length === 0,
    `missionsWithProjectId!=NEW=${nonNewMissions.length} of ${missions.length}`,
    0
  )
  if (staleMissions.length) {
    // detail only; C-4 already fails
  }

  // C-5  every mission carries projectIdPrevious == OLD_ID
  const missingPrev = missions.filter((m) => !m || m.projectIdPrevious !== OLD_ID)
  record(
    'C-5',
    missions.length > 0 && missingPrev.length === 0,
    `missionsMissingProjectIdPrevious=${missingPrev.length} of ${missions.length}`,
    0
  )

  // C-6  old id must NOT appear in any CURRENT projectId slot
  //      (current records + every mission's projectId)
  const currentSlots = [
    ...current.map((p) => p.projectId),
    ...missions.map((m) => m && m.projectId)
  ]
  const oldInCurrent = currentSlots.filter((v) => v === OLD_ID)
  record(
    'C-6',
    oldInCurrent.length === 0,
    `oldIdInCurrentSlots=${oldInCurrent.length} of ${currentSlots.length}`,
    0
  )

  // C-7  old id MUST still exist as alias / provenance
  //      alias record + supersededBy/supersedes + migration.from + per-mission previous
  let aliasEvidence = 0
  if (alias.length === 1) aliasEvidence += 1
  if (alias.some((p) => p.supersededBy === NEW_ID)) aliasEvidence += 1
  if (current.some((p) => p.supersedes === OLD_ID)) aliasEvidence += 1
  if (current.some((p) => p.migration && p.migration.from === OLD_ID)) aliasEvidence += 1
  const missionsWithPrev = missions.filter((m) => m && m.projectIdPrevious === OLD_ID).length
  const expectedAliasSpots = 4 + missions.length
  const actualAliasSpots = aliasEvidence + missionsWithPrev
  record(
    'C-7',
    actualAliasSpots >= expectedAliasSpots,
    `aliasSpots=${actualAliasSpots} (structural=${aliasEvidence}/4 + missionPrevious=${missionsWithPrev}/${missions.length})`,
    `>=${expectedAliasSpots}`
  )

  // C-8  migration block carries from / to / reason / migratedAt / scope
  const mig = current.length ? current[0].migration : null
  const migFields = ['from', 'to', 'reason', 'migratedAt', 'scope']
  const missingMig = mig ? migFields.filter((f) => !mig[f]) : migFields
  record(
    'C-8',
    !!mig && missingMig.length === 0 &&
      mig.from === OLD_ID && mig.to === NEW_ID,
    mig
      ? `missing=${JSON.stringify(missingMig)} from=${mig.from} to=${mig.to} reason=${mig.reason} migratedAt=${mig.migratedAt}`
      : 'migration block ABSENT',
    'all of from/to/reason/migratedAt/scope present, from=OLD, to=NEW'
  )

  // C-9  p0 binding inconsistency must be recorded as NOT consistent
  const wb = current.length ? current[0].workspaceBinding : null
  const pbc = wb ? wb.p0BindingConsistency : null
  record(
    'C-9',
    !!pbc && pbc.consistent === false,
    pbc ? `consistent=${pbc.consistent}` : 'p0BindingConsistency ABSENT',
    'consistent=false'
  )

  // C-10 reason codes must include all three
  const codes = pbc && Array.isArray(pbc.reasonCodes) ? pbc.reasonCodes : []
  const needCodes = [
    'P0_BINDING_REGISTRY_PATH_MISMATCH',
    'P0_HOST_NOT_CONNECTED',
    'P0_ATTESTATION_UNVERIFIED'
  ]
  const missingCodes = needCodes.filter((c) => !codes.includes(c))
  record(
    'C-10',
    missingCodes.length === 0,
    `missing=${JSON.stringify(missingCodes)} present=${JSON.stringify(codes)}`,
    JSON.stringify(needCodes)
  )

  // C-11 primaryWorkspaceId == host agent-team workspace id
  // (requires a 'current' record so it cannot pass vacuously pre-migration)
  const pwid = current.length ? current[0].primaryWorkspaceId : null
  record(
    'C-11',
    current.length === 1 && pwid === HOST_WS,
    `primaryWorkspaceId=${pwid} currentCount=${current.length}`,
    HOST_WS
  )

  // C-12 primaryWorkspaceIdUnknownReason must be null (no longer unknown).
  // Requires a 'current' record to exist, otherwise the criterion would pass
  // vacuously on the pre-migration file (where the field is absent entirely).
  const pwur = current.length ? current[0].primaryWorkspaceIdUnknownReason : null
  record(
    'C-12',
    current.length === 1 && pwur === null,
    `primaryWorkspaceIdUnknownReason=${JSON.stringify(pwur)} currentCount=${current.length}`,
    'null (and exactly one current record)'
  )

  // C-13 workspaceIds == [host agent-team workspace id] only
  const wsids = current.length && Array.isArray(current[0].workspaceIds)
    ? current[0].workspaceIds
    : null
  const wsOk =
    current.length === 1 &&
    Array.isArray(wsids) &&
    wsids.length === 1 &&
    wsids[0] === HOST_WS &&
    !wsids.includes(P0_REGISTRY_WS)
  record(
    'C-13',
    wsOk,
    `workspaceIds=${JSON.stringify(wsids)} currentCount=${current.length}`,
    JSON.stringify([HOST_WS])
  )

  // C-14 missionId set unchanged (12 ids, same values as the pre-migration file)
  const MISSION_ID_BASELINE = [
    '3c1ceafe-bca1-5dda-8990-48cfccdce176',
    'da59d7d2-17d9-5a4e-985a-19cc6cd6f557',
    'a6aea467-83e5-57c0-946d-963b7b0fa54b',
    'd696f4a5-936f-5535-ac61-55ef63d010bc',
    '99568bf6-0881-5a06-8bfd-a76f70f54ed2',
    '28fa76e2-e256-55f3-b4f4-09c9904aa8ca',
    'd3ff587e-ea3e-5ee1-af6f-15a619678eb4',
    '8c7fadbc-fe12-560e-a4bc-9f32fa5f368f',
    '2125ec7f-a1b7-5bd7-91ca-f5a7250a13e5',
    'ebdfd022-de7d-58ea-8c9a-14db5549c757',
    '863dd511-bedf-5782-b54f-9d75798694e3',
    'd9c462ee-90f3-5c4f-8770-f25e2c59f771'
  ]
  const nowIds = missions.map((m) => m && m.missionId).sort()
  const baseIds = [...MISSION_ID_BASELINE].sort()
  const idsEqual =
    nowIds.length === baseIds.length &&
    nowIds.every((v, i) => v === baseIds[i])
  record(
    'C-14',
    idsEqual,
    `missionIds=${nowIds.length} setEqualToBaseline=${idsEqual}`,
    `12 ids identical to pre-migration baseline`
  )

  // C-15 file parses as JSON  (we got here, so it parsed)
  record('C-15', true, 'JSON.parse succeeded', 'parse succeeds')

  // C-16 stats.projects == 2 and stats.uniqueProjectIds == 2
  const st = doc.stats || {}
  record(
    'C-16',
    st.projects === 2 && st.uniqueProjectIds === 2,
    `stats.projects=${st.projects} stats.uniqueProjectIds=${st.uniqueProjectIds}`,
    'projects=2 uniqueProjectIds=2'
  )

  // ----------------------------------------------------------------- C-19
  // READER COMPATIBILITY (replaces the withdrawn "schemaVersion == 2" check).
  //
  // Captain ruling K-3 (schemaVersion 1 -> 2) was WITHDRAWN on 2026-11-24.
  // `schemaVersion` is the mapping READER'S CONTRACT VERSION, not a free
  // description field: project-identity.js:38 pins MAPPING_SCHEMA_VERSION = 1
  // and assertMappingShape() (project-identity.js:740) throws
  // MAPPING_SCHEMA_UNSUPPORTED for anything else, which makes the document
  // UNREADABLE (loadMappingDocument returns mapping === null).
  //
  // The structural change is carried by the new fields themselves. What must be
  // proven instead is that the REAL reader still accepts the migrated document
  // and resolves the NEW project identity. This criterion exercises the real
  // entry points on a TEMP copy of the migrated document.
  //   - loadMappingDocument  -> must not report corrupt
  //   - validateMapping      -> must be ok with zero violations
  //   - createMappingResolver-> must return 12 missions, all on the NEW projectId
  const reader = await checkReaderCompatibility(doc)
  record(
    'C-19',
    reader.ok,
    reader.detail,
    'reader accepts the document and resolves the NEW project identity'
  )
}

// ---------------------------------------------------------------- C-19 helper
async function checkReaderCompatibility(doc) {
  const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
  const IDENTITY_MOD = join(REPO, 'plugin', 'dsh-agent-team', 'src', 'project-identity.js')
  const RELATION_MOD = join(REPO, 'plugin', 'dsh-agent-team', 'src', 'relation-store.js')
  const NEW_ID = '55ead5e5-eccb-4f87-bae9-c2acbba63684'

  // Build a TEMP copy so the reader's own file handling can never touch the
  // real mapping document.
  const tmp = mkdtempSync(join(tmpdir(), 'p4-c19-'))
  try {
    mkdirSync(join(tmp, 'projects', 'workbench-v10'), { recursive: true })
    writeFileSync(
      join(tmp, 'projects', 'workbench-v10', 'mappings.json'),
      JSON.stringify(doc, null, 2) + '\n',
      'utf8'
    )
    const pid = await import(pathToFileURL(IDENTITY_MOD).href)
    const rel = await import(pathToFileURL(RELATION_MOD).href)

    const loaded = pid.loadMappingDocument(join(tmp, 'projects', 'workbench-v10', 'mappings.json'))
    if (loaded.corrupt) {
      return { ok: false, detail: `loadMappingDocument corrupt=${JSON.stringify(loaded.corrupt)}` }
    }
    const validation = pid.validateMapping(loaded.mapping)
    if (!validation.ok) {
      return {
        ok: false,
        detail: `validateMapping violations=${JSON.stringify(validation.violations)}`,
      }
    }
    const resolver = rel.createMappingResolver(loaded.mapping)
    const missions = resolver.missions()
    const allNew = missions.length === 12 && missions.every((x) => x.projectId === NEW_ID)
    if (!allNew) {
      return {
        ok: false,
        detail: `resolver missions=${missions.length} notAllOnNewProjectId=${!allNew}`,
      }
    }
    return {
      ok: true,
      detail:
        `schemaVersion=${loaded.mapping.schemaVersion} load=clean validate=ok(0 violations) ` +
        `resolver.missions=${missions.length} allOnNewProjectId=true`,
    }
  } catch (err) {
    return { ok: false, detail: `reader threw: ${err?.code || err?.name}: ${err?.message}` }
  }
}

// ---------------------------------------------------------------- C-17 p0 zero damage
function readP0Values() {
  // Read p0 through its own read-only helper so the access mode is identical to
  // the baseline capture (mode=ro&immutable=1). Read-only by construction.
  //
  // IMPORTANT: the helper writes a JSON FILE and node reads that file.
  // It must NOT print JSON on stdout: on this Windows host the console codepage
  // mangles non-ASCII (the Chinese path/statement) on the pipe, which produced 43
  // spurious C-17 row diffs in the first run. File transfer is encoding-safe.
  const outFile = join(
    EVIDENCE,
    `.p0-now-${process.pid}-${Date.now()}.json`
  )
  const py = `
import sqlite3, os, json, sys
repo, out_path = sys.argv[1], sys.argv[2]
p = os.path.join(repo, '.agent-team-workbench-p0', 'p0.sqlite3')
uri = 'file:' + os.path.abspath(p).replace('\\\\','/') + '?mode=ro&immutable=1'
c = sqlite3.connect(uri, uri=True)
out = {}
for t in ['bindings','identities','confirmations','drafts','references_store','confirmation_events','draft_versions','requests']:
    cur = c.execute('select * from ' + t)
    cols = [d[0] for d in cur.description]
    rows = [list(r) for r in cur.fetchall()]
    out[t] = {'columns': cols, 'rows': rows, 'rowCount': len(rows)}
with open(out_path, 'w', encoding='utf-8') as f:
    json.dump(out, f, sort_keys=True, ensure_ascii=False)
`
  try {
    const r = spawnSync('py', ['-3', '-c', py, REPO, outFile], { encoding: 'utf8' })
    if (r.status !== 0) {
      throw new Error(`p0 read failed (py exit ${r.status}): ${(r.stderr || '').slice(0, 300)}`)
    }
    return JSON.parse(readFileSync(outFile, 'utf8'))
  } finally {
    // remove the transient snapshot; C-17 must leave no trace
    try { unlinkSync(outFile) } catch { /* best effort */ }
  }
}

try {
  if (!existsSync(P0_BASELINE)) {
    record('C-17', false, 'baseline file ABSENT', 'p0 row values identical to baseline')
  } else {
    const base = JSON.parse(readFileSync(P0_BASELINE, 'utf8'))
    const now = readP0Values()
    const diffs = []
    const tables = new Set([...Object.keys(base), ...Object.keys(now)])
    for (const t of tables) {
      const b = base[t]
      const n = now[t]
      if (!b || !n) { diffs.push(`${t}: missing on one side`); continue }
      if (b.rowCount !== n.rowCount) { diffs.push(`${t}: rowCount ${b.rowCount}->${n.rowCount}`); continue }
      if (JSON.stringify(b.columns) !== JSON.stringify(n.columns)) {
        diffs.push(`${t}: columns changed`); continue
      }
      for (let i = 0; i < b.rows.length; i++) {
        if (JSON.stringify(b.rows[i]) !== JSON.stringify(n.rows[i])) {
          diffs.push(`${t}: row ${i} differs`)
        }
      }
    }
    const totalRows = Object.values(now).reduce((a, v) => a + v.rowCount, 0)
    record(
      'C-17',
      diffs.length === 0,
      `tables=${tables.size} totalRows=${totalRows} diffs=${diffs.length}` +
        (diffs.length ? ` ${JSON.stringify(diffs.slice(0, 5))}` : ''),
      'p0 row values identical to pre-migration baseline'
    )
  }
} catch (e) {
  record('C-17', false, `ERROR: ${e.message}`, 'p0 row values identical to baseline')
}

// ---------------------------------------------------------------- C-18 old ledger zero damage
try {
  if (!existsSync(LEDGER_BASELINE)) {
    record('C-18', false, 'baseline file ABSENT', 'all old-ledger files unchanged')
  } else {
    const base = JSON.parse(readFileSync(LEDGER_BASELINE, 'utf8'))
    const changed = []
    const missing = []
    for (const [rel, b] of Object.entries(base.files)) {
      const full = join(REPO, 'projects', rel)
      if (!existsSync(full)) { missing.push(rel); continue }
      const h = sha256File(full)
      if (h !== b.sha256) changed.push(`${rel} sha256 ${b.sha256.slice(0, 12)}->${h.slice(0, 12)}`)
    }
    record(
      'C-18',
      changed.length === 0 && missing.length === 0,
      `baselineFiles=${base.fileCount} changed=${changed.length} missing=${missing.length}` +
        (changed.length ? ` ${JSON.stringify(changed.slice(0, 5))}` : '') +
        (missing.length ? ` ${JSON.stringify(missing.slice(0, 5))}` : ''),
      'changed=0 missing=0'
    )
  }
} catch (e) {
  record('C-18', false, `ERROR: ${e.message}`, 'all old-ledger files unchanged')
}

// ---------------------------------------------------------------- report
function JSON_IDS(id) { return JSON.stringify(id) }

console.log(`P4-001 criteria runner`)
console.log(`mappings : ${relative(REPO, MAPPINGS).replace(/\\/g, '/')}`)
console.log(`sha256   : ${sha256File(MAPPINGS)}`)
console.log(`mtime    : ${statSync(MAPPINGS).mtime.toISOString()}`)
console.log(`node     : ${process.version}`)
console.log('')

if (harnessError) {
  console.log(`HARNESS_ERROR: ${harnessError}`)
  process.exit(2)
}

const order = ['C-1','C-2','C-3','C-4','C-5','C-6','C-7','C-8','C-9','C-10','C-11','C-12','C-13','C-14','C-15','C-16','C-17','C-18','C-19']
const sorted = [...results].sort((a, b) => order.indexOf(a.id) - order.indexOf(b.id))
for (const r of sorted) {
  console.log(`${r.id}: ${r.ok ? 'PASS' : 'FAIL'}  actual=${r.actual}  expected=${r.expected}`)
}
const failed = sorted.filter((r) => !r.ok)
console.log('')
console.log(`TOTAL=${sorted.length} PASS=${sorted.length - failed.length} FAIL=${failed.length}`)
console.log(`FAILED_IDS=${JSON.stringify(failed.map((r) => r.id))}`)
console.log(`VERDICT=${failed.length === 0 ? 'ALL_PASS' : 'HAS_FAILURE'}`)
process.exit(failed.length === 0 ? 0 : 1)
