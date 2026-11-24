// Probe: how expensive is hashing, and would a size+mtime signature be enough?
import { createHash } from 'node:crypto'
import { closeSync, openSync, readSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { readdirSync } from 'node:fs'

const REPO = resolve(process.cwd())

function sha256File(abs) {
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

const targets = []
function walk(dir) {
  let entries
  try { entries = readdirSync(dir, { withFileTypes: true }) } catch { return }
  for (const e of entries) {
    const abs = join(dir, e.name)
    if (e.isDirectory()) {
      if (['node_modules', '.git', '.agent-teams'].includes(e.name)) continue
      walk(abs)
    } else if (e.isFile()) {
      try { targets.push({ abs, size: statSync(abs).size }) } catch { /* ignore */ }
    }
  }
}
walk(REPO)

const t0 = Date.now()
let hashed = 0
for (const t of targets) { sha256File(t.abs); hashed += 1 }
const dt = Date.now() - t0
console.log('hashed', hashed, 'files in', dt, 'ms')

// Sort by size desc, show the top 10
targets.sort((a, b) => b.size - a.size)
console.log('largest 10:')
for (const t of targets.slice(0, 10)) console.log('  ', (t.size / 1048576).toFixed(2), 'MB', t.abs.slice(REPO.length + 1))

// How much time do the top 10 alone account for?
const t1 = Date.now()
for (const t of targets.slice(0, 10)) sha256File(t.abs)
console.log('top10 hash time:', Date.now() - t1, 'ms')
