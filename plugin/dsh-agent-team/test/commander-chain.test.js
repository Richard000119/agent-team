import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'

// Pins the commander chain: create session -> guided bind drawer with an
// explicit confirmation gate -> session-root-bind(overall-commander) -> the
// identity strip reflects the binding. The UI must never silently bind.
const source = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')

function harness() {
  let slots = [], cursor = 0, effects = []
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState: init => { const i = cursor++; if (!(i in slots)) slots[i] = typeof init === 'function' ? init() : init; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v }] },
    useEffect: fn => effects.push(fn),
    useRef: v => ({ current: v }),
    useCallback: fn => fn,
  }
  const ws = { id: 'ws', title: 'Fixture', path: 'D:/work/fixture', tracker: true }
  const calls = []
  let bindings = []
  const storage = new Map([['dsh-agent-team.manager.v1', JSON.stringify({ mode: 'project', workspaceId: 'ws' })]])
  const json = value => ({ ok: true, status: 200, json: async () => value })
  const fetch = async (url, init = {}) => {
    const body = init.body ? JSON.parse(init.body) : null
    calls.push({ url: String(url), body })
    if (String(url).endsWith('/session-link')) {
      if (body.action === 'session-root-inspect') return json({ ok: true, data: { bindings } })
      if (body.action === 'session-root-bind') {
        bindings = [{ bindingId: 'b1', slot: body.slot, sessionId: body.sessionId, workspaceId: body.workspaceId, revision: 1, modelState: 'ready' }]
        return json({ ok: true, data: { binding: bindings[0] } })
      }
      return json({ ok: true, data: {} })
    }
    if (!body) return json({ capabilities: ['overview', 'session-link', 'execution-details'], workspaces: [ws], defaultWorkspaceId: 'ws' })
    if (body.action === 'snapshot') return json({ projects: [{ slug: 'proj', metadata: { status: 'active' }, tasks: [{ id: 'T-1', title: 'Audit', status: 'in_progress', team: 'eng', role: 'worker', acceptance_criteria: ['a'] }] }], errors: [] })
    if (body.action === 'observe') return json({ summary: {}, sessions: [], observedAt: new Date().toISOString() })
    if (body.action === 'agents') return json({ root: { id: 'root-1', title: 'Commander', activity: 'idle' }, agents: [] })
    return json({})
  }
  let module
  vm.runInNewContext(source, {
    window: { __ModuleLoader__: { load: m => { module = m } } },
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {}, AbortController, Intl, Date, URL, fetch,
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    crypto: { randomUUID: () => 'uuid-' + Math.random().toString(36).slice(2) },
  })
  let Panel
  const store = { getSnapshot: () => ({ byId: { 'root-1': { id: 'root-1', parentId: null, cwd: ws.path, title: 'Commander' } } }), subscribe: () => () => {} }
  const ctx = { sessions: { list: store }, workspaces: { list: { getSnapshot: () => ({ items: [ws] }), subscribe: () => () => {} } }, remote: { session: {} } }
  const service = { defaultWorkspace: () => ({ workspaceId: 'ws', path: ws.path }), currentSession: () => 'root-1', state: { sessionBindings: { 'root-1': 'entry' } }, ensureSession: async () => 'root-1' }
  module.factory(() => React).apply({ ...ctx, desktopWorkbenches: { register: (_e, c) => { Panel = c } }, effect: fn => fn() })
  const element = Panel({ active: true, service, entry: { id: 'entry' }, ctx })
  const nodes = node => { const out = []; const walk = n => { if (!n || typeof n !== 'object') return; out.push(n); for (const c of n.children || []) Array.isArray(c) ? c.forEach(walk) : walk(c) }; walk(node); return out }
  const text = node => { const out = []; const walk = n => { if (typeof n === 'string') out.push(n); else if (n && typeof n === 'object') for (const c of n.children || []) Array.isArray(c) ? c.forEach(walk) : walk(c) }; walk(node); return out.join('') }
  function render() {
    cursor = 0
    const tree = element.type(element.props)
    const pending = effects; effects = []
    for (const fn of pending) fn()
    return tree
  }
  async function settle() { for (let i = 0; i < 6; i++) { render(); await new Promise(r => setImmediate(r)) } return render() }
  return { calls, render, settle, nodes, text, get bindings() { return bindings } }
}

test('commander chain: unbound strip, gated bind drawer, bind contract, identity refresh', async () => {
  const h = harness()
  let tree = await h.settle()
  const agentsTab = h.nodes(tree).find(n => n.type === 'button' && h.text(n).startsWith('Agent 团队'))
  assert.ok(agentsTab, 'agents tab')
  agentsTab.props.onClick()
  tree = await h.settle()
  assert.match(h.text(tree), /未绑定/)
  const bindButton = h.nodes(tree).find(n => n.type === 'button' && h.text(n) === '绑定为总指挥…')
  assert.ok(bindButton, 'bind entry visible for unbound root')
  bindButton.props.onClick()
  tree = h.render()
  const confirmLabel = h.nodes(tree).find(n => n.type === 'label' && h.text(n).includes('我确认将此根会话绑定为总指挥'))
  assert.ok(confirmLabel, 'confirmation gate present')
  const submit = h.nodes(tree).find(n => n.type === 'button' && h.text(n) === '确认绑定')
  assert.ok(submit.props.disabled, 'bind must stay disabled before confirmation')
  const checkbox = h.nodes(confirmLabel).find(n => n.type === 'input' && n.props.type === 'checkbox')
  checkbox.props.onChange({ target: { checked: true } })
  tree = h.render()
  const submit2 = h.nodes(tree).find(n => n.type === 'button' && h.text(n) === '确认绑定')
  assert.ok(!submit2.props.disabled, 'confirmation enables bind')
  const form = h.nodes(tree).find(n => n.type === 'form' && h.nodes(n).includes(submit2))
  form.props.onSubmit({ preventDefault() {} })
  tree = await h.settle()
  const bind = h.calls.find(c => c.body?.action === 'session-root-bind')
  assert.ok(bind, 'bind action sent')
  assert.equal(bind.body.slot, 'overall-commander')
  assert.equal(bind.body.sessionId, 'root-1')
  assert.equal(bind.body.expectedRevision, 0)
  assert.match(h.text(tree), /操作成功/)
  assert.match(h.text(tree), /总指挥 · 模型状态 ready/)
})

test('creating a commander session guides straight into the bind drawer', async () => {
  const h = harness()
  let tree = await h.settle()
  const agentsTab = h.nodes(tree).find(n => n.type === 'button' && h.text(n).startsWith('Agent 团队'))
  agentsTab.props.onClick()
  tree = await h.settle()
  const create = h.nodes(tree).find(n => n.type === 'button' && h.text(n) === '创建本工作台 Commander')
  assert.ok(create)
  create.props.onClick()
  tree = h.render()
  const confirmCreate = h.nodes(tree).find(n => n.type === 'button' && h.text(n) === '确认创建会话（不执行）')
  assert.ok(confirmCreate, 'create confirmation drawer')
  confirmCreate.props.onClick()
  tree = await h.settle()
  assert.match(h.text(tree), /绑定为总指挥/)
  assert.match(h.text(tree), /我确认将此根会话绑定为总指挥/)
})