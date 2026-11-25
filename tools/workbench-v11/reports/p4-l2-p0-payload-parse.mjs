// Parse the live p0-read payload and report the identity status per mission.
//
// This decides whether L-2 (p0 identity guard) is actually a blocker for D-2.
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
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
    workspaceId: '24730db3-5382-4239-b570-8ab946ad1bd5',
    workspaceKey: '9fb74ca6-2831-495b-aa4f-3453710a44cd',
    missionIdentity: {
      missionId: 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57',
      generation: '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348',
    },
  }),
})
const body = await r.json()
const data = body.data ?? {}

writeFileSync(join(process.env.TEMP, 'p4-p0-payload.json'), JSON.stringify(body, null, 1))

const out = []
out.push(`HTTP ${r.status}   payload bytes = ${JSON.stringify(body).length}`)
out.push(`top-level keys: ${Object.keys(body).join(', ')}`)
out.push(`data keys: ${Object.keys(data).join(', ')}`)

const missions = data.missions ?? data.state?.missions ?? []
out.push(`missions = ${missions.length}`)
const tally = {}
for (const mm of missions) {
  const s = mm.identityStatus ?? '(none)'
  tally[s] = (tally[s] ?? 0) + 1
}
out.push(`mission identityStatus tally: ${JSON.stringify(tally)}`)

for (const mm of missions) {
  out.push(`  ${String(mm.slug).padEnd(26)} identityStatus=${String(mm.identityStatus).padEnd(18)} missionId=${mm.missionIdentity?.missionId ?? '(none)'} tasks=${(mm.taskIdentities ?? []).length}`)
}

const ti = missions.flatMap((mm) => mm.taskIdentities ?? [])
const tTally = {}
for (const t of ti) tTally[t.identityStatus] = (tTally[t.identityStatus] ?? 0) + 1
out.push(`task identityStatus tally: ${JSON.stringify(tTally)}  (total ${ti.length})`)

out.push(`binding: ${JSON.stringify(data.binding).slice(0, 400)}`)
if (data.errors) out.push(`errors: ${JSON.stringify(data.errors)}`)
if (data.identityStatus) out.push(`identityStatus(top) = ${data.identityStatus}`)
if (data.partial !== undefined) out.push(`partial = ${data.partial}`)
if (data.overview) out.push(`overview.nextStep = ${data.overview.nextStep}`)

writeFileSync(join(process.env.TEMP, 'p4-p0-summary.txt'), out.join('\n') + '\n')
process.stdout.write(out.join('\n') + '\n')
