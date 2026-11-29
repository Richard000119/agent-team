// 第二链路收尾：回报 → 关批 → 关批后守卫 → 汇总。承接 _chain2.mjs finish 已完成的 提交/复核。
import { hostClient } from '../gui-api-probe.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const base = process.env.DSH_WEB_URL ?? 'http://127.0.0.1:57944'
const c = hostClient(base)
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const evidence = join(process.cwd(), '..', '..', 'projects', 'batch-traceability', 'artifacts', 'BT-ACCEPT-01', 'evidence', 'chain2.json')
const state = JSON.parse(readFileSync(evidence, 'utf8'))
const batchId = state.batchId
const TARGET = state.targetId

const call = async (action, payload = {}) => {
  const response = await c.call('/api/agent-team', { method: 'POST', body: JSON.stringify({ action, ...payload }) })
  const body = response.json ?? (() => { try { return JSON.parse(response.text) } catch { return null } })()
  return { status: response.status, body: body ?? response.text }
}

const kept = state.checkpoints.filter(point => point.ok)
const checkpoints = []
const check = (name, ok, detail) => {
  checkpoints.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 300)}`)
}

const board = await call('batch-board', { batchId })
const row = board.body?.targets?.[0] ?? null
const revision = board.body?.batch?.revision ?? null
const submissionId = row?.delivery?.submission?.submissionId
const reviewId = row?.delivery?.review?.reviewId
check('复核结论已登记（approved）', row?.delivery?.review?.decision === 'approved', {
  revision, submissionId: submissionId ?? null, reviewId: reviewId ?? null, decision: row?.delivery?.review?.decision ?? null,
  independence: row?.delivery?.independenceBasis ?? null,
})

const reported = await call('batch-report-target', {
  requestId: `fa2-report-${stamp}`,
  batchId, targetId: TARGET, expectedRevision: revision, submissionId, reviewId,
  reportPath: 'projects/workbench-acceptance/artifacts/ACC-FIELD-02/report-1.md',
  reportRevision: 1,
  leftovers: ['验收演练任务不计入产品交付', '自审探测未覆盖 host-live-share 级独立性'],
})
const report = reported.body?.report ?? null
check('回报可读', reported.status === 200 && Boolean(report?.reportId), {
  status: reported.status, reportId: report?.reportId ?? null, reportRevision: report?.reportRevision ?? null,
  reportHash: report?.reportHash ?? null, revision: reported.body?.revision ?? null,
  error: reported.body?.error ?? null,
})

const closeRevision = reported.body?.revision ?? (revision + 1)
const closed = await call('batch-close', {
  requestId: `fa2-close-${stamp}`,
  batchId, expectedRevision: closeRevision,
  adopt: [{ targetId: TARGET, reportId: report?.reportId }],
  note: '现场验收：自审与关批守卫',
})
const decision = closed.body?.closeDecision ?? closed.body?.batch?.closeDecision ?? null
check('关批并固定依据', closed.status === 200 && Boolean(decision?.basisHash), {
  status: closed.status, basisHash: decision?.basisHash ?? null, closedAt: decision?.closedAt ?? null,
  revision: closed.body?.revision ?? null, error: closed.body?.error ?? null,
})

const afterRevision = closed.body?.revision ?? (closeRevision + 1)
const submitAfter = await call('task-submit', {
  requestId: `fa2-submit-after-${stamp}`,
  batchId, targetId: TARGET, expectedRevision: afterRevision, submissionId: undefined,
  summary: '关批后不应再接受提交。',
  artifacts: [{ path: 'projects/workbench-acceptance/artifacts/ACC-FIELD-02/field-delivery.md', role: 'deliverable' }],
})
check('关批后提交被挡（BATCH_CLOSED）', submitAfter.status === 409 && submitAfter.body?.error?.code === 'BATCH_CLOSED', {
  status: submitAfter.status, code: submitAfter.body?.error?.code ?? null, message: submitAfter.body?.error?.message ?? null,
})

const replay = await call('batch-close', {
  requestId: `fa2-close-${stamp}`,
  batchId, expectedRevision: closeRevision,
  adopt: [{ targetId: TARGET, reportId: report?.reportId }],
  note: '现场验收：自审与关批守卫',
})
check('关批重放幂等（同 requestId）', replay.status === 200 && replay.body?.replayed === true, {
  status: replay.status, replayed: replay.body?.replayed ?? null,
})

const closedBoard = await call('batch-board', { batchId })
const closedRow = closedBoard.body?.targets?.[0] ?? null
check('关批后看板只读提示', closedBoard.status === 200 && closedBoard.body?.batch?.state === 'closed' && (closedRow?.guide?.action ?? null) === null, {
  state: closedBoard.body?.batch?.state ?? null, guideTitle: closedRow?.guide?.title ?? null, guideAction: closedRow?.guide?.action ?? null,
})

const summary = await call('batch-summary', { batchId })
check('关批后可生成汇总', summary.status === 200, {
  status: summary.status, path: summary.body?.summary?.path ?? null, sha256: summary.body?.summary?.sha256 ?? null,
})

writeFileSync(evidence, JSON.stringify({
  ...state,
  checkpoints: [...kept, ...checkpoints],
  reviewId,
  reportId: report?.reportId ?? null,
  reportHash: report?.reportHash ?? null,
  closedAt: decision?.closedAt ?? null,
  basisHash: decision?.basisHash ?? null,
  finishedAt: new Date().toISOString(),
}, null, 2), 'utf8')

const failed = checkpoints.filter(point => !point.ok).length
process.exitCode = failed === 0 ? 0 : 1
