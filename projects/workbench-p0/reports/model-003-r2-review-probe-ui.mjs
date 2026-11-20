// MODEL-003 R2 review probe B — does the page's own "重新准备冻结预览" recover in place?
// The stub below MODELS THE REAL_TOKEN RULE: prepare is rejected while
// expectedTaskVersionToken !== the server's current token (src/model-dispatch-api.js:28),
// and the server token only moves when the source really changes.
import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const OUT = 'D:/技术研发部/agent-team/projects/workbench-p0/reports/model-003-r2-review-probe-ui-utf8.txt'
const source = await readFile(PLUGIN + 'src/client.js', 'utf8')
const copy = x => JSON.parse(JSON.stringify(x))
const results = []
const rec = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }

const WS = 'fixture-root', ROOT = 'root-session-1'
const PROMPT_A = '冻结正文A\r\n中文|数据\n'
const CATALOG = {
  status: 'ready', groups: [{ id: 'localhost', models: [{ id: 'MiniMax-M3' }, { id: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }],
  allowedRoutes: [{ provider: 'localhost', model: 'MiniMax-M3' }, { provider: 'localhost', model: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }],
  binding: { workspaceId: WS, rootSessionId: ROOT }, price: 'unknown', supplierExecution: 'unknown', failures: [],
}
const mkSnapshot = (taskGen = 'task-gen-1') => ({
  binding: { workspaceKey: 'wk-1', revision: 1 },
  missions: [{
    slug: 'workbench-p0', missionIdentity: { missionId: 'mission-1', generation: 'mission-gen-1' }, identityStatus: 'registered',
    taskIdentities: [{ rawTaskId: 'MODEL-003', entityId: 'task-entity-A', generation: taskGen, identityStatus: 'registered' }],
    legacy: { metadata: { slug: 'workbench-p0', goal: 'g' }, tasks: [] },
  }],
  source: { system: 'legacy-cli' }, errors: [],
})

async function makeUi(options = {}) {
  const { storage = new Map() } = options
  const state = {
    snapshot: mkSnapshot(), serverToken: 'sha256:T1', sourceChanged: false,
    previewSeq: 0, prepareCount: 0, confirmCount: 0, statusCount: 0, controlCalls: 0,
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
      return { ok: true, status: 200, json: async () => ({ ok: true, contractVersion: 1, data: copy(state.snapshot) }) }
    }
    if (url !== '/api/agent-team/model-dispatch') { state.controlCalls++; throw new Error('control ' + url) }
    switch (body.action) {
      case 'catalog': return ok(CATALOG)
      case 'task-source': return ok({ taskVersionToken: state.serverToken, templateVersion: 'cli-worker-v1', sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: {} } })
      case 'prepare': {
        state.prepareCount++
        state.prepares.push(copy(body))
        // EXACT real rule: src/model-dispatch-api.js:28
        if (body.expectedTaskVersionToken !== state.serverToken) return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        state.previewSeq++
        return ok({
          previewId: 'preview-' + state.previewSeq, revision: 1, previewHash: 'preview-hash-' + state.previewSeq,
          selectionResolved: copy(body.choice.selection), selectionSource: 'explicit',
          taskVersionToken: state.serverToken, templateVersion: 'cli-worker-v1', templateHash: 'th-1',
          promptText: PROMPT_A, promptHash: 'ph-1',
          sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'h1' } },
          catalogHash: 'catalog-h', expiresAt: '2026-11-20T17:00:00+08:00',
          targetBinding: { workspaceId: WS, rootSessionId: ROOT, taskRef: copy(body.taskRef) },
        })
      }
      case 'confirm': {
        state.confirmCount++
        state.confirms.push(copy(body))
        // real rule: the frozen preview must still match the current source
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
  async function flush() { render(); for (let n = 0; n < 5; n++) { effects.splice(0).forEach(fn => fn()); await new Promise(r => setImmediate(r)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  const btn = label => nodes().find(n => n.type === 'button' && text(n) === label)
  await flush()
  return {
    state, text: () => text(tree), nodes,
    disabled: label => { const b = btn(label); return b ? b.props.disabled : null },
    has: label => !!btn(label),
    click: async label => { const b = btn(label); if (!b) throw new Error('missing button ' + label); await b.props.onClick(); await flush() },
    choose: async (p, m) => { const b = nodes().find(n => n.type === 'button' && n.props['aria-label'] === `选择模型 ${p}/${m}`); await b.props.onClick(); await flush() },
    tick: async () => { const b = nodes().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props.disabled); if (!b) throw new Error('no enabled checkbox'); b.props.onChange({ target: { checked: true } }); await flush() },
    setSnapshot: async s => { state.snapshot = s; await flush() },
    setActive: async v => { active = v; await flush() },
  }
}
const readAll = async ui => { await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源') }

// 1. confirm-side 409, then in-place re-prepare, exactly as the page instructs
{
  const ui = await makeUi()
  await readAll(ui); await ui.click('准备冻结预览'); await ui.tick()
  // the task source changes server-side
  ui.state.serverToken = 'sha256:T2'; ui.state.sourceChanged = true
  await ui.click('确认创建并下发')
  const staleAfterConfirm = ui.text().includes('预览已过期')
  const confirmDisabled = ui.disabled('确认创建并下发') === true
  const confirmCalls1 = ui.state.confirmCount
  rec('U1 confirm-side 409 marks the preview stale and blocks confirm', staleAfterConfirm && confirmDisabled && confirmCalls1 === 1, { staleAfterConfirm, confirmDisabled })
  const label = ui.has('重新准备冻结预览') ? '重新准备冻结预览' : '准备冻结预览'
  rec('U2 the page offers an in-place re-prepare action', ui.has('重新准备冻结预览'), { label })
  await ui.click(label)
  const prepareCalls = ui.state.prepareCount
  const stillStale = ui.text().includes('预览已过期') || ui.text().includes('绑定已变化')
  const confirmStillDisabled = ui.disabled('确认创建并下发') === true
  rec('U3 DEFECT: the in-place re-prepare re-sends the old token and is rejected again; the page stays stale', prepareCalls === 2 && stillStale && confirmStillDisabled && ui.state.confirmCount === 1, { prepareCalls, stillStale, confirmStillDisabled, tokenSent: ui.state.prepares[1]?.expectedTaskVersionToken })
  // the operator also re-reads the source, and only then the re-prepare succeeds
  await ui.click('读取任务来源')
  const staleSurvivesRefresh = ui.text().includes('预览已过期') || ui.text().includes('绑定已变化')
  rec('U4 a source re-read alone does not silently clear the server-driven stale flag', staleSurvivesRefresh && ui.disabled('确认创建并下发') === true, { staleSurvivesRefresh })
  await ui.click('重新准备冻结预览')
  const recovered = !ui.text().includes('预览已过期') && !ui.text().includes('绑定已变化')
  const newPreview = ui.state.previewSeq === 2 && ui.text().includes('preview-2') && !ui.text().includes('preview-1')
  rec('U5 re-prepare succeeds ONLY after the source refresh; stale clears and a NEW preview is frozen', recovered && newPreview && ui.state.prepareCount === 3, { recovered, newPreview, prepareCount: ui.state.prepareCount })
  await ui.tick(); await ui.click('确认创建并下发')
  const sent = ui.state.confirms.at(-1)
  rec('U6 the confirm uses the new preview id and a fresh confirm request id', sent.previewId === 'preview-2' && !ui.state.prepares.some(p => p.requestId === sent.requestId), { previewId: sent.previewId })
  rec('U7 the old preview never revives (it was replaced; only the new one is confirmable)', ui.state.confirms.length === 2 && ui.state.confirms[0].previewId === 'preview-1' && ui.state.confirms[1].previewId === 'preview-2', { confirmed: ui.state.confirms.map(c => c.previewId) })
}

// 2. prepare-side 409 (the author's R2-A path) under the same real token rule
{
  const ui = await makeUi()
  await readAll(ui)
  ui.state.serverToken = 'sha256:T2'          // source changed after the read
  await ui.click('准备冻结预览')               // first prepare carries T1 -> 409
  const stale = ui.text().includes('预览已过期')
  const label = ui.has('重新准备冻结预览') ? '重新准备冻结预览' : '准备冻结预览'
  await ui.click(label)                       // still carries T1 -> 409 again
  rec('U8 DEFECT: after a prepare 409 the in-place re-prepare also fails until the source is re-read', stale && ui.state.prepareCount === 2 && (ui.text().includes('预览已过期')), { stale, prepareCount: ui.state.prepareCount, tokenSent: ui.state.prepares[1]?.expectedTaskVersionToken })
  await ui.click('读取任务来源'); await ui.click('重新准备冻结预览')
  rec('U9 after the source refresh the prepare-side recovery completes', !ui.text().includes('预览已过期') && ui.state.prepareCount === 3, { prepareCount: ui.state.prepareCount })
}

// 3. binding change (client-side stale) then re-prepare under the real token rule.
// The binding change arrives through the page's own p0-read (view activation), so the
// data source token is still the old one - exactly the real sequence.
{
  const ui = await makeUi()
  await readAll(ui); await ui.click('准备冻结预览'); await ui.tick()
  ui.state.serverToken = 'sha256:T2'; ui.state.sourceChanged = true
  ui.state.snapshot = mkSnapshot('task-gen-2')
  await ui.setActive(false); await ui.setActive(true)
  const bindingStale = ui.text().includes('绑定已变化') || ui.text().includes('预览已过期')
  const confirmDisabled = ui.disabled('确认创建并下发') === true
  rec('U10 a binding change invalidates the preview and blocks confirm', bindingStale && confirmDisabled, { bindingStale, confirmDisabled })
  const label = ui.has('重新准备冻结预览') ? '重新准备冻结预览' : '准备冻结预览'
  await ui.click(label)
  const stillStale = ui.text().includes('绑定已变化') || ui.text().includes('预览已过期')
  rec('U11 DEFECT: the binding-change path also needs the source refresh before re-prepare can succeed', stillStale && ui.state.prepareCount === 2, { prepareCount: ui.state.prepareCount, tokenSent: ui.state.prepares[1]?.expectedTaskVersionToken })
  await ui.click('读取任务来源'); await ui.click('重新准备冻结预览')
  rec('U12 after the refresh the binding-change recovery completes with the new task generation', !ui.text().includes('预览已过期') && !ui.text().includes('绑定已变化') && ui.state.prepares[2]?.taskRef?.taskGeneration === 'task-gen-2', { gen: ui.state.prepares[2]?.taskRef?.taskGeneration })
}

// 4. client-side stale may be cleared when the identity matches the frozen preview again (author's claim),
// with the server source unchanged so the preview is still the valid one for that identity.
{
  const ui = await makeUi()
  await readAll(ui); await ui.click('准备冻结预览'); await ui.tick()
  ui.state.snapshot = mkSnapshot('task-gen-2')
  await ui.setActive(false); await ui.setActive(true)
  const stale1 = ui.text().includes('绑定已变化') || ui.text().includes('预览已过期')
  const blocked = ui.disabled('确认创建并下发') === true
  ui.state.snapshot = mkSnapshot('task-gen-1')
  await ui.setActive(false); await ui.setActive(true)
  const staleBannerGone = !ui.text().includes('预览已过期（SOURCE_OR_TEMPLATE_CHANGED）')
  const staleNoticeLeftBehind = ui.text().includes('绑定已变化')
  const confirmEnabledAfterTick = await (async () => { await ui.tick(); return ui.disabled('确认创建并下发') === false })()
  rec('U13 a client-side binding stale clears when the identity matches the frozen preview again', stale1 && blocked && staleBannerGone && confirmEnabledAfterTick, { stale1, blocked, staleBannerGone, confirmEnabledAfterTick, prepareCount: ui.state.prepareCount })
  rec('U14 observation: after the client-side stale is cleared the old "绑定已变化" notice text is still shown', staleNoticeLeftBehind, { staleNoticeLeftBehind })
}

const failed = results.filter(r => !r.ok)
await writeFile(OUT, JSON.stringify({ probe: 'model-003 R2 in-place re-prepare reachability vs real token rule', at: new Date().toISOString(), results, failed: failed.map(f => f.id) }, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ total: results.length, failed: failed.map(f => f.id) }, null, 2))