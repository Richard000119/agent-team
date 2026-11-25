// L-2 STEP 2e: the HONESTY test for `move`.
//
// `move` succeeded in the previous probe ONLY because I had mutated the binding
// to record a canonicalPath that does not exist on disk. In the REAL repo the
// recorded canonicalPath IS the live repo root, which DOES exist.
//
// p0-store.py:376:
//   if mode=='move' and (Path(b['canonicalPath']).exists() or b['canonicalPath']==str(root)):
//       raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
//   b['pathAliases'].append(b['canonicalPath']); b['canonicalPath']=str(root); b['registryWorkspaceId']=req['workspaceId']
//
// Two clauses. The SECOND one (`== str(root)`) fires whenever the recorded path
// IS the current root -- regardless of whether it exists on disk.
//
// => For the REAL repo, `move` CANNOT fire, because the recorded canonicalPath
//    == str(root) == the live repo. The previous probe's success depended on a
//    mutation that is NOT honest in the real case.
//
// THIS SCRIPT TESTS, on mirror copies:
//   T1  move, recorded canonicalPath == current root  -> must raise (honest)
//   T2  move, recorded canonicalPath == a DIFFERENT existing dir -> must raise
//       (first clause: exists() is True)
//   T3  move, recorded canonicalPath == a nonexistent dir -> succeeds (as before)
//   T4  extend, recorded canonicalPath != current root -> must raise (L381)
//   T5  extend, recorded canonicalPath == current root AND registryWorkspaceId
//       already correct -> succeeds, workspaceKey preserved (L381 passes)
//
// => The conclusion determines the recommendation:
//   If T5 is the only honest route, then the "move" story is a fiction and the
//   real fix is: correct the single field on the binding row, THEN run a
//   legitimate `extend` bind through the official protocol so that revision,
//   record_json, attestation and identities are all maintained BY THE CODE
//   rather than by hand.
//
// All on mirrors. The real repo is never touched.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-honesty')
const SCRIPT = join(process.env.TEMP, 'p4-l2-honesty.py')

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

def mirror_repo(tag):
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

def run(tag, mode, set_canonical, set_registry, expect_rev=1, req_id_suffix='3'):
    m = mirror_repo(tag)
    cp = m/'.agent-team-workbench-p0'/'p0.sqlite3'
    snap = p0.reader().sample(m, AGENT_TEAM)
    p0.safe_db = lambda root, write=False: cp
    con = load(cp); b = binding_of(con); rec = dict(b)
    if set_canonical is not None: rec['canonicalPath'] = set_canonical
    if set_registry  is not None: rec['registryWorkspaceId'] = set_registry
    con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
                (json.dumps(rec, ensure_ascii=False, separators=(',',':')), rec['canonicalPath'],
                 rec['registryWorkspaceId'], b['workspaceKey']))
    con.commit()
    b_before = binding_of(con); con.close()

    req = {
      'action':'p0-bind','contractVersion':1,
      'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
      'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
      'mode':mode,
      'requestId':'00000000-0000-4000-8000-00000000000'+req_id_suffix,
      'expectedRevision':expect_rev,
      'candidateHash':snap['bindingCandidateHash'],
      'attestation':{'label':'probe','statement':'honesty characterisation on a mirror copy'},
      'previousWorkspaceKey':WS_KEY,
      'targetSlug':'team-smoke',
    }
    out = {'tag':tag,'mode':mode,
           'canonicalPath_recorded': set_canonical if set_canonical is not None else '(unchanged)',
           'registry_recorded': set_registry if set_registry is not None else '(unchanged)',
           'canonicalPath_exists_on_disk': Path(set_canonical).exists() if set_canonical else None,
           'canonicalPath_equals_current_root': (set_canonical == str(m)) if set_canonical else None}
    try:
        con = load(cp)
        try:
            data, key = p0.bind(con, req, m, snap)
            nb = data['binding']
            out['result']='BIND_SUCCEEDED'
            out['after']={'workspaceKey':key,'registryWorkspaceId':nb['registryWorkspaceId'],
                          'canonicalPath':nb['canonicalPath'],'revision':nb['revision'],
                          'pathAliases':nb.get('pathAliases'),
                          'workspaceKey_changed':(key!=b_before['workspaceKey'])}
            out['guard_fires_after']=(nb['canonicalPath']!=str(m)) or (nb['registryWorkspaceId']!=AGENT_TEAM)
            out['D2_identity_still_resolves']=bool(con.execute(
                "SELECT 1 FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",
                (key, D2_MID, D2_GEN)).fetchone())
        except p0.Fault as f:
            out['result']='FAULT'; out['fault_code']=getattr(f,'code',None)
        finally:
            con.close()
    except Exception:
        out['result']='EXCEPTION'; out['exception']=traceback.format_exc()[-400:]
    return out

out = {'cases': []}
# T1 move, recorded path == current root (the REAL situation)
out['cases'].append(run('T1_move_path_is_root', 'move', str(TMP/'T1_move_path_is_root'), 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'))
# T2 move, recorded path == a DIFFERENT EXISTING dir
other = TMP/'T2_other_existing'; other.mkdir(parents=True, exist_ok=True)
out['cases'].append(run('T2_move_path_is_other_existing', 'move', str(other), 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'))
# T3 move, recorded path == nonexistent dir
out['cases'].append(run('T3_move_path_absent', 'move', str(TMP/'T3_missing'), 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'))
# T4 extend, recorded path != current root
out['cases'].append(run('T4_extend_path_mismatch', 'extend', str(TMP/'T4_other'), 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'))
# T5 extend, recorded path == current root AND registry already correct
out['cases'].append(run('T5_extend_all_correct', 'extend', str(TMP/'T5_extend_all_correct'), AGENT_TEAM))

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 300000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-honesty.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
