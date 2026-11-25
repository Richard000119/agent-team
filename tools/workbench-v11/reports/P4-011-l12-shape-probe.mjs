// Inspect the RAW response shape of relation-read / loop-read.
//
// The previous probe printed payload = {} and then failed every field check.
// Before concluding the L-12 fix is absent, the response shape must be
// established — a wrong nesting assumption makes a correct response look
// empty, and a failing checker must always be interrogated as a checker
// defect first.
//
// READ-ONLY.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))

async function post(body) {
  const r = await fetch(`${HOST}/api/agent-team`, {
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

for (const action of ['relation-read', 'loop-read']) {
  const view = action === 'relation-read' ? 'mission' : 'inspect'
  const r = await post({ action, workspaceId: WS, view })
  out.push(`=== ${action} (view=${view})  http=${r.status} ===`)
  out.push(`top-level keys: ${r.p ? Object.keys(r.p).join(', ') : '(unparsed)'}`)
  out.push('--- RAW BODY (first 2000 chars) ---')
  out.push(r.raw.slice(0, 2000))
  out.push('')
}

// Also: the GET variant, and the whole response for a known-good read, to
// learn the house shape of this endpoint.
const g = await post({ action: 'overview', workspaceId: WS })
out.push(`=== overview top-level keys: ${g.p ? Object.keys(g.p).join(', ') : '(unparsed)'}`)
if (g.p) {
  const proj = (g.p.projects || []).find((x) => x.id === WS)
  if (proj) {
    out.push('overview project keys: ' + Object.keys(proj).join(', '))
    const s = (proj.sessions || [])[0]
    if (s) out.push('overview session[0] keys: ' + Object.keys(s).join(', '))
  }
}

process.stdout.write(out.join('\n') + '\n')
