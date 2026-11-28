import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,rm,readFile,writeFile,access} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {DatabaseSync} from 'node:sqlite'
import {createSessionRootStore} from '../src/session-root-store.js'
import {createRootAuthority} from '../src/root-authority.js'
import {createHostReadAuth,createHostDispatchContext} from '../src/model-dispatch-adapter.js'
import {createModelDispatchApi} from '../src/model-dispatch-api.js'
import {createDispatchStore} from '../src/model-dispatch-store.js'
import {createHash} from 'node:crypto'
import {dispatchFixture as baseDispatchFixture} from './task-dispatch-fixtures.mjs'
import {createWorkspaceContextFactory} from '../src/workspace-context.js'
async function dispatchFixture(t,options){
  const h=await baseDispatchFixture(t,options)
  for(const session of h.sessions.values())session.events.push({type:'model/selection',data:{provider:'p',model:'m'}})
  return h
}

test('roots revoke persists monotonic CAS across restart, replay cannot revoke replacement',async t=>{
  const root=await mkdtemp(join(tmpdir(),'revoke-'));t.after(()=>rm(root,{recursive:true,force:true}))
  let s=createSessionRootStore({root})
  const reserve=id=>s.reserve({actor:'owner',operationId:id,fingerprint:id})
  reserve('b');const first=s.bind('owner','b',{slot:'project-commander',workspaceId:'w',sessionId:'a',expectedRevision:0,modelState:'ready'}).binding
  reserve('u');const revoked=s.unbind('owner','u',{...first,expectedRevision:1}).revoked
  assert.equal(revoked.revision,2);assert.equal(s.bySession('a'),null);assert.deepEqual(s.listBindings(),[]);s.close()
  s=createSessionRootStore({root});assert.equal(s.slotRevisions('w')['project-commander:w'],2)
  reserve('stale');assert.throws(()=>s.bind('owner','stale',{slot:first.slot,workspaceId:'w',sessionId:'b',expectedRevision:0}),{code:'BINDING_STALE',currentRevision:2})
  reserve('replacement');const next=s.bind('owner','replacement',{slot:first.slot,workspaceId:'w',sessionId:'b',expectedRevision:2,modelState:'ready'}).binding
  assert.equal(next.revision,3);assert.notEqual(next.bindingId,first.bindingId)
  assert.equal(s.unbind('owner','u',{...first,expectedRevision:1}).replayed,true)
  assert.equal(s.bySession('b').bindingId,next.bindingId)
  reserve('bad');assert.throws(()=>s.unbind('owner','bad',{...first,expectedRevision:3}),{code:'BINDING_STALE'})
  assert.equal(s.slotRevisions('w')['project-commander:w'],3);s.close()
})

test('v1 roots read is zero-write; first writable open backfills slot revision',async t=>{
  const root=await mkdtemp(join(tmpdir(),'roots-v1-'));t.after(()=>rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'.agent-team-session-roots'));const file=join(root,'.agent-team-session-roots','roots.sqlite3')
  const db=new DatabaseSync(file),binding={bindingId:'b',slot:'overall-commander',scope:'*',workspaceId:'a',sessionId:'r',revision:7,modelState:'ready'}
  db.exec('CREATE TABLE bindings(binding_id TEXT PRIMARY KEY,slot TEXT,scope TEXT,session_id TEXT UNIQUE,revision INTEGER,value TEXT,UNIQUE(slot,scope));CREATE TABLE operations(actor TEXT,operation_id TEXT,fingerprint TEXT,state TEXT,value TEXT,PRIMARY KEY(actor,operation_id));PRAGMA user_version=1;')
  db.prepare('INSERT INTO bindings VALUES(?,?,?,?,?,?)').run('b',binding.slot,'*','r',7,JSON.stringify(binding));db.close()
  const before=await readFile(file),ro=createSessionRootStore({root,readOnly:true});assert.equal(ro.slotRevisions('z')['overall-commander:*'],7);ro.close();assert.deepEqual(await readFile(file),before)
  const s=createSessionRootStore({root});assert.equal(s.slotRevisions('z')['overall-commander:*'],7)
  s.reserve({actor:'owner',operationId:'u',fingerprint:'u'});s.unbind('owner','u',{...binding,expectedRevision:7});assert.equal(s.slotRevisions('z')['overall-commander:*'],8);s.close()
})

async function modelFixture(t){
  const base=await mkdtemp(join(tmpdir(),'model-roots-'));t.after(()=>rm(base,{recursive:true,force:true}))
  const root=join(base,'business'),control=join(base,'control');await mkdir(root);await mkdir(control)
  const registry={get:id=>id==='w'?{id,path:root,sessionIds:['r','other']}:null,archivedSessionIds:[]}
  const sessions=new Map(['r','other'].map(id=>[id,{header:{id,cwd:root},events:[{type:'model/selection',data:{provider:'p',model:'m'}}]}]))
  const services={workspaceRegistry:registry,agents:{get:id=>sessions.has(id)?{id,session:sessions.get(id),options:{provider:'p',model:'m'}}:null},sessionController:{inspect:async id=>({meta:sessions.get(id)?.header,events:sessions.get(id)?.events??[]})},
    sessionProjections:{stateOf:()=>null},subagents:{getProvider:()=>({capabilities:{agentOptions:true,depthLimit:true},prepareContinuable(){throw Error('no activation')}}),resolveMaxDepth:()=>1}}
  await mkdir(join(root,'.agent-team-manager'))
  await writeFile(join(root,'.agent-team-manager','workspace.json'),'{}')
  await writeFile(join(root,'agent_team.py'),'# temporary tracker fixture\n')
  const contexts=createWorkspaceContextFactory({registry,controlRoot:control,python:'unused-python',lookup:name=>services[name]})
  t.after(()=>contexts.close())
  const authorizeWorkspace=(id,operation)=>contexts.resolveContext(id,operation)
  const ctx={get:name=>services[name]},scope={ctx,authorizeWorkspace,controlRoot:control,allowedRootSessionIds:['r'],allowedWorkspaceIds:['w'],resolveAuthorizedWorkspace:async()=>({root})}
  const auth=createRootAuthority({controlRoot:control,registry,lookup:name=>services[name],authorizeWorkspace})
  const read=createHostReadAuth(scope),context=createHostDispatchContext({...scope,enabled:true,ownerEvidence:{kind:'host-owner-route',scope:'owner'}})
  const bind=(sessionId='r',expectedRevision=0)=>auth.bind({operationId:`bind-${sessionId}-${expectedRevision}`,workspaceId:'w',slot:'project-commander',sessionId,expectedRevision})
  return {base,root,control,registry,sessions,services,scope,auth,read,context,bind,input:{workspaceId:'w',rootSessionId:'r'}}
}

test('R2 GREEN: unbound rejects and real globally bound passes both adapter gates; allowlists remain extra restrictions',async t=>{
  const h=await modelFixture(t)
  await assert.rejects(h.read(h.input),{code:'ROLE_NOT_BOUND',status:409});await assert.rejects(h.context(h.input),{code:'ROLE_NOT_BOUND'})
  await assert.rejects(access(join(h.control,'.agent-team-session-roots')),{code:'ENOENT'})
  const {binding}=await h.bind();assert.equal(await h.read(h.input),true)
  const c=await h.context(h.input);assert.equal(c.binding.bindingId,binding.bindingId);assert.equal(c.binding.revision,1)
  await assert.rejects(access(join(h.root,'.agent-team-session-roots')),{code:'ENOENT'})
  await assert.rejects(createHostReadAuth({...h.scope,allowedRootSessionIds:['no']})(h.input),{code:'OWNER_REQUIRED'})
  h.registry.archivedSessionIds.push('r');await assert.rejects(h.read(h.input),{code:'SESSION_ARCHIVED'})
})

test('prepare/current roots revision pinned: takeover rejects confirm and status, activation remains zero',async t=>{
  const h=await modelFixture(t);await h.bind();const store=createDispatchStore({root:h.root})
  let calls=0
  const source={taskVersionToken:'v',templateVersion:'cli-worker-v1',templateHash:'t',promptText:'x',promptHash:'sha256:'+createHash('sha256').update('x').digest('hex')}
  const api=createModelDispatchApi({store,readAuth:h.read,resolveContext:h.context,resolveDispatchPrompt:async()=>source,adapter:{resolveSelection:async x=>x,dispatch:async()=>{calls++}}})
  const prepared=await api.request({action:'prepare',...h.input,taskRef:{workspaceKey:'wk',missionId:'m',missionGeneration:'mg',taskEntityId:'t',taskGeneration:'tg',taskId:'T'},expectedTaskVersionToken:'v',requestId:'p',choice:{mode:'explicit',selection:{provider:'p',model:'m'}}})
  assert.equal(prepared.ok,true,JSON.stringify(prepared));const p=prepared.data
  await h.bind('other',1)
  const result=await api.request({action:'confirm',previewId:p.previewId,previewHash:p.previewHash,requestId:'c',confirmed:true})
  assert.equal(result.status,409);assert.equal(result.error.code,'ROLE_NOT_BOUND');assert.equal(calls,0);assert.equal(store.get(p.previewId).dispatchId,undefined)
  store.close()
})

test('actual HTTP management/message refuse unbound with zero prompt even when unified switch is off',async t=>{
  const h=await dispatchFixture(t,{enabled:false})
  const common={workspaceId:'a',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a',requestId:'m',text:'x',confirmed:true}
  assert.equal((await h.post({action:'agent-message',...common})).body.code,'ROLE_NOT_BOUND')
  const item=await h.post({action:'attention',workspaceId:'a',operation:'create',kind:'decision',title:'d',detail:'x',priority:'P1'})
  assert.equal((await h.post({action:'management-dispatch',...common,decisionId:item.body.item.id,managementAction:'provide-context'})).body.code,'ROLE_NOT_BOUND')
  assert.equal(h.prompts.length,0);await h.bind()
  assert.equal((await h.post({action:'agent-message',...common})).body.command.status,'accepted');assert.equal(h.prompts.length,1)
})

const orgBody=(patch={})=>({action:'org-bind',workspaceId:'a',requestId:'org-bind',kind:'commander',sessionId:'root-a',expectedRevision:0,confirmed:true,...patch})
test('org roots CAS bind/view/unbind/rebind, legacy never authorizes, read is zero-write',async t=>{
  const h=await dispatchFixture(t),file=join(h.a.path,'.agent-team-manager','org.json')
  const initial=await h.post({action:'org',workspaceId:'a'});assert.equal(initial.body.org.project.commander,null);await assert.rejects(access(file),{code:'ENOENT'})
  assert.equal((await h.post(orgBody({expectedRevision:undefined}))).body.code,'INVALID_REVISION')
  const bound=await h.post(orgBody());assert.equal(bound.status,200,JSON.stringify(bound.body));const b=bound.body.binding
  assert.equal(bound.body.org.project.commander.authority,'roots');assert.equal(b.revision,1)
  const replay=await h.post(orgBody());assert.equal(replay.body.replayed,true)
  assert.equal((await h.post(orgBody({expectedRevision:1}))).body.code,'IDEMPOTENCY_CONFLICT')
  const unbind={action:'org-unbind',workspaceId:'a',requestId:'u',kind:'commander',sessionId:'root-a',bindingId:b.bindingId,expectedRevision:1,confirmed:true}
  const gone=await h.post(unbind);assert.equal(gone.status,200,JSON.stringify(gone.body));assert.equal(gone.body.org.project.commander,null)
  assert.equal(gone.body.org.slotRevisions['project-commander:a'],2)
  assert.equal((await h.post({action:'agent-message',workspaceId:'a',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a',text:'x',requestId:'no'})).body.code,'ROLE_NOT_BOUND')
  const again=await h.post(orgBody({requestId:'again',expectedRevision:2}));assert.equal(again.body.binding.revision,3)
  const stale=await h.post({...unbind,requestId:'stale'});assert.equal(stale.body.code,'BINDING_STALE');assert.equal(stale.body.currentRevision,3)
  assert.equal(h.prompts.length,0)
})

test('org corrupt profile does not block roots commander; role lookup still fails closed and bytes remain',async t=>{
  const h=await dispatchFixture(t);await h.bind();const file=join(h.a.path,'.agent-team-manager','org.json');await writeFile(file,'broken')
  const sent=await h.post({action:'org-dispatch',workspaceId:'a',requestId:'c',text:'x',confirmed:true})
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(h.prompts.length,1)
  const role=await h.post({action:'org-dispatch',target:'analyst',workspaceId:'a',requestId:'r',text:'x',confirmed:true})
  assert.equal(role.body.code,'ORG_ROLE_NOT_BOUND');assert.equal(h.prompts.length,1);assert.equal(await readFile(file,'utf8'),'broken')
})

test('model HTTP outer gate preserves ROLE_NOT_BOUND, globally bound catalog allowed',async t=>{
  const h=await dispatchFixture(t,{modelDispatch:{enabled:true}})
  const body={action:'catalog',workspaceId:'a',rootSessionId:'root-a'},path='/api/agent-team/model-dispatch'
  const denied=await h.post(body,path);assert.equal(denied.status,409);assert.equal(denied.body.error.code,'ROLE_NOT_BOUND')
  await h.bind();h.controller.modelCatalog=async()=>({groups:[]})
  assert.equal((await h.post(body,path)).status,200);assert.equal(h.prompts.length,0)
})

test('org roots authority commits despite history failure and original request repairs without rebinding',async t=>{
  const h=await dispatchFixture(t),file=join(h.a.path,'.agent-team-manager','org.json')
  await mkdir(file)
  const failed=await h.post(orgBody())
  assert.equal(failed.status,503);assert.equal(failed.body.code,'ORG_HISTORY_UNAVAILABLE');assert.ok(failed.body.operationId)
  const inspect=await h.post({action:'session-root-inspect',contractVersion:1,workspaceId:'a'},'/api/agent-team/session-link')
  assert.equal(inspect.body.data.bindings[0].revision,1)
  await rm(file,{recursive:true})
  const repaired=await h.post(orgBody());assert.equal(repaired.status,200,JSON.stringify(repaired.body));assert.equal(repaired.body.binding.revision,1)
  assert.equal(repaired.body.replayed,true);assert.equal(repaired.body.org.project.history.filter(e=>e.operationId===failed.body.operationId).length,1)
  const check=await h.post(orgBody());assert.equal(check.body.binding.revision,1)
})

test('same request ID in distinct roots has independent org operation namespace',async t=>{
  const h=await dispatchFixture(t,{multi:true})
  const a=await h.post(orgBody({requestId:'same'})),b=await h.post(orgBody({workspaceId:'b',sessionId:'root-b',requestId:'same'}))
  assert.equal(a.status,200,JSON.stringify(a.body));assert.equal(b.status,200,JSON.stringify(b.body))
  assert.notEqual(a.body.rootOperationId,b.body.rootOperationId)
  assert.notEqual(a.body.binding.bindingId,b.body.binding.bindingId)
})

test('org roles use current roots plus real topology; profiles grant no roots and legacy cleanup is explicit',async t=>{
  const h=await dispatchFixture(t),file=join(h.a.path,'.agent-team-manager','org.json')
  const legacy={version:2,overallCommander:null,projects:{a:{commander:{sessionId:'root-a',source:'manual'},profile:{id:'dev',label:'开发',source:'template',roles:[{key:'analyst',label:'分析'}]},roles:{},history:[]}},history:[],requests:{},dispatches:{old:{accepted:true}}}
  await writeFile(file,JSON.stringify(legacy))
  const role=orgBody({requestId:'role',kind:'role',role:'analyst',sessionId:'child-a',expectedRevision:undefined})
  assert.equal((await h.post(role)).status,409)
  const before=await readFile(file,'utf8'),view=await h.post({action:'org',workspaceId:'a'})
  assert.equal(view.body.org.project.commander,null);assert.equal(view.body.org.legacyBindings.commander.authority,'legacy');assert.equal(await readFile(file,'utf8'),before)
  const binding=await h.bind();assert.equal((await h.post(role)).status,200)
  const cleanup=await h.post(orgBody({action:'org-unbind',requestId:'clear-hint',legacyOnly:true,expectedRevision:undefined}))
  assert.equal(cleanup.status,200);assert.equal(cleanup.body.org.project.commander.bindingId,binding.bindingId);assert.equal(cleanup.body.org.legacyBindings.commander,null)
  h.ctx.subagents.listDescendants=async()=>[]
  assert.equal((await h.post({...role,requestId:'false-topology'})).status,403)
  assert.equal(h.prompts.length,0)
})

test('org commander does not fall back to overall, global overall slot CAS persists across workspaces',async t=>{
  const h=await dispatchFixture(t,{multi:true})
  const overall=await h.post(orgBody({kind:'overall-commander'}));assert.equal(overall.status,200)
  const dispatched=await h.post({action:'org-dispatch',workspaceId:'a',requestId:'bad-fallback',text:'x',confirmed:true})
  assert.equal(dispatched.body.code,'ROLE_NOT_BOUND');assert.equal(h.prompts.length,0)
  const stale=await h.post(orgBody({workspaceId:'b',kind:'overall-commander',sessionId:'root-b',requestId:'takeover'}))
  assert.equal(stale.body.code,'BINDING_STALE');assert.equal(stale.body.currentRevision,1)
  const next=await h.post(orgBody({workspaceId:'b',kind:'overall-commander',sessionId:'root-b',requestId:'takeover2',expectedRevision:1}))
  assert.equal(next.body.binding.scope,'*');assert.equal(next.body.binding.revision,2)
})

test('model API second error boundary preserves root errors and same-session revision change invalidates preview',async t=>{
  const h=await modelFixture(t);await h.bind();const store=createDispatchStore({root:h.root})
  try{
    let calls=0
    const api=createModelDispatchApi({store,readAuth:h.read,resolveContext:h.context,
      resolveDispatchPrompt:async()=>({taskVersionToken:'v',templateVersion:'cli-worker-v1',templateHash:'t',promptText:'x',promptHash:'sha256:'+createHash('sha256').update('x').digest('hex')}),
      adapter:{resolveSelection:async x=>x,dispatch:async()=>{calls++}}})
    const ref={workspaceKey:'w',missionId:'m',missionGeneration:'g',taskEntityId:'t',taskGeneration:'g'}
    const prepared=await api.request({action:'prepare',...h.input,taskRef:ref,expectedTaskVersionToken:'v',requestId:'p',choice:{mode:'explicit',selection:{provider:'p',model:'m'}}})
    assert.equal(prepared.ok,true,JSON.stringify(prepared));const p=prepared.data
    await h.bind('r',1)
    const result=await api.request({action:'confirm',previewId:p.previewId,previewHash:p.previewHash,requestId:'c',confirmed:true})
    assert.equal(result.error.code,'BINDING_STALE');assert.equal(result.status,409);assert.equal(calls,0)
    h.registry.archivedSessionIds.push('r')
    const catalog=await api.request({action:'catalog',...h.input});assert.equal(catalog.error.code,'SESSION_ARCHIVED')
  }finally{store.close()}
})

test('model ready gate and wrong workspace binding fail before host, preserving prior restrictions',async t=>{
  const h=await modelFixture(t);await h.bind()
  let s=createSessionRootStore({root:h.control})
  s.reserve({actor:'owner',operationId:'model-unknown',fingerprint:'m',action:'ensure',input:{mode:'new'},sessionId:'r',modelState:'model-required'})
  s.close();h.sessions.get('r').events=[]
  // Read-only surfaces must answer without a confirmed model — the operator needs the
  // catalog in order to choose one. The model-ready gate stays on the dispatch path.
  assert.equal(await h.read(h.input),true)
  await assert.rejects(h.context(h.input),{code:'MODEL_REQUIRED'})
  const otherScope={...h.scope,allowedWorkspaceIds:[],resolveAuthorizedWorkspace:async()=>({root:h.root})}
  h.services.workspaceRegistry={get:id=>({id,path:h.root,sessionIds:['r']}),archivedSessionIds:[]}
  await assert.rejects(createHostReadAuth(otherScope)({workspaceId:'foreign',rootSessionId:'r'}),{code:'WORKSPACE_FORBIDDEN'})
})


test('catalog reads a cold bound root via durable inspection; member dispatch still requires live parent',async t=>{
  const h=await modelFixture(t);await h.bind()
  h.services.agents={get:()=>undefined}
  assert.equal(await h.read(h.input),true)
  await assert.rejects(h.context(h.input),{code:'PARENT_NOT_LIVE'})
  h.sessions.get('r').events=[]
  // Cold-but-bound root: the catalog still answers; dispatch is what needs the live parent.
  assert.equal(await h.read(h.input),true)
})

test('store ready never replaces host model evidence and absent context authority fails closed',async t=>{
  const h=await modelFixture(t);await h.bind()
  h.sessions.get('r').events=[]
  // A stored `ready` never substitutes for host evidence: the read may answer (it has to,
  // so a model can be chosen), but dispatch still refuses before reaching the host.
  assert.equal(await h.read(h.input),true)
  await assert.rejects(h.context(h.input),{code:'MODEL_REQUIRED'})
  const unsafe=createRootAuthority({controlRoot:h.control,registry:h.registry,lookup:name=>h.services[name]})
  await assert.rejects(unsafe.bound({workspaceId:'w',sessionId:'r'}),{code:'WORKSPACE_AUTH_UNAVAILABLE'})
  h.sessions.get('r').events=[{type:'request/header',data:{header:{config:{provider:'p',model:'m'}}}}]
  assert.equal(await h.read(h.input),true)
})

test('actual org entry rejects unknown model, forged or archived roots and never prompts',async t=>{
  const h=await dispatchFixture(t);await h.bind()
  const body={action:'org-dispatch',workspaceId:'a',requestId:'security',text:'x',confirmed:true}
  h.sessions.get('root-a').events=[]
  assert.equal((await h.post(body)).body.code,'MODEL_REQUIRED')
  h.sessions.get('root-a').events=[{type:'model/selection',data:{provider:'p',model:'m'}}]
  h.registry.archivedSessionIds.push('root-a')
  assert.equal((await h.post(body)).body.code,'SESSION_ARCHIVED')
  h.registry.archivedSessionIds.length=0
  h.sessions.get('root-a').header.parentSession='forged-parent'
  assert.equal((await h.post(body)).body.code,'ROOT_REQUIRED')
  delete h.sessions.get('root-a').header.parentSession
  assert.equal((await h.post({...body,workspaceId:'forged'})).status,403)
  assert.equal(h.prompts.length,0)
})
