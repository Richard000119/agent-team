window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{
/* Dependency-free desktop workbench client. React is supplied by the host. */
const API = '/api/agent-team'
const STATES = [
  ['pending', '待分派'], ['in_progress', '执行中'], ['blocked', '阻塞'],
  ['review', '待审核'], ['completed', '已完成'], ['cancelled', '已取消'],
]
const EMPTY_LIST = Object.freeze({ byId: {} })
const PREFERENCE_KEY = 'dsh-agent-team.manager.v1'
const preference = () => { try { return JSON.parse(globalThis.localStorage?.getItem(PREFERENCE_KEY) || '{}') || {} } catch { return {} } }
const remember = (mode, workspaceId) => { try { globalThis.localStorage?.setItem(PREFERENCE_KEY, JSON.stringify({ mode, workspaceId })) } catch { /* storage may be unavailable */ } }
const KINDS = [['decision', '待决策'], ['review', '待验收'], ['blocked', '阻塞'], ['data', '数据异常']]
const openAttention = item => item && (!item.status || item.status === 'open')
const attentionKey = item => JSON.stringify([item.workspaceId, item.source, item.id])
function overviewAttention(data) {
  const rows = new Map()
  for (const project of array(data?.projects)) for (const item of array(project.attention)) {
    const row = { ...item, workspaceId: item.workspaceId || project.id }
    if (openAttention(row)) rows.set(attentionKey(row), row)
  }
  for (const item of array(data?.attention)) if (openAttention(item)) rows.set(attentionKey(item), item)
  return [...rows.values()]
}
const asText = value => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value, null, 2)
const array = value => Array.isArray(value) ? value : []
const normalizePath = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
const timeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } }
const requestId = () => globalThis.crypto?.randomUUID?.() || `atw-${Date.now()}-${Math.random().toString(36).slice(2)}`
const date = value => { if (!value) return '暂无时间'; const d = new Date(value); return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString() }
const activityLabel = value => ({ running: '运行中', idle: '空闲', inactive: '非运行（不代表完成）', unknown: '状态未知' }[value] || '状态未知')
async function api(body, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  const timer = setTimeout(abort, 30000)
  try {
    const response = await fetch(API, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: controller.signal })
    let data
    try { data = await response.json() } catch { throw new Error(`服务未返回 JSON（HTTP ${response.status}）`) }
    if (!response.ok || data?.ok === false) throw new Error(asText(data?.error || data?.message || `HTTP ${response.status}`))
    return data
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
const MANAGER_CSS = `
.atw .atw-manager-badges{display:flex;gap:4px;flex-wrap:wrap;min-width:150px}.atw .atw-mini-badge{font-size:11px;padding:2px 5px;border-radius:4px;background:var(--atw-bg);border:1px solid var(--atw-line);white-space:nowrap}.atw .atw-manager{width:100%;max-width:none;margin:0;padding:0;display:flex;flex:1;min-width:0;min-height:0;height:100%;overflow:hidden}.atw .atw-manager-nav{width:195px;flex:0 0 195px;padding:18px 12px;background:var(--atw-card);border-right:1px solid var(--atw-line);display:flex;flex-direction:column;gap:5px}.atw .atw-manager-nav-title{padding:2px 9px 14px}.atw .atw-manager-nav button{width:100%;text-align:left;background:transparent;border-color:transparent}.atw .atw-manager-nav button[aria-current=page],.atw .atw-manager-mobile-nav button[aria-current=page]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));color:var(--atw-accent);font-weight:650}.atw .atw-manager-nav-foot{margin-top:auto;padding:12px 8px 0;border-top:1px solid var(--atw-line);overflow-wrap:anywhere}.atw .atw-manager-content{flex:1;min-width:0;padding:22px;overflow:auto}.atw .atw-manager-top{display:flex;align-items:center;gap:12px;margin-bottom:16px;flex-wrap:wrap}.atw .atw-manager-top h2{font-size:20px}.atw .atw-manager-top p{margin-top:3px}.atw .atw-manager .atw-stats{grid-template-columns:repeat(4,minmax(0,1fr));margin:0 0 16px}.atw .atw-manager .atw-stat{border-radius:6px;padding:11px 14px}.atw .atw-manager .atw-stat b{font-size:23px}.atw .atw-manager-grid{display:grid;grid-template-columns:minmax(0,2fr) minmax(220px,1fr);gap:14px;margin-bottom:18px}.atw .atw-manager-pane{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:6px;padding:14px;min-width:0}.atw .atw-manager-pane>h3{margin-bottom:10px}.atw .atw-priority{display:grid;grid-template-columns:minmax(0,1fr) auto;gap:6px 12px;padding:10px 0;border-top:1px solid var(--atw-line)}.atw .atw-priority:first-of-type{border-top:0}.atw .atw-priority p{grid-column:1/-1}.atw .atw-manager-counts{display:grid;grid-template-columns:1fr 1fr;gap:8px}.atw .atw-manager-count{padding:9px;border:1px solid var(--atw-line);border-radius:5px}.atw .atw-manager-count b{display:block;font-size:19px}.atw .atw-manager-tools{display:flex;gap:8px;align-items:center;flex-wrap:wrap;margin:10px 0}.atw .atw-manager-tools input{flex:1;min-width:170px}.atw .atw-table-wrap{overflow:auto;border:1px solid var(--atw-line);border-radius:6px;background:var(--atw-card)}.atw .atw-table{width:100%;border-collapse:collapse;text-align:left}.atw .atw-table th,.atw .atw-table td{padding:9px 10px;border-bottom:1px solid var(--atw-line);vertical-align:top}.atw .atw-table th{font-size:11px;color:var(--atw-muted);font-weight:600;white-space:nowrap}.atw .atw-table tr:last-child td{border-bottom:0}.atw .atw-link{border:0!important;padding:0!important;background:transparent!important;color:var(--atw-accent)!important;text-align:left;max-width:240px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.atw .atw-clip{display:block;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}.atw .atw-decision-layout{display:grid;grid-template-columns:minmax(230px,.9fr) minmax(0,1.5fr);border:1px solid var(--atw-line);background:var(--atw-card);border-radius:6px;min-height:330px}.atw .atw-decision-list{border-right:1px solid var(--atw-line);overflow:auto;max-height:65vh}.atw .atw-decision-row{display:block;width:100%;text-align:left;border:0;border-bottom:1px solid var(--atw-line);border-radius:0;background:transparent;padding:12px}.atw .atw-decision-row[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}.atw .atw-decision-detail{padding:18px;min-width:0}.atw .atw-decision-detail pre{white-space:pre-wrap;overflow-wrap:anywhere;margin:10px 0}.atw .atw-decision-detail form{margin-top:14px}.atw .atw-manager-mobile-nav{display:none}.atw .atw-session-row{padding:12px 0;border-top:1px solid var(--atw-line)}.atw .atw-session-row:first-child{border-top:0}.atw .atw-manager .atw-tabs{overflow:auto}.atw .atw-manager .atw-tab{white-space:nowrap}
@container (max-width:850px){.atw .atw-manager-nav{width:160px;flex-basis:160px}.atw .atw-manager-content{padding:15px}.atw .atw-manager-grid{grid-template-columns:1fr}}
@container (max-width:650px){.atw .atw-manager{display:block;overflow:auto}.atw .atw-manager-nav{display:none}.atw .atw-manager-mobile-nav{display:flex;gap:4px;overflow:auto;padding:7px;border-bottom:1px solid var(--atw-line);background:var(--atw-card)}.atw .atw-manager-mobile-nav button{white-space:nowrap}.atw .atw-decision-layout{grid-template-columns:1fr}.atw .atw-decision-list{max-height:220px;border-right:0;border-bottom:1px solid var(--atw-line)}.atw .atw-manager .atw-stats{grid-template-columns:repeat(2,minmax(0,1fr))}.atw .atw-manager-content{padding:12px}}
`
const CSS = `
.atw{--atw-text:var(--dsw-alias-label-primary,#172c3b);--atw-muted:var(--dsw-alias-label-secondary,#647681);--atw-bg:var(--dsw-alias-bg-base,#f3f6f8);--atw-card:var(--dsw-alias-bg-layer-1,#fff);--atw-line:var(--dsw-alias-border-l2,#dce5ea);--atw-accent:var(--dsw-alias-state-business-primary,#087f8c);display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;height:100%;width:100%;overflow:hidden;color:var(--atw-text);background:var(--atw-bg);font:13px/1.55 var(--dsw-font-family,system-ui,sans-serif);isolation:isolate;position:relative;container-type:inline-size}
.atw *{box-sizing:border-box}.atw h1,.atw h2,.atw h3,.atw p{margin:0}.atw h1{font-size:19px;letter-spacing:-.4px}.atw h2{font-size:16px}.atw h3{font-size:14px}.atw button,.atw input,.atw textarea,.atw select{font:inherit;color:inherit}.atw button{cursor:pointer}.atw button:disabled{opacity:.48;cursor:not-allowed}.atw button,.atw input,.atw textarea,.atw select{border:1px solid var(--atw-line);border-radius:7px;background:var(--atw-card);padding:7px 10px}.atw textarea{resize:vertical;min-height:95px;width:100%}.atw input,.atw select{min-width:0;max-width:100%}.atw :is(button,input,textarea,select):focus-visible{outline:2px solid var(--atw-accent);outline-offset:2px}.atw button:hover:not(:disabled){border-color:var(--atw-accent)}.atw .atw-primary{background:var(--atw-accent);color:var(--dsw-alias-label-primary-foreground,#fff);border-color:transparent}.atw .atw-danger{color:var(--dsw-alias-state-error-primary,#c34141)}
.atw .atw-header{padding:16px 22px;border-bottom:1px solid var(--atw-line);display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--atw-card)}.atw .atw-brand{display:flex;align-items:center;gap:10px}.atw .atw-mark{background:linear-gradient(135deg,#0d918b,#397bba);color:white;border-radius:10px;padding:7px 10px;font-weight:800}.atw .atw-muted{color:var(--atw-muted);font-size:12px}.atw .atw-spacer{flex:1}.atw .atw-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw .atw-body{display:flex;flex:1;min-height:0;overflow:hidden}.atw .atw-sidebar{width:220px;flex-shrink:0;border-right:1px solid var(--atw-line);padding:18px 12px;overflow:auto;background:var(--atw-card)}.atw .atw-sidebar-head{padding:0 8px 14px;display:flex;justify-content:space-between;align-items:center}.atw .atw-project{width:100%;text-align:left;margin-bottom:7px;padding:11px;border-color:transparent;display:block;overflow-wrap:anywhere}.atw .atw-project[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));border-color:color-mix(in srgb,var(--atw-accent) 30%,var(--atw-line))}.atw .atw-project strong{display:block;margin-bottom:3px}.atw .atw-main{padding:22px;flex:1;min-width:0;overflow:auto}.atw .atw-title{display:flex;align-items:flex-start;gap:12px;margin-bottom:18px}.atw .atw-title p{margin-top:5px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:100px;overflow:auto}.atw .atw-stats{display:grid;grid-template-columns:repeat(5,minmax(90px,1fr));gap:10px;margin-bottom:20px}.atw .atw-stat{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:10px;padding:13px 16px}.atw .atw-stat b{font-size:25px;display:block;font-variant-numeric:tabular-nums}.atw .atw-stat span{font-size:12px;color:var(--atw-muted)}.atw .atw-tabs{display:flex;gap:6px;border-bottom:1px solid var(--atw-line);margin-bottom:16px;padding-bottom:8px}.atw .atw-tab{border-color:transparent;background:transparent;padding:7px 15px}.atw .atw-tab[aria-selected=true]{color:var(--atw-accent);font-weight:700;background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}.atw .atw-filters{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:15px}.atw .atw-filters input{flex:1;min-width:150px}.atw .atw-board{display:grid;grid-template-columns:repeat(6,minmax(185px,1fr));gap:12px;overflow-x:auto;padding-bottom:16px;min-height:320px}.atw .atw-column{background:color-mix(in srgb,var(--atw-line) 23%,var(--atw-bg));border-radius:10px;padding:10px;min-width:0}.atw .atw-column-title{display:flex;gap:7px;align-items:center;padding:1px 2px 12px;font-weight:650}.atw .atw-dot{height:7px;width:7px;border-radius:50%;background:var(--atw-muted);display:inline-block;flex-shrink:0}.atw .atw-dot.in_progress,.atw .atw-dot.running{background:#2496ca}.atw .atw-dot.blocked{background:#dc7950}.atw .atw-dot.completed{background:#14a184}.atw .atw-dot.review{background:#8b79c3}.atw .atw-card{display:block;text-align:left;width:100%;padding:13px;margin-bottom:10px;border-radius:9px;box-shadow:0 2px 3px #00000004;overflow-wrap:anywhere}.atw .atw-card h3{margin:5px 0 10px;font-weight:600}.atw .atw-pill{display:inline-block;padding:2px 7px;border-radius:5px;font-size:11px;background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card));color:var(--atw-accent)}.atw .atw-empty{padding:32px 15px;text-align:center;color:var(--atw-muted);border:1px dashed var(--atw-line);border-radius:10px}.atw .atw-banner{padding:10px 15px;border:1px solid var(--atw-line);border-radius:8px;margin-bottom:14px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--atw-card)}.atw .atw-error{border-color:#c57865;color:var(--dsw-alias-state-error-primary,#b84b38)}.atw .atw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}.atw .atw-member{border:1px solid var(--atw-line);background:var(--atw-card);border-radius:10px;padding:16px;min-width:0}.atw .atw-member p{margin:9px 0}.atw .atw-member pre{max-height:130px}.atw .atw-id{font-family:ui-monospace,monospace;font-size:11px;overflow-wrap:anywhere}.atw pre{font:12px/1.7 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;overflow:auto}.atw .atw-events{display:flex;flex-direction:column;gap:9px}.atw .atw-event{border-left:3px solid var(--atw-accent);background:var(--atw-card);border-radius:0 7px 7px 0;padding:12px 15px}.atw .atw-event summary{cursor:pointer}.atw .atw-overlay{position:absolute;inset:0;background:#0005;z-index:20;display:flex;justify-content:flex-end}.atw .atw-drawer{height:100%;width:min(560px,100%);background:var(--atw-card);border-left:1px solid var(--atw-line);box-shadow:-8px 0 40px #0002;display:flex;flex-direction:column}.atw .atw-drawer-head{display:flex;align-items:center;justify-content:space-between;padding:17px 20px;border-bottom:1px solid var(--atw-line)}.atw .atw-drawer-body{padding:20px;overflow:auto;flex:1;min-height:0}.atw .atw-field{display:flex;flex-direction:column;gap:6px;margin-bottom:15px}.atw .atw-field span{font-weight:600;font-size:12px}.atw .atw-section{margin-bottom:21px}.atw .atw-section h3{margin-bottom:7px;color:var(--atw-muted);font-size:12px}.atw .atw-section p{white-space:pre-wrap;overflow-wrap:anywhere}.atw .atw-conversation{height:480px;min-height:250px;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--atw-line);border-radius:10px;margin-top:16px}.atw .atw-toolbar-note{margin:9px 0 16px}.atw .atw-loading{padding:6px;color:var(--atw-muted)}
.atw .atw-manager{width:100%;max-width:1300px;margin-inline:auto}.atw .atw-manager-section{margin-bottom:22px}.atw .atw-manager-section>h2{margin-bottom:9px}.atw .atw-attention-group{margin-top:12px}.atw .atw-attention-item{margin-top:7px;overflow-wrap:anywhere}.atw .atw-attention-item summary,.atw .atw-create summary{cursor:pointer}.atw .atw-attention-item pre{margin-block:10px}.atw .atw-manager .atw-create{margin-block:10px 16px}.atw .atw-manager .atw-create form{max-width:640px;margin-top:10px}.atw .atw-manager .atw-manager-project{margin:0;border-color:var(--atw-line)}.atw .atw-manager-project .atw-preview{white-space:pre-line;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin-top:7px}.atw .atw-mode[aria-pressed=true]{border-color:var(--atw-accent);color:var(--atw-accent)}
@container (max-width:850px){.atw .atw-sidebar{width:165px}.atw .atw-main{padding:15px}.atw .atw-stats{grid-template-columns:repeat(3,1fr)}.atw .atw-header{padding:12px}.atw .atw-brand .atw-muted{display:none}}
@container (max-width:550px){.atw .atw-body{flex-direction:column}.atw .atw-sidebar{width:100%;max-height:160px;border-right:0;border-bottom:1px solid var(--atw-line);padding:8px;display:flex;gap:6px;overflow:auto;flex-shrink:0}.atw .atw-sidebar-head{min-width:95px;padding:0}.atw .atw-project{min-width:140px;width:140px;margin:0}.atw .atw-stats{grid-template-columns:repeat(2,1fr)}.atw .atw-title{flex-wrap:wrap}}
`

function buildClient(React) {
  const h = React.createElement
  const { useState, useEffect, useRef, useCallback } = React
  function useStore(store) {
    const [snapshot, setSnapshot] = useState(() => store?.getSnapshot?.() || EMPTY_LIST)
    useEffect(() => {
      const update = () => setSnapshot(store?.getSnapshot?.() || EMPTY_LIST)
      update()
      return store?.subscribe?.(update)
    }, [store])
    return snapshot
  }
  function HealthDimensions({ project }) {
    const dimensions = array(project.health?.dimensions || project.health)
    return h('details', null, h('summary', null, `健康维度 · ${dimensions.length || '未知'}${project.error ? ' · 数据已过期' : ''}`),
      ...dimensions.map((dimension, index) => h('div', { key: dimension.key || index, className: 'atw-session-row' }, h('strong', null, `${dimension.label || dimension.key || '维度'} · ${{ attention: '需关注', observed: '已观察', unknown: '未知' }[dimension.status] || '未知'}`), h('p', null, asText(dimension.reason) || '未提供判断依据'), h('p', { className: 'atw-muted' }, `来源：${asText(dimension.source) || '未知'}`))),
      !dimensions.length ? h('p', { className: 'atw-muted' }, '服务尚未提供健康维度，不计算健康分数。') : null)
  }
  function ExecutionDetail({ row, onClose, onProject }) {
    if (!row) return null
    const execution = row.execution || {}, tool = execution.latestTool
    const phase = { tool_calling: '调用工具', working: '执行中', idle: '空闲', unknown: '未知' }[execution.phase] || '未知'
    return h('section', { className: 'atw-manager-pane', 'aria-label': '执行详情', style: { marginBottom: 16 } },
      h('div', { className: 'atw-row' }, h('h3', { className: 'atw-spacer' }, `执行详情 · ${row.title || row.id}`), h('button', { type: 'button', onClick: onClose }, '关闭详情')),
      h('p', { className: 'atw-id' }, `会话：${row.id} · 父会话：${row.parentId || '未知 / 未提供'}`),
      row.stale ? h('p', { role: 'status', className: 'atw-danger' }, '此项目数据已过期。') : null,
      h('p', null, `执行阶段：${phase} · 来源：${asText(execution.source) || '未知'}`),
      h('p', null, `轮次开始：${execution.turnStartedAt ? date(execution.turnStartedAt) : '未知'}`),
      h('p', null, `当前任务：${asText(execution.task) || '未知（无任务关联）'} · Run：${asText(execution.runId) || '未知（无 Run 关联）'}`),
      h('h3', null, '最近工具'), tool ? h('pre', null, asText({ name: tool.name, id: tool.id, time: tool.time, ...(tool.error != null ? { error: tool.error } : {}) })) : h('p', { className: 'atw-muted' }, '未提供最近工具调用。'),
      ...array(execution.limitations).map((text, index) => h('p', { className: 'atw-muted', key: index }, asText(text))),
      h('h3', null, '最近事件（最多 12 条）'), h('p', { className: 'atw-muted' }, `会话来源：${row.origin || '未知'} · 事件来源以服务字段为准；未提供 token、Git 或测试数据。`),
      ...array(row.recent).slice(-12).map((event, index) => h('article', { className: 'atw-session-row', key: index }, h('p', null, `${event.type || '事件'} · ${date(event.time)} · 来源：${asText(event.source) || asText(execution.source) || '未知'}`), h('pre', null, asText(event.text ?? event)))),
      !array(row.recent).length ? h('p', { className: 'atw-muted' }, '暂无可用的最近事件。') : null,
      onProject ? h('button', { type: 'button', onClick: () => onProject(row.workspaceId, { sessionId: row.id }) }, '进入项目观察') : null)
  }
  function Manager({ active, enabled, writable, mismatch, workspaces, onProject, catalogError, retryCatalog, capabilities }) {
    const [data, setData] = useState(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [auto, setAuto] = useState(true)
    const [filter, setFilter] = useState('all')
    const [managerPage, setManagerPage] = useState('overview')
    const [managerSearch, setManagerSearch] = useState('')
    const [decisionKind, setDecisionKind] = useState('decision')
    const [selectedKey, setSelectedKey] = useState('')
    const [responses, setResponses] = useState({})
    const [managementForms, setManagementForms] = useState({})
    const [executionSelection, setExecutionSelection] = useState(null)
    const dispatchFlight = useRef(false)
    const managementRequests = useRef(new Map())
    const [form, setForm] = useState({ workspaceId: '', kind: 'decision', title: '', detail: '' })
    const [mutationError, setMutationError] = useState('')
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState('')
    const flight = useRef(null)
    const mutation = useRef(false)
    const alive = useRef(true)
    const state = useRef({ active, enabled })
    state.current = { active, enabled }
    useEffect(() => { alive.current = true; return () => { alive.current = false; flight.current?.abort() } }, [])
    const refresh = useCallback(async () => {
      if (!state.current.active || !state.current.enabled || globalThis.document?.hidden || flight.current) return
      const controller = new AbortController()
      flight.current = controller; setLoading(true)
      try {
        const next = await api({ action: 'overview' }, controller.signal)
        if (alive.current && !controller.signal.aborted) {
          setData(old => ({ ...next, projects: array(next.projects).map(project => {
            const previous = array(old?.projects).find(row => row.id === project.id)
            return project.error && previous ? { ...project, summary: previous.summary, sessions: previous.sessions, lastText: previous.lastText, lastEventTime: previous.lastEventTime, staleAt: previous.staleAt || old.observedAt } : project
          }) }))
          setError('')
        }
      } catch (err) { if (alive.current && !controller.signal.aborted) setError(err.message || String(err)) }
      finally {
        if (flight.current === controller) {
          flight.current = null
          if (alive.current) setLoading(false)
        }
      }
    }, [])
    useEffect(() => {
      if (!active || !enabled) return
      const visibility = () => { if (globalThis.document?.hidden) { flight.current?.abort(); flight.current = null; setLoading(false) } else refresh() }
      globalThis.document?.addEventListener?.('visibilitychange', visibility)
      if (!globalThis.document?.hidden) refresh()
      return () => {
        globalThis.document?.removeEventListener?.('visibilitychange', visibility)
        flight.current?.abort()
        flight.current = null
        setLoading(false)
      }
    }, [active, enabled, refresh])
    useEffect(() => {
      if (!active || !enabled || !auto) return
      const timer = setInterval(refresh, 5000)
      return () => clearInterval(timer)
    }, [active, enabled, auto, refresh])
    async function submit(body, success) {
      if (mutation.current || !writable) return
      mutation.current = true; setBusy(true); setMutationError(''); setNotice('')
      try {
        const result = await api({ action: 'attention', ...body })
        if (!alive.current) return
        // A pending poll may predate the mutation. Do not let it restore resolved items.
        flight.current?.abort(); flight.current = null
        success(result)
        setNotice(body.operation === 'create' ? '事项已正式提交。' : '回复已保存，事项已解决。保存决定不会自动向 Agent 发送指令。')
        refresh()
      } catch (err) { if (alive.current) setMutationError(err.message || String(err)) }
      finally { mutation.current = false; if (alive.current) setBusy(false) }
    }
    const attention = overviewAttention(data)
    const formal = attention.filter(item => item.kind !== 'suggestion')
    const workspaceCounts = new Map()
    for (const item of formal) workspaceCounts.set(item.workspaceId, (workspaceCounts.get(item.workspaceId) || 0) + 1)
    const count = id => workspaceCounts.get(id) || 0
    const running = project => project.error ? 0 : project.summary?.running || 0
    const projects = array(data?.projects).slice().sort((a, b) => count(b.id) - count(a.id) || running(b) - running(a) || String(a.title || a.id).localeCompare(String(b.title || b.id)))
    const options = workspaces.length ? workspaces : projects
    const title = id => id ? options.find(item => item.id === id)?.title || projects.find(item => item.id === id)?.title || id : '全局管理数据'
    const resolved = array(data?.resolved)
    const canEnter = id => options.some(item => item.id === id) || projects.some(item => item.id === id)
    const pageRows = decisionKind === 'suggestion' ? attention.filter(item => item.kind === 'suggestion') : formal.filter(item => item.kind === decisionKind)
    const currentItem = pageRows.find(item => attentionKey(item) === selectedKey) || pageRows[0]
    const sessionsKnown = project => Array.isArray(project.sessions)
    const sessionRows = projects.flatMap(project => array(project?.sessions).map(session => ({ ...session, stale: !!project.error, workspaceId: project.id, projectTitle: project.title || project.id })))
    const summary = data?.summary || {}
    const projectRunning = project => project.error || project.summary?.running == null ? null : Number(project.summary.running)
    const health = { attention: projects.filter(project => count(project.id) > 0).length, running: projects.filter(project => projectRunning(project) > 0).length, quiet: projects.filter(project => projectRunning(project) === 0).length, unavailable: projects.filter(project => projectRunning(project) == null).length }
    const filteredProjects = projects.filter(project => `${project.title || ''} ${project.path || ''} ${project.id}`.toLowerCase().includes(managerSearch.toLowerCase()) && (filter === 'all' || filter === 'attention' && count(project.id) > 0 || filter === 'running' && projectRunning(project) > 0))
    const openProject = id => onProject(id)
    const pageTitle = { overview: '管理总览', decisions: '决策中心', portfolio: '项目组合', execution: '执行观察', records: '处理记录' }
    const priorityRank = item => /^P[0-3]$/.test(item.priority) ? Number(item.priority.slice(1)) : 4
    const topAttention = attention.slice().sort((a, b) => priorityRank(a) - priorityRank(b) || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || ''))).slice(0, 5)
    const priorityBadge = item => h('span', { className: 'atw-mini-badge', style: { fontWeight: 700, color: ['P0', 'P1'].includes(item.priority) ? 'var(--dsw-alias-state-error-primary,#c34141)' : undefined } }, /^P[0-3]$/.test(item.priority) ? item.priority : '优先级未知')
    const commands = array(data?.commands)
    function commandRecord(command) {
      return h('article', { key: command.id, className: 'atw-member atw-attention-item' },
        h('h3', null, `Command · ${{ 'provide-context': '提供上下文', 'request-rework': '要求返工' }[command.action] || command.action || '管理动作'}`),
        h('p', { className: 'atw-muted' }, `${title(command.workspaceId)} · ${date(command.createdAt)} · ${command.id || '未知 ID'}`),
        h('p', null, `Decision：${command.decisionId || '未知'} · Command：${{ submitted: '已提交', accepted: '已接收（不代表完成）', failed: '投递失败', unknown: '结果未知' }[command.status] || '结果未知'}`),
        h('pre', null, asText(command.target)), h('p', { style: { whiteSpace: 'pre-wrap' } }, command.text || ''),
        command.receipt ? h('details', null, h('summary', null, '接收回执'), h('pre', null, asText(command.receipt))) : null,
        command.error ? h('p', { className: 'atw-danger' }, asText(command.error)) : null,
        h('p', null, `Outcome：未核实 · ${command.outcome?.note || '尚无执行结果证据，接收回执不代表执行完成。'}`))
    }
    function managementForm(item) {
      const key = attentionKey(item), project = projects.find(row => row.id === item.workspaceId)
      if (item.source !== 'explicit' || !(project?.tracker || workspaces.find(row => row.id === item.workspaceId)?.tracker) || !capabilities?.includes('management-actions')) return null
      const draft = managementForms[key] || { managementAction: 'provide-context', rootSessionId: '', parentSessionId: '', childSessionId: '', text: '', confirmed: false }
      const pending = managementRequests.current.get(key)
      const update = patch => setManagementForms(old => ({ ...old, [key]: { ...draft, ...patch, confirmed: false } }))
      const locked = busy || !!pending
      return h('details', { style: { marginTop: 16 } }, h('summary', null, '执行管理动作'),
        h('p', { className: 'atw-muted' }, '只向指定的 tracker 下可继续执行的真实成员发送；目标关系与权限由后端最终校验。发送不会改变 Decision 状态，也不代表任务完成。'),
        h('form', { onSubmit: async event => {
          event.preventDefault()
          if (dispatchFlight.current || busy) return
          if (!draft.confirmed || !draft.text.trim() || !draft.rootSessionId.trim() || !draft.parentSessionId.trim() || !draft.childSessionId.trim()) { setMutationError('请填写真实 root / parent / child ID、动作说明，并确认。'); return }
          const body = pending || { action: 'management-dispatch', workspaceId: item.workspaceId, decisionId: item.id, managementAction: draft.managementAction, rootSessionId: draft.rootSessionId.trim(), parentSessionId: draft.parentSessionId.trim(), childSessionId: draft.childSessionId.trim(), text: draft.text.trim(), requestId: requestId(), confirmed: true }
          managementRequests.current.set(key, body)
          dispatchFlight.current = true; setBusy(true); setMutationError(''); setNotice('')
          try {
            const result = await api(body)
            if (!alive.current) return
            const command = result.command
            if (command) setData(old => ({ ...(old || {}), commands: [command, ...array(old?.commands).filter(row => row.id !== command.id)] }))
            if (command && ['accepted', 'failed'].includes(command.status)) {
              managementRequests.current.delete(key)
              if (command.status === 'accepted') setManagementForms(old => ({ ...old, [key]: { ...draft, text: '', confirmed: false } }))
              else setManagementForms(old => ({ ...old, [key]: { ...draft, confirmed: false } }))
            }
            setNotice(command?.status === 'accepted' ? '管理命令已接收；执行结果尚未核实，事项状态未改变。' : command?.status === 'failed' ? '管理命令投递失败，输入已保留。' : '管理命令结果尚未明确，保留同一请求标识供重试。')
            flight.current?.abort(); flight.current = null; refresh()
          } catch (err) { if (alive.current) setMutationError(`${err.message || err}。请求结果未明确，输入和 requestId 已保留；重试将使用同一请求。`) }
          finally { dispatchFlight.current = false; if (alive.current) setBusy(false) }
        } },
          h('label', { className: 'atw-field' }, h('span', null, '动作类型'), h('select', { value: draft.managementAction, disabled: locked, onChange: e => update({ managementAction: e.target.value }) }, h('option', { value: 'provide-context' }, '提供上下文'), h('option', { value: 'request-rework' }, '要求返工'))),
          h('label', { className: 'atw-field' }, h('span', null, '从当前项目会话辅助选择 child（不推断 root）'), h('select', { value: '', disabled: locked, onChange: e => { const row = array(project?.sessions).find(row => row.id === e.target.value); if (row) update({ childSessionId: row.id, parentSessionId: row.parentId || '' }) } }, h('option', { value: '' }, '选择真实会话 ID；后端校验 continuable 与权限'), ...array(project?.sessions).filter(row => row.parentId && row.mode !== 'external' && row.continuable !== false).map(row => h('option', { key: row.id, value: row.id }, `${row.title || row.id} · ${row.id}`)))),
          ...[['rootSessionId', 'Root 真实会话 ID'], ['parentSessionId', 'Parent 真实会话 ID'], ['childSessionId', 'Child 真实成员 ID'], ['text', '管理指令内容']].map(([field, label]) => h('label', { className: 'atw-field', key: field }, h('span', null, label), h(field === 'text' ? 'textarea' : 'input', { value: draft[field], required: true, maxLength: field === 'text' ? 12000 : 240, disabled: locked, onChange: e => update({ [field]: e.target.value }) }))),
          h('label', { className: 'atw-row' }, h('input', { type: 'checkbox', checked: draft.confirmed, disabled: busy || !!pending, onChange: e => setManagementForms(old => ({ ...old, [key]: { ...draft, confirmed: e.target.checked } })) }), '确认向以上指定真实成员执行此管理动作'),
          pending ? h('p', { className: 'atw-muted' }, `请求 ${pending.requestId} 结果尚未明确；保持原内容重试以避免重复投递。`) : null,
          h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !draft.confirmed }, pending ? '使用同一请求重试' : '确认提交管理动作')),
        ...commands.filter(command => command.workspaceId === item.workspaceId && command.decisionId === item.id).map(commandRecord))
    }
    const itemView = item => {
      const key = attentionKey(item)
      const explicit = item.source === 'explicit'
      return h('article', { key, className: 'atw-attention-item' },
        h('h3', null, priorityBadge(item), ' ', item.title || '未命名事项'), h('p', null, `介入原因：${asText(item.reason) || '未提供'}`), h('p', null, `建议动作：${asText(item.suggestedAction) || '未提供'}`), item.evidence ? h('details', null, h('summary', null, '原始证据'), h('pre', null, asText(item.evidence))) : null, h('p', { className: 'atw-muted' }, `${title(item.workspaceId)} · ${{ explicit: '正式提交', ledger: '任务账本', observation: '观察信息' }[item.source] || item.source || '未知来源'} · ${date(item.createdAt || item.updatedAt)}`),
        h('pre', null, asText(item.detail) || '暂无详情'),
        explicit ? h('form', { onSubmit: event => {
          event.preventDefault()
          const response = (responses[key] || '').trim()
          if (!response) { setMutationError('请填写回复或处理意见。'); return }
          submit({ workspaceId: item.workspaceId, operation: 'resolve', id: item.id, response }, result => {
            setData(old => old ? {
              ...old,
              attention: array(old.attention).filter(row => attentionKey(row) !== key),
              projects: array(old.projects).map(project => ({ ...project, attention: array(project.attention).filter(row => attentionKey({ ...row, workspaceId: row.workspaceId || project.id }) !== key) })),
              resolved: result.item ? [result.item, ...array(old.resolved).filter(row => attentionKey(row) !== key)].slice(0, 100) : old.resolved,
            } : old)
            setResponses(old => ({ ...old, [key]: '' }))
          })
        } }, h('label', { className: 'atw-field' }, h('span', null, '回复 / 处理意见'), h('textarea', { value: responses[key] || '', required: true, maxLength: 12000, disabled: busy || !writable, onChange: e => { const value = e.target.value; setResponses(old => ({ ...old, [key]: value })) } })), h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !writable }, '提交回复并解决')) : h('p', { className: 'atw-muted' }, item.source === 'ledger' ? '请在项目任务账本中处理；此处不会改变账本状态。' : '观察信息供核查，不作为正式待决策事项。'),
        managementForm(item),
        h('button', { type: 'button', disabled: busy || !canEnter(item.workspaceId), style: { marginTop: 8 }, onClick: () => onProject(item.workspaceId, item) }, item.source === 'ledger' ? '进入项目处理' : '查看项目'))
    }
    function projectTable() {
      return h('section', { className: 'atw-manager-section' }, h('div', { className: 'atw-row' }, h('h3', null, `项目 · ${filteredProjects.length}`)),
        h('div', { className: 'atw-manager-tools' }, h('input', { value: managerSearch, placeholder: '搜索项目、路径或 ID', 'aria-label': '搜索项目', onChange: e => setManagerSearch(e.target.value) }), h('select', { value: filter, 'aria-label': '筛选项目', onChange: e => setFilter(e.target.value) }, h('option', { value: 'all' }, '全部项目'), h('option', { value: 'attention' }, '需要关注'), h('option', { value: 'running' }, '执行中'))),
        h('div', { className: 'atw-table-wrap' }, h('table', { className: 'atw-table' }, h('thead', null, h('tr', null, ...['项目', '关注 / 决策 / 验收 / 阻塞 / 数据', '运行会话', '最近事件', '操作'].map(label => h('th', { key: label }, label)))), h('tbody', null, ...filteredProjects.map(project => h('tr', { key: project.id },
          h('td', null, h('button', { className: 'atw-link', title: project.title || project.id, onClick: () => openProject(project.id) }, project.title || project.id), h('span', { className: 'atw-clip atw-muted', title: project.path || project.id }, project.path || project.id), h(HealthDimensions, { project })),
          h('td', null, h('div', { className: 'atw-manager-badges', title: `${count(project.id)} 项关注事项` }, count(project.id) ? h('span', { className: 'atw-mini-badge' }, `关注 ${count(project.id)}`) : h('span', { className: 'atw-muted' }, '无需处理'), ...KINDS.map(([kind, label]) => { const amount = formal.filter(item => item.workspaceId === project.id && item.kind === kind).length; return amount ? h('span', { className: 'atw-mini-badge', key: kind }, `${label} ${amount}`) : null })), project.error ? h('div', { className: 'atw-muted atw-clip', title: asText(project.error) }, project.staleAt ? `已过期 · ${date(project.staleAt)}` : '数据不可用') : null),
          h('td', null, project.error || !project.summary || project.summary.running == null ? '未知' : project.summary.running), h('td', { className: 'atw-muted' }, date(project.lastEventTime)), h('td', null, h('button', { onClick: () => openProject(project.id) }, '进入项目'))))))),
        !filteredProjects.length ? h('p', { className: 'atw-empty' }, loading ? '正在读取项目…' : projects.length ? '没有匹配的项目，请调整搜索或筛选。' : '尚无项目数据。连接工作区后可在此查看项目状态。') : null)
    }
    const nav = mobile => h('nav', { className: mobile ? 'atw-manager-mobile-nav' : 'atw-manager-nav', 'aria-label': mobile ? '管理导航（移动版）' : '管理工作区' }, !mobile ? h('strong', { className: 'atw-manager-nav-title' }, '管理工作区') : null, ...Object.entries(pageTitle).map(([key, label]) => h('button', { key, type: 'button', 'aria-current': managerPage === key ? 'page' : undefined, onClick: () => setManagerPage(key) }, label, key === 'decisions' && formal.length ? ` · ${formal.length}` : '')), !mobile ? h('div', { className: 'atw-manager-nav-foot atw-muted' }, h('p', null, error ? '数据已过期' : '数据更新时间'), h('p', null, date(data?.observedAt)), h('p', null, `版本 ${data?.version || data?.apiVersion || (enabled ? 'overview / attention' : '能力检测中')}`), h('p', null, '运行状态不代表任务完成')) : null)
    return h('div', { className: 'atw-manager', 'aria-busy': loading }, h('style', null, MANAGER_CSS), nav(false), h('div', { style: { flex: 1, minWidth: 0, minHeight: 0, display: 'flex', flexDirection: 'column' } }, nav(true), h('main', { className: 'atw-manager-content' },
      h('div', { className: 'atw-manager-top' }, h('div', { className: 'atw-spacer' }, h('h2', null, pageTitle[managerPage]), h('p', { className: 'atw-muted' }, ({ overview: '聚焦需要你处理的事项，掌握跨项目进展。', decisions: '按来源核查事项，明确回复并保留处理记录。', portfolio: '搜索与筛选工作区，进入项目查看完整上下文。', execution: '跨项目观察真实会话；运行状态不代表任务完成。', records: '分别核查管理决定、命令接收状态与尚未核实的执行结果。' })[managerPage])), h('label', { className: 'atw-row atw-muted' }, h('input', { type: 'checkbox', checked: auto, onChange: e => setAuto(e.target.checked) }), '5 秒同步'), h('button', { type: 'button', disabled: loading || !enabled || !active, onClick: refresh }, loading ? '刷新中…' : '刷新')),
      mismatch ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, '前后端版本不一致：后端未提供管理总览能力。请结束当前任务后重启 Harness，再打开管理总览。') : null,
      catalogError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `读取服务能力失败：${catalogError}`, h('button', { type: 'button', onClick: retryCatalog }, '重新连接')) : null,
      !enabled && !mismatch && !catalogError ? h('p', { className: 'atw-muted' }, '正在确认管理总览服务能力…') : null,
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `总览刷新失败：${error}。${data ? '下列内容为上次成功数据，已过期。' : '尚无成功数据，请刷新重试。'}`) : null,
      data ? h('p', { className: 'atw-muted atw-toolbar-note' }, `${error ? '已过期 · ' : ''}观察时间：${date(data.observedAt)} · 运行状态不代表任务完成`) : null,
      ...array(data?.errors).map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${title(item.workspaceId)}：${asText(item.error || item)}`)),
      mutationError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, mutationError) : null,
      notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null,
       managerPage === 'overview' ? h(React.Fragment, null,
         h('section', { className: 'atw-stats', 'aria-label': '管理汇总指标' }, ...[['项目数', data ? projects.length : '—'], ['需要关注项目', data ? health.attention : '—'], ['待决策 / 验收', data ? `${formal.filter(item => item.kind === 'decision').length} / ${formal.filter(item => item.kind === 'review').length}` : '—'], ['运行会话', data ? projects.some(project => project.error || project.summary?.running == null) ? `${projects.filter(project => !project.error).reduce((n, project) => n + Number(project.summary?.running || 0), 0)} 已知` : projects.reduce((n, project) => n + Number(project.summary?.running || 0), 0) : '—']].map(([label, value]) => h('div', { className: 'atw-stat', key: label }, h('b', null, value), h('span', null, label)))),
         h('div', { className: 'atw-manager-grid' }, h('section', { className: 'atw-manager-pane' }, h('div', { className: 'atw-row' }, h('h3', { className: 'atw-spacer' }, `重点事项 · ${formal.length}`), h('button', { onClick: () => setManagerPage('decisions') }, '查看全部')),
           ...topAttention.map(item => h('article', { className: 'atw-priority', key: attentionKey(item) }, h('div', null, h('strong', { className: 'atw-clip', title: item.title }, priorityBadge(item), ' ', item.title || '未命名事项'), h('span', { className: 'atw-muted atw-clip', title: title(item.workspaceId) }, `${title(item.workspaceId)} · ${{ explicit: '正式提交', ledger: '任务账本', observation: '观察信息' }[item.source] || item.source || '未知来源'} · ${date(item.createdAt || item.updatedAt || item.time)}`)), h('button', { onClick: () => { setDecisionKind(item.kind); setSelectedKey(attentionKey(item)); setManagerPage('decisions') } }, item.source === 'explicit' ? '回复处理' : '查看原因'), h('p', null, `介入原因：${asText(item.reason) || '未提供'}`), h('p', null, `建议动作：${asText(item.suggestedAction) || '未提供'}`))),
           !formal.length ? h('div', { className: 'atw-empty' }, h('h3', null, data ? '目前没有正式待处理事项' : '等待管理数据'), h('p', { className: 'atw-muted' }, data ? '可查看项目健康与执行观察；需要人工决定时，在决策中心正式提交事项。观察建议另列，不计入正式事项。' : '完成服务能力确认后，将汇总所有项目的决策、验收与阻塞事项。'), h('button', { onClick: () => setManagerPage('decisions') }, '打开决策中心')) : null),
           h('aside', { className: 'atw-manager-pane' }, h('h3', null, '项目健康'), h('div', { className: 'atw-manager-counts' }, ...[['需关注', health.attention], ['执行中', health.running], ['静默', health.quiet], ['数据不可用', health.unavailable]].map(([label, value]) => h('div', { className: 'atw-manager-count', key: label }, h('b', null, data ? value : '—'), h('span', { className: 'atw-muted' }, label)))), h('p', { className: 'atw-muted', style: { marginTop: 12 } }, `数据覆盖：${data ? projects.filter(project => !project.error && project.summary).length : '—'} / ${data ? projects.length : '—'} 个项目可观察。健康标签可重叠；静默仅表示当前没有运行会话。`), h('p', { className: 'atw-muted', style: { marginTop: 8 } }, '消息与工具统计仅来自已载入会话的内存事件，不代表完整历史或计费。失败项目保留上次成功快照并标记过期。'))), projectTable()) : null,
       managerPage === 'portfolio' ? projectTable() : null,
       managerPage === 'decisions' ? h('section', { className: 'atw-manager-section' },
         h('p', { className: 'atw-muted' }, '只有明确提交才成为正式待决策事项；账本验收、阻塞和数据异常按来源展示。保存决定不会自动向 Agent 发送指令。'),
         h('div', { className: 'atw-tabs', 'aria-label': '事项分类' }, ...[...KINDS, ['suggestion', '建议关注']].map(([kind, label]) => h('button', { key: kind, type: 'button', className: 'atw-tab', 'aria-pressed': decisionKind === kind, onClick: () => { setDecisionKind(kind); setSelectedKey('') }, style: decisionKind === kind ? { color: 'var(--atw-accent)', borderColor: 'var(--atw-accent)' } : undefined }, `${label} · ${attention.filter(item => item.kind === kind).length}`))),
         h('div', { className: 'atw-decision-layout' }, h('div', { className: 'atw-decision-list' }, ...pageRows.map(item => h('button', { key: attentionKey(item), className: 'atw-decision-row', 'aria-current': currentItem === item, onClick: () => setSelectedKey(attentionKey(item)) }, h('strong', { className: 'atw-clip', title: item.title }, item.title || '未命名事项'), h('span', { className: 'atw-muted atw-clip', title: title(item.workspaceId) }, title(item.workspaceId)), h('span', { className: 'atw-muted' }, `${item.source || '未知来源'} · ${date(item.createdAt || item.updatedAt)}`))), !pageRows.length ? h('p', { className: 'atw-empty' }, '此分类没有待处理事项。') : null), h('div', { className: 'atw-decision-detail' }, currentItem ? itemView(currentItem) : h('div', { className: 'atw-empty' }, h('h3', null, decisionKind === 'suggestion' ? '暂无观察建议' : '没有需要处理的事项'), h('p', { className: 'atw-muted' }, '选择其他分类查看，或在下方正式提交需要人工决定的事项。')))),
        h('details', { className: 'atw-create' }, h('summary', null, '+ 正式提交事项'), h('form', { onSubmit: event => {
          event.preventDefault()
          const selected = form.workspaceId || options[0]?.id
          if (!selected || !form.title.trim() || !form.detail.trim()) { setMutationError('请选择项目并填写标题和说明。'); return }
          submit({ workspaceId: selected, operation: 'create', kind: form.kind, title: form.title.trim(), detail: form.detail.trim(), ...(form.priority ? { priority: form.priority } : {}) }, result => {
            if (result.item) setData(old => ({ ...(old || {}), attention: [...array(old?.attention), result.item] }))
            setForm(old => ({ ...old, title: '', detail: '' }))
          })
        } }, h('label', { className: 'atw-field' }, h('span', null, '项目'), h('select', { value: form.workspaceId || options[0]?.id || '', required: true, disabled: busy, onChange: e => setForm(old => ({ ...old, workspaceId: e.target.value })) }, !options.length ? h('option', { value: '' }, '暂无可用项目') : null, ...options.map(project => h('option', { key: project.id, value: project.id }, project.title || project.path || project.id)))),
          h('label', { className: 'atw-field' }, h('span', null, '事项类型'), h('select', { value: form.kind, disabled: busy, onChange: e => setForm(old => ({ ...old, kind: e.target.value })) }, ...KINDS.slice(0, 3).map(([kind, label]) => h('option', { key: kind, value: kind }, label)))),
          h('label', { className: 'atw-field' }, h('span', null, '人工管理优先级'), h('select', { value: form.priority || '', disabled: busy, onChange: e => setForm(old => ({ ...old, priority: e.target.value })) }, h('option', { value: '' }, '按服务规则确定'), ...['P0', 'P1', 'P2', 'P3'].map(priority => h('option', { key: priority, value: priority }, priority)))),
          ...[['title', '标题', 200], ['detail', '说明', 12000]].map(([key, label, maxLength]) => h('label', { key, className: 'atw-field' }, h('span', null, label), h(key === 'detail' ? 'textarea' : 'input', { value: form[key], required: true, maxLength, disabled: busy, onChange: e => setForm(old => ({ ...old, [key]: e.target.value })) }))), h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !writable || !options.length }, busy ? '提交中…' : '正式提交')))) : null,
       managerPage === 'execution' ? h('section', { className: 'atw-manager-section' }, h('label', { className: 'atw-field' }, h('span', null, '选择会话查看执行详情'), h('select', { value: executionSelection ? JSON.stringify([executionSelection.workspaceId, executionSelection.id]) : '', disabled: !capabilities?.includes('execution-details'), onChange: e => { if (!e.target.value) { setExecutionSelection(null); return } const [workspaceId, id] = JSON.parse(e.target.value); setExecutionSelection({ workspaceId, id }) } }, h('option', { value: '' }, '选择任意已观察会话（含空闲 / 未知）'), ...sessionRows.map(row => h('option', { key: `${row.workspaceId}:${row.id}`, value: JSON.stringify([row.workspaceId, row.id]) }, `${row.projectTitle} · ${row.title || row.id} · ${activityLabel(row.activity)}`)))), capabilities?.includes('execution-details') ? h(ExecutionDetail, { row: sessionRows.find(row => row.id === executionSelection?.id && row.workspaceId === executionSelection?.workspaceId), onClose: () => setExecutionSelection(null), onProject }) : h('p', { className: 'atw-muted' }, '服务尚未提供 execution-details 能力。'), h('div', { className: 'atw-manager-grid' },
         h('div', { className: 'atw-manager-pane' }, h('h3', null, `运行会话 · ${sessionRows.filter(row => row.activity === 'running' && !row.stale).length}${projects.some(project => !sessionsKnown(project) || project.error) ? ' 已知' : ''}`),
           ...sessionRows.filter(row => row.activity === 'running' && !row.stale).map(row => h('article', { className: 'atw-session-row', key: `${row.workspaceId}:${row.id}` }, h('div', { className: 'atw-row' }, h('i', { className: 'atw-dot running' }), h('button', { className: 'atw-link', title: row.title || row.id, onClick: () => setExecutionSelection({ workspaceId: row.workspaceId, id: row.id }) }, row.title || row.id), h('span', { className: 'atw-pill' }, activityLabel(row.activity))), h('p', { className: 'atw-muted atw-clip', title: row.id }, `${row.projectTitle} · ${row.id}`), h('p', { className: 'atw-muted' }, `${row.loaded ? '已载入' : '未载入'} · ${date(row.lastEventTime)}`), h('p', { className: 'atw-clip', title: asText(row.lastText) }, row.lastText || '暂无内存文本事件'), row.loaded ? h('p', { className: 'atw-muted' }, `消息 ${row.metrics?.messages ?? '未知'} · 工具调用 ${row.metrics?.toolCalls ?? '未知'}`) : null, h('button', { style: { marginTop: 6 }, disabled: !capabilities?.includes('execution-details'), onClick: () => setExecutionSelection({ workspaceId: row.workspaceId, id: row.id }) }, '查看执行详情'))),
           !sessionRows.some(row => row.activity === 'running' && !row.stale) ? h('p', { className: 'atw-empty' }, data ? '当前已覆盖数据中没有运行会话。请同时检查下方未覆盖的项目。' : '等待会话观察数据。') : null,
           ...projects.filter(project => !sessionsKnown(project) || project.error).map(project => h('div', { className: 'atw-session-row', key: project.id }, h('strong', null, project.title || project.id), h('p', { className: 'atw-muted' }, project.error ? '项目数据不可用；保留的快照可能已过期。' : '当前服务未提供跨项目会话列表，请进入项目查看。'), h('button', { onClick: () => onProject(project.id) }, '进入项目观察')))),
         h('div', { className: 'atw-manager-pane' }, h('h3', null, '最新活动'), h('p', { className: 'atw-muted' }, '仅展示会话最新内存文本与时间，不是完整活动历史。'),
           ...sessionRows.filter(row => row.lastEventTime || row.lastText).sort((a, b) => new Date(b.lastEventTime || 0).getTime() - new Date(a.lastEventTime || 0).getTime()).slice(0, 12).map(row => h('article', { className: 'atw-session-row', key: `${row.workspaceId}:${row.id}` }, h('button', { className: 'atw-link', title: row.title || row.id, onClick: () => setExecutionSelection({ workspaceId: row.workspaceId, id: row.id }) }, row.title || row.id), h('p', { className: 'atw-muted' }, `${row.projectTitle} · ${date(row.lastEventTime)}${row.stale ? ' · 数据已过期' : ''}`), h('p', { className: 'atw-clip', title: asText(row.lastText) }, row.lastText || '无文本事件'))), !sessionRows.some(row => row.lastEventTime || row.lastText) ? h('p', { className: 'atw-empty' }, '尚无可展示的最新会话活动。进入项目可查看观察覆盖情况。') : null))) : null,
       managerPage === 'records' ? h('section', { className: 'atw-manager-section' }, h('h3', null, `最近处理记录 · ${resolved.length}`),
         h('p', { className: 'atw-muted' }, 'Decision 为人工处理意见；Command 为指定成员投递记录；Outcome 仅以真实执行证据为准，accepted 不代表完成。'),
          ...commands.map(commandRecord),
         ...resolved.map(item => h('article', { className: 'atw-member atw-attention-item', key: attentionKey(item) }, h('h3', null, `Decision · ${item.title || '未命名事项'}`), h('p', { className: 'atw-muted' }, `${title(item.workspaceId)} · ${date(item.resolvedAt)} · ${item.id}`), h('p', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, asText(item.response) || '暂无回复'), item.detail ? h('details', null, h('summary', null, '原始事项说明'), h('pre', null, asText(item.detail))) : null)),
         !resolved.length ? h('div', { className: 'atw-empty' }, h('h3', null, '尚无已解决事项'), h('p', { className: 'atw-muted' }, '在决策中心提交回复并解决正式事项后，处理意见会保留在这里。此处不推测其他活动历史。')) : null) : null)))
  }
  const CONTEXT_FIELDS = [['goal', '项目目标'], ['stack', '技术栈'], ['architecture', '架构说明'], ['development', '开发规范'], ['execution', '执行规范'], ['plan', '当前计划'], ['knownIssues', '已知问题']]
  function ProjectContext({ workspaceId, enabled, writable }) {
    const [context, setContext] = useState(null)
    const [draft, setDraft] = useState({})
    const [decision, setDecision] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [revision, setRevision] = useState(0)
    const pending = useRef(false)
    const controller = useRef(null)
    useEffect(() => {
      if (!enabled || !workspaceId) return
      const request = new AbortController()
      controller.current = request
      setBusy(true); setError('')
      api({ action: 'context', workspaceId }, request.signal).then(result => {
        if (request.signal.aborted) return
        setContext(result.context || {}); setDraft(Object.fromEntries(CONTEXT_FIELDS.map(([key]) => [key, asText(result.context?.[key])])))
      }).catch(err => { if (!request.signal.aborted) setError(err.message || String(err)) }).finally(() => { if (!request.signal.aborted) setBusy(false) })
      return () => request.abort()
    }, [workspaceId, enabled, revision])
    async function save(action) {
      if (!enabled || !writable || busy || pending.current) return
      if (action === 'context-decision' && !decision.trim()) { setError('请填写技术决策。'); return }
      pending.current = true; setBusy(true); setError(''); setNotice('')
      const request = controller.current
      try {
        const result = await api({ action, workspaceId, ...(action === 'context-save' ? { context: Object.fromEntries(CONTEXT_FIELDS.map(([key]) => [key, draft[key] || ''])) } : { text: decision.trim() }) }, request?.signal)
        if (request?.signal.aborted) return
        if (result.context) setContext(result.context)
        else if (action === 'context-save') setContext(old => ({ ...old, ...draft }))
        else if (result.decision) setContext(old => ({ ...old, decisions: [...array(old?.decisions), result.decision] }))
        else setRevision(old => old + 1)
        if (action === 'context-decision') setDecision('')
        setNotice(action === 'context-save' ? '人工项目背景已保存。' : '技术决策已追加。')
      } catch (err) { if (!request?.signal.aborted) setError(err.message || String(err)) }
      finally { pending.current = false; if (!request?.signal.aborted) setBusy(false) }
    }
    return h('section', { className: 'atw-section', 'aria-label': '项目背景' }, h('h3', null, '项目背景'),
      h('p', { className: 'atw-muted' }, '人工维护的管理元数据，集中存放于配置 root；不写入其他工作区文件，不自动注入 Agent。'),
      !writable ? h('p', { className: 'atw-muted' }, '此项目未启用 tracker，项目背景仅供读取，不可保存或追加决策。') : null,
      !enabled ? h('p', { className: 'atw-muted' }, '服务尚未提供 project-context 能力，表单不可用。') : null,
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error, !context ? h('button', { disabled: busy, onClick: () => setRevision(old => old + 1) }, '重新读取') : null) : null,
      notice ? h('p', { role: 'status' }, notice) : null,
      h('form', { onSubmit: e => { e.preventDefault(); save('context-save') } }, ...CONTEXT_FIELDS.map(([key, label]) => h('label', { className: 'atw-field', key }, h('span', null, label), h('textarea', { value: draft[key] || '', maxLength: 20000, disabled: !enabled || !writable || busy || !context, onChange: e => setDraft(old => ({ ...old, [key]: e.target.value })) }))), h('button', { type: 'submit', className: 'atw-primary', disabled: !enabled || !writable || busy || !context }, busy ? '处理中…' : '保存人工项目背景')),
      h('h3', null, '技术决策日志'), ...array(context?.decisions).map((item, index) => h('article', { className: 'atw-event', key: item.id || index }, h('p', { className: 'atw-muted' }, `${date(item.time)} · ${item.id || ''}`), h('pre', null, asText(item.text)))),
      h('form', { onSubmit: e => { e.preventDefault(); save('context-decision') } }, h('label', { className: 'atw-field' }, h('span', null, '追加技术决策'), h('textarea', { value: decision, required: true, maxLength: 12000, disabled: !enabled || !writable || busy || !context, onChange: e => setDecision(e.target.value) })), h('button', { type: 'submit', disabled: !enabled || !writable || busy || !context || !decision.trim() }, '追加决策日志')))
  }
  function Panel({ ctx, service, entry, active, conversation }) {
    const sessions = useStore(ctx.sessions?.list)
    const hostWorkspaces = useStore(ctx.workspaces?.list)
    const [workspaces, setWorkspaces] = useState([])
    const [workspaceId, setWorkspaceId] = useState(() => preference().workspaceId || '')
    const [mode, setMode] = useState(() => preference().mode === 'project' ? 'project' : 'manager')
    const [capabilities, setCapabilities] = useState(null)
    const [catalogError, setCatalogError] = useState('')
    const [projectAuto, setProjectAuto] = useState(true)
    const [projects, setProjects] = useState([])
    const [snapshotErrors, setSnapshotErrors] = useState([])
    const [slug, setSlug] = useState('')
    const [tab, setTab] = useState('observe')
    const [observeData, setObserveData] = useState(null)
    const [observeError, setObserveError] = useState('')
    const [expandedSession, setExpandedSession] = useState('')
    const [search, setSearch] = useState('')
    const [team, setTeam] = useState('')
    const [rootId, setRootId] = useState('')
    const [agentData, setAgentData] = useState(null)
    const [agentError, setAgentError] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [loading, setLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    const [lastRefresh, setLastRefresh] = useState(null)
    const [drawer, setDrawer] = useState(null)
    const [ledgerTarget, setLedgerTarget] = useState(null)
    const [form, setForm] = useState({})
    const [formError, setFormError] = useState('')
    const [artifact, setArtifact] = useState(null)
    const [showConversation, setShowConversation] = useState(false)
    const [catalogVersion, setCatalogVersion] = useState(0)
    const flight = useRef(null)
    const mutation = useRef(false)
    const generation = useRef(0)
    const mounted = useRef(true)
    const current = useRef({ workspaceId, rootId, active, mode })
    current.current = { workspaceId, rootId, active, mode }
    useEffect(() => { remember(mode, workspaceId) }, [mode, workspaceId])
    const workspace = workspaces.find(item => item.id === workspaceId)
    const project = projects.find(item => item.slug === slug)
    const tasks = array(project?.tasks)
    const roots = Object.values(sessions.byId || {}).filter(row => !row.parentId && normalizePath(row.cwd) === normalizePath(workspace?.path) && workspace?.path)
    const owned = id => !!id && !!entry?.id && service?.state?.sessionBindings?.[id] === entry.id
    const currentSession = service?.currentSession?.()
    const ownCurrent = roots.find(row => row.id === currentSession && owned(row.id))
    const allEvents = array(project?.events).slice().reverse()
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; flight.current?.controller.abort() } }, [])
    useEffect(() => {
      if (active === false) return
      const controller = new AbortController()
      setCatalogError('')
      api(null, controller.signal).then(data => {
        if (controller.signal.aborted || !mounted.current) return
        setCapabilities(array(data.capabilities))
        setCatalogError('')
        const items = array(data.workspaces)
        setWorkspaces(items)
        let currentWorkspace
        try { currentWorkspace = service?.defaultWorkspace?.() } catch { /* fallback to server default */ }
        const selected = items.find(item => item.id === currentWorkspace?.workspaceId || normalizePath(item.path) === normalizePath(currentWorkspace?.path))
        setWorkspaceId(old => items.some(item => item.id === old) ? old : selected?.id || data.defaultWorkspaceId || items[0]?.id || '')
      }).catch(err => { if (!controller.signal.aborted) setCatalogError(err.message || String(err)) })
      return () => controller.abort()
    }, [active, catalogVersion, service])
    // Choose a root only from the current cwd. Never adopt/rebind native sessions.
    useEffect(() => {
      setRootId(old => roots.some(row => row.id === old) ? old : ownCurrent?.id || roots[0]?.id || '')
    }, [workspaceId, workspace?.path, sessions, currentSession])
    const refresh = useCallback(async () => {
      const state = current.current
      if (!state.workspaceId || state.active === false || state.mode !== 'project' || globalThis.document?.hidden || flight.current) return
      const controller = new AbortController()
      const ticket = generation.current
      let settle
      const record = { controller, workspaceId: state.workspaceId, rootId: state.rootId, done: new Promise(resolve => { settle = resolve }) }
      flight.current = record
      setLoading(true)
      const valid = () => mounted.current && !controller.signal.aborted && ticket === generation.current && current.current.mode === 'project' && current.current.active !== false && current.current.workspaceId === state.workspaceId && current.current.rootId === state.rootId
      try {
        await Promise.all([
          api({ workspaceId: state.workspaceId, action: 'snapshot' }, controller.signal).then(data => {
            if (!valid()) return
            const next = array(data.projects)
            setProjects(next); setSnapshotErrors(array(data.errors)); setError('')
            setSlug(old => next.some(item => item.slug === old) ? old : next[0]?.slug || '')
            setLastRefresh(new Date().toISOString())
          }).catch(err => { if (valid()) setError(err.message) }),
          api({ workspaceId: state.workspaceId, action: 'observe' }, controller.signal).then(data => {
            if (valid()) { setObserveData(data); setObserveError(''); setLastRefresh(data.observedAt || new Date().toISOString()) }
          }).catch(err => { if (valid()) setObserveError(err.message) }),
          state.rootId ? api({ workspaceId: state.workspaceId, action: 'agents', rootSessionId: state.rootId }, controller.signal).then(data => {
            if (valid()) { setAgentData(data); setAgentError('') }
          }).catch(err => { if (valid()) { setAgentError(err.message); setAgentData(null) } }) : Promise.resolve(),
        ])
      } finally {
        if (flight.current === record) flight.current = null
        settle()
        if (mounted.current && ticket === generation.current) setLoading(false)
      }
    }, [])
    useEffect(() => {
      generation.current++
      const previous = flight.current
      previous?.controller.abort()
      // An aborted fetch still owns the single-flight slot until it settles.
      const start = async () => {
        if (previous) await previous.done
        if (!cancelled) refresh()
      }
      let cancelled = false
      setLoading(false); setAgentData(null); setAgentError('')
      if (active !== false && mode === 'project') start()
      return () => { cancelled = true; generation.current++; flight.current?.controller.abort() }
    }, [workspaceId, rootId, active, mode, refresh])
    useEffect(() => {
      if (active === false || mode !== 'project' || !projectAuto) return
      const interval = setInterval(refresh, 5000)
      return () => clearInterval(interval)
    }, [active, mode, projectAuto, refresh])
    function switchWorkspace(id) {
      generation.current++
      current.current = { ...current.current, workspaceId: id, rootId: '' }
      flight.current?.controller.abort()
      setWorkspaceId(id); setRootId(''); setProjects([]); setSnapshotErrors([]); setSlug(''); setAgentData(null); setObserveData(null); setObserveError(''); setExpandedSession(''); setDrawer(null); setError(''); setNotice(''); setSearch(''); setTeam(''); setLastRefresh(null); setShowConversation(false)
    }
    useEffect(() => {
      if (!ledgerTarget || ledgerTarget.workspaceId !== workspaceId || mode !== 'project') return
      const group = projects.find(item => item.slug === ledgerTarget.slug)
      if (!group) return
      setSlug(group.slug); setTab('tasks')
      if (array(group.tasks).some(task => task.id === ledgerTarget.taskId)) setDrawer({ type: 'task', taskId: ledgerTarget.taskId })
      setLedgerTarget(null)
    }, [ledgerTarget, projects, workspaceId, mode])
    function enterProject(id, item) {
      switchWorkspace(id)
      if (item?.sessionId) setExpandedSession(item.sessionId)
      setMode('project')
      setTab(item?.source === 'ledger' ? 'tasks' : 'observe')
      setLedgerTarget(item?.source === 'ledger' && item.slug ? { ...item, workspaceId: id } : null)
    }
    function open(type, details = {}) { setForm({}); setFormError(''); setArtifact(null); setDrawer({ type, ...details }) }
    async function run(operation, success) {
      if (mutation.current) return
      mutation.current = true; setBusy(true); setFormError(''); setNotice('')
      const selectedWorkspace = workspaceId
      try {
        const result = await operation()
        if (mounted.current && current.current.workspaceId === selectedWorkspace) {
          success?.(result); setNotice('操作成功。指令入队不代表任务已完成。'); refresh()
        }
      } catch (err) {
        if (mounted.current && current.current.workspaceId === selectedWorkspace) setFormError(err.message || String(err))
      } finally { mutation.current = false; if (mounted.current) setBusy(false) }
    }
    function command(argv) {
      if (!workspace?.tracker) return Promise.reject(new Error('此项目未启用任务账本，仅支持只读观察。'))
      return api({ workspaceId, action: 'command', argv })
    }
    function submitProject(event) {
      event.preventDefault()
      const goal = (form.goal || '').trim(), newSlug = (form.slug || '').trim()
      if (!goal || !/^[a-z0-9][a-z0-9-]*$/.test(newSlug)) { setFormError('请填写目标及小写英文/数字/连字符组成的项目标识。'); return }
      run(() => command(['create-project', goal, '--slug', newSlug]), () => { setDrawer(null); setSlug(newSlug) })
    }
    function submitTask(event) {
      event.preventDefault()
      if (!project) return
      if (['id', 'title', 'team', 'role', 'acceptance'].some(key => !(form[key] || '').trim())) { setFormError('请填写任务编号、标题、团队、角色和验收标准。'); return }
      const argv = ['add-task', project.slug, form.id.trim(), form.title.trim(), '--team', form.team.trim(), '--role', form.role.trim(), '--acceptance', form.acceptance.trim()]
      if (form.depends?.trim()) argv.push('--depends-on', form.depends.split(',').map(x => x.trim()).filter(Boolean).join(','))
      run(() => command(argv), () => setDrawer(null))
    }
    function instruction(task) {
      return `你是此项目的 Commander。请先读取 README.md、AGENTS.md、protocols/agent-rules.md、teams/teams.yaml，遵循真实 DSH 会话编排与独立审核规则。\n工作区：${workspace?.path}\n项目：${project?.slug}\n目标：${project?.metadata?.goal || project?.goal}\n${task ? `本次仅协调任务 ${task.id}：${task.title}\n团队：${task.team}；角色：${task.role}\n验收：${array(task.acceptance_criteria).join('；')}\n依赖：${array(task.depends_on).join(', ') || '无'}` : '请检查现有任务、依赖与会话状态，分派可执行任务并协调团队，不要重复启动仍在工作的成员。'}\n请先检查项目账本和既有会话，成员要使用真实 subagent 创建并记录 session ID；遵循当前深度限制，不能虚构层级/完成状态。产物及审核证据写入项目。只有所有任务审核通过才 finish-project。危险或不可逆操作先询问。`
    }
    function writable() {
      if (workspace?.tracker) return true
      setFormError('此项目未启用任务账本，仅支持只读观察。')
      return false
    }
    async function createCommander() {
      if (!writable()) return
      if (!workspace?.path || !service?.ensureSession) { setFormError('宿主未提供创建工作台会话能力。'); return }
      run(() => service.ensureSession({ folder: workspace.path }), id => { setRootId(typeof id === 'string' ? id : id?.sessionId || ''); setDrawer(null); setTab('agents') })
    }
    function restoreCommander() {
      if (!writable()) return
      if (!owned(rootId) || !workspace?.path || !service?.ensureSession) return
      run(() => service.ensureSession({ folder: workspace.path, sessionId: rootId }), () => { setShowConversation(true); setFormError('') })
    }
    function prepareSend(task) {
      open('dispatch', { taskId: task?.id })
      setForm({ text: instruction(task), target: rootId || ownCurrent?.id || '' })
    }
    function sendCommander(event) {
      event.preventDefault()
      if (!writable()) return
      const target = form.target
      if (!roots.some(row => row.id === target)) { setFormError('请选择当前工作区内有效的根会话。'); return }
      if (!form.text?.trim()) { setFormError('执行指令不能为空。'); return }
      if (!form.confirm) { setFormError('请勾选确认后发送；发送后会真实执行。'); return }
      run(async () => {
        if (!ctx.remote?.session?.prompt) throw new Error('宿主远程 prompt 服务不可用。')
        const result = await ctx.remote.session.prompt({ sessionId: target, mode: 'queue', content: [{ type: 'text', text: form.text.trim() }], requestId: requestId(), clientTimeZone: timeZone() })
        if (!result?.ok) throw new Error(asText(result?.error || '发送未确认，请检查会话后重试，避免重复执行。'))
        return result.value
      }, () => { setRootId(target); setDrawer(null) })
    }
    function memberAction(event) {
      event.preventDefault()
      if (!writable()) return
      if (!form.confirm) { setFormError('请勾选确认此成员操作。'); return }
      if (drawer.type === 'message' && !form.text?.trim()) { setFormError('消息不能为空。'); return }
      const member = drawer.member
      run(() => api({ workspaceId, action: drawer.type === 'message' ? 'agent-message' : 'agent-interrupt', rootSessionId: rootId, parentSessionId: member.parentId || rootId, childSessionId: member.id, ...(drawer.type === 'message' ? { text: form.text.trim(), delivery: 'queue', requestId: requestId(), clientTimeZone: timeZone() } : {}) }), () => setDrawer(null))
    }
    function viewArtifact(path) {
      if (!writable()) return
      open('artifact', { path, slug: project.slug })
      run(() => api({ workspaceId, action: 'artifact', slug: project.slug, path }), data => setArtifact(data))
    }
    const button = (label, onClick, disabled = false, className = '', extra = {}) => h('button', { type: 'button', onClick, disabled: busy || disabled, className, ...extra }, label)
    const empty = text => h('div', { className: 'atw-empty' }, text)
    const section = (title, content) => h('section', { className: 'atw-section' }, h('h3', null, title), content)
    const field = (name, label, options = {}) => h('label', { className: 'atw-field', key: name }, h('span', null, label), h(options.multiline ? 'textarea' : 'input', { value: form[name] || '', required: options.required, placeholder: options.placeholder, maxLength: options.maxLength || 20000, onChange: e => setForm(old => ({ ...old, [name]: e.target.value })), disabled: busy }))
    const confirmation = label => h('label', { className: 'atw-row atw-toolbar-note' }, h('input', { type: 'checkbox', checked: !!form.confirm, disabled: busy, onChange: e => setForm(old => ({ ...old, confirm: e.target.checked })) }), label)
    const submit = label => h('button', { type: 'submit', className: 'atw-primary', disabled: busy }, busy ? '处理中…' : label)
    function renderObserve() {
      const summary = observeData?.summary
      const cards = [['会话总数', 'sessions'], ['已载入', 'loaded'], ['运行中', 'running'], ['空闲', 'idle'], ['非运行', 'inactive'], ['消息', 'messages'], ['工具调用', 'toolCalls'], ['工具结果', 'toolResults']]
      return h(React.Fragment, null,
        h('p', { className: 'atw-muted atw-toolbar-note' }, '只读观察当前项目的所有会话，不主动恢复会话。消息与工具统计仅来自已载入会话的内存事件，不代表完整历史或 token 计费；非运行不代表任务完成。'),
        observeError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `观察失败：${observeError}${observeData ? '。下列内容为上次成功数据，已过期。' : ''}`) : null,
        !observeData ? empty(observeError ? '当前没有有效观察数据，请刷新重试。' : loading ? '正在观察会话…' : '等待项目观察数据。') : h(React.Fragment, null,
          h('section', { className: 'atw-stats', 'aria-label': '项目会话统计' }, ...cards.map(([label, key]) => h('div', { className: 'atw-stat', key }, h('b', null, summary?.[key] ?? 0), h('span', null, label)))),
          h('p', { className: 'atw-muted atw-toolbar-note' }, `观察时间：${date(observeData.observedAt)}`),
          ...array(observeData.errors).map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${item.id || '会话'}：${asText(item.error || item)}`)),
          !array(observeData.sessions).length ? empty('此项目暂无会话。') : h('div', { className: 'atw-grid' }, ...array(observeData.sessions).map(row => h('article', { className: 'atw-member', key: row.id },
            h('div', { className: 'atw-row' }, h('i', { className: `atw-dot ${row.activity}` }), h('h3', null, row.title || row.id), h('span', { className: 'atw-pill' }, activityLabel(row.activity))),
            h('div', { className: 'atw-id atw-muted' }, row.id),
            h('p', { className: 'atw-muted' }, `${row.loaded ? '已载入' : '未载入 · 不扫描事件'} · 来源：${row.origin || '未知'}`),
            row.parentId ? h('p', { className: 'atw-id atw-muted' }, `父会话：${row.parentId}`) : null,
            h('p', { className: 'atw-muted' }, `最新事件：${date(row.lastEventTime)}`),
            h('pre', null, row.lastText || (row.loaded ? '暂无文本事件' : '未载入会话，暂无内存事件文本')),
            row.loaded ? h('p', { className: 'atw-muted' }, `消息 ${row.metrics?.messages ?? 0} · 工具调用 ${row.metrics?.toolCalls ?? 0} · 工具结果 ${row.metrics?.toolResults ?? 0}`) : null,
            capabilities?.includes('execution-details') ? button(expandedSession === row.id ? '收起执行详情' : '查看执行详情', () => setExpandedSession(old => old === row.id ? '' : row.id)) : null,
            expandedSession === row.id && capabilities?.includes('execution-details') ? h(ExecutionDetail, { row, onClose: () => setExpandedSession('') }) : null,
            row.loaded ? button(expandedSession === row.id ? '收起最近事件' : '展开最近事件（最多 12 条）', () => setExpandedSession(old => old === row.id ? '' : row.id), false, '', { 'aria-expanded': expandedSession === row.id }) : null,
            expandedSession === row.id && row.loaded ? h('div', { className: 'atw-events', style: { marginTop: 10 } }, ...array(row.recent).slice(-12).map((event, index) => h('article', { className: 'atw-event', key: index }, h('div', { className: 'atw-row' }, h('strong', null, event.type || '事件'), h('time', { className: 'atw-muted' }, date(event.time))), h('pre', null, asText(event.text)))), !array(row.recent).length ? h('p', { className: 'atw-muted' }, '暂无内存事件。') : null) : null)))))
    }
    function renderBoard() {
      const selectedTasks = tasks.filter(task => (!team || task.team === team) && `${task.id} ${task.title} ${task.role} ${task.summary}`.toLowerCase().includes(search.toLowerCase()))
      return h(React.Fragment, null,
        h('div', { className: 'atw-filters' }, h('input', { 'aria-label': '搜索任务', placeholder: '搜索编号、标题、角色、摘要…', value: search, onChange: e => setSearch(e.target.value) }), h('select', { 'aria-label': '团队筛选', value: team, onChange: e => setTeam(e.target.value) }, h('option', { value: '' }, '全部团队'), ...[...new Set(tasks.map(task => task.team))].sort().map(value => h('option', { key: value, value }, value))), button('+ 新增任务', () => open('task-form'), !project || !workspace?.tracker, 'atw-primary')),
        !tasks.length ? empty('还没有任务。新增任务后，由你明确发送执行指令给 Commander。') : null,
        h('div', { className: 'atw-board' }, ...STATES.map(([status, label]) => {
          const rows = selectedTasks.filter(task => task.status === status)
          return h('section', { key: status, className: 'atw-column', 'aria-label': label }, h('div', { className: 'atw-column-title' }, h('i', { className: `atw-dot ${status}` }), label, h('span', { className: 'atw-muted' }, rows.length)), ...rows.map(task => h('button', { key: task.id, className: 'atw-card', type: 'button', onClick: () => open('task', { taskId: task.id }) }, h('span', { className: 'atw-id atw-muted' }, task.id), h('h3', null, task.title), h('div', { className: 'atw-row' }, h('span', { className: 'atw-pill' }, task.team), h('span', { className: 'atw-muted' }, task.role)), array(task.depends_on).length ? h('p', { className: 'atw-muted', style: { marginTop: 8 } }, `依赖 ${task.depends_on.join(', ')}`) : null)), !rows.length ? h('p', { className: 'atw-muted', style: { textAlign: 'center', padding: 14 } }, '暂无任务') : null)
        })))
    }
    function renderAgents() {
      const members = array(agentData?.agents)
      return h(React.Fragment, null,
        h('div', { className: 'atw-row' }, h('strong', null, 'Commander 根会话'), h('select', { value: rootId, 'aria-label': '选择 Commander 根会话', disabled: busy, onChange: e => { current.current.rootId = e.target.value; setRootId(e.target.value) }, style: { flex: 1, minWidth: 180 } }, h('option', { value: '' }, '选择此工作区的根会话'), ...roots.map(row => h('option', { key: row.id, value: row.id }, `${row.displayTitle || row.title || row.id} · ${owned(row.id) ? '本工作台' : '现有会话（不改变归属）'}`))), button('创建本工作台 Commander', () => open('commander'), !workspace?.tracker)),
        h('p', { className: 'atw-muted atw-toolbar-note' }, '仅显示 cwd 匹配当前工作区的根会话。既有会话保持原生 owner；创建不会自动执行项目。inactive 仅表示当前不运行，不等于任务完成。'),
        !workspace?.tracker ? h('p', { className: 'atw-banner atw-muted' }, '此项目未启用任务账本，Agent 页仅供观察；创建、恢复、发消息及中断均不可用。') : null,
        rootId ? h('div', { className: 'atw-banner' }, h('div', { className: 'atw-row' }, h('strong', null, agentData?.root?.title || 'Commander'), h('span', { className: 'atw-pill' }, activityLabel(agentData?.root?.activity))), h('div', { className: 'atw-id' }, rootId), h('div', { className: 'atw-row', style: { marginTop: 10 } }, button('发送任务分组执行指令', () => prepareSend(), !project || !workspace?.tracker, 'atw-primary'), ownCurrent?.id === rootId && conversation ? button(showConversation ? '收起当前会话' : '显示当前会话', () => setShowConversation(old => !old)) : owned(rootId) ? button('恢复本工作台会话', restoreCommander, !workspace?.tracker) : null)) : empty('尚无 Commander。你仍可以查看项目和任务；按需创建会话，或选择现有根会话。'),
        agentError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, agentError) : null,
        ...array(agentData?.diagnostics).map((item, index) => h('div', { className: 'atw-banner atw-muted', key: index }, asText(item))),
        h('div', { className: 'atw-grid' }, ...members.map(member => h('article', { className: 'atw-member', key: member.id }, h('div', { className: 'atw-row' }, h('i', { className: `atw-dot ${member.activity}` }), h('h3', null, member.label || member.id)), h('p', null, activityLabel(member.activity)), h('div', { className: 'atw-id atw-muted' }, member.id), h('div', { className: 'atw-muted' }, `模式：${member.mode || '未知'} · ${date(member.lastEventTime)}`), h('pre', null, member.lastText || '暂无文本事件'), h('div', { className: 'atw-row' }, button('发消息…', () => open('message', { member }), !workspace?.tracker), button('中断…', () => open('interrupt', { member }), !workspace?.tracker, 'atw-danger'))))),
        rootId && !members.length && !agentError ? empty(loading ? '正在读取真实成员状态…' : '未发现成员。这里不会把任务角色虚构为 Agent。') : null,
        showConversation && ownCurrent?.id === rootId && conversation ? h('div', { className: 'atw-conversation' }, conversation) : null)
    }
    function renderEvents() {
      return !allEvents.length ? empty('当前项目还没有事件。') : h('div', { className: 'atw-events' }, ...allEvents.map((event, index) => h('article', { className: 'atw-event', key: `${event.at || event.time || ''}-${index}` }, h('div', { className: 'atw-row' }, h('strong', null, event.type || event.event || '事件'), h('span', { className: 'atw-pill' }, event.task_id || event.task || '项目'), h('span', { className: 'atw-spacer' }), h('time', { className: 'atw-muted' }, date(event.at || event.time || event.timestamp))), h('details', null, h('summary', { className: 'atw-muted' }, '事件详情'), h('pre', null, asText(event))))))
    }
    function renderDrawer() {
      if (!drawer) return null
      let title = '', content
      if (drawer.type === 'project') {
        title = '创建任务分组'
        content = h('form', { onSubmit: submitProject }, field('slug', '任务分组标识', { required: true, placeholder: '例如 dashboard-v2', maxLength: 100 }), field('goal', '任务分组目标', { required: true, multiline: true, placeholder: '说明目标、交付物和约束…' }), h('p', { className: 'atw-muted atw-toolbar-note' }, '创建只维护任务分组账本，不自动创建会话或执行任务。'), submit('创建任务分组'))
      } else if (drawer.type === 'task-form') {
        title = '新增任务'
        content = h('form', { onSubmit: submitTask }, field('id', '任务编号', { required: true, placeholder: 'ENG-001' }), field('title', '标题', { required: true }), field('team', '团队', { required: true, placeholder: 'engineering' }), field('role', '角色', { required: true, placeholder: 'worker' }), field('acceptance', '验收标准（用 | 分隔）', { required: true, multiline: true, placeholder: '实现接口 | 测试通过 | 提交证据' }), field('depends', '依赖编号（逗号分隔，依赖须已存在）', { placeholder: 'PLAN-001,ENG-001' }), submit('保存任务'))
      } else if (drawer.type === 'task') {
        const task = tasks.find(item => item.id === drawer.taskId)
        title = task ? `${task.id} · 任务详情` : '任务已不可用'
        content = task ? h(React.Fragment, null, h('h2', null, task.title), h('p', { className: 'atw-muted atw-toolbar-note' }, `${STATES.find(item => item[0] === task.status)?.[1] || task.status} · ${task.team} / ${task.role} · 执行者：${task.assignee || '未分派'}`), section('说明', h('p', null, task.description || '暂无')), section('验收标准', h('ul', null, ...array(task.acceptance_criteria).map((text, i) => h('li', { key: i }, text)))), section('依赖', h('p', null, array(task.depends_on).join(', ') || '无依赖')), section('提交摘要', h('p', null, task.summary || '尚未提交')), task.block_reason ? section('阻塞原因', h('p', null, task.block_reason)) : null, section('审核与历史', h('pre', null, asText({ review: task.review || '尚未审核', history: task.review_history || [] }))), section('文本产物', array(task.artifacts).length ? h('div', { className: 'atw-row' }, ...task.artifacts.map(path => button(path, () => viewArtifact(path), false, '', { key: path }))) : h('p', null, '暂无产物')), button('将此任务发送给 Commander…', () => prepareSend(task), !workspace?.tracker, 'atw-primary')) : empty('任务已从当前快照移除，请刷新。')
      } else if (drawer.type === 'artifact') {
        title = '文本产物'
        content = h(React.Fragment, null, h('div', { className: 'atw-id atw-muted' }, `${drawer.slug}/${drawer.path}`), artifact ? h('pre', null, artifact.content) : h('p', { className: 'atw-loading' }, busy ? '正在读取…' : '内容未载入；仅支持项目内 UTF-8 文本产物。'))
      } else if (drawer.type === 'commander') {
        title = '创建本工作台 Commander'
        content = h(React.Fragment, null, h('p', null, '将在所选工作区创建一个全新、归属本工作台的会话，不采用或重新绑定已有原生会话。创建后不会自动发送任务。'), h('pre', null, workspace?.path), button('确认创建会话（不执行）', createCommander, false, 'atw-primary'))
      } else if (drawer.type === 'dispatch') {
        title = '发送执行指令给 Commander'
        content = h('form', { onSubmit: sendCommander }, h('label', { className: 'atw-field' }, h('span', null, '目标根会话'), h('select', { value: form.target || '', disabled: busy, onChange: e => setForm(old => ({ ...old, target: e.target.value, confirm: false })) }, h('option', { value: '' }, '请选择 Commander'), ...roots.map(row => h('option', { key: row.id, value: row.id }, `${row.displayTitle || row.id} · ${owned(row.id) ? '本工作台' : '现有会话（不改变归属）'}`)))), !roots.length ? h('p', { className: 'atw-muted atw-toolbar-note' }, '请先在 Agent 页创建 Commander。创建后再点击发送。') : null, field('text', '执行指令（可编辑）', { multiline: true, required: true }), confirmation(owned(form.target) ? '确认向本工作台 Commander 下发上述执行指令。' : '确认向此现有会话发送指令；它可能有其他任务，且其归属保持不变。'), submit('发送执行指令'))
      } else {
        const interrupt = drawer.type === 'interrupt'
        title = interrupt ? '确认中断成员' : '给成员发送消息'
        content = h('form', { onSubmit: memberAction }, h('h3', null, drawer.member.label || drawer.member.id), h('p', { className: 'atw-id atw-muted atw-toolbar-note' }, `${drawer.member.parentId || rootId} → ${drawer.member.id}`), interrupt ? h('p', null, '将请求停止该成员当前工作。中断不会自动更新任务账本、撤回产物或标记任务完成。') : field('text', '消息内容（入队投递）', { multiline: true, required: true }), confirmation(interrupt ? '我确认中断此成员。' : '我确认向此真实成员发送上述消息。'), submit(interrupt ? '确认中断' : '确认发送消息'))
      }
      return h('div', { className: 'atw-overlay', onClick: e => { if (e.target === e.currentTarget && !busy) setDrawer(null) } }, h('aside', { className: 'atw-drawer', role: 'dialog', 'aria-modal': true, 'aria-label': title, onKeyDown: e => { if (e.key === 'Escape' && !busy) setDrawer(null) } }, h('div', { className: 'atw-drawer-head' }, h('h2', null, title), button('关闭', () => setDrawer(null), busy, '', { 'aria-label': '关闭详情或表单' })), h('div', { className: 'atw-drawer-body' }, formError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, formError) : null, content)))
    }
    const stats = [['任务总数', tasks.length], ['执行中', tasks.filter(t => t.status === 'in_progress').length], ['待审核', tasks.filter(t => t.status === 'review').length], ['阻塞', tasks.filter(t => t.status === 'blocked').length], ['已完成', `${tasks.filter(t => t.status === 'completed').length}/${tasks.length}`]]
    return h('div', { className: 'atw', 'aria-label': '团队指挥台' }, h('style', null, CSS),
      h('header', { className: 'atw-header' },
        h('div', { className: 'atw-brand' }, h('span', { className: 'atw-mark', 'aria-hidden': true }, 'AT'), h('div', null, h('h1', null, '团队指挥台'), h('p', { className: 'atw-muted' }, '项目观察 × 任务分组账本 × 真实 Agent 协作'))),
        h('span', { className: 'atw-spacer' }),
        h('nav', { className: 'atw-row', 'aria-label': '工作台视图' }, button('管理总览', () => setMode('manager'), false, 'atw-mode', { 'aria-pressed': mode === 'manager' }), button('当前项目', () => setMode('project'), false, 'atw-mode', { 'aria-pressed': mode === 'project' })),
        h('select', { 'aria-label': '切换项目工作区', value: workspaces.some(item => item.id === workspaceId) ? workspaceId : '', disabled: busy || !workspaces.length, onChange: e => enterProject(e.target.value), style: { maxWidth: 300 } }, !workspaces.length ? h('option', { value: '' }, '暂无可用工作区') : null, ...workspaces.map(item => h('option', { key: item.id, value: item.id }, item.title || item.path || item.id))),
        mode === 'project' ? h(React.Fragment, null, h('label', { className: 'atw-row' }, h('input', { type: 'checkbox', checked: projectAuto, onChange: e => setProjectAuto(e.target.checked) }), '自动刷新'), button(loading ? '刷新中…' : '刷新', () => { if (workspaceId && workspaces.length) refresh(); else setCatalogVersion(x => x + 1) }, loading), h('span', { className: 'atw-muted' }, lastRefresh ? `更新 ${new Date(lastRefresh).toLocaleTimeString()}` : projectAuto ? '每 5 秒同步' : '自动刷新已暂停')) : null),
      h('div', { className: 'atw-body', hidden: mode !== 'manager', style: mode !== 'manager' ? { display: 'none' } : undefined }, h(Manager, { active: active !== false && mode === 'manager', enabled: capabilities?.includes('overview'), writable: capabilities?.includes('overview') && capabilities?.includes('attention'), mismatch: capabilities !== null && !capabilities.includes('overview'), catalogError, retryCatalog: () => setCatalogVersion(x => x + 1), capabilities, workspaces, onProject: enterProject })),
      mode === 'project' ? h(React.Fragment, null, h('div', { className: 'atw-body' }, h('nav', { className: 'atw-sidebar', 'aria-label': '项目导航' }, h('div', { className: 'atw-sidebar-head' }, h('strong', null, '任务分组'), button('+ 新建', () => open('project'), !workspace?.tracker)), ...projects.map(item => h('button', { type: 'button', key: item.slug, className: 'atw-project', disabled: busy, 'aria-current': item.slug === slug, onClick: () => { setSlug(item.slug); setDrawer(null); setTeam(''); setSearch('') } }, h('strong', null, item.slug), h('span', { className: 'atw-muted' }, `${array(item.tasks).length} 个任务 · ${item.metadata?.status === 'completed' ? '已完成' : item.metadata?.status || 'active'}`))), !projects.length ? h('p', { className: 'atw-muted', style: { padding: 8 } }, workspace?.tracker ? loading ? '读取任务分组中…' : '暂无任务分组' : '此工作区未启用任务账本；可在项目概览中只读观察会话。') : null),
      h('main', { className: 'atw-main', 'aria-busy': loading || busy }, !drawer && formError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, formError) : null, error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error) : null, notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null, ...snapshotErrors.map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${item.slug || '任务分组'}：${asText(item.error || item)}`)),
      h('div', { className: 'atw-title' }, h('div', { style: { flex: 1, minWidth: 0 } }, h('h2', null, workspace?.title || workspace?.path || '选择项目工作区'), h('p', { className: 'atw-muted' }, workspace?.path || '观察该工作区会话；账本按任务分组管理。')), workspace?.tracker && project ? button('下发任务分组…', () => { setTab('agents'); prepareSend() }, false, 'atw-primary') : null),
      !['observe', 'context'].includes(tab) && project ? h('section', { className: 'atw-stats', 'aria-label': '任务分组统计' }, ...stats.map(([label, value]) => h('div', { className: 'atw-stat', key: label }, h('b', null, value), h('span', null, label)))) : null,
      h('div', { className: 'atw-tabs', role: 'tablist', 'aria-label': '内容视图' }, ...[[ 'observe', '项目概览' ], ['context', '项目背景'], ['tasks', '任务看板'], ['agents', 'Agent 团队'], ['events', `最近事件 · ${allEvents.length}`]].map(([key, label]) => h('button', { type: 'button', role: 'tab', id: `atw-tab-${key}`, 'aria-controls': `atw-panel-${key}`, 'aria-selected': tab === key, tabIndex: tab === key ? 0 : -1, key, className: 'atw-tab', onClick: () => setTab(key), onKeyDown: e => { const keys = ['observe', 'context', 'tasks', 'agents', 'events']; if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const next = keys[(keys.indexOf(key) + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]; setTab(next); e.currentTarget.parentElement.querySelector(`#atw-tab-${next}`)?.focus() } } }, label))),
      h('div', { role: 'tabpanel', id: `atw-panel-${tab}`, 'aria-labelledby': `atw-tab-${tab}` }, tab === 'context' ? h(ProjectContext, { key: workspaceId, workspaceId, writable: !!workspace?.tracker, enabled: !!workspaceId && capabilities?.includes('project-context') }) : tab === 'observe' ? renderObserve() : tab === 'agents' ? renderAgents() : !project ? empty(loading ? '正在加载任务分组快照…' : !workspace?.tracker ? '此项目未启用任务账本，可在项目概览中只读观察所有会话。' : workspaces.length ? '选择或创建一个任务分组开始。' : '未配置工作区，请刷新工作区列表。') : tab === 'events' ? renderEvents() : renderBoard()),
      h('p', { className: 'atw-muted', style: { marginTop: 18 } }, `${workspace?.path || array(hostWorkspaces.items).length + ' 个宿主工作区'} · 任务完成以账本及审核证据为准；此面板不是后台调度器。`))), renderDrawer()) : null)
  }
  return {
    inject: ['desktopWorkbenches', 'sessions', 'workspaces', 'remote', 'remote.session'],
    apply(ctx) {
      ctx.effect(() => ctx.desktopWorkbenches.register({ title: '团队指挥台', panelTitle: '团队指挥台', description: '统一管理团队项目、任务看板、真实 Agent 成员与审核产物，显式下发指令并追踪协作进展。', repository: 'https://github.com/local-dev/dsh-agent-team', customFrame: true, headerLayout: 'compact' }, props => h(Panel, { ...props, ctx })))
    },
  }
}

return buildClient(require('react'))
}})
