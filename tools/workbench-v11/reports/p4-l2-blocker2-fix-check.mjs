// L-2 STEP 3a: choose the legal fix for BLOCKER 2.
//
// BLOCKER 2: p0-read.py scans EVERY directory under projects/ and requires
// six legacy-tracker files. tools/workbench-v11/ is my ARTIFACT workspace
// (artifacts/ + reports/ + .agent-team.lock) and has no project.json, so
// sample() appends SOURCE_INVALID -> bind() L364 (`or s['errors']`) raises
// SOURCE_CHANGED for EVERY mode.
//
// CONSTRAINT: the fix must NOT change the p0 identity set. Registering
// workbench-v11 as a 13th tracker project would add a 13th mission and change
// the bindingCandidateHash + identity set -- i.e. it would break D-2's scope
// ("1 of 8 registered missions") and the 12-mission baseline.
//
// CANDIDATES MEASURED HERE (all on a mirror):
//   C1  relocate tools/workbench-v11 OUT of projects/  (e.g. to workbench/v11)
//       -> projects/ contains only real tracker projects
//   C2  make workbench-v11 a full tracker project (add the 6 files)
//       -> registers a 13th mission
//   C3  leave it where it is and accept that every p0-bind fails
//
// For each: how many source errors, how many missions parsed, what the
// bindingCandidateHash is, and whether the D-2 identity still resolves.
//
// MIRROR ONLY.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-blk2fix')
const SCRIPT = join(process.env.TEMP, 'p4-l2-blk2fix.py')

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

def base_mirror(tag):
    m = TMP/tag; m.mkdir(parents=True, exist_ok=True)
    shutil.copy2(str(REPO/'agent_team.py'), str(m/'agent_team.py'))
    shutil.copytree(str(REPO/'teams'), str(m/'teams'), dirs_exist_ok=True)
    if (REPO/'.agent-team-manager').exists():
        shutil.copytree(str(REPO/'.agent-team-manager'), str(m/'.agent-team-manager'), dirs_exist_ok=True)
    (m/'projects').mkdir(exist_ok=True)
    for e in sorted((REPO/'projects').iterdir()):
        if e.is_dir() and e.name != 'workbench-v11':
            shutil.copytree(str(e), str(m/'projects'/e.name), dirs_exist_ok=True)
    (m/'.agent-team-workbench-p0').mkdir(exist_ok=True)
    shutil.copy2(str(REAL_P0), str(m/'.agent-team-workbench-p0'/'p0.sqlite3'))
    return m

out = {'candidates': []}

def evaluate(tag, mutate):
    m = base_mirror(tag)
    mutate(m)
    snap = p0.reader().sample(m, AGENT_TEAM)
    rec = {'tag':tag,
           'source_errors': snap.get('errors'),
           'source_error_count': len(snap.get('errors') or []),
           'missions_parsed': len(snap.get('missions') or []),
           'mission_slugs': sorted(mm['slug'] for mm in snap.get('missions',[])),
           'candidateHash': snap.get('bindingCandidateHash')}
    # now try the honest route on this candidate
    ROOT = Path(m).resolve(strict=True)
    cp = m/'.agent-team-workbench-p0'/'p0.sqlite3'
    con = load(cp); b = binding_of(con); rec_b = dict(b)
    rec_b['registryWorkspaceId'] = AGENT_TEAM
    rec_b['canonicalPath'] = str(ROOT)
    con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
                (json.dumps(rec_b, ensure_ascii=False, separators=(',',':')), rec_b['canonicalPath'],
                 rec_b['registryWorkspaceId'], b['workspaceKey']))
    con.commit(); con.close()
    p0.safe_db = lambda root, write=False: cp
    req = {'action':'p0-bind','contractVersion':1,'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
           'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
           'mode':'extend','requestId':'11111111-2222-4333-8444-555555555555','expectedRevision':1,
           'candidateHash':snap['bindingCandidateHash'],
           'attestation':{'label':'probe','statement':'candidate evaluation'},
           'previousWorkspaceKey':WS_KEY,'targetSlug':'team-smoke'}
    try:
        err, data = p0.execute(m, req)
        rec['bind'] = 'OK' if err is None else 'ERROR:'+str(err)[:120]
    except p0.Fault as f:
        rec['bind'] = 'FAULT:'+str(getattr(f,'code',None))
    except Exception:
        rec['bind'] = 'EXCEPTION'
    con = load(cp); b = binding_of(con)
    rec['after'] = {'revision': b['revision'], 'registryWorkspaceId': b['registryWorkspaceId'],
                    'identity_rows': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']}
    con.close()
    # final read
    data, err = p0.execute(m, {'action':'p0-read','contractVersion':1,'workspaceId':AGENT_TEAM,
                               'workspaceKey':WS_KEY,'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}})
    if err is None:
        rec['read'] = {'registered': sum(1 for mm in data.get('missions',[]) if mm['identityStatus']=='registered'),
                       'unregistered': [mm['slug'] for mm in data.get('missions',[]) if mm['identityStatus']!='registered'],
                       'identityStatus': data.get('identityStatus'),
                       'task_identities': sum(len(mm.get('taskIdentities',[])) for mm in data.get('missions',[]))}
    return rec

# C1: relocate workbench-v11 OUT of projects/
def c1(m):
    dest = m/'workbench'/'v11'
    dest.parent.mkdir(parents=True, exist_ok=True)
    shutil.copytree(str(REPO/'projects'/'workbench-v11'), str(dest), dirs_exist_ok=True)
out['candidates'].append(evaluate('C1_relocated', c1))

# C2: make workbench-v11 a FULL tracker project (6 files) -> 13th mission
def c2(m):
    d = m/'projects'/'workbench-v11'; d.mkdir(parents=True, exist_ok=True)
    (d/'project.json').write_text(json.dumps({
        'slug':'workbench-v11',
        'goal':'阶段四接线批次产物工作区',
        'status':'completed',
        'created_at':'2026-11-24T20:30:00+08:00'}, ensure_ascii=False, indent=2), encoding='utf8')
    (d/'tasks.json').write_text('{"tasks":[]}', encoding='utf8')
    (d/'goal.md').write_text('# 项目目标\\n\\n阶段四接线批次产物工作区\\n', encoding='utf8')
    (d/'events.jsonl').write_text('', encoding='utf8')
    (d/'decisions.json').write_text('{}', encoding='utf8')
    (d/'.agent-team.lock').write_text('', encoding='utf8')
out['candidates'].append(evaluate('C2_full_tracker', c2))

# C3: leave it in place (current reality)
out['candidates'].append(evaluate('C3_unchanged', lambda m: None))

# baseline: candidateHash of the REAL repo for comparison
snap_real = p0.reader().sample(REPO, AGENT_TEAM)
out['real_repo'] = {'errors': snap_real.get('errors'),
                    'missions': len(snap_real.get('missions') or []),
                    'candidateHash': snap_real.get('bindingCandidateHash')}

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 300000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-blk2fix.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
