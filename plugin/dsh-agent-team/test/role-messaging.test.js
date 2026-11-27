import test from 'node:test'
import assert from 'node:assert/strict'
import {auth, harness} from './command-message-fixtures.mjs'

const roleBinding = (bindingId,sessionId,workspaceId,slot='role:backend') =>
  ({bindingId,sessionId,workspaceId,slot,revision:1,modelState:'ready'})

async function attempt(service,input,who) {
  try {
    const result = await service.send(auth(who),input)
    return {ok:true,...result}
  } catch (error) {
    return {ok:false,code:error.code,message:error.message}
  }
}

// The role loop's return leg: a commander may address the roles it minted, a role may answer
// back, and neither may address another role or another workspace.
test('a project commander addresses its own role and the role answers back',async t=>{
  const h = harness(t)
  h.roots.bindings.d = roleBinding('d','sd','wb')
  const outbound = await attempt(h.service,{requestId:'r1',targetBindingId:'d',expectedRevision:1,body:'实现登录接口'},'sb')
  assert.equal(outbound.ok,true,JSON.stringify(outbound))
  assert.equal(outbound.message.deliveryState,'accepted')
  assert.equal(h.calls.length,1)

  const back = await attempt(h.service,{requestId:'r2',targetBindingId:'b',expectedRevision:1,body:'已完成，证据在 projects/x'},'sd')
  assert.equal(back.ok,true,JSON.stringify(back))
  assert.equal(back.message.deliveryState,'accepted')
  assert.equal(h.calls.length,2)
})

test('role slots never address another role nor cross a workspace',async t=>{
  const h = harness(t)
  h.roots.bindings.d = roleBinding('d','sd','wb')
  h.roots.bindings.e = roleBinding('e','se','wb','role:tester')
  const roleToRole = await attempt(h.service,{requestId:'x1',targetBindingId:'e',expectedRevision:1,body:'go'},'sd')
  assert.equal(roleToRole.ok,false)
  assert.equal(roleToRole.code,'COMMAND_MESSAGE_ROLE_TO_ROLE_DENIED')

  const crossWorkspace = await attempt(h.service,{requestId:'x2',targetBindingId:'c',expectedRevision:1,body:'go'},'sd')
  assert.equal(crossWorkspace.ok,false)
  assert.equal(crossWorkspace.code,'COMMAND_MESSAGE_CROSS_WORKSPACE_DENIED')
  assert.equal(h.calls.length,0)
})

test('a role binding with an unconfirmed model is refused before the host',async t=>{
  const h = harness(t)
  h.roots.bindings.d = {...roleBinding('d','sd','wb'),modelState:'model-required'}
  const refused = await attempt(h.service,{requestId:'n1',targetBindingId:'d',expectedRevision:1,body:'go'},'sb')
  assert.equal(refused.ok,false)
  assert.equal(refused.code,'MODEL_REQUIRED')
  assert.equal(h.calls.length,0)
})
