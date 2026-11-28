import { existsSync } from 'node:fs'
import { BATCH_SCHEMA_VERSION } from './batch-store.js'
import { createHash, randomUUID } from 'node:crypto'

// 批次可追踪性契约（docs/batch-traceability-contract.md）的批次动作。

const fail = (code, status = 400, message = code, extra = {}) => {
  throw Object.assign(Error(message), { code, status, ...extra })
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const text = (value, max = 4000) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('INVALID_FIELD')
  return value
}
const identifier = (value, max = 200) => {
  if (typeof value !== 'string' || !value.trim() || value.length > max) fail('INVALID_FIELD')
  return value
}

/** 规范化指纹：键排序、排除展示名称与服务端时间（契约 §5.1）。 */
function canonical(value) {
  if (value === null || typeof value !== 'object') return JSON.stringify(value ?? null)
  if (Array.isArray(value)) return `[${value.map(canonical).join(',')}]`
  const keys = Object.keys(value).filter(key => value[key] !== undefined).sort()
  return `{${keys.map(key => `${JSON.stringify(key)}:${canonical(value[key])}`).join(',')}}`
}
const fingerprintOf = value => createHash('sha256').update(canonical(value)).digest('hex')

const sha256 = value => createHash('sha256').update(value).digest('hex')

const ACTIONS = ['batch-create', 'batch-dispatch-target', 'batch-get', 'batch-reconcile', 'batch-attach-dispatch', 'batch-accept-target', 'batch-accept-reconcile']

/**
 * 批次服务。
 *
 * 端口（全部由宿主注入，服务不自己解析目录、不自己读宿主）：
 *  - store        批次 SQLite 存储（batch-store.js）
 *  - resolveTarget(workspaceId) 目标解析：工作区展示名 + 当前项目指挥绑定
 *  - resolveCaller(sessionId)  会话主体解析：{sessionId, workspaceId, slot, scope}
 *  - dispatch({...})            调用既有派发服务
 *  - readCommand(workspaceId, operationId)  既有 Command 存储的只读查证
 */
export function createBatchService({
  store,
  resolveTarget,
  resolveCaller = async () => null,
  dispatch,
  readCommand = async () => null,
  resolveAcceptanceTask,
  readClaim = async () => null,
  now = () => new Date().toISOString(),
  uuid = () => randomUUID(),
} = {}) {
  if (!store) throw Error('批次服务缺少存储')

  const subjectOf = auth => {
    if (!auth) return 'anonymous'
    if (auth.kind === 'owner') return auth.subject ?? 'owner'
    return auth.subject ?? `session:${auth.sessionId ?? 'unknown'}`
  }

  /** 对象级授权范围（契约 §4 末段）。 */
  function scopeOf(auth) {
    if (auth?.kind === 'owner') {
      return { all: true, workspaceIds: null, canManage: true, canAttach: true, scope: 'owner' }
    }
    if (auth?.slot === 'overall-commander') {
      return { all: true, workspaceIds: null, canManage: true, canAttach: false, scope: 'overall-commander' }
    }
    if (auth?.slot === 'project-commander') {
      return { all: false, workspaceIds: new Set([auth.workspaceId]), canManage: false, canAttach: false, scope: 'project-commander' }
    }
    return { all: false, workspaceIds: new Set(), canManage: false, canAttach: false, scope: 'none' }
  }

  const visible = (scope, target) => scope.all || scope.workspaceIds.has(target.workspaceId)

  function assertManage(scope, action) {
    if (!scope.canManage) fail('MANAGEMENT_FORBIDDEN', 403, `${action} 需要 owner 或当前总指挥`)
  }

  function audit(entry) {
    store.insertAudit({
      eventId: uuid(), batchId: entry.batchId ?? null, targetId: entry.targetId ?? null,
      action: entry.action, subject: entry.subject, requestId: entry.requestId ?? null,
      stage: entry.stage ?? null, detail: entry.detail ?? null, at: now(),
    })
  }

  // ---------------------------------------------------------------- 建批次
  async function batchCreate(auth, input) {
    const scope = scopeOf(auth)
    assertManage(scope, 'batch-create')
    const requestId = identifier(input.requestId)
    const sourceWorkspaceId = identifier(input.sourceWorkspaceId)
    const title = text(input.title, 200)
    if (!Array.isArray(input.targets) || input.targets.length === 0) fail('INVALID_FIELD')
    if (input.targets.length > 64) fail('INVALID_FIELD')

    // 目标名单来自候选工作区清单；服务端复核每个目标是否可解析。
    const resolved = []
    const seen = new Set()
    for (const entry of input.targets) {
      if (!object(entry)) fail('INVALID_FIELD')
      const targetId = identifier(entry.targetId)
      const workspaceId = identifier(entry.workspaceId ?? entry.targetId)
      if (seen.has(targetId)) fail('INVALID_FIELD')
      seen.add(targetId)
      const target = await resolveTarget(workspaceId)
      if (!target) fail('TARGET_NOT_FOUND', 404, '批次目标不是已注册工作区')
      resolved.push({ targetId, workspaceId, target })
    }

    const fingerprint = fingerprintOf({
      action: 'batch-create',
      sourceWorkspaceId,
      title,
      targets: resolved.map(row => ({ targetId: row.targetId, workspaceId: row.workspaceId })),
    })
    const subject = subjectOf(auth)
    const existing = store.getOperation('batch-create', requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) {
        // 指纹、作用范围或主体冲突时拒绝，且不泄露原操作内容。
        fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于不同的批次创建意图')
      }
      const batch = store.getBatch(existing.batchId)
      return { replayed: true, ...describeBatch(batch, scope, null) }
    }

    const created = now()
    const batchId = uuid()
    store.tx(() => {
      store.insertBatch({
        batchId, schemaVersion: 1, title, sourceWorkspaceId,
        creatorSubject: subject, creatorKind: auth?.kind === 'owner' ? 'owner' : (auth?.slot ?? 'session'),
        createdAt: created, revision: 1, state: 'open',
      })
      for (const row of resolved) {
        store.insertTarget({
          batchId, targetId: row.targetId, workspaceId: row.workspaceId,
          displayName: row.target.displayName ?? null,
          commanderBindingId: row.target.commander?.bindingId ?? null,
          commanderRevision: row.target.commander?.revision ?? null,
          bindingState: row.target.commander ? 'bound' : 'unbound',
          bindingNote: row.target.commander ? null : (row.target.bindingNote ?? '目标工作区没有项目指挥绑定'),
          createdAt: created,
        })
      }
      store.insertOperation({
        action: 'batch-create', requestId, subject, fingerprint, batchId, targetId: null,
        stage: 'committed', resultRef: batchId, createdAt: created, updatedAt: created,
      })
      audit({ batchId, action: 'batch-create', subject, requestId, stage: 'committed', detail: { targets: resolved.map(row => row.targetId) } })
    })
    const batch = store.getBatch(batchId)
    return { replayed: false, ...describeBatch(batch, scope, null) }
  }

  // ------------------------------------------------------------ 逐目标派发
  async function batchDispatchTarget(auth, input) {
    const scope = scopeOf(auth)
    assertManage(scope, 'batch-dispatch-target')
    const requestId = identifier(input.requestId)
    const batchId = identifier(input.batchId)
    const targetId = identifier(input.targetId)
    const body = text(input.text, 30000)
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) fail('INVALID_FIELD')

    const fingerprint = fingerprintOf({ action: 'batch-dispatch-target', batchId, targetId, expectedRevision: input.expectedRevision, text: body })
    const subject = subjectOf(auth)
    const existing = store.getOperation('batch-dispatch-target', requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) {
        fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于不同的派发意图')
      }
      const attempt = store.listAttempts(existing.batchId, existing.targetId)
        .find(row => row.operationId === existing.resultRef) ?? null
      return { replayed: true, ...describeAttempt(attempt, scope) }
    }

    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    if (batch.state !== 'open') fail('BATCH_CLOSED', 409, '批次已关闭，只允许对账与读取')
    if (batch.schemaVersion > 1) fail('SCHEMA_UNSUPPORTED', 409, '批次版本高于当前支持版本')
    if (batch.revision !== input.expectedRevision) {
      fail('REVISION_MISMATCH', 409, '批次修订号与预期不一致', { currentRevision: batch.revision })
    }
    const target = store.getTarget(batchId, targetId)
    if (!target) fail('TARGET_NOT_FOUND', 404)

    // 服务端复核目标的项目指挥绑定与派发资格。
    const live = await resolveTarget(target.workspaceId)
    if (!live) fail('TARGET_NOT_FOUND', 404, '批次目标工作区已不可解析')
    if (!live.commander) fail('ROLE_NOT_BOUND', 409, '目标工作区当前没有项目指挥绑定')
    if (target.commanderBindingId && (live.commander.bindingId !== target.commanderBindingId || live.commander.revision !== target.commanderRevision)) {
      fail('BINDING_STALE', 409, '目标项目指挥绑定已变更，请重新确认后按新绑定发起')
    }

    // 每目标只允许一个未结算投递尝试（契约 §5.2）。
    const unsettled = store.findUnsettledAttempt(batchId, targetId)
    if (unsettled) {
      fail('ATTEMPT_UNSETTLED', 409, '该目标已有未结算的投递尝试；超时或 404 不能作为新发依据，请先按原 operationId 查证', {
        operationId: unsettled.operationId, attemptNo: unsettled.attemptNo, currentRevision: batch.revision,
      })
    }

    // 批次事务里预留 attempt、operationId 与不可变指纹，再调用既有派发服务。
    const stamp = now()
    const attemptNo = store.nextAttemptNo(batchId, targetId)
    const operationId = uuid()
    const reserved = store.tx(() => {
      store.insertAttempt({
        batchId, targetId, attemptNo, workspaceId: target.workspaceId, operationId, fingerprint,
        status: 'reserved', reservedAt: stamp, updatedAt: stamp,
      })
      store.insertOperation({
        action: 'batch-dispatch-target', requestId, subject, fingerprint, batchId, targetId,
        stage: 'reserved', resultRef: operationId, createdAt: stamp, updatedAt: stamp,
      })
      const revision = store.bumpRevision(batchId, stamp)
      audit({ batchId, targetId, action: 'batch-dispatch-target', subject, requestId, stage: 'reserved', detail: { attemptNo, operationId } })
      return revision
    })

    let outcome
    try {
      outcome = await dispatch({
        workspaceId: target.workspaceId, operationId, text: body, requestId,
        target: {
          kind: 'commander',
          bindingId: live.commander.bindingId,
          expectedRevision: live.commander.revision,
        },
      })
    } catch (error) {
      outcome = { status: 'unknown', accepted: false, failureCode: error?.code ?? 'DISPATCH_UNAVAILABLE', failureMessage: error?.message ?? String(error) }
    }
    const status = ['accepted', 'rejected', 'unknown'].includes(outcome?.status) ? outcome.status : 'unknown'
    const settledAt = now()
    store.tx(() => {
      const attempt = store.getAttempt(batchId, targetId, attemptNo)
      store.updateAttempt({
        ...attempt, status,
        commandId: outcome?.commandId ?? null,
        dispatchErrorCode: status === 'rejected' ? (outcome?.failureCode ?? 'DISPATCH_REJECTED') : (status === 'unknown' ? (outcome?.failureCode ?? 'DISPATCH_RESULT_UNKNOWN') : null),
        dispatchErrorMessage: status === 'accepted' ? null : (outcome?.failureMessage ?? outcome?.message ?? null),
        updatedAt: settledAt,
      })
      store.updateOperation({
        action: 'batch-dispatch-target', requestId, stage: status, resultRef: operationId,
        errorCode: status === 'accepted' ? null : (outcome?.failureCode ?? 'DISPATCH_RESULT_UNKNOWN'),
        errorMessage: status === 'accepted' ? null : (outcome?.failureMessage ?? null),
        updatedAt: settledAt,
      })
      store.bumpRevision(batchId, settledAt)
      audit({
        batchId, targetId, action: 'batch-dispatch-target', subject, requestId, stage: status,
        detail: { attemptNo, operationId, failureCode: outcome?.failureCode ?? null },
      })
    })
    const attempt = store.getAttempt(batchId, targetId, attemptNo)
    return { replayed: false, revision: store.getBatch(batchId).revision, reservedRevision: reserved, ...describeAttempt(attempt, scope) }
  }

  // --------------------------------------------------------------- 读取批次
  function describeBatch(batch, scope, requestedTargetId) {
    if (!batch) return null
    const allTargets = store.listTargets(batch.batchId)
    const targets = allTargets.filter(target => visible(scope, target) && (!requestedTargetId || target.targetId === requestedTargetId))
    const attempts = store.listAttempts(batch.batchId)
    const byTarget = new Map()
    for (const attempt of attempts) {
      if (!byTarget.has(attempt.targetId)) byTarget.set(attempt.targetId, [])
      byTarget.get(attempt.targetId).push(attempt)
    }
    const visibleTargetIds = new Set(targets.map(target => target.targetId))
    const summary = { targets: targets.length, dispatched: 0, accepted: 0, rejected: 0, unknown: 0, pending: 0 }
    for (const target of targets) {
      const list = byTarget.get(target.targetId) ?? []
      const last = list[list.length - 1]
      if (!last) { summary.pending += 1; continue }
      if (last.status === 'accepted') summary.accepted += 1
      else if (last.status === 'rejected') summary.rejected += 1
      else if (last.status === 'unknown') summary.unknown += 1
      else summary.pending += 1
      summary.dispatched += 1
    }
    return {
      batch: {
        batchId: batch.batchId, schemaVersion: batch.schemaVersion, title: batch.title,
        sourceWorkspaceId: batch.sourceWorkspaceId, creatorSubject: batch.creatorSubject,
        creatorKind: batch.creatorKind, createdAt: batch.createdAt, revision: batch.revision,
        state: batch.state, closedAt: batch.closedAt,
      },
      scope: scope.scope,
      visibleTargetCount: targets.length,
      // 数量按同一范围过滤：部分可见的调用方不得推断出不可见目标的个数。
      totalTargetCount: scope.all ? allTargets.length : targets.length,
      summary,
      targets: targets.map(target => ({
        targetId: target.targetId, workspaceId: target.workspaceId, displayName: target.displayName,
        commanderBindingId: target.commanderBindingId, commanderRevision: target.commanderRevision,
        bindingState: target.bindingState, bindingNote: target.bindingNote, createdAt: target.createdAt,
        dispatch: (byTarget.get(target.targetId) ?? []).map(attempt => describeAttempt(attempt, scope)),
        link: store.getDispatchLink(batch.batchId, target.targetId),
      })),
      // 不可见目标的标识同样属于目录范围，只对全批可见的主体披露。
      truncatedTargetIds: scope.all ? allTargets.filter(target => !visibleTargetIds.has(target.targetId)).map(target => target.targetId) : [],
    }
  }

  async function batchGet(auth, input) {
    const scope = scopeOf(auth)
    let batch = null
    if (input.batchId) {
      batch = store.getBatch(identifier(input.batchId))
    } else if (input.requestId) {
      const operation = store.getOperation('batch-create', identifier(input.requestId))
      if (!operation) fail('OPERATION_NOT_FOUND', 404)
      batch = store.getBatch(operation.batchId)
    } else {
      fail('INVALID_FIELD')
    }
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    const description = describeBatch(batch, scope, input.targetId ? identifier(input.targetId) : null)
    if (!resolveAcceptanceTask) return description
    for (const target of description.targets) {
      const association = store.getAssociation(batch.batchId, target.targetId)
      if (!association) continue
      const operation = store.getOperation('batch-accept-target', association.intent.requestId)
      target.acceptance = { stage: operation?.stage ?? 'reserved', checkedAt: operation?.updatedAt ?? null }
      if (operation?.errorCode) target.acceptance.errorCode = operation.errorCode
      if (!association.result) continue
      try {
        await resolveAcceptanceTask({ workspaceId: target.workspaceId, mode: 'existing', selection: association.result.taskRef })
        target.acceptance = { stage: 'completed', association: association.result }
      } catch {
        target.acceptance = { stage: 'unverified', association: association.result }
      }
    }
    return description
  }

  // ------------------------------------------------------------- 查证与恢复
  async function batchReconcile(auth, input) {
    const scope = scopeOf(auth)
    // 部分可见的调用方不得用「存在/不存在」的差别探测其它目标的投递。
    const notVisible = () => scope.all ? fail('OPERATION_NOT_FOUND', 404) : fail('WORKSPACE_FORBIDDEN', 403, '无权查证该批次目标')
    let attempt = null
    if (input.operationId) {
      attempt = store.findAttemptByOperation(identifier(input.operationId))
      if (!attempt) {
        const operation = store.getOperation('batch-dispatch-target', identifier(input.operationId))
        if (!operation) notVisible()
        attempt = store.listAttempts(operation.batchId, operation.targetId)
          .find(row => row.operationId === operation.resultRef) ?? null
      }
    } else if (input.batchId && input.targetId) {
      const batchId = identifier(input.batchId)
      const targetId = identifier(input.targetId)
      const target = store.getTarget(batchId, targetId)
      if (!target) notVisible()
      if (!visible(scope, target)) fail('WORKSPACE_FORBIDDEN', 403, '无权查证该批次目标')
      attempt = store.findUnsettledAttempt(batchId, targetId) ?? store.listAttempts(batchId, targetId).at(-1) ?? null
    } else {
      fail('INVALID_FIELD')
    }
    if (!attempt) notVisible()
    const target = store.getTarget(attempt.batchId, attempt.targetId)
    if (target && !visible(scope, target)) fail('WORKSPACE_FORBIDDEN', 403, '无权查证该批次目标')

    // 已结算的尝试原样返回；查证只补齐事实，绝不产生第二次投递。
    if (['accepted', 'rejected'].includes(attempt.status)) {
      return { replayed: true, ...describeAttempt(attempt, scope) }
    }

    const stamp = now()
    const command = await readCommand(attempt.workspaceId, attempt.operationId)
    let status = attempt.status
    let commandId = attempt.commandId ?? command?.id ?? null
    let failureCode = attempt.dispatchErrorCode
    let failureMessage = attempt.dispatchErrorMessage
    if (command) {
      // Command 已登记。宿主结果未知时只查证，不新发。
      if (command.status === 'accepted') status = 'accepted'
      else if (command.status === 'rejected') status = 'rejected'
      else status = 'unknown'
      if (status === 'accepted') { failureCode = null; failureMessage = null }
      else if (!failureCode) failureCode = 'DISPATCH_RESULT_UNKNOWN'
    } else if (attempt.status === 'reserved') {
      // 批次已预留但 Command 未登记：保留原 operationId 供后续恢复，不得据此新发。
      status = 'reserved'
      failureCode = failureCode ?? 'COMMAND_NOT_REGISTERED'
      failureMessage = failureMessage ?? '批次已预留但 Command 未登记'
    } else {
      status = 'unknown'
      failureCode = failureCode ?? 'DISPATCH_RESULT_UNKNOWN'
    }
    if (status !== attempt.status || commandId !== attempt.commandId
      || failureCode !== attempt.dispatchErrorCode || failureMessage !== attempt.dispatchErrorMessage) {
      store.tx(() => {
        const fresh = store.getAttempt(attempt.batchId, attempt.targetId, attempt.attemptNo)
        store.updateAttempt({ ...fresh, status, commandId, dispatchErrorCode: failureCode, dispatchErrorMessage: failureMessage, updatedAt: stamp })
        store.bumpRevision(attempt.batchId, stamp)
        audit({
          batchId: attempt.batchId, targetId: attempt.targetId, action: 'batch-reconcile',
          subject: subjectOf(auth), requestId: input.requestId ?? null, stage: status,
          detail: { operationId: attempt.operationId, commandRegistered: Boolean(command) },
        })
      })
    }
    const updated = store.getAttempt(attempt.batchId, attempt.targetId, attempt.attemptNo)
    return { replayed: false, ...describeAttempt(updated, scope) }
  }

  // --------------------------------------------------------- 历史派发补关联
  async function batchAttachDispatch(auth, input) {
    const scope = scopeOf(auth)
    if (!scope.canAttach) fail('MANAGEMENT_FORBIDDEN', 403, '历史补关联需要 owner 权限')
    const requestId = identifier(input.requestId)
    const batchId = identifier(input.batchId)
    const targetId = identifier(input.targetId)
    const workspaceId = identifier(input.workspaceId)
    const operationId = identifier(input.operationId)
    const reason = input.reason === undefined ? null : text(input.reason, 1000)

    const fingerprint = fingerprintOf({ action: 'batch-attach-dispatch', batchId, targetId, workspaceId, operationId })
    const subject = subjectOf(auth)
    const existing = store.getOperation('batch-attach-dispatch', requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) {
        fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于不同的补关联意图')
      }
      const link = store.getDispatchLink(existing.batchId, existing.targetId)
      return { replayed: true, link }
    }

    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    const target = store.getTarget(batchId, targetId)
    if (!target) fail('TARGET_NOT_FOUND', 404)
    // 归属不符：补关联的工作区必须就是该批次目标的工作区。
    if (target.workspaceId !== workspaceId) fail('TARGET_MISMATCH', 409, '补关联的工作区与批次目标不符')
    // 已归其他批次：同一条 Command 只能属于一个批次目标。
    const otherLink = store.findDispatchLinkByOperation(workspaceId, operationId)
    if (otherLink && (otherLink.batchId !== batchId || otherLink.targetId !== targetId)) {
      fail('DISPATCH_ALREADY_LINKED', 409, '该派发已归属其他批次目标')
    }
    const otherAttempt = store.findAttemptByWorkspaceOperation(workspaceId, operationId)
    if (otherAttempt && (otherAttempt.batchId !== batchId || otherAttempt.targetId !== targetId)) {
      fail('DISPATCH_ALREADY_LINKED', 409, '该派发已归属其他批次目标')
    }
    // 已有冲突尝试：同一目标已有未结算或不同的投递尝试时不得补关联。
    const conflicting = store.findUnsettledAttempt(batchId, targetId)
    if (conflicting) fail('ATTEMPT_CONFLICT', 409, '该目标已有未结算的投递尝试，不能补关联')
    const existingAttempt = store.listAttempts(batchId, targetId)[0]
    if (existingAttempt && existingAttempt.operationId !== operationId) {
      fail('ATTEMPT_CONFLICT', 409, '该目标已有其它投递尝试，不能补关联')
    }
    if (store.getDispatchLink(batchId, targetId)) {
      const current = store.getDispatchLink(batchId, targetId)
      if (current.operationId !== operationId) fail('ATTEMPT_CONFLICT', 409, '该目标已补关联其它历史派发')
    }

    const stamp = now()
    const linkId = uuid()
    const link = { batchId, targetId, linkId, workspaceId, operationId, source: 'historical-attach', originalRequestId: input.originalRequestId ?? null, reason, subject, createdAt: stamp }
    store.tx(() => {
      store.insertDispatchLink(link)
      store.insertOperation({
        action: 'batch-attach-dispatch', requestId, subject, fingerprint, batchId, targetId,
        stage: 'committed', resultRef: operationId, createdAt: stamp, updatedAt: stamp,
      })
      store.bumpRevision(batchId, stamp)
      audit({
        batchId, targetId, action: 'batch-attach-dispatch', subject, requestId, stage: 'committed',
        detail: { operationId, workspaceId, dispatched: false },
      })
    })
    return { replayed: false, link: store.getDispatchLink(batchId, targetId), dispatched: false, revision: store.getBatch(batchId).revision }
  }

  async function authorizeAcceptance(auth, target) {
    if (!target || auth?.kind !== 'session' || auth.slot !== 'project-commander' || auth.workspaceId !== target.workspaceId) {
      fail('ASSOCIATION_FORBIDDEN', 403)
    }
    const current = (await resolveTarget(target.workspaceId))?.commander
    if (!current?.bindingId || current.bindingId !== auth.bindingId ||
        current.revision !== auth.revision || current.sessionId !== auth.sessionId) fail('BINDING_STALE', 409)
  }

  async function batchAcceptTarget(auth, input, call = {}) {
    const { batchId, targetId, requestId, expectedRevision, createTask, taskRef } = input
    const action = 'batch-accept-target'
    const target = store.getTarget(batchId, targetId)
    const authorize = () => authorizeAcceptance(auth, target)
    await authorize()
    if (!resolveAcceptanceTask) fail('TRACKER_UNAVAILABLE', 503)
    if (taskRef && taskRef.workspaceId !== target.workspaceId) fail('TASK_BINDING_UNAVAILABLE', 409)
    const subject = subjectOf(auth)
    const selection = createTask ?? taskRef
    const mode = createTask ? 'created' : 'existing'
    const fingerprint = fingerprintOf({ batchId, targetId, expectedRevision, mode, selection })
    let existing = store.getAssociation(batchId, targetId)
    let receipt
    if (!existing) {
      if (taskRef) await resolveAcceptanceTask({ workspaceId: target.workspaceId, mode, selection, signal: call.signal })
      const candidates = [
        ...store.listAttempts(batchId, targetId).slice().reverse(),
        store.getDispatchLink(batchId, targetId),
      ]
      for (const candidate of candidates) {
        if (!candidate) continue
        const command = await readCommand(candidate.workspaceId, candidate.operationId)
        if (command?.workspaceId !== target.workspaceId || command.operationId !== candidate.operationId ||
            !command.deliveryTarget?.sessionId) continue
        if (command.delivery?.status === 'accepted') {
          receipt = { kind: 'accepted', commandId: command.id, operationId: candidate.operationId, target: command.deliveryTarget }
          break
        }
        const claim = await readClaim(target.workspaceId, candidate.operationId)
        if (claim?.workspaceId === target.workspaceId && claim.requestId === candidate.operationId &&
            claim.commandId === command.id && claim.childSessionId === command.deliveryTarget.sessionId &&
            claim.times?.claimedAt && Number.isInteger(claim.evidence?.claimedSeq) && claim.evidence?.claimSource) {
          receipt = { kind: 'claim', commandId: command.id, operationId: candidate.operationId,
            target: command.deliveryTarget, claimedAt: claim.times.claimedAt, claimedSeq: claim.evidence.claimedSeq }
          break
        }
      }
    }
    await authorize()
    existing = store.tx(() => {
      const operation = store.getOperation(action, requestId)
      if (operation && (operation.fingerprint !== fingerprint || operation.subject !== subject)) fail('REQUEST_ID_CONFLICT', 409)
      const current = store.getAssociation(batchId, targetId)
      if (current) {
        if (current.intent.mode !== mode || fingerprintOf(current.intent.selection) !== fingerprintOf(selection)) fail('ASSOCIATION_CONFLICT', 409)
        return current
      }
      const batch = store.getBatch(batchId)
      if (!batch || batch.state !== 'open') fail('BATCH_CLOSED', 409)
      if (batch.schemaVersion !== BATCH_SCHEMA_VERSION) fail('SCHEMA_UNSUPPORTED', 409)
      if (batch.revision !== expectedRevision) fail('REVISION_CONFLICT', 409, 'REVISION_CONFLICT', { currentRevision: batch.revision })
      if (!receipt) fail('DISPATCH_EVIDENCE_REQUIRED', 409)
      const intent = { requestId, selection, subject, mode, receipt, sessionId: auth.sessionId,
        bindingId: auth.bindingId, bindingRevision: auth.revision, creationId: fingerprintOf({ batchId, targetId, requestId }) }
      const at = now()
      store.insertAssociationIntent(batchId, targetId, intent)
      store.insertOperation({ action, requestId, subject, fingerprint, batchId, targetId, stage: 'reserved', createdAt: at, updatedAt: at })
      store.bumpRevision(batchId, at)
      audit({ action, requestId, subject, batchId, targetId, stage: 'reserved' })
      return { intent, result: null }
    })
    if (existing.result) {
      await resolveAcceptanceTask({ workspaceId: target.workspaceId, mode: 'existing', selection: existing.result.taskRef })
      return { association: existing.result, replayed: true, revision: store.getBatch(batchId).revision }
    }
    const { intent } = existing
    if (intent.requestId !== requestId || intent.bindingId !== auth.bindingId || intent.bindingRevision !== auth.revision) return { association: null, stage: 'reserved', revision: store.getBatch(batchId).revision }
    await authorize()
    if (store.getBatch(batchId).state !== 'open') fail('BATCH_CLOSED', 409)
    call.signal?.throwIfAborted()
    let resolved
    try {
      resolved = await resolveAcceptanceTask({ workspaceId: target.workspaceId, ...intent, signal: call.signal })
      if (resolved?.workspaceId !== target.workspaceId) fail('TASK_BINDING_UNAVAILABLE', 409)
    } catch (error) {
      store.tx(() => {
        if (store.getAssociation(batchId, targetId).result) return
        const errorCode = ['TASK_BINDING_UNAVAILABLE', 'BINDING_STALE'].includes(error?.code)
          ? error.code : 'ASSOCIATION_RECONCILE_REQUIRED'
        store.updateOperation({ action, requestId, stage: 'needs-recovery', errorCode, updatedAt: now() })
        audit({ action, requestId, subject, batchId, targetId, stage: 'needs-recovery', detail: { errorCode } })
      })
      throw error
    }
    return finishAcceptance({ batchId, targetId, intent, resolved })
  }

  function finishAcceptance({ batchId, targetId, intent, resolved, takeover, recovery = false }) {
    return store.tx(() => {
      const result = { taskRef: resolved, requestId: intent.requestId, mode: intent.mode, subject: intent.subject,
        acceptedAt: now(), receipt: intent.receipt, bindingId: intent.bindingId, bindingRevision: intent.bindingRevision,
        ...(takeover ? { takeover } : {}) }
      const written = store.finishAssociation(batchId, targetId, result)
      if (written) {
        store.updateOperation({ action: 'batch-accept-target', requestId: intent.requestId, stage: 'completed', resultRef: intent.creationId, updatedAt: result.acceptedAt })
        store.bumpRevision(batchId, result.acceptedAt)
        audit({ action: 'batch-accept-target', requestId: intent.requestId, subject: takeover?.subject ?? intent.subject,
          batchId, targetId, stage: 'completed', detail: { recovery } })
      }
      if (takeover) store.updateOperation({ action: 'batch-accept-reconcile', requestId: takeover.requestId,
        stage: 'completed', resultRef: intent.creationId, updatedAt: result.acceptedAt })
      return { association: written ? result : store.getAssociation(batchId, targetId).result,
        replayed: !written, revision: store.getBatch(batchId).revision }
    })
  }

  async function reconcileAcceptance({ batchId, targetId, auth, input, signal }) {
    if (!resolveAcceptanceTask) fail('TRACKER_UNAVAILABLE', 503)
    const target = store.getTarget(batchId, targetId)
    if (auth) await authorizeAcceptance(auth, target)
    const current = store.getAssociation(batchId, targetId)
    if (!current) fail('ASSOCIATION_NOT_FOUND', 404)
    const { intent, result } = current
    const batch = store.getBatch(batchId)
    if (batch.schemaVersion !== BATCH_SCHEMA_VERSION) fail('SCHEMA_UNSUPPORTED', 409)
    const action = 'batch-accept-reconcile'
    const takeover = input?.takeover ? {
      requestId: input.requestId, subject: subjectOf(auth), sessionId: auth.sessionId,
      bindingId: auth.bindingId, bindingRevision: auth.revision,
    } : null
    if (takeover) {
      const fingerprint = fingerprintOf({ batchId, targetId, creationId: intent.creationId, takeover })
      store.tx(() => {
        const operation = store.getOperation(action, takeover.requestId)
        if (operation) {
          if (operation.fingerprint !== fingerprint || operation.subject !== takeover.subject) fail('REQUEST_ID_CONFLICT', 409)
          return
        }
        if (result) return
        if (store.getBatch(batchId).state !== 'open') fail('BATCH_CLOSED', 409)
        if (takeover.bindingId === intent.bindingId && takeover.bindingRevision === intent.bindingRevision) fail('TAKEOVER_NOT_REQUIRED', 409)
        const at = now()
        store.insertOperation({ action, requestId: takeover.requestId, subject: takeover.subject, fingerprint,
          batchId, targetId, stage: 'reserved', createdAt: at, updatedAt: at })
        audit({ action, requestId: takeover.requestId, subject: takeover.subject, batchId, targetId,
          stage: 'takeover', detail: { previous: { subject: intent.subject, sessionId: intent.sessionId,
            bindingId: intent.bindingId, bindingRevision: intent.bindingRevision }, current: takeover, creationId: intent.creationId } })
      })
    }
    if (result) return { association: result, replayed: true, revision: store.getBatch(batchId).revision }
    signal?.throwIfAborted()
    let resolved = await resolveAcceptanceTask({
      workspaceId: target.workspaceId, ...intent, mode: intent.mode === 'created' ? 'recover' : 'existing', signal,
    })
    if (!resolved && takeover) {
      await authorizeAcceptance(auth, target)
      if (store.getBatch(batchId).state !== 'open') fail('BATCH_CLOSED', 409)
      resolved = await resolveAcceptanceTask({ ...intent, ...takeover, workspaceId: target.workspaceId, signal })
    }
    if (!resolved) {
      const operation = store.getOperation('batch-accept-target', intent.requestId)
      store.tx(() => {
        if (store.getAssociation(batchId, targetId).result) return
        store.updateOperation({ ...operation, stage: 'needs-recovery', updatedAt: now() })
      })
      return { association: null, stage: 'needs-recovery', revision: store.getBatch(batchId).revision }
    }
    if (resolved.workspaceId !== target.workspaceId) fail('TASK_BINDING_UNAVAILABLE', 409)
    if (auth) await authorizeAcceptance(auth, target)
    signal?.throwIfAborted()
    return finishAcceptance({ batchId, targetId, intent, resolved, takeover, recovery: true })
  }

  function batchAcceptReconcile(auth, input, call) {
    return reconcileAcceptance({ ...input, input, auth, signal: call.signal })
  }

  async function recoverAcceptances({ signal } = {}) {
    if (!resolveAcceptanceTask || !existsSync(store.path)) return
    for (const target of store.listPendingAssociations()) {
      if (signal?.aborted) break
      try {
        await reconcileAcceptance({ ...target, signal })
      } catch (error) {
        if (signal?.aborted) break
        store.tx(() => {
          const row = store.getAssociation(target.batchId, target.targetId)
          if (!row || row.result) return
          store.updateOperation({ action: 'batch-accept-target', requestId: row.intent.requestId,
            stage: 'needs-recovery', errorCode: 'ASSOCIATION_RECONCILE_REQUIRED', updatedAt: now() })
        })
      }
    }
  }

  function describeAttempt(attempt, scope) {
    if (!attempt) return null
    const target = store.getTarget(attempt.batchId, attempt.targetId)
    if (target && !visible(scope, target)) return null
    return {
      batchId: attempt.batchId, targetId: attempt.targetId, attemptNo: attempt.attemptNo,
      workspaceId: attempt.workspaceId, operationId: attempt.operationId, status: attempt.status,
      commandId: attempt.commandId, errorCode: attempt.dispatchErrorCode, errorMessage: attempt.dispatchErrorMessage,
      reservedAt: attempt.reservedAt, updatedAt: attempt.updatedAt,
    }
  }

  const handlers = {
    'batch-accept-target': batchAcceptTarget,
    'batch-accept-reconcile': batchAcceptReconcile,
    'batch-create': batchCreate,
    'batch-dispatch-target': batchDispatchTarget,
    'batch-get': batchGet,
    'batch-reconcile': batchReconcile,
    'batch-attach-dispatch': batchAttachDispatch,
  }

  return {
    actions: ACTIONS.filter(action => !action.startsWith('batch-accept-') || resolveAcceptanceTask),
    /**
     * 统一入口。生产路径与测试路径调用的是同一个函数。
     * @param {string} action
     * @param {{kind?:string,sessionId?:string,workspaceId?:string,slot?:string}} auth
     */
    async request(action, auth, input = {}, call = {}) {
      if (!ACTIONS.includes(action)) fail('INVALID_ACTION', 400, '未知的批次动作')
      const handler = handlers[action]
      try {
        return await handler(auth, input, call)
      } catch (error) {
        if (error?.code) throw error
        throw Object.assign(Error(error?.message ?? '批次操作失败'), { code: 'STORAGE_UNAVAILABLE', status: 503 })
      }
    },
    async resolveCaller(sessionId) { return resolveCaller(sessionId) },
    recoverAcceptances,
    fingerprintOf,
    canonical,
  }
}
