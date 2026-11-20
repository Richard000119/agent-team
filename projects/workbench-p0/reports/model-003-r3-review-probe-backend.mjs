// MODEL-003 R3 review probe — the UI's own captured bodies (pre-refresh and post-refresh)
// replayed into the REAL store/api, with a source resolver whose token has moved.
import { readFile, writeFile, mkdtemp } from 'node:fs/promises'
import { pathToFileURL } from 'node:url'
import { createHash, randomUUID } from 'node:crypto'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import vm from 'node:vm'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const OUT = 'D:/技术研发部/agent-team/projects/workbench-p0/reports/model-003-r3-review-probe-backend-utf8.txt'
const imp = p => import(pathToFileURL(PLUGIN + p).href)
const sha = s => createHash('sha256').update(Buffer.from(s, 'utf8')).digest('hex')
const results = []
const rec = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }

const PROMPT_B = '来源变更后的冻结正文\r\n中文|数据\n'
const SOURCE = {
  taskVersionToken: 'sha256:T2', templateVersion: 'cli-worker-v1', templateHash: 'sha256:tpl',
  promptText: PROMPT_B, promptHash: `sha256:${sha(PROMPT_B)}`,
  sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'h2' } },
}

// ---------- 1. capture the UI's own bodies ----------
const source = await readFile(PLUGIN + 'src/client.js', 'utf8')
const copy = x => JSON.parse(JSON.stringify(x))
const WS = 'fixture-root', ROOT = 'root-session-1'
const calls = []
const state = { token: 'sha256:T1', previewSeq: 0 }
const snapshot = {
  binding: { workspaceKey: randomUUID(), revision: 1 },
  missions: [{ slug: 'workbench-p0', missionIdentity: { missionId: randomUUID(), generation: randomUUID() }, identityStatus: 'registered', taskIdentities: [{ rawTaskId: 'MODEL-003', entityId: randomUUID(), generation: randomUUID(), identityStatus: 'registered' }], legacy: { metadata: { slug: 'workbench-p0', goal: 'g' }, tasks: [] } }],
  source: { system: 'legacy-cli' }, errors: [],
}
const catalog = {
  status: 'ready', groups: [{ id: 'localhost', models: [{ id: 'MiniMax-M3' }] }], allowedRoutes: [{ provider: 'localhost', model: 'MiniMax-M3' }],
  binding: { workspaceId: WS, rootSessionId: ROOT }, price: 'unknown', supplierExecution: 'unknown', failures: [],
}
async function capture() {
  const slots = [], deps = [], refs = [], effects = [], cleanups = []
  let cursor = 0, refCursor = 0, tree, registered, Panel, Model
  const storage = new Map()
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
  const context = {
    window: { __ModuleLoader__: { load(v) { registered = v } } },
    console, setTimeout, clearTimeout, AbortController, Intl, Date, URL,
    crypto: { randomUUID },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    async fetch(url, opts) {
      const body = JSON.parse(opts.body)
      calls.push({ url, body })
      if (url === '/api/agent-team') return { ok: true, status: 200, json: async () => ({ ok: true, contractVersion: 1, data: copy(snapshot) }) }
      if (url !== '/api/agent-team/model-dispatch') throw new Error('control route')
      switch (body.action) {
        case 'catalog': return ok(catalog)
        case 'task-source': return ok({ taskVersionToken: state.token, templateVersion: 'cli-worker-v1', sourceEvidence: SOURCE.sourceEvidence })
        case 'prepare': {
          if (body.expectedTaskVersionToken !== state.token) return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
          state.previewSeq++
          return ok({
            previewId: 'stub-preview-' + state.previewSeq, revision: 1, previewHash: 'stub-hash-' + state.previewSeq,
            selectionResolved: copy(body.choice.selection), selectionSource: 'explicit',
            taskVersionToken: state.token, templateVersion: 'cli-worker-v1', templateHash: 'th', promptText: PROMPT_B, promptHash: 'ph',
            sourceEvidence: SOURCE.sourceEvidence, catalogHash: 'catalog-h', expiresAt: '2026-11-20T19:00:00+08:00',
            targetBinding: { workspaceId: WS, rootSessionId: ROOT, taskRef: copy(body.taskRef) },
          })
        }
        case 'confirm': return ok({ dispatchId: 'stub-dispatch', childId: 'stub-child', status: 'accepted', expected: { provider: 'localhost', model: 'MiniMax-M3' }, hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
        case 'status': return ok({ dispatchId: body.dispatchId, status: 'unknown', hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
        default: throw new Error('unexpected ' + body.action)
      }
    },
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
  const render = () => { cursor = 0; refCursor = 0; tree = Model({ workspaceId: WS, rootSessionId: ROOT, roots: [{ id: ROOT }], enabled: true, active: true }) }
  async function flush() { render(); for (let n = 0; n < 6; n++) { effects.splice(0).forEach(fn => fn()); await new Promise(r => setImmediate(r)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  const click = async label => { const b = nodes().find(n => n.type === 'button' && text(n) === label); if (!b) throw new Error('missing ' + label); await b.props.onClick(); await flush() }
  await flush()
  await click('读取模型目录')
  const route = nodes().find(n => n.type === 'button' && n.props['aria-label'] === '选择模型 localhost/MiniMax-M3')
  await route.props.onClick(); await flush()
  await click('读取任务来源')
  state.token = 'sha256:T2'                      // the source moves after the read
  await click('准备冻结预览')                     // rejected (old token)
  await click('刷新来源并重新准备')                // read-first refresh + one prepare (fresh token)
  const box = nodes().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props.disabled)
  box.props.onChange({ target: { checked: true } }); await flush()
  await click('确认创建并下发')
}
await capture()
const prepareBodies = calls.filter(c => c.body.action === 'prepare').map(c => c.body)
const confirmBody = calls.find(c => c.body.action === 'confirm')?.body
const tokenSources = calls.filter(c => c.body.action === 'task-source').map(c => c.body)

// ---------- 2. replay the captured bodies into the REAL store/api ----------
const dir = await mkdtemp(join(tmpdir(), 'm003-r3-'))
const { createDispatchStore } = await imp('src/model-dispatch-store.js')
const { createModelDispatchApi } = await imp('src/model-dispatch-api.js')
const store = createDispatchStore({ root: dir })
const state2 = { dispatchCalls: 0 }
const api = createModelDispatchApi({
  store, authorize: async () => true,
  resolveContext: async () => ({ fingerprint: 'ctx-fp', binding: {}, parent: { id: ROOT }, cwd: dir, maxDepth: 1 }),
  resolveDispatchPrompt: async () => SOURCE,
  adapter: { resolveSelection: async s => s, dispatch: async ({ childId }) => { state2.dispatchCalls++; return { childId } } },
})
rec('C1 the UI sent two prepares: the stale-token one first, then the refreshed one',
  prepareBodies.length === 2 && prepareBodies[0].expectedTaskVersionToken === 'sha256:T1' && prepareBodies[1].expectedTaskVersionToken === 'sha256:T2',
  prepareBodies.map(p => p.expectedTaskVersionToken))
rec('C2 the refreshed prepare used a fresh request id', prepareBodies[1].requestId !== prepareBodies[0].requestId, { first: prepareBodies[0].requestId, second: prepareBodies[1].requestId })
rec('C3 the refresh read the source itself (task-source was called twice)', tokenSources.length === 2, { taskSourceCalls: tokenSources.length })

const staleBody = await api.request(copy(prepareBodies[0]))
rec('R1 the UI stale-token prepare body is REJECTED by the real api (409 SOURCE_OR_TEMPLATE_CHANGED)', staleBody.ok === false && staleBody.status === 409 && staleBody.error.code === 'SOURCE_OR_TEMPLATE_CHANGED', { code: staleBody.error?.code })
const freshBody = await api.request(copy(prepareBodies[1]))
const p = freshBody.data
rec('R2 the UI refreshed prepare body is ACCEPTED by the real api', freshBody.ok === true && !!p?.previewId && p.taskVersionToken === 'sha256:T2', { ok: freshBody.ok, token: p?.taskVersionToken })

const realConfirm = { action: 'confirm', previewId: p.previewId, previewHash: p.previewHash, requestId: confirmBody.requestId, confirmed: true }
const confirmed = await api.request(copy(realConfirm))
rec('R3 the UI-shaped confirm on the refreshed preview is accepted and creates exactly one dispatch', confirmed.ok === true && confirmed.data.status === 'accepted' && state2.dispatchCalls === 1, { status: confirmed.data?.status, dispatchCalls: state2.dispatchCalls })
const retry = await api.request(copy(realConfirm))
rec('R4 a same-id byte-identical confirm retry stays idempotent', retry.ok && retry.data.dispatchId === confirmed.data.dispatchId && state2.dispatchCalls === 1, { dispatchCalls: state2.dispatchCalls })
const secondIntent = await api.request({ ...copy(realConfirm), requestId: randomUUID() })
rec('R5 a second confirm intent returns the same dispatch and creates nothing', secondIntent.ok && secondIntent.data.dispatchId === confirmed.data.dispatchId && state2.dispatchCalls === 1, { dispatchCalls: state2.dispatchCalls })
const status = await api.request({ action: 'status', dispatchId: confirmed.data.dispatchId })
rec('R6 status keeps hostRequestModel=null / verificationStatus=unavailable / supplierExecution=unknown', status.ok && status.data.hostRequestModel === null && status.data.verificationStatus === 'unavailable' && status.data.supplierExecution === 'unknown', status.data)
store.close()

const failed = results.filter(r => !r.ok)
await writeFile(OUT, JSON.stringify({ probe: 'model-003 R3 captured UI bodies -> real backend', at: new Date().toISOString(), results, failed: failed.map(f => f.id) }, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ total: results.length, failed: failed.map(f => f.id), dispatchCalls: state2.dispatchCalls }, null, 2))