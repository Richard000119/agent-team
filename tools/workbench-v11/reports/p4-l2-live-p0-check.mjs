// L-2 empirical check against the LIVE host.
//
// p0-store.py:415 (enrich_read):
//   if b['canonicalPath'] != str(root) or b['registryWorkspaceId'] != req['workspaceId']:
//       s['identityStatus'] = 'identity_conflict' -> IDENTITY_RECONCILIATION_REQUIRED
//
// The binding's registryWorkspaceId = b97b1daf… = host workspace "harness".
// The real host workspace for this repo is 24730db3… = "agent-team".
// => calling p0-read with workspaceId=24730db3 should yield identity_conflict.
//
// CONTROL: call p0-read with workspaceId = b97b1daf… ("harness") — the value the
// binding actually names. If the guard is the cause, THIS call should NOT be
// identity_conflict. That distinguishes "p0 guard blocks the right workspace"
// from "p0 is broken".
//
// p0-read needs the p0 contract shape: contractVersion must be 1 (p0-api.js:57).
// Without it EVERY p0 call fails with INVALID_FIELD on /contractVersion, which
// tells us nothing about the identity guard.
//
// READ-ONLY: p0-read is a read action.
import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))

async function post(action, body) {
  const r = await fetch(`${HOST}/api/agent-team`, {
    method: 'POST',
    headers: { 'content-type': 'application/json', cookie: jar },
    body: JSON.stringify({ action, ...body }),
  })
  const text = await r.text()
  let parsed = null
  try { parsed = JSON.parse(text) } catch { /* raw */ }
  return { status: r.status, parsed, raw: text }
}

const AGENT_TEAM = '24730db3-5382-4239-b570-8ab946ad1bd5'
const HARNESS = 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'
const CV = { contractVersion: 1 }
// The p0 binding's own workspace_key (p0.sqlite3 bindings.workspace_key).
const P0_WS_KEY = '9fb74ca6-2831-495b-aa4f-3453710a44cd'
// A REAL registered p0 mission identity (team-smoke): entity_id + generation
// straight from p0.sqlite3 identities. This is D-2's "1 of the 8 registered".
const MISSION_IDENTITY = {
  missionId: 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57',
  generation: '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348',
}

function dig(obj, ...keys) {
  let cur = obj
  for (const k of keys) {
    if (cur == null) return undefined
    cur = cur[k]
  }
  return cur
}

function tallyMissions(parsed) {
  const list = dig(parsed, 'state', 'missions') ?? dig(parsed, 'missions') ?? []
  const tally = {}
  for (const mm of list) {
    const s = mm.identityStatus ?? '(none)'
    tally[s] = (tally[s] ?? 0) + 1
  }
  return { tally, count: list.length }
}

const ctl = await post('context', { workspaceId: AGENT_TEAM })
if (ctl.status !== 200) { process.stdout.write('FATAL control failed\n'); process.exit(1) }
process.stdout.write('control OK ✅\n\n')

for (const [label, ws] of [['agent-team (24730db3…)', AGENT_TEAM], ['harness (b97b1daf…)', HARNESS]]) {
  process.stdout.write(`p0-read with workspaceId = ${label}\n`)
  const r = await post('p0-read', { ...CV, workspaceId: ws, workspaceKey: P0_WS_KEY, missionIdentity: MISSION_IDENTITY })
  process.stdout.write(`  HTTP ${r.status}  bytes=${r.raw.length}\n`)
  const idStatus = dig(r.parsed, 'state', 'identityStatus') ?? dig(r.parsed, 'identityStatus')
  const errors = dig(r.parsed, 'state', 'errors') ?? dig(r.parsed, 'errors')
  const errCode = r.parsed?.error?.code
  process.stdout.write(`  error.code        = ${errCode ?? '(none)'}\n`)
  process.stdout.write(`  identityStatus    = ${idStatus ?? '(n/a)'}\n`)
  if (errors) process.stdout.write(`  errors            = ${JSON.stringify(errors)}\n`)
  const { tally, count } = tallyMissions(r.parsed)
  process.stdout.write(`  missions seen     = ${count}\n`)
  process.stdout.write(`  identityStatus tally = ${JSON.stringify(tally)}\n`)
  process.stdout.write(`  raw head: ${r.raw.slice(0, 300)}\n\n`)
}
