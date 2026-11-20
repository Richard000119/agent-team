// MODEL-003 independent review probe — adversarial UI sequences (vm + React substitute).
// R1 COPY. The original probe script and its output in reports/ are the reviewer's
// evidence and are left untouched. This copy only redirects the output path to the
// author-owned r1 artifact prefix so running it cannot overwrite the reviewer's file.
// Self-authored sequences; the vm/React-hook substitute technique is shared with the existing
// P0 harness, but every assertion and every server stub below is written for this review.
import { readFile, writeFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'

const PLUGIN = 'D:/技术研发部/agent-team/plugin/dsh-agent-team/'
const OUT = 'D:/技术研发部/agent-team/projects/workbench-p0/artifacts/model-dispatch-frontend-r1-reviewer-probe-ui-utf8.txt'
const source = await readFile(PLUGIN + 'src/client.js', 'utf8')
const copy = x => JSON.parse(JSON.stringify(x))
const WORKSPACE = 'fixture-root', ROOT = 'root-session-1'
const results = []
const rec = (id, ok, detail) => { results.push({ id, ok, detail }); return ok }

function snapshotFor(tasks, { binding = true, missionStatus = 'registered' } = {}) {
  return {
    binding: binding ? { workspaceKey: 'wk-1', revision: 1 } : null,
    missions: [{ slug: 'workbench-p0', missionIdentity: { missionId: 'mission-1', generation: 'mission-gen-1' }, identityStatus: missionStatus, taskIdentities: tasks,
      legacy: { metadata: { slug: 'workbench-p0', goal: 'g' }, tasks: [] } }],
    source: { system: 'legacy-cli' }, errors: [],
  }
}
const TASK_A = { rawTaskId: 'MODEL-003', entityId: 'task-entity-A', generation: 'task-gen-1', identityStatus: 'registered' }
const TASK_B = { rawTaskId: 'MODEL-004', entityId: 'task-entity-B', generation: 'task-gen-2', identityStatus: 'registered' }

const PROMPT = '冻结正文第一行\r\n中文 | 数据\n尾行\n'
const catalogData = {
  status: 'ready', groups: [{ id: 'localhost', models: [{ id: 'MiniMax-M3' }, { id: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } }] }],
  allowedRoutes: [
    { provider: 'localhost', model: 'MiniMax-M3' },
    { provider: 'localhost', model: 'deepseek-v4.1-flash', reasoning: { efforts: [{ id: 'low' }, { id: 'high' }] } },
  ],
  binding: { workspaceId: WORKSPACE, rootSessionId: ROOT }, price: 'unknown', supplierExecution: 'unknown', failures: [],
}
const previewFor = n => ({
  previewId: 'preview-' + n, revision: 1, previewHash: 'preview-hash-' + n,
  selectionResolved: { provider: 'localhost', model: 'MiniMax-M3' }, selectionSource: 'explicit',
  taskVersionToken: 'token-' + n, templateVersion: 'cli-worker-v1', templateHash: 'th-' + n,
  promptText: PROMPT, promptHash: 'ph-' + n,
  sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: { 'projects/workbench-p0/tasks.json': 'h1', 'projects/workbench-p0/goal.md': 'h2' } },
  catalogHash: 'catalog-h', expiresAt: '2026-11-20T15:00:00+08:00',
  targetBinding: { workspaceId: WORKSPACE, rootSessionId: ROOT, taskRef: {} },
})

async function makeUi(initial = {}) {
  const state = {
    snapshot: initial.snapshot ?? snapshotFor([TASK_A]),
    prepare: 'ok',          // ok | network | changed | choice | pending-source
    confirm: 'accepted',    // accepted | unknown | network | changed | pending | owner
    catalog: 'ready',       // ready | disabled | services | owner
    prepareCount: 0, confirmCount: 0, statusCount: 0, controlCalls: 0, calls: [],
    selections: [],        // recorded choice.selection per prepare
    confirms: [],          // recorded confirm bodies
    statusIds: [],
  }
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
  const fail = (code, status, extra) => ({ ok: false, status, json: async () => ({ ok: false, error: { code, message: 'rejected', ...(extra || {}) } }) })
  const fetchStub = async (url, options) => {
    const body = JSON.parse(options.body)
    state.calls.push({ url, body })
    if (url === '/api/agent-team') return { ok: true, status: 200, json: async () => ({ ok: true, contractVersion: 1, data: copy(state.snapshot) }) }
    if (url !== '/api/agent-team/model-dispatch') { state.controlCalls++; throw new Error('control call: ' + url) }
    switch (body.action) {
      case 'catalog':
        if (state.catalog === 'disabled') return fail('DISPATCH_DISABLED', 503)
        if (state.catalog === 'services') return fail('MODEL_SERVICES_UNAVAILABLE', 503)
        if (state.catalog === 'owner') return fail('OWNER_REQUIRED', 403)
        return ok(catalogData)
      case 'task-source':
        return ok({ taskVersionToken: 'token-0', templateVersion: 'cli-worker-v1', sourceEvidence: { bindingRevision: 1, schema: 'cli-model-source-v1', sources: {} } })
      case 'prepare': {
        state.prepareCount++
        state.selections.push(copy(body.choice.selection))
        if (state.prepare === 'network') throw new Error('socket hang up')
        if (state.prepare === 'changed') return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        if (state.prepare === 'choice') return fail('CHOICE_REQUIRED', 400)
        return ok({ ...previewFor(state.prepareCount), selectionResolved: copy(body.choice.selection), requestId: body.requestId })
      }
      case 'confirm': {
        state.confirmCount++
        state.confirms.push(copy(body))
        if (state.confirm === 'network') throw new Error('socket hang up')
        if (state.confirm === 'changed') return fail('SOURCE_OR_TEMPLATE_CHANGED', 409)
        if (state.confirm === 'pending') return fail('PENDING_DISPATCH_EXISTS', 409, { dispatchId: 'dispatch-existing-1' })
        if (state.confirm === 'owner') return fail('OWNER_REQUIRED', 403)
        if (state.confirm === 'unknown') return ok({ dispatchId: 'dispatch-u1', childId: 'child-u1', status: 'unknown', expected: copy(body.selection || { provider: 'localhost', model: 'MiniMax-M3' }), hostRequestModel: null, verificationStatus: 'unavailable', supplierExecution: 'unknown' })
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
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    fetch: fetchStub,
  }
  vm.runInNewContext(`window.__ModuleLoader__.load({factory:()=>{${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(React)}})`, { ...context, React })
  const client = registered.factory()
  client.apply({ desktopWorkbenches: { register(entry, fn) { Panel = fn } }, effect: fn => fn(), sessions: {}, remote: {} })
  storage.set('dsh-agent-team.manager.v1', JSON.stringify({ mode: 'model', workspaceId: WORKSPACE }))
  const panel = Panel({ active: true, service: {}, entry: {} })
  cursor = 0; refCursor = 0
  const root = panel.type(panel.props)
  const flatten = node => !node || typeof node !== 'object' ? [] : [node, ...node.children.flat(Infinity).flatMap(flatten)]
  const ModelComp = flatten(root).find(n => typeof n.type === 'function' && n.type.name === 'ModelDispatch').type
  slots.length = 0; deps.length = 0; refs.length = 0; effects.length = 0
  let active = true
  const render = () => { cursor = 0; refCursor = 0; tree = ModelComp({ workspaceId: WORKSPACE, rootSessionId: ROOT, roots: [{ id: ROOT }], enabled: true, active }); return tree }
  async function flush() { render(); for (let n = 0; n < 4; n++) { effects.splice(0).forEach(fn => fn()); await new Promise(r => setImmediate(r)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  const find = label => nodes().find(n => n.type === 'button' && text(n) === label)
  await flush()
  return {
    state, text: () => text(tree), nodes,
    button: label => find(label),
    disabled: label => { const b = find(label); return b ? b.props.disabled : null },
    flush,
    click: async label => { const b = find(label); if (!b) throw new Error('missing button: ' + label); await b.props.onClick(); await flush() },
    choose: async (provider, model) => { const b = nodes().find(n => n.type === 'button' && n.props['aria-label'] === `选择模型 ${provider}/${model}`); await b.props.onClick(); await flush() },
    check: async () => { const b = nodes().find(n => n.type === 'input' && n.props.type === 'checkbox' && !n.props.disabled); if (!b) throw new Error('no enabled checkbox'); b.props.onChange({ target: { checked: true } }); await flush() },
    setSnapshot: next => { state.snapshot = next },
    setActive: async value => { active = value; await flush() },
  }
}
const ready = async (ui) => { await ui.click('读取模型目录'); await ui.choose('localhost', 'MiniMax-M3'); await ui.click('读取任务来源'); }
const prepareOk = async (ui) => { await ready(ui); await ui.click('准备冻结预览') }

// R1 ADDITION: the reviewer probe asserts the PRESENCE of the v1 defects
// (D1–D6, I1). Those assertions are expected to flip red after the rework.
// This wrapper lets the probe continue past a flipped scenario so every later
// scenario still runs and is observed; the flipped scenario is recorded with the
// reason instead of aborting the whole probe.
const flipped = []
async function scenario(name, fn) {
  try { await fn() } catch (error) {
    flipped.push({ scenario: name, error: String(error && error.message ? error.message : error) })
    rec(`${name} [scenario aborted after a flipped expectation]`, false, { error: String(error && error.message ? error.message : error) })
  }
}

// A. explicit-only / no inherit / no fallback
await scenario('A', async () => {
  {
    const ui = await makeUi()
    const body = ui.text()
    const noInheritInBodies = () => ui.state.calls.every(c => !JSON.stringify(c.body).includes('inherit'))
    const initial = rec('A1 initial selection empty, confirm+prepare disabled, inherit-unavailable copy', await (async () => {
      const pressed = ui.nodes().filter(n => n.type === 'button' && n.props['aria-pressed'] === true).length
      return pressed === 0 && ui.disabled('确认创建并下发') === true && ui.disabled('准备冻结预览') === true &&
        body.includes('继承父/主模型：本期不可用') && body.includes('explicit-only') && !body.includes('强制开启')
    })(), {})
    await ready(ui); await ui.click('准备冻结预览'); await ui.check(); await ui.click('确认创建并下发')
    rec('A2 every sent body is explicit-only, never inherit/fallback', noInheritInBodies() && ui.state.selections.every(s => s && s.provider === 'localhost' && s.model === 'MiniMax-M3'), { selections: ui.state.selections })
    const ui2 = await makeUi(); ui2.state.prepare = 'choice'
    await ready(ui2); await ui2.click('准备冻结预览')
    rec('A3 CHOICE_REQUIRED is shown and never silently retried with a fallback model', ui2.state.prepareCount === 1 && ui2.text().includes('CHOICE_REQUIRED') && ui2.state.selections.length === 1, { prepareCount: ui2.state.prepareCount })
    const ui3 = await makeUi(); ui3.state.catalog = 'disabled'
    await ui3.click('读取模型目录')
    rec('A4 DISPATCH_DISABLED shows code/reason, no force-enable, no models', ui3.text().includes('DISPATCH_DISABLED') && !ui3.text().includes('MiniMax-M3') && !ui3.text().includes('强制开启'), {})
  }
})

// B. pending prepare: exact same-id byte-identical retry, no regeneration
await scenario('B', async () => {
  {
    const ui = await makeUi(); ui.state.prepare = 'network'
    await ready(ui); await ui.click('准备冻结预览')
    const first = ui.state.calls.filter(c => c.body.action === 'prepare')[0]
    const pendingShown = ui.text().includes('请求结果未知') && !!ui.button('同 ID 原载荷重试')
    ui.state.prepare = 'ok'
    await ui.click('同 ID 原载荷重试')
    const all = ui.state.calls.filter(c => c.body.action === 'prepare')
    rec('B1 unknown prepare keeps requestId+payload and retries byte-identically', pendingShown && all.length === 2 &&
      JSON.stringify(all[0].body) === JSON.stringify(all[1].body) && all[0].body.requestId === all[1].body.requestId, { calls: all.length, same: JSON.stringify(all[0].body) === JSON.stringify(all[1].body) })
  }
})

// C. confirm pending / unknown: handle retained, no second create
await scenario('C', async () => {
  {
    const ui = await makeUi(); await prepareOk(ui); await ui.check()
    ui.state.confirm = 'network'; await ui.click('确认创建并下发')
    const pendingBody = ui.state.confirms[0]
    const hasRetry = !!ui.button('同 ID 原载荷重试')
    ui.state.confirm = 'accepted'; await ui.click('同 ID 原载荷重试')
    const retried = ui.state.confirms[1]
    rec('C1 unknown confirm retries the exact same body/dispatch handle page', hasRetry && !!retried && JSON.stringify(retried) === JSON.stringify(pendingBody) && ui.state.confirmCount === 2, { confirmCount: ui.state.confirmCount })
    rec('C2 confirmed accepted shows 已接收, hostRequestModel=null, supplier unknown, never verified', ui.text().includes('已接收，尚无本次请求模型证据') && ui.text().includes('尚无本次请求模型证据（hostRequestModel=null）') && ui.text().includes('供应商实际执行：未知') && !/verified|已生效|已证明/.test(ui.text()), {})
  
    const ui2 = await makeUi(); await prepareOk(ui2); await ui2.check(); ui2.state.confirm = 'unknown'
    await ui2.click('确认创建并下发')
    const statusBtn = !!ui2.button('查询分派状态')
    const before = ui2.state.confirmCount
    await ui2.click('查询分派状态')
    rec('C3 unknown dispatch keeps the handle, status uses the same dispatchId, no second create', statusBtn && ui2.state.statusIds.every(id => id === 'dispatch-u1') && ui2.state.confirmCount === before, { statusIds: ui2.state.statusIds, confirmCount: ui2.state.confirmCount })
  }
})

// D. adversarial: change selection / source / activation while a request is pending
await scenario('D', async () => {
  {
    const ui = await makeUi(); await prepareOk(ui); await ui.check()
    ui.state.confirm = 'network'; await ui.click('确认创建并下发')
    const pendingRetryBefore = !!ui.button('同 ID 原载荷重试')
    await ui.choose('localhost', 'deepseek-v4.1-flash')
    const pendingRetryAfter = !!ui.button('同 ID 原载荷重试')
    rec('D1 changing the model while a confirm is pending drops the unknown-result handle', pendingRetryBefore && !pendingRetryAfter, { before: pendingRetryBefore, after: pendingRetryAfter })
    // after dropping, the user can start a brand-new prepare+confirm with no acknowledgement of the unknown dispatch
    ui.state.confirm = 'accepted'; await ui.click('准备冻结预览'); await ui.check(); await ui.click('确认创建并下发')
    rec('D2 a second create attempt is allowed after the unknown handle was dropped (server 409 is the only guard)', ui.state.confirmCount === 2 && ui.state.confirms[1].previewId !== ui.state.confirms[0].previewId, { confirmCount: ui.state.confirmCount })
  }
})

// E. adversarial: stale preview survives a re-read / view reactivation with a different binding
await scenario('E', async () => {
  {
    const ui = await makeUi()
    await prepareOk(ui); await ui.check()
    const firstPreviewText = ui.text().includes('MODEL-003')
    // the project ledger moves on: MODEL-003 is no longer the first registered task
    ui.state.snapshot = snapshotFor([TASK_B, TASK_A])
    await ui.setActive(false); await ui.setActive(true)
    const showsTaskB = ui.text().includes('MODEL-004')
    const stillPreview = ui.text().includes('preview-1')
    const confirmEnabled = ui.disabled('确认创建并下发') === false
    await ui.click('确认创建并下发')
    const sent = ui.state.confirms[0]
    rec('E1 after a source re-read changes the resolved task, the old preview stays confirmable', showsTaskB && stillPreview && confirmEnabled, { showsTaskB, stillPreview, confirmEnabled, firstPreviewText })
    rec('E2 the confirm then dispatches the OLD preview (old task) while the page shows the new task binding', !!sent && sent.previewId === 'preview-1', { confirmPreviewId: sent?.previewId ?? null, dispatchedTaskRef: ui.state.calls.filter(c => c.body.action === 'prepare')[0]?.body.taskRef?.taskId ?? null })
  }
})

// F. 409 handling
await scenario('F', async () => {
  {
    const ui = await makeUi(); ui.state.prepare = 'changed'
    await ready(ui); await ui.click('准备冻结预览')
    rec('F1 409 SOURCE_OR_TEMPLATE_CHANGED on prepare marks the preview stale and disables confirm', ui.text().includes('预览已过期') && ui.disabled('确认创建并下发') === true, {})
    const ui2 = await makeUi(); await prepareOk(ui2); await ui2.check(); ui2.state.confirm = 'pending'
    await ui2.click('确认创建并下发')
    const before = ui2.state.confirmCount
    await ui2.flush()
    rec('F2 409 PENDING_DISPATCH_EXISTS shows the existing dispatchId and does not re-confirm', ui2.text().includes('dispatch-existing-1') && ui2.state.confirmCount === before, { confirmCount: ui2.state.confirmCount })
  }
})

// G. 403 / 503 safe reasons, no bypass
await scenario('G', async () => {
  {
    const ui = await makeUi(); ui.state.catalog = 'owner'
    await ui.click('读取模型目录')
    const a = ui.text().includes('OWNER_REQUIRED') && !ui.text().includes('强制')
    const ui2 = await makeUi(); ui2.state.catalog = 'services'
    await ui2.click('读取模型目录')
    const b = ui2.text().includes('MODEL_SERVICES_UNAVAILABLE')
    const ui3 = await makeUi(); await prepareOk(ui3); await ui3.check(); ui3.state.confirm = 'owner'
    await ui3.click('确认创建并下发')
    const c = ui3.text().includes('OWNER_REQUIRED')
    rec('G1 403/503 codes are shown verbatim with no bypass entry', a && b && c, { catalogOwner: a, services: b, confirmOwner: c })
  }
})

// H. transport/control isolation and full prompt visibility
await scenario('H', async () => {
  {
    const ui = await makeUi(); await prepareOk(ui)
    const urls = [...new Set(ui.state.calls.map(c => c.url))]
    const flagged = ui.state.calls.filter(c => JSON.stringify(c.body).match(/command|agent-message|context-save|selectModel/))
    rec('H1 only the two exact routes are used, zero host control calls', ui.state.controlCalls === 0 && urls.length === 2 && flagged.length === 0, { urls, controlCalls: ui.state.controlCalls })
    rec('H2 full frozen prompt text and every frozen identifier are visible', ui.text().includes('冻结正文第一行') && ui.text().includes('中文 | 数据') && ui.text().includes('preview-hash-1') && ui.text().includes('ph-1') && ui.text().includes('projects/workbench-p0/goal.md'), {})
    const ui2 = await makeUi()
    await ready(ui2)
    rec('H3 unregistered identity disables prepare and invents no taskRef', await (async () => {
      ui2.setSnapshot(snapshotFor([{ ...TASK_A, identityStatus: 'unregistered', entityId: null }]))
      await ui2.setActive(false); await ui2.setActive(true)
      return ui2.disabled('准备冻结预览') === true && ui2.text().includes('TASK_BINDING_UNAVAILABLE')
    })(), {})
  }
})

// I. concurrent clicks
await scenario('I', async () => {
  {
    const ui = await makeUi(); await prepareOk(ui); await ui.check()
    const btn = ui.button('确认创建并下发')
    const p1 = btn.props.onClick(); const p2 = btn.props.onClick()
    await Promise.all([p1, p2]); await ui.flush()
    rec('I1 two immediate confirm clicks send two requests with the same body (server idempotency is the only protection)', ui.state.confirmCount === 2 && JSON.stringify(ui.state.confirms[0]) === JSON.stringify(ui.state.confirms[1]), { confirmCount: ui.state.confirmCount })
  }
})

// D3. adversarial: change the task binding (select) while a confirm is pending
{
  const ui = await makeUi({ snapshot: snapshotFor([TASK_A, TASK_B]) })
  await prepareOk(ui); await ui.check()
  ui.state.confirm = 'network'; await ui.click('确认创建并下发')
  const before = !!ui.button('同 ID 原载荷重试')
  const select = ui.nodes().find(n => n.type === 'select' && n.props['aria-label'] === '选择已登记任务')
  const hasSelect = !!select
  if (hasSelect) { select.props.onChange({ target: { value: 'MODEL-004' } }); await ui.flush() }
  const after = !!ui.button('同 ID 原载荷重试')
  rec('D3 changing the task binding while a confirm is pending drops the unknown-result handle', hasSelect && before && !after, { hasSelect, before, after })
}

// D4. workspace/root change: the component remounts (key), so component-state handles are gone
{
  const ui = await makeUi(); await prepareOk(ui); await ui.check()
  ui.state.confirm = 'network'; await ui.click('确认创建并下发')
  const hadHandle = !!ui.button('同 ID 原载荷重试') && ui.text().includes('请求结果未知')
  // Panel re-renders ModelDispatch with key `${workspaceId}:${rootId}` -> fresh instance, no state
  const other = await makeUi()
  const freshHasHandle = !!other.button('同 ID 原载荷重试') || other.text().includes('请求结果未知')
  rec('D4 remount on workspace/root change keeps no unknown dispatch handle and shows no warning', hadHandle && !freshHasHandle, { hadHandle, freshHasHandle })
}

// D5. multi-mission source: only missions[0] is ever used, with no mission selector
{
  const twoMissions = snapshotFor([TASK_B])
  twoMissions.missions = [
    { ...snapshotFor([TASK_A]).missions[0], slug: 'aaa-first-project' },
    { ...snapshotFor([TASK_B]).missions[0], slug: 'zzz-second-project' },
  ]
  const ui = await makeUi({ snapshot: twoMissions })
  await prepareOk(ui)
  const prepare = ui.state.calls.filter(c => c.body.action === 'prepare')[0]
  const textOf = n => typeof n === 'string' ? n : (n && n.children ? n.children.flat(Infinity).join(' ') : '')
  const offered = ui.nodes().filter(n => n.type === 'option').map(textOf)
  const showsSlugs = ui.text().includes('aaa-first-project') || ui.text().includes('zzz-second-project')
  rec('D5 only missions[0] is used; no mission selector and no project slug is shown', prepare?.body.taskRef?.taskId === 'MODEL-003' && !showsSlugs, { preparedTask: prepare?.body.taskRef?.taskId ?? null, offered, showsSlugs })
  // first mission unregistered while the second is registered -> the whole view disables
  const blocked = snapshotFor([{ ...TASK_A, identityStatus: 'unregistered', entityId: null }])
  blocked.missions = [
    { ...blocked.missions[0], slug: 'aaa-first-project', identityStatus: 'unregistered' },
    { ...snapshotFor([TASK_B]).missions[0], slug: 'zzz-second-project' },
  ]
  const ui2 = await makeUi({ snapshot: blocked })
  await ui2.flush()
  rec('D6 an unregistered first mission disables dispatch even though a later mission is registered', ui2.disabled('准备冻结预览') === true && ui2.text().includes('TASK_BINDING_UNAVAILABLE'), {})
}

const failed = results.filter(r => !r.ok)
await writeFile(OUT, JSON.stringify({
  probe: 'model-003 adversarial ui — R1 COPY, RUN BY THE AUTHOR. Script source: the independent Reviewer. Execution: author self-check, NOT an independent re-review.',
  script_source: 'independent reviewer (reports/model-003-review-probe-ui.mjs, unchanged)',
  executed_by: 'author (self-check)',
  independent_review: 'pending — a new independent r1 probe is to be issued by reviewer 7fdf6822-221b-4b67-bf1a-5c89949371f7',
  note: 'Defect-presence assertions D1/D3/D4/E1/E2/D5/D6/I1 are expected to flip red after the rework; the flipped scenarios are listed below.',
  at: new Date().toISOString(),
  results,
  failed: failed.map(f => f.id),
  flipped,
}, null, 2) + '\n', 'utf8')
console.log(JSON.stringify({ total: results.length, failed: failed.map(f => f.id) }, null, 2))
console.log('written: ' + OUT)
