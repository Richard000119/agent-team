// MODEL-003 R3 review probe — UI with a stub that REPLICATES the real token rules
// (src/model-dispatch-api.js:28 prepare token + :44 confirm source re-check), plus p0-read
// failure/identity-change/late-response paths. vm + React-hook substitute only.
import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const OUT = 'D:/技术研发部/agent-team/projects/workbench-p0/reports/model-003-r3-review-probe-ui-utf8.txt'
const source = await readFile(PLUGIN + 'src/client.js', 'utf8')
const copy = x => JSON.parse(JSON.stringify(x))
const results = []
const rec = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }

const WS = 'fixture-root', ROOT = 'root-session-1'
const PROMPT = '冻结正文\r\n中文|数据\n'
const CATALOG = {
  status: 'ready', groups: [{ id: 'localhost', models: [{ id: 'MiniMax-M3' }, { id: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }],
  allowedRoutes: [{ provider: 'localhost', model: 'MiniMax-M3' }, { provider: 'localhost', model: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }],
  binding: { workspaceId: WS, rootSessionId: ROOT }, price: 'unknown', supplierExecution: 'unknown', failures: [],
}
const mkSnapshot = (taskGen = 'task-gen-1', withTask = true) => ({
  binding: { workspaceKey: 'wk-1', revision: 1 },
  missions: [{
    slug: 'workbench-p0', missionIdentity: { missionId: 'mission-1', generation: 'mission-gen-1' }, identityStatus: 'registered',
    taskIdentities: withTask ? [{ rawTaskId: 'MODEL-003', entityId: 'task-entity-A', generation: taskGen, identityStatus: 'registered' }] : [],
    legacy: { metadata: { slug: 'workbench-p0', goal: 'g' }, tasks: [] },
  }],
  source: { system: 'legacy-cli' }, errors: [],
})

async function makeUi(options = {}) {
  const { storage = new Map() } = options
  const state = {
    snapshot: mkSnapshot(), serverToken: 'sha256:T1', sourceChanged: false, readMode: 'ok',
    previewSeq: 0, readCount: 0, sourceCalls: 0, prepareCount: 0, confirmCount: 0, statusCount: 0, controlCalls: 0,
    calls: [], prepares: [], confirms: [],
  }
  const slots = [], deps = [], refs = [], effects = [], cleanups = []
  let cursor = 0, refCursor = 0, tree, registered, Panel, Model, active = true
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(init) { const i = cursor++; if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v }] },
    useRef(v) { const i = refCursor++; return (refs[i] ||= { current: v }) },
    useCallback: x => x,
    useEffect(fn, next) { const i = cursor++; if (!deps[i] || next.some((v, n) => v !== deps[i][n])) { deps[i] = next; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn() }) } },
  }
  const ok = data => ({ ok: true, status: 200, json: async () => ({ ok: true, data: copy(data) }) })
  const fail = (code, status) => ({ ok: false, status, json: async () => ({ ok: false, error: { code, message: 'rejected' } }) })
  const fetchStub = async (url, opts) => {
    const body = JSON.parse(opts.body)
    state.calls.push({ url, body })
    if (url === '/api/agent-team') {
      if (typeof body.workspaceId !== 'string' || !body.workspaceId.trim()) return fail('INVALID_FIELD', 400)
      state.readCount++
      if (state.readMode === 'fail') return fail('TASK_BINDING_UNAVAILABLE', 409)
      return { ok: true, status: 200, json: async () => ({ ok: true, contractVersion: 1, data: copy(state.snapshot) }) }
    }
    if (url !== '/api/agent-team/model-dispatch') { state.controlCalls++; throw new Error('control ' + url) }
    switch (body.action) {
      case 'catalog': return ok(CATALOG)
      case 'task-source':
        state.sourceCalls++
        if (state.readMode === 'fail') return fail('TASK_BINDING_UNAVAILABLE', 409)
        return ok({ taskVersionToken: state.serverToken, templateVersion: 'cli-worker-v1', sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: {} } })
      case 'prepare': {
        state.prepareCount++
        state.prepares.push(copy(body))
        // real rule: src/model-dispatch-api.js:28
        if (body.expectedTaskVersionToken !== state.serverToken) return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        state.previewSeq++
        return ok({
          previewId: 'preview-' + state.previewSeq, revision: 1, previewHash: 'preview-hash-' + state.previewSeq,
          selectionResolved: copy(body.choice.selection), selectionSource: 'explicit',
          taskVersionToken: state.serverToken, templateVersion: 'cli-worker-v1', templateHash: 'th-1',
          promptText: PROMPT, promptHash: 'ph-1',
          sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'h1' } },
          catalogHash: 'catalog-h', expiresAt: '2026-11-20T18:00:00+08:00',
          targetBinding: { workspaceId: WS, rootSessionId: ROOT, taskRef: copy(body.taskRef) },
        })
      }
      case 'confirm': {
        state.confirmCount++
        state.confirms.push(copy(body))
        if (state.confirmNetworkFail) throw new Error('socket hang up')
        if (state.sourceChanged) return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        return ok({ dispatchId: 'dispatch-1', childId: 'child-1', status: 'accepted', expected: { provider: 'localhost', model: 'MiniMax-M3' }, hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
      }
      case 'status': state.statusCount++; return ok({ dispatchId: body.dispatchId, status: 'unknown', hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
      default: throw new Error('unexpected ' + body.action)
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
  storage.set('dsh-agent-team.manager.v1', JSON.stringify({ mode: 'model', workspaceId: WS }))
  const panel = Panel({ active: true, service: {}, entry: {} })
  cursor = 0; refCursor = 0
  const root = panel.type(panel.props)
  const flatten = n => !n || typeof n !== 'object' ? [] : [n, ...n.children.flat(Infinity).flatMap(flatten)]
  Model = flatten(root).find(n => typeof n.type === 'function' && n.type.name === 'ModelDispatch').type
  slots.length = 0; deps.length = 0; refs.length = 0; effects.length = 0
  const render = () => { cursor = 0; refCursor = 0; tree = Model({ workspaceId: WS, rootSessionId: ROOT, roots: [{ id: ROOT }], enabled: true, active }) }
  async function flush() { render(); for (let n = 0; n < 6; n++) { effects.splice(0).forEach(fn => fn()); await new Promise(r => setImmediate(r)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  const btn = label => nodes().find(n => n.type === 'button' && text(n) === label)
  await flush()
  const api = {
    state, text: () => text(tree), nodes, flush,
    has: label => !!btn(label),
    disabled: label => { const b = btn(label); return b ? b.props.disabled : null },
    click: async label => { const b = btn(label); if (!b) throw new Error('missing button ' + label); await b.props.onClick(); await flush() },
    clickPrepare: async () => { const label = btn('刷新来源并重新准备') ? '刷新来源并重新准备' : '准备冻结预览'; await api.click(label); return label },
    choose: async (p, m) => { const b = nodes().find(n => n.type === 'button' && n.props['aria-label'] === `选择模型 ${p}/${m}`); await b.props.onClick(); await flush() },
    tick: async () => { const b = nodes().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props.disabled); if (!b) throw new Error('no enabled checkbox'); b.props.onChange({ target: { checked: true } }); await flush() },
    setActive: async v => { active = v; await flush() },
  }
  return api
}
const initial = async ui => { await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源') }

// A. confirm 409 -> ONE click refreshes and re-prepares with the fresh token
{
  const ui = await makeUi()
  await initial(ui); await ui.click('准备冻结预览'); await ui.tick()
  ui.state.serverToken = 'sha256:T2'; ui.state.sourceChanged = true
  await ui.click('确认创建并下发')
  const stale = ui.text().includes('预览已过期')
  const confirmBlocked = ui.disabled('确认创建并下发') === true
  const reads0 = ui.state.readCount, source0 = ui.state.sourceCalls, prepares0 = ui.state.prepareCount
  const label = await ui.clickPrepare()
  const p = ui.state.prepares.at(-1)
  rec('A1 confirm 409 marks stale and blocks confirm; the action is now "刷新来源并重新准备"', stale && confirmBlocked && label === '刷新来源并重新准备', { stale, confirmBlocked, label })
  rec('A2 one click performed the read-first refresh (p0-read + task-source) then exactly one prepare', ui.state.readCount === reads0 + 1 && ui.state.sourceCalls === source0 + 1 && ui.state.prepareCount === prepares0 + 1, { reads: ui.state.readCount - reads0, sources: ui.state.sourceCalls - source0, prepares: ui.state.prepareCount - prepares0 })
  rec('A3 the re-prepare carried the REFRESHED token and a fresh request id', p.expectedTaskVersionToken === 'sha256:T2' && p.requestId !== ui.state.prepares[0].requestId, { token: p.expectedTaskVersionToken, freshId: p.requestId !== ui.state.prepares[0].requestId })
  rec('A4 stale cleared, confirm works again and lands on the NEW preview', !ui.text().includes('预览已过期') && await (async () => { await ui.tick(); const enabled = ui.disabled('确认创建并下发') === false; await ui.click('确认创建并下发'); return enabled && ui.state.confirms.at(-1).previewId === 'preview-2' })(), { confirmed: ui.state.confirms.map(c => c.previewId) })
}

// B. prepare 409 -> one click
{
  const ui = await makeUi()
  await initial(ui)
  ui.state.serverToken = 'sha256:T2'
  await ui.click('准备冻结预览')
  const firstRejected = ui.state.prepareCount === 1 && ui.text().includes('预览已过期')
  await ui.clickPrepare()
  const p = ui.state.prepares.at(-1)
  rec('B1 a prepare 409 is recovered by ONE click with the refreshed token', firstRejected && ui.state.prepareCount === 2 && p.expectedTaskVersionToken === 'sha256:T2' && !ui.text().includes('预览已过期'), { token: p?.expectedTaskVersionToken, prepares: ui.state.prepareCount })
}

// C. binding change delivered by the page's OWN p0-read (no manual source click), then ONE click
{
  const ui = await makeUi()
  await initial(ui); await ui.click('准备冻结预览'); await ui.tick()
  ui.state.serverToken = 'sha256:T2'; ui.state.sourceChanged = true
  ui.state.snapshot = mkSnapshot('task-gen-2')
  await ui.setActive(false); await ui.setActive(true)          // the page re-reads the binding itself
  const stale = ui.text().includes('绑定已变化') || ui.text().includes('预览已过期')
  const blocked = ui.disabled('确认创建并下发') === true
  const sourceCallsBefore = ui.state.sourceCalls
  await ui.clickPrepare()
  const p = ui.state.prepares.at(-1)
  rec('C1 a binding change invalidates the preview and blocks confirm', stale && blocked, { stale, blocked })
  rec('C2 one click recovers after a binding change, without any manual 读取任务来源', ui.state.prepareCount === 2 && p.taskRef.taskGeneration === 'task-gen-2' && p.expectedTaskVersionToken === 'sha256:T2' && ui.state.sourceCalls === sourceCallsBefore + 1, { gen: p?.taskRef?.taskGeneration, token: p?.expectedTaskVersionToken })
}

// D. source read failure -> NO prepare
{
  const ui = await makeUi()
  await initial(ui)
  ui.state.serverToken = 'sha256:T2'
  await ui.click('准备冻结预览')                                 // 409 -> stale
  ui.state.readMode = 'fail'
  const before = ui.state.prepareCount
  await ui.clickPrepare()
  rec('D1 a failed refresh sends NO prepare and keeps the page stale with a reason', ui.state.prepareCount === before && ui.text().includes('预览已过期') && /未发送准备请求|TASK_BINDING_UNAVAILABLE/.test(ui.text()), { prepares: ui.state.prepareCount, before })
}

// E. identity vanished server-side (not yet rendered) -> NO prepare, asks to re-select
{
  const ui = await makeUi()
  await initial(ui)
  ui.state.serverToken = 'sha256:T2'
  await ui.click('准备冻结预览')
  ui.state.snapshot = mkSnapshot('task-gen-1', false)            // the task identity disappears on the server
  const before = ui.state.prepareCount
  await ui.clickPrepare()
  rec('E1 a refresh whose subject vanished sends NO prepare and asks for a re-selection', ui.state.prepareCount === before && ui.text().includes('TASK_BINDING_UNAVAILABLE'), { prepares: ui.state.prepareCount, before })
}

// F. two rapid clicks -> exactly one prepare
{
  const ui = await makeUi()
  await initial(ui)
  ui.state.serverToken = 'sha256:T2'
  await ui.click('准备冻结预览')
  const before = ui.state.prepareCount
  const b = ui.nodes().find(n => n.type === 'button' && n.children.flat(Infinity).join(' ') === '刷新来源并重新准备')
  const p1 = b.props.onClick(); const p2 = b.props.onClick()
  await Promise.all([p1, p2]); await ui.flush()
  rec('F1 two immediate clicks on the refresh action send exactly one prepare', ui.state.prepareCount === before + 1, { prepares: ui.state.prepareCount - before })
}

// G. a bare 读取任务来源 must not silently clear a server-driven stale (U4 preserved)
{
  const ui = await makeUi()
  await initial(ui); await ui.click('准备冻结预览'); await ui.tick()
  ui.state.serverToken = 'sha256:T2'; ui.state.sourceChanged = true
  await ui.click('确认创建并下发')                                 // 409
  await ui.click('读取任务来源')                                   // read-only refresh by hand
  rec('G1 a manual source read alone does not clear the server stale flag', ui.text().includes('预览已过期') && ui.disabled('确认创建并下发') === true, {})
}

// H. same-id retry of an unknown confirm is preserved (byte-identical body/id, one later request)
{
  const ui = await makeUi()
  await initial(ui); await ui.click('准备冻结预览'); await ui.tick()
  ui.state.confirmNetworkFail = true
  await ui.click('确认创建并下发')
  const pending = copy(ui.state.confirms.at(-1))
  const banner = ui.text().includes('存在未决请求') && ui.has('同 ID 原载荷重试')
  ui.state.confirmNetworkFail = false
  const countBefore = ui.state.confirmCount
  await ui.click('同 ID 原载荷重试')
  const retried = ui.state.confirms.at(-1)
  rec('H1 an unknown confirm keeps the handle and its same-id retry is byte-identical', banner && JSON.stringify(retried) === JSON.stringify(pending) && retried.requestId === pending.requestId && ui.state.confirmCount === countBefore + 1, { banner, same: JSON.stringify(retried) === JSON.stringify(pending) })
}

// I. normal (non-stale) prepare does not trigger an extra refresh (no over-refresh)
{
  const ui = await makeUi()
  await initial(ui)
  const reads0 = ui.state.readCount, source0 = ui.state.sourceCalls
  await ui.click('准备冻结预览')
  rec('I1 a normal prepare sends no extra p0-read/task-source', ui.state.readCount === reads0 && ui.state.sourceCalls === source0 && ui.state.prepareCount === 1, { reads: ui.state.readCount - reads0, sources: ui.state.sourceCalls - source0 })
}

// J. light regressions: explicit-only, two routes, control zero, three-layer wording
{
  const ui = await makeUi()
  await initial(ui); await ui.click('准备冻结预览')
  const bodies = ui.state.calls.map(c => JSON.stringify(c.body)).join('|')
  const urls = [...new Set(ui.state.calls.map(c => c.url))]
  rec('J1 explicit-only, two exact routes, zero control calls', !bodies.includes('inherit') && ui.state.controlCalls === 0 && urls.length === 2, { urls })
  rec('J2 full prompt visible, hostRequestModel null wording, supplier unknown, no verified', ui.text().includes('冻结正文') && ui.text().includes('尚无本次请求模型证据（hostRequestModel=null）') && ui.text().includes('供应商实际执行：未知') && !/verified|已生效/.test(ui.text()), {})
}

// K. the P3/U14 cleanup: when a CLIENT-side stale is reset, the old "绑定已变化" notice is cleared too
{
  const ui = await makeUi()
  await initial(ui); await ui.click('准备冻结预览'); await ui.tick()
  ui.state.snapshot = mkSnapshot('task-gen-2')
  await ui.setActive(false); await ui.setActive(true)
  const stale = ui.text().includes('绑定已变化') || ui.text().includes('预览已过期')
  ui.state.snapshot = mkSnapshot('task-gen-1')
  await ui.setActive(false); await ui.setActive(true)
  const noticeGone = !ui.text().includes('绑定已变化') && !ui.text().includes('预览已过期')
  const confirmUsable = await (async () => { await ui.tick(); return ui.disabled('确认创建并下发') === false })()
  rec('K1 a client-side stale clears together with its stale notice (U14 cleanup)', stale && noticeGone && confirmUsable, { stale, noticeGone, confirmUsable })
}

const failed = results.filter(r => !r.ok)
await writeFile(OUT, JSON.stringify({ probe: 'model-003 R3 ui (strict real-token stub)', at: new Date().toISOString(), results, failed: failed.map(f => f.id) }, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ total: results.length, failed: failed.map(f => f.id) }, null, 2))