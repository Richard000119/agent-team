import {readClientSource} from '../scripts/client-bundle.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

// React element/hook substitute only. No layout, browser, a11y or real host claims.
// These tests drive the real delivered panel to prove the "your decision"
// banner is actionable: it must not silently hide pending items and it must
// open the task that actually needs the decision first.

const source = readClientSource()

const task = (id, overrides = {}) => ({
  id, title: `任务${id}`, team: 'engineering', role: 'developer', status: 'completed',
  depends_on: [], description: '描述', acceptance_criteria: ['验收'], artifacts: [], summary: '摘要',
  review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' },
  userAcceptance: { submissionKey: `k-${id}`, latest: null, history: [], stale: false },
  ...overrides,
})

async function harness({ tasks = [], capabilities = ['task-acceptance'] } = {}) {
  const slots = [], deps = [], refs = [], effects = []
  let cursor = 0, refCursor = 0, effectCursor = 0, tree, Panel, calls = []
  const storage = new Map()
  const cleanups = []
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
    useEffect(fn, next) { const i = effectCursor++; if (!deps[i] || next.some((v, n) => v !== deps[i][n])) { deps[i] = next; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn() }) } },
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
  // The board lives behind the task-board tab.
  const boardTab = flatten(tree).find(n => n.type === 'button' && text(n) === '任务看板')
  assert.ok(boardTab, 'the task board tab must exist')
  boardTab.props.onClick()
  await flush(4)
  const nodes = () => flatten(tree)
  return {
    // text(node) must return the text OF THAT NODE. `text: () => text(tree)`
    // ignores the argument and returns the whole tree, which makes any
    // predicate written against it trivially true — the entry-button test
    // below passed even when the button opened the wrong task. Always pass a
    // node; never rely on the default.
    text: node => (node === undefined ? text(tree) : text(node)),
    calls, flush,
    nodes,
    bannerText: () => text(nodes().find(n => n.props?.className === 'atw-banner')),
    async clickButton(label) {
      const node = nodes().find(n => n.type === 'button' && text(n) === label)
      assert.ok(node, `button ${label} not found`)
      node.props.onClick()
      await flush(4)
      return node
    },
  }
}

test('the decision banner reports how many pending items are not listed', async () => {
  const h = await harness({ tasks: [1, 2, 3, 4, 5, 6, 7].map(i => task(`T-${i}`)) })
  const bannerText = h.bannerText()
  assert.match(bannerText, /待你决定：7 项/)
  // The banner lists at most four, but must not pretend the rest do not exist.
  assert.match(bannerText, /另有 3 项待决定未列出/)
})

test('the entry button opens the item that most needs a decision first', async () => {
  const tasks = [
    task('T-fresh'),
    task('T-stale', { userAcceptance: { submissionKey: 'k', latest: null, history: [], stale: true } }),
    task('T-changes', { userAcceptance: { submissionKey: 'k', latest: { decision: 'changes_requested', at: '2026-01-01T00:00:00Z' }, history: [], stale: false } }),
    // A trailing task that must NOT be opened. Without it, an implementation
    // that always opened the LAST task would still pass this test.
    task('T-last'),
  ]
  const h = await harness({ tasks })
  await h.clickButton('查看交付并验收')
  // The task drawer must open on the item awaiting a repeat decision, not on
  // whichever task happened to come first in the list — and not on the last.
  const drawerHead = h.nodes().find(n => n.props?.className === 'atw-drawer-head')
  assert.ok(drawerHead, 'the task drawer must open')
  assert.match(h.text(drawerHead), /T-changes/)
  assert.doesNotMatch(h.text(drawerHead), /T-last/, 'the entry button must not open the last task')
})

test('the banner lists the pending items in decision priority', async () => {
  const tasks = [
    task('T-fresh'),
    task('T-stale', { userAcceptance: { submissionKey: 'k', latest: null, history: [], stale: true } }),
    task('T-changes', { userAcceptance: { submissionKey: 'k', latest: { decision: 'changes_requested', at: '2026-01-01T00:00:00Z' }, history: [], stale: false } }),
  ]
  const h = await harness({ tasks })
  assert.match(h.bannerText(), /T-changes.*T-stale.*T-fresh/s)
})

test('the label of a pending item agrees with its priority', async () => {
  // A task that was sent back for changes AND whose delivery moved is both.
  // The label and the sort must not disagree about which one it is, or the
  // banner would rank it one way and describe it another.
  const both = task('T-both', {
    userAcceptance: { submissionKey: 'k', latest: { decision: 'changes_requested', at: '2026-01-01T00:00:00Z' }, history: [], stale: true },
  })
  const h = await harness({ tasks: [task('T-fresh'), both] })
  const bannerText = h.bannerText()
  assert.match(bannerText, /T-both（修改后待复验）/)
  assert.doesNotMatch(bannerText, /T-both（验收过时）/)
})

test('a task that was accepted and whose delivery later changed is still pending a decision', async () => {
  // N-1: a task that WAS accepted, but whose delivery moved afterwards, must
  // come back to the user — the old acceptance no longer describes what is on
  // the ledger. The existing fixtures never combined `stale: true` with an
  // existing `latest`, so removing the `stale` clause changed nothing the
  // tests could see: the task silently vanished from the pending list.
  const staleAccepted = task('T-sa', {
    userAcceptance: {
      submissionKey: 'k-old', history: [], stale: true,
      latest: { decision: 'accepted', at: '2026-01-01T00:00:00Z', submissionKey: 'k-old' },
    },
  })
  const h = await harness({ tasks: [staleAccepted] })
  const bannerText = h.bannerText()
  assert.match(bannerText, /待你决定：1 项/, 'a stale acceptance must still await a decision')
  assert.match(bannerText, /T-sa/, 'the stale task must be listed')
  assert.match(bannerText, /（验收过时）/, 'the stale task must say why it is pending')
})

test('a task that was already accepted and whose delivery has not changed is NOT pending a decision', async () => {
  // U-3: the MOST COMMON backend state. `stale` is computed as
  // `!!latest && latest.submissionKey !== submissionKey`, so an accepted task
  // whose delivery has not moved has `stale: false` — it is fully settled.
  // The pending list must not contain it, and must not label it 「（审核已通过）」,
  // which would be a fresh false claim about work the user already finished.
  // The existing fixtures never combined `latest.decision==='accepted'` with
  // `stale: false`, so this cell of the truth table was simply empty — and a
  // rewrite of the stale clause into "the latest is accepted" slipped through
  // with every test still green.
  const accepted = task('T-acc', {
    userAcceptance: {
      submissionKey: 'k', stale: false,
      latest: { decision: 'accepted', at: '2026-01-01T00:00:00Z', submissionKey: 'k' },
      history: [{ decision: 'accepted', at: '2026-01-01T00:00:00Z', submissionKey: 'k' }],
    },
  })
  const h = await harness({ tasks: [accepted] })
  const bannerText = h.bannerText()
  assert.match(bannerText, /待你决定：0 项/, 'a settled task must not await a decision')
  assert.doesNotMatch(bannerText, /T-acc/, 'a settled task must not be listed as pending a decision')
  assert.doesNotMatch(bannerText, /（审核已通过）/, 'a settled task must not be labelled as awaiting approval')
})

test('a task whose technical review was rejected is not pending your decision', async () => {
  // N-2: the reviewer refused it, so it is waiting on the ENGINEER, not on
  // the user. Listing it would be wrong — and the label would compound the
  // error by claiming 「（审核已通过）」, which is the opposite of the truth.
  const rejected = task('T-na', {
    review: { approved: false, reviewer: 'r', at: '2026-01-01T00:00:00Z' },
    userAcceptance: { submissionKey: 'k', latest: null, history: [], stale: false },
  })
  const h = await harness({ tasks: [rejected] })
  const bannerText = h.bannerText()
  assert.match(bannerText, /待你决定：0 项/, 'a rejected task must not await the user')
  assert.doesNotMatch(bannerText, /T-na/, 'a rejected task must not be listed as pending a decision')
  assert.doesNotMatch(bannerText, /（审核已通过）/, 'a rejected task must not be labelled as approved')
})

test('the banner never hides a pending item without saying so', async () => {
  const h = await harness({ tasks: [task('T-1'), task('T-2')] })
  const bannerText = h.bannerText()
  assert.match(bannerText, /待你决定：2 项/)
  assert.doesNotMatch(bannerText, /另有 \d+ 项待决定未列出/, 'no overflow notice is expected when everything fits')
})
