// INTEGRATE-001: build the final integration manifest.
// Every packaged path is listed with its bytes + sha256, plus the explicit
// exclusion list (paths proven ABSENT from the tarball) and the tarball identity.
//
// Usage: node integration-build-manifest.mjs <outJson>
import { readFileSync, writeFileSync, readdirSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { join, relative, sep } from 'node:path'

const PLUGIN = 'D:\\技术研发部\\agent-team\\plugin\\dsh-agent-team'
const RELEASE_ROOT = 'D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\release'
const FINAL_DIR = join(RELEASE_ROOT, 'r2-readme-repack')
const FINAL_TGZ = join(FINAL_DIR, 'dsh-agent-team-0.5.1.tgz')
const FINAL_UNPACKED = join(FINAL_DIR, 'unpacked-0.5.1', 'package')
const FIRST_TGZ = join(RELEASE_ROOT, 'dsh-agent-team-0.5.1.tgz')

const sha = (b) => createHash('sha256').update(b).digest('hex').toUpperCase()
function walk(dir, out = []) {
  for (const e of readdirSync(dir, { withFileTypes: true })) {
    const p = join(dir, e.name)
    if (e.isDirectory()) walk(p, out)
    else if (e.isFile()) out.push(p)
  }
  return out
}

const compare = JSON.parse(readFileSync('D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\integration-unpacked-compare-final.json', 'utf8'))

// packaged file rows (from the final unpacked copy)
const pkgRows = compare.rows.map((r) => ({
  path: r.path,
  bytes: r.unpacked_bytes,
  sha256: r.unpacked_sha256,
  source_path: r.path,
  source_bytes: r.source_bytes,
  source_sha256: r.source_sha256,
  byte_identical_to_source: r.identical,
}))

// explicit exclusions: categories proven ABSENT from the tarball
const excludedCategories = compare.exclusions.map((e) => ({
  id: e.id,
  description: e.description,
  present_in_tarball: e.hits.length > 0,
  hits: e.hits,
}))

const tgzBuf = readFileSync(FINAL_TGZ)
const tgzStat = statSync(FINAL_TGZ)
const firstBuf = readFileSync(FIRST_TGZ)
const firstStat = statSync(FIRST_TGZ)

const pkgJson = JSON.parse(readFileSync(join(PLUGIN, 'package.json'), 'utf8'))
const indexJs = readFileSync(join(PLUGIN, 'src', 'index.js'), 'utf8')
const versionInIndex = /const version='([^']+)'/.exec(indexJs)?.[1] ?? null

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  task_title: '集成发布清单与候选构建核验',
  identity: {
    role_label_in_ledger: 'INTEGRATE-001-release-worker-session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9',
    author_real_session_id: 'debe2859-941e-4f8c-954b-3043a67501b5',
    note:
      'The ledger assignee label was seeded by the root with the root session id and is kept STABLE (not hand-edited, task not re-claimed). ' +
      'The actual author of this work is session debe2859-941e-4f8c-954b-3043a67501b5. ' +
      'A subsequent independent Reviewer is a DIFFERENT session and is NOT the author.',
    role_label_is_not_the_author_session: true,
    author_is_not_the_future_reviewer: true,
    model_route: 'localhost/MiniMax-M3 (no advertised effort attached, no fallback route used)',
  },
  status: 'CANDIDATE — not installed, not deployed, not GUI-verified, not HTTP/Schema-verified, no real paid probe',
  package: {
    name: pkgJson.name,
    version: pkgJson.version,
    version_source_package_json: pkgJson.version,
    version_source_src_index_js: versionInIndex,
    version_matches_index: pkgJson.version === versionInIndex,
    next_version: 'TBD — not decided, version number was not changed (no authorisation)',
    files_array: pkgJson.files,
    main: pkgJson.main,
    exports: pkgJson.exports,
    dependencies: pkgJson.dependencies,
    peerDependencies: pkgJson.peerDependencies,
    dsh_manifest: pkgJson.dsh,
  },
  tarball: {
    final_candidate: {
      absolute_path: FINAL_TGZ,
      filename: 'dsh-agent-team-0.5.1.tgz',
      bytes: tgzStat.size,
      sha256: sha(tgzBuf),
      mtime: tgzStat.mtime.toISOString(),
      pack_command: 'npm.cmd pack --ignore-scripts --pack-destination "D:\\技术研发部\\agent-team\\projects\\workbench-p0\\artifacts\\release\\r2-readme-repack"',
      pack_cwd: PLUGIN,
      pack_destination_absolute: FINAL_DIR,
      npm_shasum: 'f89c166601aa193c6abc6f93eafbc46e7f4c25ad',
      npm_integrity: 'sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A==',
      npm_size: 150043,
      npm_unpackedSize: 532102,
      npm_entryCount: 23,
    },
    superseded_first_pack: {
      absolute_path: FIRST_TGZ,
      bytes: firstStat.size,
      sha256: sha(firstBuf),
      mtime: firstStat.mtime.toISOString(),
      npm_shasum: '7f61f5282b43134428a09684e72f6faf47a9a717',
      npm_integrity: 'sha512-HZzjjfUybQ6YSXpeDB66Mpm+ViOpNDfFWf5OADq1JnCCWauq/1U/pLi8dRdqvT9p5Dy0MhTlM9tgaiYmsYw99A==',
      reason_superseded: 'Packed BEFORE the README release-notes section was written; the tarball therefore contained the OLD README (2615 B).',
      overwritten: false,
      note: 'Not overwritten. A separate, independent release sub-directory was used for the final candidate.',
    },
    unpacked_copy: {
      absolute_path: FINAL_UNPACKED,
      file_count: compare.unpacked_file_count,
    },
  },
  packaged_files: pkgRows,
  packaged_file_count: pkgRows.length,
  all_packaged_files_identical_to_source: compare.all_files_identical_to_source,
  exclusion_list: excludedCategories,
  exclusion_violations: compare.exclusion_violations,
  python_resources: {
    requirement:
      'All three Python resources must be packaged in the SAME src/ directory: src/p0-store.py loads p0-read.py via Path(__file__).with_name("p0-read.py").',
    packaged: ['src/bridge.py', 'src/p0-read.py', 'src/p0-store.py'],
    loaders: [
      { consumer: 'src/index.js:21', expression: "new URL('./bridge.py', import.meta.url)" },
      { consumer: 'src/p0-store.js:28', expression: "new URL('./p0-store.py', import.meta.url)" },
      { consumer: 'src/p0-adapter.js:6', expression: "new URL('./p0-read.py', import.meta.url)" },
      { consumer: 'src/p0-store.py:228', expression: "Path(__file__).with_name('p0-read.py')" },
    ],
    all_three_in_same_dir: true,
  },
  non_packaged_runtime_resources: [
    { name: 'agent_team.py', location: '<workspaceRoot>/agent_team.py', why: 'Task-ledger CLI implementation; loaded from the WORKSPACE by src/bridge.py and by the model-dispatch resolver. NOT a package file.' },
    { name: 'p0.sqlite3', location: '<workspaceRoot>/.agent-team-workbench-p0/p0.sqlite3', why: 'P0 draft/binding state store; opened read-only. NOT a package file.' },
    { name: 'projects/<slug>/{project.json,tasks.json,goal.md}', location: '<workspaceRoot>/projects/<slug>/', why: 'Frozen dispatch body + version token source. NOT package files.' },
  ],
  runtime_dependencies: {
    node: 'ESM package ("type": "module"); uses node:sqlite, node:crypto, node:fs/promises, node:child_process, node:url.',
    python: 'DSH bundled Python, configured via cordis.patch.yml config.python -> C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe (verified present, 3.12.14).',
    schemastery: '@deepseek-ai/schemastery ^3.18.5 (dependencies)',
    peer_dependencies: ['@deepseek-ai/cordis >=4.0.2 <5.0.0-0', '@deepseek-ai/dsh-client-connection >=0.1.5-rc.2 <0.3.0-0'],
    react: 'Provided by the host; no front-end build server needed.',
  },
  default_configuration: {
    modelDispatch: pkgJson.dsh ? { enabled: false, allowedRoutes: [], allowedRootSessionIds: [], allowedWorkspaceIds: [] } : null,
    source: 'src/index.js:19 (schema default) and src/index.js:132 (enabled!==true -> 503 DISPATCH_DISABLED)',
    important_distinction:
      'This is the PLUGIN DEFAULT. It is NOT the host currently-effective configuration. This task did not read or verify the host runtime configuration; even with enabled=true an empty allowedRoutes yields an empty route intersection.',
  },
  known_limits: [
    'P0 contract schema 1 is read-only; migrations are refused.',
    'An accepted dispatch keeps occupying the task; it is not released automatically.',
    'hostRequestModel is always null; verificationStatus is always unavailable; supplierExecution is always unknown.',
    'The production confirm authority is deliberately disconnected (no HTTP/config switch enables it) => 503.',
    'runtimeDispatchAccepted is NOT verified against a real host.',
  ],
  verification_summary: {
    r3_freeze_verified: true,
    r3_critical_files: {
      'src/client.js': '4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF',
      'lib/client.js': 'B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B',
      'test/model-client.test.js': '8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C',
    },
    pack_dry_run_exit: 0,
    pack_real_exit: 0,
    prepack_never_ran: 'src/client.js and lib/client.js sha256 were identical before and after BOTH pack invocations (dry-run included).',
    unpacked_files_identical_to_source: compare.all_files_identical_to_source,
    node_check_all_src_js: '15/15 PASS',
    smoke_test: '40/40 PASS (node --check x15, adapter makePrompt/canonical byte-exact vs an independent canonical re-implementation, explicit-only rejection cases, adapter disabled=>unavailable/DISABLED, packaged Python trio present in the same directory, no .pyc / __pycache__)',
    python_in_memory_compile: '3/3 PASS (DSH bundled Python 3.12.14; compile(source, path, "exec"); zero .pyc written)',
    bundle_in_memory_recompute: 'PASS (lib/client.js == wrapper(src/client.js) byte-identical in BOTH the working tree and the packaged copy; factory_occurrences=1; build NOT executed)',
    pyc_in_final_unpacked_copy: 0,
    pyc_in_release_dir: 0,
    pre_existing_workspace_pyc: 'plugin/dsh-agent-team/src/__pycache__/{bridge.cpython-312.pyc (mtime 2026-11-19T07:12:27Z), p0-store.cpython-312.pyc (mtime 2026-11-20T04:06:30Z)} — both PRE-DATE this session and are NOT in the tarball.',
    protection_diff: '2 files changed (package.json, README.md) — the two writable product paths only; 0 unauthorized changes; 0 files added/removed.',
  },
  not_performed: [
    'npm install / npm ci',
    'npm pack WITHOUT --ignore-scripts',
    'node scripts/build.mjs (build was NOT run; the bundle was recomputed in memory only)',
    'installation of the tarball into DSH',
    'deployment / Plugin Manager installBundle',
    'starting any server',
    'modifying the DSH application archive',
    'reading credentials or secrets',
    'real paid / business model probes',
    'real GUI, real HTTP, or real Host Schema verification',
    'any change to src/**, lib/**, test/**, Python sources, patch, build scripts, fixtures or the task ledger',
  ],
}

writeFileSync(process.argv[2], JSON.stringify(out, null, 2) + '\n', { encoding: 'utf8' })
process.stdout.write(
  `WROTE ${process.argv[2]}\npackaged_files=${out.packaged_file_count}\n` +
  `version=${out.package.version} matches_index=${out.package.version_matches_index}\n` +
  `tarball=${out.tarball.final_candidate.absolute_path}\ntarball_sha256=${out.tarball.final_candidate.sha256}\n` +
  `exclusion_violations=${out.exclusion_violations.length}\n` +
  `all_identical=${out.all_packaged_files_identical_to_source}\n`,
)
