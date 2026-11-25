// D-3 step 1 — READ-ONLY preparation (0 quota).
//
// The dispatch sequence is: catalog -> task-source -> prepare -> confirm.
// Only `confirm` calls the model (model-dispatch-api.js:52). This script runs
// `task-source`, which resolves the task reference and the prompt source for
// a task, and prints the `taskRef` shape and the `taskVersionToken` that
// `prepare` will demand. It spends no quota.
//
// The goal is to learn the exact request shape BEFORE the single authorised
// call, because a malformed `prepare` would burn the call for nothing.

import { readFileSync } from 'node:fs'
import { join } from 'node:path'

const HOST = 'http://127.0.0.1:43129'
const WS = '24730db3-5382-4239-b570-8ab946ad1bd5'
const ROOT = 'session-849f01da-8d5a-4927-902b-65ad02d2a30e'
const MID = 'dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57'
const GEN = '2b5fb11a-7f2d-4ef8-bb0e-018c2b319348'
const TASK_ENTITY = '1b280030-64f1-4eeb-b018-66b7db021662'
const RAW_TASK = 'PROD-001'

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
out.push('=== D-3 step 1: task-source (READ-ONLY, 0 quota) ===')

// The taskRef shape is NOT guessed: it is taken from the product's own
// client (client.js:894):
//   { workspaceId, workspaceKey, missionId, missionGeneration,
//     taskEntityId, taskGeneration, taskId }
// where taskId is the RAW task id (e.g. PROD-001) and taskEntityId is the
// p0 identity's entity id. The field names are load-bearing: the prompt
// resolver looks the task up by taskRef.taskId inside the workspace snapshot.
const variants = [
  {
    label: 'A: exact client.js shape',
    taskRef: {
      workspaceId: WS,
      workspaceKey: '9fb74ca6-2831-495b-aa4f-3453710a44cd',
      missionId: MID,
      missionGeneration: GEN,
      taskEntityId: TASK_ENTITY,
      taskGeneration: GEN,
      taskId: RAW_TASK,
    },
  },
]

for (const v of variants) {
  const r = await post({
    action: 'task-source',
    workspaceId: WS,
    rootSessionId: ROOT,
    taskRef: v.taskRef,
  })
  out.push('')
  out.push(`--- ${v.label} ---`)
  out.push(`status = ${r.status}   ok = ${r.p && r.p.ok}`)
  if (r.p && r.p.error) out.push(`error = ${JSON.stringify(r.p.error)}`)
  if (r.p && r.p.data) {
    out.push(`data = ${JSON.stringify(r.p.data).slice(0, 1200)}`)
    out.push(`taskVersionToken = ${r.p.data.taskVersionToken}`)
  } else {
    out.push(`raw = ${r.raw.slice(0, 400)}`)
  }
}

process.stdout.write(out.join('\n') + '\n')
