// L-2 STEP 2 (corrected): drive the REAL `p0-bind` write path on a TEMP COPY.
//
// Probe-design note (why the first attempt was wrong and how it is fixed):
//   attempt 1 passed a FAKE root to reader().sample(root, ...) -> p0-read.py's
//   load_tracker() needs the REAL repo (agent_team.py, teams/, projects/), so the
//   probe raised FileNotFoundError before ever reaching bind(). That was a PROBE
//   defect, not a p0 defect.
//
// Fix: keep the REAL root (so sample() sees the real sources and the real
// bindingCandidateHash), and monkeypatch the module's safe_db() so the SQLite
// file it opens is the COPY. bind() then writes only into the copy.
//
// We then measure, for every mode bind() accepts:
//   - which guard fires FIRST (that is the answer to "is this mode legal here?")
//   - whether the binding row's registryWorkspaceId becomes the agent-team id
//   - whether enrich_read's guard stops firing
//   - how many missions resolve to `registered` afterwards
//   - whether identities survive (fork is documented to orphan them)
//
// READ-ONLY with respect to the REAL database.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync, copyFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-bindpath2')
const SCRIPT = join(process.env.TEMP, 'p4-l2-bindpath2.py')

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

def mission_tally(con):
    b = binding_of(con)
    if not b: return {}
    rows = con.execute("SELECT locator FROM identities WHERE workspace_key=? AND kind='mission' AND active=1",(b['workspaceKey'],)).fetchall()
    mapping = {r['locator'] for r in rows}
    slugs = ['team-smoke','todo-api','workbench-acceptance','workbench-install-052',
             'workbench-live-readonly','workbench-p0','workbench-upgrade','workbench-v06',
             'workbench-v07','workbench-v08','workbench-v09','workbench-v10']
    t = {}
    for s in slugs:
        k = 'registered' if ('projects/'+s) in mapping else 'unregistered'
        t[k] = t.get(k,0)+1
    return t

# The REAL snapshot, computed once against the real repo (read-only).
snapshot = p0.reader().sample(REPO, AGENT_TEAM)

out = {'snapshot_errors': snapshot.get('errors'),
       'bindingCandidateHash_present': bool(snapshot.get('bindingCandidateHash')),
       'baseline': {}, 'modes': []}

base = TMP/'base.sqlite3'
shutil.copy2(REAL_P0, base)
con = load(base)
b0 = binding_of(con)
out['baseline'] = {
  'registryWorkspaceId': b0['registryWorkspaceId'],
  'canonicalPath': b0['canonicalPath'],
  'workspaceKey': b0['workspaceKey'],
  'revision': b0['revision'],
  'pathAliases': b0.get('pathAliases'),
  'guard_fires': (b0['canonicalPath'] != str(REPO)) or (b0['registryWorkspaceId'] != AGENT_TEAM),
  'mission_tally': mission_tally(con),
  'identity_count': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
}
con.close()

# Monkeypatch safe_db so p0 opens the COPY, while root stays the REAL repo.
_real_safe_db = p0.safe_db
def make_safe_db(copy_path):
    def safe_db(root, write=False):
        return copy_path
    return safe_db

for mode in ['register','extend','new-generation','move','fork','restore']:
    copy_path = TMP/('copy_'+mode+'.sqlite3')
    shutil.copy2(REAL_P0, copy_path)
    p0.safe_db = make_safe_db(copy_path)

    rec = {'mode': mode}
    req = {
      'action':'p0-bind','contractVersion':1,
      'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
      'missionIdentity':{'missionId':'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57',
                         'generation':'2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'},
      'mode':mode,
      'requestId':'00000000-0000-4000-8000-000000000001',
      'expectedRevision':1,
      'candidateHash':snapshot['bindingCandidateHash'],
      'attestation':{'label':'probe','statement':'read-only mode probe on a copy'},
      'previousWorkspaceKey':WS_KEY,
      'targetSlug':'team-smoke',
    }
    try:
        con = load(copy_path)
        try:
            data, key = p0.bind(con, req, REPO, snapshot)
            rec['result'] = 'BIND_SUCCEEDED'
            nb = data['binding']
            rec['new_registryWorkspaceId'] = nb['registryWorkspaceId']
            rec['new_workspaceKey'] = key
            rec['workspaceKey_changed'] = (key != b0['workspaceKey'])
            rec['new_revision'] = nb['revision']
            rec['pathAliases_after'] = nb.get('pathAliases')
            rec['guard_fires_after'] = (nb['canonicalPath'] != str(REPO)) or (nb['registryWorkspaceId'] != AGENT_TEAM)
            rec['mission_tally_after'] = mission_tally(con)
            rec['identity_count_after'] = con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']
        except p0.Fault as f:
            rec['result'] = 'FAULT'
            rec['fault_code'] = getattr(f,'code',None)
            rec['fault_message'] = str(f)
            rec['guard_fires_after'] = None
        finally:
            con.close()
    except Exception:
        rec['result'] = 'EXCEPTION'
        rec['exception'] = traceback.format_exc()[-600:]
    out['modes'].append(rec)

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 240000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-bindpath2.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp dir removed = ${!existsSync(TMP)}\n`)
