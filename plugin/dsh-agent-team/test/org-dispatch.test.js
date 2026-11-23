import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { registerHooks } from 'node:module'
import { createOrgModel, ORG_ROLES } from '../src/org-model.js'
import { createCommandOutcomes } from '../src/command-outcome.js'

// Load the real plugin entry with the test-only Schema stub, exactly like
// test/p0-host.test.js: @deepseek-ai/schemastery only resolves inside the
// installed profile, so the resolver is hooked before the dynamic import.
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return { url: new URL('./p0-support/schema-stub.js', import.meta.url).href, shortCircuit: true }
    return next(specifier, context)
  },
})
const { apply } = await import('../src/index.js')

// Reproduce cordis' inject guard exactly like test/host-route-guard.test.js and
// test/org-model.test.js: declared services are reachable as properties, an
// undeclared one (`sessionController`) throws unless read through ctx.get(name).
// That is what proves org-dispatch reaches the main-session channel only through
// the inject-safe service getter.
const INJECT = ['connection', 'workspaceRegistry', 'sessions', 'sessionPersistence', 'subagents']

function guardedContext(services) {
  const base = {
    get: name => services[name],
    logger: { warn() {}, info() {}, error() {} },
    ...services,
  }
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol') return target[prop]
      const value = target[prop]
      if (services[prop] !== undefined && !INJECT.includes(prop)) {
        throw new Error(`cannot get property "${String(prop)}" without inject`)
      }
      return value
    },
  })
}

const binding = sessionId => ({ sessionId, declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'fixture', source: 'manual' })

// A persisted v2 org document built by hand. org-bind refuses a child session as
// the project commander, so a hand-written file is the only honest way to model
// "the host can bind it but cannot deliver to it" (a migrated or hand-edited
// binding). The read path must report that truthfully instead of guessing.
function rawModel(workspaceId, { commander = null, roles = {} } = {}) {
  return {
    version: 2,
    overallCommander: null,
    projects: {
      [workspaceId]: {
        profile: { id: 'dev', label: '开发项目', source: 'template', roles: [] },
        commander,
        roles: Object.fromEntries(ORG_ROLES.map(key => [key, roles[key] ?? null])),
        history: [],
      },
    },
    history: [],
    requests: {},
  }
}

async function setup({ withController = true, registerFailure = false } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'team-org-dispatch-'))
  const workspace = { id: 'ws-1', title: '测试工作区', path: root, sessionIds: [] }
  const headers = new Map()
  const live = new Set()
  const calls = []
  let sequence = 0
  const services = {
    workspaceRegistry: { get: id => (id === workspace.id ? workspace : undefined), list: () => [workspace] },
    agents: {
      get: id => {
        if (!live.has(id)) return undefined
        const header = headers.get(id)
        return { id, header, session: { header, snapshotEvents: () => [{ type: 'turn/end' }] } }
      },
    },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async id => (headers.has(id) ? { header: headers.get(id) } : undefined) },
    subagents: {
      prompt: async request => {
        calls.push({ channel: 'subagents.prompt', request })
        return { messageId: 'msg-child' }
      },
    },
  }
  if (withController) {
    services.sessionController = {
      prompt: async request => {
        calls.push({ channel: 'sessionController.prompt', request })
        return { accepted: true }
      },
    }
  }
  const ctx = guardedContext(services)
  // The real outcome store is wrapped, never stubbed: the assertion is that the
  // real registration (same shape as the management command path) happens before
  // the host prompt, and that a failed delivery still leaves a registered record.
  const recorded = createCommandOutcomes({ root })
  const outcomes = {
    register(input) {
      calls.push({ channel: 'outcomes.register', requestId: input.requestId })
      if (registerFailure) throw new Error('outcome store unavailable')
      return recorded.register(input)
    },
    describe(args) {
      return recorded.describe(args)
    },
  }
  const makeModel = () => createOrgModel({ root, service: name => ctx.get(name), outcomes })
  const model = makeModel()
  function addSession({ id, parentSession = null, origin = 'user', title = id, liveSession = true }) {
    workspace.sessionIds.push(id)
    headers.set(id, { title, cwd: root, parentSession, origin })
    if (liveSession) live.add(id)
    return id
  }
  const call = body => model.request({ workspaceId: workspace.id, ...body })
  const nextId = () => `req-${++sequence}`
  async function writeRaw(modelValue) {
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(join(root, '.agent-team-manager', 'org.json'), JSON.stringify(modelValue, null, 2), 'utf8')
  }
  async function cleanup() { await rm(root, { recursive: true, force: true }) }
  return {
    root, workspace, headers, live, ctx, services, model, reported: recorded, outcomes, calls,
    addSession, call, nextId, writeRaw, makeModel, cleanup,
  }
}

async function rejectsWith(promise, status, pattern) {
  await assert.rejects(promise, error => {
    assert.equal(error.status, status, error.message)
    if (pattern) assert.match(error.message, pattern)
    return true
  })
}

const orgPath = host => join(host.root, '.agent-team-manager', 'org.json')

test('plan A: the bound project commander is deliverable through sessionController.prompt', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'root-1', title: '总指挥' })
    host.addSession({ id: 'commander-1', title: '项目指挥官' })
    await host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })

    const view = await host.call({ action: 'org' })
    assert.deepEqual(view.org.project.commander.delivery, {
      available: true, mechanism: 'session-controller-prompt',
      parentSessionId: null, childSessionId: 'commander-1', reason: null,
    })
    assert.equal(view.org.overallCommander.delivery.available, true)

    const text = '开始 V08-ORG-003 层级命令寻址'
    const response = await host.call({ action: 'org-dispatch', text, requestId: 'd-1', confirmed: true, declaredBy: '总指挥' })
    assert.equal(response.ok, true)
    assert.equal(response.workspaceId, host.workspace.id)
    assert.equal(response.target, 'commander')
    assert.equal(response.accepted, true)
    assert.equal(response.command.targetSessionId, 'commander-1')
    assert.equal(response.command.parentSessionId, null)
    assert.equal(response.command.textHash, createHash('sha256').update(text).digest('hex'))
    assert.equal(response.outcome.state, 'registered')
    assert.deepEqual(response.delivery, {
      mechanism: 'session-controller-prompt', parentSessionId: null,
      childSessionId: 'commander-1', available: true, reason: null,
    })

    // Attribution is registered BEFORE the host accepts the prompt: the
    // `agent/inbox/claimed` edge is live-only and cannot be attributed later.
    assert.deepEqual(host.calls.map(row => row.channel), ['outcomes.register', 'sessionController.prompt'])
    const sent = host.calls[1].request
    assert.equal(sent.sessionId, 'commander-1')
    assert.equal(sent.requestId, 'd-1')
    assert.equal(sent.mode, 'queue')
    assert.deepEqual(sent.content, [{ type: 'text', text }])
  } finally { await host.cleanup() }
})

test('a role target is delivered through the commander with subagents.prompt', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })

    const view = await host.call({ action: 'org' })
    assert.deepEqual(view.org.project.roles.analyst.delivery, {
      available: true, mechanism: 'subagent-prompt',
      parentSessionId: 'commander-1', childSessionId: 'child-1', reason: null,
    })

    const response = await host.call({ action: 'org-dispatch', target: 'analyst', text: '拆解需求', requestId: 'd-role', confirmed: true })
    assert.equal(response.ok, true)
    assert.equal(response.target, 'analyst')
    assert.equal(response.command.parentSessionId, 'commander-1')
    assert.deepEqual(response.delivery, {
      mechanism: 'subagent-prompt', parentSessionId: 'commander-1',
      childSessionId: 'child-1', available: true, reason: null,
    })
    assert.deepEqual(host.calls.map(row => row.channel), ['outcomes.register', 'subagents.prompt'])
    const sent = host.calls[1].request
    assert.equal(sent.parentSessionId, 'commander-1')
    assert.equal(sent.childSessionId, 'child-1')
    assert.equal(sent.mode, 'continuable')
    assert.equal(sent.delivery, 'queue')
    assert.deepEqual(sent.content, [{ type: 'text', text: '拆解需求' }])
  } finally { await host.cleanup() }
})

test('an unbound project commander refuses delivery with 409 and starts nothing', async () => {
  const host = await setup()
  try {
    // Persist the project without a commander: selecting a profile is the
    // smallest confirmed write that creates the project document.
    await host.call({ action: 'org-profile', profileId: 'dev', confirmed: true, requestId: host.nextId() })
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-none', confirmed: true }), 409, /尚未绑定项目指挥官/)
    assert.deepEqual(host.calls, [])
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.commander, null)
  } finally { await host.cleanup() }
})

test('a project with no persisted org document refuses delivery with 409', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-empty', confirmed: true }), 409, /尚未落盘组织模型/)
    assert.deepEqual(host.calls, [])
  } finally { await host.cleanup() }
})

test('a commander that is a child session reports unavailable delivery and refuses 409 with the plan-B reason', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'root-x' })
    host.addSession({ id: 'child-x', parentSession: 'root-x', origin: 'subagent' })
    await host.writeRaw(rawModel(host.workspace.id, { commander: binding('child-x') }))

    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.commander.delivery.available, false)
    assert.equal(view.org.project.commander.delivery.mechanism, null)
    assert.match(view.org.project.commander.delivery.reason, /方案 B/)
    // Read-only: reporting an unavailable delivery never writes the file.
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-child', confirmed: true }), 409, /不可投递[\s\S]*方案 B/)
    assert.deepEqual(host.calls, [])
  } finally { await host.cleanup() }
})

test('a host without sessionController.prompt reports the commander as undeliverable', async () => {
  const host = await setup({ withController: false })
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.commander.delivery.available, false)
    assert.match(view.org.project.commander.delivery.reason, /sessionController\.prompt/)
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-noc', confirmed: true }), 409, /sessionController\.prompt/)
    assert.deepEqual(host.calls, [])
  } finally { await host.cleanup() }
})

test('a bound commander whose session cannot be found refuses 409 instead of delivering blindly', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    // The binding survives but the host can no longer resolve the session: the
    // read view reports it, and delivery must refuse rather than guess an id.
    host.headers.delete('commander-1')
    host.live.delete('commander-1')
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.commander.live, false)
    assert.equal(view.org.project.commander.delivery.available, false)
    assert.match(view.org.project.commander.delivery.reason, /header/)
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-gone', confirmed: true }), 409, /不可投递/)
    assert.deepEqual(host.calls, [])
  } finally { await host.cleanup() }
})

test('an unbound role and a role outside the commander lineage both refuse 409', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })

    await rejectsWith(host.call({ action: 'org-dispatch', target: 'analyst', text: '指令', requestId: 'd-unbound', confirmed: true }), 409, /尚未绑定会话/)
    assert.deepEqual(host.calls, [])

    // A persisted binding whose session belongs to another parent: org-bind
    // itself refuses this, so the file is the only way to reach the dispatch
    // guard, which must refuse instead of delivering to a foreign child.
    host.addSession({ id: 'other-root' })
    host.addSession({ id: 'child-y', parentSession: 'other-root', origin: 'subagent' })
    await host.writeRaw(rawModel(host.workspace.id, {
      commander: binding('commander-1'),
      roles: { analyst: binding('child-y') },
    }))
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.roles.analyst.delivery.available, false)
    assert.match(view.org.project.roles.analyst.delivery.reason, /直接子会话/)
    await rejectsWith(host.call({ action: 'org-dispatch', target: 'analyst', text: '指令', requestId: 'd-foreign', confirmed: true }), 409, /直接子会话/)
    assert.deepEqual(host.calls, [])
  } finally { await host.cleanup() }
})

test('an unknown target is a 400 before anything is delivered', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await rejectsWith(host.call({ action: 'org-dispatch', target: 'nobody', text: '指令', requestId: 'd-target', confirmed: true }), 400, /不是当前项目模板里的角色/)
    assert.deepEqual(host.calls, [])
  } finally { await host.cleanup() }
})

test('org-dispatch requires confirmed:true and complete input', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-nc' }), 400, /明确确认/)
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-nc2', confirmed: false }), 400, /明确确认/)
    await rejectsWith(host.call({ action: 'org-dispatch', requestId: 'd-notext', confirmed: true }), 400)
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', confirmed: true }), 400, /requestId/)
    assert.deepEqual(host.calls, [])
  } finally { await host.cleanup() }
})

test('the same requestId and payload replay the first result; a different payload conflicts', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const body = { action: 'org-dispatch', text: '只下发一次', requestId: 'd-dup', confirmed: true, declaredBy: '操作员' }
    const first = await host.call(body)
    const again = await host.call(body)
    assert.deepEqual(again, first)
    assert.equal(host.calls.filter(row => row.channel === 'sessionController.prompt').length, 1)
    assert.equal(host.calls.filter(row => row.channel === 'outcomes.register').length, 1)

    await rejectsWith(host.call({ ...body, text: '不同载荷' }), 409, /不同的组织指令/)
    await rejectsWith(host.call({ ...body, target: 'analyst' }), 409, /不同的组织指令/)

    // The receipt is durable: a fresh model over the same root replays too.
    const restarted = host.makeModel()
    const replayed = await restarted.request({ workspaceId: host.workspace.id, ...body })
    assert.deepEqual(replayed, first)
    assert.equal(host.calls.filter(row => row.channel === 'sessionController.prompt').length, 1)
  } finally { await host.cleanup() }
})

test('a host rejection is a 503 with no success receipt, and a retry still delivers', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const original = host.services.sessionController.prompt
    host.services.sessionController.prompt = async () => { throw new Error('gateway/internal: rejected') }
    const body = { action: 'org-dispatch', text: '宿主会拒绝', requestId: 'd-fail', confirmed: true }
    await rejectsWith(host.call(body), 503, /宿主拒绝投递/)
    // Registered before the call, but never marked successful anywhere.
    assert.deepEqual(host.calls.map(row => row.channel), ['outcomes.register'])
    const stored = JSON.parse(await readFile(orgPath(host), 'utf8'))
    assert.deepEqual(stored.dispatches ?? {}, {})
    assert.equal(host.reported.describe({ workspaceId: host.workspace.id, requestId: 'd-fail' }).state, 'registered')

    host.services.sessionController.prompt = original
    const retried = await host.call(body)
    assert.equal(retried.ok, true)
    assert.equal(host.calls.filter(row => row.channel === 'sessionController.prompt').length, 1)
  } finally { await host.cleanup() }
})

test('a failed outcome registration refuses to deliver', async () => {
  const host = await setup({ registerFailure: true })
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await rejectsWith(host.call({ action: 'org-dispatch', text: '指令', requestId: 'd-reg', confirmed: true }), 503, /结局归因注册失败/)
    assert.deepEqual(host.calls.map(row => row.channel), ['outcomes.register'])
    const stored = JSON.parse(await readFile(orgPath(host), 'utf8'))
    assert.deepEqual(stored.dispatches ?? {}, {})
  } finally { await host.cleanup() }
})

test('the HTTP action is wired: org-dispatch is routable and advertised', async () => {
  const root = await mkdtemp(join(tmpdir(), 'team-org-route-'))
  try {
    const workspace = { id: 'w-route', title: 'Route', path: root, sessionIds: ['commander-1'] }
    const routes = new Map()
    const calls = []
    const ctx = {
      connection: { fetch: { register: route => { routes.set(route.path, route) } } },
      workspaceRegistry: { get: id => (id === workspace.id ? workspace : undefined), list: () => [workspace] },
      sessions: { get: () => undefined },
      sessionPersistence: { stat: async id => ({ header: { title: id, cwd: root, parentSession: null, origin: 'user' } }) },
      subagents: { prompt: async request => { calls.push(request); return { messageId: 'msg' } } },
      sessionController: { prompt: async request => { calls.push(request); return { accepted: true } } },
      logger: { warn() {} },
    }
    apply(ctx, { workspaceRoot: root, python: process.env.TEAM_TEST_PYTHON })
    const route = routes.get('/api/agent-team')
    assert.ok(route, 'team route must be registered')
    const post = body => route.fetch(new Request('http://test.local/api/agent-team', {
      method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify({ workspaceId: workspace.id, ...body }),
    }))
    const meta = await (await route.fetch(new Request('http://test.local/api/agent-team'))).json()
    assert.ok(meta.capabilities.includes('org-dispatch'))
    assert.equal((await post({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: 'r-bind' })).status, 200)
    const dispatched = await post({ action: 'org-dispatch', text: '通过路由下发', requestId: 'r-dispatch', confirmed: true })
    assert.equal(dispatched.status, 200, JSON.stringify(await dispatched.clone().json()))
    const body = await dispatched.json()
    assert.equal(body.ok, true)
    assert.equal(body.target, 'commander')
    assert.equal(calls.length, 1)
    assert.equal(calls[0].sessionId, 'commander-1')
  } finally { await rm(root, { recursive: true, force: true }) }
})
