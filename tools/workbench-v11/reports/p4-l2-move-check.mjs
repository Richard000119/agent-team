// L-2 STEP 2d: is there a NON-FORK legal path?
//
// `fork` works but has a cost: it creates a new workspaceKey, orphans the 41 old
// identity rows, and INVALIDATES D-2's original mission identity
// (project_snapshot -> GENERATION_CONFLICT for dd977639...).
//
// `move` is the source's intended migration route. p0-store.py:376:
//     if mode=='move' and (Path(b['canonicalPath']).exists() or b['canonicalPath']==str(root)):
//         raise Fault('IDENTITY_RECONCILIATION_REQUIRED',409)
// `move` requires the OLD canonicalPath to NOT EXIST on disk -- i.e. the repo
// must have been physically moved away, then a move-bind re-anchors it.
//
// But `move` ALSO does (L380):
//     b['pathAliases'].append(b['canonicalPath']); b['canonicalPath']=str(root); b['registryWorkspaceId']=req['workspaceId']
// -> it SETS registryWorkspaceId to the request's workspace id. That is exactly
// the field we need fixed, AND it keeps b['workspaceKey'] UNCHANGED, so D-2's
// original mission identity stays valid!
//
// => The question: can `move` be made to fire in a way that (a) satisfies L376
//    and (b) preserves workspaceKey + identities?
//
// TWO SUB-CASES TO MEASURE:
//   M1  The canonicalPath recorded in the binding points at a path that no
//       longer exists (the "repo was moved" precondition).
//   M2  The canonicalPath points at the CURRENT root, so L376's second clause
//       fires regardless of whether it exists.
//
// Also measured: whether `move` is reachable AT ALL given the recorded
// canonicalPath is the live repo root.
//
// All on MIRROR copies. The real repo is never touched.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-movecheck')
const SCRIPT = join(process.env.TEMP, 'p4-l2-movecheck.py')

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

def attempt(tag, mutate_binding, mode, expect_prev=None):
    m = mirror_repo(tag)
    cp = m/'.agent-team-workbench-p0'/'p0.sqlite3'
    snap = p0.reader().sample(m, AGENT_TEAM)
    p0.safe_db = lambda root, write=False: cp
    if mutate_binding:
        con = load(cp)
        b = binding_of(con)
        rec = dict(b)
        rec.update(mutate_binding)
        con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
                    (json.dumps(rec, ensure_ascii=False, separators=(',',':')), rec['canonicalPath'],
                     rec['registryWorkspaceId'], b['workspaceKey']))
        con.commit(); con.close()
    req = {
      'action':'p0-bind','contractVersion':1,
      'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
      'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
      'mode':mode,
      'requestId':'00000000-0000-4000-8000-000000000003',
      'expectedRevision':1,
      'candidateHash':snap['bindingCandidateHash'],
      'attestation':{'label':'probe','statement':'move characterisation on a mirror copy'},
      'previousWorkspaceKey':WS_KEY,
      'targetSlug':'team-smoke',
    }
    out = {'tag':tag,'mode':mode,'mutated_binding':mutate_binding}
    try:
        con = load(cp)
        b0 = binding_of(con)
        out['before'] = {'workspaceKey':b0['workspaceKey'],'registryWorkspaceId':b0['registryWorkspaceId'],
                         'canonicalPath':b0['canonicalPath'],'revision':b0['revision'],
                         'identity_rows':con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']}
        try:
            data, key = p0.bind(con, req, m, snap)
            nb = data['binding']
            out['result']='BIND_SUCCEEDED'
            out['after'] = {'workspaceKey':key,'registryWorkspaceId':nb['registryWorkspaceId'],
                            'canonicalPath':nb['canonicalPath'],'revision':nb['revision'],
                            'pathAliases':nb.get('pathAliases'),
                            'workspaceKey_changed':(key!=b0['workspaceKey']),
                            'identity_rows':con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']}
            out['guard_fires_after']=(nb['canonicalPath']!=str(m)) or (nb['registryWorkspaceId']!=AGENT_TEAM)
            out['D2_identity_still_resolves']=bool(con.execute(
                "SELECT 1 FROM identities WHERE workspace_key=? AND kind='mission' AND entity_id=? AND generation=? AND active=1",
                (key, D2_MID, D2_GEN)).fetchone())
            try:
                p0.project_snapshot(con, {'workspaceId':AGENT_TEAM,'workspaceKey':key,
                                          'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN}}, m, snap)
                out['project_snapshot_D2']='ACCEPTED'
            except p0.Fault as f:
                out['project_snapshot_D2']='FAULT:'+str(getattr(f,'code',None))
        except p0.Fault as f:
            out['result']='FAULT'; out['fault_code']=getattr(f,'code',None); out['fault_msg']=str(f)
        finally:
            con.close()
    except Exception:
        out['result']='EXCEPTION'; out['exception']=traceback.format_exc()[-500:]
    return out

out = {'cases': []}

# CASE 1: move with the binding UNCHANGED (canonicalPath == live repo root, exists)
out['cases'].append(attempt('move_as_is', None, 'move'))

# CASE 2: move where the recorded canonicalPath points at a path that does NOT exist
#         (the "repo was physically moved" precondition). The CURRENT root is a
#         different path, so L376's first clause is False and the second clause
#         (== str(root)) is also False -> move should proceed.
out['cases'].append(attempt('move_absent_old_path',
                            {'canonicalPath': str(TMP/'OLD_LOCATION_DOES_NOT_EXIST'),
                             'registryWorkspaceId': 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'},
                            'move'))

# CASE 3: extend with canonicalPath already == current root and registryWorkspaceId
#         ALREADY correct -> the L381 guard should PASS. This isolates whether
#         extend is a legal route once the single field is right.
out['cases'].append(attempt('extend_field_already_right',
                            {'canonicalPath': str(TMP/'extend_field_already_right'),
                             'registryWorkspaceId': AGENT_TEAM},
                            'extend'))

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 300000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-movecheck.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
