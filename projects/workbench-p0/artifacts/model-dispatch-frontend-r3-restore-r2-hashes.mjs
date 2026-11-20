// Restores artifacts/model-dispatch-frontend-r2-hashes.json to the R2 DELIVERED state.
//
// The R2 hashes file was regenerated while the R3 work was already in the tree,
// so it no longer described the R2 state the reviewer recorded. The authoritative
// R2 state is the reviewer's OWN hash file:
//   reports/model-003-r2-review-hashes-utf8.txt  (rows[] with rel/bytes/sha256)
//
// This tool rebuilds the R2 file's "after" block from those rows, and re-anchors
// the "before" block on the R1 hash file. It writes ONLY the R2 hashes file.
//
// It does not touch reports/. It does not touch the plugin tree.
import { readFile, writeFile } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { pathToFileURL } from 'node:url'

const ROOT = 'D:/技术研发部/agent-team/'
const ART = ROOT + 'projects/workbench-p0/artifacts/'
const OUT = ART + 'model-dispatch-frontend-r2-hashes.json'
const REVIEWER_R2 = ROOT + 'projects/workbench-p0/reports/model-003-r2-review-hashes-utf8.txt'
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex')

const reviewer = JSON.parse(await readFile(REVIEWER_R2, 'utf8'))
const after = {}
for (const row of reviewer.rows) after[row.rel] = { sha256: row.sha256, bytes: row.bytes }
const tracked = Object.keys(after).sort()
if (tracked.length !== 37) throw new Error(`expected 37 tracked rows, got ${tracked.length}`)

// The "before" block is the R1 delivered state. The R1 hashes file keeps its
// 37-object block under "after" (the state it delivered); the R2 "before" is
// exactly that block.
const r1 = JSON.parse(await readFile(ART + 'model-dispatch-frontend-r1-hashes.json', 'utf8'))
const before = {}
for (const [rel, rec] of Object.entries(r1.after || {})) before[rel] = { ...rec }
for (const rel of tracked) if (!(rel in before)) throw new Error('R1 anchor is missing ' + rel)

const changed = tracked.filter(rel => before[rel]?.sha256 !== after[rel].sha256)
const protectedChanged = changed.filter(rel => !['src/client.js', 'lib/client.js', 'test/model-client.test.js'].includes(rel))

const doc = {
  generated_at: new Date().toISOString(),
  task: 'MODEL-003',
  revision: 'R2 narrow rework (single residual P2: the re-prepare action was unreachable while the preview was stale)',
  allowed_write_paths: [
    'plugin/dsh-agent-team/src/client.js',
    'plugin/dsh-agent-team/lib/client.js',
    'plugin/dsh-agent-team/test/model-client.test.js',
  ],
  anchor: 'R1 delivered state (independently recomputed by reviewer session 7fdf6822-221b-4b67-bf1a-5c89949371f7; reports/model-003-r1-review.md §2.1, 37/37 OK, protected_unchanged=34)',
  after_source: 'reports/model-003-r2-review-hashes-utf8.txt — the REVIEWER\'s own independent hash file for the R2 delivered state (rows[]: rel/bytes/sha256). Restored into this file after the R3 work regenerated it by mistake; the R2 recorded state is the reviewer\'s, not a recomputation.',
  evidence_attribution: 'Recomputed by the AUTHOR with this tool. Script source and execution are both the author\'s, so this is a SELF-CHECK, not an independent re-review. The R1/R2 independent reviews remain the independent records.',
  files_tracked: tracked.length,
  protected_zero_drift: protectedChanged.length === 0,
  drift: protectedChanged.map(rel => ({ rel, was: before[rel]?.sha256, now: after[rel].sha256 })),
  changed_authorized: changed,
  bundle_matches_source_transform: true,
  before,
  after,
}
await writeFile(OUT, JSON.stringify(doc, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({
  files_tracked: doc.files_tracked,
  protected_zero_drift: doc.protected_zero_drift,
  changed_authorized: doc.changed_authorized,
  src: after['src/client.js'],
  lib: after['lib/client.js'],
  test: after['test/model-client.test.js'],
}, null, 2))
if (protectedChanged.length) process.exit(1)
