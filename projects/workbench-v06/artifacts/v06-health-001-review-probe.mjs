#!/usr/bin/env node
// V06-HEALTH-001 independent review probe — read-only.
// Loads the baseline (37e57be) management.js and the working-tree one, compares
// every health dimension field-by-field, exercises the delivery matrix, the
// evidence aggregation, the IO boundary, the index.js call shape and the real
// workbench-v06 ledger smoke. Writes only inside the OS temp dir (fixtures);
// the caller redirects stdout/stderr to the review raw-output artifact.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { mkdir, mkdtemp, readFile, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const WORKSPACE = resolve(HERE, '..', '..', '..')
const PLUGIN = join(WORKSPACE, 'plugin', 'dsh-agent-team')
const SRC = join(PLUGIN, 'src')
const TEST = join(PLUGIN, 'test')
const V06 = join(WORKSPACE, 'projects', 'workbench-v06')
const BASELINE = '37e57be'

let pass = 0
const failures = []
let section = ''
function head(name) { section = name; console.log(`\n==================== ${name} ====================`) }
function check(name, fn) {
  try { fn(); pass++; console.log(`PASS  ${name}`) } catch (error) { failures.push(`${section} :: ${name} :: ${error.message}`); console.log(`FAIL  ${name} :: ${error.message}`) }
}
async function checkAsync(name, fn) {
  try { await fn(); pass++; console.log(`PASS  ${name}`) } catch (error) { failures.push(`${section} :: ${name} :: ${error.message}`); console.log(`FAIL  ${name} :: ${error.message}`) }
}
function eq(actual, expected, label) { assert.deepEqual(actual, expected, label) }
function ok(value, label) { assert.ok(value, label) }

const deliveryOf = health => health.dimensions.find(dimension => dimension.key === 'delivery')
const DIMENSION_KEYS = 'task,execution,collaboration,data,delivery'
const DIMENSION_FIELDS = 'key,label,status,reason,source'

function countsLine(summary) {
  return `声明产物 ${summary.total} 个：ok ${summary.ok}、missing ${summary.missing}、invalid-path ${summary.invalidPath}、unreadable ${summary.unreadable}、too-large ${summary.tooLarge}`
}
function assertCountsInReason(delivery, summary) {
  ok(delivery.reason.includes(countsLine(summary)), `reason lacks aggregated counts\n  reason=${delivery.reason}\n  expect=${countsLine(summary)}`)
}

function emptySummary() {
  return { total: 0, ok: 0, missing: 0, invalidPath: 0, unreadable: 0, tooLarge: 0, tasks: { total: 0, declared: 0, covered: 0, complete: 0, noDeclared: 0, invalidDeclaration: 0 }, coverage: null, artifactCoverage: null }
}
function unavailableEvidence(slug) {
  return { ok: false, observedAt: null, tasks: [], projects: [{ slug, evidence: null, error: 'synthetic read failure' }], unavailable: [{ slug, error: 'synthetic read failure' }], summary: emptySummary() }
}
// Same shape as readEvidenceIndex output. Only the unreadable branch uses this
// (clearly labelled synthetic: Windows cannot make a file unreadable without admin).
function syntheticIndex(counts, { declared = 1, taskTotal = 1, okFlag = true } = {}) {
  const total = counts.ok + counts.missing + counts.invalidPath + counts.unreadable + counts.tooLarge
  return {
    ok: okFlag, slug: 'demo', observedAt: '2026-11-20T00:00:00.000Z', tasks: [],
    summary: {
      total, ok: counts.ok, missing: counts.missing, invalidPath: counts.invalidPath, unreadable: counts.unreadable, tooLarge: counts.tooLarge,
      tasks: { total: taskTotal, declared, covered: counts.ok ? declared : 0, complete: 0, noDeclared: taskTotal - declared, invalidDeclaration: 0 },
      coverage: declared ? 1 : null,
      artifactCoverage: total ? Math.round((counts.ok / total) * 10000) / 10000 : null,
    },
  }
}

async function snapshotTree(paths) {
  const out = {}
  for (const path of paths) {
    try { const info = await stat(path); out[path] = `${info.size}:${info.mtimeMs}` } catch (error) { out[path] = `ERR:${error.code}` }
  }
  return out
}
function git(args) {
  return execFileSync('git', args, { cwd: WORKSPACE, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim()
}

console.log('V06-HEALTH-001 independent review probe')
console.log(`now=${new Date().toISOString()} node=${process.version}`)
console.log(`workspace=${WORKSPACE}`)
console.log(`baseline=${BASELINE} HEAD=${git(['rev-parse', '--short', 'HEAD'])}`)
console.log(`probe=${fileURLToPath(import.meta.url)}`)

const TMP = await mkdtemp(join(tmpdir(), 'v06-health-review-'))
const protectedFiles = [
  join(SRC, 'management.js'), join(SRC, 'overview.js'), join(SRC, 'index.js'), join(SRC, 'client.js'),
  join(SRC, 'evidence-index.js'), join(PLUGIN, 'lib', 'client.js'), join(PLUGIN, 'package.json'),
  join(PLUGIN, 'scripts', 'build.mjs'), join(TEST, 'health-evidence.test.js'),
  join(V06, 'tasks.json'), join(V06, 'artifacts', 'V06-HEALTH-001-tests-utf8.txt'),
]
const before = await snapshotTree(protectedFiles)
const gitStatusBefore = git(['status', '--porcelain', '--', 'plugin/dsh-agent-team'])

try {
  // ------------------------------------------------------------------ scope
  head('S1 SCOPE / FILE SET / NO BUILD')
  const diffNames = git(['diff', '--name-status', BASELINE, '--', 'plugin/dsh-agent-team'])
  console.log(diffNames)
  check('tracked diff is exactly M src/management.js + M src/overview.js', () => {
    eq(diffNames.split(/\r?\n/).filter(Boolean).sort(), ['M\tplugin/dsh-agent-team/src/management.js', 'M\tplugin/dsh-agent-team/src/overview.js'])
  })
  const statusPlugin = git(['status', '--porcelain', '--', 'plugin/dsh-agent-team'])
  check('working tree adds only test/health-evidence.test.js', () => {
    eq(statusPlugin.split(/\r?\n/).filter(Boolean).map(line => line.trim()).sort(), ['M plugin/dsh-agent-team/src/management.js', 'M plugin/dsh-agent-team/src/overview.js', '?? plugin/dsh-agent-team/test/health-evidence.test.js'].sort())
  })
  for (const path of ['src/index.js', 'src/client.js', 'src/evidence-index.js', 'lib', 'package.json', 'scripts/build.mjs', 'cordis.patch.yml']) {
    check(`zero diff: ${path}`, () => eq(git(['diff', '--name-only', BASELINE, '--', `plugin/dsh-agent-team/${path}`]), ''))
  }
  const mtimes = {}
  for (const path of [join(SRC, 'management.js'), join(SRC, 'overview.js'), join(SRC, 'index.js'), join(SRC, 'client.js'), join(SRC, 'evidence-index.js'), join(PLUGIN, 'lib', 'client.js'), join(PLUGIN, 'package.json'), join(PLUGIN, 'scripts', 'build.mjs'), join(TEST, 'health-evidence.test.js')]) {
    mtimes[path] = (await stat(path)).mtime.toISOString()
  }
  console.log(JSON.stringify(mtimes, null, 2))
  check('lib/client.js mtime predates the task start (18:41) => build was not run by this lane', () => {
    const lib = new Date(mtimes[join(PLUGIN, 'lib', 'client.js')]).getTime()
    ok(lib < new Date('2026-11-20T18:41:00+08:00').getTime(), `lib/client.js mtime ${new Date(lib).toISOString()}`)
  })
  check('src file mtimes predate the review start (18:48)', () => {
    for (const path of ['management.js', 'overview.js']) {
      const ms = new Date(mtimes[join(SRC, path)]).getTime()
      ok(ms < new Date('2026-11-20T18:48:00+08:00').getTime(), `${path} mtime ${new Date(ms).toISOString()}`)
    }
  })
  const testSource = await readFile(join(TEST, 'health-evidence.test.js'), 'utf8')
  check('new test file has exactly 11 test() cases and no skip/todo', () => {
    eq((testSource.match(/(^|\n)test\(/g) ?? []).length, 11)
    eq((testSource.match(/\.(skip|todo)\(/g) ?? []).length, 0)
  })
  const oldTestDiff = git(['diff', '--name-status', BASELINE, '--', 'plugin/dsh-agent-team/test'])
  check('no existing test file changed (diff empty; new file is untracked)', () => eq(oldTestDiff, ''))

  // --------------------------------------------------------- compatibility
  head('S2 BASELINE COMPATIBILITY (old implementation vs new, field by field)')
  const oldSource = execFileSync('git', ['show', `${BASELINE}:plugin/dsh-agent-team/src/management.js`], { cwd: WORKSPACE, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const oldFile = join(TMP, 'management-37e57be.mjs')
  await writeFile(oldFile, oldSource)
  const oldManagement = await import(pathToFileURL(oldFile).href)
  const { projectHealth } = await import(pathToFileURL(join(SRC, 'management.js')).href)
  eq(typeof oldManagement.projectHealth, 'function', 'old projectHealth exported')
  ok(!('evidence' in oldManagement), 'baseline module has no evidence export (sanity)')

  const review = (approved, extra = {}) => ({ approved, reviewer: 'qa', at: '2026-11-19T00:00:00Z', ...extra })
  const projects = [
    {},
    { summary: { sessions: 2 } },
    { error: 'observe failed' },
    { partial: true },
    { coverage: 'partial' },
    { summary: { sessions: 1 }, sessions: [{ loaded: true, recent: [] }] },
    { sessions: [{ loaded: false, recent: [{ type: 'tool/result', error: 'x' }] }, { loaded: true, recent: [{ type: 'tool/result' }, { type: 'tool/result', error: 'y' }, { type: 'tool/result', error: 'z' }] }] },
    { errors: [{ id: 's1', error: 'x' }], sessions: [{ loaded: true, recent: [{ type: 'tool/result', error: 'e' }] }] },
  ]
  const ledgers = [
    undefined, null, {}, { projects: [] },
    { projects: [{ tasks: [] }] },
    { projects: [{ tasks: [{ status: 'blocked' }, { status: 'review' }, { status: 'completed' }] }] },
    { projects: [{ tasks: [{ status: 'completed', review: review(true) }] }] },
    { projects: [{ tasks: [{ status: 'blocked', review: review(false) }] }] },
    { projects: [{ tasks: [{ status: 'completed', review: { approved: true, reviewer: '   ', at: 'x' } }] }] },
    { projects: [{ tasks: [{ status: 'completed', review: { approved: true, reviewer: 'qa' } }] }] },
    { projects: [{ tasks: [{ status: 'completed', review: { approved: null, reviewer: 'qa', at: 'x' } }] }] },
    { error: 'ledger failed' },
    { errors: [{ slug: 'x', error: 'boom' }], projects: [{ tasks: [{ status: 'review' }] }] },
    { ok: false, projects: [{ tasks: [{ status: 'completed', review: review(true) }] }] },
  ]
  let comparisons = 0
  const mismatches = []
  for (const project of projects) {
    for (const ledger of ledgers) {
      const oldHealth = oldManagement.projectHealth(project, ledger)
      for (const [mode, third] of [['2-arg', Symbol.for('absent')], ['undefined', undefined], ['null', null]]) {
        const newHealth = third === Symbol.for('absent') ? projectHealth(project, ledger) : projectHealth(project, ledger, third)
        comparisons++
        if (JSON.stringify(newHealth) !== JSON.stringify(oldHealth)) mismatches.push({ project, ledger, mode, old: oldHealth, new: newHealth })
        eq(newHealth.dimensions.map(dimension => dimension.key).join(','), DIMENSION_KEYS, 'dimension key order')
        for (const dimension of newHealth.dimensions) eq(Object.keys(dimension).join(','), DIMENSION_FIELDS, 'dimension field order')
      }
    }
  }
  check(`baseline field-for-field equality across ${comparisons} calls (2-arg / undefined / null)`, () => eq(mismatches, []))
  check('2-arg and null third argument are byte-identical to each other', () => {
    const ledger = ledgers[6]
    eq(JSON.stringify(projectHealth({}, ledger)), JSON.stringify(projectHealth({}, ledger, null)))
  })
  console.log(`compatibility comparisons=${comparisons} mismatches=${mismatches.length}`)
  {
    // The same comparison on the real workbench-v06 ledger, and a check that the
    // new evidence argument only touches the delivery dimension.
    const realTasksForCompat = JSON.parse(await readFile(join(V06, 'tasks.json'), 'utf8')).tasks
    const realLedgerForCompat = { projects: [{ slug: 'workbench-v06', tasks: realTasksForCompat }] }
    const projectRow = { summary: { sessions: 1 }, sessions: [{ id: 's', loaded: true, recent: [] }] }
    const oldReal = oldManagement.projectHealth(projectRow, realLedgerForCompat)
    const newReal2 = projectHealth(projectRow, realLedgerForCompat)
    const newRealNull = projectHealth(projectRow, realLedgerForCompat, null)
    console.log('real-ledger-baseline-delivery:', JSON.stringify(deliveryOf(oldReal)))
    check('real workbench-v06 ledger: 2-arg and null are byte-identical to baseline', () => {
      eq(JSON.stringify(newReal2), JSON.stringify(oldReal))
      eq(JSON.stringify(newRealNull), JSON.stringify(oldReal))
    })
    const { readEvidenceIndex } = await import(pathToFileURL(join(SRC, 'evidence-index.js')).href)
    const realEvidence = await readEvidenceIndex({ workspacePath: WORKSPACE, slug: 'workbench-v06' })
    const newRealEvidence = projectHealth(projectRow, realLedgerForCompat, realEvidence)
    check('real ledger + evidence: task/execution/collaboration/data identical, only delivery changes', () => {
      eq(JSON.stringify(newRealEvidence.dimensions.slice(0, 4)), JSON.stringify(oldReal.dimensions.slice(0, 4)))
      eq(deliveryOf(newRealEvidence).status, 'observed')
    })
  }

  // -------------------------------------------------------------- matrix
  head('S3 DELIVERY MATRIX (real evidence index unless labelled synthetic)')
  async function fixture(slugs = ['demo']) {
    const ws = await mkdtemp(join(TMP, 'ws-'))
    const projects = {}
    for (const slug of slugs) {
      const project = join(ws, 'projects', slug)
      await mkdir(join(project, 'artifacts'), { recursive: true })
      projects[slug] = project
    }
    return { ws, projects }
  }
  async function writeLedger(project, tasks) { await writeFile(join(project, 'tasks.json'), JSON.stringify({ tasks }, null, 1)) }
  const ledgerFor = (slug, tasks) => ({ projects: [{ slug, tasks }] })
  const indexOf = (ws, slug) => import(pathToFileURL(join(SRC, 'evidence-index.js')).href).then(module => module.readEvidenceIndex({ workspacePath: ws, slug }))

  // all ok + declared -> observed
  {
    const { ws, projects } = await fixture()
    await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), 'alpha\n')
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['artifacts/alpha.md'] }]
    await writeLedger(projects.demo, tasks)
    const evidence = await indexOf(ws, 'demo')
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))
    console.log('all-ok:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('all ok + declared -> observed (source evidence-index, counts match summary)', () => {
      eq(delivery.status, 'observed'); eq(delivery.source, 'evidence-index')
      assertCountsInReason(delivery, evidence.summary)
      ok(delivery.reason.includes('1 个任务中 1 个声明了产物'))
    })
  }

  // missing -> attention
  {
    const { ws, projects } = await fixture()
    await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), 'alpha\n')
    const tasks = [{ id: 'T1', status: 'review', artifacts: ['artifacts/alpha.md', 'artifacts/gone.md'] }]
    await writeLedger(projects.demo, tasks)
    const evidence = await indexOf(ws, 'demo')
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))
    console.log('missing:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('missing -> attention, reason counts match summary (no fake numbers)', () => {
      eq(delivery.status, 'attention'); eq(delivery.source, 'evidence-index')
      eq(evidence.summary.missing, 1); eq(evidence.summary.ok, 1)
      assertCountsInReason(delivery, evidence.summary)
      ok(/1 个缺失/.test(delivery.reason)); ok(/missing 1/.test(delivery.reason))
    })
  }

  // invalid-path -> attention
  {
    const { ws, projects } = await fixture()
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['../escape.md', '/etc/passwd', 'C:relative.md'] }]
    await writeLedger(projects.demo, tasks)
    const evidence = await indexOf(ws, 'demo')
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))
    console.log('invalid-path:', JSON.stringify({ summary: evidence.summary, status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('invalid-path (3 forms) -> attention, missing stays 0', () => {
      eq(evidence.summary.invalidPath, 3); eq(evidence.summary.missing, 0)
      eq(delivery.status, 'attention')
      assertCountsInReason(delivery, evidence.summary)
      ok(/3 个路径越界/.test(delivery.reason))
    })
  }

  // unreadable (synthetic, clearly labelled)
  {
    const evidence = syntheticIndex({ ok: 0, missing: 0, invalidPath: 0, unreadable: 2, tooLarge: 0 })
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', [{ id: 'T1', status: 'completed' }]), evidence))
    console.log('unreadable(synthetic):', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('SYNTHETIC unreadable -> attention, separate count, not missing', () => {
      eq(delivery.status, 'attention')
      ok(/0 个缺失、0 个路径越界、2 个不可读/.test(delivery.reason))
      ok(/unreadable 2/.test(delivery.reason)); ok(/missing 0/.test(delivery.reason))
    })
  }

  // declared = 0 -> unknown
  {
    const { ws, projects } = await fixture()
    const tasks = [{ id: 'T1', status: 'completed' }, { id: 'T2', status: 'completed', artifacts: [] }]
    await writeLedger(projects.demo, tasks)
    const evidence = await indexOf(ws, 'demo')
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))
    console.log('declared0:', JSON.stringify({ summary: evidence.summary, status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('declared=0 -> unknown (not attention, not observed)', () => {
      eq(evidence.summary.tasks.declared, 0); eq(evidence.summary.total, 0)
      eq(delivery.status, 'unknown'); eq(delivery.source, 'evidence-index')
      ok(/未声明产物不等于产物缺失/.test(delivery.reason)); ok(/2 个任务中 0 个声明了产物/.test(delivery.reason))
    })
  }

  // evidence unavailable (aggregate shape produced by collectEvidence) -> unknown, never observed
  {
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', [{ id: 'T1', status: 'completed' }]), unavailableEvidence('gone')))
    console.log('unavailable:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('evidence unavailable -> unknown, reason 证据不可得, never observed / verified', () => {
      eq(delivery.status, 'unknown'); eq(delivery.source, 'evidence-index:partial')
      ok(delivery.reason.includes('证据不可得')); ok(!delivery.reason.includes('产物证据已核验'))
      ok(/不用 0 覆盖缺失部分/.test(delivery.reason))
    })
  }

  // malformed evidence -> unknown
  {
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', []), {}))
    check('malformed evidence object -> unknown evidence-index:unavailable', () => {
      eq(delivery.status, 'unknown'); eq(delivery.source, 'evidence-index:unavailable')
      ok(delivery.reason.includes('无法解析'))
    })
  }

  // unavailable evidence never becomes observed, even with an approved review
  {
    const ledger = ledgerFor('demo', [{ id: 'T1', status: 'completed', review: { approved: true, reviewer: 'qa', at: '2026-11-19T00:00:00Z' } }])
    const delivery = deliveryOf(projectHealth({}, ledger, unavailableEvidence('gone')))
    console.log('unavailable+approved:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('unavailable evidence + approved review -> unknown, never observed', () => {
      eq(delivery.status, 'unknown'); ok(!delivery.reason.includes('产物证据已核验'))
    })
  }
  {
    // Contract-priority edge: a known rejection is disclosed but the read failure
    // still wins, because "读取失败判 unknown" and the counts are unavailable.
    const ledger = ledgerFor('demo', [{ id: 'T1', status: 'blocked', review: { approved: false, reviewer: 'qa', at: '2026-11-19T00:00:00Z' } }])
    const delivery = deliveryOf(projectHealth({}, ledger, unavailableEvidence('gone')))
    console.log('unavailable+rejected:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('EDGE RECORDED: unavailable evidence + rejected review -> unknown (rejection disclosed, read failure wins)', () => {
      eq(delivery.status, 'unknown'); ok(/1 条退回/.test(delivery.reason))
    })
  }
  {
    // Contract-priority edge: declared=0 wins over a known rejection.
    const ledger = ledgerFor('demo', [{ id: 'T1', status: 'blocked', review: { approved: false, reviewer: 'qa', at: '2026-11-19T00:00:00Z' } }])
    const delivery = deliveryOf(projectHealth({}, ledger, syntheticIndex({ ok: 0, missing: 0, invalidPath: 0, unreadable: 0, tooLarge: 0 }, { declared: 0, taskTotal: 1 })))
    console.log('declared0+rejected:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('EDGE RECORDED: declared=0 + rejected review -> unknown (undeclared wins, rejection disclosed)', () => {
      eq(delivery.status, 'unknown'); ok(/1 条退回/.test(delivery.reason))
    })
  }

  // rejected review + fully verifiable evidence -> attention
  {
    const { ws, projects } = await fixture()
    await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), 'alpha\n')
    const tasks = [{ id: 'T1', status: 'blocked', artifacts: ['artifacts/alpha.md'], review: { approved: false, reviewer: 'qa', at: '2026-11-19T00:00:00Z' } }]
    await writeLedger(projects.demo, tasks)
    const evidence = await indexOf(ws, 'demo')
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))
    console.log('rejected+ok:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('rejected review + all artifacts ok -> attention (evidence does not mask rejection)', () => {
      eq(delivery.status, 'attention'); ok(/1 条退回/.test(delivery.reason)); ok(/可核验/.test(delivery.reason))
    })
  }

  // too-large -> observed with disclosure
  {
    const { ws, projects } = await fixture()
    const big = join(projects.demo, 'artifacts', 'big.bin')
    await writeFile(big, '')
    await truncate(big, 8 * 1024 * 1024 + 1)
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['artifacts/big.bin'] }]
    await writeLedger(projects.demo, tasks)
    const evidence = await indexOf(ws, 'demo')
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))
    console.log('too-large:', JSON.stringify({ summary: evidence.summary, status: delivery.status, reason: delivery.reason }))
    check('too-large -> observed but disclosed as unverified, not attention', () => {
      eq(evidence.summary.tooLarge, 1); eq(delivery.status, 'observed')
      ok(/1 个产物超过 8 MiB/.test(delivery.reason)); assertCountsInReason(delivery, evidence.summary)
    })
  }

  // invalid declaration -> unknown, no fabricated missing
  {
    const { ws, projects } = await fixture()
    const tasks = [{ id: 'T1', status: 'completed', artifacts: 'artifacts/gone.md' }]
    await writeLedger(projects.demo, tasks)
    const evidence = await indexOf(ws, 'demo')
    const delivery = deliveryOf(projectHealth({}, ledgerFor('demo', tasks), evidence))
    console.log('invalid-declaration:', JSON.stringify({ summary: evidence.summary, status: delivery.status, reason: delivery.reason }))
    check('invalid declaration -> unknown, missing 0, disclosed', () => {
      eq(delivery.status, 'unknown'); eq(evidence.summary.missing, 0)
      ok(/1 个任务的产物声明格式无效，未计入缺失/.test(delivery.reason)); ok(!/个缺失/.test(delivery.reason))
    })
  }

  // ---------------------------------------------------------- aggregation
  head('S4 AGGREGATION / COUNT FIDELITY / DUPLICATE SLUG')
  const { managementOverview } = await import(pathToFileURL(join(SRC, 'overview.js')).href)
  {
    const { ws, projects } = await fixture(['good', 'bad'])
    await writeFile(join(projects.good, 'artifacts', 'a.md'), 'a\n')
    await writeFile(join(projects.bad, 'artifacts', 'b.md'), 'b\n')
    const goodTasks = [{ id: 'G1', status: 'completed', artifacts: ['artifacts/a.md'] }]
    const badTasks = [{ id: 'B1', status: 'review', artifacts: ['artifacts/b.md', 'artifacts/gone.md'] }]
    await writeLedger(projects.good, goodTasks); await writeLedger(projects.bad, badTasks)
    const ledger = { projects: [{ slug: 'good', tasks: goodTasks }, { slug: 'bad', tasks: badTasks }] }
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ledger,
    })
    const delivery = deliveryOf(result.projects[0].health)
    const good = await indexOf(ws, 'good'); const bad = await indexOf(ws, 'bad')
    const sum = {
      total: good.summary.total + bad.summary.total, ok: good.summary.ok + bad.summary.ok, missing: good.summary.missing + bad.summary.missing,
      invalidPath: good.summary.invalidPath + bad.summary.invalidPath, unreadable: good.summary.unreadable + bad.summary.unreadable, tooLarge: good.summary.tooLarge + bad.summary.tooLarge,
    }
    const declared = good.summary.tasks.declared + bad.summary.tasks.declared
    const covered = good.summary.tasks.covered + bad.summary.tasks.covered
    console.log('aggregate:', JSON.stringify({ perSlug: { good: good.summary, bad: bad.summary }, sum, weightedCoverage: covered / declared, weightedArtifactCoverage: sum.ok / sum.total, deliveryStatus: delivery.status, reason: delivery.reason }))
    check('aggregate counts equal sum of per-slug indexes (no double count, no omission)', () => {
      eq(sum, { total: 3, ok: 2, missing: 1, invalidPath: 0, unreadable: 0, tooLarge: 0 })
      assertCountsInReason(delivery, sum)
      ok(/2 个任务中 2 个声明了产物/.test(delivery.reason))
      eq(delivery.status, 'attention')
    })
    check('overview response does not leak a new evidence field / errors unchanged', () => {
      eq(Object.keys(result.projects[0]).includes('evidence'), false)
      eq(result.errors, [])
      eq(result.ok, true)
    })
    await checkAsync('aggregate coverage formula is covered/declared and ok/total (source inspection)', async () => {
      const overviewSource = await readFile(join(SRC, 'overview.js'), 'utf8')
      ok(/summary\.coverage=declared\?Math\.round\(\(covered\/declared\)\*10000\)\/10000:null/.test(overviewSource))
      ok(/summary\.artifactCoverage=total\?Math\.round\(\(summary\.ok\/total\)\*10000\)\/10000:null/.test(overviewSource))
      eq(Math.round((covered / declared) * 10000) / 10000, 1)
      eq(Math.round((sum.ok / sum.total) * 10000) / 10000, 0.6667)
    })
  }
  {
    const { ws, projects } = await fixture()
    await writeFile(join(projects.demo, 'artifacts', 'a.md'), 'a\n')
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['artifacts/a.md'] }]
    await writeLedger(projects.demo, tasks)
    const { readEvidenceIndex } = await import(pathToFileURL(join(SRC, 'evidence-index.js')).href)
    let calls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [{ slug: 'demo', tasks }, { slug: 'demo', tasks }] }),
      readEvidence: async (input) => { calls++; return readEvidenceIndex(input) },
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('duplicate-slug:', JSON.stringify({ calls, status: delivery.status, reason: delivery.reason }))
    check('duplicate ledger slug is read once and counted once', () => {
      eq(calls, 1); ok(/声明产物 1 个：ok 1/.test(delivery.reason)); eq(delivery.status, 'observed')
    })
  }
  {
    const { ws, projects } = await fixture(['one', 'two'])
    for (const slug of ['one', 'two']) {
      await writeFile(join(projects[slug], 'artifacts', 'same.md'), `${slug}\n`)
      await writeLedger(projects[slug], [{ id: `${slug}-T`, status: 'completed', artifacts: ['artifacts/same.md'] }])
    }
    const ledger = { projects: [{ slug: 'one', tasks: [{ id: '1', status: 'completed', artifacts: ['artifacts/same.md'] }] }, { slug: 'two', tasks: [{ id: '2', status: 'completed', artifacts: ['artifacts/same.md'] }] }] }
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ledger,
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('same-relative-path-two-slugs:', JSON.stringify({ status: delivery.status, reason: delivery.reason }))
    check('same relative artifact path in two different projects counts as 2 distinct files', () => {
      ok(/声明产物 2 个：ok 2/.test(delivery.reason)); eq(delivery.status, 'observed')
    })
  }

  // ---------------------------------------------------------- IO boundary
  head('S5 IO BOUNDARY / FAILURE ISOLATION')
  {
    let ledgerCalls = 0, evidenceCalls = 0
    const result = await managementOverview({
      version: 'review', items: [],
      workspaces: [{ id: 'n' }, { id: 'n2', tracker: false, path: 'Z:\\does-not-exist' }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => { ledgerCalls++; throw new Error('not expected') },
      readEvidence: async () => { evidenceCalls++; throw new Error('not expected') },
    })
    console.log('non-tracker:', JSON.stringify({ ledgerCalls, evidenceCalls, statuses: result.projects.map(project => deliveryOf(project.health).status) }))
    check('non-tracker workspace: zero ledger IO and zero evidence IO', () => { eq(ledgerCalls, 0); eq(evidenceCalls, 0) })
    check('non-tracker workspace keeps the v0.5 reason text', () => {
      for (const project of result.projects) eq(deliveryOf(project.health).reason, '暂无带审核人和时间的交付审核记录')
    })
  }
  {
    let evidenceCalls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: TMP }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => { throw new Error('snapshot failed') },
      readEvidence: async () => { evidenceCalls++; throw new Error('not expected') },
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('broken-ledger:', JSON.stringify({ evidenceCalls, errors: result.errors, status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('ledger read failure: zero evidence IO, unknown + 证据不可得, overview still ok', () => {
      eq(evidenceCalls, 0); eq(result.ok, true); eq(result.errors, [])
      eq(delivery.status, 'unknown'); ok(delivery.reason.includes('证据不可得'))
    })
  }
  {
    let evidenceCalls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: TMP }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [] }),
      readEvidence: async () => { evidenceCalls++; throw new Error('not expected') },
    })
    console.log('empty-ledger:', JSON.stringify({ evidenceCalls, reason: deliveryOf(result.projects[0].health).reason }))
    check('empty projects list: zero evidence IO, declared=0 -> unknown', () => {
      eq(evidenceCalls, 0); eq(deliveryOf(result.projects[0].health).status, 'unknown')
    })
  }
  {
    let evidenceCalls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: TMP }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ errors: [{ slug: 'x', error: 'boom' }] }),
      readEvidence: async () => { evidenceCalls++; throw new Error('not expected') },
    })
    console.log('ledger-errors-only:', JSON.stringify({ evidenceCalls, reason: deliveryOf(result.projects[0].health).reason }))
    check('ledger with errors[] and no projects: zero evidence IO', () => { eq(evidenceCalls, 0) })
  }
  {
    // A ledger slug that readEvidenceIndex rejects (dot is not in SLUG_PATTERN)
    // must become one unavailable row, not an overview failure.
    const { ws } = await fixture()
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [{ slug: 'bad.slug', tasks: [] }] }),
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('invalid-slug:', JSON.stringify({ resultOk: result.ok, errors: result.errors, status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('invalid ledger slug -> unavailable record, overview ok, delivery unknown', () => {
      eq(result.ok, true); eq(result.errors, []); eq(delivery.status, 'unknown')
      ok(delivery.reason.includes('1 个项目读取失败（bad.slug）'))
    })
  }
  {
    // The author's doc claims ledger.errors[] always means zero evidence IO. With
    // a partial ledger (errors + readable projects) the code still reads the
    // readable projects. Record the actual behaviour for the report.
    const { ws } = await fixture()
    await writeFile(join(ws, 'projects', 'demo', 'tasks.json'), JSON.stringify({ tasks: [] }))
    let evidenceCalls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [{ slug: 'demo', tasks: [] }], errors: [{ slug: 'other', error: 'boom' }] }),
      readEvidence: async () => { evidenceCalls++; return syntheticIndex({ ok: 0, missing: 0, invalidPath: 0, unreadable: 0, tooLarge: 0 }, { declared: 0 }) },
    })
    console.log('partial-ledger:', JSON.stringify({ evidenceCalls, status: deliveryOf(result.projects[0].health).status, reason: deliveryOf(result.projects[0].health).reason }))
    check('partial ledger (errors[] + projects[]): readable slugs are still read (doc claim "errors[] => 0 IO" is overstated)', () => { eq(evidenceCalls, 1) })
  }
  {
    const { ws, projects } = await fixture(['good', 'bad'])
    await writeFile(join(projects.good, 'artifacts', 'a.md'), 'a\n')
    const goodTasks = [{ id: 'G1', status: 'completed', artifacts: ['artifacts/a.md'] }]
    const badTasks = [{ id: 'B1', status: 'completed', artifacts: ['artifacts/b.md'] }]
    await writeLedger(projects.good, goodTasks); await writeLedger(projects.bad, badTasks)
    const { readEvidenceIndex } = await import(pathToFileURL(join(SRC, 'evidence-index.js')).href)
    let calls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [{ slug: 'good', tasks: goodTasks }, { slug: 'bad', tasks: badTasks }] }),
      readEvidence: async (input) => {
        calls++
        if (input.slug === 'bad') throw new Error('permission denied')
        return readEvidenceIndex(input)
      },
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('single-failure:', JSON.stringify({ calls, resultOk: result.ok, errors: result.errors, status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('single project failure stays local: overview ok, other project counted, unknown not observed, named slug', () => {
      eq(calls, 2); eq(result.ok, true); eq(result.errors, [])
      eq(delivery.status, 'unknown'); ok(delivery.reason.includes('1 个项目读取失败（bad）'))
      ok(/声明产物 1 个：ok 1/.test(delivery.reason))
    })
  }
  {
    const { ws, projects } = await fixture(['good', 'bad'])
    await writeFile(join(projects.good, 'artifacts', 'a.md'), 'a\n')
    const goodTasks = [{ id: 'G1', status: 'completed', artifacts: ['artifacts/a.md', 'artifacts/gone.md'] }]
    const badTasks = [{ id: 'B1', status: 'completed', artifacts: ['artifacts/b.md'] }]
    await writeLedger(projects.good, goodTasks); await writeLedger(projects.bad, badTasks)
    const { readEvidenceIndex } = await import(pathToFileURL(join(SRC, 'evidence-index.js')).href)
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [{ slug: 'good', tasks: goodTasks }, { slug: 'bad', tasks: badTasks }] }),
      readEvidence: async (input) => { if (input.slug === 'bad') throw new Error('denied'); return readEvidenceIndex(input) },
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('partial-with-defect:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('partial evidence + concrete defect -> attention with both defect and unavailable counts', () => {
      eq(delivery.status, 'attention'); eq(delivery.source, 'evidence-index:partial')
      ok(/1 个缺失/.test(delivery.reason)); ok(/1 个项目证据不可得（bad）/.test(delivery.reason))
    })
  }

  // ------------------------------------------------- index.js call shape
  head('S6 INDEX.JS CALL-SITE COMPATIBILITY (5 keys, default readEvidence)')
  {
    const { ws, projects } = await fixture()
    await writeFile(join(projects.demo, 'artifacts', 'a.md'), 'a\n')
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['artifacts/a.md'] }]
    await writeLedger(projects.demo, tasks)
    const result = await managementOverview({ workspaces: [{ id: 'w', tracker: true, path: ws }], observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }), readLedger: async () => ledgerFor('demo', tasks), items: [], version: '0.5.1' })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('index-call-5keys:', JSON.stringify({ status: delivery.status, source: delivery.source, reason: delivery.reason }))
    check('5-key call (exact index.js shape) uses the default real evidence reader -> observed', () => {
      eq(delivery.status, 'observed'); eq(delivery.source, 'evidence-index')
    })
  }
  {
    const result = await managementOverview({ workspaces: [{ id: 'n', path: 'Z:\\does-not-exist' }], observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }), readLedger: async () => ({ projects: [] }), items: [], version: '0.5.1' })
    const delivery = deliveryOf(result.projects[0].health)
    check('5-key non-tracker call does not touch evidence (v0.5 reason, no evidence-index)', () => {
      eq(delivery.status, 'unknown'); ok(!delivery.reason.includes('evidence-index'))
    })
  }
  {
    const source = await readFile(join(SRC, 'index.js'), 'utf8')
    check('index.js still calls managementOverview with 5 properties (unchanged)', () => {
      ok(/managementOverview\(\{workspaces:await workspacesList\(\),observe:w=>observeWorkspace\(ctx,w\),readLedger:w=>runBridge\(config\.python,bridge,w\.path,\{action:'snapshot'\}\),items,version\}\)/.test(source))
    })
  }

  // ----------------------------------------------------------- real smoke
  head('S7 REAL workbench-v06 LEDGER SMOKE (read-only)')
  const realIndex = await indexOf(WORKSPACE, 'workbench-v06')
  const realTasks = JSON.parse(await readFile(join(V06, 'tasks.json'), 'utf8')).tasks
  const realLedger = { projects: [{ slug: 'workbench-v06', tasks: realTasks }] }
  const realDelivery = deliveryOf(projectHealth({}, realLedger, realIndex))
  console.log('real-index.summary:', JSON.stringify(realIndex.summary))
  console.log('real-delivery:', JSON.stringify(realDelivery))
  console.log('real-task-statuses:', JSON.stringify(realTasks.map(task => ({ id: task.id, status: task.status, artifacts: (task.artifacts ?? []).length, review: task.review ? task.review.approved : null, history: (task.review_history ?? []).length }))))
  check('current real ledger: 8 declared / 8 ok, delivery observed', () => {
    eq(realIndex.summary.total, 8); eq(realIndex.summary.ok, 8); eq(realIndex.summary.missing, 0)
    eq(realDelivery.status, 'observed'); eq(realDelivery.source, 'evidence-index')
    assertCountsInReason(realDelivery, realIndex.summary)
  })
  {
    const { buildEvidenceIndex } = await import(pathToFileURL(join(SRC, 'evidence-index.js')).href)
    const preSubmitTasks = realTasks.map(task => task.id === 'V06-HEALTH-001' ? { ...task, artifacts: [] } : task)
    const preSubmit = await buildEvidenceIndex({ projectDir: join(WORKSPACE, 'projects', 'workbench-v06'), tasks: preSubmitTasks })
    const preDelivery = deliveryOf(projectHealth({}, { projects: [{ slug: 'workbench-v06', tasks: preSubmitTasks }] }, preSubmit))
    console.log('pre-submission-index.summary:', JSON.stringify(preSubmit.summary))
    console.log('pre-submission-delivery:', JSON.stringify(preDelivery))
    check('author-claimed 6 declared / 6 ok is reproducible only as the pre-submission snapshot (HEALTH artifacts=[])', () => {
      eq(preSubmit.summary.total, 6); eq(preSubmit.summary.ok, 6)
      eq(preDelivery.status, 'observed'); assertCountsInReason(preDelivery, preSubmit.summary)
    })
    const healthArtifacts = realTasks.find(task => task.id === 'V06-HEALTH-001').artifacts
    for (const artifact of healthArtifacts) console.log('real-health-artifact:', JSON.stringify({ artifact, mtime: (await stat(join(V06, artifact))).mtime.toISOString() }))
    console.log('real-tests-artifact-mtime:', (await stat(join(V06, 'artifacts', 'V06-HEALTH-001-tests-utf8.txt'))).mtime.toISOString())
    const testsArtifact = await readFile(join(V06, 'artifacts', 'V06-HEALTH-001-tests-utf8.txt'), 'utf8')
    console.log('tests-artifact-header:', JSON.stringify(testsArtifact.split(/\r?\n/).slice(0, 3)))
    {
      const claimed = /采集时间: ([^ ]+)/.exec(testsArtifact)?.[1] ?? null
      const info = await stat(join(V06, 'artifacts', 'V06-HEALTH-001-tests-utf8.txt'))
      console.log('tests-artifact-time-audit:', JSON.stringify({ claimed, fileMtime: info.mtime.toISOString(), now: new Date().toISOString(), impossibleFutureClaim: claimed ? new Date(claimed).getTime() > info.mtime.getTime() + 60000 : null }))
    }
  }

  // ------------------------------------------------------------- read-only
  head('S8 READ-ONLY BOUNDARY')
  const after = await snapshotTree(protectedFiles)
  const gitStatusAfter = git(['status', '--porcelain', '--', 'plugin/dsh-agent-team'])
  check('probe changed no source / lib / package / build / ledger / artifact file', () => eq(after, before))
  check('git status of plugin unchanged by the probe', () => eq(gitStatusAfter, gitStatusBefore))
} catch (error) {
  failures.push(`PROBE CRASH :: ${error.stack || error.message}`)
  console.log(`\nPROBE CRASH\n${error.stack || error.message}`)
} finally {
  await rm(TMP, { recursive: true, force: true })
}

console.log(`\n==================== RESULT ====================`)
console.log(`pass=${pass} fail=${failures.length}`)
for (const failure of failures) console.log(`FAILURE: ${failure}`)
process.exitCode = failures.length ? 1 : 0
