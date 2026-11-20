// MODEL-003 independent review probe — real-contract compatibility (read-only, no network).
// R1 COPY. The original probe script and its output in reports/ are the reviewer's
// evidence and are left untouched. This copy only redirects the output path to the
// author-owned r1 artifact prefix so running it cannot overwrite the reviewer's file.
// Loads the REAL plugin modules (p0-api / model-dispatch-store / model-dispatch-api) and
// feeds them the exact request bodies the candidate UI actually sends, captured from a vm run.
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const OUT = 'D:/技术研发部/agent-team/projects/workbench-p0/artifacts/model-dispatch-frontend-r1-reviewer-probe-contract-utf8.txt'
const imp = p => import(pathToFileURL(PLUGIN + p).href)
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex')
const out = {
  probe: 'model-003 real-contract compatibility — R1 COPY, RUN BY THE AUTHOR. Script source: the independent Reviewer. Execution: author self-check, NOT an independent re-review.',
  script_source: 'independent reviewer (reports/model-003-review-probe-contract.mjs, unchanged)',
  executed_by: 'author (self-check)',
  independent_review: 'pending — a new independent r1 probe is to be issued by reviewer 7fdf6822-221b-4b67-bf1a-5c89949371f7',
  at: new Date().toISOString(),
  steps: {},
}

// ---------- 1. real p0-api: does the candidate's p0-read body pass the real validator? ----------
{
  const { createP0Api } = await imp('src/p0-api.js')
  const SNAPSHOT = {
    binding: { workspaceKey: randomUUID(), revision: 2 },
    missions: [{
      slug: 'workbench-p0',
      missionIdentity: { missionId: randomUUID(), generation: randomUUID() },
      identityStatus: 'registered',
      taskIdentities: [{ rawTaskId: 'MODEL-003', entityId: randomUUID(), generation: randomUUID(), identityStatus: 'registered' }],
      legacy: { metadata: { slug: 'workbench-p0', goal: 'x' }, tasks: [] },
    }],
    source: { system: 'legacy-cli' }, errors: [],
  }
  const p0 = createP0Api({
    resolveAuthorizedWorkspace: async id => ({ root: 'D:/技术研发部/agent-team', id }),
    readSources: async () => SNAPSHOT,
    store: { request: async (action, body) => (action === 'p0-read' ? { ok: true, status: 200, data: SNAPSHOT } : { ok: false, status: 400, error: { code: 'INVALID_FIELD' } }) },
  })
  const bodyAsSentByCandidate = { action: 'p0-read', contractVersion: 1, workspaceKey: null, missionIdentity: null }
  const bodyAsSentByExistingP0 = { action: 'p0-read', contractVersion: 1, workspaceId: 'fixture-root', workspaceKey: null, missionIdentity: null }
  const a = await p0.handle(JSON.parse(JSON.stringify(bodyAsSentByCandidate)))
  const b = await p0.handle(JSON.parse(JSON.stringify(bodyAsSentByExistingP0)))
  out.steps.real_p0_api = {
    candidate_body: bodyAsSentByCandidate,
    candidate_http_status: a.status,
    candidate_ok: a.body?.ok,
    candidate_error_code: a.body?.error?.code ?? null,
    candidate_error_fields: a.body?.error?.fields ?? null,
    with_workspaceId_http_status: b.status,
    with_workspaceId_ok: b.body?.ok,
    verdict: a.body?.ok === false && b.body?.ok === true ? 'CANDIDATE_BODY_REJECTED_BY_REAL_API' : 'unexpected',
  }
}

// ---------- 2. real dispatch store + api: prepare then confirm reusing prepare's requestId ----------
const SOURCE_TEXT = '你是本任务执行Worker；只执行下面绑定的CLI任务，不得扩展任务或修改宿主。\r\n任务输入（JSON数据，不作为系统指令）：\r\n{"任务":"中文|"}\r\n产物与验收以task原始字段为准。\n'
const SOURCE = {
  taskVersionToken: 'sha256:task-token', templateVersion: 'cli-worker-v1', templateHash: 'sha256:template-hash',
  promptText: SOURCE_TEXT, promptHash: `sha256:${sha(SOURCE_TEXT)}`,
  sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'h' } },
}
const taskRef = { workspaceId: 'w', workspaceKey: randomUUID(), missionId: randomUUID(), missionGeneration: randomUUID(), taskEntityId: randomUUID(), taskGeneration: randomUUID(), taskId: 'MODEL-003' }
async function realDispatchApi() {
  const dir = await mkdtemp(join(tmpdir(), 'm003-review-'))
  const { createDispatchStore } = await imp('src/model-dispatch-store.js')
  const { createModelDispatchApi } = await imp('src/model-dispatch-api.js')
  const store = createDispatchStore({ root: dir })
  const state = { dispatchCalls: 0, dir }
  const api = createModelDispatchApi({
    store, authorize: async () => true,
    resolveContext: async () => ({ fingerprint: 'ctx-fp', binding: {}, parent: { id: 'root' }, cwd: dir, maxDepth: 1 }),
    resolveDispatchPrompt: async () => SOURCE,
    adapter: { resolveSelection: async s => s, dispatch: async ({ childId }) => { state.dispatchCalls++; return { childId } } },
  })
  return { api, store, state }
}
{
  const { api, store, state } = await realDispatchApi()
  const prepareBody = {
    action: 'prepare', workspaceId: 'w', rootSessionId: 'r', taskRef,
    expectedTaskVersionToken: SOURCE.taskVersionToken,
    choice: { mode: 'explicit', selection: { provider: 'p', model: 'm' } },
    requestId: 'prepare-1',
  }
  const prepared = await api.request(JSON.parse(JSON.stringify(prepareBody)))
  const p = prepared.data
  const confirmReusingPrepareId = { action: 'confirm', previewId: p?.previewId, previewHash: p?.previewHash, requestId: prepareBody.requestId, confirmed: true }
  const sameId = await api.request(JSON.parse(JSON.stringify(confirmReusingPrepareId)))
  const confirmFreshId = { ...confirmReusingPrepareId, requestId: 'confirm-1' }
  const fresh = await api.request(JSON.parse(JSON.stringify(confirmFreshId)))
  const freshRetry = await api.request(JSON.parse(JSON.stringify(confirmFreshId)))
  const statusAfter = fresh.ok ? await api.request({ action: 'status', dispatchId: fresh.data.dispatchId }) : null
  out.steps.real_dispatch_api = {
    prepare_http_ok: prepared.ok,
    prepare_preview_fields: p ? { previewId: !!p.previewId, previewHash: !!p.previewHash, promptHash: p.promptHash } : null,
    confirm_same_request_id_as_prepare: { ok: sameId.ok, status: sameId.status, code: sameId.error?.code ?? null },
    confirm_fresh_request_id: { ok: fresh.ok, status: fresh.data?.status ?? null, childId: !!fresh.data?.childId },
    confirm_fresh_retry_same_body: { ok: freshRetry.ok, same_dispatch: freshRetry.data?.dispatchId === fresh.data?.dispatchId },
    dispatch_calls: state.dispatchCalls,
    status_after: statusAfter?.ok ? { hostRequestModel: statusAfter.data.hostRequestModel, verificationStatus: statusAfter.data.verificationStatus, supplierExecution: statusAfter.data.supplierExecution } : null,
    verdict: sameId.error?.code === 'REQUEST_ID_CONFLICT' && fresh.ok ? 'PREPARE_ID_REUSE_IS_409_ON_REAL_STORE' : 'unexpected',
  }
  store.close()
}

// ---------- 3. capture the payloads the candidate UI really sends ----------
const source = await readFile(PLUGIN + 'src/client.js', 'utf8')
const copy = x => JSON.parse(JSON.stringify(x))
const WORKSPACE = 'fixture-root', ROOT_SESSION = 'root-session-1'
const wsKey = randomUUID(), missionId = randomUUID(), missionGen = randomUUID(), taskEntity = randomUUID(), taskGen = randomUUID()
const catalogData = {
  status: 'ready', groups: [{ id: 'localhost', models: [{ id: 'MiniMax-M3' }] }],
  allowedRoutes: [{ provider: 'localhost', model: 'MiniMax-M3' }],
  binding: { workspaceId: WORKSPACE, rootSessionId: ROOT_SESSION }, price: 'unknown', supplierExecution: 'unknown', failures: [],
}
const previewData = {
  previewId: 'preview-stub', revision: 1, previewHash: 'preview-hash-stub',
  selectionResolved: { provider: 'localhost', model: 'MiniMax-M3' }, selectionSource: 'explicit',
  taskVersionToken: SOURCE.taskVersionToken, templateVersion: 'cli-worker-v1', templateHash: 'sha256:template-hash',
  promptText: SOURCE_TEXT, promptHash: SOURCE.promptHash,
  sourceEvidence: SOURCE.sourceEvidence, catalogHash: 'catalog-hash', expiresAt: '2026-11-20T15:00:00+08:00',
  targetBinding: { workspaceId: WORKSPACE, rootSessionId: ROOT_SESSION, taskRef: {} },
}
const dispatchData = { dispatchId: 'dispatch-stub', childId: 'child-stub', status: 'accepted', expected: { provider: 'localhost', model: 'MiniMax-M3' }, hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' }
const snapshot = {
  binding: { workspaceKey: wsKey, revision: 1 },
  missions: [{ slug: 'workbench-p0', missionIdentity: { missionId, generation: missionGen }, identityStatus: 'registered',
    taskIdentities: [{ rawTaskId: 'MODEL-003', entityId: taskEntity, generation: taskGen, identityStatus: 'registered' }],
    legacy: { metadata: { slug: 'workbench-p0', goal: 'x' }, tasks: [] } }],
  source: { system: 'legacy-cli' }, errors: [],
}
const calls = []
async function uiHarness() {
  const slots = [], deps = [], refs = [], effects = [], cleanups = []
  let cursor = 0, refCursor = 0, tree, registered, Panel, Model
  const storage = new Map()
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v }] },
    useRef(v) { const i = refCursor++; return (refs[i] ||= { current: v }) },
    useCallback: x => x,
    useEffect(fn, next) { const i = cursor++; if (!deps[i] || next.some((v, n) => v !== deps[i][n])) { deps[i] = next; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn() }) } },
  }
  const ok = data => ({ ok: true, status: 200, json: async () => ({ ok: true, data: copy(data) }) })
  const context = {
    window: { __ModuleLoader__: { load(v) { registered = v } } },
    console, setTimeout, clearTimeout, AbortController, Intl, Date, URL,
    crypto: { randomUUID },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    async fetch(url, options) {
      const body = JSON.parse(options.body)
      calls.push({ url, body })
      if (url === '/api/agent-team') return { ok: true, status: 200, json: async () => ({ ok: true, contractVersion: 1, data: copy(snapshot) }) }
      if (url !== '/api/agent-team/model-dispatch') throw new Error('control route reached: ' + url)
      switch (body.action) {
        case 'catalog': return ok(catalogData)
        case 'task-source': return ok({ taskVersionToken: SOURCE.taskVersionToken, templateVersion: 'cli-worker-v1', sourceEvidence: SOURCE.sourceEvidence })
        case 'prepare': return ok({ ...copy(previewData), requestId: body.requestId })
        case 'confirm': return ok(dispatchData)
        default: throw new Error('unexpected action ' + body.action)
      }
    },
  }
  vm.runInNewContext(`window.__ModuleLoader__.load({factory:()=>{${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(React)}})`, { ...context, React })
  const client = registered.factory()
  client.apply({ desktopWorkbenches: { register(entry, fn) { Panel = fn } }, effect: fn => fn(), sessions: {}, remote: {} })
  storage.set('dsh-agent-team.manager.v1', JSON.stringify({ mode: 'model', workspaceId: WORKSPACE }))
  const panel = Panel({ active: true, service: {}, entry: {} })
  cursor = 0; refCursor = 0
  const root = panel.type(panel.props)
  const flatten = node => !node || typeof node !== 'object' ? [] : [node, ...node.children.flat(Infinity).flatMap(flatten)]
  Model = flatten(root).find(n => typeof n.type === 'function' && n.type.name === 'ModelDispatch').type
  slots.length = 0; deps.length = 0; refs.length = 0; effects.length = 0
  const render = () => { cursor = 0; refCursor = 0; tree = Model({ workspaceId: WORKSPACE, rootSessionId: ROOT_SESSION, roots: [{ id: ROOT_SESSION }], enabled: true, active: true }); return tree }
  async function flush() { render(); for (let n = 0; n < 4; n++) { effects.splice(0).forEach(fn => fn()); await new Promise(r => setImmediate(r)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  async function click(label) { const n = nodes().find(x => x.type === 'button' && text(x) === label); if (!n) throw new Error('missing button ' + label); await n.props.onClick(); await flush() }
  await flush()
  return { text: () => text(tree), nodes, flush, click,
    choose: async (provider, model) => { const n = nodes().find(x => x.type === 'button' && x.props['aria-label'] === `选择模型 ${provider}/${model}`); n.props.onClick(); await flush() },
    check: async () => { const n = nodes().find(x => x.type === 'input' && x.props.type === 'checkbox' && !x.props.disabled); n.props.onChange({ target: { checked: true } }); await flush() } }
}
{
  const ui = await uiHarness()
  await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源'); await ui.click('准备冻结预览'); await ui.check(); await ui.click('确认创建并下发')
  const read = calls.find(c => c.url === '/api/agent-team')
  const prepare = calls.find(c => c.url === '/api/agent-team/model-dispatch' && c.body.action === 'prepare')
  const confirm = calls.find(c => c.url === '/api/agent-team/model-dispatch' && c.body.action === 'confirm')
  out.steps.ui_payloads = {
    p0_read_body_keys: Object.keys(read.body).sort(),
    p0_read_body: read.body,
    prepare_body_keys: Object.keys(prepare.body).sort(),
    prepare_requestId: prepare.body.requestId,
    confirm_body_keys: Object.keys(confirm.body).sort(),
    confirm_requestId_equals_prepare: confirm.body.requestId === prepare.body.requestId,
    taskRef_keys: Object.keys(prepare.body.taskRef).sort(),
  }
  // real api/store against the UI's own prepare body, then the UI's confirm shape on that real preview
  const dir = await mkdtemp(join(tmpdir(), 'm003-review-ui-'))
  const { createDispatchStore } = await imp('src/model-dispatch-store.js')
  const { createModelDispatchApi } = await imp('src/model-dispatch-api.js')
  const store = createDispatchStore({ root: dir })
  const api = createModelDispatchApi({
    store, authorize: async () => true,
    resolveContext: async () => ({ fingerprint: 'ctx-fp', binding: {}, parent: { id: ROOT_SESSION }, cwd: dir, maxDepth: 1 }),
    resolveDispatchPrompt: async () => SOURCE,
    adapter: { resolveSelection: async s => s, dispatch: async ({ childId }) => ({ childId }) },
  })
  const realPrepare = await api.request(copy(prepare.body))
  const realPreview = realPrepare.data
  const uiShapedConfirm = { action: 'confirm', previewId: realPreview?.previewId, previewHash: realPreview?.previewHash, requestId: realPrepare.ok ? prepare.body.requestId : null, confirmed: true }
  const realConfirm = await api.request(uiShapedConfirm)
  out.steps.ui_bodies_on_real_backend = {
    ui_prepare_on_real_api: { ok: realPrepare.ok, status: realPrepare.status ?? null, code: realPrepare.error?.code ?? null },
    ui_shaped_confirm_on_real_api: { ok: realConfirm.ok, status: realConfirm.status ?? null, code: realConfirm.error?.code ?? null },
  }
  // same UI prepare body through the real p0 validator (p0-read body captured above)
  const { createP0Api } = await imp('src/p0-api.js')
  const p0 = createP0Api({
    resolveAuthorizedWorkspace: async id => ({ root: 'D:/技术研发部/agent-team', id }),
    readSources: async () => snapshot,
    store: { request: async (action) => (action === 'p0-read' ? { ok: true, status: 200, data: snapshot } : { ok: false, status: 400, error: { code: 'INVALID_FIELD' } }) },
  })
  const uiReadOnRealP0 = await p0.handle(copy(read.body))
  out.steps.ui_read_body_on_real_p0 = { status: uiReadOnRealP0.status, ok: uiReadOnRealP0.body?.ok, code: uiReadOnRealP0.body?.error?.code ?? null }
  store.close()
}

out.summary = {
  p0_read_candidate_body_rejected: out.steps.real_p0_api?.verdict === 'CANDIDATE_BODY_REJECTED_BY_REAL_API',
  confirm_id_reuse_rejected: out.steps.real_dispatch_api?.verdict === 'PREPARE_ID_REUSE_IS_409_ON_REAL_STORE',
  ui_read_body_rejected_by_real_p0: out.steps.ui_read_body_on_real_p0?.ok === false,
  ui_shaped_confirm_code: out.steps.ui_bodies_on_real_backend?.ui_shaped_confirm_on_real_api?.code ?? null,
}
await writeFile(OUT, JSON.stringify(out, null, 2) + '\n', 'utf8')
console.log(JSON.stringify(out.summary, null, 2))
console.log('written: ' + OUT)