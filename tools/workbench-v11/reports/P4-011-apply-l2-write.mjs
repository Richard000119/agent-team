// P4-011 APPLY: the ONE authorised write that clears L-2.
//
// THIS SCRIPT DOES NOTHING UNLESS IT IS RUN WITH --apply.
//   node tools/workbench-v11/reports/P4-011-apply-l2-write.mjs           -> dry run (default)
//   node tools/workbench-v11/reports/P4-011-apply-l2-write.mjs --apply   -> performs the write
//
// It performs exactly the two-step protocol-validated route measured in
// tools/workbench-v11/reports/p4-l2-final-route-check.mjs:
//
//   S1  correct the single wrong field on the bindings row:
//       registryWorkspaceId  'b97b1daf-a1ab-43a4-a607-0c9572b4a241' (harness)
//                       ->  '24730db3-5382-4239-b570-8ab946ad1bd5' (agent-team)
//       canonicalPath, workspaceKey, revision and every other record_json key
//       are left UNTOUCHED.
//   S2  p0-store.execute() 'p0-bind' with mode='extend', so the product code
//       owns the revision bump, the record_json rewrite, the attestation
//       persistence, pathAliases and the identity maintenance -- with
//       candidateHash, attestation shape, expectedRevision and the request
//       fingerprint all enforced.
//
// Preconditions it refuses to run without (each maps to an exit code):
//   2  live p0-read still reports source errors (BLK-2 not cleared)
//   3  the bindings row's registryWorkspaceId is not the expected old value
//   4  the bindings row's revision is not the expected value
//   5  canonicalPath does not equal the resolved workspace root
//   6  S2's official bind returned an error
//
// Rollback: restore the backup file over p0.sqlite3 (this path creates no
// -wal/-shm files; verify none exist afterwards).
//
// NOTE ON PATHS: the repository path contains non-ASCII segments, so it is
// passed to Python through the ENVIRONMENT (never interpolated into Python
// source) -- string interpolation into a nested template literal corrupted it
// once already and that defect is recorded in the P4-011 authorisation doc.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const P0 = join(REPO, '.agent-team-workbench-p0', 'p0.sqlite3')
const APPLY = process.argv.includes('--apply')

// Expected pre-state (asserted, never assumed).
const OLD_WS = 'b97b1daf-a1ab-43a4-a607-0c9572b4a241' // harness -- WRONG today
const NEW_WS = '24730db3-5382-4239-b570-8ab946ad1bd5' // agent-team -- CORRECT
const WS_KEY = '9fb74ca6-2831-495b-aa4f-3453710a44cd'
const EXPECT_REV = 1
// Fixed request id so a retry REPLAYS instead of double-applying.
const REQUEST_ID = '4c2f8a10-9d3b-4e57-b6a1-0f7e2c85d934'
const D2_MID = 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57'
const D2_GEN = '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const before = sha(P0)

const SCRIPT = join(process.env.TEMP, 'p4-011-apply.py')
const py = [
  'import json, os, sqlite3, sys',
  'from pathlib import Path',
  "REPO = Path(os.environ['P4_REPO'])",
  "P0 = REPO/'.agent-team-workbench-p0'/'p0.sqlite3'",
  "OLD_WS=os.environ['P4_OLD_WS']; NEW_WS=os.environ['P4_NEW_WS']; WS_KEY=os.environ['P4_WS_KEY']",
  "EXPECT_REV=int(os.environ['P4_EXPECT_REV']); REQUEST_ID=os.environ['P4_REQUEST_ID']",
  "D2_MID=os.environ['P4_D2_MID']; D2_GEN=os.environ['P4_D2_GEN']",
  "APPLY=os.environ['P4_APPLY']=='1'",
  "sys.path.insert(0, str(REPO/'plugin'/'dsh-agent-team'/'src'))",
  'import importlib.util',
  "spec = importlib.util.spec_from_file_location('p0store', str(REPO/'plugin'/'dsh-agent-team'/'src'/'p0-store.py'))",
  'p0 = importlib.util.module_from_spec(spec); spec.loader.exec_module(p0)',
  '',
  'ROOT = Path(REPO).resolve(strict=True)',
  "snap = p0.reader().sample(ROOT, NEW_WS)",
  "out = {'pre_source_errors': snap.get('errors'), 'pre_candidateHash': snap.get('bindingCandidateHash')}",
  '',
  'con = sqlite3.connect(str(P0)); con.row_factory = sqlite3.Row',
  "row = con.execute('SELECT rowid, record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()",
  "b = json.loads(row['record_json'])",
  "out['pre_binding'] = {'workspaceKey': b['workspaceKey'], 'revision': b['revision'],",
  "                  'registryWorkspaceId': b['registryWorkspaceId'],",
  "                  'canonicalPath': b['canonicalPath'],",
  "                  'canonicalPath_equals_root': b['canonicalPath']==str(ROOT)}",
  '',
  'def abort(code, msg):',
  "    out['ABORT'] = msg",
  "    Path(os.environ['P4_OUT']).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf8'); con.close(); sys.exit(code)",
  '',
  'if out[\'pre_source_errors\']:',
  "    abort(2, 'live p0-read reports source errors; BLK-2 is not cleared')",
  "if b['registryWorkspaceId'] != OLD_WS:",
  "    abort(3, 'bindings row is not in the expected pre-state (registryWorkspaceId != ' + OLD_WS + ')')",
  'if b[\'revision\'] != EXPECT_REV:',
  "    abort(4, 'bindings revision is not the expected ' + str(EXPECT_REV))",
  "if b['canonicalPath'] != str(ROOT):",
  "    abort(5, 'canonicalPath does not equal the resolved workspace root')",
  '',
  'if not APPLY:',
  "    out['DRY_RUN'] = 'all preconditions satisfied; re-run with --apply to write'",
  "    con.close(); Path(os.environ['P4_OUT']).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf8'); sys.exit(0)",
  '',
  '# ---- S1: correct the single wrong field (and only that field) ----',
  'rec = dict(b)',
  "rec['registryWorkspaceId'] = NEW_WS",
  "con.execute('UPDATE bindings SET record_json=?, registry_id=? WHERE rowid=?',",
  "            (json.dumps(rec, ensure_ascii=False, separators=(',',':')), NEW_WS, row['rowid']))",
  'con.commit()',
  "out['S1_done'] = {'registryWorkspaceId': NEW_WS}",
  'con.close()',
  '',
  '# ---- S2: official extend bind through the product code ----',
  'err, data = p0.execute(ROOT, {',
  "  'action':'p0-bind','contractVersion':1,",
  "  'workspaceId':NEW_WS,'workspaceKey':WS_KEY,",
  "  'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},",
  "  'mode':'extend','requestId':REQUEST_ID,'expectedRevision':EXPECT_REV,",
  "  'candidateHash':snap['bindingCandidateHash'],",
  "  'attestation':{'label':'commander-on-user-instruction',",
  "                 'statement':'user authorised: re-anchor the p0 binding to the workspace the host actually uses for this repo'},",
  "  'previousWorkspaceKey':WS_KEY,'targetSlug':'team-smoke'})",
  "out['S2'] = {'error': (str(err)[:200] if err is not None else None), 'ok': (err is None)}",
  'if err is not None:',
  "    Path(os.environ['P4_OUT']).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf8'); sys.exit(6)",
  '',
  'con = sqlite3.connect(str(P0)); con.row_factory = sqlite3.Row',
  "nb = json.loads(con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()['record_json'])",
  "out['post_binding'] = {'workspaceKey': nb['workspaceKey'], 'revision': nb['revision'],",
  "                       'registryWorkspaceId': nb['registryWorkspaceId'],",
  "                       'canonicalPath': nb['canonicalPath'],",
  "                       'attestation': nb.get('attestation'), 'pathAliases': nb.get('pathAliases')}",
  "out['post_identity_rows'] = con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']",
  "out['post_request_rows'] = con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n']",
  "out['post_orphan_rows'] = sum(r['n'] for r in con.execute('SELECT workspace_key, COUNT(*) n FROM identities GROUP BY workspace_key') if r['workspace_key'] != WS_KEY)",
  'con.close()',
  '',
  "rd, rerr = p0.execute(ROOT, {'action':'p0-read','contractVersion':1,'workspaceId':NEW_WS,",
  "                             'workspaceKey':WS_KEY,",
  "                             'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}})",
  'if rerr is None:',
  "    out['post_read'] = {'identityStatus': rd.get('identityStatus'), 'partial': rd.get('partial'),",
  "                        'errors': rd.get('errors'),",
  "                        'registered': sum(1 for mm in rd.get('missions',[]) if mm['identityStatus']=='registered'),",
  "                        'unregistered': [mm['slug'] for mm in rd.get('missions',[]) if mm['identityStatus']!='registered'],",
  "                        'task_identities': sum(len(mm.get('taskIdentities',[]) or []) for mm in rd.get('missions',[]))}",
  // Write the report to a FILE rather than printing it. The report contains
  // CJK (the workspace path, the stored attestation text). Printing it makes
  // Python encode to the console code page, and the Windows console then
  // hands Node mojibake -- the bytes are mangled in transit, not in the DB.
  // A file written by Python with explicit UTF-8 has no such hop.
  "Path(os.environ['P4_OUT']).write_text(json.dumps(out, ensure_ascii=False, indent=1), encoding='utf8')"
].join('\n')
writeFileSync(SCRIPT, py, 'utf8')

const OUT = join(process.env.TEMP, 'p4-011-apply-out.json')
execFileSync(PY, [SCRIPT], {
  encoding: 'utf8',
  timeout: 300000,
  env: {
    ...process.env,
    P4_REPO: REPO,
    P4_OLD_WS: OLD_WS,
    P4_NEW_WS: NEW_WS,
    P4_WS_KEY: WS_KEY,
    P4_EXPECT_REV: String(EXPECT_REV),
    P4_REQUEST_ID: REQUEST_ID,
    P4_D2_MID: D2_MID,
    P4_D2_GEN: D2_GEN,
    P4_APPLY: APPLY ? '1' : '0',
    P4_OUT: OUT
  }
})
process.stdout.write(readFileSync(OUT, 'utf8'))
const after = sha(P0)
process.stdout.write('\n=== p0.sqlite3 sha256 ===\n')
process.stdout.write('  before = ' + before + '\n')
process.stdout.write('  after  = ' + after + '\n')
process.stdout.write('  changed= ' + (before !== after) + (APPLY ? ' (expected: a real write happened)' : ' (expected: unchanged, dry run)') + '\n')
