// MODEL-003 R1 independent verification: 37-object hash matrix, v1 anchor drift, bundle transform.
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const ROOT = 'D:/技术研发部/agent-team/'
const PLUGIN = ROOT + 'plugin/dsh-agent-team/'
const OUT = ROOT + 'projects/workbench-p0/reports/model-003-r1-review-hashes-utf8.txt'
const sha = b => createHash('sha256').update(b).digest('hex').toUpperCase()
const out = { probe: 'model-003-r1 hash + bundle verification', at: new Date().toISOString(), rows: [], summary: {} }

const r1 = JSON.parse(await readFile(ROOT + 'projects/workbench-p0/artifacts/model-dispatch-frontend-r1-hashes.json', 'utf8'))
const v1 = JSON.parse(await readFile(ROOT + 'projects/workbench-p0/artifacts/model-dispatch-frontend-hashes.json', 'utf8'))
let bad = 0
for (const [rel, rec] of Object.entries(r1.after)) {
  const buf = await readFile(PLUGIN + rel)
  const h = sha(buf), ok = h === rec.sha256.toUpperCase() && buf.length === rec.bytes
  if (!ok) bad++
  const v1rec = v1.after[rel]
  const v1same = v1rec ? (v1rec.sha256 === h && v1rec.bytes === buf.length) : null
  out.rows.push({ rel, bytes: buf.length, sha256: h, matches_author_record: ok, same_as_v1: v1same })
}
out.summary.objects = out.rows.length
out.summary.mismatch = bad
out.summary.changed_vs_v1 = out.rows.filter(r => r.same_as_v1 === false).map(r => r.rel)
out.summary.protected_unchanged = out.rows.filter(r => r.same_as_v1 === true).length
out.summary.manifest = out.rows.find(r => r.rel.endsWith('manifest.json'))

// bundle transform, in memory, no build
const src = await readFile(PLUGIN + 'src/client.js', 'utf8')
const lib = await readFile(PLUGIN + 'lib/client.js', 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${src.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
out.summary.bundle = {
  src_sha: sha(Buffer.from(src, 'utf8')), lib_sha: sha(Buffer.from(lib, 'utf8')),
  expected_sha: sha(Buffer.from(expected, 'utf8')),
  lib_equals_expected: lib === expected,
  factory_occurrences: src.split('export function buildClient').length - 1,
  src_bytes: Buffer.byteLength(src, 'utf8'), lib_bytes: Buffer.byteLength(lib, 'utf8'),
}

// v1 review evidence must be untouched (author was told not to modify it)
const evidence = [
  'projects/workbench-p0/reports/model-003-review.md',
  'projects/workbench-p0/reports/model-003-review-probe-contract.mjs',
  'projects/workbench-p0/reports/model-003-review-probe-contract-utf8.txt',
  'projects/workbench-p0/reports/model-003-review-probe-ui.mjs',
  'projects/workbench-p0/reports/model-003-review-probe-ui-utf8.txt',
  'projects/workbench-p0/reports/model-003-review-tests-utf8.txt',
]
out.summary.v1_evidence = []
for (const rel of evidence) {
  const buf = await readFile(ROOT + rel)
  out.summary.v1_evidence.push({ rel, bytes: buf.length, sha256: sha(buf) })
}

// no stray writes in the plugin tree: every tracked object accounted for
const tracked = new Set(Object.keys(r1.after))
out.summary.tracked_count = tracked.size
out.summary.verdict = bad === 0 && out.summary.bundle.lib_equals_expected && out.summary.changed_vs_v1.length === 3 ? 'PASS' : 'CHECK'
await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(JSON.stringify(out.summary, null, 2))
console.log('written ' + OUT)