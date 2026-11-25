// L-2 STEP 2b: isolate the SECOND blocker and determine the legal unblock path.
//
// Two independent blockers were found:
//   BLK-1  binding.registryWorkspaceId == harness != agent-team
//          -> enrich_read/ensure_scope guard fires -> identity_conflict
//   BLK-2  tools/workbench-v11/ exists but lacks the legacy tracker files
//          (project.json / tasks.json / goal.md / events.jsonl / decisions.json)
//          -> p0-read.py sample() appends SOURCE_INVALID to s['errors']
//          -> bind() L364 `or s['errors']` raises SOURCE_CHANGED for EVERY mode
//
// This script answers, on copies only:
//   Q1  Is workbench-v11 the ONLY source error?
//   Q2  If workbench-v11 is temporarily moved aside (as it would be for a
//       legacy-tracker repo), does s['errors'] become empty?
//   Q3  With Q2 satisfied, which bind() modes are legal here, and what does each
//       do to registryWorkspaceId / workspaceKey / identities?
//   Q4  Does the resulting binding pass the enrich_read guard AND resolve the
//       12 missions to registered (with task identities)?
//
// IMPORTANT: workbench-v11 is NOT moved in the real repo. The experiment copies
// the repo tree to TEMP and operates there. The real repo is untouched.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync, copyFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-blk2')
const SCRIPT = join(process.env.TEMP, 'p4-l2-blk2.py')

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
MISSING   = {'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57','2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'}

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

def tally(con):
    b = binding_of(con)
    if not b: return {}
    rows = con.execute("SELECT locator FROM identities WHERE workspace_key=? AND kind='mission' AND active=1",(b['workspaceKey'],)).fetchall()
    mp = {r['locator'] for r in rows}
    slugs = ['team-smoke','todo-api','workbench-acceptance','workbench-install-052',
             'workbench-live-readonly','workbench-p0','workbench-upgrade','workbench-v06',
             'workbench-v07','workbench-v08','workbench-v09','workbench-v10']
    t = {}
    for s in slugs:
        k = 'registered' if ('projects/'+s) in mp else 'unregistered'
        t[k] = t.get(k,0)+1
    return t

def task_tally(con):
    b = binding_of(con)
    if not b: return {}
    rows = con.execute("SELECT locator FROM identities WHERE workspace_key=? AND kind='task' AND active=1",(b['workspaceKey'],)).fetchall()
    return {'task_identities': len(rows)}

out = {}

# ---------- Q1: which projects produce source errors, against the REAL repo ----------
snap_real = p0.reader().sample(REPO, AGENT_TEAM)
out['Q1_errors_real_repo'] = snap_real.get('errors')
out['Q1_error_count'] = len(snap_real.get('errors') or [])
out['Q1_missions_parsed'] = len(snap_real.get('missions') or [])

# ---------- Q2: build a TEMP repo mirror WITHOUT workbench-v11 ----------
# We do NOT touch the real repo. We create a mirror root that contains:
#   - agent_team.py (copied)
#   - teams/ (copied)
#   - .agent-team-manager/ (copied)
#   - projects/<each legacy project>/ (copied, minus workbench-v11)
#   - .agent-team-workbench-p0/p0.sqlite3 (the COPY we will mutate)
mirror = TMP/'mirror'
mirror.mkdir(parents=True, exist_ok=True)
shutil.copy2(str(REPO/'agent_team.py'), str(mirror/'agent_team.py'))
shutil.copytree(REPO/'teams', mirror/'teams', dirs_exist_ok=True)
if (REPO/'.agent-team-manager').exists():
    shutil.copytree(REPO/'.agent-team-manager', mirror/'.agent-team-manager', dirs_exist_ok=True)
(mirror/'projects').mkdir(exist_ok=True)
for entry in sorted((REPO/'projects').iterdir()):
    if not entry.is_dir(): continue
    if entry.name == 'workbench-v11': continue
    shutil.copytree(entry, mirror/'projects'/entry.name, dirs_exist_ok=True)
(mirror/'.agent-team-workbench-p0').mkdir(exist_ok=True)
shutil.copy2(REAL_P0, mirror/'.agent-team-workbench-p0'/'p0.sqlite3')

snap_mirror = p0.reader().sample(mirror, AGENT_TEAM)
out['Q2_errors_mirror_without_wbv11'] = snap_mirror.get('errors')
out['Q2_error_count'] = len(snap_mirror.get('errors') or [])
out['Q2_missions_parsed'] = len(snap_mirror.get('missions') or [])
out['Q2_candidateHash'] = snap_mirror.get('bindingCandidateHash')
out['Q2_candidateHash_differs_from_real'] = snap_mirror.get('bindingCandidateHash') != snap_real.get('bindingCandidateHash')

# ---------- Q3/Q4: run each bind mode against the MIRROR's copy ----------
copy_path = mirror/'.agent-team-workbench-p0'/'p0.sqlite3'
p0.safe_db = lambda root, write=False: copy_path

modes = []
for mode in ['register','extend','new-generation','move','fork','restore']:
    # fresh copy per mode
    shutil.copy2(REAL_P0, copy_path)
    con = load(copy_path)
    b0 = binding_of(con)
    con.close()
    req = {
      'action':'p0-bind','contractVersion':1,
      'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
      'missionIdentity':{'missionId':'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57',
                         'generation':'2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'},
      'mode':mode,
      'requestId':'00000000-0000-4000-8000-000000000001',
      'expectedRevision':1,
      'candidateHash':snap_mirror['bindingCandidateHash'],
      'attestation':{'label':'probe','statement':'read-only mode probe on a mirror copy'},
      'previousWorkspaceKey':WS_KEY,
      'targetSlug':'team-smoke',
    }
    rec = {'mode': mode}
    try:
        con = load(copy_path)
        try:
            data, key = p0.bind(con, req, mirror, snap_mirror)
            nb = data['binding']
            rec['result']='BIND_SUCCEEDED'
            rec['registryWorkspaceId_after']=nb['registryWorkspaceId']
            rec['workspaceKey_after']=key
            rec['workspaceKey_changed']=(key != b0['workspaceKey'])
            rec['revision_after']=nb['revision']
            rec['pathAliases_after']=nb.get('pathAliases')
            rec['guard_fires_after']=(nb['canonicalPath']!=str(mirror)) or (nb['registryWorkspaceId']!=AGENT_TEAM)
            rec['mission_tally_after']=tally(con)
            rec.update(task_tally(con))
            rec['identity_count_after']=con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']
            # the real enrich_read on this copy, using the real function
            try:
                st = p0.enrich_read(con, {'workspaceId':AGENT_TEAM,'workspaceKey':key}, mirror, snap_mirror)
                rec['enrich_read_identityStatus']=st.get('identityStatus')
                rec['enrich_read_mission_statuses']={m['slug']:m['identityStatus'] for m in st.get('missions',[])}
                rec['enrich_read_task_identity_counts']={m['slug']:len(m.get('taskIdentities',[])) for m in st.get('missions',[])}
            except Exception as e:
                rec['enrich_read_exception']=repr(e)[:200]
        except p0.Fault as f:
            rec['result']='FAULT'
            rec['fault_code']=getattr(f,'code',None)
            rec['fault_message']=str(f)
        finally:
            con.close()
    except Exception:
        rec['result']='EXCEPTION'
        rec['exception']=traceback.format_exc()[-500:]
    modes.append(rec)
out['modes']=modes

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 300000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-blk2.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
