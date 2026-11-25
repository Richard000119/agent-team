// L-1 acceptance — part 3: exercise EVERY documented view of the two new
// routes, with valid parameters, plus the mission/plan-reference views.
//
// Also records the `evidenceLevel` observation: the field is a hardcoded
// constant 'module-level' in the response scope, which was accurate BEFORE the
// restart but is now stale (the routes are live in the real host).
//
// READ-ONLY. No writes, no model calls.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const LOG = join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log')
const log = readFileSync(LOG, 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))
const WS_ID = '24730db3-5382-4239-b570-8ab946ad1bd5'

async function post(action, body) {
  const r = await fetch(`${HOST}/api/agent-team`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar },
    body: JSON.stringify({ action, workspaceId: WS_ID, ...body }),
  })
  const text = await r.text()
  let parsed = null
  try { parsed = JSON.parse(text) } catch { /* raw */ }
  return { status: r.status, parsed, raw: text }
}

// control first — never interpret a result without proving the probe works
const ctl = await post('context', {})
if (ctl.status !== 200) { console.log('FATAL control failed', ctl.status, ctl.raw.slice(0, 200)); process.exit(1) }
console.log('control OK ✅\n')

// Use a REAL missionId from the mapping — the route deliberately rejects
// unregistered ids (MISSION_NOT_IN_MAPPING: 「拒绝凭空写入未登记身份」),
// so a synthetic id proves nothing about the happy path.
const MISSION = '3c1ceafe-bca1-5dda-8990-48cfccdce176'
const cases = [
  ['relation-read', { view: 'mission', missionId: MISSION }],
  ['relation-read', { view: 'plan-reference', missionId: MISSION, planVersionId: 'pv-001' }],
  ['relation-read', { all: true }],
  ['loop-read', { view: 'four-state', missionId: MISSION, taskId: 't-001' }],
  ['loop-read', { view: 'command-projection', requestId: 'req-001' }],
  ['loop-read', { view: 'command-links', attemptId: 'att-001' }],
  ['loop-read', { view: 'inspect' }],
  ['loop-read', {}],
]

let pass = 0
let fail = 0
for (const [action, body] of cases) {
  const r = await post(action, body)
  const label = `${action} ${JSON.stringify(body)}`
  const ok = r.status === 200
  ok ? pass++ : fail++
  console.log(`${ok ? 'OK  ' : 'FAIL'} HTTP ${r.status}  ${label}`)
  console.log(`     ${r.raw.slice(0, 330).replace(/\s+/g, ' ')}`)
  console.log('')
}

console.log(`views=${cases.length}  http200=${pass}  non200=${fail}`)
console.log(`VERDICT=${fail === 0 ? 'ALL_VIEWS_RESPOND' : 'SOME_VIEWS_FAILED'}`)
