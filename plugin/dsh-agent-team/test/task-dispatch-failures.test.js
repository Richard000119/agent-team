import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdir,rename,rm,readFile} from 'node:fs/promises'
import {join} from 'node:path'
import {dispatchFixture} from './task-dispatch-fixtures.mjs'
import {createTaskDispatchService} from '../src/task-dispatch-service.js'
import {managerStore} from '../src/manager-store.js'
import {createCommandOutcomes} from '../src/command-outcome.js'
import {createSessionRootStore} from '../src/session-root-store.js'
import {createSessionDelivery} from '../src/session-delivery.js'

test('receipt persistence failure returns unknown, retains original reservation and never redelivers',async t=>{
  const h=await dispatchFixture(t),path=join(h.a.path,'.agent-team-manager','management.json'),backup=path+'.backup'
  h.behavior(async()=>{await rename(path,backup);await mkdir(path);return {accepted:true}})
  const result=await h.send()
  assert.equal(result.body.command.status,'unknown');assert.equal(result.body.delivery.failureCode,'DELIVERY_PERSISTENCE_UNKNOWN')
  await rm(path,{recursive:true});await rename(backup,path)
  assert.equal((await h.status()).body.command.status,'unknown')
  assert.equal((await h.send()).body.replayed,true);assert.equal(h.prompts.length,1)
})

test('tool abort before dispatch causes no host call; abort after admission remains unknown and no replay',async t=>{
  const h=await dispatchFixture(t);await h.bind()
  const input={workspaceId:'a',operationId:'abort-before',target:{kind:'session',sessionId:'root-a'},text:'go',confirmed:true}
  const early=new AbortController();early.abort()
  assert.equal((await h.tool('task_dispatch',input,'root-a',early.signal)).ok,false);assert.equal(h.prompts.length,0)
  const controller=new AbortController();let entered
  const started=new Promise(resolve=>{entered=resolve})
  h.behavior(async()=>{entered();return new Promise(()=>{})})
  const sending=h.tool('task_dispatch',{...input,operationId:'abort-after'},'root-a',controller.signal)
  await started;controller.abort()
  const result=await sending;assert.equal(result.data.command.status,'unknown')
  assert.equal((await h.send({operationId:'abort-after',text:'go'})).body.replayed,true);assert.equal(h.prompts.length,1)
})

test('member delivery timeout aborts wait and ignores a late accepted receipt without redelivery',async t=>{
  const h=await dispatchFixture(t),outcomes=createCommandOutcomes({root:h.a.path}),manager=managerStore(h.a.path)
  let calls=0,late,hostSignal
  const service=createTaskDispatchService({timeoutMs:15,resolveContext:async()=>({stores:{manager,outcomes}}),authorizeRead:async()=>{},
    authorizeTarget:async()=>({sessionId:'child-a',parentSessionId:'root-a',mechanism:'subagent-prompt'}),
    memberPrompt:async(_,signal)=>{calls++;hostSignal=signal;return new Promise(resolve=>{late=resolve})}})
  t.after(async()=>{await service.close();await outcomes.close()})
  const input={workspaceId:'a',operationId:'timeout',target:{kind:'member',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a'},text:'go',confirmed:true}
  assert.equal((await service.request('task-dispatch',{kind:'owner'},input)).command.status,'unknown')
  assert.equal(hostSignal.aborted,true);late({accepted:true});await new Promise(resolve=>setImmediate(resolve))
  assert.equal((await service.request('task-dispatch',{kind:'owner'},input)).command.status,'unknown');assert.equal(calls,1)
})

test('missing or forged TaskRef and malformed optional identity refuse before host',async t=>{
  const h=await dispatchFixture(t)
  const ref={workspaceId:'a',workspaceKey:'forged',missionId:'m',missionGeneration:'1',taskEntityId:'t',taskGeneration:'1',taskId:'T'}
  assert.equal((await h.send({taskRef:ref})).body.error.code,'TASK_BINDING_UNAVAILABLE')
  for(const patch of [{projectId:{}},{legacySlug:[]},{workspaceId:'b'},{taskGeneration:''}])assert.ok((await h.send({taskRef:{...ref,...patch}})).status>=400)
  assert.equal(h.prompts.length,0)
})

test('tool project scope cannot cross workspaces; overall commander can dispatch to registered B',async t=>{
  const h=await dispatchFixture(t,{multi:true});await h.bind();await h.bind('root-b','b')
  const input={workspaceId:'b',operationId:'cross',target:{kind:'session',sessionId:'root-b'},text:'go',confirmed:true}
  assert.equal((await h.tool('task_dispatch',input)).error.code,'MANAGEMENT_FORBIDDEN');assert.equal(h.prompts.length,0)
  // Explicitly move A into the independent overall slot; the project revision is irrelevant.
  const overall=await h.post({contractVersion:1,action:'session-root-bind',workspaceId:'a',operationId:'overall',sessionId:'root-a',slot:'overall-commander',expectedRevision:0},'/api/agent-team/session-link')
  // A session cannot occupy two slots; use the existing project binding as the
  // separate negative case rather than silently replacing it.
  assert.equal(overall.status,409);assert.equal(h.prompts.length,0)
  const h2=await dispatchFixture(t,{multi:true});await h2.bind('root-a','a','overall-commander');await h2.bind('root-b','b')
  assert.equal((await h2.tool('task_dispatch',input)).ok,true);assert.equal(h2.prompts.length,1)
  h2.registry.archivedSessionIds.push('root-a')
  assert.equal((await h2.tool('task_dispatch_status',{workspaceId:'b',operationId:'cross'})).ok,false)
})

test('model-required source denies tool writes while original-ID status stays readable',async t=>{
  const h=await dispatchFixture(t);await h.bind();await h.send()
  const store=createSessionRootStore({root:h.a.path})
  store.reserve({actor:'fixture',operationId:'created-without-model',fingerprint:'fixture',action:'ensure',input:{mode:'new'},sessionId:'root-a',modelState:'model-required'})
  store.close()
  h.sessions.get('root-a').events = [] // No current host model proof; journal declarations cannot grant execution.
  const sent=await h.tool('task_dispatch',{workspaceId:'a',operationId:'blocked-model',target:{kind:'session',sessionId:'root-a'},text:'go',confirmed:true})
  assert.equal(sent.error.code,'MODEL_REQUIRED')
  assert.equal((await h.tool('task_dispatch_status',{workspaceId:'a',operationId:'op-1'})).ok,true)
  assert.equal(h.prompts.length,1)
})

test('binding takeover during durable registration is rechecked before host dispatch',async t=>{
  const h=await dispatchFixture(t),binding=await h.bind()
  h.a.sessionIds.push('replacement')
  h.sessions.set('replacement',{header:{id:'replacement',cwd:h.a.path},events:[]})
  const inspect=h.controller.inspect;let changed=false
  h.controller.inspect=async(id,...rest)=>{
    const value=await inspect(id,...rest)
    const ledger=await readFile(join(h.a.path,'.agent-team-manager','management.json'),'utf8').then(JSON.parse).catch(()=>null)
    if(id==='root-a'&&!changed&&ledger?.commands?.some(row=>row.operationId==='op-1')){changed=true;await h.bind('replacement','a','project-commander',1)}
    return value
  }
  const result=await h.send({target:{kind:'commander',bindingId:binding.bindingId,expectedRevision:binding.revision}})
  assert.ok(result.status>=400,JSON.stringify(result.body));assert.equal(h.prompts.length,0)
  assert.equal((await h.status()).body.command.status,'rejected')
  assert.equal((await h.send({target:{kind:'commander',bindingId:binding.bindingId,expectedRevision:binding.revision}})).body.replayed,true)
})

test('model withdrawal in final host inspection rejects prepared unbound and bound ordinary delivery',async t=>{
  for(const bound of [false,true]) {
    const h=await dispatchFixture(t)
    const binding=bound?await h.bind():null
    const inspect=h.controller.inspect;let prepared=false,withdrawn=false
    const controllerPrompt=h.controller.prompt
    // The adapter resolves prompt only after service preparation. Withdraw at
    // the next host model inspection, i.e. inside the final delivery guard.
    Object.defineProperty(h.controller,'prompt',{configurable:true,get(){if(new Error().stack.includes('session-delivery.js'))prepared=true;return controllerPrompt}})
    h.controller.inspect=async(id,...rest)=>{
      if(prepared&&id==='root-a') {withdrawn=true;h.sessions.get(id).events=[]}
      return inspect(id,...rest)
    }
    const target=bound?{kind:'commander',bindingId:binding.bindingId,expectedRevision:binding.revision}:{kind:'session',sessionId:'root-a'}
    const result=await h.send({target})
    assert.equal(withdrawn,true,'final host inspection must run after delivery preparation')
    assert.equal(result.status,200,JSON.stringify(result.body))
    assert.equal(result.body.command.status,'rejected');assert.equal(result.body.delivery.failureCode,'MODEL_REQUIRED')
    assert.equal(h.prompts.length,0)
    assert.equal((await h.status()).body.command.status,'rejected')
    assert.equal((await h.send({target})).body.replayed,true);assert.equal(h.prompts.length,0)
  }
})

test('real member entry awaits final model inspection and rejects withdrawal before host',async t=>{
  const h=await dispatchFixture(t);await h.bind()
  const inspect=h.controller.inspect;let durableInspections=0
  h.controller.inspect=async(id,...rest)=>{
    const ledger=await readFile(join(h.a.path,'.agent-team-manager','management.json'),'utf8').then(JSON.parse).catch(()=>null)
    if(id==='root-a'&&ledger?.commands?.length&&++durableInspections===6)h.sessions.get(id).events=[]
    return inspect(id,...rest)
  }
  const result=await h.send({target:{kind:'member',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a'}})
  assert.equal(durableInspections,6)
  assert.equal(result.status,200,JSON.stringify(result.body))
  assert.equal(result.body.command.status,'rejected');assert.equal(result.body.delivery.failureCode,'MODEL_REQUIRED')
  assert.equal(h.prompts.length,0);assert.equal((await h.status()).body.command.status,'rejected')
})

for(const member of [false,true])test(`final awaited preparation keeps synchronous gate at host edge (${member?'member':'ordinary'})`,async t=>{
  const h=await dispatchFixture(t),manager=managerStore(h.a.path),outcomes=createCommandOutcomes({root:h.a.path})
  let preparations=0,hostCalls=0,allowed=true
  const abort=new AbortController()
  const service=createTaskDispatchService({resolveContext:async()=>({stores:{manager,outcomes}}),authorizeRead:async()=>{},
    authorizeTarget:async()=>Object.defineProperty({sessionId:member?'child-a':'root-a',parentSessionId:'root-a',mechanism:member?'subagent-prompt':'session-controller-prompt'},'recheckAuthorization',{value:async()=>{
      await Promise.resolve()
      if(++preparations===4)allowed=false // Delivery scheduler's final awaited preparation.
      return ()=>{if(!allowed)throw Object.assign(Error('revoked'),{code:'BINDING_STALE'})}
    }}),
    delivery:createSessionDelivery({lookup:()=>({prompt(){hostCalls++;return {accepted:true}}})}),
    memberPrompt(){hostCalls++;return {accepted:true}}})
  t.after(async()=>{await service.close();await outcomes.close()})
  const target=member?{kind:'member',rootSessionId:'root-a',parentSessionId:'root-a',childSessionId:'child-a'}:{kind:'session',sessionId:'root-a'}
  const result=await service.request('task-dispatch',{kind:'owner'},{workspaceId:'a',operationId:'final-gate',target,text:'go',confirmed:true},{signal:abort.signal})
  assert.equal(preparations,4);assert.equal(hostCalls,0)
  assert.equal(result.command.status,'rejected');assert.equal(result.delivery.failureCode,'BINDING_STALE')
})

test('session delivery retains synchronous beforeDispatch compatibility without microtask gap',async()=>{
  let allowed=true,calls=0
  const delivery=createSessionDelivery({lookup:()=>({prompt(){assert.equal(allowed,true);calls++;return {accepted:true}}})})
  const result=await delivery.deliver({requestId:'legacy',sessionId:'s',text:'go',beforeDispatch(){queueMicrotask(()=>{allowed=false})}})
  assert.equal(result.status,'accepted');assert.equal(calls,1)
  const failed=await delivery.deliver({requestId:'legacy-reject',sessionId:'s',text:'go',beforeDispatch(){throw Object.assign(Error('stale'),{code:'BINDING_STALE'})}})
  assert.equal(failed.status,'rejected');assert.equal(failed.failureCode,'BINDING_STALE');assert.equal(calls,1)
})

test('ordinary delivery abort during async preparation never calls host after late resolution',async()=>{
  const abort=new AbortController();let calls=0,release,entered
  const started=new Promise(resolve=>{entered=resolve})
  const delivery=createSessionDelivery({lookup:()=>({prompt(){calls++;return {accepted:true}}})})
  const sending=delivery.deliver({requestId:'cancel-prepare',sessionId:'s',text:'go',signal:abort.signal,prepareDispatch:async()=>{entered();await new Promise(resolve=>{release=resolve});return ()=>{}}})
  await started;abort.abort()
  assert.equal((await sending).status,'rejected');release()
  await new Promise(resolve=>setImmediate(resolve));assert.equal(calls,0)
})

test('reservation race applies record read authorization before returning another callers receipt',async t=>{
  const h=await dispatchFixture(t),manager=managerStore(h.a.path),outcomes=createCommandOutcomes({root:h.a.path})
  let stale=false,calls=0
  const service=createTaskDispatchService({resolveContext:async()=>({stores:{outcomes,manager:{...manager,findCommand:(...args)=>stale?null:manager.findCommand(...args)}}}),
    authorizeRead:async(auth,_,command)=>{if(command&&command.actor.sessionId!==auth.sessionId)throw Object.assign(Error('denied'),{code:'MANAGEMENT_FORBIDDEN',status:403})},
    authorizeTarget:async()=>({sessionId:'root-a',mechanism:'session-controller-prompt'}),delivery:{deliver:async()=>{calls++;return {status:'accepted',accepted:true}}}})
  t.after(async()=>{await service.close();await outcomes.close()})
  const input={workspaceId:'a',operationId:'race',target:{kind:'session',sessionId:'root-a'},text:'go',confirmed:true}
  await service.request('task-dispatch',{kind:'session',sessionId:'one'},input)
  stale=true // Simulate the initial read that ran before the other writer's commit.
  await assert.rejects(service.request('task-dispatch',{kind:'session',sessionId:'two'},input),{code:'MANAGEMENT_FORBIDDEN'})
  assert.equal(calls,1)
})

test('a registered ordinary session without cwd can be listed, bound and used for dispatch',async t=>{
  const h=await dispatchFixture(t)
  const root=h.sessions.get('root-a')
  delete root.header.cwd
  const listed=await h.post({contractVersion:1,action:'session-root-list',workspaceId:'a'},'/api/agent-team/session-link')
  assert.equal(listed.status,200,JSON.stringify(listed.body))
  assert.ok(listed.body.data.sessions.some(row=>row.sessionId==='root-a'))
  await h.bind()
  const sent=await h.send()
  assert.equal(sent.status,200,JSON.stringify(sent.body))
  assert.equal(h.prompts.length,1)
  root.header.cwd=h.b.path
  const denied=await h.send({operationId:'foreign-cwd'})
  assert.equal(denied.status,403,JSON.stringify(denied.body))
  assert.equal(h.prompts.length,1)
})
