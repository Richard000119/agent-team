import { createHash } from 'node:crypto'
import { fail } from './core.js'

const VALID_STATUSES = ['pending', 'in_progress', 'blocked', 'review', 'completed', 'cancelled']
const MAX_NOTE_LENGTH = 500
const MAX_STAGE_LENGTH = 40
const MAX_ARTIFACTS = 32

function cleanString(value) {
  return typeof value === 'string' ? value.trim() : ''
}

/**
 * Compute a deterministic 16-hex revision fingerprint of a workspace ledger snapshot.
 * Any task status, stage, progress, summary, review, artifact, or updated_at change
 * immediately advances this revision, enabling optimistic concurrency on dispatch.
 */
export function computeBoardRevision(snapshot) {
  const projects = Array.isArray(snapshot?.projects) ? snapshot.projects : []
  const canonical = [...projects]
    .sort((a, b) => String(a?.slug || '').localeCompare(String(b?.slug || '')))
    .map(proj => ({
      slug: proj?.slug || '',
      status: proj?.metadata?.status || 'active',
      tasks: [...(Array.isArray(proj?.tasks) ? proj.tasks : [])]
        .sort((a, b) => String(a?.id || '').localeCompare(String(b?.id || '')))
        .map(t => ({
          id: t.id,
          status: t.status,
          assignee: t.assignee ?? null,
          stage: cleanString(t.stage),
          progressNote: cleanString(t.progress_note),
          progressPercent: Number.isInteger(t.progress_percent) ? t.progress_percent : null,
          progressUpdatedAt: t.progress_updated_at ?? null,
          summary: cleanString(t.summary),
          blockReason: cleanString(t.block_reason),
          artifacts: Array.isArray(t.artifacts) ? t.artifacts : [],
          reviewAt: t.review?.at ?? null,
          reviewApproved: t.review ? Boolean(t.review.approved) : null,
          updatedAt: t.updated_at ?? null,
        })),
    }))
  return createHash('sha256').update(JSON.stringify(canonical)).digest('hex').slice(0, 16)
}

/**
 * Render a compact, low-token text digest of the live project task board
 * for embedding into result relays and stale-dispatch 409 responses.
 */
export function formatBoardDigest(board, { maxTasksPerProject = 12 } = {}) {
  if (!board || typeof board !== 'object') return ''
  const projects = Array.isArray(board.projects) ? board.projects : []
  const lines = [`工作区：${board.workspaceTitle || board.workspaceId}（${board.workspaceId}） | boardRevision=${board.boardRevision || 'unknown'}`]
  if (!projects.length) {
    lines.push('- 暂无已登记项目账本任务')
    return lines.join('\n')
  }
  for (const proj of projects.slice(0, 4)) {
    const c = proj.counts || {}
    lines.push(`- 项目 ${proj.slug}（${proj.status}）完成 ${c.completed ?? 0}/${proj.total ?? 0}（进行中 ${c.in_progress ?? 0} / 待审 ${c.review ?? 0} / 阻塞 ${c.blocked ?? 0} / 待开始 ${c.pending ?? 0}）`)
    const tasks = Array.isArray(proj.tasks) ? proj.tasks : []
    for (const t of tasks.slice(0, maxTasksPerProject)) {
      const stagePart = [t.stage, Number.isInteger(t.progressPercent) ? `${t.progressPercent}%` : ''].filter(Boolean).join(' ')
      const detail = t.progressNote || t.blockReason || t.summary || ''
      const shortDetail = detail ? ` — ${detail.slice(0, 90)}` : ''
      lines.push(`  * ${t.id} [${t.status}${stagePart ? `/${stagePart}` : ''}] ${t.title}${t.assignee ? ` (${t.assignee})` : ''}${shortDetail}`)
    }
    if (tasks.length > maxTasksPerProject) {
      lines.push(`  * ... 其余 ${tasks.length - maxTasksPerProject} 项任务，请调用 project_board_read 查看`)
    }
  }
  return lines.join('\n')
}

function summarizeLiveSession(session) {
  if (!session || typeof session !== 'object') return null
  const exec = session.execution && typeof session.execution === 'object' ? session.execution : {}
  const latestTool = typeof exec.latestTool === 'string'
    ? (exec.latestTool.trim() || null)
    : (typeof exec.latestTool?.name === 'string' && exec.latestTool.name.trim() ? exec.latestTool.name.trim() : null)
  return {
    sessionId: session.id || null,
    title: session.title || null,
    activity: session.activity || 'unknown',
    phase: exec.phase || 'unknown',
    latestTool,
    turnStartedAt: exec.turnStartedAt || null,
    updatedAt: session.updatedAt || null,
  }
}

function resolveTaskLiveSession(task, sessionById, bindingBySessionId, bindingBySlot) {
  const assignee = cleanString(task?.assignee)
  if (assignee && sessionById.has(assignee)) {
    const binding = bindingBySessionId.get(assignee)
    return {
      ...summarizeLiveSession(sessionById.get(assignee)),
      slot: binding?.slot || null,
      matchBasis: 'assignee-session',
    }
  }
  if (assignee && bindingBySlot.has(assignee)) {
    const binding = bindingBySlot.get(assignee)
    const session = sessionById.get(binding.sessionId)
    return {
      ...(summarizeLiveSession(session) || { sessionId: binding.sessionId, title: null, activity: 'unknown', phase: 'unknown', latestTool: null, turnStartedAt: null, updatedAt: null }),
      slot: binding.slot,
      matchBasis: 'role-slot',
    }
  }
  const roleKey = cleanString(task?.role)
  if (roleKey) {
    const slotKey = roleKey.startsWith('role:') ? roleKey : `role:${roleKey}`
    const binding = bindingBySlot.get(slotKey)
    if (binding) {
      const session = sessionById.get(binding.sessionId)
      return {
        ...(summarizeLiveSession(session) || { sessionId: binding.sessionId, title: null, activity: 'unknown', phase: 'unknown', latestTool: null, turnStartedAt: null, updatedAt: null }),
        slot: binding.slot,
        matchBasis: 'role-slot',
      }
    }
  }
  return null
}

/**
 * Assemble the shared project task board view for a workspace.
 * Pure projection from authoritative ledger snapshot, session-root bindings,
 * live runtime observation, and visible batch targets — never guesses phases
 * from chat prose and never writes state.
 */
export function buildProjectBoard({
  workspaceId,
  workspaceTitle = null,
  snapshot = null,
  bindings = [],
  observation = null,
  batches = [],
  pendingRelays = [],
  slug = null,
  taskId = null,
  includeHistory = false,
  now = () => new Date().toISOString(),
} = {}) {
  const sessionList = Array.isArray(observation?.sessions) ? observation.sessions : []
  const sessionById = new Map()
  for (const session of sessionList) {
    if (session?.id) sessionById.set(session.id, session)
  }

  const workspaceBindings = (Array.isArray(bindings) ? bindings : [])
    .filter(b => b && b.workspaceId === workspaceId && typeof b.sessionId === 'string')
  const bindingBySessionId = new Map()
  const bindingBySlot = new Map()
  for (const binding of workspaceBindings) {
    bindingBySessionId.set(binding.sessionId, binding)
    if (typeof binding.slot === 'string' && binding.slot) {
      bindingBySlot.set(binding.slot, binding)
    }
  }

  const roles = workspaceBindings
    .map(binding => {
      const live = summarizeLiveSession(sessionById.get(binding.sessionId))
      return {
        slot: binding.slot,
        bindingId: binding.bindingId || null,
        sessionId: binding.sessionId,
        title: live?.title || null,
        activity: live?.activity || 'unknown',
        phase: live?.phase || 'unknown',
        latestTool: live?.latestTool || null,
        turnStartedAt: live?.turnStartedAt || null,
      }
    })
    .sort((a, b) => {
      const rank = slot => slot === 'overall-commander' ? 0 : slot === 'project-commander' ? 1 : 2
      return (rank(a.slot) - rank(b.slot)) || String(a.slot).localeCompare(String(b.slot))
    })

  const wantedSlug = cleanString(slug)
  const wantedTaskId = cleanString(taskId)
  const rawProjects = Array.isArray(snapshot?.projects) ? snapshot.projects : []
  const filteredProjects = rawProjects
    .filter(proj => !wantedSlug || proj?.slug === wantedSlug)
    .sort((a, b) => Number(a?.metadata?.status === 'completed') - Number(b?.metadata?.status === 'completed'))

  const projects = filteredProjects.map(proj => {
    const rawTasks = Array.isArray(proj?.tasks) ? proj.tasks : []
    const byId = new Map(rawTasks.map(t => [t.id, t]))
    const counts = Object.fromEntries(VALID_STATUSES.map(status => [status, 0]))
    for (const t of rawTasks) {
      if (Object.hasOwn(counts, t.status)) counts[t.status] += 1
    }
    const done = counts.completed
    const completionPercent = rawTasks.length ? Math.round((done / rawTasks.length) * 100) : 0
    const readyTaskIds = rawTasks
      .filter(t => ['pending', 'blocked'].includes(t.status) && (Array.isArray(t.depends_on) ? t.depends_on : []).every(dep => byId.get(dep)?.status === 'completed'))
      .map(t => t.id)
    const readySet = new Set(readyTaskIds)

    const tasks = rawTasks
      .filter(t => !wantedTaskId || t.id === wantedTaskId)
      .map(t => {
        const deps = Array.isArray(t.depends_on) ? t.depends_on : []
        const blockedBy = deps.filter(dep => byId.get(dep)?.status !== 'completed')
        const rawHistory = Array.isArray(t.progress_history) ? t.progress_history : []
        const progressHistory = includeHistory ? rawHistory : rawHistory.slice(-5)
        const pct = Number.isInteger(t.progress_percent) ? t.progress_percent : null
        return {
          id: t.id,
          title: t.title,
          team: t.team,
          role: t.role,
          assignee: t.assignee ?? null,
          status: t.status,
          stage: cleanString(t.stage),
          progressNote: cleanString(t.progress_note),
          progressPercent: pct,
          progressUpdatedAt: t.progress_updated_at ?? null,
          progressBy: t.progress_by ?? null,
          progressHistory,
          dependsOn: deps,
          blockedBy,
          ready: readySet.has(t.id),
          summary: cleanString(t.summary),
          blockReason: cleanString(t.block_reason),
          artifacts: Array.isArray(t.artifacts) ? t.artifacts : [],
          review: t.review ? {
            approved: Boolean(t.review.approved),
            reviewer: t.review.reviewer ?? null,
            feedback: cleanString(t.review.feedback),
            at: t.review.at ?? null,
          } : null,
          updatedAt: t.updated_at ?? null,
          liveSession: resolveTaskLiveSession(t, sessionById, bindingBySessionId, bindingBySlot),
        }
      })

    return {
      slug: proj.slug,
      goal: cleanString(proj?.metadata?.goal || proj?.goal),
      status: proj?.metadata?.status || 'active',
      createdAt: proj?.metadata?.created_at ?? null,
      counts,
      total: rawTasks.length,
      completionPercent,
      readyTaskIds,
      tasks,
    }
  })

  return {
    workspaceId,
    workspaceTitle: workspaceTitle || workspaceId,
    boardRevision: computeBoardRevision(snapshot),
    generatedAt: now(),
    tracker: snapshot?.tracker !== false,
    roles,
    projects,
    batches: Array.isArray(batches) ? batches : [],
    pendingRelays: Array.isArray(pendingRelays) ? pendingRelays : [],
    errors: Array.isArray(snapshot?.errors) ? snapshot.errors : [],
  }
}

/**
 * Validate task-progress input and produce exact CLI argv for `agent_team.py progress-task`.
 */
export function buildProgressCommandArgv(input, actor = null) {
  if (!input || typeof input !== 'object' || Array.isArray(input)) {
    throw fail('无效的进展更新参数', 400, 'INVALID_INPUT')
  }
  const slug = cleanString(input.slug)
  const taskId = cleanString(input.taskId)
  const note = cleanString(input.note)
  if (!slug || slug.length > 48) throw fail('slug 不能为空且长度不超过 48', 400, 'INVALID_FIELD')
  if (!taskId || taskId.length > 64) throw fail('taskId 不能为空且长度不超过 64', 400, 'INVALID_FIELD')
  if (!note || note.length > MAX_NOTE_LENGTH) throw fail(`note 不能为空且不超过 ${MAX_NOTE_LENGTH} 字符`, 400, 'INVALID_FIELD')

  const argv = ['progress-task', slug, taskId, '--note', note]
  if (input.stage !== undefined) {
    if (typeof input.stage !== 'string') throw fail('stage 必须是字符串', 400, 'INVALID_FIELD')
    const stage = input.stage.trim()
    if (stage.length > MAX_STAGE_LENGTH) throw fail(`stage 不能超过 ${MAX_STAGE_LENGTH} 字符`, 400, 'INVALID_FIELD')
    argv.push('--stage', stage)
  }
  if (input.percent !== undefined) {
    if (!Number.isInteger(input.percent) || input.percent < 0 || input.percent > 100) {
      throw fail('percent 必须是 0 到 100 之间的整数', 400, 'INVALID_FIELD')
    }
    argv.push('--percent', String(input.percent))
  }
  const resolvedBy = cleanString(actor) || cleanString(input.by)
  if (resolvedBy) {
    if (resolvedBy.length > 120) throw fail('by 不能超过 120 字符', 400, 'INVALID_FIELD')
    argv.push('--by', resolvedBy)
  }
  const artifactInput = input.artifactPaths !== undefined ? input.artifactPaths : input.artifacts
  if (artifactInput !== undefined) {
    if (!Array.isArray(artifactInput) || artifactInput.length > MAX_ARTIFACTS) {
      throw fail(`artifactPaths 必须是长度不超过 ${MAX_ARTIFACTS} 的数组`, 400, 'INVALID_FIELD')
    }
    for (const item of artifactInput) {
      const rel = cleanString(item)
      if (!rel || rel.length > 500) throw fail('artifact 路径必须是有效非空字符串', 400, 'INVALID_FIELD')
      argv.push('--artifact', rel)
    }
  }
  return argv
}
