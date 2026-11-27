import test from 'node:test'
import assert from 'node:assert/strict'
import {createOrgBindingWorkbench} from '../src/org-binding-form.js'

// Minimal renderer: enough for the standalone bulk pane (useState + useEffect only).
// It fails loudly if any child is a plain object, which is exactly React error #31.
function fakeReact() {
  const runtime = {slots: [], deps: [], cursor: 0, queue: []}
  const React = {
    createElement(type, props, ...children) { return {type, props: props || {}, children} },
    useState(initial) {
      const i = runtime.cursor++
      if (!(i in runtime.slots)) runtime.slots[i] = typeof initial === 'function' ? initial() : initial
      return [runtime.slots[i], value => { runtime.slots[i] = typeof value === 'function' ? value(runtime.slots[i]) : value }]
    },
    useEffect(fn, deps = []) {
      const i = runtime.cursor++
      if (!runtime.deps[i] || deps.some((d, j) => d !== runtime.deps[i][j])) {
        runtime.deps[i] = deps
        runtime.queue.push(() => fn())
      }
    },
  }
  return {React, runtime}
}

const flatten = tree => Array.isArray(tree) ? tree.flatMap(flatten) : tree && typeof tree === 'object' ? [tree, ...(tree.children || []).flatMap(flatten)] : []
const text = node => Array.isArray(node) ? node.map(text).join('') : node && typeof node === 'object' ? text(node.children) : String(node ?? '')

test('bulk pane renders {id,name} efforts without passing objects as children', async () => {
  const catalog = {
    groups: [{
      id: 'deepseek-official', name: 'DeepSeek',
      models: [{id: 'deepseek-flash', name: 'DeepSeek-V4.1-Flash', efforts: [{id: 'off', name: 'Off'}, {id: 'high', name: 'High'}], defaultEffort: 'high'}],
    }],
  }
  const {React, runtime} = fakeReact()
  const api = async () => ({ok: true, rows: []})
  const collaborationApi = async body => { assert.equal(body.action, 'model-catalog'); return catalog }
  const {ProjectCommanders} = createOrgBindingWorkbench(React, {api, collaborationApi})
  const view = {
    render() {
      const previous = runtime.cursor
      runtime.cursor = 0
      const tree = ProjectCommanders({workspaceId: 'w', standalone: true})
      runtime.queue.splice(0).forEach(fn => fn())
      runtime.cursor = previous
      return tree
    },
  }
  let tree = view.render()
  for (let i = 0; i < 6; i++) { await Promise.resolve(); tree = view.render() }
  const nodes = flatten(tree)
  assert.ok(nodes.length > 0)
  // Every rendered node must be an element; a raw catalog entry here is React error #31.
  assert.deepEqual(nodes.filter(node => !node.type), [])
  const options = nodes.filter(n => n.type === 'option').map(n => text(n))
  assert.ok(options.includes('Off'), 'effort ids are offered by name: ' + options.join('|'))
  assert.ok(options.includes('High'))
  assert.ok(!options.some(label => label.includes('[object Object]')))
})
