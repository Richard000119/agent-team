// P2-008 evidence capture: runs the acceptance suite once and writes the
// raw evidence list + the guard section to the reports/ directory.
//
// The evidence TEXT itself is produced by the suite's __evidence__ node, which
// writes only into a temp root. This script only captures stdout.
// Output file paths are given as arguments so the caller controls placement.
import { spawnSync } from 'node:child_process'
import { mkdirSync, writeFileSync } from 'node:fs'
import { dirname, resolve } from 'node:path'

const [outEvidence, outSummary] = process.argv.slice(2)
if (!outEvidence || !outSummary) {
  console.error('usage: node p2-008-capture-evidence.mjs <outEvidence> <outSummary>')
  process.exit(2)
}

const REPO = resolve(process.cwd())
const r = spawnSync(
  process.execPath,
  ['--test', 'test/acceptance-v2.test.js'],
  { cwd: resolve(REPO, 'plugin', 'dsh-agent-team'), stdio: ['ignore', 'pipe', 'pipe'], timeout: 1800000, maxBuffer: 256 * 1024 * 1024 },
)
const out = (r.stdout ?? '').toString('utf8') + (r.stderr ?? '').toString('utf8')

// Evidence text sits between the two markers emitted by __evidence__.
const B = '[P2-005-RAW-EVIDENCE-BEGIN]'
const E = '[P2-005-RAW-EVIDENCE-END]'
const i = out.indexOf(B)
const j = out.indexOf(E)
let evidence = ''
if (i >= 0 && j > i) {
  evidence = out.slice(i + B.length, j).replace(/^\r?\n/, '')
}
mkdirSync(dirname(resolve(outEvidence)), { recursive: true })
writeFileSync(resolve(outEvidence), evidence, 'utf8')

// Count evidence items (lines starting with two spaces) and group by '## ' header.
const lines = evidence.split(/\r?\n/)
let count = 0
const byCase = {}
let current = null
for (const line of lines) {
  if (line.startsWith('## ')) { current = line.slice(3).trim(); byCase[current] = 0; continue }
  if (/^  \S/.test(line)) { count += 1; if (current) byCase[current] += 1 }
}

const summary = {
  exitCode: r.status,
  tests: Number((out.match(/^.*tests (\d+)$/m) || [])[1] ?? 0),
  pass: Number((out.match(/^.*pass (\d+)$/m) || [])[1] ?? 0),
  fail: Number((out.match(/^.*fail (\d+)$/m) || [])[1] ?? 0),
  skipped: Number((out.match(/^.*skipped (\d+)$/m) || [])[1] ?? 0),
  evidenceItemCount: count,
  evidenceNodeCount: Object.keys(byCase).length,
  evidenceBytes: Buffer.byteLength(evidence, 'utf8'),
  byCase,
}
writeFileSync(resolve(outSummary), JSON.stringify(summary, null, 2), 'utf8')

console.log(JSON.stringify({ ...summary, byCase: '(omitted)' }, null, 2))
console.log('evidenceFile =', resolve(outEvidence))
console.log('summaryFile  =', resolve(outSummary))
process.exit(r.status ?? 1)
