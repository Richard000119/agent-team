// INTEGRATE-001 independent reviewer probe #5: claims audit (manifest / README / evidence log / artifacts).
import { readFileSync, existsSync, readdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const ROOT = 'D:\\技术研发部\\agent-team'
const P = join(ROOT, 'plugin', 'dsh-agent-team')
const A = join(ROOT, 'projects', 'workbench-p0', 'artifacts')
const R = join(ROOT, 'projects', 'workbench-p0', 'reports')
const U = join(A, 'integrate-001-review-unpacked', 'package')
const sha256 = b => createHash('sha256').update(b).digest('hex').toUpperCase()
const readJ = p => JSON.parse(readFileSync(p, 'utf8'))
const text = p => readFileSync(p, 'utf8')

const manifest = readJ(join(A, 'integration-manifest.json'))
const tarProbe = readJ(join(R, 'integrate-001-review-tarball.json'))
const freeze = readJ(join(R, 'integrate-001-review-freeze.json'))
const readme = text(join(P, 'README.md'))
const readmeLines = readme.split(/\r?\n/)
const pkg = readJ(join(P, 'package.json'))
const checklist = text(join(A, 'integration-release-checklist.md'))
const log = text(join(A, 'integration-utf8.txt'))

// A. manifest packaged_files vs independently unpacked
const manRows = manifest.packaged_files
const manMismatch = []
for (const row of manRows) {
  const abs = join(U, row.path)
  if (!existsSync(abs)) { manMismatch.push({ path: row.path, reason: 'missing' }); continue }
  const b = readFileSync(abs)
  if (b.length !== row.bytes || sha256(b) !== row.sha256) manMismatch.push({ path: row.path, bytes: b.length, sha256: sha256(b), declared_bytes: row.bytes, declared_sha256: row.sha256 })
}
const unpackedFiles = []
const walk = d => { for (const e of readdirSync(d, { withFileTypes: true })) { const p = join(d, e.name); if (e.isDirectory()) walk(p); else unpackedFiles.push(join(d, e.name).slice(U.length + 1).split('\\').join('/')) } }
walk(U)
const manifestExtra = unpackedFiles.filter(f => !manRows.some(r => r.path === f))
const manifestMissing = manRows.map(r => r.path).filter(f => !unpackedFiles.includes(f))

// B. tarball identity in manifest vs my computation
const idCheck = {
  bytes: manifest.tarball.final_candidate.bytes === tarProbe.tarball.final.bytes,
  sha256: manifest.tarball.final_candidate.sha256 === tarProbe.tarball.final.sha256,
  shasum: manifest.tarball.final_candidate.npm_shasum === tarProbe.tarball.final.npm_shasum,
  integrity: manifest.tarball.final_candidate.npm_integrity === tarProbe.tarball.final.integrity,
  entryCount: manifest.tarball.final_candidate.npm_entryCount === 23,
  old_sha256: manifest.tarball.superseded_first_pack.sha256 === tarProbe.tarball.superseded_first_pack.sha256,
  old_bytes: manifest.tarball.superseded_first_pack.bytes === tarProbe.tarball.superseded_first_pack.bytes
}

// C. README required disclosures
const req = [
  ['candidate', /候选包/], ['not_installed', /尚未安装/], ['not_deployed', /尚未部署/],
  ['gui_not_verified', /未经过真实 GUI 验证|未.*真实 GUI/],
  ['http_schema_not_verified', /HTTP\/Schema 验证/],
  ['default_disabled', /enabled.{0,3}false|enabled=false/i],
  ['empty_allowlist', /allowlist 为空|allowedRoutes.*\[\]/],
  ['default_not_host_config', /不等于.*宿主|宿主当前已启用/],
  ['explicit_only', /explicit-only/], ['no_inherit', /不实现继承/],
  ['schema1_readonly', /schema 1 只读/], ['accepted_occupancy', /accepted.*持续占用/],
  ['workspace_agent_team_py', /agent_team\.py/], ['sqlite_workspace_only', /p0\.sqlite3/],
  ['node_runtime', /Node\.js/], ['bundled_python', /bundled Python/], ['schemastery_dep', /schemastery/],
  ['runtime_dispatch_not_verified', /runtimeDispatchAccepted.{0,6}未验/],
  ['host_request_model_null', /hostRequestModel.*null/], ['verification_unavailable', /verificationStatus.{0,6}unavailable/],
  ['supplier_unknown', /supplierExecution.{0,6}unknown/], ['next_version_tbd', /下一版本号待定/],
  ['three_python_same_dir', /三个 Python 脚本必须在同一个 `src\/` 目录|同一.*src/],
  ['js_count_15', /`src\/\*\.js`（15 个）/]
]
const reqResults = req.map(([id, re]) => ({ id, pass: re.test(readme) }))
// affirmative "live/effective/proven" claims: every hit line must be a negation
const affirmativeHits = readmeLines.map((l, i) => ({ line: i + 1, text: l })).filter(x => /已上线|已生效|已证明/.test(x.text))
  .map(x => ({ ...x, negated: /不|未|非|不能|不是/.test(x.text) }))

// D. files-array coverage of the 23 members
const patterns = pkg.files
const memberList = tarProbe.members.files
const covered = memberList.map(f => {
  const hit = f === 'package.json' || patterns.some(p => {
    if (p === f) return true
    const re = new RegExp('^' + p.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$')
    return re.test(f)
  })
  return { file: f, covered: hit }
})
const uncovered = covered.filter(c => !c.covered)

// E. referenced artifacts existence
const refs = [
  'integration-manifest.json', 'integration-release-checklist.md', 'integration-utf8.txt',
  'integration-protection-before.json', 'integration-protection-after.json', 'integration-protection-diff.json',
  'integration-recoverable-package.json.before', 'integration-recoverable-README.md.before',
  'integration-r3-freeze-check.json', 'integration-static-scan.json', 'integration-dryrun-analysis.json',
  'integration-unpacked-compare-final.json', 'integration-smoke-unpacked-final.json',
  'integration-bundle-recompute-final.json', 'integration-product-diff.json'
]
const artifactExistence = refs.map(f => ({ file: f, exists: existsSync(join(A, f)) }))

// F. evidence log stats
const exitCodes = [...log.matchAll(/^exit_code\s*:\s*(\d+)/gm)].map(m => Number(m[1]))
const exitCounts = exitCodes.reduce((a, c) => (a[c] = (a[c] ?? 0) + 1, a), {})
const packCommands = [...log.matchAll(/^command\s+:\s+"([^"]*npm\.cmd pack[^"]*)"/gm)].map(m => m[1])
const packCommandsWithoutIgnore = packCommands.filter(c => !c.includes('--ignore-scripts'))
const forbiddenExec = {
  py_compile_or_compileall: /py_compile|compileall/.test(log),
  npm_install_or_ci: /npm (install|ci)\b/.test(log),
  node_scripts_build_executed: /(^|\s)node scripts[\\/]build\.mjs/.test(log)
}
const tarChdirFailurePresent = /could not chdir/.test(log)
const retrySuccessAfterFailure = /retry after creating the target dir \(exit=0\)/.test(log)

// G. checklist claims consistency
const checklistClaims = {
  exact_match_count_37_claimed: /exact_match_count = 37/.test(checklist),
  freeze_37_reconstructed: freeze.r3.freeze_pre_edit.exact === 37,
  changed_2_claimed: /changed = 2/.test(checklist),
  changed_2_actual: freeze.protection.changed_count === 2,
  pyc_2_pre_existing_claimed: /2 个既有/.test(checklist),
  pyc_2_actual: freeze.pycache_workspace.files.length === 2,
  exclusion_violations_zero_claimed: /exclusion_violations = 0/.test(checklist),
  exclusion_zero_actual: tarProbe.members.exclusion_hits.length === 0
}

const out = {
  task: 'INTEGRATE-001', reviewer_probe: true,
  manifest_vs_independent_unpack: {
    declared_rows: manRows.length, unpacked_files: unpackedFiles.length,
    mismatches: manMismatch, extra_in_unpack: manifestExtra, missing_from_unpack: manifestMissing,
    all_identical: manMismatch.length === 0 && manifestExtra.length === 0 && manifestMissing.length === 0
  },
  tarball_identity_manifest_matches_probe: idCheck,
  readme_requirements: { passed: reqResults.filter(r => r.pass).length, total: reqResults.length, failures: reqResults.filter(r => !r.pass) },
  readme_affirmative_claims: { hits: affirmativeHits, all_negated: affirmativeHits.every(h => h.negated) },
  files_glob_coverage: { uncovered, all_covered: uncovered.length === 0 },
  artifact_existence: artifactExistence,
  missing_referenced_artifacts: artifactExistence.filter(a => !a.exists).map(a => a.file),
  evidence_log: {
    exit_counts: exitCounts, total_steps: exitCodes.length,
    pack_commands: packCommands, pack_commands_without_ignore_scripts: packCommandsWithoutIgnore,
    forbidden_exec: forbiddenExec, tar_chdir_failure_present: tarChdirFailurePresent, retry_success_present: retrySuccessAfterFailure
  },
  checklist_claims: checklistClaims,
  version: { package_json: pkg.version, src_index_js: freeze.product.package_json.version_in_src_index_js },
  pyc_workspace_files: freeze.pycache_workspace.files
}
writeFileSync(join(R, 'integrate-001-review-claims.json'), JSON.stringify(out, null, 2) + '\n', 'utf8')

const ok = (b) => b ? 'PASS' : 'FAIL'
console.log('== manifest vs my unpack ==')
console.log(`${ok(out.manifest_vs_independent_unpack.all_identical)} rows=${manRows.length} unpacked=${unpackedFiles.length} mismatches=${manMismatch.length}`)
console.log('== tarball identity (manifest vs my hash) == ' + ok(Object.values(idCheck).every(Boolean)) + ' ' + JSON.stringify(idCheck))
console.log('== README requirements == ' + `${out.readme_requirements.passed}/${out.readme_requirements.total}`)
if (out.readme_requirements.failures.length) console.log('  missing: ' + out.readme_requirements.failures.map(f => f.id).join(','))
console.log('== README affirmative claims all negated == ' + ok(out.readme_affirmative_claims.all_negated))
for (const h of affirmativeHits) console.log(`  L${h.line} negated=${h.negated}: ${h.text.trim().slice(0, 90)}`)
console.log('== files globs cover all 23 == ' + ok(out.files_glob_coverage.all_covered))
console.log('== missing referenced artifacts == ' + (out.missing_referenced_artifacts.length ? out.missing_referenced_artifacts.join(',') : 'none'))
console.log('== evidence log == steps=' + exitCodes.length + ' exits=' + JSON.stringify(exitCounts))
console.log('  pack_commands=' + packCommands.length + ' without_ignore_scripts=' + packCommandsWithoutIgnore.length)
console.log('  forbidden_exec=' + JSON.stringify(forbiddenExec) + ' tar_fail_logged=' + tarChdirFailurePresent + ' retry_ok=' + retrySuccessAfterFailure)
console.log('== checklist claims == ' + JSON.stringify(checklistClaims))
console.log('== version == pkg=' + pkg.version + ' index=' + freeze.product.package_json.version_in_src_index_js)
console.log('== workspace pyc == ' + JSON.stringify(out.pyc_workspace_files.map(f => ({ name: f.name, mtime: f.mtime }))))