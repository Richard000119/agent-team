/**
 * 快捷处置中心（QuickActionCenter）与快捷/批量换模型（BatchModelSwitchModal）。
 *
 * 设计目标：
 * - 一屏聚合跨工作区/当前工作区的未完结与异常项：阻塞（blocked）、停滞/执行中（in_progress）、
 *   待审核（review）、依赖就绪待拉起（pending）以及模型/额度/回合异常会话。
 * - 每张卡片提供就地微操作：一键拉起续跑（按状态预填角色中立提示词）、标为阻塞以便转交（block-task）、
 *   快捷换模型（session-root-model-repair）、查看任务详情与直达原生聊天窗口。
 * - 批量换模型支持 Plan/额度用尽时一键将多个已绑定指挥或角色会话切换到有额度的新模型，复用既有
 *   `model-catalog` + `session-root-model-repair` 契约，不绕过人工确认与宿主权限。
 */
export function createRecoveryCenterPanel(React, {
  collaborationApi,
  array,
  date,
  requestId,
  slotName,
  sessionName,
  activityLabel,
  uiFailure,
  decisionDigest,
}) {
  const h = React.createElement
  const { useState, useEffect, useRef } = React

  const STALL_MS = 15 * 60 * 1000
  const QUOTA_PATTERN = /(quota|rate\s*limit|insufficient|credit|balance|429|max[-_\s]?tokens|token\s*limit|limit\s*exceeded|plan\s*limit|额度|限流|配额|余额不足|超限|用尽)/i

  function buildResumeInstruction(task, workspace, kind) {
    const base = [
      '请先核对当前工作区任务账本（projects/' + (task._projectSlug || 'unknown') + '/tasks.json）及已有产物，不重复已通过的工作。此正文不授予或更改任何指挥角色；按已确认的身份、目标和权限处理。',
      '工作区：' + (workspace?.path || workspace?.title || task._workspaceId || '未知'),
      '项目分组：' + (task._projectSlug || '未知'),
      '任务 ' + task.id + '：' + (task.title || task.id),
      '当前账本状态：' + (task.status || '未知') + ' · 团队：' + (task.team || '未指定') + ' · 角色：' + (task.role || '未指定'),
    ]
    if (task.description) base.push('任务目标：' + task.description)
    const criteria = array(task.acceptance_criteria)
    if (criteria.length) base.push('验收标准：' + criteria.join('；'))
    const deps = array(task.depends_on)
    if (deps.length) base.push('依赖：' + deps.join(', '))
    if (task.block_reason) base.push('阻塞原因：' + task.block_reason)
    if (task.review?.feedback) base.push('上次审核意见（' + (task.review.approved ? '通过' : '退回') + '）：' + task.review.feedback)
    if (array(task.artifacts).length) base.push('已有产物：' + array(task.artifacts).join(', '))

    if (kind === 'blocked') {
      base.push('续跑要求：请针对上述阻塞原因/审核意见完成修复或解阻后，执行 start-task 重新开工，完成后提交 complete-task 并安排独立审核。')
    } else if (kind === 'review') {
      base.push('审核要求：该任务已提交待审，请安排与执行者（' + (task.assignee || '未知') + '）不同的独立审核会话核验产物与验收标准，并执行 review-task 留下结论。')
    } else if (kind === 'in_progress') {
      base.push('续跑要求：该任务停留在 in_progress（原执行者：' + (task.assignee || '未知') + '）。请先核对原会话是否已停止；若原会话可继续则基于已有产物续跑并提交 complete-task，若原会话失效请先 block-task 再转交新角色会话续跑。')
    } else {
      base.push('拉起要求：上游依赖均已完成，请派发给对应已绑定角色会话执行 start-task，按验收标准交付产物并提交 complete-task。')
    }
    return base.join('\n')
  }

  function extractRecoveryItems({
    projects = [],
    workspaces = [],
    bindings = [],
    scopeWorkspaceId = '',
    nowMs = Date.now(),
  }) {
    const wsById = new Map(array(workspaces).map(w => [w.id, w]))
    const bindingBySession = new Map(array(bindings).filter(b => b?.sessionId).map(b => [b.sessionId, b]))
    const scopedProjects = scopeWorkspaceId
      ? array(projects).filter(p => p && p.id === scopeWorkspaceId)
      : array(projects).filter(Boolean)

    const items = []

    for (const proj of scopedProjects) {
      const ws = wsById.get(proj.id) || { id: proj.id, title: proj.title || proj.id, path: proj.path || '' }
      const sessions = array(proj.sessions)
      const sessionById = new Map(sessions.map(s => [s.id, s]))

      // 1. Ledger tasks (blocked, in_progress, review, ready pending)
      for (const group of array(proj.ledger?.projects)) {
        const groupTasks = array(group?.tasks)
        const byId = new Map(groupTasks.map(t => [t.id, t]))
        for (const task of groupTasks) {
          if (!task || task.status === 'completed' || task.status === 'done' || task.status === 'cancelled') continue
          const enriched = { ...task, _projectSlug: group.slug, _workspaceId: proj.id, _workspaceTitle: ws.title || proj.id }
          const matchedSession = task.assignee ? sessionById.get(task.assignee) : null
          const matchedBinding = task.assignee ? bindingBySession.get(task.assignee) : null
          const lastAt = Date.parse(matchedSession?.lastEventTime || task.updated_at || '')
          const ageMs = Number.isFinite(lastAt) ? nowMs - lastAt : 0

          if (task.status === 'blocked') {
            const isRework = task.review && task.review.approved === false
            items.push({
              key: `task:${proj.id}:${group.slug}:${task.id}`,
              category: 'attention',
              kind: 'blocked',
              priority: 0,
              badge: isRework ? '退回返工' : '已阻塞',
              badgeTone: 'err',
              workspaceId: proj.id,
              workspace: ws,
              slug: group.slug,
              task: enriched,
              sessionId: matchedSession?.id || matchedBinding?.sessionId || null,
              hasBoundSession: Boolean(matchedBinding),
              title: `${task.id} · ${task.title || task.id}`,
              reason: task.block_reason || task.review?.feedback || '任务处于阻塞状态，等待处理后重新拉起',
              updatedAt: task.updated_at || null,
            })
          } else if (task.status === 'in_progress') {
            const stalled = !matchedSession || matchedSession.activity !== 'running' || ageMs > STALL_MS
            items.push({
              key: `task:${proj.id}:${group.slug}:${task.id}`,
              category: stalled ? 'attention' : 'in_progress',
              alsoInProgress: true,
              kind: 'in_progress',
              priority: stalled ? 1 : 3,
              badge: stalled ? '停滞进行中' : '执行中',
              badgeTone: stalled ? 'warn' : 'ok',
              workspaceId: proj.id,
              workspace: ws,
              slug: group.slug,
              task: enriched,
              sessionId: matchedSession?.id || matchedBinding?.sessionId || null,
              sessionActivity: matchedSession?.activity || 'inactive',
              hasBoundSession: Boolean(matchedBinding),
              title: `${task.id} · ${task.title || task.id}`,
              reason: stalled
                ? `执行会话当前为「${activityLabel(matchedSession?.activity || 'inactive')}」${task.assignee ? `（${task.assignee}）` : ''}，可向原会话续跑或标为阻塞后转交`
                : `执行中（${matchedBinding ? slotName(matchedBinding.slot) : (task.assignee || '已认领')}）`,
              updatedAt: matchedSession?.lastEventTime || task.updated_at || null,
            })
          } else if (task.status === 'review') {
            items.push({
              key: `task:${proj.id}:${group.slug}:${task.id}`,
              category: 'review',
              kind: 'review',
              priority: 2,
              badge: '待审核',
              badgeTone: 'info',
              workspaceId: proj.id,
              workspace: ws,
              slug: group.slug,
              task: enriched,
              sessionId: matchedSession?.id || matchedBinding?.sessionId || null,
              hasBoundSession: Boolean(matchedBinding),
              title: `${task.id} · ${task.title || task.id}`,
              reason: task.summary || '已提交交付物，等待独立审核人核验并 review-task',
              updatedAt: task.updated_at || null,
            })
          } else if (task.status === 'pending') {
            const deps = array(task.depends_on)
            const allDepsDone = deps.every(depId => {
              const dep = byId.get(depId)
              return dep && (dep.status === 'completed' || dep.status === 'done')
            })
            if (allDepsDone) {
              items.push({
                key: `task:${proj.id}:${group.slug}:${task.id}`,
                category: 'ready',
                kind: 'pending',
                priority: 4,
                badge: '依赖就绪',
                badgeTone: 'ok',
                workspaceId: proj.id,
                workspace: ws,
                slug: group.slug,
                task: enriched,
                sessionId: null,
                hasBoundSession: false,
                title: `${task.id} · ${task.title || task.id}`,
                reason: deps.length ? `上游依赖（${deps.join(', ')}）均已完成，可直接拉起派发` : '无前置依赖，可直接拉起派发',
                updatedAt: task.updated_at || null,
              })
            }
          }
        }
      }

      // 2. Sessions with quota / model / error issues (especially bound sessions)
      for (const sess of sessions) {
        if (!sess?.id) continue
        const bound = bindingBySession.get(sess.id) || null
        const recent = array(sess.recent)
        const failedEvent = [...recent].reverse().find(evt => evt && evt.type === 'tool/result' && evt.error && !/^(?:Error:\s*)?tool call aborted$/i.test(String(evt.text || '').trim()))
        const digest = decisionDigest ? decisionDigest(sess.lastText, 160) : { summary: sess.lastText || '', blocker: '' }
        const combined = [failedEvent?.text, sess.lastText, digest.blocker].filter(Boolean).join('\n')
        const isQuota = QUOTA_PATTERN.test(combined)
        const modelNotReady = Boolean(bound && bound.modelState && bound.modelState !== 'ready')
        if (!isQuota && !modelNotReady && !failedEvent) continue
        items.push({
          key: `session:${proj.id}:${sess.id}`,
          category: 'attention',
          kind: 'session_fault',
          priority: isQuota || modelNotReady ? 0 : 2,
          badge: isQuota ? '疑似额度/限流' : modelNotReady ? '模型未就绪' : '工具报错',
          badgeTone: 'err',
          workspaceId: proj.id,
          workspace: ws,
          slug: null,
          task: null,
          sessionId: sess.id,
          binding: bound,
          hasBoundSession: Boolean(bound),
          title: sessionName({ ...sess, binding: bound }),
          reason: isQuota
            ? '检测到模型额度/限流或上限提示：建议立即切换备用模型后继续任务'
            : modelNotReady
              ? `会话绑定模型状态为 ${bound.modelState}，请重新确认或切换模型`
              : String(failedEvent?.text || digest.blocker || '最近工具调用返回错误').slice(0, 180),
          updatedAt: sess.lastEventTime || null,
        })
      }
    }

    items.sort((a, b) => a.priority - b.priority || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    return items
  }

  function QuickActionCenter({
    workspaceId,
    workspaces = [],
    projects = [],
    bindings = [],
    autoDecision = null,
    autoDecisionBusy = false,
    onToggleAutoDecision,
    onUpdateAutoDecisionPolicy,
    onRunAutoDecision,
    onResumeTask,
    onBlockTask,
    onReviewTask,
    onOpenTask,
    onQuickModelSwitch,
    onOpenBatchModelSwitch,
    onOpenChat,
    busy = false,
  }) {
    const [scope, setScope] = useState('all') // 'all' | 'current'
    const [activeTab, setActiveTab] = useState('auto') // 'auto' | 'attention' | 'review' | 'in_progress' | 'ready'
    const [blockingKey, setBlockingKey] = useState('')
    const [blockReason, setBlockReason] = useState('原会话中断或停滞，标为阻塞以便重新派发续跑')
    const [reviewingKey, setReviewingKey] = useState('')
    const [reviewerName, setReviewerName] = useState('owner')
    const [reviewFeedback, setReviewFeedback] = useState('')
    const [reviewConfirm, setReviewConfirm] = useState(false)
    const [showAutoPanel, setShowAutoPanel] = useState(false)
    const [actionBusyKey, setActionBusyKey] = useState('')
    const [feedback, setFeedback] = useState(null)

    const items = extractRecoveryItems({
      projects,
      workspaces,
      bindings,
      scopeWorkspaceId: scope === 'current' ? workspaceId : '',
    })

    // Map preflight diagnostics from autoDecision status and overview attention items
    const preflightByKey = new Map()
    for (const proj of array(projects)) {
      for (const att of array(proj?.attention)) {
        if (att?.source === 'ledger' && att?.kind === 'review' && att?.slug && att?.taskId && att?.preflight) {
          preflightByKey.set(`${proj.id}:${att.slug}:${att.taskId}`, { preflight: att.preflight, dispatchStatus: null, dispatchReason: null })
        }
      }
    }
    if (autoDecision?.workspaceId && Array.isArray(autoDecision.reviewTasks)) {
      for (const row of autoDecision.reviewTasks) {
        if (row?.slug && row?.taskId) {
          preflightByKey.set(`${autoDecision.workspaceId}:${row.slug}:${row.taskId}`, {
            preflight: row.preflight || null,
            dispatchStatus: row.dispatchStatus || null,
            dispatchVerdict: row.dispatchVerdict || null,
            dispatchReason: row.dispatchReason || null,
          })
        }
      }
    }

    async function handleRunAuto(opts = {}) {
      if (!onRunAutoDecision || autoDecisionBusy) return
      setFeedback(null)
      try {
        const res = await onRunAutoDecision(opts)
        const s = res?.summary || {}
        setFeedback({
          ok: true,
          text: `自动决策巡检完成：自动通过 ${s.approved || 0} · 退回返工 ${s.rejected || 0}${s.reworked ? `（已派返工 ${s.reworked}）` : ''} · 派决策角色核验 ${s.dispatched || 0} · 升级人工 ${s.escalated || 0}${s.woken ? ` · 唤醒下游 ${s.woken}` : ''}`,
        })
      } catch (error) {
        setFeedback({ ok: false, text: `自动决策巡检失败：${uiFailure(error)}` })
      }
    }

    async function handleToggleAuto(nextEnabled) {
      if (!onToggleAutoDecision || autoDecisionBusy) return
      setFeedback(null)
      try {
        await onToggleAutoDecision(nextEnabled)
        setFeedback({
          ok: true,
          text: nextEnabled
            ? '已开启全自动决策闭环：后台每 12 秒自动预检产物、派发决策角色核验、自动通过/退回返工并唤醒下游；真机验证/高风险/超次返工项仍会升级给你拍板。'
            : '已暂停全自动决策闭环（你仍可随时点击「立即自动巡检」手动触发一次）。',
        })
      } catch (error) {
        setFeedback({ ok: false, text: `切换全自动决策失败：${uiFailure(error)}` })
      }
    }

    const attentionItems = items.filter(item => item.category === 'attention')
    const reviewItems = items.filter(item => item.category === 'review')
    const inProgressItems = items.filter(item => item.kind === 'in_progress')
    const readyItems = items.filter(item => item.category === 'ready')

    const resolvedTab = activeTab !== 'auto'
      ? activeTab
      : attentionItems.length ? 'attention'
        : reviewItems.length ? 'review'
          : inProgressItems.length ? 'in_progress'
            : 'ready'

    const visibleItems = resolvedTab === 'attention' ? attentionItems
      : resolvedTab === 'review' ? reviewItems
        : resolvedTab === 'in_progress' ? inProgressItems
          : readyItems

    async function confirmBlock(item) {
      if (!onBlockTask || !item.task || actionBusyKey) return
      const reason = blockReason.trim() || '原会话中断或停滞，标为阻塞以便重新派发续跑'
      setActionBusyKey(item.key)
      setFeedback(null)
      try {
        await onBlockTask({ workspaceId: item.workspaceId, slug: item.slug, taskId: item.task.id, reason })
        setBlockingKey('')
        setFeedback({ ok: true, text: `已将 ${item.task.id} 标为阻塞；现在可以直接点击「一键拉起续跑」派给新会话接手。` })
      } catch (error) {
        setFeedback({ ok: false, text: `标记阻塞失败：${uiFailure(error)}` })
      } finally {
        setActionBusyKey('')
      }
    }

    async function confirmReview(item, approve) {
      if (!onReviewTask || !item.task || actionBusyKey) return
      const reviewer = reviewerName.trim() || 'owner'
      const text = reviewFeedback.trim()
      if (!text) {
        setFeedback({ ok: false, text: '请先填写审核意见（说明通过依据或退回修改点）。' })
        return
      }
      if (!reviewConfirm) {
        setFeedback({ ok: false, text: '请先勾选确认已核对交付产物与验收标准。' })
        return
      }
      if (item.task.assignee && item.task.assignee === reviewer) {
        setFeedback({ ok: false, text: `审核人不能与执行者（${item.task.assignee}）相同，请更换审核人标识。` })
        return
      }
      setActionBusyKey(item.key)
      setFeedback(null)
      try {
        await onReviewTask({
          workspaceId: item.workspaceId,
          slug: item.slug,
          taskId: item.task.id,
          reviewer,
          approve,
          feedback: text,
        })
        setReviewingKey('')
        setReviewFeedback('')
        setReviewConfirm(false)
        setFeedback({
          ok: true,
          text: approve
            ? `已审核通过 ${item.task.id}，账本状态已更新为 completed。`
            : `已退回 ${item.task.id}，账本状态已更新为 blocked（返工）。`,
        })
      } catch (error) {
        setFeedback({ ok: false, text: `写入账本审核失败：${uiFailure(error)}` })
      } finally {
        setActionBusyKey('')
      }
    }

    const tabs = [
      ['attention', '需介入', attentionItems.length],
      ['review', '待审核', reviewItems.length],
      ['in_progress', '进行中', inProgressItems.length],
      ['ready', '待拉起', readyItems.length],
    ]

    const autoPolicy = autoDecision?.policy || null
    const autoEnabled = autoPolicy?.enabled === true
    const autoBar = onToggleAutoDecision ? h('div', {
      className: 'atw-auto-decision-bar',
      'aria-label': '全自动决策闭环控制',
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        margin: '8px 0 4px',
        padding: '9px 12px',
        borderRadius: 8,
        border: `1px solid ${autoEnabled ? 'color-mix(in srgb, var(--atw-ok, #16a34a) 38%, var(--atw-line))' : 'var(--atw-line)'}`,
        background: autoEnabled ? 'color-mix(in srgb, var(--atw-ok, #16a34a) 6%, var(--atw-card))' : 'var(--atw-bg)',
      },
    },
      h('div', { className: 'atw-row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
        h('div', { className: 'atw-row', style: { flexWrap: 'wrap', gap: 6 } },
          h('strong', { style: { fontSize: 12.5 } }, '🤖 全自动决策闭环'),
          h('span', { className: `atw-cb ${autoEnabled ? 'ok' : 'info'}` }, autoEnabled ? '已开启（12s 后台巡检）' : '未开启'),
          autoDecision?.decisionTarget
            ? h('span', { className: 'atw-mini-badge', title: autoDecision.decisionTarget.sessionId }, `决策角色：${autoDecision.decisionTarget.label}`)
            : h('span', { className: 'atw-mini-badge' }, '决策角色：未绑定（请先绑定审计/项目指挥会话）'),
          autoDecision?.lastSummary
            ? h('span', { className: 'atw-muted', style: { fontSize: 11.5 } },
                `上次巡检：过 ${autoDecision.lastSummary.approved || 0} / 退 ${autoDecision.lastSummary.rejected || 0} / 派审 ${autoDecision.lastSummary.dispatched || 0} / 升人 ${autoDecision.lastSummary.escalated || 0}`)
            : null),
        h('div', { className: 'atw-row', style: { gap: 6 } },
          h('button', {
            type: 'button',
            className: autoEnabled ? '' : 'atw-primary',
            disabled: busy || autoDecisionBusy || !workspaceId,
            onClick: () => handleToggleAuto(!autoEnabled),
          }, autoDecisionBusy ? '处理中…' : autoEnabled ? '暂停全自动' : '开启全自动决策'),
          onRunAutoDecision ? h('button', {
            type: 'button',
            disabled: busy || autoDecisionBusy || !workspaceId,
            onClick: () => handleRunAuto({}),
          }, '⚡ 立即巡检并结单') : null,
          h('button', {
            type: 'button',
            className: 'atw-link',
            onClick: () => setShowAutoPanel(v => !v),
          }, showAutoPanel ? '收起策略与日志' : '策略与日志'))),
      showAutoPanel && autoPolicy ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px dashed var(--atw-line)' } },
        h('div', { className: 'atw-row', style: { flexWrap: 'wrap', gap: 12, fontSize: 12 } },
          h('label', { className: 'atw-row' },
            h('input', { type: 'checkbox', checked: autoPolicy.autoApproveOnAuditPass !== false, disabled: autoDecisionBusy, onChange: e => onUpdateAutoDecisionPolicy?.({ autoApproveOnAuditPass: e.target.checked }) }),
            '预检/决策角色通过后自动结单（--approve）'),
          h('label', { className: 'atw-row' },
            h('input', { type: 'checkbox', checked: autoPolicy.autoRejectAndRework !== false, disabled: autoDecisionBusy, onChange: e => onUpdateAutoDecisionPolicy?.({ autoRejectAndRework: e.target.checked }) }),
            '缺产物/退回时自动 --reject 并派发返工'),
          h('label', { className: 'atw-row' },
            h('input', { type: 'checkbox', checked: autoPolicy.autoWakeDownstream !== false, disabled: autoDecisionBusy, onChange: e => onUpdateAutoDecisionPolicy?.({ autoWakeDownstream: e.target.checked }) }),
            '通过后自动唤醒下游就绪任务'),
          h('label', { className: 'atw-row' },
            '最大自动返工次数',
            h('select', {
              'aria-label': '最大自动返工次数',
              value: String(autoPolicy.maxAutoRework ?? 2),
              disabled: autoDecisionBusy,
              onChange: e => onUpdateAutoDecisionPolicy?.({ maxAutoRework: Number(e.target.value) }),
            }, ...[0, 1, 2, 3, 4, 5].map(n => h('option', { key: n, value: String(n) }, `${n} 次`))))),
        h('div', { style: { fontSize: 11.5 } },
          h('strong', { className: 'atw-muted' }, `最近自动决策日志（${array(autoDecision?.history).length}）`),
          !array(autoDecision?.history).length
            ? h('p', { className: 'atw-muted', style: { margin: '4px 0 0' } }, '尚无自动决策记录。')
            : h('ul', { style: { margin: '4px 0 0', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 3 } },
                ...array(autoDecision.history).slice(0, 6).map((row, idx) => h('li', { key: `${row.at || idx}-${idx}`, className: 'atw-muted' },
                  `${row.at ? date(row.at) + ' · ' : ''}[${row.action}] ${row.slug ? row.slug + '/' : ''}${row.taskId || ''} ${row.reason || ''}`))))) : null) : null

    return h('section', { className: 'atw-recovery-panel', 'aria-label': '快捷处置与任务拉起中心' },
      h('div', { className: 'atw-recovery-head' },
        h('div', { className: 'atw-row' },
          h('h2', null, '快捷处置与任务拉起'),
          h('span', { className: 'atw-muted', style: { fontSize: 12 } }, '一屏解决阻塞、全自动决策结单与 Plan 额度换模型')),
        h('div', { className: 'atw-row' },
          h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '处置范围' },
            h('button', { type: 'button', 'aria-pressed': scope === 'all', onClick: () => setScope('all') }, '全部工作区'),
            h('button', { type: 'button', 'aria-pressed': scope === 'current', disabled: !workspaceId, onClick: () => setScope('current') }, '仅当前工作区')),
          h('button', { type: 'button', className: 'atw-primary', disabled: busy, onClick: () => onOpenBatchModelSwitch?.() }, '⚡ 批量换模型'))),
      autoBar,
      h('div', { className: 'atw-recovery-tabs', role: 'tablist', 'aria-label': '快捷处置分类' },
        ...tabs.map(([key, label, count]) => h('button', {
          key,
          type: 'button',
          role: 'tab',
          className: 'atw-tab',
          'aria-selected': resolvedTab === key,
          onClick: () => setActiveTab(key),
        }, `${label} · ${count}`))),
      feedback ? h('div', { role: feedback.ok ? 'status' : 'alert', className: `atw-banner ${feedback.ok ? '' : 'atw-error'}`, style: { margin: '8px 0 0' } }, feedback.text) : null,
      !visibleItems.length
        ? h('div', { className: 'atw-recovery-empty' },
            resolvedTab === 'attention' ? '当前没有阻塞、停滞或额度报错项，整体运行平稳。'
              : resolvedTab === 'review' ? '当前没有等待独立审核的任务。'
                : resolvedTab === 'in_progress' ? '当前没有进行中的未完结任务。'
                  : '当前没有依赖就绪的待拉起任务。')
        : h('div', { className: 'atw-recovery-grid' },
            ...visibleItems.slice(0, 12).map(item => {
              const diag = item.kind === 'review' && item.task ? preflightByKey.get(`${item.workspaceId}:${item.slug}:${item.task.id}`) : null
              const pf = diag?.preflight || null
              return h('article', { key: item.key, className: 'atw-recovery-card', 'data-tone': pf?.tone || item.badgeTone },
              h('div', { className: 'atw-row', style: { justifyContent: 'space-between' } },
                h('div', { className: 'atw-row' },
                  h('span', { className: `atw-cb ${item.badgeTone === 'warn' ? 'info' : item.badgeTone}` }, item.badge),
                  pf ? h('span', { className: `atw-cb ${pf.tone === 'warn' ? 'info' : pf.tone}`, title: pf.reason }, pf.label) : null,
                  diag?.dispatchStatus === 'dispatched' ? h('span', { className: 'atw-mini-badge' }, '决策角色核验中…') : null,
                  h('strong', { className: 'atw-recovery-title', title: item.title }, item.title)),
                h('span', { className: 'atw-muted', style: { fontSize: 11.5 } },
                  `${item.workspace?.title || item.workspaceId}${item.slug ? ' / ' + item.slug : ''}${item.updatedAt ? ' · ' + date(item.updatedAt) : ''}`)),
              h('p', { className: 'atw-recovery-reason', title: pf?.reason || item.reason }, pf?.reason || item.reason),
              blockingKey === item.key ? h('div', { className: 'atw-recovery-inline-form' },
                h('input', {
                  type: 'text',
                  'aria-label': '阻塞转交原因',
                  value: blockReason,
                  onChange: e => setBlockReason(e.target.value),
                  disabled: actionBusyKey === item.key,
                }),
                h('button', { type: 'button', className: 'atw-danger', disabled: actionBusyKey === item.key, onClick: () => confirmBlock(item) }, actionBusyKey === item.key ? '处理中…' : '确认标为阻塞'),
                h('button', { type: 'button', disabled: actionBusyKey === item.key, onClick: () => setBlockingKey('') }, '取消')) : null,
              reviewingKey === item.key && item.task ? h('div', { className: 'atw-recovery-inline-form', style: { flexDirection: 'column', alignItems: 'stretch', padding: '8px', border: '1px solid var(--atw-line)', borderRadius: 7, background: 'var(--atw-card)' } },
                h('p', { className: 'atw-muted', style: { fontSize: 11.5, margin: 0 } },
                  `声明产物（${array(item.task.artifacts).length}）：${array(item.task.artifacts).length ? array(item.task.artifacts).join(', ') : '无（缺少产物将无法通过审核）'}`),
                h('div', { className: 'atw-row' },
                  h('input', { type: 'text', 'aria-label': '审核人标识', placeholder: '审核人（如 owner）', value: reviewerName, disabled: actionBusyKey === item.key, onChange: e => setReviewerName(e.target.value), style: { maxWidth: 160 } }),
                  h('input', { type: 'text', 'aria-label': '审核意见', placeholder: '填写通过依据或退回原因（必填）', value: reviewFeedback, disabled: actionBusyKey === item.key, onChange: e => setReviewFeedback(e.target.value), style: { flex: 1 } })),
                h('label', { className: 'atw-row', style: { fontSize: 12 } },
                  h('input', { type: 'checkbox', checked: reviewConfirm, disabled: actionBusyKey === item.key, onChange: e => setReviewConfirm(e.target.checked) }),
                  '已核对交付产物与验收标准，确认写入任务账本（review-task）'),
                h('div', { className: 'atw-row' },
                  h('button', { type: 'button', className: 'atw-primary', disabled: actionBusyKey === item.key || !reviewConfirm || !reviewFeedback.trim(), onClick: () => confirmReview(item, true) }, actionBusyKey === item.key ? '提交中…' : '审核通过（结单）'),
                  h('button', { type: 'button', className: 'atw-danger', disabled: actionBusyKey === item.key || !reviewConfirm || !reviewFeedback.trim(), onClick: () => confirmReview(item, false) }, '退回返工'),
                  h('button', { type: 'button', disabled: actionBusyKey === item.key, onClick: () => { setReviewingKey(''); setReviewConfirm(false) } }, '取消'))) : null,
              h('div', { className: 'atw-recovery-actions' },
                item.kind === 'review' && item.task && onRunAutoDecision && item.workspaceId === workspaceId ? h('button', {
                  type: 'button',
                  className: 'atw-primary',
                  disabled: busy || autoDecisionBusy,
                  onClick: () => handleRunAuto({ slug: item.slug, taskId: item.task.id }),
                }, '🤖 自动核验裁决') : null,
                item.kind === 'review' && item.task && onReviewTask && reviewingKey !== item.key ? h('button', {
                  type: 'button',
                  className: onRunAutoDecision && item.workspaceId === workspaceId ? '' : 'atw-primary',
                  disabled: busy,
                  onClick: () => { setReviewingKey(item.key); setReviewFeedback(pf?.reason || ''); setReviewConfirm(false); setBlockingKey('') },
                }, '账本审核结单') : null,
                item.task ? h('button', {
                  type: 'button',
                  className: item.kind === 'review' ? '' : 'atw-primary',
                  disabled: busy,
                  onClick: () => onResumeTask?.({
                    workspaceId: item.workspaceId,
                    slug: item.slug,
                    task: item.task,
                    text: buildResumeInstruction(item.task, item.workspace, item.kind),
                  }),
                }, item.kind === 'review' ? '派发独立审核' : item.kind === 'pending' ? '一键拉起任务' : '一键拉起续跑') : null,
                item.kind === 'in_progress' && item.task && onBlockTask && blockingKey !== item.key ? h('button', {
                  type: 'button',
                  disabled: busy,
                  title: '当原会话已失效时，先标为 blocked 解除占用，即可重新 start-task 转交新会话',
                  onClick: () => { setBlockingKey(item.key); setBlockReason('原会话中断或停滞，标为阻塞以便重新派发续跑') },
                }, '标为阻塞转交') : null,
                item.sessionId ? h('button', {
                  type: 'button',
                  disabled: busy,
                  title: 'Plan 额度用尽或模型报错时，直接切换此会话的模型',
                  onClick: () => onQuickModelSwitch?.({
                    workspaceId: item.workspaceId,
                    sessionId: item.sessionId,
                    label: item.title,
                    resumeContext: item.task ? {
                      workspaceId: item.workspaceId,
                      slug: item.slug,
                      task: item.task,
                      text: buildResumeInstruction(item.task, item.workspace, item.kind),
                    } : null,
                  }),
                }, '快捷换模型') : null,
                item.task ? h('button', {
                  type: 'button',
                  className: 'atw-link',
                  onClick: () => onOpenTask?.(item.workspaceId, { source: 'ledger', slug: item.slug, taskId: item.task.id }),
                }, '任务详情') : null,
                item.sessionId && onOpenChat ? h('button', {
                  type: 'button',
                  className: 'atw-link',
                  title: '在 DSH 原生聊天窗口打开此对话',
                  onClick: () => onOpenChat(item.sessionId),
                }, '↗ 原生对话') : null))
            })))
  }

  function BatchModelSwitchModal({
    open,
    workspaceId,
    workspaces = [],
    bindings = [],
    initialTarget = null, // { workspaceId, sessionId, label, resumeContext }
    onClose,
    onCompleted,
    onResumeAfterSwitch,
  }) {
    const [catalog, setCatalog] = useState(null)
    const [catalogError, setCatalogError] = useState('')
    const [loadingCatalog, setLoadingCatalog] = useState(false)
    const [filterWs, setFilterWs] = useState('')
    const [selectedKeys, setSelectedKeys] = useState(() => new Set())
    const [provider, setProvider] = useState('')
    const [model, setModel] = useState('')
    const [reasoningEffort, setReasoningEffort] = useState('')
    const [ack, setAck] = useState(false)
    const [running, setRunning] = useState(false)
    const [results, setResults] = useState([])
    const alive = useRef(true)
    const userTouchedSelection = useRef(false)

    const wsTitle = id => String(workspaces.find(w => w.id === id)?.title || id || '未命名工作区')

    // Build selectable targets: all bound sessions + optional single unbound target if passed in
    const boundTargets = array(bindings)
      .filter(row => row && typeof row.sessionId === 'string' && row.sessionId && typeof row.workspaceId === 'string' && row.workspaceId)
      .map(row => ({
        key: `${row.workspaceId}::${row.sessionId}`,
        workspaceId: row.workspaceId,
        sessionId: row.sessionId,
        slot: String(row.slot || 'role'),
        label: `${wsTitle(row.workspaceId)} · ${slotName(row.slot)}`,
        modelState: String(row.modelState || 'unknown'),
      }))

    const allTargets = [...boundTargets]
    if (initialTarget?.sessionId && initialTarget?.workspaceId) {
      const k = `${initialTarget.workspaceId}::${initialTarget.sessionId}`
      if (!allTargets.some(t => t.key === k)) {
        allTargets.unshift({
          key: k,
          workspaceId: String(initialTarget.workspaceId),
          sessionId: String(initialTarget.sessionId),
          slot: 'session',
          label: `${wsTitle(initialTarget.workspaceId)} · ${String(initialTarget.label || initialTarget.sessionId)}`,
          modelState: 'unknown',
        })
      }
    }

    const visibleTargets = filterWs ? allTargets.filter(t => t.workspaceId === filterWs) : allTargets
    const targetKeysSignature = allTargets.map(t => t.key).join('|')

    useEffect(() => {
      alive.current = true
      return () => { alive.current = false }
    }, [])

    useEffect(() => {
      if (!open) return
      setResults([])
      setAck(false)
      userTouchedSelection.current = false
      if (initialTarget?.sessionId && initialTarget?.workspaceId) {
        setFilterWs(initialTarget.workspaceId)
        setSelectedKeys(new Set([`${initialTarget.workspaceId}::${initialTarget.sessionId}`]))
      } else {
        setFilterWs('')
        setSelectedKeys(new Set(allTargets.map(t => t.key)))
      }
      const catalogWs = initialTarget?.workspaceId || workspaceId || workspaces[0]?.id || ''
      if (!catalogWs) return
      setLoadingCatalog(true)
      setCatalogError('')
      collaborationApi({ action: 'model-catalog', workspaceId: catalogWs }).then(data => {
        if (!alive.current) return
        setCatalog(data)
        const groups = array(data?.groups).filter(g => g && typeof g.id === 'string')
        const firstGroup = groups.find(g => array(g.models).length > 0)
        if (firstGroup) {
          const firstModel = array(firstGroup.models).find(m => m && typeof m.id === 'string')
          setProvider(old => old || firstGroup.id || '')
          setModel(old => old || firstModel?.id || '')
          if (typeof firstModel?.defaultEffort === 'string') {
            setReasoningEffort(old => old || firstModel.defaultEffort)
          }
        }
      }).catch(err => {
        if (alive.current) setCatalogError(uiFailure(err))
      }).finally(() => {
        if (alive.current) setLoadingCatalog(false)
      })
    }, [open, initialTarget?.sessionId, initialTarget?.workspaceId])

    // When bindings arrive asynchronously after modal opens in batch mode, auto-select them unless user already modified selection.
    useEffect(() => {
      if (!open || initialTarget?.sessionId || userTouchedSelection.current) return
      if (allTargets.length > 0) setSelectedKeys(new Set(allTargets.map(t => t.key)))
    }, [open, targetKeysSignature, initialTarget?.sessionId])

    if (!open) return null

    const groups = array(catalog?.groups).filter(g => g && typeof g.id === 'string')
    const activeGroup = groups.find(g => g.id === provider) || groups[0] || null
    const models = array(activeGroup?.models).filter(m => m && typeof m.id === 'string')
    const activeModel = models.find(m => m.id === model) || models[0] || null
    // Host model-catalog reports efforts as `{ id, name }` objects (not plain strings);
    // normalize every entry so an object is never rendered directly as a React child (#31).
    const rawEfforts = array(activeModel?.efforts ?? activeModel?.reasoning?.efforts ?? activeModel?.reasoningEfforts)
    const efforts = rawEfforts
      .map(item => typeof item === 'string'
        ? { id: item, name: item }
        : (item && typeof item === 'object' && typeof item.id === 'string'
            ? { id: item.id, name: typeof item.name === 'string' && item.name ? item.name : item.id }
            : null))
      .filter(Boolean)

    const toggleKey = key => {
      userTouchedSelection.current = true
      setSelectedKeys(old => {
        const next = new Set(old)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
    }
    const selectAllVisible = () => {
      userTouchedSelection.current = true
      setSelectedKeys(old => {
        const next = new Set(old)
        for (const row of visibleTargets) next.add(row.key)
        return next
      })
    }
    const clearVisible = () => {
      userTouchedSelection.current = true
      setSelectedKeys(old => {
        const next = new Set(old)
        for (const row of visibleTargets) next.delete(row.key)
        return next
      })
    }

    const chosenTargets = allTargets.filter(t => selectedKeys.has(t.key))
    const canSubmit = !running && ack && chosenTargets.length > 0 && Boolean(activeGroup?.id && activeModel?.id)

    async function applySwitch(event) {
      event.preventDefault()
      if (!canSubmit) return
      setRunning(true)
      const selection = {
        provider: activeGroup.id,
        model: activeModel.id,
        ...(reasoningEffort ? { reasoningEffort } : {}),
      }
      const nextResults = []
      for (const target of chosenTargets) {
        try {
          await collaborationApi({
            action: 'session-root-model-repair',
            workspaceId: target.workspaceId,
            sessionId: target.sessionId,
            operationId: requestId(),
            selection,
          })
          nextResults.push({ ...target, ok: true, message: `已切换至 ${selection.provider}/${selection.model}` })
        } catch (error) {
          nextResults.push({ ...target, ok: false, message: uiFailure(error) })
        }
        if (alive.current) setResults([...nextResults])
      }
      if (alive.current) {
        setRunning(false)
        onCompleted?.(nextResults)
      }
    }

    const succeededCount = results.filter(r => r.ok).length

    return h('div', { className: 'atw-modal-overlay', style: { zIndex: 90 } },
      h('section', { className: 'atw-modal w880 dsh-agt', role: 'dialog', 'aria-modal': true, 'aria-label': initialTarget ? '快捷换模型' : '批量切换模型' },
        h('div', { className: 'atw-modal-head' },
          h('div', { className: 'atw-modal-heading' },
            h('h3', null, initialTarget ? '快捷换模型（Plan 额度应急切换）' : '批量切换模型（Plan 额度应急切换）'),
            h('p', null, '不丢任务账本与产物；切换完成后可直接续跑原任务。')),
          h('button', { type: 'button', 'aria-label': '关闭', disabled: running, onClick: onClose }, '关闭')),
        h('div', { className: 'atw-modal-body' },
          h('form', { onSubmit: applySwitch, className: 'atw-batch-model-form' },
            catalogError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `无法读取宿主模型目录：${catalogError}`) : null,
            h('div', { className: 'atw-form-grid' },
              h('label', { className: 'atw-field' },
                h('span', null, '目标 Provider'),
                h('select', {
                  'aria-label': '目标 Provider',
                  value: activeGroup?.id || '',
                  disabled: running || loadingCatalog || !groups.length,
                  onChange: e => {
                    const nextId = e.target.value
                    setProvider(nextId)
                    const nextGroup = groups.find(g => g.id === nextId)
                    setModel(nextGroup?.models?.[0]?.id || '')
                    setReasoningEffort('')
                  },
                }, ...groups.map(g => h('option', { key: g.id, value: g.id }, String(g.name || g.id))))),
              h('label', { className: 'atw-field' },
                h('span', null, '目标模型'),
                h('select', {
                  'aria-label': '目标模型',
                  value: activeModel?.id || '',
                  disabled: running || loadingCatalog || !models.length,
                  onChange: e => {
                    const nextModelId = e.target.value
                    setModel(nextModelId)
                    const picked = models.find(m => m.id === nextModelId)
                    setReasoningEffort(typeof picked?.defaultEffort === 'string' ? picked.defaultEffort : '')
                  },
                }, ...models.map(m => h('option', { key: m.id, value: m.id }, String(m.name || m.id))))),
              efforts.length ? h('label', { className: 'atw-field' },
                h('span', null, '推理强度（可选）'),
                h('select', {
                  'aria-label': '推理强度',
                  value: reasoningEffort,
                  disabled: running,
                  onChange: e => setReasoningEffort(e.target.value),
                }, h('option', { value: '' }, '默认'), ...efforts.map(e => h('option', { key: e.id, value: e.id }, e.name)))) : null),
            h('div', { className: 'atw-row', style: { marginTop: 10, justifyContent: 'space-between' } },
              h('div', { className: 'atw-row' },
                h('strong', null, `选择要切换模型的会话（已选 ${chosenTargets.length}/${allTargets.length}）`),
                h('select', {
                  'aria-label': '按工作区筛选会话',
                  value: filterWs,
                  disabled: running,
                  onChange: e => setFilterWs(e.target.value),
                }, h('option', { value: '' }, '全部工作区'), ...workspaces.map(w => h('option', { key: w.id, value: w.id }, w.title || w.id)))),
              h('div', { className: 'atw-row' },
                h('button', { type: 'button', disabled: running, onClick: selectAllVisible }, '全选当前'),
                h('button', { type: 'button', disabled: running, onClick: clearVisible }, '清空当前'))),
            !visibleTargets.length
              ? h('p', { className: 'atw-muted' }, '当前范围内没有已绑定角色会话；请先在工作区绑定项目指挥或角色会话。')
              : h('div', { className: 'atw-batch-model-list' },
                  ...visibleTargets.map(target => h('label', { key: target.key, className: 'atw-batch-model-row' },
                    h('input', {
                      type: 'checkbox',
                      checked: selectedKeys.has(target.key),
                      disabled: running,
                      onChange: () => toggleKey(target.key),
                    }),
                    h('strong', null, target.label),
                    h('span', { className: 'atw-id atw-muted' }, target.sessionId),
                    h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': target.modelState === 'ready' ? 'ready' : 'unknown' }, target.modelState === 'ready' ? '模型就绪' : target.modelState)))),
            h('label', { className: 'atw-row atw-toolbar-note', style: { marginTop: 10 } },
              h('input', { type: 'checkbox', checked: ack, disabled: running, onChange: e => setAck(e.target.checked) }),
              '我明确选择上述备用模型，并知悉宿主 selectModel 会更新对应会话（及全局默认）模型。'),
            h('div', { className: 'atw-row', style: { marginTop: 12 } },
              h('button', { type: 'submit', className: 'atw-primary', disabled: !canSubmit }, running ? `正在切换（${results.length}/${chosenTargets.length}）…` : `应用新模型（${chosenTargets.length} 个会话）`),
              h('button', { type: 'button', disabled: running, onClick: onClose }, '关闭')),
            results.length ? h('div', { className: 'atw-batch-model-results', role: 'status' },
              h('p', { style: { fontWeight: 600, margin: '8px 0 4px' } }, `执行结果：成功 ${succeededCount} / ${results.length}`),
              ...results.map(r => h('p', { key: r.key, className: r.ok ? 'atw-muted' : 'atw-error', style: { margin: '2px 0', fontSize: 12 } },
                `${r.ok ? '✓' : '✗'} ${r.label}：${r.message}`)),
              succeededCount > 0 && initialTarget?.resumeContext ? h('div', { className: 'atw-row', style: { marginTop: 8 } },
                h('button', {
                  type: 'button',
                  className: 'atw-primary',
                  onClick: () => { onClose?.(); onResumeAfterSwitch?.(initialTarget.resumeContext) },
                }, '立即拉起该任务续跑')) : null) : null))))
  }

  return { QuickActionCenter, BatchModelSwitchModal, extractRecoveryItems, buildResumeInstruction }
}
