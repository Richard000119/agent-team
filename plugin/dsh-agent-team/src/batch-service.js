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

const ACTIONS = [
  'batch-create', 'batch-dispatch-target', 'batch-get', 'batch-reconcile', 'batch-attach-dispatch',
  'batch-accept-target', 'batch-accept-reconcile',
  // P0-4：交付、独审、回报与过渡身份来源（契约 §7.1）。
  'principal-register', 'principal-revoke', 'task-submit', 'task-review', 'batch-report-target', 'batch-summary',
  // P1：共享看板、产物索引与批次目录（只读）。
  'batch-board', 'batch-artifacts', 'batch-list',
  // P1 收口：豁免与关批（契约 §3、§4）。
  'batch-waive-target', 'batch-close',
]

const PRINCIPAL_ROLES = ['executor', 'reviewer']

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
  // P0-4 端口：冻结证据版本、写任务账本、读证据哈希、写批次汇总。
  freezeArtifacts,
  recordSubmission,
  recordReview,
  readEvidenceFile,
  writeSummary,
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

  /**
   * 主体键与身份来源（契约 §7.1）。
   * 只有宿主 LiveShare 三元组可标记为已核验；owner 登记与会话身份一律未核验。
   */
  function principalOf(auth) {
    if (!auth) return { key: 'anonymous', source: 'anonymous', verified: false, sessionId: null }
    if (typeof auth.principalKey === 'string' && auth.principalKey.trim()) {
      const host = auth.principalSource === 'host-live-share'
      return {
        key: auth.principalKey,
        source: host ? 'host-live-share' : 'owner-registration',
        verified: host && auth.principalVerified === true,
        sessionId: auth.sessionId ?? null,
      }
    }
    if (auth.kind === 'owner') {
      return { key: `owner:${auth.subject ?? 'owner'}`, source: 'owner-peer', verified: false, sessionId: null }
    }
    // 会话绑定：同一登记主体换会话仍归一到同一主体键，否则换会话就能绕过自审（契约 §7.1）。
    const bound = auth.sessionId ? store.getPrincipalBySession(auth.sessionId) : null
    if (bound) {
      const host = bound.identitySource === 'host-live-share'
      return {
        key: bound.principalKey,
        source: bound.identitySource,
        verified: host && auth.principalVerified === true,
        sessionId: auth.sessionId,
      }
    }
    return { key: null, source: 'anonymous', verified: false, sessionId: auth.sessionId ?? null }
  }

  /** 受信主体登记（未撤销、工作区范围匹配）才具备对应角色。 */
  function grantOf(principal, workspaceId, role) {
    const row = store.getPrincipal(principal.key)
    if (!row || row.revokedAt) return null
    if (row.workspaceId && row.workspaceId !== workspaceId) return null
    if (!row.roles.includes(role)) return null
    return row
  }

  /** 执行资格：owner、目标绑定的项目指挥，或在目标工作区登记的受信执行人。 */
  async function assertExecutor(auth, principal, target) {
    if (auth?.kind === 'owner') return { kind: 'owner' }
    // 交付必须落到可追溯的稳定主体（契约 §7）：未登记的主体键不能顶替身份。
    // 目标绑定的项目指挥若要交付，需先按 §7.1 登记主体；接单授权不自动转化为交付主体。
    if (!principal?.key) fail('PRINCIPAL_REQUIRED', 403, '需要 owner 或已登记受信执行人，且必须能解析到稳定主体（项目指挥需先登记主体）')
    const row = grantOf(principal, target.workspaceId, 'executor')
    if (row) return { kind: 'principal', principal: row }
    try {
      await authorizeAcceptance(auth, target)
      return { kind: 'project-commander' }
    } catch {
      const registered = store.getPrincipal(principal.key)
      if (registered && !registered.revokedAt) fail('PRINCIPAL_ROLE_MISSING', 403, '该主体未登记执行角色')
      fail('PRINCIPAL_REQUIRED', 403, '需要 owner、目标项目指挥或已登记受信执行人')
    }
  }

  /**
   * 审核资格：owner、已核验宿主主体，或在目标工作区登记的受信审核人。
   * 不再给 overall-commander 槽位免登记通道：指挥槽位不是独立主体，
   * 免登记会让「同一会话切权」变成自审（契约 §7.1）。
   */
  async function assertReviewer(auth, principal, target) {
    if (auth?.kind === 'owner') return { kind: 'owner' }
    if (!principal?.key) fail('PRINCIPAL_REQUIRED', 403, '需要 owner 或已登记受信审核人，且必须能解析到稳定主体')
    const row = grantOf(principal, target.workspaceId, 'reviewer')
    if (row) return { kind: 'principal', principal: row }
    if (principal.source === 'host-live-share' && principal.verified) return { kind: 'host-live-share' }
    const registered = store.getPrincipal(principal.key)
    if (registered && !registered.revokedAt) fail('PRINCIPAL_ROLE_MISSING', 403, '该主体未登记审核角色')
    fail('PRINCIPAL_REQUIRED', 403, '需要 owner 或已登记受信审核人')
  }

  /** 独立性依据：执行与审核主体键不同才算独立；未核验来源不得声称已验证。 */
  function independenceOf(submission, reviewer) {
    return {
      identitySource: reviewer.source,
      verified: reviewer.verified === true,
      distinct: submission.principalKey !== reviewer.key,
      executorPrincipalKey: submission.principalKey,
      reviewerPrincipalKey: reviewer.key,
    }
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
    const summary = { targets: targets.length, dispatched: 0, accepted: 0, rejected: 0, unknown: 0, pending: 0, delivered: 0, reviewed: 0 }
    for (const target of targets) {
      const list = byTarget.get(target.targetId) ?? []
      const last = list[list.length - 1]
      if (!last) { summary.pending += 1 } else if (last.status === 'accepted') summary.accepted += 1
      else if (last.status === 'rejected') summary.rejected += 1
      else if (last.status === 'unknown') summary.unknown += 1
      else summary.pending += 1
      if (last) summary.dispatched += 1
      const delivery = describeDelivery(batch.batchId, target.targetId)
      if (delivery.report) summary.delivered += 1
      if (delivery.state === 'approved') summary.reviewed += 1
    }
    return {
      batch: {
        batchId: batch.batchId, schemaVersion: batch.schemaVersion, title: batch.title,
        sourceWorkspaceId: batch.sourceWorkspaceId, creatorSubject: batch.creatorSubject,
        creatorKind: batch.creatorKind, createdAt: batch.createdAt, revision: batch.revision,
        state: batch.state, closedAt: batch.closedAt,
        // 关批依据与看板同源：batch-get 也要能读到，不能只在 batch-board 里出现。
        closeDecision: batch.closeDecision ? JSON.parse(batch.closeDecision) : null,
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
        delivery: describeDelivery(batch.batchId, target.targetId),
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

  // ------------------------------------------- P0-4：受信主体、交付、独审与回报
  function requireBatchOpen(batchId) {
    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    if (batch.schemaVersion !== BATCH_SCHEMA_VERSION) fail('SCHEMA_UNSUPPORTED', 409)
    if (batch.state !== 'open') fail('BATCH_CLOSED', 409)
    return batch
  }

  /**
   * 交付面取目标不做批次可见性判断：受信主体可能不在任何指挥链里。
   * 执行与审核资格由 assertExecutor / assertReviewer 按登记授权判定（契约 §7.1）。
   */
  function loadTarget(batchId, targetId) {
    const target = store.getTarget(batchId, targetId)
    if (!target) fail('TARGET_NOT_FOUND', 404)
    return target
  }

  /** tracker 写入失败时保留批次侧记录，并把动作标为待恢复（契约 §5.5）。 */
  async function syncTracker(action, write, scopeInfo) {
    try {
      return await write()
    } catch (error) {
      store.tx(() => {
        const operation = store.getOperation(action, scopeInfo.requestId)
        if (!operation) return
        store.updateOperation({
          ...operation, stage: 'needs-recovery',
          errorCode: error?.code ?? 'TRACKER_WRITE_FAILED', updatedAt: now(),
        })
        audit({
          ...scopeInfo, action, stage: 'needs-recovery',
          detail: { errorCode: error?.code ?? 'TRACKER_WRITE_FAILED' },
        })
      })
      if (!error.status) error.status = 503
      throw error
    }
  }

  async function principalRegister(auth, input) {
    const scope = scopeOf(auth)
    assertManage(scope, 'principal-register')
    const requestId = identifier(input.requestId)
    const principalKey = identifier(input.principalKey, 200)
    // 保留前缀只由服务端按身份来源生成；允许外部登记就等于允许伪造会话/owner 身份（契约 §7）。
    if (/^(session|owner):/i.test(principalKey)) {
      fail('INVALID_FIELD', 400, 'principalKey 不得使用 session: 或 owner: 前缀')
    }
    const label = text(input.label, 200)
    const workspaceId = identifier(input.workspaceId)
    const roles = Array.isArray(input.roles) ? [...new Set(input.roles)] : []
    if (!roles.length || roles.some(role => !PRINCIPAL_ROLES.includes(role))) {
      fail('INVALID_FIELD', 400, '角色只能是 executor 或 reviewer')
    }
    const identitySource = input.identitySource === 'host-live-share' ? 'host-live-share' : 'owner-registration'
    const note = input.note === undefined ? null : text(input.note, 500)
    // 会话绑定让登记主体在其它入口（RPC、CLI）也能解析回同一主体键（契约 §7.1）。
    const sessionId = input.sessionId === undefined ? null : identifier(input.sessionId, 200)
    const fingerprint = fingerprintOf({ action: 'principal-register', principalKey, label, workspaceId, roles, identitySource, sessionId, note })
    const subject = subjectOf(auth)
    const existing = store.getOperation('principal-register', requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) fail('REQUEST_ID_CONFLICT', 409)
      return { replayed: true, principal: store.getPrincipal(existing.resultRef) }
    }
    if (!(await resolveTarget(workspaceId))) fail('TARGET_NOT_FOUND', 404, '登记范围不是已注册工作区')
    // 一个会话只能绑定一个主体：否则同一会话可以换键自审。
    const bound = sessionId ? store.findPrincipalBoundToSession(sessionId, principalKey) : null
    if (bound) fail('SESSION_ALREADY_BOUND', 409, `该会话已绑定主体 ${bound.principalKey}`)
    const at = now()
    const principal = store.tx(() => {
      const row = store.upsertPrincipal({ principalKey, label, workspaceId, roles, identitySource, registeredBy: subject, sessionId, note, at })
      store.insertOperation({
        action: 'principal-register', requestId, subject, fingerprint, stage: 'committed',
        resultRef: principalKey, createdAt: at, updatedAt: at,
      })
      audit({
        action: 'principal-register', requestId, subject, stage: 'committed',
        detail: { principalKey, workspaceId, roles, identitySource, sessionId, revision: row.revision },
      })
      return row
    })
    return { replayed: false, principal }
  }

  async function principalRevoke(auth, input) {
    const scope = scopeOf(auth)
    assertManage(scope, 'principal-revoke')
    const requestId = identifier(input.requestId)
    const principalKey = identifier(input.principalKey, 200)
    const reason = input.reason === undefined ? null : text(input.reason, 500)
    const fingerprint = fingerprintOf({ action: 'principal-revoke', principalKey, reason })
    const subject = subjectOf(auth)
    const existing = store.getOperation('principal-revoke', requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) fail('REQUEST_ID_CONFLICT', 409)
      return { replayed: true, principal: store.getPrincipal(principalKey) }
    }
    const at = now()
    const principal = store.tx(() => {
      const row = store.revokePrincipal(principalKey, { at, reason, subject })
      if (!row) fail('PRINCIPAL_NOT_FOUND', 404)
      store.insertOperation({
        action: 'principal-revoke', requestId, subject, fingerprint, stage: 'committed',
        resultRef: principalKey, createdAt: at, updatedAt: at,
      })
      audit({ action: 'principal-revoke', requestId, subject, stage: 'committed', detail: { principalKey, reason } })
      return row
    })
    return { replayed: false, principal }
  }

  async function retryTracker(action, write, scopeInfo, resultRef) {
    // 重放时补写 tracker 失败必须如实报错，不能因为批次侧已记录就回 200。
    if (!(await write())) fail('TRACKER_RETRY_FAILED', 503, 'tracker 补写未确认，重试后再查')
    store.tx(() => {
      store.updateOperation({ action, requestId: scopeInfo.requestId, stage: 'committed', resultRef, updatedAt: now() })
      audit({ ...scopeInfo, action, stage: 'committed', detail: { retriedTracker: true } })
    })
    return true
  }

  async function taskSubmit(auth, input, call = {}) {
    if (!freezeArtifacts || !recordSubmission) fail('TRACKER_UNAVAILABLE', 503)
    const action = 'task-submit'
    const requestId = identifier(input.requestId)
    const batchId = identifier(input.batchId)
    const targetId = identifier(input.targetId)
    const expectedRevision = Number(input.expectedRevision)
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) fail('INVALID_FIELD')
    const summaryText = text(input.summary, 4000)
    const files = Array.isArray(input.artifacts) ? input.artifacts : []
    if (files.length > 64) fail('INVALID_FIELD')
    for (const file of files) {
      if (!object(file) || typeof file.path !== 'string' || !file.path.trim() || file.path.length > 500) fail('INVALID_FIELD')
    }
    const target = loadTarget(batchId, targetId)
    const batch = requireBatchOpen(batchId)
    const association = store.getAssociation(batchId, targetId)
    if (!association?.result?.taskRef) fail('ASSOCIATION_REQUIRED', 409, '目标尚未关联任务，不能提交')
    const principal = principalOf(auth)
    await assertExecutor(auth, principal, target)

    const normalized = files.map(file => ({ path: file.path, role: file.role === 'evidence' ? 'evidence' : 'deliverable' }))
    const fingerprint = fingerprintOf({ batchId, targetId, expectedRevision, summary: summaryText, files: normalized })
    const subject = subjectOf(auth)
    const existing = store.getOperation(action, requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) fail('REQUEST_ID_CONFLICT', 409)
      const submissionId = existing.resultRef
      if (existing.stage === 'needs-recovery') {
        const recorded = store.getSubmission(submissionId)
        await retryTracker(action, () => recordSubmission({
          workspaceId: target.workspaceId, taskRef: recorded.taskRef, signal: call.signal,
          entry: {
            submissionId, summary: recorded.summary, manifest: recorded.manifest,
            manifestHash: recorded.manifestHash,
            principal: { key: recorded.principalKey, source: recorded.identitySource, verified: recorded.independenceVerified },
          },
        }), { batchId, targetId, requestId, subject }, submissionId)
      }
      return { replayed: true, submission: store.getSubmission(submissionId), revision: store.getBatch(batchId).revision }
    }
    if (batch.revision !== expectedRevision) {
      fail('REVISION_CONFLICT', 409, 'REVISION_CONFLICT', { currentRevision: batch.revision })
    }

    // 先冻结证据版本，再登记：清单哈希对应实际冻结的字节（契约 §6）。
    const submissionId = uuid()
    let frozen
    try {
      frozen = await freezeArtifacts({
        workspaceId: target.workspaceId, taskRef: association.result.taskRef,
        submissionId, files: normalized, signal: call.signal,
      })
    } catch (error) {
      if (error?.code) throw error
      fail('EVIDENCE_FREEZE_FAILED', 503, '证据冻结失败')
    }
    if (!frozen?.manifestHash || !Array.isArray(frozen.manifest)) fail('EVIDENCE_FREEZE_FAILED', 503, '证据冻结结果不完整')

    const at = now()
    const submission = store.tx(() => {
      const current = store.getBatch(batchId)
      if (!current || current.state !== 'open') fail('BATCH_CLOSED', 409)
      if (current.revision !== expectedRevision) {
        fail('REVISION_CONFLICT', 409, 'REVISION_CONFLICT', { currentRevision: current.revision })
      }
      const seq = store.nextSubmissionSeq(batchId, targetId)
      store.insertSubmission({
        submissionId, batchId, targetId, seq, taskRef: association.result.taskRef,
        summary: summaryText, manifest: frozen.manifest, manifestHash: frozen.manifestHash,
        location: frozen.location ?? null, principalKey: principal.key, identitySource: principal.source,
        independenceVerified: principal.verified, subject, sessionId: auth?.sessionId ?? null,
        createdAt: at, requestId,
      })
      store.insertOperation({
        action, requestId, subject, fingerprint, batchId, targetId, stage: 'committed',
        resultRef: submissionId, createdAt: at, updatedAt: at,
      })
      store.bumpRevision(batchId, at)
      audit({
        action, requestId, subject, batchId, targetId, stage: 'committed',
        detail: { submissionId, seq, manifestHash: frozen.manifestHash, principalKey: principal.key, identitySource: principal.source },
      })
      return store.getSubmission(submissionId)
    })
    await syncTracker(action, () => recordSubmission({
      workspaceId: target.workspaceId, taskRef: association.result.taskRef, signal: call.signal,
      entry: {
        submissionId, summary: summaryText, manifest: frozen.manifest, manifestHash: frozen.manifestHash,
        principal: { key: principal.key, source: principal.source, verified: principal.verified },
      },
    }), { batchId, targetId, requestId, subject })
    return { replayed: false, submission, revision: store.getBatch(batchId).revision }
  }

  async function taskReview(auth, input, call = {}) {
    if (!recordReview) fail('TRACKER_UNAVAILABLE', 503)
    const action = 'task-review'
    const requestId = identifier(input.requestId)
    const batchId = identifier(input.batchId)
    const targetId = identifier(input.targetId)
    const expectedRevision = Number(input.expectedRevision)
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) fail('INVALID_FIELD')
    const submissionId = identifier(input.submissionId)
    const decision = input.decision === 'approved' ? 'approved'
      : ['changes_requested', 'rejected'].includes(input.decision) ? 'changes_requested' : null
    if (!decision) fail('INVALID_FIELD', 400, 'decision 只能是 approved 或 changes_requested')
    const feedback = input.feedback === undefined ? null : text(input.feedback, 2000)
    const target = loadTarget(batchId, targetId)
    const batch = requireBatchOpen(batchId)
    const submission = store.getSubmission(submissionId)
    if (!submission || submission.batchId !== batchId || submission.targetId !== targetId) fail('SUBMISSION_NOT_FOUND', 404)
    const principal = principalOf(auth)
    // 自审禁止按主体键判定：换会话、换入口都不改变已登记的主体键。
    // 先判自审再判角色，避免同一主体因为缺审核角色而拿到 403、掩盖自审事实。
    if (principal.key === submission.principalKey) fail('SELF_REVIEW_FORBIDDEN', 409, '执行者不能审核自己的提交')
    // 同一会话切权同样视为同一主体（契约 §7.1）。
    if (submission.sessionId && auth?.sessionId && submission.sessionId === auth.sessionId) {
      fail('SELF_REVIEW_FORBIDDEN', 409, '同一会话不能审核自己的提交')
    }
    const reviewerRole = await assertReviewer(auth, principal, target)
    // owner 提交不能由控制台身份自己背书：必须由另一已登记主体或已核验宿主主体复核。
    if (submission.identitySource === 'owner-peer' && reviewerRole.kind === 'owner') {
      fail('SELF_REVIEW_FORBIDDEN', 409, 'owner 提交需由另一已登记审核主体复核')
    }
    const latest = store.latestSubmission(batchId, targetId)
    if (latest.submissionId !== submissionId) {
      fail('SUBMISSION_STALE', 409, '审核必须对准当前提交版本', { currentSubmissionId: latest.submissionId })
    }
    const fingerprint = fingerprintOf({ batchId, targetId, expectedRevision, submissionId, decision, feedback })
    const subject = subjectOf(auth)
    const existing = store.getOperation(action, requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) fail('REQUEST_ID_CONFLICT', 409)
      const review = store.getReview(existing.resultRef)
      return { replayed: true, review, independence: independenceOf(submission, principal), revision: store.getBatch(batchId).revision }
    }
    if (batch.revision !== expectedRevision) {
      fail('REVISION_CONFLICT', 409, 'REVISION_CONFLICT', { currentRevision: batch.revision })
    }
    const independence = independenceOf(submission, principal)
    const at = now()
    const reviewId = uuid()
    const review = store.tx(() => {
      const current = store.getBatch(batchId)
      if (!current || current.state !== 'open') fail('BATCH_CLOSED', 409)
      if (current.revision !== expectedRevision) {
        fail('REVISION_CONFLICT', 409, 'REVISION_CONFLICT', { currentRevision: current.revision })
      }
      const latestNow = store.latestSubmission(batchId, targetId)
      if (latestNow.submissionId !== submissionId) {
        fail('SUBMISSION_STALE', 409, '审核必须对准当前提交版本', { currentSubmissionId: latestNow.submissionId })
      }
      const approved = store.listReviews(batchId, targetId)
        .find(row => row.submissionId === submissionId && row.decision === 'approved')
      if (approved) fail('REVIEW_CONFLICT', 409, '该提交版本已通过审核')
      try {
        store.insertReview({
          reviewId, batchId, targetId, submissionId, decision, feedback, manifestHash: submission.manifestHash,
          principalKey: principal.key, identitySource: principal.source, independenceVerified: principal.verified,
          subject, sessionId: auth?.sessionId ?? null, createdAt: at, requestId,
        })
      } catch (error) {
        // 唯一索引兜底：并发下第二个 approved 不得把裸 SQLITE 报错透给调用方。
        if (/UNIQUE|constraint/i.test(String(error?.message ?? ''))) fail('REVIEW_CONFLICT', 409, '该提交版本已通过审核')
        throw error
      }
      store.insertOperation({
        action, requestId, subject, fingerprint, batchId, targetId, stage: 'committed',
        resultRef: reviewId, createdAt: at, updatedAt: at,
      })
      store.bumpRevision(batchId, at)
      audit({
        action, requestId, subject, batchId, targetId, stage: decision,
        detail: {
          reviewId, submissionId, manifestHash: submission.manifestHash, principalKey: principal.key,
          identitySource: principal.source, independence,
        },
      })
      return store.getReview(reviewId)
    })
    await syncTracker(action, () => recordReview({
      workspaceId: target.workspaceId, taskRef: submission.taskRef, signal: call.signal,
      entry: {
        reviewId, submissionId, decision, feedback, manifestHash: submission.manifestHash,
        principal: { key: principal.key, source: principal.source, verified: principal.verified },
      },
    }), { batchId, targetId, requestId, subject })
    return { replayed: false, review, independence, revision: store.getBatch(batchId).revision }
  }

  async function batchReportTarget(auth, input, call = {}) {
    if (!readEvidenceFile) fail('TRACKER_UNAVAILABLE', 503)
    const action = 'batch-report-target'
    const requestId = identifier(input.requestId)
    const batchId = identifier(input.batchId)
    const targetId = identifier(input.targetId)
    const expectedRevision = Number(input.expectedRevision)
    if (!Number.isInteger(expectedRevision) || expectedRevision < 0) fail('INVALID_FIELD')
    const submissionId = identifier(input.submissionId)
    const reviewId = identifier(input.reviewId)
    const reportPath = identifier(input.reportPath, 500)
    const leftovers = input.leftovers === undefined ? null : input.leftovers
    if (leftovers !== null && (!Array.isArray(leftovers) || leftovers.some(item => typeof item !== 'string'))) fail('INVALID_FIELD')
    const target = loadTarget(batchId, targetId)
    const batch = requireBatchOpen(batchId)
    const principal = principalOf(auth)
    await assertExecutor(auth, principal, target)

    const submission = store.getSubmission(submissionId)
    if (!submission || submission.batchId !== batchId || submission.targetId !== targetId) fail('SUBMISSION_NOT_FOUND', 404)
    const latest = store.latestSubmission(batchId, targetId)
    if (latest.submissionId !== submissionId) {
      fail('SUBMISSION_STALE', 409, '回报必须对应当前提交版本', { currentSubmissionId: latest.submissionId })
    }
    const review = store.getReview(reviewId)
    if (!review || review.batchId !== batchId || review.targetId !== targetId || review.submissionId !== submissionId) {
      fail('REVIEW_NOT_FOUND', 404)
    }
    if (review.decision !== 'approved') fail('REVIEW_REQUIRED', 409, '当前提交版本尚未通过审核')
    // 审核必须对准同一份证据版本，否则不能作为回报依据。
    if (review.manifestHash !== submission.manifestHash) fail('REVIEW_STALE', 409, '审核证据哈希与当前提交版本不一致')

    // 指纹只取请求意图：省略 reportRevision 时由服务端推导，不参与重放比对。
    const subject = subjectOf(auth)
    const fingerprint = fingerprintOf({
      batchId, targetId, expectedRevision, submissionId, reviewId, reportPath,
      reportRevision: input.reportRevision === undefined ? null : Number(input.reportRevision), leftovers,
    })
    const existing = store.getOperation(action, requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) fail('REQUEST_ID_CONFLICT', 409)
      return { replayed: true, report: store.getReport(existing.resultRef), revision: store.getBatch(batchId).revision }
    }

    const existingReports = store.listReports(batchId, targetId).filter(row => row.submissionId === submissionId)
    const latestRevision = existingReports.reduce((max, row) => Math.max(max, row.reportRevision), 0)
    const reportRevision = input.reportRevision === undefined ? latestRevision + 1 : Number(input.reportRevision)
    if (!Number.isInteger(reportRevision) || reportRevision < 1 || reportRevision > latestRevision + 1) fail('INVALID_FIELD')

    if (batch.revision !== expectedRevision) {
      fail('REVISION_CONFLICT', 409, 'REVISION_CONFLICT', { currentRevision: batch.revision })
    }

    let evidence
    try {
      evidence = await readEvidenceFile({ workspaceId: target.workspaceId, path: reportPath, signal: call.signal })
    } catch (error) {
      if (error?.code) throw error
      fail('REPORT_UNREADABLE', 409, '回报证据无法读取或越界')
    }
    if (!evidence?.sha256) fail('REPORT_UNREADABLE', 409, '回报证据无法读取或越界')

    const sameVersion = store.findReportByVersion(batchId, targetId, submissionId, reportRevision)
    if (sameVersion) {
      if (sameVersion.reportHash === evidence.sha256) {
        return { replayed: true, report: sameVersion, revision: store.getBatch(batchId).revision }
      }
      fail('REPORT_CONFLICT', 409, '同一回报版本已登记不同内容，请以新修订号更正')
    }

    const at = now()
    const report = store.tx(() => {
      const current = store.getBatch(batchId)
      if (!current || current.state !== 'open') fail('BATCH_CLOSED', 409)
      if (current.revision !== expectedRevision) {
        fail('REVISION_CONFLICT', 409, 'REVISION_CONFLICT', { currentRevision: current.revision })
      }
      const previous = store.latestReport(batchId, targetId, submissionId)
      const reportId = uuid()
      store.insertReport({
        reportId, batchId, targetId, submissionId, reviewId, reportRevision,
        parentReportId: previous?.reportId ?? null, reportPath, reportHash: evidence.sha256,
        leftovers, principalKey: principal.key, identitySource: principal.source, subject,
        createdAt: at, requestId,
      })
      store.insertOperation({
        action, requestId, subject, fingerprint, batchId, targetId, stage: 'committed',
        resultRef: reportId, createdAt: at, updatedAt: at,
      })
      store.bumpRevision(batchId, at)
      audit({
        action, requestId, subject, batchId, targetId, stage: 'committed',
        detail: {
          reportId, submissionId, reviewId, reportRevision, reportHash: evidence.sha256,
          parentReportId: previous?.reportId ?? null,
        },
      })
      return store.getReport(reportId)
    })
    return { replayed: false, report, revision: store.getBatch(batchId).revision }
  }

  /** 交付与回报状态：按当前提交版本派生（契约 §3），版本不一致不继承旧审核结论。 */
  function describeDelivery(batchId, targetId) {
    const submission = store.latestSubmission(batchId, targetId)
    if (!submission) {
      return { state: 'pending', submission: null, review: null, staleReview: null, report: null, independenceBasis: null }
    }
    const reviews = store.listReviews(batchId, targetId)
    const current = reviews.filter(row => row.submissionId === submission.submissionId).at(-1) ?? null
    const staleReview = current ? null : (reviews.at(-1) ?? null)
    const state = !current ? 'review_pending' : current.decision === 'approved' ? 'approved' : 'changes_requested'
    // 回报按提交版本隔离：上一版提交的回报不能充当这一版的回报（契约 §3）。
    const reportRow = store.latestReport(batchId, targetId, submission.submissionId)
    const report = reportRow && current && reportRow.reviewId === current.reviewId ? reportRow : null
    return {
      state,
      submission,
      review: current,
      staleReview,
      report,
      // 采纳版本与独立性依据成对出现，避免只报“已通过”而隐藏来源。
      independenceBasis: current ? { identitySource: current.identitySource, verified: current.independenceVerified === true } : null,
    }
  }

  function unreportedReason(delivery) {
    if (delivery.state === 'pending') return 'NO_SUBMISSION'
    if (delivery.state === 'review_pending') return 'REVIEW_PENDING'
    if (delivery.state === 'changes_requested') return 'CHANGES_REQUESTED'
    if (!delivery.report) return 'REPORT_MISSING'
    return null
  }

  // -------------------------------------------------- P1：共享看板、产物索引与角色提示

  /**
   * 角色化下发模板与下一步提示。
   *
   * 只把当前派生状态翻译成「谁、下一步做什么、正文骨架」，不改写任何状态；
   * 状态本身仍来自各权威来源（契约 §3），因此展示层不需要也不允许另算一套。
   * 模板按目标编号分段（`### 目标`），界面可直接编辑后回灌 batch-dispatch-target。
   */
  function guideFor(batch, target, dispatch, association, delivery, commander = null) {
    const where = [
      `- 批次：${batch.batchId}（修订号 ${batch.revision}）`,
      `- 目标：${target.targetId}（${target.displayName || target.workspaceId}）`,
    ]
    const placed = taskId => [
      `- 交付物：artifacts/${taskId}/submissions/<submission-id>/deliverables/`,
      `- 证据：artifacts/${taskId}/submissions/<submission-id>/evidence/`,
    ]
    const guide = (role, action, title, nextStep, lines) => ({
      role, action, title, nextStep, template: [...where, '', ...lines].join('\n'),
    })

    if (batch.state === 'closed') {
      return guide('commander', null, '批次已关闭：只允许读取与对账',
        '批次已关闭，不再受理派发与接单；补交付请另建批次并记录原批次与补救原因。',
        ['本目标的历史派发、提交、审核与回报仍可读取。'])
    }
    const waiver = store.getWaiver(batch.batchId, target.targetId)
    if (waiver && !delivery.report) {
      const pending = waiver.pendingOperationId
        ? ['原查证事项保留：' + waiver.pendingOperationId + '（关批后仍可对账）。']
        : []
      return guide('commander', 'batch-close', '已豁免：等齐其余目标后关批',
        '该目标已记录豁免（' + waiver.scope + '）；用 batch-close 固定每个目标的采纳回报或豁免后关批。',
        ['- 豁免理由：' + waiver.reason, '- 批准主体：' + waiver.subject, ...pending])
    }
    if (dispatch.status === 'unknown') {
      return guide('commander', 'batch-reconcile', '派发结果未知：先查证，不重投',
        `按原 operationId ${dispatch.lastAttempt?.operationId ?? '<operationId>'} 查证；未知不等于失败，不得换 requestId 重投。`,
        ['上一次投递结果未知。查证确认未送达且原尝试已结算后，才允许重新派发。'])
    }
    if (dispatch.status === 'reserved' || dispatch.status === 'dispatching') {
      return guide('commander', 'batch-reconcile', '派发尚未结算：先查证再决定',
        '先按原 operationId 查证本次投递；未结算前该目标不接受新的派发尝试。',
        ['该目标已有未结算的投递尝试（契约 §5.2）。'])
    }
    if (!commander && !association && !dispatch.link) {
      return guide('commander', null, '目标工作区还没有项目指挥：先绑定再下发',
        '该工作区当前没有项目指挥绑定，派发会被拒绝（ROLE_NOT_BOUND）；先在目标工作区绑定项目指挥，再回到本目标下发。',
        ['未绑定项目指挥时 batch-dispatch-target 返回 409 ROLE_NOT_BOUND，指令不会到达任何会话。',
          '绑定后用同一个批次重新下发本目标即可，不必新建批次。'])
    }
    if (!association && !dispatch.link && ['pending', 'rejected', 'failed'].includes(dispatch.status)) {
      const retry = dispatch.status === 'pending' ? []
        : [`上次投递${dispatch.status === 'rejected' ? '被拒绝' : '失败'}（${dispatch.lastAttempt?.errorCode ?? '原因未知'}），已结算，可用新 requestId 重发。`]
      return guide('commander', 'batch-dispatch-target', '派发指令：把目标与验收写清楚',
        `用 batch-dispatch-target 下发正文，expectedRevision=${batch.revision}。`,
        [...retry, '正文至少写清：任务目标、范围边界、验收标准，以及交付物与证据放在哪里。', ...placed('<task-id>')])
    }
    if (!association) {
      return guide('commander', 'batch-accept-target', '接单：把已到达的指令关联成账本任务',
        '用 batch-accept-target 新建任务或填完整 taskRef；此后账本按任务 ID 引用。',
        ['派发已到达本工作区。接单后提交、审核、回报都引用同一个 taskId。'])
    }
    if (!association.result) {
      return guide('commander', 'batch-accept-reconcile', '接单结果未落定：先对账，不重复接单',
        '用 batch-accept-reconcile 查证上次接单结果。',
        [`接单意图已记录（mode=${association.intent?.mode ?? '未知'}），结果尚未落定。`])
    }
    const taskId = association.result.taskRef?.taskId ?? '<task-id>'
    if (delivery.state === 'pending') {
      return guide('executor', 'task-submit', '执行并提交：交证据版本，不交口头结论',
        '执行者用 task-submit 提交摘要与产物清单；提交即冻结版本，后续改动要新版本。',
        [`- 任务：${taskId}`, '- 摘要写清：做了什么、验证了什么、还剩什么。', ...placed(taskId)])
    }
    if (delivery.state === 'review_pending') {
      return guide('reviewer', 'task-review', '独立审核：审核同一提交版本',
        '独立审核者用 task-review 对当前 submissionId 给出通过或要求修改。',
        [`- 任务：${taskId}`, '- 提交者本人不能自审，同主体键会被拒绝（SELF_REVIEW_FORBIDDEN）。',
          '- 审核意见写清判定依据与缺失证据；通过后由项目指挥回报。'])
    }
    if (delivery.state === 'changes_requested') {
      return guide('executor', 'task-submit', '按审核意见重做并提交新版本',
        '修改后用 task-submit 提交新版本；旧审核结论不继承到新版本。',
        [`- 任务：${taskId}`, `- 上一版提交 ${String(delivery.submission?.submissionId ?? '').slice(0, 8)} 被要求修改。`, ...placed(taskId)])
    }
    if (!delivery.report) {
      return guide('commander', 'batch-report-target', '回报：引用已通过的提交与审核',
        '用 batch-report-target 回报同一 submissionId / reviewId 与证据路径。',
        [`- 任务：${taskId}`, '- 回报必须引用审核通过的那一版提交；独立性依据按实际来源如实标注。'])
    }
    return guide('commander', 'batch-close', '已回报：等齐其余目标后关批',
      `用 batch-close 固定每个目标的采纳回报或豁免，expectedRevision=${batch.revision}；关批后只允许对账、汇总与读取。`,
      [`- 任务：${taskId}`, `- 采纳回报：${delivery.report.reportPath}（r${delivery.report.reportRevision}）`,
        '- 关批前可用 batch-summary 核对各目标未回报原因。'])
  }

  /**
   * batch-list：按调用方可见范围列出批次，供共享看板选择目标（只读，无副作用）。
   * 项目角色只看到自己工作区有目标且可见的批次，数量与目录同时按同一范围裁剪。
   */
  async function batchList(auth, input) {
    const scope = scopeOf(auth)
    const wanted = input?.workspaceId === undefined ? null : identifier(input.workspaceId)
    const batches = []
    for (const batch of store.listBatches()) {
      const targets = store.listTargets(batch.batchId)
      const mine = targets.filter(target => visible(scope, target))
      if (!scope.all && mine.length === 0) continue
      if (wanted && !mine.some(target => target.workspaceId === wanted)) continue
      batches.push({
        batchId: batch.batchId, title: batch.title, state: batch.state, revision: batch.revision,
        sourceWorkspaceId: batch.sourceWorkspaceId, createdAt: batch.createdAt, closedAt: batch.closedAt,
        targetCount: targets.length, visibleTargetCount: mine.length,
      })
    }
    return { scope: scope.scope, batches }
  }

  /**
   * batch-board：返回批次全局看板，每个目标汇聚派发、接单、交付、审核、回报各维度状态。
   * 数据来自各权威来源，不在展示层另算一套（验收标准 AC-3）。
   */
  async function batchBoard(auth, input) {
    const scope = scopeOf(auth)
    const batchId = identifier(input.batchId)
    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    const allTargets = store.listTargets(batchId)
    const targets = allTargets.filter(target => visible(scope, target))
    const board = []
    for (const target of targets) {
      const attempts = store.listAttempts(batchId, target.targetId)
      const link = store.getDispatchLink(batchId, target.targetId)
      const association = store.getAssociation(batchId, target.targetId)
      const delivery = describeDelivery(batchId, target.targetId)
      const reason = unreportedReason(delivery)
      // 目标工作区是否已有项目指挥，决定派发能不能成立；解析失败按“没有”处理并如实展示。
      let commander = null
      try {
        commander = (await resolveTarget(target.workspaceId))?.commander ?? null
      } catch {
        commander = null
      }
      const lastAttempt = attempts.at(-1) ?? null
      const dispatch = {
        status: lastAttempt?.status ?? (link ? 'linked' : 'pending'),
        attemptCount: attempts.length,
        lastAttempt: lastAttempt ? {
          attemptNo: lastAttempt.attemptNo, operationId: lastAttempt.operationId,
          status: lastAttempt.status, commandId: lastAttempt.commandId,
          errorCode: lastAttempt.dispatchErrorCode, reservedAt: lastAttempt.reservedAt,
          updatedAt: lastAttempt.updatedAt,
        } : null,
        link: link ? { linkId: link.linkId, operationId: link.operationId, source: link.source } : null,
      }
      board.push({
        targetId: target.targetId,
        workspaceId: target.workspaceId,
        displayName: target.displayName,
        // 账本任务号来自接单结果本身；展示层只引用，不自己拼。
        taskId: association?.result?.taskRef?.taskId ?? null,
        commander: commander ? {
          sessionId: commander.sessionId, bindingId: commander.bindingId ?? null,
          revision: commander.revision ?? null, modelState: commander.modelState ?? null,
        } : null,
        dispatch: dispatch,
        association: association?.result ? {
          taskRef: association.result.taskRef,
          mode: association.result.mode,
          acceptedAt: association.result.acceptedAt,
        } : (association?.intent ? { stage: 'reserved', mode: association.intent.mode } : null),
        delivery: {
          state: delivery.state,
          submission: delivery.submission ? {
            submissionId: delivery.submission.submissionId, seq: delivery.submission.seq,
            summary: delivery.submission.summary, manifestHash: delivery.submission.manifestHash,
            principalKey: delivery.submission.principalKey, identitySource: delivery.submission.identitySource,
            createdAt: delivery.submission.createdAt,
          } : null,
          review: delivery.review ? {
            reviewId: delivery.review.reviewId, decision: delivery.review.decision,
            feedback: delivery.review.feedback, principalKey: delivery.review.principalKey,
            identitySource: delivery.review.identitySource, independenceVerified: delivery.review.independenceVerified,
            createdAt: delivery.review.createdAt,
          } : null,
          staleReview: delivery.staleReview ? {
            reviewId: delivery.staleReview.reviewId, decision: delivery.staleReview.decision,
            submissionId: delivery.staleReview.submissionId,
          } : null,
          report: delivery.report ? {
            reportId: delivery.report.reportId, reportRevision: delivery.report.reportRevision,
            reportPath: delivery.report.reportPath, reportHash: delivery.report.reportHash,
            createdAt: delivery.report.createdAt,
          } : null,
          independenceBasis: delivery.independenceBasis,
        },
        unreportedReason: reason,
        waiver: (() => {
          const row = store.getWaiver(batchId, target.targetId)
          return row ? { reason: row.reason, scope: row.scope, subject: row.subject,
            pendingOperationId: row.pendingOperationId, createdAt: row.createdAt } : null
        })(),
        // 角色化模板与下一步提示（契约 §3「界面可以生成当前操作提示」）。
        guide: guideFor(batch, target, dispatch, association, delivery, commander),
      })
    }
    return {
      batch: {
        batchId: batch.batchId, title: batch.title, state: batch.state,
        revision: batch.revision, createdAt: batch.createdAt, closedAt: batch.closedAt,
        closeDecision: batch.closeDecision ? JSON.parse(batch.closeDecision) : null,
      },
      scope: scope.scope,
      visibleTargetCount: targets.length,
      totalTargetCount: scope.all ? allTargets.length : targets.length,
      targets: board,
    }
  }

  /**
   * batch-artifacts：按目标和提交列出产物清单（路径、哈希、大小）。
   * 使前端可以"从项目行打开任务、产物与审核"（验收标准 AC-1）。
   */
  async function batchArtifacts(auth, input) {
    const scope = scopeOf(auth)
    const batchId = identifier(input.batchId)
    const targetId = identifier(input.targetId)
    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    const target = store.getTarget(batchId, targetId)
    if (!target) fail('TARGET_NOT_FOUND', 404)
    if (!visible(scope, target)) fail('WORKSPACE_FORBIDDEN', 403, '无权查看该目标产物')
    const submissions = store.listSubmissions(batchId, targetId)
    // 可选按 submissionId 过滤
    const filtered = input.submissionId
      ? submissions.filter(row => row.submissionId === input.submissionId)
      : submissions
    const result = []
    for (const sub of filtered) {
      const reviews = store.listReviews(batchId, targetId)
        .filter(row => row.submissionId === sub.submissionId)
      const reports = store.listReports(batchId, targetId)
        .filter(row => row.submissionId === sub.submissionId)
      result.push({
        submissionId: sub.submissionId,
        seq: sub.seq,
        summary: sub.summary,
        manifest: sub.manifest,
        manifestHash: sub.manifestHash,
        location: sub.location,
        principalKey: sub.principalKey,
        identitySource: sub.identitySource,
        createdAt: sub.createdAt,
        reviews: reviews.map(row => ({
          reviewId: row.reviewId, decision: row.decision, feedback: row.feedback,
          principalKey: row.principalKey, identitySource: row.identitySource,
          independenceVerified: row.independenceVerified, createdAt: row.createdAt,
        })),
        reports: reports.map(row => ({
          reportId: row.reportId, reportRevision: row.reportRevision,
          reportPath: row.reportPath, reportHash: row.reportHash, createdAt: row.createdAt,
        })),
      })
    }
    const attempts = store.listAttempts(batchId, targetId)
    const lastAttempt = attempts.at(-1) ?? null
    const link = store.getDispatchLink(batchId, targetId)
    const association = store.getAssociation(batchId, targetId)
    const delivery = describeDelivery(batchId, targetId)
    const dispatch = {
      status: lastAttempt?.status ?? (link ? 'linked' : 'pending'),
      attemptCount: attempts.length,
      lastAttempt: lastAttempt ? { attemptNo: lastAttempt.attemptNo, operationId: lastAttempt.operationId, status: lastAttempt.status, errorCode: lastAttempt.dispatchErrorCode } : null,
      link: link ? { linkId: link.linkId, operationId: link.operationId, source: link.source } : null,
    }
    let commander = null
    try {
      commander = (await resolveTarget(target.workspaceId))?.commander ?? null
    } catch {
      commander = null
    }
    return {
      batchId, targetId,
      displayName: target.displayName,
      commander: commander ? {
        sessionId: commander.sessionId, bindingId: commander.bindingId ?? null,
        revision: commander.revision ?? null, modelState: commander.modelState ?? null,
      } : null,
      // 任务号来自接单结果，供「从目标行打开账本任务」使用（AC-1）。
      taskRef: association?.result?.taskRef ?? null,
      guide: guideFor(batch, target, dispatch, association, delivery, commander),
      submissions: result,
    }
  }

  /** 汇总固定采纳版本，并逐目标写明未回报原因（契约 §3、§7.1）。 */
  function summaryMarkdown(batch, targets) {
    const lines = [`# 批次汇总：${batch.title}`, '', `- 批次：\`${batch.batchId}\``, `- 状态：${batch.state}`,
      `- 修订号：${batch.revision}`, `- 生成时间：${now()}`, '']
    const unreported = []
    lines.push('| 目标 | 工作区 | 派发 | 任务 | 当前提交 | 审核 | 独立性依据 | 回报 |')
    lines.push('|---|---|---|---|---|---|---|---|')
    for (const target of targets) {
      const delivery = describeDelivery(batch.batchId, target.targetId)
      const association = store.getAssociation(batch.batchId, target.targetId)
      const attempts = store.listAttempts(batch.batchId, target.targetId)
      const dispatchState = attempts.at(-1)?.status ?? (store.getDispatchLink(batch.batchId, target.targetId) ? 'linked' : 'pending')
      const submission = delivery.submission
      const review = delivery.review
      const basis = delivery.independenceBasis
        ? `${delivery.independenceBasis.identitySource}（${delivery.independenceBasis.verified ? '已核验' : '未核验'}）`
        : '—'
      const report = delivery.report ? `r${delivery.report.reportRevision} ${delivery.report.reportHash.slice(0, 12)}` : '未回报'
      const reason = unreportedReason(delivery)
      if (reason) unreported.push({ targetId: target.targetId, reason })
      lines.push(`| ${target.targetId} | ${target.workspaceId} | ${dispatchState} | ${association?.result?.taskRef?.taskId ?? '未关联'} | ${submission ? `${submission.submissionId.slice(0, 8)}(${submission.manifestHash.slice(0, 8)})` : '—'} | ${review ? review.decision : '—'} | ${basis} | ${report} |`)
    }
    lines.push('', '## 未回报目标', '')
    if (unreported.length === 0) lines.push('全部可见目标均已回报。')
    else for (const row of unreported) lines.push(`- \`${row.targetId}\`：${row.reason}`)
    return { markdown: `${lines.join('\n')}\n`, unreported }
  }

  async function batchSummary(auth, input) {
    if (!writeSummary) fail('TRACKER_UNAVAILABLE', 503)
    const scope = scopeOf(auth)
    assertManage(scope, 'batch-summary')
    const batchId = identifier(input.batchId)
    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    if (batch.schemaVersion !== BATCH_SCHEMA_VERSION) fail('SCHEMA_UNSUPPORTED', 409)
    const targets = store.listTargets(batchId)
    const { markdown, unreported } = summaryMarkdown(batch, targets)
    let written
    try {
      written = await writeSummary({ batchId, markdown })
    } catch (error) {
      if (error?.code) throw error
      fail('SUMMARY_WRITE_FAILED', 503, '汇总写入失败')
    }
    audit({ action: 'batch-summary', requestId: input.requestId ?? null, subject: subjectOf(auth), batchId, stage: 'committed',
      detail: { unreported: unreported.map(row => row.targetId), path: written?.path ?? null } })
    return {
      summary: {
        path: written?.path ?? null, sha256: written?.sha256 ?? null,
        targetCount: targets.length, unreported,
      },
    }
  }

  /**
   * batch-waive-target：总指挥或授权 owner 显式豁免某目标（契约 §3、§4）。
   *
   * 豁免只记录「这一目标不以回报结项」的理由、范围、主体与时间，不改写派发/交付状态；
   * 投递未知时保留原查证事项（pendingOperationId），关批后仍可对账。
   */
  async function batchWaiveTarget(auth, input) {
    const scopeInfo = scopeOf(auth)
    if (!scopeInfo.canManage) fail('MANAGEMENT_FORBIDDEN', 403, '豁免需要管理权限')
    const requestId = identifier(input.requestId)
    const batchId = identifier(input.batchId)
    const targetId = identifier(input.targetId)
    const reason = text(input.reason, 2000)
    const waiverScope = input.scope === undefined ? 'target' : text(input.scope, 40)
    if (!['target', 'batch'].includes(waiverScope)) fail('INVALID_FIELD', 400, 'scope 只能是 target 或 batch')

    const fingerprint = fingerprintOf({ action: 'batch-waive-target', batchId, targetId, reason, scope: waiverScope })
    const subject = subjectOf(auth)
    const existing = store.getOperation('batch-waive-target', requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) {
        fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于不同的豁免意图')
      }
      return { replayed: true, waiver: store.getWaiver(batchId, targetId), revision: store.getBatch(batchId).revision }
    }

    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    if (batch.state !== 'open') fail('BATCH_CLOSED', 409, '批次已关闭，只允许对账与读取')
    const target = store.getTarget(batchId, targetId)
    if (!target) fail('TARGET_NOT_FOUND', 404)
    if (!visible(scopeInfo, target)) fail('BATCH_NOT_FOUND', 404)
    // 已闭环的目标不需要豁免：豁免是「不采纳回报」的显式决定，不能覆盖既有证据。
    const delivery = describeDelivery(batchId, targetId)
    if (delivery.report) fail('WAIVE_NOT_NEEDED', 409, '该目标已有正式回报，无需豁免；如需作废请说明理由后另建批次')

    const stamp = now()
    const unsettled = store.findUnsettledAttempt(batchId, targetId)
    const waiver = {
      batchId, targetId, reason, scope: waiverScope, subject,
      pendingOperationId: unsettled?.operationId ?? null, createdAt: stamp,
    }
    store.tx(() => {
      store.upsertWaiver(waiver)
      store.insertOperation({
        action: 'batch-waive-target', requestId, subject, fingerprint, batchId, targetId,
        stage: 'committed', resultRef: waiver.pendingOperationId, createdAt: stamp, updatedAt: stamp,
      })
      store.bumpRevision(batchId, stamp)
      audit({
        batchId, targetId, action: 'batch-waive-target', subject, requestId, stage: 'committed',
        detail: { scope: waiverScope, reason, pendingOperationId: waiver.pendingOperationId },
      })
    })
    return { replayed: false, waiver: store.getWaiver(batchId, targetId), revision: store.getBatch(batchId).revision }
  }

  /**
   * batch-close：为每个目标固定采纳回报或批准豁免，然后关闭批次（契约 §3、§4）。
   *
   * 同一事务校验批次 revision、每目标的采纳引用与目标快照；未结算的投递尝试只有在
   * 显式豁免时才允许关批，原请求保留供查证。关批后只允许对账、汇总与读取。
   */
  async function batchClose(auth, input) {
    const scopeInfo = scopeOf(auth)
    if (!scopeInfo.all) fail('MANAGE_ALL_REQUIRED', 403, '只有对全批具备权限的主体可以关批')
    const requestId = identifier(input.requestId)
    const batchId = identifier(input.batchId)
    const expectedRevision = input.expectedRevision
    if (!Number.isSafeInteger(expectedRevision) || expectedRevision < 1) fail('INVALID_FIELD', 400, 'expectedRevision 无效')
    const adopt = input.adopt === undefined ? null : input.adopt
    if (adopt !== null && !Array.isArray(adopt)) fail('INVALID_FIELD', 400, 'adopt 必须是数组')
    const note = input.note === undefined ? null : text(input.note, 2000)

    const fingerprint = fingerprintOf({ action: 'batch-close', batchId, expectedRevision, adopt, note })
    const subject = subjectOf(auth)
    const existing = store.getOperation('batch-close', requestId)
    if (existing) {
      if (existing.subject !== subject || existing.fingerprint !== fingerprint) {
        fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于不同的关批意图')
      }
      const closed = store.getBatch(batchId)
      return { replayed: true, state: closed.state, closedAt: closed.closedAt, decision: closed.closeDecision }
    }

    const batch = store.getBatch(batchId)
    if (!batch) fail('BATCH_NOT_FOUND', 404)
    if (batch.state !== 'open') fail('BATCH_CLOSED', 409, '批次已关闭，只允许对账与读取')
    if (batch.revision !== expectedRevision) {
      fail('REVISION_CONFLICT', 409, `批次已变更（当前修订号 ${batch.revision}），请重新读取后再关批`)
    }

    const targets = store.listTargets(batchId)
    if (targets.length === 0) fail('CLOSE_UNSETTLED', 409, '批次没有目标，无法关批')
    const adopted = new Map()
    for (const row of adopt ?? []) {
      if (row === null || typeof row !== 'object') fail('INVALID_FIELD', 400, 'adopt 项必须是对象')
      const targetId = identifier(row.targetId)
      if (adopted.has(targetId)) fail('INVALID_FIELD', 400, `目标 ${targetId} 在 adopt 中重复`)
      const reportId = row.reportId === undefined ? null : identifier(row.reportId)
      const waived = row.waived === true
      if ((reportId === null) === (waived === false)) fail('INVALID_FIELD', 400, '每项必须给出 reportId 或 waived=true')
      adopted.set(targetId, { reportId, waived })
    }

    const entries = []
    const missing = []
    const unsettledTargets = []
    for (const target of targets) {
      const delivery = describeDelivery(batchId, target.targetId)
      const waiver = store.getWaiver(batchId, target.targetId)
      const choice = adopted.get(target.targetId) ?? null
      const attempt = store.findUnsettledAttempt(batchId, target.targetId)
      if (choice?.reportId) {
        if (!delivery.report || delivery.report.reportId !== choice.reportId) {
          fail('ADOPTION_MISMATCH', 409, `目标 ${target.targetId} 采纳的回报不是当前已通过的回报`)
        }
      }
      if (choice?.waived && delivery.report) {
        fail('ADOPTION_MISMATCH', 409, `目标 ${target.targetId} 已有正式回报，不能以豁免结项`)
      }
      if (choice?.waived && !waiver) {
        fail('WAIVER_REQUIRED', 409, `目标 ${target.targetId} 尚未记录豁免，请先调用 batch-waive-target`)
      }
      // 未结算的投递尝试：只有显式豁免才能关批（原请求保留供查证）。
      if (attempt && !waiver) {
        unsettledTargets.push({ targetId: target.targetId, operationId: attempt.operationId, status: attempt.status })
        continue
      }
      if (delivery.report) {
        entries.push({
          targetId: target.targetId, kind: 'report',
          reportId: delivery.report.reportId, reportRevision: delivery.report.reportRevision,
          reportHash: delivery.report.reportHash, reportPath: delivery.report.reportPath,
          submissionId: delivery.report.submissionId, reviewId: delivery.report.reviewId,
          independenceBasis: delivery.independenceBasis,
          pendingOperationId: attempt?.operationId ?? null,
        })
        continue
      }
      if (waiver) {
        entries.push({
          targetId: target.targetId, kind: 'waiver',
          waiver: { reason: waiver.reason, scope: waiver.scope, subject: waiver.subject, createdAt: waiver.createdAt },
          pendingOperationId: attempt?.operationId ?? waiver.pendingOperationId ?? null,
          unreportedReason: unreportedReason(delivery),
        })
        continue
      }
      missing.push({ targetId: target.targetId, reason: unreportedReason(delivery) })
    }
    if (unsettledTargets.length > 0) {
      fail('ATTEMPT_UNSETTLED', 409, `目标 ${unsettledTargets.map(row => row.targetId).join('、')} 仍有未结算的投递尝试；先查证结算，或显式豁免后再关批`)
    }
    if (missing.length > 0) {
      const error = fail('CLOSE_UNSETTLED', 409, `目标 ${missing.map(row => `${row.targetId}（${row.reason}）`).join('、')} 还没有回报或豁免`)
      throw error
    }

    const stamp = now()
    const decision = {
      closedAt: stamp, subject, note,
      targets: entries,
      // 关批依据固定：显示时直接用这份快照，不重新派生。
      basisHash: fingerprintOf(entries),
    }
    store.tx(() => {
      store.insertOperation({
        action: 'batch-close', requestId, subject, fingerprint, batchId, targetId: null,
        stage: 'committed', resultRef: decision.basisHash, createdAt: stamp, updatedAt: stamp,
      })
      store.closeBatch(batchId, decision, stamp)
      audit({
        batchId, action: 'batch-close', subject, requestId, stage: 'committed',
        detail: { basisHash: decision.basisHash, targets: entries.map(row => ({ targetId: row.targetId, kind: row.kind })) },
      })
    })
    const closed = store.getBatch(batchId)
    return { replayed: false, state: closed.state, closedAt: closed.closedAt, revision: closed.revision, decision }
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

  /** 端口缺失时对应动作不外露：契约 §7.1 的退化条款。 */
  function actionAvailable(action) {
    if (action.startsWith('batch-accept-')) return Boolean(resolveAcceptanceTask)
    if (action === 'task-submit') return Boolean(freezeArtifacts && recordSubmission)
    if (action === 'task-review') return Boolean(recordReview)
    if (action === 'batch-report-target') return Boolean(readEvidenceFile)
    if (action === 'batch-summary') return Boolean(writeSummary)
    return true
  }

  const handlers = {
    'batch-accept-target': batchAcceptTarget,
    'batch-accept-reconcile': batchAcceptReconcile,
    'batch-create': batchCreate,
    'batch-dispatch-target': batchDispatchTarget,
    'batch-get': batchGet,
    'batch-reconcile': batchReconcile,
    'batch-attach-dispatch': batchAttachDispatch,
    'principal-register': principalRegister,
    'principal-revoke': principalRevoke,
    'task-submit': taskSubmit,
    'task-review': taskReview,
    'batch-report-target': batchReportTarget,
    'batch-summary': batchSummary,
    // P1：共享看板、产物索引与批次目录。
    'batch-board': batchBoard,
    'batch-artifacts': batchArtifacts,
    'batch-list': batchList,
    'batch-waive-target': batchWaiveTarget,
    'batch-close': batchClose,
  }

  return {
    actions: ACTIONS.filter(action => actionAvailable(action)),
    /**
     * 统一入口。生产路径与测试路径调用的是同一个函数。
     * @param {string} action
     * @param {{kind?:string,sessionId?:string,workspaceId?:string,slot?:string}} auth
     */
    async request(action, auth, input = {}, call = {}) {
      if (!ACTIONS.includes(action)) fail('INVALID_ACTION', 400, '未知的批次动作')
      if (!actionAvailable(action)) fail('TRACKER_UNAVAILABLE', 503, '该宿主缺少对应能力')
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
