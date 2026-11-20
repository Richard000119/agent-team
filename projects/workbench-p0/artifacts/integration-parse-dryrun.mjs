// INTEGRATE-001: parse the npm pack --dry-run --json output from the evidence log,
// assert the expected / excluded file sets, and emit the manifest rows.
// Usage: node integration-parse-dryrun.mjs <logFile> <outJson>
import { readFileSync, writeFileSync } from 'node:fs'

const [logFile, outJson] = process.argv.slice(2)
const log = readFileSync(logFile, 'utf8')

// Find every "## STEP <label>" block and take the stdout section of each.
const stepRe = /^## STEP (.+)$/gm
const blocks = []
let m
while ((m = stepRe.exec(log)) !== null) {
  const start = m.index
  const next = log.indexOf('\n## STEP ', start + 1)
  blocks.push({ label: m[1], body: log.slice(start, next === -1 ? log.length : next) })
}
let dry = null
for (const b of blocks) {
  const so = '--- stdout (verbatim) ---'
  const se = '--- stderr (verbatim) ---'
  const i = b.body.indexOf(so)
  if (i < 0) continue
  const out = b.body.slice(i + so.length, b.body.indexOf(se, i) === -1 ? undefined : b.body.indexOf(se, i))
  if (out.trimStart().startsWith('[')) {
    try {
      const parsed = JSON.parse(out.trim())
      if (parsed && parsed[0] && parsed[0].files) dry = { step: b.label, parsed }
    } catch (e) {
      process.stderr.write(`step "${b.label}" looked like JSON but failed to parse: ${e.message}\n`)
    }
  }
}
if (!dry) {
  process.stderr.write('FATAL: could not locate npm pack --dry-run --json stdout in the log\n')
  process.exit(3)
}

const meta = dry.parsed[0]
const paths = meta.files.map((f) => f.path)

const REQUIRED = [
  'package.json',
  'README.md',
  'LICENSE',
  'cordis.patch.yml',
  'lib/client.js',
  'src/bridge.py',
  'src/p0-read.py',
  'src/p0-store.py',
  'src/index.js',
  'src/client.js',
  'src/core.js',
  'src/attention.js',
  'src/management.js',
  'src/manager-store.js',
  'src/model-dispatch-adapter.js',
  'src/model-dispatch-api.js',
  'src/model-dispatch-store.js',
  'src/observe.js',
  'src/overview.js',
  'src/p0-adapter.js',
  'src/p0-api.js',
  'src/p0-contract.js',
  'src/p0-store.js',
]
// Every src/*.js in the working tree must be present.
const ALL_SRC_JS = [
  'attention.js', 'client.js', 'core.js', 'index.js', 'management.js',
  'manager-store.js', 'model-dispatch-adapter.js', 'model-dispatch-api.js',
  'model-dispatch-store.js', 'observe.js', 'overview.js', 'p0-adapter.js',
  'p0-api.js', 'p0-contract.js', 'p0-store.js',
]
const ALL_SRC_PY = ['bridge.py', 'p0-read.py', 'p0-store.py']

const requiredAll = [...REQUIRED, ...ALL_SRC_JS.map((f) => `src/${f}`), ...ALL_SRC_PY.map((f) => `src/${f}`)]
const missing = [...new Set(requiredAll)].filter((p) => !paths.includes(p))

// Exclusion rules
const EXCLUSION_RULES = [
  { id: 'test-dir', desc: 'test/ directory and test files', test: (p) => p === 'test' || p.startsWith('test/') },
  { id: 'node_modules', desc: 'node_modules/', test: (p) => p === 'node_modules' || p.startsWith('node_modules/') },
  { id: 'projects-dir', desc: 'projects/', test: (p) => p === 'projects' || p.startsWith('projects/') },
  { id: 'reports-dir', desc: 'reports/', test: (p) => p === 'reports' || p.startsWith('reports/') },
  { id: 'artifacts-dir', desc: 'artifacts/', test: (p) => p === 'artifacts' || p.startsWith('artifacts/') },
  { id: 'probe-mjs', desc: 'probe / diagnostic *.mjs scripts', test: (p) => p.endsWith('.mjs') },
  { id: 'pycache', desc: '__pycache__/ directories', test: (p) => p === '__pycache__' || p.includes('/__pycache__/') || p.startsWith('__pycache__/') },
  { id: 'pyc', desc: '*.pyc byte-code files', test: (p) => p.endsWith('.pyc') },
  { id: 'tgz', desc: '*.tgz tarballs', test: (p) => p.endsWith('.tgz') },
  { id: 'scripts-dir', desc: 'scripts/ (build tool, not runtime)', test: (p) => p === 'scripts' || p.startsWith('scripts/') },
  { id: 'py-not-in-src', desc: '*.py outside src/', test: (p) => p.endsWith('.py') && !p.startsWith('src/') },
]
const exclusions = EXCLUSION_RULES.map((r) => ({
  id: r.id,
  description: r.desc,
  hits: paths.filter(r.test),
}))
const violations = exclusions.filter((e) => e.hits.length > 0)

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  source: 'npm.cmd pack --dry-run --json --ignore-scripts',
  step_label: dry.step,
  package_id: meta.id,
  name: meta.name,
  version: meta.version,
  filename: meta.filename,
  size: meta.size,
  unpackedSize: meta.unpackedSize,
  shasum: meta.shasum,
  integrity: meta.integrity,
  entryCount: meta.entryCount,
  bundled: meta.bundled,
  entry_count_matches: meta.entryCount === meta.files.length,
  file_paths: paths,
  missing_required: missing,
  exclusions,
  exclusion_violations: violations,
  verdict:
    missing.length === 0 && violations.length === 0 && meta.entryCount === meta.files.length
      ? 'PASS: dry-run file list contains every runtime-necessary file and no excluded path'
      : 'FAIL',
}
const PASS = out.verdict.startsWith('PASS')
writeFileSync(outJson, JSON.stringify(out, null, 2) + '\n', { encoding: 'utf8' })
process.stdout.write(
  `verdict=${out.verdict}\nentryCount=${meta.entryCount} files=${meta.files.length}\n` +
  `missing_required=${JSON.stringify(missing)}\n` +
  `violations=${JSON.stringify(violations.map((v) => ({ id: v.id, hits: v.hits })))}\n` +
  `version=${meta.version} filename=${meta.filename} integrity=${meta.integrity}\n`,
)
process.exit(PASS ? 0 : 1)
