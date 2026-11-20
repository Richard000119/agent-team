// MODEL-003 R1 — hash artifact generator (author-owned, r1 prefix).
// Recomputes the hashes of all 37 tracked files against the reviewer-verified v1
// delivered state and writes artifacts/model-dispatch-frontend-r1-hashes.json.
import { createHash } from 'node:crypto'
import { readFile, writeFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const plugin = join(root, 'plugin/dsh-agent-team')
const artifacts = join(root, 'projects/workbench-p0/artifacts')
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()

const AUTHORIZED = new Set(['src/client.js', 'lib/client.js', 'test/model-client.test.js'])
const v1 = JSON.parse(await readFile(join(artifacts, 'model-dispatch-frontend-hashes.json'), 'utf8'))
const baseline = v1.after

const after = {}
const drift = []
const changed = []
for (const [rel, info] of Object.entries(baseline)) {
  const buf = await readFile(join(plugin, rel))
  const now = { sha256: sha256(buf), bytes: buf.length }
  after[rel] = now
  if (now.sha256 !== info.sha256) {
    if (AUTHORIZED.has(rel)) changed.push(rel)
    else drift.push({ rel, v1: info.sha256, now: now.sha256 })
  }
}

const src = await readFile(join(plugin, 'src/client.js'), 'utf8')
const lib = await readFile(join(plugin, 'lib/client.js'), 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${src.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`

const out = {
  generated_at: new Date().toISOString(),
  task: 'MODEL-003',
  revision: 'R1 narrow rework',
  allowed_write_paths: [
    'plugin/dsh-agent-team/src/client.js',
    'plugin/dsh-agent-team/lib/client.js',
    'plugin/dsh-agent-team/test/model-client.test.js',
  ],
  anchor: 'v1 delivered state (independently recomputed by reviewer session 7fdf6822-221b-4b67-bf1a-5c89949371f, 37/37 OK)',
  files_tracked: Object.keys(baseline).length,
  protected_zero_drift: drift.length === 0,
  drift,
  changed_authorized: changed,
  bundle_matches_source_transform: lib === expected,
  after,
}
await writeFile(join(artifacts, 'model-dispatch-frontend-r1-hashes.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({
  files_tracked: out.files_tracked,
  protected_zero_drift: out.protected_zero_drift,
  changed_authorized: changed,
  bundle_matches_source_transform: out.bundle_matches_source_transform,
  src: after['src/client.js'].sha256,
  lib: after['lib/client.js'].sha256,
  test: after['test/model-client.test.js'].sha256,
}, null, 2))
if (drift.length) process.exit(1)
