// L-2 STEP 2: exercise the REAL `p0-bind` write path on a TEMP COPY.
//
// The verdict (referenced session) correctly downgraded "just edit registry_id":
// that bypasses bind()'s protocol (candidateHash / attestation / expectedRevision /
// mode / revision / identities). This script instead drives the REAL entry point.
//
// It tries EVERY mode bind() accepts and records, for each, whether the guard
// passes and what it does to the binding row:
//
//   register       -> L371 always raises IDENTITY_RECONCILIATION_REQUIRED when a binding exists
//   extend        -> L381 guard: canonicalPath!=root OR registryWsId!=req OR workspaceKey mismatch
//   new-generation -> L381 same guard
//   move          -> L376 raises if canonicalPath exists on disk OR equals root  <-- our case!
//   fork          -> L377-379: b=None -> creates a FRESH binding (new workspaceKey!)
//   restore       -> L375 always raises
//
// KEY INSIGHT TO TEST: `move` raises because the recorded canonicalPath still
// exists on disk. `fork` is the only mode that would set registryWorkspaceId to
// the request's workspaceId -- but it creates a NEW workspaceKey and orphans
// the old identities ("leave old rows foreign"). If that is what happens,
// then a fork would NOT resolve the 12 missions: enrich_read looks up
// identities by b['workspaceKey'].
//
// So the script must MEASURE, not assume: after each mode, re-run the exact
// enrich_read predicate and count how many missions resolve to `registered`.
//
// READ-ONLY with respect to the REAL database: everything happens on a copy.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REAL_P0 = 'D:/技术研发部/agent-team/.agent-team-workbench-p0/p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-bindpath')
const SCRIPT = join(process.env.TEMP, 'p4-l2-bindpath.py')

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const shaBefore = sha(REAL_P0)
const sizeBefore = readFileSync(REAL_P0).length

rmSync(TMP, { recursive: true, force: true })
mkdirSync(TMP, { recursive: true })

const py = `
import json, os, shutil, sqlite3, sys, traceback
from pathlib import Path

REPO      = r'D:\\技术研发部\\agent-team'
REAL_P0   = r'${REAL_P0.replace(/\//g, '\\\\')}'
TMP       = r'${TMP.replace(/\\/g, '\\\\')}'
AGENT_TEAM = '24730db3-5382-4239-b570-8ab946ad1bd5'
HARNESS    = 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'
WS_KEY    = '9fb74ca6-2831-495b-aa4f-3453710a44cd'

# Mirror p0-store.py's own helpers for the predicate (no import of the module:
# we must not let the module's own import side effects touch anything real).
def load(p):
    con = sqlite3.connect(p); con.row_factory = sqlite3.Row; return con

def binding_of(con):
    row = con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()
    return json.loads(row['record_json']) if row else None

def guard_fires(con, root, req_ws):
    b = binding_of(con)
    if not b: return None
    return (b['canonicalPath'] != str(root)) or (b['registryWorkspaceId'] != req_ws)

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

out = {'modes': [], 'baseline': {}}

# ---- baseline on a fresh copy ----
base = os.path.join(TMP,'base.sqlite3')
shutil.copy2(REAL_P0, base)
con = load(base)
out['baseline'] = {
  'guard_fires_agent_team': guard_fires(con, Path(REPO).resolve(strict=True), AGENT_TEAM),
  'binding_registryWorkspaceId': binding_of(con)['registryWorkspaceId'],
  'binding_canonicalPath': binding_of(con)['canonicalPath'],
  'binding_workspaceKey': binding_of(con)['workspaceKey'],
  'binding_revision': binding_of(con)['revision'],
  'mission_tally': mission_tally(con),
  'identity_count': con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n'],
}
con.close()

# ---- Now drive the REAL p0-store.py bind() on a copy, per mode. ----
# We import the module from the repo source (read-only import) and point it at
# the COPY by temporarily relocating its DB. p0-store.py computes the db path
# p0-store.py computes the db path from the root argument; so we build a fake
# root that contains a copy of the p0 dir.
sys.path.insert(0, os.path.join(REPO,'plugin','dsh-agent-team','src'))
import importlib.util
spec = importlib.util.spec_from_file_location('p0store', os.path.join(REPO,'plugin','dsh-agent-team','src','p0-store.py'))
p0 = importlib.util.module_from_spec(spec)
spec.loader.exec_module(p0)

for mode in ['register','extend','new-generation','move','fork','restore']:
    work_root = Path(TMP) / ('root_' + mode)
    if work_root.exists(): shutil.rmtree(work_root)
    (work_root / '.agent-team-workbench-p0').mkdir(parents=True)
    shutil.copy2(REAL_P0, work_root/'.agent-team-workbench-p0'/'p0.sqlite3')

    rec = {'mode': mode}
    try:
        # We must supply candidateHash == the live bindingCandidateHash and a
        # valid attestation. Since we cannot sign the real attestation, we
        # call bind() directly with a PROBE candidate hash and observe which
        # guard fires FIRST. bind() raises SOURCE_CHANGED if the hash is wrong,
        # which would mask the mode-specific guard -- so we detect and report
        # the FIRST guard reached.
        con = load(work_root/'.agent-team-workbench-p0'/'p0.sqlite3')
        # Obtain the real candidate hash by calling the reader the same way
        # execute() does. This is read-only.
        s = p0.reader().sample(work_root, AGENT_TEAM)
        real_candidate = s['bindingCandidateHash']
        con.close()

        req = {
          'action':'p0-bind','contractVersion':1,
          'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
          'missionIdentity':{'missionId':'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57',
                             'generation':'2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'},
          'mode':mode,
          'requestId':'00000000-0000-4000-8000-000000000001',
          'expectedRevision':1,
          'candidateHash':real_candidate,
          'attestation':{'label':'probe','statement':'read-only mode probe'},
          'previousWorkspaceKey':WS_KEY,
          'targetSlug':'team-smoke',
        }
        con = load(work_root/'.agent-team-workbench-p0'/'p0.sqlite3')
        try:
            data, key = p0.bind(con, req, work_root, s)
            rec['result'] = 'BIND_SUCCEEDED'
            rec['new_registryWorkspaceId'] = data['binding']['registryWorkspaceId']
            rec['new_workspaceKey'] = key
            rec['new_revision'] = data['binding']['revision']
            rec['pathAliases'] = data['binding'].get('pathAliases')
            rec['guard_fires_after'] = guard_fires(con, work_root, AGENT_TEAM)
            rec['mission_tally_after'] = mission_tally(con)
            rec['identity_count_after'] = con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']
        except p0.Fault as f:
            rec['result'] = 'FAULT'
            rec['fault_code'] = getattr(f,'code',None)
            rec['fault_message'] = str(f)
        con.close()
    except Exception as e:
        rec['result'] = 'EXCEPTION'
        rec['exception'] = traceback.format_exc()[-800:]
    out['modes'].append(rec)

print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 180000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-bindpath.json'), stdout)

// ---- prove the real DB untouched ----
const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  size ${sizeBefore} -> ${readFileSync(REAL_P0).length}\n`)
process.stdout.write(`  temp dir removed = ${!existsSync(TMP)}\n`)
