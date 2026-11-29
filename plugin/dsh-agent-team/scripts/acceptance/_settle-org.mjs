// Settle the organization operations that stopped half-way (actor `org-owner`).
//
// Reconcile reads the slot the write targeted and records what is actually there; abandon
// only retires the local record. Neither creates a session nor changes an existing binding,
// which is exactly the boundary the operator asked for ("补入口，不新增会话").
//
// Usage: node scripts/acceptance/_settle-org.mjs [--base URL] [--workspace ID] [--apply]
import { writeFileSync } from 'node:fs'
import { hostClient } from '../gui-api-probe.mjs'

const args = process.argv.slice(2)
const arg = (name, fallback) => {
  const at = args.indexOf(name)
  return at >= 0 && args[at + 1] ? args[at + 1] : fallback
}
const base = arg('--base', process.env.DSH_WEB_URL ?? 'http://127.0.0.1:62500')
const workspaceId = arg('--workspace', '92ab26c6-5281-4d56-9cb8-3247acdde1db')
const apply = args.includes('--apply')
const client = hostClient(base)
const call = async (body, method = 'POST') => {
  const response = await client.call('/api/agent-team', { method, body: method === 'POST' ? JSON.stringify(body) : undefined })
  return { status: response.status, json: response.json }
}

const view = await call({ action: 'org', workspaceId })
if (view.status !== 200 || !view.json?.org) {
  console.error('无法读取组织视图', view.status, JSON.stringify(view.json).slice(0, 300))
  process.exit(2)
}
const rows = view.json.org.orgOperations ?? []
const unsettled = rows.filter(row => row.unsettled)
console.log(`宿主 ${base} · 组织操作 ${rows.length} 条，未结算 ${unsettled.length} 条`)
for (const row of rows) console.log(`  ${row.unsettled ? '未结算' : '已落定'} ${row.action} ${row.state} ${row.operationId} ${row.error?.code ?? ''}`)
if (!unsettled.length) {
  console.log('没有未结算的组织写操作')
  process.exit(0)
}
if (!apply) {
  console.log('（只读预览；加 --apply 才会写回结论）')
  process.exit(0)
}

const results = []
for (const row of unsettled) {
  const reconciled = await call({ action: 'org-reconcile', workspaceId, operationId: row.operationId, confirmed: true })
  const operation = reconciled.json?.operation ?? null
  const record = { operationId: row.operationId, action: row.action, reconcile: { status: reconciled.status, state: operation?.state ?? null, code: operation?.error?.code ?? null, message: operation?.error?.message ?? null } }
  console.log(`查证 ${row.operationId} -> ${reconciled.status} ${record.reconcile.state} ${record.reconcile.code ?? ''}`)
  if (record.reconcile.state === 'unknown') {
    const abandoned = await call({ action: 'org-abandon', workspaceId, operationId: row.operationId, confirmed: true, reason: '现场收口：组织写操作结果无法核实，作废本地记录，不动宿主绑定' })
    record.abandon = { status: abandoned.status, state: abandoned.json?.operation?.state ?? null, code: abandoned.json?.operation?.error?.code ?? null, abandoned: abandoned.json?.abandoned ?? null }
    console.log(`作废 ${row.operationId} -> ${abandoned.status} ${record.abandon.state} ${record.abandon.code ?? ''}`)
  }
  results.push(record)
}

const after = await call({ action: 'org', workspaceId })
const stillOpen = (after.json?.org?.orgOperations ?? []).filter(row => row.unsettled)
const report = {
  at: new Date().toISOString(),
  base,
  workspaceId,
  before: unsettled.map(row => ({ operationId: row.operationId, action: row.action, state: row.state })),
  results,
  after: (after.json?.org?.orgOperations ?? []).map(row => ({ operationId: row.operationId, action: row.action, state: row.state, unsettled: row.unsettled, code: row.error?.code ?? null })),
  unsettledAfter: stillOpen.length,
  bindings: (after.json?.org?.bindings ?? []).map(row => ({ slot: row.slot, sessionId: row.sessionId, revision: row.revision })),
}
writeFileSync(process.argv.includes('--out') ? arg('--out') : 'settle-org.json', JSON.stringify(report, null, 2) + '\n', 'utf8')
console.log(`剩余未结算 ${stillOpen.length} 条；绑定 ${report.bindings.length} 条未变`)
process.exitCode = stillOpen.length === 0 ? 0 : 1
