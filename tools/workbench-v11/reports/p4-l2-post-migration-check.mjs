// C1 POST-MIGRATION VERIFICATION on the REAL repo (read-only).
//
// Three questions, three controls:
//   Q1  Does p0-read still report 0 source errors?  (the blocker)
//   Q2  Is the bindingCandidateHash byte-identical to the pre-migration value
//       (0ba3fdf3ba2c9803ca50703d24aafc661453b0ecef48732ca9cb456e0df08bca)?
//       -> proves the identity set did NOT change
//   Q3  Are all 12 missions still parsed and are the 4 historically
//       unregistered ones still unregistered? (no silent scope creep)
//
// Plus: the real p0.sqlite3 sha256 before/after, proving ZERO writes.
// Plus: the legacy ledger files are untouched (sha256 of every projects/*/
//       project.json|tasks.json|goal.md|events.jsonl|decisions.json).
import { execFileSync } from 'node:child_process'
import { readFileSync, writeFileSync, readdirSync, statSync, existsSync } from 'node:fs'
import { join, relative } from 'node:path'
import { createHash } from 'node:crypto'

const PY = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const REPO = 'D:\\技术研发部\\agent-team'
const REAL_P0 = REPO + '\\.agent-team-workbench-p0\\p0.sqlite3'
const SCRIPT = join(process.env.TEMP, 'p4-l2-postmig.py')

const sha = (p) => createHash('sha256').update(readFileSync(p)).digest('hex')
const shaBefore = sha(REAL_P0)

const py = `
import json, sys, sqlite3
from pathlib import Path
REPO = Path(r'${REPO.replace(/\\/g, '\\\\')}')
sys.path.insert(0, str(REPO/'plugin'/'dsh-agent-team'/'src'))
import importlib.util
spec = importlib.util.spec_from_file_location('p0read', str(REPO/'plugin'/'dsh-agent-team'/'src'/'p0-read.py'))
p0read = importlib.util.module_from_spec(spec); spec.loader.exec_module(p0read)

snap = p0read.sample(REPO, '24730db3-5382-4239-b570-8ab946ad1bd5')
out = {
 'Q1_source_errors': snap.get('errors'),
 'Q1_source_error_count': len(snap.get('errors') or []),
 'Q2_candidateHash': snap.get('bindingCandidateHash'),
 'Q3_missions': sorted(mm['slug'] for mm in snap.get('missions',[])),
 'Q3_mission_count': len(snap.get('missions') or []),
 'Q3_task_identity_total': sum(len(mm.get('taskIdentities',[]) or []) for mm in snap.get('missions',[])),
}
# real p0 DB state (read-only)
con = sqlite3.connect('file:' + str(REPO/'.agent-team-workbench-p0'/'p0.sqlite3').replace('\\\\','/') + '?mode=ro', uri=True)
con.row_factory = sqlite3.Row
b = json.loads(con.execute('SELECT record_json FROM bindings ORDER BY rowid DESC LIMIT 1').fetchone()['record_json'])
out['real_binding'] = {'workspaceKey': b['workspaceKey'], 'revision': b['revision'],
                       'registryWorkspaceId': b['registryWorkspaceId'],
                       'canonicalPath': b['canonicalPath']}
out['real_binding']['canonicalPath_equals_root'] = (b['canonicalPath'] == str(REPO.resolve(strict=True)))
out['real_identity_rows'] = con.execute('SELECT COUNT(*) n FROM identities').fetchone()['n']
out['real_registered_missions'] = sorted(
    r['locator'].split('/')[-1] for r in con.execute(
      "SELECT locator FROM identities WHERE workspace_key=? AND kind='mission' AND active=1", (b['workspaceKey'],)))
con.close()
print(json.dumps(out, ensure_ascii=False, indent=1))
`
writeFileSync(SCRIPT, py, 'utf8')

let stdout = ''
try {
  stdout = execFileSync(PY, [SCRIPT], { encoding: 'utf8', timeout: 120000 })
} catch (e) {
  stdout = (e.stdout ?? '') + '\nSTDERR: ' + (e.stderr ?? e.message)
}
writeFileSync(join(process.env.TEMP, 'p4-l2-postmig.json'), stdout)

// legacy ledger integrity (read-only sha over every tracker file)
const ledgerFiles = []
function* walk(d) {
  if (!existsSync(d)) return
  for (const e of readdirSync(d, { withFileTypes: true })) {
    if (e.isDirectory()) yield* walk(join(d, e.name))
    else ledgerFiles.push(join(d, e.name))
  }
}
for (const d of readdirSync(join(REPO, 'projects'), { withFileTypes: true })) {
  if (!d.isDirectory()) continue
  for (const f of ['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json']) {
    const p = join(REPO, 'projects', d.name, f)
    if (existsSync(p)) ledgerFiles.push(p)
  }
}
const ledger = ledgerFiles.map((p) => ({ path: relative(REPO, p).replace(/\\/g, '/'), sha256: sha(p).slice(0, 16), mtime: statSync(p).mtime.toISOString() }))

const shaAfter = sha(REAL_P0)
process.stdout.write(stdout)
process.stdout.write('\n=== REAL p0.sqlite3 zero-write proof ===\n')
process.stdout.write(`  sha256 before = ${shaBefore}\n`)
process.stdout.write(`  sha256 after  = ${shaAfter}\n`)
process.stdout.write(`  identical     = ${shaBefore === shaAfter}\n`)
process.stdout.write(`\n=== legacy ledger files (${ledger.length}) ===\n`)
for (const l of ledger) process.stdout.write(`  ${l.sha256}  ${l.path}\n`)
