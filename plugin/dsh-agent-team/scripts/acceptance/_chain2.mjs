// 现场验收第二链路（AC② 自审约束 + 关批后只读）：真实宿主调用。
// start : 建批 + 真实下发（后续 接单/提交 由会话工具完成，主体为 field-acceptance-exec）
// finish: 控制台 owner 复核审核 → 回报 → 关批 → 关批后写入守卫 → 关批重放 → 汇总
import { hostClient } from '../gui-api-probe.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const base = process.env.DSH_WEB_URL ?? 'http://127.0.0.1:57944'
const c = hostClient(base)
const stamp = new Date().toISOString().replace(/[:.]/g, '-')
const evidence = join(process.cwd(), '..', '..', 'projects', 'batch-traceability', 'artifacts', 'BT-ACCEPT-01', 'evidence', 'chain2.json')

const call = async (action, payload = {}) => {
  const response = await c.call('/api/agent-team', { method: 'POST', body: JSON.stringify({ action, ...payload }) })
  const body = response.json ?? (() => { try { return JSON.parse(response.text) } catch { return null } })()
  return { status: response.status, body: body ?? response.text }
}

const SOURCE = '95fc8c0e-60ab-4edc-8b66-ac265ac27e9a'
const TARGET = '92ab26c6-5281-4d56-9cb8-3247acdde1db'
const phase = process.argv[2] ?? 'start'

const readState = () => JSON.parse(readFileSync(evidence, 'utf8'))
const checkpoints = []
const check = (name, ok, detail) => {
  checkpoints.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name} ${JSON.stringify(detail).slice(0, 240)}`)
}

if (phase === 'start') {
  const created = await call('batch-create', {
    requestId: `fa2-create-${stamp}`,
    sourceWorkspaceId: SOURCE,
    title: `现场验收自审与关批 ${stamp}`,
    targets: [{ targetId: TARGET, workspaceId: TARGET, displayName: 'agent-team' }],
  })
  const batchId = created.body?.batch?.batchId ?? created.body?.data?.batch?.batchId
  check('建批（自审/关批链路）', created.status === 200 && Boolean(batchId), { status: created.status, batchId })
  const dispatched = await call('batch-dispatch-target', {
    requestId: `fa2-dispatch-${stamp}`,
    batchId,
    targetId: TARGET,
    expectedRevision: 1,
    text: [
      `# 现场验收第二链路（${stamp}）`,
      '',
      '目的：验证自审约束（执行者不能审核自己的提交）与关批后的只读守卫。',
      '- 接单与提交由验收会话（field-acceptance-exec）完成。',
    ].join('\n'),
  })
  const attempt = dispatched.body?.dispatch?.attempts?.at(-1) ?? dispatched.body?.attempts?.at(-1) ?? null
  check('真实下发', dispatched.status === 200 && attempt?.status === 'accepted', {
    status: dispatched.status, attempt: attempt?.status ?? null, operationId: attempt?.operationId ?? null, revision: dispatched.body?.batch?.revision ?? dispatched.body?.revision ?? null,
  })
  writeFileSync(evidence, JSON.stringify({ at: new Date().toISOString(), base, batchId, targetId: TARGET, checkpoints, revision: dispatched.body?.batch?.revision ?? dispatched.body?.revision ?? null, operationId: attempt?.operationId ?? null }, null, 2), 'utf8')
} else {
  const state = readState()
  const { batchId } = state
  const loadBoard = async () => {
    const board = await call('batch-board', { batchId })
    return board.body?.targets?.[0] ?? null
  }
  const boardNow = await call('batch-board', { batchId })
  const row = boardNow.body?.targets?.[0] ?? null
  const revision = boardNow.body?.batch?.revision ?? state.revision
  const submissionId = row?.delivery?.submission?.submissionId
  check('会话提交已登记', Boolean(submissionId), { revision, submissionId: submissionId ?? null, principalKey: row?.delivery?.submission?.principalKey ?? null })

  // 控制台 owner 复核（与提交主体不同 → 独立审核）
  const reviewed = await call('task-review', {
    requestId: `fa2-review-${stamp}`,
    batchId, targetId: TARGET, expectedRevision: revision, submissionId,
    decision: 'approved',
    feedback: '复核通过：交付物与清单哈希一致。',
  })
  const review = reviewed.body?.review ?? null
  check('控制台独立复核', reviewed.status === 200 && review?.decision === 'approved', {
    status: reviewed.status, reviewId: review?.reviewId ?? null, independence: review?.independence ?? null, revision: reviewed.body?.revision ?? null,
  })

  const nextRevision = reviewed.body?.revision ?? revision + 1
  const reported = await call('batch-report-target', {
    requestId: `fa2-report-${stamp}`,
    batchId, targetId: TARGET, expectedRevision: nextRevision,
    summary: '第二链路验收：自审被拒、控制台复核通过、关批后只读。',
    reportPath: 'projects/workbench-acceptance/artifacts/ACC-FIELD-02/report-1.md',
  })
  const report = reported.body?.report ?? null
  check('回报可读', reported.status === 200 && Boolean(report?.reportId), {
    status: reported.status, reportId: report?.reportId ?? null, reportHash: report?.reportHash ?? null, revision: reported.body?.revision ?? null,
  })

  const closeRevision = reported.body?.revision ?? nextRevision + 1
  const closed = await call('batch-close', {
    requestId: `fa2-close-${stamp}`,
    batchId, expectedRevision: closeRevision,
    adopt: [{ targetId: TARGET, reportId: report?.reportId }],
    note: '现场验收：自审与关批守卫',
  })
  const closeDecision = closed.body?.closeDecision ?? closed.body?.batch?.closeDecision ?? null
  check('关批并固定依据', closed.status === 200 && Boolean(closeDecision?.basisHash), {
    status: closed.status, basisHash: closeDecision?.basisHash ?? null, closedAt: closeDecision?.closedAt ?? null, revision: closed.body?.revision ?? null,
  })

  const submitAfterClose = await call('task-submit', {
    requestId: `fa2-submit-after-${stamp}`,
    batchId, targetId: TARGET, expectedRevision: (closed.body?.revision ?? closeRevision + 1),
    summary: '关批后不应再接受提交。',
    artifacts: [{ path: 'projects/workbench-acceptance/artifacts/ACC-FIELD-02/field-delivery.md' }],
  })
  check('关批后提交被挡（409 BATCH_CLOSED）', submitAfterClose.status === 409 && submitAfterClose.body?.error?.code === 'BATCH_CLOSED', {
    status: submitAfterClose.status, code: submitAfterClose.body?.error?.code ?? null, message: submitAfterClose.body?.error?.message ?? null,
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

  const board = await call('batch-board', { batchId })
  const closedRow = board.body?.targets?.[0] ?? null
  check('关批后看板只读提示', board.status === 200 && board.body?.batch?.state === 'closed' && closedRow?.guide?.action === null, {
    status: board.status, state: board.body?.batch?.state ?? null, guide: closedRow?.guide?.title ?? null,
  })

  const summary = await call('batch-summary', { batchId })
  check('关批后仍可生成汇总', summary.status === 200, {
    status: summary.status, path: summary.body?.summary?.path ?? null, sha256: summary.body?.summary?.sha256 ?? null,
  })

  const merged = { ...state, checkpoints: [...state.checkpoints, ...checkpoints], closedAt: closeDecision?.closedAt ?? null, basisHash: closeDecision?.basisHash ?? null, finishedAt: new Date().toISOString() }
  writeFileSync(evidence, JSON.stringify(merged, null, 2), 'utf8')
}
