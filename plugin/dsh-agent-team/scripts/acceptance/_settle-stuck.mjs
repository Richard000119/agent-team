// 结算 2026-11-27 那次“一键建项目指挥”留下的卡单：
// 1) 用同一 operationId 重放 session-root-ensure —— 重放只做查证（reconcile），不会在宿主创建会话；
// 2) 查证后仍未落定的（unknown）再显式 abandon：本地记录作废为 rejected，宿主会话不动。
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

const base = process.argv[2] ?? process.env.DSH_WEB_URL ?? 'http://127.0.0.1:49422'
const { hostClient } = await import('./../gui-api-probe.mjs')
const client = hostClient(base)

const dbPath = join(process.env.LOCALAPPDATA, 'dsh-agent-team', '.agent-team-session-roots', 'roots.sqlite3')
const db = new DatabaseSync(dbPath, { readOnly: true })
const rows = db.prepare("SELECT actor, operation_id, state, value FROM operations WHERE state IN ('dispatching','unknown')").all()
db.close()

const targets = rows.map(row => {
  const value = JSON.parse(row.value)
  return { actor: row.actor, operationId: row.operation_id, stateBefore: row.state, value }
}).filter(item => item.value.action === 'ensure' && item.value.input?.mode === 'new')

console.log('待结算操作：' + targets.length)

async function post (body) {
  const response = await client.call('/api/agent-team', {
    method: 'POST',
    body: JSON.stringify({ contractVersion: 1, ...body }),
  })
  return { status: response.status, data: response.json?.data ?? null, error: response.json?.error ?? null, text: response.text }
}

const results = []
for (const item of targets) {
  const replay = await post({ action: 'session-root-ensure', ...item.value.input })
  const operation = replay.data?.operation ?? null
  const record = {
    operationId: item.operationId,
    workspaceId: item.value.input.workspaceId,
    requestedSessionId: item.value.requestedSessionId ?? null,
    stateBefore: item.stateBefore,
    replayStatus: replay.status,
    stateAfterReplay: operation?.state ?? null,
    replayError: operation?.error?.code ?? replay.error?.code ?? null,
    replayed: replay.data?.replayed ?? null,
  }
  if (replay.status === 200 && operation?.state === 'unknown') {
    const abandon = await post({ action: 'session-root-abandon', operationId: item.operationId })
    record.abandonStatus = abandon.status
    record.abandoned = abandon.data?.abandoned === true
    record.stateAfterAbandon = abandon.data?.operation?.state ?? null
    record.abandonCode = abandon.error?.code ?? null
  }
  results.push(record)
  console.log(JSON.stringify(record))
}

const settled = results.filter(item => item.abandoned === true).length
const output = {
  at: new Date().toISOString(),
  base,
  dbPath,
  total: results.length,
  settled,
  stillOpen: results.filter(item => item.abandoned !== true)
    .map(item => ({ operationId: item.operationId, stateAfterReplay: item.stateAfterReplay, code: item.abandonCode ?? item.replayError })),
  results,
}
const outPath = join(process.cwd(), '..', '..', 'projects', 'batch-traceability', 'artifacts', 'BT-ACCEPT-01', 'evidence', 'stuck-ops-settle.json')
writeFileSync(outPath, JSON.stringify(output, null, 2), 'utf8')
console.log('settled=' + settled + '/' + results.length + ' -> ' + outPath)
