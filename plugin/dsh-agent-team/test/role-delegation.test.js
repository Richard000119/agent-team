import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRootSessionService} from '../src/session-root-service.js'
import {createSessionRootStore} from '../src/session-root-store.js'
import {rootError} from '../src/session-root-adapter.js'
import {createWorkspaceContextFactory} from '../src/workspace-context.js'

const selection = {provider:'p',model:'m',reasoningEffort:'high'}

function workspaceFixture(root,id) {
  const path = join(root,id)
  mkdirSync(path)
  mkdirSync(join(path,'.agent-team-manager'))
  writeFileSync(join(path,'.agent-team-manager','workspace.json'),'{}')
  writeFileSync(join(path,'agent_team.py'),'# fixture')
  return {id,path,sessionIds:[]}
}

function hostFixture(workspaces,selectionToUse = selection, {keepHidden = false} = {}) {
  const pending = new Set(), sessions = new Map()
  const host = {
    async create(input) { pending.add(input.sessionId); return {sessionId:input.sessionId} },
    async inspect(id) {
      if (!sessions.has(id)) throw rootError('session/not-found',404)
      return structuredClone(sessions.get(id))
    },
    async selectModel(input) {
      if (!pending.has(input.sessionId)) throw rootError('session/not-found',404)
      const {sessionId,...selected} = input
      sessions.set(sessionId,{meta:{id:sessionId,cwd:[...workspaces.values()][0].path},inheritedEventCount:0,
        events:[{type:'model/selection',data:selected}]})
      pending.delete(sessionId)
      if (!keepHidden) [...workspaces.values()][0].sessionIds.push(sessionId)
      return {selected}
    },
  }
  return {host,sessions}
}

// A project commander owns role identity inside its own workspace: it may create a session
// there and bind it to `role:<key>`, and may never touch commander slots or another workspace.
test('a project commander mints role identity in its own workspace only',async t=>{
  const root = mkdtempSync(join(tmpdir(),'role-delegation-'))
  const project = workspaceFixture(root,'project')
  const other = workspaceFixture(root,'other')
  const workspaces = new Map([[project.id,project],[other.id,other]])
  const registry = {get:id=>workspaces.get(id),list:()=>[...workspaces.values()],archivedSessionIds:[]}
  const {host,sessions} = hostFixture(workspaces)
  const store = createSessionRootStore({root})
  const lookup = name => ({sessionController:host,llm:{resolveCallConfig:async value=>value},
    agentDefaultModel:{currentSelection:()=>selection}})[name]
  const contexts = createWorkspaceContextFactory({registry,controlRoot:root,python:'fixture-python',lookup})
  const service = createRootSessionService({lookup,registry,store,authorizeWorkspace:(id,operation)=>contexts.resolveContext(id,operation)})
  t.after(()=>{store.close();rmSync(root,{recursive:true,force:true})})

  const commander = await service.ensureRoot({kind:'owner'},{operationId:'pc-ensure',workspaceId:'project',mode:'new',modelPolicy:'explicit',selection})
  await service.bindRoot({kind:'owner'},{operationId:'pc-bind',workspaceId:'project',slot:'project-commander',sessionId:commander.sessionId,expectedRevision:0})
  const asCommander = {kind:'session',sessionId:commander.sessionId,cwd:project.path,originalCwd:project.path,
    sourceBindingId:store.bySession(commander.sessionId).bindingId}

  // `inherit` adopts the caller's confirmed route, so a tool caller never needs the catalog.
  const role = await service.ensureRoot(asCommander,{operationId:'role-ensure',workspaceId:'project',mode:'new',modelPolicy:'inherit'})
  assert.equal(role.operation.state,'created')
  assert.equal(role.operation.modelState,'ready')
  assert.deepEqual(role.operation.selection,{...selection})
  assert.ok(sessions.has(role.sessionId))

  const bound = await service.bindRoot(asCommander,{operationId:'role-bind',workspaceId:'project',slot:'role:backend',sessionId:role.sessionId,expectedRevision:0})
  assert.equal(bound.binding.slot,'role:backend')
  assert.equal(bound.binding.modelState,'ready')

  // A project commander can inspect role:* bindings inside its own workspace (both list and by bindingId),
  // while role sessions remain restricted to their own binding only.
  const listed = await service.inspect(asCommander,{workspaceId:'project'})
  assert.ok(listed.bindings.some(row => row.bindingId === bound.binding.bindingId && row.slot === 'role:backend'))
  const inspectedRole = await service.inspect(asCommander,{bindingId:bound.binding.bindingId})
  assert.equal(inspectedRole.binding.sessionId,role.sessionId)

  // Escalation and cross-workspace minting stay closed.
  await assert.rejects(
    () => service.bindRoot(asCommander,{operationId:'pc-again',workspaceId:'project',slot:'project-commander',sessionId:role.sessionId,expectedRevision:0}),
    error => error.code === 'MANAGEMENT_FORBIDDEN',
  )
  await assert.rejects(
    () => service.ensureRoot(asCommander,{operationId:'other-ensure',workspaceId:'other',mode:'new',modelPolicy:'inherit'}),
    error => error.code === 'MANAGEMENT_FORBIDDEN',
  )
  await assert.rejects(
    () => service.bindRoot(asCommander,{operationId:'other-bind',workspaceId:'other',slot:'role:backend',sessionId:role.sessionId,expectedRevision:0}),
    error => ['MANAGEMENT_FORBIDDEN','WORKSPACE_FORBIDDEN'].includes(error.code),
  )
  // A role session itself may not mint anything or inspect the commander binding.
  const asRole = {kind:'session',sessionId:role.sessionId,cwd:project.path,originalCwd:project.path}
  await assert.rejects(
    () => service.inspect(asRole,{bindingId:asCommander.sourceBindingId}),
    error => error.code === 'READ_FORBIDDEN',
  )
  await assert.rejects(
    () => service.bindRoot(asRole,{operationId:'role-again',workspaceId:'project',slot:'role:tester',sessionId:role.sessionId,expectedRevision:0}),
    error => error.code === 'MANAGEMENT_FORBIDDEN',
  )
})
