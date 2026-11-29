// ── 批次看板（BT-P1-01 · AC-1/AC-2/AC-3）────────────────────────────────
// 数据只来自 batch-list / batch-board / batch-artifacts 三个只读动作：派发、
// 交付、审核、回报的结论都由服务端按权威来源汇总，界面不另算一套，只负责
// 引用账本任务号、打开产物与审核，并把当前焦点翻译成角色化下一步提示。
export function createBatchBoardPanel(React, {
  api,
  date,
  batchDraftState,
  batchDraftKey,
  batchDraftParse,
  batchDraftTemplate,
  nextBatchDraft,
  applyBatchDraftResult,
}) {
  const { createElement: h, useState, useEffect } = React
  const BATCH_DELIVERY_LABELS = { pending: '待提交', review_pending: '待审核', changes_requested: '要求修改', approved: '已通过' }
  const BATCH_DISPATCH_LABELS = { pending: '未下发', reserved: '已预留', dispatching: '下发中', dispatched: '已下发', accepted: '已接收', rejected: '被拒绝', failed: '失败', unknown: '结果未知', linked: '已关联' }
  const BATCH_REASON_LABELS = { NO_SUBMISSION: '未提交', REVIEW_PENDING: '等技术审核', CHANGES_REQUESTED: '已要求修改', REPORT_MISSING: '已通过 · 未回报' }
  const BATCH_ROLE_LABELS = { commander: '项目指挥', executor: '执行者', reviewer: '独立审核者' }
  const plainText = value => (typeof value === 'string' ? value : '')
  const newRequestId = () => `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

  return function BatchBoard({ workspaceId, active, projects = [], onOpenTask, onOpenProject, onViewArtifact }) {
    const [batches, setBatches] = useState(null)
    const [batchId, setBatchId] = useState('')
    const [board, setBoard] = useState(null)
    const [draft, setDraft] = useState(batchDraftState())
    const [artifacts, setArtifacts] = useState({})
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [loading, setLoading] = useState(false)
    const [reloadKey, setReloadKey] = useState(0)
    const button = (label, onClick, disabled = false, className = '', extra = {}) => h('button', { type: 'button', onClick, disabled, className, ...extra }, label)
    const empty = text => h('div', { className: 'atw-empty' }, text)

    const projectSummaries = (Array.isArray(projects) ? projects : []).map(proj => {
      const list = Array.isArray(proj?.tasks) ? proj.tasks : []
      const done = list.filter(t => t.status === 'done' || t.status === 'completed').length
      const inProgress = list.filter(t => t.status === 'in_progress').length
      const review = list.filter(t => t.status === 'review').length
      const blocked = list.filter(t => t.status === 'blocked').length
      const pending = list.filter(t => t.status === 'pending').length
      const unfinished = list.length - done
      const pct = list.length ? Math.round((done / list.length) * 100) : 0
      return { slug: proj.slug, goal: proj.goal || proj.title || proj.slug, total: list.length, done, inProgress, review, blocked, pending, unfinished, pct }
    }).filter(p => p.total > 0)
    const activeProjects = projectSummaries.filter(p => p.unfinished > 0)
      .sort((a, b) => (b.inProgress - a.inProgress) || (b.blocked - a.blocked) || (b.review - a.review) || (b.unfinished - a.unfinished))

    useEffect(() => {
      if (active === false || !workspaceId) return
      const controller = new AbortController()
      setLoading(true); setError('')
      api({ workspaceId, action: 'batch-list' }, controller.signal).then(result => {
        if (controller.signal.aborted) return
        const rows = Array.isArray(result.batches) ? result.batches : []
        // 进行中的批次优先排在前面，避免默认落到历史已关闭批次造成“误以为当前任务已完成”的错觉。
        const ordered = [...rows].sort((a, b) => Number(a?.state === 'closed') - Number(b?.state === 'closed'))
        setBatches(ordered)
        setBatchId(old => (ordered.some(row => row?.batchId === old) ? old : (ordered[0]?.batchId || '')))
      }).catch(failure => {
        if (controller.signal.aborted) return
        setBatches([]); setBatchId(''); setError(failure.message || String(failure))
      }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
      return () => controller.abort()
    }, [active, workspaceId, reloadKey])

    useEffect(() => {
      let text = ''
      try { text = globalThis.localStorage?.getItem(batchDraftKey(workspaceId, batchId)) || '' } catch { text = '' }
      setDraft(batchDraftState(text)); setArtifacts({}); setNotice('')
    }, [workspaceId, batchId])

    useEffect(() => {
      if (active === false || !workspaceId || !batchId) { setBoard(null); return }
      const controller = new AbortController()
      setLoading(true); setError('')
      api({ action: 'batch-board', batchId }, controller.signal).then(result => {
        if (!controller.signal.aborted) setBoard(result)
      }).catch(failure => {
        if (controller.signal.aborted) return
        setBoard(null); setError(failure.message || String(failure))
      }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
      return () => controller.abort()
    }, [active, workspaceId, batchId, reloadKey])

    const saveDraft = text => {
      try { globalThis.localStorage?.setItem(batchDraftKey(workspaceId, batchId), text) } catch { /* 本机存储不可用时草稿只留在当前视图 */ }
      setDraft(state => nextBatchDraft(state, text))
      setNotice('')
    }
    const fillTemplate = () => saveDraft(batchDraftTemplate(Array.isArray(board?.targets) ? board.targets : []))
    const parseDraft = () => {
      const known = Array.isArray(board?.targets) ? board.targets.map(row => row?.targetId).filter(Boolean) : null
      const result = batchDraftParse(draft.text, known)
      setDraft(state => applyBatchDraftResult(state, result))
      setNotice(result.ok ? `草稿解析通过：${result.blocks.length} 个目标分段，原文按输入保留。` : '')
    }
    const copy = async text => {
      try { await globalThis.navigator?.clipboard?.writeText(text); setNotice('已复制到剪贴板。') }
      catch { setNotice('复制失败：请手动选择文本。') }
    }
    const loadArtifacts = targetId => {
      if (artifacts[targetId]) { setArtifacts(old => ({ ...old, [targetId]: null })); return }
      api({ action: 'batch-artifacts', batchId, targetId })
        .then(result => setArtifacts(old => ({ ...old, [targetId]: result })))
        .catch(failure => setError(failure.message || String(failure)))
    }
    const selected = Array.isArray(batches) ? batches.find(row => row?.batchId === batchId) : null
    const rows = Array.isArray(board?.targets) ? board.targets : []
    // 产物索引只在展开时按需读取；每条提交都带清单、审核与回报，读原文走 artifact 动作。
    const renderArtifacts = targetId => {
      const detail = artifacts[targetId]
      if (!detail) return null
      const submissions = Array.isArray(detail.submissions) ? detail.submissions : []
      if (!submissions.length) return h('p', { className: 'atw-muted' }, '该目标还没有提交记录。')
      return h('div', { className: 'atw-banner' }, ...submissions.map(row => {
        const manifest = Array.isArray(row.manifest) ? row.manifest : []
        const reviews = Array.isArray(row.reviews) ? row.reviews : []
        const reports = Array.isArray(row.reports) ? row.reports : []
        return h('section', { key: row.submissionId, className: 'atw-section' },
          h('h3', null, `提交 #${row.seq ?? 1} · ${plainText(row.summary) || '摘要缺失'}`),
          h('p', { className: 'atw-muted' }, `时间：${date(row.createdAt)} · 主体：${row.principalKey || '未提供'}（${row.identitySource || '来源未知'}）· 清单哈希 ${String(row.manifestHash || '未提供').slice(0, 16)}`),
          h('p', { className: 'atw-muted' }, `冻结位置：${plainText(row.location) || '未提供'}`),
          manifest.length ? h('ul', null, ...manifest.map((entry, index) => h('li', { key: index }, `${plainText(entry?.path) || '未命名'}${entry?.bytes != null ? ` · ${entry.bytes} 字节` : ''}${entry?.sha256 ? ` · ${String(entry.sha256).slice(0, 12)}` : ''}`))) : h('p', { className: 'atw-muted' }, '清单为空'),
          reviews.length ? h('div', null, h('p', null, '审核记录'),
            ...reviews.map(item => h('p', { key: item.reviewId }, `${item.decision === 'approved' ? '通过' : '要求修改'} · ${item.principalKey || '未提供'} · 独立性 ${item.independenceVerified === true ? '已核验' : '未核验'} · ${date(item.createdAt)}`, h('br'), h('span', { className: 'atw-muted' }, plainText(item.feedback) || '无审核意见')))) : h('p', { className: 'atw-muted' }, '尚无审核记录'),
          reports.length ? h('div', null, h('p', null, '回报记录'),
            ...reports.map(item => h('div', { className: 'atw-row', key: item.reportId }, h('span', { className: 'atw-muted' }, `${item.reportPath} · 修订 ${item.reportRevision} · ${date(item.createdAt)}`), button('阅读回报', () => onViewArtifact(item.reportPath))))) : h('p', { className: 'atw-muted' }, '尚无回报记录'))
      }))
    }
    const renderStepper = target => {
      const delivery = target.delivery || {}
      const dispatched = Boolean(target.dispatch?.status && !['pending'].includes(target.dispatch.status))
      const accepted = Boolean(target.taskId || target.association)
      const submitted = Boolean(delivery.submission)
      const reviewed = delivery.review?.decision === 'approved'
      const reported = Boolean(delivery.report)
      const waived = Boolean(target.waiver)
      const closed = board?.state === 'closed'
      const steps = [
        { key: 'dispatch', label: '派发', state: dispatched ? 'done' : 'pending' },
        { key: 'accept', label: '接单', state: accepted ? 'done' : dispatched ? 'active' : 'pending' },
        { key: 'submit', label: '提交', state: submitted ? 'done' : accepted ? 'active' : 'pending' },
        { key: 'review', label: '审核', state: reviewed ? 'done' : delivery.review?.decision === 'changes_requested' ? 'warn' : submitted ? 'active' : 'pending' },
        { key: 'report', label: waived ? '豁免' : '回报', state: (reported || waived) ? 'done' : reviewed ? 'active' : 'pending' },
        { key: 'close', label: '关批', state: closed ? 'done' : (reported || waived) ? 'active' : 'pending' },
      ]
      return h('div', { className: 'atw-batch-stepper', 'aria-label': '目标执行进度' },
        ...steps.map(step => h('span', { key: step.key, className: 'atw-batch-step', 'data-state': step.state },
          h('i', { className: 'atw-batch-step-dot' }),
          step.label)))
    }
    const renderRow = target => {
      const delivery = target.delivery || {}
      const guide = target.guide || {}
      const review = delivery.review
      const basis = delivery.independenceBasis
      const detail = artifacts[target.targetId]
      const dispatchLabel = BATCH_DISPATCH_LABELS[target.dispatch?.status] || target.dispatch?.status || '未知'
      const deliveryLabel = BATCH_DELIVERY_LABELS[delivery.state] || delivery.state || '未知'
      const reasonLabel = target.unreportedReason ? ` · ${BATCH_REASON_LABELS[target.unreportedReason] || target.unreportedReason}` : ''
      const linkedSlug = target.association?.taskRef?.legacySlug || delivery.submission?.taskRef?.legacySlug || ''
      return h('article', { className: 'atw-member atw-batch-card', key: target.targetId },
        h('div', { className: 'atw-row' },
          h('strong', null, target.displayName || target.targetId),
          h('span', { className: 'atw-pill' }, target.targetId),
          linkedSlug ? h('span', { className: 'atw-mini-badge' }, `项目 ${linkedSlug}`) : null,
          target.taskId ? button(`账本任务 ${target.taskId}`, () => onOpenTask(target.taskId), false, 'atw-primary') : h('span', { className: 'atw-muted' }, '未接单')),
        renderStepper(target),
        h('p', { className: 'atw-muted' }, `派发：${dispatchLabel} · 交付：${deliveryLabel}${reasonLabel}`),
        target.commander ? null : h('p', { className: 'atw-muted' }, '项目指挥：未绑定（派发会被拒绝 ROLE_NOT_BOUND；先在目标工作区绑定项目指挥）'),
        delivery.submission ? h('p', { className: 'atw-muted' }, `提交 #${delivery.submission.seq ?? 1} · ${plainText(delivery.submission.summary) || '摘要缺失'} · 清单哈希 ${String(delivery.submission.manifestHash || '未提供').slice(0, 12)}`) : null,
        review ? h('div', null,
          h('p', null, `审核：${review.decision === 'approved' ? '通过' : '要求修改'} · 独立性：${basis?.verified ? '已核验' : '未核验'}（来源 ${basis?.identitySource || review.identitySource || '未提供'}）`),
          h('p', { className: 'atw-muted', style: { whiteSpace: 'pre-wrap' } }, plainText(review.feedback) || '无审核意见')) : null,
        delivery.staleReview ? h('p', { className: 'atw-muted' }, `旧版审核结论不再适用（${delivery.staleReview.decision === 'approved' ? '通过' : '要求修改'} · ${delivery.staleReview.submissionId}），需针对当前提交重新审核。`) : null,
        delivery.report ? h('div', { className: 'atw-row' }, h('span', { className: 'atw-muted' }, `回报：${delivery.report.reportPath} · 修订 ${delivery.report.reportRevision}`), button('阅读回报', () => onViewArtifact(delivery.report.reportPath))) : null,
        target.waiver ? h('div', { className: 'atw-banner' },
          h('p', null, `豁免 · ${target.waiver.scope === 'batch' ? '整批' : '单目标'} · 批准主体 ${plainText(target.waiver.subject) || '未提供'}`),
          h('p', { className: 'atw-muted' }, plainText(target.waiver.reason) || '无豁免理由'),
          target.waiver.pendingOperationId ? h('p', { className: 'atw-muted' }, `原查证事项保留：${target.waiver.pendingOperationId}（关批后仍可对账）`) : null) : null,
        h('div', { className: 'atw-banner' },
          h('div', { className: 'atw-row' }, h('strong', null, `下一步 · ${BATCH_ROLE_LABELS[guide.role] || guide.role || '待核实'}`), h('span', { className: 'atw-pill' }, guide.action || '只读')),
          h('p', { className: 'atw-muted' }, plainText(guide.title) || '暂无提示'),
          plainText(guide.nextStep) ? h('p', { className: 'atw-muted' }, guide.nextStep) : null,
          plainText(guide.template) ? h('details', null, h('summary', null, '角色化下正文（可直接编辑）'), h('pre', null, guide.template), button('复制这段正文', () => copy(guide.template))) : null),
        h('div', { className: 'atw-row' },
          button(detail ? '收起产物索引' : '产物与审核记录', () => loadArtifacts(target.targetId)),
          target.taskId ? button('打开任务详情', () => onOpenTask(target.taskId)) : null),
        detail ? renderArtifacts(target.targetId) : null)
    }
    const renderStats = () => h('section', { className: 'atw-stats', 'aria-label': '批次统计' },
      ...[
        ['批次', board.batchId],
        ['状态', board.state === 'closed' ? '已关闭' : '进行中'],
        ['修订号', board.revision],
        ['可见目标', `${board.visibleTargetCount ?? rows.length}/${board.totalTargetCount ?? rows.length}`],
        ['待决定', rows.filter(row => row.unreportedReason === 'REPORT_MISSING' || row.delivery?.state === 'changes_requested').length],
      ].map(([label, value]) => h('div', { className: 'atw-stat', key: label }, h('b', null, value ?? '未知'), h('span', null, label))))
    const renderSelector = () => {
      const options = []
      if (!Array.isArray(batches) || !batches.length) options.push(h('option', { key: 'empty', value: '' }, loading ? '正在读取批次…' : '没有可见批次'))
      for (const row of Array.isArray(batches) ? batches : []) {
        const state = row.state === 'closed' ? '已关闭' : '进行中'
        options.push(h('option', { key: row.batchId, value: row.batchId }, `${row.title || row.batchId} · ${state} · ${row.visibleTargetCount}/${row.targetCount} 目标`))
      }
      const select = h('select', { 'aria-label': '选择批次', value: batchId, disabled: loading || !options.length, onChange: event => setBatchId(event.target.value) }, ...options)
      return h('div', { className: 'atw-row' },
        h('label', { className: 'atw-field', style: { flex: 1, minWidth: 220 } }, h('span', null, '批次'), select),
        button(loading ? '读取中…' : '刷新', () => setReloadKey(key => key + 1), loading))
    }
    const renderDraft = () => {
      const blocks = Array.isArray(draft.blocks) ? draft.blocks : []
      const list = blocks.map(row => h('details', { key: row.targetId },
        h('summary', null, `${row.targetId} · ${row.text.split('\n').length} 行`),
        h('pre', null, row.text)))
      return h('section', { className: 'atw-section' },
        h('h3', null, '下发草稿（按「### 目标编号」分段）'),
        h('p', { className: 'atw-muted' }, '草稿按原格式保存：换行、缩进与行尾空格都不改写；解析失败时原文保留，只提示一次错误。草稿只存在本机，不会自动下发。'),
        h('textarea', { 'aria-label': '批次下发草稿', value: draft.text, rows: 10, style: { width: '100%', fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace' }, placeholder: '### 目标编号\n指令正文…', onChange: event => saveDraft(event.target.value) }),
        draft.error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, draft.error) : null,
        h('div', { className: 'atw-row' }, button('生成模板', fillTemplate), button('解析草稿', parseDraft), button('复制草稿', () => copy(draft.text))),
        blocks.length ? h('div', { className: 'atw-banner' }, h('p', null, `解析结果：${blocks.length} 个分段`), ...list) : null)
    }
    const closeReady = () => {
      if (!board || board.state === 'closed' || !rows.length) return false
      return rows.every(row => Boolean(row.delivery?.report) || Boolean(row.waiver))
    }
    const closeBatch = async () => {
      setError(''); setNotice('')
      const adopt = rows.map(row => row.delivery?.report
        ? { targetId: row.targetId, reportId: row.delivery.report.reportId }
        : { targetId: row.targetId, waived: true })
      try {
        const result = await api({
          action: 'batch-close', requestId: newRequestId(),
          batchId: board.batchId, expectedRevision: board.revision, adopt,
        })
        setNotice(`批次已关闭：${result?.closedAt || ''}`)
        setReloadKey(key => key + 1)
      } catch (failure) {
        setError(`关批失败：${failure.message || failure}`)
      }
    }
    const renderClose = () => {
      const decision = board?.closeDecision
      if (decision) {
        return h('section', { className: 'atw-section' },
          h('h3', null, '关批依据'),
          h('p', { className: 'atw-muted' }, `关闭时间 ${decision.closedAt || '未记录'} · 决定主体 ${plainText(decision.subject) || '未提供'} · 依据哈希 ${String(decision.basisHash || '').slice(0, 12)}`),
          ...(Array.isArray(decision.targets) ? decision.targets : []).map(row => h('p', { key: row.targetId, className: 'atw-muted' },
            row.kind === 'report'
              ? `${row.targetId}：采纳回报 ${row.reportPath}（修订 ${row.reportRevision}，独立性 ${row.independenceBasis?.identitySource || '未提供'}${row.independenceBasis?.verified ? '·已核验' : '·未核验'}）`
              : `${row.targetId}：豁免结项（${row.waiver?.reason || '无理由'}）未回报原因 ${BATCH_REASON_LABELS[row.unreportedReason] || row.unreportedReason || '—'}`)))
      }
      if (board?.state === 'closed') return h('p', { className: 'atw-muted' }, '批次已关闭：只允许对账、生成汇总与读取历史。')
      if (!closeReady()) return null
      return h('section', { className: 'atw-section' },
        h('h3', null, '关批'),
        h('p', { className: 'atw-muted' }, '每个目标都有已通过的回报或显式豁免，可以关批。关批会固定当前证据版本，之后只能对账与读取。'),
        h('div', { className: 'atw-row' }, button('关批并固定依据', closeBatch, false, 'atw-primary')))
    }
    const renderActiveProjects = () => {
      if (!activeProjects.length) return null
      const selectedClosed = board?.state === 'closed'
      return h('section', { className: 'atw-progress-panel', 'aria-label': '当前工作区进行中的任务分组' },
        h('div', { className: 'atw-progress-head' },
          h('h2', null, `本工作区进行中的任务分组（${activeProjects.length}）`),
          h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, '实时账本'),
          h('span', { className: 'atw-muted', style: { fontSize: 12 } }, '直接派发到项目指挥的任务记录在任务分组账本中，不自动创建正式批次')),
        selectedClosed ? h('div', { role: 'status', className: 'atw-banner atw-warning', style: { margin: 0 } },
          `注意：下方选中的批次「${selected?.title || board.batchId}」属于已关闭的历史批次；本工作区仍有 ${activeProjects.length} 个未完成的任务分组正在推进，切勿将其误判为已完成。`) : null,
        h('div', { className: 'atw-progress-rows' },
          ...activeProjects.map(proj => h('div', { key: proj.slug, className: 'atw-progress-row' },
            h('span', { className: `atw-cb ${proj.blocked ? 'err' : proj.inProgress ? 'ok' : 'info'}` }, `${proj.done}/${proj.total} (${proj.pct}%)`),
            h('span', { className: 'atw-progress-row-title', title: `${proj.slug} · ${proj.goal}` }, `${proj.slug} · ${proj.goal}`),
            h('span', { className: 'atw-progress-row-who' }, [
              proj.inProgress ? `进行中 ${proj.inProgress}` : null,
              proj.review ? `待审核 ${proj.review}` : null,
              proj.blocked ? `阻塞 ${proj.blocked}` : null,
              proj.pending ? `待开始 ${proj.pending}` : null,
            ].filter(Boolean).join(' · ')),
            h('div', { className: 'atw-progress-track', role: 'progressbar', 'aria-valuenow': proj.pct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
              h('div', { className: 'atw-progress-fill', style: { width: `${proj.pct}%` } })),
            onOpenProject ? button('查看任务', () => onOpenProject(proj.slug), false, 'atw-link') : null))))
    }
    const renderBody = () => {
      if (!Array.isArray(batches)) return empty('正在读取批次目录…')
      if (!batches.length) return empty(error ? '批次目录不可读取，请重试。' : '当前身份下没有可见批次；批次的创建与派发仍在指挥台完成。')
      if (!board) return empty(error ? '批次看板不可读取。' : '正在读取批次看板…')
      const grid = rows.length ? h('div', { className: 'atw-grid' }, ...rows.map(renderRow)) : empty('该批次没有你可见的目标。')
      return h(React.Fragment, null, renderStats(), renderClose(), grid, renderDraft())
    }
    return h(React.Fragment, null,
      h('p', { className: 'atw-muted atw-toolbar-note' }, '批次看板只读：派发、交付、审核与回报按账本汇总，界面不另算状态，也不代替你下发指令。范围：' + (board?.scope || selected?.scope || '按当前身份裁剪')),
      renderActiveProjects(),
      renderSelector(),
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error) : null,
      notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null,
      renderBody())
  }
}
