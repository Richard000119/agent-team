import {readClientSource} from '../scripts/client-bundle.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'
import vm from 'node:vm'

// Load-bearing tests for the gaps the sixth-round independent review found.
//
// V-1: `typeof x === 'object'` is TRUE for arrays, so an acceptance record
//      that arrived in a malformed ARRAY shape passed the "is it projected"
//      check and the task was then listed as pending with the label
//      「（审核已通过）」 — an unknown state presented as an approved one.
// V-2: the label's catch-all branch claimed 「（审核已通过）」 for any
//      decision value outside the known set.
//
// Both are the same class of defect the previous rounds kept finding: the
// source behaviour was correct for the shapes that had fixtures, and wrong
// for the shapes that did not.

const source = readClientSource()

const task = (id, overrides = {}) => ({
  id, title: `任务${id}`, team: 'engineering', role: 'developer', status: 'completed',
  depends_on: [], description: '描述', acceptance_criteria: ['验收'], artifacts: [], summary: '摘要',
  review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' },
  userAcceptance: { submissionKey: `k-${id}`, latest: null, history: [], stale: false },
  ...overrides,
})
// A task with NO review at all (the ledger may not carry one).
const withoutReview = (id, overrides = {}) => {
  const t = task(id, overrides)
  delete t.review
  return t
}

async function harness({ tasks = [], capabilities = ['task-acceptance'] } = {}) {
  const slots = [], deps = [], refs = [], effects = []
  let cursor = 0, refCursor = 0, effectCursor = 0, tree, Panel, calls = []
  const storage = new Map()
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }]
    },
    useRef(value) { const i = refCursor++; return refs[i] ||= { current: value } },
    useCallback: x => x,
    useEffect(fn, next) { const i = effectCursor++; if (!deps[i] || next.some((v, n) => v !== deps[i][n])) { deps[i] = next; effects.push(() => { deps[i] && (deps[i].deps || []); fn() }) } },
  }
  const project = { slug: 'fixture', metadata: { slug: 'fixture', goal: '目标' }, tasks, goal: '目标', events: [] }
  const context = {
    window: { __ModuleLoader__: { load(value) { Panel = value } } },
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    AbortController, Intl, Date, URL,
    crypto: { randomUUID },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    async fetch(url, options) {
      const body = JSON.parse(options.body)
      calls.push(body)
      let data
      switch (body.action) {
        case 'snapshot': data = { ok: true, projects: [project], errors: [] }; break
        case 'observe': data = { ok: true, observedAt: 'x', sessions: [] }; break
        default: data = { ok: true, capabilities }
      }
      return { ok: true, status: 200, json: async () => data }
    },
  }
  vm.runInNewContext(`window.__ModuleLoader__.load({factory:()=>{${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(React)}})`, { ...context, React })
  const client = Panel.factory()
  const trap = new Proxy({}, { get() { return () => ({}) } })
  client.apply({ desktopWorkbenches: { register(entry, fn) { Panel = fn } }, effect: fn => fn(), sessions: trap, remote: trap })
  storage.set('dsh-agent-team.manager.v1', JSON.stringify({ mode: 'project', workspaceId: 'ws-1' }))
  const panel = Panel({ active: true, service: trap, entry: {} })
  const flatten = node => !node || typeof node !== 'object' ? [] : [node, ...(node.children || []).flat(Infinity).flatMap(flatten)]
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  async function flush(rounds = 4) {
    for (let n = 0; n < rounds; n++) {
      cursor = 0; refCursor = 0
      tree = panel.type(panel.props)
      const work = effects.splice(0)
      work.forEach(fn => fn())
      await new Promise(resolve => setImmediate(resolve))
    }
    cursor = 0; refCursor = 0
    tree = panel.type(panel.props)
  }
  await flush(8)
  const boardTab = flatten(tree).find(n => n.type === 'button' && text(n) === '任务看板')
  assert.ok(boardTab, 'the task board tab must exist')
  boardTab.props.onClick()
  await flush(4)
  const nodes = () => flatten(tree)
  return {
    text: node => (node === undefined ? text(tree) : text(node)),
    calls, flush, nodes,
    bannerText: () => text(nodes().find(n => n.props?.className === 'atw-banner')),
  }
}

test('an acceptance record in a malformed ARRAY shape is not a pending decision (V-1)', async () => {
  // `typeof [] === 'object'`, so the "is this record projected?" check must
  // exclude arrays explicitly. Without that, this task is listed as pending
  // and labelled 「（审核已通过）」 — claiming approval the ledger never gave.
  const h = await harness({
    tasks: [task('T-array', { userAcceptance: [] })],
  })
  const banner = h.bannerText()
  assert.doesNotMatch(banner, /T-array/, 'a malformed array record must not be listed as pending')
  assert.doesNotMatch(banner, /（审核已通过）/, 'an unknown record shape must never be labelled as approved')
  assert.match(banner, /待你决定：0 项/)
})

test('an acceptance record in a malformed STRING shape is not a pending decision (V-1)', async () => {
  const h = await harness({
    tasks: [task('T-string', { userAcceptance: 'corrupted' })],
  })
  const banner = h.bannerText()
  assert.doesNotMatch(banner, /T-string/)
  assert.doesNotMatch(banner, /（审核已通过）/)
  assert.match(banner, /待你决定：0 项/)
})

test('a decision value the workbench does not recognise is never presented as approved (V-2)', async () => {
  // A future backend could send a decision value this build does not know.
  //
  // The observable contract is over EVERY combination of stale / review
  // state that can occur, not one hand-picked shape: such a task must never
  // be in the pending list, and it must never be labelled 「（审核已通过）」.
  //
  // The label is the part that matters most to a user: an unknown state
  // presented as an approval is the failure mode this whole feature exists
  // to prevent.
  // The cells that actually distinguish: stale delivery + an unknown
  // decision. The fresh cells are included as a contract check.
  const shapes = [
    { name: 'stale + approved', review: { approved: true }, stale: true },
    { name: 'stale + rejected', review: { approved: false }, stale: true },
    { name: 'stale + no review', review: undefined, stale: true },
    { name: 'fresh + approved', review: { approved: true }, stale: false },
    { name: 'fresh + rejected', review: { approved: false }, stale: false },
  ]
  for (const shape of shapes) {
    const h = await harness({
      tasks: [
        (shape.review === undefined ? withoutReview : task)(`T-weird-${shape.name.replace(/\W+/g, '-')}`, {
          ...(shape.review ? { review: { ...shape.review, reviewer: 'r', at: '2026-01-01T00:00:00Z' } } : {}),
          userAcceptance: {
            submissionKey: 'k', stale: shape.stale,
            latest: { decision: 'weird_future_value', at: '2026-01-01T00:00:00Z', submissionKey: 'k' },
            history: [],
          },
        }),
      ],
    })
    const banner = h.bannerText()
    assert.doesNotMatch(banner, /T-weird/, `unknown decision must not be pending (${shape.name})`)
    assert.doesNotMatch(banner, /（审核已通过）/, `unknown decision must not be presented as approved (${shape.name})`)
    assert.match(banner, /待你决定：0 项/, `an unknown decision must leave nothing pending (${shape.name})`)
  }
})

test('a task whose review passed but whose decision value is unknown is not labelled as approved (V-2)', async () => {
  // `latest` is present but carries a value outside the known set, and the
  // delivery has not moved. The filter must not admit it, and if any path
  // did admit it, the label must not say 「（审核已通过）」.
  const h = await harness({
    tasks: [
      task('T-unknown-approved', {
        userAcceptance: {
          submissionKey: 'k', stale: false,
          latest: { decision: 'accepted_v2', at: '2026-01-01T00:00:00Z', submissionKey: 'k' },
          history: [],
        },
      }),
    ],
  })
  const banner = h.bannerText()
  assert.doesNotMatch(banner, /T-unknown-approved/, 'an unknown decision value must not enter the pending list')
  assert.doesNotMatch(banner, /（审核已通过）/)
  assert.match(banner, /待你决定：0 项/)
})

test('the two known decision values keep their own labels (regression guard for V-2)', async () => {
  const h = await harness({
    tasks: [
      task('T-known-changes', {
        userAcceptance: {
          submissionKey: 'k', stale: false,
          latest: { decision: 'changes_requested', at: '2026-01-01T00:00:00Z', submissionKey: 'k' },
          history: [],
        },
      }),
      task('T-known-stale', { userAcceptance: { submissionKey: 'k', stale: true, latest: null, history: [] } }),
    ],
  })
  const banner = h.bannerText()
  assert.match(banner, /T-known-changes（修改后待复验）/)
  assert.match(banner, /T-known-stale（验收过时）/)
})
