// 关批后的守卫与读取核对：只允许对账、汇总与读取历史（契约 §3）。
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
const out = {}

const board = await call('batch-board', { batchId })
out.board = {
  status: board.status,
  state: board.body?.batch?.state,
  revision: board.body?.batch?.revision,
  closeDecision: board.body?.batch?.closeDecision ?? null,
  target: board.body?.targets?.[0] && {
    dispatch: board.body.targets[0].dispatch?.lastAttempt?.status,
    taskId: board.body.targets[0].taskId,
    delivery: board.body.targets[0].delivery?.state,
    report: board.body.targets[0].delivery?.report?.reportId,
    guide: board.body.targets[0].guide && { role: board.body.targets[0].guide.role, action: board.body.targets[0].guide.action, title: board.body.targets[0].guide.title },
  },
}

const artifacts = await call('batch-artifacts', { batchId, targetId })
out.artifacts = {
  status: artifacts.status,
  submissions: artifacts.body?.submissions?.length ?? null,
  manifestHash: artifacts.body?.submissions?.[0]?.manifestHash ?? null,
  reviews: artifacts.body?.submissions?.[0]?.reviews?.length ?? null,
  reports: artifacts.body?.submissions?.[0]?.reports?.length ?? null,
  firstManifestPath: artifacts.body?.submissions?.[0]?.manifest?.[0]?.path ?? null,
}

const summary = await call('batch-summary', { batchId, requestId: `fa-chain-summary-${Date.now()}` })
out.summary = { status: summary.status, path: summary.body?.path ?? summary.body?.summaryPath ?? null }

const submitAfterClose = await call('task-submit', {
  requestId: `fa-chain-guard-submit-${Date.now()}`,
  batchId, targetId, expectedRevision: 9,
  summary: '关批后不应还能提交',
  artifacts: [],
})
out.submitAfterClose = { status: submitAfterClose.status, code: submitAfterClose.body?.error?.code ?? null }

const closeReplay = await call('batch-close', {
  requestId: 'fa-chain-close-fe58bc6f',
  batchId, expectedRevision: 8,
  adopt: [{ targetId, reportId: '27835785-e768-4730-9e4b-8534fbcd82c7' }],
  note: '现场验收链路：单目标采纳回报后关批',
})
out.closeReplay = { status: closeReplay.status, replayed: closeReplay.body?.replayed ?? null }

const list = await call('batch-list', { workspaceId: targetId })
out.list = {
  status: list.status,
  hasChain: Array.isArray(list.body?.batches) && list.body.batches.some(b => b.batchId === batchId),
}

console.log(JSON.stringify(out, null, 2))
