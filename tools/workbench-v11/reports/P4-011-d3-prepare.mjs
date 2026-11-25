// D-3 step 2 — `prepare` (still 0 quota: no model call).
//
// `prepare` (model-dispatch-api.js:23-31) resolves the selection, re-reads
// the source, and stores a PREVIEW with a previewHash. It does NOT dispatch:
// the single real model call happens only in `confirm` (line 52).
//
// This step is done first, on purpose, so that a malformed request is
// discovered without spending the one authorised call.
//
// The choice is the authorised route: localhost/MiniMax-M3 (P4-005 §5).
// The banned route qwen-token-plan-cn/deepseek-v4.1-flash is NOT used.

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
const REQUEST_ID = 'd3-9c1f5a20-7e4d-4b83-a6c9-2f05b7e14d68'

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

const ts = await post({
  action: 'task-source',
  workspaceId: WS,
  rootSessionId: ROOT,
  taskRef: {
    workspaceId: WS,
    workspaceKey: WSKEY,
    missionId: MID,
    missionGeneration: GEN,
    taskEntityId: TASK_ENTITY,
    taskGeneration: GEN,
    taskId: RAW_TASK,
  },
})
if (!ts.p || !ts.p.ok) {
  out.push(`task-source FAILED: ${ts.raw.slice(0, 400)}`)
  process.stdout.write(out.join('\n') + '\n')
  process.exit(1)
}
const TVT = ts.p.data.taskVersionToken
out.push(`task-source ok  taskVersionToken = ${TVT}`)

const prep = await post({
  action: 'prepare',
  workspaceId: WS,
  rootSessionId: ROOT,
  taskRef: {
    workspaceId: WS,
    workspaceKey: WSKEY,
    missionId: MID,
    missionGeneration: GEN,
    taskEntityId: TASK_ENTITY,
    taskGeneration: GEN,
    taskId: RAW_TASK,
  },
  expectedTaskVersionToken: TVT,
  // The choice shape is the product's own (model-dispatch-adapter.js:22
  // validateChoice): { mode:'explicit', selection:{ provider, model } }.
  // A bare {provider,model} is rejected with CHOICE_REQUIRED.
  choice: { mode: 'explicit', selection: { provider: 'localhost', model: 'MiniMax-M3' } },
  requestId: REQUEST_ID,
})

out.push('')
out.push('=== prepare (NO model call) ===')
out.push(`status = ${prep.status}   ok = ${prep.p && prep.p.ok}`)
if (prep.p && prep.p.error) out.push(`error = ${JSON.stringify(prep.p.error)}`)

if (prep.p && prep.p.ok) {
  const d = prep.p.data
  out.push(`previewId  = ${d.previewId}`)
  out.push(`previewHash= ${d.previewHash}`)
  out.push(`expiresAt  = ${d.expiresAt}`)
  out.push(`selection  = ${JSON.stringify(d.selectionResolved)}`)
  out.push(`promptText length = ${(d.promptText || '').length}`)
  out.push(`promptHash = ${d.promptHash}`)
  out.push('')
  out.push('--- promptText (first 1200 chars) ---')
  out.push((d.promptText || '').slice(0, 1200))
  out.push('')
  out.push('--- promptText (last 800 chars) ---')
  out.push((d.promptText || '').slice(-800))
  // Persist the preview so the confirm step uses EXACTLY these values.
  const state = {
    previewId: d.previewId,
    previewHash: d.previewHash,
    requestId: REQUEST_ID,
    taskVersionToken: TVT,
    taskRef: {
      workspaceId: WS,
      workspaceKey: WSKEY,
      missionId: MID,
      missionGeneration: GEN,
      taskEntityId: TASK_ENTITY,
      taskGeneration: GEN,
      taskId: RAW_TASK,
    },
    choice: { provider: 'localhost', model: 'MiniMax-M3' },
    promptHash: d.promptHash,
    promptTextSha256: d.promptHash,
  }
  const outPath = join(process.env.TEMP, 'p4-d3-preview.json')
  writeFileSync(outPath, JSON.stringify(state, null, 2), 'utf8')
  out.push('')
  out.push(`preview state written to TEMP (${outPath}) for the confirm step`)
}

process.stdout.write(out.join('\n') + '\n')
process.exit(prep.p && prep.p.ok ? 0 : 1)
