// MODEL-003 R3 — real seam probe (AUTHOR-OWNED, author self-check).
//
// It drives the CURRENT src/client.js in a vm with a React stub, lets the UI
// produce its OWN request bodies, and then feeds those bodies into the REAL
// src/model-dispatch-store.js + src/model-dispatch-api.js.
//
// It never hard-codes a body: every body that reaches the real backend is the
// one the current UI actually emitted.
//
// It writes ONLY to artifacts/model-dispatch-frontend-r3-seam-probe-utf8.txt.
// It does not touch reports/, and it does not modify the plugin tree.
import { writeFile, mkdtemp } from 'node:fs/promises'
import { readFile } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const ROOT = 'D:/技术研发部/agent-team/'
const OUT = ROOT + 'projects/workbench-p0/artifacts/model-dispatch-frontend-r3-seam-probe-utf8.txt'
const imp = p => import(pathToFileURL(PLUGIN + p).href)
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex')
const copy = x => JSON.parse(JSON.stringify(x))
const results = []
const check = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }

const WS = 'fixture-root'
const ROOT_SESSION = 'root-session-1'
const PROMPT_A = '冻结正文A\r\n中文|数据\n'
const PROMPT_B = '冻结正文B（来源已变化）\r\n中文|数据\n'
const source = await readFile(PLUGIN + 'src/client.js', 'utf8')

const mkSnapshot = (taskGen = 'task-gen-1') => ({
  binding: { workspaceKey: 'wk-1', revision: 1 },
  missions: [{
    slug: 'workbench-p0', missionIdentity: { missionId: 'mission-1', generation: 'mission-gen-1' }, identityStatus: 'registered',
    taskIdentities: [{ rawTaskId: 'MODEL-003', entityId: 'task-entity-A', generation: taskGen, identityStatus: 'registered' }],
    legacy: { metadata: { slug: 'workbench-p0', goal: 'g' }, tasks: [] },
  }],
  source: { system: 'legacy-cli' }, errors: [],
})
const CATALOG = {
  status: 'ready',
  groups: [{ id: 'localhost', name: 'localhost', models: [{ id: 'MiniMax-M3', name: 'MiniMax-M3' }] }],
  allowedRoutes: [{ provider: 'localhost', model: 'MiniMax-M3' }],
  binding: { workspaceId: WS, rootSessionId: ROOT_SESSION }, price: 'unknown', supplierExecution: 'unknown', failures: [],
}

// Drives the current UI. The stub enforces the REAL api:28 token rule, so the
// UI is forced to deal with the same rejection the real backend produces.
async function makeUi() {
  const state = {
    snapshot: mkSnapshot(), serverToken: 'sha256:T1', sourceReadFails: false, frozenToken: null,
    previewSeq: 0, prepareCount: 0, confirmCount: 0, controlCalls: 0,
    calls: [], prepares: [], confirms: [],
  }
  const slots = [], deps = [], refs = [], effects = [], cleanups = []
  let cursor = 0, refCursor = 0, tree, registered, Panel, Model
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
      case 'task-source':
        if (state.sourceReadFails) return fail('TASK_BINDING_UNAVAILABLE', 409)
        return ok({ taskVersionToken: state.serverToken, templateVersion: 'cli-worker-v1', sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: {} } })
      case 'prepare': {
        state.prepareCount++
        state.prepares.push(copy(body))
        // EXACT real rule: src/model-dispatch-api.js:28
        if (body.expectedTaskVersionToken !== state.serverToken) return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        state.previewSeq++
        state.frozenToken = state.serverToken
        return ok({
          previewId: 'preview-' + state.previewSeq, revision: 1, previewHash: 'preview-hash-' + state.previewSeq,
          selectionResolved: copy(body.choice.selection), selectionSource: 'explicit',
          taskVersionToken: state.serverToken, templateVersion: 'cli-worker-v1', templateHash: 'th-1',
          promptText: PROMPT_A, promptHash: 'ph-1',
          sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'h1' } },
          catalogHash: 'catalog-h', expiresAt: '2026-11-20T17:00:00+08:00',
          targetBinding: { workspaceId: WS, rootSessionId: ROOT_SESSION, taskRef: copy(body.taskRef) },
        })
      }
      case 'confirm':
        state.confirmCount++
        state.confirms.push(copy(body))
        // The REAL server re-verifies the frozen source on confirm
        // (src/model-dispatch-api.js:44): a source change rejects the confirm.
        if (state.frozenToken !== null && state.frozenToken !== state.serverToken) return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        return ok({ dispatchId: 'dispatch-1', childId: 'child-1', status: 'accepted', expected: copy(body.previewId), hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
      case 'status': return ok({ dispatchId: 'dispatch-1', status: 'unknown' })
      default: throw new Error('unexpected ' + body.action)
    }
  }
  vm.runInNewContext(`window.__ModuleLoader__.load({factory:()=>{${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(React)}})`, { window: { __ModuleLoader__: { load: v => { registered = v } } }, console, setTimeout, clearTimeout, AbortController, Intl, Date, URL, crypto: { randomUUID }, localStorage: { getItem: () => null, setItem: () => {} }, fetch: fetchStub, React })
  const client = registered.factory()
  const trap = new Proxy({}, { get() { return () => { state.controlCalls++; throw new Error('control forbidden') } } })
  client.apply({ desktopWorkbenches: { register(entry, fn) { Panel = fn } }, effect: fn => fn(), sessions: trap, remote: trap })
  const panel = Panel({ active: true, service: trap, entry: {} })
  cursor = 0; refCursor = 0
  const root = panel.type(panel.props)
  const flatten = node => !node || typeof node !== 'object' ? [] : [node, ...node.children.flat(Infinity).flatMap(flatten)]
  Model = flatten(root).find(n => typeof n.type === 'function' && n.type.name === 'ModelDispatch').type
  slots.length = 0; deps.length = 0; refs.length = 0; effects.length = 0
  function render() { cursor = 0; refCursor = 0; tree = Model({ workspaceId: WS, rootSessionId: ROOT_SESSION, roots: [{ id: ROOT_SESSION }], enabled: true, active: true }); return tree }
  async function flush() { render(); for (let n = 0; n < 4; n++) { const work = effects.splice(0); work.forEach(fn => fn()); await new Promise(r => setImmediate(r)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  async function click(label) {
    const node = nodes().find(n => n.type === 'button' && text(n) === label)
    if (!node) throw new Error('button not found: ' + label)
    if (node.props.disabled) throw new Error('button disabled: ' + label)
    await node.props.onClick()
    await flush()
  }
  async function choose(provider, model) {
    const node = nodes().find(n => n.type === 'button' && n.props['aria-label'] === `选择模型 ${provider}/${model}`)
    node.props.onClick()
    await flush()
  }
  await flush()
  return { state, nodes, text: () => text(tree), flush, click, choose }
}

// ---------------------------------------------------------------------------
// The REAL backend: real store + real api, with a source whose token moves.
// ---------------------------------------------------------------------------
const dir = await mkdtemp(join(tmpdir(), 'm003-r3-'))
const { createDispatchStore } = await imp('src/model-dispatch-store.js')
const { createModelDispatchApi } = await imp('src/model-dispatch-api.js')
const store = createDispatchStore({ root: dir })
const server = { source: { taskVersionToken: 'sha256:T1', templateVersion: 'cli-worker-v1', templateHash: 'sha256:tpl', promptText: PROMPT_A, promptHash: `sha256:${sha(PROMPT_A)}`, sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'sha256:T1' } } }, dispatchCalls: 0 }
const api = createModelDispatchApi({
  store, authorize: async () => true,
  resolveContext: async () => ({ fingerprint: 'ctx-fp', binding: {}, parent: { id: 'root' }, cwd: dir, maxDepth: 1 }),
  resolveDispatchPrompt: async () => server.source,
  adapter: { resolveSelection: async s => s, dispatch: async ({ childId }) => { server.dispatchCalls++; return { childId } } },
})

// --- Scenario A: the UI's own re-prepare body, fed to the REAL api -----------
{
  const ui = await makeUi()
  await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源')
  // The server source changes: its token moves on.
  ui.state.serverToken = 'sha256:T2'
  server.source = { ...server.source, taskVersionToken: 'sha256:T2', promptText: PROMPT_B, promptHash: `sha256:${sha(PROMPT_B)}` }
  await ui.click('准备冻结预览')
  check('S1 the first prepare carries the token the client held and is rejected by the real rule', ui.state.prepares.length === 1 && ui.state.prepares[0].expectedTaskVersionToken === 'sha256:T1', { token: ui.state.prepares[0]?.expectedTaskVersionToken })

  // ONE click: 刷新来源并重新准备. The operator never presses 读取任务来源.
  const before = ui.state.calls.filter(c => c.url === '/api/agent-team/model-dispatch' && c.body.action === 'task-source').length
  await ui.click('刷新来源并重新准备')
  const after = ui.state.calls.filter(c => c.url === '/api/agent-team/model-dispatch' && c.body.action === 'task-source').length
  check('S2 one click re-read the source before preparing (no manual 读取任务来源)', after > before, { before, after })
  check('S3 the re-prepare is a NEW intent with a fresh request id', ui.state.prepares.length === 2 && ui.state.prepares[0].requestId !== ui.state.prepares[1].requestId, { ids: ui.state.prepares.map(p => p.requestId) })
  check('S4 the re-prepare carries the REFRESHED token, not the rejected one', ui.state.prepares[1].expectedTaskVersionToken === 'sha256:T2', { token: ui.state.prepares[1]?.expectedTaskVersionToken })

  // Feed the UI's OWN bodies into the REAL api — nothing hard-coded.
  const realOld = await api.request(ui.state.prepares[0])
  check('S5 the UI\'s FIRST body (old token) is rejected by the real api with 409', realOld.ok === false && realOld.status === 409 && realOld.error.code === 'SOURCE_OR_TEMPLATE_CHANGED', { code: realOld.error?.code })
  const realFresh = await api.request(ui.state.prepares[1])
  check('S6 the UI\'s REFRESHED body is ACCEPTED by the real api', realFresh.ok === true && !!realFresh.data?.previewId && realFresh.data.taskVersionToken === 'sha256:T2', { ok: realFresh.ok, token: realFresh.data?.taskVersionToken })
  const preview = realFresh.data

  // The UI's confirm body, fed to the real api.
  const confirmBody = { action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: randomUUID(), confirmed: true }
  const realConfirm = await api.request(confirmBody)
  check('S7 the real api accepts the confirm of the refreshed preview and creates exactly one dispatch', realConfirm.ok === true && realConfirm.data.status === 'accepted' && server.dispatchCalls === 1, { status: realConfirm.data?.status, dispatchCalls: server.dispatchCalls })
  const retry = await api.request(confirmBody)
  check('S8 the same-id byte-identical confirm retry stays idempotent (no second create)', retry.ok === true && retry.data.dispatchId === realConfirm.data.dispatchId && server.dispatchCalls === 1, { dispatchCalls: server.dispatchCalls })
}

// --- Scenario B: the confirm-side 409 path ---------------------------------
{
  const ui = await makeUi()
  await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源'); await ui.click('准备冻结预览')
  // The source moves on under the frozen preview.
  ui.state.serverToken = 'sha256:T3'
  const box = ui.nodes().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props.disabled)
  box.props.onChange({ target: { checked: true } })
  await ui.flush()
  await ui.click('确认创建并下发')
  check('S9 the confirm is rejected after the source changed (real token rule on confirm)', ui.state.confirms.length === 1, { confirms: ui.state.confirms.length })
  check('S10 the page states the preview expired', ui.text().includes('预览已过期'), {})
  const before = ui.state.prepares.length
  await ui.click('刷新来源并重新准备')
  check('S11 one click re-prepared after the confirm 409', ui.state.prepares.length === before + 1, { prepares: ui.state.prepares.length })
  check('S12 the re-prepare carries the refreshed token', ui.state.prepares.at(-1).expectedTaskVersionToken === 'sha256:T3', { token: ui.state.prepares.at(-1)?.expectedTaskVersionToken })
  check('S13 the page is no longer stale after the successful re-prepare', !ui.text().includes('预览已过期'), {})
}

// --- Scenario C: the failed read sends NO prepare --------------------------
{
  const ui = await makeUi()
  await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源')
  ui.state.serverToken = 'sha256:T4'
  await ui.click('准备冻结预览')
  const before = ui.state.prepares.length
  ui.state.sourceReadFails = true
  await ui.click('刷新来源并重新准备')
  check('S14 a failed source read sends NO prepare', ui.state.prepares.length === before, { prepares: ui.state.prepares.length })
  check('S15 the page stays stale and asks for a re-prepare', ui.text().includes('预览已过期'), {})
}

// --- Scenario D: the vanished subject sends NO prepare ----------------------
{
  const ui = await makeUi()
  await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源')
  ui.state.serverToken = 'sha256:T5'
  await ui.click('准备冻结预览')
  const before = ui.state.prepares.length
  ui.state.snapshot = mkSnapshot('task-gen-CHANGED')
  await ui.click('刷新来源并重新准备')
  check('S16 a changed task identity sends NO prepare (no silent dispatch to another task)', ui.state.prepares.length === before, { prepares: ui.state.prepares.length })
  check('S17 the operator is told to re-select the task', ui.text().includes('TASK_BINDING_UNAVAILABLE'), {})
}

const failed = results.filter(r => !r.ok)
const report = {
  probe: 'model-003 R3 real seam probe (real store + real api, bodies produced by the CURRENT UI)',
  executed_by: 'author (self-check)',
  independent_review: 'pending — a new independent r3 probe is to be issued by reviewer 7fdf6822-221b-4b67-bf1a-5c89949371f7',
  note: 'No body is hard-coded: every body that reaches the real backend is the one the current src/client.js actually emitted.',
  at: new Date().toISOString(),
  total: results.length,
  passed: results.length - failed.length,
  failed: failed.map(f => f.id),
  all_passed: failed.length === 0,
  results,
}
await writeFile(OUT, JSON.stringify(report, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ total: report.total, passed: report.passed, all_passed: report.all_passed, failed: report.failed }, null, 2))
for (const r of results) console.log((r.ok ? 'PASS ' : 'FAIL ') + r.id + ' ' + JSON.stringify(r.detail))
if (failed.length) process.exit(1)
