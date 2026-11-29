import { createHash } from 'node:crypto'
import { fail } from './core.js'
import { identityText } from './identity-prompts.js'
import { createRootAuthority } from './root-authority.js'
import { createSessionDelivery } from './session-delivery.js'

const COMMANDER_CODE_TEXT = {
  IDEMPOTENCY_CONFLICT: '该工作区已用不同参数创建过项目指挥；同一参数重复点击是幂等回放，换模型请重新选择后再提交。',
  MODEL_REQUIRED: '该指挥会话的模型尚未就绪，请先在「角色绑定」里确认模型。',
  ROLE_NOT_BOUND: '该工作区还没有项目指挥绑定。',
  ENSURE_FAILED: '项目指挥会话未创建成功。',
  SESSION_NOT_FOUND: '会话刚创建时宿主还没把它写到磁盘，校验读不到；稍等几秒重试一次。若持续出现，请重启 DSH 后再试。',
  MODEL_SELECTION_UNKNOWN: '会话日志里还没看到这次模型选择，稍后重试即可。',
  CREATE_ID_CHANGED: '宿主给回了另一个会话 ID（目标会话已存在或被占用），已停止以免覆盖它。',
}

/**
 * Portfolio collaboration status and batch provisioning handlers extracted from src/index.js:
 * - `collab-status`
 * - `project-commanders-ensure`
 * - `workspaces-ensure`
 */
export function createCollabHandlers({ ctx, workspaceRoot, multi, contexts, lifecycle, serviceOf }) {
  const makeAuthority = () => createRootAuthority({
    controlRoot: workspaceRoot,
    registry: ctx.workspaceRegistry,
    lookup: key => serviceOf(ctx, key),
    authorizeWorkspace: (id, action) => contexts.resolveContext(id, action),
  })

  async function collabStatus(body, registered) {
    const authority = makeAuthority()
    const ids = [...new Set(Array.isArray(body.workspaceIds)
      ? body.workspaceIds.filter(id => typeof id === 'string' && id)
      : ctx.workspaceRegistry.list().map(row => row.id))]
    const bindings = await authority.inspect(registered.id).then(result => result.bindings).catch(() => null)
    const slotRow = row => row ? { sessionId: row.sessionId, bindingId: row.bindingId ?? null, revision: row.revision ?? null, modelState: row.modelState ?? null, workspaceId: row.workspaceId ?? null } : null
    const sessionPresent = async sessionId => {
      if (typeof sessionId !== 'string' || !sessionId) return false
      try { if (ctx.sessions?.get?.(sessionId)) return true } catch { /* not registered live */ }
      try { const stat = await ctx.sessionPersistence?.stat?.(sessionId); return Boolean(stat?.header) } catch { return false }
    }
    const recordedOverall = Array.isArray(bindings) ? bindings.find(row => row.slot === 'overall-commander') : null
    const overallReal = recordedOverall ? await sessionPresent(recordedOverall.sessionId) : false
    const overallBinding = overallReal ? recordedOverall : null
    const overallState = !recordedOverall ? 'unbound' : (overallReal ? 'ready' : 'session-missing')
    const rows = await Promise.all(ids.map(async id => {
      const registryRow = ctx.workspaceRegistry.get(id)
      let enabled = null, enabledAt = null, authorized = false
      try {
        const { workspace } = await lifecycle.request({ action: 'workspace-status', workspaceId: id })
        authorized = workspace?.authorized === true
        if (authorized && !workspace.markerError && typeof workspace.initialized === 'boolean') {
          enabled = workspace.initialized
          enabledAt = enabled ? workspace.enabledAt ?? null : null
        }
      } catch { /* unreadable status is unknown */ }
      const commanderKnown = authorized && Array.isArray(bindings)
      return {
        workspaceId: id,
        title: registryRow?.title ?? null,
        path: registryRow?.canonicalRoot ?? registryRow?.path ?? null,
        enabled, enabledAt, commanderKnown,
        projectCommander: commanderKnown ? slotRow(bindings.find(row => row.slot === 'project-commander' && row.workspaceId === id)) : null,
        roleBindings: commanderKnown
          ? bindings
              .filter(row => typeof row.slot === 'string' && row.slot.startsWith('role:') && row.workspaceId === id && row.sessionId)
              .map(row => ({ ...slotRow(row), slot: row.slot, role: row.slot.slice(5) }))
          : [],
        overallCommander: commanderKnown ? slotRow(overallBinding) : null,
        overallStation: overallBinding?.workspaceId ?? null,
        overallState,
        station: Boolean(overallBinding && overallBinding.workspaceId === id),
      }
    }))
    return { ok: true, workspaceId: body.workspaceId, rows }
  }

  async function ensureProjectCommanders({ selection, workspaceIds, targetIds, replace = false, title = '项目指挥', deliverIdentity = false }) {
    if (!selection || typeof selection.provider !== 'string' || typeof selection.model !== 'string') {
      throw fail('INVALID_FIELD', 400, 'INVALID_FIELD')
    }
    const digest = createHash('sha256').update([selection.provider, selection.model, selection.reasoningEffort ?? '', title, 'v2'].join('|')).digest('hex').slice(0, 10)
    const authority = makeAuthority()
    const ids = Array.isArray(workspaceIds) ? workspaceIds.filter(id => typeof id === 'string' && id) : targetIds
    const deliverIdentityText = async (id, sessionId) => {
      if (deliverIdentity !== true || !sessionId) return null
      try {
        const record = ctx.workspaceRegistry.get(id) ?? {}
        const text = identityText('project-commander', {
          workspaceId: id,
          workspaceTitle: record.title ?? record.name ?? id,
          workspacePath: record.path ?? id,
        })
        const outcome = await createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver({ requestId: 'pc-identity-' + id + '-' + digest, sessionId, text })
        return { status: outcome.status, ...(outcome.failureCode ? { code: outcome.failureCode } : {}) }
      } catch (error) {
        return { status: 'failed', code: String(error?.code ?? error?.message ?? error) }
      }
    }
    const rows = []
    for (const id of ids) {
      const row = { workspaceId: id }
      try {
        const snapshot = await authority.inspect(id)
        const existing = (snapshot.bindings ?? []).find(binding => binding.slot === 'project-commander' && binding.workspaceId === id) ?? null
        if (existing && replace !== true) {
          rows.push({ ...row, status: 'kept', sessionId: existing.sessionId, bindingId: existing.bindingId, revision: existing.revision, modelState: existing.modelState ?? null, identity: await deliverIdentityText(id, existing.sessionId) })
          continue
        }
        const revision = Number.isSafeInteger(snapshot.slotRevisions?.['project-commander:' + id]) ? snapshot.slotRevisions['project-commander:' + id] : 0
        let sessionId = existing?.sessionId ?? null, modelState = existing?.modelState ?? null
        if (!sessionId) {
          const ensured = await authority.ensure({ operationId: 'pc-ensure-' + id + '-' + digest, workspaceId: id, mode: 'new', modelPolicy: 'explicit', selection, title })
          if (!ensured?.sessionId || !['created', 'dispatching'].includes(ensured.operation?.state)) {
            throw Object.assign(new Error(ensured?.operation?.error?.message || '项目指挥官会话未创建'), { code: ensured?.operation?.error?.code || 'ENSURE_FAILED' })
          }
          sessionId = ensured.sessionId
          modelState = ensured.operation?.modelState ?? null
        }
        const bound = await authority.bind({ operationId: 'pc-bind-' + id + '-' + digest, workspaceId: id, slot: 'project-commander', sessionId, expectedRevision: revision })
        rows.push({ ...row, status: 'bound', sessionId, bindingId: bound?.binding?.bindingId ?? null, revision: bound?.binding?.revision ?? null, modelState, identity: await deliverIdentityText(id, sessionId) })
      } catch (error) {
        const code = error?.code ?? null
        rows.push({ ...row, status: 'failed', code, message: COMMANDER_CODE_TEXT[code] ?? error?.message ?? String(error) })
      }
    }
    return rows
  }

  async function ensureWorkspacesOrCommanders(body) {
    if (!multi()) throw fail('多工作区模式未开启', 400, 'MULTI_REQUIRED')
    const requestedIds = Array.isArray(body.workspaceIds) ? body.workspaceIds.filter(id => typeof id === 'string' && id) : []
    const targetIds = requestedIds.length ? requestedIds : ctx.workspaceRegistry.list().map(row => row.id)
    if (body.action === 'project-commanders-ensure') {
      const rows = await ensureProjectCommanders({
        selection: body.selection,
        workspaceIds: body.workspaceIds,
        targetIds,
        replace: body.replace === true,
        title: body.title ?? '项目指挥',
        deliverIdentity: body.deliverIdentity === true,
      })
      return { ok: true, workspaceId: body.workspaceId, rows }
    }
    const rows = []
    for (const id of targetIds) {
      const row = { workspaceId: id }
      try {
        const status = await lifecycle.request({ action: 'workspace-status', workspaceId: id })
        if (status.workspace?.initialized === true) {
          rows.push({ ...row, status: 'enabled', kept: true, initialized: true, enabledAt: status.workspace.enabledAt ?? null, requestId: status.workspace.requestId ?? null })
          continue
        }
        const preview = await lifecycle.request({ action: 'workspace-migration-preview', workspaceId: id, migrationId: 'batch-' + id })
        const blockers = (preview.conflicts ?? []).filter(conflict => ['PATH_FORBIDDEN', 'PATH_UNAVAILABLE'].includes(conflict.kind))
        if (blockers.length) {
          rows.push({ ...row, status: 'blocked', code: blockers[0].kind, message: blockers.map(conflict => conflict.message).filter(Boolean).join('；') || '预检存在阻断冲突', conflicts: blockers })
          continue
        }
        const registration = preview.identityRegistration ?? null
        const identityDecision = registration?.fingerprint
          ? { fingerprint: registration.fingerprint, newProjectSlugs: (registration.candidates ?? []).map(candidate => candidate.legacySlug).filter(slug => typeof slug === 'string' && slug) }
          : null
        const enabled = await lifecycle.request({ action: 'workspace-enable', workspaceId: id, requestId: 'batch-enable-' + id, confirmed: true, ...(identityDecision ? { identityDecision } : {}) })
        rows.push({ ...row, status: 'enabled', kept: false, initialized: enabled.workspace?.initialized === true, enabledAt: enabled.workspace?.enabledAt ?? null, requestId: enabled.workspace?.requestId ?? null, import: enabled.import ?? null, notice: enabled.notice ?? null })
      } catch (error) {
        rows.push({ ...row, status: 'failed', code: error?.code ?? null, message: error?.message ?? String(error) })
      }
    }
    let commanders = null
    if (body.withCommanders === true) {
      const ready = rows.filter(row => row.status === 'enabled').map(row => row.workspaceId)
      commanders = ready.length
        ? await ensureProjectCommanders({ selection: body.selection, workspaceIds: ready, targetIds, replace: body.replace === true, title: body.title ?? '项目指挥', deliverIdentity: body.deliverIdentity === true })
        : []
    }
    return { ok: true, workspaceId: body.workspaceId, rows, commanders }
  }

  async function disableWorkspaces(body) {
    if (!multi()) throw fail('多工作区模式未开启', 400, 'MULTI_REQUIRED')
    const requestedIds = Array.isArray(body.workspaceIds) ? body.workspaceIds.filter(id => typeof id === 'string' && id) : []
    const targetIds = requestedIds.length ? requestedIds : ctx.workspaceRegistry.list().map(row => row.id)
    const rows = []
    for (const id of targetIds) {
      const row = { workspaceId: id }
      try {
        const status = await lifecycle.request({ action: 'workspace-status', workspaceId: id })
        if (status.workspace?.initialized !== true) {
          rows.push({ ...row, status: 'disabled', kept: true, initialized: false })
          continue
        }
        const disabled = await lifecycle.request({ action: 'workspace-disable', workspaceId: id, confirmed: true })
        rows.push({ ...row, status: 'disabled', kept: false, initialized: disabled.workspace?.initialized === true, disabledAt: disabled.workspace?.disabledAt ?? null, notice: disabled.notice ?? null })
      } catch (error) {
        rows.push({ ...row, status: 'failed', code: error?.code ?? null, message: error?.message ?? String(error) })
      }
    }
    return { ok: true, workspaceId: body.workspaceId, rows }
  }

  return { collabStatus, ensureWorkspacesOrCommanders, disableWorkspaces }
}
