import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, stat, rm, readdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createOrgModel, ORG_ROLES, ORG_TEMPLATES } from '../src/org-model.js'
import {createWorkspaceContextFactory} from '../src/workspace-context.js'
import {createSessionRootStore} from '../src/session-root-store.js'

// Reproduce cordis' inject guard exactly like test/host-route-guard.test.js:
// services declared in `inject` are reachable as properties; an undeclared
// service (here `agents`) throws unless read through ctx.get(name). The org
// model therefore only ever receives the service getter, never the raw ctx.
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

async function setup({ workspaceId = 'ws-1' } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'team-org-'))
  await mkdir(join(root,'.agent-team-manager'),{recursive:true})
  await writeFile(join(root,'.agent-team-manager','workspace.json'),'{}')
  await writeFile(join(root,'agent_team.py'),'# temporary tracker fixture\n')
  const workspace = { id: workspaceId, title: '测试工作区', path: root, sessionIds: [] }
  const headers = new Map()
  const live = new Set()
  let sequence = 0
  const services = {
    workspaceRegistry: { get: id => (id === workspace.id ? workspace : undefined), list: () => [workspace] },
    agents: {
      get: id => {
        if (!live.has(id)) return undefined
        const header = headers.get(id)
        return {
          id,
          header,
          session: { header, snapshotEvents: () => [{ type: 'turn/end' }] },
        }
      },
    },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async id => (headers.has(id) ? { header: headers.get(id) } : undefined) },
    sessionController:{inspect:async id=>headers.has(id)?{meta:{id,...headers.get(id)},events:[{type:'model/selection',data:{provider:'p',model:'m'}}]}:null},
    subagents:{listDescendants:async parent=>[...headers].filter(([,header])=>header.parentSession===parent).map(([id])=>({kind:'child',id,parentId:parent,mode:'continuable'}))},
  }
  const ctx = guardedContext(services)
  const contexts=createWorkspaceContextFactory({registry:services.workspaceRegistry,controlRoot:root,python:'unused-python',lookup:name=>ctx.get(name)})
  const model = createOrgModel({ root,controlRoot:root,service: name => ctx.get(name),authorizeWorkspace:(id,operation)=>contexts.resolveContext(id,operation) })
  function addSession({ id, parentSession = null, origin = 'user', title = id, liveSession = true }) {
    workspace.sessionIds.push(id)
    headers.set(id, { id,title,cwd:root,...(parentSession===null?{}:{parentSession}),origin })
    if (liveSession) live.add(id)
    return id
  }
  const revisionsByRequest=new Map()
  const call = async body => {
    const request={workspaceId:workspace.id,...body}
    if(['org-bind','org-unbind'].includes(request.action)&&request.kind!=='role'&&request.legacyOnly!==true){
      const store=createSessionRootStore({root,readOnly:true})
      const slot=request.kind==='commander'?'project-commander':'overall-commander'
      const key=slot==='overall-commander'?'overall-commander:*':`project-commander:${workspace.id}`
      request.expectedRevision??=revisionsByRequest.get(request.requestId)??store.slotRevisions(workspace.id)[key]
      revisionsByRequest.set(request.requestId,request.expectedRevision)
      const current=store.listBindings().find(row=>row.slot===slot&&(slot==='overall-commander'||row.scope===workspace.id))
      if(request.action==='org-unbind')request.bindingId??=current?.bindingId
      store.close()
    }
    return model.request(request)
  }
  const nextId = () => `req-${++sequence}`
  async function cleanup() { await contexts.close(); await rm(root, { recursive: true, force: true }) }
  return { root, workspace, headers, live, ctx, services, model, addSession, call, nextId, cleanup }
}

async function rejectsWith(promise, status) {
  await assert.rejects(promise, error => {
    assert.equal(error.status, status, error.message)
    return true
  })
}

const orgPath = host => join(host.root, '.agent-team-manager', 'org.json')
const readOrg = async host => JSON.parse(await readFile(orgPath(host), 'utf8'))

test('the dev template is the default and its six roles bind and read back', async () => {
  const host = await setup()
  try {
    const empty = await host.call({ action: 'org' })
    assert.equal(empty.ok, true)
    assert.deepEqual(empty.errors, [])
    assert.equal(empty.org.version, 2)
    assert.equal(empty.org.project.profile.id, 'dev')
    assert.equal(empty.org.project.profile.label, '开发项目')
    assert.equal(empty.org.project.profile.source, 'default')
    assert.deepEqual(empty.org.project.profile.roles.map(role => role.key), ORG_ROLES)
    assert.deepEqual(Object.keys(empty.org.project.roles), ORG_ROLES)
    for (const role of ORG_ROLES) assert.equal(empty.org.project.roles[role], null)

    host.addSession({ id: 'root-1', title: '总指挥' })
    host.addSession({ id: 'commander-1', title: '项目指挥官' })
    const roleSession = {
      analyst: 'analyst-1', architect: 'architect-1', frontend: 'frontend-1',
      backend: 'backend-1', test: 'test-1', audit: 'audit-1',
    }
    for (const role of ORG_ROLES) {
      host.addSession({ id: roleSession[role], parentSession: 'commander-1', origin: 'subagent', title: role })
    }

    await host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    for (const role of ORG_ROLES) {
      await host.call({ action: 'org-bind', kind: 'role', role, sessionId: roleSession[role], confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    }

    const view = await host.call({ action: 'org' })
    assert.equal(view.org.overallCommander.sessionId, 'root-1')
    assert.equal(view.org.overallCommander.live, true)
    assert.equal(view.org.project.commander.sessionId, 'commander-1')
    assert.equal(view.org.project.commander.header.title, '项目指挥官')
    assert.equal(view.org.project.profile.source, 'default')
    assert.deepEqual(view.org.project.profile.roles.map(role => role.key), ORG_ROLES)
    for (const role of ORG_ROLES) {
      const slot = view.org.project.roles[role]
      assert.equal(slot.sessionId, roleSession[role])
      assert.equal(slot.live, true)
      assert.equal(slot.activity, 'idle')
      assert.equal(slot.header.parentId, 'commander-1')
      assert.equal(slot.header.cwd, host.root)
      assert.equal(slot.header.title, role)
    }
    assert.equal(view.org.project.history.length, 7)

    const onDisk = await readOrg(host)
    assert.equal(onDisk.version, 2)
    assert.equal(onDisk.projects[host.workspace.id].profile.id, 'dev')
    assert.equal(onDisk.projects[host.workspace.id].profile.source, 'default')
    assert.equal(onDisk.projects[host.workspace.id].commander,null,'org history does not become a second authority')
    assert.equal(view.org.project.commander.authority,'roots')
    for (const role of ORG_ROLES) {
      assert.equal(onDisk.projects[host.workspace.id].roles[role].sessionId, roleSession[role])
    }
  } finally { await host.cleanup() }
})

test('rejects an unknown workspace and a session outside the workspace', async () => {
  const host = await setup()
  try {
    await rejectsWith(host.model.request({ action: 'org', workspaceId: 'missing' }), 403)
    await rejectsWith(host.model.request({ action: 'org-profile', workspaceId: 'missing', profileId: 'dev', confirmed: true, requestId: host.nextId() }), 403)

    host.addSession({ id: 'root-1' })
    host.headers.set('foreign-1', { title: 'foreign', cwd: host.root, parentSession: null, origin: 'user' })
    host.live.add('foreign-1')
    await rejectsWith(host.call({
      action: 'org-bind', kind: 'overall-commander', sessionId: 'foreign-1',
      confirmed: true, requestId: host.nextId(),
    }), 403)
  } finally { await host.cleanup() }
})

test('rejects a child as commander, a non-child as role, and a role before any commander', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'root-1' })
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })

    await rejectsWith(host.call({
      action: 'org-bind', kind: 'commander', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    }), 403)
    await rejectsWith(host.call({
      action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'root-1', confirmed: true, requestId: host.nextId(),
    }), 403)
    await rejectsWith(host.call({
      action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-2', confirmed: true, requestId: host.nextId(),
    }), 403)
  } finally { await host.cleanup() }

  const bare = await setup({ workspaceId: 'ws-2' })
  try {
    bare.addSession({ id: 'child-x', parentSession: 'commander-x', origin: 'subagent' })
    await rejectsWith(bare.call({
      action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-x', confirmed: true, requestId: bare.nextId(),
    }), 409)
  } finally { await bare.cleanup() }
})

test('rejects one session occupying two roles of the same project', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    await rejectsWith(host.call({
      action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    }), 409)
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.roles.analyst.sessionId, 'child-1')
    assert.equal(view.org.project.roles.architect, null)
  } finally { await host.cleanup() }
})

test('rebind records history and unbind clears the slot', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-a', parentSession: 'commander-1', origin: 'subagent' })
    host.addSession({ id: 'child-b', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-a', confirmed: true, requestId: host.nextId() })
    const rebound = await host.call({
      action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-b', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(rebound.changed, true)
    assert.equal(rebound.entry.action, 'rebind')
    assert.equal(rebound.entry.role, 'analyst')
    assert.equal(rebound.entry.sessionId, 'child-b')
    assert.equal(rebound.org.project.roles.analyst.sessionId, 'child-b')
    assert.ok(rebound.org.project.history.some(row =>
      row.action === 'rebind' && row.kind === 'role' && row.role === 'analyst' && row.sessionId === 'child-b'))

    const unbound = await host.call({
      action: 'org-unbind', kind: 'role', role: 'analyst', sessionId: 'child-b', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(unbound.changed, true)
    assert.equal(unbound.entry.action, 'unbind')
    assert.equal(unbound.org.project.roles.analyst, null)
    assert.equal(unbound.org.project.history.at(-1).action, 'unbind')
    assert.equal(unbound.org.project.history.at(-1).role, 'analyst')
  } finally { await host.cleanup() }
})

test('rebinding the project commander clears the roles of the previous commander', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'commander-2' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'backend', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    const rebound = await host.call({
      action: 'org-bind', kind: 'commander', sessionId: 'commander-2', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(rebound.entry.action, 'rebind')
    assert.equal(rebound.org.project.commander.sessionId, 'commander-2')
    assert.equal(rebound.org.project.roles.backend, null)
    assert.match(rebound.notice, /已解绑/)
    assert.ok(rebound.org.project.history.some(row =>
      row.action === 'unbind' && row.role === 'backend' && row.reason === 'commander-changed'))
  } finally { await host.cleanup() }
})

test('switching to marketing changes the slots and unbinds removed roles with history', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-analyst', parentSession: 'commander-1', origin: 'subagent' })
    host.addSession({ id: 'child-architect', parentSession: 'commander-1', origin: 'subagent' })
    host.addSession({ id: 'child-market', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-analyst', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-architect', confirmed: true, requestId: host.nextId() })

    const switched = await host.call({
      action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId(), declaredBy: 'operator',
    })
    assert.equal(switched.ok, true)
    assert.equal(switched.changed, true)
    assert.equal(switched.org.project.profile.id, 'marketing')
    assert.equal(switched.org.project.profile.label, '市场营销项目')
    assert.equal(switched.org.project.profile.source, 'template')
    assert.deepEqual(switched.org.project.profile.roles.map(role => role.key), ORG_TEMPLATES.marketing.roles.map(role => role.key))
    assert.deepEqual(Object.keys(switched.org.project.roles), ORG_TEMPLATES.marketing.roles.map(role => role.key))
    assert.equal('analyst' in switched.org.project.roles, false)
    assert.equal('architect' in switched.org.project.roles, false)
    assert.deepEqual(switched.unbound.map(row => row.key).sort(), ['analyst', 'architect'])
    assert.match(switched.notice, /已解绑/)
    assert.equal(switched.org.project.historyCount, 6) // commander + 2 binds + 2 unbinds + profile
    const unbindEntries = switched.org.project.history.filter(row => row.action === 'unbind' && row.reason === 'profile-changed')
    assert.deepEqual(unbindEntries.map(row => row.role).sort(), ['analyst', 'architect'])
    assert.ok(switched.org.project.history.some(row =>
      row.action === 'profile' && row.profileId === 'marketing' && row.fromProfileId === 'dev'))

    const market = await host.call({
      action: 'org-bind', kind: 'role', role: 'market-research', sessionId: 'child-market', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(market.org.project.roles['market-research'].sessionId, 'child-market')

    const again = await host.call({
      action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(again.changed, false)
    assert.equal(again.org.project.historyCount, market.org.project.historyCount)

    const onDisk = await readOrg(host)
    assert.equal(onDisk.version, 2)
    assert.equal(onDisk.projects[host.workspace.id].profile.id, 'marketing')
    assert.equal(onDisk.projects[host.workspace.id].profile.source, 'template')
  } finally { await host.cleanup() }
})

test('custom profiles validate key, label, count and duplicate rules', async () => {
  const host = await setup()
  try {
    const legal = await host.call({
      action: 'org-profile', profileId: 'custom',
      roles: [{ key: 'research', label: '调研' }, { key: 'reporting', label: '报告' }],
      confirmed: true, requestId: host.nextId(), declaredBy: 'operator',
    })
    assert.equal(legal.ok, true)
    assert.equal(legal.org.project.profile.id, 'custom')
    assert.equal(legal.org.project.profile.label, '自定义项目')
    assert.equal(legal.org.project.profile.source, 'custom')
    assert.deepEqual(legal.org.project.profile.roles.map(role => role.key), ['research', 'reporting'])
    assert.deepEqual(legal.org.project.profile.roles.map(role => role.order), [1, 2])

    const invalid = [
      { roles: undefined },
      { roles: [{ key: 'Bad_Key', label: '非法' }] },
      { roles: [{ key: 'a', label: '太短' }] },
      { roles: [{ key: 'valid', label: '' }] },
      { roles: [{ key: 'valid', label: 'x'.repeat(25) }] },
      { roles: [] },
      { roles: Array.from({ length: 13 }, (_, index) => ({ key: `role-${index}`, label: `角色${index}` })) },
      { roles: [{ key: 'dup', label: '甲' }, { key: 'dup', label: '乙' }] },
      { profileId: 'marketing-plus' },
    ]
    for (const item of invalid) {
      await assert.rejects(host.call({
        action: 'org-profile', profileId: item.profileId ?? 'custom', roles: item.roles,
        confirmed: true, requestId: host.nextId(),
      }), error => {
        assert.equal(error.status, 400, error.message)
        return true
      })
    }
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.profile.id, 'custom')
    assert.deepEqual(view.org.project.profile.roles.map(role => role.key), ['research', 'reporting'])
  } finally { await host.cleanup() }
})

test('binding a role key outside the current profile is rejected with 409', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId() })

    await rejectsWith(host.call({
      action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    }), 409)
    await rejectsWith(host.call({
      action: 'org-unbind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    }), 409)
    const view = await host.call({ action: 'org' })
    assert.equal('architect' in view.org.project.roles, false)
    assert.equal('market-research' in view.org.project.roles, true)
  } finally { await host.cleanup() }
})

test('a v1 org.json migrates to v2 exactly once and only when written', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'root-1' })
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'analyst-1', parentSession: 'commander-1', origin: 'subagent' })
    await mkdir(join(host.root, '.agent-team-manager'), { recursive: true })
    const legacy = {
      version: 1,
      overallCommander: { sessionId: 'root-1', declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'legacy', source: 'manual' },
      projects: {
        [host.workspace.id]: {
          commander: { sessionId: 'commander-1', declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'legacy', source: 'manual' },
          roles: Object.fromEntries(ORG_ROLES.map(role => [role, role === 'analyst'
            ? { sessionId: 'analyst-1', declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'legacy', source: 'manual' }
            : null])),
          history: [],
        },
      },
      history: [],
      requests: {},
    }
    await writeFile(orgPath(host), JSON.stringify(legacy, null, 2), 'utf8')
    const before = await readFile(orgPath(host), 'utf8')

    const view = await host.call({ action: 'org' })
    assert.equal(view.org.version, 2)
    assert.equal(view.org.migratedFromV1, true)
    assert.equal(view.org.project.profile.id, 'dev')
    assert.equal(view.org.project.profile.source, 'default')
    assert.deepEqual(view.org.project.profile.roles.map(role => role.key), ORG_ROLES)
    assert.equal(view.org.project.roles.analyst.sessionId, 'analyst-1')
    const migrateEntries = view.org.project.history.filter(row => row.action === 'migrate')
    assert.equal(migrateEntries.length, 1)
    assert.equal(migrateEntries[0].profileId, 'dev')
    assert.equal(await readFile(orgPath(host), 'utf8'), before, 'a read must not migrate the file')

    const noop = await host.call({
      action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(noop.changed, true,'explicit confirmation creates roots authority; legacy hint alone was not bound')
    const onDisk = await readOrg(host)
    assert.equal(onDisk.version, 2)
    assert.equal(onDisk.projects[host.workspace.id].profile.id, 'dev')
    assert.equal(onDisk.projects[host.workspace.id].profile.source, 'default')
    assert.equal(onDisk.projects[host.workspace.id].history.filter(row => row.action === 'migrate').length, 1)

    const after = await host.call({ action: 'org' })
    assert.equal(after.org.migratedFromV1, false)
    assert.equal(after.org.project.history.filter(row => row.action === 'migrate').length, 1)
  } finally { await host.cleanup() }
})

test('an unselected project profile reads as dev with source default, not a user choice', async () => {
  const host = await setup()
  try {
    const first = await host.call({ action: 'org' })
    assert.equal(first.org.project.profile.source, 'default')
    await assert.rejects(readFile(orgPath(host), 'utf8'), error => error.code === 'ENOENT')

    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const bound = await host.call({ action: 'org' })
    assert.equal(bound.org.project.profile.source, 'default')

    const selected = await host.call({
      action: 'org-profile', profileId: 'dev', confirmed: true, requestId: host.nextId(), declaredBy: 'operator',
    })
    assert.equal(selected.changed, true)
    assert.equal(selected.org.project.profile.source, 'template')
    assert.ok(selected.org.project.history.some(row => row.action === 'profile' && row.profileId === 'dev'))
  } finally { await host.cleanup() }
})

test('requestId replay returns the same result and a different payload conflicts', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'commander-2' })
    const payload = {
      action: 'org-bind', kind: 'commander', sessionId: 'commander-1',
      confirmed: true, requestId: 'fixed-request', declaredBy: 'operator',
    }
    const first = await host.call(payload)
    const again = await host.call(payload)
    assert.deepEqual(again,{...first,replayed:true})
    await rejectsWith(host.call({ ...payload, sessionId: 'commander-2' }), 409)
    await rejectsWith(host.call({ ...payload, declaredBy: 'someone-else' }), 409)
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.project.commander.sessionId, 'commander-1')

    const profile = { action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: 'profile-request' }
    const profileFirst = await host.call(profile)
    const profileAgain = await host.call(profile)
    assert.deepEqual(profileAgain, profileFirst)
    await rejectsWith(host.call({ ...profile, profileId: 'business-analysis' }), 409)
  } finally { await host.cleanup() }
})

test('damaged org.json degrades to an empty model with an error instead of throwing', async () => {
  const host = await setup()
  try {
    const dir = join(host.root, '.agent-team-manager')
    await mkdir(dir, { recursive: true })
    await writeFile(orgPath(host), '{ this is not json', 'utf8')
    const view = await host.call({ action: 'org' })
    assert.equal(view.ok, true)
    assert.equal(typeof view.error, 'string')
    assert.match(view.error, /降级/)
    assert.equal(view.errors.length, 1)
    assert.equal(view.org.project.profile.id, 'dev')
    assert.equal(view.org.project.profile.source, 'default')
    for (const role of ORG_ROLES) assert.equal(view.org.project.roles[role], null)

    await writeFile(orgPath(host), JSON.stringify({ version: 2 }), 'utf8')
    const shape = await host.call({ action: 'org' })
    assert.equal(shape.ok, true)
    assert.equal(typeof shape.error, 'string')
    assert.equal(shape.org.project.profile.id, 'dev')
  } finally { await host.cleanup() }
})

test('the read action never writes org.json', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const before = { text: await readFile(orgPath(host), 'utf8'), mtime: (await stat(orgPath(host))).mtimeMs }
    await host.call({ action: 'org' })
    await host.call({ action: 'org' })
    const after = { text: await readFile(orgPath(host), 'utf8'), mtime: (await stat(orgPath(host))).mtimeMs }
    assert.equal(after.text, before.text)
    assert.equal(after.mtime, before.mtime)
  } finally { await host.cleanup() }
})

test('the org model reaches host services only through the inject-safe getter', async () => {
  const host = await setup()
  try {
    assert.throws(() => host.ctx.agents, /without inject/)
    host.addSession({ id: 'root-1', title: '总指挥' })
    await host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: host.nextId() })
    const view = await host.call({ action: 'org' })
    assert.equal(view.org.overallCommander.sessionId, 'root-1')
    assert.equal(view.org.overallCommander.live, true)

    const dead = await setup()
    try {
      dead.addSession({ id: 'root-1' })
      await dead.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: dead.nextId() })
      // The binding survives host loss; the read view reports it without
      // inventing a title/cwd and without silently dropping the binding.
      dead.live.delete('root-1')
      dead.headers.delete('root-1')
      const deadView = await dead.call({ action: 'org' })
      assert.equal(deadView.org.overallCommander.sessionId, 'root-1')
      assert.equal(deadView.org.overallCommander.live, false)
      assert.equal(deadView.org.overallCommander.header.title, null)
    } finally { await dead.cleanup() }
  } finally { await host.cleanup() }
})

test('switching to a custom template keeps a binding whose key survives', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })

    const switched = await host.call({
      action: 'org-profile', profileId: 'custom',
      roles: [{ key: 'analyst', label: '分析' }, { key: 'extra', label: '额外' }],
      confirmed: true, requestId: host.nextId(),
    })
    assert.equal(switched.org.project.profile.id, 'custom')
    assert.equal(switched.org.project.roles.analyst.sessionId, 'child-1')
    assert.equal(switched.org.project.roles.extra, null)
    assert.deepEqual(switched.unbound, [])
    assert.equal(switched.org.project.history.filter(row => row.action === 'unbind').length, 0)
    assert.ok(switched.org.project.history.some(row => row.action === 'profile' && row.profileId === 'custom'))
  } finally { await host.cleanup() }
})

// --- V08-ORG-002 data-integrity hardening -----------------------------------
// §5.1 A v1 receipt stored the v1 response shape (org.version:1, no
// project.profile). After the v1 -> v2 migration such a payload must never reach
// a caller again: the requestId is refused instead of replayed.
function v1WithLegacyReceipt(host, receipt) {
  return {
    version: 1,
    overallCommander: null,
    projects: {
      [host.workspace.id]: {
        commander: { sessionId: 'commander-1', declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'legacy', source: 'manual' },
        roles: Object.fromEntries(ORG_ROLES.map(role => [role, null])),
        history: [],
      },
    },
    history: [],
    requests: { 'legacy-c-1': receipt },
  }
}

test('a migrated v1 file refuses its old receipts with 409 while a new requestId works', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    await mkdir(join(host.root, '.agent-team-manager'), { recursive: true })
    const v1 = v1WithLegacyReceipt(host, {
      fingerprint: 'legacy-fingerprint',
      at: '2026-01-01T00:00:00.000Z',
      response: {
        ok: true,
        workspaceId: host.workspace.id,
        org: {
          version: 1,
          overallCommander: null,
          project: {
            workspaceId: host.workspace.id,
            commander: { sessionId: 'commander-1' },
            roles: {},
            history: [],
            historyCount: 0,
          },
          history: [],
        },
        errors: [],
      },
    })
    await writeFile(orgPath(host), JSON.stringify(v1, null, 2), 'utf8')

    const view = await host.call({ action: 'org' })
    assert.equal(view.org.version, 2)
    assert.equal(view.org.migratedFromV1, true)

    const payload = { action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: 'legacy-c-1' }
    await assert.rejects(host.call(payload), error => {
      assert.equal(error.status, 409, error.message)
      assert.match(error.message, /迁移后旧回执已失效/)
      return true
    })
    // Also as another action, so the refusal is attached to the requestId rather
    // than to one action's payload check.
    await assert.rejects(host.call({ ...payload, action: 'org-unbind' }), error => {
      assert.equal(error.status, 409, error.message)
      assert.match(error.message, /旧回执已失效/)
      return true
    })

    const fresh = await host.call({ ...payload, requestId: 'fresh-1' })
    assert.equal(fresh.ok, true)
    assert.equal(fresh.org.version, 2)
    assert.equal(fresh.org.project.profile.id, 'dev')
    assert.equal(fresh.org.migratedFromV1, true)

    const onDisk = await readOrg(host)
    assert.equal(onDisk.version, 2)
    // The legacy envelope is kept as evidence but its v1 payload is dropped, so the
    // old shape cannot come back after the file has been rewritten.
    assert.equal(onDisk.requests['legacy-c-1'].receiptVersion, 1)
    assert.equal('response' in onDisk.requests['legacy-c-1'], false)

    await assert.rejects(host.call(payload), error => {
      assert.equal(error.status, 409, error.message)
      assert.match(error.message, /旧回执已失效/)
      return true
    })
    const still = await host.call({ action: 'org' })
    assert.equal(still.org.project.commander.sessionId, 'commander-1')

    // A v2 file whose receipts predate receiptVersioning is refused the same way.
    await writeFile(orgPath(host), JSON.stringify({
      version: 2,
      overallCommander: null,
      projects: {
        [host.workspace.id]: {
          profile: { id: 'dev', label: '开发项目', source: 'default', roles: ORG_TEMPLATES.dev.roles },
          commander: null,
          roles: {},
          history: [],
        },
      },
      history: [],
      requests: { 'legacy-c-1': { fingerprint: 'f', at: null, response: { ok: true, org: { version: 2 } } } },
    }), 'utf8')
    await assert.rejects(host.call(payload), error => {
      assert.equal(error.status, 409, error.message)
      assert.match(error.message, /旧回执已失效/)
      return true
    })
  } finally { await host.cleanup() }
})

// §5.3 A v2-shaped file whose `version` was lost must stay v2: resetting it to the
// dev default would drop a custom profile and its bindings on the next write.
test('a version-less file whose project has a profile keeps the custom profile and its bindings through a write', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-alpha', parentSession: 'commander-1', origin: 'subagent' })
    host.addSession({ id: 'child-beta', parentSession: 'commander-1', origin: 'subagent' })
    await mkdir(join(host.root, '.agent-team-manager'), { recursive: true })
    const binding = id => ({ sessionId: id, declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'operator', source: 'manual' })
    const shapeV2 = {
      // `version` was lost; the explicit `profile` of the project identifies v2.
      overallCommander: null,
      projects: {
        [host.workspace.id]: {
          profile: {
            id: 'custom',
            label: '自定义项目',
            source: 'custom',
            roles: [{ key: 'alpha', label: '甲', order: 1 }, { key: 'beta', label: '乙', order: 2 }],
          },
          commander: binding('commander-1'),
          roles: { alpha: binding('child-alpha'), beta: null },
          history: [],
        },
      },
      history: [],
      requests: {},
    }
    await writeFile(orgPath(host), JSON.stringify(shapeV2, null, 2), 'utf8')
    const before = await readFile(orgPath(host), 'utf8')

    const view = await host.call({ action: 'org' })
    assert.equal(view.org.version, 2)
    assert.equal(view.org.migratedFromV1, false, 'a profile-bearing project must not be treated as v1')
    assert.equal(view.org.project.profile.id, 'custom')
    assert.equal(view.org.project.profile.source, 'custom')
    assert.deepEqual(view.org.project.profile.roles.map(role => role.key), ['alpha', 'beta'])
    assert.equal(view.org.project.roles.alpha.sessionId, 'child-alpha')
    assert.equal(view.org.project.history.filter(row => row.action === 'migrate').length, 0)
    assert.equal(await readFile(orgPath(host), 'utf8'), before, 'a read must not rewrite the file')

    // Explicit roots confirmation precedes role writes; the legacy pointer itself grants nothing.
    await host.call({action:'org-bind',kind:'commander',sessionId:'commander-1',confirmed:true,requestId:host.nextId()})
    const bound = await host.call({
      action: 'org-bind', kind: 'role', role: 'beta', sessionId: 'child-beta', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(bound.changed, true)
    assert.equal(bound.org.project.profile.id, 'custom')
    assert.equal(bound.org.project.roles.alpha.sessionId, 'child-alpha')
    assert.equal(bound.org.project.roles.beta.sessionId, 'child-beta')

    const onDisk = await readOrg(host)
    assert.equal(onDisk.version, 2)
    assert.equal(onDisk.projects[host.workspace.id].profile.id, 'custom')
    assert.deepEqual(onDisk.projects[host.workspace.id].profile.roles.map(role => role.key), ['alpha', 'beta'])
    assert.equal(onDisk.projects[host.workspace.id].roles.alpha.sessionId, 'child-alpha', 'the pre-existing binding must survive the write')
    assert.equal(onDisk.projects[host.workspace.id].roles.beta.sessionId, 'child-beta')
  } finally { await host.cleanup() }
})

// §5.4 A write that read a damaged file must not overwrite it in place.
test('a write over a corrupt file backs the original up, reports it, and recovers an empty model', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    const dir = join(host.root, '.agent-team-manager')
    await mkdir(dir, { recursive: true })
    const corrupt = '{ "version": 2, "projects": { this is not json'
    await writeFile(orgPath(host), corrupt, 'utf8')

    const bound = await host.call({
      action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(bound.ok, true)
    assert.equal(bound.changed, true)
    assert.equal(bound.org.version, 2)
    assert.equal(bound.org.project.commander.sessionId, 'commander-1')
    assert.equal(bound.errors.length, 1)
    assert.match(bound.errors[0].error, /降级/)
    assert.match(bound.errors[0].error, /已备份/)
    assert.match(bound.errors[0].error, /org\.json\.corrupt-/)
    assert.equal(typeof bound.errors[0].backupPath, 'string')

    const backups = (await readdir(dir)).filter(name => name.startsWith('org.json.corrupt-'))
    assert.equal(backups.length, 1)
    assert.match(backups[0], /^org\.json\.corrupt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/)
    assert.equal(bound.errors[0].backupPath, join(dir, backups[0]))
    assert.equal(await readFile(join(dir, backups[0]), 'utf8'), corrupt, 'the original bytes must be recoverable from the backup')

    const onDisk = await readOrg(host)
    assert.equal(onDisk.version, 2)
    assert.equal(onDisk.projects[host.workspace.id].commander,null)
    assert.equal(bound.org.project.commander.authority,'roots')

    // The recovered document is a normal v2 file: no second backup, no errors.
    const second = await host.call({
      action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(second.changed, true,'an explicit new bind advances the roots CAS revision')
    assert.equal(second.binding.revision,2)
    assert.deepEqual(second.errors, [])
    assert.equal((await readdir(dir)).filter(name => name.startsWith('org.json.corrupt-')).length, 1)
  } finally { await host.cleanup() }
})

test('unbackable org history remains untouched and exposes committed roots operation for original-ID repair', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    const dir = join(host.root, '.agent-team-manager')
    // Windows keeps a directory's read-only bit advisory (verified: creating a file
    // inside a 0o555 directory succeeds), so a chmod'd directory cannot simulate a
    // failed backup here. A directory in the org.json slot is a real, deterministic
    // unreadable source: copyFile then fails with EPERM instead of making a backup.
    await mkdir(join(dir, 'org.json'), { recursive: true })
    await writeFile(join(dir, 'org.json', 'keep.txt'), 'original-content', 'utf8')

    await assert.rejects(host.call({
      action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId(),
    }), error => {
      assert.equal(error.status,503,error.message)
      assert.equal(error.code,'ORG_HISTORY_UNAVAILABLE')
      assert.equal(error.rootResult.binding.revision,1)
      assert.ok(error.operationId)
      assert.match(error.cause.message,/备份/)
      return true
    })
    assert.equal(await readFile(join(dir, 'org.json', 'keep.txt'), 'utf8'), 'original-content')
    assert.equal((await stat(join(dir, 'org.json'))).isDirectory(), true)
    assert.deepEqual(await readdir(dir), ['org.json', 'workspace.json'], 'no backup and no temp file may appear when the backup fails')
  } finally { await host.cleanup() }
})

// §5.2 unbind must be as strict as bind; only a truly empty slot is a no-op.
test('org-unbind refuses an unpersisted project and an unknown role with 409 while a genuine no-op stays idempotent', async () => {
  const host = await setup()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })

    await assert.rejects(host.call({
      action: 'org-unbind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    }), error => {
      assert.equal(error.status, 409, error.message)
      assert.match(error.message, /尚未落盘|未建立/)
      assert.match(error.message, /analyst/)
      return true
    })
    await assert.rejects(host.call({
      action: 'org-unbind', kind: 'role', role: 'not-a-role', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    }), error => error.status === 409)
    await assert.rejects(readFile(orgPath(host), 'utf8'), error => error.code === 'ENOENT', 'a refused unbind must not create org.json')

    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })

    const noop = await host.call({
      action: 'org-unbind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    })
    assert.equal(noop.ok, true)
    assert.equal(noop.changed, false)
    assert.match(noop.notice, /无需解绑/)

    await host.call({ action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId() })
    await assert.rejects(host.call({
      action: 'org-unbind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId(),
    }), error => {
      assert.equal(error.status, 409, error.message)
      assert.match(error.message, /不属于当前项目模板/)
      assert.match(error.message, /market-research/)
      return true
    })
  } finally { await host.cleanup() }
})

// §5.6 The read view exposes the built-in templates for the next UI layer, as a
// read-only copy: mutating it can never alter the server catalog or the file.
test('the org response carries a read-only template catalog that is never written back', async () => {
  const host = await setup()
  try {
    const catalog = () => Object.values(ORG_TEMPLATES).map(template => ({
      id: template.id,
      label: template.label,
      roles: template.roles.map(role => ({ key: role.key, label: role.label, order: role.order })),
    }))
    const expected = catalog()
    const view = await host.call({ action: 'org' })
    assert.deepEqual(view.templates, expected)
    assert.deepEqual(view.templates.map(template => template.id), ['dev', 'marketing', 'business-analysis'])
    assert.deepEqual(view.templates.map(template => template.label), ['开发项目', '市场营销项目', '业务分析项目'])
    assert.notEqual(view.templates[0].roles, ORG_TEMPLATES.dev.roles)
    assert.deepEqual(view.templates[0].roles[0], { key: 'analyst', label: '项目分析', order: 1 })

    // A consumer that mutates the response must not reach the server-side catalog.
    view.templates[0].label = '被改坏的模板'
    view.templates[0].roles[0].label = '被改坏的角色'
    view.templates[0].roles.push({ key: 'extra', label: '多余', order: 99 })
    view.templates.length = 1

    const again = await host.call({ action: 'org' })
    assert.deepEqual(again.templates, expected)
    assert.equal(ORG_TEMPLATES.dev.label, '开发项目')
    assert.deepEqual(ORG_TEMPLATES.dev.roles.map(role => role.key), ['analyst', 'architect', 'frontend', 'backend', 'test', 'audit'])

    host.addSession({ id: 'commander-1' })
    const bound = await host.call({
      action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId(),
    })
    // The catalog is static metadata of the read view: it is absent from the model
    // on disk and from write responses (so an idempotency receipt never embeds it).
    assert.equal('templates' in await readOrg(host), false)
    assert.equal('templates' in bound, false)
    const after = await host.call({ action: 'org' })
    assert.deepEqual(after.templates, expected)
  } finally { await host.cleanup() }
})
