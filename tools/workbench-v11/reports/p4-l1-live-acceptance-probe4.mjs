// L-1 acceptance — part 4: guard discrimination + final zero-write proof.
//
// A route is only "verified" if it DISCRIMINATES: the right input succeeds and
// the wrong input fails with the RIGHT error. A route that returns 200 for
// everything proves nothing.
//
// READ-ONLY. No writes, no model calls.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const HOST = 'http://127.0.0.1:43129'
const LOG = join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log')
const REPO = 'D:/技术研发部/agent-team'
const DATA_DIR = join(REPO, 'projects', 'workbench-v10', 'data')
const MAP = join(REPO, 'projects', 'workbench-v10', 'mappings.json')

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

const map = JSON.parse(readFileSync(MAP, 'utf8'))
const REAL = map.missions[0].missionId
const FAKE = '00000000-0000-0000-0000-000000000000'

console.log('L-1 acceptance — part 4 (guard discrimination)\n')

const ctl = await post('context', {})
if (ctl.status !== 200) { console.log('FATAL control failed'); process.exit(1) }
console.log('control OK ✅\n')

function code(r) { return r.parsed?.error?.code ?? r.parsed?.error ?? '(none)' }

const cases = [
  ['registered mission  ', 'relation-read', { view: 'mission', missionId: REAL }, 200],
  ['UNregistered mission', 'relation-read', { view: 'mission', missionId: FAKE }, 409],
  ['no filter           ', 'relation-read', {}, 400],
  ['bogus action        ', 'p4-nope', {}, 400],
  ['loop-read summary   ', 'loop-read', {}, 200],
  ['loop-read inspect   ', 'loop-read', { view: 'inspect' }, 200],
]

let wrong = 0
for (const [label, action, body, want] of cases) {
  const r = await post(action, body)
  const ok = r.status === want
  if (!ok) wrong++
  console.log(`${ok ? 'OK  ' : 'BAD '} ${label} -> HTTP ${r.status} (want ${want})  code=${code(r)}`)
  console.log(`     ${r.raw.slice(0, 200).replace(/\s+/g, ' ')}`)
}
console.log('')

// --- discrimination: unregistered vs registered must differ ---------------
const reg = await post('relation-read', { view: 'mission', missionId: REAL })
const unreg = await post('relation-read', { view: 'mission', missionId: FAKE })
const discriminated = reg.status !== unreg.status && unreg.parsed?.error?.code === 'MISSION_NOT_IN_MAPPING'
console.log(`discrimination registered(${reg.status}) vs unregistered(${unreg.status}) = ${discriminated ? 'OK ✅' : 'BAD ❌'}`)
if (!discriminated) wrong++

// --- final zero-write proof ----------------------------------------------
console.log('')
function snapshot(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).sort().map((n) => {
    const p = join(dir, n); const st = statSync(p)
    return { name: n, bytes: st.size, mtime: st.mtime.toISOString(), sha256: createHash('sha256').update(readFileSync(p)).digest('hex') }
  })
}
const after = snapshot(DATA_DIR)
console.log('final data/ state:')
for (const f of after) console.log(`    ${f.name}  ${f.bytes}B  mtime=${f.mtime}  sha=${f.sha256.slice(0, 16)}`)
const wal = after.filter((f) => /-wal$|-shm$/.test(f.name)).map((f) => f.name)
const expected = { name: 'relations.sqlite3', bytes: 118784, mtime: '2026-11-24T12:45:05.239Z', sha256: 'b71a892619a461e705e7a4759df157d45571b796f4040479135979d810e3419c' }
const exact = after.length === 1 && after[0].sha256 === expected.sha256 && after[0].mtime === expected.mtime
console.log(`  exactly the pre-batch file, untouched = ${exact ? 'OK ✅' : 'BAD ❌'}`)
console.log(`  wal/shm = ${wal.length ? wal.join(',') : '(none) ✅'}`)
if (!exact || wal.length) wrong++

console.log('')
console.log(`VERDICT=${wrong === 0 ? 'L1_ACCEPTED' : 'L1_HAS_FAILURES'}`)
process.exit(wrong === 0 ? 0 : 1)
