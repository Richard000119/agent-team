// MODEL-003 R1 — protected-file drift verifier (author-owned, r1 prefix).
//
// Anchors the check on the V1 DELIVERED state, which the independent reviewer
// recomputed file by file (37/37 OK) — that is the `after` section of
// artifacts/model-dispatch-frontend-hashes.json. Files I am authorized to write
// are src/client.js, lib/client.js and test/model-client.test.js; every other
// tracked file must still carry its V1 hash, byte for byte.
//
// The baseline files are read only. This tool never writes them.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const plugin = join(root, 'plugin/dsh-agent-team')
const artifacts = join(root, 'projects/workbench-p0/artifacts')
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()

const AUTHORIZED = new Set(['src/client.js', 'lib/client.js', 'test/model-client.test.js'])
const v1 = JSON.parse(await readFile(join(artifacts, 'model-dispatch-frontend-hashes.json'), 'utf8'))
const baseline = v1.after

const changedAuthorized = []
const drift = []
let checked = 0
for (const [rel, info] of Object.entries(baseline)) {
  const buf = await readFile(join(plugin, rel))
  const now = sha256(buf)
  checked++
  if (now === info.sha256) continue
  if (AUTHORIZED.has(rel)) changedAuthorized.push({ rel, v1: info.sha256, now, bytes: buf.length })
  else drift.push({ rel, v1: info.sha256, now, bytes: buf.length })
}

// The delivered bundle must be exactly the source transform.
const src = await readFile(join(plugin, 'src/client.js'), 'utf8')
const lib = await readFile(join(plugin, 'lib/client.js'), 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${src.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
const libEqualsExpected = lib === expected

const report = {
  tool: 'model-003-r1 drift verifier (anchored on the reviewer-verified v1 delivered state)',
  at: new Date().toISOString(),
  files_checked: checked,
  authorized_changed: changedAuthorized,
  protected_drift: drift,
  protected_drift_count: drift.length,
  lib_equals_expected: libEqualsExpected,
  verdict: drift.length === 0 && libEqualsExpected ? 'NO_PROTECTED_DRIFT' : 'DRIFT',
}
console.log(JSON.stringify(report, null, 2))
if (drift.length) { console.error('PROTECTED DRIFT DETECTED'); process.exit(1) }
if (!libEqualsExpected) { console.error('BUNDLE DOES NOT MATCH THE SOURCE TRANSFORM'); process.exit(1) }
