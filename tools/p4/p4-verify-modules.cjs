// P4-02 module-level verification harness.
// Imports the INSTALLED package's src/index.js in-process (no host restart, no
// model call) and exercises the real entry points of the three new modules
// against a TEMP copy of the workspace. Never writes into the installed dir.
const path = require('path')
const fs = require('fs')
const os = require('os')

const INSTALLED = process.env.P4_INSTALLED
const SOURCE = process.env.P4_SOURCE
const WORKSPACE = process.env.P4_WORKSPACE

function log(...a) { console.log(...a) }

async function main() {
  // ---- Step 1: import the installed plugin's index.js in-process -----------
  const idxUrl = 'file:///' + path.resolve(INSTALLED, 'src', 'index.js').replace(/\\/g, '/')
  let mod
  try {
    mod = await import(idxUrl)
  } catch (e) {
    log('LOAD_FAIL', e.code || e.name, e.message)
    process.exit(1)
  }
  log('LOADED', Object.keys(mod).join(','))
  log('LOADED name=', mod.name, 'inject=', JSON.stringify(mod.inject))

  // ---- Step 2: import the three new modules directly -----------------------
  const rel = await import('file:///' + path.resolve(INSTALLED, 'src', 'relation-store.js').replace(/\\/g, '/'))
  const loop = await import('file:///' + path.resolve(INSTALLED, 'src', 'loop-store.js').replace(/\\/g, '/'))
  const ident = await import('file:///' + path.resolve(INSTALLED, 'src', 'project-identity.js').replace(/\\/g, '/'))
  log('MODULES relation-store exports:', Object.keys(rel).length)
  log('MODULES loop-store exports:', Object.keys(loop).length)
  log('MODULES project-identity exports:', Object.keys(ident).length)

  // ---- Step 3: real entry point — project-identity loadMappingDocument ------
  const mappingRel = path.join(WORKSPACE, 'projects', 'workbench-v10', 'mappings.json')
  const loaded = ident.loadMappingDocument(mappingRel)
  log('IDENTITY loadMappingDocument exists=', loaded.exists, 'corrupt=', JSON.stringify(loaded.corrupt), 'sha256=', loaded.sha256)
  if (!loaded.exists || loaded.corrupt) { log('IDENTITY_FAIL'); process.exit(1) }
  log('IDENTITY missions=', loaded.mapping.missions.length, 'projects=', loaded.mapping.projects.length)
  const mission = loaded.mapping.missions[0]
  log('IDENTITY mission[0] missionId=', mission.missionId, 'legacySlug=', mission.legacySlug)

  // ---- Step 4: real entry point — createMappingResolver --------------------
  const resolver = rel.createMappingResolver(loaded.mapping)
  log('RESOLVER missions=', resolver.missions().length, 'hasMission=', resolver.hasMission(mission.missionId))
  try {
    resolver.requireMission('00000000-0000-0000-0000-000000000000')
    log('RESOLVER_FAIL expected MISSION_NOT_IN_MAPPING')
    process.exit(1)
  } catch (e) {
    log('RESOLVER requireMission(unknown) -> code=', e.code, 'status=', e.status)
  }

  // ---- Step 5: real entry point — createRelationStore on a TEMP copy -------
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'p4-rel-'))
  fs.mkdirSync(path.join(tmpRoot, 'projects', 'workbench-v10'), { recursive: true })
  fs.copyFileSync(mappingRel, path.join(tmpRoot, 'projects', 'workbench-v10', 'mappings.json'))
  const relStore = rel.createRelationStore({ root: tmpRoot, resolver })
  log('RELATION store dbPath=', relStore.dbPath)
  log('RELATION journalMode=', JSON.stringify(relStore.journalMode()))
  log('RELATION inspect=', JSON.stringify(relStore.inspect()))
  log('RELATION counts=', JSON.stringify(relStore.counts()))
  // Real read entry point: list() refuses an unfiltered list with FILTER_REQUIRED
  try {
    relStore.list('assignment', {})
    log('RELATION_FAIL expected FILTER_REQUIRED')
    process.exit(1)
  } catch (e) {
    log('RELATION list(no filter) -> code=', e.code, 'status=', e.status)
  }
  // Real read entry point: list() with a mission scope
  const list = relStore.list('assignment', { missionId: mission.missionId })
  log('RELATION list(missionId) count=', list.length)
  // Real read entry point: getPlanReference on an unknown id -> NOT_FOUND
  try {
    relStore.getPlanReference('no-such-plan', mission.missionId)
    log('RELATION_FAIL expected NOT_FOUND')
    process.exit(1)
  } catch (e) {
    log('RELATION getPlanReference(unknown) -> code=', e.code, 'status=', e.status)
  }
  // Real read entry point: listPlanReferences
  log('RELATION listPlanReferences count=', relStore.listPlanReferences({ missionId: mission.missionId }).length)

  // ---- Step 6: real entry point — createLoopStore on the SAME TEMP copy ---
  const loopStore = loop.createLoopStore({ root: tmpRoot, resolver })
  log('LOOP store dbPath=', loopStore.dbPath, 'relationDbPath=', loopStore.relationDbPath)
  log('LOOP counts=', JSON.stringify(loopStore.counts()))
  log('LOOP inspect=', JSON.stringify(loopStore.inspect()))
  // Real read entry point: fourStateSnapshot
  const snap = loopStore.fourStateSnapshot({ missionId: mission.missionId, taskId: 'probe-task' })
  log('LOOP fourStateSnapshot=', JSON.stringify(snap))
  // Real read entry point: commandProjection for an unknown requestId
  const proj = loopStore.commandProjection('probe-request')
  log('LOOP commandProjection(unknown)=', JSON.stringify(proj))
  log('LOOP commandLinks(unknown)=', JSON.stringify(loopStore.commandLinks('probe-attempt')))

  // ---- Step 7: prove the plan-reference error codes pass through ---------
  // normalisePlanReference is the real guard used by registerPlanReference.
  // Exercising it directly proves the error codes the route must surface.
  const cases = [
    { label: 'hostVerified', input: { planVersionId: 'pv-1', missionId: mission.missionId, revision: 1, contentHash: 'h', confirmationStatus: 'draft', hostVerified: true } },
    { label: 'confirmed-without-evidence', input: { planVersionId: 'pv-2', missionId: mission.missionId, revision: 1, contentHash: 'h', confirmationStatus: 'confirmed' } },
    { label: 'missing-contentHash', input: { planVersionId: 'pv-3', missionId: mission.missionId, revision: 1, confirmationStatus: 'draft' } },
    { label: 'bad-revision', input: { planVersionId: 'pv-4', missionId: mission.missionId, revision: 0, contentHash: 'h', confirmationStatus: 'draft' } },
  ]
  for (const c of cases) {
    try {
      rel.normalisePlanReference(c.input)
      log('PLAN_GUARD_FAIL expected throw for', c.label)
      process.exit(1)
    } catch (e) {
      log('PLAN_GUARD', c.label, '-> code=', e.code, 'status=', e.status)
    }
  }

  loopStore.close()
  relStore.close()
  log('ALL_MODULE_LEVEL_CHECKS_PASSED')
}

main().catch((e) => { log('HARNESS_ERROR', e && e.stack ? e.stack : e); process.exit(1) })
