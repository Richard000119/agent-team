import test from 'node:test'
import assert from 'node:assert/strict'
import {readFile,writeFile,mkdir,stat} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {dispatchFixture} from './task-dispatch-fixtures.mjs'

test('actual apply owner route durably writes hash/identity/outcome before ordinary prompt, replay and conflict',async t=>{
  const h=await dispatchFixture(t),sent=await h.send()
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.command.operationId,'op-1')
  assert.equal(sent.body.command.status,'accepted');assert.equal(sent.body.command.outcome.status,'unverified')
  assert.equal(sent.body.command.textHash,createHash('sha256').update('真实 UTF-8 指令').digest('hex'))
  assert.equal(h.beforePrompt[0].ledger.commands.length,1)
  const record=Object.values(h.beforePrompt[0].outcomes.records)[0]
  assert.equal(record.textHash,sent.body.command.textHash);assert.equal(record.taskIdentity.unknownReason,'IDENTITY_UNKNOWN')
  assert.equal(h.prompts[0].request.requestId,'op-1');assert.ok(h.prompts[0].signal instanceof AbortSignal)
  assert.equal((await h.send()).body.replayed,true);assert.equal((await h.send({text:'changed'})).body.error.code,'REQUEST_ID_CONFLICT')
  assert.equal(h.prompts.length,1)
})

test('owner ordinary unbound sessions require current host model evidence, not deployment defaults',async t=>{
  const h=await dispatchFixture(t)
  h.sessions.get('root-a').events=[]
  const refused=await h.send()
  assert.equal(refused.status,409,JSON.stringify(refused.body))
  assert.equal(refused.body.error.code,'MODEL_REQUIRED');assert.equal(h.prompts.length,0)
  h.sessions.get('root-a').events=[{type:'model/selection',data:{provider:'p',model:'known-unbound'}}]
  const sent=await h.send({operationId:'known-unbound'})
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.command.status,'accepted')
  assert.equal(h.prompts.length,1);assert.equal(h.prompts[0].request.sessionId,'root-a')
  const wrong=await h.send({operationId:'wrong-owner',workspaceId:'b'})
  assert.equal(wrong.status,403);assert.equal(h.prompts.length,1)
})

test('default unifiedDispatch flag disables new delivery but status remains advertised; no host call',async t=>{
  const h=await dispatchFixture(t,{enabled:false})
  assert.equal((await h.send()).body.error.code,'DISPATCH_DISABLED')
  assert.equal((await h.status()).body.error.code,'OPERATION_NOT_FOUND');assert.equal(h.prompts.length,0)
})

test('manager reserve and durable outcome failure each prevent prompt with queryable rejection',async t=>{
  const h=await dispatchFixture(t)
  await mkdir(join(h.a.path,'.agent-team-manager','management.json'))
  assert.equal((await h.send()).status,503);assert.equal(h.prompts.length,0)
  const h2=await dispatchFixture(t)
  await mkdir(join(h2.a.path,'.agent-team-manager','outcomes.json'))
  const rejected=await h2.send()
  assert.equal(rejected.status,503);assert.equal(h2.prompts.length,0)
  assert.equal((await h2.status()).body.command.status,'rejected')
  assert.equal((await h2.send()).body.replayed,true);assert.equal(h2.prompts.length,0)
})

test('management durable-write red probe is fixed without requiring the new flag',async t=>{
  const h=await dispatchFixture(t,{enabled:false})
  await h.bind()
  const item=await h.post({action:'attention',workspaceId:'a',operation:'create',kind:'blocked',title:'Need input',detail:'x',priority:'P0'})
  await mkdir(join(h.a.path,'.agent-team-manager','outcomes.json'))
  const result=await h.post({action:'management-dispatch',workspaceId:'a',decisionId:item.body.item.id,managementAction:'provide-context',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a',requestId:'mg-1',text:'work',confirmed:true})
  assert.equal(result.status,503);assert.equal(h.prompts.length,0)
})

test('concurrent identical operations prompt once; different task/body/target conflict after durable reservation',async t=>{
  const h=await dispatchFixture(t)
  const results=await Promise.all(Array.from({length:8},()=>h.send()))
  assert.ok(results.every(result=>result.status===200),JSON.stringify(results))
  assert.equal(h.prompts.length,1)
  const changed=await h.send({target:{kind:'session',sessionId:'root-b'}})
  assert.equal(changed.body.error.code,'REQUEST_ID_CONFLICT')
})

test('unknown host result and restart query/replay/reconcile use only original rpc id',async t=>{
  const h=await dispatchFixture(t)
  h.behavior(async request=>{h.sessions.get('root-a').events.push({type:'user/message',seq:5,data:{source:{rpcId:request.requestId}}});throw Error('admitted then disconnected')})
  assert.equal((await h.send()).body.command.status,'unknown');await h.close()
  const reopened=await dispatchFixture(t,{rootPath:h.base})
  reopened.sessions.get('root-a').events.push(...h.sessions.get('root-a').events)
  assert.equal((await reopened.status()).body.command.status,'unknown')
  assert.equal((await reopened.send()).body.replayed,true);assert.equal(reopened.prompts.length,0)
  const result=await reopened.post({action:'task-dispatch-reconcile',workspaceId:'a',operationId:'op-1'})
  assert.equal(result.body.command.status,'accepted');assert.equal(reopened.prompts.length,0)
  assert.equal(result.body.outcome.outcome,'unknown');await reopened.close()
})

test('commander revision and real member lineage are checked before host; synchronous claim attributes',async t=>{
  const h=await dispatchFixture(t),binding=await h.bind()
  const stale=await h.send({target:{kind:'commander',bindingId:binding.bindingId,expectedRevision:99}})
  assert.equal(stale.body.error.code,'BINDING_STALE');assert.equal(h.prompts.length,0)
  h.behavior(async request=>{
    h.emit('agent/inbox/claimed',{message:{id:'m',source:{rpcId:request.requestId}},turn:1,agent:{id:request.childSessionId}})
    h.emit('session/event',{id:request.childSessionId},{type:'turn/end',time:Date.now(),seq:10,data:{turn:1,reason:{kind:'completed'}}})
    return {messageId:'m'}
  })
  const sent=await h.send({target:{kind:'member',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a'}})
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.outcome.outcome,'succeeded')
  assert.equal(sent.body.command.outcome.status,'unverified');assert.equal(h.prompts[0].channel,'member')
  const wrong=await h.send({operationId:'wrong',target:{kind:'member',rootSessionId:'root-a',parentSessionId:'root-b',childSessionId:'child-a'}})
  assert.equal(wrong.status,403);assert.equal(h.prompts.length,1)
})

test('session tool uses execution identity, same durable service and rejects JSON identity injection',async t=>{
  const h=await dispatchFixture(t);await h.bind()
  assert.ok(h.definitions.has('task_dispatch'))
  const args={workspaceId:'a',operationId:'tool-1',target:{kind:'member',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a'},text:'tool instruction',confirmed:true}
  const sent=await h.tool('task_dispatch',args)
  assert.equal(sent.ok,true,JSON.stringify(sent));assert.equal(sent.data.command.actor.sessionId,'root-a')
  assert.equal((await h.tool('task_dispatch_status',{workspaceId:'a',operationId:'tool-1'})).data.command.operationId,'tool-1')
  assert.equal((await h.tool('task_dispatch',{...args,callerSessionId:'root-a'})).ok,false)
  assert.equal(h.prompts.length,1)
})

test('cross-root same-name workspaces isolate durable operation IDs and status',async t=>{
  const h=await dispatchFixture(t,{multi:true})
  const one=await h.send(),two=await h.send({workspaceId:'b',target:{kind:'session',sessionId:'root-b'}})
  assert.equal(one.status,200,JSON.stringify(one.body));assert.equal(two.status,200,JSON.stringify(two.body))
  assert.notEqual(one.body.command.id,two.body.command.id);assert.equal(h.prompts.length,2)
  assert.equal((await h.status('op-1','b')).body.command.target.sessionId,'root-b')
  const before=h.prompts.length
  assert.equal((await h.send({operationId:'wrong',workspaceId:'b',target:{kind:'session',sessionId:'root-a'}})).status,403)
  assert.equal(h.prompts.length,before)
})

test('org.json-only red probe refuses role authority; roots-backed org dispatch uses manager/outcomes and leaves legacy receipts untouched',async t=>{
  const h=await dispatchFixture(t,{enabled:false})
  const path=join(h.a.path,'.agent-team-manager','org.json')
  const raw={version:2,overallCommander:null,projects:{a:{profile:{id:'dev',label:'Dev',source:'template',roles:[]},commander:{sessionId:'root-a',source:'manual',declaredAt:new Date().toISOString()},roles:{},history:[]}},history:[],requests:{},dispatches:{}}
  await writeFile(path,JSON.stringify(raw))
  const args={action:'org-dispatch',workspaceId:'a',requestId:'org-1',text:'work',confirmed:true}
  const refused=await h.post(args);assert.equal(refused.body.code,'ROLE_NOT_BOUND');assert.equal(h.prompts.length,0)
  await h.bind()
  const sent=await h.post(args);assert.equal(sent.status,200,JSON.stringify(sent.body))
  assert.equal(sent.body.command.operationId,'org-1');assert.equal(h.beforePrompt[0].ledger.commands.length,1)
  assert.deepEqual(JSON.parse(await readFile(path,'utf8')),raw)
  assert.equal((await h.post(args)).body.replayed,true);assert.equal(h.prompts.length,1)
})

test('agent-message legacy path is durable across replay; interrupt never registers a command',async t=>{
  const h=await dispatchFixture(t,{enabled:false})
  await h.bind()
  const args={action:'agent-message',workspaceId:'a',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a',text:'work',requestId:'agent-1'}
  assert.equal((await h.post(args)).status,200);assert.equal((await h.post(args)).body.replayed,true)
  assert.equal(h.prompts.length,1)
  assert.equal((await h.post({...args,text:'changed'})).body.code,'REQUEST_ID_CONFLICT')
  h.ctx.subagents.interruptByParent=()=>{}
  assert.equal((await h.post({...args,action:'agent-interrupt'})).status,200)
  assert.equal(JSON.parse(await readFile(join(h.a.path,'.agent-team-manager','management.json'),'utf8')).commands.length,1)
})

test('invalid fields, uninitialized root, unbound member and absent subscriptions refuse before prompt',async t=>{
  const h=await dispatchFixture(t)
  for(const patch of [{confirmed:false},{text:'x'.repeat(30001)},{cwd:h.a.path},{target:{kind:'session',sessionId:'child-a'}},{taskRef:{workspaceId:'b'}}])assert.ok((await h.send(patch)).status>=400)
  assert.equal((await h.send({target:{kind:'member',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a'}})).body.error.code,'ROLE_NOT_BOUND')
  const h2=await dispatchFixture(t,{subscription:false})
  const unavailable=await h2.send()
  assert.equal(unavailable.body.error.code,'CAPABILITY_UNAVAILABLE')
  assert.equal(unavailable.body.error.reasons?.taskDispatch ?? unavailable.body.reasons?.taskDispatch,'OUTCOME_SUBSCRIPTION_UNAVAILABLE')
  assert.equal(h.prompts.length+h2.prompts.length,0)
})

test('rc2 owner manages and dispatches to selected B while legacy ledger flag is off',async t=>{
  const h=await dispatchFixture(t,{multi:false})
  const binding=await h.bind('root-b','b')
  const sent=await h.send({workspaceId:'b',operationId:'cross-selected-b',target:{kind:'commander',bindingId:binding.bindingId,expectedRevision:binding.revision}})
  assert.equal(sent.status,200,JSON.stringify(sent.body))
  assert.equal(h.prompts[0].request.sessionId,'root-b')
  const bLedger=JSON.parse(await readFile(join(h.b.path,'.agent-team-manager','management.json'),'utf8'))
  assert.equal(bLedger.commands[0].operationId,'cross-selected-b')
  await assert.rejects(readFile(join(h.a.path,'.agent-team-manager','management.json'),'utf8'),e=>e.code==='ENOENT')
})

test('existing overview commands enumerates durable history after restart without a local operation journal',async t=>{
  const h=await dispatchFixture(t),sent=await h.send()
  await h.close()
  const reopened=await dispatchFixture(t,{rootPath:h.base})
  const result=await reopened.post({action:'overview'})
  assert.equal(result.status,200,JSON.stringify(result.body))
  const command=result.body.commands.find(row=>row.id===sent.body.command.id)
  assert.equal(command.operationId,'op-1');assert.equal(command.text,'真实 UTF-8 指令')
  assert.equal(command.textHash,sent.body.command.textHash);assert.equal(command.deliveryTarget.sessionId,'root-a')
  assert.equal(command.taskIdentity.unknownReason,'IDENTITY_UNKNOWN');assert.equal(command.status,'accepted')
  assert.equal(reopened.prompts.length,0)
  await reopened.close()
})
