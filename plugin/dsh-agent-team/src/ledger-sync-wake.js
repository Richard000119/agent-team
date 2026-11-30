import { createHash } from 'node:crypto'
import { readFile, realpath, mkdir } from 'node:fs/promises'
import { join, relative, isAbsolute, sep } from 'node:path'
import { withStoreFileLock, writeAtomicFile } from './store-file-lock.js'

const MAX_ACCEPTED_OUTBOX = 200
const KNOWN_STATUSES = new Set(['pending', 'in_progress', 'review', 'blocked', 'completed', 'cancelled'])
const WAKE_STATUSES = new Set(['review', 'blocked', 'completed'])
const NEXT_ACTION = Object.freeze({
  review: '安排独立审核并核验交付产物',
  blocked: '核查阻塞原因并决定返工或解阻',
  completed: '核对下游依赖推进后续任务或发布门',
})
const ROLE_PHASES = Object.freeze({
  architect: 'Designing',
  coder: 'Coding',
  developer: 'Coding',
  tester: 'Testing',
  'test-generator': 'Testing',
  documenter: 'Documenting',
  'code-reviewer': 'Reviewing',
})

const digest = value => createHash('sha256').update(JSON.stringify(value)).digest('hex')
const load = async path => JSON.parse(await readFile(path, 'utf8'))

function normalizeTarget(target) {
  if (!target || typeof target !== 'object') return null
  if (typeof target.sessionId !== 'string' || !target.sessionId.trim()) return null
  if (!Number.isInteger(target.revision) || target.revision < 0) return null
  return { sessionId: target.sessionId.trim(), revision: target.revision }
}

function sameTarget(a, b) {
  const left = normalizeTarget(a)
  const right = normalizeTarget(b)
  return Boolean(left && right && left.sessionId === right.sessionId && left.revision === right.revision)
}

async function resolveInside(canonicalRoot, path, optional = false) {
  let resolved
  try {
    resolved = await realpath(path)
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null
    throw error
  }
  const rel = relative(canonicalRoot, resolved)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) throw new Error('PATH_FORBIDDEN')
  return resolved
}

function pruneOutbox(outbox) {
  let acceptedSeen = 0
  const kept = []
  for (let i = outbox.length - 1; i >= 0; i--) {
    const entry = outbox[i]
    if (entry.status === 'accepted') {
      acceptedSeen += 1
      if (acceptedSeen > MAX_ACCEPTED_OUTBOX) continue
    }
    kept.push(entry)
  }
  kept.reverse()
  return kept
}

function formatWakeText(workspaceId, root, changes) {
  const lines = [
    `账本有新事件，请以账本为准核对依赖、续跑调度并在提交后安排独立审核。`,
    `工作区：${workspaceId}（${root}）`,
  ]
  for (const row of changes) {
    const parts = [
      `- ${row.slug ? `[${row.slug}] ` : ''}${row.taskId} → ${row.status}`,
      `账本：${row.ledger}`,
      `下一动作：${NEXT_ACTION[row.status] ?? '核对账本事件'}`,
    ]
    if (row.note) parts.push(`说明：${row.note}`)
    if (Array.isArray(row.artifacts) && row.artifacts.length) parts.push(`证据：${row.artifacts.slice(0, 5).join(', ')}`)
    lines.push(parts.join(' | '))
  }
  return lines.join('\n')
}

export function createLedgerSyncWake({ enabled = false, wake = false, scopes, binding, delivery }) {
  let running = false
  let results = []
  const capabilities = () => ({
    enabled,
    wakeConfigured: wake,
    running,
    workspaces: results,
    reason: !enabled ? 'SYNC_DISABLED' : !running ? 'NOT_STARTED' : null,
    concurrency: 'Board writers must use .Codex/tasks/board.json.lock',
  })

  async function scanRoot({ root, workspaceId }) {
    const canonicalRoot = await realpath(root)
    const boardPath = join(canonicalRoot, '.Codex', 'tasks', 'board.json')
    // Verify containment BEFORE reading or creating any manager directory.
    // A workspace without a board is left completely untouched.
    const resolvedBoard = await resolveInside(canonicalRoot, boardPath, true)
    if (!resolvedBoard) {
      return { workspaceId, synchronized: false, skipped: true, wake: false, reason: 'BOARD_NOT_FOUND', outbox: [] }
    }
    const manager = join(canonicalRoot, '.agent-team-manager')
    await mkdir(manager, { recursive: true })
    await resolveInside(canonicalRoot, manager)
    const file = join(manager, 'ledger-sync-wake.json')
    await resolveInside(canonicalRoot, file, true)

    // Outer per-root sync lock serializes ledger-sync-wake sweeps and recovery
    // without holding `.Codex/tasks/board.json.lock` across async host RPC delivery.
    return withStoreFileLock(`${file}.lock`, async () => {
      await resolveInside(canonicalRoot, file, true)
      await resolveInside(canonicalRoot, boardPath)
      let state
      try { state = await load(file) } catch (error) {
        if (error.code !== 'ENOENT') throw error
        state = { version: 1, baselineReady: false, observed: {}, outbox: [] }
      }
      if (!state || state.version !== 1 || !state.observed || typeof state.observed !== 'object' || !Array.isArray(state.outbox)) {
        throw new Error('SYNC_STATE_INVALID')
      }
      const save = () => {
        state.outbox = pruneOutbox(state.outbox)
        return writeAtomicFile(file, JSON.stringify(state, null, 2) + '\n')
      }

      let recoveredDispatching = false
      for (const entry of state.outbox) {
        if (entry.status === 'dispatching') {
          entry.status = 'unknown'
          entry.reason = entry.reason || 'DISPATCH_INTERRUPTED'
          recoveredDispatching = true
        }
      }
      if (recoveredDispatching) await save()

      // Short critical section on board.json.lock: local filesystem projection only, never network/RPC.
      const hadBaseline = state.baselineReady === true || Object.keys(state.observed).length > 0
      const changes = []
      await withStoreFileLock(`${boardPath}.lock`, async () => {
        await resolveInside(canonicalRoot, boardPath)
        const board = await load(boardPath)
        if (!board || typeof board !== 'object' || !Array.isArray(board.tasks)) throw new Error('BOARD_INVALID')
        const ledgers = new Map()
        let changed = false
        for (const item of board.tasks) {
          if (!item || typeof item !== 'object') continue
          const ledger = String(item.execution_ledger ?? '').replaceAll('\\', '/')
          const match = /^projects\/([a-z0-9][a-z0-9_-]*)\/tasks\.json$/.exec(ledger)
          if (!match) continue
          const slug = match[1]
          if (!ledgers.has(ledger)) {
            const path = await resolveInside(canonicalRoot, join(canonicalRoot, ledger))
            const parsed = await load(path)
            if (!parsed || typeof parsed !== 'object' || !Array.isArray(parsed.tasks)) throw new Error('LEDGER_INVALID')
            ledgers.set(ledger, parsed)
          }
          const task = ledgers.get(ledger).tasks.find(row => row && row.id === (item.execution_task_id || item.id))
          if (!task || !KNOWN_STATUSES.has(task.status)) throw new Error('TASK_MAPPING_INVALID')
          const key = `${ledger}:${task.id}`
          const fingerprint = digest([task.status, task.updated_at ?? null, task.review ?? null, task.summary ?? null, task.block_reason ?? null])
          if (hadBaseline && state.observed[key] !== fingerprint && WAKE_STATUSES.has(task.status)) {
            const rawNote = task.status === 'blocked' ? (task.block_reason || task.summary) : task.summary
            const note = typeof rawNote === 'string' && rawNote.trim() ? rawNote.trim().slice(0, 180) : null
            const artifacts = Array.isArray(task.artifacts) ? task.artifacts.filter(a => typeof a === 'string' && a.trim()) : []
            changes.push({ key, fingerprint, slug, taskId: task.id, status: task.status, ledger, ...(note ? { note } : {}), ...(artifacts.length ? { artifacts } : {}) })
          }
          state.observed[key] = fingerprint
          const projection = {
            execution_status: task.status,
            execution_assignee: task.assignee ?? null,
            execution_updated_at: task.updated_at ?? null,
          }
          if (task.status === 'review') projection.state = 'Reviewing'
          if (task.status === 'pending') projection.state = 'Backlog'
          if (task.status === 'in_progress' && item.state === 'Backlog') {
            if (ROLE_PHASES[item.next_agent]) projection.state = ROLE_PHASES[item.next_agent]
          }
          projection.execution_review_passed = task.status === 'completed' && task.review?.approved === true
          // Role phases and release approval remain owned by the project workflow.
          for (const [field, value] of Object.entries(projection)) {
            if (item[field] !== value) { item[field] = value; changed = true }
          }
        }
        state.baselineReady = true
        const target = normalizeTarget(await binding(workspaceId))
        if (wake && changes.length) {
          const requestId = `ledger-wake-${digest([workspaceId, changes.map(({ key, fingerprint, taskId, status, ledger }) => ({ key, fingerprint, taskId, status, ledger })), target])}`
          if (!state.outbox.some(row => row.requestId === requestId)) {
            state.outbox.push({
              requestId,
              changes,
              target,
              status: target ? 'pending' : 'blocked',
              reason: target ? null : 'COMMANDER_NOT_BOUND',
              createdAt: new Date().toISOString(),
            })
          }
        }
        // Persist the event before publishing the projection, so a failed board write is recoverable.
        await save()
        if (changed) {
          board.updated_at = new Date().toISOString()
          await writeAtomicFile(boardPath, JSON.stringify(board, null, 2) + '\n')
        }
      })

      // Outbox delivery runs outside `.Codex/tasks/board.json.lock` so concurrent board writers are never blocked.
      let cachedTarget = undefined
      const resolveTarget = async () => {
        if (cachedTarget === undefined) cachedTarget = normalizeTarget(await binding(workspaceId))
        return cachedTarget
      }
      for (const entry of state.outbox) {
        if (wake && entry.status === 'blocked' && entry.reason === 'COMMANDER_NOT_BOUND' && !entry.target) {
          const restored = await resolveTarget()
          if (restored) {
            entry.target = restored
            entry.status = 'pending'
            entry.reason = null
            await save()
          }
        }
        if (!wake || entry.status !== 'pending') continue
        const current = normalizeTarget(await binding(workspaceId))
        cachedTarget = current
        if (!sameTarget(current, entry.target)) {
          entry.status = 'blocked'
          entry.reason = 'BINDING_STALE'
          await save()
          continue
        }
        if (!delivery.available()) continue
        entry.status = 'dispatching'
        await save()
        let outcome
        try {
          outcome = await delivery.deliver({
            requestId: entry.requestId,
            sessionId: current.sessionId,
            text: formatWakeText(workspaceId, canonicalRoot, entry.changes),
          })
        } catch {
          outcome = { status: 'unknown', failureCode: 'DELIVERY_UNKNOWN' }
        }
        entry.status = outcome?.status || 'unknown'
        entry.reason = outcome?.failureCode ?? null
        entry.updatedAt = new Date().toISOString()
        await save()
      }

      const finalTarget = await resolveTarget()
      return {
        workspaceId,
        synchronized: true,
        wake: wake && !!finalTarget && delivery.available(),
        reason: !wake ? 'WAKE_DISABLED' : !finalTarget ? 'COMMANDER_NOT_BOUND' : !delivery.available() ? 'HOST_UNAVAILABLE' : null,
        outbox: state.outbox.map(({ requestId, status, reason }) => ({ requestId, status, reason })),
      }
    })
  }

  async function sweep() {
    if (!enabled) return
    const next = []
    for (const scope of await scopes()) {
      try {
        next.push(await scanRoot(scope))
      } catch (error) {
        next.push({ workspaceId: scope.workspaceId, synchronized: false, reason: error.code ?? error.message })
      }
    }
    results = next
  }

  async function recover({ workspaceId, requestId, expectedTarget }) {
    if (!enabled || !wake) throw new Error('WAKE_DISABLED')
    const normalizedExpected = normalizeTarget(expectedTarget)
    const scope = (await scopes()).find(row => row.workspaceId === workspaceId)
    if (!scope) throw new Error('WORKSPACE_FORBIDDEN')
    const canonicalRoot = await realpath(scope.root)
    const board = join(canonicalRoot, '.Codex', 'tasks', 'board.json')
    const file = join(canonicalRoot, '.agent-team-manager', 'ledger-sync-wake.json')
    await resolveInside(canonicalRoot, board)
    const resolvedFile = await resolveInside(canonicalRoot, file, true)
    if (!resolvedFile) throw new Error('SYNC_STATE_NOT_FOUND')
    return withStoreFileLock(`${file}.lock`, async () => {
      await resolveInside(canonicalRoot, board)
      await resolveInside(canonicalRoot, file)
      let state
      try { state = await load(file) } catch (error) {
        if (error.code === 'ENOENT') throw new Error('SYNC_STATE_NOT_FOUND')
        throw error
      }
      if (!state || state.version !== 1 || !Array.isArray(state.outbox)) throw new Error('SYNC_STATE_INVALID')
      const entry = state.outbox.find(row => row.requestId === requestId)
      if (!entry || entry.status !== 'blocked' || entry.reason !== 'BINDING_STALE' || !entry.target) {
        throw new Error('WAKE_RECOVERY_FORBIDDEN')
      }
      const current = normalizeTarget(await binding(workspaceId))
      if (!sameTarget(current, normalizedExpected)) throw new Error('BINDING_STALE')
      entry.recovery = { previousTarget: entry.target, confirmedTarget: current, at: new Date().toISOString() }
      entry.target = current
      entry.status = 'pending'
      entry.reason = null
      await writeAtomicFile(file, JSON.stringify(state, null, 2) + '\n')
      return { requestId, status: entry.status, target: current }
    })
  }

  return { sweep, recover, capabilities, setRunning(value) { running = Boolean(value) } }
}
