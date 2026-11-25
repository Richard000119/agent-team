// L-2 STEP 2h: why did execute() fail where a direct bind() call succeeded?
//
// OBSERVATION (anomaly): in p4-l2-execute-route-check.mjs
//   - calling p0.bind(con, req, m, snap) directly  -> BIND_SUCCEEDED
//   - calling p0.execute(m, req)                  -> FAULT IDENTITY_RECONCILIATION_REQUIRED
//   and afterwards the DB still showed revision=1 / identity_rows=41 / the OLD
//   attestation, i.e. my S1 edit was NOT visible to execute().
//
// HYPOTHESIS TO TEST: execute() re-reads the binding through
//   binding(con) -> SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1
// and my S1 UPDATE committed to the COPY ... but execute() may have opened a
// DIFFERENT database file, because safe_db(root) computes the path from `root`
// and I monkeypatched p0.safe_db AFTER the module had already captured a
// reference? (No -- it looks up the global at call time.)
//
// Alternative hypothesis: execute() called safe_db(root, write=True) and then
// connect(db, write=True) -- but my lambda ignores `write` and returns the
// copy path, so that should be fine.
//
// The decisive test: instrument WHICH db file execute() actually opens, and
// what binding it sees, then call bind() with the identical in-memory state.
//
// This script also tests the OTHER hypothesis: that `execute()` requires
// req['workspaceKey'] to equal the binding's workspaceKey for `extend`
// (L381: req.get('workspaceKey') != b['workspaceKey'] -> raise). In my probe
// I passed WS_KEY == the binding's key, so that matched.
//
// MIRROR ONLY.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, rmSync, mkdirSync, existsSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-whydiff')
const SCRIPT = join(process.env.TEMP, 'p4-l2-whydiff.py')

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

# ---- mirror ----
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

# ---- instrument safe_db / connect to see WHICH file execute() opens ----
opened = []
_real_safe_db = p0.safe_db
def traced_safe_db(root, write=False):
    p = _real_safe_db(root, write)
    opened.append({'safe_db':str(p),'write':write,'exists':p.exists()})
    return p
p0.safe_db = traced_safe_db

# ---- S1 edit ----
con = load(cp); b = binding_of(con); rec = dict(b)
rec['registryWorkspaceId'] = AGENT_TEAM
rec['canonicalPath'] = str(m)
con.execute('UPDATE bindings SET record_json=?, canonical_path=?, registry_id=? WHERE workspace_key=?',
            (json.dumps(rec, ensure_ascii=False, separators=(',',':')), rec['canonicalPath'],
             rec['registryWorkspaceId'], b['workspaceKey']))
con.commit(); con.close()

con = load(cp)
out['S1_visible_in_copy'] = {'registryWorkspaceId': binding_of(con)['registryWorkspaceId'],
                              'canonicalPath': binding_of(con)['canonicalPath']}
con.close()

# Now redirect safe_db to the COPY (as before) and call execute()
p0.safe_db = lambda root, write=False: cp
opened.clear()
req = {
  'action':'p0-bind','contractVersion':1,
  'workspaceId':AGENT_TEAM,'workspaceKey':WS_KEY,
  'missionIdentity':{'missionId':D2_MID,'generation':D2_GEN},
  'mode':'extend','requestId':'11111111-2222-4333-8444-555555555555','expectedRevision':1,
  'candidateHash':snap['bindingCandidateHash'],
  'attestation':{'label':'probe','statement':'why-diff'},
  'previousWorkspaceKey':WS_KEY,'targetSlug':'team-smoke',
}
try:
    err, data = p0.execute(m, req)
    out['execute_result'] = 'OK' if err is None else 'ERROR'
    out['execute_detail'] = (str(err)[:300] if err is not None else {'rev':data.get('bindingRevision')})
except p0.Fault as f:
    out['execute_result']='FAULT'; out['execute_code']=getattr(f,'code',None); out['execute_msg']=str(f)
except Exception:
    out['execute_result']='EXCEPTION'; out['execute_trace']=traceback.format_exc()[-600:]

# Now: what binding does execute() see? Inspect via the module's own binding()
con = p0.connect(cp, True)
out['binding_seen_by_module'] = binding_of(con)
con.close()

# DIRECT bind() on the same file, same req
con = p0.connect(cp, True)
try:
    data2, key2 = p0.bind(con, req, m, snap)
    out['direct_bind'] = {'result':'OK','workspaceKey':key2,'revision':data2['binding']['revision'],
                          'registryWorkspaceId':data2['binding']['registryWorkspaceId']}
except p0.Fault as f:
    out['direct_bind'] = {'result':'FAULT','code':getattr(f,'code',None)}
finally:
    con.close()

# What does bind() see as b['workspaceKey'] vs req['workspaceKey']?
con = p0.connect(cp, True)
bnow = binding_of(con)
out['key_comparison'] = {'binding_workspaceKey': bnow['workspaceKey'],
                          'req_workspaceKey': WS_KEY,
                          'equal': bnow['workspaceKey']==WS_KEY,
                          'binding_canonicalPath': bnow['canonicalPath'],
                          'str_root': str(m),
                          'canonical_equal': bnow['canonicalPath']==str(m),
                          'registry_equal': bnow['registryWorkspaceId']==AGENT_TEAM}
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
writeFileSync(join(process.env.TEMP, 'p4-l2-whydiff.json'), stdout)

const shaAfter = sha(REAL_P0)
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  temp removed  = ${!existsSync(TMP)}\n`)
