import assert from 'node:assert/strict'
import test from 'node:test'
import vm from 'node:vm'
import {setImmediate as tick} from 'node:timers/promises'
import {readClientSource} from '../scripts/client-bundle.mjs'

// A native <dialog> in the top layer paints a viewport-sized ::backdrop. When the
// workbench that owns it is hidden, the dialog collapses to nothing while that
// backdrop keeps swallowing every click on the page — the page goes dark and dead
// with no visible dialog to explain it. These cases pin the two rules that keep
// that from happening: a panel that is not active never enters the top layer, and
// a dialog without a box leaves it again.
const source = readClientSource().replace('export function buildClient', 'function buildClient') + '\nbuildClient'
const workspaces = [{id: 'a', title: '工作区 a', path: 'D:/a'}]
const binding = {bindingId: 'binding-a', slot: 'project-commander', revision: 1}
const session = {sessionId: 'session-a', title: '会话 a', binding}

function nodes(tree) {
  if (Array.isArray(tree)) return tree.flatMap(nodes)
  if (!tree || typeof tree !== 'object') return []
  return [tree, ...nodes(tree.children)]
}

function harness(t, {active, hasBox = true} = {}) {
  const calls = []
  const slots = [], dependencies = [], cleanup = []
  let cursor = 0, effects = [], tree, getPanel, refresh, observation = 0
  // `hasBox` models the panel that owns the dialog: a hidden ancestor collapses
  // the dialog to nothing, so it reports no client rects even while it is open.
  const dialog = {
    open: false, isConnected: true,
    showModal() { this.open = true },
    close() { this.open = false },
    getClientRects() { return hasBox && this.open ? [{}] : [] },
    addEventListener() {}, removeEventListener() {}, focus() {},
  }
  const opener = {isConnected: true, focusCalls: 0, focus() { this.focusCalls++ }}
  const toolsOverlay = {style: {display: 'none'}}
  const toolsShell = {focusCalls: 0, focus() { this.focusCalls++ }, contains: () => false, getClientRects() { return [] }, querySelectorAll: () => []}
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
    localStorage: {getItem: key => key.endsWith('manager.v1') ? JSON.stringify({mode: 'project', workspaceId: 'a'}) : null, setItem() {}},
    async fetch(url, init) {
      const input = init?.body ? JSON.parse(init.body) : null
      calls.push(input)
      let result
      if (!input) result = {capabilities: [], workspaces}
      else if (input.action === 'workspace-status') result = {workspace: {workspaceId: input.workspaceId, authorized: true, initialized: true}}
      else if (input.action === 'session-root-list') result = {workspaceId: input.workspaceId, sessions: [session]}
      else if (input.action === 'session-root-inspect') result = {bindings: [{...binding, workspaceId: 'a', sessionId: 'session-a'}]}
      else if (input.action === 'observe') result = {observedAt: String(++observation)}
      else result = {}
      return {ok: true, json: async () => url.endsWith('/session-link') ? {ok: true, data: result} : result}
    },
  })
  const ctx = {desktopWorkbenches: {register: (_config, panel) => { getPanel = panel }}, effect: fn => fn()}
  buildClient(React).apply(ctx)
  let panel = getPanel({active, service: {}, entry: {}})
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
  return {calls, dialog, opener, render, settle, get tree() { return tree }}
}

test('an inactive panel never puts the task board into the top layer', async t => {
  const ui = harness(t, {active: undefined})
  await ui.settle()
  // `active` is undefined while the host has not mounted the panel yet. Treating
  // that as "not false" opened the dialog inside a hidden ancestor: the backdrop
  // covered the whole page and every click died on it.
  assert.equal(ui.dialog.open, false)
})

test('a dialog without a box leaves the top layer instead of leaving a backdrop behind', async t => {
  const ui = harness(t, {active: true, hasBox: false})
  await ui.settle()
  // The owning panel is hidden, so the dialog has no box. It must not stay in the
  // top layer, because that layer paints a viewport-sized backdrop.
  assert.equal(ui.dialog.open, false)
})

test('a visible panel still opens the task board', async t => {
  const ui = harness(t, {active: true, hasBox: true})
  await ui.settle()
  // The guard must not close the dialog on the normal path.
  assert.equal(ui.dialog.open, true)
})
