// P0 is an isolated preparation surface. It receives no host service or control callbacks.
export function createP0WorkbenchPanel(React, { api, array }) {
  const { createElement: h, useState, useEffect, useRef } = React
  return function P0Workbench({ workspaceId, enabled, active }) {
    const [snapshot, setSnapshot] = useState(null)
    const [selected, setSelected] = useState('')
    const [page, setPage] = useState('overview')
    const [step, setStep] = useState(0)
    const [draftId, setDraftId] = useState('')
    const [restoreId, setRestoreId] = useState('')
    const [envelope, setEnvelope] = useState(null)
    const [payload, setPayload] = useState(null)
    const [dirty, setDirty] = useState(false)
    const [preview, setPreview] = useState(null)
    const [error, setError] = useState(null)
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [comparison, setComparison] = useState(null)
    const [exported, setExported] = useState(null)
    const [ack, setAck] = useState(false)
    const [attestation, setAttestation] = useState({ label: '', statement: '' })
    const [referenceForm, setReferenceForm] = useState({ kind: 'background', locator: '', teamKey: '', inlineContent: '', supplement: null })
    const [referencePreview, setReferencePreview] = useState(null)
    const pending = useRef(null), flight = useRef(false), editVersion = useRef(0), alive = useRef(true)
    const editingScope = useRef(null)
    const [readFailed, setReadFailed] = useState(false)
    const readEpoch = useRef(0)
    const missions = array(snapshot?.missions)
    const mission = missions.find(row => (row.missionIdentity?.missionId || row.slug) === selected)
    const identity = mission?.missionIdentity || null
    const currentScope = { contractVersion: 1, workspaceId, workspaceKey: snapshot?.binding?.workspaceKey || null, missionIdentity: identity }
    const scope = editingScope.current || currentScope
    const scopeUnavailable = !!editingScope.current && (readFailed || snapshot?.stale || snapshot?.partial || array(snapshot?.errors).length > 0 || currentScope.workspaceId !== scope.workspaceId || currentScope.workspaceKey !== scope.workspaceKey || identity?.missionId !== scope.missionIdentity?.missionId || identity?.generation !== scope.missionIdentity?.generation || !mission || ['identity_conflict', 'conflict', 'missing', 'unregistered'].includes(mission.identityStatus))
    const bound = !!scope.workspaceKey && !!identity?.missionId && !!identity?.generation && !['identity_conflict', 'conflict', 'missing', 'unregistered'].includes(mission?.identityStatus)
    const authority = snapshot?.capabilities?.confirmCapability
    const canConfirm = authority?.available === true
    const authorityReason = authority?.reason || 'ACTOR_AUTHORITY_UNCONNECTED'
    const uuid = () => { if (!globalThis.crypto?.randomUUID) throw new Error('安全UUID能力不可用；不能保存新草稿'); return globalThis.crypto.randomUUID() }
    const clone = value => JSON.parse(JSON.stringify(value))
    const fail = err => setError({ code: err.detail?.code || 'REQUEST_FAILED', message: err.message || String(err), fields: array(err.detail?.fields), currentRevision: err.detail?.currentRevision ?? null })
    async function call(action, fields = {}, bootstrap = false, requestScope = scope) {
      if (!bootstrap && scopeUnavailable && !['p0-request-get'].includes(action)) throw new Error('EDITING_SCOPE_UNAVAILABLE：来源身份已变化；保留原草稿与请求，恢复原来源后继续')
      const result = await api({ action, ...requestScope, ...(bootstrap ? { workspaceKey: snapshot?.binding?.workspaceKey || null, missionIdentity: null } : {}), ...fields })
      if (result.contractVersion !== 1) throw new Error('P0合同版本不匹配，输入保留')
      return result
    }
    async function run(operation) {
      if (flight.current || !active || !enabled) return
      flight.current = true; setBusy(true); setError(null); setNotice('')
      try { await operation() } catch (err) { if (alive.current) fail(err) }
      finally { flight.current = false; if (alive.current) setBusy(false) }
    }
    async function readSnapshot() {
      const ticket = ++readEpoch.current
      try {
        const result = await call('p0-read', {}, true)
        if (!alive.current || ticket !== readEpoch.current) return
        setSnapshot(result.data); setReadFailed(!result.data)
        setSelected(old => old || (editingScope.current ? '' : result.data?.missions?.[0]?.missionIdentity?.missionId || result.data?.missions?.[0]?.slug || ''))
      } catch (err) { if (ticket === readEpoch.current) setReadFailed(true); throw err }
    }
    useEffect(() => { alive.current = true; if (enabled && active && workspaceId) run(readSnapshot); return () => { alive.current = false; readEpoch.current++ } }, [enabled, active, workspaceId])
    const pointerKey = `dsh-agent-team.p0.pointer:${workspaceId}:${selected}`
    useEffect(() => { try { setRestoreId(globalThis.localStorage?.getItem(pointerKey) || '') } catch { /* optional index unavailable */ } }, [pointerKey])
    function selectMission(value) {
      if (payload || envelope || dirty || pending.current || flight.current) return
      setSelected(value)
    }
    function changed(next) { if (pending.current) return; if (!editingScope.current) editingScope.current = clone(scope); editVersion.current++; setPayload(next); setDirty(true); setPreview(null); setAck(false); setExported(null) }
    function acceptDraft(next, replaceInput = true) {
      if (!editingScope.current) editingScope.current = clone({ ...scope, workspaceKey: next.workspaceKey, missionIdentity: next.missionIdentity })
      setEnvelope(next); setDraftId(next.draftId); setRestoreId(next.draftId)
      if (replaceInput) { setPayload(clone(next.payload)); setDirty(false); setPreview(null); setAck(false) }
      try { globalThis.localStorage?.setItem(pointerKey, next.draftId) } catch { setNotice('草稿已持久保存；本地恢复索引不可用，请保留草稿ID') }
    }
    function newDraft() {
      if (!bound || payload) return
      try {
        const id = uuid(); setDraftId(id)
        changed({ mission: { slug: mission.slug || mission.legacy?.metadata?.slug || '', goal: mission.legacy?.metadata?.goal || '', scope: '', exclusions: '', priority: 'P1', knowledgeVersionIds: [], teamVersionIds: [], expectedDeliverables: [], acceptance: [], constraints: [] }, background: { goal: '', authorizedSources: [], content: '', gaps: [] }, backgroundRefIds: [], teamCompatibilityRefIds: [], goalResolution: null, tasks: [], progressPolicy: { denominator: 'all_legacy_tasks', emptyPercentage: null } })
        setPage('plan')
      } catch (err) { fail(err) }
    }
    async function mutate(action, fields, apply, retry = false) {
      const retryingUnknown = !!pending.current
      if (retryingUnknown && (!retry || action !== pending.current.action)) throw new Error('原请求结果未知：必须先按原ID查询或重试，不能替换操作')
      if (!pending.current && scopeUnavailable) throw new Error('EDITING_SCOPE_UNAVAILABLE：不能将编辑迁移到新身份；原输入已保留')
      const body = pending.current || clone({ action, ...scope, draftId, requestId: uuid(), expectedRevision: envelope?.revision || 0, ...fields })
      pending.current = body
      const version = editVersion.current
      try {
        const result = await api(body)
        if (result.contractVersion !== 1) throw new Error('P0合同版本不匹配')
        if (!alive.current) return
        pending.current = null
        apply(result.data, version === editVersion.current, result)
        setNotice(result.notice || '已保存本地计划；未执行，未投递')
      } catch (err) {
        if (!retryingUnknown && err.status && err.detail?.code !== 'STORAGE_RESULT_UNKNOWN' && err.status < 500) pending.current = null
        throw err
      }
    }
    const save = () => run(() => mutate('p0-draft-save', { payload }, (data, unchanged, result) => {
      if (result.replayed && data.revision < (envelope?.revision || 0)) { setNotice('旧幂等结果未覆盖当前输入；请查询当前版本'); return }
      acceptDraft(data, unchanged)
    }))
    const restore = compare => run(async () => {
      if (pending.current) return
      const version = editVersion.current
      const result = await call('p0-draft-get', { draftId: restoreId })
      if (compare || dirty || pending.current || version !== editVersion.current) { setComparison(result.data); return }
      acceptDraft(result.data); setPage('plan')
    })
    const validate = () => run(async () => { const result = await call('p0-plan-validate', { draftId, expectedRevision: envelope.revision }); setPreview(result.data); setAck(false); setStep(3); setPage('plan') })
    function button(text, fn, disabled = false, extra = {}) { return h('button', { type: 'button', disabled: busy || disabled, onClick: fn, ...extra }, text) }
    function field(label, value, update, options = {}) {
      return h('label', { className: 'atw-field' }, h('span', null, label), h(options.multiline ? 'textarea' : 'input', { 'aria-label': label, value: value ?? '', maxLength: 12000, disabled: busy || !!pending.current || options.disabled, onChange: e => update(e.target.value), ...options, multiline: undefined }))
    }
    const names = { mission: '目标与范围', slug: '既有任务组标识', goal: '目标', scope: '范围', exclusions: '排除范围', priority: '优先级', expectedDeliverables: '预期交付物', acceptance: '验收标准', constraints: '约束', background: '背景草稿', authorizedSources: '授权资料', locator: '来源位置', content: '完整内容', gaps: '资料缺口', backgroundRefIds: '本地背景引用', teamCompatibilityRefIds: '兼容团队引用', goalResolution: '目标冲突人工选择', title: '标题', description: '描述', teamRefId: '团队引用', roleKey: '角色', candidate: '候选负责者（非分配）', expectedModel: '期望模型（只记录）', requiredDeliverables: '必需交付', dependencyRowIds: '前置任务行ID', baselineBackgroundRefIds: '背景基线引用', reviewer: '独立审核分工', expectedLocation: '预期位置', type: '类型', rowId: '稳定计划行ID', knowledgeVersionIds: '正式知识版本（未接入）', teamVersionIds: '正式团队版本（未接入）' }
    const templates = { roles: { key: '', responsibilities: [], reviewRoleKeys: [], expectedModel: null }, authorizedSources: { locator: '', scope: 'inline', sha256: null, collectedAt: null, content: '', missingReason: '待核实' }, requiredDeliverables: { rowId: '', title: '', type: '', expectedLocation: '' } }
    function editor(value, update, path, key = '', locked = false) {
      const label = `${names[key] || key} · ${path}`
      if (Array.isArray(value)) return h('fieldset', { key: path, disabled: busy || !!pending.current || locked }, h('legend', null, label), ...value.map((item, i) => h('div', { key: i, className: 'p0-array-row' }, editor(item, next => update(value.map((row, n) => n === i ? next : row)), `${path}/${i}`, typeof item === 'object' ? '' : key), button(`删除 ${path}/${i}`, () => update(value.filter((_, n) => n !== i)), locked))), button(`添加 ${path}`, () => { const item = clone(templates[key] || ''); if (item && typeof item === 'object' && 'rowId' in item) item.rowId = `out-${uuid()}`; update([...value, item]) }, locked || value.length >= 200))
      if (value && typeof value === 'object') return h('fieldset', { key: path, disabled: busy || !!pending.current || locked }, h('legend', null, label), ...Object.entries(value).map(([name, item]) => editor(item, next => update({ ...value, [name]: next }), `${path}/${name}`, name, locked || ['knowledgeVersionIds', 'teamVersionIds', 'slug'].includes(name))))
      if (typeof value === 'boolean') return h('label', { key: path }, h('input', { type: 'checkbox', checked: value, disabled: locked || busy, onChange: e => update(e.target.checked) }), label)
      if (value === null && ['candidate', 'expectedModel', 'goalResolution'].includes(key)) return h('div', { key: path }, h('p', null, `${label}：null`), button(`填写 ${path}`, () => update(key === 'expectedModel' ? { provider: null, model: null, note: '' } : key === 'goalResolution' ? { selected: 'metadata', metadataHash: '', bodyHash: '', actorAttestation: '' } : { kind: 'unknown', id: null, evidenceRef: null }), locked))
      return h('div', { key: path }, field(label, value, next => update(next), { multiline: true, disabled: locked }), value === null ? h('small', null, '当前 null；输入后成为文本，留空不等于 null') : null, !locked && ['id', 'evidenceRef', 'provider', 'model', 'teamRefId', 'sha256', 'collectedAt', 'missingReason'].includes(key) ? button(`设为 null ${path}`, () => update(null)) : null)
    }
    const section = (title, child) => h('section', { className: 'p0-card' }, h('h3', null, title), child)
    const json = (title, data) => h('details', null, h('summary', null, title), h('pre', null, JSON.stringify(data, null, 2)))
    function fullPreview(value, path = '') {
      if (value !== null && typeof value === 'object') return h('div', { className: 'p0-preview-tree', key: path }, h('strong', null, path || 'PreviewPayload'), Object.keys(value).length ? Object.entries(value).map(([key, child]) => fullPreview(child, `${path}/${key}`)) : h('p', null, Array.isArray(value) ? '[]' : '{}'))
      return h('p', { key: path, style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, h('b', null, `${path}：`), JSON.stringify(value))
    }
    return h('div', { className: 'p0-workbench', 'aria-label': 'P0项目准备工作台', 'aria-busy': busy }, h('style', null, `
      :is(.atw,.dsh-agt) .p0-workbench{display:flex;flex:1;min-height:0;min-width:0;background:var(--atw-bg);color:var(--atw-text)}:is(.atw,.dsh-agt) .p0-nav{background:var(--atw-bg);color:var(--atw-text);width:190px;padding:16px 12px;flex-shrink:0;overflow:auto;border-right:1px solid var(--atw-line)}:is(.atw,.dsh-agt) .p0-nav h2{font-size:14px}:is(.atw,.dsh-agt) .p0-nav>p{color:var(--atw-muted);font-size:12px;margin-top:4px}:is(.atw,.dsh-agt) .p0-nav button{display:block;width:100%;text-align:left;margin:6px 0;background:transparent;color:inherit;border-color:transparent}:is(.atw,.dsh-agt) .p0-nav button[aria-current=page]{background:var(--atw-card);color:var(--atw-text);border-color:var(--atw-line);font-weight:650}:is(.atw,.dsh-agt) .p0-content{padding:16px;overflow:auto;min-width:0;min-height:0;flex:1;overscroll-behavior:contain}:is(.atw,.dsh-agt) .p0-content>p{margin-top:5px;color:var(--atw-muted)}:is(.atw,.dsh-agt) .p0-card{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:12px;padding:14px;margin:10px 0;min-width:0}:is(.atw,.dsh-agt) .p0-card h3{margin-bottom:8px}:is(.atw,.dsh-agt) .p0-workbench fieldset{border:1px solid var(--atw-line);border-radius:8px;margin:8px 0;padding:10px;min-width:0}:is(.atw,.dsh-agt) .p0-workbench legend{overflow-wrap:anywhere;max-width:100%}:is(.atw,.dsh-agt) .p0-workbench pre{white-space:pre-wrap;overflow-wrap:anywhere}:is(.atw,.dsh-agt) .p0-array-row{border-bottom:1px solid var(--atw-line);padding:8px 0}:is(.atw,.dsh-agt) .p0-preview-tree{padding-left:12px;border-left:2px solid var(--atw-line);overflow-wrap:anywhere}:is(.atw,.dsh-agt) .p0-stepper{display:flex;gap:6px;overflow:auto;margin:10px 0}:is(.atw,.dsh-agt) .p0-stepper button{white-space:nowrap}:is(.atw,.dsh-agt) .p0-workbench .atw-field{display:flex;flex-direction:column;gap:4px;margin:8px 0}:is(.atw,.dsh-agt) .p0-workbench button{white-space:normal}:is(.atw,.dsh-agt) .p0-workbench button[aria-current=step]{background:var(--atw-accent);color:var(--atw-accent-foreground)}
      @container(max-width:950px){:is(.atw,.dsh-agt) .p0-nav{width:165px}:is(.atw,.dsh-agt) .p0-content{padding:14px}}@container(max-width:680px){:is(.atw,.dsh-agt) .p0-workbench{display:flex;flex-direction:column;overflow:hidden}:is(.atw,.dsh-agt) .p0-nav{width:100%;padding:8px 12px;display:flex;gap:6px;flex-wrap:wrap;border-right:0;border-bottom:1px solid var(--atw-line);max-height:100px}:is(.atw,.dsh-agt) .p0-nav h2,:is(.atw,.dsh-agt) .p0-nav>p{align-self:center}:is(.atw,.dsh-agt) .p0-nav button{width:auto;margin:0}:is(.atw,.dsh-agt) .p0-content{padding:12px}:is(.atw,.dsh-agt) .p0-card{padding:12px}}`),
      h('nav', { className: 'p0-nav', 'aria-label': '项目准备导航' }, h('h2', null, '项目指挥台'), h('p', null, '兼容数据 · 本地计划'), ...[['overview', '项目概览'], ['background', '项目背景'], ['plan', '结构化计划']].map(([key, title]) => button(title, () => setPage(key), false, { key, 'aria-current': page === key ? 'page' : undefined }))),
      h('main', { className: 'p0-content' }, h('h2', null, '把目标变成可验收的成果'), h('p', null, '我要完成什么 → 谁来帮我完成 → 怎样才算完成'), h('p', { id: 'p0-execute-reason' }, 'P0仅准备计划，执行未接入。未创建CLI任务组，候选人不是Assignment。'),
        !enabled ? h('p', { role: 'status' }, '服务未提供 p0-contract-v1；只读入口不可用，请等待候选接入。') : null,
        button('刷新来源', () => run(readSnapshot), !enabled),
        error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, h('strong', null, `${error.code}：${error.message}`), h('p', null, `本地输入保留；未执行。服务端当前修订：${error.currentRevision ?? '未知'}。请读取当前版本比较；不会自动覆盖。`), ...error.fields.map((row, i) => h('p', { key: i }, `${row.path}：${row.code} ${row.message}`))) : null,
        scopeUnavailable ? section('EDITING_SCOPE_UNAVAILABLE：来源身份冲突', h(React.Fragment, null, h('p', { role: 'alert' }, '当前来源缺失、过期或世代/绑定已变化。原编辑scope、输入、持久Envelope和未知请求均保留；不迁移到新身份。恢复原来源后可继续；未知请求仍按原scope查询/重试。'), json('保留的编辑scope', editingScope.current))) : null,
        notice ? h('p', { role: 'status' }, notice) : null,
        pending.current ? section('请求结果未知：禁止新意图覆盖', h(React.Fragment, null, h('p', null, `requestId=${pending.current.requestId}；输入及完整原请求已保留在本页内存，关闭页面前请复制。`), json('原请求', pending.current), button('查询原请求', () => run(async () => { const result = await call('p0-request-get', { requestId: pending.current.requestId }, false, { contractVersion: pending.current.contractVersion, workspaceId: pending.current.workspaceId, workspaceKey: pending.current.workspaceKey, missionIdentity: pending.current.missionIdentity }); setComparison(result.data); })), button('同ID原载荷重试', () => run(() => mutate(pending.current.action, {}, (data, unchanged) => { const next = data.draft || data; if (next.payload) acceptDraft(next, unchanged); else setComparison(data) }, true))))) : null,
        snapshot ? section('数据来源与覆盖', h(React.Fragment, null, h('p', null, `采集时间：${snapshot.observedAt || 'unknown'} · ${snapshot.stale || error ? 'stale / 已过期' : '按来源报告'} · events仅尾部窗口，非完整历史`), json('完整来源 / 覆盖 / 错误', { source: snapshot.source, coverage: snapshot.coverage, errors: snapshot.errors }), h('label', { className: 'atw-field' }, '既有任务组', h('select', { 'aria-label': '既有任务组', value: selected, disabled: busy || dirty || !!pending.current, onChange: e => selectMission(e.target.value) }, h('option', { value: '' }, '请选择既有任务组'), ...missions.map(row => h('option', { key: row.missionIdentity?.missionId || row.slug, value: row.missionIdentity?.missionId || row.slug }, row.slug || row.legacy?.metadata?.goal || '身份未知')))), !missions.length ? h('p', null, '尚无既有任务组。P0不创建CLI组，请由Commander按原流程建立。') : null)) : null,
        !bound ? section('先核对身份登记', h(React.Fragment, null, h('p', null, '未登记只兼容读；不能保存、冻结或确认。相同字节离线重建无法完备识别；复制/重建须重新绑定，不从角色猜会话。'), json('绑定候选（请逐项核对）', snapshot?.bindingCandidate), field('人工核对标签（未认证）', attestation.label, label => setAttestation(old => ({ ...old, label }))), field('路径与来源核对声明', attestation.statement, statement => setAttestation(old => ({ ...old, statement }))), button('明确登记当前候选', () => run(async () => { await call('p0-bind', { mode: snapshot?.binding ? 'extend' : 'register', requestId: uuid(), expectedRevision: snapshot?.binding?.revision || 0, candidateHash: snapshot.bindingCandidateHash, attestation, previousWorkspaceKey: null, targetSlug: null }, true); await readSnapshot() }), !snapshot?.bindingCandidateHash || !attestation.label || !attestation.statement))) : null,
        page === 'overview' ? section('项目进展与下一步', h(React.Fragment, null, fullPreview(snapshot?.overview || {}), json('既有任务组原值、映射与来源（不裁剪）', mission || null), h('p', null, 'completed / 全部Task；空组无百分比。历史账本通过，版本绑定未核实；会话运行不计完成。'), h('p', null, error || snapshot?.stale || array(snapshot?.errors).length ? '下一步：核对数据' : !payload ? '下一步：整理背景 / 恢复或建立本地草稿' : dirty ? '下一步：保存草稿后预览' : '下一步：补缺项并服务端预览；已确认也未执行'), button('整理背景', () => setPage('background')), button('建立既有Mission本地草稿', newDraft, !bound || !!payload))) : null,
        section('草稿保存与恢复', h(React.Fragment, null, h('p', null, `草稿 ${draftId || '未建立'} · revision=${envelope?.revision || 0} · planRevision=${envelope?.planRevision || 0} · ${dirty ? '本地未保存；旧确认不可用于当前输入' : '当前存储版本'} · 未执行`), button('建立本地草稿', newDraft, !bound || !!payload), button('保存草稿（不执行）', save, !payload || !bound || !!pending.current), field('恢复草稿UUID', restoreId, setRestoreId), button('读取持久草稿', () => restore(false), !bound || !restoreId), button('读取当前版本用于比较（保留输入）', () => restore(true), !bound || !restoreId), comparison ? h('div', null, json('服务端版本 / 请求结果（本地输入未覆盖）', comparison), comparison.payload ? button('明确采用服务端版本（替换本地输入）', () => { acceptDraft(comparison); setComparison(null) }, !!pending.current) : null, comparison.payload ? button('保留本地输入，以服务端revision重新保存', () => { setEnvelope(comparison); setComparison(null); setPreview(null); setAck(false); setDirty(true) }, !!pending.current) : null) : null)),
        payload && (page === 'background' || page === 'plan' && step === 1) ? section('背景草稿 / 兼容团队职责', h(React.Fragment, null, editor(payload.background, background => changed({ ...payload, background }), '/background', 'background'), json('目标原文 / 双源hash / 冲突（只读）', { metadataGoal: mission?.legacy?.metadata?.goal, goalText: mission?.legacy?.goalText, goalComparison: mission?.goalComparison, sources: mission?.sources }), button('显式导入manual原文为背景副本', () => { const manual = mission?.legacy?.manualContext; if (!manual) { setError({ code: 'MANUAL_MISSING', message: '来源未提供manual原文', fields: [] }); return } changed({ ...payload, background: { ...payload.background, content: JSON.stringify(manual, null, 2), authorizedSources: [...payload.background.authorizedSources, { locator: 'manual-context:goal', scope: 'manual-context', sha256: snapshot?.manual?.source?.sha256 || null, collectedAt: snapshot?.observedAt || null, content: JSON.stringify(manual, null, 2), missingReason: snapshot?.manual?.source?.sha256 ? null : 'manual原文件hash未接入；副本非确认版本' }] } }) }), h('p', null, 'manual只读；导入不会双向同步。delivery=not_provided，历史资料接收=unknown。'), editor(payload.backgroundRefIds, backgroundRefIds => changed({ ...payload, backgroundRefIds }), '/backgroundRefIds', 'backgroundRefIds'), editor(payload.teamCompatibilityRefIds, teamCompatibilityRefIds => changed({ ...payload, teamCompatibilityRefIds }), '/teamCompatibilityRefIds', 'teamCompatibilityRefIds'), field('引用类别 background / team_compat', referenceForm.kind, kind => { setReferenceForm(old => ({ ...old, kind })); setReferencePreview(null) }), field('授权来源locator（服务端白名单）', referenceForm.locator, locator => { setReferenceForm(old => ({ ...old, locator })); setReferencePreview(null) }), field('团队key（背景可留空）', referenceForm.teamKey, teamKey => { setReferenceForm(old => ({ ...old, teamKey })); setReferencePreview(null) }), field('人工inline原文', referenceForm.inlineContent, inlineContent => { setReferenceForm(old => ({ ...old, inlineContent })); setReferencePreview(null) }, { multiline: true }), json('团队原配置及缺少职责说明', snapshot?.teams || mission?.teams || null), referenceForm.supplement ? editor(referenceForm.supplement, supplement => { setReferenceForm(old => ({ ...old, supplement })); setReferencePreview(null) }, '/supplement') : button('填写兼容团队职责（非TeamVersion）', () => setReferenceForm(old => ({ ...old, supplement: { teamKey: old.teamKey, configLocator: 'teams/teams.yaml', configSha256: '', rawTeam: {}, roles: [{ key: '', responsibilities: [], reviewRoleKeys: [], expectedModel: null }], collaborationRules: [], reviewerPolicy: { independentActorsRequired: true } } }))), button('服务端预览引用', () => run(async () => { const result = await call('p0-reference-preview', { draftId, kind: referenceForm.kind, selection: { locator: referenceForm.locator, teamKey: referenceForm.teamKey || null, inlineContent: referenceForm.inlineContent || null }, supplement: referenceForm.supplement }); setReferencePreview(result.data) }), !envelope || dirty), referencePreview ? json('引用完整候选与hash', referencePreview) : null, h('p', { id: 'p0-authority-reason' }, `本地资料freeze / plan-confirm权限：${canConfirm ? '服务端能力可用，仍需最终校验' : `unknown / 禁用：${authorityReason}`}`), button('确认本地资料版本（非知识发布）', () => { if (!canConfirm) return; run(() => mutate('p0-reference-freeze', { candidate: referencePreview.candidate, candidateHash: referencePreview.candidateHash, acknowledgement: 'local-reference-only' }, data => { acceptDraft(data.draft); setNotice(`已冻结本地引用 ${data.reference.localReferenceId}；须明确选入草稿再保存`); setComparison(data.reference) })) }, !canConfirm || !referencePreview || dirty, { 'aria-describedby': 'p0-authority-reason' }))) : null,
        page === 'plan' && payload ? h(React.Fragment, null, h('nav', { className: 'p0-stepper', 'aria-label': '四步结构化计划' }, ...['①目标与范围', '②背景与团队', '③任务与验收', '④完整预览与人工确认'].map((label, i) => button(label, () => setStep(i), false, { key: i, 'aria-current': step === i ? 'step' : undefined }))),
          step === 0 ? section('① 目标与范围', h(React.Fragment, null, editor(payload.mission, mission => changed({ ...payload, mission }), '/mission', 'mission'), editor(payload.goalResolution, goalResolution => changed({ ...payload, goalResolution }), '/goalResolution', 'goalResolution'), h('p', null, '正式知识/团队版本未接入，必须[]；slug绑定既有Mission，不支持改名。'))) : null,
          step === 2 ? section('③ 任意任务行与依赖DAG', h(React.Fragment, null, h('p', null, '计划行不是CLI任务；依赖引用同草稿rowId。删除行不静默移除其他依赖，悬空将由服务端定位。'), ...payload.tasks.map((task, i) => h('article', { className: 'p0-card', key: task.rowId }, h('h3', null, `${i + 1}. ${task.title || '待填写任务'} · ${task.rowId}`), editor(task, next => changed({ ...payload, tasks: payload.tasks.map((row, n) => n === i ? next : row) }), `/tasks/${i}`), button(`删除任务 ${task.rowId}`, () => changed({ ...payload, tasks: payload.tasks.filter((_, n) => n !== i) }), !!pending.current))), button('添加任务', () => changed({ ...payload, tasks: [...payload.tasks, { rowId: `row-${uuid()}`, title: '', description: '', teamRefId: null, roleKey: '', candidate: { kind: 'unknown', id: null, evidenceRef: null }, expectedModel: null, acceptance: [], requiredDeliverables: [], dependencyRowIds: [], baselineBackgroundRefIds: [], reviewer: { teamRefId: null, roleKey: '', candidate: { kind: 'unknown', id: null, evidenceRef: null } } }] }), payload.tasks.length >= 200 || !!pending.current), section('模型能力接缝', h(React.Fragment, null, h('p', null, 'expectedModel只记录期望；actualModel=unknown（未接入生效回读）。模型目录/选择由独立能力接缝核实，本页不调宿主session/model API。'), json('服务端实际报告的模型能力', snapshot?.capabilities?.models || { catalog: 'unknown', selection: 'unknown', actual: 'unknown' }), h('select', { disabled: true, 'aria-label': '宿主模型选择（正式接缝待接入）', 'aria-describedby': 'p0-model-reason' }, h('option', null, 'unknown · 正式模型接缝未接入')), h('p', { id: 'p0-model-reason' }, '宿主模型选择正式接口尚未路由；可在任务expectedModel记录期望，不表示真实选择或生效。'))))) : null,
          step === 3 ? section('④ 同一服务端完整预览', h(React.Fragment, null, button('服务端完整预览 / DAG校验', validate, dirty || !envelope || !!pending.current), h('p', null, '任何本地编辑立即撤UI确认；先保存→服务端预览，不另拼摘要。'), preview ? h(React.Fragment, null, h('p', null, `payloadHash=${preview.payloadHash} · planRevision=${preview.planRevision} · valid=${preview.valid}`), ...array(preview.validationErrors).map((row, i) => h('p', { key: i, role: 'alert' }, `${row.path}：${row.code} ${row.message} ${JSON.stringify(row.cyclePath || '')}`)), fullPreview(preview.previewPayload), json('同一规范JSON（完整）', preview.canonicalJson), h('label', null, h('input', { type: 'checkbox', checked: ack, disabled: dirty, onChange: e => setAck(e.target.checked) }), '已逐字段核对：只确认本地计划，不执行、不投递')) : null, h('p', { id: 'p0-confirm-reason' }, !canConfirm ? `确认禁用：${authorityReason}，服务端authority未知` : '确认仍由服务端重新核验身份/来源/hash/权限。'), button('确认此本地计划版本（未执行）', () => { if (!canConfirm || dirty || !preview?.valid || !ack) return; run(() => mutate('p0-plan-confirm', { planRevision: preview.planRevision, payloadHash: preview.payloadHash, acknowledgement: 'local-plan-only-not-executed' }, data => acceptDraft(data.draft))) }, !canConfirm || dirty || !preview?.valid || !ack || !!pending.current, { 'aria-describedby': 'p0-confirm-reason' }), button('检查并执行（永久禁用）', () => {}, true, { 'aria-describedby': 'p0-execute-reason' }), envelope?.effectiveConfirmation && !dirty ? h(React.Fragment, null, json('有效本地确认；未执行', envelope.effectiveConfirmation), button('撤销本地确认（未执行）', () => run(() => mutate('p0-plan-cancel', { confirmationId: envelope.effectiveConfirmation.id, reason: '用户明确撤销本地确认' }, data => acceptDraft(data.draft))))) : null, button('服务端导出当前持久版本', () => run(async () => { const result = await call('p0-export', { draftId, expectedRevision: envelope.revision }); setExported(result.data) }), !envelope || dirty || !!pending.current), exported ? h('div', null, h('p', null, `SHA256 ${exported.sha256}`), h('a', { download: exported.filename, href: `data:application/json;charset=utf-8,${encodeURIComponent(exported.content)}` }, '下载服务端完整导出'), h('pre', null, exported.content)) : null, json('确认历史 / 来源 / 保存校验', { confirmationHistory: envelope?.confirmationHistory, source: envelope?.source, observedAt: envelope?.observedAt, coverage: envelope?.coverage, stale: envelope?.stale, errors: envelope?.errors, validationErrors: envelope?.validationErrors }))) : null,
          button('上一步', () => setStep(Math.max(0, step - 1)), step === 0), button('下一步', () => setStep(Math.min(3, step + 1)), step === 3), button('取消向导（保留本页输入，不写接口）', () => setPage('overview'))) : null))
  }
}
