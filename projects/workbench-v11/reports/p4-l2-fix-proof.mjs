// PROVE the L-2 fix on a TEMP COPY — never touch the real p0.sqlite3.
//
// Root cause (established by p4-l2-clause-a-python.mjs):
//   p0-store.py:415  b['canonicalPath'] != str(root)   -> FALSE (paths are equal)
//                     b['registryWorkspaceId'] != req['workspaceId'] -> TRUE
//   The binding's registryWorkspaceId = b97b1daf… = the host's "harness"
//   workspace; the real repo workspace is 24730db3… = "agent-team".
//
// So ONE field is wrong. This script:
//   1. copies p0.sqlite3 to a TEMP dir
//   2. in the COPY, sets registry_id + record_json.registryWorkspaceId to the
//      agent-team workspace id
//   3. re-evaluates the EXACT guard predicate from p0-store.py:415 against the
//      mutated copy, in the bundled Python
//   4. additionally re-runs enrich_read's identity lookup to show the missions
//      would resolve to `registered`
//   5. proves the REAL p0.sqlite3 is untouched (sha before/after)
//
// The temp copy is deleted at the end.
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { rmSync, existsSync } from 'node:fs'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REAL = 'D:/技术研发部/agent-team/.agent-team-workbench-p0/p0.sqlite3'
const TMP = join(process.env.TEMP, 'p4-l2-fixture')
const COPY = join(TMP, 'p0.sqlite3')
const SCRIPT = join(process.env.TEMP, 'p4-l2-fixproof.py')

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const shaBefore = sha(REAL)
const sizeBefore = statSync(REAL).size
const mtimeBefore = statSync(REAL).mtime.toISOString()

rmSync(TMP, { recursive: true, force: true })
execFileSync(PY, ['-c', `
import shutil, os
os.makedirs(r'${TMP.replace(/\\/g, '\\\\')}', exist_ok=True)
shutil.copy2(r'${REAL.replace(/\//g, '\\\\')}', r'${COPY.replace(/\//g, '\\\\')}')
`], { encoding: 'utf8' })

const py = `
import json, sqlite3, shutil
from pathlib import Path

COPY = r'${COPY.replace(/\//g, '\\\\')}'
CONFIG_ROOT = r'D:\\技术研发部\\agent-team'
AGENT_TEAM = '24730db3-5382-4239-b570-8ab946ad1bd5'

root = Path(CONFIG_ROOT).resolve(strict=True)
str_root = str(root)

def load(db_path):
    con = sqlite3.connect(db_path)
    con.row_factory = sqlite3.Row
    return con

# ---- BEFORE (on the copy, unmodified) ----
con = load(COPY)
row = con.execute('SELECT * FROM bindings').fetchone()
b = dict(row)
rec = json.loads(b['record_json'])
before = {
  'canonicalPath_matches_root': b['canonical_path'] == str_root,
  'registryWorkspaceId_matches_request': b['registry_id'] == AGENT_TEAM,
  'guard_fires': (b['canonical_path'] != str_root) or (b['registry_id'] != AGENT_TEAM),
}
con.close()

# ---- APPLY THE FIX to the COPY ----
con = load(COPY)
rec['registryWorkspaceId'] = AGENT_TEAM
con.execute('UPDATE bindings SET registry_id=?, record_json=? WHERE workspace_key=?',
            (AGENT_TEAM, json.dumps(rec, ensure_ascii=False), b['workspace_key']))
con.commit()
con.close()

# ---- AFTER (re-read from the copy) ----
con = load(COPY)
row = con.execute('SELECT * FROM bindings').fetchone()
b2 = dict(row)
after = {
  'canonicalPath_matches_root': b2['canonical_path'] == str_root,
  'registryWorkspaceId_matches_request': b2['registry_id'] == AGENT_TEAM,
  'guard_fires': (b2['canonical_path'] != str_root) or (b2['registry_id'] != AGENT_TEAM),
}

# ---- does enrich_read's identity lookup now resolve? ----
records = con.execute("SELECT locator, entity_id, generation FROM identities WHERE workspace_key=? AND kind='mission' AND active=1",
                       (b2['workspace_key'],)).fetchall()
mapping = {r['locator']: r for r in records}
# the 12 slugs p0-read reports (from the live payload)
slugs = ['team-smoke','todo-api','workbench-acceptance','workbench-install-052',
         'workbench-live-readonly','workbench-p0','workbench-upgrade','workbench-v06',
         'workbench-v07','workbench-v08','workbench-v09','workbench-v10']
resolved = []
for s in slugs:
    r = mapping.get('projects/' + s)
    resolved.append({'slug': s, 'identityStatus': 'registered' if r else 'unregistered'})
con.close()

out = {'before': before, 'after': after,
       'mission_resolution_after_fix': resolved,
       'registered_count_after_fix': sum(1 for x in resolved if x['identityStatus'] == 'registered')}
print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 60000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-fixproof.json'), stdout)

// ---- prove the REAL DB is untouched ----
const shaAfter = sha(REAL)
const sizeAfter = statSync(REAL).size
const mtimeAfter = statSync(REAL).mtime.toISOString()
rmSync(TMP, { recursive: true, force: true })

process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`  size ${sizeBefore} -> ${sizeAfter}   mtime ${mtimeBefore} -> ${mtimeAfter}\n`)
process.stdout.write(`  temp copy removed = ${!existsSync(TMP)}\n`)
