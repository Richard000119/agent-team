// P0-2 真实批次演示。
//
// 真实的部分：批次 SQLite 存储、目标快照（真实 workspaces.json + 真实 roots.sqlite3）、
// 预留事务与 operationId、既有 manager-store 的真实 Command 生命周期、按原 operationId
// 的查证、对象级授权过滤、历史补关联只记引用。
//
// 演示注入的部分：宿主投递边界。进程内没有宿主会话控制器，跨工作区的真实投递属
// 总指挥/owner 权限范围，因此宿主回执由注入器产生，并在输出里逐条标注。
//
// 用法：node scripts/batch-demo.mjs <控制根> <演示控制根>
//   控制根     真实工作区根（读 workspaces.json 与 roots.sqlite3）
//   演示控制根 演示用的批次存储根（写 .agent-team-manager/batch-traceability/）

import { readFileSync, mkdirSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { createHash } from 'node:crypto'

import { createBatchStore } from '../src/batch-store.js'
import { createBatchService } from '../src/batch-service.js'
import { createBatchApi } from '../src/batch-api.js'
import { managerStore } from '../src/manager-store.js'
import { createSessionRootStore } from '../src/session-root-store.js'
import { validateDispatchInput } from '../src/task-dispatch-service.js'

const [, , controlRootArg, demoRootArg] = process.argv
if (!controlRootArg || !demoRootArg) {
  console.error('用法：node scripts/batch-demo.mjs <控制根> <演示控制根>')
  process.exit(2)
}
const controlRoot = controlRootArg
const demoRoot = demoRootArg
const TARGET_IDS = [
  '24730db3-5382-4239-b570-8ab946ad1bd5',
  'aa384f0b-1d9e-4997-b547-7069b9f56a07',
  'cb85e969-59e2-439c-967d-0bb3e7a982ea',
]

const line = (tag, payload) => console.log(`${tag} ${typeof payload === 'string' ? payload : JSON.stringify(payload)}`)
const sha256 = value => createHash('sha256').update(value).digest('hex')

// ---------------------------------------------------------------- 真实只读快照
const registry = JSON.parse(readFileSync(join(controlRoot, '.agent-team-manager', 'workspaces.json'), 'utf8'))
const registryRows = new Map(registry.workspaces.map(row => [row.workspaceId, row]))
const roots = createSessionRootStore({ root: controlRoot, readOnly: true })
const bindings = roots.listBindings()
const commanderOf = workspaceId => bindings.find(row => row.slot === 'project-commander' && row.workspaceId === workspaceId) ?? null
roots.close()

line('STEP 0 读取真实注册表与真实绑定', {
  registryUpdatedAt: registry.updatedAt,
  registeredWorkspaces: registry.workspaces.length,
  bindings: bindings.length,
})
for (const id of TARGET_IDS) {
  const row = registryRows.get(id)
  const binding = commanderOf(id)
  line('  目标快照', {
    workspaceId: id,
    canonicalRoot: row?.canonicalRoot ?? null,
    trackerInitialized: row?.initialized ?? null,
    commanderSessionId: binding?.sessionId ?? null,
    commanderBindingId: binding?.bindingId ?? null,
    commanderRevision: binding?.revision ?? null,
  })
}

mkdirSync(join(demoRoot, '.agent-team-manager'), { recursive: true })
const store = createBatchStore({ controlRoot: demoRoot })
// 演示用的既有 Command 存储：真实的 manager-store 实现，但根在演示控制根内，
// 不写入任何其它工作区根目录。
const commands = managerStore(demoRoot)

const dispatchLog = []
const resolveTarget = async workspaceId => {
  const row = registryRows.get(workspaceId)
  if (!row) return null
  const binding = commanderOf(workspaceId)
  return {
    workspaceId,
    displayName: row.canonicalRoot ?? workspaceId,
    commander: binding ? { bindingId: binding.bindingId, revision: binding.revision, sessionId: binding.sessionId } : null,
    bindingState: binding ? 'bound' : 'unbound',
    bindingNote: binding ? null : '目标工作区没有项目指挥绑定',
  }
}

const readCommand = async (workspaceId, operationId) => commands.findCommand(workspaceId, operationId)

/** 投递注入器：先过真实派发白名单，再按目标产生宿主侧结果。 */
async function dispatchAdapter(request) {
  dispatchLog.push({ workspaceId: request.workspaceId, operationId: request.operationId })
  // 真实既有派发服务的输入白名单（真实执行路径）。
  validateDispatchInput('task-dispatch', {
    workspaceId: request.workspaceId, operationId: request.operationId, target: request.target,
    text: request.text, confirmed: true,
  })
  const textHash = sha256(request.text)
  const fingerprint = sha256(`${request.workspaceId}|${request.operationId}|${textHash}`)
  if (request.workspaceId === TARGET_IDS[0]) {
    // 目标 A：宿主已接收并登记了真实 Command，但批次侧在收到回执前中断。
    const reserved = await commands.reserve({
      workspaceId: request.workspaceId, operationId: request.operationId, requestId: request.operationId,
      target: request.target, deliveryTarget: { sessionId: 'host-session' }, text: request.text, textHash, fingerprint,
      taskIdentity: { workspaceId: request.workspaceId }, actor: { kind: 'owner' },
      delivery: { status: 'reserved', accepted: false },
    })
    const command = reserved.command
    await commands.finishDelivery(command.id, {
      status: 'accepted', delivery: { status: 'accepted', accepted: true, receipt: { accepted: true } },
      receipt: { accepted: true, recordedAt: new Date().toISOString(), host: { simulated: true } },
    })
    throw Object.assign(Error('模拟：批次侧在收到宿主回执前中断'), { code: 'DELIVERY_EXCEPTION' })
  }
  if (request.workspaceId === TARGET_IDS[1]) {
    // 目标 B：宿主明确拒绝。
    return { status: 'rejected', accepted: false, failureCode: 'WORKSPACE_FORBIDDEN', failureMessage: '注入：目标工作区明确拒绝接收派发' }
  }
  // 目标 C：登记一条不匹配的领取证据后超时（宿主结果未知）。
  await commands.reserve({
    workspaceId: request.workspaceId, operationId: `${request.operationId}-mismatched`, requestId: `${request.operationId}-mismatched`,
    target: request.target, deliveryTarget: { sessionId: 'host-session-other' }, text: request.text, textHash, fingerprint,
    taskIdentity: { workspaceId: request.workspaceId }, actor: { kind: 'owner' },
    delivery: { status: 'reserved', accepted: false },
  })
  return { status: 'unknown', accepted: false, failureCode: 'DELIVERY_TIMEOUT', failureMessage: '注入：宿主调用超时，结果未知' }
}

const service = createBatchService({ store, resolveTarget, dispatch: dispatchAdapter, readCommand })
const api = createBatchApi({ service, resolveAuth: async (_body, call) => call?.caller ?? { kind: 'owner' } })
const OWNER = { kind: 'owner' }
const call = async (body, caller = OWNER) => {
  const response = await api.handle(body, { caller })
  line(`CALL ${body.action}`, { status: response.status, body: response.body })
  return response
}

const summary = {}

// ------------------------------------------------------------------ 建批次
const created = await call({
  action: 'batch-create', requestId: 'demo-create-1', sourceWorkspaceId: TARGET_IDS[0], title: 'P0-2 真实批次演示',
  targets: TARGET_IDS.map(id => ({ targetId: id, workspaceId: id })),
})
const batchId = created.body.batch.batchId
summary.batchId = batchId

// ------------------------------------------------------------------ 逐目标派发
for (const [index, targetId] of TARGET_IDS.entries()) {
  const current = await api.handle({ action: 'batch-get', batchId }, { caller: OWNER })
  const response = await call({
    action: 'batch-dispatch-target', requestId: `demo-dispatch-${index + 1}`, batchId, targetId,
    expectedRevision: current.body.batch.revision, text: `P0-2 演示派发正文 ${index + 1}`,
  })
  summary[targetId] = { dispatchStatus: response.body.status ?? null, errorCode: response.body.error?.code ?? null, operationId: response.body.operationId ?? null }
}

// ------------------------------------------------------- 中断后按原 operationId 查证
const localTarget = TARGET_IDS[0]
const localOperationId = summary[localTarget].operationId
const reconciled = await call({ action: 'batch-reconcile', operationId: localOperationId })
summary[localTarget].reconcileStatus = reconciled.body.status ?? null
summary[localTarget].reconcileCommandId = reconciled.body.commandId ?? null

// 目标 C：只查证不新发；不匹配的领取证据不得被采纳。
const unknownOperationId = summary[TARGET_IDS[2]].operationId
const reconciledUnknown = await call({ action: 'batch-reconcile', operationId: unknownOperationId })
summary[TARGET_IDS[2]].reconcileStatus = reconciledUnknown.body.status ?? null

// 超时/未知不得作为新发依据。
const current = await api.handle({ action: 'batch-get', batchId }, { caller: OWNER })
const resend = await call({
  action: 'batch-dispatch-target', requestId: 'demo-dispatch-resend', batchId, targetId: TARGET_IDS[2],
  expectedRevision: current.body.batch.revision, text: 'P0-2 演示派发正文 重发',
})
summary.resendAfterUnknown = { status: resend.status, code: resend.body.error?.code ?? null }

// ------------------------------------------------------------------ 越权查询
const localBinding = commanderOf(TARGET_IDS[0])
const scopedCaller = { kind: 'session', sessionId: localBinding.sessionId, workspaceId: TARGET_IDS[0], slot: 'project-commander' }
const scoped = await api.handle({ action: 'batch-get', batchId }, { caller: scopedCaller })
line('CALL batch-get (项目指挥视角)', { status: scoped.status, visibleTargets: scoped.body.targets?.map(t => t.targetId) ?? [], summary: scoped.body.summary ?? null, totalTargetCount: scoped.body.totalTargetCount ?? null })
summary.scopedVisibleTargets = scoped.body.targets?.map(t => t.targetId) ?? []
summary.scopedTotalTargetCount = scoped.body.totalTargetCount ?? null
const denied = await call({ action: 'batch-reconcile', batchId, targetId: TARGET_IDS[1] }, scopedCaller)
summary.crossScopeReconcile = { status: denied.status, code: denied.body.error?.code ?? null }

// ------------------------------------------------------------------ 历史补关联
// 历史补关联：在尚无投递尝试的批次上补录，只记引用，不触发派发。
const attachBatch = await call({
  action: 'batch-create', requestId: 'demo-create-2', sourceWorkspaceId: TARGET_IDS[0],
  title: 'P0-2 真实批次演示（历史补关联）', targets: TARGET_IDS.map(id => ({ targetId: id, workspaceId: id })),
})
const attach = await call({
  action: 'batch-attach-dispatch', requestId: 'demo-attach-1', batchId: attachBatch.body.batch.batchId,
  targetId: TARGET_IDS[1], workspaceId: TARGET_IDS[1], operationId: 'legacy-operation-0001',
  originalRequestId: 'legacy-request-0001', reason: '补录历史派发引用',
})
summary.attach = { status: attach.status, dispatched: attach.body.dispatched ?? null, linkId: attach.body.link?.linkId ?? null }
// 同一条历史派发已归其它批次 -> 拒绝
const attachCross = await call({
  action: 'batch-attach-dispatch', requestId: 'demo-attach-2', batchId, targetId: TARGET_IDS[1],
  workspaceId: TARGET_IDS[1], operationId: 'legacy-operation-0001', reason: '重复归属尝试',
})
summary.attachCrossBatch = { status: attachCross.status, code: attachCross.body.error?.code ?? null }

// ------------------------------------------------------------------ 最终状态
const final = await api.handle({ action: 'batch-get', batchId }, { caller: OWNER })
summary.finalSummary = final.body.summary
summary.dispatchCalls = dispatchLog.length
summary.dispatchLog = dispatchLog
summary.finalTargets = final.body.targets.map(target => ({
  targetId: target.targetId, workspaceId: target.workspaceId,
  commanderBindingId: target.commanderBindingId, commanderRevision: target.commanderRevision,
  attempts: target.dispatch.map(attempt => ({ attemptNo: attempt.attemptNo, operationId: attempt.operationId, status: attempt.status, errorCode: attempt.errorCode, commandId: attempt.commandId })),
  link: target.link ? { operationId: target.link.operationId, source: target.link.source } : null,
}))
line('FINAL 批次汇总', summary.finalSummary)
line('FINAL 投递次数', summary.dispatchCalls)

const tables = store.open().prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map(row => row.name)
const counts = {}
for (const table of tables) counts[table] = store.open().prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n
line('FINAL 批次存储计数', counts)
summary.storeCounts = counts
summary.storeFile = store.path

writeFileSync(join(demoRoot, 'demo-summary.json'), JSON.stringify(summary, null, 2), 'utf8')
line('SUMMARY_JSON', JSON.stringify(summary))
store.close()
