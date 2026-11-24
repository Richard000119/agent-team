// Captain extra check on the T2-06 fix: does it still FAIL when it should?
//
// The concern: a criterion that hard-codes the current mapping's values could
// be satisfied by the WRONG thing. Specifically, if `mappings.json` were
// reverted to the pre-migration state, would T2-06 now FAIL (correct) — and
// would it still fail for a mapping that *claims* a workspace but resolves it
// to the wrong projectId (also correct)?
//
// Method: mutate a TEMP COPY of mappings.json (never the real file) and feed
// each variant to the same code path the test uses.
//
// Variant A: pre-migration state (workspaceIds = [], workspaceId = null)
//            => must FAIL (the criterion is no longer satisfied)
// Variant B: workspaceIds correct, but projectId WRONG (9db3a25d)
//            => must FAIL (workspace would resolve to the wrong identity)
// Variant C: workspaceIdUnknownReason left as WORKSPACE_ID_NOT_HOST_PROVIDED
//            => must FAIL (stale "not provided" reason must not survive)
//
// READ-ONLY with respect to the real repository.
import { readFileSync, writeFileSync, mkdtempSync, rmSync, existsSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { pathToFileURL } from 'node:url'

const REPO = 'D:/技术研发部/agent-team'
const PLUGIN = join(REPO, 'plugin', 'dsh-agent-team')
const REAL = join(REPO, 'projects', 'workbench-v10', 'mappings.json')

const tmp = mkdtempSync(join(tmpdir(), 'p4-t206-mut-'))
try {
  const base = JSON.parse(readFileSync(REAL, 'utf8'))

  // Load the adapters against a chosen mapping, exactly like the test does.
  const adaptersMod = await import(pathToFileURL(join(PLUGIN, 'src', 'legacy-adapters.js')).href)
  const createLegacyAdapters = adaptersMod.createLegacyAdapters

  function evaluate(mapping, label) {
    try {
      const a = createLegacyAdapters({ root: REPO, mapping })
      const known = a.knownWorkspaces()
      const ws = mapping.projects.flatMap((p) => p.workspaceIds ?? [])
      const q = a.projectIdForWorkspace('24730db3-5382-4239-b570-8ab946ad1bd5')
      const uq = a.projectIdForWorkspace('ws-not-in-mapping')
      const cur = mapping.projects.find((p) => p.generationRole === 'current')
      const env = mapping.workspaceEnvironment ?? {}
      return {
        label,
        wsLen: ws.length,
        knownLen: known.length,
        resolved: q.projectId,
        resolvedStatus: q.status,
        unknownStatus: uq.status,
        unknownProjectId: uq.projectId,
        currentProjectId: cur?.projectId,
        envWsId: env.workspaceId,
        envReason: env.workspaceIdUnknownReason,
      }
    } catch (e) {
      return { label, error: `${e.name}: ${e.message}` }
    }
  }

  // --- the assertions the fixed test now makes -----------------------------
  function judge(r) {
    if (r.error) return 'ERROR'
    const problems = []
    if (r.envWsId !== '24730db3-5382-4239-b570-8ab946ad1bd5') problems.push('A1.envWsId')
    if (r.envReason !== null) problems.push('A1.envReason')
    if (r.currentProjectId !== '55ead5e5-eccb-4f87-bae9-c2acbba63684') problems.push('A2.currentProjectId')
    if (r.wsLen !== 1) problems.push('A3.wsLen')
    if (r.knownLen !== 1) problems.push('A3.knownLen')
    if (r.resolved !== '55ead5e5-eccb-4f87-bae9-c2acbba63684') problems.push('A3.resolved')
    if (r.unknownStatus !== 'unknown') problems.push('A4.unknownStatus')
    if (r.unknownProjectId !== null) problems.push('A4.unknownProjectId')
    return problems.length === 0 ? 'PASS' : `FAIL(${problems.join(',')})`
  }

  const out = []

  // ---- variant 0: the real (post-migration) mapping ----------------------
  out.push({ ...evaluate(base, 'REAL post-migration'), expect: 'PASS' })

  // ---- variant A: pre-migration state -------------------------------------
  const a = JSON.parse(JSON.stringify(base))
  a.projects.forEach((p) => { p.workspaceIds = []; p.primaryWorkspaceId = null })
  a.workspaceEnvironment.workspaceId = null
  a.workspaceEnvironment.workspaceIdUnknownReason = 'WORKSPACE_ID_NOT_HOST_PROVIDED'
  out.push({ ...evaluate(a, 'A pre-migration state'), expect: 'FAIL' })

  // ---- variant B: workspace present, projectId WRONG ----------------------
  const b = JSON.parse(JSON.stringify(base))
  b.projects.forEach((p) => { if (p.generationRole === 'current') p.projectId = '9db3a25d-9880-5287-a46b-972ddece09ff' })
  out.push({ ...evaluate(b, 'B wrong projectId'), expect: 'FAIL' })

  // ---- variant C: stale "not provided" reason left behind -----------------
  const c = JSON.parse(JSON.stringify(base))
  c.workspaceEnvironment.workspaceIdUnknownReason = 'WORKSPACE_ID_NOT_HOST_PROVIDED'
  out.push({ ...evaluate(c, 'C stale unknown-reason'), expect: 'FAIL' })

  // ---- variant D: unknown workspace leaks a guessed projectId -------------
  const d = JSON.parse(JSON.stringify(base))
  d.projects.forEach((p) => { if (p.generationRole === 'current') p.workspaceIds = ['24730db3-5382-4239-b570-8ab946ad1bd5', 'ws-not-in-mapping'] })
  out.push({ ...evaluate(d, 'D unknown ws accidentally in mapping'), expect: 'FAIL' })

  console.log('T2-06 mutation matrix — does the FIXED criterion still discriminate?\n')
  let wrong = 0
  for (const r of out) {
    const v = judge(r)
    // judge() returns 'PASS', or 'FAIL(<reasons>)', or 'ERROR'.
    // Compare the OUTCOME, not the whole string: a FAIL with reasons is still
    // a FAIL. (Comparing the full string would mark every justified FAIL as
    // "unexpected" — a checker bug, not a criterion defect.)
    const outcome = v === 'PASS' ? 'PASS' : v.startsWith('FAIL') ? 'FAIL' : 'ERROR'
    const ok = outcome === r.expect
    if (!ok) wrong++
    console.log(`  ${ok ? 'OK  ' : 'BAD '} ${r.label.padEnd(38)} outcome=${outcome.padEnd(6)} expected=${r.expect}${outcome === 'PASS' ? '' : '  ' + v}`)
    if (r.error) console.log(`        error: ${r.error}`)
    else {
      console.log(`        envWsId=${r.envWsId} envReason=${JSON.stringify(r.envReason)}`)
      console.log(`        currentProjectId=${r.currentProjectId} wsLen=${r.wsLen} knownLen=${r.knownLen}`)
      console.log(`        resolved=${r.resolved} (${r.resolvedStatus})  unknown-> status=${r.unknownStatus} projectId=${r.unknownProjectId}`)
    }
    console.log('')
  }
  console.log(`variants=${out.length}  unexpected=${wrong}`)
  console.log(`VERDICT=${wrong === 0 ? 'CRITERION_DISCRIMINATES' : 'CRITERION_BLIND'}`)
  process.exit(wrong === 0 ? 0 : 1)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}
