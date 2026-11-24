// Probe: where does treeFingerprint spend its time?
import { readdirSync, statSync } from 'node:fs'
import { join, resolve } from 'node:path'

const REPO = resolve(process.cwd())

function walk(dir, skipTop, root, out, stats) {
  let entries
  try {
    entries = readdirSync(dir, { withFileTypes: true })
  } catch {
    return
  }
  for (const e of entries) {
    const abs = join(dir, e.name)
    if (e.isDirectory()) {
      if (dir === root && skipTop.includes(e.name)) continue
      walk(abs, skipTop, root, out, stats)
    } else if (e.isFile()) {
      try {
        const st = statSync(abs)
        out.set(abs.slice(root.length + 1), { size: st.size, mtimeMs: st.mtimeMs })
        stats.files += 1
        stats.bytes += st.size
      } catch { /* ignore */ }
    }
  }
}

const skipTop = ['node_modules', '.git', '.agent-teams']
const out = new Map()
const stats = { files: 0, bytes: 0 }
const t0 = Date.now()
walk(REPO, skipTop, REPO, out, stats)
console.log('metadata-only walk:', Date.now() - t0, 'ms; files =', stats.files, '; bytes =', stats.bytes)

// Top-level dir file counts
for (const e of readdirSync(REPO, { withFileTypes: true })) {
  if (!e.isDirectory()) continue
  const sub = new Map()
  const s2 = { files: 0, bytes: 0 }
  walk(join(REPO, e.name), [], join(REPO, e.name), sub, s2)
  console.log('  ', e.name, '->', s2.files, 'files,', s2.bytes, 'bytes')
}
