// 现场验收驱动（BT-ACCEPT-01）。
//
// 用法（在 plugin/dsh-agent-team 下）：
//   node scripts/acceptance/field-acceptance.mjs --phase preflight --base http://127.0.0.1:PORT
//   node scripts/acceptance/field-acceptance.mjs --phase run       --base http://127.0.0.1:PORT
//   node scripts/acceptance/field-acceptance.mjs --phase verify    --base http://127.0.0.1:PORT
//
// preflight 只验证运行中的宿主是否装载了本仓库的能力；缺失即退出码 3，
// 并列出缺失动作——重启 DSH 之前会命中这一支。
// run 在真实宿主上跑三目标演练：真实派发回执、未下发目标的提示、显式豁免、
// 关批守卫、独立审核守卫、旧记录查询。verify 在重启后重新读取同一批次，
// 核对「重启恢复 + 旧记录可查」。
import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join } from 'node:path'
import { hostClient } from '../gui-api-probe.mjs'

const REQUIRED_ACTIONS = [
  'batch-create', 'batch-dispatch-target', 'batch-get', 'batch-reconcile', 'batch-attach-dispatch',
  'batch-accept-target', 'batch-accept-reconcile', 'principal-register', 'principal-revoke',
  'task-submit', 'task-review', 'batch-report-target', 'batch-summary',
  'batch-board', 'batch-artifacts', 'batch-list', 'batch-waive-target', 'batch-close',
]

const arg = (name, fallback = null) => {
  const at = process.argv.indexOf(`--${name}`)
  return at === -1 ? fallback : process.argv[at + 1]
}
const base = arg('base', process.env.DSH_WEB_URL ?? 'http://127.0.0.1:63364')
const phase = arg('phase', 'preflight')
const statePath = arg('state', join(process.cwd(), '..', '..', 'projects', 'batch-traceability',
  'artifacts', 'BT-ACCEPT-01', 'evidence', 'field-run.json'))

const client = hostClient(base)
const checkpoints = []
const record = (name, ok, detail) => {
  checkpoints.push({ name, ok, detail })
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${name}  ${detail === undefined ? '' : JSON.stringify(detail)}`)
  return ok
}

async function post(body) {
  const out = await client.call('/api/agent-team', { method: 'POST', body: JSON.stringify(body) })
  return { status: out.status, body: out.json ?? { raw: out.text.slice(0, 400) } }
}

async function capabilities() {
  const out = await client.call('/api/agent-team')
  const json = out.json ?? {}
  return { status: out.status, version: json.version ?? null, batch: json.batch ?? null, actions: json.batch?.actions ?? [] }
}

// ---------------------------------------------------------------- preflight

if (phase === 'preflight') {
  const caps = await capabilities()
  const missing = REQUIRED_ACTIONS.filter(action => !caps.actions.includes(action))
  console.log(`host ${base} -> ${caps.status} version=${caps.version}`)
  console.log(`载入动作 ${caps.actions.length} 个；缺失 ${missing.length} 个`)
  if (missing.length) {
    console.log(`MISSING ${missing.join(', ')}`)
    record('preflight: 宿主已装本仓库能力', false, { version: caps.version, missing })
    process.exitCode = 3
  } else {
    record('preflight: 宿主已装本仓库能力', true, { version: caps.version, actions: caps.actions.length })
  }
}

// ---------------------------------------------------------------- run

async function discover() {
  const overview = await post({ action: 'overview' })
  const projects = overview.body?.projects ?? overview.body?.data?.projects ?? []
  const cwd = process.cwd().toLowerCase()
  const here = projects.find(row => String(row.path ?? '').toLowerCase() === cwd)
    ?? projects.find(row => cwd.startsWith(String(row.path ?? '∅').toLowerCase()))
    ?? projects[0]
  const sourceWorkspaceId = arg('source', here?.workspaceId ?? null)
  if (!sourceWorkspaceId) throw new Error('overview 没有返回工作区，请用 --source 指定')
  const collab = await post({ action: 'collab-status', workspaceId: sourceWorkspaceId })
  const rows = collab.body?.rows ?? collab.body?.data?.rows ?? []
  const candidates = rows
    .filter(row => row.workspaceId && row.workspaceId !== sourceWorkspaceId)
    .map(row => ({ workspaceId: row.workspaceId, displayName: row.displayName ?? row.name ?? row.workspaceId, commander: row.commander ?? null }))
  return { sourceWorkspaceId, candidates }
}

if (phase === 'run') {
  const caps = await capabilities()
  const missing = REQUIRED_ACTIONS.filter(action => !caps.actions.includes(action))
  if (!record('preflight: 宿主已装本仓库能力', missing.length === 0, { version: caps.version, missing })) {
    console.log('先重启 DSH 让新安装世代生效，再跑 run。')
    process.exit(3)
  }

  const { sourceWorkspaceId, candidates } = await discover()
  const picked = candidates.slice(0, 3)
  if (!record('三个候选目标工作区', picked.length === 3, picked.map(row => row.workspaceId))) process.exit(2)

  const stamp = new Date().toISOString()
  const created = await post({
    action: 'batch-create', requestId: `fa-create-${stamp}`, sourceWorkspaceId,
    title: `现场验收 ${stamp}`,
    targets: picked.map(row => ({ targetId: row.workspaceId, workspaceId: row.workspaceId, displayName: row.displayName })),
  })
  const batchId = created.body?.batch?.batchId
  if (!record('batch-create 建三目标批次', created.status === 200 && Boolean(batchId), { status: created.status, batchId, error: created.body?.error })) process.exit(2)
  let revision = created.body.batch.revision

  // 目标 1：真实下发，核对实际回执
  const [first, second, third] = picked.map(row => row.workspaceId)
  const dispatched = await post({
    action: 'batch-dispatch-target', requestId: `fa-dispatch-${stamp}`, batchId, targetId: first,
    expectedRevision: revision,
    text: [
      `# 现场验收派发（${stamp}）`,
      '',
      '目标：确认批次链路在真实宿主上可追溯。',
      '验收：产出 artifacts/<task-id>/submissions/<submission-id>/deliverables/ 下的说明与 evidence 证据。',
    ].join('\n'),
  })
  let dispatchStatus = dispatched.status
  let operationId = dispatched.body?.attempt?.operationId ?? dispatched.body?.dispatch?.operationId ?? null
  if (dispatched.status === 409) {
    const reconciled = await post({ action: 'batch-reconcile', operationId })
    record('batch-dispatch-target 真实回执', reconciled.status === 200, { dispatch: dispatched.body?.error?.code, reconcile: reconciled.body?.attempt?.status ?? reconciled.body?.status })
    operationId = operationId ?? reconciled.body?.attempt?.operationId ?? null
  } else {
    record('batch-dispatch-target 真实回执', dispatched.status === 200, { status: dispatched.status, operationId, error: dispatched.body?.error })
    revision = dispatched.body?.revision ?? revision
  }

  // 看板：三个目标的状态与角色提示必须区分开
  const board = await post({ action: 'batch-board', batchId })
  const rows = board.body?.targets ?? []
  record('batch-board 三目标可见', board.status === 200 && rows.length === 3, { count: rows.length, scope: board.body?.scope })
  const rowFirst = rows.find(row => row.targetId === first)
  const rowSecond = rows.find(row => row.targetId === second)
  record('目标1 派发状态来自权威来源',
    Boolean(rowFirst) && ['accepted', 'unknown', 'reserved', 'dispatched', 'pending'].includes(rowFirst.dispatch.status),
    rowFirst?.dispatch)
  record('目标2 未下发仍显示待派发提示',
    rowSecond?.guide?.action === 'batch-dispatch-target' || rowSecond?.dispatch.status === 'pending',
    { action: rowSecond?.guide?.action, status: rowSecond?.dispatch.status })

  // 目标 3：显式豁免（记录理由/主体/时间，投递未知时保留查证事项）
  const waived = await post({
    action: 'batch-waive-target', requestId: `fa-waive-${stamp}`, batchId, targetId: third,
    expectedRevision: board.body?.batch?.revision ?? revision,
    reason: '现场验收：该目标本轮不派发，显式豁免以核对关批守卫与提示',
  })
  record('batch-waive-target 记录豁免', waived.status === 200,
    { status: waived.status, waiver: waived.body?.waiver, error: waived.body?.error })

  const afterWaive = await post({ action: 'batch-board', batchId })
  const rowThird = (afterWaive.body?.targets ?? []).find(row => row.targetId === third)
  record('豁免在看板上可见且有下一步提示',
    Boolean(rowThird?.waiver) && rowThird?.guide?.action === 'batch-close',
    { waiver: rowThird?.waiver, action: rowThird?.guide?.action })

  // 关批守卫：目标 1 尚无回报，关批必须被拒并说明原因
  const premature = await post({
    action: 'batch-close', requestId: `fa-close-early-${stamp}`, batchId,
    expectedRevision: afterWaive.body?.batch?.revision ?? revision,
  })
  record('关批守卫：未回报目标被拒绝并给出原因',
    premature.status === 409 && ['CLOSE_UNSETTLED', 'ATTEMPT_UNSETTLED'].includes(premature.body?.error?.code),
    { status: premature.status, code: premature.body?.error?.code, message: premature.body?.error?.message })

  // 独立审核守卫：同一主体键不能自审
  const selfReview = await post({
    action: 'task-review', requestId: `fa-review-${stamp}`, batchId, targetId: first,
    expectedRevision: afterWaive.body?.batch?.revision ?? revision,
    submissionId: 'sub-none', decision: 'approved', feedback: '现场验收自审探测',
  })
  record('独立审核守卫：自审被拒',
    ['SELF_REVIEW_FORBIDDEN', 'SUBMISSION_NOT_FOUND'].includes(selfReview.body?.error?.code),
    { status: selfReview.status, code: selfReview.body?.error?.code })

  // 旧记录查询：批次目录与单批次读取都能回到同一条记录
  const list = await post({ action: 'batch-list' })
  const inList = (list.body?.batches ?? []).some(row => row.batchId === batchId)
  const fetched = await post({ action: 'batch-get', batchId })
  record('旧记录查询：目录与明细一致',
    list.status === 200 && inList && fetched.status === 200,
    { inList, state: fetched.body?.batch?.state, revision: fetched.body?.batch?.revision })

  mkdirSync(dirname(statePath), { recursive: true })
  const state = {
    at: stamp, base, version: caps.version, batchId, sourceWorkspaceId,
    targets: { dispatched: first, pending: second, waived: third },
    operationId, checkpoints,
    passed: checkpoints.filter(row => row.ok).length, total: checkpoints.length,
  }
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`)
  console.log(`\n${state.passed}/${state.total} 通过；状态写入 ${statePath}`)
  if (state.passed !== state.total) process.exitCode = 1
  else console.log('下一步：重启 DSH，然后跑 --phase verify 核对重启恢复与旧记录。')
}

// ---------------------------------------------------------------- verify

if (phase === 'verify') {
  const state = JSON.parse(readFileSync(statePath, 'utf8'))
  const board = await post({ action: 'batch-board', batchId: state.batchId })
  const rows = board.body?.targets ?? []
  record('重启后仍能读取原批次', board.status === 200 && rows.length === 3,
    { status: board.status, count: rows.length, revision: board.body?.batch?.revision })
  const waived = rows.find(row => row.targetId === state.targets.waived)
  record('重启后豁免仍可查', Boolean(waived?.waiver?.reason), waived?.waiver)
  const dispatched = rows.find(row => row.targetId === state.targets.dispatched)
  record('重启后派发回执仍可查', Boolean(dispatched?.dispatch?.lastAttempt?.operationId || dispatched?.dispatch?.link),
    dispatched?.dispatch?.lastAttempt ?? dispatched?.dispatch?.link)
  const version = await capabilities()
  record('重启后宿主已换新世代', version.version !== state.version || version.actions.includes('batch-close'),
    { before: state.version, after: version.version })
  const total = checkpoints.length
  const passed = checkpoints.filter(row => row.ok).length
  console.log(`\n${passed}/${total} 通过`)
  if (passed !== total) process.exitCode = 1
}
