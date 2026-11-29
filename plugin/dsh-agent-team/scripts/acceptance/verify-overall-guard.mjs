// 重启后自证：全局指挥官按「未设置」处理、目标行带指挥状态、batch-get 带 closeDecision。
// 只读，不改任何状态。
import { hostClient } from '../gui-api-probe.mjs'

const base = process.argv.includes('--base')
  ? process.argv[process.argv.indexOf('--base') + 1]
  : (process.env.DSH_WEB_URL ?? 'http://127.0.0.1:58954')

const c = hostClient(base)
const post = async body => {
  const r = await c.call('/api/agent-team', { method: 'POST', body: JSON.stringify(body) })
  const payload = r.json?.data ?? r.json
  return { status: r.status, payload }
}

const checks = []
const check = (name, ok, detail) => {
  checks.push({ name, ok: Boolean(ok), detail })
  console.log(`${ok ? 'PASS' : 'FAIL'} ${name}${detail === undefined ? '' : ' :: ' + JSON.stringify(detail)}`)
}

const meta = await c.call('/api/agent-team', { method: 'GET' })
check('agent-team 版本', meta.status === 200, { status: meta.status, version: meta.json?.version })

const rowsResult = await post({ action: 'collab-status', workspaceId: '92ab26c6-5281-4d56-9cb8-3247acdde1db' })
const rows = rowsResult.payload?.rows ?? []
check('collab-status 行数', rowsResult.status === 200 && rows.length > 0, { status: rowsResult.status, rows: rows.length })
check('每行都带 overallState', rows.length > 0 && rows.every(row => typeof row.overallState === 'string'), {
  states: [...new Set(rows.map(row => row.overallState))],
})
check('没有真实会话时不冒充已设置', rows.every(row => row.overallCommander === null) && rows.every(row => row.station !== true), {
  overall: rows.filter(row => row.overallCommander).map(row => row.workspaceId),
  stations: rows.filter(row => row.station).map(row => row.workspaceId),
})

const board = await post({ action: 'batch-board', batchId: 'c5db14d8-70cd-4b3c-a486-1b4d6c41d3df' })
const targets = board.payload?.targets ?? []
check('batch-board 三目标', board.status === 200 && targets.length === 3, { status: board.status, targets: targets.length })
check('目标行带指挥状态', targets.every(target => 'commander' in target), {
  commanders: targets.map(target => ({ targetId: target.targetId, commander: target.commander?.sessionId ?? null })),
})
// 未绑定项目指挥时不得还提示“去下发”：要么给出先绑定的提示，要么是豁免/对账这类别的权威状态。
check('无指挥的目标不会误导去下发', targets.every(target => {
  if (target.commander) return true
  if (target.guide?.action !== 'batch-dispatch-target') return true
  return target.guide?.nextStep?.includes('ROLE_NOT_BOUND') || target.guide?.nextStep?.includes('绑定')
}), {
  guides: targets.map(target => ({
    targetId: target.targetId,
    commander: target.commander?.sessionId ?? null,
    action: target.guide?.action ?? null,
    title: target.guide?.title ?? null,
  })),
})

const got = await post({ action: 'batch-get', batchId: '7296359b-4825-439f-b8e4-87045800cda9' })
check('batch-get 回传 closeDecision', got.status === 200 && Boolean(got.payload?.batch?.closeDecision),
  { closedAt: got.payload?.batch?.closeDecision?.closedAt ?? null, basisHash: got.payload?.batch?.closeDecision?.basisHash ?? null })

const passed = checks.filter(item => item.ok).length
console.log(`\n${passed}/${checks.length} PASS`)
process.exitCode = passed === checks.length ? 0 : 1
