// 第二链路证据重建（只读）：从活宿主重读 7296359b 的账本事实，重建 evidence/chain2.json。
// 起因：_chain2.mjs / _chain2-tail.mjs 分两次手工收尾时，关批检查点被事后从 batch-board 补齐，
// 形状与脚本不一致（第 4 次审核指出）。本脚本只读，把同一个批次的事实重排成一致的检查点，
// 并把每条检查点标上 source（live-read 表示本次重读，recorded 表示链路执行时记录、不可重放）。
import { hostClient } from '../gui-api-probe.mjs'
import { readFileSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'

const base = process.env.DSH_WEB_URL ?? 'http://127.0.0.1:57944'
const c = hostClient(base)
const batchId = process.argv[2] ?? '7296359b-4825-439f-b8e4-87045800cda9'
const evidence = join(process.cwd(), '..', '..', 'projects', 'batch-traceability', 'artifacts', 'BT-ACCEPT-01', 'evidence', 'chain2.json')

const call = async (action, payload = {}) => {
  const response = await c.call('/api/agent-team', { method: 'POST', body: JSON.stringify({ action, ...payload }) })
  const body = response.json ?? (() => { try { return JSON.parse(response.text) } catch { return null } })()
  return { status: response.status, body: body ?? response.text }
}

const at = new Date().toISOString()
const previous = (() => { try { return JSON.parse(readFileSync(evidence, 'utf8')) } catch { return {} } })()

const get = await call('batch-get', { batchId })
const board = await call('batch-board', { batchId })
const arts = await call('batch-artifacts', { batchId, targetId: board.body?.targets?.[0]?.targetId })

const batch = get.body?.batch ?? null
const row = board.body?.targets?.[0] ?? null
const delivery = row?.delivery ?? null
const decision = board.body?.batch?.closeDecision ?? null
const attempts = Array.isArray(row?.dispatch) ? row.dispatch
  : Array.isArray(row?.dispatch?.attempts) ? row.dispatch.attempts
    : row?.dispatch?.lastAttempt ? [row.dispatch.lastAttempt] : []
const lastAttempt = attempts.at(-1) ?? null
const submissions = arts.body?.submissions ?? []
const reviews = submissions.flatMap(item => item.reviews ?? [])
const reports = submissions.flatMap(item => item.reports ?? [])

const checkpoints = []
const check = (name, ok, source, detail) => {
  checkpoints.push({ name, ok: Boolean(ok), source, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} [${source}] ${name}`)
}

check('建批（自审/关批链路）', Boolean(batch), 'live-read', {
  state: batch?.state ?? null, revision: batch?.revision ?? null, createdAt: batch?.createdAt ?? null,
  sourceWorkspaceId: batch?.sourceWorkspaceId ?? null, title: batch?.title ?? null,
})

check('真实下发回执 accepted', lastAttempt?.status === 'accepted', 'live-read', {
  attemptNo: lastAttempt?.attemptNo ?? null, status: lastAttempt?.status ?? null,
  operationId: lastAttempt?.operationId ?? null, commandId: lastAttempt?.commandId ?? null,
  acceptedAt: lastAttempt?.updatedAt ?? null,
})

const recorded = previous.association ?? null
check('接单建任务（会话授权）', Boolean(recorded?.taskId), 'recorded', {
  taskId: recorded?.taskId ?? null, taskEntityId: recorded?.taskEntityId ?? null,
  missionId: recorded?.missionId ?? null, mode: recorded?.mode ?? null,
  acceptedAt: recorded?.acceptedAt ?? null, bindingRevision: recorded?.bindingRevision ?? null,
  note: '接单必须由目标工作区当前绑定的项目指挥会话发起，无法在关批后用控制台重放',
})

const selfReview = (previous.checkpoints ?? []).find(point => point.name.startsWith('同主体自审被拒'))
check('同主体自审被拒（409 SELF_REVIEW_FORBIDDEN）', Boolean(selfReview), 'recorded', selfReview?.detail ?? null)

const submission = delivery?.submission ?? submissions[0] ?? null
const submissionLocation = delivery?.submission?.location ?? submissions[0]?.location ?? null
check('会话提交已冻结', Boolean(submission?.submissionId), 'live-read', {
  submissionId: submission?.submissionId ?? null, revision: submission?.seq ?? null,
  principalKey: submission?.principalKey ?? null, identitySource: submission?.identitySource ?? null,
  manifestHash: submission?.manifestHash ?? null, location: submissionLocation,
  createdAt: submission?.createdAt ?? null,
})

const review = delivery?.review ?? reviews.at(-1) ?? null
const reviewerKey = review?.principalKey ?? review?.reviewer ?? null
check('控制台独立复核 approved', review?.decision === 'approved', 'live-read', {
  reviewId: review?.reviewId ?? null, decision: review?.decision ?? null,
  reviewer: reviewerKey, independence: review?.independence ?? delivery?.independenceBasis ?? null,
  distinct: Boolean(submission?.principalKey && reviewerKey && submission.principalKey !== reviewerKey),
  distinctBasis: 'independenceOf（src/batch-service.js:188）：submission.principalKey !== reviewer.key',
  createdAt: review?.createdAt ?? null,
})

const report = delivery?.report ?? reports.at(-1) ?? null
check('回报可读（含哈希）', Boolean(report?.reportId), 'live-read', {
  reportId: report?.reportId ?? null, reportRevision: report?.reportRevision ?? null,
  reportHash: report?.reportHash ?? null, reportPath: report?.reportPath ?? null,
  createdAt: report?.createdAt ?? null,
})

check('关批并固定依据', batch?.state === 'closed' && Boolean(decision?.basisHash), 'live-read', {
  state: batch?.state ?? null, closedAt: decision?.closedAt ?? null, basisHash: decision?.basisHash ?? null,
  adoptKind: decision?.targets?.[0]?.kind ?? null, reportId: decision?.targets?.[0]?.reportId ?? null,
  reviewId: decision?.targets?.[0]?.reviewId ?? null, submissionId: decision?.targets?.[0]?.submissionId ?? null,
  note: 'closeDecision 只在 batch-board 上返回；batch-get 的 batch 不含该列（见报告 §7.4）',
})

const submitAfter = (previous.checkpoints ?? []).find(point => point.name.startsWith('关批后提交被挡'))
check('关批后提交被挡（409 BATCH_CLOSED）', submitAfter?.ok, 'recorded', submitAfter?.detail ?? null)

const replay = (previous.checkpoints ?? []).find(point => point.name.startsWith('关批重放'))
check('关批重放幂等（同 requestId）', replay?.ok, 'recorded', replay?.detail ?? null)

check('关批后看板只读提示', board.body?.batch?.state === 'closed' && (row?.guide?.action ?? null) === null, 'live-read', {
  state: board.body?.batch?.state ?? null, guideTitle: row?.guide?.title ?? null, guideAction: row?.guide?.action ?? null,
  taskId: row?.taskId ?? null,
})

const summary = previous.summary ??
  (previous.checkpoints ?? []).filter(point => point.name.includes('可生成汇总')).at(-1)?.detail ?? null
check('关批后可生成汇总', Boolean(summary), 'recorded', summary)

const written = {
  at,
  rebuiltAt: at,
  rebuiltBy: 'scripts/acceptance/_chain2-evidence.mjs（只读重读账本事实）',
  base,
  batchId,
  targetId: row?.targetId ?? previous.targetId ?? null,
  state: batch?.state ?? null,
  revision: batch?.revision ?? null,
  closedAt: decision?.closedAt ?? null,
  basisHash: decision?.basisHash ?? null,
  association: recorded,
  submission: submission ? { submissionId: submission.submissionId, manifestHash: submission.manifestHash ?? null, principalKey: submission.principalKey ?? null, identitySource: submission.identitySource ?? null, location: submissionLocation } : null,
  reviewId: review?.reviewId ?? null,
  reportId: report?.reportId ?? null,
  reportHash: report?.reportHash ?? null,
  summary,
  closeDecision: decision,
  checkpoints,
  note: '链路执行分两步：控制台 owner 跑 _chain2.mjs start / _chain2-tail.mjs，会话工具跑接单、提交与自审探测。本文件在关批后只读重建，checkpoints 的 source 标明每条来自 live-read 还是执行时记录（recorded 项无法重放）。',
}
writeFileSync(evidence, JSON.stringify(written, null, 2), 'utf8')

const failed = checkpoints.filter(point => !point.ok)
console.log(JSON.stringify({ batchId, checkpoints: checkpoints.length, passed: checkpoints.length - failed.length, failed: failed.map(point => point.name) }))
process.exitCode = failed.length === 0 ? 0 : 1
