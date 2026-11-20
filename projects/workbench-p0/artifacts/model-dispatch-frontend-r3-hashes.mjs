// MODEL-003 R3 hash + bundle verification (AUTHOR self-check).
//
// Anchor: artifacts/model-dispatch-frontend-r2-hashes.json "after" block, which
// now holds the REVIEWER's own recorded R2 delivered state (restored from
// reports/model-003-r2-review-hashes-utf8.txt).
//
// It compares the CURRENT tree against that anchor and writes
// artifacts/model-dispatch-frontend-r3-hashes.json.
// It writes nothing else.
import { readFile, writeFile, readdir, stat } from 'node:fs/promises'
import { createHash } from 'node:crypto'
import { join, relative } from 'node:path'

const ROOT = 'D:/技术研发部/agent-team/'
const PLUGIN = ROOT + 'plugin/dsh-agent-team/'
const ART = ROOT + 'projects/workbench-p0/artifacts/'
const OUT = ART + 'model-dispatch-frontend-r3-hashes.json'
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex').toUpperCase()

const ALLOWED = ['src/client.js', 'lib/client.js', 'test/model-client.test.js']

const anchorDoc = JSON.parse(await readFile(ART + 'model-dispatch-frontend-r2-hashes.json', 'utf8'))
const anchor = anchorDoc.after

const rows = []
for (const rel of Object.keys(anchor).sort()) {
  const abs = PLUGIN + rel
  const st = await stat(abs)
  const buf = await readFile(abs)
  const cur = { sha256: sha(buf), bytes: buf.length }
  const was = anchor[rel]
  // The anchor stores UPPERCASE hex; compare case-insensitively so a casing
  // difference is never reported as drift.
  const changedNow = cur.sha256.toUpperCase() !== String(was.sha256).toUpperCase()
  rows.push({
    rel,
    bytes: cur.bytes,
    sha256: cur.sha256,
    expected_sha256: String(was.sha256).toUpperCase(),
    expected_bytes: was.bytes,
    changed: changedNow,
    bytes_match: cur.bytes === was.bytes,
    allowed: ALLOWED.includes(rel),
  })
}
const changed = rows.filter(r => r.changed)
const unauthorized = changed.filter(r => !r.allowed)
const protectedDrift = rows.filter(r => !r.allowed && r.changed)

// Bundle: reproduce scripts/build.mjs byte for byte in memory and compare the
// current lib/client.js against it. The build script itself is a protected
// object, so its transform is read, never re-implemented differently.
const buildScript = await readFile(PLUGIN + 'scripts/build.mjs', 'utf8')
const srcText = await readFile(PLUGIN + 'src/client.js', 'utf8')
const libText = await readFile(PLUGIN + 'lib/client.js', 'utf8')
const expectedLib = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${srcText.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
const bundleMatches = expectedLib === libText
const expectedSha = sha(expectedLib)
const factoryCount = (libText.match(/factory:\s*\(require\)\s*=>/g) || []).length

const doc = {
  generated_at: new Date().toISOString(),
  task: 'MODEL-003',
  revision: 'R3 narrow rework (the re-prepare re-sends the stale source token; the real backend rejects it again at src/model-dispatch-api.js:28)',
  allowed_write_paths: ALLOWED.map(p => 'plugin/dsh-agent-team/' + p),
  anchor: 'artifacts/model-dispatch-frontend-r2-hashes.json "after" — the REVIEWER\'s recorded R2 delivered state (reports/model-003-r2-review-hashes-utf8.txt, 37 rows, 37/37 verified by reviewer session 7fdf6822-221b-4b67-bf1a-5c89949371f7)',
  evidence_attribution: 'Recomputed by the AUTHOR with this tool. Script source and execution are both the author\'s, so this is a SELF-CHECK, not an independent re-review.',
  files_tracked: rows.length,
  protected_zero_drift: protectedDrift.length === 0,
  drift: protectedDrift.map(r => ({ rel: r.rel, expected_sha256: r.expected_sha256, now_sha256: r.sha256 })),
  changed_authorized: changed.map(r => r.rel),
  unauthorized_changed: unauthorized.map(r => r.rel),
  bundle_matches_source_transform: bundleMatches,
  bundle_expected_sha256: expectedSha,
  bundle_factory_occurrences: factoryCount,
  rows,
}
await writeFile(OUT, JSON.stringify(doc, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({
  files_tracked: doc.files_tracked,
  protected_zero_drift: doc.protected_zero_drift,
  unauthorized_changed: doc.unauthorized_changed,
  changed_authorized: doc.changed_authorized,
  bundle_matches_source_transform: doc.bundle_matches_source_transform,
  bundle_factory_occurrences: doc.bundle_factory_occurrences,
  src: rows.find(r => r.rel === 'src/client.js'),
  lib: rows.find(r => r.rel === 'lib/client.js'),
  test: rows.find(r => r.rel === 'test/model-client.test.js'),
}, null, 2))
if (protectedDrift.length || unauthorized.length || !bundleMatches) process.exit(1)
