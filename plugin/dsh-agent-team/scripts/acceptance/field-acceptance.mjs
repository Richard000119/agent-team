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

const errorCode = response => response.body?.error?.code ?? null

async function capabilities() {
  const out = await client.call('/api/agent-team')
  const json = out.json ?? {}
  return { status: out.status, version: json.version ?? null, batch: json.batch ?? null, actions: json.batch?.actions ?? [] }
}

/**
 * 合并写：seed 留的 preRestart 不能被 run 覆盖掉，否则 verify 查不到重启前的记录。
 * checkpoints 跨阶段累加，同时记录每次运行的 passed/total，报告引用「本轮 12/12」时不会和文件里的累计数打架。
 */
function writeState(extra) {
  mkdirSync(dirname(statePath), { recursive: true })
  let previous = {}
  try {
    previous = JSON.parse(readFileSync(statePath, 'utf8'))
  } catch { previous = {} }
  const runPassed = checkpoints.filter(row => row.ok).length
  const offset = Array.isArray(previous.checkpoints) ? previous.checkpoints.length : 0
  const source = checkpoints.length === 0 ? 'none' : `checkpoints ${offset + 1}-${offset + checkpoints.length}`
  const phaseRuns = [...(Array.isArray(previous.phaseRuns) ? previous.phaseRuns : [])]
  phaseRuns.push({ phase, at: new Date().toISOString(), base, passed: runPassed, total: checkpoints.length, source })
  const state = {
    ...previous,
    ...extra,
    checkpoints: [...(Array.isArray(previous.checkpoints) ? previous.checkpoints : []), ...checkpoints],
    phaseRuns,
    total: (Array.isArray(previous.checkpoints) ? previous.checkpoints.length : 0) + checkpoints.length,
  }
  state.passed = state.checkpoints.filter(row => row.ok).length
  writeFileSync(statePath, `${JSON.stringify(state, null, 2)}\n`)
  return { ...state, passed: runPassed, total: checkpoints.length }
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

// ---------------------------------------------------------------- seed

// seed 在重启之前跑：用旧世代建一个批次，留下投递回执。
// 重启之后 verify 再来读它，才有「重启恢复 + 旧记录可查」的真实证据。
if (phase === 'seed') {
  const caps = await capabilities()
  const { sourceWorkspaceId, others } = await discover()
  const picked = others.slice(0, 3)
  record('三个候选目标工作区', picked.length === 3, picked.map(row => ({ id: row.workspaceId, title: row.displayName })))

  const stamp = new Date().toISOString()
  const created = await post({
    action: 'batch-create', requestId: `fa-seed-${stamp}`, sourceWorkspaceId,
    title: `重启前留底 ${stamp}`,
    targets: picked.map(row => ({ targetId: row.workspaceId, workspaceId: row.workspaceId, displayName: row.displayName })),
  })
  const batchId = created.body?.batch?.batchId
  record('重启前建批次', created.status === 200 && Boolean(batchId), { status: created.status, batchId, error: created.body?.error })

  const attemptLog = []
  let dispatchedTarget = null
  let operationId = null
  if (batchId) {
    for (const row of picked) {
      if (dispatchedTarget) break
      const response = await post({
        action: 'batch-dispatch-target', requestId: `fa-seed-dispatch-${stamp}-${row.workspaceId.slice(0, 8)}`,
        batchId, targetId: row.workspaceId, expectedRevision: created.body.batch.revision,
        text: ['# 重启前留底派发', '', `目标：留一条真实回执，重启后再读（${stamp}）。`].join('\n'),
      })
      operationId = response.body?.attempt?.operationId ?? response.body?.dispatch?.operationId ?? operationId
      attemptLog.push({ targetId: row.workspaceId, status: response.status, code: errorCode(response) })
      if (response.status === 200) dispatchedTarget = row.workspaceId
    }
  }
  record('重启前留下真实投递回执', Boolean(dispatchedTarget), { dispatchedTarget, operationId, attempts: attemptLog })

  const state = writeState({
    at: stamp, base, version: caps.version, sourceWorkspaceId,
    preRestart: { batchId, targets: picked.map(row => row.workspaceId), dispatched: dispatchedTarget, operationId, attemptLog,
      version: caps.version, actionCount: caps.actions.length },
  })
  console.log(`\n${state.passed}/${state.total} 通过；种子批次 ${batchId} 写入 ${statePath}`)
  if (!batchId) process.exitCode = 1
}

// ---------------------------------------------------------------- run

/** 从宿主的项目清单取候选目标：排除源工作区与停用工作区，优先有项目指挥的。 */
async function discover() {
  const overview = await post({ action: 'overview' })
  const projects = overview.body?.projects ?? []
  const cwd = process.cwd().toLowerCase()
  // 驱动脚本通常在 <项目>/plugin/dsh-agent-team 下跑，项目路径是 cwd 的祖先，所以按前缀匹配。
  const here = projects.find(row => {
    const path = String(row.path ?? '').toLowerCase().replace(/[\\/]+$/, '')
    if (!path) return false
    return cwd === path || cwd.startsWith(path + '\\') || cwd.startsWith(path + '/')
  }) ?? null
  const sourceWorkspaceId = arg('source', here?.id ?? null)
  if (!sourceWorkspaceId) throw new Error('overview 没有返回工作区，请用 --source 指定')

  const collab = await post({ action: 'collab-status', workspaceId: sourceWorkspaceId })
  const rows = collab.body?.rows ?? []
  const commanderOf = new Map(rows.map(row => [row.workspaceId, row.projectCommander ?? row.overallCommander ?? null]))

  const others = projects
    .filter(row => row.id && row.id !== sourceWorkspaceId && row.enabled !== false)
    .map(row => ({
      workspaceId: row.id,
      displayName: row.title ?? row.id,
      path: row.path ?? null,
      commander: commanderOf.get(row.id) ?? null,
    }))
    .sort((left, right) => Number(Boolean(right.commander)) - Number(Boolean(left.commander)))
  return { sourceWorkspaceId, others }
}

if (phase === 'run') {
  const caps = await capabilities()
  const missing = REQUIRED_ACTIONS.filter(action => !caps.actions.includes(action))
  if (!record('preflight: 宿主已装本仓库能力', missing.length === 0, { version: caps.version, missing })) {
    console.log('先重启 DSH 让新安装世代生效，再跑 run。')
    process.exit(3)
  }

  const { sourceWorkspaceId, others } = await discover()
  const picked = others.slice(0, 3)
  if (!record('三个候选目标工作区', picked.length === 3, picked.map(row => ({ id: row.workspaceId, title: row.displayName, commander: Boolean(row.commander) })))) {
    process.exit(2)
  }

  const stamp = new Date().toISOString()
  const created = await post({
    action: 'batch-create', requestId: `fa-create-${stamp}`, sourceWorkspaceId,
    title: `现场验收 ${stamp}`,
    targets: picked.map(row => ({ targetId: row.workspaceId, workspaceId: row.workspaceId, displayName: row.displayName })),
  })
  const batchId = created.body?.batch?.batchId
  if (!record('batch-create 建三目标批次', created.status === 200 && Boolean(batchId), { status: created.status, batchId, error: created.body?.error })) {
    process.exit(2)
  }
  let revision = created.body.batch.revision

  // 真实下发：按候选顺序尝试，直到有一个工作区真的收下指令。
  const attemptLog = []
  let dispatchedTarget = null
  let operationId = null
  let dispatchFailure = null
  for (const row of picked) {
    if (dispatchedTarget) break
    const response = await post({
      action: 'batch-dispatch-target', requestId: `fa-dispatch-${stamp}-${row.workspaceId.slice(0, 8)}`,
      batchId, targetId: row.workspaceId, expectedRevision: revision,
      text: [
        '# 现场验收派发',
        '',
        `目标：确认批次链路在真实宿主上可追溯（${stamp}）。`,
        '验收：产出 artifacts/<task-id>/submissions/<submission-id>/deliverables/ 下的说明与 evidence 证据。',
      ].join('\n'),
    })
    const code = errorCode(response)
    operationId = response.body?.attempt?.operationId ?? response.body?.dispatch?.operationId ?? operationId
    attemptLog.push({ targetId: row.workspaceId, title: row.displayName, status: response.status, code })
    if (response.status === 200) {
      dispatchedTarget = row.workspaceId
      revision = response.body?.revision ?? revision
    } else if (code === 'ATTEMPT_UNSETTLED') {
      dispatchFailure = code
    } else {
      dispatchFailure = code
    }
  }
  record('batch-dispatch-target 真实回执', Boolean(dispatchedTarget), { dispatchedTarget, operationId, attempts: attemptLog, lastCode: dispatchFailure })

  // 看板：三个目标的状态与角色提示必须区分开。
  const board = await post({ action: 'batch-board', batchId })
  const rows = board.body?.targets ?? []
  record('batch-board 三目标可见', board.status === 200 && rows.length === 3, { count: rows.length, scope: board.body?.scope })
  const rowOf = targetId => rows.find(row => row.targetId === targetId) ?? null
  const firstRow = dispatchedTarget ? rowOf(dispatchedTarget) : null
  record('已派发目标的状态来自权威来源',
    Boolean(firstRow) && ['accepted', 'unknown', 'reserved', 'dispatched', 'pending'].includes(firstRow.dispatch?.status),
    firstRow?.dispatch)
  const pendingRow = rows.find(row => row.targetId !== dispatchedTarget) ?? null
  record('未下发目标显示待派发提示',
    Boolean(pendingRow) && (pendingRow.guide?.action === 'batch-dispatch-target' || pendingRow.dispatch?.status === 'pending'),
    { targetId: pendingRow?.targetId, action: pendingRow?.guide?.action, status: pendingRow?.dispatch?.status })
  const waiveTarget = rows
    .map(row => row.targetId)
    .filter(targetId => targetId !== dispatchedTarget)
    .at(-1) ?? null

  // 显式豁免：记录理由/主体/时间；投递未知时保留查证事项。
  const waived = waiveTarget
    ? await post({
      action: 'batch-waive-target', requestId: `fa-waive-${stamp}`, batchId, targetId: waiveTarget,
      expectedRevision: board.body?.batch?.revision ?? revision,
      reason: '现场验收：该目标本轮不派发，显式豁免以核对关批守卫与提示',
    })
    : { status: 0, body: {} }
  record('batch-waive-target 记录豁免', waived.status === 200,
    { targetId: waiveTarget, status: waived.status, waiver: waived.body?.waiver, error: waived.body?.error })

  const afterWaive = await post({ action: 'batch-board', batchId })
  const waivedRow = (afterWaive.body?.targets ?? []).find(row => row.targetId === waiveTarget) ?? null
  record('豁免在看板上可见且有下一步提示',
    Boolean(waivedRow?.waiver) && waivedRow?.guide?.action === 'batch-close',
    { waiver: waivedRow?.waiver, action: waivedRow?.guide?.action })

  // 关批守卫：还有目标没回报，关批必须被拒并说明原因。
  const currentRevision = afterWaive.body?.batch?.revision ?? revision
  const premature = await post({
    action: 'batch-close', requestId: `fa-close-early-${stamp}`, batchId, expectedRevision: currentRevision,
  })
  record('关批守卫：未回报目标被拒绝并给出原因',
    premature.status === 409 && ['CLOSE_UNSETTLED', 'ATTEMPT_UNSETTLED'].includes(errorCode(premature)),
    { status: premature.status, code: errorCode(premature), message: premature.body?.error?.message })

  // 独立审核守卫：同一主体键不能自审。
  const selfReview = await post({
    action: 'task-review', requestId: `fa-review-${stamp}`, batchId, targetId: dispatchedTarget ?? picked[0].workspaceId,
    expectedRevision: currentRevision, submissionId: 'sub-none', decision: 'approved', feedback: '现场验收自审探测',
  })
  // 这里走到的是「还没有提交」的分支，只能证明审核入口被挡住；真正的自审判定（同一主体键）
  // 需要一条已存在的提交，由 test/batch-delivery.test.js 与 test/batch-waive-close.test.js 覆盖。
  record('审核入口守卫：无提交时审核被挡',
    ['SELF_REVIEW_FORBIDDEN', 'SUBMISSION_NOT_FOUND'].includes(errorCode(selfReview)),
    { status: selfReview.status, code: errorCode(selfReview), note: '自审同主体判定见单测' })

  // 旧记录查询：批次目录与单批次读取落到同一条记录。
  const list = await post({ action: 'batch-list' })
  const inList = (list.body?.batches ?? []).some(row => row.batchId === batchId)
  const fetched = await post({ action: 'batch-get', batchId })
  record('旧记录查询：目录与明细一致',
    list.status === 200 && inList && fetched.status === 200,
    { inList, state: fetched.body?.batch?.state, revision: fetched.body?.batch?.revision })

  const state = writeState({
    at: stamp, base, version: caps.version, batchId, sourceWorkspaceId,
    targets: { dispatched: dispatchedTarget, waived: waiveTarget, all: picked.map(row => row.workspaceId) },
    operationId, attemptLog,
    board: rows.map(row => ({ targetId: row.targetId, dispatch: row.dispatch?.status, delivery: row.delivery?.state, waiver: Boolean(row.waiver), guide: row.guide?.action })),
  })
  console.log(`\n${state.passed}/${state.total} 通过；状态写入 ${statePath}`)
  if (state.passed !== state.total) process.exitCode = 1
  else console.log('下一步：重启 DSH，然后跑 --phase verify 核对重启恢复与旧记录。')
}

// ---------------------------------------------------------------- verify

if (phase === 'verify') {
  const state = JSON.parse(readFileSync(statePath, 'utf8'))

  // 重启前就存在的批次：用老世代建的记录，重启后还能查，才是「重启恢复 + 旧记录」。
  const seeded = state.preRestart?.batchId ? state.preRestart : null
  if (seeded) {
    const old = await post({ action: 'batch-get', batchId: seeded.batchId })
    const oldTargets = old.body?.batch?.targets ?? old.body?.targets ?? []
    record('重启后仍能读取重启前的批次', old.status === 200 && oldTargets.length === seeded.targets.length,
      { batchId: seeded.batchId, status: old.status, count: oldTargets.length, revision: old.body?.batch?.revision })
    const oldRow = oldTargets.find(row => row.targetId === seeded.dispatched) ?? null
    // batch-get 的 dispatch 是尝试数组；batch-board 的 dispatch 才是带 lastAttempt 的对象。
    const oldAttempts = Array.isArray(oldRow?.dispatch) ? oldRow.dispatch : []
    const oldAttempt = oldAttempts.at(-1) ?? oldRow?.link ?? null
    record('重启前的真实投递回执仍在', Boolean(oldAttempt),
      { targetId: seeded.dispatched, attempt: oldAttempt, attemptCount: oldAttempts.length, expectedOperationId: seeded.operationId })
    const list = await post({ action: 'batch-list' })
    const listed = (list.body?.batches ?? []).find(row => row.batchId === seeded.batchId) ?? null
    record('旧记录出现在批次目录里', list.status === 200 && Boolean(listed), listed ?? { status: list.status })
  } else {
    record('重启前留底批次存在', false, 'field-run.json 里没有 preRestart，先跑 --phase seed')
  }

  const board = await post({ action: 'batch-board', batchId: state.batchId })
  const rows = board.body?.targets ?? []
  record('重启后仍能读取原批次', board.status === 200 && rows.length === 3,
    { status: board.status, count: rows.length, revision: board.body?.batch?.revision })
  const waived = rows.find(row => row.targetId === state.targets.waived) ?? null
  record('重启后豁免仍可查', Boolean(waived?.waiver?.reason), waived?.waiver)
  const dispatched = rows.find(row => row.targetId === state.targets.dispatched) ?? null
  record('重启后派发回执仍可查', Boolean(dispatched?.dispatch?.lastAttempt?.operationId || dispatched?.dispatch?.link),
    dispatched?.dispatch?.lastAttempt ?? dispatched?.dispatch?.link)
  const caps = await capabilities()
  // 换代对比必须落在「重启前」那次记录上；拿 run 阶段写的 version 跟当前比是自证同一件事。
  const before = state.preRestart?.version ?? null
  const beforeActions = state.preRestart?.actionCount ?? null
  record('重启后宿主动作集扩到本仓库交付的全集', beforeActions === null || caps.actions.length > beforeActions,
    { before: { version: before, actions: beforeActions }, after: { version: caps.version, actions: caps.actions.length } })
  const verified = { ...state, verifyCheckpoints: checkpoints, verifiedAt: new Date().toISOString() }
  writeFileSync(statePath, `${JSON.stringify(verified, null, 2)}\n`)
  const passed = checkpoints.filter(row => row.ok).length
  console.log(`\n${passed}/${checkpoints.length} 通过`)
  if (passed !== checkpoints.length) process.exitCode = 1
}
