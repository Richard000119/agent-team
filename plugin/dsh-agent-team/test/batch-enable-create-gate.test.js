import test from 'node:test'
import assert from 'node:assert/strict'
import { createOrgBindingWorkbench } from '../src/org-binding-form.js'

// 批量设置的两条操作者裁定（2026-11-28）：
//   1. 未启用协作的目录 → 「启用协作」可用、「创建」不可用（并说明是哪几个目录）；
//   2. 创建只有一个动作：建会话 + 把身份说明作为第一条消息投递，
//      不再有「创建」与「创建并下发」两个按钮，也没有“只建不发”的勾选。
// 本文件只新增用例，不改写既有 project-commanders-client.test.js。

function fakeReact() {
  const runtime = { slots: [], deps: [], cursor: 0, queue: [] }
  return {
    runtime,
    React: {
      createElement(type, props, ...children) { return { type, props: props || {}, children } },
      useState(initial) {
        const i = runtime.cursor++
        if (!(i in runtime.slots)) runtime.slots[i] = typeof initial === 'function' ? initial() : initial
        return [runtime.slots[i], value => { runtime.slots[i] = typeof value === 'function' ? value(runtime.slots[i]) : value }]
      },
      useEffect(fn, deps = []) {
        const i = runtime.cursor++
        if (!runtime.deps[i] || deps.some((d, j) => d !== runtime.deps[i][j])) { runtime.deps[i] = deps; runtime.queue.push(() => fn()) }
      },
    },
  }
}

const flatten = tree => Array.isArray(tree) ? tree.flatMap(flatten) : tree && typeof tree === 'object' ? [tree, ...(tree.children || []).flatMap(flatten)] : []
const text = node => Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.children) : String(node ?? '')
const buttons = tree => flatten(tree).filter(n => n.type === 'button')
const buttonByText = (tree, needle) => buttons(tree).find(b => text(b).includes(needle))

const catalog = { groups: [{ id: 'localhost', name: 'localhost', models: [{ id: 'MiniMax-M3', name: 'MiniMax-M3', defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }] }] }] }
const workspaces = [
  { id: 'station', title: '指挥站A', path: 'D:/station' },
  { id: 'ready', title: '已启用工作区', path: 'D:/ready' },
  { id: 'cold', title: '未启用工作区', path: 'D:/cold' },
]

async function harness(t, { statusRows }) {
  const { React, runtime } = fakeReact()
  const calls = []
  const api = async body => { calls.push(JSON.parse(JSON.stringify(body))); return { ok: true, rows: [] } }
  const collaborationApi = async body => { if (body.action === 'model-catalog') return catalog; return { ok: true } }
  const { ProjectCommanders } = createOrgBindingWorkbench(React, { api, collaborationApi })
  let props = { workspaceId: 'station', standalone: true, workspaceList: workspaces, statusRows, onChanged: () => {} }
  let tree
  const render = () => {
    const previous = runtime.cursor
    runtime.cursor = 0
    tree = ProjectCommanders(props)
    runtime.queue.splice(0).forEach(fn => fn())
    runtime.cursor = previous
    return tree
  }
  const view = {
    render,
    setStatus(rows) { props = { ...props, statusRows: rows }; return render() },
  }
  t.after(() => {})
  for (let i = 0; i < 6; i += 1) { await Promise.resolve(); render() }
  const labels = () => flatten(tree).filter(n => n.type === 'label')
  const checkRow = async title => {
    const row = labels().find(label => text(label).includes(title))
    assert.ok(row, 'missing row ' + title)
    const input = flatten(row).find(n => n.type === 'input')
    input.props.onChange()
    for (let i = 0; i < 3; i += 1) { await Promise.resolve(); tree = view.render() }
  }
  const click = async needle => {
    const button = buttonByText(tree, needle)
    assert.ok(button, 'missing button ' + needle)
    assert.equal(!!button.props.disabled, false, needle + ' must be enabled')
    await button.props.onClick()
    for (let i = 0; i < 3; i += 1) { await Promise.resolve(); tree = view.render() }
  }
  return { view, calls, checkRow, click, get tree() { return tree }, refresh() { tree = view.render(); return tree } }
}

const enabledStatus = [
  { workspaceId: 'station', enabled: true, commanderKnown: true, overallCommander: { sessionId: 's-station', modelState: 'ready' } },
  { workspaceId: 'ready', enabled: true, commanderKnown: true, projectCommander: { sessionId: 's-ready', modelState: 'ready' } },
  { workspaceId: 'cold', enabled: false, commanderKnown: true, projectCommander: null },
]

test('an un-enabled directory keeps 启用 available but 创建 disabled, and names it', async t => {
  const ui = await harness(t, { statusRows: enabledStatus })
  await ui.checkRow('未启用工作区')
  assert.equal(!!buttonByText(ui.tree, '启用选中的 1 个目录协作').props.disabled, false)
  assert.equal(!!buttonByText(ui.tree, '创建项目指挥').props.disabled, true)
  assert.match(text(ui.tree), /以下目录尚未启用协作，需先启用才能创建项目指挥：未启用工作区/)
})

test('once the directory is enabled the same button becomes usable', async t => {
  const ui = await harness(t, { statusRows: enabledStatus })
  await ui.checkRow('未启用工作区')
  assert.equal(!!buttonByText(ui.tree, '创建项目指挥').props.disabled, true)
  ui.view.setStatus(enabledStatus.map(row => row.workspaceId === 'cold' ? { ...row, enabled: true } : row))
  await Promise.resolve()
  assert.equal(!!buttonByText(ui.tree, '创建项目指挥').props.disabled, false)
  assert.doesNotMatch(text(ui.tree), /尚未启用协作，需先启用/)
})

test('creating is exactly one action and always delivers the identity descriptor', async t => {
  const ui = await harness(t, { statusRows: enabledStatus })
  await ui.checkRow('指挥站A')
  await ui.checkRow('已启用工作区')
  // 只有一个创建动作：没有「启用协作并创建」，也没有“只建不发”的勾选。
  assert.equal(buttons(ui.tree).filter(b => /创建/.test(text(b))).length, 1, 'only one create button may exist')
  assert.doesNotMatch(text(ui.tree), /创建后发送身份说明/)
  assert.doesNotMatch(text(ui.tree), /启用协作并创建/)
  await ui.click('创建项目指挥')
  const create = ui.calls.filter(call => call.action === 'project-commanders-ensure')
  assert.equal(create.length, 1)
  assert.equal(create[0].deliverIdentity, true, 'identity must always be delivered on create')
  assert.deepEqual(create[0].workspaceIds, ['station', 'ready'])
  assert.equal(ui.calls.some(call => call.withCommanders === true), false, 'the merged enable+create path must be gone')
})

test('quick select and status filter isolate unenabled workspaces in batch setup', async t => {
  const ui = await harness(t, { statusRows: enabledStatus })
  await ui.click('选未启用')
  assert.equal(!!buttonByText(ui.tree, '启用选中的 1 个目录协作').props.disabled, false)
  assert.equal(!!buttonByText(ui.tree, '创建项目指挥').props.disabled, true)
  assert.match(text(ui.tree), /以下目录尚未启用协作，需先启用才能创建项目指挥：未启用工作区/)
  await ui.click('未启用 1')
  const items = flatten(ui.tree).filter(n => n.type === 'label' && n.props?.className === 'atw-bulk-item')
  assert.equal(items.length, 1)
  assert.match(text(items[0]), /未启用工作区/)
})

test('enable keeps the scope and never asks for a model', async t => {
  const ui = await harness(t, { statusRows: enabledStatus })
  await ui.checkRow('未启用工作区')
  await ui.click('启用选中的 1 个目录协作')
  const enable = ui.calls.filter(call => call.action === 'workspaces-ensure')
  assert.equal(enable.length, 1)
  assert.deepEqual(enable[0].workspaceIds, ['cold'])
  assert.equal('selection' in enable[0], false, 'enabling must not provision a commander')
})
