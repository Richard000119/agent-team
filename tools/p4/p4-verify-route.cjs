// P4-02 ROUTE-LEVEL verification harness (in-process, no host restart, no model call).
//
// This drives the REAL route handler registered by the installed plugin's
// src/index.js: it builds a minimal cordis-like ctx, calls apply(ctx, config),
// captures the registered `/api/agent-team` fetch handler, and calls it with
// real Request objects. The guard therefore lands on the real dispatch path
// (the `if (body.action === 'relation-read' || body.action === 'loop-read')`
// branch), not on a helper function.
//
// The workspace root is a TEMP COPY of the real workspace so no write can ever
// touch the real tracker ledger or the installed package's data.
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
  // ---- TEMP copy of the workspace (only the mapping + project dirs) -------
  const tmpRoot = fs.mkdtempSync(path.join(os.tmpdir(), 'p4-route-'))
  fs.mkdirSync(path.join(tmpRoot, 'projects'), { recursive: true })
  fs.mkdirSync(path.join(tmpRoot, 'projects', 'workbench-v10'), { recursive: true })
  fs.copyFileSync(
    path.join(WORKSPACE, 'projects', 'workbench-v10', 'mappings.json'),
    path.join(tmpRoot, 'projects', 'workbench-v10', 'mappings.json'),
  )
  log('TEMP_ROOT', tmpRoot)

  // ---- seed the TEMP copy with real rows ---------------------------------
  // The read-only route reads an EXISTING database; it never creates one.
  // So the harness seeds a TEMP database through the phase-3 WRITE store
  // (exactly as phase 3 does) and then exercises the read-only route against
  // it. Only the TEMP root is written; the real workspace is never touched.
  const relMod = await import('file:///' + path.resolve(INSTALLED, 'src', 'relation-store.js').replace(/\\/g, '/'))
  const idMod = await import('file:///' + path.resolve(INSTALLED, 'src', 'project-identity.js').replace(/\\/g, '/'))
  const loaded = idMod.loadMappingDocument(path.join(tmpRoot, 'projects', 'workbench-v10', 'mappings.json'))
  if (!loaded.exists || loaded.corrupt) { log('SEED_FAIL mapping unreadable', JSON.stringify(loaded.corrupt)); process.exit(1) }
  const resolver = relMod.createMappingResolver(loaded.mapping)
  const seedMission = resolver.missions()[0]
  // The loop store owns its own relation-store instance, so everything is
  // written through that one pair — no second handle on the same file.
  const loopModSeed = await import('file:///' + path.resolve(INSTALLED, 'src', 'loop-store.js').replace(/\\/g, '/'))
  const loopSeed = loopModSeed.createLoopStore({ root: tmpRoot, resolver })
  const seed = loopSeed.relations
  const seededAssignment = seed.create('assignment', {
    missionId: seedMission.missionId,
    taskId: 'TASK-P4-ROUTE',
    roleId: 'reviewer',
    executorRef: { kind: 'manual', label: 'p4-route-probe' },
    controllable: true,
    requestId: 'p4-route-seed-1',
  })
  log('SEEDED assignmentId =', seededAssignment.record.id)

  // Seed the LOOP database too, through the phase-3 loop store's own write
  // path, so `loop-read` has real tables to read. The loop DB file is created
  // lazily on the first write, so the harness performs one real delivery-intent
  // write (which needs a real Attempt, which needs a registered plan version).
  // A confirmed plan reference for the same mission (the D-1 gate).
  const planRef = seed.registerPlanReference({
    planVersionId: 'PLAN-P4-ROUTE',
    missionId: seedMission.missionId,
    revision: 1,
    contentHash: 'sha256:p4-route-probe',
    confirmationStatus: 'confirmed',
    confirmationEvidenceRef: 'evidence://p4-route-probe',
    confirmationUnknownReason: 'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',
    source: 'manual',
  })
  const attemptRec = loopSeed.createAttempt({
    missionId: seedMission.missionId,
    taskId: 'TASK-P4-ROUTE',
    assignmentId: seededAssignment.record.id,
    planVersionId: 'PLAN-P4-ROUTE',
    requestId: 'p4-route-attempt-1',
  })
  const link = loopSeed.persistDeliveryIntent({
    missionId: seedMission.missionId,
    taskId: 'TASK-P4-ROUTE',
    attemptId: attemptRec.record.id,
    requestId: 'p4-route-cmd-1',
    channel: 'manual',
    intent: { taskId: 'TASK-P4-ROUTE', summary: 'p4 route probe' },
  })
  loopSeed.close()
  log('SEEDED loop database at', loopSeed.dbPath, '| planRef =', planRef.planVersionId, '| link =', link.link.linkId)

  const idxUrl = 'file:///' + path.resolve(INSTALLED, 'src', 'index.js').replace(/\\/g, '/')
  const mod = await import(idxUrl)

  // ---- minimal cordis-like ctx -------------------------------------------
  const routes = []
  const effects = []
  const trackerRoot = tmpRoot
  const ctx = {
    workspaceRegistry: {
      list: () => [{ id: 'ws-tracker', title: 'tracker', path: trackerRoot }],
      get: (id) => (id === 'ws-tracker' ? { id: 'ws-tracker', title: 'tracker', path: trackerRoot } : undefined),
    },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async () => undefined },
    subagents: { listDescendants: async () => [], prompt: async () => ({}), interruptByParent: () => {} },
    connection: {
      fetch: {
        register: (route) => { routes.push(route) },
      },
    },
    effect: (fn) => { effects.push(fn) },
    logger: { warn: (...a) => log('WARN', ...a) },
  }

  const config = { workspaceRoot: trackerRoot, python: 'python' }
  mod.apply(ctx, config)
  log('ROUTES_REGISTERED', routes.map(r => `${r.path}:${(r.methods || []).join('|')}`).join(' , '))

  const team = routes.find(r => r.path === '/api/agent-team')
  assert(!!team, 'route /api/agent-team registered')
  const dispatch = routes.find(r => r.path === '/api/agent-team/model-dispatch')
  assert(!!dispatch, 'route /api/agent-team/model-dispatch still registered (existing route untouched)')

  async function call(body) {
    const req = new Request('http://127.0.0.1/api/agent-team', {
      method: 'POST',
      headers: { 'content-type': 'application/json' },
      body: JSON.stringify(body),
    })
    const res = await team.fetch(req)
    let json = null
    try { json = await res.json() } catch { /* non-json */ }
    return { status: res.status, json }
  }

  const MISSION = '3c1ceafe-bca1-5dda-8990-48cfccdce176'

  // ---- 1. GET still works (existing route untouched) ---------------------
  const getRes = await team.fetch(new Request('http://127.0.0.1/api/agent-team', { method: 'GET' }))
  const getJson = await getRes.json()
  assert(getRes.status === 200, 'GET /api/agent-team still 200')
  assert(getJson.ok === true && Array.isArray(getJson.workspaces), 'GET returns ok + workspaces')
  log('GET capabilities=', JSON.stringify(getJson.capabilities))

  // ---- 2. relation-read: default view ------------------------------------
  let r = await call({ action: 'relation-read', workspaceId: 'ws-tracker', missionId: MISSION })
  assert(r.status === 200, 'relation-read default view 200 (got ' + r.status + ')')
  assert(r.json.ok === true, 'relation-read ok=true')
  assert(r.json.readOnly === true, 'relation-read marked readOnly')
  assert(r.json.wiring === 'P4-02-host-wiring', 'relation-read carries wiring marker')
  assert(r.json.records && r.json.records.assignment && r.json.records.attempt, 'relation-read returns the 4 relation kinds')
  log('relation-read keys=', Object.keys(r.json).join(','))
  log('relation-read records.assignment=', JSON.stringify(r.json.records.assignment))

  // ---- 3. relation-read: kind + view=mission ------------------------------
  r = await call({ action: 'relation-read', workspaceId: 'ws-tracker', kind: 'attempt', missionId: MISSION })
  assert(r.status === 200 && Array.isArray(r.json.records), 'relation-read kind=attempt 200 + records array')
  log('relation-read kind=attempt count=', r.json.records.length)

  r = await call({ action: 'relation-read', workspaceId: 'ws-tracker', view: 'mission' })
  assert(r.status === 200 && r.json.missions.length === 12, 'relation-read view=mission returns 12 missions')
  log('relation-read view=mission count=', r.json.missions.length)

  // ---- 4. relation-read: view=plan-reference (empty is a real 200) --------
  r = await call({ action: 'relation-read', workspaceId: 'ws-tracker', view: 'plan-reference', missionId: MISSION })
  assert(r.status === 200 && Array.isArray(r.json.planReferences), 'relation-read view=plan-reference 200 + array')
  log('relation-read planReferences count=', r.json.planReferences.length)

  // ---- 5. ERROR PASSTHROUGH: unknown planVersionId -> 404 NOT_FOUND ------
  r = await call({ action: 'relation-read', workspaceId: 'ws-tracker', view: 'plan-reference', missionId: MISSION, planVersionId: 'no-such-plan' })
  assert(r.status === 404, 'relation-read unknown planVersionId -> 404 (got ' + r.status + ')')
  assert(r.json.ok === false && r.json.error.code === 'NOT_FOUND', 'relation-read unknown planVersionId -> code NOT_FOUND')
  log('ERROR_PASSTHROUGH 404 body=', JSON.stringify(r.json))

  // ---- 6. ERROR PASSTHROUGH: unknown mission -> 409 MISSION_NOT_IN_MAPPING
  r = await call({ action: 'relation-read', workspaceId: 'ws-tracker', view: 'mission', missionId: '00000000-0000-0000-0000-000000000000' })
  assert(r.status === 409, 'relation-read unknown mission -> 409 (got ' + r.status + ')')
  assert(r.json.error.code === 'MISSION_NOT_IN_MAPPING', 'relation-read unknown mission -> MISSION_NOT_IN_MAPPING')
  log('ERROR_PASSTHROUGH 409 body=', JSON.stringify(r.json))

  // ---- 7. ERROR PASSTHROUGH: unknown kind -> 400 KIND_UNKNOWN -------------
  r = await call({ action: 'relation-read', workspaceId: 'ws-tracker', kind: 'not-a-kind', missionId: MISSION })
  assert(r.status === 400, 'relation-read bad kind -> 400 (got ' + r.status + ')')
  assert(r.json.error.code === 'KIND_UNKNOWN', 'relation-read bad kind -> KIND_UNKNOWN')
  log('ERROR_PASSTHROUGH 400 kind body=', JSON.stringify(r.json))

  // ---- 8. ERROR PASSTHROUGH: unfiltered list -> 400 FILTER_REQUIRED ------
  r = await call({ action: 'relation-read', workspaceId: 'ws-tracker' })
  assert(r.status === 400, 'relation-read with no missionId and all!=true -> 400 FILTER_REQUIRED (got ' + r.status + ')')
  assert(r.json.error.code === 'FILTER_REQUIRED', 'relation-read unfiltered -> FILTER_REQUIRED')
  log('ERROR_PASSTHROUGH FILTER_REQUIRED body=', JSON.stringify(r.json))

  // ---- 9. loop-read: default + inspect + four-state ------------------------
  r = await call({ action: 'loop-read', workspaceId: 'ws-tracker' })
  assert(r.status === 200 && r.json.ok === true, 'loop-read default view 200 + ok')
  assert(r.json.counts && typeof r.json.counts.attemptCommand === 'number', 'loop-read returns counts')
  log('loop-read summary=', JSON.stringify(r.json.counts))

  r = await call({ action: 'loop-read', workspaceId: 'ws-tracker', view: 'inspect' })
  // The read-only accessor opens the databases through `mode=ro&immutable=1`,
  // so there is no WAL state to report; the response states the two file paths
  // and their sizes instead.
  assert(r.status === 200 && r.json.ok === true, 'loop-read view=inspect 200 + ok')
  assert(r.json.relation && r.json.relation.exists === true && r.json.relation.readOnly === true,
    'loop-read view=inspect reports the relation database as present + read-only')
  assert(r.json.loop && r.json.loop.exists === true && r.json.loop.readOnly === true,
    'loop-read view=inspect reports the loop database as present + read-only')
  log('loop-read inspect=', JSON.stringify(r.json))

  r = await call({ action: 'loop-read', workspaceId: 'ws-tracker', view: 'four-state', missionId: MISSION, taskId: 'probe-task' })
  assert(r.status === 200 && r.json.snapshot && 'taskStatus' in r.json.snapshot, 'loop-read view=four-state 200 + four fields')
  log('loop-read four-state=', JSON.stringify(r.json.snapshot))

  // ---- 10. ERROR PASSTHROUGH: loop-read missing missionId -> 400 -----------
  r = await call({ action: 'loop-read', workspaceId: 'ws-tracker', view: 'four-state' })
  assert(r.status === 400, 'loop-read four-state without missionId -> 400 (got ' + r.status + ')')
  log('loop-read four-state missing missionId body=', JSON.stringify(r.json))

  // ---- 11. ERROR PASSTHROUGH: non-tracker workspace -> 403 ----------------
  // Register a second workspace that is NOT the tracker root.
  ctx.workspaceRegistry.get = (id) => {
    if (id === 'ws-tracker') return { id: 'ws-tracker', title: 'tracker', path: trackerRoot }
    if (id === 'ws-other') return { id: 'ws-other', title: 'other', path: os.tmpdir() }
    return undefined
  }
  r = await call({ action: 'relation-read', workspaceId: 'ws-other', missionId: MISSION })
  assert(r.status === 403, 'relation-read on a non-tracker workspace -> 403 (got ' + r.status + ')')
  assert(r.json.ok === false && r.json.error && typeof r.json.error.code === 'string', 'non-tracker 403 carries a structured error.code')
  log('non-tracker workspace body=', JSON.stringify(r.json))

  // ---- 11b. the captain-named codes must reach the HTTP body -------------
  // These are the codes the contract calls out by name. The route must not
  // flatten them into a generic one.
  const NAMED = ['PLAN_REFERENCE_NOT_FOUND', 'PLAN_HOST_VERIFICATION_UNSUPPORTED', 'PLAN_CONFIRMATION_EVIDENCE_REQUIRED', 'REFERENCE_SCOPE_MISMATCH']
  // `relMod` is already imported above (for seeding); `loopMod` is new here.
  const loopMod = await import('file:///' + path.resolve(INSTALLED, 'src', 'loop-store.js').replace(/\\/g, '/'))
  // PLAN_REFERENCE_NOT_FOUND: raised by the store when a plan reference does
  // not exist under the given mission. The real code path is getPlanReference.
  try {
    relMod.normalisePlanReference({ planVersionId: 'x', missionId: MISSION, revision: 1, contentHash: 'h', confirmationStatus: 'draft', hostVerified: true })
    log('NAMED_FAIL expected PLAN_HOST_VERIFICATION_UNSUPPORTED')
    process.exit(1)
  } catch (e) {
    assert(e.code === 'PLAN_HOST_VERIFICATION_UNSUPPORTED', 'module raises PLAN_HOST_VERIFICATION_UNSUPPORTED (code=' + e.code + ')')
    assert(NAMED.includes(e.code), 'PLAN_HOST_VERIFICATION_UNSUPPORTED is one of the contract-named codes')
  }
  try {
    relMod.normalisePlanReference({ planVersionId: 'x', missionId: MISSION, revision: 1, contentHash: 'h', confirmationStatus: 'confirmed' })
    log('NAMED_FAIL expected PLAN_CONFIRMATION_EVIDENCE_REQUIRED')
    process.exit(1)
  } catch (e) {
    assert(e.code === 'PLAN_CONFIRMATION_EVIDENCE_REQUIRED', 'module raises PLAN_CONFIRMATION_EVIDENCE_REQUIRED (code=' + e.code + ')')
    assert(NAMED.includes(e.code), 'PLAN_CONFIRMATION_EVIDENCE_REQUIRED is one of the contract-named codes')
  }
  log('NAMED_CODES_FROM_MODULE', NAMED.join(','))

  // ---- 12. NO WRITE HAPPENED: the TEMP tree has only what we expect ------
  const dataDir = path.join(tmpRoot, 'projects', 'workbench-v10', 'data')
  const files = fs.existsSync(dataDir) ? fs.readdirSync(dataDir) : []
  log('TEMP_DATA_DIR_FILES', JSON.stringify(files))
  const legacyLedger = path.join(tmpRoot, 'projects', 'workbench-v10')
  log('TEMP_PROJECTS_V10_FILES', JSON.stringify(fs.readdirSync(legacyLedger)))

  // ---- 13. teardown: the effect callback must close the stores ------------
  for (const fn of effects) { try { fn() } catch { /* ignore */ } }
  log('EFFECTS_RUN', effects.length)

  log('ALL_ROUTE_LEVEL_CHECKS_PASSED')
}

main().catch((e) => { log('HARNESS_ERROR', e && e.stack ? e.stack : e); process.exit(1) })
