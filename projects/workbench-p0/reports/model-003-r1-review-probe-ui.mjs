// MODEL-003 R1 independent review probe B — adversarial UI sequences written as POSITIVE
// safety assertions (handle survives, preview invalidated, controls blocked, single submit).
// vm + React-hook substitute only; no browser, no real host.
import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const OUT = 'D:/技术研发部/agent-team/projects/workbench-p0/reports/model-003-r1-review-probe-ui-utf8.txt'
const source = await readFile(PLUGIN + 'src/client.js', 'utf8')
const copy = x => JSON.parse(JSON.stringify(x))
const results = []
const rec = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }
const OP_PREFIX = 'dsh-agent-team.model-dispatch.op.'

const WS = 'fixture-root', ROOT = 'root-session-1'
const PROMPT = '冻结正文第一行\r\n中文 | 数据\n尾行\n'
const CATALOG = {
  status: 'ready',
  groups: [{ id: 'localhost', models: [{ id: 'MiniMax-M3' }, { id: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }],
  allowedRoutes: [
    { provider: 'localhost', model: 'MiniMax-M3' },
    { provider: 'localhost', model: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } },
  ],
  binding: { workspaceId: WS, rootSessionId: ROOT }, price: 'unknown', supplierExecution: 'unknown', failures: [],
}
const WSKEY = 'wk-1', MID = 'mission-1', MGEN = 'mission-gen-1'
const task = (id, entity, gen) => ({ rawTaskId: id, entityId: entity, generation: gen, identityStatus: 'registered' })
const mission = (slug, { registered = true, tasks = [task('MODEL-003', 'task-entity-A', 'task-gen-1')], missionId = MID, generation = MGEN } = {}) => ({
  slug, missionIdentity: registered ? { missionId, generation } : null, identityStatus: registered ? 'registered' : 'unregistered',
  taskIdentities: registered ? tasks : [], legacy: { metadata: { slug, goal: 'g' }, tasks: [] },
})
const snapshotOf = (missions, binding = true) => ({ binding: binding ? { workspaceKey: WSKEY, revision: 1 } : null, missions, source: { system: 'legacy-cli' }, errors: [] })
const SNAP = snapshotOf([mission('workbench-p0')])
const SNAP_TWO_TASKS = snapshotOf([mission('workbench-p0', { tasks: [task('MODEL-003', 'task-entity-A', 'task-gen-1'), task('MODEL-004', 'task-entity-B', 'task-gen-2')] })])
const SNAP_REORDERED = snapshotOf([mission('workbench-p0', { tasks: [task('MODEL-004', 'task-entity-B', 'task-gen-2'), task('MODEL-003', 'task-entity-A', 'task-gen-1')] })])
const SNAP_TWO_MISSIONS = snapshotOf([mission('aaa-first', { registered: false }), mission('zzz-second', { tasks: [task('MODEL-009', 'task-entity-Z', 'task-gen-9')], missionId: 'mission-2', generation: 'mission-gen-2' })])

const previewFor = (n, taskRef) => ({
  previewId: 'preview-' + n, revision: 1, previewHash: 'preview-hash-' + n,
  selectionResolved: { provider: 'localhost', model: 'MiniMax-M3' }, selectionSource: 'explicit',
  taskVersionToken: 'token-' + n, templateVersion: 'cli-worker-v1', templateHash: 'th-' + n,
  promptText: PROMPT, promptHash: 'ph-' + n,
  sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'h1' } },
  catalogHash: 'catalog-h', expiresAt: '2026-11-20T16:00:00+08:00',
  targetBinding: { workspaceId: WS, rootSessionId: ROOT, taskRef: copy(taskRef) },
})

async function makeUi(options = {}) {
  const {
    storage = new Map(), workspaceId = WS, rootSessionId = ROOT, snapshot = SNAP,
    p0Enforce = true, prepareMode = 'ok', confirmMode = 'accepted', deferred = null,
  } = options
  const state = {
    snapshot, workspaceId, rootSessionId, p0Enforce, prepareMode, confirmMode, deferred,
    calls: [], prepareCount: 0, confirmCount: 0, statusCount: 0, controlCalls: 0,
    selections: [], confirms: [], statusIds: [], preparedTaskRefs: [],
  }
  const slots = [], deps = [], refs = [], effects = [], cleanups = []
  let cursor = 0, refCursor = 0, tree, registered, Panel, Model
  let active = true
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(init) { const i = cursor++; if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v }] },
    useRef(v) { const i = refCursor++; return (refs[i] ||= { current: v }) },
    useCallback: x => x,
    useEffect(fn, next) { const i = cursor++; if (!deps[i] || next.some((v, n) => v !== deps[i][n])) { deps[i] = next; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn() }) } },
  }
  const ok = data => ({ ok: true, status: 200, json: async () => ({ ok: true, data: copy(data) }) })
  const fail = (code, status, extra) => ({ ok: false, status, json: async () => ({ ok: false, error: { code, message: 'rejected', ...(extra || {}) } }) })
  const fetchStub = async (url, options2) => {
    const body = JSON.parse(options2.body)
    state.calls.push({ url, body })
    if (url === '/api/agent-team') {
      // Mirrors the REAL src/p0-api.js:57 requirement so the stub cannot hide a missing workspaceId.
      if (state.p0Enforce && (typeof body.workspaceId !== 'string' || !body.workspaceId.trim() || body.contractVersion !== 1)) {
        return fail('INVALID_FIELD', 400, { fields: [{ path: '/workspaceId', code: 'INVALID_FIELD' }] })
      }
      if (state.deferred?.p0 && state.deferred.p0.length) {
        const ticket = state.deferred.p0.shift()
        return await ticket(body)
      }
      return { ok: true, status: 200, json: async () => ({ ok: true, contractVersion: 1, data: copy(state.snapshot) }) }
    }
    if (url !== '/api/agent-team/model-dispatch') { state.controlCalls++; throw new Error('control call ' + url) }
    switch (body.action) {
      case 'catalog': return ok(CATALOG)
      case 'task-source': return ok({ taskVersionToken: 'token-0', templateVersion: 'cli-worker-v1', sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: {} } })
      case 'prepare': {
        state.prepareCount++
        state.selections.push(copy(body.choice.selection))
        state.preparedTaskRefs.push(copy(body.taskRef))
        if (state.prepareMode === 'network') throw new Error('socket hang up')
        if (state.prepareMode === 'changed') return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        if (state.deferred?.prepare) return await state.deferred.prepare(body)
        return ok({ ...previewFor(state.prepareCount, body.taskRef), selectionResolved: copy(body.choice.selection), requestId: body.requestId })
      }
      case 'confirm': {
        state.confirmCount++
        state.confirms.push(copy(body))
        if (state.confirmMode === 'network') throw new Error('socket hang up')
        if (state.confirmMode === 'changed') return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        if (state.confirmMode === 'pending') return fail('PENDING_DISPATCH_EXISTS', 409, { dispatchId: 'dispatch-existing-1' })
        if (state.confirmMode === 'unknown') return ok({ dispatchId: 'dispatch-u1', childId: 'child-u1', status: 'unknown', expected: { provider: 'localhost', model: 'MiniMax-M3' }, hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
        if (state.deferred?.confirm) return await state.deferred.confirm(body)
        return ok({ dispatchId: 'dispatch-a1', childId: 'child-a1', status: 'accepted', expected: { provider: 'localhost', model: 'MiniMax-M3' }, hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
      }
      case 'status': {
        state.statusCount++
        state.statusIds.push(body.dispatchId)
        return ok({ dispatchId: body.dispatchId, childId: 'child-u1', status: 'unknown', expected: { provider: 'localhost', model: 'MiniMax-M3' }, hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
      }
      default: throw new Error('unexpected action ' + body.action)
    }
  }
  const context = {
    window: { __ModuleLoader__: { load(v) { registered = v } } },
    console, setTimeout, clearTimeout, AbortController, Intl, Date, URL,
    crypto: { randomUUID },
    localStorage: { getItem: k => (storage.has(k) ? storage.get(k) : null), setItem: (k, v) => storage.set(k, String(v)), removeItem: k => storage.delete(k) },
    fetch: fetchStub,
  }
  vm.runInNewContext(`window.__ModuleLoader__.load({factory:()=>{${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(React)}})`, { ...context, React })
  const client = registered.factory()
  client.apply({ desktopWorkbenches: { register(entry, fn) { Panel = fn } }, effect: fn => fn(), sessions: {}, remote: {} })
  storage.set('dsh-agent-team.manager.v1', JSON.stringify({ mode: 'model', workspaceId }))
  const panel = Panel({ active: true, service: {}, entry: {} })
  cursor = 0; refCursor = 0
  const root = panel.type(panel.props)
  const flatten = node => !node || typeof node !== 'object' ? [] : [node, ...node.children.flat(Infinity).flatMap(flatten)]
  const ModelComp = flatten(root).find(n => typeof n.type === 'function' && n.type.name === 'ModelDispatch').type
  slots.length = 0; deps.length = 0; refs.length = 0; effects.length = 0
  const render = () => {
    cursor = 0; refCursor = 0
    tree = ModelComp({ workspaceId: state.workspaceId, rootSessionId: state.rootSessionId, roots: [{ id: ROOT }], enabled: true, active })
    return tree
  }
  async function flush() { render(); for (let n = 0; n < 5; n++) { effects.splice(0).forEach(fn => fn()); await new Promise(r => setImmediate(r)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  const findBtn = label => nodes().find(n => n.type === 'button' && text(n) === label)
  await flush()
  const api = {
    state, storage, text: () => text(tree), nodes,
    button: findBtn,
    disabled: label => { const b = findBtn(label); return b ? b.props.disabled : null },
    select: label => nodes().find(n => n.type === 'select' && n.props['aria-label'] === label),
    checkbox: () => nodes().find(n => n.type === 'input' && n.props.type === 'checkbox'),
    flush,
    click: async label => { const b = findBtn(label); if (!b) throw new Error('missing button ' + label); await b.props.onClick(); await flush() },
    choose: async (provider, model) => {
      const b = nodes().find(n => n.type === 'button' && n.props['aria-label'] === `选择模型 ${provider}/${model}`)
      if (!b) throw new Error('missing route button')
      await b.props.onClick(); await flush()
    },
    tick: async () => { const b = nodes().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props.disabled); if (!b) throw new Error('no enabled checkbox'); b.props.onChange({ target: { checked: true } }); await flush() },
    setActive: async v => { active = v; await flush() },
    setSnapshot: async next => { state.snapshot = next; await flush() },
  }
  return api
}
const ready = async ui => { await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源') }
const prepared = async ui => { await ready(ui); await ui.click('准备冻结预览') }

// A. the stub enforces the real p0-read rule, so the flow only works if workspaceId is really sent
{
  const ui = await makeUi()
  await ready(ui); await ui.click('准备冻结预览'); await ui.tick(); await ui.click('确认创建并下发')
  const read = ui.state.calls.find(c => c.url === '/api/agent-team')
  rec('A1 p0-read carries workspaceId and the real-rule stub accepts it', read.body.workspaceId === WS && ui.state.prepareCount === 1 && ui.state.confirmCount === 1, { read: read.body, prepare: ui.state.prepareCount })
  rec('A2 prepare 7 keys / confirm 5 keys / taskRef 7 keys from the live run', (() => {
    const p = ui.state.calls.find(c => c.body.action === 'prepare').body
    const c = ui.state.confirms[0]
    return Object.keys(p).length === 7 && Object.keys(c).length === 5 && Object.keys(p.taskRef).length === 7
  })(), {})
  rec('A3 confirm uses its own requestId, never the prepare id', ui.state.confirms[0].requestId !== ui.state.calls.find(c => c.body.action === 'prepare').body.requestId, { prepare: ui.state.calls.find(c => c.body.action === 'prepare').body.requestId, confirm: ui.state.confirms[0].requestId })
}

// B. unknown confirm: same-id byte-identical retry, and the handle survives a full remount via localStorage
{
  const storage = new Map()
  const ui = await makeUi({ storage })
  await prepared(ui); await ui.tick()
  ui.state.confirmMode = 'network'
  await ui.click('确认创建并下发')
  const pendingBody = copy(ui.state.confirms[0])
  const banner = ui.text().includes('存在未决请求') && !!ui.button('同 ID 原载荷重试')
  // full remount: brand new vm context, only localStorage shared
  const ui2 = await makeUi({ storage })
  const restored = ui2.text().includes('存在未决请求') && !!ui2.button('同 ID 原载荷重试')
  ui2.state.confirmMode = 'accepted'
  await ui2.click('同 ID 原载荷重试')
  const retried = ui2.state.confirms[0]
  rec('B1 unknown confirm keeps the handle and the same-id retry is byte-identical', banner && restored && JSON.stringify(retried) === JSON.stringify(pendingBody) && retried.requestId === pendingBody.requestId, { banner, restored, same: JSON.stringify(retried) === JSON.stringify(pendingBody) })
  rec('B2 the restored retry creates exactly one request (no rebuild, no new id)', ui2.state.confirmCount === 1, { confirmCount: ui2.state.confirmCount })
}

// C. while an operation is pending the identity controls are blocked, and pickRoute refuses
{
  const ui = await makeUi({ snapshot: SNAP_TWO_TASKS })
  await prepared(ui); await ui.tick()
  ui.state.confirmMode = 'network'
  await ui.click('确认创建并下发')
  const before = ui.nodes().filter(n => n.type === 'button' && n.props['aria-pressed'] === true).length
  const routeBtn = ui.nodes().find(n => n.type === 'button' && n.props['aria-label'] === '选择模型 localhost/deepseek-v4.1-flash')
  const routeDisabled = routeBtn?.props.disabled === true
  await routeBtn.props.onClick(); await ui.flush()
  const selectionChanged = ui.text().includes('deepseek-v4.1-flash ✓') || ui.nodes().filter(n => n.type === 'button' && n.props['aria-pressed'] === true).length !== before
  const taskSelect = ui.select('选择已登记任务')
  rec('C1 route buttons and the task selector are disabled while a request is unresolved', routeDisabled && taskSelect?.props.disabled === true, { routeDisabled, taskDisabled: taskSelect?.props.disabled })
  rec('C2 a forced pickRoute does not change the selection and states the reason', !selectionChanged && ui.text().includes('不能静默更换模型'), { selectionChanged })
}

// D. localStorage holds identifiers and the retry body only — never the frozen prompt
{
  const storage = new Map()
  const ui = await makeUi({ storage })
  await prepared(ui); await ui.tick()
  // a successful prepare resolves the operation; only an unresolved confirm writes a record
  const beforePending = [...storage.keys()].filter(k => k.startsWith(OP_PREFIX)).length
  ui.state.confirmMode = 'network'
  await ui.click('确认创建并下发')
  const all = [...storage.entries()].filter(([k]) => k.startsWith(OP_PREFIX))
  const blob = all.map(([, v]) => v).join('\n')
  rec('D1 a successful prepare stores nothing; an unresolved confirm stores one subject-keyed record', beforePending === 0 && all.length === 1 && all[0][0] === OP_PREFIX + `${WS}|${ROOT}|MODEL-003`, { beforePending, keys: all.map(([k]) => k) })
  rec('D2 localStorage contains no frozen prompt text and no prompt-hash key', !blob.includes('你是本任务执行Worker') && !blob.includes('冻结正文第一行') && !blob.includes('promptHash') && !blob.includes('"promptText"'), { sample: blob.slice(0, 240) })
  // accepted keeps a queryable dispatch handle, still without the body
  const storage2 = new Map()
  const ui2 = await makeUi({ storage: storage2 })
  await prepared(ui2); await ui2.tick(); await ui2.click('确认创建并下发')
  const acc = [...storage2.entries()].find(([k]) => k.startsWith(OP_PREFIX))
  const stored = acc ? JSON.parse(acc[1]) : null
  rec('D3 accepted persists only the dispatch handle and offers status, not a retry', stored?.dispatchId === 'dispatch-a1' && !('body' in stored) && !!ui2.button('查询分派状态') && !ui2.button('同 ID 原载荷重试'), { stored: stored && { dispatchId: stored.dispatchId, hasBody: 'body' in stored } })
}

// E. a stored record whose inner identity differs is not adopted (ids are not authorization)
{
  const storage = new Map()
  const body = { action: 'confirm', previewId: 'p-x', previewHash: 'h-x', requestId: 'r-x', confirmed: true }
  storage.set(OP_PREFIX + `${WS}|${ROOT}|MODEL-003`, JSON.stringify({ action: 'confirm', requestId: 'r-x', previewId: 'p-x', previewHash: 'h-x', dispatchId: 'd-x', taskId: 'MODEL-003', workspaceId: 'other-workspace', rootSessionId: ROOT, createdAt: 1, body }))
  const ui = await makeUi({ storage })
  rec('E1 a record with a mismatched inner workspaceId is ignored, not shown as an operation', !ui.text().includes('存在未决请求') && !ui.button('同 ID 原载荷重试') && !ui.button('查询分派状态'), {})
}

// F. handle without its original body: status only, never a rebuilt create
{
  const storage = new Map()
  storage.set(OP_PREFIX + `${WS}|${ROOT}|MODEL-003`, JSON.stringify({ action: 'confirm', requestId: 'r-only', previewId: 'p-only', previewHash: 'h-only', dispatchId: 'dispatch-only', taskId: 'MODEL-003', workspaceId: WS, rootSessionId: ROOT, createdAt: 1 }))
  const ui = await makeUi({ storage })
  const msg = ui.text().includes('原载荷已不可得')
  const noRetry = !ui.button('同 ID 原载荷重试')
  const hasStatus = !!ui.button('查询分派状态')
  await ui.click('查询分派状态')
  rec('F1 a handle without its body offers status only and sends no create request', msg && noRetry && hasStatus && ui.state.confirmCount === 0 && ui.state.statusIds[0] === 'dispatch-only', { msg, noRetry, hasStatus, confirmCount: ui.state.confirmCount, statusIds: ui.state.statusIds })
}

// G. a source re-read that changes the resolved task invalidates the preview
{
  const ui = await makeUi({ snapshot: SNAP_TWO_TASKS })
  await prepared(ui); await ui.tick()
  const previewBefore = ui.text().includes('preview-1')
  await ui.setSnapshot(SNAP_REORDERED)
  await ui.setActive(false); await ui.setActive(true)
  const stale = ui.text().includes('预览已过期') || ui.text().includes('绑定已变化')
  const confirmDisabled = ui.disabled('确认创建并下发') === true
  const ackCleared = ui.checkbox()?.props.checked === false
  const prepareDisabled = ui.disabled('准备冻结预览') === true
  await ui.flush()
  const noConfirmSent = ui.state.confirmCount === 0
  rec('G1 a re-read that changes the resolved task invalidates the old preview (no confirm possible)', previewBefore && stale && confirmDisabled && ackCleared && noConfirmSent, { previewBefore, stale, confirmDisabled, ackCleared, noConfirmSent })
  // reachability observation: can the operator actually re-prepare after invalidation?
  rec('G2 observation: prepare stays disabled after invalidation until the model is re-picked', prepareDisabled, { prepareDisabled, repickClearsStale: await (async () => { await ui.choose('localhost', 'MiniMax-M3'); return ui.disabled('准备冻结预览') === false })() })
}

// H. two missions, the first unregistered: the registered one must remain usable
{
  const ui = await makeUi({ snapshot: SNAP_TWO_MISSIONS })
  const select = ui.select('选择任务组')
  const options = select ? select.children.flat(Infinity).filter(x => x?.type === 'option').map(o => o.children.flat(Infinity).join(' ')) : []
  const notDead = ui.disabled('准备冻结预览') !== true || !!ui.button('读取任务来源')
  await ready(ui); await ui.click('准备冻结预览')
  const sentRef = ui.state.preparedTaskRefs[0]
  rec('H1 with the first mission unregistered the registered mission is selectable and prepares', options.length === 2 && ui.state.prepareCount === 1 && sentRef?.missionId === 'mission-2' && sentRef?.taskId === 'MODEL-009', { options, prepareCount: ui.state.prepareCount, sentRef })
}

// I. double click on confirm issues exactly one request
{
  const ui = await makeUi()
  await prepared(ui); await ui.tick()
  const btn = ui.button('确认创建并下发')
  const p1 = btn.props.onClick(); const p2 = btn.props.onClick()
  await Promise.all([p1, p2]); await ui.flush()
  rec('I1 two immediate confirm clicks produce exactly one request', ui.state.confirmCount === 1, { confirmCount: ui.state.confirmCount })
}

// J. view switch while a confirm is in flight: the late response still stores the handle, once
{
  const ui = await makeUi()
  await prepared(ui); await ui.tick()
  let release
  ui.state.deferred = { confirm: () => new Promise(resolve => { release = () => resolve({ ok: true, status: 200, json: async () => ({ ok: true, data: { dispatchId: 'dispatch-late', childId: 'child-late', status: 'unknown', expected: { provider: 'localhost', model: 'MiniMax-M3' }, hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' } }) }) }) }
  const pendingCall = ui.click('确认创建并下发')
  await new Promise(r => setImmediate(r))
  await ui.setActive(false)
  await ui.setActive(true)
  release()
  await pendingCall
  await ui.flush()
  const op = [...ui.storage.entries()].find(([k]) => k.startsWith(OP_PREFIX))
  const stored = op ? JSON.parse(op[1]) : null
  rec('J1 a response that lands after a view switch is stored once and stays queryable', stored?.dispatchId === 'dispatch-late' && ui.state.confirmCount === 1, { stored: stored && { action: stored.action, dispatchId: stored.dispatchId }, confirmCount: ui.state.confirmCount })
}

// K. workspace partition: a handle from workspace A is not shown for workspace B, and returns for A
{
  const storage = new Map()
  const uiA = await makeUi({ storage })
  await prepared(uiA); await uiA.tick(); uiA.state.confirmMode = 'network'
  await uiA.click('确认创建并下发')
  const uiB = await makeUi({ storage, workspaceId: 'other-workspace' })
  const leaked = uiB.text().includes('存在未决请求')
  const uiA2 = await makeUi({ storage })
  const recovered = uiA2.text().includes('存在未决请求') && !!uiA2.button('同 ID 原载荷重试')
  rec('K1 another workspace sees no handle; returning to the original workspace recovers it', !leaked && recovered, { leaked, recovered })
}

// L. regressions: explicit-only, control zero, two routes, three-layer wording, full prompt
{
  const ui = await makeUi()
  await prepared(ui)
  const bodies = ui.state.calls.map(c => JSON.stringify(c.body)).join('|')
  const urls = [...new Set(ui.state.calls.map(c => c.url))]
  rec('L1 explicit-only and zero control calls with only the two exact routes', !bodies.includes('inherit') && ui.state.controlCalls === 0 && urls.length === 2 && !/command|agent-message|context-save|selectModel/.test(bodies), { urls })
  rec('L2 full prompt text visible; three state layers separated; no verified wording', ui.text().includes('冻结正文第一行') && ui.text().includes('中文 | 数据') && ui.text().includes('尚无本次请求模型证据（hostRequestModel=null）') && ui.text().includes('供应商实际执行：未知') && !/verified|已生效|已证明/.test(ui.text()), {})
}

// M. recovery reachability after the documented 409 -> re-prepare path, and post-accepted affordances
{
  const ui = await makeUi()
  await ready(ui)
  ui.state.prepareMode = 'changed'
  await ui.click('准备冻结预览')
  const staleShown = ui.text().includes('预览已过期')
  const prepareBtn = ui.button('准备冻结预览')
  const prepareDisabled = prepareBtn?.props.disabled === true
  ui.state.prepareMode = 'ok'
  if (prepareBtn && !prepareDisabled) { await prepareBtn.props.onClick(); await ui.flush() }
  const preparedAfter409 = ui.state.prepareCount === 2
  rec('M1 after 409 SOURCE_OR_TEMPLATE_CHANGED the page marks the preview stale', staleShown, { staleShown })
  rec('M2 DEFECT OBSERVED: the required re-prepare action is unreachable (prepare button disabled while stale)', prepareDisabled === true, { prepareDisabled, preparedAfter409 })
  // is the dead end escapable at all in-session?
  const repick = await (async () => { await ui.choose('localhost', 'MiniMax-M3'); return ui.disabled('准备冻结预览') === false })()
  rec('M3 workaround only: re-picking the model clears the stale flag (undisclosed in the UI copy)', repick, { repick })

  const ui2 = await makeUi()
  await prepared(ui2); await ui2.tick()
  ui2.state.confirmMode = 'changed'
  await ui2.click('确认创建并下发')
  const confirmStaleShown = ui2.text().includes('预览已过期')
  const prepareDisabled2 = ui2.disabled('准备冻结预览') === true
  rec('M4 DEFECT OBSERVED: the confirm-side 409 also leaves the re-prepare button disabled', confirmStaleShown && prepareDisabled2, { confirmStaleShown, prepareDisabled2 })

  const ui3 = await makeUi()
  await prepared(ui3); await ui3.tick(); await ui3.click('确认创建并下发')
  const acceptedConfirmEnabled = ui3.disabled('确认创建并下发') === false
  rec('M5 observation: after accepted the confirm button stays enabled (a second intent is server-idempotent)', acceptedConfirmEnabled, { acceptedConfirmEnabled })
}

// N. observation: an automatic identity change while unresolved hides the handle (record kept, UI not shown)
{
  const ui = await makeUi({ snapshot: SNAP_TWO_TASKS })
  await prepared(ui); await ui.tick()
  ui.state.confirmMode = 'network'
  await ui.click('确认创建并下发')
  const shownBefore = ui.text().includes('存在未决请求')
  await ui.setSnapshot(SNAP_REORDERED)
  await ui.setActive(false); await ui.setActive(true)
  const shownAfter = ui.text().includes('存在未决请求')
  const taskSelect = ui.select('选择已登记任务')
  if (taskSelect) { taskSelect.props.onChange({ target: { value: 'MODEL-003' } }); await ui.flush() }
  const backForOriginalTask = ui.text().includes('存在未决请求') && !!ui.button('同 ID 原载荷重试')
  rec('N1 observation: an auto-selected task change hides the banner but the handle is recovered by selecting the task', shownBefore && !shownAfter && backForOriginalTask, { shownBefore, shownAfter, backForOriginalTask })
}

const failed = results.filter(r => !r.ok)
await writeFile(OUT, JSON.stringify({ probe: 'model-003 R1 adversarial ui (positive safety)', at: new Date().toISOString(), results, failed: failed.map(f => f.id) }, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ total: results.length, failed: failed.map(f => f.id) }, null, 2))
console.log('written ' + OUT)