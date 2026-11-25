// D-3 post-mortem — WHY did the dispatched child not materialise?
//
// The dispatch was ACCEPTED (HTTP 200, dispatchId issued) yet the child
// session 4119ae10… exists nowhere in the host: not in the workspace
// projection, not among the owner's descendants, not in the harness sessions
// tree, not in any session projection file.
//
// The plugin's own store has a dispatch record whose `status` stays 'unknown'
// and whose `verificationStatus` is 'unavailable'. The plugin never updates
// that record after the host accepts — nothing in model-dispatch-api.js writes
// a terminal status back — so the handle can never report success even if the
// child ran.
//
// This probe therefore checks the host's OWN view of live sessions, to see
// whether a session appeared at all after the dispatch (the workspace summary
// went loaded 2->3 and idle 1->2 around the dispatch window, so the
// possibility that the child exists under a DIFFERENT id must be excluded).
//
// READ-ONLY.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const ROOT = 'session-849f01da-8d5a-4927-902b-65ad02d2a30e'
const CHILD = '4119ae10-deee-4b91-bb39-2bf29adedb59'
const DISPATCH_CREATED = 1795575071429

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))

async function post(path, body) {
  const r = await fetch(`${HOST}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar },
    body: JSON.stringify(body),
  })
  const t = await r.text()
  let p = null
  try { p = JSON.parse(t) } catch { /* raw */ }
  return { status: r.status, p, raw: t }
}

const out = []
const ov = await post('/api/agent-team', { action: 'overview', workspaceId: WS })
const proj = (ov.p && ov.p.projects || []).find((x) => x.id === WS)
out.push('=== every session the host reports for this workspace ===')
out.push(`summary = ${JSON.stringify(proj && proj.summary)}`)
out.push('')
for (const s of (proj && proj.sessions) || []) {
  const blob = JSON.stringify(s)
  out.push(`  ${s.id}`)
  out.push(`      title=${JSON.stringify(s.title)}`)
  out.push(`      state=${JSON.stringify(s.state)} status=${JSON.stringify(s.status)}`)
  out.push(`      parent=${JSON.stringify(s.parentSessionId)}`)
  if (blob.includes(CHILD)) out.push('      *** references the dispatched child id ***')
}

out.push('')
out.push('=== sessions created AT/AFTER the dispatch ===')
const after = (proj && proj.sessions || []).filter((s) => {
  const t = s.lastEventTime || s.createdAt || 0
  return Number(t) >= DISPATCH_CREATED
})
out.push(`count = ${after.length}`)
for (const s of after) out.push(`  ${s.id}  ${JSON.stringify(s.title)}  lastEventTime=${s.lastEventTime}`)

out.push('')
out.push('=== owner descendants (agents action) ===')
const ag = await post('/api/agent-team', { action: 'agents', workspaceId: WS, rootSessionId: ROOT })
if (ag.p && ag.p.agents) {
  out.push(`count = ${ag.p.agents.length}`)
  for (const a of ag.p.agents) {
    out.push(`  ${a.id}  activity=${a.activity}  kind=${a.kind}  depth=${a.depth}  label=${JSON.stringify(a.label)}`)
  }
  out.push('')
  out.push(`child id present? ${JSON.stringify(ag.p).includes(CHILD)}`)
}

process.stdout.write(out.join('\n') + '\n')
