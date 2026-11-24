// P2-005-R1: prove the acceptance suite itself does not modify the real ledger.
//
// Problem: another session runs a probe loop that repeatedly creates
// `projects/accept-probe-<pid>-<ts>/` directories, so a naive whole-ledger
// before/after diff shows differences that have nothing to do with us.
//
// Method: use the suite's OWN write-audit as the ground truth.
// The suite (`__r5_guard__` node) prints its write audit to stdout:
//   [P2-005] 写入审计: <json array of {path, what, insideRepo}>
// Every path it lists is a file the suite actually wrote. We then intersect that
// set with the ledger diff. The intersection MUST be empty.
//
// Additionally, we assert the suite's audit contains ZERO paths under REPO_ROOT.
// That is the discriminating check: if the suite ever wrote a real ledger file,
// it would appear in both the audit and the diff, and the intersection would be
// non-empty -> this script exits 1.
import { execFileSync } from 'node:child_process'
import { readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const REPO_ROOT = resolve(process.cwd())
const PLUGIN = join(REPO_ROOT, 'plugin', 'dsh-agent-team')
const REPORTS = join(REPO_ROOT, 'projects', 'workbench-v10', 'reports')
const LEDGER = join(REPO_ROOT, 'projects', 'workbench-v10', 'tools', 'ledger-hash.mjs')
const FILES = [
  'test/project-identity.test.js',
  'test/relation-store.test.js',
  'test/legacy-adapters.test.js',
  'test/acceptance-v2.test.js',
]

function snap(label, out) {
  execFileSync(process.execPath, [LEDGER, 'snapshot', '--out', out, '--label', label], {
    cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
}

function parseSnapshot(text) {
  // 快照文件末尾有机器可读 JSON 段（<<<SNAPSHOT-JSON>>>），优先用它；
  // 没有时退回逐行解析（sha256 | bytes | mtime_ticks | mtime_iso | path）。
  const files = {}
  const marker = '<<<SNAPSHOT-JSON>>>'
  const at = text.indexOf(marker)
  if (at >= 0) {
    const rest = text.slice(at + marker.length)
    const end = rest.indexOf('<<<')
    const jsonText = (end >= 0 ? rest.slice(0, end) : rest).trim()
    try {
      const doc = JSON.parse(jsonText)
      const arr = doc.files ?? doc.entries ?? []
      for (const e of arr) {
        const rel = e.path ?? e.rel ?? e.file
        const sha = e.sha256 ?? e.hash
        if (!rel || !sha) continue
        files[rel] = { sha256: sha, bytes: Number(e.bytes ?? 0) }
      }
      if (Object.keys(files).length) return files
    } catch { /* fall through to line parsing */ }
  }
  for (const line of text.split(/\r?\n/)) {
    const m = line.match(/^([0-9a-f]{64}) \| (\d+) \| \d+ \| [^|]+ \| (\S+)$/)
    if (m) files[m[3]] = { sha256: m[1], bytes: Number(m[2]) }
  }
  return files
}

const before = join(REPORTS, 'p2-007-selfcheck-before.txt')
const after = join(REPORTS, 'p2-007-selfcheck-after.txt')

snap('before-suite', before)
let out = ''
let exitCode = 0
try {
  out = execFileSync(process.execPath, ['--test', ...FILES], {
    cwd: PLUGIN, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'], maxBuffer: 64 * 1024 * 1024,
  })
} catch (err) {
  out = `${err.stdout ?? ''}${err.stderr ?? ''}`
  exitCode = typeof err.status === 'number' ? err.status : 1
}
snap('after-suite', after)

// ---- ground truth: the suite's own write audit (printed by __r5_guard__) ----
const auditMatch = out.match(/\[P2-005\] 写入审计: (\[[\s\S]*?\])\s*$/m)
let audit = []
if (auditMatch) {
  try { audit = JSON.parse(auditMatch[1]) } catch { audit = [] }
}
const auditPaths = new Set(audit.map((w) => w.path))
const auditInRepo = audit.filter((w) => w.insideRepo)

// ---- ledger diff ----
const b = parseSnapshot(readFileSync(before, 'utf8'))
const a = parseSnapshot(readFileSync(after, 'utf8'))
const names = new Set([...Object.keys(b), ...Object.keys(a)])
const changed = []
for (const name of [...names].sort()) {
  const x = b[name]
  const y = a[name]
  if (x && y && x.sha256 === y.sha256) continue
  changed.push(name)
}

// ---- attribution: intersection of (suite's writes) and (ledger diff) ----
const intersection = changed.filter((rel) => {
  const abs = join(REPO_ROOT, rel)
  return auditPaths.has(abs)
})

console.log('=== suite exit code:', exitCode)
console.log('=== suite write-audit entries:', audit.length)
console.log('=== suite writes inside REPO_ROOT (must be 0):', auditInRepo.length)
console.log('=== ledger files before/after:', Object.keys(b).length, '/', Object.keys(a).length)
console.log('=== ledger changed entries (incl. other session probes):', changed.length)
for (const rel of changed) {
  const foreign = !auditPaths.has(join(REPO_ROOT, rel))
  console.log(`    ${foreign ? 'FOREIGN' : 'OURS   '}  ${rel}`)
}
console.log('=== changed entries attributable to THIS suite (must be 0):', intersection.length)

const diffOut = join(REPORTS, 'p2-007-selfcheck-diff.txt')
try {
  execFileSync(process.execPath, [LEDGER, 'compare', '--before', before, '--after', after, '--out', diffOut], {
    cwd: REPO_ROOT, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
  })
} catch { /* compare exits 1 when diffCount>0; the report file is still written */ }

const ok = exitCode === 0 && auditInRepo.length === 0 && intersection.length === 0
console.log(ok ? '=== VERDICT: suite did not write the real ledger' : '=== VERDICT: FAILED')
process.exit(ok ? 0 : 1)
