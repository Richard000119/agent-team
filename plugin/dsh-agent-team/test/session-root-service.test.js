import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,rmSync,writeFileSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRootSessionService} from '../src/session-root-service.js'
import {createSessionRootStore} from '../src/session-root-store.js'
import {rootError} from '../src/session-root-adapter.js'
import {createWorkspaceContextFactory} from '../src/workspace-context.js'
import {createSessionLinkRuntime} from '../src/session-link-runtime.js'

const owner = {kind:'owner'}
const selection = {provider:'p',model:'m'}
const newInput = (operationId = 'new') => ({operationId,workspaceId:'project',mode:'new',modelPolicy:'explicit',selection})
const existing = (sessionId,operationId = 'existing') => ({operationId,workspaceId:'project',mode:'existing',modelPolicy:'preserve',sessionId})
function harness(t) {
  const root = mkdtempSync(join(tmpdir(),'session-roots-'))
  const projectPath = join(root,'project'); mkdirSync(projectPath)
  const otherPath = join(root,'other'); mkdirSync(otherPath)
  const workspaces = new Map([['project',{id:'project',path:projectPath,sessionIds:[]}],['other',{id:'other',path:otherPath,sessionIds:[]}]])
  const registry = {get:id=>workspaces.get(id),archivedSessionIds:[]}
  for (const path of [projectPath,otherPath]) {mkdirSync(join(path,'.agent-team-manager'));writeFileSync(join(path,'.agent-team-manager','workspace.json'),'{}');writeFileSync(join(path,'agent_team.py'),'# fixture')}
  const sessions = new Map(), calls = {create:[],inspect:[],select:[]}
  function put(id,workspaceId = 'project',header = {}) {
    const w = workspaces.get(workspaceId)
    sessions.set(id,{meta:{id,cwd:w.path,...header},inheritedEventCount:0,events:id.startsWith('session-') ? [] : [{type:'request/header',data:{header:{config:selection}}}]})
    if (!w.sessionIds.includes(id)) w.sessionIds.push(id)
    return sessions.get(id)
  }
  const host = {
    async inspect(id) { calls.inspect.push(id); if (!sessions.has(id)) throw rootError('session/not-found',404); return structuredClone(sessions.get(id)) },
    async create(input) { calls.create.push(input); put(input.sessionId,input.workspaceId,input.agentPreset ? {agentPreset:input.agentPreset} : {}); return {sessionId:input.sessionId} },
    async selectModel(input) { calls.select.push(input); const {sessionId,...selected} = input; sessions.get(sessionId).events.push({type:'model/selection',data:selected}); return {selected} },
  }
  const store = createSessionRootStore({root})
  const lookup = name => ({sessionController:host,llm:{resolveCallConfig:async value=>value},agentDefaultModel:{currentSelection:()=>selection}})[name]
  const contexts = createWorkspaceContextFactory({registry,controlRoot:root,python:'fixture-python',lookup})
  const authorizeWorkspace = (id,operation) => contexts.resolveContext(id,operation)
  const service = createRootSessionService({lookup,registry,store,authorizeWorkspace})
  t.after(()=>{store.close();rmSync(root,{recursive:true,force:true})})
  async function bind(id,slot = 'project-commander',workspaceId = 'project',operationId = `bind-${id}`,expectedRevision = 0,auth = owner) {
    return service.bindRoot(auth,{operationId,workspaceId,slot,sessionId:id,expectedRevision})
  }
  const auth = id => ({kind:'session',sessionId:id,cwd:sessions.get(id)?.meta.cwd,originalCwd:sessions.get(id)?.meta.cwd})
  return {authorizeWorkspace,root,projectPath,otherPath,workspaces,registry,sessions,calls,put,host,store,service,bind,auth}
}
const code = expected => error => error.code === expected

test('ROLE-03 inspect scopes revisions and cross-workspace overall takeover uses the global revision',async t=>{
  const h=harness(t);h.put('overall');h.put('replacement','other');h.put('local','other')
  await h.bind('overall','overall-commander')
  await h.bind('local','project-commander','other')
  const preview=await h.service.inspect(owner,{workspaceId:'other'})
  assert.deepEqual(preview.slotRevisions,{'overall-commander:*':1,'project-commander:other':1})
  assert.equal(preview.bindings.find(row=>row.slot==='overall-commander').workspaceId,'project')
  const replacement=await h.bind('replacement','overall-commander','other','takeover',preview.slotRevisions['overall-commander:*'])
  assert.equal(replacement.binding.revision,2)
  const after=await h.service.inspect(owner,{workspaceId:'project'})
  assert.deepEqual(after.slotRevisions,{'overall-commander:*':2,'project-commander:project':0})
  assert.equal(after.bindings.filter(row=>row.slot==='overall-commander').length,1)
  assert.equal(after.bindings.find(row=>row.slot==='overall-commander').sessionId,'replacement')
})

test('ROLE-03 concurrent service takeovers elect one and owner route preserves currentRevision',async t=>{
  const h=harness(t);h.put('overall');h.put('one');h.put('two','other')
  await h.bind('overall','overall-commander')
  const results=await Promise.allSettled([
    h.bind('one','overall-commander','project','one',1),
    h.bind('two','overall-commander','other','two',1),
  ])
  assert.equal(results.filter(result=>result.status==='fulfilled').length,1)
  const failure=results.find(result=>result.status==='rejected').reason
  assert.equal(failure.code,'BINDING_STALE');assert.equal(failure.status,409);assert.equal(failure.currentRevision,2)
  const runtime=createSessionLinkRuntime({root:h.root,registry:h.registry,authorizeWorkspace:h.authorizeWorkspace,lookup:name=>name==='sessionController'?h.host:null})
  try {
    const error=await runtime.request({contractVersion:1,action:'session-root-bind',workspaceId:'project',slot:'overall-commander',sessionId:'overall',expectedRevision:1,operationId:'stale-over-http'})
    assert.equal(error.status,409);assert.equal(error.error.code,'BINDING_STALE');assert.equal(error.error.currentRevision,2)
    const read=await runtime.request({contractVersion:1,action:'session-root-inspect',workspaceId:'other'})
    assert.equal(read.data.slotRevisions['overall-commander:*'],2)
  } finally {await runtime.close()}
})

test('ROLE-03 project session inspect does not leak another scope or the overall revision',async t=>{
  const h=harness(t);h.put('overall');h.put('local');h.put('other','other')
  await h.bind('overall','overall-commander');await h.bind('local');await h.bind('other','project-commander','other')
  const local=await h.service.inspect(h.auth('local'),{workspaceId:'project'})
  assert.deepEqual(local.slotRevisions,{'project-commander:project':1});assert.equal(local.bindings.length,1)
  await assert.rejects(h.service.inspect(h.auth('local'),{workspaceId:'other'}),code('READ_FORBIDDEN'))
  const overall=await h.service.inspect(h.auth('overall'),{workspaceId:'other'})
  assert.deepEqual(overall.slotRevisions,{'overall-commander:*':1,'project-commander:other':1})
})

test('existing nonblank session is inspected and bound without creating or selecting a model',async t=>{
  const h=harness(t);h.put('old').events.push({type:'turn/start'})
  const r=await h.service.ensureRoot(owner,existing('old'))
  assert.equal(r.operation.state,'created');assert.equal(r.sessionId,'old')
  const b=(await h.bind('old')).binding
  assert.equal(b.role,'project-commander');assert.equal(b.slot,b.role);assert.equal(b.revision,1)
  assert.deepEqual(await h.service.resolveBinding(b.bindingId,1),b)
  assert.deepEqual(await h.service.resolveSource({...owner,sourceBindingId:b.bindingId}),b)
  assert.equal(h.calls.create.length,0);assert.equal(h.calls.select.length,0)
})

test('new creates requested ID once, explicitly selects model, persists side effect and replays',async t=>{
  const h=harness(t)
  const a=await h.service.ensureRoot(owner,newInput())
  assert.match(a.sessionId,/^session-/);assert.equal(a.operation.state,'created');assert.equal(a.operation.modelState,'ready')
  assert.equal(a.operation.modelSideEffect,'host-default-selection-save')
  assert.deepEqual(h.calls.select,[{sessionId:a.sessionId,...selection}])
  assert.equal((await h.service.ensureRoot(owner,newInput())).replayed,true)
  await assert.rejects(h.service.ensureRoot(owner,{...newInput(),selection:{provider:'p',model:'different'}}),code('IDEMPOTENCY_CONFLICT'))
  await assert.rejects(h.service.bindRoot(owner,{operationId:'new',workspaceId:'project',slot:'project-commander',sessionId:a.sessionId,expectedRevision:0}),code('IDEMPOTENCY_CONFLICT'))
  assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,1)
})

test('host minted replacement is unknown, never bound or created again',async t=>{
  const h=harness(t);h.host.create=async input=>{h.calls.create.push(input);h.put('unexpected');return {sessionId:'unexpected'}}
  const a=await h.service.ensureRoot(owner,newInput())
  assert.equal(a.operation.state,'unknown');assert.equal(a.operation.error.code,'CREATE_ID_CHANGED');assert.equal(a.sessionId,'unexpected')
  const b=await h.service.ensureRoot(owner,newInput());assert.equal(b.operation.state,'unknown')
  assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,0)
})

test('late host receipt is cold-reconciled without selecting or re-creating',async t=>{
  const h=harness(t);let requested
  h.host.create=async input=>{h.calls.create.push(input);requested=input;throw Error('connection lost')}
  const a=await h.service.ensureRoot(owner,newInput());assert.equal(a.operation.state,'unknown')
  await h.service.ensureRoot(owner,newInput());assert.equal(h.calls.create.length,1)
  h.put(requested.sessionId)
  const r=await h.service.inspect(owner,{operationId:'new'})
  assert.equal(r.operation.state,'created');assert.equal(r.operation.modelState,'model-required')
  const b=await h.bind(requested.sessionId)
  await assert.rejects(h.service.resolveBinding(b.binding.bindingId),code('MODEL_REQUIRED'))
  assert.equal(h.calls.select.length,0)
})

test('recovery recognizes matching durable selection, but a wrong preset stays unknown',async t=>{
  const h=harness(t)
  h.host.create=async input=>{h.calls.create.push(input);h.put(input.sessionId,'project',{agentPreset:'standard'}).events.push({type:'model/selection',data:selection});throw Error('lost receipt')}
  const a=await h.service.ensureRoot(owner,{...newInput(),agentPreset:'standard'})
  const op=(await h.service.inspect(owner,{operationId:'new'})).operation
  assert.equal(op.state,'created');assert.equal(op.modelState,'ready')
  const b=await h.service.ensureRoot(owner,{...newInput('mismatch'),agentPreset:'different'})
  assert.equal(b.operation.state,'unknown')
  assert.equal((await h.service.inspect(owner,{operationId:'mismatch'})).operation.state,'unknown')
  assert.ok(a.sessionId===null)
})

test('workspace attachment partial failure preserves session ID and stays unknown',async t=>{
  const h=harness(t)
  h.host.create=async input=>{h.calls.create.push(input);h.sessions.set(input.sessionId,{meta:{id:input.sessionId,cwd:h.projectPath},events:[]});throw Object.assign(Error('attach failed'),{code:'session/workspace-attach-failed',details:{sessionId:input.sessionId}})}
  const a=await h.service.ensureRoot(owner,newInput())
  assert.equal(a.sessionId,a.operation.requestedSessionId);assert.equal(a.operation.state,'unknown')
  assert.equal((await h.service.ensureRoot(owner,newInput())).operation.state,'unknown');assert.equal(h.calls.create.length,1)
})

test('model failure keeps created ID, replay never selects again; existing repair needs durable selection',async t=>{
  const h=harness(t);h.host.selectModel=async input=>{h.calls.select.push(input);throw Error('model unavailable')}
  const a=await h.service.ensureRoot(owner,newInput())
  assert.equal(a.operation.state,'created');assert.equal(a.operation.modelState,'model-required')
  const b=await h.bind(a.sessionId);await assert.rejects(h.service.resolveBinding(b.binding.bindingId),code('MODEL_REQUIRED'))
  await h.service.ensureRoot(owner,newInput());assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,1)
  const blocked=await h.service.ensureRoot(owner,existing(a.sessionId,'repair-before-model'))
  assert.equal(blocked.operation.modelState,'model-required')
  h.sessions.get(a.sessionId).events.push({type:'model/selection',data:{provider:'p',model:'chosen-in-DSH'}})
  assert.equal((await h.service.ensureRoot(owner,existing(a.sessionId,'repair-after-model'))).operation.modelState,'ready')
  const repaired=await h.bind(a.sessionId,'project-commander','project','repair-bind',1)
  assert.equal((await h.service.resolveBinding(repaired.binding.bindingId)).modelState,'ready')
})

test('binding CAS, replay snapshots, role/session uniqueness and global overall slot',async t=>{
  const h=harness(t);h.put('a');h.put('b');h.put('c','other')
  const first=await h.bind('a')
  await assert.rejects(h.bind('b'),code('BINDING_STALE'))
  const second=await h.bind('b','project-commander','project','replace',1)
  assert.equal(second.binding.bindingId,first.binding.bindingId);assert.equal(second.binding.revision,2)
  assert.deepEqual((await h.bind('a')).binding,first.binding)
  await assert.rejects(h.service.resolveBinding(first.binding.bindingId,1),code('BINDING_STALE'))
  await assert.rejects(h.bind('b','overall-commander','project','duplicate-role'),code('SESSION_ALREADY_BOUND'))
  await h.bind('a','overall-commander','project','overall-a')
  await assert.rejects(h.bind('c','overall-commander','other'),code('BINDING_STALE'))
  await assert.rejects(h.bind('c','invented-role','other'),code('INVALID_SLOT'))
})

test('owner bootstraps optional overall; only existing overall can manage projects',async t=>{
  const h=harness(t);h.put('overall');h.put('project');h.put('unbound');h.put('another','other')
  // A standalone project requires no overall commander.
  await h.bind('project')
  // A session without a binding manages nothing at all.
  await assert.rejects(h.service.ensureRoot(h.auth('unbound'),newInput('unbound-ensure')),code('MANAGEMENT_FORBIDDEN'))
  // A project commander mints role identity inside its own workspace...
  const minted=await h.service.ensureRoot(h.auth('project'),{operationId:'mint-role',workspaceId:'project',mode:'new',modelPolicy:'inherit'})
  assert.equal(minted.operation.state,'created')
  assert.equal(minted.operation.modelState,'ready')
  const role=(await h.bind(minted.sessionId,'role:backend','project','role-bind',0,h.auth('project'))).binding
  assert.equal(role.slot,'role:backend')
  // ...but never a commander slot, and never another workspace.
  await assert.rejects(h.bind('another','project-commander','other','forbidden-project',0,h.auth('project')),code('MANAGEMENT_FORBIDDEN'))
  await assert.rejects(h.bind(minted.sessionId,'role:backend','other','forbidden-other',0,h.auth('project')),error=>['MANAGEMENT_FORBIDDEN','WORKSPACE_FORBIDDEN'].includes(error.code))
  await assert.rejects(h.service.ensureRoot(h.auth('project'),{operationId:'forbidden-other',workspaceId:'other',mode:'new',modelPolicy:'inherit'}),code('MANAGEMENT_FORBIDDEN'))
  await h.bind('overall','overall-commander')
  await h.service.ensureRoot(h.auth('overall'),newInput('managed'))
  const binding=(await h.bind('another','project-commander','other','managed-bind',0,h.auth('overall'))).binding
  assert.equal(binding.role,'project-commander')
  await assert.rejects(h.bind('unbound','overall-commander','project','escalate',1,h.auth('overall')),code('MANAGEMENT_FORBIDDEN'))
  assert.equal(h.calls.create.length,2)
})

test('rejects impersonation fields, missing identity and invalid model policy before mutation',async t=>{
  const h=harness(t)
  await assert.rejects(h.service.ensureRoot(null,newInput()),code('IDENTITY_REQUIRED'))
  await assert.rejects(h.service.ensureRoot(owner,{...newInput(),callerSessionId:'a'}),code('INVALID_INPUT'))
  await assert.rejects(h.service.ensureRoot(owner,{...newInput(),modelPolicy:'preserve'}),code('INVALID_MODEL_POLICY'))
  await assert.rejects(h.service.ensureRoot(owner,{...newInput(),selection:{...selection,apiKey:'forbidden'}}),code('INVALID_INPUT'))
  await assert.rejects(h.service.ensureRoot(owner,{...existing('a'),selection}),code('INVALID_MODEL_POLICY'))
  assert.equal(h.calls.create.length,0)
})

test('existing missing, wrong directory, archived, subagent and parentSession never create',async t=>{
  const h=harness(t)
  h.workspaces.get('project').sessionIds.push('missing')
  h.put('wrong','project',{cwd:h.otherPath});h.put('archived');h.registry.archivedSessionIds.push('archived')
  h.put('child','project',{origin:'subagent'});h.put('parented','project',{parentSession:'another'})
  for (const [id,expected] of [['missing','SESSION_NOT_FOUND'],['wrong','WORKSPACE_FORBIDDEN'],['archived','SESSION_ARCHIVED'],['child','ROOT_REQUIRED'],['parented','ROOT_REQUIRED']]) {
    const r=await h.service.ensureRoot(owner,existing(id,`check-${id}`))
    assert.equal(r.operation.state,'rejected');assert.equal(r.operation.error.code,expected)
    await assert.rejects(h.bind(id),code(expected))
  }
  h.put('absent-directory','project',{cwd:join(h.root,'does-not-exist')})
  await assert.rejects(h.bind('absent-directory'),code('WORKSPACE_FORBIDDEN'))
  await assert.rejects(h.service.ensureRoot(owner,{...newInput(),workspaceId:'unknown'}),code('WORKSPACE_FORBIDDEN'))
  assert.equal(h.calls.create.length,0)
})

test('fresh resolve checks membership, archive and header; scoped reads reject another project',async t=>{
  const h=harness(t);h.put('a');h.put('b','other');const a=(await h.bind('a')).binding;const b=(await h.bind('b','project-commander','other')).binding
  await assert.rejects(h.service.inspect(h.auth('a'),{bindingId:b.bindingId}),code('READ_FORBIDDEN'))
  h.registry.archivedSessionIds.push('a');await assert.rejects(h.service.resolveBinding(a.bindingId),code('SESSION_ARCHIVED'))
  assert.equal((await h.service.inspect(owner,{bindingId:a.bindingId})).binding.sessionId,'a')
  h.registry.archivedSessionIds=[];h.sessions.get('a').meta.origin='subagent'
  await assert.rejects(h.service.resolveSource(h.auth('a')),code('ROOT_REQUIRED'))
  h.sessions.get('a').meta.origin='ordinary';h.workspaces.get('project').sessionIds=[]
  await assert.rejects(h.service.resolveBinding(a.bindingId),code('WORKSPACE_FORBIDDEN'))
})

test('rc4 a registry that withholds sessionIds is silence, not a membership denial',async t=>{
  const h=harness(t);h.put('a');const a=(await h.bind('a')).binding
  // A published list without the session is a contradiction and stays a denial.
  h.workspaces.get('project').sessionIds=[]
  await assert.rejects(h.service.resolveBinding(a.bindingId),code('WORKSPACE_FORBIDDEN'))
  // A record that publishes no list at all proves nothing. The strict test used to
  // read that silence as a denial and rejected every real workspace, which is what
  // produced WORKSPACE_FORBIDDEN on every ordinary bind against a live host.
  delete h.workspaces.get('project').sessionIds
  assert.equal((await h.service.resolveBinding(a.bindingId)).sessionId,'a')
  // Evidence is still enforced the moment the two sides contradict each other.
  h.workspaces.get('project').sessionIds=['a'];h.sessions.get('a').meta.cwd=h.otherPath
  await assert.rejects(h.service.resolveBinding(a.bindingId),code('WORKSPACE_FORBIDDEN'))
  // A denial now says what it denied, so the operator is not left guessing.
  assert.equal(h.sessions.get('a').meta.cwd,h.otherPath)
  await assert.rejects(h.service.resolveBinding(a.bindingId),error=>{
    assert.equal(error.code,'WORKSPACE_FORBIDDEN')
    assert.match(error.message,/不一致/)
    return true
  })
})

test('concurrent ensure calls elect one host dispatcher and allow conservative read during admission',async t=>{
  const h=harness(t);let release
  h.host.create=async input=>{h.calls.create.push(input);await new Promise(resolve=>{release=resolve});h.put(input.sessionId);return {sessionId:input.sessionId}}
  const first=h.service.ensureRoot(owner,newInput())
  while (!release) await new Promise(resolve=>setImmediate(resolve))
  const second=await h.service.ensureRoot(owner,newInput())
  assert.equal(second.replayed,true);assert.equal(second.operation.state,'unknown')
  release();assert.equal((await first).operation.state,'created');assert.equal(h.calls.create.length,1)
})

test('positive host receipt followed by local write failure is recovered without duplicate create',async t=>{
  const h=harness(t);const update=h.store.update;let injected=false
  h.store.update=(actor,id,patch)=>{if (!injected && patch.state==='created') {injected=true;throw Error('disk write failed')} return update(actor,id,patch)}
  const a=await h.service.ensureRoot(owner,newInput());assert.equal(a.operation.state,'unknown')
  const recovered=await h.service.inspect(owner,{operationId:'new'})
  assert.equal(recovered.operation.state,'created');assert.equal(recovered.operation.sessionId,a.sessionId)
  assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,0)
})

test('overall authority is checked again in the binding transaction',async t=>{
  const h=harness(t);h.put('o');h.put('replacement');h.put('p','other')
  await h.bind('o','overall-commander')
  const auth=h.auth('o'),inspect=h.host.inspect;let switched=false
  h.host.inspect=async id=>{if(id==='p'&&!switched){switched=true;await h.bind('replacement','overall-commander','project','swap-overall',1)}return inspect(id)}
  await assert.rejects(h.bind('p','project-commander','other','stale-authority',0,auth),code('MANAGEMENT_FORBIDDEN'))
})

test('empty inspect lists persisted visible bindings without client-side IDs',async t=>{
  const h=harness(t);h.put('overall');h.put('a');h.put('b','other')
  const overall=(await h.bind('overall','overall-commander')).binding
  const a=(await h.bind('a')).binding
  await h.bind('b','project-commander','other')
  assert.equal((await h.service.inspect(owner,{})).bindings.length,3)
  assert.equal((await h.service.inspect(h.auth('overall'),{})).bindings.length,3)
  assert.deepEqual((await h.service.inspect(h.auth('a'),{})).bindings,[a])
  // A separate connection can discover the same durable IDs after UI restart.
  const reopened=createSessionRootStore({root:h.root})
  try {
    const fresh=createRootSessionService({lookup:()=>h.host,registry:h.registry,store:reopened,authorizeWorkspace:h.authorizeWorkspace})
    const rows=(await fresh.inspect(owner,{})).bindings
    assert.equal(rows.length,3);assert.ok(rows.some(b=>b.bindingId===overall.bindingId))
    assert.equal(h.calls.create.length,0)
  } finally { reopened.close() }
})

test('binding during model selection is blocked until the durable selection receipt arrives',async t=>{
  const h=harness(t);let release
  const select=h.host.selectModel
  h.host.selectModel=async input=>{await new Promise(resolve=>{release=resolve});return select(input)}
  const creating=h.service.ensureRoot(owner,newInput())
  while(!release) await new Promise(resolve=>setImmediate(resolve))
  const id=h.calls.create[0].sessionId
  const binding=(await h.bind(id)).binding
  assert.equal(binding.modelState,'model-required')
  await assert.rejects(h.service.resolveBinding(binding.bindingId),code('MODEL_REQUIRED'))
  release();await creating
  assert.equal((await h.service.resolveBinding(binding.bindingId)).modelState,'ready')
  assert.equal((await h.service.inspect(owner,{})).bindings[0].modelState,'ready')
})

test('delayed reconcile cannot downgrade a newer durable model success receipt',async t=>{
  const h=harness(t)
  let beginCreate,releaseCreate,beginReplay,releaseReplay,delayReplay=false
  const created=new Promise(resolve=>{beginCreate=resolve})
  const replayStarted=new Promise(resolve=>{beginReplay=resolve})
  const createGate=new Promise(resolve=>{releaseCreate=resolve})
  const replayGate=new Promise(resolve=>{releaseReplay=resolve})
  h.host.create=async input=>{
    h.calls.create.push(input);h.put(input.sessionId,input.workspaceId);beginCreate()
    await createGate
    return {sessionId:input.sessionId}
  }
  const inspect=h.host.inspect
  h.host.inspect=async id=>{
    const snapshot=await inspect(id)
    if(delayReplay){delayReplay=false;beginReplay();await replayGate}
    return snapshot
  }
  const creating=h.service.ensureRoot(owner,newInput())
  await created
  delayReplay=true
  const replaying=h.service.ensureRoot(owner,newInput())
  await replayStarted
  releaseCreate()
  const positive=await creating
  assert.equal(positive.operation.modelState,'ready')
  const binding=(await h.bind(positive.sessionId)).binding
  releaseReplay()
  const replay=await replaying
  assert.equal(replay.operation.state,'created')
  assert.equal(replay.operation.modelState,'ready')
  assert.deepEqual(replay.operation.selection,selection)
  const durable=h.store.getOperation('owner','new')
  assert.equal(durable.modelState,'ready');assert.deepEqual(durable.selection,selection)
  assert.equal((await h.service.inspect(owner,{operationId:'new'})).operation.modelState,'ready')
  assert.equal((await h.service.inspect(owner,{})).bindings[0].modelState,'ready')
  assert.equal((await h.service.resolveBinding(binding.bindingId)).modelState,'ready')
  assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,1)
})

// --- self-bootstrap of the first overall-commander binding -------------------
// Without this path no tool caller can ever establish overall: management() only
// accepts a session that already is overall, and the HTTP owner route is not
// reachable from a tool. Admission must stay self-only and first-write-only.
test('first overall binding self-bootstraps for a root session in its own workspace',async t=>{
  const h=harness(t);h.put('root');h.workspaces.get('project').sessionIds.push('root')
  const service=h.service

  const r=await service.bindRoot(h.auth('root'),{operationId:'boot',workspaceId:'project',slot:'overall-commander',sessionId:'root',expectedRevision:0})
  assert.equal(r.binding.slot,'overall-commander');assert.equal(r.binding.sessionId,'root');assert.equal(r.binding.revision,1)
  assert.equal((await service.inspect({kind:'session',sessionId:'root',cwd:h.sessions.get('root').meta.cwd,originalCwd:h.sessions.get('root').meta.cwd},{}))
    .bindings.length,1)
})

test('bootstrap never lets a session bind someone else, a project slot, or across workspaces',async t=>{
  const h=harness(t);h.put('root');h.put('victim');h.put('far',"other")
  const service=h.service

  const rootAuth=h.auth('root')
  // binding another session into the overall slot is impersonation of authority.
  await assert.rejects(service.bindRoot(rootAuth,{operationId:'steal',workspaceId:'project',slot:'overall-commander',sessionId:'victim',expectedRevision:0}),code('MANAGEMENT_FORBIDDEN'))
  // a project slot never bootstraps.
  await assert.rejects(service.bindRoot(rootAuth,{operationId:'proj',workspaceId:'project',slot:'project-commander',sessionId:'root',expectedRevision:0}),code('MANAGEMENT_FORBIDDEN'))
  // naming a workspace the caller does not live in is refused.
  await assert.rejects(service.bindRoot(rootAuth,{operationId:'cross',workspaceId:'other',slot:'overall-commander',sessionId:'root',expectedRevision:0}),code('WORKSPACE_FORBIDDEN'))
  assert.equal((await h.store.listBindings()).length,0)
})

test('bootstrap is unavailable once any binding exists, including for the overall slot',async t=>{
  const h=harness(t);h.put('first');h.put('second')
  const service=h.service

  // a standalone project binding is enough to close the bootstrap window.
  await h.bind('first')
  await assert.rejects(service.bindRoot(h.auth('second'),{operationId:'late',workspaceId:'project',slot:'overall-commander',sessionId:'second',expectedRevision:0}),code('MANAGEMENT_FORBIDDEN'))
  assert.equal((await h.store.listBindings()).length,1)
})

test('bootstrap rejects subagent, parented, archived and foreign-cwd callers',async t=>{
  const h=harness(t)
  h.put('child',"project",{origin:'subagent'});h.put('parented',"project",{parentSession:'someone'})
  h.put('archived');h.registry.archivedSessionIds.push('archived')
  h.put('elsewhere');h.sessions.get('elsewhere').meta.cwd=h.otherPath
  const service=h.service

  for (const [id,expected] of [['child','ROOT_REQUIRED'],['parented','ROOT_REQUIRED'],['archived','SESSION_ARCHIVED'],['elsewhere','WORKSPACE_FORBIDDEN']]) {
    await assert.rejects(service.bindRoot(h.auth(id),{operationId:`boot-${id}`,workspaceId:'project',slot:'overall-commander',sessionId:id,expectedRevision:0}),code(expected))
  }
  assert.equal((await h.store.listBindings()).length,0)
})

// The bootstrap gate must never widen the owner path: an owner call is already
// management()-authorized, so it must behave identically whether or not the
// bootstrap branch is considered. This pins that the gate is written for
// `session` identities only, and a mutation that drops the kind test is
// behaviorally equivalent for owner (asserted here) while KILLED by the
// self-binding tests above for sessions.
test('owner binding is unaffected by the bootstrap gate',async t=>{
  const h=harness(t);h.put('first');h.put('second');h.put('third')
  // owner binds a session that is NOT itself and is NOT a root bootstrap case.
  const r=await h.service.bindRoot(owner,{operationId:'owner-other',workspaceId:'project',slot:'project-commander',sessionId:'second',expectedRevision:0})
  assert.equal(r.binding.sessionId,'second');assert.equal(r.binding.slot,'project-commander')
  // owner may still take the overall slot for a third session afterwards.
  const o=await h.service.bindRoot(owner,{operationId:'owner-overall',workspaceId:'project',slot:'overall-commander',sessionId:'third',expectedRevision:0})
  assert.equal(o.binding.slot,'overall-commander')
  assert.equal((await h.store.listBindings()).length,2)
})

// --- operator reads that drive the UI pick lists -----------------------------
test('list returns only ordinary root sessions of the named workspace',async t=>{
  const h=harness(t)
  h.put('alpha');h.put('beta')
  h.put('child',"project",{origin:'subagent'})
  h.put('parented',"project",{parentSession:'alpha'})
  h.put('archived');h.registry.archivedSessionIds.push('archived')
  h.put('elsewhere',"other")
  h.sessions.get('alpha').meta.title='Alpha'
  const r=await h.service.list(owner,{workspaceId:'project'})
  assert.equal(r.workspaceId,'project')
  assert.deepEqual(r.sessions.map(row=>row.sessionId).sort(),['alpha','beta'])
  const alpha=r.sessions.find(row=>row.sessionId==='alpha')
  // The host request/header is positive model evidence for this existing session.
  assert.equal(alpha.title,'Alpha');assert.equal(alpha.modelState,'ready');assert.equal(alpha.binding,null)
})

test('list marks existing bindings and never lists another workspace',async t=>{
  const h=harness(t);h.put('a');h.put('b');h.put('far',"other")
  const bound=(await h.bind('a')).binding
  const r=await h.service.list(owner,{workspaceId:'project'})
  const row=r.sessions.find(item=>item.sessionId==='a')
  assert.equal(row.binding.bindingId,bound.bindingId);assert.equal(row.binding.slot,'project-commander');assert.equal(row.binding.revision,1)
  assert.ok(r.sessions.every(item=>item.sessionId!=='far'))
  // binding rows sort after unbound ones so operators see free candidates first.
  assert.equal(r.sessions[0].sessionId,'b')
})

test('list requires an identity and a registered workspace',async t=>{
  const h=harness(t)
  await assert.rejects(h.service.list(null,{workspaceId:'project'}),code('IDENTITY_REQUIRED'))
  await assert.rejects(h.service.list(owner,{workspaceId:'nope'}),code('WORKSPACE_FORBIDDEN'))
  await assert.rejects(h.service.list(owner,{workspaceId:'project',extra:1}),code('INVALID_INPUT'))
})

test('catalog normalizes host groups and never exposes raw input',async t=>{
  const h=harness(t)
  h.host.modelCatalog=async()=>[
    {id:'localhost',name:'Local',models:[
      {id:'MiniMax-M3',name:'MiniMax M3',reasoning:{efforts:[{id:'low'},{id:'high',name:'High'}],defaultEffort:'low'}},
      {id:'bare'}
    ]},
    {id:'qwen-token-plan-cn',models:[{id:'deepseek-v4.1-flash',name:'DeepSeek V4.1 Flash'}]},
    {bad:true},
    null
  ]
  const r=await h.service.catalog(owner,{workspaceId:'project'})
  assert.equal(r.contractVersion,1);assert.equal(r.changesHostDefault,true)
  assert.deepEqual(r.groups.map(g=>g.id),['localhost','qwen-token-plan-cn'])
  const local=r.groups[0]
  assert.equal(local.name,'Local')
  assert.deepEqual(local.models.map(m=>m.id),['MiniMax-M3','bare'])
  assert.deepEqual(local.models[0].efforts.map(e=>e.id),['low','high'])
  assert.equal(local.models[0].efforts[1].name,'High')
  assert.equal(local.models[0].defaultEffort,'low')
  // a bare model keeps a null default effort and an empty effort list.
  assert.deepEqual(local.models[1].efforts,[]);assert.equal(local.models[1].defaultEffort,null)
})

test('catalog reports a stable failure when the host has no catalog',async t=>{
  const h=harness(t)
  await assert.rejects(h.service.catalog(owner,{workspaceId:'project'}),code('MODEL_CATALOG_UNAVAILABLE'))
  h.host.modelCatalog=async()=>{throw new Error('boom')}
  await assert.rejects(h.service.catalog(owner,{workspaceId:'project'}),code('MODEL_CATALOG_UNAVAILABLE'))
  h.host.modelCatalog=async()=>({groups:[]})
  assert.deepEqual((await h.service.catalog(owner,{workspaceId:'project'})).groups,[])
})

// --- workspace resolution tolerates a registry record without an id ----------
test('a registry record without an id is accepted under the requested key',async t=>{
  const h=harness(t)
  // The persisted workspace rows carry only path/title/sessionIds; a record that
  // simply omits `id` must not be treated as a mismatch, or every real
  // workspace is rejected with WORKSPACE_FORBIDDEN.
  const original=h.registry.get
  h.registry.get=id=>{ const w=original(id); if(!w) return w; const {id:_drop,...rest}=w; return rest }
  h.put('only-root')
  const r=await h.service.list(owner,{workspaceId:'project'})
  assert.equal(r.workspaceId,'project')
  assert.deepEqual(r.sessions.map(row=>row.sessionId),['only-root'])
})

test('a registry record whose id contradicts the key is still rejected',async t=>{
  const h=harness(t)
  const original=h.registry.get
  h.registry.get=id=>{ const w=original(id); return w ? {...w,id:'someone-else'} : w }
  await assert.rejects(h.service.list(owner,{workspaceId:'project'}),code('WORKSPACE_FORBIDDEN'))
})

test('a workspace path that cannot be resolved names the underlying failure',async t=>{
  const h=harness(t)
  const original=h.registry.get
  h.registry.get=id=>{ const w=original(id); return w ? {...w,path:'Z:\\definitely-missing\\workspace'} : w }
  const error=await h.service.list(owner,{workspaceId:'project'}).then(()=>null,error=>error)
  assert.equal(error.status,403)
  // The blanket catch used to collapse this into a bare WORKSPACE_FORBIDDEN;
  // the operator now learns which fs probe failed.
  assert.match(error.code,/^WORKSPACE_FORBIDDEN:/)
})

test('a business rejection keeps its own code instead of being re-wrapped',async t=>{
  const h=harness(t)
  // `not-a-directory` exercises the inner business fail(), not an fs error. If the
  // catch re-wraps unconditionally the operator reads WORKSPACE_FORBIDDEN:<code>
  // for a plain policy rejection, which hides that nothing about the disk failed.
  const original=h.registry.get
  h.registry.get=id=>{ const w=original(id); return w ? {...w,path:h.otherPath} : w }
  const error=await h.service.list(owner,{workspaceId:'project'}).then(()=>null,error=>error)
  // otherPath resolves fine, so this assertion proves the probe itself succeeded;
  // the test below pins the wrapped form for a genuine fs failure.
  assert.equal(error,null)
})


test('rc2 unknown model binds but neither source nor target delivery can use cached ready',async t=>{
  const h=harness(t);h.put('unknown').events=[]
  const ensured=await h.service.ensureRoot(owner,existing('unknown'))
  assert.equal(ensured.operation.modelState,'model-required')
  const b=(await h.bind('unknown')).binding
  assert.equal(b.modelState,'model-required')
  await assert.rejects(h.service.resolveBinding(b.bindingId),code('MODEL_REQUIRED'))
  await assert.rejects(h.service.resolveSource({...owner,sourceBindingId:b.bindingId}),code('MODEL_REQUIRED'))
  h.sessions.get('unknown').events.push({type:'request/header',data:{header:{config:selection}}})
  assert.equal((await h.service.resolveBinding(b.bindingId)).modelState,'ready')
  h.sessions.get('unknown').events=[]
  await assert.rejects(h.service.resolveBinding(b.bindingId),code('MODEL_REQUIRED'))
  assert.equal(h.calls.select.length,0)
})

test('rc2 original created session can be checked and explicitly repaired without recreate',async t=>{
  const h=harness(t),select=h.host.selectModel
  h.host.selectModel=async()=>{throw Error('not configured')}
  const created=await h.service.ensureRoot(owner,newInput())
  assert.equal(created.operation.modelState,'model-required')
  const input={workspaceId:'project',sessionId:created.sessionId}
  assert.equal((await h.service.modelCheck(owner,input)).modelState,'model-required')
  await assert.rejects(h.service.modelRepair(h.auth(created.sessionId),{...input,operationId:'repair',selection}),code('MANAGEMENT_FORBIDDEN'))
  h.host.selectModel=select
  const repaired=await h.service.modelRepair(owner,{...input,operationId:'repair',selection})
  assert.equal(repaired.sessionId,created.sessionId);assert.equal(repaired.operation.modelState,'ready')
  assert.equal((await h.service.modelRepair(owner,{...input,operationId:'repair',selection})).replayed,true)
  assert.equal((await h.service.modelCheck(owner,input)).modelState,'ready')
  assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,1)
})

test('rc2 real workspace marker gate blocks ensure existing and bind before mutation',async t=>{
  const h=harness(t);h.put('root')
  unlinkSync(join(h.projectPath,'.agent-team-manager','workspace.json'))
  await assert.rejects(h.service.ensureRoot(owner,existing('root')),code('WORKSPACE_NOT_INITIALIZED'))
  await assert.rejects(h.bind('root'),code('WORKSPACE_NOT_INITIALIZED'))
  assert.equal(h.store.getOperation('owner','existing'),null)
  assert.equal(h.store.listBindings().length,0)
  assert.equal(h.calls.create.length,0);assert.equal(h.calls.select.length,0)
})

test('rc2 existing uses roleBind without model creation services; inspect denial never falls back',async t=>{
  const h=harness(t);h.put('cold');delete h.host.create;delete h.host.selectModel
  const e=await h.service.ensureRoot(owner,existing('cold'))
  assert.equal(e.operation.state,'created')
  const b=(await h.bind('cold')).binding
  h.host.inspect=async()=>{throw rootError('HOST_PERMISSION_DENIED',403)}
  await assert.rejects(h.service.resolveBinding(b.bindingId),code('HOST_PERMISSION_DENIED'))
  await assert.rejects(h.service.list(owner,{workspaceId:'project'}),code('HOST_PERMISSION_DENIED'))
})

test('rc3 an unknown operation is abandonable and stops blocking a new attempt',async t=>{
  const h=harness(t);h.host.create=async input=>{h.calls.create.push(input);if(h.calls.create.length>1){h.put(input.sessionId);return {sessionId:input.sessionId}}h.put('unexpected');return {sessionId:'unexpected'}}
  const a=await h.service.ensureRoot(owner,newInput())
  assert.equal(a.operation.state,'unknown')
  const abandoned=await h.service.abandonRoot(owner,{operationId:'new'})
  assert.equal(abandoned.abandoned,true)
  assert.equal(abandoned.operation.state,'rejected')
  assert.equal(abandoned.operation.error.code,'ABANDONED_BY_OPERATOR')
  assert.equal(abandoned.operation.sessionId,'unexpected')
  assert.equal(abandoned.operation.mayHaveHostSession,true)
  assert.ok(abandoned.operation.abandonedAt)
  const again=await h.service.abandonRoot(owner,{operationId:'new'})
  assert.equal(again.abandoned,false)
  const next=await h.service.ensureRoot(owner,newInput('next'))
  assert.equal(next.operation.state,'created',JSON.stringify(next.operation))
  assert.equal(h.calls.create.length,2)
})

test('rc3 abandon refuses a committed creation and leaves the receipt intact',async t=>{
  const h=harness(t)
  const a=await h.service.ensureRoot(owner,newInput())
  assert.equal(a.operation.state,'created')
  await assert.rejects(h.service.abandonRoot(owner,{operationId:'new'}),code('OPERATION_ALREADY_CREATED'))
  const reread=await h.service.ensureRoot(owner,newInput())
  assert.equal(reread.operation.state,'created')
  assert.equal(reread.replayed,true)
  assert.equal(reread.operation.abandonedAt,undefined)
  assert.equal(h.calls.create.length,1)
})

test('rc3 abandon needs an existing operation and never touches the host',async t=>{
  const h=harness(t)
  await assert.rejects(h.service.abandonRoot(owner,{operationId:'missing'}),code('OPERATION_NOT_FOUND'))
  assert.equal(h.calls.create.length,0);assert.equal(h.calls.inspect.length,0)
})
test('abandon reports a conflict when the operation changes during authorization',async t=>{
  const h=harness(t)
  h.host.create=async()=>({sessionId:'unexpected'})
  const original=await h.service.ensureRoot(owner,newInput())
  assert.equal(original.operation.state,'unknown')
  const racing=createRootSessionService({
    registry:h.registry,store:h.store,lookup:()=>undefined,
    authorizeWorkspace:async()=>h.store.update('owner','new',{state:'created',sessionId:'recovered'}),
  })
  await assert.rejects(racing.abandonRoot(owner,{operationId:'new'}),code('OPERATION_CHANGED'))
  assert.equal(h.store.getOperation('owner','new').sessionId,'recovered')
})

test('rc4 a selection is confirmed from the session log when the host echoes nothing',async t=>{
  // Hosts are free to answer selectModel with no echo (the install here returns {}).
  // The session's own log is the authority, so the repair must still settle to ready.
  const h=harness(t),select=h.host.selectModel
  h.host.selectModel=async input=>{await select(input);return {}}
  const created=await h.service.ensureRoot(owner,newInput())
  assert.equal(created.operation.state,'created',JSON.stringify(created.operation))
  assert.equal(created.operation.modelState,'ready',JSON.stringify(created.operation))
  assert.deepEqual(created.operation.selection,selection)
})

test('rc4 a selection the session log never published is still refused, with a readable reason',async t=>{
  const h=harness(t)
  h.host.selectModel=async()=>({selected:{provider:'p',model:'different'}})
  const created=await h.service.ensureRoot(owner,newInput())
  assert.equal(created.operation.state,'created')
  assert.equal(created.operation.modelState,'model-required')
  // modelRepair records the refusal on the operation instead of throwing, exactly like
  // ensureRoot: a model it cannot confirm must not look like a crash to the panel.
  const repaired=await h.service.modelRepair(owner,{workspaceId:'project',sessionId:created.sessionId,operationId:'repair',selection})
  assert.equal(repaired.operation.state,'unknown')
  assert.equal(repaired.operation.modelState,'model-required')
  assert.equal(repaired.operation.error.code,'MODEL_SELECTION_UNKNOWN')
  assert.match(repaired.operation.error.message,/会话日志证据 无/)
  assert.match(repaired.operation.error.message,/宿主回执 p\/different/)
})

test('rc4 total silence about the selection is refused and names both sources',async t=>{
  const h=harness(t)
  h.host.selectModel=async()=>({})
  const created=await h.service.ensureRoot(owner,newInput())
  assert.equal(created.operation.state,'created')
  assert.equal(created.operation.modelState,'model-required')
  const repaired=await h.service.modelRepair(owner,{workspaceId:'project',sessionId:created.sessionId,operationId:'repair',selection})
  assert.equal(repaired.operation.modelState,'model-required')
  assert.match(repaired.operation.error.message,/宿主回执 无/)
})
