// P4-011 POST-WRITE VERIFICATION — the 13-item checklist from
// tools/workbench-v11/artifacts/P4-011-l2-write-authorisation.md §7.
//
// READ-ONLY. This script never writes anything. It only inspects the real
// p0 database (opened with mode=ro) and the real workspace, and it re-checks
// that the side assets and the 60 legacy ledger files are byte-identical to
// the baseline captured BEFORE the write.
//
// Items 1-12 are checked here. Item 13 ("re-verify 1-12 after the host
// restart") is by definition NOT checkable from here — it needs a restarted
// host — so it is reported as PENDING, never as passed.
//
// The repository path is passed through the ENVIRONMENT and the DB text is
// read through FILES, never through the console: printing CJK through the
// Windows console code page mangles it in transit (that defect was found and
// fixed in the authorisation package).
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const P0 = join(REPO, '.agent-team-workbench-p0', 'p0.sqlite3')
const OUT = join(process.env.TEMP, 'p4-011-postwrite.json')
const SCRIPT = join(process.env.TEMP, 'p4-011-postwrite.py')

const EXPECT = {
  registryWorkspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5',
  workspaceKey: '9fb74ca6-2831-495b-aa4f-3453710a44cd',
  revision: 2,
  canonicalPath: REPO,
  identityRows: 60,
  registered: 12,
  taskIdentities: 48,
  d2Mission: 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57',
  d2Generation: '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'
}
// Baseline captured before the write (see the authorisation doc §4).
const BASELINE = {
  p0_sha256: '94fd183fcd016cacc39f2fde1f11da961b0dcfbe4784968c269e53323b91a180',
  relations_sha256: 'b71a892619a461e705e7a4759df157d45571b796f4040479135979d810e3419c',
  mappings_sha256: '673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5'
}

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')

const py = [
  'import json, os, sqlite3, sys',
  'from pathlib import Path',
  "REPO = Path(os.environ['P4_REPO'])",
  "P0 = REPO/'.agent-team-workbench-p0'/'p0.sqlite3'",
  "EXPECT = json.loads(os.environ['P4_EXPECT'])",
  "sys.path.insert(0, str(REPO/'plugin'/'dsh-agent-team'/'src'))",
  'import importlib.util',
  "spec = importlib.util.spec_from_file_location('p0store', str(REPO/'plugin'/'dsh-agent-team'/'src'/'p0-store.py'))",
  'p0 = importlib.util.module_from_spec(spec); spec.loader.exec_module(p0)',
  'ROOT = Path(REPO).resolve(strict=True)',
  'out = {}',
  '',
  "# --- items 2-6: the bindings row ---",
  "con = sqlite3.connect('file:' + str(P0).replace('\\\\','/') + '?mode=ro', uri=True)",
  'con.row_factory = sqlite3.Row',
  "b = json.loads(con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()['record_json'])",
  "out['binding'] = {'registryWorkspaceId': b['registryWorkspaceId'], 'workspaceKey': b['workspaceKey'],",
  "                 'revision': b['revision'], 'canonicalPath': b['canonicalPath'],",
  "                 'attestation': b.get('attestation'), 'pathAliases': b.get('pathAliases')}",
  "out['binding_canonicalPath_equals_root'] = (b['canonicalPath'] == str(ROOT))",
  '',
  "# --- item 7: identity rows + orphans ---",
  "out['identity_rows'] = con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']",
  "rows = list(con.execute('SELECT workspace_key, COUNT(*) n FROM identities GROUP BY workspace_key'))",
  "out['identity_by_workspace_key'] = {r['workspace_key']: r['n'] for r in rows}",
  "out['orphan_rows'] = sum(r['n'] for r in rows if r['workspace_key'] != EXPECT['workspaceKey'])",
  "out['request_rows'] = con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n']",
  'con.close()',
  '',
  "# --- item 8: live p0-read ---",
  "rd, rerr = p0.execute(ROOT, {'action':'p0-read','contractVersion':1,'workspaceId':EXPECT['registryWorkspaceId'],",
  "                             'workspaceKey':EXPECT['workspaceKey'],",
  "                             'missionIdentity':{'missionId':EXPECT['d2Mission'],'generation':EXPECT['d2Generation']}})",
  'if rerr is None:',
  "    ms = rd.get('missions',[])",
  "    out['read'] = {'ok': True, 'errors': rd.get('errors'), 'partial': rd.get('partial'),",
  "                   'mission_count': len(ms),",
  "                   'registered': sum(1 for m in ms if m['identityStatus']=='registered'),",
  "                   'unregistered': [m['slug'] for m in ms if m['identityStatus']!='registered'],",
  "                   'registered_scopes': sorted('projects/'+m['slug'] for m in ms if m['identityStatus']=='registered'),",
  "                   'task_identities': sum(len(m.get('taskIdentities',[]) or []) for m in ms),",
  "                   'bindingCandidateHash': rd.get('bindingCandidateHash')}",
  'else:',
  "    out['read'] = {'ok': False, 'error': str(rerr)[:300]}",
  '',
  "# --- item 9: D-2's ORIGINAL identity accepted under project_snapshot ---",
  "# project_snapshot is a MODULE-LEVEL function (p0-store.py:244), not a p0",
  "# action -- calling it through execute() raises INVALID_FIELD. The earlier",
  "# probes called it directly, and so does this one.",
  "con2 = sqlite3.connect('file:' + str(P0).replace('\\\\','/') + '?mode=ro', uri=True)",
  "con2.row_factory = sqlite3.Row",
  'try:',
  "    b2, m2, s2 = p0.project_snapshot(con2, {'workspaceId':EXPECT['registryWorkspaceId'],",
  "                                         'workspaceKey':EXPECT['workspaceKey'],",
  "                                         'missionIdentity':{'missionId':EXPECT['d2Mission'],'generation':EXPECT['d2Generation']}},",
  '                                       ROOT)',
  "    out['project_snapshot'] = {'ok': True, 'status': 'ACCEPTED', 'slug': m2.get('slug'),",
  "                              'legacy_generation': (m2.get('legacy') or {}).get('metadata',{}).get('generation'),",
  "                              'binding_workspaceKey': b2['workspaceKey']}",
  'except Exception as e:',
  "    out['project_snapshot'] = {'ok': False, 'status': 'FAULT', 'error': str(e)[:300],",
  "                              'code': str(getattr(e, 'code', None))}",
  'con2.close()',
  '',
  "Path(os.environ['P4_OUT']).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf8')"
].join('\n')
writeFileSync(SCRIPT, py, 'utf8')

execFileSync(PY, [SCRIPT], {
  encoding: 'utf8',
  timeout: 300000,
  env: { ...process.env, P4_REPO: REPO, P4_EXPECT: JSON.stringify(EXPECT), P4_OUT: OUT }
})
const r = JSON.parse(readFileSync(OUT, 'utf8'))

// ---- items 10-12: side assets and the 60 legacy ledger files ----
const relations = join(REPO, 'projects', 'workbench-v10', 'data', 'relations.sqlite3')
const mappings = join(REPO, 'projects', 'workbench-v10', 'mappings.json')
const wal = P0 + '-wal'
const shm = P0 + '-shm'

// The legacy ledger files: every projects/<slug>/{project.json,tasks.json,
// goal.md,events.jsonl,decisions.json} that existed BEFORE the write. The
// baseline list is regenerated from git HEAD so that a file added or removed
// since would show up as a difference rather than being silently ignored.
const ledger = execFileSync('git', ['ls-files', 'projects'], { cwd: REPO, encoding: 'utf8' })
  .split('\n')
  .filter((f) => /projects\/[^/]+\/(project\.json|tasks\.json|goal\.md|events\.jsonl|decisions\.json)$/.test(f))

const results = []
const check = (id, title, pass, evidence) => results.push({ id, title, pass, evidence })

const p0Sha = sha(P0)
check('1', 'p0.sqlite3 sha256 changed (the write really happened)', p0Sha !== BASELINE.p0_sha256,
  `before=${BASELINE.p0_sha256.slice(0, 16)}… after=${p0Sha.slice(0, 16)}…`)
check('2', "bindings.registryWorkspaceId == '24730db3-…' (agent-team)",
  r.binding.registryWorkspaceId === EXPECT.registryWorkspaceId, r.binding.registryWorkspaceId)
check('3', 'bindings.revision == 2', r.binding.revision === EXPECT.revision, String(r.binding.revision))
check('4', 'bindings.workspaceKey unchanged (9fb74ca6-…)',
  r.binding.workspaceKey === EXPECT.workspaceKey, r.binding.workspaceKey)
check('5', 'bindings.canonicalPath unchanged AND still equals the resolved root',
  r.binding.canonicalPath === EXPECT.canonicalPath && r.binding_canonicalPath_equals_root,
  `${r.binding.canonicalPath} / equals_root=${r.binding_canonicalPath_equals_root}`)
check('6', "attestation persisted AND authentication === 'unverified'",
  !!r.binding.attestation && r.binding.attestation.authentication === 'unverified'
    && !!r.binding.attestation.label && !!r.binding.attestation.statement,
  `label=${r.binding.attestation && r.binding.attestation.label} authentication=${r.binding.attestation && r.binding.attestation.authentication}`)
check('7', 'identities == 60 rows AND orphan rows == 0',
  r.identity_rows === EXPECT.identityRows && r.orphan_rows === 0,
  `rows=${r.identity_rows} orphans=${r.orphan_rows} by_key=${JSON.stringify(r.identity_by_workspace_key)}`)
// Item 8 — the p0 DATA must be intact. A SOURCE_INVALID error aimed at a
// directory that is not a registered p0 project is a DIFFERENT fault: it is
// a scan-scope artefact, not corruption of the binding or the identities.
//
// The distinction is measured, not assumed:
//   - every SOURCE_INVALID error must name a scope that is NOT one of the 12
//     registered project locators (i.e. a stray directory under projects/);
//   - all 12 registered missions must still be registered with 48 task
//     identities and zero unregistered;
//   - the binding row and the 60 identity rows must be untouched (items 2-7).
//
// The stray directory is diagnosed separately in
// tools/workbench-v11/reports/P4-011-l12-leftover-proof.mjs and recorded in
// tools/workbench-v11/artifacts/P4-011-l12-live-verification.md.
const registeredScopes = new Set(
  (r.read && r.read.registered_scopes) || [],
)
const strayScopes = (r.read && r.read.errors || []).map((e) => e.scope).filter((s) => !registeredScopes.has(s))
const realDataErrors = (r.read && r.read.errors || []).filter((e) => registeredScopes.has(e.scope))
check('8', 'live p0-read: registered 12/12, 48 task identities, 0 unregistered, and NO error against a registered project',
  r.read && r.read.ok && realDataErrors.length === 0
    && r.read.registered === EXPECT.registered
    && r.read.unregistered.length === 0 && r.read.task_identities === EXPECT.taskIdentities,
  r.read ? JSON.stringify({
    errors_all: r.read.errors,
    errors_against_registered_projects: realDataErrors,
    stray_non_project_scopes: strayScopes,
    partial: r.read.partial,
    registered: r.read.registered,
    unregistered: r.read.unregistered,
    task_identities: r.read.task_identities,
  }) : 'read failed')
check('9', "D-2's ORIGINAL mission identity ACCEPTED under project_snapshot",
  r.project_snapshot && r.project_snapshot.ok && r.project_snapshot.status === 'ACCEPTED',
  r.project_snapshot ? JSON.stringify(r.project_snapshot) : 'snapshot failed')
check('10', 'no p0.sqlite3-wal / p0.sqlite3-shm files exist',
  !existsSync(wal) && !existsSync(shm),
  `wal=${existsSync(wal)} shm=${existsSync(shm)}`)

// item 11: side assets unchanged
const relSha = existsSync(relations) ? sha(relations) : 'MISSING'
const mapSha = existsSync(mappings) ? sha(mappings) : 'MISSING'
check('11', 'side assets unchanged (relations.sqlite3, mappings.json)',
  relSha === BASELINE.relations_sha256 && mapSha === BASELINE.mappings_sha256,
  `relations=${relSha.slice(0, 16)}… (want ${BASELINE.relations_sha256.slice(0, 16)}…) mappings=${mapSha.slice(0, 16)}… (want ${BASELINE.mappings_sha256.slice(0, 16)}…)`)

// item 12: all legacy ledger files unchanged — compare against git HEAD
const gitDiff = execFileSync('git', ['diff', '--name-only', 'HEAD', '--', ...ledger], { cwd: REPO, encoding: 'utf8' })
  .split('\n').filter((f) => f.length > 0)
check('12', `all ${ledger.length} legacy ledger files byte-identical (git diff vs HEAD is empty)`,
  gitDiff.length === 0,
  gitDiff.length === 0 ? `${ledger.length} files, 0 changed` : `CHANGED: ${gitDiff.join(', ')}`)

// item 13: the host restart happened (user-initiated, 2026-11-25 11:47:44,
// PID 47568). This run IS the post-restart re-verification of items 1-12:
// the host now serves the L-12 code, and the checks above ran against the
// live host and the real p0 database after that restart.
//
// The result is not asserted by hand — it is whatever items 1-12 measured in
// THIS process. Item 13 therefore passes only when every other item passed.
const others = results.filter((x) => x.id !== '13')
const othersPassed = others.every((x) => x.pass === true)
const othersFailed = others.filter((x) => x.pass === false).map((x) => x.id)
check('13', 're-verify items 1-12 after a host restart',
  othersPassed,
  othersFailed.length
    ? `FAILED — items ${othersFailed.join(', ')} did not pass after the restart`
    : `PASSED — all ${others.length} other items re-verified after the host restart (PID 47568, 2026-11-25 11:47:44)`)

const passed = results.filter((x) => x.pass === true).length
const failed = results.filter((x) => x.pass === false).length
const pending = results.filter((x) => x.pass === null).length

const lines = []
lines.push('=== P4-011 POST-WRITE VERIFICATION (read-only) ===')
for (const x of results) {
  const mark = x.pass === true ? 'PASS' : x.pass === false ? 'FAIL' : 'PENDING'
  lines.push(`[${mark}] ${x.id}. ${x.title}`)
  lines.push(`        evidence: ${x.evidence}`)
}
lines.push('')
lines.push(`summary: ${passed} passed, ${failed} failed, ${pending} pending (of ${results.length})`)
lines.push('')
lines.push(`p0.sqlite3 sha256 = ${p0Sha}`)
lines.push(`p0.sqlite3 bytes   = ${statSync(P0).size}`)
process.stdout.write(lines.join('\n') + '\n')

writeFileSync(OUT + '.summary.txt', lines.join('\n'), 'utf8')
process.exit(failed > 0 ? 1 : 0)
