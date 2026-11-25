// L-2 STEP 2k: FINAL validation of the honest route, with the probe defect fixed.
//
// PROBE DEFECTS FOUND AND FIXED IN THIS ITERATION (both were MINE, not the
// product's):
//   D1  I passed a FAKE root to reader().sample() -> p0-read.py needs the real
//       repo. Fixed: real repo for sampling, mirror for the DB.
//   D2  I wrote the binding's canonicalPath as str(m) (long form) while
//       execute() computes str(Path(root).resolve(strict=True)), which for a
//       TEMP path returns the 8.3 SHORT form ('ADMINI~1'). The two spellings of
//       the SAME directory then failed the L381 string comparison.
//       PROVEN by p4-l2-path-spelling-check.mjs: in the REAL repo the stored
//       path and resolve() output are byte-identical and contain no '~'.
//       Fixed: write the binding using str(Path(m).resolve(strict=True)) -- the
//       exact expression execute() uses.
//
// The route being validated (the ONLY honest one, per p4-l2-honesty-check.mjs):
//   S1  correct the single wrong field on the binding row
//       (registryWorkspaceId: harness -> agent-team), keeping the canonicalPath
//       spelling EXACTLY as the host resolves it;
//   S2  run a real `extend` bind through the official protocol so revision,
//       record_json, attestation and identities are maintained BY THE CODE.
//
// MEASURED: success, persistence, replay semantics, conflict detection,
// stale-revision rejection, and the final p0-read state.
//
// MIRROR ONLY. The real p0.sqlite3 is never written.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-final')
const SCRIPT = join(process.env.TEMP, 'p4-l2-final.py')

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

# ---- mirror (no workbench-v11) ----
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

# *** THE FIX: use the SAME spelling execute() uses ***
ROOT = Path(m).resolve(strict=True)
out['root_resolved'] = str(ROOT)

snap = p0.reader().sample(m, AGENT_TEAM)
out['snapshot_errors'] = snap.get('errors')
out['candidateHash'] = snap.get('bindingCandidateHash')

# ---- S1: correct the one field, keep canonicalPath spelling identical ----
con = load(cp); b = binding_of(con); rec = dict(b)
out['S1_before'] = {'registryWorkspaceId': rec['registryWorkspaceId'],
                    'canonicalPath': rec['canonicalPath'],
                    'workspaceKey': rec['workspaceKey'], 'revision': rec['revision'],
                    'canonicalPath_equals_root_before': rec['canonicalPath'] == str(ROOT)}
rec['registryWorkspaceId'] = AGENT_TEAM
rec['canonicalPath'] = str(ROOT)      # same spelling execute() computes
con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
            (json.dumps(rec, ensure_ascii=False, separators=(',',':')), rec['canonicalPath'],
             rec['registryWorkspaceId'], b['workspaceKey']))
con.commit(); con.close()
out['S1_after'] = {'registryWorkspaceId': binding_of(load(cp))['registryWorkspaceId'],
                   'canonicalPath': binding_of(load(cp))['canonicalPath'],
                   'canonicalPath_equals_root_after': binding_of(load(cp))['canonicalPath'] == str(ROOT)}

p0.safe_db = lambda root, write=False: cp

REQ = '11111111-2222-4333-8444-555555555555'
req = {
  'action':'p0-bind','contractVersion':1,
  'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
  'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
  'mode':'extend','requestId':REQ,'expectedRevision':1,
  'candidateHash':snap['bindingCandidateHash'],
  'attestation':{'label':'commander-on-user-instruction',
                 'statement':'user authorised: re-anchor p0 binding to the workspace the host actually uses for this repo'},
  'previousWorkspaceKey':WS_KEY,'targetSlug':'team-smoke',
}

def exec_once(label, r):
    try:
        err, data = p0.execute(m, r)
        if err is not None: return {'label':label,'result':'ERROR','error':str(err)[:200]}
        return {'label':label,'result':'OK','bindingRevision':data.get('bindingRevision'),
                'replayed':data.get('replayed'),'currentRevision':data.get('currentRevision')}
    except p0.Fault as f:
        return {'label':label,'result':'FAULT','code':getattr(f,'code',None)}
    except Exception:
        return {'label':label,'result':'EXCEPTION','trace':traceback.format_exc()[-300:]}

out['exec_first'] = exec_once('first', req)

con = load(cp); b = binding_of(con)
out['persisted_after_first'] = {'revision': b['revision'],
  'registryWorkspaceId': b['registryWorkspaceId'], 'canonicalPath': b['canonicalPath'],
  'workspaceKey': b['workspaceKey'],
  'canonicalPath_equals_root': b['canonicalPath'] == str(ROOT),
  'attestation_label': b.get('attestation',{}).get('label'),
  'attestation_authentication': b.get('attestation',{}).get('authentication'),
  'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
  'request_rows': con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n']}
con.close()

out['exec_replay_same_requestId'] = exec_once('replay', req)
con = load(cp); b = binding_of(con)
out['persisted_after_replay'] = {'revision': b['revision'],
  'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
  'request_rows': con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n']}
con.close()

req_conflict = dict(req); req_conflict['targetSlug']='todo-api'
out['exec_conflict_same_requestId_diff_payload'] = exec_once('conflict', req_conflict)

req_stale = dict(req); req_stale['requestId']='99999999-8888-4777-8666-555555555555'
out['exec_stale_revision'] = exec_once('stale-rev', req_stale)

# ---- FINAL p0-read through the real dispatcher ----
# NOTE the tuple order: execute() returns (DATA, None) for p0-read
# (p0-store.py:461 returns enrich_read(...), None) but (None, response) for
# WRITES (p0-store.py:539 returns None,response). So for a read the FIRST
# element is the payload. An earlier probe version read it the other way round
# and printed the payload as an "error" -- probe defect, not a product one.
data, err = p0.execute(m, {'action':'p0-read','contractVersion':1,'workspaceId':AGENT_TEAM,
                            'workspaceKey':WS_KEY,
                            'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}})
if err is not None:
    out['final_p0_read'] = {'error': str(err)[:200]}
else:
    d = data
    out['final_p0_read'] = {
      'identityStatus': d.get('identityStatus'), 'partial': d.get('partial'),
      'errors': d.get('errors'),
      'registered_count': sum(1 for mm in d.get('missions',[]) if mm['identityStatus']=='registered'),
      'unregistered': [mm['slug'] for mm in d.get('missions',[]) if mm['identityStatus']!='registered'],
      'task_identity_total': sum(len(mm.get('taskIdentities',[])) for mm in d.get('missions',[])),
      'D2_team_smoke_status': next((mm['identityStatus'] for mm in d.get('missions',[]) if mm['slug']=='team-smoke'), None),
      'D2_team_smoke_taskIdentities': next((len(mm.get('taskIdentities',[])) for mm in d.get('missions',[]) if mm['slug']=='team-smoke'), None),
      'D2_team_smoke_missionIdentity': next((mm.get('missionIdentity') for mm in d.get('missions',[]) if mm['slug']=='team-smoke'), None),
    }
con = load(cp); b = binding_of(con)
out['final_persisted'] = {'revision': b['revision'], 'registryWorkspaceId': b['registryWorkspaceId'],
  'workspaceKey': b['workspaceKey'],
  'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
  'request_rows': con.execute('SELECT COUNT(*) n FROM requests').fetchone()['n'],
  'identity_rows_by_key': {r['workspace_key']: r['n'] for r in con.execute('SELECT workspace_key, COUNT(*) n FROM identities GROUP BY workspace_key')}}
con.close()

# ---- project_snapshot with D-2's ORIGINAL identity (the real dispatch precondition) ----
# NOTE: pass the RESOLVED root. The binding stores str(Path(root).resolve()),
# so every comparison inside p0 must use the same resolved spelling; passing the
# unresolved Path would compare the 8.3 short form against the long form and
# raise a spurious IDENTITY_RECONCILIATION_REQUIRED (that was probe defect D2).
con = load(cp); b = binding_of(con)
try:
    p0.project_snapshot(con, {'workspaceId':AGENT_TEAM,'workspaceKey':b['workspaceKey'],
                              'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}}, ROOT, snap)
    out['project_snapshot_D2_original']='ACCEPTED'
except p0.Fault as f:
    out['project_snapshot_D2_original']='FAULT:'+str(getattr(f,'code',None))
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
writeFileSync(join(process.env.TEMP, 'p4-l2-final.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
