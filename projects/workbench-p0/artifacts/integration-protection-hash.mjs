// INTEGRATE-001 protection baseline hash tool.
// Records sha256 + bytes for every protected path in plugin/dsh-agent-team plus
// the two writable product paths (package.json, README.md) for before/after comparison.
// Read-only. Never writes to the plugin tree.
import { createHash } from 'node:crypto'
import { readFileSync, statSync, readdirSync, existsSync, writeFileSync } from 'node:fs'
import { join, relative, sep } from 'node:path'

const PLUGIN = 'D:\\技术研发部\\agent-team\\plugin\\dsh-agent-team'

const PROTECTED_DIRS = ['src', 'lib', 'test', 'scripts']
const PROTECTED_FILES = ['cordis.patch.yml', 'LICENSE', 'package.json', 'README.md']

function walk(dir, out = []) {
  for (const name of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, name.name)
    if (name.isDirectory()) walk(p, out)
    else if (name.isFile()) out.push(p)
  }
  return out
}

function sha256(buf) {
  return createHash('sha256').update(buf).digest('hex').toUpperCase()
}

const rows = []
for (const d of PROTECTED_DIRS) {
  const base = join(PLUGIN, d)
  if (!existsSync(base)) continue
  for (const p of walk(base)) {
    const buf = readFileSync(p)
    rows.push({
      rel: relative(PLUGIN, p).split(sep).join('/'),
      bytes: buf.length,
      sha256: sha256(buf),
      mtime: statSync(p).mtime.toISOString(),
      protected: true,
    })
  }
}
for (const f of PROTECTED_FILES) {
  const p = join(PLUGIN, f)
  if (!existsSync(p)) continue
  const buf = readFileSync(p)
  rows.push({
    rel: f,
    bytes: buf.length,
    sha256: sha256(buf),
    mtime: statSync(p).mtime.toISOString(),
    protected: true,
  })
}
rows.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  tool: 'artifacts/integration-protection-hash.mjs (author self-check; independent review pending)',
  plugin_root: PLUGIN,
  protected_dirs: PROTECTED_DIRS,
  protected_files: PROTECTED_FILES,
  file_count: rows.length,
  rows,
}
const outPath = process.argv[2]
const text = JSON.stringify(out, null, 2)
if (outPath) {
  // write UTF-8 (no BOM) explicitly so the artifact is byte-stable
  writeFileSync(outPath, text, { encoding: 'utf8' })
  process.stdout.write(`WROTE ${outPath} files=${rows.length}\n`)
} else {
  process.stdout.write(text)
}
