// L-2 STEP 2g: explain the two anomalies from the honest-route probe.
//
// ANOMALY 1: after the honest route, only 8/12 missions are `registered`;
//   4 are `unregistered`: workbench-acceptance, workbench-v08, workbench-v09,
//   workbench-v10. But BEFORE the route, the baseline was ALSO 8 registered /
//   4 unregistered (the same 4?). bind() only ADDS identities for missions in
//   the snapshot; it never removes. So the 4 unregistered ones were never
//   registered in the first place. => need to confirm they are the SAME 4 and
//   that the route did not cause them.
//
// ANOMALY 2: the replay (same requestId) reported revision 2, but the
//   after_replay read showed revision 1 and 41 identity rows.
//   My probe called p0.bind() DIRECTLY, which does NOT go through the
//   request-fingerprint/replay layer (that lives in execute(), L469-474).
//   bind() mutates the connection but my probe never COMMITTED -- and
//   sqlite3 in Python defaults to implicit transactions, so the changes were
//   rolled back when the connection closed. => the 'replay' actually re-ran
//   bind() from scratch on an uncommitted transaction, and every measurement
//   after it read the UNCOMMITTED-BUT-ROLLED-BACK state.
//
//   This means the probe measured bind()'s LOGIC correctly (it returns the
//   intended new state) but did NOT measure persistence. The honest route must
//   therefore be validated through the REAL execute() entry point, which
//   handles commit/rollback + the request fingerprint + replay.
//
// This script re-runs the honest route through p0.execute() -- the actual
// action dispatcher -- so that persistence, the request ledger and the replay
// semantics are all exercised.
//
// MIRROR ONLY. The real p0.sqlite3 is never written.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-executeroute')
const SCRIPT = join(process.env.TEMP, 'p4-l2-executeroute.py')

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const shaBefore = sha(REAL_P0)

rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const py = `
import json, os, shutil, sqlite3, sys, traceback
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

out = {}

# ---- mirror WITHOUT workbench-v11 ----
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

# ---- ANOMALY 1: which 4 are unregistered, BEFORE any change ----
def reg_set(con):
    b = binding_of(con)
    rows = con.execute("SELECT locator FROM identities WHERE workspace_key=? AND kind='mission' AND active=1",(b['workspaceKey'],)).fetchall()
    return {r['locator'].split('/')[-1] for r in rows}
con = load(cp)
before_reg = reg_set(con)
con.close()
out['anomaly1'] = {'registered_before': sorted(before_reg),
                   'snapshot_slugs': sorted(mm['slug'] for mm in snap['missions']),
                   'snapshot_error_count': len(snap.get('errors') or [])}

# ---- S1: fix the single field + point canonicalPath at the mirror root ----
con = load(cp); b = binding_of(con); rec = dict(b)
rec['registryWorkspaceId'] = AGENT_TEAM
rec['canonicalPath'] = str(m)
con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
            (json.dumps(rec, ensure_ascii=False, separators=(',',':')), rec['canonicalPath'],
             rec['registryWorkspaceId'], b['workspaceKey']))
con.commit(); con.close()

p0.safe_db = lambda root, write=False: cp

REQ = '11111111-2222-4333-8444-555555555555'
req = {
  'action':'p0-bind','contractVersion':1,
  'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
  'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
  'mode':'extend','requestId':REQ,'expectedRevision':1,
  'candidateHash':snap['bindingCandidateHash'],
  'attestation':{'label':'commander-on-user-instruction','statement':'user authorised re-anchor'},
  'previousWorkspaceKey':WS_KEY,'targetSlug':'team-smoke',
}

# ---- run through the REAL execute() entry point ----
def exec_once(label, r):
    try:
        err, data = p0.execute(m, r)
        if err is not None:
            return {'label':label,'result':'ERROR','error':str(err)[:200]}
        return {'label':label,'result':'OK','bindingRevision':(data or {}).get('bindingRevision'),
                'replayed':(data or {}).get('replayed'),
                'currentRevision':(data or {}).get('currentRevision'),
                'workspaceKey':(data or {}).get('binding',{}).get('workspaceKey'),
                'registryWorkspaceId':(data or {}).get('binding',{}).get('registryWorkspaceId')}
    except p0.Fault as f:
        return {'label':label,'result':'FAULT','code':getattr(f,'code',None)}
    except Exception:
        return {'label':label,'result':'EXCEPTION','trace':traceback.format_exc()[-400:]}

out['exec_first'] = exec_once('first', req)

# ---- persistence check: read the DB in a FRESH connection ----
con = load(cp)
b = binding_of(con)
out['persisted_after_first'] = {'revision': b['revision'],
                                'registryWorkspaceId': b['registryWorkspaceId'],
                                'canonicalPath': b['canonicalPath'],
                                'workspaceKey': b['workspaceKey'],
                                'attestation': b.get('attestation'),
                                'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
                                'request_rows': con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n'],
                                'registered_now': sorted(reg_set(con))}
con.close()

# ---- replay: same requestId, identical payload -> must replay, not re-apply ----
out['exec_replay_same_requestId'] = exec_once('replay', req)
con = load(cp); b = binding_of(con)
out['persisted_after_replay'] = {'revision': b['revision'],
                                 'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
                                 'request_rows': con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n']}
con.close()

# ---- conflict: same requestId, DIFFERENT payload -> must be rejected ----
req_conflict = dict(req); req_conflict['targetSlug']='todo-api'
out['exec_conflict_same_requestId_diff_payload'] = exec_once('conflict', req_conflict)

# ---- stale revision: new requestId, expectedRevision=1 (now stale) ----
req_stale = dict(req); req_stale['requestId']='99999999-8888-4777-8666-555555555555'
out['exec_stale_revision'] = exec_once('stale-rev', req_stale)

# ---- FINAL: the real p0-read through execute() ----
err, data = p0.execute(m, {'action':'p0-read','contractVersion':1,'workspaceId':AGENT_TEAM,
                            'workspaceKey':WS_KEY,
                            'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}})
if err is not None:
    out['final_p0_read'] = {'error': str(err)[:200]}
else:
    d = data
    out['final_p0_read'] = {
      'identityStatus': d.get('identityStatus'),
      'partial': d.get('partial'),
      'errors': d.get('errors'),
      'registered_count': sum(1 for mm in d.get('missions',[]) if mm['identityStatus']=='registered'),
      'unregistered': [mm['slug'] for mm in d.get('missions',[]) if mm['identityStatus']!='registered'],
      'task_identity_total': sum(len(mm.get('taskIdentities',[])) for mm in d.get('missions',[])),
      'D2_status': next((mm['identityStatus'] for mm in d.get('missions',[]) if mm['slug']=='team-smoke'), None),
      'D2_taskIdentities': next((len(mm.get('taskIdentities',[])) for mm in d.get('missions',[]) if mm['slug']=='team-smoke'), None),
    }
con = load(cp); b = binding_of(con)
out['final_persisted'] = {'revision': b['revision'], 'registryWorkspaceId': b['registryWorkspaceId'],
                          'workspaceKey': b['workspaceKey'],
                          'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
                          'request_rows': con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n']}
con.close()

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 300000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-executeroute.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
