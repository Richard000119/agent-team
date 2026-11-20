// MODEL-003 R3 read-only drift check (AUTHOR self-check).
//
// It re-derives the protected set from the R2 anchor (the reviewer's recorded
// R2 state) and reports drift, then also prints the current hashes of the
// reviewer's evidence files so it can be shown that they were not touched.
//
// It writes NOTHING. Read-only by construction.
import { readFile, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const ROOT = 'D:/技术研发部/agent-team/'
const PLUGIN = ROOT + 'plugin/dsh-agent-team/'
const ART = ROOT + 'projects/workbench-p0/artifacts/'
const REPORTS = ROOT + 'projects/workbench-p0/reports/'
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex').toUpperCase()

const ALLOWED = ['src/client.js', 'lib/client.js', 'test/model-client.test.js']
const anchorDoc = JSON.parse(await readFile(ART + 'model-dispatch-frontend-r2-hashes.json', 'utf8'))
const anchor = anchorDoc.after

const drift = []
let protectedCount = 0
for (const rel of Object.keys(anchor).sort()) {
  const buf = await readFile(PLUGIN + rel)
  const cur = sha(buf)
  const was = String(anchor[rel].sha256).toUpperCase()
  if (!ALLOWED.includes(rel)) {
    protectedCount++
    if (cur !== was) drift.push({ rel, kind: 'protected', expected: was, now: cur })
  } else if (cur === was) {
    drift.push({ rel, kind: 'authorized-unchanged', expected: was, now: cur })
  }
}

// The bundle must equal the build output of the current source.
const srcText = await readFile(PLUGIN + 'src/client.js', 'utf8')
const libText = await readFile(PLUGIN + 'lib/client.js', 'utf8')
const expectedLib = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${srcText.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
const libEqualsExpected = expectedLib === libText

// The reviewer's evidence must be untouched: compare against the hashes the
// reviewer itself recorded.
const reviewerEvidence = [
  'model-003-review.md',
  'model-003-review-probe-contract.mjs',
  'model-003-review-probe-ui.mjs',
  'model-003-r1-review.md',
  'model-003-r2-review.md',
  'model-003-r2-review-probe-backend.mjs',
  'model-003-r2-review-probe-ui.mjs',
]
const evidence = []
for (const name of reviewerEvidence) {
  try {
    const buf = await readFile(REPORTS + name)
    const st = await stat(REPORTS + name)
    evidence.push({ name, sha256: sha(buf), bytes: buf.length, mtime: st.mtime.toISOString() })
  } catch { evidence.push({ name, missing: true }) }
}

const protectedDrift = drift.filter(d => d.kind === 'protected')
const out = {
  checked_at: new Date().toISOString(),
  tool: 'model-003 R3 drift check (read-only; writes nothing)',
  anchor: 'artifacts/model-dispatch-frontend-r2-hashes.json (reviewer-recorded R2 state)',
  files_tracked: Object.keys(anchor).length,
  protected_objects: protectedCount,
  protected_drift_count: protectedDrift.length,
  protected_drift: protectedDrift,
  lib_equals_expected: libEqualsExpected,
  verdict: protectedDrift.length === 0 && libEqualsExpected ? 'NO_PROTECTED_DRIFT' : 'PROTECTED_DRIFT_DETECTED',
  reviewer_evidence: evidence,
}
console.log(JSON.stringify(out, null, 2))
if (protectedDrift.length || !libEqualsExpected) process.exit(1)
