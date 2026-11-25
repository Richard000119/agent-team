// L-2 STEP 2f: validate the ONE honest route (T5) end-to-end.
//
// Honest route = two steps, both through official mechanisms:
//   S1  correct the single wrong field on the binding row (registryWorkspaceId)
//       so it names the workspace the host actually uses for this repo;
//   S2  run a real `extend` bind through the official protocol, so that
//       revision / record_json / attestation / identities are maintained BY
//       THE CODE (p0-store.py:388-389) rather than by hand.
//
// This script measures, on a MIRROR copy:
//   - S1+S2 with the REAL host workspace id and the REAL repo root;
//   - whether the result passes enrich_read (guard off, 12/12 registered);
//   - whether D-2's ORIGINAL mission identity still resolves (must stay valid);
//   - IDEMPOTENCY: running the same bind twice with the SAME requestId must
//     replay, not double-apply (p0-store.py:469-474 fingerprint check);
//   - IDEMPOTENCY-2: running it again with a DIFFERENT requestId must be
//     rejected or be a no-op rather than silently re-registering;
//   - whether p0-read's REAL enrich_read returns the missions registered;
//   - whether any identity rows are orphaned (fork's residue) -- must be NONE.
//
// The real p0.sqlite3 is never written; this is a mirror.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-honestroute')
const SCRIPT = join(process.env.TEMP, 'p4-l2-honestroute.py')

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

# ---- mirror WITHOUT workbench-v11 (so s['errors'] is empty) ----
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
out = {'snapshot_errors': snap.get('errors'),
       'candidateHash': snap['bindingCandidateHash']}

# ============ S1: correct the one wrong field ============
# NOTE on the mirror: the mirror root (m) is NOT the real repo root, so the
# binding's recorded canonicalPath (the real repo path) differs from str(m).
# In the REAL repo they are identical -- which is exactly why extend is legal
# there and illegal on a naive mirror. To model the real situation honestly,
# S1 sets canonicalPath to str(m) as well, mirroring "the recorded path already
# equals the current root". The canonicalPath clause is therefore satisfied and
# the ONLY remaining discrepancy is registryWorkspaceId -- exactly the real case.
con = load(cp); b = binding_of(con); rec = dict(b)
out['S1_before'] = {'registryWorkspaceId': rec['registryWorkspaceId'],
                    'canonicalPath': rec['canonicalPath'],
                    'workspaceKey': rec['workspaceKey'],
                    'revision': rec['revision']}
rec['registryWorkspaceId'] = AGENT_TEAM
rec['canonicalPath'] = str(m)
con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
            (json.dumps(rec, ensure_ascii=False, separators=(',',':')), rec['canonicalPath'],
             rec['registryWorkspaceId'], b['workspaceKey']))
con.commit(); con.close()
out['S1_after'] = {'registryWorkspaceId': binding_of(load(cp))['registryWorkspaceId'],
                   'canonicalPath': binding_of(load(cp))['canonicalPath']}

# ============ S2: official extend bind ============
p0.safe_db = lambda root, write=False: cp
REQ_ID = '11111111-2222-4333-8444-555555555555'
req = {
  'action':'p0-bind','contractVersion':1,
  'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
  'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
  'mode':'extend',
  'requestId':REQ_ID,
  'expectedRevision':1,
  'candidateHash':snap['bindingCandidateHash'],
  'attestation':{'label':'commander-on-user-instruction',
                 'statement':'用户授权：把 p0 绑定行重新锚定到宿主实际使用的 agent-team 工作区。'},
  'previousWorkspaceKey':WS_KEY,
  'targetSlug':'team-smoke',
}

def do_bind(label, r):
    con = load(cp)
    rec = {'label':label,'requestId':r['requestId'],'expectedRevision':r['expectedRevision']}
    try:
        data, key = p0.bind(con, r, m, snap)
        nb = data['binding']
        rec['result']='BIND_SUCCEEDED'
        rec['registryWorkspaceId']=nb['registryWorkspaceId']
        rec['workspaceKey']=key
        rec['revision']=nb['revision']
        rec['pathAliases']=nb.get('pathAliases')
        rec['attestation']=nb.get('attestation')
    except p0.Fault as f:
        rec['result']='FAULT'; rec['fault_code']=getattr(f,'code',None); rec['fault_msg']=str(f)
    con.close()
    return rec

out['S2_first'] = do_bind('first', req)

# ---- idempotency: SAME requestId, same fingerprint -> must REPLAY ----
con = load(cp)
before_rev = binding_of(con)['revision']
before_rows = con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']
con.close()
out['S2_second_same_requestId'] = do_bind('replay-same-requestId', req)
con = load(cp)
out['after_replay'] = {'revision': binding_of(con)['revision'],
                       'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
                       'revision_unchanged': binding_of(con)['revision']==before_rev,
                       'rows_unchanged': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']==before_rows}
con.close()

# ---- idempotency-2: DIFFERENT requestId, stale expectedRevision -> must reject ----
req2 = dict(req); req2['requestId']='99999999-8888-4777-8666-555555555555'
out['S2_third_new_requestId_stale_revision'] = do_bind('new-requestId-stale-rev', req2)

# ---- final state through the REAL enrich_read ----
con = load(cp)
b = binding_of(con)
st = p0.enrich_read(con, {'workspaceId':AGENT_TEAM,'workspaceKey':b['workspaceKey']}, m, snap)
out['final'] = {
  'identityStatus': st.get('identityStatus'),
  'errors': st.get('errors'),
  'partial': st.get('partial'),
  'mission_statuses': {mm['slug']: mm['identityStatus'] for mm in st.get('missions',[])},
  'registered_count': sum(1 for mm in st.get('missions',[]) if mm['identityStatus']=='registered'),
  'task_identity_total': sum(len(mm.get('taskIdentities',[])) for mm in st.get('missions',[])),
  'D2_mission_identity': st.get('missions',[{}])[0].get('missionIdentity') if st.get('missions') else None,
}
out['final']['D2_identity_resolves'] = bool(con.execute(
    "SELECT 1 FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",
    (b['workspaceKey'], D2_MID, D2_GEN)).fetchone())
# orphan check
rows = {r['workspace_key']: r['n'] for r in con.execute('SELECT workspace_key, COUNT(*) n FROM identities GROUP BY workspace_key')}
out['final']['identity_rows_by_key'] = rows
out['final']['orphan_rows'] = sum(v for k,v in rows.items() if k != b['workspaceKey'])
# D-2 project_snapshot with the ORIGINAL identity
try:
    p0.project_snapshot(con, {'workspaceId':AGENT_TEAM,'workspaceKey':b['workspaceKey'],
                              'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}}, m, snap)
    out['final']['project_snapshot_D2_original']='ACCEPTED'
except p0.Fault as f:
    out['final']['project_snapshot_D2_original']='FAULT:'+str(getattr(f,'code',None))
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
writeFileSync(join(process.env.TEMP, 'p4-l2-honestroute.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
