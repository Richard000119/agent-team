import {readClientSource} from '../scripts/client-bundle.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

// React element/hook substitute only. No layout, browser, a11y or real host claims.
//
// These tests cover the one path that the previous test files did NOT: the
// backend's acceptance-failure REASON actually reaching the rendered user.
// The backend records that reason on the project (see src/index.js:331) —
// reading it from the task silently loses it, so the client must read the
// project-level field and must render the reason text itself.

const source = readClientSource()

const task = (id, overrides = {}) => ({
  id, title: `任务${id}`, team: 'engineering', role: 'developer', status: 'completed',
  depends_on: [], description: '描述', acceptance_criteria: ['验收'], artifacts: [], summary: '摘要',
  review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' },
  userAcceptance: { submissionKey: `k-${id}`, latest: null, history: [], stale: false },
  ...overrides,
})

// The REAL shape of a failed projection. In src/index.js the per-project
// `project.tasks = project.tasks.map(...)` runs inside a try; when it throws
// the assignment never completes, so the tasks carry NO userAcceptance field
// at all — not an empty one. A fixture that always supplies userAcceptance
// would model a situation the backend cannot produce.
const unprojectedTask = (id, overrides = {}) => {
  const { userAcceptance, ...rest } = task(id, overrides)
  return rest
}

async function harness({ tasks = [], capabilities = ['task-acceptance'], projectAcceptanceError = '' } = {}) {
  const slots = [], deps = [], refs = [], effects = []
  // The component calls useState many times and some call sites are
  // conditional, so a plain index-keyed slot store lets a render land on a
  // different slot than the previous render. Bind each state to a stable
  // identity instead: the slot is remembered per call order within a render,
  // and the setter always writes back to the slot the caller last read.
  let cursor = 0, refCursor = 0, effectCursor = 0, tree, Panel, calls = []
  const storage = new Map()
  const cleanups = []
  const React = {
    Fragment: 'fragment',
    createElement: (type, props, ...children) => ({ type, props: props || {}, children }),
    useState(initial) {
      const i = cursor++
      if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial
      const write = value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }
      const read = () => slots[i]
      write.read = read
      return [read(), write]
    },
    useRef(value) { const i = refCursor++; return refs[i] ||= { current: value } },
    useCallback: x => x,
    useEffect(fn, next) { const i = effectCursor++; if (!deps[i] || next.some((v, n) => v !== deps[i][n])) { deps[i] = next; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn() }) } },
  }
  const project = { slug: 'fixture', metadata: { slug: 'fixture', goal: '目标' }, tasks, goal: '目标', events: [] }
  if (projectAcceptanceError) project.acceptanceError = projectAcceptanceError
  const context = {
    window: { __ModuleLoader__: { load(value) { Panel = value } } },
    console, setTimeout, clearTimeout, setInterval: () => 0, clearInterval: () => {},
    AbortController, Intl, Date, URL,
    crypto: { randomUUID },
    localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) },
    async fetch(url, options) {
      // The client issues a GET (no body) for the capability probe and a POST
      // with a JSON body for everything else.
      const body = options?.body ? JSON.parse(options.body) : null
      calls.push(body)
      const workspaces = [{ id: 'ws-1', title: 'Team', path: '/tmp/fixture', tracker: true }]
      let data
      if (!body) data = { ok: true, capabilities, workspaces, defaultWorkspaceId: 'ws-1' }
      else switch (body.action) {
        case 'snapshot': data = { ok: true, projects: [project], errors: [] }; break
        case 'observe': data = { ok: true, observedAt: 'x', sessions: [] }; break
        default: data = { ok: true, capabilities, workspaces, defaultWorkspaceId: 'ws-1' }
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
      cursor = 0; refCursor = 0; effectCursor = 0
      tree = panel.type(panel.props)
      const work = effects.splice(0)
      work.forEach(fn => fn())
      await new Promise(resolve => setImmediate(resolve))
    }
    cursor = 0; refCursor = 0; effectCursor = 0
    tree = panel.type(panel.props)
  }
  await flush(8)
  const boardTab = flatten(tree).find(n => n.type === 'button' && text(n) === '任务看板')
  assert.ok(boardTab, 'the task board tab must exist')
  boardTab.props.onClick()
  await flush(4)
  const nodes = () => flatten(tree)
  return {
    // text(node) must return the text OF THAT NODE. An earlier version of this
    // helper was `text: () => text(tree)` — it ignored the argument and
    // returned the whole tree, so any predicate written against it was
    // trivially true and the test passed for the wrong reason. Always pass a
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

const REASON = 'Expected property name or } in JSON at position 2'

test('a failed projection does not claim an unknown acceptance state is approved', async () => {
  // Regression for the contradiction found in the second independent review:
  // when the projection fails the backend leaves the tasks WITHOUT a
  // userAcceptance field (the map assignment inside the try never completes).
  // The "pending decision" filter treats "review approved but no acceptance
  // record" as pending, so the banner used to list the task as pending AND
  // label it 「（审核已通过）」 while the same banner said the acceptance
  // record was unreadable. Both statements cannot be true at once: the
  // acceptance state is UNKNOWN, not approved.
  const h = await harness({ tasks: [unprojectedTask('T-1')], projectAcceptanceError: REASON })
  const bannerText = h.bannerText()
  // The fault is announced.
  assert.match(bannerText, /验收记录不可读取/)
  // But nothing may be asserted about the acceptance state of these tasks.
  assert.doesNotMatch(bannerText, /（审核已通过）/, 'an unknown acceptance state must not be labelled as approved')
  assert.doesNotMatch(bannerText, /待你决定：\d+ 项/, 'tasks with an unknown acceptance state must not be counted as pending a decision')
  assert.doesNotMatch(bannerText, /T-1/, 'a task with an unknown acceptance state must not be listed as pending a decision')
  // The banner must say the count cannot be made, not report a number.
  assert.match(bannerText, /待决定项：无法统计/)
})

test('a failed projection empties the pending list the entry button would open', async () => {
  // The banner text is guarded in two places. This test guards the OTHER
  // one: the task list the "查看交付并验收" button would open. If the
  // pending list were not emptied, the button would open a task whose
  // acceptance state is unknown and present it as awaiting a decision.
  const h = await harness({ tasks: [unprojectedTask('T-1')], projectAcceptanceError: REASON })
  await h.clickButton('查看交付并验收')
  const drawerHead = h.nodes().find(n => n.props?.className === 'atw-drawer-head')
  assert.ok(drawerHead, 'the drawer must still open')
  // The drawer must not claim this task is awaiting a decision.
  const drawerText = h.text(drawerHead)
  assert.doesNotMatch(drawerText, /待你决定/, 'an unknown acceptance state must not be presented as awaiting a decision')
  // And the drawer must show the fault instead.
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  assert.match(h.text(drawer), /验收记录不可读取/)
})

test('a submission is refused when the acceptance state is unknown', async () => {
  // The button is disabled in this state, but the guard in the submit
  // function is what actually stops the write: the function must not send a
  // request when the task carries no acceptance view at all. Without this
  // test the `|| !task.userAcceptance` guard was untested — the third-round
  // mutation battery proved it survived.
  const h = await harness({ tasks: [{ ...task('T-1'), userAcceptance: null }] })
  await h.clickButton('查看交付并验收')
  const confirmLabel = h.nodes().find(n => n.type === 'label' && h.text(n).includes('我已核对交付原文'))
  assert.ok(confirmLabel, 'the acceptance confirmation label must exist')
  const checkbox = confirmLabel.children.find(c => c && c.type === 'input' && c.props?.type === 'checkbox')
  assert.ok(checkbox, 'the acceptance confirmation checkbox must exist')
  checkbox.props.onChange({ target: { checked: true } })
  await h.flush(4)
  const before = h.calls.length
  // Invoke the accept control's handler even though it is rendered disabled,
  // to prove the guard is in the submit path and not only in the markup.
  const accept = h.nodes().find(n => n.type === 'button' && n.children.some?.(c => typeof c === 'string' && c.includes('接受调查结论')))
  assert.ok(accept, 'the accept control must exist')
  assert.equal(accept.props.disabled, true, 'an unknown acceptance state must disable the control')
  accept.props.onClick?.()
  await h.flush(4)
  const writes = h.calls.slice(before).filter(c => c && c.action === 'task-acceptance')
  assert.equal(writes.length, 0, 'no acceptance may be written when the acceptance state is unknown')
})

test('a task whose acceptance field is missing entirely is excluded too', async () => {
  // The backend now writes userAcceptance: null when the projection fails, so
  // the MISSING-field shape is no longer produced by it — but a task that has
  // no userAcceptance field at all still satisfies
  // `review?.approved && !userAcceptance?.latest`, so it would be presented as
  // an approved task awaiting a decision. The client must exclude it on its
  // own, without waiting for the backend to change.
  const h = await harness({ tasks: [unprojectedTask('T-1')] })
  const bannerText = h.bannerText()
  assert.doesNotMatch(bannerText, /（审核已通过）/, 'a task with no acceptance field must not be labelled as approved')
  assert.doesNotMatch(bannerText, /待你决定：[1-9]\d* 项/, 'a task with no acceptance field must not be counted as pending a decision')
  assert.doesNotMatch(bannerText, /T-1/, 'a task with no acceptance field must not be listed as pending a decision')
})

test('the drawer carries its own alert element for the failure reason', async () => {
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  await h.clickButton('查看交付并验收')
  const alert = h.nodes().find(n => n.props?.role === 'alert' && String(n.props?.className || '').includes('atw-error'))
  assert.ok(alert, 'the drawer must contain an error alert element')
  assert.ok(h.text(alert).includes(REASON), 'the alert must contain the raw reason')
})

test('the banner and the drawer each carry the raw reason themselves', async () => {
  // Both surfaces must independently show the reason. A test that only
  // asserts "the reason appears somewhere" would pass even if one of the two
  // surfaces lost it.
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  const bannerText = h.bannerText()
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  const drawerText = h.text(drawer)
  assert.ok(bannerText.includes(REASON), 'the banner must show the raw reason')
  assert.ok(drawerText.includes(REASON), 'the drawer must show the raw reason')
})

test('a task with an unprojected acceptance state is excluded even without a project error', async () => {
  // Defence in depth: the client must not rely on the backend always setting
  // the project error AND the null task field together. If a task carries
  // userAcceptance === null but the project reports no error, the task's
  // acceptance state is still unknown, so it must not be counted as pending
  // a decision and must not get an affirmative label.
  const h = await harness({ tasks: [{ ...unprojectedTask('T-1'), userAcceptance: null }] })
  const bannerText = h.bannerText()
  assert.doesNotMatch(bannerText, /（审核已通过）/, 'an unprojected task must not be labelled as approved')
  // Zero pending is correct here; a non-zero count would mean the unknown
  // task was counted as awaiting a decision.
  assert.doesNotMatch(bannerText, /待你决定：[1-9]\d* 项/, 'an unprojected task must not be counted as pending a decision')
  assert.doesNotMatch(bannerText, /T-1/, 'an unprojected task must not be listed as pending a decision')
})

test('the backend failure reason reaches the board banner', async () => {
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  const bannerText = h.bannerText()
  assert.match(bannerText, /验收记录不可读取/)
  assert.ok(bannerText.includes(REASON), 'the raw reason text must be shown to the user')
})

test('the backend failure reason reaches the task drawer', async () => {
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  assert.ok(drawer, 'the task drawer must open')
  const drawerText = h.text(drawer)
  assert.ok(drawerText.includes(REASON), 'the raw reason text must be shown in the drawer')
  // The fault must be announced as a fault, not as a normal acceptance state.
  assert.match(drawerText, /验收记录不可读取/)
})

test('a failed project projection blocks the acceptance controls', async () => {
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  await h.clickButton('查看交付并验收')
  // The record button must not be usable while the state it would write is
  // untrustworthy. It is rendered disabled, so it must not be clickable.
  const accept = h.nodes().find(n => n.type === 'button' && n.children.some?.(c => typeof c === 'string' && c.includes('接受调查结论')))
  assert.ok(accept, 'the accept control must exist')
  assert.equal(accept.props.disabled, true, 'the accept control must be disabled')
})

test('a failed projection blocks the control even when everything else is satisfied', async () => {
  // The confirmation gate and the missing-view gate would disable the control
  // on their own, so they can mask a broken project-level block. This case
  // removes both of those reasons: the task DOES carry a view and the
  // confirmation IS given. Only the project-level failure is left, so the
  // control must still be disabled.
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  // Tick the acceptance confirmation so the ordinary gate is satisfied.
  // The drawer contains TWO checkboxes (auto-refresh and the acceptance
  // confirmation), so the one to pick must be identified by the label text
  // that wraps it — not by position. The previous version of this test used
  // `h.text(n.parent)`, but the flatten helper attaches no parent, so the
  // predicate degenerated to "the whole tree contains the phrase" and it
  // actually ticked the auto-refresh box instead.
  const confirmLabel = h.nodes().find(n => n.type === 'label' && h.text(n).includes('我已核对交付原文'))
  assert.ok(confirmLabel, 'the acceptance confirmation label must exist')
  const checkbox = confirmLabel.children.find(c => c && c.type === 'input' && c.props?.type === 'checkbox')
  assert.ok(checkbox, 'the acceptance confirmation checkbox must exist')
  assert.equal(checkbox.props.checked, false, 'the confirmation must start unticked')
  checkbox.props.onChange({ target: { checked: true } })
  await h.flush(4)
  // The confirmation must actually have been registered: otherwise the
  // control would be disabled for the ordinary reason and this test would
  // prove nothing about the project-level block.
  const accept = h.nodes().find(n => n.type === 'button' && n.children.some?.(c => typeof c === 'string' && c.includes('接受调查结论')))
  assert.ok(accept, 'the accept control must exist')
  assert.equal(accept.props.disabled, true, 'a failed projection must block the control on its own')
  // The ONLY remaining reason must be the project-level failure — if the
  // confirmation had not registered, the reason would be the ordinary gate.
  assert.match(h.text(drawer), /当前不可记录：本项目的验收记录不可读取/)
})

test('the drawer states the technical review verdict truthfully', async () => {
  // U-4: the drawer is the ONLY place in the UI that shows the technical
  // review verdict — the banner only shows acceptance labels. If this verdict
  // is inverted, a task that was actually REJECTED reads as approved and the
  // user has nowhere left to learn otherwise. The review feedback text is
  // present too, so a verdict flip is not always visible in the prose.
  const rejected = task('T-rej', {
    review: { approved: false, reviewer: 'r', at: '2026-01-01T00:00:00Z', feedback: '请补充验证步骤' },
  })
  const approved = task('T-ok', {
    review: { approved: true, reviewer: 'r', at: '2026-01-01T00:00:00Z' },
  })
  const h = await harness({ tasks: [rejected] })
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  assert.ok(drawer, 'the task drawer must open')
  assert.match(h.text(drawer), /要求修改/, 'a rejected task must say 要求修改')
  assert.match(h.text(drawer), /请补充验证步骤/, 'the review feedback must still be shown')
  // Scope the verdict to where it is actually stated — right after the
  // 「独立技术审核结论」 heading. Elsewhere in the drawer the phrase
  // 「要求修改」 also appears as the user's own button label, so a blanket
  // "must not contain" assertion would be wrong.
  const verdict = h.text(drawer).match(/独立技术审核结论（账本记录）\s*([^\s]+)/)
  assert.ok(verdict, 'the review verdict must be stated next to its heading')
  assert.equal(verdict[1], '要求修改', 'a rejected task must read 要求修改 as its verdict')

  const h2 = await harness({ tasks: [approved] })
  await h2.clickButton('查看交付并验收')
  const drawer2 = h2.nodes().find(n => n.props?.className === 'atw-drawer-body')
  assert.ok(drawer2, 'the task drawer must open')
  assert.match(h2.text(drawer2), /通过 · 审核者/, 'an approved task must say 通过')
  // The drawer ALSO contains a button labelled 「要求修改」 — that is the
  // user's own option to send the task back, not the technical verdict. So
  // the verdict is asserted only where it is stated: right after the
  // 「独立技术审核结论」 heading.
  const verdict2 = h2.text(drawer2).match(/独立技术审核结论（账本记录）\s*([^\s]+)/)
  assert.ok(verdict2, 'the review verdict must be stated next to its heading')
  assert.equal(verdict2[1], '通过', 'an approved task must read 通过 as its verdict')
})

test('a healthy project enables the control once the confirmation is given', async () => {
  // The positive counterpart of the block tests above. Without it, a test that
  // ticks the confirmation could tick the WRONG checkbox and still pass,
  // because the disabled reason is dominated by the project-level failure.
  // Here the project is healthy, so ticking the confirmation must actually
  // enable the control — which proves the tick reached the right box.
  const h = await harness({ tasks: [task('T-1')] })
  await h.clickButton('查看交付并验收')
  const accept = () => h.nodes().find(n => n.type === 'button' && n.children.some?.(c => typeof c === 'string' && c.includes('接受调查结论')))
  assert.ok(accept(), 'the accept control must exist')
  assert.equal(accept().props.disabled, true, 'the control must start disabled before the confirmation')
  const confirmLabel = h.nodes().find(n => n.type === 'label' && h.text(n).includes('我已核对交付原文'))
  assert.ok(confirmLabel, 'the acceptance confirmation label must exist')
  const checkbox = confirmLabel.children.find(c => c && c.type === 'input' && c.props?.type === 'checkbox')
  assert.ok(checkbox, 'the acceptance confirmation checkbox must exist')
  assert.equal(checkbox.props.checked, false, 'the confirmation must start unticked')
  checkbox.props.onChange({ target: { checked: true } })
  await h.flush(4)
  assert.equal(accept().props.disabled, false, 'the confirmation must enable the control on a healthy project')
})

test('a failed project projection blocks the acceptance control and says why', async () => {
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  await h.clickButton('查看交付并验收')
  // The record button must not be usable while the state it would write is
  // untrustworthy. It is rendered disabled, so it must not be clickable.
  const accept = h.nodes().find(n => n.type === 'button' && n.children.some?.(c => typeof c === 'string' && c.includes('接受调查结论')))
  assert.ok(accept, 'the accept control must exist')
  assert.equal(accept.props.disabled, true, 'a failed projection must disable the control')
  // A disabled control with no reason is indistinguishable from a broken one.
  // The projection failure must be named as the cause, not shown as the
  // ordinary "please tick the confirmation" case.
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  const drawerText = h.text(drawer)
  assert.match(drawerText, /当前不可记录/, 'the control must state why it is unavailable')
  assert.match(drawerText, /本项目的验收记录不可读取/, 'the cause must be the unreadable projection')
  assert.doesNotMatch(drawerText, /请先勾选上方确认框/, 'the confirmation hint must not be shown for a projection failure')
})

test('an unfaulted project explains the ordinary confirmation gate instead', async () => {
  const h = await harness({ tasks: [task('T-1')] })
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  const drawerText = h.text(drawer)
  assert.match(drawerText, /请先勾选上方确认框/, 'the ordinary gate must be explained')
  assert.doesNotMatch(drawerText, /本项目的验收记录不可读取/, 'no projection failure may be claimed')
})

test('the evidence-strength limit is always stated to the user', async () => {
  // The interface must not imply the acceptance proves more than it does.
  // This sentence is the limit; deleting or weakening it must fail a test.
  const h = await harness({ tasks: [task('T-1')] })
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  const drawerText = h.text(drawer)
  assert.match(drawerText, /证据强度限定/)
  // The limit must say what it does NOT do: it only checks that the declared
  // artifacts can be read, and it does not judge whether the conclusion holds.
  assert.match(drawerText, /只核对已声明产物能否读取/)
  assert.match(drawerText, /不会替你判断结论是否成立/)
})

test('a failed project projection is announced in the drawer, not silently swallowed', async () => {
  // The regression this guards: the backend records the reason on the project
  // while the client used to read it from the task, so the reason never
  // reached the user at all. Both surfaces must carry it.
  const h = await harness({ tasks: [task('T-1'), task('T-2')], projectAcceptanceError: REASON })
  const bannerText = h.bannerText()
  assert.ok(bannerText.includes(REASON), 'the banner carries the reason')
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  assert.ok(drawer, 'the task drawer must open')
  assert.ok(h.text(drawer).includes(REASON), 'the drawer carries the reason')
})

test('a healthy project shows no unreadable-record warning at all', async () => {
  const h = await harness({ tasks: [task('T-1')] })
  const bannerText = h.bannerText()
  assert.doesNotMatch(bannerText, /验收记录不可读取/)
  assert.doesNotMatch(bannerText, /已停用，未伪造记录/)
})

test('the banner and the drawer report the same failure consistently', async () => {
  // The same fault must not be visible in one place and absent in the other.
  const h = await harness({ tasks: [task('T-1')], projectAcceptanceError: REASON })
  const bannerText = h.bannerText()
  await h.clickButton('查看交付并验收')
  const drawer = h.nodes().find(n => n.props?.className === 'atw-drawer-body')
  const drawerText = h.text(drawer)
  assert.ok(bannerText.includes(REASON), 'banner shows the reason')
  assert.ok(drawerText.includes(REASON), 'drawer shows the same reason')
})

test('the banner states the fault is project-scoped, not per task', async () => {
  const h = await harness({ tasks: [task('T-1'), task('T-2')], projectAcceptanceError: REASON })
  // The backend builds the projection per project, so claiming only "some
  // tasks" are affected would misdescribe the fault.
  assert.doesNotMatch(h.bannerText(), /部分任务/)
})
