// L-2 STEP 2i: the REAL reason execute() rejects what bind() accepts.
//
// Confirmed so far:
//   - the binding row is fully correct (canonicalPath == str(root),
//     registryWorkspaceId == req.workspaceId, workspaceKey matches)
//   - a DIRECT bind(con, req, root, snap) SUCCEEDS
//   - execute(root, req) FAILS with IDENTITY_RECONCILIATION_REQUIRED
//
// execute() computes its own snapshot at L476:
//     s = reader().sample(root, req['workspaceId'])
// and bind()'s FIRST line (L364) is:
//     if req.get('candidateHash') != s['bindingCandidateHash'] or s['errors']:
//         raise Fault('SOURCE_CHANGED', 409)
//
// => If execute()'s FRESH sample has a different bindingCandidateHash than the
//    one I passed (computed earlier), bind() raises SOURCE_CHANGED.
//
// But we saw IDENTITY_RECONCILIATION_REQUIRED, not SOURCE_CHANGED. So the
//    fresh sample must be fine on the hash, and something else raises.
//
// The other candidate: execute() L464-465 / L466 / L469-474. Note that
// execute() calls ensure_scope() for every action EXCEPT p0-bind... but
// look again at the ORDER:
//     L463  b = binding(con)
//     L464  if action != 'p0-bind': b = ensure_scope(con,req,root)
//     L465  key = b['workspaceKey'] if b else None
//     L466  fp = digest(...)
//     L467  if write: beginMutation(con)
//     L469  existing = SELECT * FROM requests WHERE workspace_key=? AND request_id=?
//     L470-474  if existing: fingerprint check / replay
//     L475-476  if action=='p0-bind': s=reader().sample(...); data,key=bind(...)
//
// and CRUCIALLY, before that at L452-454:
//     if action not in ['p0-read','p0-bind','p0-request-get']:
//         require_uuid(req.get('draftId')); require_uuid(req.get('workspaceKey'))
//         for k in ['missionId','generation']: require_uuid(...)
// and L443-444:
//     required = set(['contractVersion','workspaceId','workspaceKey','missionIdentity'] + ACTION_FIELDS[action])
//     if required - set(req): raise Fault('INVALID_FIELD', ...)
//
// => The 'workspaceKey' field IS required for p0-bind. And ACTION_FIELDS
//    for p0-bind is ['mode','requestId','expectedRevision','candidateHash',
//    'attestation','previousWorkspaceKey','targetSlug'].
//
// THIS SCRIPT instruments the module to find the EXACT raise site: it wraps
// bind() and ensure_scope() and sample() and records which one raises, with the
// local values at that moment.
//
// MIRROR ONLY.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-exact')
const SCRIPT = join(process.env.TEMP, 'p4-l2-exact.py')

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const shaBefore = sha(REAL_P0)

rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const py = `
import json, os, shutil, sqlite3, sys, traceback, inspect
from pathlib import Path

REPO = Path(r'${REPO.replace(/\\/g, '\\\\')}')
REAL_P0 = Path(r'${REAL_P0.replace(/\\/g, '\\\\')}')
TMP = Path(r'${TMP.replace(/\\/g, '\\\\')}')
AGENT_TEAM = '24730db3-5382-4239-b570-8ab946ad1bd5'
WS_KEY    = '9fb74ca6-2831-495b-aa4f-3453710a44cd'
D2_MID    = 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57'
D2_GEN    = '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'

sys.path.insert(0, str(REPO/'plugin'/'dsh-agent-team'/'src'))
import importlib.util
spec = importlib.util.spec_from_file_location('p0store', str(REPO/'plugin'/'dsh-agent-team'/'src'/'p0-store.py'))
p0 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p0)

def load(p):
    con = sqlite3.connect(str(p)); con.row_factory = sqlite3.Row; return con
def binding_of(con):
    row = con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()
    return json.loads(row['record_json']) if row else None

out = {'trace': []}

# ---- instrument: wrap bind() to capture the values it sees ----
_real_bind = p0.bind
def traced_bind(con, req, root, s):
    b = binding_of(con)
    out['trace'].append({
      'fn':'bind',
      'req_candidateHash': req.get('candidateHash'),
      's_bindingCandidateHash': s.get('bindingCandidateHash'),
      'hash_match': req.get('candidateHash')==s.get('bindingCandidateHash'),
      's_errors': s.get('errors'),
      'req_workspaceId': req.get('workspaceId'),
      'req_workspaceKey': req.get('workspaceKey'),
      'req_mode': req.get('mode'),
      'req_expectedRevision': req.get('expectedRevision'),
      'binding_workspaceKey': b['workspaceKey'] if b else None,
      'binding_registryWorkspaceId': b['registryWorkspaceId'] if b else None,
      'binding_canonicalPath': b['canonicalPath'] if b else None,
      'str_root': str(root),
      'canonical_equal': (b['canonicalPath']==str(root)) if b else None,
      'registry_equal': (b['registryWorkspaceId']==req.get('workspaceId')) if b else None,
    })
    return _real_bind(con, req, root, s)
p0.bind = traced_bind

# ---- mirror ----
m = TMP/'mirror'; m.mkdir(parents=True, exist_ok=True)
shutil.copy2(str(REPO/'agent_team.py'), str(m/'agent_team.py'))
shutil.copytree(str(REPO/'teams'), str(m/'teams'), dirs_exist_ok=True)
if (REPO/'.agent-team-manager').exists():
    shutil.copytree(str(REPO/'.agent-team-manager'), str(m/'.agent-team-manager'), dirs_exist_ok=True)
(m/'projects').mkdir(exist_ok=True)
for e in sorted((REPO/'projects').iterdir()):
    if e.is_dir() and e.name != 'workbench-v11':
        shutil.copytree(str(e), str(m/'projects'/e.name), dirs_exist_ok=True)
(m/'.agent-team-workbench-p0').mkdir(exist_ok=True)
cp = m/'.agent-team-workbench-p0'/'p0.sqlite3'
shutil.copy2(str(REAL_P0), str(cp))

snap = p0.reader().sample(m, AGENT_TEAM)

con = load(cp); b = binding_of(con); rec = dict(b)
rec['registryWorkspaceId'] = AGENT_TEAM
rec['canonicalPath'] = str(m)
con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
            (json.dumps(rec, ensure_ascii=False, separators=(',',':')), rec['canonicalPath'],
             rec['registryWorkspaceId'], b['workspaceKey']))
con.commit(); con.close()

p0.safe_db = lambda root, write=False: cp

req = {
  'action':'p0-bind','contractVersion':1,
  'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
  'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
  'mode':'extend','requestId':'11111111-2222-4333-8444-555555555555','expectedRevision':1,
  'candidateHash':snap['bindingCandidateHash'],
  'attestation':{'label':'probe','statement':'exact-site'},
  'previousWorkspaceKey':WS_KEY,'targetSlug':'team-smoke',
}

try:
    err, data = p0.execute(m, req)
    out['execute'] = 'OK' if err is None else 'ERROR:'+str(err)[:200]
except p0.Fault as f:
    out['execute'] = 'FAULT:'+str(getattr(f,'code',None))
except Exception:
    out['execute'] = 'EXCEPTION:'+traceback.format_exc()[-400:]

# ---- and the direct call for comparison, on a FRESH copy of the same state ----
shutil.copy2(str(cp), str(TMP/'direct.sqlite3'))
cp2 = TMP/'direct.sqlite3'
p0.safe_db = lambda root, write=False: cp2
try:
    con = p0.connect(cp2, True)
    data2, key2 = _real_bind(con, req, m, snap)
    out['direct_bind'] = {'result':'OK','revision':data2['binding']['revision']}
    con.close()
except p0.Fault as f:
    out['direct_bind'] = {'result':'FAULT','code':getattr(f,'code',None)}
except Exception:
    out['direct_bind'] = {'result':'EXCEPTION','trace':traceback.format_exc()[-300:]}

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 300000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-exact.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
