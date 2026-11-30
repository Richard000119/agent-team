import { createHash } from 'node:crypto'
import { mkdir, readdir, readFile, realpath, stat } from 'node:fs/promises'
import { isAbsolute, join, relative, sep } from 'node:path'
import { withStoreFileLock, writeAtomicFile } from './store-file-lock.js'

const MAX_HISTORY = 100
const MAX_DISPATCHED = 200
const MAX_REPORT_BYTES = 64 * 1024
const MAX_CANDIDATE_FILES = 16
const DEFAULT_MAX_REWORK = 2
const DEFAULT_MAX_CONCURRENT_AUDITS_PER_SESSION = 1
const DEFAULT_AUDIT_TIMEOUT_MINUTES = 20
const DEFAULT_REVIEWER = 'auto-decision-agent'
const DEFAULT_AUDIT_ROLE = 'audit'

export const DEFAULT_POLICY = Object.freeze({
  enabled: false,
  autoApproveOnAuditPass: true,
  autoRejectAndRework: true,
  autoWakeDownstream: true,
  maxAutoRework: DEFAULT_MAX_REWORK,
  maxConcurrentAuditsPerSession: DEFAULT_MAX_CONCURRENT_AUDITS_PER_SESSION,
  auditTimeoutMinutes: DEFAULT_AUDIT_TIMEOUT_MINUTES,
  reviewerName: DEFAULT_REVIEWER,
  auditRoleKey: DEFAULT_AUDIT_ROLE,
})

const VERDICT_META = Object.freeze({
  ready_approve: { label: '🟢 可通过', tone: 'ok' },
  needs_reject: { label: '🔴 应退回', tone: 'err' },
  artifact_missing: { label: '🟠 缺产物', tone: 'warn' },
  needs_live_verify: { label: '🟡 待实测', tone: 'warn' },
  needs_audit: { label: '🔵 待决策角色核验', tone: 'info' },
})

const REJECT_PATTERNS = [
  /\b(?:verdict|decision|conclusion|review\s+result)\s*[:：]\s*\*{0,2}\s*(?:reject|rejected|fail|failed)\b/i,
  /(?:审核结论|评审结论|核验结论|最终结论|裁决)\s*[:：]\s*\*{0,2}\s*(?:退回|不通过|驳回|reject)/i,
  /^#{1,3}\s*(?:\*{0,2})?(?:REJECT|REJECTED|审核不通过|退回返工)\b/im,
  /\*\*REJECT\*\*/,
]

const HOLD_PATTERNS = [
  /(?:remain|keep|stay|leave)\s+(?:the\s+task\s+|it\s+)?in\s+`?review`?/i,
  /\b(?:verdict|decision|conclusion)\s*[:：]\s*\*{0,2}\s*hold\b/i,
  /(?:审核结论|评审结论|裁决)\s*[:：]\s*\*{0,2}\s*(?:暂缓|挂起|待实测|hold)/i,
  /(?:不得|不能|不应|暂不|不可)[^。\n]{0,24}(?:仅凭|仅依据|直接)[^。\n]{0,20}(?:通过|approve|结单)/i,
  /(?:尚未|未在|还未)[^。\n]{0,24}(?:实测|真实宿主|真实\s*DSH|真机|live)/i,
  /do\s+not\s+approve\s+(?:from|on)\s+source\s+tests?\s+alone/i,
]

const APPROVE_PATTERNS = [
  /\b(?:verdict|decision|conclusion|review\s+result)\s*[:：]\s*\*{0,2}\s*(?:approve|approved|pass|passed)\b/i,
  /(?:审核结论|评审结论|核验结论|最终结论|裁决)\s*[:：]\s*\*{0,2}\s*(?:通过|审核通过|approve)/i,
  /^#{1,3}\s*(?:\*{0,2})?(?:APPROVE|APPROVED|审核通过)\b/im,
]

function digest(value) {
  return createHash('sha256').update(JSON.stringify(value)).digest('hex')
}

export function taskReviewFingerprint(slug, task) {
  return digest([
    slug,
    task?.id ?? '',
    task?.status ?? '',
    task?.updated_at ?? null,
    task?.summary ?? null,
    Array.isArray(task?.artifacts) ? task.artifacts : [],
  ]).slice(0, 16)
}

function emptyState() {
  return {
    version: 1,
    ...DEFAULT_POLICY,
    dispatched: {},
    reworkCounts: {},
    history: [],
    lastSweepAt: null,
    lastSummary: null,
  }
}

function normalizeState(raw) {
  const base = emptyState()
  if (!raw || typeof raw !== 'object' || Array.isArray(raw)) return base
  return {
    version: 1,
    enabled: raw.enabled === true,
    autoApproveOnAuditPass: raw.autoApproveOnAuditPass !== false,
    autoRejectAndRework: raw.autoRejectAndRework !== false,
    autoWakeDownstream: raw.autoWakeDownstream !== false,
    maxAutoRework: Number.isInteger(raw.maxAutoRework) && raw.maxAutoRework >= 0 && raw.maxAutoRework <= 5
      ? raw.maxAutoRework
      : DEFAULT_MAX_REWORK,
    maxConcurrentAuditsPerSession: Number.isInteger(raw.maxConcurrentAuditsPerSession)
      && raw.maxConcurrentAuditsPerSession >= 1 && raw.maxConcurrentAuditsPerSession <= 3
      ? raw.maxConcurrentAuditsPerSession
      : DEFAULT_MAX_CONCURRENT_AUDITS_PER_SESSION,
    auditTimeoutMinutes: Number.isInteger(raw.auditTimeoutMinutes)
      && raw.auditTimeoutMinutes >= 1 && raw.auditTimeoutMinutes <= 240
      ? raw.auditTimeoutMinutes
      : DEFAULT_AUDIT_TIMEOUT_MINUTES,
    reviewerName: typeof raw.reviewerName === 'string' && raw.reviewerName.trim()
      ? raw.reviewerName.trim().slice(0, 64)
      : DEFAULT_REVIEWER,
    auditRoleKey: typeof raw.auditRoleKey === 'string' && raw.auditRoleKey.trim()
      ? raw.auditRoleKey.trim().slice(0, 40)
      : DEFAULT_AUDIT_ROLE,
    dispatched: raw.dispatched && typeof raw.dispatched === 'object' && !Array.isArray(raw.dispatched) ? { ...raw.dispatched } : {},
    reworkCounts: raw.reworkCounts && typeof raw.reworkCounts === 'object' && !Array.isArray(raw.reworkCounts) ? { ...raw.reworkCounts } : {},
    history: Array.isArray(raw.history) ? raw.history.slice(-MAX_HISTORY) : [],
    lastSweepAt: typeof raw.lastSweepAt === 'string' ? raw.lastSweepAt : null,
    lastSummary: raw.lastSummary && typeof raw.lastSummary === 'object' ? raw.lastSummary : null,
  }
}

async function resolveInside(canonicalRoot, candidate, optional = false) {
  let resolved
  try {
    resolved = await realpath(candidate)
  } catch (error) {
    if (optional && error.code === 'ENOENT') return null
    throw error
  }
  const rel = relative(canonicalRoot, resolved)
  if (isAbsolute(rel) || rel === '..' || rel.startsWith(`..${sep}`)) throw new Error('PATH_FORBIDDEN')
  return resolved
}

async function collectReviewDocPaths(projectDir, taskId, slugTaskCount) {
  const results = []
  const seen = new Set()
  const add = (absPath, relPath, priority) => {
    const key = relPath.toLowerCase()
    if (seen.has(key) || results.length >= MAX_CANDIDATE_FILES) return
    seen.add(key)
    results.push({ absPath, relPath, priority })
  }

  async function scanDir(absDir, relPrefix, depth) {
    if (depth > 2 || results.length >= MAX_CANDIDATE_FILES) return
    let entries
    try { entries = await readdir(absDir, { withFileTypes: true }) } catch { return }
    for (const entry of entries) {
      if (results.length >= MAX_CANDIDATE_FILES) break
      const childAbs = join(absDir, entry.name)
      const childRel = `${relPrefix}/${entry.name}`
      if (entry.isDirectory()) {
        if (entry.name === taskId || depth < 1) await scanDir(childAbs, childRel, depth + 1)
        continue
      }
      if (!entry.isFile() || !/\.(md|txt)$/i.test(entry.name)) continue
      const lowerName = entry.name.toLowerCase()
      const lowerRel = childRel.toLowerCase()
      const isReviewNamed = /(review|audit|verdict|评审|审核|验收)/.test(lowerName)
      if (!isReviewNamed) continue
      const mentionsTask = lowerRel.includes(String(taskId).toLowerCase())
      if (mentionsTask) add(childAbs, childRel, 1)
      else if (slugTaskCount <= 3) add(childAbs, childRel, 2)
    }
  }

  await scanDir(join(projectDir, 'artifacts'), 'artifacts', 0)
  await scanDir(join(projectDir, 'reports'), 'reports', 0)
  results.sort((a, b) => a.priority - b.priority || a.relPath.localeCompare(b.relPath))
  return results
}

function classifyReportText(text) {
  if (!text || typeof text !== 'string') return null
  if (REJECT_PATTERNS.some(re => re.test(text))) return 'reject'
  if (HOLD_PATTERNS.some(re => re.test(text))) return 'hold'
  if (APPROVE_PATTERNS.some(re => re.test(text))) return 'approve'
  return null
}

function extractReportSnippet(text, signal) {
  const lines = String(text || '').split(/\r?\n/).map(line => line.trim()).filter(Boolean)
  const patterns = signal === 'reject' ? REJECT_PATTERNS : signal === 'hold' ? HOLD_PATTERNS : APPROVE_PATTERNS
  for (const line of lines) {
    if (patterns.some(re => re.test(line))) return line.replace(/^[#*\-\s]+/, '').slice(0, 160)
  }
  return lines[0]?.slice(0, 140) || ''
}

/**
 * Deterministic read-only preflight evaluator for a single `review` task.
 * Checks declared artifact integrity and any existing independent review documents.
 */
export async function evaluateTaskPreflight({
  workspacePath,
  slug,
  task,
  taskEvidence = null,
  slugTaskCount = 1,
  maxAutoRework = DEFAULT_MAX_REWORK,
  reworkCount = 0,
}) {
  const artifacts = Array.isArray(task?.artifacts) ? task.artifacts : []
  const missingArtifacts = []
  let artifactChecked = false

  if (taskEvidence && Array.isArray(taskEvidence.artifacts)) {
    artifactChecked = true
    for (const row of taskEvidence.artifacts) {
      if (row.status !== 'ok' && row.status !== 'too-large') {
        missingArtifacts.push(row.path || '(无效路径)')
      }
    }
  } else if (workspacePath && slug && artifacts.length) {
    artifactChecked = true
    const projectDir = join(workspacePath, 'projects', slug)
    for (const rel of artifacts) {
      try {
        const info = await stat(join(projectDir, rel))
        if (!info.isFile()) missingArtifacts.push(rel)
      } catch {
        missingArtifacts.push(rel)
      }
    }
  }

  const base = {
    slug,
    taskId: task?.id ?? '',
    title: task?.title ?? '',
    assignee: task?.assignee ?? null,
    status: task?.status ?? '',
    artifactCount: artifacts.length,
    missingArtifacts,
    reportPath: null,
    reportSignal: null,
    autoReworkCount: reworkCount,
    maxAutoRework,
    escalatedToHuman: reworkCount >= maxAutoRework,
  }

  if (!artifacts.length || (artifactChecked && missingArtifacts.length > 0)) {
    const meta = VERDICT_META.artifact_missing
    return {
      ...base,
      verdict: 'artifact_missing',
      label: meta.label,
      tone: meta.tone,
      canAutoApprove: false,
      canAutoReject: true,
      reason: !artifacts.length
        ? '未声明交付产物，无法通过账本审核'
        : `声明产物缺失 ${missingArtifacts.length} 个：${missingArtifacts.slice(0, 3).join(', ')}`,
    }
  }

  // Scan independent review documents under projects/<slug>/artifacts|reports
  if (workspacePath && slug) {
    try {
      const canonicalProject = await realpath(join(workspacePath, 'projects', slug))
      const candidates = await collectReviewDocPaths(canonicalProject, task.id, slugTaskCount)
      let best = null
      for (const candidate of candidates) {
        try {
          const safeAbs = await resolveInside(canonicalProject, candidate.absPath)
          const info = await stat(safeAbs)
          if (!info.isFile()) continue
          const buf = await readFile(safeAbs)
          const content = buf.subarray(0, MAX_REPORT_BYTES).toString('utf8')
          // For priority-2 (slug-level) files, verify the document mentions this task or has only 1 task in review.
          if (candidate.priority === 2 && slugTaskCount > 1 && !content.includes(task.id)) continue
          const signal = classifyReportText(content)
          if (!signal) continue
          const snippet = extractReportSnippet(content, signal)
          // Priority: reject > hold > approve
          if (signal === 'reject') { best = { signal, path: candidate.relPath, snippet }; break }
          if (signal === 'hold' && (!best || best.signal === 'approve')) best = { signal, path: candidate.relPath, snippet }
          if (signal === 'approve' && !best) best = { signal, path: candidate.relPath, snippet }
        } catch { /* ignore unreadable candidate */ }
      }

      if (best?.signal === 'reject') {
        const meta = VERDICT_META.needs_reject
        return {
          ...base,
          verdict: 'needs_reject',
          label: meta.label,
          tone: meta.tone,
          canAutoApprove: false,
          canAutoReject: true,
          reportPath: best.path,
          reportSignal: 'reject',
          reason: `独立审核报告 ${best.path} 已给出退回结论${best.snippet ? `：${best.snippet}` : ''}`,
        }
      }
      if (best?.signal === 'hold') {
        const meta = VERDICT_META.needs_live_verify
        return {
          ...base,
          verdict: 'needs_live_verify',
          label: meta.label,
          tone: meta.tone,
          canAutoApprove: false,
          canAutoReject: false,
          reportPath: best.path,
          reportSignal: 'hold',
          escalatedToHuman: true,
          reason: `独立审核报告 ${best.path} 要求真机/实测验证后才能放行${best.snippet ? `：${best.snippet}` : ''}`,
        }
      }
      if (best?.signal === 'approve') {
        const meta = VERDICT_META.ready_approve
        return {
          ...base,
          verdict: 'ready_approve',
          label: meta.label,
          tone: meta.tone,
          canAutoApprove: true,
          canAutoReject: false,
          reportPath: best.path,
          reportSignal: 'approve',
          reason: `产物全部齐备（${artifacts.length}/${artifacts.length}）且审核报告 ${best.path} 已确认通过`,
        }
      }
    } catch { /* project dir unreadable: fall through to needs_audit */ }
  }

  const meta = VERDICT_META.needs_audit
  return {
    ...base,
    verdict: 'needs_audit',
    label: meta.label,
    tone: meta.tone,
    canAutoApprove: false,
    canAutoReject: false,
    reason: `产物齐备（${artifacts.length}/${artifacts.length}），等待独立决策/审计角色核验验收标准`,
  }
}

/**
 * Parse a structured `[AUTO-DECISION-VERDICT] ... [/AUTO-DECISION-VERDICT]` block
 * returned by the independent Decision / Audit session.
 */
export function parseAuditVerdict(text, { slug, taskId }) {
  if (typeof text !== 'string' || !text.trim()) return null
  const matches = [...text.matchAll(/\[AUTO-DECISION-VERDICT\]([\s\S]*?)\[\/AUTO-DECISION-VERDICT\]/gi)]
  if (!matches.length) return null
  const expectedFull = `${slug}/${taskId}`.toLowerCase()
  const expectedShort = String(taskId || '').toLowerCase()

  for (let i = matches.length - 1; i >= 0; i--) {
    const body = matches[i][1]
    const readField = key => {
      const m = body.match(new RegExp(`^\\s*${key}\\s*[:：]\\s*(.+)$`, 'im'))
      return m ? m[1].trim() : ''
    }
    const rawTask = readField('TASK').toLowerCase()
    if (rawTask && rawTask !== expectedFull && rawTask !== expectedShort) continue
    const rawVerdict = readField('VERDICT').toUpperCase()
    if (!['APPROVE', 'REJECT', 'HOLD'].includes(rawVerdict)) continue
    const rawRisk = readField('RISK').toUpperCase()
    const risk = ['LOW', 'MEDIUM', 'HIGH'].includes(rawRisk) ? rawRisk : 'MEDIUM'
    const reason = readField('REASON')
    if (!reason) continue
    return { verdict: rawVerdict, risk, reason: reason.slice(0, 600), task: rawTask || expectedFull }
  }
  return null
}

export function buildAuditPrompt({ workspaceId, workspacePath, slug, task }) {
  const criteria = Array.isArray(task.acceptance_criteria) ? task.acceptance_criteria : []
  const artifacts = Array.isArray(task.artifacts) ? task.artifacts : []
  const summaryText = String(task.summary || '（无）').slice(0, 800)
  return [
    `[自动决策角色独立核验任务] 请作为独立决策/审计角色，基于真实文件证据抽检核验以下待审任务，严禁未经核实盲目放行。`,
    `工作区：${workspaceId}（${workspacePath}）`,
    `任务分组：${slug} | 任务编号：${task.id} | 标题：${task.title}`,
    `执行者（assignee）：${task.assignee || '未知'}`,
    `提交摘要：${summaryText}`,
    `验收标准：`,
    ...(criteria.length ? criteria.map((c, idx) => `  ${idx + 1}. ${c}`) : ['  （未填写明确条款，请核对产物完整性与实现真实性）']),
    `声明产物（位于 projects/${slug}/ 下）：`,
    ...(artifacts.length ? artifacts.map(a => `  - ${a}`) : ['  （无产物 — 必须判 REJECT）']),
    ``,
    `审核纪律：仅在核心验收未满足、实质结论错误或缺少关键产物/证据时判 REJECT；纯格式、编号或措辞瑕疵直接判 APPROVE 并在 REASON 中标注非阻塞备注，不重做全量取证。`,
    `请真实读取上述产物（及必要的关键源码/测试），然后仅在回复末尾输出如下标准裁决块（系统将自动解析并执行账本结单或自动返工）：`,
    `[AUTO-DECISION-VERDICT]`,
    `TASK: ${slug}/${task.id}`,
    `VERDICT: APPROVE 或 REJECT 或 HOLD`,
    `RISK: LOW 或 MEDIUM 或 HIGH`,
    `REASON: 一句话说明真实核验依据、通过证据、或具体需要修改的实质缺陷`,
    `[/AUTO-DECISION-VERDICT]`,
  ].join('\n')
}

export function buildReworkPrompt({ workspaceId, slug, task, reason, reworkCount, maxAutoRework }) {
  return [
    `[自动退回返工通知] 任务 ${slug}/${task.id}（${task.title}）未通过自动决策核验，已由账本标记为 blocked（第 ${reworkCount}/${maxAutoRework} 次自动返工）。`,
    `工作区：${workspaceId}`,
    `退回原因：${reason}`,
    `请安排执行角色按退回原因修复问题、补齐真实产物与测试证据后，重新执行 start-task → complete-task 提交复审。`,
  ].join('\n')
}

export function buildDownstreamPrompt({ workspaceId, slug, approvedTaskId, readyTasks }) {
  const list = readyTasks.slice(0, 8).map(t => `- ${t.id} [${t.team}/${t.role}] ${t.title}`).join('\n')
  return [
    `[自动推进通知] 任务 ${slug}/${approvedTaskId} 已自动审核通过（completed），解锁以下就绪下游任务：`,
    `工作区：${workspaceId}`,
    list,
    `请立即拉起这些就绪任务继续推进。`,
  ].join('\n')
}

function chooseSafeReviewer(configuredReviewer, assignee) {
  const base = (configuredReviewer || DEFAULT_REVIEWER).trim() || DEFAULT_REVIEWER
  if (assignee && assignee === base) return `${base}-independent`
  return base
}

/**
 * Full Autonomous Decision & Rework Loop Engine.
 * - Pure reads (`status`, `sweepAll` on unconfigured roots) NEVER create files.
 * - All state writes are serialized via `withStoreFileLock` + `writeAtomicFile`.
 */
export function createAutoDecisionEngine({
  scopes,
  resolveScope,
  readLedger,
  readEvidence,
  runCommand,
  resolveDecisionTarget,
  resolveCommanderTarget,
  inspectSession,
  deliver,
}) {
  function stateFileFor(canonicalRoot) {
    return join(canonicalRoot, '.agent-team-manager', 'auto-decision.json')
  }

  async function readState(canonicalRoot) {
    try {
      const raw = JSON.parse(await readFile(stateFileFor(canonicalRoot), 'utf8'))
      return { exists: true, state: normalizeState(raw) }
    } catch (error) {
      if (error.code === 'ENOENT') return { exists: false, state: emptyState() }
      throw error
    }
  }

  function pruneDispatched(dispatched) {
    const entries = Object.entries(dispatched && typeof dispatched === 'object' ? dispatched : {})
    if (entries.length <= MAX_DISPATCHED) return dispatched
    const rank = row => (row?.status === 'dispatched' ? 1 : 0)
    const sorted = entries.sort((a, b) => {
      const dr = rank(a[1]) - rank(b[1])
      if (dr !== 0) return dr
      const ta = String(a[1]?.decidedAt || a[1]?.dispatchedAt || '')
      const tb = String(b[1]?.decidedAt || b[1]?.dispatchedAt || '')
      return ta.localeCompare(tb)
    })
    return Object.fromEntries(sorted.slice(-MAX_DISPATCHED))
  }

  async function writeState(canonicalRoot, state) {
    const dir = join(canonicalRoot, '.agent-team-manager')
    await mkdir(dir, { recursive: true })
    state.history = Array.isArray(state.history) ? state.history.slice(-MAX_HISTORY) : []
    state.dispatched = pruneDispatched(state.dispatched)
    await writeAtomicFile(stateFileFor(canonicalRoot), JSON.stringify(state, null, 2) + '\n')
  }

  function pushHistory(state, entry) {
    state.history.push({ at: new Date().toISOString(), ...entry })
    if (state.history.length > MAX_HISTORY) state.history = state.history.slice(-MAX_HISTORY)
  }

  async function evaluateWorkspaceReviewTasks(scope, state) {
    const ledger = await readLedger(scope)
    const groups = Array.isArray(ledger?.projects) ? ledger.projects : []
    const items = []
    for (const group of groups) {
      const slug = group?.slug
      if (!slug || !Array.isArray(group.tasks)) continue
      const reviewTasks = group.tasks.filter(t => t && t.status === 'review')
      if (!reviewTasks.length) continue
      let evidence = null
      try { evidence = await readEvidence({ workspacePath: scope.root, slug }) } catch { /* fallback to stat */ }
      for (const task of reviewTasks) {
        const taskEvidence = evidence?.tasks?.find(row => row.id === task.id) ?? null
        const taskKey = `${slug}:${task.id}`
        const reworkCount = Number(state.reworkCounts?.[taskKey] || 0)
        const preflight = await evaluateTaskPreflight({
          workspacePath: scope.root,
          slug,
          task,
          taskEvidence,
          slugTaskCount: reviewTasks.length,
          maxAutoRework: state.maxAutoRework,
          reworkCount,
        })
        const fp = taskReviewFingerprint(slug, task)
        const dispatchKey = `${slug}:${task.id}:${fp}`
        const dispatchRecord = state.dispatched?.[dispatchKey] ?? null
        items.push({
          slug,
          task,
          groupTasks: group.tasks,
          fingerprint: fp,
          dispatchKey,
          dispatchRecord,
          preflight,
        })
      }
    }
    return items
  }

  async function status(workspaceId) {
    const scope = await resolveScope(workspaceId, 'auto-decision-status')
    const { state } = await readState(scope.root)
    const decisionTarget = await resolveDecisionTarget(workspaceId, scope.root, state.auditRoleKey).catch(() => null)
    const commanderTarget = await resolveCommanderTarget(workspaceId, scope.root).catch(() => null)
    let reviewTasks = []
    try {
      const evaluated = await evaluateWorkspaceReviewTasks(scope, state)
      reviewTasks = evaluated.map(({ slug, task, fingerprint, dispatchRecord, preflight }) => ({
        slug,
        taskId: task.id,
        title: task.title,
        assignee: task.assignee ?? null,
        fingerprint,
        dispatchStatus: dispatchRecord?.status ?? null,
        dispatchVerdict: dispatchRecord?.verdict ?? null,
        dispatchSessionId: dispatchRecord?.sessionId ?? null,
        dispatchReason: dispatchRecord?.feedback ?? null,
        preflight,
      }))
    } catch { /* ledger unreadable: report empty list cleanly */ }
    return {
      ok: true,
      workspaceId,
      policy: {
        enabled: state.enabled,
        autoApproveOnAuditPass: state.autoApproveOnAuditPass,
        autoRejectAndRework: state.autoRejectAndRework,
        autoWakeDownstream: state.autoWakeDownstream,
        maxAutoRework: state.maxAutoRework,
        maxConcurrentAuditsPerSession: state.maxConcurrentAuditsPerSession,
        auditTimeoutMinutes: state.auditTimeoutMinutes,
        reviewerName: state.reviewerName,
        auditRoleKey: state.auditRoleKey,
      },
      decisionTarget,
      commanderTarget,
      reviewTasks,
      lastSweepAt: state.lastSweepAt,
      lastSummary: state.lastSummary,
      history: state.history.slice(-20).reverse(),
    }
  }

  async function configure(workspaceId, patch = {}) {
    const scope = await resolveScope(workspaceId, 'auto-decision-config')
    const file = stateFileFor(scope.root)
    await mkdir(join(scope.root, '.agent-team-manager'), { recursive: true })
    const updated = await withStoreFileLock(`${file}.lock`, async () => {
      const { state } = await readState(scope.root)
      if (typeof patch.enabled === 'boolean') state.enabled = patch.enabled
      if (typeof patch.autoApproveOnAuditPass === 'boolean') state.autoApproveOnAuditPass = patch.autoApproveOnAuditPass
      if (typeof patch.autoRejectAndRework === 'boolean') state.autoRejectAndRework = patch.autoRejectAndRework
      if (typeof patch.autoWakeDownstream === 'boolean') state.autoWakeDownstream = patch.autoWakeDownstream
      if (Number.isInteger(patch.maxAutoRework) && patch.maxAutoRework >= 0 && patch.maxAutoRework <= 5) {
        state.maxAutoRework = patch.maxAutoRework
      }
      if (Number.isInteger(patch.maxConcurrentAuditsPerSession) && patch.maxConcurrentAuditsPerSession >= 1 && patch.maxConcurrentAuditsPerSession <= 3) {
        state.maxConcurrentAuditsPerSession = patch.maxConcurrentAuditsPerSession
      }
      if (Number.isInteger(patch.auditTimeoutMinutes) && patch.auditTimeoutMinutes >= 1 && patch.auditTimeoutMinutes <= 240) {
        state.auditTimeoutMinutes = patch.auditTimeoutMinutes
      }
      if (typeof patch.reviewerName === 'string' && patch.reviewerName.trim()) {
        state.reviewerName = patch.reviewerName.trim().slice(0, 64)
      }
      if (typeof patch.auditRoleKey === 'string' && patch.auditRoleKey.trim()) {
        state.auditRoleKey = patch.auditRoleKey.trim().slice(0, 40)
      }
      pushHistory(state, {
        action: state.enabled ? 'policy-enabled' : 'policy-updated',
        slug: null,
        taskId: null,
        reason: `全自动决策：${state.enabled ? '已开启' : '已暂停'}（自动通过=${state.autoApproveOnAuditPass}，自动退回返工=${state.autoRejectAndRework}，最大返工=${state.maxAutoRework}）`,
      })
      await writeState(scope.root, state)
      return state
    })
    return {
      ok: true,
      workspaceId,
      policy: {
        enabled: updated.enabled,
        autoApproveOnAuditPass: updated.autoApproveOnAuditPass,
        autoRejectAndRework: updated.autoRejectAndRework,
        autoWakeDownstream: updated.autoWakeDownstream,
        maxAutoRework: updated.maxAutoRework,
        maxConcurrentAuditsPerSession: updated.maxConcurrentAuditsPerSession,
        auditTimeoutMinutes: updated.auditTimeoutMinutes,
        reviewerName: updated.reviewerName,
        auditRoleKey: updated.auditRoleKey,
      },
    }
  }

  async function runCycle(workspaceId, { force = false, slug: filterSlug = null, taskId: filterTaskId = null } = {}) {
    const scope = await resolveScope(workspaceId, 'auto-decision-run')
    const file = stateFileFor(scope.root)
    if (!force) {
      const { exists, state } = await readState(scope.root)
      if (!exists || !state.enabled) {
        return { ok: true, workspaceId, skipped: true, reason: 'AUTO_DECISION_DISABLED', actions: [], summary: { approved: 0, rejected: 0, dispatched: 0, escalated: 0, skipped: 0 } }
      }
    }
    await mkdir(join(scope.root, '.agent-team-manager'), { recursive: true })
    return withStoreFileLock(`${file}.lock`, async () => {
      const { state } = await readState(scope.root)
      if (!force && !state.enabled) {
        return { ok: true, workspaceId, skipped: true, reason: 'AUTO_DECISION_DISABLED', actions: [], summary: { approved: 0, rejected: 0, dispatched: 0, escalated: 0, skipped: 0 } }
      }

      const evaluated = await evaluateWorkspaceReviewTasks(scope, state)
      const targets = evaluated.filter(item => (!filterSlug || item.slug === filterSlug) && (!filterTaskId || item.task.id === filterTaskId))
      const commanderTarget = await resolveCommanderTarget(workspaceId, scope.root).catch(() => null)
      const activeReviewKeys = new Set(evaluated.map(item => item.dispatchKey))
      const auditTimeoutMs = (state.auditTimeoutMinutes || DEFAULT_AUDIT_TIMEOUT_MINUTES) * 60 * 1000
      const maxConcurrentPerSession = state.maxConcurrentAuditsPerSession || DEFAULT_MAX_CONCURRENT_AUDITS_PER_SESSION
      const inFlightBySession = new Map()
      for (const [key, rec] of Object.entries(state.dispatched || {})) {
        if (!activeReviewKeys.has(key) || rec?.status !== 'dispatched' || !rec.sessionId) continue
        inFlightBySession.set(rec.sessionId, (inFlightBySession.get(rec.sessionId) || 0) + 1)
      }
      const releaseInFlight = sessionId => {
        if (!sessionId) return
        const next = Math.max(0, (inFlightBySession.get(sessionId) || 0) - 1)
        if (next === 0) inFlightBySession.delete(sessionId)
        else inFlightBySession.set(sessionId, next)
      }

      const summary = { approved: 0, rejected: 0, dispatched: 0, escalated: 0, skipped: 0, reworked: 0, woken: 0 }
      const actions = []

      async function wakeDownstreamIfNeeded(slug, approvedTaskId, groupTasks) {
        if (!state.autoWakeDownstream || !commanderTarget?.sessionId || !deliver?.available?.()) return false
        const byId = new Map(groupTasks.map(t => [t.id, t]))
        const newlyReady = groupTasks.filter(t => {
          if (!t || !['pending', 'blocked'].includes(t.status)) return false
          const deps = Array.isArray(t.depends_on) ? t.depends_on : []
          if (!deps.includes(approvedTaskId)) return false
          return deps.every(depId => depId === approvedTaskId || byId.get(depId)?.status === 'completed')
        })
        if (!newlyReady.length) return false
        const prompt = buildDownstreamPrompt({ workspaceId, slug, approvedTaskId, readyTasks: newlyReady })
        const outcome = await deliver.deliver({
          requestId: `auto-wake-${digest([workspaceId, slug, approvedTaskId, newlyReady.map(t => t.id)]).slice(0, 16)}`,
          sessionId: commanderTarget.sessionId,
          text: prompt,
        }).catch(() => null)
        if (outcome?.status === 'accepted') {
          summary.woken += 1
          pushHistory(state, { action: 'wake-downstream', slug, taskId: approvedTaskId, reason: `已自动唤醒指挥会话推进 ${newlyReady.map(t => t.id).join(', ')}` })
          return true
        }
        return false
      }

      async function executeApprove(item, reason, sourceTag) {
        const reviewer = chooseSafeReviewer(state.reviewerName, item.task.assignee)
        const feedback = `[${sourceTag}] ${reason}`.slice(0, 1000)
        await runCommand(scope.root, ['review-task', item.slug, item.task.id, '--reviewer', reviewer, '--approve', '--feedback', feedback])
        state.dispatched[item.dispatchKey] = {
          ...(state.dispatched[item.dispatchKey] || {}),
          status: 'decided',
          verdict: 'APPROVE',
          decidedAt: new Date().toISOString(),
          feedback,
        }
        summary.approved += 1
        const entry = { action: 'auto-approve', slug: item.slug, taskId: item.task.id, reviewer, reason: feedback }
        pushHistory(state, entry)
        actions.push(entry)
        await wakeDownstreamIfNeeded(item.slug, item.task.id, item.groupTasks)
      }

      async function executeRejectAndRework(item, reason, sourceTag) {
        const taskKey = `${item.slug}:${item.task.id}`
        const currentCount = Number(state.reworkCounts[taskKey] || 0)
        if (currentCount >= state.maxAutoRework) {
          state.dispatched[item.dispatchKey] = {
            ...(state.dispatched[item.dispatchKey] || {}),
            status: 'escalated',
            verdict: 'HOLD',
            decidedAt: new Date().toISOString(),
            feedback: `已达最大自动返工次数（${state.maxAutoRework}），升级人工处理：${reason}`,
          }
          summary.escalated += 1
          const entry = { action: 'escalate-human', slug: item.slug, taskId: item.task.id, reason: `达到自动返工上限（${state.maxAutoRework}），升级人工处理：${reason}` }
          pushHistory(state, entry)
          actions.push(entry)
          return
        }
        const reviewer = chooseSafeReviewer(state.reviewerName, item.task.assignee)
        const feedback = `[${sourceTag}] ${reason}`.slice(0, 1000)
        await runCommand(scope.root, ['review-task', item.slug, item.task.id, '--reviewer', reviewer, '--reject', '--feedback', feedback])
        const nextCount = currentCount + 1
        state.reworkCounts[taskKey] = nextCount
        state.dispatched[item.dispatchKey] = {
          ...(state.dispatched[item.dispatchKey] || {}),
          status: 'decided',
          verdict: 'REJECT',
          decidedAt: new Date().toISOString(),
          feedback,
        }
        summary.rejected += 1
        const entry = { action: 'auto-reject', slug: item.slug, taskId: item.task.id, reviewer, reason: feedback, reworkCount: nextCount }
        pushHistory(state, entry)
        actions.push(entry)

        if (state.autoRejectAndRework && commanderTarget?.sessionId && deliver?.available?.()) {
          const reworkPrompt = buildReworkPrompt({ workspaceId, slug: item.slug, task: item.task, reason, reworkCount: nextCount, maxAutoRework: state.maxAutoRework })
          const outcome = await deliver.deliver({
            requestId: `auto-rework-${digest([workspaceId, item.dispatchKey, nextCount]).slice(0, 16)}`,
            sessionId: commanderTarget.sessionId,
            text: reworkPrompt,
          }).catch(() => null)
          if (outcome?.status === 'accepted') {
            summary.reworked += 1
            pushHistory(state, { action: 'rework-dispatch', slug: item.slug, taskId: item.task.id, sessionId: commanderTarget.sessionId, reason: `已自动派发第 ${nextCount}/${state.maxAutoRework} 次返工指令` })
          }
        }
      }

      for (const item of targets) {
        try {
          const { preflight } = item
          // 1. Live verification explicitly required: NEVER auto-approve
          if (preflight.verdict === 'needs_live_verify') {
            if (state.dispatched[item.dispatchKey]?.status !== 'escalated') {
              state.dispatched[item.dispatchKey] = {
                status: 'escalated',
                verdict: 'HOLD',
                decidedAt: new Date().toISOString(),
                feedback: preflight.reason,
              }
              pushHistory(state, { action: 'escalate-human', slug: item.slug, taskId: item.task.id, reason: preflight.reason })
            }
            summary.escalated += 1
            actions.push({ action: 'escalate-human', slug: item.slug, taskId: item.task.id, reason: preflight.reason })
            continue
          }

          // 2. Deterministic artifact missing or existing independent REJECT report
          if ((preflight.verdict === 'needs_reject' || preflight.verdict === 'artifact_missing') && state.autoRejectAndRework) {
            await executeRejectAndRework(item, preflight.reason, preflight.verdict === 'artifact_missing' ? '自动预检拦截·产物缺失' : '自动同步独立审核退回结论')
            continue
          }

          // 3. Deterministic independent APPROVE report + verified artifacts
          if (preflight.verdict === 'ready_approve' && state.autoApproveOnAuditPass) {
            await executeApprove(item, preflight.reason, '自动预检通过·已核验产物与审核报告')
            continue
          }

          // 4. Needs independent Decision / Audit role evaluation
          const existing = state.dispatched[item.dispatchKey]
          if (existing?.status === 'escalated') {
            summary.escalated += 1
            continue
          }
          if (existing?.status === 'dispatched' && existing.sessionId) {
            let replyText = ''
            try { replyText = await inspectSession(existing.sessionId) } catch { replyText = '' }
            const parsed = parseAuditVerdict(replyText, { slug: item.slug, taskId: item.task.id })
            if (!parsed) {
              const dispatchedMs = Date.parse(existing.dispatchedAt || '')
              if (Number.isFinite(dispatchedMs) && (Date.now() - dispatchedMs) >= auditTimeoutMs) {
                const reason = `审核会话 ${existing.sessionId} 超过 ${state.auditTimeoutMinutes} 分钟未输出结构化裁决，已自动超时升级人工处理（避免永久挂起）`
                state.dispatched[item.dispatchKey] = { ...existing, status: 'escalated', verdict: 'HOLD', decidedAt: new Date().toISOString(), feedback: reason }
                releaseInFlight(existing.sessionId)
                summary.escalated += 1
                const entry = { action: 'audit-timeout-escalate', slug: item.slug, taskId: item.task.id, sessionId: existing.sessionId, reason }
                pushHistory(state, entry)
                actions.push(entry)
                if (commanderTarget?.sessionId && commanderTarget.sessionId !== existing.sessionId && deliver?.available?.()) {
                  await deliver.deliver({
                    requestId: `auto-audit-timeout-${digest([workspaceId, item.dispatchKey]).slice(0, 16)}`,
                    sessionId: commanderTarget.sessionId,
                    text: `[审核超时告警] 任务 ${item.slug}/${item.task.id} 派审已超过 ${state.auditTimeoutMinutes} 分钟无裁决（目标会话：${existing.sessionId}），请检查会话是否触发限流/截断或改派其他独立审核会话。`,
                  }).catch(() => null)
                }
                continue
              }
              summary.skipped += 1
              actions.push({ action: 'awaiting-audit', slug: item.slug, taskId: item.task.id, sessionId: existing.sessionId, reason: '决策角色核验进行中，等待结构化裁决输出' })
              continue
            }
            releaseInFlight(existing.sessionId)
            if (parsed.verdict === 'APPROVE' && parsed.risk !== 'HIGH' && state.autoApproveOnAuditPass) {
              await executeApprove(item, `${parsed.reason}（风险：${parsed.risk}）`, '决策角色自动核验通过')
            } else if (parsed.verdict === 'REJECT' && state.autoRejectAndRework) {
              await executeRejectAndRework(item, `${parsed.reason}（风险：${parsed.risk}）`, '决策角色自动核验退回')
            } else {
              const reason = parsed.risk === 'HIGH'
                ? `决策角色判定高风险（HIGH），升级人工确认：${parsed.reason}`
                : `决策角色判定暂缓（HOLD），升级人工确认：${parsed.reason}`
              state.dispatched[item.dispatchKey] = { ...existing, status: 'escalated', verdict: parsed.verdict, decidedAt: new Date().toISOString(), feedback: reason }
              summary.escalated += 1
              const entry = { action: 'escalate-human', slug: item.slug, taskId: item.task.id, reason }
              pushHistory(state, entry)
              actions.push(entry)
            }
            continue
          }

          // Not yet dispatched: resolve an independent (non-self) decision/audit session
          const excludeSessionId = typeof item.task.assignee === 'string' && item.task.assignee.trim() ? item.task.assignee.trim() : null
          const taskDecisionTarget = await resolveDecisionTarget(workspaceId, scope.root, state.auditRoleKey, { excludeSessionId }).catch(() => null)
          if (!taskDecisionTarget?.sessionId || (excludeSessionId && taskDecisionTarget.sessionId === excludeSessionId) || !deliver?.available?.()) {
            summary.escalated += 1
            actions.push({
              action: 'no-decision-session',
              slug: item.slug,
              taskId: item.task.id,
              reason: !deliver?.available?.()
                ? '当前宿主会话投递服务不可用，暂无法自动派审'
                : (excludeSessionId && taskDecisionTarget?.sessionId === excludeSessionId)
                  ? `候选审核会话 ${taskDecisionTarget.sessionId} 与任务提交者相同，已拦截自审并升级人工处理`
                  : `未绑定独立于提交者的决策/审计角色（${state.auditRoleKey}），暂无法自动派审`,
            })
            continue
          }

          // Prevent flooding a single audit session with concurrent prompts (avoids turn queuing & reply clobbering)
          const busyCount = inFlightBySession.get(taskDecisionTarget.sessionId) || 0
          if (busyCount >= maxConcurrentPerSession) {
            summary.skipped += 1
            actions.push({
              action: 'audit-session-busy',
              slug: item.slug,
              taskId: item.task.id,
              sessionId: taskDecisionTarget.sessionId,
              reason: `审核会话 ${taskDecisionTarget.label || taskDecisionTarget.sessionId} 已有 ${busyCount}/${maxConcurrentPerSession} 个在途审核，顺延下一周期派发防并发拥塞`,
            })
            continue
          }

          const requestId = `auto-audit-${digest([workspaceId, item.dispatchKey, taskDecisionTarget.sessionId]).slice(0, 16)}`
          const prompt = buildAuditPrompt({ workspaceId, workspacePath: scope.root, slug: item.slug, task: item.task })
          const outcome = await deliver.deliver({ requestId, sessionId: taskDecisionTarget.sessionId, text: prompt })
          if (outcome?.status === 'accepted') {
            inFlightBySession.set(taskDecisionTarget.sessionId, busyCount + 1)
            state.dispatched[item.dispatchKey] = {
              status: 'dispatched',
              sessionId: taskDecisionTarget.sessionId,
              roleLabel: taskDecisionTarget.label || state.auditRoleKey,
              requestId,
              verdict: null,
              dispatchedAt: new Date().toISOString(),
              decidedAt: null,
              feedback: `已派发给 ${taskDecisionTarget.label || taskDecisionTarget.sessionId} 独立核验`,
            }
            summary.dispatched += 1
            const entry = { action: 'dispatch-audit', slug: item.slug, taskId: item.task.id, sessionId: taskDecisionTarget.sessionId, reason: `已自动派发给 ${taskDecisionTarget.label || taskDecisionTarget.sessionId} 独立核验` }
            pushHistory(state, entry)
            actions.push(entry)
          } else {
            summary.skipped += 1
            actions.push({ action: 'dispatch-failed', slug: item.slug, taskId: item.task.id, reason: outcome?.failureMessage || outcome?.failureCode || '派发决策角色失败' })
          }
        } catch (error) {
          summary.skipped += 1
          const entry = { action: 'error', slug: item.slug, taskId: item.task.id, reason: error?.message || String(error) }
          pushHistory(state, entry)
          actions.push(entry)
        }
      }

      state.lastSweepAt = new Date().toISOString()
      state.lastSummary = summary
      await writeState(scope.root, state)
      return { ok: true, workspaceId, skipped: false, summary, actions, lastSweepAt: state.lastSweepAt }
    })
  }

  async function sweepAll() {
    const list = await scopes()
    const results = []
    for (const scope of list) {
      try {
        const { exists, state } = await readState(scope.root)
        if (!exists || !state.enabled) continue
        results.push(await runCycle(scope.workspaceId, { force: false }))
      } catch (error) {
        results.push({ workspaceId: scope.workspaceId, ok: false, error: error?.message || String(error) })
      }
    }
    return results
  }

  return { status, configure, runCycle, sweepAll }
}
