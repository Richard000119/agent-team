// 现场验收链路（AC④）：建批 → 真实下发 → （接单由工具完成）→ 提交 → 审核 → 回报 → 关批。
// 所有调用都走真实宿主路由，用与页面相同的 cookie。
import { hostClient } from '../gui-api-probe.mjs'

const base = process.env.DSH_WEB_URL ?? 'http://127.0.0.1:57944'
const c = hostClient(base)
const stamp = new Date().toISOString().replace(/[:.]/g, '-')

export const call = async (action, payload = {}) => {
  const response = await c.call('/api/agent-team', {
    method: 'POST',
    body: JSON.stringify({ action, ...payload }),
  })
  const body = response.json ?? (() => { try { return JSON.parse(response.text) } catch { return null } })()
  return { status: response.status, body: body ?? response.text }
}

const SOURCE = '95fc8c0e-60ab-4edc-8b66-ac265ac27e9a'
const TARGET = '92ab26c6-5281-4d56-9cb8-3247acdde1db'

const created = await call('batch-create', {
  requestId: `fa-chain-create-${stamp}`,
  sourceWorkspaceId: SOURCE,
  title: `现场验收链路 ${stamp}`,
  targets: [{ targetId: TARGET, workspaceId: TARGET, displayName: 'agent-team' }],
})
console.log('create', created.status, JSON.stringify(created.body).slice(0, 300))
const batchId = created.body?.batch?.batchId ?? created.body?.batchId
if (!batchId) process.exit(1)

const dispatched = await call('batch-dispatch-target', {
  requestId: `fa-chain-dispatch-${stamp}`,
  batchId,
  targetId: TARGET,
  expectedRevision: 1,
  text: [
    `# 现场验收任务（${stamp}）`,
    '',
    '这是批次可追踪性的真实链路验收：用本批次的这条指令验证 接单→提交→独立审核→回报→关批。',
    '',
    '- 只读与写入范围：projects/workbench-acceptance。',
    '- 交付物：一份说明文件，写清你做了什么、证据在哪。',
  ].join('\n'),
})
console.log('dispatch', dispatched.status, JSON.stringify(dispatched.body).slice(0, 300))

console.log(JSON.stringify({ batchId, stamp, targetId: TARGET, source: SOURCE }))
