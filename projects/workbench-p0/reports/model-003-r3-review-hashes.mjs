// MODEL-003 R3 independent verification + R2-artifact incident audit.
// Anchors: the REVIEWER's own R2 hash log (reports/model-003-r2-review-hashes-utf8.txt),
// not the author's restored artifact.
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'

const ROOT = 'D:/技术研发部/agent-team/'
const PLUGIN = ROOT + 'plugin/dsh-agent-team/'
const OUT = ROOT + 'projects/workbench-p0/reports/model-003-r3-review-hashes-utf8.txt'
const sha = b => createHash('sha256').update(b).digest('hex').toUpperCase()
const out = { probe: 'model-003-r3 hashes + r2 artifact restoration audit', at: new Date().toISOString() }
const results = []
const rec = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }

// ---- 1. the reviewer's own R2 rows are the anchor ----
const myR2 = JSON.parse(await readFile(ROOT + 'projects/workbench-p0/reports/model-003-r2-review-hashes-utf8.txt', 'utf8'))
const anchor = Object.fromEntries(myR2.rows.map(r => [r.rel, { sha256: r.sha256, bytes: r.bytes }]))
rec('H1 the reviewer R2 log still carries its own 37 rows', myR2.rows.length === 37 && myR2.summary.mismatch === 0, { rows: myR2.rows.length, at: myR2.at })

// ---- 2. current R3 tree vs the reviewer's R2 anchor ----
const r3 = JSON.parse(await readFile(ROOT + 'projects/workbench-p0/artifacts/model-dispatch-frontend-r3-hashes.json', 'utf8'))
const current = {}
for (const rel of Object.keys(anchor)) {
  const buf = await readFile(PLUGIN + rel)
  current[rel] = { sha256: sha(buf), bytes: buf.length }
}
const changed = Object.keys(anchor).filter(rel => anchor[rel].sha256 !== current[rel].sha256 || anchor[rel].bytes !== current[rel].bytes)
const authorized = ['src/client.js', 'lib/client.js', 'test/model-client.test.js']
const unauthorized = changed.filter(rel => !authorized.includes(rel))
rec('H2 exactly the three authorized paths changed vs the reviewer R2 anchor', changed.length === 3 && unauthorized.length === 0, { changed })
rec('H3 all 34 protected objects are byte-identical to the reviewer R2 anchor', 37 - changed.length === 34, { protected_unchanged: 37 - changed.length })
const r3rows = Array.isArray(r3.rows) ? r3.rows : Object.entries(r3.after || {}).map(([rel, v]) => ({ rel, ...v }))
rec('H4 the author R3 hash file matches the reviewer-recomputed tree (37/37)',
  r3rows.length === 37 && r3rows.every(r => r.sha256 === current[r.rel].sha256 && r.bytes === current[r.rel].bytes),
  { tracked: r3rows.length, shape: Array.isArray(r3.rows) ? 'rows[]' : 'after{}', reported_changed: r3.changed_authorized, reported_unauthorized: r3.unauthorized_changed })

// ---- 3. bundle transform, in memory ----
const src = await readFile(PLUGIN + 'src/client.js', 'utf8')
const lib = await readFile(PLUGIN + 'lib/client.js', 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${src.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
rec('H5 lib/client.js equals the in-memory build transform of src/client.js', lib === expected, {
  src_sha: sha(Buffer.from(src, 'utf8')), lib_sha: sha(Buffer.from(lib, 'utf8')), expected_sha: sha(Buffer.from(expected, 'utf8')),
  factory_occurrences: src.split('export function buildClient').length - 1,
})

// ---- 4. fixture + manifest ----
rec('H6 manifest is F5BCA69… / 2123 B', current['test/fixtures/p0-contract/manifest.json'].sha256 === 'F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57' && current['test/fixtures/p0-contract/manifest.json'].bytes === 2123, current['test/fixtures/p0-contract/manifest.json'])

// ---- 5. the restored R2 artifact: what it is and what it is not ----
const restored = JSON.parse(await readFile(ROOT + 'projects/workbench-p0/artifacts/model-dispatch-frontend-r2-hashes.json', 'utf8'))
const r1 = JSON.parse(await readFile(ROOT + 'projects/workbench-p0/artifacts/model-dispatch-frontend-r1-hashes.json', 'utf8'))
const afterMatchesReviewerRows = Object.keys(anchor).every(rel => restored.after?.[rel]?.sha256 === anchor[rel].sha256 && restored.after?.[rel]?.bytes === anchor[rel].bytes)
const beforeMatchesR1 = Object.keys(r1.after).every(rel => restored.before?.[rel]?.sha256 === r1.after[rel].sha256 && restored.before?.[rel]?.bytes === r1.after[rel].bytes)
const restoredBuf = await readFile(ROOT + 'projects/workbench-p0/artifacts/model-dispatch-frontend-r2-hashes.json')
out.incident = {
  original_observed: { bytes: 6341, mtime: '2026-11-20T15:26:53+08:00', source: 'reviewer observation before R3' },
  current_restored: { bytes: restoredBuf.length, mtime: 'from filesystem', sha256: sha(restoredBuf), generated_at: restored.generated_at },
  after_matches_reviewer_rows: afterMatchesReviewerRows,
  before_matches_r1_after_block: beforeMatchesR1,
  extra_fields_introduced: Object.keys(restored).filter(k => !['generated_at', 'task', 'revision', 'allowed_write_paths', 'anchor', 'files_tracked', 'protected_zero_drift', 'drift', 'changed_authorized', 'bundle_matches_source_transform', 'before', 'after'].includes(k)),
  bundle_flag_is_literal: true,
  notes: 'rows were re-derived from the reviewer log; the original bytes were not preserved, so this file is a reconstruction, not the delivered R2 artifact',
}
rec('H7 the restored R2 file carries the reviewer R2 rows', afterMatchesReviewerRows, { bytes: restoredBuf.length, original_observed_bytes: 6341 })
rec('H8 the restored R2 file is NOT the delivered artifact (size/hash differ; generated_at is the restore time)', restoredBuf.length !== 6341 && restored.generated_at.startsWith('2026-11-20T07:42'), { bytes: restoredBuf.length, generated_at: restored.generated_at })
rec('H9 the restored file declares its reconstruction source in-band', typeof restored.after_source === 'string' && restored.after_source.includes('model-003-r2-review-hashes-utf8.txt'), { after_source: (restored.after_source || '').slice(0, 80) })

// ---- 6. my own prior evidence must be untouched ----
const prior = [
  ['projects/workbench-p0/reports/model-003-review.md', '3203C06DE4FC341A4E81A48E51BFB6467DF8E2A880379A62E1BD92D8BF41C104', 24003],
  ['projects/workbench-p0/reports/model-003-r1-review.md', '24AA8DFD999FA7D6DE4C7CEFCBC46DD23E323B4A6CDA43B0B005037F5AA42423', 18760],
  ['projects/workbench-p0/reports/model-003-r2-review.md', '65C939C7C94E67AAEC0D118D9BC6C537478AB07DF13FFD57A6229CA0494CDFDC', 12920],
]
out.prior_evidence = []
for (const [rel, want, bytes] of prior) {
  const buf = await readFile(ROOT + rel)
  const h = sha(buf)
  out.prior_evidence.push({ rel, bytes: buf.length, sha256: h, matches_recorded: h === want && buf.length === bytes })
}
rec('H10 the reviewer v1/R1/R2 reports are byte-identical to the recorded hashes', out.prior_evidence.every(r => r.matches_recorded), out.prior_evidence.map(r => r.matches_recorded))

out.results = results
out.summary = { failed: results.filter(r => !r.ok).map(r => r.id), changed_vs_r2: changed, restored_r2_bytes: restoredBuf.length }
await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ failed: out.summary.failed, changed: changed, incident: out.incident }, null, 2))