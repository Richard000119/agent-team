import { randomUUID } from 'node:crypto'
import { appendFileSync, mkdirSync, readFileSync } from 'node:fs'
import { realpath } from 'node:fs/promises'
import { join } from 'node:path'
import { fail, lastAssistantText, sameRealPath } from './core.js'
import { createDispatchStore } from './model-dispatch-store.js'
import { pollEvery } from './poll-scheduler.js'
import { reportText } from './report-text.js'
import { createSessionDelivery } from './session-delivery.js'
import { createDurableInspectAdapter } from './session-inspect-durable.js'
import { createLedgerSyncWake } from './ledger-sync-wake.js'
import { createSessionRootStore } from './session-root-store.js'
import { readEvidenceIndex } from './evidence-index.js'
import { createAutoDecisionEngine } from './auto-decision.js'
import { advanceCursor, appendResult, readCommands, resolveTaskRef } from './worker-queue.js'

const MAX_LEGACY_REPORTED = 2000

/**
 * Background report sweeps and commander dispatch-queue processor.
 * - All timers run through `pollEvery` (non-overlapping, deduplicated warn logging).
 * - `legacyReported` is bounded to prevent unbounded memory growth in long-running sessions.
 * - `close()` stops all timers and closes all per-workspace sweep SQLite handles.
 */
export function createBackgroundSweeps({
  ctx,
  config,
  workspaceRoot,
  multi,
  contexts,
  serviceOf,
  dispatchStoreFor,
  callModelDispatch,
  bridgeRunner = null,
}) {
  const reportWorkStores = new Map()
  const durableInspect = createDurableInspectAdapter({ lookup: name => serviceOf(ctx, name) })
  const legacyReportPath = join(workspaceRoot, '.agent-team-model-dispatch', 'legacy-reports.jsonl')
  const legacyReported = new Set()

  function readOrgProjectSafe(canonicalRoot, workspaceId) {
    try {
      const raw = JSON.parse(readFileSync(join(canonicalRoot, '.agent-team-manager', 'org.json'), 'utf8'))
      return raw?.projects?.[workspaceId] ?? null
    } catch {
      return null
    }
  }

  function listRootBindingsSafe() {
    let roots = null
    try {
      roots = createSessionRootStore({ root: workspaceRoot, readOnly: true })
      return roots.listBindings()
    } catch {
      return []
    } finally {
      try { roots?.close() } catch { /* ignore */ }
    }
  }

  async function resolveAutoScopes() {
    const list = ctx.workspaceRegistry?.list?.() ?? []
    const scopes = []
    if (typeof multi === 'function' && multi()) {
      for (const row of list) {
        try {
          const context = await contexts.resolveContext(row.id, 'workspace-status')
          if (context.initialized && context.writable && context.capabilities.ledgerWrite) {
            scopes.push({ root: context.canonicalRoot, workspaceId: row.id })
          }
        } catch { /* isolate unavailable workspaces */ }
      }
      return scopes
    }
    for (const row of list) {
      try {
        if (await sameRealPath(row.path, workspaceRoot)) {
          scopes.push({ root: await realpath(row.path), workspaceId: row.id })
        }
      } catch { /* ignore */ }
    }
    return scopes
  }

  async function resolveAutoScope(workspaceId, operation) {
    if (typeof multi === 'function' && multi()) {
      const context = await contexts.resolveContext(workspaceId, operation)
      return { workspaceId: context.workspaceId, root: context.canonicalRoot }
    }
    const row = ctx.workspaceRegistry?.get?.(workspaceId)
    if (!row) throw fail('未知工作区', 403, 'WORKSPACE_FORBIDDEN')
    if (!(await sameRealPath(row.path, workspaceRoot))) {
      throw fail('当前未启用多工作区账本，仅支持主工作区自动决策', 403, 'WORKSPACE_FORBIDDEN')
    }
    return { workspaceId: row.id, root: await realpath(row.path) }
  }

  async function resolveDecisionTarget(workspaceId, canonicalRoot, auditRoleKey = 'audit') {
    const projectOrg = readOrgProjectSafe(canonicalRoot, workspaceId)
    const orgRoles = projectOrg?.roles && typeof projectOrg.roles === 'object' ? projectOrg.roles : {}
    for (const key of [auditRoleKey, 'audit', 'reviewer', 'qa']) {
      const slot = key ? orgRoles[key] : null
      if (slot?.sessionId) return { sessionId: slot.sessionId, source: `org:${key}`, label: `组织角色 ${key}` }
    }
    const bindings = listRootBindingsSafe()
    for (const slotName of [`role:${auditRoleKey}`, 'role:audit', 'role:reviewer', 'role:qa']) {
      const row = bindings.find(item => item.slot === slotName && item.scope === workspaceId)
      if (row?.sessionId) return { sessionId: row.sessionId, source: slotName, label: `角色 ${slotName.slice(5)}` }
    }
    const commander = bindings.find(item => item.slot === 'project-commander' && item.scope === workspaceId)
    if (commander?.sessionId) return { sessionId: commander.sessionId, source: 'project-commander', label: '项目指挥（代审）' }
    if (projectOrg?.commander?.sessionId) return { sessionId: projectOrg.commander.sessionId, source: 'org:commander', label: '项目指挥（代审）' }
    const overall = bindings.find(item => item.slot === 'overall-commander')
    if (overall?.sessionId) return { sessionId: overall.sessionId, source: 'overall-commander', label: '总指挥（代审）' }
    return null
  }

  async function resolveCommanderTarget(workspaceId, canonicalRoot) {
    const bindings = listRootBindingsSafe()
    const commander = bindings.find(item => item.slot === 'project-commander' && item.scope === workspaceId)
    if (commander?.sessionId) return { sessionId: commander.sessionId, source: 'project-commander', label: '项目指挥' }
    const projectOrg = readOrgProjectSafe(canonicalRoot, workspaceId)
    if (projectOrg?.commander?.sessionId) return { sessionId: projectOrg.commander.sessionId, source: 'org:commander', label: '项目指挥' }
    return null
  }

  const autoDecision = createAutoDecisionEngine({
    scopes: resolveAutoScopes,
    resolveScope: resolveAutoScope,
    readLedger: async scope => {
      if (!bridgeRunner) throw fail('账本桥接器不可用', 503, 'BRIDGE_UNAVAILABLE')
      return bridgeRunner.run(scope.root, { action: 'snapshot' })
    },
    readEvidence: readEvidenceIndex,
    runCommand: async (root, argv) => {
      if (!bridgeRunner) throw fail('账本桥接器不可用', 503, 'BRIDGE_UNAVAILABLE')
      return bridgeRunner.run(root, { action: 'command', argv })
    },
    resolveDecisionTarget,
    resolveCommanderTarget,
    inspectSession: async sessionId => {
      const snap = await durableInspect.inspect(sessionId, {})
      return lastAssistantText(snap?.events ?? [], 6000)
    },
    deliver: {
      available: () => typeof serviceOf(ctx, 'sessionController')?.prompt === 'function',
      deliver: input => createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver(input),
    },
  })
  const ledgerSyncWake = createLedgerSyncWake({
    enabled: config.ledgerSync?.enabled === true,
    wake: config.ledgerSync?.wake === true,
    scopes: async () => {
      const scopes = []
      for (const row of ctx.workspaceRegistry?.list?.() ?? []) {
        try {
          const context = await contexts.resolveContext(row.id, 'workspace-status')
          if (context.initialized && context.writable && context.capabilities.ledgerWrite) {
            scopes.push({ root: context.canonicalRoot, workspaceId: row.id })
          }
        } catch { /* isolate unavailable workspaces */ }
      }
      return scopes
    },
    binding: async workspaceId => {
      let roots = null
      try {
        roots = createSessionRootStore({ root: workspaceRoot, readOnly: true })
        const row = roots.listBindings().find(item => item.slot === 'project-commander' && item.scope === workspaceId)
        return row ? { sessionId: row.sessionId, revision: row.revision } : null
      } catch {
        return null
      } finally {
        try { roots?.close() } catch { /* ignore */ }
      }
    },
    delivery: {
      available: () => typeof serviceOf(ctx, 'sessionController')?.prompt === 'function',
      deliver: input => createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver(input),
    },
  })

  function rememberLegacyKey(key) {
    if (legacyReported.has(key)) legacyReported.delete(key)
    legacyReported.add(key)
    while (legacyReported.size > MAX_LEGACY_REPORTED) {
      const oldest = legacyReported.values().next().value
      legacyReported.delete(oldest)
    }
  }

  try {
    for (const line of readFileSync(legacyReportPath, 'utf8').split(/\r?\n/)) {
      if (line.trim()) {
        try {
          const parsed = JSON.parse(line)
          if (typeof parsed?.key === 'string' && parsed.key) rememberLegacyKey(parsed.key)
        } catch { /* torn line */ }
      }
    }
  } catch { /* first run */ }

  function receiptFile() {
    const dir = join(workspaceRoot, '.agent-team-model-dispatch')
    mkdirSync(dir, { recursive: true })
    return join(dir, 'receipts.jsonl')
  }

  function appendReceipt(record) {
    appendFileSync(receiptFile(), JSON.stringify({ ...record, at: new Date().toISOString() }) + '\n', 'utf8')
  }

  async function sweepModelReports() {
    const mode = String(config.modelDispatch?.notifyMode ?? 'failures')
    const reportBody = config.modelDispatch?.reportBody !== false
    let stores
    if (typeof multi === 'function' && multi()) {
      let scopes = []
      try {
        const roots = createSessionRootStore({ root: workspaceRoot, readOnly: true })
        try { scopes = [...new Set(roots.listBindings().filter(row => row.slot === 'project-commander').map(row => row.scope))] } finally { roots.close() }
      } catch { scopes = [] }
      stores = []
      for (const scope of scopes) {
        try {
          const base = ctx.workspaceRegistry.get(scope)?.path ?? workspaceRoot
          let store = reportWorkStores.get(base)
          if (!store) { store = createDispatchStore({ root: base }); reportWorkStores.set(base, store) }
          stores.push(store)
        } catch { /* a broken workspace must not stop the others */ }
      }
    } else {
      stores = [dispatchStoreFor()]
    }
    const controller = serviceOf(ctx, 'sessionController')
    for (const store of stores) {
      if (typeof store.listKind !== 'function') continue
      for (const dispatch of store.listKind('dispatch')) {
        if (!dispatch || dispatch.reportDeliveredAt) continue
        const preview = store.get(dispatch.previewId)
        const commanderSessionId = preview?.binding?.rootSessionId ?? null
        if (dispatch.status === 'failed') {
          const line = '[FAIL] ' + String(preview?.taskRef?.taskId ?? dispatch.taskId ?? '?') + ' ' + String(dispatch.errorCode ?? 'FAILED')
          try { appendReceipt({ kind: 'fail', receipt: line, dispatchId: dispatch.dispatchId, role: dispatch.role ?? null }) } catch { /* file best effort */ }
          try { store.update(dispatch.dispatchId, { reportDeliveredAt: Date.now(), receipt: line }) } catch { continue }
          if ((mode === 'failures' || mode === 'push') && commanderSessionId) {
            try { await createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver({ requestId: 'fail-' + dispatch.dispatchId, sessionId: commanderSessionId, text: line }) } catch { /* delivery best effort */ }
          }
          continue
        }
        if (dispatch.status !== 'accepted' || !dispatch.childId) continue
        let events = []
        try { events = (await controller.inspect(dispatch.childId))?.events ?? [] } catch { continue }
        if (![...events].reverse().some(event => event?.type === 'turn/end')) continue
        const line = (dispatch.role ? dispatch.role + '：' : '') + 'ok'
        const body = lastAssistantText(events, 4000)
        try { appendReceipt({ kind: 'ok', receipt: line, dispatchId: dispatch.dispatchId, role: dispatch.role ?? null, task: preview?.taskRef?.taskId ?? null, reportChars: body.length }) } catch { /* file best effort */ }
        try { store.update(dispatch.dispatchId, { reportDeliveredAt: Date.now(), receipt: line, reportChars: body.length }) } catch { continue }
        if (mode === 'push' && commanderSessionId) {
          try { await createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver({ requestId: 'ack-' + dispatch.dispatchId, sessionId: commanderSessionId, text: line }) } catch { /* delivery best effort */ }
        }
        if (reportBody !== false && commanderSessionId) {
          try {
            await createSessionDelivery({ lookup: key => serviceOf(ctx, key) }).deliver({ requestId: 'report-' + dispatch.dispatchId, sessionId: commanderSessionId, text: reportText(dispatch, preview, body) })
            try { store.update(dispatch.dispatchId, { reportBodyDeliveredAt: Date.now() }) } catch { /* record best effort */ }
          } catch { /* delivery best effort */ }
        }
      }
    }
  }

  async function sweepLegacyReports() {
    if (config.modelDispatch?.reportBody === false) return
    let ids = []
    try { ids = (ctx.workspaceRegistry?.list?.() ?? []).map(row => row.id).filter(id => typeof id === 'string') } catch { return }
    for (const id of ids) {
      let outcomes
      try { outcomes = (await contexts.resolveContext(id, 'command-outcome'))?.stores?.outcomes } catch { continue }
      if (typeof outcomes?.list !== 'function') continue
      let rows = []
      try { rows = outcomes.list({ workspaceId: id, limit: 20 }) } catch { continue }
      for (const record of rows) {
        if (!record?.parentSessionId || !record?.childSessionId) continue
        if (record.state !== 'settled') continue
        const key = id + ':' + record.requestId
        if (legacyReported.has(key)) continue
        let events = []
        try { events = (await durableInspect.inspect(record.childSessionId, {}))?.events ?? [] } catch { continue }
        if (![...events].reverse().some(event => event?.type === 'turn/end')) continue
        const body = lastAssistantText(events, 4000)
        const taskId = record.taskIdentity?.taskId || record.requestId
        rememberLegacyKey(key)
        try {
          await createSessionDelivery({ lookup: name => serviceOf(ctx, name) }).deliver({
            requestId: 'legacy-report-' + record.requestId,
            sessionId: record.parentSessionId,
            text: reportText({ taskId, role: null, target: { kind: 'auto' }, childId: record.childSessionId }, null, body),
          })
          try {
            mkdirSync(join(workspaceRoot, '.agent-team-model-dispatch'), { recursive: true })
            appendFileSync(legacyReportPath, JSON.stringify({ key, requestId: record.requestId, workspaceId: id, at: Date.now() }) + '\n')
          } catch { /* marker best effort */ }
        } catch {
          legacyReported.delete(key)
        }
      }
    }
  }

  async function processDispatchQueue() {
    const { entries, offset, ends } = readCommands(workspaceRoot)
    if (!entries.length) return
    const defaults = config.modelDispatch ?? {}
    const appendResultAt = (index, result) => { appendResult(workspaceRoot, result); advanceCursor(workspaceRoot, ends[index]) }
    for (const [index, entry] of entries.entries()) {
      try {
        if (entry.op !== 'dispatch-worker') { appendResultAt(index, { op: entry.op, ok: false, error: 'UNSUPPORTED_OP' }); continue }
        const resolved = resolveTaskRef(workspaceRoot, { slug: entry.slug, taskId: entry.taskId })
        if (resolved.error) { appendResultAt(index, { op: entry.op, ok: false, error: resolved.error, slug: entry.slug, taskId: entry.taskId }); continue }
        const workspaceId = resolved.taskRef.workspaceId
        const roots = createSessionRootStore({ root: workspaceRoot, readOnly: true })
        let binding
        try { binding = roots.listBindings().find(row => row.slot === 'project-commander' && row.scope === workspaceId) } finally { roots.close() }
        if (!binding) { appendResultAt(index, { op: entry.op, ok: false, error: 'COMMANDER_NOT_BOUND', workspaceId, slug: entry.slug, taskId: entry.taskId }); continue }
        const rootSessionId = binding.sessionId
        const source = await callModelDispatch({ action: 'task-source', workspaceId, rootSessionId, taskRef: resolved.taskRef })
        if (source.status !== 200) { appendResultAt(index, { op: entry.op, ok: false, error: source.body?.error?.code ?? 'TASK_SOURCE_FAILED', slug: entry.slug, taskId: entry.taskId }); continue }
        const allowed = Array.isArray(defaults.allowedRoutes) ? defaults.allowedRoutes : []
        const selection = entry.model && entry.model.provider && entry.model.model ? entry.model : allowed[0]
        if (!selection) { appendResultAt(index, { op: entry.op, ok: false, error: 'ROUTE_NOT_ALLOWED', slug: entry.slug, taskId: entry.taskId }); continue }
        const prepared = await callModelDispatch({ action: 'prepare', workspaceId, rootSessionId, taskRef: resolved.taskRef, role: entry.role ?? '', promptExtra: entry.promptExtra ?? '', expectedTaskVersionToken: source.body.data.taskVersionToken, choice: { mode: 'explicit', selection }, requestId: randomUUID() })
        if (prepared.status !== 200) { appendResultAt(index, { op: entry.op, ok: false, error: prepared.body?.error?.code ?? 'PREPARE_FAILED', slug: entry.slug, taskId: entry.taskId }); continue }
        const preview = prepared.body.data
        const confirmed = await callModelDispatch({ action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: randomUUID(), confirmed: true })
        appendResultAt(index, { op: entry.op, ok: confirmed.status === 200, dispatchId: confirmed.body?.data?.dispatchId ?? null, childId: confirmed.body?.data?.childId ?? null, role: entry.role ?? null, error: confirmed.status === 200 ? null : (confirmed.body?.error?.code ?? 'CONFIRM_FAILED'), slug: entry.slug, taskId: entry.taskId })
      } catch (error) {
        appendResultAt(index, { op: entry.op, ok: false, error: error?.code ?? 'QUEUE_FAILED', message: error?.message ?? String(error), slug: entry.slug ?? null, taskId: entry.taskId ?? null })
      }
    }
    advanceCursor(workspaceRoot, offset)
  }

  function start() {
    const ledgerEnabled = config.ledgerSync?.enabled === true
    ledgerSyncWake.setRunning(ledgerEnabled)
    const stopLedger = ledgerEnabled
      ? pollEvery('ledger-sync-wake', 10000, ledgerSyncWake.sweep, { logger: ctx.logger }) : () => {}
    const stopModel = pollEvery('model-report-sweep', 15000, sweepModelReports, { logger: ctx.logger })
    const stopLegacy = pollEvery('legacy-report-sweep', 15000, sweepLegacyReports, { logger: ctx.logger })
    const stopQueue = pollEvery('dispatch-queue', 10000, processDispatchQueue, { logger: ctx.logger })
    const stopAutoDecision = pollEvery('auto-decision-sweep', 12000, autoDecision.sweepAll, { logger: ctx.logger })
    return () => {
      stopLedger()
      ledgerSyncWake.setRunning(false)
      stopModel()
      stopLegacy()
      stopQueue()
      stopAutoDecision()
      for (const store of reportWorkStores.values()) {
        try { store.close?.() } catch { /* already closed */ }
      }
      reportWorkStores.clear()
    }
  }

  return { sweepModelReports, sweepLegacyReports, processDispatchQueue, ledgerSyncWake, autoDecision, start }
}
