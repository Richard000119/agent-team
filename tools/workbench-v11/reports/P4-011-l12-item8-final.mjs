// Final characterisation of the workbench-v11 SOURCE_INVALID.
//
// Established by the isolation experiment:
//   A) live repo (13 dirs, post-write p0)   -> 1 error, partial=true
//   B) TEMP copy without workbench-v11      -> 0 errors, partial=false
//   C) TEMP copy with workbench-v11, no p0  -> 1 error
//   D) TEMP copy without workbench-v11,
//      PRE-WRITE p0 backup                  -> 0 errors, partial=false
//
// => the write is irrelevant (D), the p0 store is irrelevant (C). The single
//    cause is the presence of projects/workbench-v11/.
//
// Two things still need settling:
//   1. Did this error exist BEFORE the L-2 write? The pre-write verification
//      run (before the restart) reported item 8 as PASS with errors=[],
//      partial=false — so either the error is NEW, or the pre-write run
//      never saw this directory. This probe checks the host log and the
//      pre-write run's own recorded output.
//   2. Is the host's live p0-read consistent with the standalone script?
//
// READ-ONLY.

import { readFileSync, existsSync, statSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const ROOT = process.cwd()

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

// --- 1. the host's live p0-read -------------------------------------------
out.push('=== live host p0-read ===')
const r = await post('/api/agent-team', {
  action: 'p0-read',
  workspaceId: WS,
  workspaceKey: '9fb74ca6-2831-495b-aa4f-3453710a44cd',
  contractVersion: 1,
})
out.push(`http=${r.status} ok=${r.p && r.p.ok}`)
const d = (r.p && r.p.data) || r.p || {}
const errs = d.errors || []
out.push(`errors = ${errs.length}`)
for (const e of errs) out.push(`  ${JSON.stringify(e)}`)
out.push(`partial = ${d.partial}`)
const missions = d.missions || []
out.push(`missions = ${missions.length}`)
out.push(`registered = ${missions.filter((x) => x.identityStatus === 'registered').length}`)
out.push(`unregistered = ${missions.filter((x) => x.identityStatus !== 'registered').length}`)
out.push(`task identities = ${missions.reduce((n, x) => n + (x.taskIdentities || []).length, 0)}`)

// --- 2. when was projects/workbench-v11 created? ---------------------------
out.push('')
out.push('=== projects/workbench-v11 on disk ===')
const v11 = join(ROOT, 'projects', 'workbench-v11')
if (existsSync(v11)) {
  const s = statSync(v11)
  out.push(`  dir created/mtime = ${s.mtime.toISOString()}`)
  const lock = join(v11, '.agent-team.lock')
  if (existsSync(lock)) out.push(`  .agent-team.lock mtime = ${statSync(lock).mtime.toISOString()}`)
  out.push('  contents:')
  for (const e of ['artifacts', '.agent-team.lock']) {
    const p = join(v11, e)
    if (existsSync(p)) out.push(`    ${e}${statSync(p).isDirectory() ? '/' : ''}  mtime ${statSync(p).mtime.toISOString()}`)
  }
} else {
  out.push('  (absent)')
}

out.push('')
out.push('=== the p0 write timestamp vs that directory ===')
const p0 = join(ROOT, '.agent-team-workbench-p0', 'p0.sqlite3')
out.push(`  p0.sqlite3 mtime = ${statSync(p0).mtime.toISOString()}`)
out.push('  => the directory predates the write if the directory mtime is older')

process.stdout.write(out.join('\n') + '\n')
