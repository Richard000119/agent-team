import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRootSessionService} from '../src/session-root-service.js'
import {createSessionRootStore} from '../src/session-root-store.js'
import {rootError} from '../src/session-root-adapter.js'
import {createWorkspaceContextFactory} from '../src/workspace-context.js'

const owner = {kind:'owner'}
const selection = {provider:'p',model:'m',reasoningEffort:'high'}

// A blank session that the host has *created* but not yet written: only the first durable
// write (selectModel) makes it visible to inspect. This is what the real controller does,
// and it used to fail provisioning with SESSION_NOT_FOUND right after create.
test('ensureRoot accepts a session the host created but has not persisted yet',async t=>{
  const root = mkdtempSync(join(tmpdir(),'session-roots-'))
  const projectPath = join(root,'project'); mkdirSync(projectPath)
  mkdirSync(join(projectPath,'.agent-team-manager'))
  writeFileSync(join(projectPath,'.agent-team-manager','workspace.json'),'{}')
  writeFileSync(join(projectPath,'agent_team.py'),'# fixture')
  const workspaces = new Map([['project',{id:'project',path:projectPath,sessionIds:[]}]])
  const registry = {get:id=>workspaces.get(id),archivedSessionIds:[]}
  const pending = new Set(), sessions = new Map(), calls = {create:0,inspect:0,select:0}
  const host = {
    async create(input) {
      calls.create += 1
      pending.add(input.sessionId)
      return {sessionId:input.sessionId}
    },
    async inspect(id) {
      calls.inspect += 1
      if (!sessions.has(id)) throw rootError('session/not-found',404)
      return structuredClone(sessions.get(id))
    },
    async selectModel(input) {
      calls.select += 1
      if (!pending.has(input.sessionId)) throw rootError('session/not-found',404)
      const {sessionId,...selected} = input
      sessions.set(sessionId,{meta:{id:sessionId,cwd:projectPath},inheritedEventCount:0,events:[{type:'model/selection',data:selected}]})
      pending.delete(sessionId)
      workspaces.get('project').sessionIds.push(sessionId)
      return {selected}
    },
  }
  const store = createSessionRootStore({root})
  const lookup = name => ({sessionController:host,llm:{resolveCallConfig:async value=>value},agentDefaultModel:{currentSelection:()=>selection}})[name]
  const contexts = createWorkspaceContextFactory({registry,controlRoot:root,python:'fixture-python',lookup})
  const service = createRootSessionService({lookup,registry,store,authorizeWorkspace:(id,operation)=>contexts.resolveContext(id,operation)})
  t.after(()=>{store.close();rmSync(root,{recursive:true,force:true})})

  const ensured = await service.ensureRoot(owner,{operationId:'pc-ensure',workspaceId:'project',mode:'new',modelPolicy:'explicit',selection})
  assert.equal(ensured.operation.state,'created')
  assert.ok(ensured.sessionId)
  assert.equal(ensured.operation.modelState,'ready')
  assert.equal(calls.create,1)
  assert.equal(calls.select,1)

  const bound = await service.bindRoot(owner,{operationId:'pc-bind',workspaceId:'project',slot:'project-commander',sessionId:ensured.sessionId,expectedRevision:0})
  assert.equal(bound.binding.sessionId,ensured.sessionId)
  assert.equal(bound.binding.modelState,'ready')
})

test('a session the host never unblocks still fails the bind, not silently passes',async t=>{
  const root = mkdtempSync(join(tmpdir(),'session-roots-'))
  const projectPath = join(root,'project'); mkdirSync(projectPath)
  mkdirSync(join(projectPath,'.agent-team-manager'))
  writeFileSync(join(projectPath,'.agent-team-manager','workspace.json'),'{}')
  writeFileSync(join(projectPath,'agent_team.py'),'# fixture')
  const workspaces = new Map([['project',{id:'project',path:projectPath,sessionIds:[]}]])
  const registry = {get:id=>workspaces.get(id),archivedSessionIds:[]}
  const host = {
    async create(input) { return {sessionId:input.sessionId} },
    async inspect() { throw rootError('session/not-found',404) },
    async selectModel() { throw rootError('session/not-found',404) },
  }
  const store = createSessionRootStore({root})
  const lookup = name => ({sessionController:host,llm:{resolveCallConfig:async value=>value},agentDefaultModel:{currentSelection:()=>selection}})[name]
  const contexts = createWorkspaceContextFactory({registry,controlRoot:root,python:'fixture-python',lookup})
  const service = createRootSessionService({lookup,registry,store,authorizeWorkspace:(id,operation)=>contexts.resolveContext(id,operation)})
  t.after(()=>{store.close();rmSync(root,{recursive:true,force:true})})

  const ensured = await service.ensureRoot(owner,{operationId:'pc-ensure',workspaceId:'project',mode:'new',modelPolicy:'explicit',selection})
  assert.equal(ensured.operation.state,'created')
  assert.equal(ensured.operation.modelState,'model-required')
  await assert.rejects(
    () => service.bindRoot(owner,{operationId:'pc-bind',workspaceId:'project',slot:'project-commander',sessionId:ensured.sessionId,expectedRevision:0}),
    error => ['SESSION_NOT_FOUND','WORKSPACE_FORBIDDEN'].includes(error.code),
  )
})
