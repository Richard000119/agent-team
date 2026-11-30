import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'
import {readClientSource} from '../scripts/client-bundle.mjs'

const source = readClientSource().replace('export function buildClient', 'function buildClient') + '\nbuildClient'
const workspaces = ['a', 'b', 'c'].map(id => ({id, title: '工作区 ' + id, path: 'D:/' + id}))
const binding = {bindingId: 'binding-a', slot: 'project-commander', revision: 1}
const session = {sessionId: 'session-a', title: '会话 a', binding}
function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  if (!tree || typeof tree !== 'object') return []
  return [tree, ...nodes(tree.children)]
}
function text(tree) {
  if (Array.isArray(tree)) return tree.map(text).join('')
  if (tree && typeof tree === 'object') return text(tree.children)
  return String(tree ?? '')
}

function harness(t, {status, open, mode = 'project', list = id => id === 'a' ? [session] : []} = {}) {
  const calls = []
  const slots = [], dependencies = [], cleanup = []
  let cursor = 0, effects = [], tree, getPanel, refresh, observation = 0
  const dialog = {
    open: false, isConnected: true,
    showModal() { this.open = true },
    close() { this.open = false },
    getClientRects() { return this.open ? [{}] : [] },
    addEventListener() {}, removeEventListener() {}, focus() {},
  }
  const opener = {isConnected: true, focusCalls: 0, focus() { this.focusCalls++ }}
  const toolsOverlay = {style: {display: 'none'}}
  const toolsShell = {focusCalls: 0, focus() { this.focusCalls++ }, contains: () => false, getClientRects() { return toolsOverlay.style.display === 'none' ? [] : [{}] }, querySelectorAll: () => []}
  const listeners = new Map()
  const document = {
    activeElement: opener,
    addEventListener(name, listener) { if (!listeners.has(name)) listeners.set(name, new Set()); listeners.get(name).add(listener) },
    removeEventListener(name, listener) { listeners.get(name)?.delete(listener) },
    querySelectorAll: () => [dialog, toolsShell],
    focusOutside() { for (const listener of listeners.get('focusin') || []) listener({target: opener}) },
  }
  const React = {
    Fragment: 'fragment', createElement: (type, props, ...children) => ({type, props: props ?? {}, children}),
    useState(initial) {
      const index = cursor++
      if (!(index in slots)) slots[index] = typeof initial === 'function' ? initial() : initial
      return [slots[index], next => { slots[index] = typeof next === 'function' ? next(slots[index]) : next }]
    },
    useRef(initial) { return slots[cursor++] ??= {current: initial} },
    useCallback: fn => fn,
    useEffect(fn, next) {
      const index = cursor++
      if (dependencies[index]?.length === next.length && next.every((item, i) => Object.is(item, dependencies[index][i]))) return
      dependencies[index] = next
      effects.push(() => { cleanup[index]?.(); cleanup[index] = fn() })
    },
  }
  const buildClient = vm.runInNewContext(source, {
    console, URL, AbortController, document, setTimeout, clearTimeout,
    setInterval: fn => { refresh = fn; return 1 }, clearInterval() {},
    localStorage: {getItem: key => key.endsWith('manager.v1') ? JSON.stringify({mode,workspaceId:'a'}) : null, setItem() {}},
    async fetch(url, init) {
      const input = init.body ? JSON.parse(init.body) : null
      calls.push(input)
      let result
      if (!input) result = {capabilities: [], workspaces}
      else if (input.action === 'workspace-status') result = {workspace: {workspaceId: input.workspaceId, authorized: true, initialized: true, ...await status?.(input.workspaceId)}}
      else if (input.action === 'session-root-list') result = {workspaceId: input.workspaceId, sessions: await list(input.workspaceId)}
      else if (input.action === 'session-root-inspect') result = {bindings: [{...binding, workspaceId: 'a', sessionId: 'session-a'}]}
      else if (input.action === 'observe') result = {observedAt: String(++observation)}
      else result = {}
      return {ok: true, json: async () => url.endsWith('/session-link') ? {ok: true, data: result} : result}
    },
  })
  const ctx = {desktopWorkbenches: {register: (_config, panel) => { getPanel = panel }},
    effect: fn => fn(), uiWorkspace: {openSession: id => open?.(id, dialog, toolsOverlay)}}
  buildClient(React).apply(ctx)
  let panel = getPanel({active: true, service: {}, entry: {}})
  t.after(() => cleanup.forEach(fn => fn?.()))
  function render() {
    cursor = 0
    tree = panel.type(panel.props)
    nodes(tree).find(node => node.type === 'dialog')?.props.ref(dialog)
    const overlay = nodes(tree).find(node => node.type === 'div' && node.props.className === 'atw-modal-overlay')
    if (overlay?.props.ref) overlay.props.ref.current = toolsOverlay
    if (overlay) toolsOverlay.style.display = overlay.props.style?.display || ''
    nodes(tree).find(node => node.type === 'section' && node.props.role === 'dialog' && node.props['aria-label'] === '会话协作')?.props.ref?.(toolsShell)
    const pending = effects
    effects = []
    pending.forEach(effect => effect())
    return tree
  }
  async function settle() { for (let i = 0; i < 8; i++) { render(); await tick() }; return render() }
  const directory = () => nodes(tree).find(node => node.props['aria-label'] === '协作工作区')
  return {calls, dialog, opener, toolsOverlay, toolsShell, focusOutside: () => document.focusOutside(), settle, directory, refresh: () => refresh(), setActive: active => { panel = getPanel({...panel.props, active}) }, get tree() { return tree }}
}

test('directory shows a ready workspace while others load or fail, and retries only the failed workspace', async t => {
  const slow = Promise.withResolvers()
  let failures = 0
  const ui = harness(t, {status: id => {
    if (id === 'b') return slow.promise
    if (id === 'c' && failures++ === 0) throw Error('network failure')
  }})
  try {
    await ui.settle()
    assert.match(text(ui.directory()), /项目指挥会话 a/)
    assert.match(text(ui.directory()), /项目指挥/)
    assert.doesNotMatch(text(ui.directory()), /session-a/)
    assert.match(text(ui.directory()), /正在读取/)
    assert.match(text(ui.directory()), /读取协作状态或身份会话失败/)
    const statusCalls = id => ui.calls.filter(input => input?.action === 'workspace-status' && input.workspaceId === id).length
    assert.equal(statusCalls('a'), 1)
    nodes(ui.directory()).find(node => node.type === 'button' && text(node) === '重试').props.onClick()
    await ui.settle()
    assert.equal(statusCalls('a'), 1)
    assert.equal(statusCalls('c'), 2)
    assert.doesNotMatch(text(ui.directory()), /身份会话失败/)
  } finally { slow.resolve({authorized: false}) }
  await ui.settle()
  assert.doesNotMatch(text(ui.directory()), /工作区 b/)
})

test('project refresh with unchanged binding revisions does not reload the directory', async t => {
  const ui = harness(t)
  await ui.settle()
  const inspectCount = () => ui.calls.filter(input => input?.action === 'session-root-inspect').length
  const directoryCount = () => ui.calls.filter(input => input?.action === 'workspace-status').length
  const inspections = inspectCount()
  const reads = directoryCount()
  await ui.refresh()
  await ui.settle()
  assert.ok(inspectCount() > inspections)
  assert.equal(directoryCount(), reads)
  assert.match(text(ui.directory()), /项目指挥会话 a/)
})

test('clicking a bound session row stays inside the workbench instead of jumping to native chat', async t => {
  let jumped = 0
  const ui = harness(t, {open() { jumped++ }})
  await ui.settle()
  assert.equal(ui.dialog.open, true)
  const sessionRowBtn = nodes(ui.directory()).find(node => node.type === 'button' && text(node).includes('项目指挥'))
  assert.ok(sessionRowBtn, 'expected bound session row button')
  sessionRowBtn.props.onClick()
  await ui.settle()
  assert.equal(jumped, 0, 'clicking session row must not trigger host openSession jump')
  assert.equal(ui.dialog.open, true, 'dialog must remain open in workbench')
})

for (const asyncFailure of [false, true]) {
  test(`explicit chat jump reopens the native dialog after ${asyncFailure ? 'async' : 'sync'} failure`, async t => {
    const ui = harness(t, {open(id, dialog) {
      assert.equal(id, 'session-a')
      assert.equal(dialog.open, false)
      if (asyncFailure) return Promise.reject(Error('host refused'))
      throw Error('host refused')
    }})
    await ui.settle()
    assert.equal(ui.dialog.open, true)
    const jumpBtn = nodes(ui.directory()).find(node => node.type === 'button' && String(node.props['aria-label'] || '').includes('在宿主聊天窗口打开'))
    assert.ok(jumpBtn, 'expected explicit ↗ jump button beside bound session')
    await jumpBtn.props.onClick()
    await ui.settle()
    assert.equal(ui.dialog.open, true)
    assert.match(text(ui.tree), /打开会话失败：host refused/)
  })
}

test('explicit chat jump releases the native dialog and leaves host focus alone', async t => {
  const ui = harness(t, {open(id, dialog) {
    assert.equal(id, 'session-a')
    assert.equal(dialog.open, false)
  }})
  await ui.settle()
  const jumpBtn = nodes(ui.directory()).find(node => node.type === 'button' && String(node.props['aria-label'] || '').includes('在宿主聊天窗口打开'))
  assert.ok(jumpBtn, 'expected explicit ↗ jump button beside bound session')
  await jumpBtn.props.onClick()
  await ui.settle()
  assert.equal(ui.dialog.open, false)
  assert.equal(ui.opener.focusCalls, 0)
})

test('unbound sessions disclosure uses clear current-workspace label and excludes already-bound sessions', async t => {
  const unbound = {sessionId: 'session-unbound', title: '历史会话', binding: null}
  const ui = harness(t, {list: id => id === 'a' ? [session, unbound] : []})
  await ui.settle()
  const summary = nodes(ui.tree).find(node => node.type === 'summary' && text(node).includes('本工作区未绑定会话'))
  assert.ok(summary, 'expected clear current-workspace unbound sessions summary label')
  assert.match(text(summary), /本工作区未绑定会话 · 1/)
  const details = nodes(ui.tree).find(node => node.type === 'details' && text(node).includes('本工作区未绑定会话'))
  assert.match(text(details), /未绑定会话/)
  assert.match(text(details), /历史会话/)
  assert.doesNotMatch(text(details), /项目指挥/)
})

async function openCollaboration(ui) {
  await ui.settle()
  const manager = nodes(ui.tree).find(node => node.type?.name === 'Manager')
  assert.ok(manager?.props.onCollaboration, 'cockpit should expose the collaboration entry')
  manager.props.onCollaboration()
  await ui.settle()
  const collaboration = nodes(ui.tree).find(node => node.type?.name === 'SessionCollaboration')
  assert.ok(collaboration?.props.onOpenConversation)
  return collaboration.props.onOpenConversation
}

test('collaboration session handoff hides the overlay before calling the host', async t => {
  const ui = harness(t, {mode: 'cockpit', open(id, _dialog, overlay) {
    assert.equal(id, 'session-a')
    assert.equal(overlay.style.display, 'none', 'the modal must be hidden before host navigation starts')
  }})
  const open = await openCollaboration(ui)
  assert.ok(open, 'bound session should expose an open control')
  await open('session-a')
  await ui.settle()
  assert.equal(ui.toolsOverlay.style.display, 'none')
  assert.equal(ui.opener.focusCalls, 0, 'successful handoff must not pull focus back to the cockpit')
  const focusCalls = ui.toolsShell.focusCalls
  ui.focusOutside()
  assert.equal(ui.toolsShell.focusCalls, focusCalls, 'successful handoff must release the modal focus trap')
})

for (const asyncFailure of [false, true]) {
  test(`collaboration handoff restores the overlay after ${asyncFailure ? 'async' : 'sync'} host failure`, async t => {
    const failure = Promise.withResolvers()
    const ui = harness(t, {mode: 'cockpit', open(_id, _dialog, overlay) {
      assert.equal(overlay.style.display, 'none')
      if (asyncFailure) return failure.promise
      throw Error('host refused')
    }})
    const open = await openCollaboration(ui)
    assert.ok(open)
    const pending = open('session-a')
    if (asyncFailure) await ui.settle()
    if (asyncFailure) failure.reject(Error('host refused'))
    await assert.rejects(pending, /host refused/)
    await ui.settle()
    assert.equal(ui.toolsOverlay.style.display, '')
    assert.equal(ui.opener.focusCalls, 0)
    const focusCalls = ui.toolsShell.focusCalls
    ui.focusOutside()
    assert.ok(ui.toolsShell.focusCalls > focusCalls, 'a restored modal should trap focus again')
  })
}

test('collaboration handoff does not reopen the modal after the panel becomes inactive', async t => {
  const rejectOpen = Promise.withResolvers()
  const ui = harness(t, {mode: 'cockpit', open(_id, _dialog, overlay) {
    assert.equal(overlay.style.display, 'none')
    return rejectOpen.promise
  }})
  const open = await openCollaboration(ui)
  assert.ok(open)
  const pending = open('session-a')
  ui.setActive(false)
  await ui.settle()
  rejectOpen.reject(Error('host refused'))
  await assert.rejects(pending, /host refused/)
  await ui.settle()
  assert.equal(ui.toolsOverlay.style.display, 'none')
  assert.equal(ui.opener.focusCalls, 0)
})
