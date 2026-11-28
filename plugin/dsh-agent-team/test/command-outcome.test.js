import test from 'node:test'
import {seedRootBinding} from './helpers/roots-binding.js'
import assert from 'node:assert/strict'
import { copyFile,mkdir,mkdtemp,readFile,realpath,rm,stat,writeFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHooks } from 'node:module'

import {
  OUTCOME,REASON_KINDS,REASON_OUTCOME,IGNORED_EVENTS,
  createCommandOutcomes,deriveOutcome,emptyState,eventFromClaimed,eventFromSession,keyOf,mapTurnEndReason,reduceEvent,
} from '../src/command-outcome.js'

// The plugin entry imports @deepseek-ai/schemastery, which only resolves inside
// the installed DSH profile. Same test-only stub as test/p0-host.test.js.
registerHooks({
  resolve(specifier,context,next){
    if(specifier==='@deepseek-ai/schemastery')return {url:new URL('./p0-support/schema-stub.js',import.meta.url).href,shortCircuit:true}
    return next(specifier,context)
  }
})
const { apply } = await import('../src/index.js')
const PYTHON = process.env.TEAM_TEST_PYTHON ?? 'unused-python'
const hostCleanup=new Map()
async function disposeTestRoot(root){
  await hostCleanup.get(root)?.()
  hostCleanup.delete(root)
  await rm(root,{recursive:true,force:true})
}

// ---------- fixtures ----------

const CHILD = 'child-1'
const PARENT = 'root-1'
const WS = 'ws-outcome'

const splicedEvent = (sessionId,{messageId,rpcId,seq=1,time=1000,sourceKind='user'}={}) =>
  eventFromSession({id:sessionId},{type:'agent/inbox/spliced',seq,time,data:{target:'next-turn',start:0,inserted:[{id:messageId,source:{kind:sourceKind,...(rpcId===undefined?{}:{rpcId})}}]}})

const claimedEvent = (agentId,{messageId,turn,rpcId,sourceKind='user'}={}) =>
  eventFromClaimed({message:{id:messageId,source:{kind:sourceKind,...(rpcId===undefined?{}:{rpcId})}},turn,agent:{id:agentId}})

const turnEndEvent = (sessionId,{turn,kind,seq=9,time=2000}={}) =>
  eventFromSession({id:sessionId},{type:'turn/end',seq,time,data:{turn,reason:kind===undefined?null:{kind}}})

const rawEvent = (sessionId,type,data={},seq=1,time=1000) => eventFromSession({id:sessionId},{type,seq,time,data})

const apply_ = (state,inputs) => inputs.reduce((current,input)=>reduceEvent(current,input).state,state)

function withRecord({requestId='req-1',childSessionId=CHILD,workspaceId=WS,registeredAt='2026-11-20T00:00:00.000Z'}={}){
  const state = emptyState()
  state.records[keyOf(workspaceId,requestId)] = {
    requestId,commandId:'cmd-1',workspaceId,parentSessionId:PARENT,childSessionId,textHash:'hash',
    state:'registered',registeredAt,messageId:null,turn:null,
    deliveredAt:null,deliveredSeq:null,deliverySource:null,deliveryRpcId:null,deliveryRpcMatch:false,
    claimedAt:null,claimSource:null,settledAt:null,settledSeq:null,
    outcome:OUTCOME.UNKNOWN,reasonKind:null,reasonMapped:false,reasonDetail:null,
  }
  return state
}

const frozen = now => ({now,claimTimeoutMs:120000,subscriptionAvailable:true})

// ---------- 1. reason mapping ----------

test('seven TurnEndReason kinds map to an explicit verdict and never silently succeed',()=>{
  assert.deepEqual(REASON_KINDS,['completed','aborted','interrupted','error','blocked','max-tokens','forked'])
  assert.equal(mapTurnEndReason({kind:'completed'}).outcome,OUTCOME.SUCCEEDED)
  assert.equal(mapTurnEndReason({kind:'aborted'}).outcome,OUTCOME.INTERRUPTED)
  assert.equal(mapTurnEndReason({kind:'interrupted'}).outcome,OUTCOME.INTERRUPTED)
  assert.equal(mapTurnEndReason({kind:'error'}).outcome,OUTCOME.FAILED)
  assert.equal(mapTurnEndReason({kind:'blocked'}).outcome,OUTCOME.FAILED)
  // The turn really ended and really cut the work off: reported as truncated,
  // which is neither success nor an uninformative unknown.
  assert.equal(mapTurnEndReason({kind:'max-tokens'}).outcome,OUTCOME.TRUNCATED)
  assert.notEqual(mapTurnEndReason({kind:'max-tokens'}).outcome,OUTCOME.SUCCEEDED)
  // `forked` is a constructor seed reason with no completion meaning.
  assert.equal(mapTurnEndReason({kind:'forked'}).outcome,OUTCOME.UNKNOWN)
  assert.equal(mapTurnEndReason({kind:'forked'}).mapped,true)
  // TurnEndReason is merge-extensible, so a backend-added kind must not succeed.
  const added = mapTurnEndReason({kind:'invented-by-backend'})
  assert.equal(added.outcome,OUTCOME.UNKNOWN)
  assert.equal(added.mapped,false)
  assert.equal(mapTurnEndReason(null).outcome,OUTCOME.UNKNOWN)
  assert.equal(mapTurnEndReason({}).outcome,OUTCOME.UNKNOWN)
  assert.equal(mapTurnEndReason('completed').outcome,OUTCOME.UNKNOWN)
  assert.equal(REASON_OUTCOME.completed,OUTCOME.SUCCEEDED)
})

// ---------- 2. full chain ----------

test('spliced -> claimed -> turn/end closes the chain to succeeded with evidence',()=>{
  let state = withRecord()
  const chain = [
    splicedEvent(CHILD,{messageId:'msg-1',rpcId:'req-1',seq:4,time:1000}),
    claimedEvent(CHILD,{messageId:'msg-1',turn:2,rpcId:'req-1'}),
    turnEndEvent(CHILD,{turn:2,kind:'completed',seq:11,time:2000}),
  ]
  const results = chain.map(input=>{const result=reduceEvent(state,input);state=result.state;return result})
  assert.deepEqual(results.map(r=>r.changed),[true,true,true])
  const record = state.records[keyOf(WS,'req-1')]
  assert.equal(record.state,'settled')
  assert.equal(record.messageId,'msg-1')
  assert.equal(record.turn,2)
  assert.equal(record.deliveredSeq,4)
  assert.equal(record.settledSeq,11)
  assert.equal(record.reasonKind,'completed')
  assert.equal(record.deliveryRpcMatch,true,'rpcId correlation recorded')
  assert.equal(record.deliveredAt,'1970-01-01T00:00:01.000Z')
  assert.equal(record.settledAt,'1970-01-01T00:00:02.000Z')
  const view = deriveOutcome(record,frozen(4000))
  assert.equal(view.outcome,OUTCOME.SUCCEEDED)
  assert.equal(view.basis,'turn/end')
  assert.equal(view.reason,'completed')
})

test('claimed is matched by message id when the claim payload carries no rpcId',()=>{
  let state = withRecord()
  // The host always stamps source.rpcId on a follow-up prompt
  // (dsh-subagent/lib/types/index.js:310-315), so the delivery edge carries it.
  state = apply_(state,[splicedEvent(CHILD,{messageId:'msg-9',rpcId:'req-1',seq:2,time:10})])
  state = apply_(state,[claimedEvent(CHILD,{messageId:'msg-9',turn:1})])
  state = apply_(state,[turnEndEvent(CHILD,{turn:1,kind:'completed'})])
  const record = state.records[keyOf(WS,'req-1')]
  assert.equal(record.messageId,'msg-9')
  assert.equal(record.turn,1)
  assert.equal(record.deliveryRpcMatch,true,'delivery bound through rpcId')
  assert.equal(record.outcome,OUTCOME.SUCCEEDED)
})

test('a message with neither rpcId nor a known message id is never attributed',()=>{
  let state = withRecord()
  state = apply_(state,[splicedEvent(CHILD,{messageId:'msg-orphan',seq:2,time:10})])
  assert.equal(state.records[keyOf(WS,'req-1')].messageId,null)
  assert.equal(state.stats.ignoredBy['spliced-unmatched'],1)
  // A spawn-shaped `source.kind:user` message without rpcId (lib/index.js:1460)
  // is exactly the case that must stay unknown rather than be guessed onto a request.
  const view = deriveOutcome(state.records[keyOf(WS,'req-1')],frozen(Date.parse('2026-11-20T00:00:00.000Z')))
  assert.equal(view.outcome,OUTCOME.UNKNOWN)
  assert.equal(view.reason,'awaiting-claim')
})

test('a command registered after delivery never correlates: live-only edges are unforgeable',()=>{
  // Deliver the exact host edges with no record present, then register.
  let state = withRecord({requestId:'late'})
  const early = emptyState()
  const afterEvents = apply_(early,[
    splicedEvent(CHILD,{messageId:'msg-1',rpcId:'late'}),
    claimedEvent(CHILD,{messageId:'msg-1',turn:1,rpcId:'late'}),
  ])
  assert.deepEqual(Object.keys(afterEvents.records),[],'nothing was registered, so nothing matched')
  assert.equal(afterEvents.stats.ignoredBy['spliced-unmatched'],1)
  assert.equal(afterEvents.stats.ignoredBy['claimed-unmatched'],1)
  // The registered-but-late record therefore only ever sees a later turn/end,
  // which cannot settle it.
  state = apply_(state,[turnEndEvent(CHILD,{turn:1,kind:'completed'})])
  const record = state.records[keyOf(WS,'late')]
  assert.equal(record.state,'registered')
  assert.equal(deriveOutcome(record,frozen(Date.parse(record.registeredAt))).outcome,OUTCOME.UNKNOWN)
})

// ---------- 3. never success without a matching claimed turn/end ----------

test('accepted-but-unclaimed stays unknown and times out to claim-timeout, never success',()=>{
  let state = withRecord({registeredAt:'2026-11-20T00:00:00.000Z'})
  const registeredAt = Date.parse('2026-11-20T00:00:00.000Z')
  let view = deriveOutcome(state.records[keyOf(WS,'req-1')],{...frozen(registeredAt+1000),now:registeredAt+1000})
  assert.equal(view.outcome,OUTCOME.UNKNOWN)
  assert.equal(view.reason,'awaiting-claim')

  // delivery without a claim: still unknown, now with a delivery-specific reason
  state = apply_(state,[splicedEvent(CHILD,{messageId:'msg-1',rpcId:'req-1'})])
  view = deriveOutcome(state.records[keyOf(WS,'req-1')],{...frozen(registeredAt+1000),now:registeredAt+1000})
  assert.equal(view.outcome,OUTCOME.UNKNOWN)
  assert.equal(view.reason,'delivered-not-claimed')

  // past the claim window the verdict is still unknown
  view = deriveOutcome(state.records[keyOf(WS,'req-1')],{...frozen(registeredAt+999999),now:registeredAt+999999})
  assert.equal(view.outcome,OUTCOME.UNKNOWN)
  assert.equal(view.reason,'claim-timeout')

  // a claimed turn with no terminal event is also unknown
  state = apply_(state,[claimedEvent(CHILD,{messageId:'msg-1',turn:3,rpcId:'req-1'})])
  view = deriveOutcome(state.records[keyOf(WS,'req-1')],frozen(registeredAt+999999))
  assert.equal(view.outcome,OUTCOME.UNKNOWN)
  assert.equal(view.reason,'claimed-without-terminal-event')
  assert.equal(view.outcome===OUTCOME.SUCCEEDED,false)
})

test('a turn/end for a different turn or a different session is ignored',()=>{
  let state = withRecord()
  state = apply_(state,[
    splicedEvent(CHILD,{messageId:'msg-1',rpcId:'req-1'}),
    claimedEvent(CHILD,{messageId:'msg-1',turn:5,rpcId:'req-1'}),
  ])
  const before = JSON.stringify(state.records[keyOf(WS,'req-1')])

  for(const wrong of [
    turnEndEvent(CHILD,{turn:4,kind:'completed'}),
    turnEndEvent(CHILD,{turn:6,kind:'completed'}),
    turnEndEvent('other-session',{turn:5,kind:'completed'}),
  ]){
    const result = reduceEvent(state,wrong)
    assert.equal(result.changed,false,'unmatched turn/end must not change the record')
    assert.equal(result.ignored,'turn-end-unmatched')
    assert.equal(JSON.stringify(result.state.records[keyOf(WS,'req-1')]),before)
  }

  // malformed turn numbers are dropped without touching the record
  const malformed = reduceEvent(state,rawEvent(CHILD,'turn/end',{turn:5.5,reason:{kind:'completed'}},7,3000))
  assert.equal(malformed.changed,false)
  assert.equal(malformed.ignored,'turn-end-without-turn')
  assert.equal(JSON.stringify(malformed.state.records[keyOf(WS,'req-1')]),before)

  // the matching one settles it
  const settled = reduceEvent(state,turnEndEvent(CHILD,{turn:5,kind:'error'}))
  assert.equal(settled.changed,true)
  assert.equal(settled.state.records[keyOf(WS,'req-1')].outcome,OUTCOME.FAILED)
})

test('every reason kind driven through the real chain lands on its verdict',()=>{
  const expected = {
    completed:OUTCOME.SUCCEEDED,aborted:OUTCOME.INTERRUPTED,interrupted:OUTCOME.INTERRUPTED,
    error:OUTCOME.FAILED,blocked:OUTCOME.FAILED,'max-tokens':OUTCOME.TRUNCATED,forked:OUTCOME.UNKNOWN,
  }
  for(const [kind,outcome] of Object.entries(expected)){
    let state = withRecord({registeredAt:'2026-11-20T00:00:00.000Z'})
    state = apply_(state,[
      splicedEvent(CHILD,{messageId:`msg-${kind}`,rpcId:'req-1'}),
      claimedEvent(CHILD,{messageId:`msg-${kind}`,turn:1,rpcId:'req-1'}),
      turnEndEvent(CHILD,{turn:1,kind}),
    ])
    const view = deriveOutcome(state.records[keyOf(WS,'req-1')],frozen(Date.parse('2026-11-20T00:00:01.000Z')))
    assert.equal(view.outcome,outcome,`${kind} -> ${outcome}`)
    assert.equal(view.reason,kind)
    assert.equal(view.basis,'turn/end')
  }
})

test('contradictory rpcId or messageId never supplies a live claim or terminal attribution',()=>{
  const key=keyOf(WS,'req-1')
  let state=apply_(withRecord(),[splicedEvent(CHILD,{messageId:'msg-1',rpcId:'req-1'})])
  for(const bad of [claimedEvent(CHILD,{messageId:'other',rpcId:'req-1',turn:1}),claimedEvent(CHILD,{messageId:'msg-1',rpcId:'other',turn:1}),
    splicedEvent(CHILD,{messageId:'msg-1',rpcId:'other'})]){
    const result=reduceEvent(state,bad)
    assert.equal(result.changed,false);assert.equal(result.state.records[key].state,'registered')
  }
  state=reduceEvent(state,turnEndEvent(CHILD,{turn:1,kind:'completed'})).state
  assert.equal(deriveOutcome(state.records[key]).outcome,'unknown')
})

// ---------- 4. ignored signal surfaces ----------

test('subagent/end and command/done never settle a claimed command',()=>{
  let state = withRecord()
  state = apply_(state,[
    splicedEvent(CHILD,{messageId:'msg-1',rpcId:'req-1'}),
    claimedEvent(CHILD,{messageId:'msg-1',turn:1,rpcId:'req-1'}),
  ])
  const before = JSON.stringify(state.records[keyOf(WS,'req-1')])
  for(const type of ['subagent/end','subagent/start','command/done','command/run','agent/inbox/inserted','agent/inbox/discarded']){
    assert.ok(IGNORED_EVENTS.includes(type))
    const result = reduceEvent(state,rawEvent(CHILD,type,{stopReason:'completed',runId:'run-1',commandId:'cmd-1',kind:'ok'},3,4000))
    assert.equal(result.changed,false)
    assert.equal(result.ignored,`ignored:${type}`)
    assert.equal(JSON.stringify(result.state.records[keyOf(WS,'req-1')]),before)
    assert.equal(result.state.records[keyOf(WS,'req-1')].state,'claimed')
  }
  const view = deriveOutcome(state.records[keyOf(WS,'req-1')],frozen(Date.parse('2026-11-20T00:00:01.000Z')))
  assert.equal(view.outcome,OUTCOME.UNKNOWN)
})

// ---------- 5. idempotency ----------

test('redelivering the same events changes nothing and does not inflate counters',()=>{
  let state = withRecord()
  const sequence = [
    splicedEvent(CHILD,{messageId:'msg-1',rpcId:'req-1',seq:1,time:1000}),
    claimedEvent(CHILD,{messageId:'msg-1',turn:1,rpcId:'req-1'}),
    turnEndEvent(CHILD,{turn:1,kind:'completed',seq:2,time:2000}),
  ]
  for(const input of sequence)state = reduceEvent(state,input).state
  const first = JSON.stringify(state.records[keyOf(WS,'req-1')])
  assert.equal(state.stats.applied,3)
  const appliedAfterFirst = state.stats.applied

  for(let round=0;round<3;round++){
    for(const input of sequence)state = reduceEvent(state,input).state
  }
  assert.equal(JSON.stringify(state.records[keyOf(WS,'req-1')]),first)
  assert.equal(state.stats.applied,appliedAfterFirst,'no new applied transitions on replay')
  assert.equal(state.records[keyOf(WS,'req-1')].outcome,OUTCOME.SUCCEEDED)
})

test('same requestId registered twice is one record and one count',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-idem-'))
  try{
    const store = createCommandOutcomes({root})
    const input = {requestId:'req-1',commandId:'cmd-1',workspaceId:WS,parentSessionId:PARENT,childSessionId:CHILD,textHash:'h'}
    const first = store.register(input)
    const second = store.register(input)
    assert.equal(first.duplicate,false)
    assert.equal(second.duplicate,true)
    assert.equal(second.registeredAt,first.registeredAt)
    assert.equal(store.stats().registered,1)
    assert.equal(store.list({workspaceId:WS}).length,1)
    await store.flush()
  }finally{await rm(root,{recursive:true,force:true})}
})

// ---------- 6. persistence ----------

test('outcomes survive a restart with their evidence and derived verdict',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-durable-'))
  try{
    const store = createCommandOutcomes({root})
    store.installSubscription({on:()=>()=>{}})
    store.register({requestId:'req-1',commandId:'cmd-1',workspaceId:WS,parentSessionId:PARENT,childSessionId:CHILD,textHash:'h'})
    store.observe('session/event',{id:CHILD},{type:'agent/inbox/spliced',seq:1,time:1000,data:{inserted:[{id:'msg-1',source:{kind:'user',rpcId:'req-1'}}]}})
    store.observe('agent/inbox/claimed',{message:{id:'msg-1',source:{rpcId:'req-1'}},turn:4,agent:{id:CHILD}})
    store.observe('session/event',{id:CHILD},{type:'turn/end',seq:2,time:2000,data:{turn:4,reason:{kind:'completed'}}})
    await store.flush()

    const file = JSON.parse(await readFile(store.path,'utf8'))
    assert.equal(file.version,1)
    assert.equal(Object.keys(file.records).length,1)
    assert.equal((await stat(store.path)).size > 0,true)

    const reopened = createCommandOutcomes({root})
    assert.deepEqual(reopened.errors(),[])
    const view = reopened.describe({workspaceId:WS,requestId:'req-1'})
    assert.equal(view.outcome,OUTCOME.SUCCEEDED)
    assert.equal(view.state,'settled')
    assert.equal(view.messageId,'msg-1')
    assert.equal(view.turn,4)
    assert.deepEqual(view.evidence.reasonDetail,{kind:'completed'})
    assert.equal(view.times.claimedAt !== null,true,'observation time recorded for the live-only claim')
    assert.equal(view.times.settledAt,'1970-01-01T00:00:02.000Z')
    assert.equal(reopened.subscription().available,true,'subscription metadata restored')
    await reopened.flush()
  }finally{await rm(root,{recursive:true,force:true})}
})

test('a corrupt store file degrades to an empty table and records the error',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-corrupt-'))
  try{
    const dir = join(root,'.agent-team-manager')
    await mkdir(dir,{recursive:true})
    await writeFile(join(dir,'outcomes.json'),'{"records":{"x":','utf8')
    const store = createCommandOutcomes({root})
    assert.equal(store.describe({workspaceId:WS,requestId:'req-1'}),null)
    assert.equal(store.list({workspaceId:WS}).length,0)
    const errors = store.errors()
    assert.equal(errors.length,1)
    assert.equal(errors[0].scope,'read')
    assert.match(errors[0].message,/结局存储损坏/)
    // still usable: a register over the corrupt file must not throw
    const record = store.register({requestId:'req-1',workspaceId:WS,childSessionId:CHILD})
    assert.equal(record.state,'registered')
    await store.flush()
    const rewritten = JSON.parse(await readFile(store.path,'utf8'))
    assert.equal(Object.keys(rewritten.records).length,1,'write repairs the file')
  }finally{await rm(root,{recursive:true,force:true})}
})

test('the table is bounded: oldest settled records evicted first',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-limit-'))
  try{
    let tick = Date.parse('2026-11-20T00:00:00.000Z')
    const store = createCommandOutcomes({root,limit:3,clock:()=>tick})
    for(let i=0;i<5;i++){
      tick += 1000
      store.register({requestId:`req-${i}`,workspaceId:WS,childSessionId:CHILD})
    }
    assert.equal(store.list({workspaceId:WS}).length,3)
    const kept = store.list({workspaceId:WS}).map(row=>row.requestId)
    assert.deepEqual(kept.sort(),['req-2','req-3','req-4'],'oldest registered records were evicted')
    await store.flush()
  }finally{await rm(root,{recursive:true,force:true})}
})

// ---------- 7. subscription availability ----------

test('no ctx.on means every outcome is unknown with a stated reason',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-nosub-'))
  try{
    const store = createCommandOutcomes({root})
    const subscription = store.installSubscription({logger:{warn:()=>{}}})
    assert.equal(subscription.available,false)
    assert.match(subscription.reason,/ctx\.on/)
    store.register({requestId:'req-1',workspaceId:WS,childSessionId:CHILD})
    const view = store.describe({workspaceId:WS,requestId:'req-1'})
    assert.equal(view.outcome,OUTCOME.UNKNOWN)
    assert.equal(view.reason,'subscription-unavailable')
    assert.equal(view.subscriptionAvailable,false)
    await store.flush()
  }finally{await rm(root,{recursive:true,force:true})}
})

test('a throwing ctx.on is caught and reported, not propagated',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-throw-'))
  try{
    const store = createCommandOutcomes({root})
    const subscription = store.installSubscription({on(){throw new Error('INACTIVE_EFFECT')}})
    assert.equal(subscription.available,false)
    assert.match(subscription.reason,/订阅注册失败/)
    assert.match(subscription.reason,/INACTIVE_EFFECT/)
    await store.flush()
  }finally{await rm(root,{recursive:true,force:true})}
})

// ---------- 8. plugin wiring ----------

async function makeHost({root,withSubscription=true,agents,descendants}={}){
  const disposers=[]
  hostCleanup.set(root,async()=>{for(const dispose of disposers.reverse())await dispose?.()})
  const workspaceRoot = await realpath(root)
  await mkdir(join(workspaceRoot,'.agent-team-manager'),{recursive:true})
  await writeFile(join(workspaceRoot,'.agent-team-manager','workspace.json'),'{}')
  await copyFile(new URL('../../../agent_team.py',import.meta.url),join(workspaceRoot,'agent_team.py'))
  const otherRoot = join(workspaceRoot,'elsewhere')
  await mkdir(otherRoot,{recursive:true})
  await copyFile(join(workspaceRoot,'agent_team.py'),join(otherRoot,'agent_team.py'))
  const workspace = {id:WS,title:'Outcome WS',path:workspaceRoot,sessionIds:[PARENT]}
  const other = {id:'ws-other',title:'Other',path:otherRoot,sessionIds:[]}
  const handlers = new Map()
  const routes = new Map()
  const calls = {prompt:0,listeners:[]}
  let messageSeq = 0

  const fireSession = (sessionId,event) => {
    const handler = handlers.get('session/event')
    if(!handler)throw new Error('session/event listener missing at delivery time')
    handler({id:sessionId,snapshotEvents:()=>[]},event)
  }
  const fireClaimed = payload => {
    const handler = handlers.get('agent/inbox/claimed')
    if(!handler)throw new Error('agent/inbox/claimed listener missing at delivery time')
    handler(payload)
  }

  const ctx = {
    effect(factory){disposers.push(factory())},
    connection:{fetch:{register:route=>routes.set(route.path,route)}},
    workspaceRegistry:{get:id=>id===workspace.id?workspace:id===other.id?other:undefined,list:()=>[workspace,other]},
    sessions:{get:id=>id===PARENT?{header:{cwd:workspaceRoot},snapshotEvents:()=>[]}:undefined},
    sessionPersistence:{stat:async()=>({header:{cwd:workspaceRoot}})},
    sessionController:{inspect:async id=>({meta:{id,cwd:workspaceRoot},events:[{type:'request/header',data:{header:{config:{provider:'fixture',model:'fixture-model'}}}}]})},
    subagents:{
      listDescendants:async()=>descendants??[{kind:'child',id:CHILD,parentId:PARENT,depth:1,mode:'continuable',label:'Worker',activity:'inactive'}],
      interruptByParent:()=>{},
      // The real host delivers the prompt inside this call and returns
      // {messageId} (dsh-subagent/lib/types/index.js:329-331). Both live edges
      // are fired synchronously here, exactly as the host does, so a reducer
      // that only learned the requestId afterwards cannot match them.
      prompt:async ({childSessionId,requestId})=>{
        calls.prompt += 1
        messageSeq += 1
        const messageId = `msg-${messageSeq}`
        fireSession(childSessionId,{type:'agent/inbox/spliced',seq:10+messageSeq,time:Date.now(),data:{target:'next-turn',start:0,inserted:[{id:messageId,source:{kind:'user',rpcId:requestId}}]}})
        fireSession(childSessionId,{type:'turn/start',seq:50+messageSeq,time:Date.now(),data:{turn:messageSeq}})
        fireClaimed({message:{id:messageId,source:{kind:'user',rpcId:requestId}},turn:messageSeq,agent:{id:childSessionId}})
        return {messageId}
      }
    },
    logger:{warn:()=>{}},
    ...(agents===undefined?{}:{agents:{get:id=>agents[id]??null}}),
  }
  if(withSubscription){
    ctx.on = (name,listener) => {
      calls.listeners.push({name,phase:'apply'})
      const previous=handlers.get(name)
      const combined=(...args)=>{previous?.(...args);listener(...args)}
      handlers.set(name,combined)
      return ()=>{if(handlers.get(name)===combined)handlers.delete(name)}
    }
  }

  apply(ctx,{workspaceRoot:workspaceRoot,python:PYTHON,features:{multiWorkspaceLedger:true}})

  const route = routes.get('/api/agent-team')
  assert.ok(route,'/api/agent-team registered')
  const post = async body => {
    const response = await route.fetch(new Request('http://test/api/agent-team',{method:'POST',body:JSON.stringify({workspaceId:WS,...body})}))
    return {status:response.status,body:await response.json()}
  }
  const get = async () => (await route.fetch(new Request('http://test/api/agent-team'))).json()

  const settle = ({childSessionId=CHILD,turn,kind='completed',time=Date.now()})=>
    fireSession(childSessionId,{type:'turn/end',seq:100+turn,time,data:{turn,reason:{kind}}})

  return {ctx,post,get,calls,handlers,settle,fireSession,fireClaimed,workspace,other}
}

async function makeDispatch(host){
  seedRootBinding(host.workspace.path,WS,PARENT)
  const decision = await host.post({action:'attention',operation:'create',kind:'blocked',title:'Need contract',detail:'Provide the reviewed contract',priority:'P0'})
  assert.equal(decision.status,200,JSON.stringify(decision.body))
  const decisionId = decision.body.item.id
  return ({requestId='req-1',text='Use the reviewed API contract',childSessionId=CHILD}={}) => ({
    action:'management-dispatch',decisionId,managementAction:'provide-context',
    rootSessionId:PARENT,parentSessionId:PARENT,childSessionId,text,requestId,confirmed:true,
  })
}

test('apply() installs both live subscriptions before any request and advertises the surface',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-apply-'))
  try{
    const host = await makeHost({root})
    assert.deepEqual(host.calls.listeners,[{name:'session/event',phase:'apply'},{name:'agent/inbox/claimed',phase:'apply'},{name:'session/event',phase:'apply'},{name:'agent/inbox/claimed',phase:'apply'}], 'legacy and workspace fan-out subscriptions are both installed before requests')
    const meta = await host.get()
    assert.ok(meta.capabilities.includes('command-outcome'))
    // Loading the plugin must not create the data file from a bare subscription.
    await assert.rejects(stat(join(root,'.agent-team-manager','outcomes.json')),error=>error.code==='ENOENT')
  }finally{await disposeTestRoot(root)}
})

test('management dispatch registers before delivery: events fired inside prompt() still attribute',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-order-'))
  try{
    const host = await makeHost({root})
    const build = await makeDispatch(host)

    // Control: the identical host edges, delivered while nothing is registered,
    // match nothing. This is what would happen if dispatch subscribed late.
    host.fireSession(CHILD,{type:'agent/inbox/spliced',seq:1,time:Date.now(),data:{inserted:[{id:'msg-early',source:{kind:'user',rpcId:'req-early'}}]}})
    host.fireClaimed({message:{id:'msg-early',source:{rpcId:'req-early'}},turn:99,agent:{id:CHILD}})
    host.settle({turn:99,kind:'completed'})

    const response = await host.post(build())
    assert.equal(response.status,200,JSON.stringify(response.body))
    assert.equal(response.body.command.status,'accepted')
    assert.equal(response.body.command.outcome.status,'unverified','ledger record stays unverified')
    // Registration is observable in the same response, before any settlement.
    assert.equal(response.body.outcome.state,'claimed')
    assert.equal(response.body.outcome.outcome,OUTCOME.UNKNOWN)
    assert.equal(response.body.outcome.reason,'claimed-without-terminal-event')
    assert.equal(response.body.outcome.turn,1)
    assert.equal(response.body.outcome.messageId,'msg-1')

    // The turn that the command's own message was claimed in now ends.
    host.settle({turn:1,kind:'completed'})

    const read = await host.post({action:'command-outcome',commandId:response.body.command.id})
    assert.equal(read.status,200)
    assert.equal(read.body.readOnly,true)
    const row = read.body.commands[0]
    assert.equal(row.ledgerOutcome.status,'unverified','ledger verdict is still unverified')
    const resolved = row.resolved
    assert.equal(resolved.outcome,OUTCOME.SUCCEEDED)
    assert.equal(resolved.reason,'completed')
    assert.equal(resolved.turn,1)
    assert.equal(resolved.messageId,'msg-1')
    assert.equal(resolved.evidence.claimSource,'agent/inbox/claimed')
    assert.equal(resolved.subscriptionAvailable,true)
    // Exactly one unmatched pair came from the deliberate pre-registration control.
    assert.equal(read.body.stats.ignoredBy['spliced-unmatched'],1)
    assert.equal(read.body.stats.ignoredBy['claimed-unmatched'],1)
    assert.equal(read.body.stats.applied,3,'delivered + claimed + settled applied for the real command')
  }finally{await disposeTestRoot(root)}
})

test('an unclaimed dispatch reports unknown through the endpoint and never success',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-unknown-'))
  try{
    const host = await makeHost({root})
    const build = await makeDispatch(host)
    // Replace prompt so the host edge is accepted but the message is never claimed.
    let accepted = 0
    host.ctx.subagents.prompt = async ()=>{accepted += 1;return {messageId:'msg-quiet'}}
    const response = await host.post(build({requestId:'req-quiet'}))
    assert.equal(response.status,200)
    assert.equal(accepted,1)
    assert.equal(response.body.outcome.outcome,OUTCOME.UNKNOWN)
    assert.equal(response.body.outcome.state,'registered')
    assert.equal(response.body.outcome.reason,'awaiting-claim')

    const read = await host.post({action:'command-outcome'})
    assert.equal(read.status,200)
    assert.equal(read.body.records.length,1)
    assert.equal(read.body.records[0].outcome,OUTCOME.UNKNOWN)
    assert.equal(read.body.records[0].outcome===OUTCOME.SUCCEEDED,false)
    assert.equal(read.body.commands.find(row=>row.requestId==='req-quiet').ledgerOutcome.status,'unverified')
  }finally{await disposeTestRoot(root)}
})

test('command-outcome is read-only, workspace-authorized and lists recent rows newest first',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-read-'))
  try{
    const host = await makeHost({root})
    const build = await makeDispatch(host)
    const first = await host.post(build({requestId:'req-a'}))
    assert.equal(first.status,200)
    host.settle({turn:1,kind:'error'})
    const second = await host.post(build({requestId:'req-b',text:'Second instruction'}))
    assert.equal(second.status,200)
    host.settle({turn:2,kind:'max-tokens'})

    const read = await host.post({action:'command-outcome'})
    assert.equal(read.status,200)
    assert.equal(read.body.rows,undefined,'no stray field')
    assert.equal(read.body.commands.length,2)
    assert.deepEqual(read.body.commands.map(row=>row.requestId),['req-b','req-a'],'newest first')
    assert.equal(read.body.commands[0].resolved.outcome,OUTCOME.TRUNCATED)
    assert.equal(read.body.commands[1].resolved.outcome,OUTCOME.FAILED)
    for(const row of read.body.commands){
      assert.equal(row.ledgerOutcome.status,'unverified')
      assert.equal(row.commandStatus,'accepted')
    }

    // the ledger is not rewritten by the read
    const after = await host.post({action:'command-outcome'})
    assert.deepEqual(after.body.commands.map(row=>row.ledgerOutcome.status),['unverified','unverified'])

    assert.equal((await host.post({action:'command-outcome',commandId:'missing'})).status,404)
    // Control-plane reads are open to any registered workspace; only unknown ids are rejected.
  assert.equal((await host.post({action:'command-outcome',workspaceId:'ws-other'})).status,200)
    assert.equal((await host.post({action:'command-outcome',workspaceId:'nope'})).status,403)
  }finally{await disposeTestRoot(root)}
})

test('without ctx.on dispatch fails the subscription capability gate while outcome reads remain unknown',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-degrade-'))
  try{
    const host = await makeHost({root,withSubscription:false})
    const build = await makeDispatch(host)
    const response = await host.post(build())
    assert.equal(response.status,503,JSON.stringify(response.body))
    assert.equal(response.body.code,'CAPABILITY_UNAVAILABLE')
    assert.equal(response.body.reasons.taskDispatch,'OUTCOME_SUBSCRIPTION_UNAVAILABLE')
    assert.equal(host.calls.prompt,0,'earlier capability gate must prevent delivery without subscriptions')
    const read = await host.post({action:'command-outcome'})
    assert.equal(read.status,200)
    assert.equal(read.body.subscription.available,false)
    assert.match(read.body.subscription.reason,/ctx\.on/)
    assert.ok(read.body.records.every(row=>row.outcome===OUTCOME.UNKNOWN))
  }finally{await disposeTestRoot(root)}
})

// ---------- 9. agent route ----------

test('agents expose their own model route and never inherit the parent route',async()=>{
  const root = await mkdtemp(join(tmpdir(),'team-outcome-route-'))
  const root2 = await mkdtemp(join(tmpdir(),'team-outcome-route2-'))
  try{
    const descendants = [
      {kind:'child',id:'child-full',parentId:PARENT,depth:1,mode:'continuable',label:'Full',activity:'inactive'},
      {kind:'child',id:'child-bare',parentId:PARENT,depth:1,mode:'continuable',label:'Bare',activity:'inactive'},
      {kind:'child',id:'child-dead',parentId:PARENT,depth:1,mode:'continuable',label:'Dead',activity:'inactive'},
      {kind:'grandchild',id:'grand',parentId:'child-full',depth:2,mode:'continuable',label:'Grand',activity:'inactive'},
    ]
    const agents = {
      [PARENT]:{options:{provider:'parent-p',model:'parent-m'}},
      'child-full':{options:{provider:'deepseek',model:'deepseek-v4',reasoningEffort:'high'}},
      'child-bare':{options:{provider:'deepseek'}},
    }
    const host = await makeHost({root,agents,descendants})
    const result = await host.post({action:'agents',rootSessionId:PARENT})
    assert.equal(result.status,200)
    const byId = Object.fromEntries(result.body.agents.map(row=>[row.id,row]))
    assert.deepEqual(byId['child-full'].route,{provider:'deepseek',model:'deepseek-v4',reasoningEffort:'high'})
    assert.equal(byId['child-bare'].route,null,'incomplete options give null, never the parent route')
    assert.equal(byId['child-dead'].route,null,'no live agent gives null')
    for(const row of result.body.agents){
      assert.notEqual(row.route?.model,'parent-m','parent model never substituted')
      // existing fields keep their meaning
      assert.equal(row.kind,'child')
      assert.equal(row.mode,'continuable')
      assert.equal(row.activity,'inactive')
      assert.equal(row.label.length>0,true)
    }
    assert.equal(result.body.diagnostics.length,1)
    assert.equal(result.body.diagnostics[0].kind,'grandchild')
    assert.equal(result.body.root.id,PARENT)

    // no agents service at all: route is null, request still works
    const bare = await makeHost({root:root2,descendants})
    const plain = await bare.post({action:'agents',rootSessionId:PARENT})
    assert.equal(plain.status,200)
    assert.ok(plain.body.agents.every(row=>row.route===null))
  }finally{
    await disposeTestRoot(root)
    // The second host holds its own subscriptions; removing the directory alone leaves them
    // live and keeps the test process from exiting.
    await disposeTestRoot(root2)
  }
})
