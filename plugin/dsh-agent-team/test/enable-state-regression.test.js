import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'

// Regression guard for two field failures reported from the cockpit:
//   1. the global workspace index recorded initialized:false right after a
//      successful enable, contradicting workspace-status forever;
//   2. the 「启用团队协作」 form stayed mounted after a finished enable because a
//      local request journal still existed, so an enabled workspace kept offering
//      an enable that could never be submitted again.

const source = await readFile(new URL('../src/client.js', import.meta.url), 'utf8')
const component = source.slice(source.indexOf('  function WorkspaceDetails('), source.indexOf('  function Manager('))
const key = 'dsh-agent-team.enable.v1:w'

function harness({ pending = null, statusWorkspace = null } = {}) {
  const slots = [], effects = [], calls = [], storage = new Map(pending ? [[key, JSON.stringify(pending)]] : [])
  let cursor = 0, tree
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity) })
  const context = {
    h,
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], v => { slots[i] = typeof v === 'function' ? v(slots[i]) : v }] },
    useRef(initial) { const i = cursor++; return slots[i] || (slots[i] = { current: initial }) },
    useEffect(fn, deps) { const i = cursor++; if (!slots[i]) { slots[i] = deps; effects.push(fn) } },
    asText: v => typeof v === 'string' ? v : JSON.stringify(v),
    uiFailure: e => e.message,
    uiReason: v => v,
    requestId: () => 'new-id',
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v), removeItem: k => storage.delete(k) },
    api: async body => {
      calls.push(JSON.parse(JSON.stringify(body)))
      if (body.action === 'workspace-status') return { workspace: { workspaceId: 'w', canonicalRoot: '/isolated', registered: true, authorized: true, writable: true, initialized: false, ...(statusWorkspace || {}) }, reasons: {} }
      if (body.action === 'workspace-migration-preview') return { workspace: { workspaceId: 'w', canonicalRoot: '/isolated' }, readOnly: true, dryRun: true, identityRegistration: { fingerprint: 'fp1', candidates: [] } }
      return { ok: true, replayed: false }
    },
  }
  vm.runInNewContext(component + ';this.Component=WorkspaceDetails', context)
  const render = () => { cursor = 0; tree = context.Component({ workspaceId: 'w', workspaces: [] }); return tree }
  const nodes = () => { const out = []; const visit = n => { if (n && typeof n === 'object') { out.push(n); n.children?.forEach(visit) } }; visit(tree); return out }
  const text = () => nodes().flatMap(n => n.children.filter(c => typeof c === 'string')).join('\n')
  async function flush() { for (const effect of effects.splice(0)) effect(); await new Promise(r => setImmediate(r)); render() }
  async function click(label) {
    const button = nodes().find(n => n.type === 'button' && n.children.includes(label))
    assert.ok(button, label)
    assert.equal(!!button.props.disabled, false, label + ' should be enabled')
    await button.props.onClick(); await flush()
  }
  const setCheck = (name, value = true) => { const input = nodes().find(n => n.type === 'input' && n.props.name === name); assert.ok(input, name); input.props.onChange({ target: { checked: value } }); render() }
  async function submit() { await nodes().find(n => n.type === 'form').props.onSubmit({ preventDefault() {} }); await flush() }
  render()
  return { flush, click, setCheck, submit, render, text, calls, storage, nodes }
}

test('enable form is offered while the workspace is not enabled', async () => {
  const ui = harness()
  await ui.flush()
  assert.match(ui.text(), /启用团队协作/)
})

test('an enabled workspace never re-offers the enable form, and the retained journal is only reported', async () => {
  const original = { action: 'workspace-enable', workspaceId: 'w', requestId: 'done-id', confirmed: true, identityDecision: { fingerprint: 'fp1', newProjectSlugs: [] } }
  const ui = harness({ pending: original, statusWorkspace: { initialized: true } })
  await ui.flush()
  assert.doesNotMatch(ui.text(), /确认启用团队协作/, 'a finished enable must not keep an un-submittable form on screen')
  assert.doesNotMatch(ui.text(), /原请求不可重试/)
  assert.match(ui.text(), /已处于启用状态/, 'the retained journal must still be reported')
  assert.match(ui.text(), /done-id/)
  assert.deepEqual(JSON.parse(ui.storage.get(key)), original, 'the journal itself is evidence and stays untouched')
})

test('a pending request stays recoverable while the workspace is still not enabled', async () => {
  const original = { action: 'workspace-enable', workspaceId: 'w', requestId: 'pending-id', confirmed: true, identityDecision: { fingerprint: 'fp1', newProjectSlugs: [] } }
  const ui = harness({ pending: original })
  await ui.flush()
  assert.match(ui.text(), /pending-id/)
  assert.match(ui.text(), /原启用请求/)
  await ui.click('只读预检身份登记')
  assert.ok(ui.calls.some(c => c.action === 'workspace-migration-preview' && c.enableRequestId === 'pending-id'))
})
