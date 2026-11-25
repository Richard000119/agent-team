// D-3 verification — did the dispatched child session actually run?
//
// The `confirm` receipt proves the dispatch was ACCEPTED and that a child
// session was spawned. This probe checks, from the HOST's own state (not from
// the dispatch handle, which only reports 'unknown'), whether that child
// session exists, what state it is in, and what it did.
//
// READ-ONLY: the overview action and the dispatch status action dispatch
// nothing and call no model.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const CHILD = '4119ae10-deee-4b91-bb39-2bf29adedb59'
const DISPATCH = 'c3e9bdd6-8dbd-4a8c-b497-3c8cf8c9a0a1'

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
out.push('=== host overview ===')
out.push(`summary = ${JSON.stringify(proj && proj.summary)}`)

const child = proj && (proj.sessions || []).find((s) => s.id === CHILD)
out.push('')
out.push('=== the dispatched child session ===')
out.push(`child session id  = ${CHILD}`)
out.push(`present in host   = ${!!child}`)
if (child) {
  out.push(`  title    = ${child.title}`)
  out.push(`  state    = ${child.state}`)
  out.push(`  status   = ${child.status}`)
  out.push(`  raw      = ${JSON.stringify(child).slice(0, 900)}`)
}

// The dispatch handle's own view.
const st = await post('/api/agent-team/model-dispatch', { action: 'status', dispatchId: DISPATCH })
out.push('')
out.push('=== dispatch handle ===')
out.push(`status = ${st.status}   ok = ${st.p && st.p.ok}`)
out.push(`data = ${JSON.stringify(st.p && st.p.data).slice(0, 900)}`)

process.stdout.write(out.join('\n') + '\n')
