// L-2 check: what does p0's `bindings` row actually contain, and does the
// registered mission identity resolve to a REAL registered workspace?
//
// The L-2 blocker was: `workspaceBinding.p0RegistryWorkspaceId` = b97b1daf…,
// which is the HOST's "harness" workspace, while the p0 identities' own
// workspace_key = 9fb74ca6… — and 9fb74ca6 is NOT in the host registry.
// p0-store.py:415 guards on registry_id ⇒ 12 missions all `unregistered`.
//
// READ-ONLY (mode=ro&immutable=1 + query_only).
import { DatabaseSync } from 'node:sqlite'
import { resolve } from 'node:path'
import { writeFileSync } from 'node:fs'
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const REPO = 'D:/技术研发部/agent-team'
const P0 = resolve(REPO, '.agent-team-workbench-p0/p0.sqlite3')
const db = new DatabaseSync(`file:${P0.replace(/\\/g, '/')}?mode=ro&immutable=1`)
db.exec('PRAGMA query_only=ON;')

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch('http://127.0.0.1:43129/?token=' + token, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))
const gj = await (await fetch('http://127.0.0.1:43129/api/agent-team', { headers: { cookie: jar } })).json()
const hostWorkspaces = (gj.workspaces ?? []).map((w) => ({ id: w.id, name: w.name ?? w.title }))

const out = { hostWorkspaces, bindings: [], identityWorkspaceKeys: {}, registeredMissions: 0 }

try { out.bindings = db.prepare('SELECT * FROM bindings').all() } catch (e) { out.bindings = [{ err: e.message }] }

const ids = db.prepare('SELECT workspace_key, kind, locator, generation, entity_id, active FROM identities').all()
const wsKeys = [...new Set(ids.map((r) => r.workspace_key))]
out.identityWorkspaceKeys = Object.fromEntries(wsKeys.map((k) => [k, {
  inHostRegistry: hostWorkspaces.some((w) => w.id === k),
  hostName: hostWorkspaces.find((w) => w.id === k)?.name ?? null,
}]))

const missions = ids.filter((r) => r.kind === 'mission' && r.active)
out.registeredMissions = missions.length
out.missionSample = missions.slice(0, 3).map((r) => ({
  workspace_key: r.workspace_key,
  locator: r.locator,
  entity_id: r.entity_id,
  generation: r.generation,
  workspaceKeyInHostRegistry: hostWorkspaces.some((w) => w.id === r.workspace_key),
}))

writeFileSync(join(process.env.TEMP, 'p4-l2-report.json'), JSON.stringify(out, null, 1))
process.stdout.write(JSON.stringify(out, null, 1) + '\n')
