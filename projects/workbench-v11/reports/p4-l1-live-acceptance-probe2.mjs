// L-1 acceptance — part 2: exercise the new routes with VALID parameters and
// verify the read-only / zero-write guarantees against the REAL repository.
//
// Rules honoured:
//  - READ-ONLY only. No writes, no model calls.
//  - Every request carries the known-good control action alongside it.
//  - Zero-write proof: snapshot the real repo's data/ dir (file list + sha256 +
//    mtime) BEFORE and AFTER, and require byte-identity.
//  - Do NOT create files in the user's repo. If the route would create one,
//    that is a FAILURE to report, not something to clean up silently.
import { readFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

const HOST = 'http://127.0.0.1:43129'
const LOG = join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log')
const REPO = 'D:/技术研发部/agent-team'
const DATA_DIR = join(REPO, 'projects', 'workbench-v10', 'data')

const log = readFileSync(LOG, 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))
if (!jar) { console.log('FATAL: no auth cookie'); process.exit(2) }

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

function snapshot(dir) {
  if (!existsSync(dir)) return []
  return readdirSync(dir).sort().map((n) => {
    const p = join(dir, n)
    const st = statSync(p)
    return { name: n, bytes: st.size, mtime: st.mtime.toISOString(), sha256: createHash('sha256').update(readFileSync(p)).digest('hex') }
  })
}

const before = snapshot(DATA_DIR)
console.log('L-1 acceptance — part 2 (real repo, read-only)')
console.log('')
console.log('[0] data/ BEFORE')
for (const f of before) console.log(`    ${f.name}  ${f.bytes}B  mtime=${f.mtime}  sha=${f.sha256.slice(0, 16)}`)

// --- control action ------------------------------------------------------
console.log('')
console.log('[1] control')
const ctl = await post('context', {})
console.log(`    context -> HTTP ${ctl.status} ${ctl.status === 200 ? 'OK ✅' : 'PROBE BROKEN ❌'}`)
if (ctl.status !== 200) { console.log('    ', ctl.raw.slice(0, 300)); process.exit(1) }

// --- relation-read with a valid filter ------------------------------------
console.log('')
console.log('[2] relation-read with explicit missionId')
const rel = await post('relation-read', { missionId: 'm-001' })
console.log(`    relation-read -> HTTP ${rel.status}`)
console.log(`    body: ${rel.raw.slice(0, 700).replace(/\s+/g, ' ')}`)

console.log('')
console.log('[3] relation-read with all:true (explicit full read)')
const relAll = await post('relation-read', { all: true })
console.log(`    relation-read(all) -> HTTP ${relAll.status}`)
console.log(`    body: ${relAll.raw.slice(0, 700).replace(/\s+/g, ' ')}`)

// --- loop-read ------------------------------------------------------------
console.log('')
console.log('[4] loop-read (summary / detail)')
for (const view of ['summary', 'detail']) {
  const r = await post('loop-read', { view })
  console.log(`    loop-read(view=${view}) -> HTTP ${r.status}`)
  console.log(`    body: ${r.raw.slice(0, 500).replace(/\s+/g, ' ')}`)
}

// --- negative controls ----------------------------------------------------
console.log('')
console.log('[5] negative controls')
const bogus = await post('p4-not-a-real-action', {})
console.log(`    bogus action        -> HTTP ${bogus.status}  ${bogus.raw.slice(0, 120)}`)
const relNoArg = await post('relation-read', {})
console.log(`    relation-read(none) -> HTTP ${relNoArg.status}  ${relNoArg.raw.slice(0, 160)}`)

// --- zero-write proof -----------------------------------------------------
console.log('')
console.log('[6] ZERO-WRITE proof on the real repo')
const after = snapshot(DATA_DIR)
console.log('    data/ AFTER')
for (const f of after) console.log(`      ${f.name}  ${f.bytes}B  mtime=${f.mtime}  sha=${f.sha256.slice(0, 16)}`)
const same = JSON.stringify(before) === JSON.stringify(after)
console.log(`    byte-identical before/after = ${same}`)
const wal = after.filter((f) => /-wal$|-shm$/.test(f.name)).map((f) => f.name)
console.log(`    wal/shm files present = ${wal.length ? wal.join(',') : '(none) ✅'}`)
console.log(`    VERDICT=${same && wal.length === 0 ? 'ZERO_WRITE_OK' : 'ZERO_WRITE_VIOLATION'}`)
console.log('')
console.log('PROBE_DONE')
