// P2-008 fact collector: recomputes every number the report cites, so each
// figure in P2-005-acceptance.md can be re-derived from the current workspace.
//
// Output is written OUTSIDE the repository (system temp) so that the run does
// not itself trip the __r5_guard__ zero-write check.
import { execFileSync } from 'node:child_process'
import { closeSync, mkdirSync, openSync, readFileSync, readSync, readdirSync, statSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { tmpdir } from 'node:os'
import { createHash } from 'node:crypto'

const REPO = resolve(process.cwd())
const LEDGER_FILES = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']

// --- pure sync hashing (no streams, to avoid complexity) ---
function sha256Sync(abs) {
  const fd = openSync(abs, 'r')
  try {
    const h = createHash('sha256')
    const buf = Buffer.allocUnsafe(1 << 16)
    for (;;) {
      const n = readSync(fd, buf, 0, buf.length, null)
      if (n <= 0) break
      h.update(buf.subarray(0, n))
    }
    return h.digest('hex')
  } finally {
    closeSync(fd)
  }
}

const projectsDir = join(REPO, 'projects')
const dirs = readdirSync(projectsDir, { withFileTypes: true })
  .filter((e) => e.isDirectory() && !e.name.startsWith('.'))
  .map((e) => e.name)
  .sort()

const perProject = []
let totalFiles = 0
let totalBytes = 0
let totalEventLines = 0
const allFiles = []
for (const d of dirs) {
  const files = []
  for (const f of LEDGER_FILES) {
    const abs = join(projectsDir, d, f)
    try {
      const st = statSync(abs)
      if (!st.isFile()) continue
      const rel = `projects/${d}/${f}`
      const sha = sha256Sync(abs)
      let eventLines = 0
      if (f === 'events.jsonl') {
        const text = readFileSync(abs, 'utf8')
        eventLines = text.split(/\r?\n/).filter((l) => l.trim().length > 0).length
      }
      files.push({ rel, sha256: sha, bytes: st.size })
      totalFiles += 1
      totalBytes += st.size
      totalEventLines += eventLines
      allFiles.push({ rel, sha256: sha, bytes: st.size })
    } catch {
      /* missing */
    }
  }
  perProject.push({ project: d, fileCount: files.length, bytes: files.reduce((n, f) => n + f.bytes, 0), files })
}

const out = {
  generatedAt: new Date().toISOString(),
  projectDirCount: dirs.length,
  totalLedgerFiles: totalFiles,
  totalLedgerBytes: totalBytes,
  totalEventLines,
  fileCountUpperBound: dirs.length * LEDGER_FILES.length,
  monotoneHolds: totalFiles <= dirs.length * LEDGER_FILES.length,
  perProject: perProject.map((p) => ({ project: p.project, fileCount: p.fileCount, bytes: p.bytes })),
}

const scratch = join(tmpdir(), 'p2-008-scratch')
mkdirSync(scratch, { recursive: true })
const outPath = join(scratch, 'ledger-facts.json')
writeFileSync(outPath, JSON.stringify(out, null, 2), 'utf8')
console.log(JSON.stringify({ ...out, perProject: `(${out.perProject.length} entries)` }, null, 2))
console.log('outFile =', outPath)
