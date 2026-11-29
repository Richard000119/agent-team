import {readClientSource} from '../scripts/client-bundle.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

// V07-CMD-002 client lane: the records page must show the RUNTIME command verdict
// beside the ledger status, and the Agent team must show each member's own route.
// Nothing here touches the host: every request goes through the stubbed fetch and
// only the read-only overview / command-outcome / observe routes are allowed.
//
// The verdict fixtures mirror the REAL describe() shape (src/command-outcome.js:565-601):
//   {requestId, commandId, state, outcome, reason, basis, reasonMapped, turn,
//    times:{registeredAt,deliveredAt,claimedAt,settledAt},
//    evidence:{reasonKind,...}, subscriptionAvailable}
// `outcome` is succeeded|interrupted|failed|truncated|unknown and `reason` is the
// backend code (awaiting-claim / delivered-not-claimed / claim-timeout /
// claimed-without-terminal-event / subscription-unavailable / a turn/end reason).
const source = readClientSource()
const WORKSPACE = 'ws-one'
const copy = value => JSON.parse(JSON.stringify(value))
const ok = data => ({ ok: true, status: 200, json: async () => copy(data) })
const fail = (status, message) => ({ ok: false, status, json: async () => ({ ok: false, error: { message } }) })
const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
const flatten = node => !node || typeof node !== 'object' ? [] : [node, ...node.children.flat(Infinity).flatMap(flatten)]
const classNames = node => (node.props && typeof node.props.className === 'string' ? node.props.className : '').split(/\s+/).filter(Boolean)

// Minimal positional-hook React substitute: state slots, refs, memoized callbacks
// and dependency-compared effects. No DOM, layout, styling or a11y claims.
function createRuntime() {
  let slots = [], cursor = 0, refs = [], refCursor = 0, callbacks = [], callbackCursor = 0
  let effectSlots = [], effectCursor = 0, pending = [], cleanups = []
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }]
    },
    useRef(value) { const i = refCursor++; return refs[i] ||= { current: value } },
    useCallback(fn) { const i = callbackCursor++; if (!(i in callbacks)) callbacks[i] = fn; return callbacks[i] },
    useEffect(fn, deps) {
      const i = effectCursor++
      const previous = effectSlots[i]
      const changed = !previous || deps === undefined || deps.some((value, index) => value !== previous.deps[index])
      if (changed) { effectSlots[i] = { deps: deps || [], fn }; pending.push(i) }
    },
  }
  function runCleanups() { cleanups.forEach(fn => { try { fn?.() } catch { /* cleanup must not mask the test */ } }); cleanups = [] }
  return {
    React,
    reset() {
      runCleanups()
      slots = []; cursor = 0; refs = []; refCursor = 0; callbacks = []; callbackCursor = 0
      effectSlots = []; effectCursor = 0; pending = []
    },
    render(component) {
      cursor = 0; refCursor = 0; callbackCursor = 0; effectCursor = 0; pending = []
      const tree = component()
      for (const index of pending) {
        cleanups[index]?.()
        const value = effectSlots[index].fn()
        cleanups[index] = typeof value === 'function' ? value : null
      }
      pending = []
      return tree
    },
    async flush(component, times = 8) {
      let tree = null
      for (let i = 0; i < times; i++) {
        tree = this.render(component)
        await new Promise(resolve => setImmediate(resolve))
      }
      return tree
    },
    dispose: runCleanups,
  }
}

// The sandbox only ships a stub interval timer: it never fires, so a leaked poll
// can neither hang the test nor look like "no polling happened". `intervals`
// records what the client asked for.
async function buildClient(runtime, extra) {
  const registered = { value: null }
  const intervals = []
  const window = { __ModuleLoader__: { load(value) { registered.value = value } } }
  const context = {
    window, console, setTimeout, clearTimeout,
    setInterval: (fn, ms) => { intervals.push({ fn, ms }); return intervals.length },
    clearInterval: () => {},
    AbortController, Intl, Date, URL, crypto: { randomUUID }, ...extra,
  }
  vm.runInNewContext(`window.__ModuleLoader__.load({factory:()=>{${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(React)}})`, { ...context, React: runtime.React })
  const client = registered.value.factory()
  let PanelComponent = null
  client.apply({ desktopWorkbenches: { register(_entry, component) { PanelComponent = component } }, effect: fn => fn(), ...(extra.applyContext || {}) })
  return { client, Panel: PanelComponent, intervals }
}

// --- outcome fixtures (real describe() shape, frozen times) -------------------
const times = (overrides = {}) => ({ registeredAt: '2026-11-20T14:50:00.000Z', deliveredAt: null, claimedAt: null, settledAt: null, ...overrides })
const evidence = (overrides = {}) => ({ deliveredSeq: null, claimedSeq: null, settledSeq: null, deliverySource: null, deliveryRpcId: null, claimSource: null, reasonKind: null, reasonDetail: null, ...overrides })
const record = (overrides = {}) => ({
  requestId: null, commandId: null, workspaceId: WORKSPACE, parentSessionId: 'root-1', childSessionId: 'child-1', textHash: null,
  state: 'registered', outcome: 'unknown', reason: 'awaiting-claim', basis: 'registered', reasonMapped: false, turn: null,
  messageId: null, subscriptionAvailable: true, times: times(), evidence: evidence(), ...overrides,
})
const SUCCEEDED = record({
  requestId: 'req-1', commandId: 'cmd-1', state: 'settled', outcome: 'succeeded', reason: 'completed', basis: 'turn/end',
  reasonMapped: true, turn: 2, messageId: 'msg-1',
  times: times({ deliveredAt: '2026-11-20T14:50:01.000Z', claimedAt: '2026-11-20T14:50:02.000Z', settledAt: '2026-11-20T14:51:00.000Z' }),
  evidence: evidence({ deliveredSeq: 3, claimedSeq: 4, settledSeq: 9, deliverySource: 'queue', deliveryRpcId: 'req-1', claimSource: 'agent/inbox/claimed', reasonKind: 'completed', reasonDetail: { kind: 'completed' } }),
})
const CLAIMED_UNKNOWN = record({
  requestId: 'req-2', commandId: 'cmd-2', state: 'claimed', outcome: 'unknown', reason: 'claimed-without-terminal-event',
  basis: 'agent/inbox/claimed', reasonMapped: false, turn: 4,
})
const TRUNCATED = record({
  requestId: 'req-3', commandId: 'cmd-3', state: 'settled', outcome: 'truncated', reason: 'max-tokens', basis: 'turn/end',
  reasonMapped: true, turn: 5, messageId: 'msg-5',
  times: times({ claimedAt: '2026-11-20T14:52:00.000Z', settledAt: '2026-11-20T14:53:00.000Z' }),
  evidence: evidence({ claimedSeq: 8, settledSeq: 11, claimSource: 'agent/inbox/claimed', reasonKind: 'max-tokens', reasonDetail: { kind: 'max-tokens' } }),
})
const SUBSCRIPTION_UNAVAILABLE = { available: false, mechanism: 'ctx.on', reason: '宿主未提供 ctx.on：无法订阅 session/event 与 agent/inbox/claimed', startedAt: '2026-11-20T14:00:00.000Z' }
const SUBSCRIPTION_AVAILABLE = { available: true, mechanism: 'ctx.on', events: ['session/event', 'agent/inbox/claimed'], reason: null, startedAt: '2026-11-20T14:00:00.000Z' }

function ledgerCommand(id, requestId, label, workspaceId = WORKSPACE) {
  return {
    id, requestId, workspaceId, decisionId: 'dec-1', action: 'provide-context', status: 'accepted',
    createdAt: '2026-11-20T14:49:00.000Z', target: { parentSessionId: 'root-1', childSessionId: 'child-1' },
    text: label, receipt: { accepted: true, recordedAt: '2026-11-20T14:49:01.000Z' },
    outcome: { status: 'unverified', note: '尚无关联执行结果证据；接收命令不代表完成' },
  }
}

function overview(commands, attention = [], workspaces = [{ id: WORKSPACE, title: '项目一', path: 'D:/ws-one' }]) {
  return {
    ok: true, version: '0.5.1', observedAt: '2026-11-20T14:55:00.000Z', summary: {}, attention, errors: [],
    projects: workspaces.map(workspace => ({ ...workspace, attention: [], summary: { running: 0 }, sessions: [] })),
    resolved: [], commands,
  }
}

async function managerHarness(t, options = {}) {
  const {
    commands = [ledgerCommand('cmd-1', 'req-1', '指令一'), ledgerCommand('cmd-2', 'req-2', '指令二'), ledgerCommand('cmd-3', 'req-3', '指令三')],
    subscription = SUBSCRIPTION_UNAVAILABLE,
    outcomeRows = null,
    outcomeRecords = null,
    outcomeMode = 'ok',
    errorMessage = '结局存储读取失败',
    capabilities = ['observe', 'overview', 'attention', 'management-actions', 'project-context', 'execution-details', 'command-outcome'],
    attention = [],
    workspaces = [{ id: WORKSPACE, title: '项目一', path: 'D:/ws-one', tracker: true }],
    collabRows = [], workspaceId, onWorkspace, onOverallBind,
    failWorkspaces = [],
    stats = { sessionEvents: 12, claimedEvents: 2, applied: 3, ignored: 9, ignoredBy: { 'spliced-unmatched': 1 } },
  } = options
  const calls = []
  const runtime = createRuntime()
  const rows = outcomeRows === null
    ? [
      { commandId: 'cmd-1', requestId: 'req-1', commandStatus: 'accepted', ledgerOutcome: { status: 'unverified' }, resolved: SUCCEEDED },
      { commandId: 'cmd-2', requestId: 'req-2', commandStatus: 'accepted', ledgerOutcome: { status: 'unverified' }, resolved: CLAIMED_UNKNOWN },
    ]
    : outcomeRows
  const records = outcomeRecords === null ? [SUCCEEDED, CLAIMED_UNKNOWN, TRUNCATED] : outcomeRecords
  const built = await buildClient(runtime, {
    async fetch(url, init) {
      assert.equal(url, '/api/agent-team')
      assert.equal(init?.method, 'POST', 'the console only POSTs to the management route')
      const body = JSON.parse(init.body)
      calls.push({ url, body: copy(body) })
      if (body.action === 'overview') return ok(overview(commands, attention, workspaces))
      if (body.action === 'collab-status') return ok({ok:true,workspaceId:body.workspaceId,rows:collabRows})
      if (body.action === 'command-outcome') {
        if (failWorkspaces.includes(body.workspaceId)) return fail(503, `工作区 ${body.workspaceId} 结局存储不可用`)
        if (outcomeMode === 'fail') return fail(503, errorMessage)
        // The real backend filters by the authorized workspace (src/index.js:165).
        const scopedRows = rows.filter(row => !row.resolved || row.resolved.workspaceId === body.workspaceId)
        const scopedRecords = records.filter(record => record.workspaceId === body.workspaceId)
        return ok({ ok: true, workspaceId: body.workspaceId, readOnly: true, subscription, stats, commands: scopedRows, records: scopedRecords, errors: [] })
      }
      throw new Error(`unexpected management action ${body.action}`)
    },
  })
  runtime.reset()
  const { Panel, intervals } = built
  const outer = Panel({ active: false, service: {}, entry: { id: 'console' } })
  const panelTree = outer.type(outer.props)
  const manager = flatten(panelTree).find(node => typeof node.type === 'function' && node.type.name === 'Manager')
  assert.ok(manager, 'the management console renders a Manager')
  runtime.reset()
  const props = {
    active: true, enabled: true, writable: true, mismatch: false,
    workspaces,
    workspaceId, onWorkspace, onOverallBind,
    onProject: () => {}, catalogError: '', retryCatalog: () => {}, capabilities,
  }
  let page = 'cockpit'
  const render = () => manager.type({ ...manager.props, ...props, page })
  let tree = await runtime.flush(render)
  t.after(() => runtime.dispose())
  const findButton = label => {
    const node = flatten(tree).find(candidate => candidate.type === 'button' && text(candidate).trim().startsWith(label))
    assert.ok(node, `button not found: ${label}`)
    return node
  }
  return {
    runtime, calls, intervals,
    get tree() { return tree },
    async click(label) { findButton(label).props.onClick(); tree = await runtime.flush(render) },
    async openArchive() { page = 'archive'; tree = await runtime.flush(render) },
    async openChainFirst() {
      const node = flatten(tree).find(candidate => candidate.type === 'button' && candidate.props?.className === 'atw-primary' && flatten(tree).some(row => row.type === 'article' && row.props?.className === 'atw-qcard' && flatten(row).includes(candidate)))
      assert.ok(node, 'first queue primary action')
      node.props.onClick(); tree = await runtime.flush(render)
    },
    async flush() { tree = await runtime.flush(render) },
    bodyText: () => text(tree),
    badges: () => flatten(tree).filter(node => node.props && node.props['data-outcome']).map(node => node.props['data-outcome']),
    badgeClasses: () => flatten(tree).filter(node => node.props && node.props['data-outcome']).map(node => node.props.className),
    articles: () => flatten(tree).filter(node => node.type === 'article' && classNames(node).includes('atw-attention-item') && classNames(node).includes('atw-member')),
    articleWith: marker => flatten(tree).find(node => node.type === 'article' && text(node).includes(marker)),
    outcomeCalls: () => calls.filter(call => call.body.action === 'command-outcome'),
  }
}

test('workspace switcher hides unenabled directories, searches enabled ones, and keeps failed binding reads unknown', async t => {
  const switched=[], configured=[]
  const ui=await managerHarness(t,{
    commands:[],workspaceId:WORKSPACE,onWorkspace:id=>switched.push(id),onOverallBind:id=>configured.push(id),
    workspaces:[
      {id:'ws-other',title:'第二工作区',path:'D:/other'},
      {id:'ws-cold',title:'未启用目录',path:'D:/cold'},
      {id:WORKSPACE,title:'当前工作区',path:'D:/current'},
    ],
    collabRows:[
      {workspaceId:WORKSPACE,enabled:true,commanderKnown:false},
      {workspaceId:'ws-other',enabled:true,commanderKnown:true,projectCommander:null},
      {workspaceId:'ws-cold',enabled:false,commanderKnown:true,projectCommander:null},
    ],
  })
  const cards=()=>flatten(ui.tree).filter(node=>classNames(node).includes('atw-pcell'))
  await ui.click('当前工作区 ▾')
  assert.equal(cards().length,2,'unenabled directory must not appear in workspace switcher')
  assert.match(text(cards()[0]),/当前.*协作 · 已启用.*项目指挥 · 未知/)
  assert.match(text(cards()[1]),/第二工作区.*协作 · 已启用.*项目指挥 · 未绑定/)
  const portfolioModal=flatten(ui.tree).find(node=>node.props?.title==='切换指挥站 / 工作区')
  assert.match(String(portfolioModal?.props?.foot||''),/已隐藏 1 个未启用目录/)
  cards()[0].props.onClick();await ui.flush();assert.deepEqual(switched,[])
  await ui.click('当前工作区 ▾')
  const search=flatten(ui.tree).find(node=>node.props?.['aria-label']==='搜索指挥站或工作区')
  search.props.onChange({target:{value:'D:/other'}});await ui.flush()
  assert.equal(cards().length,1)
  cards()[0].props.onClick();await ui.flush();assert.deepEqual(switched,['ws-other'])
  await ui.click('当前工作区 ▾')
  await ui.click('批量设置')
  assert.ok(flatten(ui.tree).some(node=>node.props?.title==='批量设置（指挥站与工作区）'))
  await ui.click('指挥官')
  assert.match(ui.bodyText(),/全局总指挥 · 未知/)
  await ui.click('设置全局总指挥')
  assert.deepEqual(configured,[''])
})

test('1 the records page shows a distinct runtime verdict badge and evidence beside the unverified ledger row', async t => {
  const ui = await managerHarness(t)
  // The cockpit outcome strip renders Command verdicts, so the read happens on
  // the existing refresh rhythm as soon as commands exist — never on a timer.
  assert.equal(ui.outcomeCalls().length, 1, 'cockpit reads outcomes once per refresh rhythm')
  await ui.openArchive()
  const calls = ui.outcomeCalls()
  assert.equal(calls.length, 1, 'exactly one read per refresh rhythm, no polling')
  assert.deepEqual(Object.keys(calls[0].body).sort(), ['action', 'limit', 'workspaceId'], 'only the documented read fields are sent')
  assert.equal(calls[0].body.workspaceId, WORKSPACE)
  // Exactly the pre-existing 5s overview sync exists; the outcome read added none.
  assert.deepEqual(ui.intervals.map(entry => entry.ms), [5000])

  const body = ui.bodyText()
  assert.ok(body.includes('账本口径：Outcome 未核实（unverified）'), 'ledger status stays visible and labelled')
  assert.ok(body.includes('运行时观测'), 'runtime observation is its own labelled fact')
  assert.ok(body.includes('已接收（不代表完成）'), 'accepted still means received, not completed')
  // succeeded / unknown / truncated: three distinct verdicts, none folded into success.
  assert.deepEqual(ui.badges(), ['succeeded', 'unknown', 'truncated'])
  const succeeded = ui.articleWith('指令一')
  assert.ok(text(succeeded).includes('成功'), 'succeeded renders 成功')
  assert.ok(text(succeeded).includes('原因：completed'), 'success shows its turn/end reason')
  assert.ok(text(succeeded).includes('turn=2'), 'success shows the settled turn')
  assert.ok(text(succeeded).includes('reasonKind=completed'), 'success shows reasonKind')
  assert.ok(text(succeeded).includes('claimedAt=') && !text(succeeded).includes('claimedAt=未观测'), 'claimedAt is shown when observed')
  const unknown = ui.articleWith('指令二')
  assert.ok(text(unknown).includes('未验证'), 'unknown renders 未验证, never 成功')
  assert.ok(!text(unknown).includes('成功'), 'unknown must not be rendered as success')
  assert.ok(text(unknown).includes('claimed-without-terminal-event'), 'unknown shows the backend reason code')
  assert.ok(text(unknown).includes('成员已领取，但未观测到该 turn 的结束事件'), 'unknown explains the reason code')
  assert.ok(text(unknown).includes('turn=4'), 'unknown shows the claimed turn')
  assert.ok(text(unknown).includes('reasonKind=未观测'), 'a missing reasonKind is written 未观测')
  assert.ok(text(unknown).includes('claimedAt=未观测'), 'a missing claimedAt is written 未观测')
  const truncated = ui.articleWith('指令三')
  assert.ok(text(truncated).includes('截断'), 'truncated renders 截断')
  assert.ok(!text(truncated).includes('成功'), 'truncated must not be rendered as success')
  assert.ok(text(truncated).includes('max-tokens'), 'truncated shows max-tokens')
  // The three badges carry distinct classes, so they cannot look alike.
  const classes = ui.badgeClasses()
  assert.equal(new Set(classes).size, 3)
  for (const name of ['atw-outcome-succeeded', 'atw-outcome-unknown', 'atw-outcome-truncated']) {
    assert.ok(classes.some(value => value.includes(name)), `distinct class ${name}`)
  }
  // Attribution unavailable is announced up front, so "no outcome" is not read as
  // "did not run".
  assert.ok(body.includes('结局归因不可用'), 'unavailable attribution is stated')
  assert.ok(body.includes('宿主未提供 ctx.on'), 'the backend reason is shown')
  // Re-rendering with unchanged overview data must not add reads: there is no timer.
  const count = ui.outcomeCalls().length
  await ui.flush()
  assert.equal(ui.outcomeCalls().length, count, 'no extra poll of the new route')
})

test('2 a failed outcome read degrades to the ledger view and never invents success', async t => {
  const ui = await managerHarness(t, { outcomeMode: 'fail', errorMessage: '结局存储读取失败' })
  await ui.openArchive()
  const body = ui.bodyText()
  assert.ok(body.includes('结局读取失败'), 'the failure is surfaced')
  assert.ok(body.includes('结局存储读取失败'), 'the backend message is surfaced')
  assert.ok(body.includes('账本口径：Outcome 未核实（unverified）'), 'the ledger rows are still rendered')
  assert.deepEqual(ui.badges(), ['unknown', 'unknown', 'unknown'], 'a failed read is unknown, never succeeded')
  assert.ok(!ui.badgeClasses().some(value => value.includes('atw-outcome-succeeded')), 'no success badge without evidence')
  assert.equal(ui.articles().length, 3, 'the page still renders every command row')
})

test('3 every documented verdict keeps its own label and colour, and none defaults to 成功', async t => {
  const outcomes = ['succeeded', 'interrupted', 'failed', 'truncated', 'unknown', 'pending']
  const labels = { succeeded: '成功', interrupted: '中断', failed: '失败', truncated: '截断', unknown: '未验证', pending: '待定' }
  const records = [
    record({ requestId: 'req-1', commandId: 'cmd-1', state: 'settled', outcome: 'succeeded', reason: 'completed', basis: 'turn/end', reasonMapped: true, turn: 1, evidence: evidence({ reasonKind: 'completed' }) }),
    record({ requestId: 'req-2', commandId: 'cmd-2', state: 'settled', outcome: 'interrupted', reason: 'aborted', basis: 'turn/end', reasonMapped: true, turn: 2, evidence: evidence({ reasonKind: 'aborted' }) }),
    record({ requestId: 'req-3', commandId: 'cmd-3', state: 'settled', outcome: 'failed', reason: 'error', basis: 'turn/end', reasonMapped: true, turn: 3, evidence: evidence({ reasonKind: 'error' }) }),
    record({ requestId: 'req-4', commandId: 'cmd-4', state: 'settled', outcome: 'truncated', reason: 'max-tokens', basis: 'turn/end', reasonMapped: true, turn: 4, evidence: evidence({ reasonKind: 'max-tokens' }) }),
    record({ requestId: 'req-5', commandId: 'cmd-5', state: 'registered', outcome: 'unknown', reason: 'awaiting-claim', basis: 'registered', reasonMapped: false }),
    record({ requestId: 'req-6', commandId: 'cmd-6', state: 'claimed', outcome: 'pending', reason: 'claimed-without-terminal-event', basis: 'agent/inbox/claimed', reasonMapped: false, turn: 6 }),
  ]
  const ui = await managerHarness(t, {
    commands: outcomes.map((_, index) => ledgerCommand(`cmd-${index + 1}`, `req-${index + 1}`, `指令${index + 1}`)),
    subscription: SUBSCRIPTION_AVAILABLE,
    outcomeRows: records.map(row => ({ commandId: row.commandId, requestId: row.requestId, commandStatus: 'accepted', ledgerOutcome: { status: 'unverified' }, resolved: row })),
    outcomeRecords: records,
  })
  await ui.openArchive()
  assert.deepEqual(ui.badges(), outcomes)
  const badges = flatten(ui.tree).filter(node => node.props && node.props['data-outcome'])
  assert.deepEqual(badges.map(node => text(node)), outcomes.map(key => labels[key]))
  for (const outcome of outcomes) {
    const badge = badges.find(node => node.props['data-outcome'] === outcome)
    assert.ok(classNames(badge).includes(`atw-outcome-${outcome}`), `${outcome} has its own colour class`)
  }
  // Only a settled `completed` turn is allowed to read as success.
  const articles = ui.articles()
  assert.equal(articles.length, 6)
  for (const [index, outcome] of outcomes.entries()) {
    const body = text(articles[index])
    if (outcome === 'succeeded') assert.ok(body.includes('成功'), 'succeeded renders 成功')
    else assert.ok(!body.includes('成功'), `${outcome} must not render 成功`)
  }
})

test('4 an available subscription shows the real reason code without the unavailable banner', async t => {
  const awaiting = record({ requestId: 'req-2', commandId: 'cmd-2', reason: 'awaiting-claim', basis: 'registered', state: 'registered', outcome: 'unknown' })
  const ui = await managerHarness(t, {
    subscription: SUBSCRIPTION_AVAILABLE,
    outcomeRows: [{ commandId: 'cmd-1', requestId: 'req-1', commandStatus: 'accepted', ledgerOutcome: { status: 'unverified' }, resolved: awaiting }],
    outcomeRecords: [awaiting],
  })
  await ui.openArchive()
  const body = ui.bodyText()
  assert.ok(!body.includes('结局归因不可用'), 'no banner when attribution works')
  assert.ok(body.includes('awaiting-claim'), 'the pending reason code is shown')
  assert.ok(body.includes('指令尚未被成员领取'), 'the reason code is explained')
  assert.deepEqual(ui.badges(), ['unknown', 'unknown', 'unknown'], 'unknown stays unknown')
  assert.ok(!ui.badgeClasses().some(value => value.includes('atw-outcome-succeeded')), 'a pending command is never success')
})

test('5 rows join by requestId when the response row carries no commandId, and a missing record stays unobserved', async t => {
  // cmd-2 is aligned only through requestId; cmd-1 has no runtime record at all.
  const noCommandId = { ...CLAIMED_UNKNOWN, commandId: null }
  const ui = await managerHarness(t, {
    subscription: SUBSCRIPTION_AVAILABLE,
    outcomeRows: [{ requestId: 'req-2', commandStatus: 'accepted', ledgerOutcome: { status: 'unverified' }, resolved: noCommandId }],
    outcomeRecords: [noCommandId],
  })
  await ui.openArchive()
  const matched = ui.articleWith('指令二')
  assert.ok(text(matched).includes('claimed-without-terminal-event'), 'requestId joins the ledger row to its verdict')
  assert.deepEqual(ui.badges(), ['unknown', 'unknown', 'unknown'])
  const missing = ui.articleWith('指令一')
  assert.ok(text(missing).includes('未观测到运行时记录'), 'a command without a runtime row says so')
  assert.ok(!text(missing).includes('成功'), 'a missing record is never success')
})

test('6 the Agent team shows each member\'s own route and never substitutes the parent model', async t => {
  const runtime = createRuntime()
  t.after(() => runtime.dispose())
  const workspace = { id: 'fixture-root', title: 'Fixture', path: 'D:/work/fixture', tracker: true }
  const stored = new Map([['dsh-agent-team.manager.v1', JSON.stringify({ mode: 'project', workspaceId: 'fixture-root' })]])
  const sessions = { getSnapshot: () => ({ byId: { 'root-1': { id: 'root-1', parentId: null, cwd: 'D:/work/fixture', title: 'Commander 根', origin: 'user' } } }), subscribe: () => () => {} }
  const hostWorkspaces = { getSnapshot: () => ({ items: [workspace] }), subscribe: () => () => {} }
  const agents = {
    ok: true,
    agents: [
      { id: 'member-a', parentId: 'root-1', kind: 'child', mode: 'continuable', activity: 'idle', label: '成员 A', lastEventTime: '2026-11-20T22:00:00+08:00', lastText: 'A 最新文本', route: { provider: 'local', model: 'model-a' } },
      { id: 'member-b', parentId: 'root-1', kind: 'child', mode: 'continuable', activity: 'inactive', label: '成员 B', lastEventTime: '2026-11-20T22:00:00+08:00', lastText: 'B 最新文本', route: null },
      { id: 'member-c', parentId: 'root-1', kind: 'child', mode: 'continuable', activity: 'running', label: '成员 C', lastEventTime: '2026-11-20T22:00:00+08:00', lastText: 'C 最新文本', route: { provider: 'p3', model: 'm3', reasoningEffort: 'high' } },
    ],
    diagnostics: [],
    // The Commander root carries a different route on purpose: member rows must
    // never borrow it.
    root: { id: 'root-1', title: 'Commander 根', activity: 'idle', route: { provider: 'parent-provider', model: 'parent-model' } },
  }
  const { Panel } = await buildClient(runtime, {
    applyContext: { sessions: { list: sessions }, workspaces: { list: hostWorkspaces }, remote: {} },
    localStorage: { getItem: key => stored.get(key) ?? null, setItem: (key, value) => stored.set(key, value) },
    async fetch(url, init) {
      assert.equal(url, '/api/agent-team')
      if (init?.method !== 'POST') {
        return ok({ ok: true, version: '0.5.1', capabilities: ['observe', 'overview', 'attention', 'management-actions', 'project-context', 'execution-details', 'command-outcome'], workspaces: [workspace], defaultWorkspaceId: 'fixture-root' })
      }
      const body = JSON.parse(init.body)
      if (body.action === 'snapshot') return ok({ ok: true, projects: [{ slug: 'fixture', metadata: { status: 'active' }, tasks: [], events: [] }], errors: [] })
      if (body.action === 'observe') return ok({ ok: true, observedAt: '2026-11-20T23:00:00+08:00', summary: {}, sessions: [], errors: [] })
      if (body.action === 'agents') return ok(agents)
      throw new Error(`unexpected action ${body.action}`)
    },
  })
  runtime.reset()
  const panelElement = Panel({ active: true, service: {}, entry: { id: 'console' } })
  const renderPanel = () => panelElement.type(panelElement.props)
  let tree = await runtime.flush(renderPanel, 12)
  const tab = flatten(tree).find(node => node.type === 'button' && text(node).trim() === 'Agent 团队')
  assert.ok(tab, 'the Agent team tab exists')
  tab.props.onClick()
  tree = await runtime.flush(renderPanel, 6)
  const body = text(tree)
  assert.ok(body.includes('模型路线：'), 'every member row carries a model route label')
  assert.ok(body.includes('local / model-a'), 'member A shows its own provider/model')
  assert.ok(body.includes('p3 / m3 / effort=high'), 'member C shows provider/model/reasoningEffort')
  assert.ok(!body.includes('parent-model') && !body.includes('parent-provider'), 'the parent session model is never substituted')
  const members = flatten(tree).filter(node => node.type === 'article' && classNames(node).includes('atw-member'))
  assert.equal(members.length, 3, 'three real members rendered')
  const memberB = members.find(node => text(node).includes('成员 B'))
  assert.ok(memberB && text(memberB).includes('未观测'), 'a null route is written 未观测')
  assert.ok(!text(memberB).includes('model-a') && !text(memberB).includes('m3'), 'a null route never borrows a sibling route')
  const routes = flatten(tree).filter(node => node.type === 'code').map(node => text(node))
  assert.deepEqual(routes.sort(), ['local / model-a', 'p3 / m3 / effort=high'].sort(), 'only observed routes are rendered')
})

test('7 the per-item command block on the decisions page shows the same verdict badges', async t => {
  const decision = {
    id: 'dec-1', workspaceId: WORKSPACE, source: 'explicit', kind: 'decision', status: 'open',
    title: '需要决定', detail: '事项详情', reason: '介入原因', suggestedAction: '建议动作', createdAt: '2026-11-20T14:40:00.000Z',
  }
  const ui = await managerHarness(t, { attention: [decision] })
  assert.equal(ui.outcomeCalls().length, 1, 'the cockpit strip already read outcomes for its verdicts')
  await ui.openChainFirst()
  assert.equal(ui.outcomeCalls().length, 1, 'opening the chain adds no extra read')
  const body = ui.bodyText()
  assert.ok(body.includes('执行管理动作'), 'the per-item command block is rendered')
  assert.deepEqual(ui.badges(), ['succeeded', 'unknown', 'truncated'], 'the item command block uses the same verdicts')
  assert.ok(body.includes('账本口径：Outcome 未核实（unverified）'), 'the ledger wording is kept here too')
  assert.ok(body.includes('运行时观测'), 'the runtime observation is shown here too')
  const unknown = flatten(ui.tree).find(node => node.type === 'article' && classNames(node).includes('atw-member') && text(node).includes('指令二'))
  assert.ok(unknown, 'the unknown command block is inside the item detail')
  assert.ok(text(unknown).includes('claimed-without-terminal-event'))
  assert.ok(!text(unknown).includes('成功'))
})

test('8 one unreadable workspace degrades only its own rows and never invents success', async t => {
  const second = { id: 'ws-two', title: '项目二', path: 'D:/ws-two', tracker: true }
  const wsTwoResolved = record({
    requestId: 'req-2', commandId: 'cmd-2', workspaceId: 'ws-two', state: 'settled', outcome: 'succeeded',
    reason: 'completed', basis: 'turn/end', reasonMapped: true, turn: 7, evidence: evidence({ reasonKind: 'completed' }),
  })
  const ui = await managerHarness(t, {
    commands: [ledgerCommand('cmd-1', 'req-1', '指令一'), ledgerCommand('cmd-2', 'req-2', '指令二', 'ws-two')],
    workspaces: [{ id: WORKSPACE, title: '项目一', path: 'D:/ws-one', tracker: true }, second],
    failWorkspaces: ['ws-two'],
    outcomeRows: [
      { commandId: 'cmd-1', requestId: 'req-1', commandStatus: 'accepted', ledgerOutcome: { status: 'unverified' }, resolved: SUCCEEDED },
      { commandId: 'cmd-2', requestId: 'req-2', commandStatus: 'accepted', ledgerOutcome: { status: 'unverified' }, resolved: wsTwoResolved },
    ],
    outcomeRecords: [SUCCEEDED, wsTwoResolved],
  })
  await ui.openArchive()
  assert.equal(ui.outcomeCalls().length, 2, 'one read per workspace')
  assert.deepEqual(ui.outcomeCalls().map(call => call.body.workspaceId).sort(), [WORKSPACE, 'ws-two'].sort())
  const body = ui.bodyText()
  assert.ok(body.includes('部分工作区结局读取失败'), 'the partial failure is stated')
  assert.ok(body.includes('结局存储不可用'), 'the failing workspace message is shown')
  assert.deepEqual(ui.badges(), ['succeeded', 'unknown'], 'the readable row keeps its verdict, the failed one is unknown')
  const failed = ui.articleWith('指令二')
  assert.ok(text(failed).includes('未观测到运行时记录'), 'the unreadable workspace row is honestly unobserved')
  assert.ok(!text(failed).includes('成功'), 'the unreadable workspace row is never success')
})

test('9 the delivered bundle is exactly generated from the workspace source', async () => {
  const bundle = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.equal(bundle, `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`)
})
