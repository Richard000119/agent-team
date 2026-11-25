// D-3 readiness probe — model-dispatch `catalog` ONLY (READ-ONLY).
//
// The `catalog` action (model-dispatch-api.js:15-18) resolves the available
// model routes and returns them. It does NOT dispatch anything: the real
// model call happens only in `confirm` (model-dispatch-api.js:52,
// `adapter.dispatch(...)`). So this probe spends ZERO model quota.
//
// Its purpose: confirm that `localhost/MiniMax-M3` — the model the P4-005 §5
// contract authorises — is actually present in the host's catalog, and show
// what a D-3 dispatch would need to supply.
//
// The token is read from the harness log into memory only.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'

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
  return { status: r.status, p, raw: t.slice(0, 500) }
}

const out = []

// 1. The dispatch API surface: which actions exist and what they require.
// model-dispatch lives on its OWN route (index.js:417):
//   POST /api/agent-team/model-dispatch
out.push('=== model-dispatch catalog (READ-ONLY, no dispatch, 0 quota) ===')
const chosen = await post('/api/agent-team/model-dispatch', {
  action: 'catalog',
  workspaceId: WS,
  rootSessionId: 'd3-readiness-probe',
})
out.push(`status = ${chosen.status}   ok = ${chosen.p && chosen.p.ok}`)
if (chosen.p && chosen.p.error) out.push(`error  = ${JSON.stringify(chosen.p.error)}`)
if (chosen.p && chosen.p.data) {
  const d = chosen.p.data
  out.push(`data keys = ${Object.keys(d).join(', ')}`)
  const cat = d.catalog || d.models || d.routes || d.entries || d
  const arr = Array.isArray(cat) ? cat : []
  out.push(`catalog entries = ${arr.length}`)
  for (const e of arr.slice(0, 30)) out.push(`  ${JSON.stringify(e)}`)
  const blob = JSON.stringify(cat)
  out.push('')
  out.push(`contains 'MiniMax-M3' : ${blob.includes('MiniMax-M3')}`)
  out.push(`contains 'localhost'  : ${blob.includes('localhost')}`)
  const idx = blob.indexOf('MiniMax-M3')
  if (idx >= 0) out.push(`context: ...${blob.slice(Math.max(0, idx - 120), idx + 120)}...`)
}
out.push('')
out.push(`raw head = ${chosen.raw}`)

process.stdout.write(out.join('\n') + '\n')
