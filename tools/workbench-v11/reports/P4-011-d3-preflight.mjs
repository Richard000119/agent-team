// D-3 preflight (READ-ONLY, spends NO model quota).
//
// Confirms the single preconditions set in P4-005 §3.2 for spending the ONE
// authorised MiniMax-M3 call:
//   1. the chosen mission is 'registered' (identityStatus === 'registered')
//      and carries a non-empty missionIdentity;
//   2. it is exactly ONE mission (team-smoke).
//
// It also prints the task identities that the single closed loop would run
// through, so the D-3 execution can be prepared WITHOUT calling the model.
//
// The token is read from the harness log into memory only: never printed,
// never written to disk, never committed.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const WSKEY = '9fb74ca6-2831-495b-aa4f-3453710a44cd'
const MID = 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57'
const GEN = '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))

const r = await fetch(`${HOST}/api/agent-team`, {
  method: 'POST',
  headers: { 'content-type': 'application/json', cookie: jar },
  body: JSON.stringify({
    action: 'p0-read',
    contractVersion: 1,
    workspaceId: WS,
    workspaceKey: WSKEY,
    missionIdentity: { missionId: MID, generation: GEN },
  }),
})
const j = await r.json()
const d = j.data || {}
const ms = d.missions || []

const out = []
out.push(`http status          : ${r.status}`)
out.push(`ok                  : ${j.ok}`)
out.push(`partial             : ${d.partial}`)
out.push(`errors              : ${JSON.stringify(d.errors || [])}`)
out.push(`total missions      : ${ms.length}`)
out.push(`registered          : ${ms.filter((x) => x.identityStatus === 'registered').length}`)
out.push(`not registered      : ${ms.filter((x) => x.identityStatus !== 'registered').length}`)
out.push(`task identities     : ${ms.reduce((a, x) => a + ((x.taskIdentities || []).length), 0)}`)
out.push('')

const ts = ms.filter((x) => x.slug === 'team-smoke')
out.push(`team-smoke present  : ${ts.length === 1 ? 'YES (exactly 1)' : 'NO (' + ts.length + ')'}`)
out.push('')
for (const x of ts) {
  out.push('--- team-smoke ---')
  out.push(`  identityStatus    : ${x.identityStatus}`)
  out.push(`  missionIdentity   : ${JSON.stringify(x.missionIdentity)}`)
  out.push(`  projectId         : ${x.projectId || '(none)'}`)
  const ti = x.taskIdentities || []
  out.push(`  taskIdentities    : ${ti.length}`)
  for (const t of ti.slice(0, 6)) {
    out.push(`    - ${JSON.stringify(t)}`)
  }
  if (ti.length > 6) out.push(`    ... and ${ti.length - 6} more`)
}

// The D-3 precondition, stated as a verdict.
const ok = ts.length === 1
  && ts[0].identityStatus === 'registered'
  && !!(ts[0].missionIdentity && ts[0].missionIdentity.missionId && ts[0].missionIdentity.generation)
out.push('')
out.push(`D-3 PRECONDITION    : ${ok ? 'MET (0 model calls spent)' : 'NOT MET'}`)

process.stdout.write(out.join('\n') + '\n')
process.exit(ok ? 0 : 1)
