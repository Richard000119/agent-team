// INTEGRATE-001: byte-for-byte comparison of the unpacked release copy against
// the plugin working tree. READ-ONLY over both trees.
// Usage: node integration-compare-unpacked.mjs <outJson>
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, sep } from 'node:path'

const PLUGIN = 'D:\\技术研发部\\agent-team\\plugin\\dsh-agent-team'
const UNPACKED = (process.argv[3] ||
  'D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\release\\unpacked-0.5.1\\package')

function walk(dir, out = []) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name)
    if (name.isDirectory()) walk(p, out)
    else if (name.isFile()) out.push(p)
  }
  return out
}
const sha = (b) => createHash('sha256').update(b).digest('hex').toUpperCase()

const unpackedFiles = walk(UNPACKED).sort()
const rows = []
for (const up of unpackedFiles) {
  const rel = relative(UNPACKED, up).split(sep).join('/')
  const srcPath = join(PLUGIN, rel.split('/').join(sep))
  const existsInSource = existsSync(srcPath)
  const upBuf = readFileSync(up)
  const row = {
    path: rel,
    unpacked_bytes: upBuf.length,
    unpacked_sha256: sha(upBuf),
    source_exists: existsInSource,
    source_bytes: null,
    source_sha256: null,
    bytes_match: false,
    sha256_match: false,
    identical: false,
  }
  if (existsInSource) {
    const sBuf = readFileSync(srcPath)
    row.source_bytes = sBuf.length
    row.source_sha256 = sha(sBuf)
    row.bytes_match = sBuf.length === upBuf.length
    row.sha256_match = row.source_sha256 === row.unpacked_sha256
    row.identical = row.bytes_match && row.sha256_match
  }
  rows.push(row)
}

// Files present in the plugin tree but NOT shipped (expected: test/, scripts/,
// node_modules/, *.tgz, __pycache__ — these are intentionally not packaged).
const shippedRel = new Set(rows.map((r) => r.path))
const pluginAll = walk(PLUGIN).sort()
const notShipped = pluginAll
  .map((p) => relative(PLUGIN, p).split(sep).join('/'))
  .filter((rel) => !shippedRel.has(rel))

// Exclusion verification over the ACTUAL unpacked tree.
const EXCLUSION_RULES = [
  { id: 'test-dir', description: 'test/ directory or any test file', test: (p) => p === 'test' || p.startsWith('test/') },
  { id: 'node_modules', description: 'node_modules/', test: (p) => p.includes('node_modules/') || p === 'node_modules' },
  { id: 'projects-dir', description: 'projects/', test: (p) => p.includes('projects/') || p === 'projects' },
  { id: 'reports-dir', description: 'reports/', test: (p) => p.includes('reports/') || p === 'reports' },
  { id: 'artifacts-dir', description: 'artifacts/', test: (p) => p.includes('artifacts/') || p === 'artifacts' },
  { id: 'probe-mjs', description: 'probe / diagnostic *.mjs', test: (p) => p.endsWith('.mjs') },
  { id: 'pycache', description: '__pycache__/ directory', test: (p) => p.includes('__pycache__') },
  { id: 'pyc', description: '*.pyc byte-code', test: (p) => p.endsWith('.pyc') },
  { id: 'tgz', description: '*.tgz tarball', test: (p) => p.endsWith('.tgz') },
  { id: 'scripts-dir', description: 'scripts/ (build tool)', test: (p) => p === 'scripts' || p.startsWith('scripts/') },
]
const relPaths = rows.map((r) => r.path)
const exclusions = EXCLUSION_RULES.map((r) => ({ id: r.id, description: r.description, hits: relPaths.filter(r.test) }))
const violations = exclusions.filter((e) => e.hits.length > 0)

const allIdentical = rows.every((r) => r.identical)
const allSourcePresent = rows.every((r) => r.source_exists)

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  plugin_root: PLUGIN,
  unpacked_root: UNPACKED,
  unpacked_file_count: rows.length,
  rows,
  all_files_identical_to_source: allIdentical,
  all_source_files_present: allSourcePresent,
  plugin_files_not_shipped: notShipped,
  not_shipped_expected_categories: {
    note: 'test/, scripts/, node_modules/, *.tgz and src/__pycache__ are intentionally NOT packaged (they are not runtime-necessary and the brief forbids them in the tarball).',
  },
  exclusions,
  exclusion_violations: violations,
  verdict:
    allIdentical && allSourcePresent && violations.length === 0
      ? 'PASS: every unpacked file is byte-identical to the plugin source and no excluded path is present'
      : 'FAIL',
}
writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + '\n', { encoding: 'utf8' })
process.stdout.write(
  `verdict=${out.verdict}\nunpacked_files=${out.unpacked_file_count}\n` +
  `all_identical=${allIdentical} all_source_present=${allSourcePresent}\n` +
  `violations=${JSON.stringify(violations.map((v) => ({ id: v.id, hits: v.hits })))}\n` +
  rows.map((r) => `  ${r.identical ? 'OK ' : 'DIFF'} ${r.path} ${r.unpacked_bytes}B ${r.unpacked_sha256.slice(0, 12)}`).join('\n') + '\n',
)
process.exit(out.verdict.startsWith('PASS') ? 0 : 1)
