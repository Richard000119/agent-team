// D-3 — THE SINGLE AUTHORISED REAL MODEL CALL.
//
// Authorised by the user (2026-11-25). Contract: P4-000 §5 / P4-005 §3.2.
//
//   model          localhost/MiniMax-M3        (the authorised route)
//   mission        team-smoke                 (1 only, already 'registered')
//   task           PROD-001                   (its 1 registered task identity)
//   quota          1 call, NO RETRY           (failure is reported as failure)
//   banned route   qwen-token-plan-cn/deepseek-v4.1-flash  (not used)
//
// The steps are deliberately separate so that the ONE model call is made at
// exactly one place and cannot be repeated by accident:
//
//   1. task-source  (read-only, no model call)
//   2. prepare      (read-only, no model call)  -> previewId + previewHash
//   3. confirm      *** THE ONE MODEL CALL ***
//   4. status       (read-only, polls the dispatch handle)
//
// The confirm request is sent ONCE, unguarded by any retry loop. If it
// fails, the failure is recorded verbatim and the script stops.
//
// The preview is prepared fresh in THIS run rather than reused from disk,
// because `prepare` has a 5-minute TTL and the confirm step re-validates the
// prompt hash, the catalog hash and the selection.

import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const ROOT = 'session-849f01da-8d5a-4927-902b-65ad02d2a30e'
const WSKEY = '9fb74ca6-2831-495b-aa4f-3453710a44cd'
const MID = 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57'
const GEN = '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'
const TASK_ENTITY = '1b280030-64f1-4eeb-b018-66b7db021662'
const RAW_TASK = 'PROD-001'
// `prepare` and `confirm` are DIFFERENT requests and must carry DIFFERENT
// request ids. The dispatch store records the request id of `prepare` in its
// `requests` table (model-dispatch-store.js:44) and `recover()` compares the
// stored fingerprint with the incoming one (line 37-38); reusing the id makes
// the fingerprints differ and raises REQUEST_ID_CONFLICT — BEFORE
// adapter.dispatch() is reached, so no model call is made.
const PREPARE_REQUEST_ID = 'd3-9c1f5a20-7e4d-4b83-a6c9-2f05b7e14d68'
const CONFIRM_REQUEST_ID = 'd3-b4708e31-6a29-4c57-8d10-9e3c62a70b15'

const TASK_REF = {
  workspaceId: WS,
  workspaceKey: WSKEY,
  missionId: MID,
  missionGeneration: GEN,
  taskEntityId: TASK_ENTITY,
  taskGeneration: GEN,
  taskId: RAW_TASK,
}
const CHOICE = { mode: 'explicit', selection: { provider: 'localhost', model: 'MiniMax-M3' } }

const log = readFileSync(join(process.env.APPDATA, 'dsh-desktop', 'logs', 'harness.log'), 'utf8')
const m = [...log.matchAll(/dsh web:\s*(http:\/\/\S+)/g)]
const token = new URL(m[m.length - 1][1]).searchParams.get('token')
const res = await fetch(`${HOST}/?token=${token}`, { redirect: 'manual' })
const jar = (res.headers.getSetCookie?.() ?? []).map((c) => c.split(';')[0]).find((c) => c.startsWith('dsh-auth-'))

async function post(body) {
  const r = await fetch(`${HOST}/api/agent-team/model-dispatch`, {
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
const rec = { model: 'localhost/MiniMax-M3', mission: 'team-smoke', task: RAW_TASK, quotaCalls: 0 }

// --- 1. task-source (read-only) -------------------------------------------
const ts = await post({ action: 'task-source', workspaceId: WS, rootSessionId: ROOT, taskRef: TASK_REF })
out.push(`[1] task-source  status=${ts.status} ok=${ts.p && ts.p.ok}`)
if (!ts.p || !ts.p.ok) {
  out.push(`    ABORTED before any model call: ${ts.raw.slice(0, 400)}`)
  process.stdout.write(out.join('\n') + '\n')
  process.exit(1)
}
const TVT = ts.p.data.taskVersionToken
out.push(`    taskVersionToken=${TVT}`)
out.push(`    sourceEvidence=${JSON.stringify(ts.p.data.sourceEvidence)}`)

// --- 2. prepare (read-only) -------------------------------------------------
const prep = await post({
  action: 'prepare', workspaceId: WS, rootSessionId: ROOT, taskRef: TASK_REF,
  expectedTaskVersionToken: TVT, choice: CHOICE, requestId: PREPARE_REQUEST_ID,
})
out.push(`[2] prepare     status=${prep.status} ok=${prep.p && prep.p.ok}`)
if (!prep.p || !prep.p.ok) {
  out.push(`    ABORTED before any model call: ${prep.raw.slice(0, 400)}`)
  process.stdout.write(out.join('\n') + '\n')
  process.exit(1)
}
const PV = prep.p.data
out.push(`    previewId=${PV.previewId}`)
out.push(`    previewHash=${PV.previewHash}`)
out.push(`    selection=${JSON.stringify(PV.selectionResolved)}`)
out.push(`    promptHash=${PV.promptHash}`)
rec.previewId = PV.previewId
rec.previewHash = PV.previewHash
rec.promptHash = PV.promptHash
rec.taskVersionToken = TVT

// --- 3. CONFIRM — THE ONE MODEL CALL --------------------------------------
out.push('')
out.push('[3] confirm     *** THE ONE AUTHORISED MODEL CALL (localhost/MiniMax-M3) ***')
const conf = await post({
  action: 'confirm', previewId: PV.previewId, previewHash: PV.previewHash,
  requestId: CONFIRM_REQUEST_ID, confirmed: true,
})
rec.quotaCalls = 1
out.push(`    status=${conf.status} ok=${conf.p && conf.p.ok}`)
if (conf.p && conf.p.error) out.push(`    error=${JSON.stringify(conf.p.error)}`)
rec.confirm = { status: conf.status, body: conf.p }
if (!conf.p || !conf.p.ok) {
  out.push('')
  out.push('*** THE SINGLE CALL FAILED. NOT RETRIED. ***')
  out.push(`    raw=${conf.raw.slice(0, 800)}`)
  writeFileSync(join(process.env.TEMP, 'p4-d3-result.json'), JSON.stringify(rec, null, 2), 'utf8')
  process.stdout.write(out.join('\n') + '\n')
  process.exit(1)
}
const D = conf.p.data
out.push(`    dispatchId=${D.dispatchId}`)
out.push(`    status=${D.status}`)
out.push(`    childId=${D.childId}`)
out.push(`    full=${JSON.stringify(D)}`)
rec.dispatchId = D.dispatchId
rec.dispatch = D

// --- 4. status (read-only poll) --------------------------------------------
out.push('')
out.push('[4] status      (read-only poll of the dispatch handle)')
for (let i = 0; i < 8; i++) {
  const st = await post({ action: 'status', dispatchId: D.dispatchId })
  const s = st.p && st.p.ok ? st.p.data : { error: st.p && st.p.error }
  out.push(`    poll ${i + 1}: status=${st.status} ${JSON.stringify(s).slice(0, 400)}`)
  rec.status = s
  const state = s && s.status
  if (state && !['accepted', 'pending', 'running', 'dispatched'].includes(String(state).toLowerCase())) break
  await new Promise((r) => setTimeout(r, 5000))
}

writeFileSync(join(process.env.TEMP, 'p4-d3-result.json'), JSON.stringify(rec, null, 2), 'utf8')
out.push('')
out.push(`quota calls spent = ${rec.quotaCalls}`)
out.push(`result written to TEMP p4-d3-result.json`)
process.stdout.write(out.join('\n') + '\n')
