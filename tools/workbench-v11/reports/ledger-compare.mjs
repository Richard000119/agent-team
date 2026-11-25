// P3-002 old-ledger zero-damage proof.
//
// Compares the CURRENT state of every file under projects/ (excluding workbench-v11,
// which is this batch's own artifact directory) against the baseline captured before
// any change. Reports PER FILE, not an exit code: a silent diff is not evidence.
//
// Usage: node test/.ledger-compare.mjs <baseline-file>

import { createHash } from 'node:crypto'
import { readFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative, sep, dirname, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const baselinePath = process.argv[2]
if (!baselinePath) {
  console.error('usage: node .ledger-compare.mjs <baseline-file>')
  process.exit(2)
}

// The baseline paths are repository-relative, so the repo root is derived from this
// script's own location (plugin/dsh-agent-team/test/ -> repo root), NOT from cwd.
const HERE = dirname(fileURLToPath(import.meta.url))
const REPO = resolve(HERE, '..', '..', '..')
const PROJECT_DIR = join(REPO, 'projects')
const EXCLUDE = new Set(['workbench-v11'])

function sha256File(p) {
  return createHash('sha256').update(readFileSync(p)).digest('hex')
}

function walk(dir, out = []) {
  for (const entry of readdirSync(dir, { withFileTypes: true })) {
    const full = join(dir, entry.name)
    if (entry.isDirectory()) walk(full, out)
    else if (entry.isFile()) out.push(full)
  }
  return out
}

// --- load baseline ---
const baseline = new Map()
for (const line of readFileSync(baselinePath, 'utf8').split(/\r?\n/)) {
  const t = line.trim()
  if (!t) continue
  const m = /^([0-9a-f]{64})\s+\|\s+(\d+)\s+\|\s+(.+)$/.exec(t)
  if (!m) { console.error(`BASELINE_PARSE_ERROR: ${t}`); process.exit(2) }
  baseline.set(m[3].replace(/\\/g, '/'), { hash: m[1], bytes: Number(m[2]) })
}

// --- current state ---
const current = new Map()
for (const full of walk(PROJECT_DIR)) {
  const rel = relative(REPO, full).replace(/\\/g, '/')
  const parts = rel.split('/')
  if (parts[1] && EXCLUDE.has(parts[1])) continue
  current.set(rel, { hash: sha256File(full), bytes: statSync(full).size })
}

const missing = []
const changed = []
const added = []

for (const [rel, base] of baseline) {
  const cur = current.get(rel)
  if (!cur) { missing.push(rel); continue }
  if (cur.hash !== base.hash || cur.bytes !== base.bytes) {
    changed.push({ rel, before: base, after: cur })
  }
}
for (const [rel] of current) if (!baseline.has(rel)) added.push(rel)

console.log(`BASELINE_FILES=${baseline.size}`)
console.log(`CURRENT_FILES=${current.size}`)
console.log(`MISSING=${missing.length}`)
for (const rel of missing) console.log(`  MISSING ${rel}`)
console.log(`CHANGED=${changed.length}`)
for (const c of changed) {
  console.log(`  CHANGED ${c.rel}`)
  console.log(`    before sha256=${c.before.hash} bytes=${c.before.bytes}`)
  console.log(`    after  sha256=${c.after.hash} bytes=${c.after.bytes}`)
}
console.log(`ADDED=${added.length} (not in baseline — outside the zero-damage claim set)`)
for (const rel of added) console.log(`  ADDED ${rel}`)

// The zero-damage claim is about the files the BASELINE covers. A file that the
// baseline never captured cannot be shown unchanged by it; report it separately and
// make it visible, but do not let it masquerade as damage.
const verdict = missing.length === 0 && changed.length === 0 ? 'ZERO_DAMAGE' : 'LEDGER_CHANGED'
console.log(`VERDICT=${verdict}`)
process.exit(verdict === 'ZERO_DAMAGE' ? 0 : 1)
