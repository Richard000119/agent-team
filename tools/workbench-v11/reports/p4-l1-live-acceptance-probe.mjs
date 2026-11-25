// Captain's L-1 acceptance probe — post-restart host verification.
//
// CRITICAL DISCIPLINE (three lessons from this batch):
//  1. Carry a KNOWN-GOOD CONTROL ACTION in every probe. If everything fails
//     the same way, the likeliest cause is MY transport (no cookie), not the
//     server. The control action distinguishes the two.
//  2. Never report a probe failure as a server defect until the probe itself
//     has been interrogated.
//  3. workspaceId must be the real ID from GET /api/agent-team, not the title.
//     A wrong workspaceId yields 403 「未知工作区」 for EVERY action, which
//     masks whether an action is registered at all.
//
// READ-ONLY: only GET / and POST to read-only actions. No writes, no model calls.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const LOG = join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log')

// --- 1. get the auth token from the LAST "dsh web:" line ------------------
const log = readFileSync(LOG, 'utf8')
const matches = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
if (!matches.length) {
  console.log('FATAL: no "dsh web:" line found in harness.log')
  process.exit(2)
}
const webUrl = matches[matches.length - 1][1]
const token = new URL(webUrl).searchParams.get('token')
if (!token) { console.log('FATAL: no token in', webUrl); process.exit(2) }
// NOTE: never print the token.

console.log('L-1 acceptance probe — post-restart host verification')
console.log('')
console.log('[1] authenticate')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const setCookie = res.headers.getSetCookie?.() ?? []
const authCookie = setCookie.map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))
if (!authCookie) {
  console.log(`  FAIL: no dsh-auth-* cookie (status ${res.status})`)
  console.log(`  cookies seen: ${setCookie.map((c) => c.split('=')[0]).join(',') || '(none)'}`)
  process.exit(1)
}
console.log(`  OK  authenticated (cookie name: ${authCookie.split('=')[0]})`)
console.log(`  redirect status = ${res.status}`)

const jar = authCookie
async function post(action, body) {
  const r = await fetch(`${HOST}/api/agent-team`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar },
    body: JSON.stringify({ action, ...body }),
  })
  const text = await r.text()
  let parsed = null
  try { parsed = JSON.parse(text) } catch { /* keep raw */ }
  return { status: r.status, parsed, raw: text, len: text.length }
}

// --- 2. discover the real workspace id ------------------------------------
console.log('')
console.log('[2] discover workspace id (GET /api/agent-team)')
const g = await fetch(`${HOST}/api/agent-team`, { headers: { cookie: jar } })
const gtxt = await g.text()
let gj = null
try { gj = JSON.parse(gtxt) } catch { /* keep raw */ }
console.log(`  status = ${g.status}  bytes = ${gtxt.length}`)
if (!gj) { console.log('  FAIL: not JSON'); console.log(gtxt.slice(0, 400)); process.exit(1) }
console.log(`  version = ${gj.version}`)
const ws = gj.workspaces ?? []
console.log(`  workspaces[] = ${ws.length}`)
for (const w of ws) console.log(`    - id=${w.id}  name=${JSON.stringify(w.name ?? w.title ?? '')}`)
const agentTeamWs = ws.find((w) => (w.name ?? w.title) === 'agent-team') ?? ws[0]
const WS_ID = agentTeamWs.id
console.log(`  chosen workspaceId = ${WS_ID}`)

// --- 3. CONTROL action: a known-good pre-existing action --------------------
console.log('')
console.log('[3] CONTROL action (known-good, pre-existing route)')
const control = await post('context', { workspaceId: WS_ID })
console.log(`  action=context -> HTTP ${control.status}  bytes=${control.len}`)
if (control.status !== 200) {
  console.log(`  *** CONTROL FAILED => this is a PROBE/transport problem, not a server defect. ***`)
  console.log('  body:', control.raw.slice(0, 400))
  process.exit(1)
}
console.log('  OK  control passes => transport + cookie + workspaceId all good')

// --- 4. the NEW actions that P4 registered --------------------------------
console.log('')
console.log('[4] NEW actions from P4 wiring (the actual L-1 question)')
for (const action of ['relation-read', 'loop-read']) {
  const r = await post(action, { workspaceId: WS_ID })
  const isBad = r.status === 400 && /不支持的操作|unknown action|not supported/i.test(r.raw)
  const verdict = r.status === 200 ? 'REGISTERED ✅'
    : isBad ? 'NOT REGISTERED ⛔ (same as a bogus action name)'
    : `HTTP ${r.status} ?`
  console.log(`  action=${action.padEnd(14)} -> HTTP ${r.status}  ${verdict}`)
  console.log(`     body: ${r.raw.slice(0, 260).replace(/\s+/g, ' ')}`)
}

// --- 5. bogus action as the NEGATIVE CONTROL ------------------------------
console.log('')
console.log('[5] NEGATIVE control: a deliberately bogus action name')
const bogus = await post('p4-definitely-not-a-real-action', { workspaceId: WS_ID })
console.log(`  bogus -> HTTP ${bogus.status}  bytes=${bogus.len}`)
console.log(`     body: ${bogus.raw.slice(0, 260).replace(/\s+/g, ' ')}`)

console.log('')
console.log('PROBE_DONE')
