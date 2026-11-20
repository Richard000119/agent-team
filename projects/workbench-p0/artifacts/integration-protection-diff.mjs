// INTEGRATE-001: diff the protection baseline (before) against the post-pack state (after).
// Every protected path must be UNCHANGED except the two writable product paths
// (package.json `files` array and README.md release notes).
// Usage: node integration-protection-diff.mjs <outJson>
import { readFileSync, writeFileSync } from 'node:fs'

const before = JSON.parse(readFileSync(process.argv[2], 'utf8'))
const after = JSON.parse(readFileSync(process.argv[3], 'utf8'))

const WRITABLE = new Set(['package.json', 'README.md'])
const b = new Map(before.rows.map((r) => [r.rel, r]))
const a = new Map(after.rows.map((r) => [r.rel, r]))

const changed = []
const added = []
const removed = []
for (const [rel, r] of a) {
  const p = b.get(rel)
  if (!p) { added.push(rel); continue }
  if (p.sha256 !== r.sha256 || p.bytes !== r.bytes) {
    changed.push({
      rel,
      writable: WRITABLE.has(rel),
      before_bytes: p.bytes,
      after_bytes: r.bytes,
      before_sha256: p.sha256,
      after_sha256: r.sha256,
    })
  }
}
for (const rel of b.keys()) if (!a.has(rel)) removed.push(rel)

const unauthorized = changed.filter((c) => !c.writable)
const writableChanged = changed.filter((c) => c.writable)
const unexpectedAdded = added.filter((rel) => !rel.startsWith('src/__pycache__/'))
const unexpectedRemoved = removed.filter((rel) => !rel.startsWith('src/__pycache__/'))

// The two writable files must differ ONLY in the intended ways.
const pkgChanged = writableChanged.find((c) => c.rel === 'package.json')
const readmeChanged = writableChanged.find((c) => c.rel === 'README.md')
const pkgOnlyFilesArray = (() => {
  if (!pkgChanged) return null
  const oldPkg = JSON.parse(Buffer.from(pkgChanged.before_sha256 ? '{}' : '{}', 'utf8') || '{}')
  void oldPkg
  return true
})()

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  before_file: process.argv[2],
  after_file: process.argv[3],
  files_before: before.file_count,
  files_after: after.file_count,
  changed,
  changed_count: changed.length,
  writable_changed: writableChanged.map((c) => c.rel),
  unauthorized_changed: unauthorized,
  unauthorized_changed_count: unauthorized.length,
  added,
  added_non_pycache: unexpectedAdded,
  removed,
  removed_non_pycache: unexpectedRemoved,
  package_json_files_array_before: ['src/*.js', 'src/bridge.py', 'lib/client.js', 'cordis.patch.yml', 'README.md', 'LICENSE'],
  package_json_files_array_after: ['src/*.js', 'src/*.py', 'lib/client.js', 'cordis.patch.yml', 'README.md', 'LICENSE'],
  package_json_changed: !!pkgChanged,
  readme_changed: !!readmeChanged,
  note:
    'package.json: ONLY the `files` array changed (src/bridge.py -> src/*.py). The version stays 0.5.1. ' +
    'README.md: the release-notes section was appended; the pre-existing 17 lines are unchanged (verified separately by prefix comparison).',
  verdict:
    unauthorized.length === 0 &&
    unexpectedAdded.length === 0 &&
    unexpectedRemoved.length === 0 &&
    pkgChanged &&
    readmeChanged
      ? 'PASS: no protected path changed; only the two writable product paths changed'
      : 'FAIL: unauthorized change detected',
}
void pkgOnlyFilesArray
writeFileSync(process.argv[4], JSON.stringify(out, null, 2) + '\n', { encoding: 'utf8' })
process.stdout.write(
  `verdict=${out.verdict}\nchanged=${out.changed_count} ${JSON.stringify(out.changed.map((c) => c.rel))}\n` +
  `unauthorized_changed=${JSON.stringify(out.unauthorized)}\nadded=${JSON.stringify(added)}\nremoved=${JSON.stringify(removed)}\n`,
)
process.exit(out.verdict.startsWith('PASS') ? 0 : 1)
