// Verify the D-13 fix through the LIVE HOST (authenticated HTTP route).
//
// The fix touches two Python files inside the installed plugin. Python is
// interpreted, so those changes take effect on the NEXT invocation without a
// host restart — unlike the L-12 fix, which was in static ESM and did need
// a restart.
//
// This probe calls the live host's p0-read route and asserts that the
// SOURCE_INVALID error is gone, while the registry numbers are unchanged.
//
// READ-ONLY. The host token is read from the harness log and never printed
// or stored.

import { readFileSync, writeFileSync, existsSync, readdirSync, statSync } from 'node:fs'
import { join } from 'node:path'
import { execFileSync } from 'node:child_process'

const ROOT = process.cwd()
const APPDATA = process.env.APPDATA
const LOG = join(APPDATA, 'dsh-desktop', 'logs', 'harness.log')

const out = []

// --- recover the host token (never printed) --------------------------------
const log = readFileSync(LOG, 'utf8')
const matches = [...log.matchAll(/http:\/\/127\.0\.0\.1:(\d+)\/\?token=([A-Za-z0-9_-]{20,})/g)]
if (!matches.length) {
  out.push('could not recover the host token from the harness log')
  process.stdout.write(out.join('\n') + '\n')
  process.exit(2)
}
const [, port, token] = matches[matches.length - 1]
out.push(`host port = ${port}`)
out.push('token recovered (not shown)')

// --- authenticate -----------------------------------------------------------
const cookieJar = []
const res0 = await fetch(`http://127.0.0.1:${port}/?token=${token}`, { redirect: 'manual' })
const setCookies = res0.headers.getSetCookie ? res0.headers.getSetCookie() : []
for (const c of setCookies) cookieJar.push(c.split(';')[0])
out.push(`auth: status=${res0.status} cookies=${cookieJar.length}`)

const cookie = cookieJar.join('; ')
const call = async (path, body) => {
  const r = await fetch(`http://127.0.0.1:${port}${path}`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie },
    body: JSON.stringify(body),
  })
  let j = null
  try { j = await r.json() } catch { /* non-JSON */ }
  return { status: r.status, json: j }
}

// --- the live p0 read -------------------------------------------------------
const REQ = {
  action: 'p0-read',
  contractVersion: 1,
  workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5',
  workspaceKey: '9fb74ca6-2831-495b-aa4f-3453710a44cd',
  // The real, registered mission identity (the team-smoke mission) — the
  // route rejects a null generation with HTTP 400.
  missionIdentity: {
    missionId: 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57',
    generation: '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348',
  },
}

const before = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
const strayDir = join(ROOT, 'projects', 'workbench-v11')
const snapshotDir = () => {
  if (!existsSync(strayDir)) return '(absent)'
  const walk = (dir, prefix = '') => {
    const items = []
    for (const e of readdirSync(dir, { withFileTypes: true })) {
      const p = join(dir, e.name)
      const rel = prefix + e.name
      if (e.isDirectory()) items.push(rel + '/', ...walk(p, rel + '/'))
      else items.push(rel + ` (${statSync(p).size}B)`)
    }
    return items
  }
  return walk(strayDir).sort().join(', ')
}
const dirBefore = snapshotDir()

const r = await call('/api/agent-team', REQ)
out.push('')
out.push(`--- live p0-read: HTTP ${r.status} ---`)

const d = (r.json && (r.json.data || r.json)) || {}
const errors = d.errors || []
const missions = d.missions || []
const registered = missions.filter((m) => m.identityStatus === 'registered').length
const taskIdentities = missions.reduce((n, m) => n + (m.taskIdentities || []).length, 0)

out.push(`  errors          = ${errors.length}`)
for (const e of errors) out.push(`    ${JSON.stringify(e)}`)
out.push(`  partial         = ${d.partial}`)
out.push(`  missions        = ${missions.length}`)
out.push(`  registered      = ${registered}`)
out.push(`  unregistered    = ${JSON.stringify(missions.filter((m) => m.identityStatus !== 'registered').map((m) => m.slug))}`)
out.push(`  task_identities = ${taskIdentities}`)
out.push(`  workbench-v11 among missions = ${missions.some((m) => m.slug === 'workbench-v11')}`)

const checks = [
  ['errors == []', errors.length === 0],
  ['partial == false', d.partial === false],
  ['12 missions', missions.length === 12],
  ['12 registered', registered === 12],
  ['0 unregistered', missions.every((m) => m.identityStatus === 'registered')],
  ['48 task identities', taskIdentities === 48],
  ['workbench-v11 NOT a mission', !missions.some((m) => m.slug === 'workbench-v11')],
]
out.push('')
let ok = true
for (const [name, pass] of checks) {
  out.push(`  [${pass ? 'PASS' : 'FAIL'}] ${name}`)
  if (!pass) ok = false
}

const after = execFileSync('git', ['-C', ROOT, 'rev-parse', 'HEAD'], { encoding: 'utf8' }).trim()
out.push('')
out.push(`  repository HEAD unchanged = ${before === after}`)
out.push(`  projects/workbench-v11 before = ${dirBefore}`)
out.push(`  projects/workbench-v11 after  = ${snapshotDir()}`)
out.push(`  directory unchanged = ${dirBefore === snapshotDir()}`)

out.push('')
out.push(`  OVERALL: ${ok ? 'PASS — the fix is live through the host, no restart needed' : 'FAIL'}`)

process.stdout.write(out.join('\n') + '\n')
process.exit(ok ? 0 : 1)
