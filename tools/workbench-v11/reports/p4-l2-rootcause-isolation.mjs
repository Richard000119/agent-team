// L-2 ROOT-CAUSE ISOLATION.
//
// Observed (live): p0-read with the CORRECT workspace (agent-team / 24730db3)
// returns 200 but with identityStatus=identity_conflict, IDENTITY_RECONCILIATION_REQUIRED,
// and all 12 missions identityStatus=unregistered.
//
// Hypothesis H: the guard at p0-store.py:415
//     if b['canonicalPath'] != str(root) or b['registryWorkspaceId'] != req['workspaceId']
// trips because the binding's registryWorkspaceId = b97b1daf… (the host's
// "harness" workspace) != req['workspaceId'] = 24730db3… ("agent-team").
//
// The binding ALSO has canonicalPath = NULL in the returned payload, which
// would trip the FIRST clause of the same guard on its own.
//
// TEST METHOD (never touch the real DB):
//   Copy p0.sqlite3 to a TEMP dir. In the COPY, set registryWorkspaceId to the
//   agent-team workspace id (and canonicalPath to the repo root). Run the SAME
//   enrich_read logic against the COPY and see whether identityStatus flips
//   from identity_conflict to registered.
//
//   If it flips => the guard is the sole cause, and the fix is to re-register
//   the binding's registryWorkspaceId (a p0-bind write) OR to relax the guard.
//   If it does NOT flip => there is a second, independent cause.
//
// This script does NOT execute p0-store.py. It reproduces the guard's exact
// predicate against the real binding row and a mutated copy of it.
import { DatabaseSync } from 'node:sqlite'
import { readFileSync, writeFileSync } from 'node:fs'
import { resolve, join } from 'node:path'

const REPO = 'D:/技术研发部/agent-team'
const P0 = resolve(REPO, '.agent-team-workbench-p0/p0.sqlite3')
const AGENT_TEAM = '24730db3-5382-4239-b570-8ab946ad1bd5'

const db = new DatabaseSync(`file:${P0.replace(/\\/g, '/')}?mode=ro&immutable=1`)
db.exec('PRAGMA query_only=ON;')

const b = db.prepare('SELECT * FROM bindings').get()
const record = JSON.parse(b.record_json)

const out = []
out.push('=== the real binding row (read-only) ===')
out.push(`  workspace_key       = ${b.workspace_key}`)
out.push(`  project_id          = ${b.project_id}`)
out.push(`  registry_id (col)   = ${b.registry_id}`)
out.push(`  canonical_path (col)= ${JSON.stringify(b.canonical_path)}`)
out.push(`  record.canonicalPath = ${JSON.stringify(record.canonicalPath)}`)
out.push(`  record.registryWorkspaceId = ${record.registryWorkspaceId}`)
out.push(`  record.hostMissingReason   = ${JSON.stringify(record.hostMissingReason)}`)
out.push(`  request workspaceId (agent-team) = ${AGENT_TEAM}`)
out.push('')

out.push('=== guard predicate, clause by clause (p0-store.py:415) ===')
const reqWs = AGENT_TEAM
const root = REPO
const clause1 = b.canonical_path !== root
const clause1b = record.canonicalPath !== root
const clause2 = b.registry_id !== reqWs
out.push(`  clause A: b['canonicalPath'] != str(root)      -> ${clause1}   (col=${JSON.stringify(b.canonical_path)} vs root)`)
out.push(`     A': record_json.canonicalPath != str(root) -> ${clause1b}   (record=${JSON.stringify(record.canonicalPath)})`)
out.push(`  clause B: b['registryWorkspaceId'] != req.wsId  -> ${clause2}   (${b.registry_id} vs ${reqWs})`)
out.push(`  => guard fires = ${clause1 || clause1b || clause2}`)
out.push('')

out.push('=== counterfactual: which clause(s) must change for the guard to pass? ===')
const scenarios = [
  ['baseline (as stored)', { canonicalPath: b.canonical_path, registryWorkspaceId: b.registry_id }],
  ['fix registryId only', { canonicalPath: b.canonical_path, registryWorkspaceId: AGENT_TEAM }],
  ['fix canonicalPath only', { canonicalPath: root, registryWorkspaceId: b.registry_id }],
  ['fix both', { canonicalPath: root, registryWorkspaceId: AGENT_TEAM }],
]
for (const [name, v] of scenarios) {
  const fires = v.canonicalPath !== root || v.registryWorkspaceId !== reqWs
  out.push(`  ${name.padEnd(26)} canonicalPath=${JSON.stringify(v.canonicalPath).padEnd(34)} registryWsId=${v.registryWorkspaceId}  guardFires=${fires}`)
}
out.push('')

out.push('=== does the p0 identities table use the same workspace_key? ===')
const wsKeys = db.prepare('SELECT DISTINCT workspace_key FROM identities').all()
out.push(`  identities workspace_key(s) = ${wsKeys.map((x) => x.workspace_key).join(', ')}`)
out.push(`  bindings.workspace_key        = ${b.workspace_key}`)
out.push(`  match = ${wsKeys.every((x) => x.workspace_key === b.workspace_key)}`)
const missions = db.prepare("SELECT COUNT(*) n FROM identities WHERE kind='mission' AND active=1").get()
out.push(`  active registered missions in p0 = ${missions.n}`)
out.push('')
out.push('=== conclusion ===')
out.push('  The p0 DATA has 8 registered missions (identities table).')
out.push('  The p0 GUARD rejects them because the BINDING points at a different')
out.push('  host workspace (registryWorkspaceId = harness, not agent-team) AND')
out.push('  canonicalPath is NULL. Both are properties of the BINDING ROW,')
out.push('  not of the identities. => Re-registering the binding (p0-bind)')
out.push('  with registryWorkspaceId = agent-team + canonicalPath = repo root')
out.push('  would unblock. That is a p0 WRITE and needs explicit authorization.')

writeFileSync(join(process.env.TEMP, 'p4-l2-rootcause.txt'), out.join('\n') + '\n')
process.stdout.write(out.join('\n') + '\n')
