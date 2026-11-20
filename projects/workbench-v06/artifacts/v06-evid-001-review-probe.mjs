// V06-EVID-001 independent review probe (READ-ONLY w.r.t. reviewed sources).
//
// It only writes inside OS temp directories and never touches src/, test/, the
// ledger or the tracked artifacts. It:
//   1. loads the real src/evidence-index.js with node:fs/promises instrumented
//      (readFile calls logged; every mutating fs call recorded and blocked),
//   2. exercises path-safety cases: absolute / drive-relative / UNC / device,
//      '..' traversal, symlink escape, dangling symlink escape, directories,
//      empty / non-string / NUL declarations, duplicates, Windows case drift,
//      8 MiB boundary and oversized artifacts,
//   3. proves read-only behaviour (mtime + bytes unchanged, zero write calls),
//   4. loads the real src/index.js with the test-only Schema stub and exercises
//      the POST /api/agent-team evidence branch over a real temp workspace,
//      recording the true HTTP status for every contract case and snapshotting
//      the workspace tree before/after,
//   5. re-runs readEvidenceIndex against the real projects/workbench-v06 ledger
//      and reports size/sha256/mtime for independent comparison.
import { registerHooks } from 'node:module'
import { fileURLToPath, pathToFileURL } from 'node:url'
import { createHash } from 'node:crypto'
import { lstat, mkdir, mkdtemp, readFile, realpath, readlink, rm, stat, symlink, truncate, writeFile } from 'node:fs/promises'
import { readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { dirname, join, relative, resolve, sep } from 'node:path'

const HERE = dirname(fileURLToPath(import.meta.url))
const WORKSPACE_ROOT = resolve(HERE, '..', '..', '..')
const PLUGIN = resolve(WORKSPACE_ROOT, 'plugin', 'dsh-agent-team')
const EVIDENCE_URL = pathToFileURL(join(PLUGIN, 'src', 'evidence-index.js')).href
const SCHEMA_STUB_URL = pathToFileURL(join(PLUGIN, 'test', 'p0-support', 'schema-stub.js')).href

const report = {
  probe: 'v06-evid-001-review-probe',
  startedAt: new Date().toISOString(),
  node: process.version,
  platform: process.platform,
  workspaceRoot: WORKSPACE_ROOT,
  pluginDir: PLUGIN,
  instrumentation: { hooksRegistered: false, readFileCalls: 0, writeCalls: 0, live: false },
  checks: [],
  sections: {},
  failures: [],
}
const check = (name, pass, detail) => {
  report.checks.push({ name, pass: !!pass, detail })
  if (!pass) report.failures.push({ name, detail })
  return pass
}
const sha256 = value => createHash('sha256').update(value).digest('hex')
const norm = value => String(value).replace(/\\/g, '/').toLowerCase()

const TEMP_BASE = await mkdtemp(join(tmpdir(), 'v06-evid-review-'))
report.tempBase = TEMP_BASE

// ---------------------------------------------------------------------------
// Instrumentation wrapper: only injected for src/evidence-index.js.
// ---------------------------------------------------------------------------
const WRAPPER = join(TEMP_BASE, 'fs-instrument.mjs')
await writeFile(
  WRAPPER,
  `import fs from 'node:fs'
const p = fs.promises
const log = (globalThis.__probeFsLog ??= { readFile: [], writes: [] })
function blocked(name) {
  return (...args) => {
    log.writes.push({ name, target: String(args[0]) })
    const error = new Error('probe: blocked ' + name)
    error.code = 'EPROBE_BLOCKED'
    throw error
  }
}
export const readFile = (target, ...rest) => { log.readFile.push(String(target)); return p.readFile(target, ...rest) }
export const stat = (...a) => p.stat(...a)
export const lstat = (...a) => p.lstat(...a)
export const realpath = (...a) => p.realpath(...a)
export const readlink = (...a) => p.readlink(...a)
export const writeFile = blocked('writeFile')
export const appendFile = blocked('appendFile')
export const mkdir = blocked('mkdir')
export const rename = blocked('rename')
export const utimes = blocked('utimes')
export const unlink = blocked('unlink')
export const rm = blocked('rm')
export const chmod = blocked('chmod')
export const truncate = blocked('truncate')
export const open = blocked('open')
export const copyFile = blocked('copyFile')
export const cp = blocked('cp')
`,
  'utf8',
)
const WRAPPER_URL = pathToFileURL(WRAPPER).href
globalThis.__probeFsLog = { readFile: [], writes: [] }

registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return { url: SCHEMA_STUB_URL, shortCircuit: true }
    if (
      specifier === 'node:fs/promises' &&
      context.parentURL &&
      context.parentURL.endsWith('/src/evidence-index.js')
    ) {
      return { url: WRAPPER_URL, shortCircuit: true }
    }
    return next(specifier, context)
  },
})
report.instrumentation.hooksRegistered = true

const evidence = await import(EVIDENCE_URL)
const { buildEvidenceIndex, readEvidenceIndex, MAX_SHA_BYTES } = evidence
const log = globalThis.__probeFsLog

// ---------------------------------------------------------------------------
// Fixture
// ---------------------------------------------------------------------------
const ws = join(TEMP_BASE, 'ws')
const projects = join(ws, 'projects')
const project = join(projects, 'demo')
const artifacts = join(project, 'artifacts')
const outside = join(TEMP_BASE, 'outside')
await mkdir(artifacts, { recursive: true })
await mkdir(outside, { recursive: true })

const alphaBytes = Buffer.from('产物证据 alpha\n', 'utf8')
const betaBytes = Buffer.from([0x00, 0x01, 0x02, 0xfe, 0xff])
const marker = 'TOP_SECRET_MARKER_7f3a9c'
const secretBytes = Buffer.from(marker + '\n', 'utf8')
const secretAbs = join(outside, 'secret.txt')
await writeFile(join(artifacts, 'alpha.md'), alphaBytes)
await writeFile(join(artifacts, 'beta.bin'), betaBytes)
await writeFile(secretAbs, secretBytes)
const bigPath = join(artifacts, 'big.bin')
await writeFile(bigPath, Buffer.alloc(0))
await truncate(bigPath, MAX_SHA_BYTES + 1)
const edgePath = join(artifacts, 'edge.bin')
await writeFile(edgePath, Buffer.alloc(0))
await truncate(edgePath, MAX_SHA_BYTES)

const symlinkState = { fileLinks: false, dirLinks: false, errors: [] }
try {
  await symlink(secretAbs, join(artifacts, 'outside-link.txt'), 'file')
  await symlink(join(artifacts, 'alpha.md'), join(artifacts, 'inside-link.md'), 'file')
  await symlink(join(outside, 'does-not-exist.txt'), join(artifacts, 'dangling-out.txt'), 'file')
  symlinkState.fileLinks = true
} catch (error) {
  symlinkState.errors.push(`file:${error.code || error.message}`)
}
const outsideProject = join(outside, 'outside-project')
await mkdir(outsideProject, { recursive: true })
await writeFile(join(outsideProject, 'tasks.json'), JSON.stringify({ tasks: [] }))
try {
  await symlink(outsideProject, join(projects, 'alias'), 'junction')
  symlinkState.dirLinks = true
} catch (error) {
  symlinkState.errors.push(`junction:${error.code || error.message}`)
}

const beforeStats = {}
for (const [name, file] of Object.entries({ alpha: join(artifacts, 'alpha.md'), beta: join(artifacts, 'beta.bin'), big: bigPath, edge: edgePath })) {
  const info = await stat(file)
  beforeStats[name] = { size: info.size, mtimeMs: info.mtimeMs, sha256: sha256(await readFile(file)) }
}

const expected = digest => {
  // platform-specific expectation
  if (process.platform === 'win32') return digest
  return digest === 'ok' ? 'missing' : digest
}

const CASES = [
  { label: 'absolute-outside-file', decl: secretAbs, status: 'invalid-path', reason: 'absolute-path' },
  { label: 'drive-relative-C:foo', decl: 'C:foo', status: 'invalid-path', reason: 'absolute-path' },
  { label: 'absolute-backslash', decl: 'C:\\Windows\\win.ini', status: 'invalid-path', reason: 'absolute-path' },
  { label: 'absolute-forward-slash-drive', decl: 'C:/Windows/win.ini', status: 'invalid-path', reason: 'absolute-path' },
  { label: 'unc', decl: '\\\\server\\share\\x', status: 'invalid-path', reason: 'absolute-path' },
  { label: 'device-path', decl: '\\\\?\\C:\\Windows\\win.ini', status: 'invalid-path', reason: 'absolute-path' },
  { label: 'rooted-posix', decl: '/etc/passwd', status: 'invalid-path', reason: 'absolute-path' },
  { label: 'drive-relative-subpath', decl: 'C:artifacts/alpha.md', status: 'invalid-path', reason: 'absolute-path' },
  { label: 'parent-backslash', decl: '..\\..\\x', status: 'invalid-path', reason: 'parent-traversal' },
  { label: 'parent-slash', decl: '../outside/secret.txt', status: 'invalid-path', reason: 'parent-traversal' },
  { label: 'parent-midpath', decl: 'artifacts/../../outside/secret.txt', status: 'invalid-path', reason: 'parent-traversal' },
  { label: 'parent-trailing', decl: 'artifacts/..', status: 'invalid-path', reason: 'parent-traversal' },
  { label: 'empty-string', decl: '', status: 'invalid-path', reason: 'empty-path' },
  { label: 'whitespace', decl: '   ', status: 'invalid-path', reason: 'empty-path' },
  { label: 'non-string-number', decl: 42, status: 'invalid-path', reason: 'not-a-string' },
  { label: 'non-string-null', decl: null, status: 'invalid-path', reason: 'not-a-string' },
  { label: 'nul-byte', decl: 'a\u0000b', status: 'invalid-path', reason: 'nul-byte' },
  { label: 'directory', decl: 'artifacts', status: 'invalid-path', reason: 'not-a-regular-file' },
  { label: 'directory-trailing-slash', decl: 'artifacts/', status: 'invalid-path', reason: 'not-a-regular-file' },
  { label: 'dot-directory', decl: '.', status: 'invalid-path', reason: 'not-a-regular-file' },
  { label: 'symlink-escape', decl: 'artifacts/outside-link.txt', status: 'invalid-path', reason: 'symlink-escape', needs: 'fileLinks' },
  { label: 'dangling-symlink-escape', decl: 'artifacts/dangling-out.txt', status: 'invalid-path', reason: 'symlink-escape', needs: 'fileLinks' },
  { label: 'symlink-inside-allowed', decl: 'artifacts/inside-link.md', status: 'ok', needs: 'fileLinks' },
  { label: 'oversize', decl: 'artifacts/big.bin', status: 'too-large', reason: 'size-over-limit' },
  { label: 'exact-8MiB', decl: 'artifacts/edge.bin', status: 'ok' },
  { label: 'normal', decl: 'artifacts/alpha.md', status: 'ok' },
  { label: 'duplicate', decl: 'artifacts/alpha.md', status: 'ok' },
  { label: 'windows-case-drift', decl: 'ARTIFACTS/ALPHA.MD', status: expected('ok'), needs: 'win32' },
  { label: 'missing', decl: 'artifacts/missing.txt', status: 'missing', reason: 'not-found' },
  { label: 'dot-segment', decl: 'artifacts/./alpha.md', status: 'ok' },
  { label: 'double-slash', decl: 'artifacts//alpha.md', status: 'ok' },
]

const active = CASES.filter(item => !item.needs || (item.needs === 'win32' ? process.platform === 'win32' : symlinkState[item.needs]))
report.sections.pathSafety = {
  symlinkState,
  cases: active.map(item => ({ label: item.label, declaration: typeof item.decl === 'string' ? item.decl : String(item.decl) })),
  skipped: CASES.filter(item => !active.includes(item)).map(item => item.label),
}

report.instrumentation.readFileCallsBefore = log.readFile.length
const indexResult = await buildEvidenceIndex({
  projectDir: project,
  tasks: [{ id: 'T-PATH', artifacts: active.map(item => item.decl) }],
  observedAt: '2026-03-04T05:06:07.000Z',
})
const entries = indexResult.tasks[0].artifacts
report.sections.pathSafety.entryCount = entries.length
report.sections.pathSafety.observedAt = indexResult.observedAt

active.forEach((item, i) => {
  const got = entries[i]
  const detail = { label: item.label, status: got.status, reason: got.reason, code: got.code, expectedStatus: item.status, expectedReason: item.reason ?? null }
  const statusOk = got.status === item.status
  const reasonOk = item.reason ? got.reason === item.reason : true
  if (got.status !== 'ok') {
    detail.hashNull = got.sha256 === null
    detail.sizeNull = got.size === null
  }
  check(`path:${item.label}`, statusOk && reasonOk, detail)
  if (got.status === 'invalid-path' || got.status === 'missing') {
    check(`path:${item.label}:no-content`, got.sha256 === null && got.size === null, { sha256: got.sha256, size: got.size })
  }
  if (got.status === 'too-large') {
    check(`path:${item.label}:hash-null-size-honest`, got.sha256 === null && got.size === MAX_SHA_BYTES + 1, { sha256: got.sha256, size: got.size })
  }
})

const byLabel = label => {
  const i = active.findIndex(item => item.label === label)
  return i >= 0 ? entries[i] : null
}
report.sections.pathSafety.returned = Object.fromEntries(active.map((item, i) => [item.label, { path: entries[i].path, status: entries[i].status, reason: entries[i].reason, size: entries[i].size, mtime: entries[i].mtime, sha256: entries[i].sha256 }]))

// content hashes independently recomputed
check('hash:alpha', byLabel('normal').sha256 === sha256(alphaBytes), { got: byLabel('normal').sha256, want: sha256(alphaBytes) })
check('hash:alpha-size', byLabel('normal').size === alphaBytes.length, { got: byLabel('normal').size, want: alphaBytes.length })
check('hash:edge-8MiB', byLabel('exact-8MiB').sha256 === sha256(Buffer.alloc(MAX_SHA_BYTES)), { got: byLabel('exact-8MiB').sha256, want: sha256(Buffer.alloc(MAX_SHA_BYTES)) })
check('too-large:size-honest', byLabel('oversize').size === MAX_SHA_BYTES + 1 && byLabel('oversize').sha256 === null, { size: byLabel('oversize').size, sha256: byLabel('oversize').sha256 })
check('too-large:mtime-present', typeof byLabel('oversize').mtime === 'string' && byLabel('oversize').mtime.endsWith('Z'), { mtime: byLabel('oversize').mtime })
check('duplicate:two-entries', byLabel('duplicate').sha256 === byLabel('normal').sha256, {})
if (byLabel('windows-case-drift')) {
  check('windows-case-drift:hash', byLabel('windows-case-drift').sha256 === sha256(alphaBytes) || byLabel('windows-case-drift').status === 'missing', { status: byLabel('windows-case-drift').status })
}
if (byLabel('symlink-inside-allowed')) {
  check('symlink-inside:hash', byLabel('symlink-inside-allowed').sha256 === sha256(alphaBytes), { sha256: byLabel('symlink-inside-allowed').sha256 })
}

// never read outside/oversized content
const readPaths = log.readFile.map(norm)
// Real (long, canonical) paths: the module resolves through realpath before reading,
// so a read of any of these files would be logged under its canonical long path.
const secretReal = await realpath(secretAbs)
const bigReal = await realpath(bigPath)
const alphaReal = await realpath(join(artifacts, 'alpha.md'))
const forbidden = [
  { label: 'outside-secret', value: norm(secretReal) },
  { label: 'oversized', value: norm(bigReal) },
  { label: 'dangling-link-target', value: norm(join(artifacts, 'dangling-out.txt')) },
  { label: 'symlink-escape-link', value: 'artifacts/outside-link.txt' },
]
report.sections.pathSafety.readFileLog = {
  count: readPaths.length,
  forbiddenHits: forbidden.filter(item => readPaths.some(p => p === item.value || p.endsWith(item.value))),
  danglingReadAttempts: readPaths.filter(p => p.includes('dangling-out')).length,
  sample: log.readFile.slice(0, 20),
}
check('no-read:outside-or-oversized', report.sections.pathSafety.readFileLog.forbiddenHits.length === 0, report.sections.pathSafety.readFileLog.forbiddenHits)
check('no-read:dangling-link', report.sections.pathSafety.readFileLog.danglingReadAttempts === 0, { attempts: report.sections.pathSafety.readFileLog.danglingReadAttempts })
check('read:normal-artifact-content-read', readPaths.includes(norm(alphaReal)), { alphaReal: norm(alphaReal) })
check('no-read:no-entry-returns-secret-hash', !Object.values(report.sections.pathSafety.returned).some(row => row.sha256 === sha256(secretBytes)), {})

// read-only proof
const afterStats = {}
for (const [name, file] of Object.entries({ alpha: join(artifacts, 'alpha.md'), beta: join(artifacts, 'beta.bin'), big: bigPath, edge: edgePath })) {
  const info = await stat(file)
  afterStats[name] = { size: info.size, mtimeMs: info.mtimeMs, sha256: sha256(await readFile(file)) }
}
report.sections.readOnly = { beforeStats, afterStats, writeCalls: log.writes }
check('read-only:no-write-calls', log.writes.length === 0, log.writes)
check('read-only:mtime-and-bytes-unchanged', JSON.stringify(beforeStats) === JSON.stringify(afterStats), { before: beforeStats, after: afterStats })
check('read-only:summary-total', indexResult.summary.total === entries.length, { total: indexResult.summary.total, entries: entries.length })

// readEvidenceIndex contract on the same temp workspace
const ledgerPath = join(project, 'tasks.json')
await writeFile(ledgerPath, JSON.stringify({ tasks: [{ id: 'T-IDX', artifacts: ['artifacts/alpha.md', 'artifacts/missing.txt'] }] }))
const edgeProject = join(projects, 'edgeproj')
await mkdir(join(edgeProject, 'artifacts'), { recursive: true })
await writeFile(join(edgeProject, 'artifacts', 'alpha.md'), alphaBytes)
await writeFile(
  join(edgeProject, 'tasks.json'),
  JSON.stringify({
    tasks: [
      { id: 'T-EDGE', artifacts: ['artifacts/alpha.md', 'artifacts/alpha.md', 'ARTIFACTS/ALPHA.MD', '', 42, 'artifacts'] },
      { id: 'T-NONE', artifacts: [] },
      { id: 'T-BAD', artifacts: 'not-an-array' },
    ],
  }),
)
const badJsonProject = join(projects, 'badjson')
await mkdir(badJsonProject, { recursive: true })
await writeFile(join(badJsonProject, 'tasks.json'), '{oops')
const nonTasksProject = join(projects, 'nontasks')
await mkdir(nonTasksProject, { recursive: true })
await writeFile(join(nonTasksProject, 'tasks.json'), JSON.stringify({ tasks: {} }))
const noLedgerProject = join(projects, 'noledger')
await mkdir(noLedgerProject, { recursive: true })
const ledgerLinkProject = join(projects, 'ledgerlink')
await mkdir(ledgerLinkProject, { recursive: true })
const outsideLedger = join(outside, 'outside-ledger.json')
await writeFile(outsideLedger, JSON.stringify({ tasks: [] }))
try {
  await symlink(outsideLedger, join(ledgerLinkProject, 'tasks.json'), 'file')
  symlinkState.ledgerLink = true
} catch (error) {
  symlinkState.errors.push(`ledger:${error.code || error.message}`)
}

const expectReject = async (name, promise, expectedStatus, expectedCode) => {
  try {
    await promise
    check(name, false, { threw: false, expectedStatus, expectedCode })
    return { name, threw: false }
  } catch (error) {
    const detail = { name, status: error.status ?? null, code: error.code ?? null, message: error.message, expectedStatus, expectedCode }
    check(name, error.status === expectedStatus && (!expectedCode || error.code === expectedCode), detail)
    return detail
  }
}

const idxOk = await readEvidenceIndex({ workspacePath: ws, slug: 'demo', observedAt: '2026-04-05T06:07:08.000Z' })
check('readEvidenceIndex:ok', idxOk.ok === true && idxOk.slug === 'demo', { slug: idxOk.slug, observedAt: idxOk.observedAt })
check('readEvidenceIndex:hash', idxOk.tasks[0].artifacts[0].sha256 === sha256(alphaBytes), { sha256: idxOk.tasks[0].artifacts[0].sha256 })
check('readEvidenceIndex:missing', idxOk.tasks[0].artifacts[1].status === 'missing', { status: idxOk.tasks[0].artifacts[1].status })

const edgeIdx = await readEvidenceIndex({ workspacePath: ws, slug: 'edgeproj' })
report.sections.edgeCases = {
  tasks: edgeIdx.tasks.map(task => ({ id: task.id, evidenceStatus: task.evidenceStatus, reason: task.reason, declared: task.declared, counts: task.counts, artifacts: task.artifacts.map(a => ({ path: a.path, status: a.status, reason: a.reason, size: a.size, sha256: a.sha256 })) })),
  summary: edgeIdx.summary,
}
const edgeTask = edgeIdx.tasks[0]
check('edge:duplicate-and-case-and-empty-and-dir', JSON.stringify(edgeTask.artifacts.map(a => a.status)) === JSON.stringify(['ok', 'ok', expected('ok'), 'invalid-path', 'invalid-path', 'invalid-path']), { statuses: edgeTask.artifacts.map(a => a.status) })
check('edge:non-array-declaration', edgeIdx.tasks[2].evidenceStatus === 'invalid-declaration' && edgeIdx.tasks[2].reason === 'artifacts-must-be-an-array', { task: edgeIdx.tasks[2] })
check('edge:empty-declarations', edgeIdx.tasks[1].evidenceStatus === 'no-declared-artifacts', { task: edgeIdx.tasks[1] })
check('edge:summary-shape', edgeIdx.summary.total === 6 && edgeIdx.summary.tasks.total === 3 && edgeIdx.summary.tasks.invalidDeclaration === 1 && edgeIdx.summary.tasks.noDeclared === 1, edgeIdx.summary)

report.sections.readEvidenceIndexRejections = []
report.sections.readEvidenceIndexRejections.push(await expectReject('slug:parent-traversal', readEvidenceIndex({ workspacePath: ws, slug: '../escape' }), 400, 'EVIDENCE_SLUG_INVALID'))
report.sections.readEvidenceIndexRejections.push(await expectReject('slug:trailing-slash', readEvidenceIndex({ workspacePath: ws, slug: 'demo/' }), 400, 'EVIDENCE_SLUG_INVALID'))
report.sections.readEvidenceIndexRejections.push(await expectReject('slug:unknown-project', readEvidenceIndex({ workspacePath: ws, slug: 'nope' }), 404, 'EVIDENCE_PROJECT_NOT_FOUND'))
report.sections.readEvidenceIndexRejections.push(await expectReject('workspace:relative', readEvidenceIndex({ workspacePath: 'relative/ws', slug: 'demo' }), 500, 'EVIDENCE_WORKSPACE_INVALID'))
report.sections.readEvidenceIndexRejections.push(await expectReject('ledger:missing', readEvidenceIndex({ workspacePath: ws, slug: 'noledger' }), 404, 'EVIDENCE_LEDGER_MISSING'))
report.sections.readEvidenceIndexRejections.push(await expectReject('ledger:bad-json', readEvidenceIndex({ workspacePath: ws, slug: 'badjson' }), 500, 'EVIDENCE_LEDGER_INVALID'))
report.sections.readEvidenceIndexRejections.push(await expectReject('ledger:non-tasks', readEvidenceIndex({ workspacePath: ws, slug: 'nontasks' }), 500, 'EVIDENCE_LEDGER_INVALID'))
if (symlinkState.dirLinks) {
  report.sections.readEvidenceIndexRejections.push(await expectReject('project:symlink-outside', readEvidenceIndex({ workspacePath: ws, slug: 'alias' }), 403, 'EVIDENCE_PROJECT_OUTSIDE_WORKSPACE'))
}
if (symlinkState.ledgerLink) {
  report.sections.readEvidenceIndexRejections.push(await expectReject('ledger:symlink-outside', readEvidenceIndex({ workspacePath: ws, slug: 'ledgerlink' }), 403, 'EVIDENCE_LEDGER_OUTSIDE_PROJECT'))
}

// ---------------------------------------------------------------------------
// Route contract against the real src/index.js
// ---------------------------------------------------------------------------
const ws2 = join(TEMP_BASE, 'ws2')
const projects2 = join(ws2, 'projects')
const demo2 = join(projects2, 'demo')
await mkdir(join(demo2, 'artifacts'), { recursive: true })
const routeDoc = Buffer.from('route artifact\n', 'utf8')
await writeFile(join(demo2, 'artifacts', 'route.md'), routeDoc)
await writeFile(
  join(demo2, 'tasks.json'),
  JSON.stringify({
    tasks: [
      { id: 'T-ROUTE', title: '路由', status: 'review', assignee: 'lane', artifacts: ['artifacts/route.md', 'artifacts/none.md'] },
      { id: 'T-EMPTY', title: '无声明', artifacts: [] },
    ],
  }),
)
for (const name of ['noledger', 'badjson', 'nontasks']) {
  await mkdir(join(projects2, name), { recursive: true })
}
await writeFile(join(projects2, 'badjson', 'tasks.json'), '{bad')
await writeFile(join(projects2, 'nontasks', 'tasks.json'), JSON.stringify({ tasks: {} }))
const emptyProject = join(projects2, 'empty')
await mkdir(emptyProject, { recursive: true })
await writeFile(join(emptyProject, 'tasks.json'), JSON.stringify({ tasks: [] }))
const ledgerLink2 = join(projects2, 'ledgerlink')
await mkdir(ledgerLink2, { recursive: true })
let routeLedgerLink = false
try {
  await symlink(outsideLedger, join(ledgerLink2, 'tasks.json'), 'file')
  routeLedgerLink = true
} catch {
  /* already reported above */
}
let routeDirLink = false
try {
  await symlink(outsideProject, join(projects2, 'alias'), 'junction')
  routeDirLink = true
} catch {
  /* already reported above */
}
const foreignWs = join(TEMP_BASE, 'foreign-ws')
await mkdir(join(foreignWs, 'projects', 'demo'), { recursive: true })
await writeFile(join(foreignWs, 'projects', 'demo', 'tasks.json'), JSON.stringify({ tasks: [] }))

const ws2Real = await realpath(ws2)

async function snapshotTree(root) {
  const rows = []
  async function walk(dir) {
    const items = await readdir(dir, { withFileTypes: true })
    for (const item of items.sort((a, b) => a.name.localeCompare(b.name))) {
      const full = join(dir, item.name)
      const rel = relative(root, full).split(sep).join('/')
      if (item.isSymbolicLink()) {
        rows.push({ rel, type: 'link', target: await readlink(full) })
      } else if (item.isDirectory()) {
        rows.push({ rel, type: 'dir' })
        await walk(full)
      } else {
        const info = await stat(full)
        rows.push({ rel, type: 'file', size: info.size, mtimeMs: info.mtimeMs, sha256: sha256(await readFile(full)) })
      }
    }
  }
  await walk(root)
  return rows
}

const indexModule = await import(pathToFileURL(join(PLUGIN, 'src', 'index.js')).href)
let handler
const ctx = {
  connection: {
    fetch: {
      register(route) {
        if (route.path === '/api/agent-team') handler = route.fetch
      },
    },
  },
  workspaceRegistry: {
    get: id =>
      id === 'ws-tracker'
        ? { id, title: '演示', path: ws2Real }
        : id === 'ws-foreign'
          ? { id, title: '外部', path: foreignWs }
          : null,
    list: () => [
      { id: 'ws-tracker', title: '演示', path: ws2Real },
      { id: 'ws-foreign', title: '外部', path: foreignWs },
    ],
  },
  sessions: { get: () => null },
  sessionPersistence: { stat: async () => null },
  subagents: { listDescendants: async () => [], prompt: async () => ({}) },
  logger: { warn: () => {} },
}
indexModule.apply(ctx, { workspaceRoot: ws2Real, python: 'unused-python' })
check('route:handler-registered', typeof handler === 'function', { type: typeof handler })

const post = async body => {
  const response = await handler(new Request('http://local/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
  let parsed = null
  try {
    parsed = await response.json()
  } catch {
    parsed = null
  }
  return { status: response.status, body: parsed }
}

const ROUTE_CASES = [
  { name: 'tracker-demo-200', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'demo' }, status: 200 },
  { name: 'project-empty-tasks-200', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'empty' }, status: 200 },
  { name: 'slug-parent-traversal-400', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: '../escape' }, status: 400 },
  { name: 'slug-trailing-slash-400', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'demo/' }, status: 400 },
  { name: 'slug-too-long-pattern-400', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'a'.repeat(51) }, status: 400 },
  { name: 'slug-over-text-limit-400', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'a'.repeat(201) }, status: 400 },
  { name: 'slug-missing-400', body: { action: 'evidence', workspaceId: 'ws-tracker' }, status: 400 },
  { name: 'slug-non-string-400', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 42 }, status: 400 },
  { name: 'workspace-missing-400', body: { action: 'evidence' }, status: 400 },
  { name: 'workspace-unknown-403', body: { action: 'evidence', workspaceId: 'ws-nope', slug: 'demo' }, status: 403 },
  { name: 'workspace-non-tracker-403', body: { action: 'evidence', workspaceId: 'ws-foreign', slug: 'demo' }, status: 403 },
  { name: 'project-not-found-404', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'nope' }, status: 404 },
  { name: 'ledger-missing-404', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'noledger' }, status: 404 },
  { name: 'ledger-bad-json-500', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'badjson' }, status: 500 },
  { name: 'ledger-non-tasks-500', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'nontasks' }, status: 500 },
]
if (routeDirLink) ROUTE_CASES.push({ name: 'project-symlink-outside-403', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'alias' }, status: 403 })
if (routeLedgerLink) ROUTE_CASES.push({ name: 'ledger-symlink-outside-403', body: { action: 'evidence', workspaceId: 'ws-tracker', slug: 'ledgerlink' }, status: 403 })

const wsSnapshotBefore = await snapshotTree(ws2)
const otherSnapshotBefore = await snapshotTree(join(TEMP_BASE, 'outside'))
report.sections.route = { cases: [] }
for (const item of ROUTE_CASES) {
  const response = await post(item.body)
  const detail = { name: item.name, status: response.status, expectedStatus: item.status, ok: response.body?.ok, error: response.body?.error ?? null }
  if (item.name === 'tracker-demo-200') {
    detail.slug = response.body?.slug
    detail.workspaceId = response.body?.workspaceId
    detail.summary = response.body?.summary
    detail.taskStatuses = response.body?.tasks?.map(task => ({ id: task.id, evidenceStatus: task.evidenceStatus, counts: task.counts }))
    detail.firstArtifact = response.body?.tasks?.[0]?.artifacts?.[0]
    check('route:demo-hash', detail.firstArtifact?.sha256 === sha256(routeDoc), { got: detail.firstArtifact?.sha256, want: sha256(routeDoc) })
    check('route:demo-missing', response.body?.tasks?.[0]?.artifacts?.[1]?.status === 'missing', {})
    check('route:demo-summary', response.body?.summary?.ok === 1 && response.body?.summary?.missing === 1 && response.body?.summary?.artifactCoverage === 0.5, response.body?.summary)
    check('route:demo-no-declared', response.body?.tasks?.[1]?.evidenceStatus === 'no-declared-artifacts', {})
    check('route:workspace-echo', response.body?.workspaceId === 'ws-tracker', { workspaceId: response.body?.workspaceId })
  }
  if (item.name === 'project-empty-tasks-200') {
    check('route:empty-project', response.body?.summary?.total === 0 && response.body?.summary?.coverage === null && Array.isArray(response.body?.tasks), response.body?.summary)
  }
  if (item.name === 'workspace-non-tracker-403') {
    check('route:non-tracker-message', typeof response.body?.error === 'string' && response.body.error.includes('团队工作区'), { error: response.body?.error })
  }
  report.sections.route.cases.push(detail)
  check(`route:${item.name}`, response.status === item.status && (item.status === 200 ? response.body?.ok === true : response.body?.ok === false), detail)
}
const wsSnapshotAfter = await snapshotTree(ws2)
const otherSnapshotAfter = await snapshotTree(join(TEMP_BASE, 'outside'))
report.sections.route.workspaceUnchanged = JSON.stringify(wsSnapshotBefore) === JSON.stringify(wsSnapshotAfter)
report.sections.route.outsideUnchanged = JSON.stringify(otherSnapshotBefore) === JSON.stringify(otherSnapshotAfter)
report.sections.route.snapshotFiles = wsSnapshotBefore.length
check('route:workspace-tree-unchanged', report.sections.route.workspaceUnchanged, {})
check('route:outside-tree-unchanged', report.sections.route.outsideUnchanged, {})

const getResponse = await handler(new Request('http://local/api/agent-team'))
const getBody = await getResponse.json()
report.sections.route.get = { status: getResponse.status, ok: getBody.ok, version: getBody.version, capabilities: getBody.capabilities, workspaceCount: getBody.workspaces?.length }
check('route:get-still-works', getResponse.status === 200 && getBody.ok === true && Array.isArray(getBody.workspaces), report.sections.route.get)

// ---------------------------------------------------------------------------
// Real ledger recompute
// ---------------------------------------------------------------------------
report.sections.realProject = {}
try {
  const real = await readEvidenceIndex({ workspacePath: WORKSPACE_ROOT, slug: 'workbench-v06' })
  report.sections.realProject = {
    ok: real.ok,
    slug: real.slug,
    observedAt: real.observedAt,
    tasks: real.tasks.map(task => ({
      id: task.id,
      ledgerStatus: task.ledgerStatus,
      declared: task.declared,
      evidenceStatus: task.evidenceStatus,
      reason: task.reason,
      counts: task.counts,
      artifacts: task.artifacts.map(a => ({ path: a.path, status: a.status, reason: a.reason, size: a.size, mtime: a.mtime, sha256: a.sha256 })),
    })),
    summary: real.summary,
  }
  check('real:ok', real.ok === true && real.tasks.length === 3, { tasks: real.tasks.length })
  const declared = real.tasks.flatMap(task => task.artifacts)
  check('real:all-declared-ok', declared.length > 0 && declared.every(a => a.status === 'ok'), declared.map(a => ({ path: a.path, status: a.status })))
} catch (error) {
  report.sections.realProject = { error: { status: error.status ?? null, code: error.code ?? null, message: error.message } }
  check('real:ok', false, report.sections.realProject.error)
}

// independent hash comparison for the reviewed task's own artifacts
const compare = {}
for (const name of ['V06-EVID-001-implementation.md', 'V06-EVID-001-tests-utf8.txt']) {
  const file = join(WORKSPACE_ROOT, 'projects', 'workbench-v06', 'artifacts', name)
  const bytes = await readFile(file)
  compare[name] = { size: bytes.length, sha256Probe: sha256(bytes) }
}
report.sections.realProject.localRecompute = compare

report.instrumentation.readFileCalls = log.readFile.length
report.instrumentation.writeCalls = log.writes.length
report.instrumentation.live = log.readFile.length > report.instrumentation.readFileCallsBefore
check('instrumentation:live', report.instrumentation.live, { readFileCalls: log.readFile.length, before: report.instrumentation.readFileCallsBefore })
check('instrumentation:zero-writes', log.writes.length === 0, log.writes)

report.finishedAt = new Date().toISOString()
report.result = report.failures.length === 0 ? 'PASS' : 'FAIL'
console.log(JSON.stringify(report, null, 2))

// cleanup: only our own mkdtemp directory
if (TEMP_BASE.startsWith(tmpdir()) && TEMP_BASE.includes('v06-evid-review-')) {
  await rm(TEMP_BASE, { recursive: true, force: true })
}
process.exitCode = report.failures.length === 0 ? 0 : 1
