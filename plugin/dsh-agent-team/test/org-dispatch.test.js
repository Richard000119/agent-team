import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,readFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createOrgModel} from '../src/org-model.js'
import {dispatchFixture as baseDispatchFixture} from './task-dispatch-fixtures.mjs'
async function dispatchFixture(t,options){
  const h=await baseDispatchFixture(t,options)
  for(const session of h.sessions.values())session.events.push({type:'model/selection',data:{provider:'p',model:'m'}})
  return h
}

// WB-NEXT-010 deliberately removes org.json's independent delivery/retry path.
// The previous assertions are archived and mapped in test-migration.md. These
// exercise the real apply -> org facade -> durable service rather than a copy
// of its implementation in the fixture.
const args=(patch={})=>({action:'org-dispatch',workspaceId:'a',requestId:'org-1',text:'组织指令',confirmed:true,...patch})
const orgPath=h=>join(h.a.path,'.agent-team-manager','org.json')
async function raw(h,{commander='root-a',role='child-a'}={}){
  const data={version:2,overallCommander:null,projects:{a:{profile:{id:'dev',label:'开发',source:'template',roles:[{key:'analyst',label:'分析'}]},commander:{sessionId:commander,source:'manual'},roles:{analyst:role?{sessionId:role,source:'manual'}:null},history:[]}},history:[],requests:{},dispatches:{old:{accepted:true}}}
  await writeFile(orgPath(h),JSON.stringify(data));return data
}

test('org commander resolves roots, registers before prompt, preserves exact hash and legacy org receipts',async t=>{
  const h=await dispatchFixture(t,{enabled:false});await h.bind();const old=await raw(h,{commander:'forged-org-root'})
  const text='  完整正文  ',sent=await h.post(args({text}))
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(sent.body.command.status,'accepted')
  assert.equal(sent.body.command.deliveryTarget.sessionId,'root-a')
  assert.equal(sent.body.command.textHash,createHash('sha256').update(text).digest('hex'))
  assert.equal(sent.body.outcome.state,'registered');assert.equal(sent.body.outcome.outcome,'unknown')
  assert.equal(sent.body.command.outcome.status,'unverified')
  assert.equal(h.beforePrompt[0].ledger.commands.length,1);assert.equal(Object.keys(h.beforePrompt[0].outcomes.records).length,1)
  assert.equal(h.prompts[0].channel,'session')
  // The descriptor now travels with the first instruction; the caller's exact text stays
  // byte-for-byte at the end of the delivered content (textHash above proves the original).
  const delivered=String((h.prompts[0].request.content??[]).map(part=>part.text??'').join(''))
  assert.ok(delivered.includes('[[DSH-AGENT-TEAM-IDENTITY]]'))
  assert.ok(delivered.endsWith(text),JSON.stringify(delivered.slice(-80)))
  assert.deepEqual(JSON.parse(await readFile(orgPath(h),'utf8')),old)
})

test('org role uses current roots commander and real host lineage',async t=>{
  const h=await dispatchFixture(t);await h.bind();await raw(h)
  const sent=await h.post(args({target:'analyst'}))
  assert.equal(sent.status,200,JSON.stringify(sent.body));assert.equal(h.prompts[0].channel,'member')
  assert.equal(sent.body.command.deliveryTarget.parentSessionId,'root-a')
  assert.equal(h.prompts[0].request.childSessionId,'child-a');assert.equal(h.prompts[0].request.mode,'continuable')
  assert.equal(h.prompts[0].request.delivery,'queue')
})

for(const hasOrg of [false,true])test(`org-only authority refuses without roots (org persisted=${hasOrg})`,async t=>{
  const h=await dispatchFixture(t);if(hasOrg)await raw(h)
  const result=await h.post(args());assert.equal(result.status,409);assert.equal(result.body.code,'ROLE_NOT_BOUND');assert.equal(h.prompts.length,0)
})

test('roots commander can dispatch with no legacy org document',async t=>{
  const h=await dispatchFixture(t);await h.bind()
  assert.equal((await h.post(args())).status,200);assert.equal(h.prompts.length,1)
})

test('child in legacy commander slot remains read-only undeliverable and grants no authority',async t=>{
  const h=await dispatchFixture(t);await raw(h,{commander:'child-a'})
  const view=await h.post({action:'org',workspaceId:'a'})
  assert.equal(view.body.org.project.commander,null)
  assert.equal(view.body.org.legacyBindings.commander.legacy,true)
  assert.equal(view.body.org.legacyBindings.commander.delivery.available,false)
  assert.match(view.body.org.legacyBindings.commander.delivery.reason,/方案 B/)
  assert.equal((await h.post(args())).body.code,'ROLE_NOT_BOUND');assert.equal(h.prompts.length,0)
})

test('missing controller rejects delivery without success receipt',async t=>{
  const h=await dispatchFixture(t);await h.bind();h.controller.prompt=undefined
  const result=await h.post(args());assert.equal(result.status,200,JSON.stringify(result.body))
  assert.equal(result.body.command.status,'rejected');assert.equal(result.body.delivery.failureCode,'HOST_UNAVAILABLE');assert.equal(h.prompts.length,0)
})

test('missing registered commander session refuses before prompt',async t=>{
  const h=await dispatchFixture(t);await h.bind();h.sessions.delete('root-a');h.agents.delete('root-a')
  const result=await h.post(args());assert.equal(result.status,404);assert.equal(result.body.code,'SESSION_NOT_FOUND');assert.equal(h.prompts.length,0)
})

test('unbound/foreign role and unknown role never deliver',async t=>{
  const h=await dispatchFixture(t);await h.bind();await raw(h,{role:null})
  assert.equal((await h.post(args({target:'analyst'}))).body.code,'ORG_ROLE_NOT_BOUND')
  await raw(h,{role:'root-b'})
  assert.equal((await h.post(args({target:'analyst'}))).status,403)
  assert.equal((await h.post(args({target:'nobody'}))).status,400);assert.equal(h.prompts.length,0)
})

test('org confirmed and complete input remain mandatory',async t=>{
  const h=await dispatchFixture(t);await h.bind()
  for(const patch of [{confirmed:false},{text:''},{requestId:undefined},{text:'x'.repeat(30001)}])assert.equal((await h.post(args(patch))).status,400)
  assert.equal(h.prompts.length,0)
})

test('org replay survives restart; body/target conflict never redelivers',async t=>{
  const h=await dispatchFixture(t);await h.bind();await raw(h)
  const first=await h.post(args()),again=await h.post(args())
  assert.equal(again.body.replayed,true);assert.equal(again.body.command.id,first.body.command.id)
  assert.equal((await h.post(args({text:'changed'}))).body.code,'REQUEST_ID_CONFLICT')
  assert.equal((await h.post(args({target:'analyst'}))).body.code,'REQUEST_ID_CONFLICT');assert.equal(h.prompts.length,1)
  await h.close();const reopened=await dispatchFixture(t,{rootPath:h.base})
  assert.equal((await reopened.post(args())).body.replayed,true);assert.equal(reopened.prompts.length,0)
  await reopened.close()
})

test('org host exception is durable unknown; retry never delivers again',async t=>{
  const h=await dispatchFixture(t);await h.bind();h.behavior(async()=>{throw Error('admitted or disconnected')})
  assert.equal((await h.post(args())).body.command.status,'unknown')
  assert.equal((await h.post(args())).body.replayed,true);assert.equal(h.prompts.length,1)
  assert.equal((await h.status('org-1')).body.outcome.state,'registered')
})

test('failed durable outcome registration prevents org host call',async t=>{
  const h=await dispatchFixture(t);await h.bind();await mkdir(join(h.a.path,'.agent-team-manager','outcomes.json'))
  assert.equal((await h.post(args())).status,503);assert.equal(h.prompts.length,0)
})

test('corrupt org profile refuses role addressing while roots commander works without rewriting legacy data',async t=>{
  const h=await dispatchFixture(t);await h.bind();await writeFile(orgPath(h),'broken')
  assert.equal((await h.post(args({target:'analyst'}))).status,409);assert.equal(h.prompts.length,0)
  assert.equal((await h.post(args())).status,200);assert.equal(h.prompts.length,1)
  assert.equal(await readFile(orgPath(h),'utf8'),'broken')
})

test('org facade explicitly delegates or refuses when shared service is absent',async t=>{
  const h=await dispatchFixture(t);let forwarded
  const model=createOrgModel({root:h.a.path,service:name=>name==='workspaceRegistry'?h.registry:h.ctx.get(name),dispatchTask:async(body,project)=>{forwarded={body,project};return {delegated:true}}})
  assert.deepEqual(await model.dispatch(args()),{delegated:true});assert.equal(forwarded.body.text,'组织指令')
  const missing=createOrgModel({root:h.a.path,service:name=>name==='workspaceRegistry'?h.registry:h.ctx.get(name)})
  await assert.rejects(missing.dispatch(args()),{code:'DELIVERY_UNAVAILABLE',status:503});assert.equal(h.prompts.length,0)
})
