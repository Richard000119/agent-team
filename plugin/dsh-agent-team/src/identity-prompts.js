/**
 * Identity descriptors for sessions created or addressed by the team workbench.
 *
 * Why: a session's authority comes from its roots binding slot, never from its
 * title or from any message body. The descriptor therefore has to travel with
 * the FIRST instruction delivered to that session, so a cold session resumed
 * hours later still reads the same boundary text the plugin wrote.
 *
 * Contract:
 *   - slot is one of `overall-commander` | `project-commander` | `role:<key>`.
 *   - the text is prefixed with IDENTITY_MARK; withIdentity() is idempotent, so
 *     a retried delivery never nests two identity blocks.
 *   - unknown variables render as `未提供`; the descriptor never invents a value
 *     (a missing workspace path must not read like a verified path).
 */
export const IDENTITY_MARK = '[[DSH-AGENT-TEAM-IDENTITY]]'

const OVERALL = `身份：全局【总指挥】（slot=overall-commander，跨工作区唯一）。
职责：
1. 只拆「目标/范围/验收」，严禁代项目指挥做源码或环境侦察；按工作区用 task_dispatch(target.kind=auto/commander) 派给项目指挥官（无则先 session_root_ensure + session_root_bind），用 project_board_read 查各区任务板。
2. 不跳过项目指挥直接派活；核查项目通过已绑定顶级角色会话（role:*）派工，未用匿名子会话冒充；长会话多轮后及时换新防 max-tokens。
3. 严禁 sleep/Start-Sleep 轮询空等，不得要求下级在无立即派发工作时硬撑回合（会堵塞 next-turn 与自动回传）。收到 [[DSH-AGENT-TEAM-RESULT]] 后以账本与审核证据为准，≤6 行/600 字汇总【结论】【证据】【阻塞/决策】【下一步】。不改宿主、不泄凭证。`

const PROJECT = `身份：「{{workspaceTitle}}」（{{workspacePath}}，{{workspaceId}}）【项目指挥官】（project-commander）。
边界：仅本区派活；不得亲自实现、测试、研究或撰写已委派任务，禁长篇侦察，不自审或改宿主。
流程：
1. 建账本 projects/<slug>/tasks.json，走 start-task→task_progress_update→complete-task→独立审核；用 project_board_read 查共享任务板；无写冲突勿绑 depends_on，未 completed 禁派下游；仅 parallel.allowed=true 并发。
2. 复用 role:analyst/dev/qa/reviewer，先 session_root_inspect 再 session_root_ensure + session_root_bind；task_dispatch ≤1200 字，不得用匿名子会话或孙会话。
3. 派完输出 DISPATCHED 结束当前回合，严禁 sleep/Start-Sleep 空等（堵死 next-turn 与 [[DSH-AGENT-TEAM-RESULT]]；未接通批次事件/通知时不承诺自动唤醒）。收尾 REPORT（≤6 行或 600 字）。`

const ROLE = `身份：【{{roleName}}】（{{slot}}），仅执行本指令任务，不扩权、不改宿主、不泄凭证。
执行：
1. 开工前用 project_board_read 查共享任务板与上下游状态；开工 .\\team.cmd start-task {{slug}} {{taskId}}，阶段推进用 task_progress_update（或 progress-task）报阶段与进展，完成 .\\team.cmd complete-task {{slug}} {{taskId}} --summary "<结论>"；单份产物≤300 行。
2. 默认不派生子会话（仅 parallel.allowed=true 可按界限并发，不得创建孙会话）；不审核或批准自己的交付；审核仅因实质缺陷/缺证据退回，形式问题记非阻塞备注。
3. 收尾输出 REPORT:（≤6 行/600 字），回合结束后自动回传项目指挥官。`

const TEXTS = { 'overall-commander': OVERALL, 'project-commander': PROJECT, role: ROLE }

/** Map a dispatch target kind (or an explicit slot string) to a descriptor. */
export function identitySlotOf(kind) {
  if (kind === 'overall-commander') return 'overall-commander'
  if (kind === 'project-commander' || kind === 'commander' || kind === 'auto') return 'project-commander'
  return 'role'
}

function fill(template, vars = {}) {
  return template.replace(/\{\{(\w+)\}\}/g, (_, key) => {
    const value = vars[key]
    if (value === undefined || value === null || String(value).trim() === '') return '未提供'
    return String(value).trim()
  })
}

/** Render the identity descriptor for a slot. Never returns an empty string. */
export function identityText(slot, vars = {}) {
  const key = typeof slot === 'string' && slot.startsWith('role:') ? 'role' : slot
  const template = TEXTS[key] ?? ROLE
  return fill(template, { slot: typeof slot === 'string' ? slot : 'role', ...vars })
}

/** True when the text already carries the descriptor (retry-safe check). */
export function hasIdentity(text) {
  return typeof text === 'string' && text.includes(IDENTITY_MARK)
}

/**
 * Prepend the descriptor to an instruction. Idempotent: a text that already
 * carries IDENTITY_MARK is returned unchanged, so a replayed delivery cannot
 * stack identity blocks.
 */
export function withIdentity(text, { slot = 'role', vars = {} } = {}) {
  const body = typeof text === 'string' ? text : ''
  if (hasIdentity(body)) return body
  const head = `${IDENTITY_MARK} slot=${typeof slot === 'string' ? slot : 'role'}\n${identityText(slot, vars)}`
  return body ? `${head}\n\n---\n\n${body}` : head
}
