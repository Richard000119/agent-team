// D-3 verification — find the dispatched child session ANYWHERE in the host.
//
// The workspace `overview` action projects the sessions of one workspace. A
// spawned child may not be projected there yet (or may live in a different
// projection). This probe asks the host for its session list in every way it
// offers, and checks the dispatch handle's own recorded state.
//
// READ-ONLY.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const CHILD = '4119ae10-deee-4b91-bb39-2bf29adedb59'
const DISPATCH = 'c3e9bdd6-8dbd-4a8c-b497-3c8cf8c9a0a1'
const ROOT = 'session-849f01da-8d5a-4927-902b-65ad02d2a30e'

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
const CHILD_UPPER = CHILD.toUpperCase()

// 1. The agents action, rooted at the owner session: it lists descendants.
out.push('=== agents (descendants of the owner root session) ===')
const ag = await post('/api/agent-team', { action: 'agents', workspaceId: WS, rootSessionId: ROOT })
out.push(`status=${ag.status} ok=${ag.p && ag.p.ok}`)
if (ag.p && ag.p.agents) {
  out.push(`agents count = ${ag.p.agents.length}`)
  for (const a of ag.p.agents) {
    const blob = JSON.stringify(a)
    const mark = blob.includes(CHILD) || blob.toUpperCase().includes(CHILD_UPPER) ? '  <== THE DISPATCHED CHILD' : ''
    out.push(`  ${blob.slice(0, 260)}${mark}`)
  }
  const all = JSON.stringify(ag.p)
  out.push('')
  out.push(`the child id appears in the agents payload: ${all.includes(CHILD)}`)
} else {
  out.push(`raw = ${ag.raw.slice(0, 500)}`)
}

// 2. The dispatch handle's recorded state.
out.push('')
out.push('=== dispatch handle ===')
const st = await post('/api/agent-team/model-dispatch', { action: 'status', dispatchId: DISPATCH })
out.push(JSON.stringify(st.p && st.p.data ? st.p.data : st.p, null, 1).slice(0, 1400))

process.stdout.write(out.join('\n') + '\n')
