// 批次动作的传输层。契约 §4：写操作接受 requestId，响应返回稳定对象标识、
// 当前操作阶段和安全错误。服务端从登录或宿主会话获取主体和授权。

const FIELDS = {
  'batch-create': ['requestId', 'sourceWorkspaceId', 'title', 'targets'],
  'batch-dispatch-target': ['requestId', 'batchId', 'targetId', 'expectedRevision', 'text'],
  'batch-accept-target': ['requestId', 'batchId', 'targetId', 'expectedRevision', 'createTask', 'taskRef'],
  'batch-accept-reconcile': ['batchId', 'targetId', 'requestId', 'takeover'],
  'batch-get': ['batchId', 'requestId', 'targetId'],
  'batch-reconcile': ['operationId', 'batchId', 'targetId', 'requestId'],
  'batch-attach-dispatch': ['requestId', 'batchId', 'targetId', 'workspaceId', 'operationId', 'originalRequestId', 'reason'],
  'principal-register': ['requestId', 'principalKey', 'label', 'workspaceId', 'roles', 'identitySource', 'sessionId', 'note'],
  'principal-revoke': ['requestId', 'principalKey', 'reason'],
  'task-submit': ['requestId', 'batchId', 'targetId', 'expectedRevision', 'summary', 'artifacts'],
  'task-review': ['requestId', 'batchId', 'targetId', 'expectedRevision', 'submissionId', 'decision', 'feedback'],
  'batch-report-target': ['requestId', 'batchId', 'targetId', 'expectedRevision', 'submissionId', 'reviewId',
    'reportPath', 'reportRevision', 'leftovers'],
  'batch-summary': ['batchId', 'requestId'],
  // P1：共享看板、产物索引与批次目录（只读）。
  'batch-board': ['batchId'],
  'batch-artifacts': ['batchId', 'targetId', 'submissionId'],
  'batch-list': ['workspaceId'],
  // P1 收口：豁免与关批（契约 §3、§4）。
  'batch-waive-target': ['requestId', 'batchId', 'targetId', 'expectedRevision', 'reason', 'scope'],
  'batch-close': ['requestId', 'batchId', 'expectedRevision', 'adopt', 'note'],
}

const object = value => value !== null && typeof value === 'object' && !Array.isArray(value)
const err = (code, status = 400, message = code) => Object.assign(Error(message), { code, status })

function exact(value, keys) {
  if (!object(value)) throw err('INVALID_FIELD')
  for (const key of Object.keys(value)) if (!keys.includes(key)) throw err('UNKNOWN_FIELD')
}

/** 校验请求体。返回交给服务层的输入（去掉 action）。 */
export function validateBatchRequest(body) {
  if (!object(body)) throw err('INVALID_JSON')
  const action = body.action
  if (typeof action !== 'string' || !FIELDS[action]) throw err('INVALID_FIELD')
  exact(body, ['action', ...FIELDS[action]])
  if (Buffer.byteLength(JSON.stringify(body)) > 1000000) throw err('BODY_TOO_LARGE', 413)

  const input = { ...body }
  delete input.action

  if (action === 'batch-create') {
    if (typeof input.requestId !== 'string' || !input.requestId.trim()) throw err('INVALID_FIELD')
    if (typeof input.sourceWorkspaceId !== 'string' || !input.sourceWorkspaceId.trim()) throw err('INVALID_FIELD')
    if (typeof input.title !== 'string' || !input.title.trim() || input.title.length > 200) throw err('INVALID_FIELD')
    if (!Array.isArray(input.targets) || input.targets.length === 0) throw err('INVALID_FIELD')
    for (const entry of input.targets) {
      exact(entry, ['targetId', 'workspaceId', 'displayName'])
      if (typeof entry.targetId !== 'string' || !entry.targetId.trim()) throw err('INVALID_FIELD')
      if (entry.workspaceId !== undefined && (typeof entry.workspaceId !== 'string' || !entry.workspaceId.trim())) throw err('INVALID_FIELD')
      if (entry.displayName !== undefined && typeof entry.displayName !== 'string') throw err('INVALID_FIELD')
    }
  }
  if (action === 'batch-dispatch-target') {
    if (typeof input.requestId !== 'string' || !input.requestId.trim()) throw err('INVALID_FIELD')
    for (const key of ['batchId', 'targetId']) if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw err('INVALID_FIELD')
    if (typeof input.text !== 'string' || !input.text.trim() || input.text.length > 30000) throw err('INVALID_FIELD')
  }
  if (action === 'batch-accept-target') {
    const requiredText = value => typeof value === 'string' && value.trim() && value.length <= 4000
    for (const key of ['requestId', 'batchId', 'targetId']) if (!requiredText(input[key])) throw err('INVALID_FIELD')
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw err('INVALID_FIELD')
    if ((input.createTask === undefined) === (input.taskRef === undefined)) throw err('INVALID_FIELD')
    if (input.taskRef !== undefined) {
      const keys = ['workspaceId', 'workspaceKey', 'missionId', 'missionGeneration', 'taskEntityId', 'taskGeneration', 'taskId']
      exact(input.taskRef, [...keys, 'projectId', 'legacySlug'])
      for (const key of keys) if (!requiredText(input.taskRef[key])) throw err('INVALID_FIELD')
      for (const key of ['projectId', 'legacySlug']) {
        if (input.taskRef[key] !== undefined && !requiredText(input.taskRef[key])) throw err('INVALID_FIELD')
      }
    } else {
      const keys = ['workspaceKey', 'missionId', 'missionGeneration', 'taskId', 'title', 'team', 'role', 'acceptance']
      exact(input.createTask, [...keys, 'description', 'dependsOn'])
      for (const key of keys) if (!requiredText(input.createTask[key])) throw err('INVALID_FIELD')
      for (const key of ['description', 'dependsOn']) {
        if (input.createTask[key] !== undefined && typeof input.createTask[key] !== 'string') throw err('INVALID_FIELD')
      }
    }
  }
  if (action === 'batch-waive-target') {
    for (const key of ['requestId', 'batchId', 'targetId', 'reason']) {
      if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    }
    if (input.reason.length > 2000) throw err('INVALID_FIELD')
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw err('INVALID_FIELD')
    if (input.scope !== undefined && !['target', 'batch'].includes(input.scope)) throw err('INVALID_FIELD')
  }
  if (action === 'batch-close') {
    for (const key of ['requestId', 'batchId']) {
      if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    }
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw err('INVALID_FIELD')
    if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 2000)) throw err('INVALID_FIELD')
    if (input.adopt !== undefined) {
      if (!Array.isArray(input.adopt) || input.adopt.length > 200) throw err('INVALID_FIELD')
      for (const row of input.adopt) {
        exact(row, ['targetId', 'reportId', 'waived'])
        if (typeof row.targetId !== 'string' || !row.targetId.trim()) throw err('INVALID_FIELD')
        if (row.reportId !== undefined && (typeof row.reportId !== 'string' || !row.reportId.trim())) throw err('INVALID_FIELD')
        if (row.waived !== undefined && row.waived !== true) throw err('INVALID_FIELD')
      }
    }
  }
  if (action === 'batch-accept-reconcile') {
    for (const key of ['batchId', 'targetId']) {
      if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    }
    if (input.takeover !== undefined && input.takeover !== true) throw err('INVALID_FIELD')
    if (input.takeover === true && (typeof input.requestId !== 'string' || !input.requestId.trim())) throw err('INVALID_FIELD')
    if (input.takeover !== true && input.requestId !== undefined) throw err('INVALID_FIELD')
  }
  if (action === 'batch-get') {
    const hasBatch = typeof input.batchId === 'string' && input.batchId.trim()
    const hasRequest = typeof input.requestId === 'string' && input.requestId.trim()
    if (!hasBatch && !hasRequest) throw err('INVALID_FIELD')
    if (input.targetId !== undefined && (typeof input.targetId !== 'string' || !input.targetId.trim())) throw err('INVALID_FIELD')
  }
  if (action === 'batch-reconcile') {
    const hasOperation = typeof input.operationId === 'string' && input.operationId.trim()
    const hasTarget = typeof input.batchId === 'string' && input.batchId.trim() && typeof input.targetId === 'string' && input.targetId.trim()
    if (!hasOperation && !hasTarget) throw err('INVALID_FIELD')
    if (input.requestId !== undefined && (typeof input.requestId !== 'string' || !input.requestId.trim())) throw err('INVALID_FIELD')
  }
  if (action === 'batch-attach-dispatch') {
    for (const key of ['requestId', 'batchId', 'targetId', 'workspaceId', 'operationId']) {
      if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    }
    if (input.originalRequestId !== undefined && (typeof input.originalRequestId !== 'string' || !input.originalRequestId.trim())) throw err('INVALID_FIELD')
    if (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 1000)) throw err('INVALID_FIELD')
  }
  if (action === 'principal-register') {
    for (const key of ['requestId', 'principalKey', 'label', 'workspaceId']) {
      if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > 500) throw err('INVALID_FIELD')
    }
    if (!Array.isArray(input.roles) || input.roles.length === 0) throw err('INVALID_FIELD')
    if (input.roles.some(role => role !== 'executor' && role !== 'reviewer')) throw err('INVALID_FIELD')
    if (input.identitySource !== undefined && !['host-live-share', 'owner-registration'].includes(input.identitySource)) throw err('INVALID_FIELD')
    if (input.sessionId !== undefined && (typeof input.sessionId !== 'string' || !input.sessionId.trim() || input.sessionId.length > 200)) throw err('INVALID_FIELD')
    if (input.note !== undefined && (typeof input.note !== 'string' || input.note.length > 500)) throw err('INVALID_FIELD')
  }
  if (action === 'principal-revoke') {
    for (const key of ['requestId', 'principalKey']) {
      if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    }
    if (input.reason !== undefined && (typeof input.reason !== 'string' || input.reason.length > 500)) throw err('INVALID_FIELD')
  }
  if (action === 'task-submit') {
    for (const key of ['requestId', 'batchId', 'targetId']) {
      if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    }
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw err('INVALID_FIELD')
    if (typeof input.summary !== 'string' || !input.summary.trim() || input.summary.length > 4000) throw err('INVALID_FIELD')
    if (input.artifacts !== undefined) {
      if (!Array.isArray(input.artifacts) || input.artifacts.length > 64) throw err('INVALID_FIELD')
      for (const file of input.artifacts) {
        exact(file, ['path', 'role'])
        if (typeof file.path !== 'string' || !file.path.trim() || file.path.length > 500) throw err('INVALID_FIELD')
        if (file.role !== undefined && !['deliverable', 'evidence'].includes(file.role)) throw err('INVALID_FIELD')
      }
    }
  }
  if (action === 'task-review') {
    for (const key of ['requestId', 'batchId', 'targetId', 'submissionId']) {
      if (typeof input[key] !== 'string' || !input[key].trim()) throw err('INVALID_FIELD')
    }
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw err('INVALID_FIELD')
    if (!['approved', 'changes_requested', 'rejected'].includes(input.decision)) throw err('INVALID_FIELD')
    if (input.feedback !== undefined && (typeof input.feedback !== 'string' || input.feedback.length > 2000)) throw err('INVALID_FIELD')
  }
  if (action === 'batch-report-target') {
    for (const key of ['requestId', 'batchId', 'targetId', 'submissionId', 'reviewId', 'reportPath']) {
      if (typeof input[key] !== 'string' || !input[key].trim() || input[key].length > 500) throw err('INVALID_FIELD')
    }
    if (!Number.isSafeInteger(input.expectedRevision) || input.expectedRevision < 1) throw err('INVALID_FIELD')
    if (input.reportRevision !== undefined && (!Number.isSafeInteger(input.reportRevision) || input.reportRevision < 1)) throw err('INVALID_FIELD')
    if (input.leftovers !== undefined) {
      if (!Array.isArray(input.leftovers) || input.leftovers.length > 100) throw err('INVALID_FIELD')
      if (input.leftovers.some(item => typeof item !== 'string' || item.length > 500)) throw err('INVALID_FIELD')
    }
  }
  if (action === 'batch-summary') {
    if (typeof input.batchId !== 'string' || !input.batchId.trim()) throw err('INVALID_FIELD')
    if (input.requestId !== undefined && (typeof input.requestId !== 'string' || !input.requestId.trim())) throw err('INVALID_FIELD')
  }
  if (action === 'batch-board') {
    if (typeof input.batchId !== 'string' || !input.batchId.trim()) throw err('INVALID_FIELD')
  }
  if (action === 'batch-artifacts') {
    if (typeof input.batchId !== 'string' || !input.batchId.trim()) throw err('INVALID_FIELD')
    if (typeof input.targetId !== 'string' || !input.targetId.trim()) throw err('INVALID_FIELD')
    if (input.submissionId !== undefined && (typeof input.submissionId !== 'string' || !input.submissionId.trim())) throw err('INVALID_FIELD')
  }
  if (action === 'batch-list') {
    if (input.workspaceId !== undefined && (typeof input.workspaceId !== 'string' || !input.workspaceId.trim())) throw err('INVALID_FIELD')
  }
  return input
}

/**
 * @param {object} options
 * @param {object} options.service      createBatchService 的返回值
 * @param {(body:object, call:object)=>Promise<object>} [options.resolveAuth] 主体与授权来源
 */
export function createBatchApi({ service, resolveAuth } = {}) {
  if (!service) throw Error('批次 API 缺少服务')
  return {
    capabilities: { actions: service.actions, objectLevelAuthorization: true, recoveryByOperationId: true },
    async handle(body, call = {}) {
      try {
        const input = validateBatchRequest(body)
        const auth = resolveAuth ? await resolveAuth(body, call) : { kind: 'owner' }
        const result = await service.request(body.action, auth, input, call)
        return { ok: true, status: 200, body: { ok: true, ...result } }
      } catch (error) {
        const status = error?.status ?? 503
        return {
          ok: false,
          status,
          body: {
            ok: false,
            error: {
              code: typeof error?.code === 'string' ? error.code : 'STORAGE_UNAVAILABLE',
              message: error?.message ?? '批次操作失败',
              ...(error?.currentRevision !== undefined ? { currentRevision: error.currentRevision } : {}),
              ...(error?.currentSubmissionId ? { currentSubmissionId: error.currentSubmissionId } : {}),
              ...(error?.operationId ? { operationId: error.operationId } : {}),
              ...(error?.attemptNo ? { attemptNo: error.attemptNo } : {}),
            },
          },
        }
      }
    },
  }
}
