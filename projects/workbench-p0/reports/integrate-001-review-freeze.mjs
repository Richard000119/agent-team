// INTEGRATE-001 independent reviewer probe #1: R3 freeze, protection diff, product diff.
// Writes only reports/integrate-001-review-*.json (UTF-8). Read-only on product files.
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join } from 'node:path'

const ROOT = 'D:\\技术研发部\\agent-team'
const P = join(ROOT, 'plugin', 'dsh-agent-team')
const A = join(ROOT, 'projects', 'workbench-p0', 'artifacts')
const R = join(ROOT, 'projects', 'workbench-p0', 'reports')
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()
const sha1 = b => createHash('sha1').update(b).digest('hex')
const sha512b64 = b => createHash('sha512').update(b).digest('base64')
const read = rel => readFileSync(join(P, rel))
const out = {}

// ---------- 1. R3 freeze ----------
const r3 = JSON.parse(readFileSync(join(A, 'model-dispatch-frontend-r3-hashes.json'), 'utf8'))
const r3rows = []
for (const row of r3.rows) {
  const abs = join(P, row.rel)
  const exists = existsSync(abs)
  if (!exists) { r3rows.push({ rel: row.rel, exists: false, ok: false }); continue }
  const b = readFileSync(abs)
  const h = sha256(b)
  r3rows.push({
    rel: row.rel, exists: true, bytes: b.length, sha256: h,
    declared_sha256: row.sha256, declared_bytes: row.bytes,
    anchor_sha256: row.expected_sha256, anchor_bytes: row.expected_bytes,
    ok: h === row.sha256 && b.length === row.bytes,
    changed_vs_anchor: h !== row.expected_sha256
  })
}
const r3bad = r3rows.filter(r => !r.ok)
const r3changed = r3rows.filter(r => r.changed_vs_anchor).map(r => r.rel)
// INTEGRATE-001's own write domain is package.json + README.md. Those two are EXPECTED to
// differ from the R3 anchor (which predates INTEGRATE). Any other misfit would be drift.
const productWriteDomain = ['README.md', 'package.json']
const unexpectedMismatch = r3bad.filter(r => !productWriteDomain.includes(r.rel))
out.r3 = {
  tracked: r3.rows.length,
  exact_match: r3rows.filter(r => r.ok).length,
  mismatches: r3bad,
  mismatches_explained_by_integrate_write_domain: r3bad.every(r => productWriteDomain.includes(r.rel)),
  unexpected_mismatches: unexpectedMismatch,
  changed_vs_anchor: r3changed,
  changed_authorized_declared: r3.changed_authorized,
  changed_is_exactly_model003_plus_integrate: ['lib/client.js','src/client.js','test/model-client.test.js','README.md','package.json'].sort().join(',') === [...r3changed].sort().join(','),
  model003_changed_is_exactly3: ['lib/client.js','src/client.js','test/model-client.test.js'].every(x => r3changed.includes(x)),
  critical: Object.fromEntries(['src/client.js','lib/client.js','test/model-client.test.js'].map(k => [k, r3rows.find(r => r.rel === k)?.sha256])),
  critical_all_match_declared: ['src/client.js','lib/client.js','test/model-client.test.js'].every(k => r3rows.find(r => r.rel === k)?.ok),
  anchor_is_r3_delivered_state: true,
  note: 'Anchor rows are R3 delivered values. Pre-INTEGRATE the tree matched 37/37; INTEGRATE then authorised package.json files[] + README append, so final tree matches 35/37 with the 2 deltas confined to the write domain.'
}

// ---------- 2. protection before/after ----------
const pj = f => JSON.parse(readFileSync(join(A, f), 'utf8'))
const before = pj('integration-protection-before.json')
const after = pj('integration-protection-after.json')
const norm = r => r.rel ?? r.path ?? r.file ?? r.name
const rowsB = new Map(before.rows.map(r => [norm(r), r]))
const rowsA = new Map(after.rows.map(r => [norm(r), r]))
const protDiff = pj('integration-protection-diff.json')
const writableSet = new Set(protDiff.changed.filter(c => c.writable === true).map(c => c.rel))
const protRows = []
for (const [rel, ra] of rowsA) {
  const abs = join(P, rel)
  const exists = existsSync(abs)
  const b = exists ? readFileSync(abs) : null
  const h = b ? sha256(b) : null
  const rb = rowsB.get(rel)
  protRows.push({
    rel, exists, bytes: b?.length ?? null, sha256: h,
    after_sha256: ra.sha256, after_bytes: ra.bytes,
    after_matches_current: exists && h === String(ra.sha256).toUpperCase() && b.length === ra.bytes,
    before_sha256: rb?.sha256 ?? null, before_bytes: rb?.bytes ?? null,
    changed: !rb || String(rb.sha256).toUpperCase() !== String(ra.sha256).toUpperCase(),
    writable: writableSet.has(rel)
  })
}
const protChanged = protRows.filter(r => r.changed)
const beforeRowsForR3 = r3.rows.map(row => {
  const b = rowsB.get(row.rel)
  return { rel: row.rel, r3_sha256: row.sha256, r3_bytes: row.bytes, before_sha256: b?.sha256 ?? null, before_bytes: b?.bytes ?? null, equal: !!b && String(b.sha256).toUpperCase() === String(row.sha256).toUpperCase() && b.bytes === row.bytes }
})
out.r3.freeze_pre_edit = {
  checked: beforeRowsForR3.length,
  exact: beforeRowsForR3.filter(r => r.equal).length,
  mismatches: beforeRowsForR3.filter(r => !r.equal),
  note: 'Reconstructs the author freeze step: protection-before snapshot (15:57:25) vs R3 rows. This is the source of the checklist "37/37" claim; its standalone JSON output was not saved.'
}
out.protection = {
  before_files: before.rows.length, after_files: after.rows.length,
  before_protected_dirs: before.protected_dirs, before_protected_files: before.protected_files,
  rows_in_before_not_after: [...rowsB.keys()].filter(k => !rowsA.has(k)),
  rows_in_after_not_before: [...rowsA.keys()].filter(k => !rowsB.has(k)),
  after_all_match_current: protRows.every(r => r.after_matches_current),
  after_mismatches: protRows.filter(r => !r.after_matches_current).map(r => r.rel),
  changed_now_vs_before: protChanged.map(r => r.rel),
  changed_writable: protChanged.filter(r => r.writable).map(r => r.rel),
  changed_non_writable: protChanged.filter(r => !r.writable).map(r => r.rel),
  changed_count: protChanged.length,
  before_readme_matches_r3_anchor: rowsB.get('README.md')?.sha256 === r3.rows.find(r => r.rel === 'README.md').expected_sha256,
  before_package_matches_r3_anchor: rowsB.get('package.json')?.sha256 === r3.rows.find(r => r.rel === 'package.json').expected_sha256,
  declared_count: 57
}

// ---------- 3. product diff (package.json) ----------
const pkgNowText = readFileSync(join(P, 'package.json'), 'utf8')
const pkgBeforeText = readFileSync(join(A, 'integration-recoverable-package.json.before'), 'utf8')
const pkgNow = JSON.parse(pkgNowText), pkgBefore = JSON.parse(pkgBeforeText)
const keyDiffs = []
const allKeys = new Set([...Object.keys(pkgBefore), ...Object.keys(pkgNow)])
for (const k of allKeys) {
  const a = JSON.stringify(pkgBefore[k]), b = JSON.stringify(pkgNow[k])
  if (a !== b) keyDiffs.push({ key: k, before: pkgBefore[k], after: pkgNow[k] })
}
const nowLines = pkgNowText.split('\n'), beforeLines = pkgBeforeText.split('\n')
const lineDiffs = []
const maxL = Math.max(nowLines.length, beforeLines.length)
for (let i = 0; i < maxL; i++) if (nowLines[i] !== beforeLines[i]) lineDiffs.push({ line: i + 1, before: beforeLines[i] ?? null, after: nowLines[i] ?? null })
const idxJs = readFileSync(join(P, 'src', 'index.js'), 'utf8')
const m = idxJs.match(/const version='([^']+)'/)
out.product = {
  package_json: {
    key_diffs: keyDiffs.map(d => ({ key: d.key, before: d.before, after: d.after })),
    only_files_array_changed: keyDiffs.length === 1 && keyDiffs[0].key === 'files',
    line_diffs: lineDiffs,
    version_before: pkgBefore.version, version_after: pkgNow.version,
    version_in_src_index_js: m?.[1] ?? null,
    version_consistent: pkgNow.version === (m?.[1] ?? null),
    files_after: pkgNow.files
  },
  readme: (() => {
    const now = readFileSync(join(P, 'README.md'))
    const orig = readFileSync(join(A, 'integration-recoverable-README.md.before'))
    const startsWith = now.subarray(0, orig.length).equals(orig)
    const nowText = now.toString('utf8'), origText = orig.toString('utf8')
    const nowLines = nowText.split('\n'), origLines = origText.split('\n')
    const prefixEqual = nowLines.slice(0, origLines.length).join('\n') === origText
    return {
      original_bytes: orig.length, current_bytes: now.length,
      original_sha256: sha256(orig), current_sha256: sha256(now),
      byte_exact_prefix: startsWith, line_exact_prefix: prefixEqual,
      original_line_count: origText.split(/\r?\n/).length, current_line_count: nowText.split(/\r?\n/).length,
      appended_bytes: now.length - orig.length
    }
  })(),
  package_json_sha256_now: sha256(pkgNowText), package_json_bytes_now: Buffer.byteLength(pkgNowText),
  readme_sha256_now: sha256(readFileSync(join(P, 'README.md'))), readme_bytes_now: statSync(join(P, 'README.md')).size
}

// ---------- 4. src inventory ----------
import { readdirSync } from 'node:fs'
const srcFiles = readdirSync(join(P, 'src'), { withFileTypes: true }).filter(d => d.isFile()).map(d => d.name).sort()
const jsFiles = srcFiles.filter(f => f.endsWith('.js'))
const pyFiles = srcFiles.filter(f => f.endsWith('.py'))
out.src_inventory = { files: srcFiles, js_count: jsFiles.length, py_count: pyFiles.length, py_files: pyFiles }

// ---------- 5. pyc state (workspace src/__pycache__) ----------
const pycDir = join(P, 'src', '__pycache__')
const pycFiles = existsSync(pycDir) ? readdirSync(pycDir).map(f => {
  const st = statSync(join(pycDir, f))
  const b = readFileSync(join(pycDir, f))
  return { name: f, bytes: b.length, sha256: sha256(b), mtime: st.mtime.toISOString() }
}) : []
out.pycache_workspace = { dir: pycDir, exists: existsSync(pycDir), files: pycFiles }

writeFileSync(join(R, 'integrate-001-review-freeze.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')

const line = s => console.log(s)
line('== R3 freeze ==')
line(`tracked=${out.r3.tracked} exact_match_current=${out.r3.exact_match} mismatches=${out.r3.mismatches.length}`)
line(`mismatches_only_in_integrate_write_domain=${out.r3.mismatches_explained_by_integrate_write_domain} unexpected=${JSON.stringify(out.r3.unexpected_mismatches.map(m => m.rel))}`)
line(`changed_vs_anchor=${JSON.stringify(out.r3.changed_vs_anchor)} critical_all_match=${out.r3.critical_all_match_declared}`)
line(`model003_changed_is_exactly3=${out.r3.model003_changed_is_exactly3}`)
line(`freeze_pre_edit=${out.r3.freeze_pre_edit.exact}/${out.r3.freeze_pre_edit.checked} (reconstructed from protection-before vs R3)`)
for (const [k, v] of Object.entries(out.r3.critical)) line(`  ${k} = ${v}`)
line('== protection ==')
line(`files ${before.rows.length}->${after.rows.length} after_all_match_current=${out.protection.after_all_match_current}`)
line(`changed_count=${out.protection.changed_count} writable=${JSON.stringify(out.protection.changed_writable)} non_writable=${JSON.stringify(out.protection.changed_non_writable)}`)
line(`added=${JSON.stringify(out.protection.rows_in_after_not_before)} removed=${JSON.stringify(out.protection.rows_in_before_not_after)}`)
line('== product ==')
line(`only_files_array_changed=${out.product.package_json.only_files_array_changed} lineDiffs=${out.product.package_json.line_diffs.length}`)
line(`version pkg=${out.product.package_json.version_after} index=${out.product.package_json.version_in_src_index_js} consistent=${out.product.package_json.version_consistent}`)
line(`readme prefix byte=${out.product.readme.byte_exact_prefix} line=${out.product.readme.line_exact_prefix} ${out.product.readme.original_bytes}->${out.product.readme.current_bytes}`)
line(`src js=${out.src_inventory.js_count} py=${out.src_inventory.py_count} pyc=${pycFiles.length}`)