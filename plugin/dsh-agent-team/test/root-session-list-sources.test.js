// `session-root-list` feeds the role/org candidate pickers. The host registry may
// withhold `sessionIds` (a hint, never an authority); before this fallback an empty
// hint produced an empty list and the binding form could never be submitted, even for
// a session that already holds a binding. These tests pin the two additions: the
// sessions service catalogue as a fallback source, and always including bound sessions.
import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createRootSessionService } from '../src/session-root-service.js'
import { createSessionRootStore } from '../src/session-root-store.js'
import { createInspectAdapter } from '../src/root-authority.js'
import { rootError } from '../src/session-root-adapter.js'

const owner = { kind: 'owner' }

function fixture(t, { sessionIds = [], catalogue = [], coldOnly = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'root-list-'))
  const projectPath = join(root, 'project')
  mkdirSync(projectPath)
  const workspace = { id: 'project', path: projectPath, sessionIds }
  const registry = { get: id => (id === 'project' ? workspace : undefined), archivedSessionIds: [] }
  const headers = new Map()
  const titles = new Map()
  const lookup = name => {
    if (name === 'sessionController') return { inspect: async () => { throw rootError(coldOnly ? 'SESSION_NOT_FOUND' : 'HOST_ERROR', 404) } }
    if (name === 'sessionPersistence') return { stat: async id => (headers.has(id) ? { header: headers.get(id) } : null) }
    if (name === 'sessions') return { list: async () => catalogue }
    if (name === 'sessionProjectionCache') return { cachedSnapshot: meta => ({ values: { title: titles.get(meta?.id) } }) }
    return null
  }
  const store = createSessionRootStore({ root })
  const adapter = createInspectAdapter({ lookup })
  const service = createRootSessionService({ registry, store, lookup, adapter, authorizeWorkspace: async () => {} })
  t.after(() => { store.close(); rmSync(root, { recursive: true, force: true }) })
  const add = (id, title = id) => headers.set(id, { id, cwd: projectPath, title })
  const addWithoutTitle = id => headers.set(id, { id, cwd: projectPath })
  return { service, workspace, add, addWithoutTitle, headers, titles, projectPath }
}

test('a title comes from the session projection when the header has none', async t => {
  const f = fixture(t, { sessionIds: ['session-titled'] })
  f.addWithoutTitle('session-titled')
  f.titles.set('session-titled', '优化自动回复链路')
  const result = await f.service.list(owner, { workspaceId: 'project' })
  assert.equal(result.sessions.length, 1)
  assert.equal(result.sessions[0].title, '优化自动回复链路', 'the picker must show the projected title, not the raw id')
})

test('an empty registry hint falls back to the sessions catalogue', async t => {
  const f = fixture(t, { sessionIds: [], catalogue: [{ id: 'session-a' }, { id: 'session-b' }] })
  f.add('session-a')
  f.add('session-b')
  const result = await f.service.list(owner, { workspaceId: 'project' })
  assert.deepEqual(result.sessions.map(row => row.sessionId).sort(), ['session-a', 'session-b'])
})

test('a bound session is listed even when the registry hint omits it', async t => {
  const f = fixture(t, { sessionIds: [], catalogue: [] })
  f.add('session-commander')
  // Binding itself requires registry membership, so the binding is created first and the
  // hint is then rewritten without it — the state a host restart can leave behind.
  f.workspace.sessionIds.push('session-commander')
  await f.service.bindRoot(owner, { operationId: 'bind-1', workspaceId: 'project', slot: 'project-commander', sessionId: 'session-commander', expectedRevision: 0 })
  f.workspace.sessionIds.length = 0
  const result = await f.service.list(owner, { workspaceId: 'project' })
  assert.deepEqual(result.sessions.map(row => row.sessionId), ['session-commander'])
  assert.equal(result.sessions[0].binding.slot, 'project-commander')
})

test('cold sessions are included through the persisted header', async t => {
  const f = fixture(t, { sessionIds: ['session-cold'], catalogue: [] })
  f.add('session-cold', 'cold commander')
  const result = await f.service.list(owner, { workspaceId: 'project' })
  assert.equal(result.sessions.length, 1)
  assert.equal(result.sessions[0].title, 'cold commander')
  assert.equal(result.sessions[0].modelState, 'model-required', 'a cold session must not claim a ready model')
})

test('sessions from another directory are still excluded', async t => {
  const f = fixture(t, { sessionIds: ['session-elsewhere'], catalogue: [] })
  f.headers.set('session-elsewhere', { id: 'session-elsewhere', cwd: join(f.projectPath, '..', 'other') })
  const result = await f.service.list(owner, { workspaceId: 'project' })
  assert.deepEqual(result.sessions, [])
})
