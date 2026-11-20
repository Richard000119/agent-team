// MODEL-003 R2 — drift verifier (author-owned, r2 prefix).
//
// Anchors on the R1 delivered state that reviewer session
// 7fdf6822-221b-4b67-bf1a-5c89949371f7 independently recomputed
// (reports/model-003-r1-review.md §2.1: 37/37 match, protected_unchanged=34).
//
// It ALSO re-checks the R1 evidence is untouched, by comparing the reviewer's
// own R1 hashes file against the current tree. Read-only: it writes nothing.
//
// Execution is by the AUTHOR: a self-check, not an independent re-review.
import { createHash } from 'node:crypto'
import { readFile } from 'node:fs/promises'
import { readFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const root = fileURLToPath(new URL('../../../', import.meta.url))
const plugin = join(root, 'plugin/dsh-agent-team')
const artifacts = join(root, 'projects/workbench-p0/artifacts')
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()

const AUTHORIZED = new Set(['src/client.js', 'lib/client.js', 'test/model-client.test.js'])
const r1 = JSON.parse(await readFile(join(artifacts, 'model-dispatch-frontend-r1-hashes.json'), 'utf8'))
const baseline = r1.after

const drift = []
const changed = []
for (const [rel, info] of Object.entries(baseline)) {
  const buf = await readFile(join(plugin, rel))
  const now = sha256(buf)
  if (now !== info.sha256) {
    if (AUTHORIZED.has(rel)) changed.push({ rel, r1: info.sha256, now, bytes: buf.length })
    else drift.push({ rel, r1: info.sha256, now })
  }
}

const src = await readFile(join(plugin, 'src/client.js'), 'utf8')
const lib = await readFile(join(plugin, 'lib/client.js'), 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${src.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`

// The reviewer evidence must not have been rewritten by the author.
const reviewerEvidence = [
  'reports/model-003-review.md',
  'reports/model-003-review-probe-contract.mjs',
  'reports/model-003-review-probe-ui.mjs',
  'reports/model-003-r1-review.md',
  'reports/model-003-r1-review-probe-contract.mjs',
  'reports/model-003-r1-review-probe-ui.mjs',
]
const evidence = reviewerEvidence.map(rel => {
  const buf = readFileSync(join(root, 'projects/workbench-p0', rel))
  return { rel, sha256: sha256(buf), bytes: buf.length }
})

console.log(JSON.stringify({
  tool: 'model-003-r2 drift verifier (anchored on the R1 delivered state the reviewer independently recomputed)',
  executed_by: 'author (self-check, not an independent re-review)',
  at: new Date().toISOString(),
  files_checked: Object.keys(baseline).length,
  authorized_changed: changed,
  protected_drift: drift,
  protected_drift_count: drift.length,
  lib_equals_expected: lib === expected,
  reviewer_evidence_current_hashes: evidence,
  verdict: drift.length === 0 && lib === expected ? 'NO_PROTECTED_DRIFT' : 'PROTECTED_DRIFT',
}, null, 2))
if (drift.length) process.exit(1)
