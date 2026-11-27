// The root service is built in four places. Only `root-authority` passed an adapter; the
// dispatch authorization and the session-link runtime relied on the default one, which was
// the plain host adapter: live `sessionController.inspect` answers with control-plane
// events, so `sessionModelEvidence` saw no `model/selection` and every dispatch answered
// MODEL_REQUIRED while the very same binding read as `ready` through the authority path.
// The default has to read the durable log, and this pins that.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, writeFileSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createSessionRootStore } from '../src/session-root-store.js'
import { createRootSessionService } from '../src/session-root-service.js'
import { createWorkspaceContextFactory } from '../src/workspace-context.js'
import { rootError } from '../src/session-root-adapter.js'

const selection = {provider: 'deepseek-official', model: 'deepseek-flash', reasoningEffort: 'high'}
const owner = {kind: 'owner'}

function harness(t) {
  const root = mkdtempSync(join(tmpdir(), 'session-roots-default-'))
  const projectPath = join(root, 'project')
  mkdirSync(projectPath)
  mkdirSync(join(projectPath, '.agent-team-manager'))
  writeFileSync(join(projectPath, '.agent-team-manager', 'workspace.json'), '{}')
  writeFileSync(join(projectPath, 'agent_team.py'), '# fixture')
  const workspaces = new Map([['project', {id: 'project', path: projectPath, sessionIds: []}]])
  const registry = {get: id => workspaces.get(id), archivedSessionIds: []}
  const sessions = new Map()
  const put = (id, events) => {
    const meta = {id, cwd: projectPath}
    sessions.set(id, {meta, events})
    workspaces.get('project').sessionIds.push(id)
    return meta
  }
  // Live inspect answers with control-plane events only, exactly like the host does.
  const host = {async inspect(id) {
    if (!sessions.has(id)) throw rootError('session/not-found', 404)
    return {meta: sessions.get(id).meta, events: [{type: 'session/event'}, {type: 'permission/preset'}]}
  }}
  const persistence = {
    stat: async id => ({header: {id, cwd: projectPath}}),
    open: async id => ({
      read: async () => ({eventState: 'ok', events: sessions.get(id)?.events ?? []}),
      close: async () => {},
    }),
  }
  const lookup = name => ({
    sessionController: host,
    sessionPersistence: persistence,
    llm: {resolveCallConfig: async value => value},
    agentDefaultModel: {currentSelection: () => selection},
  })[name]
  const store = createSessionRootStore({root})
  const contexts = createWorkspaceContextFactory({registry, controlRoot: root, python: 'fixture-python', lookup})
  const authorizeWorkspace = (id, operation) => contexts.resolveContext(id, operation)
  // No adapter is passed on purpose: this is the wiring the dispatch path uses.
  const service = createRootSessionService({lookup, registry, store, authorizeWorkspace})
  t.after(() => { store.close(); rmSync(root, {recursive: true, force: true}) })
  return {service, put, store}
}

test('the default adapter reads the durable log, so a bound commander is model-ready', async t => {
  const h = harness(t)
  h.put('session-commander', [{type: 'model/selection', data: selection}])
  await h.service.bindRoot(owner, {operationId: 'bind-main', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-commander', expectedRevision: 0})
  const view = await h.service.inspect(owner, {workspaceId: 'project'})
  const binding = view.bindings.find(row => row.sessionId === 'session-commander')
  assert.equal(binding.modelState, 'ready', 'the durable selection is evidence the live stream never carries')
})

test('a session with no selection in either source still reports model-required', async t => {
  const h = harness(t)
  h.put('session-silent', [])
  await h.service.bindRoot(owner, {operationId: 'bind-silent', workspaceId: 'project', slot: 'role:backend', sessionId: 'session-silent', expectedRevision: 0})
  const view = await h.service.inspect(owner, {workspaceId: 'project'})
  const binding = view.bindings.find(row => row.sessionId === 'session-silent')
  assert.equal(binding.modelState, 'model-required', 'nothing is invented when both sources are silent')
})
