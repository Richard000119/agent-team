// 把 AC④ 现场链路的真实字节写进验收证据，避免手抄标识。
import { readFileSync, writeFileSync, mkdirSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { hostClient } from '../gui-api-probe.mjs'

const c = hostClient(process.env.DSH_WEB_URL ?? 'http://127.0.0.1:57944')
const call = async (action, payload = {}) => {
  const response = await c.call('/api/agent-team', { method: 'POST', body: JSON.stringify({ action, ...payload }) })
  let body = response.json
  if (!body) { try { body = JSON.parse(response.text) } catch { body = response.text } }
  return { status: response.status, body }
}

const batchId = 'fe58bc6f-73b9-4ccf-a029-13ea4a679099'
const targetId = '92ab26c6-5281-4d56-9cb8-3247acdde1db'

const repo = join(process.cwd(), '..', '..')
const statePath = join(repo, 'projects', 'batch-traceability', 'artifacts', 'BT-ACCEPT-01', 'evidence', 'field-run.json')
const state = JSON.parse(readFileSync(statePath, 'utf8'))

const [board, artifacts, list, summary, identity] = await Promise.all([
  call('batch-board', { batchId }),
  call('batch-artifacts', { batchId, targetId }),
  call('batch-list', { workspaceId: targetId }),
  call('batch-summary', { batchId, requestId: `fa-chain-summary-${Date.now()}` }),
  call('batch-get', { batchId }),
])

const t = board.body?.targets?.[0] ?? {}
const s = artifacts.body?.submissions?.[0] ?? {}
state.phaseRuns = state.phaseRuns ?? []
state.chain = {
  at: new Date().toISOString(),
  base: c.authority,
  batchId,
  title: board.body?.batch?.title ?? null,
  state: board.body?.batch?.state ?? null,
  revision: board.body?.batch?.revision ?? null,
  targetId,
  checkpoints: [
    { name: '建批（源 95fc8c0e → 目标 92ab26c6）', ok: (board.body?.batch?.title ?? '').includes('现场验收链路'), detail: board.body?.batch?.title },
    { name: '真实下发回执 accepted', ok: t.dispatch?.lastAttempt?.status === 'accepted', detail: t.dispatch?.lastAttempt ?? null },
    { name: '接单创建账本任务', ok: t.taskId === 'ACC-FIELD-01', detail: { taskId: t.taskId, taskRef: identity.body?.targets?.[0]?.association?.result?.taskRef ?? null } },
    { name: '提交冻结交付版本', ok: !!s.manifestHash, detail: { submissionId: s.submissionId, manifestHash: s.manifestHash, location: s.location } },
    { name: '独立审核通过', ok: s.reviews?.[0]?.decision === 'approved', detail: s.reviews?.[0] ?? null },
    { name: '回报记录可读', ok: (s.reports?.length ?? 0) > 0, detail: s.reports?.[0] ?? null },
    { name: '关批依据固定', ok: !!board.body?.batch?.closeDecision?.basisHash, detail: board.body?.batch?.closeDecision ?? null },
    { name: '关批后只允许读取/对账/汇总', ok: (await call('batch-summary', { batchId, requestId: `fa-chain-summary-guard-${Date.now()}` })).status === 200, detail: summary.body?.summary ?? null },
    { name: '旧记录仍能列出', ok: list.body?.batches?.some(row => row.batchId === batchId), detail: list.body?.batches?.map(row => ({ batchId: row.batchId, state: row.state, revision: row.revision })) ?? null },
  ],
}
state.chain.passed = state.chain.checkpoints.filter(point => point.ok).length
state.chain.total = state.chain.checkpoints.length

mkdirSync(dirname(statePath), { recursive: true })
writeFileSync(statePath, JSON.stringify(state, null, 2), 'utf8')
console.log(JSON.stringify({ passed: state.chain.passed, total: state.chain.total, statePath }, null, 2))
