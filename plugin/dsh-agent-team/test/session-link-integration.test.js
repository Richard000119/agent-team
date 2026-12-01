import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mkdtempSync,mkdirSync,rmSync,existsSync,readFileSync,writeFileSync,unlinkSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createSessionLinkRuntime} from '../src/session-link-runtime.js'
import {DatabaseSync} from 'node:sqlite'
import {createSessionRootStore} from '../src/session-root-store.js'

// Run the real defineTool compiler from the pinned npm fixture.
// The legacy Schemastery plugin config remains stubbed for the isolated host.
registerHooks({resolve(specifier,context,next){
  if(specifier==='@deepseek-ai/dsh-tools')return {url:new URL('./fixtures/dsh-tools/schema.js',import.meta.url).href,shortCircuit:true}
  if(['@deepseek-ai/dsh-llm','@deepseek-ai/dsh-util-values'].includes(specifier))return {url:new URL('./helpers/session-link-host-deps.mjs',import.meta.url).href,shortCircuit:true}
  if(specifier==='@deepseek-ai/schemastery')return {url:new URL('./p0-support/schema-stub.js',import.meta.url).href,shortCircuit:true}
  return next(specifier,context)
}})
const {apply}=await import('../src/index.js')
const {defineTool}=await import('@deepseek-ai/dsh-tools')

async function fixture(t,{missingTools=false,missingController=false,missingWorkingDirectory=false,missingModel=false}={}) {
  const root=mkdtempSync(join(tmpdir(),'session-link-host-'))
  const pathA=join(root,'alpha'),pathB=join(root,'beta');mkdirSync(pathA);mkdirSync(pathB)
  for (const path of [pathA,pathB]) {mkdirSync(join(path,'.agent-team-manager'));writeFileSync(join(path,'.agent-team-manager','workspace.json'),'{}');writeFileSync(join(path,'agent_team.py'),'# fixture')}
  const a={id:'wa',title:'Alpha',path:pathA,sessionIds:['sa']},b={id:'wb',title:'Beta',path:pathB,sessionIds:['sb']}
  const rows=new Map([['wa',a],['wb',b]])
  const registry={get:id=>rows.get(id),list:()=>[a,b],archivedSessionIds:[]}
  const sessions=new Map(),agents=new Map(),definitions=new Map(),routes=new Map(),disposers=[],listeners=new Map()
  const calls={create:[],select:[],prompt:[]}
  const put=(id,w)=>{
    const session={header:{id,cwd:w.path},events:id.startsWith('session-') ? [] : [{type:'request/header',data:{header:{config:{provider:'p',model:'m'}}}}],snapshotEvents(){return this.events}}
    sessions.set(id,session);agents.set(id,{id,session});if(!w.sessionIds.includes(id))w.sessionIds.push(id)
    return session
  }
  put('sa',a);put('sb',b)
  const controller={
    async inspect(id){const s=sessions.get(id);if(!s)throw Object.assign(Error('missing'),{code:'session/not-found'});return {meta:structuredClone(s.header),events:structuredClone(s.events),inheritedEventCount:0}},
    async create(input){calls.create.push(input);put(input.sessionId,rows.get(input.workspaceId));return {sessionId:input.sessionId}},
    async selectModel(input){calls.select.push(input);const {sessionId,...selected}=input;sessions.get(sessionId).events.push({type:'model/selection',data:selected});return {selected}},
    async prompt(input,signal){calls.prompt.push({input,signal});sessions.get(input.sessionId).events.push({type:'user/message',seq:sessions.get(input.sessionId).events.length,data:{source:{kind:'user',rpcId:input.requestId}}});return {accepted:true}},
  }
  const services={
    tools:missingTools?undefined:{register(def){assert.ok(def.parameters.properties);definitions.set(def.name,def);return ()=>definitions.delete(def.name)}},
    workingDirectory:missingWorkingDirectory?undefined:{get:session=>session.header.cwd},
    agents:{get:id=>agents.get(id)},sessionController:missingController?undefined:controller,
    llm:missingModel?undefined:{resolveCallConfig:async input=>input},
    agentDefaultModel:missingModel?undefined:{currentSelection:()=>({provider:'p',model:'m'})},
  }
  const ctx={get:name=>services[name],
    connection:{fetch:{register:route=>routes.set(route.path,route)}},workspaceRegistry:registry,
    sessions:{get:id=>sessions.get(id)},sessionPersistence:{stat:async id=>sessions.has(id)?{header:sessions.get(id).header}:undefined},
    subagents:{listDescendants:async()=>[]},logger:{warn(){}},
    effect(factory){disposers.push(factory())},
    on(name,listener){if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(listener);const remove=()=>listeners.get(name).delete(listener);disposers.push(remove);return remove},
  }
  // Model/optional services must use ctx.get, as the production Cordis guard requires.
  for(const name of Object.keys(services))Object.defineProperty(ctx,name,{get(){throw Error(`cannot get ${name} without inject`)}})
  apply(ctx,{workspaceRoot:root,python:process.env.TEAM_TEST_PYTHON??'unused-python'})
  let closed=false
  async function close(){if(closed)return;closed=true;for(const dispose of disposers.reverse())await dispose?.()}
  t.after(async()=>{await close();rmSync(root,{recursive:true,force:true})})
  const request=async(body,{path='/api/agent-team/session-link',principal='owner'}={})=>{
    // This reproduces Connection's actual exact-route owner admission boundary.
    if(principal!=='owner')return {status:403,data:null}
    const route=routes.get(path)
    const response=await route.fetch(new Request(`http://host${path}`,body===undefined?{}:{method:'POST',body:JSON.stringify(body)}))
    return {status:response.status,data:await response.json()}
  }
  const post=input=>request({contractVersion:1,...input})
  async function ready(){for(let i=0;i<100;i++){const c=(await request()).data.data.capabilities;if(c.tools.reason!=='TOOLS_INITIALIZING')return c;await new Promise(resolve=>setImmediate(resolve))}throw Error('tools did not settle')}
  const tool=async(name,args,id='sa')=>JSON.parse(await definitions.get(name).execute(args,{agent:agents.get(id),signal:new AbortController().signal}))
  async function bind(){
    const alpha=await post({action:'session-root-bind',operationId:'bind-a',workspaceId:'wa',slot:'overall-commander',sessionId:'sa',expectedRevision:0})
    const beta=await post({action:'session-root-bind',operationId:'bind-b',workspaceId:'wb',slot:'project-commander',sessionId:'sb',expectedRevision:0})
    assert.equal(alpha.data.ok,true);assert.equal(beta.data.ok,true)
    return {alpha:alpha.data.data.binding,beta:beta.data.data.binding}
  }
  return {root,registry,services,controller,agents,sessions,definitions,routes,listeners,calls,request,post,ready,tool,bind,close}
}

test('actual entry registers 20 real host-shaped tools, split capabilities, no probe writes or calls',async t=>{
  const h=await fixture(t),caps=await h.ready()
  assert.equal(caps.tools.registered,20,JSON.stringify(caps.tools));assert.equal(caps.tools.available,true)
  assert.equal(h.definitions.size,20);assert.equal(caps.roots.create,true);assert.equal(caps.messages.send,true)
  for(const name of ['task_dispatch','task_dispatch_status','task_dispatch_reconcile','batch_accept_target','batch_accept_reconcile','batch_list_read','batch_board_read','batch_task_submit','batch_task_review','batch_report_target','project_board_read','task_progress_update'])assert.ok(h.definitions.has(name))
  assert.equal(caps.delivery.atomicRevocation,false);assert.equal(caps.delivery.executionTracking,false)
  assert.deepEqual(h.calls,{create:[],select:[],prompt:[]})
  assert.equal(existsSync(join(h.root,'.agent-team-session-roots')),false)
  assert.equal(existsSync(join(h.root,'.agent-team-command-messages')),false)
  const meta=await h.request(undefined,{path:'/api/agent-team'})
  assert.equal(meta.data.version,JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8')).version);assert.deepEqual(meta.data.sessionLink,caps)
  await h.close();assert.equal(h.definitions.size,0)
})

test('ordinary A tool sends to B; B replies through tool; HTTP observes same persistent records',async t=>{
  const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
  const input={requestId:'r-1',targetBindingId:beta.bindingId,expectedRevision:beta.revision,body:'report blockers'}
  const sent=await h.tool('command_message_send',input)
  assert.equal(sent.ok,true);const message=sent.data.message
  assert.equal(message.senderSessionId,'sa');assert.equal(message.recipientSessionId,'sb')
  assert.equal(message.actor.kind,'session');assert.equal(message.deliveryState,'accepted');assert.equal(message.executionState,'unknown')
  const repeated=await h.post({action:'command-message-send',sourceBindingId:alpha.bindingId,...input})
  assert.equal(repeated.data.data.replayed,true);assert.equal(repeated.data.data.message.messageId,message.messageId)
  assert.equal(h.calls.prompt.length,1)
  const reply=await h.tool('command_message_reply',{requestId:'reply-1',replyToMessageId:message.messageId,body:'no blockers'},'sb')
  assert.equal(reply.ok,true);assert.equal(reply.data.message.recipientSessionId,'sa')
  assert.equal(reply.data.message.replyToMessageId,message.messageId)
  const read=await h.post({action:'command-message-inspect',sourceBindingId:alpha.bindingId,messageId:message.messageId})
  assert.equal(read.data.data.items[0].responseState,'replied')
  assert.equal(read.data.data.items[0].executionState,'unknown')
  assert.equal(h.calls.prompt.length,2);assert.equal(h.calls.create.length,0)
  assert.ok(h.calls.prompt.every(call=>call.signal instanceof AbortSignal && call.input.mode==='queue'))
  const rendered=h.definitions.get('command_message_send').output.render(input,JSON.stringify(sent))
  assert.equal(rendered[0].type,'text');assert.equal(JSON.parse(rendered[0].text).data.message.messageId,message.messageId)
})

test('enabled workspaces support owner binding/discovery/new creation and actual root tools',async t=>{
  const h=await fixture(t);await h.ready();const {alpha}=await h.bind()
  const discover=await h.post({action:'session-root-inspect'})
  assert.equal(discover.data.data.bindings.length,2)
  const created=await h.tool('session_root_ensure',{operationId:'tool-new',workspaceId:'wb',mode:'new',modelPolicy:'explicit',selection:{provider:'p',model:'m'}})
  assert.equal(created.ok,true);assert.equal(created.data.operation.state,'created');assert.equal(created.data.operation.modelState,'ready')
  assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,1)
  const bound=await h.tool('session_root_bind',{operationId:'tool-bind',workspaceId:'wb',slot:'project-commander',sessionId:created.data.sessionId,expectedRevision:1})
  assert.equal(bound.ok,true)
  const read=await h.tool('session_root_inspect',{})
  assert.equal(read.data.bindings.length,2)
  const legacyRoute=await h.request({contractVersion:1,action:'session-root-inspect'},{path:'/api/agent-team'})
  assert.ok(legacyRoute.data.data.bindings.some(b=>b.bindingId===alpha.bindingId))
})

test('HTTP rejects wrong version, unknown action, identity injection; owner message is explicitly on behalf',async t=>{
  const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
  for(const body of [
    {action:'session-root-inspect'},
    {contractVersion:2,action:'session-root-inspect'},
    {contractVersion:1,action:'session-root-invented'},
    {contractVersion:1,action:'session-root-inspect',auth:{kind:'owner'}},
    {contractVersion:1,action:'command-message-send',callerSessionId:'sa'},
    {contractVersion:1,action:'session-root-inspect',senderRole:'overall-commander'},
  ])assert.equal((await h.request(body)).status,400)
  assert.equal((await h.request({contractVersion:1,action:'session-root-inspect'},{principal:'guest'})).status,403)
  const sent=await h.post({action:'command-message-send',sourceBindingId:alpha.bindingId,requestId:'human',targetBindingId:beta.bindingId,expectedRevision:1,body:'human message'})
  assert.equal(sent.data.data.message.actor.kind,'owner-on-behalf')
  assert.equal((await h.post({action:'command-message-inspect'})).status,403)
  assert.equal(h.calls.prompt.length,1)
})

test('tool identity rejects missing Agent, unregistered/child/mismatched/live-impostor sources and body identities',async t=>{
  const h=await fixture(t);await h.ready();await h.bind()
  const def=h.definitions.get('session_root_inspect'),signal=new AbortController().signal
  assert.equal(JSON.parse(await def.execute({}, {signal})).error.code,'IDENTITY_REQUIRED')
  const agent=h.agents.get('sa')
  assert.equal(JSON.parse(await def.execute({}, {agent:{...agent},signal})).error.code,'IDENTITY_REQUIRED')
  agent.session.header.origin='subagent'
  assert.equal((await h.tool('session_root_inspect',{})).error.code,'ROOT_REQUIRED')
  delete agent.session.header.origin;agent.session.header.parentSession='parent'
  assert.equal((await h.tool('session_root_inspect',{})).error.code,'ROOT_REQUIRED')
  delete agent.session.header.parentSession
  h.registry.get('wa').sessionIds=[]
  assert.equal((await h.tool('session_root_inspect',{})).error.code,'WORKSPACE_FORBIDDEN')
  h.registry.get('wa').sessionIds=['sa']
  assert.equal(JSON.parse(await def.execute({callerSessionId:'sb'},{agent,signal})).error.code,'INVALID_INPUT')
  assert.equal(h.calls.prompt.length,0)
})

test('wrong reply endpoint and stale revision do not reach prompt; send/reply admission stays unknown execution',async t=>{
  const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
  const stale=await h.tool('command_message_send',{requestId:'stale',targetBindingId:beta.bindingId,expectedRevision:99,body:'no'})
  assert.equal(stale.error.code,'BINDING_STALE')
  const sent=await h.tool('command_message_send',{requestId:'valid',targetBindingId:beta.bindingId,expectedRevision:1,body:'work'})
  const wrong=await h.tool('command_message_reply',{requestId:'wrong',replyToMessageId:sent.data.message.messageId,body:'spoof'})
  assert.equal(wrong.error.code,'REPLY_ENDPOINT_MISMATCH');assert.equal(h.calls.prompt.length,1)
  const data=(await h.post({action:'command-message-inspect',sourceBindingId:alpha.bindingId})).data.data
  assert.equal(data.items[0].executionState,'unknown')
})

test('command-message-review HTTP and main bridge route to sender-only durable review; recipients, third parties and stale sources refuse',async t=>{
  const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
  assert.equal(h.definitions.has('command_message_review'),false)
  const sent=await h.tool('command_message_send',{requestId:'review-me',targetBindingId:beta.bindingId,expectedRevision:1,body:'work'})
  const messageId=sent.data.message.messageId
  const review={action:'command-message-review',messageId,decision:'accepted',note:'核实通过'}
  const recipient=await h.post({...review,sourceBindingId:beta.bindingId})
  assert.equal(recipient.status,403);assert.equal(recipient.data.error.code,'COMMAND_MESSAGE_REVIEW_NOT_ALLOWED')
  const created=await h.post({action:'session-root-ensure',operationId:'third',workspaceId:'wb',mode:'new',modelPolicy:'explicit',selection:{provider:'p',model:'m'}})
  const third=await h.post({action:'session-root-bind',operationId:'third-bind',workspaceId:'wb',sessionId:created.data.data.sessionId,slot:'project-commander',expectedRevision:1})
  assert.equal((await h.post({...review,sourceBindingId:third.data.data.binding.bindingId})).data.error.code,'COMMAND_MESSAGE_NOT_VISIBLE')
  const accepted=await h.request({contractVersion:1,...review,sourceBindingId:alpha.bindingId},{path:'/api/agent-team'})
  assert.equal(accepted.status,200,JSON.stringify(accepted.data));assert.equal(accepted.data.data.reviewStatus,'accepted')
  const read=await h.post({action:'command-message-inspect',sourceBindingId:alpha.bindingId,messageId})
  assert.equal(read.data.data.items[0].reviewStatus,'accepted');assert.equal(read.data.data.items[0].executionState,'unknown')
  assert.equal((await h.post({...review,sourceBindingId:alpha.bindingId,callerSessionId:'sa'})).status,400)
  const replacement=await h.post({action:'session-root-ensure',operationId:'replacement',workspaceId:'wa',mode:'new',modelPolicy:'explicit',selection:{provider:'p',model:'m'}})
  await h.post({action:'session-root-bind',operationId:'replace-overall',workspaceId:'wa',sessionId:replacement.data.data.sessionId,slot:'overall-commander',expectedRevision:1})
  assert.ok((await h.post({...review,sourceBindingId:alpha.bindingId})).status>=400)
  assert.equal(h.calls.prompt.length,1)
})

test('message review rejects a sender rebound to the same session, archive, and model-required; unbind action revokes',async t=>{
  const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
  const sent=await h.post({action:'command-message-send',sourceBindingId:alpha.bindingId,requestId:'review-rebind',targetBindingId:beta.bindingId,expectedRevision:1,body:'x'})
  const messageId=sent.data.data.message.messageId
  assert.equal(h.definitions.has('command_message_review'),false)
  const rebound=await h.post({action:'session-root-bind',operationId:'same-session-rebind',workspaceId:'wa',slot:'overall-commander',sessionId:'sa',expectedRevision:1})
  assert.equal(rebound.status,200)
  const review={action:'command-message-review',sourceBindingId:alpha.bindingId,messageId,decision:'accepted'}
  assert.equal((await h.post(review)).data.error.code,'BINDING_STALE')
  const evidence=h.sessions.get('sa').events
  h.sessions.get('sa').events=[]
  assert.equal((await h.post(review)).data.error.code,'MODEL_REQUIRED')
  h.sessions.get('sa').events=evidence
  h.registry.archivedSessionIds.push('sa')
  assert.equal((await h.post(review)).data.error.code,'SESSION_ARCHIVED')
  h.registry.archivedSessionIds.length=0
  const revoked=await h.post({action:'session-root-unbind',operationId:'revoke',workspaceId:'wa',slot:'overall-commander',sessionId:'sa',bindingId:alpha.bindingId,expectedRevision:2})
  assert.equal(revoked.status,200);assert.equal(revoked.data.data.revoked.revision,3)
  assert.equal((await h.post(review)).data.error.code,'BINDING_NOT_FOUND')
  assert.equal(h.calls.prompt.length,1)
})

test('unknown admission is reconciled via HTTP/tool cold evidence without resending or inventing execution',async t=>{
  const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
  const prompt=h.controller.prompt
  h.controller.prompt=async (...args)=>{await prompt(...args);throw Error('transport disconnected')}
  const sent=await h.tool('command_message_send',{requestId:'unknown',targetBindingId:beta.bindingId,expectedRevision:1,body:'work'})
  assert.equal(sent.data.message.deliveryState,'unknown')
  const reconciled=await h.tool('command_message_reconcile',{messageId:sent.data.message.messageId})
  assert.equal(reconciled.data.message.deliveryState,'accepted');assert.equal(reconciled.data.message.executionState,'unknown')
  const viaHttp=await h.post({action:'command-message-reconcile',sourceBindingId:alpha.bindingId,messageId:sent.data.message.messageId})
  assert.equal(viaHttp.data.data.message.deliveryState,'accepted');assert.equal(h.calls.prompt.length,1)
})

test('missing tools/current-directory/controller disables only relevant capability and old route stays loaded',async t=>{
  for(const config of [{missingTools:true},{missingWorkingDirectory:true},{missingController:true}]){
    const h=await fixture(t,config);const caps=await h.ready()
    if(config.missingTools||config.missingWorkingDirectory){assert.equal(caps.tools.available,false);assert.equal(caps.tools.registered,0);assert.equal(caps.roots.inspect,true)}
    if(config.missingController){assert.equal(caps.roots.create,false);assert.equal(caps.messages.send,false);assert.equal((await h.post({action:'session-root-inspect'})).status,503)}
    assert.equal((await h.request(undefined,{path:'/api/agent-team'})).status,200)
  }
})

test('missing optional helper and partial registration fail closed without production shim',async t=>{
  const root=mkdtempSync(join(tmpdir(),'session-link-optional-'));t.after(()=>rmSync(root,{recursive:true,force:true}))
  const removers=new Map();let count=0
  const lookup=name=>name==='tools'?{register(def){count++;if(count===3)throw Error('registration failed');removers.set(def.name,def);return ()=>removers.delete(def.name)}}:name==='workingDirectory'?{get(){}}:undefined
  const missing=createSessionLinkRuntime({root,registry:{get(){}},lookup,loadTools:async()=>{throw Object.assign(Error('missing'),{code:'ERR_MODULE_NOT_FOUND'})}})
  await missing.ready;assert.equal(missing.capabilities().tools.reason,'TOOL_HELPER_UNAVAILABLE');assert.equal(removers.size,0);await missing.close()
  const partial=createSessionLinkRuntime({root,registry:{get(){}},lookup,loadTools:async()=>({defineTool})})
  await partial.ready;assert.equal(partial.capabilities().tools.available,false);assert.equal(partial.capabilities().tools.registered,0);assert.equal(removers.size,0);await partial.close()
})

test('missing model services keep inspect/bind available but deny new creation and delivery',async t=>{
  const h=await fixture(t,{missingModel:true});const caps=await h.ready()
  assert.equal(caps.roots.inspect,true);assert.equal(caps.roots.create,false)
  assert.equal(caps.messages.inspect,true);assert.equal(caps.messages.send,false)
  assert.equal(caps.model.explicitSelection,false)
  assert.equal(caps.roots.reason,'MODEL_SERVICES_UNAVAILABLE')
  await h.bind()
  const created=await h.post({action:'session-root-ensure',operationId:'new',workspaceId:'wa',mode:'new',modelPolicy:'explicit',selection:{provider:'p',model:'m'}})
  assert.equal(created.status,503);assert.equal(created.data.error.code,'CAPABILITY_UNAVAILABLE')
  assert.equal(h.calls.create.length,0)
})

test('message store initialization failure does not disable root discovery or old plugin routes',async t=>{
  const h=await fixture(t);await h.ready();const {alpha}=await h.bind()
  const directory=join(h.root,'.agent-team-command-messages');mkdirSync(directory)
  const broken=new DatabaseSync(join(directory,'messages.sqlite3'))
  broken.exec('PRAGMA user_version=999');broken.close()
  const result=await h.post({action:'command-message-inspect',sourceBindingId:alpha.bindingId})
  assert.equal(result.status,503);assert.equal(result.data.error.code,'STORAGE_UNAVAILABLE')
  assert.equal((await h.post({action:'session-root-inspect'})).data.data.bindings.length,2)
  const caps=(await h.request()).data.data.capabilities
  assert.equal(caps.roots.available,true);assert.equal(caps.messages.available,false)
  assert.equal((await h.request(undefined,{path:'/api/agent-team'})).status,200)
})

test('disposal cancels wait, unregisters tools, closes database handles and refuses new actions',async t=>{
  const h=await fixture(t);await h.ready();const {beta}=await h.bind()
  let entered;const started=new Promise(resolve=>{entered=resolve})
  h.controller.prompt=async input=>{h.calls.prompt.push({input});entered();return new Promise(()=>{})}
  const sending=h.tool('command_message_send',{requestId:'pending',targetBindingId:beta.bindingId,expectedRevision:1,body:'pending'})
  await started;await h.close()
  assert.equal((await sending).data.message.deliveryState,'unknown');assert.equal(h.definitions.size,0)
  assert.equal((await h.post({action:'session-root-inspect'})).data.error.code,'DISPOSED')
  // Windows deletion here verifies our SQLite handles were actually released.
  rmSync(join(h.root,'.agent-team-session-roots'),{recursive:true,force:true})
  rmSync(join(h.root,'.agent-team-command-messages'),{recursive:true,force:true})
})

test('candidate manifest matches reported version and declares tools optional',async t=>{
  const pkg=JSON.parse(readFileSync(new URL('../package.json',import.meta.url),'utf8'))
  const h=await fixture(t)
  const meta=await h.request(undefined,{path:'/api/agent-team'})
  assert.equal(meta.data.version,pkg.version)
  assert.equal(pkg.peerDependenciesMeta['@deepseek-ai/dsh-tools'].optional,true)
})


test('rc2 HTTP and actual root tools cannot bypass missing workspace marker',async t=>{
  const h=await fixture(t);await h.ready()
  const marker=join(h.registry.get('wa').path,'.agent-team-manager','workspace.json')
  unlinkSync(marker)
  const bind={operationId:'blocked-bind',workspaceId:'wa',slot:'overall-commander',sessionId:'sa',expectedRevision:0}
  assert.equal((await h.post({action:'session-root-bind',...bind})).data.error.code,'WORKSPACE_NOT_INITIALIZED')
  assert.equal((await h.tool('session_root_bind',bind)).error.code,'WORKSPACE_NOT_INITIALIZED')
  const ensure={operationId:'blocked-existing',workspaceId:'wa',mode:'existing',modelPolicy:'preserve',sessionId:'sa'}
  assert.equal((await h.post({action:'session-root-ensure',...ensure})).data.error.code,'WORKSPACE_NOT_INITIALIZED')
  assert.equal((await h.tool('session_root_ensure',ensure)).error.code,'WORKSPACE_NOT_INITIALIZED')
  assert.equal(existsSync(join(h.root,'.agent-team-session-roots')),false)
  assert.deepEqual(h.calls,{create:[],select:[],prompt:[]})
})

test('rc2 owner can catalog without commander and repair original created session through HTTP only',async t=>{
  const h=await fixture(t);await h.ready()
  h.controller.modelCatalog=async()=>({groups:[{id:'p',models:[{id:'m'}]}]})
  const catalog=await h.post({action:'model-catalog',workspaceId:'wb'})
  assert.equal(catalog.status,200);assert.equal(catalog.data.data.groups[0].id,'p')
  assert.equal((await h.post({action:'model-catalog'})).status,400)
  const select=h.controller.selectModel
  h.controller.selectModel=async()=>{throw Error('temporary model failure')}
  const create=await h.post({action:'session-root-ensure',operationId:'recover-create',workspaceId:'wb',mode:'new',modelPolicy:'explicit',selection:{provider:'p',model:'m'}})
  const sessionId=create.data.data.sessionId
  assert.equal(create.data.data.operation.modelState,'model-required')
  assert.equal(h.definitions.has('session_root_model_check'),false);assert.equal(h.definitions.has('session_root_model_repair'),false)
  const check=()=>h.post({action:'session-root-model-check',workspaceId:'wb',sessionId})
  assert.equal((await check()).data.data.modelState,'model-required')
  h.controller.selectModel=select
  const repair={action:'session-root-model-repair',operationId:'recover-model',workspaceId:'wb',sessionId,selection:{provider:'p',model:'m'}}
  assert.equal((await h.post(repair)).data.data.operation.modelState,'ready')
  assert.equal((await h.post(repair)).data.data.replayed,true)
  assert.equal((await check()).data.data.modelState,'ready')
  assert.equal(h.calls.create.length,1);assert.equal(h.calls.select.length,1)
})

for (const transport of ['HTTP','tool']) for (const endpoint of ['sa','sb']) {
  test(`message final schedule ${transport} refuses ${endpoint} model withdrawal with zero prompts`,async t=>{
    const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
    const inspect=h.controller.inspect
    // Withdraw only AFTER preparation started: the first inspection of the endpoint
    // session happens while the request resolves it, the later ones while the final
    // gate re-verifies. capabilities() is probed per request, so arming on `prompt`
    // access would withdraw before the request even begins.
    let armed=false,seen=0
    h.controller.inspect=async id=>{
      const snapshot=await inspect(id)
      if(armed && id===endpoint && ++seen>=2) snapshot.events=[]
      return snapshot
    }
    const input={requestId:'final-model',targetBindingId:beta.bindingId,expectedRevision:1,body:'no unknown model'}
    armed=true
    const result=transport==='tool' ? await h.tool('command_message_send',input)
      : (await h.post({action:'command-message-send',sourceBindingId:alpha.bindingId,...input})).data
    assert.equal(result.ok,true,JSON.stringify(result))
    assert.equal(result.data.message.deliveryState,'rejected')
    assert.equal(result.data.message.failureCode,'MODEL_REQUIRED')
    assert.equal(h.calls.prompt.length,0)
  })
  test(`message final schedule ${transport} refuses ${endpoint} binding withdrawal after model inspection`,async t=>{
    const h=await fixture(t);await h.ready();const {alpha,beta}=await h.bind()
    const inspect=h.controller.inspect
    let armed=false,seen=0,revoked=false
    h.controller.inspect=async id=>{
      const snapshot=await inspect(id)
      if(armed && id==='sb' && ++seen>=2 && !revoked){
        revoked=true
        const store=createSessionRootStore({root:h.root})
        try{
          const binding=endpoint==='sa'?alpha:beta
          store.reserve({actor:'owner',operationId:'final-revoke',fingerprint:'test-final-revoke'})
          store.unbind('owner','final-revoke',{...binding,expectedRevision:binding.revision})
        } finally {store.close()}
      }
      return snapshot
    }
    const input={requestId:'final-binding',targetBindingId:beta.bindingId,expectedRevision:1,body:'no revoked binding'}
    armed=true
    const result=transport==='tool' ? await h.tool('command_message_send',input)
      : (await h.post({action:'command-message-send',sourceBindingId:alpha.bindingId,...input})).data
    assert.equal(revoked,true)
    assert.equal(result.ok,true,JSON.stringify(result))
    assert.equal(result.data.message.deliveryState,'rejected')
    assert.ok(['BINDING_NOT_FOUND','BINDING_STALE'].includes(result.data.message.failureCode))
    assert.equal(h.calls.prompt.length,0)
  })
}

test('rc2 HTTP/tool delivery re-inspect trusted models and reject unknown while binding is allowed',async t=>{
  const h=await fixture(t);await h.ready();h.sessions.get('sb').events=[]
  const {alpha,beta}=await h.bind()
  assert.equal(beta.modelState,'model-required')
  const input={requestId:'no-default',targetBindingId:beta.bindingId,expectedRevision:1,body:'must not send'}
  assert.equal((await h.tool('command_message_send',input)).error.code,'MODEL_REQUIRED')
  assert.equal((await h.post({action:'command-message-send',sourceBindingId:alpha.bindingId,...input})).data.error.code,'MODEL_REQUIRED')
  assert.equal(h.calls.prompt.length,0)
  h.controller.inspect=async()=>{throw Object.assign(Error('denied'),{code:'HOST_PERMISSION_DENIED',status:403})}
  assert.equal((await h.post({action:'session-root-list',workspaceId:'wb'})).data.error.code,'HOST_PERMISSION_DENIED')
})
