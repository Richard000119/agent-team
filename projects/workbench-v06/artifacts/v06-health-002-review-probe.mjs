#!/usr/bin/env node
// V06-HEALTH-002 narrow review probe — read-only.
// 1) audits the two rewritten artifacts' internal timestamps against their mtimes;
// 2) replays the 336-call baseline compatibility set against ad5be47 (the committed
//    V06-HEALTH-001 implementation) and the current working tree;
// 3) compares the delivery matrix / status / source for evidence-bearing inputs;
// 4) checks the new unavailable-reason wording and the removed facts.verified;
// 5) reconstructs the three smoke snapshots from the real workbench-v06 ledger.
// Writes only inside the OS temp dir; stdout/stderr are redirected by the caller.
import assert from 'node:assert/strict'
import { execFileSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { mkdir, mkdtemp, readFile, readdir, rm, stat, truncate, writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const HERE = dirname(fileURLToPath(import.meta.url))
const WORKSPACE = resolve(HERE, '..', '..', '..')
const PLUGIN = join(WORKSPACE, 'plugin', 'dsh-agent-team')
const SRC = join(PLUGIN, 'src')
const V06 = join(WORKSPACE, 'projects', 'workbench-v06')
const BASELINE = 'ad5be47'
const TESTS_ARTIFACT = join(V06, 'artifacts', 'V06-HEALTH-001-tests-utf8.txt')
const IMPL_ARTIFACT = join(V06, 'artifacts', 'V06-HEALTH-001-implementation.md')
const TASKS_FILE = join(V06, 'tasks.json')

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
  ok(delivery.reason.includes(countsLine(summary)), `reason lacks counts\n  reason=${delivery.reason}\n  expect=${countsLine(summary)}`)
}
function emptySummary() {
  return { total: 0, ok: 0, missing: 0, invalidPath: 0, unreadable: 0, tooLarge: 0, tasks: { total: 0, declared: 0, covered: 0, complete: 0, noDeclared: 0, invalidDeclaration: 0 }, coverage: null, artifactCoverage: null }
}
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
function sha256(text) { return createHash('sha256').update(text).digest('hex') }
async function snapshotTree(paths) {
  const out = {}
  for (const path of paths) {
    try { const info = await stat(path); out[path] = `${info.size}:${info.mtimeMs}` } catch (error) { out[path] = `ERR:${error.code}` }
  }
  return out
}
function git(args) { return execFileSync('git', args, { cwd: WORKSPACE, encoding: 'utf8', maxBuffer: 32 * 1024 * 1024 }).trim() }
async function walkJs(root) {
  const files = []
  async function visit(dir) {
    for (const entry of await readdir(dir, { withFileTypes: true })) {
      const full = join(dir, entry.name)
      if (entry.isDirectory()) await visit(full)
      else if (entry.isFile() && /\.(js|mjs)$/.test(entry.name)) files.push(full)
    }
  }
  await visit(root)
  return files
}

console.log('V06-HEALTH-002 narrow review probe')
console.log(`now=${new Date().toISOString()} node=${process.version}`)
console.log(`workspace=${WORKSPACE}`)
console.log(`baseline=${BASELINE} HEAD=${git(['rev-parse', '--short', 'HEAD'])}`)
console.log(`probe=${fileURLToPath(import.meta.url)}`)

const TMP = await mkdtemp(join(tmpdir(), 'v06-health2-review-'))
const artifactBefore = {
  tests: sha256(await readFile(TESTS_ARTIFACT, 'utf8')),
  impl: sha256(await readFile(IMPL_ARTIFACT, 'utf8')),
}
const protectedFiles = [
  join(SRC, 'management.js'), join(SRC, 'overview.js'), join(SRC, 'index.js'), join(SRC, 'client.js'),
  join(SRC, 'evidence-index.js'), join(PLUGIN, 'lib', 'client.js'), join(PLUGIN, 'package.json'),
  join(PLUGIN, 'scripts', 'build.mjs'), join(PLUGIN, 'test', 'health-evidence.test.js'),
  join(V06, 'tasks.json'), TESTS_ARTIFACT, IMPL_ARTIFACT,
]
const before = await snapshotTree(protectedFiles)
const gitStatusBefore = git(['status', '--porcelain', '--', 'plugin/dsh-agent-team', '--', 'projects/workbench-v06/artifacts'])

try {
  // ------------------------------------------------------------------ scope
  head('S1 SCOPE / FILE SET / NO BUILD / NO TEST CHANGE')
  const pluginDiff = git(['diff', '--name-status', BASELINE, '--', 'plugin/dsh-agent-team'])
  console.log(pluginDiff)
  check('plugin tracked diff is exactly management.js + overview.js', () => {
    eq(pluginDiff.split(/\r?\n/).filter(Boolean).sort(), ['M\tplugin/dsh-agent-team/src/management.js', 'M\tplugin/dsh-agent-team/src/overview.js'])
  })
  const artifactDiff = git(['diff', '--name-status', BASELINE, '--', 'projects/workbench-v06/artifacts'])
  console.log(artifactDiff)
  check('artifact diff is exactly the two HEALTH-001 artifacts', () => {
    eq(artifactDiff.split(/\r?\n/).filter(Boolean).sort(), [
      'M\tprojects/workbench-v06/artifacts/V06-HEALTH-001-implementation.md',
      'M\tprojects/workbench-v06/artifacts/V06-HEALTH-001-tests-utf8.txt',
    ])
  })
  for (const path of ['src/index.js', 'src/client.js', 'src/evidence-index.js', 'lib', 'package.json', 'scripts/build.mjs', 'cordis.patch.yml', 'test']) {
    check(`zero diff: ${path}`, () => eq(git(['diff', '--name-only', BASELINE, '--', `plugin/dsh-agent-team/${path}`]), ''))
  }
  const mt = {}
  for (const path of [join(SRC, 'management.js'), join(SRC, 'overview.js'), join(PLUGIN, 'test', 'health-evidence.test.js'), join(PLUGIN, 'lib', 'client.js'), join(PLUGIN, 'package.json'), join(PLUGIN, 'scripts', 'build.mjs'), TESTS_ARTIFACT, IMPL_ARTIFACT]) {
    const info = await stat(path); mt[path] = { mtime: info.mtime.toISOString(), size: info.size }
  }
  console.log(JSON.stringify(mt, null, 2))
  const testStart = Date.parse(/采集开始时间: ([^ ]+)/.exec(await readFile(TESTS_ARTIFACT, 'utf8'))[1])
  check('both src files predate the test run (tests were run after the source change)', () => {
    ok(Date.parse(mt[join(SRC, 'management.js')].mtime) < testStart)
    ok(Date.parse(mt[join(SRC, 'overview.js')].mtime) < testStart)
    console.log(`  testStart=${new Date(testStart).toISOString()} management=${mt[join(SRC, 'management.js')].mtime} overview=${mt[join(SRC, 'overview.js')].mtime}`)
  })
  check('lib/client.js still matches the pre-task build (no build)', () => {
    ok(Date.parse(mt[join(PLUGIN, 'lib', 'client.js')].mtime) < Date.parse('2026-11-20T18:41:00+08:00'))
  })
  const testSource = await readFile(join(PLUGIN, 'test', 'health-evidence.test.js'), 'utf8')
  check('test file still has 11 cases and was not rewritten (mtime 18:45:53)', () => {
    eq((testSource.match(/(^|\n)test\(/g) ?? []).length, 11)
    eq(mt[join(PLUGIN, 'test', 'health-evidence.test.js')].mtime, '2026-11-20T10:45:53.140Z')
  })

  // --------------------------------------------------------- compatibility
  head('S2 336-CALL COMPATIBILITY vs ad5be47 (2-arg / undefined / null)')
  const oldSource = execFileSync('git', ['show', `${BASELINE}:plugin/dsh-agent-team/src/management.js`], { cwd: WORKSPACE, encoding: 'utf8', maxBuffer: 16 * 1024 * 1024 })
  const oldFile = join(TMP, 'management-ad5be47.mjs')
  await writeFile(oldFile, oldSource)
  // ad5be47's management.js imports ./evidence-index.js; copy the unchanged module next to it.
  await writeFile(join(TMP, 'evidence-index.js'), await readFile(join(SRC, 'evidence-index.js'), 'utf8'))
  const oldManagement = await import(pathToFileURL(oldFile).href)
  const { projectHealth } = await import(pathToFileURL(join(SRC, 'management.js')).href)
  eq(typeof oldManagement.projectHealth, 'function', 'ad5be47 projectHealth exported')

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
        if (JSON.stringify(newHealth) !== JSON.stringify(oldHealth)) mismatches.push({ project, ledger, mode })
        eq(newHealth.dimensions.map(dimension => dimension.key).join(','), DIMENSION_KEYS)
        for (const dimension of newHealth.dimensions) eq(Object.keys(dimension).join(','), DIMENSION_FIELDS)
      }
    }
  }
  check(`336-call full-object equality vs ad5be47 (${comparisons} comparisons)`, () => eq(mismatches, []))
  console.log(`comparisons=${comparisons} mismatches=${mismatches.length}`)
  {
    const realTasks = JSON.parse(await readFile(TASKS_FILE, 'utf8')).tasks
    const realLedger = { projects: [{ slug: 'workbench-v06', tasks: realTasks }] }
    const projectRow = { summary: { sessions: 1 }, sessions: [{ id: 's', loaded: true, recent: [] }] }
    check('real ledger: 2-arg and null still byte-identical to ad5be47', () => {
      eq(JSON.stringify(projectHealth(projectRow, realLedger)), JSON.stringify(oldManagement.projectHealth(projectRow, realLedger)))
      eq(JSON.stringify(projectHealth(projectRow, realLedger, null)), JSON.stringify(oldManagement.projectHealth(projectRow, realLedger)))
    })
  }

  // ---------------------------------------- evidence-bearing semantics
  head('S3 EVIDENCE-BEARING STATUS/SOURCE INVARIANCE vs ad5be47')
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
  const { readEvidenceIndex, buildEvidenceIndex } = await import(pathToFileURL(join(SRC, 'evidence-index.js')).href)
  async function indexOf(ws, slug) { return readEvidenceIndex({ workspacePath: ws, slug }) }

  const evidenceCases = []
  {
    const { ws, projects } = await fixture()
    await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), 'alpha\n')
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['artifacts/alpha.md'] }]
    await writeLedger(projects.demo, tasks)
    evidenceCases.push({ name: 'all-ok', index: await indexOf(ws, 'demo') })
  }
  {
    const { ws, projects } = await fixture()
    await writeFile(join(projects.demo, 'artifacts', 'alpha.md'), 'alpha\n')
    const tasks = [{ id: 'T1', status: 'review', artifacts: ['artifacts/alpha.md', 'artifacts/gone.md'] }]
    await writeLedger(projects.demo, tasks)
    evidenceCases.push({ name: 'missing', index: await indexOf(ws, 'demo') })
  }
  {
    const { ws, projects } = await fixture()
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['../escape.md', '/etc/passwd'] }]
    await writeLedger(projects.demo, tasks)
    evidenceCases.push({ name: 'invalid-path', index: await indexOf(ws, 'demo') })
  }
  {
    const { ws, projects } = await fixture()
    const big = join(projects.demo, 'artifacts', 'big.bin')
    await writeFile(big, ''); await truncate(big, 8 * 1024 * 1024 + 1)
    const tasks = [{ id: 'T1', status: 'completed', artifacts: ['artifacts/big.bin'] }]
    await writeLedger(projects.demo, tasks)
    evidenceCases.push({ name: 'too-large', index: await indexOf(ws, 'demo') })
  }
  {
    const { ws, projects } = await fixture()
    const tasks = [{ id: 'T1', status: 'completed' }, { id: 'T2', status: 'completed', artifacts: [] }]
    await writeLedger(projects.demo, tasks)
    evidenceCases.push({ name: 'declared-0', index: await indexOf(ws, 'demo') })
  }
  {
    const { ws, projects } = await fixture()
    const tasks = [{ id: 'T1', status: 'completed', artifacts: 'artifacts/gone.md' }]
    await writeLedger(projects.demo, tasks)
    evidenceCases.push({ name: 'invalid-declaration', index: await indexOf(ws, 'demo') })
  }
  evidenceCases.push({ name: 'synthetic-unreadable', index: syntheticIndex({ ok: 0, missing: 0, invalidPath: 0, unreadable: 2, tooLarge: 0 }) })
  evidenceCases.push({ name: 'unavailable-real-slug', index: { ok: false, ledgerIncomplete: false, observedAt: null, tasks: [], projects: [{ slug: 'bad', evidence: null, error: 'denied' }], unavailable: [{ slug: 'bad', error: 'denied' }], summary: emptySummary() } })
  evidenceCases.push({ name: 'ledger-incomplete', index: { ok: false, ledgerIncomplete: true, observedAt: null, tasks: [], projects: [], unavailable: [{ slug: null, error: '账本不完整：缺少 projects 数组' }], summary: emptySummary() } })
  evidenceCases.push({ name: 'legacy-null-slug-no-flag', index: { ok: false, unavailable: [{ slug: null, error: 'legacy aggregate' }], summary: emptySummary(), tasks: [], projects: [] } })
  {
    const base = evidenceCases.find(row => row.name === 'missing').index
    evidenceCases.push({ name: 'partial-defect-plus-unavailable', index: { ...base, ok: false, unavailable: [{ slug: 'bad', error: 'denied' }], projects: [{ slug: 'bad', evidence: null, error: 'denied' }] } })
  }
  evidenceCases.push({ name: 'malformed-empty-object', index: {} })

  const reviewCases = [
    { name: 'no-review', tasks: [{ id: 'T1', status: 'completed' }] },
    { name: 'approved', tasks: [{ id: 'T1', status: 'completed', review: review(true) }] },
    { name: 'rejected', tasks: [{ id: 'T1', status: 'blocked', review: review(false) }] },
  ]
  const allowedReasonDiffs = new Set(['ledger-incomplete', 'legacy-null-slug-no-flag'])
  const unexpected = []
  const reasonDiffs = []
  let evidenceComparisons = 0
  for (const evidenceCase of evidenceCases) {
    for (const reviewCase of reviewCases) {
      const ledger = ledgerFor('demo', reviewCase.tasks)
      const oldHealth = oldManagement.projectHealth({}, ledger, evidenceCase.index)
      const newHealth = projectHealth({}, ledger, evidenceCase.index)
      evidenceComparisons++
      eq(newHealth.dimensions.slice(0, 4), oldHealth.dimensions.slice(0, 4), 'first four dimensions changed')
      eq(newHealth.dimensions.map(dimension => dimension.key).join(','), DIMENSION_KEYS)
      const oldDelivery = deliveryOf(oldHealth); const newDelivery = deliveryOf(newHealth)
      if (oldDelivery.status !== newDelivery.status || oldDelivery.source !== newDelivery.source) {
        unexpected.push(`${evidenceCase.name}/${reviewCase.name}: status/source ${oldDelivery.status}/${oldDelivery.source} -> ${newDelivery.status}/${newDelivery.source}`)
      }
      if (oldDelivery.reason !== newDelivery.reason) {
        reasonDiffs.push({ case: `${evidenceCase.name}/${reviewCase.name}`, old: oldDelivery.reason, new: newDelivery.reason, allowed: allowedReasonDiffs.has(evidenceCase.name) })
        if (!allowedReasonDiffs.has(evidenceCase.name)) unexpected.push(`${evidenceCase.name}/${reviewCase.name}: unexpected reason diff`)
      }
      if (newDelivery.reason.includes('未知项目')) unexpected.push(`${evidenceCase.name}/${reviewCase.name}: 未知项目 still present`)
    }
  }
  console.log(`evidence comparisons=${evidenceComparisons} reasonDiffs=${reasonDiffs.length}`)
  for (const row of reasonDiffs) console.log(JSON.stringify(row))
  check('all evidence cases keep status/source identical to ad5be47', () => eq(unexpected.filter(row => row.includes('status/source')), []))
  check('first four dimensions identical for every evidence case', () => eq(unexpected.filter(row => row.includes('first four')), []))
  check('reason changes are confined to the two unavailable wording cases', () => eq(unexpected.filter(row => row.includes('unexpected reason diff')), []))
  check('no new reason contains 未知项目', () => eq(unexpected.filter(row => row.includes('未知项目')), []))
  check('ledger-incomplete reason now names 缺少 projects 数组 (old said 未知项目)', () => {
    const evidence = evidenceCases.find(row => row.name === 'ledger-incomplete').index
    const oldDelivery = deliveryOf(oldManagement.projectHealth({}, ledgerFor('demo', []), evidence))
    const newDelivery = deliveryOf(projectHealth({}, ledgerFor('demo', []), evidence))
    console.log('ledger-incomplete old:', JSON.stringify(oldDelivery))
    console.log('ledger-incomplete new:', JSON.stringify(newDelivery))
    eq(newDelivery.status, 'unknown'); eq(newDelivery.source, 'evidence-index:partial')
    ok(newDelivery.reason.includes('账本不完整（缺少 projects 数组）'))
    ok(!newDelivery.reason.includes('未知项目'))
    ok(oldDelivery.reason.includes('未知项目'))
  })
  check('real slug failure still names the concrete slug', () => {
    const evidence = evidenceCases.find(row => row.name === 'unavailable-real-slug').index
    const newDelivery = deliveryOf(projectHealth({}, ledgerFor('demo', []), evidence))
    console.log('unavailable-real-slug new:', JSON.stringify(newDelivery))
    ok(newDelivery.reason.includes('1 个项目读取失败（bad）'))
    ok(!newDelivery.reason.includes('未知项目'))
  })
  check('partial defect + unavailable keeps attention and both counts', () => {
    const evidence = evidenceCases.find(row => row.name === 'partial-defect-plus-unavailable').index
    const newDelivery = deliveryOf(projectHealth({}, ledgerFor('demo', []), evidence))
    console.log('partial-defect new:', JSON.stringify(newDelivery))
    eq(newDelivery.status, 'attention'); eq(newDelivery.source, 'evidence-index:partial')
    ok(/1 个缺失/.test(newDelivery.reason)); ok(/1 个项目证据不可得（bad）/.test(newDelivery.reason))
  })
  check('matrix statuses are unchanged (spot table)', () => {
    const byName = name => evidenceCases.find(row => row.name === name).index
    const status = (name, tasks = []) => deliveryOf(projectHealth({}, ledgerFor('demo', tasks), byName(name))).status
    eq(status('all-ok'), 'observed')
    eq(status('missing'), 'attention')
    eq(status('invalid-path'), 'attention')
    eq(status('synthetic-unreadable'), 'attention')
    eq(status('declared-0'), 'unknown')
    eq(status('invalid-declaration'), 'unknown')
    eq(status('unavailable-real-slug'), 'unknown')
    eq(status('ledger-incomplete'), 'unknown')
    eq(status('malformed-empty-object'), 'unknown')
    eq(status('all-ok', [{ id: 'T1', status: 'blocked', review: review(false) }]), 'attention')
  })

  // ------------------------------------------------------- overview reasons
  head('S4 OVERVIEW REASON / IO AFTER THE FIX')
  const { managementOverview } = await import(pathToFileURL(join(SRC, 'overview.js')).href)
  {
    let evidenceCalls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: TMP }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => { throw new Error('snapshot failed') },
      readEvidence: async () => { evidenceCalls++; throw new Error('not expected') },
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('broken-ledger:', JSON.stringify({ evidenceCalls, errors: result.errors, delivery }))
    check('ledger read failure -> 账本不完整 reason, zero evidence IO, errors unchanged', () => {
      eq(evidenceCalls, 0); eq(result.ok, true); eq(result.errors, [])
      eq(delivery.status, 'unknown'); ok(delivery.reason.includes('账本不完整（缺少 projects 数组）')); ok(!delivery.reason.includes('未知项目'))
    })
  }
  {
    const { ws, projects } = await fixture(['good', 'bad'])
    await writeFile(join(projects.good, 'artifacts', 'a.md'), 'a\n')
    const goodTasks = [{ id: 'G1', status: 'completed', artifacts: ['artifacts/a.md'] }]
    const badTasks = [{ id: 'B1', status: 'completed', artifacts: ['artifacts/b.md'] }]
    await writeLedger(projects.good, goodTasks); await writeLedger(projects.bad, badTasks)
    let calls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [{ slug: 'good', tasks: goodTasks }, { slug: 'bad', tasks: badTasks }] }),
      readEvidence: async (input) => { calls++; if (input.slug === 'bad') throw new Error('denied'); return readEvidenceIndex(input) },
    })
    const delivery = deliveryOf(result.projects[0].health)
    console.log('single-failure:', JSON.stringify({ calls, errors: result.errors, delivery }))
    check('single slug failure -> concrete slug, other slug still counted', () => {
      eq(calls, 2); eq(result.errors, [])
      eq(delivery.status, 'unknown'); ok(delivery.reason.includes('1 个项目读取失败（bad）')); ok(/声明产物 1 个：ok 1/.test(delivery.reason))
    })
  }
  {
    const { ws } = await fixture()
    await writeFile(join(ws, 'projects', 'demo', 'tasks.json'), JSON.stringify({ tasks: [] }))
    let calls = 0
    await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'w', tracker: true, path: ws }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => ({ projects: [{ slug: 'demo', tasks: [] }], errors: [{ slug: 'other', error: 'boom' }] }),
      readEvidence: async () => { calls++; return syntheticIndex({ ok: 0, missing: 0, invalidPath: 0, unreadable: 0, tooLarge: 0 }, { declared: 0 }) },
    })
    console.log('partial-ledger calls:', calls)
    check('partial ledger (errors + projects) reads only the readable slug, 1 call', () => eq(calls, 1))
  }
  {
    let calls = 0
    const result = await managementOverview({
      version: 'review', items: [], workspaces: [{ id: 'n' }],
      observe: async () => ({ summary: {}, sessions: [{ id: 's', loaded: true, recent: [] }] }),
      readLedger: async () => { throw new Error('not expected') },
      readEvidence: async () => { calls++; throw new Error('not expected') },
    })
    check('non-tracker still zero evidence IO', () => { eq(calls, 0); eq(result.projects[0].health.dimensions.length, 5) })
  }

  // ---------------------------------------------------------- dead field
  head('S5 facts.verified REMOVED / NO 未知项目 IN SOURCE')
  const srcFiles = await walkJs(SRC)
  const srcText = (await Promise.all(srcFiles.map(async path => ({ path, text: await readFile(path, 'utf8') }))))
  check('src has no facts.verified or .verified field read', () => {
    for (const row of srcText) {
      ok(!row.text.includes('facts.verified'), `${row.path} still has facts.verified`)
      ok(!/\.verified\b/.test(row.text), `${row.path} still reads .verified`)
    }
  })
  check('src has no 未知项目 placeholder', () => {
    for (const row of srcText) ok(!row.text.includes('未知项目'), `${row.path} still has 未知项目`)
  })
  const mgmtText = await readFile(join(SRC, 'management.js'), 'utf8')
  check('facts.verified assignment is gone (grep)', () => ok(!/facts\.verified\s*=/.test(mgmtText)))

  // ------------------------------------------------------- artifact time
  head('S6 ARTIFACT TIMESTAMPS <= MTIME (no 19:02 residue)')
  {
    const testsText = await readFile(TESTS_ARTIFACT, 'utf8')
    const implText = await readFile(IMPL_ARTIFACT, 'utf8')
    const testsStat = await stat(TESTS_ARTIFACT); const implStat = await stat(IMPL_ARTIFACT)
    const parse = text => [...text.matchAll(/2026-11-20T\d{2}:\d{2}:\d{2}(?:\.\d{3})?\+08:00/g)].map(match => match[0])
    const testsTimes = [...new Set(parse(testsText))]
    const implTimes = [...new Set(parse(implText))]
    console.log('tests-artifact:', JSON.stringify({ mtime: testsStat.mtime.toISOString(), size: testsStat.size, times: testsTimes, has1902: testsText.includes('19:02') }))
    console.log('impl-artifact:', JSON.stringify({ mtime: implStat.mtime.toISOString(), size: implStat.size, times: implTimes, has1902: implText.includes('19:02') }))
    check('tests-utf8: every internal timestamp <= mtime, no 19:02', () => {
      ok(!testsText.includes('19:02'))
      ok(testsTimes.length >= 1)
      for (const time of testsTimes) ok(Date.parse(time) <= testsStat.mtime.getTime() + 1, `${time} > ${testsStat.mtime.toISOString()}`)
      const start = /采集开始时间: ([0-9T:.+-]+)/.exec(testsText)?.[1]; const end = /采集结束时间: ([0-9T:.+-]+)/.exec(testsText)?.[1]
      ok(start && end, 'start/end lines present')
      ok(Date.parse(end) <= testsStat.mtime.getTime(), 'end <= mtime')
    })
    check('implementation.md: every internal timestamp <= mtime, no 19:02', () => {
      ok(!implText.includes('19:02'))
      ok(implTimes.length >= 1)
      for (const time of implTimes) ok(Date.parse(time) <= implStat.mtime.getTime(), `${time} > ${implStat.mtime.toISOString()}`)
      ok(/文档生成时点：\*\*2026-11-20T19:05:53\.330\+08:00\*\*/.test(implText))
      ok(implStat.mtime.getTime() > Date.parse('2026-11-20T19:05:53.330+08:00'))
    })
    check('tests artifact contains the 4 command exit codes and 11/115 results', () => {
      ok(/node --check src\\overview\.js/.test(testsText)); ok(/node --check src\\management\.js/.test(testsText))
      ok(/ℹ tests 11/.test(testsText)); ok(/ℹ pass 11/.test(testsText)); ok(/ℹ tests 115/.test(testsText)); ok(/ℹ pass 115/.test(testsText))
      eq((testsText.match(/--- exit code: 0 ---/g) ?? []).length, 4)
    })
  }

  // ------------------------------------------------------- real smoke
  head('S7 REAL LEDGER SMOKE: THREE SNAPSHOTS')
  const realTasksNow = JSON.parse(await readFile(TASKS_FILE, 'utf8')).tasks
  const currentIndex = await readEvidenceIndex({ workspacePath: WORKSPACE, slug: 'workbench-v06' })
  const currentLedger = { projects: [{ slug: 'workbench-v06', tasks: realTasksNow }] }
  const currentDelivery = deliveryOf(projectHealth({}, currentLedger, currentIndex))
  const currentReviews = realTasksNow.filter(task => task.review && typeof task.review.approved === 'boolean' && typeof task.review.reviewer === 'string' && task.review.reviewer.trim() && task.review.at).length
  console.log('now-index.summary:', JSON.stringify(currentIndex.summary))
  console.log('now-delivery:', JSON.stringify(currentDelivery))
  console.log('now-task-statuses:', JSON.stringify(realTasksNow.map(task => ({ id: task.id, status: task.status, artifacts: (task.artifacts ?? []).length, review: task.review ? task.review.approved : null }))))
  check('current submitted ledger: 5 declared tasks, 10/10 artifacts, observed', () => {
    eq(currentIndex.summary.tasks.total, 5)
    eq(currentIndex.summary.tasks.declared, 5)
    eq(currentIndex.summary.total, 10)
    eq(currentIndex.summary.ok, 10)
    eq(currentReviews, 4)
    eq(currentDelivery.status, 'observed')
    assertCountsInReason(currentDelivery, currentIndex.summary)
  })
  {
    // 19:01:30 snapshot: both HEALTH tasks exist but HEALTH-002 has not declared artifacts yet.
    const tasks = realTasksNow.map(task => task.id === 'V06-HEALTH-002' ? { ...task, artifacts: [] } : task)
    const index = await buildEvidenceIndex({ projectDir: V06, tasks })
    const delivery = deliveryOf(projectHealth({}, { projects: [{ slug: 'workbench-v06', tasks }] }, index))
    const reviews = tasks.filter(task => task.review && typeof task.review.approved === 'boolean' && task.review.reviewer?.trim() && task.review.at).length
    console.log('19:01:30-row:', JSON.stringify({ summary: index.summary, reviews, delivery }))
    check('author row "current measured 19:01:30": 5 tasks / 8 artifacts / 4 declared / 4 reviews / observed', () => {
      eq(index.summary.tasks.total, 5); eq(index.summary.total, 8); eq(index.summary.ok, 8); eq(index.summary.tasks.declared, 4); eq(reviews, 4)
      eq(delivery.status, 'observed'); assertCountsInReason(delivery, index.summary)
    })
  }
  {
    // Review-time snapshot: 4 tasks, HEALTH-001 declared, 3 approvals (HEALTH-001 pending).
    const tasks = realTasksNow.filter(task => task.id !== 'V06-HEALTH-002').map(task => task.id === 'V06-HEALTH-001' ? { ...task, review: null, review_history: [] } : task)
    const index = await buildEvidenceIndex({ projectDir: V06, tasks })
    const delivery = deliveryOf(projectHealth({}, { projects: [{ slug: 'workbench-v06', tasks }] }, index))
    const reviews = tasks.filter(task => task.review && typeof task.review.approved === 'boolean' && task.review.reviewer?.trim() && task.review.at).length
    console.log('review-time-row:', JSON.stringify({ summary: index.summary, reviews, delivery }))
    check('author row "review-time snapshot": 4 tasks / 8 / 8 / 4 declared / 3 reviews / observed', () => {
      eq(index.summary.tasks.total, 4); eq(index.summary.total, 8); eq(index.summary.tasks.declared, 4); eq(reviews, 3)
      eq(delivery.status, 'observed'); assertCountsInReason(delivery, index.summary)
    })
  }
  {
    // Pre-submission snapshot: HEALTH-001 artifacts empty, no HEALTH-002, only EVID approved.
    const tasks = realTasksNow.filter(task => task.id !== 'V06-HEALTH-002').map(task => {
      if (task.id === 'V06-HEALTH-001') return { ...task, artifacts: [], review: null, review_history: [] }
      if (task.id === 'V06-EVID-001') return task
      return { ...task, review: null, review_history: [] }
    })
    const index = await buildEvidenceIndex({ projectDir: V06, tasks })
    const delivery = deliveryOf(projectHealth({}, { projects: [{ slug: 'workbench-v06', tasks }] }, index))
    const reviews = tasks.filter(task => task.review && typeof task.review.approved === 'boolean' && task.review.reviewer?.trim() && task.review.at).length
    console.log('pre-submission-row:', JSON.stringify({ summary: index.summary, reviews, delivery }))
    check('author row "pre-submission": 4 tasks / 6 / 6 / 3 declared / 1 review / observed', () => {
      eq(index.summary.tasks.total, 4); eq(index.summary.total, 6); eq(index.summary.ok, 6); eq(index.summary.tasks.declared, 3); eq(reviews, 1)
      eq(delivery.status, 'observed'); assertCountsInReason(delivery, index.summary)
    })
  }

  // ------------------------------------------------------------- read-only
  head('S8 READ-ONLY / ARTIFACT STABILITY')
  const after = await snapshotTree(protectedFiles)
  const gitStatusAfter = git(['status', '--porcelain', '--', 'plugin/dsh-agent-team', '--', 'projects/workbench-v06/artifacts'])
  const artifactAfter = {
    tests: sha256(await readFile(TESTS_ARTIFACT, 'utf8')),
    impl: sha256(await readFile(IMPL_ARTIFACT, 'utf8')),
  }
  console.log('artifact hashes before:', JSON.stringify(artifactBefore))
  console.log('artifact hashes after :', JSON.stringify(artifactAfter))
  check('probe changed no protected file', () => eq(after, before))
  check('git status unchanged by the probe', () => eq(gitStatusAfter, gitStatusBefore))
  check('artifacts did not change during the probe run', () => eq(artifactAfter, artifactBefore))
  console.log(`tests sha256=${artifactAfter.tests} impl sha256=${artifactAfter.impl}`)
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
