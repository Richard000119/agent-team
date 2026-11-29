import { BATCH_SCHEMA_VERSION } from './batch-store.js'

/**
 * 批次只读投影、共享看板、产物索引、角色化操作指引与批次汇总。
 *
 * 与 batch-service.js 写操作分离：所有状态派生仍以 store / resolveTarget / resolveAcceptanceTask
 * 为唯一权威来源，不在展示层另算一套（docs/batch-traceability-contract.md §3）。
 */
export function createBatchReadModels({
  store,
  scopeOf,
  visible,
  assertManage,
  subjectOf,
  audit,
  resolveTarget,
  resolveAcceptanceTask,
  writeSummary,
  fail,
  identifier,
  now,
}) {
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
        dispatch,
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

  return {
    describeAttempt,
    describeDelivery,
    unreportedReason,
    describeBatch,
    guideFor,
    batchGet,
    batchList,
    batchBoard,
    batchArtifacts,
    batchSummary,
  }
}
