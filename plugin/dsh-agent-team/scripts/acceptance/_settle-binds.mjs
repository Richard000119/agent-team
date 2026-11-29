// 同一批 2026-11-27 遗留：还有若干 reserve 后从未落定的 bind 操作（总指挥绑定的重试残留）。
// 这些操作未成功也未失败，abandon 只把本地记录作废为 rejected，不会动任何绑定或会话。
import { DatabaseSync } from 'node:sqlite'
import { join } from 'node:path'
import { writeFileSync } from 'node:fs'

const base = process.argv[2] ?? 'http://127.0.0.1:49422'
const { hostClient } = await import('./../gui-api-probe.mjs')
const client = hostClient(base)
const dbPath = join(process.env.LOCALAPPDATA, 'dsh-agent-team', '.agent-team-session-roots', 'roots.sqlite3')
const db = new DatabaseSync(dbPath, { readOnly: true })
const rows = db.prepare("SELECT operation_id, actor, state, value FROM operations WHERE state = 'reserved'").all()
db.close()

const targets = []
for (const row of rows) {
  const value = JSON.parse(row.value)
  targets.push({ operationId: row.operation_id, actor: row.actor, action: value.action, workspaceId: value.input?.workspaceId ?? null, sessionId: value.input?.sessionId ?? null })
}

const results = []
for (const item of targets) {
  const response = await client.call('/api/agent-team', {
    method: 'POST',
    body: JSON.stringify({ contractVersion: 1, action: 'session-root-abandon', operationId: item.operationId }),
  })
  const data = response.json?.data ?? null
  const record = {
    ...item, status: response.status,
    abandoned: data?.abandoned === true,
    stateAfter: data?.operation?.state ?? null,
    code: response.json?.error?.code ?? null,
  }
  results.push(record)
  console.log(JSON.stringify(record))
}

const outPath = join(process.cwd(), '..', '..', 'projects', 'batch-traceability', 'artifacts', 'BT-ACCEPT-01', 'evidence', 'stuck-bind-ops-settle.json')
writeFileSync(outPath, JSON.stringify({ at: new Date().toISOString(), base, dbPath, total: results.length, results }, null, 2), 'utf8')

const db2 = new DatabaseSync(dbPath, { readOnly: true })
const left = db2.prepare("SELECT state, COUNT(*) AS n FROM operations GROUP BY state").all()
db2.close()
console.log('operations by state:', JSON.stringify(left))
console.log('-> ' + outPath)
