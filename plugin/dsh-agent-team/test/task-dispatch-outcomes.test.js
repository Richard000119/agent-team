import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,rm,mkdir} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createCommandOutcomes} from '../src/command-outcome.js'

test('two instances preserve same-stage delivery evidence when an old snapshot flushes another command',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dispatch-outcomes-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const input={workspaceId:'w',requestId:'x',commandId:'c',childSessionId:'child',textHash:'hash'}
  const a=createCommandOutcomes({root});await a.registerDurable(input)
  const b=createCommandOutcomes({root})
  a.observe('session/event',{id:'child'},{type:'agent/inbox/spliced',seq:7,time:1234,
    data:{inserted:[{id:'message-x',source:{kind:'user',rpcId:'x'}}]}})
  await a.flush()
  assert.equal(a.get(input).state,'registered')
  await b.registerDurable({...input,requestId:'y',commandId:'d'})
  const c=createCommandOutcomes({root})
  const record=c.get(input)
  assert.equal(record.messageId,'message-x');assert.equal(record.deliveredSeq,7)
  assert.equal(record.deliveryRpcId,'x');assert.equal(record.deliveryRpcMatch,true)
  // A cold instance can still attribute a live claim with only the host message ID.
  c.observe('agent/inbox/claimed',{agent:{id:'child'},message:{id:'message-x'},turn:3})
  c.observe('session/event',{id:'child'},{type:'turn/end',seq:9,time:2345,data:{turn:3,reason:{kind:'completed'}}})
  await c.flush()
  await b.registerDurable({...input,requestId:'z',commandId:'e'})
  const reopened=createCommandOutcomes({root})
  assert.equal(reopened.get(input).state,'settled');assert.equal(reopened.describe(input).outcome,'succeeded')
  await Promise.all([a.close(),b.close(),c.close(),reopened.close()])
})

test('durable outcome errors are visible and a repaired retry obtains a real disk acknowledgement',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dispatch-outcomes-fail-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const dir=join(root,'.agent-team-manager','outcomes.json');await mkdir(dir,{recursive:true})
  const table=createCommandOutcomes({root}),input={workspaceId:'w',requestId:'r',childSessionId:'s'}
  await assert.rejects(table.registerDurable(input),{code:'STORAGE_UNAVAILABLE'})
  assert.ok(table.errors().some(row=>row.scope==='write'))
  await rm(dir,{recursive:true});await table.registerDurable(input)
  const reopened=createCommandOutcomes({root});assert.equal(reopened.get(input).requestId,'r')
  await table.close();await reopened.close()
})

test('two instances fail closed on contradictory message evidence instead of overwriting disk',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dispatch-outcomes-conflict-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const input={workspaceId:'w',requestId:'r',childSessionId:'s'}
  const a=createCommandOutcomes({root});await a.registerDurable(input)
  const b=createCommandOutcomes({root})
  const spliced=id=>[{id:'s'},{type:'agent/inbox/spliced',seq:1,time:1234,data:{inserted:[{id,source:{rpcId:'r'}}]}}]
  a.observe('session/event',...spliced('one'));await a.flush()
  b.observe('session/event',...spliced('two'));await b.flush()
  assert.ok(b.errors().some(row=>row.message.includes('证据冲突')))
  assert.equal(b.get(input).messageId,'one')
  await b.registerDurable(input)
  await b.registerDurable({...input,requestId:'unrelated'})
  const cold=createCommandOutcomes({root});assert.equal(cold.get(input).messageId,'one')
  await a.close();await b.close();await cold.close()
})

test('rejected identity conflict restores disk authority and allows unrelated durable registration',async t=>{
  const root=await mkdtemp(join(tmpdir(),'dispatch-outcomes-identity-'))
  t.after(()=>rm(root,{recursive:true,force:true}))
  const original={workspaceId:'w',requestId:'x',commandId:'a',childSessionId:'s',textHash:'hash'}
  const a=createCommandOutcomes({root}),b=createCommandOutcomes({root})
  await a.registerDurable(original)
  await assert.rejects(b.registerDurable({...original,commandId:'b'}),{code:'STORAGE_UNAVAILABLE'})
  assert.equal(b.get(original).commandId,'a')
  await assert.rejects(b.registerDurable({...original,commandId:'b'}),{code:'REQUEST_ID_CONFLICT'})
  await b.registerDurable({...original,requestId:'y',commandId:'y'})
  const cold=createCommandOutcomes({root});assert.equal(cold.get(original).commandId,'a')
  assert.equal(cold.get({workspaceId:'w',requestId:'y'}).commandId,'y')
  await a.close();await b.close();await cold.close()
})
