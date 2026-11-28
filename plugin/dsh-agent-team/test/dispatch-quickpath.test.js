import test from 'node:test'
import assert from 'node:assert/strict'
import { setImmediate as tick } from 'node:timers/promises'
import { createDispatchWorkbench } from '../src/dispatch-form.js'
import { renderSessionPicker } from '../src/session-picker.js'

// P0 轻量化守门：默认自动路由、记住上一目标、四段骨架。
// 这三项都不能改变授权语义 —— 目标始终由服务端重新解析，本地只记住“形状”。
const nodes = tree => !tree || typeof tree !== 'object' ? [] : [tree, ...(tree.children || []).flat(Infinity).flatMap(nodes)]
const text = node => Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.children) : String(node ?? '')
const find = (tree, predicate) => { const node = nodes(tree).find(predicate); assert.ok(node, 'expected control'); return node }

async function harness(t, { storage = new Map(), slot = 'project-commander', station = null, prefill = {} } = {}) {
  let runtime
  const previous = globalThis.localStorage
  Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: { getItem: key => storage.get(key) ?? null, setItem: (key, value) => storage.set(key, value) } })
  t.after(() => Object.defineProperty(globalThis, 'localStorage', { configurable: true, value: previous }))
  const bindings = slot === null
    ? []
    : [{ bindingId: 'real-binding', sessionId: 'root-real', workspaceId: 'wa', slot, revision: 2, modelState: 'ready' }]
  // 指挥站：总指挥绑定落在另一个目录（station），它的会话也不属于本工作区。
  if (station) bindings.push({ bindingId: 'overseer-binding', sessionId: 'root-station', workspaceId: station, slot: 'overall-commander', revision: 1, modelState: 'ready' })
  const roots = [{ sessionId: 'root-real', title: 'Real root', modelState: 'ready' }, { sessionId: 'ordinary-root', title: 'Ordinary root', modelState: 'ready' }, ...(station ? [{ sessionId: 'root-station', title: 'Station root', modelState: 'ready' }] : [])]
  const workspaceList = [{ id: 'wa', title: 'Workspace A' }, ...(station ? [{ id: station, title: '指挥站A' }] : [])]
  async function collaborationApi(body) {
    if (body.action === 'session-root-inspect') return { bindings }
    return { workspaceId: body.workspaceId, sessions: roots }
  }
  async function api(body) {
    if (!body) return { features: { unifiedDispatch: true }, taskDispatch: { enabled: true, reason: null } }
    if (body.action === 'workspace-status') return { workspace: { workspaceId: 'wa', canonicalRoot: '/isolated', registered: true, authorized: true, writable: true, initialized: true } }
    if (body.action === 'p0-read') return { data: { binding: { workspaceKey: 'k' }, missions: [] } }
    if (body.action === 'agents') return { root: { id: body.rootSessionId }, agents: [] }
    return {}
  }
  const React = {
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) { const i = runtime.cursor++; if (!(i in runtime.slots)) runtime.slots[i] = typeof initial === 'function' ? initial() : initial; return [runtime.slots[i], value => { runtime.slots[i] = typeof value === 'function' ? value(runtime.slots[i]) : value }] },
    useRef(initial) { const i = runtime.cursor++; return runtime.slots[i] ||= { current: initial } },
    useEffect(fn, deps = []) { const i = runtime.cursor++; if (!runtime.deps[i] || deps.some((d, j) => d !== runtime.deps[i][j])) { runtime.deps[i] = deps; runtime.queue.push(() => { runtime.cleanups[i]?.(); runtime.cleanups[i] = fn() }) } },
  }
  const module = createDispatchWorkbench(React, { api, collaborationApi, renderSessionPicker, DraftAssistant: function DraftAssistant() {} })
  const view = {
    slots: [], deps: [], queue: [], cleanups: [], cursor: 0, tree: null,
    props: { workspaceId: 'wa', workspaces: workspaceList, prefill },
    render() { runtime = this; this.cursor = 0; this.tree = module.TaskDispatch(this.props); this.queue.splice(0).forEach(fn => fn()); return this.tree },
    async settle() { for (let i = 0; i < 10; i += 1) { this.render(); await tick() } return this.tree },
    unmount() { this.cleanups.forEach(fn => fn?.()) },
  }
  t.after(() => view.unmount())
  await view.settle()
  const control = name => find(view.tree, n => n.props?.['aria-label'] === name)
  async function click(label) {
    const button = find(view.tree, n => n.type === 'button' && text(n) === label)
    assert.equal(!!button.props.disabled, false, label + ' disabled')
    await button.props.onClick?.(); await view.settle()
  }
  return { view, control, click, storage, text: () => text(view.tree) }
}

test('dispatch defaults to auto routing and needs no manual target pick', async t => {
  const ui = await harness(t)
  assert.equal(ui.control('下发目标类型').props.value, 'auto')
  assert.match(ui.text(), /自动选定/)
  await ui.click('下一步：正文')
  assert.ok(ui.control('下发正文'), 'auto target must reach the body step without an extra pick')
})

test('a workspace with only the global overseer falls back to it instead of a dead auto default', async t => {
  // agent-team-uat today: overall-commander bound, no project commander. `auto` cannot
  // resolve, so the form must offer the real overseer rather than leave the operator stuck.
  const ui = await harness(t, { slot: 'overall-commander' })
  assert.equal(ui.control('下发目标类型').props.value, 'commander', 'must fall back to the explicit commander list')
  assert.match(ui.text(), /总指挥/)
  await ui.click('下一步：正文')
  assert.ok(ui.control('下发正文'), 'the overseer must be dispatchable without extra picks')
})

test('the form names its directory: 指挥站 where the overseer lives, 工作区 elsewhere', async t => {
  const station = await harness(t, { slot: 'overall-commander' })
  assert.match(station.text(), /当前签发目录：指挥站（总指挥所在）/)
  const workspace = await harness(t)
  assert.match(workspace.text(), /当前签发目录：工作区/)
  assert.doesNotMatch(workspace.text(), /当前签发目录：指挥站/)
})

test('a workspace lists the station overseer as a cross-directory target', async t => {
  const ui = await harness(t, { station: 'station-a' })
  // 本工作区仍只有自己的项目指挥；总指挥来自指挥站，分组里必须写明是指挥站。
  ui.control('下发目标类型').props.onChange({ target: { value: 'commander' } })
  await ui.view.settle()
  const picker = ui.control('下发目标')
  const options = nodes(picker).filter(n => n.type === 'option' && n.props.value)
  assert.ok(options.length >= 2, 'both the local commander and the station overseer must be offered')
  const stationOption = options.find(option => text(option).includes('总指挥'))
  assert.ok(stationOption, 'the overseer must be an explicit option')
  // 选项文案必须同时点名「总指挥」和它所属的指挥站目录，避免与工作区项目指挥混淆。
  assert.match(text(stationOption), /总指挥/)
  assert.match(text(stationOption), /指挥站A/, 'the option must name the station directory')
  const stationGroup = nodes(picker).filter(n => n.type === 'optgroup' && /指挥站/.test(String(n.props.label)))
  assert.ok(stationGroup.length > 0, 'the overseer must sit under a 指挥站 group, not under the workspace')
  // 选它必须能进正文步（服务端已允许跨目录下发给总指挥）。
  ui.control('下发目标').props.onChange({ target: { value: stationOption.props.value } })
  await ui.view.settle()
  await ui.click('下一步：正文')
  assert.ok(ui.control('下发正文'))
  assert.match(ui.text(), /总指挥/)
})

test('the 下发给总指挥 entry preselects the overseer from any workspace', async t => {
  const ui = await harness(t, { station: 'station-a', prefill: { preferOverseer: true } })
  assert.equal(ui.control('下发目标类型').props.value, 'commander', 'the overseer entry must open the commander list')
  await ui.click('下一步：正文')
  assert.match(ui.text(), /总指挥/)
  assert.ok(ui.control('下发正文'), 'one click must be enough to reach the body')
})

test('a remembered target is restored only when it still resolves', async t => {
  const storage = new Map([['dsh-agent-team.task-dispatch.last.v1:wa', JSON.stringify({ kind: 'session', target: { kind: 'session', sessionId: 'ordinary-root' } })]])
  const ui = await harness(t, { storage })
  assert.equal(ui.control('下发目标类型').props.value, 'session')
  await ui.click('下一步：正文')
  assert.ok(ui.control('下发正文'), 'the remembered target should restore the picker selection')
})

test('a remembered target that no longer resolves is ignored, never forced', async t => {
  const storage = new Map([['dsh-agent-team.task-dispatch.last.v1:wa', JSON.stringify({ kind: 'session', target: { kind: 'session', sessionId: 'archived-root' } })]])
  const ui = await harness(t, { storage })
  const button = find(ui.view.tree, n => n.type === 'button' && text(n) === '下一步：正文')
  assert.equal(button.props.disabled, true, 'an unknown target must not be treated as chosen')
})

test('the four-section skeleton is inserted into the body and persisted as a draft', async t => {
  const ui = await harness(t)
  await ui.click('下一步：正文')
  ui.control('下发正文').props.onChange({ target: { value: '已有正文' } })
  await ui.view.settle()
  await ui.click('插入四段骨架（目标 / 验收 / 证据 / 依赖）')
  const value = ui.control('下发正文').props.value
  assert.match(value, /^已有正文\n【目标】/)
  for (const section of ['【目标】', '【验收】', '【证据】', '【依赖】']) assert.ok(value.includes(section), section)
  assert.equal(JSON.parse(ui.storage.get('dsh-agent-team.task-dispatch.draft.v1:wa')).text, value, 'the draft must match the textarea')
})
