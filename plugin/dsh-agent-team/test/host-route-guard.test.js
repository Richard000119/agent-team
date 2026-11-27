import test from 'node:test'
import assert from 'node:assert/strict'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { mkdtemp, rm } from 'node:fs/promises'
import { rmSync, mkdirSync, writeFileSync, copyFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { seedRootBinding } from './helpers/roots-binding.js'

// Regression guard for two things the fake-context tests could not catch:
// 1. cordis throws on a property access to a service that is not declared in
//    `inject` ("cannot get property X without inject"). The plugin shipped once
//    with `ctx.agents` / `ctx.llm` / `ctx.sessionController` / `ctx.sessionProjections`
//    accessed directly, so the model-dispatch route answered DISPATCH_UNAVAILABLE
//    in the live host while every test stayed green.
// 2. model directory reads require registered roots with durable host model
//    evidence; actual child activation additionally requires a REAL live parent.
//
// The guard is reproduced here: undeclared services throw on property access and
// are reachable only through `ctx.get(name)`.
// The source tree root (read-only use: locating the plugin entry).
const REPO = resolve(process.cwd(), '../..')
// The WORKSPACE root for this test.
//
// It MUST be a throwaway directory. The model-dispatch route opens
// `<workspaceRoot>/.agent-team-model-dispatch/dispatch.sqlite3` for read/write
// and CREATES it. Pointing this at the real repository wrote a database file
// into the repository — invisible to `git status` because `*.sqlite3` is
// gitignored.
const ROOT = await mkdtemp(join(tmpdir(), 'team-route-guard-'))
mkdirSync(join(ROOT, '.agent-team-manager'), { recursive: true })
writeFileSync(join(ROOT, '.agent-team-manager', 'workspace.json'), '{}')
copyFileSync(join(REPO, 'agent_team.py'), join(ROOT, 'agent_team.py'))
process.on('exit', () => { try { rmSync(ROOT, { recursive: true, force: true }) } catch {} })
const PYTHON = process.env.TEAM_TEST_PYTHON || process.env.DSH_TEST_PYTHON
// Workspace id the P0 store was bound to. Set WORKBENCH_WORKSPACE_ID to run the
// p0-read case against this installation; otherwise that case is skipped.
const BOUND_WORKSPACE = process.env.WORKBENCH_WORKSPACE_ID

// The plugin imports @deepseek-ai/schemastery by bare specifier, which Node
// resolves from the plugin's own node_modules. So the SOURCE entry imports
// fine without an installed profile — the guard this file reproduces is about
// the plugin's own `inject` declaration, not about the profile.
//
// The old gate keyed on DSH_PROFILE_DIR, which overloaded one variable for two
// meanings and made these tests silently skip. Run against the source.
const entry = pathToFileURL(resolve('src/index.js')).href
const { apply, inject: declaredInject } = await import(entry)
// These guards now always run: the source entry imports without an installed
// profile, so there is no longer an environment condition that would skip them.
const skip = false

function guardedContext(services, injectList) {
  const base = {
    get: name => services[name],
    effect: () => {},
    logger: { warn() {}, info() {}, error() {} },
    ...services,
  }
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol') return target[prop]
      const value = target[prop]
      if (services[prop] !== undefined && !injectList.includes(prop)) {
        throw new Error(`cannot get property "${String(prop)}" without inject`)
      }
      return value
    }
  })
}

function makeHost({ injectList = declaredInject, workspaceId = 'ws-1', rootSessionId = 'root-1', allowAll = false } = {}) {
  const routes = new Map()
  const catalogCalls = { count: 0 }
  const workspace = { id: workspaceId, title: 'Team', path: ROOT, sessionIds: [rootSessionId] }
  const services = {
    connection: { fetch: { register: r => { routes.set(r.path, r) } } },
    workspaceRegistry: { get: id => (id === workspaceId ? workspace : undefined), list: () => [workspace] },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async () => ({ header: {} }) },
    subagents: {
      listDescendants: async () => [],
      prompt: async () => ({ messageId: 'msg-1' }),
      interruptByParent: () => {},
      startActivation: async () => ({ childId: 'child-1' }),
      getProvider: () => ({ name: 'spawn', capabilities: { agentOptions: true, depthLimit: 1 }, prepareContinuable: () => ({}) }),
      resolveMaxDepth: () => 1,
    },
    // The read gate requires a real live parent session, not just an allowlisted id.
    agents: {
      get: id => (id === rootSessionId
        ? { id, options: { provider: 'localhost', model: 'MiniMax-M3' }, session: { header: { cwd: ROOT } } }
        : undefined),
    },
    llm: { resolveCallConfig: async selection => selection },
    sessionController: {
      inspect: async id => ({ meta: { id, cwd: ROOT }, events: [{ type: 'model/selection', data: { provider: 'localhost', model: 'MiniMax-M3' } }] }),
      modelCatalog: async () => {
        catalogCalls.count++
        return { groups: [
          { id: 'localhost', models: [{ id: 'MiniMax-M3' }] },
          { id: 'qwen-token-plan-cn', models: [{ id: 'deepseek-v4.1-flash' }] },
        ] }
      },
    },
    sessionProjections: { stateOf: () => null },
  }
  const ctx = guardedContext(services, injectList)
  apply(ctx, {
    workspaceRoot: ROOT,
    python: PYTHON,
    modelDispatch: {
      enabled: true,
      allowedRoutes: [
        { provider: 'localhost', model: 'MiniMax-M3' },
        { provider: 'qwen-token-plan-cn', model: 'deepseek-v4.1-flash' },
      ],
      allowedRootSessionIds: allowAll ? [] : [rootSessionId],
      allowedWorkspaceIds: allowAll ? [] : [workspaceId],
    },
  })
  return { routes, services, catalogCalls, workspaceId, rootSessionId }
}

const post = (route, body) => route.fetch(new Request('http://test.local' + route.path, {
  method: 'POST', headers: { 'content-type': 'application/json' }, body: JSON.stringify(body),
}))

test('undeclared service access throws exactly like cordis (harness sanity)', { skip }, () => {
  const { services } = makeHost()
  const ctx = guardedContext(services, declaredInject)
  assert.throws(() => ctx.agents, /without inject/)
  assert.equal(ctx.get('agents')?.get('root-1')?.options?.model, 'MiniMax-M3')
})

test('model-dispatch catalog answers 200 through the inject guard', { skip }, async () => {
  const host = makeHost()
  seedRootBinding(ROOT, host.workspaceId, host.rootSessionId)
  const route = host.routes.get('/api/agent-team/model-dispatch')
  assert.ok(route, 'model-dispatch route must be registered')
  const response = await post(route, { action: 'catalog', workspaceId: host.workspaceId, rootSessionId: host.rootSessionId })
  const body = await response.json()
  assert.equal(response.status, 200, JSON.stringify(body))
  assert.equal(body.ok, true)
  assert.equal(body.data.status, 'ready')
  const routesSeen = body.data.allowedRoutes.map(r => `${r.provider}/${r.model}`).sort()
  assert.deepEqual(routesSeen, ['localhost/MiniMax-M3', 'qwen-token-plan-cn/deepseek-v4.1-flash'])
  assert.equal(host.catalogCalls.count, 1)
})

test('model-dispatch keeps the explicit owner gate', { skip }, async () => {
  const host = makeHost()
  const route = host.routes.get('/api/agent-team/model-dispatch')
  const notAllowed = await post(route, { action: 'catalog', workspaceId: host.workspaceId, rootSessionId: 'someone-else' })
  assert.equal(notAllowed.status, 403)
  assert.equal((await notAllowed.json()).error.code, 'OWNER_REQUIRED')
  // Directory reads require durable root/model evidence, not an active Agent.
  const host2 = makeHost({ workspaceId: 'ws-cold', rootSessionId: 'dead-root' })
  seedRootBinding(ROOT, host2.workspaceId, host2.rootSessionId)
  host2.services.agents.get = () => undefined
  const route2 = host2.routes.get('/api/agent-team/model-dispatch')
  const cold = await post(route2, { action: 'catalog', workspaceId: host2.workspaceId, rootSessionId: 'dead-root' })
  assert.equal(cold.status, 200)
  const dead = await post(route2, { action: 'task-source', workspaceId: host2.workspaceId, rootSessionId: 'dead-root', taskRef: {} })
  assert.equal(dead.status, 409)
  assert.equal((await dead.json()).error.code, 'PARENT_NOT_LIVE')
  host2.services.sessionController.inspect = async id => ({ meta: { id, cwd: ROOT }, events: [] })
  const unknown = await post(route2, { action: 'catalog', workspaceId: host2.workspaceId, rootSessionId: 'dead-root' })
  // Reading the directory is not a dispatch: it must stay available before the session
  // has any model evidence, otherwise a fresh install can never pick a first model.
  assert.equal(unknown.status, 200)
  assert.equal((await unknown.json()).ok, true, 'an unproven model must not block the catalog read')
  const blocked = await post(route2, { action: 'prepare', workspaceId: host2.workspaceId, rootSessionId: 'dead-root', taskRef: {}, expectedTaskVersionToken: 'v', requestId: 'owner-gate', choice: { mode: 'explicit', selection: { provider: 'deepseek-official', model: 'deepseek-flash' } } })
  assert.equal(blocked.status, 409, 'dispatch still requires durable model evidence')
})

test('p0-read reaches the real store and reports the registered binding', { skip: skip || (BOUND_WORKSPACE ? false : 'set WORKBENCH_WORKSPACE_ID to run against this installation') }, async () => {
  const host = makeHost({ workspaceId: BOUND_WORKSPACE })
  const route = host.routes.get('/api/agent-team')
  assert.ok(route, 'team route must be registered')
  const response = await post(route, { action: 'p0-read', contractVersion: 1, workspaceId: host.workspaceId, workspaceKey: null, missionIdentity: null })
  const body = await response.json()
  assert.equal(response.status, 200, JSON.stringify(body).slice(0, 400))
  assert.equal(body.ok, true)
  assert.ok(body.data, 'p0-read must return data')
  assert.equal(body.data.binding?.workspaceKey?.length, 36, 'binding must be registered')
  assert.equal(body.data.binding?.registryWorkspaceId, BOUND_WORKSPACE)
  assert.deepEqual(body.data.errors ?? [], [])
})

test('empty allowlists permit registered, roots-bound workspace catalog', { skip }, async () => {
  const host = makeHost({ workspaceId: 'ws-other', rootSessionId: 'root-other', allowAll: true })
  seedRootBinding(ROOT, host.workspaceId, host.rootSessionId)
  const route = host.routes.get('/api/agent-team/model-dispatch')
  const response = await post(route, { action: 'catalog', workspaceId: 'ws-other', rootSessionId: 'root-other' })
  const body = await response.json()
  assert.equal(response.status, 200, JSON.stringify(body))
  assert.equal(body.ok, true)
  assert.equal(body.data.status, 'ready')
})

test('empty allowlists do not authorize an unbound live root', { skip }, async () => {
  const host = makeHost({ workspaceId: 'ws-unbound', rootSessionId: 'root-unbound', allowAll: true })
  const response = await post(host.routes.get('/api/agent-team/model-dispatch'), { action: 'catalog', workspaceId: host.workspaceId, rootSessionId: host.rootSessionId })
  assert.equal(response.status, 409)
  assert.equal((await response.json()).error.code, 'ROLE_NOT_BOUND')
  assert.equal(host.catalogCalls.count, 0, 'unbound caller cannot reach model catalog')
})
