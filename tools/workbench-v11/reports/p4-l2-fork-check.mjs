// L-2 STEP 2c: characterize `fork` precisely, and check the D-2 requirement.
//
// `fork` is the ONLY bind() mode that succeeds here. It:
//   - sets registryWorkspaceId = the requested agent-team workspace id  (guard fixed)
//   - creates a NEW workspaceKey (17fe4055-...)                      (old identities orphaned)
//   - re-registers ALL 12 missions under the new key + 48 task identities
//   - yields enrich_read: 12/12 registered, guard_fires_after = false
//
// TWO THINGS MUST BE CHECKED BEFORE THIS CAN BE PROPOSED AS THE FIX:
//
// (A) D-2 DEPENDENCY: D-2 must dispatch ONE ALREADY-REGISTERED mission through
//     the real model. The ORIGINAL 8 registered missions have specific
//     entity_id / generation values (p0 identities table). After a fork, those
//     entity_ids belong to the OLD workspaceKey. If D-2's mission identity
//     (dd977639-... / 2b5fb11a-...) no longer resolves under the new binding,
//     then the fork BREAKS D-2 even though it fixes the read path.
//
//     project_snapshot() (p0-store.py:247) looks up:
//       SELECT ... FROM identities WHERE workspace_key=? AND kind='mission'
//         AND entity_id=? AND generation=? AND active=1
//     with b['workspaceKey'] = the NEW key. => must be measured.
//
// (B) THE ORPHANED-ROW CONSEQUENCE: the old workspace_key's 41 identities stay in
//     the table as "foreign rows". Does any later code path pick them up?
//     binding() reads ORDER BY rowid DESC LIMIT 1 -> the newest binding wins.
//     identities(con, key) is always scoped by workspace_key. So the orphan
//     rows are inert -- but they must be RECORDED as a known residue.
//
// This script measures (A) and (B) on a MIRROR copy.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-forkcheck')
const SCRIPT = join(process.env.TEMP, 'p4-l2-forkcheck.py')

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

# ---- mirror repo WITHOUT workbench-v11 (so s['errors'] is empty) ----
mirror = TMP/'mirror'; mirror.mkdir(parents=True, exist_ok=True)
shutil.copy2(str(REPO/'agent_team.py'), str(mirror/'agent_team.py'))
shutil.copytree(str(REPO/'teams'), str(mirror/'teams'), dirs_exist_ok=True)
if (REPO/'.agent-team-manager').exists():
    shutil.copytree(str(REPO/'.agent-team-manager'), str(mirror/'.agent-team-manager'), dirs_exist_ok=True)
(mirror/'projects').mkdir(exist_ok=True)
for entry in sorted((REPO/'projects').iterdir()):
    if entry.is_dir() and entry.name != 'workbench-v11':
        shutil.copytree(str(entry), str(mirror/'projects'/entry.name), dirs_exist_ok=True)
(mirror/'.agent-team-workbench-p0').mkdir(exist_ok=True)
copy_path = mirror/'.agent-team-workbench-p0'/'p0.sqlite3'
shutil.copy2(str(REAL_P0), str(copy_path))

snap = p0.reader().sample(mirror, AGENT_TEAM)
out['snapshot_errors'] = snap.get('errors')

p0.safe_db = lambda root, write=False: copy_path

# ---- BEFORE the fork ----
con = load(copy_path)
b0 = binding_of(con)
out['before'] = {
  'workspaceKey': b0['workspaceKey'],
  'registryWorkspaceId': b0['registryWorkspaceId'],
  'revision': b0['revision'],
  'identity_rows_total': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
  'identity_rows_by_key': {r['workspace_key']: r['n'] for r in con.execute('SELECT workspace_key, COUNT(*) n FROM identities GROUP BY workspace_key')},
  'D2_mission_row_under_old_key': bool(con.execute(
      "SELECT 1 FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",
      (b0['workspaceKey'], D2_MID, D2_GEN)).fetchone()),
}
con.close()

# ---- perform the fork via the REAL bind() ----
req = {
  'action':'p0-bind','contractVersion':1,
  'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
  'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
  'mode':'fork',
  'requestId':'00000000-0000-4000-8000-000000000002',
  'expectedRevision':1,
  'candidateHash':snap['bindingCandidateHash'],
  'attestation':{'label':'probe','statement':'fork characterisation on a mirror copy'},
  'previousWorkspaceKey':WS_KEY,
  'targetSlug':'team-smoke',
}
con = load(copy_path)
try:
    data, key = p0.bind(con, req, mirror, snap)
    out['fork'] = {'result':'BIND_SUCCEEDED','new_workspaceKey':key}
except p0.Fault as f:
    out['fork'] = {'result':'FAULT','code':getattr(f,'code',None),'msg':str(f)}
    key = None
if key:
    b1 = binding_of(con)
    out['after'] = {
      'workspaceKey': b1['workspaceKey'],
      'registryWorkspaceId': b1['registryWorkspaceId'],
      'revision': b1['revision'],
      'identity_rows_total': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
      'identity_rows_by_key': {r['workspace_key']: r['n'] for r in con.execute('SELECT workspace_key, COUNT(*) n FROM identities GROUP BY workspace_key')},
    }
    # (A) does D-2's ORIGINAL mission identity still resolve under the NEW key?
    out['D2_original_identity_resolves_under_new_key'] = bool(con.execute(
        "SELECT 1 FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",
        (b1['workspaceKey'], D2_MID, D2_GEN)).fetchone())
    # what identity DID the fork assign to team-smoke under the new key?
    r = con.execute("SELECT entity_id, generation FROM identities WHERE workspace_key=? AND kind='mission' AND locator='projects/team-smoke' AND active=1",
                    (b1['workspaceKey'],)).fetchone()
    out['D2_new_team_smoke_identity'] = dict(r) if r else None
    # (B) does the REAL project_snapshot() accept the ORIGINAL D-2 identity?
    try:
        m = p0.project_snapshot(con, {'workspaceId':AGENT_TEAM,'workspaceKey':b1['workspaceKey'],
                                      'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}},
                                mirror, snap)
        out['project_snapshot_with_original_D2_identity'] = 'ACCEPTED'
    except p0.Fault as f:
        out['project_snapshot_with_original_D2_identity'] = 'FAULT:'+str(getattr(f,'code',None))
    # and with the NEW identity?
    if r:
        try:
            m = p0.project_snapshot(con, {'workspaceId':AGENT_TEAM,'workspaceKey':b1['workspaceKey'],
                                          'missionIdentity':{'missionId':r['entity_id'],'generation':r['generation']}},
                                    mirror, snap)
            out['project_snapshot_with_new_identity'] = 'ACCEPTED'
        except p0.Fault as f:
            out['project_snapshot_with_new_identity'] = 'FAULT:'+str(getattr(f,'code',None))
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
writeFileSync(join(process.env.TEMP, 'p4-l2-forkcheck.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
