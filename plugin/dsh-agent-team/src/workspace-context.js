// WB-NEXT-005 — per-registered-workspace context and data routing.
//
// Frozen contract: projects/workbench-next/artifacts/WB-NEXT-003/c1-identity-context.md
// (with revision-r1.md). This module is the ONLY place that turns a host
// registry workspaceId into a canonical root plus per-root stores. Request
// bodies never supply a directory: `resolveContext` accepts a registry ID and
// an operation name, nothing else (c1 §2.1, c6 G1/G2).
//
// Semantics (c1 §2.2, order frozen):
//   1. field validation (workspaceId text, operation in OPERATION_CAPABILITY)
//   2. registry resolution (forged / unknown ID -> WORKSPACE_FORBIDDEN 403)
//   3. realpath / case / 8.3 canonicalisation + store-dir symlink policy
//   4. capability probe for the operation (CAPABILITY_UNAVAILABLE 503 + reasons)
//   5. initialization / writability gate (WORKSPACE_NOT_INITIALIZED 409,
//      ROOT_NOT_WRITABLE 403); workspace-enable / workspace-migration-apply
//      use the R1 special probe (registered+authorized+writable+python only)
//   6. per-canonicalRoot cached stores, opened under a per-root mutex.
//
// Pure reads never create directories, databases or WAL files (c1 §2.6):
// manager/attention/outcomes reads are ENOENT-safe, the dispatch store opens
// read-only until a real write upgrades it, hostReadonly is the immutable
// read-only accessor, and the p0 python store opens mode=rw (no create).

import { realpath, stat, access } from 'node:fs/promises'
import { existsSync, lstatSync, constants } from 'node:fs'
import { join, resolve, normalize } from 'node:path'
import { text } from './core.js'
import { managerStore } from './manager-store.js'
import { attentionStore } from './attention.js'
import { createCommandOutcomes } from './command-outcome.js'
import { p0Store } from './p0-store.js'
import { createDispatchStore } from './model-dispatch-store.js'
import { createReadOnlyStore } from './host-readonly-store.js'
import { createSessionRootStore } from './session-root-store.js'
import { loadMappingDocument, DEFAULT_MAPPING_PATH, findProjectByWorkspaceId } from './project-identity.js'

/** The six frozen capabilities (c1 §2.1). */
export const CAPABILITIES = Object.freeze(['sessionCreate', 'roleBind', 'ledgerRead', 'ledgerWrite', 'taskDispatch', 'aiDraft'])

/**
 * operation -> required capability (c1 §2.1, R1 adds `artifact`).
 * An operation absent from this table is rejected with INVALID_ACTION.
 * `workspace-enable` / `workspace-migration-apply` map to ledgerWrite for
 * CLASSIFICATION only; their actual gate is the R1 special probe below.
 */
export const OPERATION_CAPABILITY = Object.freeze({
  // reads
  'snapshot': 'ledgerRead', 'project-board': 'ledgerRead', 'evidence': 'ledgerRead', 'artifact': 'ledgerRead', 'observe': null, 'agents': null,
  'context': 'ledgerRead', 'relation-read': 'ledgerRead', 'loop-read': 'ledgerRead',
  'command-outcome': 'ledgerRead', 'workspace-status': null, 'overview': null,
  'session-root-list': 'roleBind', 'session-root-inspect': 'roleBind', 'model-catalog': null,
  'session-root-abandon': 'roleBind',
  'session-root-model-check': 'roleBind', 'session-root-model-repair': 'roleBind',
  'command-message-inspect': 'roleBind', 'command-message-reconcile': 'roleBind',
  'task-dispatch-status': 'ledgerRead', 'task-dispatch-reconcile': 'ledgerRead',
  'p0-read': 'ledgerRead', 'p0-draft-get': 'ledgerRead', 'p0-request-get': 'ledgerRead',
  'p0-reference-preview': 'ledgerRead', 'p0-plan-validate': 'ledgerRead', 'p0-export': 'ledgerRead',
  'auto-decision-status': 'ledgerRead',
  // writes
  'batch-accept-target': 'ledgerWrite', 'command': 'ledgerWrite', 'task-progress': 'ledgerWrite', 'task-acceptance': 'ledgerWrite', 'context-save': 'ledgerWrite',
  'auto-decision-config': 'ledgerWrite', 'auto-decision-run': 'ledgerWrite',
  // P0-4 交付面：冻结证据/写账本/读回报都需要工作区可写与真实账本能力。
  'batch-task-submit': 'ledgerWrite', 'batch-task-review': 'ledgerWrite', 'batch-report-target': 'ledgerWrite',
  'context-decision': 'ledgerWrite', 'attention': 'ledgerWrite', 'management-dispatch': 'taskDispatch',
  'task-dispatch': 'taskDispatch', 'agent-message': 'taskDispatch',
  'workspace-enable': 'ledgerWrite', 'workspace-migration-apply': 'ledgerWrite',
  'workspace-migration-preview': null, 'workspace-migration-export': null,
  'session-root-ensure': 'sessionCreate', 'session-root-bind': 'roleBind',
  'command-message-send': 'roleBind', 'command-message-reply': 'roleBind', 'command-message-review': 'roleBind',
  'org-bind': 'roleBind', 'org-unbind': 'roleBind', 'org-profile': 'ledgerWrite', 'org-dispatch': 'taskDispatch',
  // 0.7.3 recovery entries for organization writes: same gate as session-root-abandon /
  // command-message-reconcile (they settle a roots-ledger binding operation, never create one).
  'org-reconcile': 'roleBind', 'org-abandon': 'roleBind',
  'p0-bind': 'ledgerWrite', 'p0-draft-save': 'ledgerWrite', 'p0-reference-freeze': 'ledgerWrite',
  'p0-plan-confirm': 'ledgerWrite', 'p0-plan-cancel': 'ledgerWrite',
  'ai-draft-generate': 'aiDraft', 'ai-draft-status': 'aiDraft', 'ai-draft-cancel': 'aiDraft',
  // control plane (registry + realpath only, no ledger capability)
  'agent-interrupt': null, 'org': 'ledgerRead',
})

/** The 18 frozen reason keys (c1 §2.4). null = available / no reason. */
export const REASON_KEYS = Object.freeze([
  'HOST_UNAVAILABLE', 'MODEL_SERVICES_UNAVAILABLE', 'CREATE_UNAVAILABLE', 'DELIVERY_UNAVAILABLE',
  'STORAGE_UNAVAILABLE', 'TRACKER_ABSENT', 'PYTHON_UNAVAILABLE', 'WORKSPACE_NOT_INITIALIZED',
  'ROOT_NOT_WRITABLE', 'OUTCOME_SUBSCRIPTION_UNAVAILABLE', 'AI_DRAFT_DISABLED', 'MODEL_CATALOG_UNAVAILABLE',
  'WORKSPACE_FORBIDDEN', 'PATH_FORBIDDEN', 'MAPPING_NOT_FOUND', 'MAPPING_UNREADABLE',
  'IDENTITY_UNKNOWN', 'DISPOSED',
])

/** R1 special-probe operations: initialization entries, exempt from initialized/TRACKER_ABSENT. */
const INIT_EXCEPTION_OPERATIONS = Object.freeze(['workspace-enable', 'workspace-migration-apply'])

/** Per-root store directories whose symlink spelling is a path-policy violation (c1 §2.2 step 3). */
const POLICY_DIRECTORIES = Object.freeze(['.agent-team-manager', '.agent-team-workbench-p0', '.agent-team-model-dispatch', 'projects'])

const DEFAULT_FLAGS = Object.freeze({ multiWorkspaceLedger: false, unifiedCommandEntry: true, unifiedDispatch: false, aiDraft: false })

const reject = (code, status, message, extra = {}) => { throw Object.assign(new Error(message), { code, status }, extra) }

// Windows paths are case-insensitive; two registry IDs whose realpaths differ
// only in case (or 8.3 spelling, already expanded by realpath) share one entry.
function pathKey(value) {
  const clean = normalize(resolve(value)).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? clean.toLowerCase() : clean
}

// The dispatch store opens READ-ONLY first (missing file -> empty view, zero
// mkdir/db/WAL). The first real write upgrades to the writable handle; reads
// then go through the writable handle so an immutable snapshot never hides a
// committed write (c1 §2.6: write operations open writable, reads stay pure).
function lazyDispatchStore(root) {
  let readOnlyHandle = null
  let writableHandle = null
  let closed = false
  const assertOpen = () => { if (closed) reject('STORAGE_UNAVAILABLE', 503, '分派存储已关闭') }
  const forRead = () => {
    assertOpen()
    if (writableHandle) return writableHandle
    if (!readOnlyHandle) readOnlyHandle = createDispatchStore({ root, readOnly: true })
    return readOnlyHandle
  }
  const forWrite = () => {
    assertOpen()
    if (!writableHandle) {
      if (readOnlyHandle) { try { readOnlyHandle.close() } catch { /* ignore */ } readOnlyHandle = null }
      writableHandle = createDispatchStore({ root })
    }
    return writableHandle
  }
  return {
    get: id => forRead().get(id),
    recover: (...args) => forWrite().recover(...args),
    prepare: (...args) => forWrite().prepare(...args),
    reserve: (...args) => forWrite().reserve(...args),
    update: (...args) => forWrite().update(...args),
    close() {
      closed = true
      try { readOnlyHandle?.close() } catch { /* ignore */ }
      try { writableHandle?.close() } catch { /* ignore */ }
      readOnlyHandle = writableHandle = null
    },
  }
}

/**
 * Create the singleton workspace-context factory (c1 §2.1).
 *
 * deps (frozen): registry, controlRoot, python, bridge, lookup, flags, logger.
 * `subscribeOutcomes` is an OPTIONAL wiring seam for the frozen shared ctx.on
 * subscription (c4 §2.6): index.js installs the single host subscription in
 * apply() and hands each per-root outcomes table to the shared fan-out through
 * this callback. Without it the per-root tables report subscription
 * unavailable (taskDispatch then fails with OUTCOME_SUBSCRIPTION_UNAVAILABLE).
 */
export function createWorkspaceContextFactory(deps = {}) {
  const { registry, controlRoot, python, bridge, lookup = () => undefined, logger } = deps
  const flags = { ...DEFAULT_FLAGS, ...(deps.flags ?? {}) }
  const subscribeOutcomes = typeof deps.subscribeOutcomes === 'function' ? deps.subscribeOutcomes : null
  const entries = new Map()   // pathKey(canonicalRoot) -> entry
  const pendingCloses = new Set()
  const idRoots = new Map()   // workspaceId -> pathKey (invalidate lookup)
  let disposed = false

  const flagsKey = () => JSON.stringify(flags)
  const service = name => { try { return lookup(name) ?? undefined } catch { return undefined } }
  const pythonOk = () => typeof python === 'string' && python.trim().length > 0

  function openStores(entry) {
    const root = entry.canonicalRoot
    const outcomes = createCommandOutcomes({ root })
    // Subscription wiring is read-safe: an empty table never persists (the
    // persistIfDirty guard), so opening a fresh root creates no file.
    try {
      if (subscribeOutcomes) subscribeOutcomes(outcomes)
      else outcomes.installSubscription(undefined)
    } catch (error) {
      logger?.warn?.('workspace outcome subscription wiring failed: %s', error?.message)
      try { outcomes.installSubscription(undefined) } catch { /* ignore */ }
    }
    const mappingLoaded = loadMappingDocument(join(root, DEFAULT_MAPPING_PATH))
    const mapping = mappingLoaded.exists && !mappingLoaded.corrupt ? mappingLoaded.mapping : null
    entry.mappingLoaded = mappingLoaded
    entry.stores = {
      manager: managerStore(root),
      attention: attentionStore(root),
      outcomes,
      p0: p0Store({ root, python }),
      dispatch: lazyDispatchStore(root),
      hostReadonly: createReadOnlyStore({ root }),
      mapping,
    }
  }

  // Capability probes (c1 §2.3). READ-ONLY: no probe creates a directory, a
  // database or a WAL file. The roots-storage probe opens the GLOBAL control
  // root store through the read-only mode (missing file -> empty view).
  async function probe(entry) {
    const root = entry.canonicalRoot
    const host = service('sessionController')
    const llm = service('llm')
    const defaultModel = service('agentDefaultModel')
    const subagents = service('subagents')
    const registryOk = typeof registry?.get === 'function'
    const trackerPresent = existsSync(join(root, 'agent_team.py'))
    let projectsReadable = true
    const projectsDir = join(root, 'projects')
    if (existsSync(projectsDir)) {
      try { await access(projectsDir, constants.R_OK) } catch { projectsReadable = false }
    }
    const ledgerRead = trackerPresent && pythonOk() && projectsReadable
    const ledgerReadReason = !trackerPresent ? 'TRACKER_ABSENT' : !pythonOk() ? 'PYTHON_UNAVAILABLE' : !projectsReadable ? 'PATH_FORBIDDEN' : null

    let rootsOk = true
    try {
      const rootsProbe = createSessionRootStore({ root: controlRoot, readOnly: true })
      rootsProbe.close()
    } catch { rootsOk = false }
    const inspectOk = typeof host?.inspect === 'function'
    const roleBind = rootsOk && registryOk && inspectOk
    const roleBindReason = !rootsOk ? 'STORAGE_UNAVAILABLE' : (!registryOk || !inspectOk) ? 'HOST_UNAVAILABLE' : null

    const modelReady = typeof llm?.resolveCallConfig === 'function' && typeof defaultModel?.currentSelection === 'function'
    const createFns = typeof host?.create === 'function' && typeof host?.selectModel === 'function'
    const sessionCreate = registryOk && inspectOk && modelReady && createFns
    const sessionCreateReason = (!registryOk || !inspectOk) ? 'HOST_UNAVAILABLE' : !modelReady ? 'MODEL_SERVICES_UNAVAILABLE' : !createFns ? 'CREATE_UNAVAILABLE' : null

    const deliveryOk = typeof host?.prompt === 'function' || typeof subagents?.prompt === 'function'
    const subscriptionOk = entry.stores.outcomes.subscription().available === true
    const taskDispatch = roleBind && deliveryOk && subscriptionOk
    const taskDispatchReason = !roleBind ? (roleBindReason ?? 'STORAGE_UNAVAILABLE') : !deliveryOk ? 'DELIVERY_UNAVAILABLE' : !subscriptionOk ? 'OUTCOME_SUBSCRIPTION_UNAVAILABLE' : null

    const aiDraft = flags.aiDraft === true && typeof llm?.resolveCallConfig === 'function' && typeof host?.modelCatalog === 'function'
    const aiDraftReason = flags.aiDraft !== true ? 'AI_DRAFT_DISABLED' : typeof llm?.resolveCallConfig !== 'function' ? 'MODEL_SERVICES_UNAVAILABLE' : typeof host?.modelCatalog !== 'function' ? 'MODEL_CATALOG_UNAVAILABLE' : null

    entry.capabilities = { sessionCreate, roleBind, ledgerRead, ledgerWrite: false, taskDispatch, aiDraft }
    entry.reasons = {
      sessionCreate: sessionCreateReason, roleBind: roleBindReason, ledgerRead: ledgerReadReason,
      ledgerWrite: ledgerReadReason, taskDispatch: taskDispatchReason, aiDraft: aiDraftReason,
    }
    entry.trackerPresent = trackerPresent
  }

  // initialized / writable are re-probed on EVERY resolve (cheap fs probes):
  // a root must never keep a stale write permission (c1 §2.5).
  async function probeWriteState(entry) {
    const root = entry.canonicalRoot
    entry.initialized = existsSync(join(root, '.agent-team-manager', 'workspace.json')) && existsSync(join(root, 'agent_team.py'))
    try { await access(root, constants.W_OK); entry.writable = true } catch { entry.writable = false }
    entry.capabilities.ledgerWrite = entry.capabilities.ledgerRead && entry.initialized && entry.writable
    entry.reasons.ledgerWrite = entry.reasons.ledgerRead ?? (!entry.initialized ? 'WORKSPACE_NOT_INITIALIZED' : !entry.writable ? 'ROOT_NOT_WRITABLE' : null)
  }

  async function ensureEntry(entry) {
    const fresh = () => entry.stores && !entry.probeDirty && entry.flagsKey === flagsKey()
    if (fresh()) return
    const task = async () => {
      if (fresh()) return
      if (!entry.stores) openStores(entry)
      await probe(entry)
      entry.probeDirty = false
      entry.flagsKey = flagsKey()
    }
    // Per-root open mutex: different roots bootstrap in parallel, one root
    // never opens its stores twice concurrently (c1 §2.5).
    entry.opening = (entry.opening ?? Promise.resolve()).then(task, task)
    await entry.opening
  }

  function identityFor(entry, workspaceId) {
    const loaded = entry.mappingLoaded
    const identity = { projectId: null, mappingVersion: 0, unknownReason: null }
    let reason = null
    if (!loaded?.exists) { identity.unknownReason = 'MAPPING_NOT_FOUND'; reason = 'MAPPING_NOT_FOUND' }
    else if (loaded.corrupt) { identity.unknownReason = 'MAPPING_UNREADABLE'; reason = 'MAPPING_UNREADABLE' }
    else {
      identity.mappingVersion = loaded.mapping?.schemaVersion ?? 0
      const project = findProjectByWorkspaceId(loaded.mapping, workspaceId)
      if (project?.projectId) identity.projectId = project.projectId
      else { identity.unknownReason = 'IDENTITY_UNKNOWN'; reason = 'IDENTITY_UNKNOWN' }
    }
    return { identity, reason }
  }

  function closeEntry(entry) {
    try { entry.stores?.hostReadonly?.close?.() } catch { /* ignore */ }
    try { entry.stores?.dispatch?.close?.() } catch { /* ignore */ }
    let flushed
    try { flushed = entry.stores?.outcomes?.close?.() } catch { /* ignore */ }
    entry.stores = null
    entry.probeDirty = true
    // Detach synchronously (invalidate callers depend on that), but keep the
    // async disk drain in the factory lifetime. Disposing a root must not return
    // while its queued persistence can still recreate files after cleanup.
    const closing = Promise.resolve(flushed).catch(() => {})
    pendingCloses.add(closing)
    closing.then(() => pendingCloses.delete(closing))
    return closing
  }

  async function resolveContext(workspaceId, operation) {
    if (disposed) reject('DISPOSED', 503, '工作区上下文已关闭')
    // Step 1 — field validation.
    const id = text(workspaceId, 'workspaceId', 200)
    if (typeof operation !== 'string' || !Object.hasOwn(OPERATION_CAPABILITY, operation)) {
      reject('INVALID_ACTION', 400, `不支持的操作：${String(operation)}`)
    }
    // Step 2 — registry resolution. The registry is the ONLY authority for
    // workspaceId; a record that contradicts the requested ID is refused.
    const record = registry?.get?.(id)
    if (!record || typeof record !== 'object') reject('WORKSPACE_FORBIDDEN', 403, '未知工作区；请先在 DSH 中打开该工作区。')
    if (record.id !== undefined && record.id !== id) reject('WORKSPACE_FORBIDDEN', 403, '工作区身份与注册表记录不符')
    if (typeof record.path !== 'string' || !record.path) reject('WORKSPACE_FORBIDDEN', 403, '注册表记录缺少工作区路径')
    // Step 3 — realpath canonicalisation (case / 8.3 merge) + path policy.
    let canonicalRoot
    try {
      canonicalRoot = await realpath(record.path)
      if (!(await stat(canonicalRoot)).isDirectory()) reject('WORKSPACE_FORBIDDEN', 403, '注册工作区路径不是目录')
    } catch (error) {
      if (error?.code === 'WORKSPACE_FORBIDDEN') throw error
      // Keep the underlying fs code visible (EPERM/EACCES/ENOENT...): a
      // permission failure must never be misreported as an identity success.
      reject(`WORKSPACE_FORBIDDEN:${error?.code ?? 'FS_PROBE_FAILED'}`, 403, `工作区路径不可用（${error?.code ?? '未知原因'}）`)
    }
    for (const name of POLICY_DIRECTORIES) {
      const candidate = join(canonicalRoot, name)
      if (existsSync(candidate) && lstatSync(candidate).isSymbolicLink()) {
        reject('PATH_FORBIDDEN', 403, `工作区存储目录不允许符号链接：${name}`)
      }
    }
    const key = pathKey(canonicalRoot)
    let entry = entries.get(key)
    if (entry && entry.canonicalRoot !== canonicalRoot) {
      // Registry path changed spelling to a different canonical root: the old
      // stores must not keep their write permission (c1 §2.5).
      closeEntry(entry)
      entries.delete(key)
      entry = null
    }
    if (!entry) {
      entry = { canonicalRoot, workspaceIds: new Set(), stores: null, probeDirty: true, flagsKey: null, opening: null, initialized: false, writable: false }
      entries.set(key, entry)
    }
    entry.workspaceIds.add(id)
    idRoots.set(id, key)
    // Step 6 (bootstrap) — cached stores under the per-root mutex.
    await ensureEntry(entry)
    await probeWriteState(entry)
    const { identity, reason: identityReason } = identityFor(entry, id)
    const reasons = { ...entry.reasons, identity: identityReason }
    // Step 4 — capability gate. ledgerWrite is gated on its ledgerRead base
    // here; the initialized/writable sub-conditions are step 5's own codes.
    const required = OPERATION_CAPABILITY[operation]
    const special = INIT_EXCEPTION_OPERATIONS.includes(operation)
    const gateExtra = { capability: required, reasons: { ...reasons }, workspaceId: id }
    if (special) {
      // R1 special probe: registered+authorized+writable+python; explicitly
      // skips TRACKER_ABSENT and initialized (empty root can be enabled).
      if (!pythonOk()) { entry.probeDirty = true; reject('PYTHON_UNAVAILABLE', 503, 'Python 未配置；无法初始化工作区', gateExtra) }
      if (!entry.writable) { entry.probeDirty = true; reject('ROOT_NOT_WRITABLE', 403, '工作区根目录不可写', gateExtra) }
    } else if (required) {
      const gateCapability = required === 'ledgerWrite' ? 'ledgerRead' : required
      if (!entry.capabilities[gateCapability]) {
        entry.probeDirty = true
        reject('CAPABILITY_UNAVAILABLE', 503, `工作区能力不足：${required}（${reasons[required] ?? '未知原因'}）`, gateExtra)
      }
      // Step 5 — initialization / writability gate.
      if (required === 'ledgerWrite' || required === 'taskDispatch'
        || ['session-root-ensure','session-root-bind','session-root-model-repair'].includes(operation)) {
        if (!entry.initialized) { entry.probeDirty = true; reject('WORKSPACE_NOT_INITIALIZED', 409, '工作区尚未启用团队协作；请先执行 workspace-enable', gateExtra) }
        if (!entry.writable) { entry.probeDirty = true; reject('ROOT_NOT_WRITABLE', 403, '工作区根目录不可写', gateExtra) }
      }
    }
    return {
      workspaceId: id,
      canonicalRoot: entry.canonicalRoot,
      identity,
      capabilities: { ...entry.capabilities },
      reasons,
      initialized: entry.initialized,
      writable: entry.writable,
      stores: entry.stores,
    }
  }

  function invalidate(workspaceId) {
    if (workspaceId === undefined) {
      const all = [...entries.values()]
      entries.clear()
      idRoots.clear()
      for (const entry of all) closeEntry(entry)
      return
    }
    const id = String(workspaceId)
    for (const [key, entry] of [...entries]) {
      if (entry.workspaceIds.has(id)) {
        entries.delete(key)
        closeEntry(entry)
      }
    }
    idRoots.delete(id)
  }

  // Read-only probe over every registered workspace (GET catalog / overview).
  // Errors are isolated per workspace; nothing here creates files.
  async function listWorkspaces() {
    const list = registry?.list?.() ?? []
    return Promise.all(list.map(async row => {
      const workspaceId = row?.id
      try {
        const context = await resolveContext(workspaceId, 'workspace-status')
        return {
          workspaceId: context.workspaceId, title: row?.title ?? null, canonicalRoot: context.canonicalRoot,
          registered: true, authorized: true, initialized: context.initialized, writable: context.writable,
          capabilities: context.capabilities, reasons: context.reasons, identity: context.identity,
        }
      } catch (error) {
        return {
          workspaceId, title: row?.title ?? null, registered: true, authorized: false,
          initialized: false, writable: false,
          error: { code: error?.code ?? 'WORKSPACE_FORBIDDEN', message: error?.message ?? '工作区不可用' },
        }
      }
    }))
  }

  async function close() {
    disposed = true
    const all = [...entries.values()]
    entries.clear()
    idRoots.clear()
    for (const entry of all) closeEntry(entry)
    await Promise.allSettled([...pendingCloses])
  }

  return { resolveContext, invalidate, listWorkspaces, close }
}
