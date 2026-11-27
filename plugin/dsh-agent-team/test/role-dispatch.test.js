import test from 'node:test'
import assert from 'node:assert/strict'
import {dispatchFixture} from './task-dispatch-fixtures.mjs'

// Task 3 of the role loop: a project commander dispatches to a role session it minted.
function addRole(h,id,workspaceId='a',slot='role:backend') {
  const workspace = workspaceId === 'a' ? h.a : h.b
  h.sessions.set(id,{header:{id,cwd:workspace.path},events:[{type:'model/selection',data:{provider:'p',model:'m'}}]})
  h.agents.set(id,{id,session:h.sessions.get(id)})
  workspace.sessionIds.push(id)
}

test('a project commander dispatches to a role session and the role reads its own descriptor',async t=>{
  const h=await dispatchFixture(t)
  addRole(h,'role-a')
  await h.bind('root-a','a','project-commander')
  await h.bind('role-a','a','role:backend')

  const sent=await h.tool('task_dispatch',{workspaceId:'a',operationId:'role-dispatch',target:{kind:'session',sessionId:'role-a'},text:'实现登录接口',confirmed:true})
  assert.equal(sent.ok,true,JSON.stringify(sent.error??{}))
  assert.equal(h.prompts.length,1)
  const text=String(h.prompts[0].request.content?.map(part=>part.text??'').join('')??h.prompts[0].request.text??'')
  assert.match(text,/\[\[DSH-AGENT-TEAM-IDENTITY\]\] slot=role:backend/)
  assert.match(text,/【backend】/)
  assert.match(text,/实现登录接口/)
})

test('a role session may not dispatch; only commanders issue work',async t=>{
  const h=await dispatchFixture(t)
  addRole(h,'role-a')
  await h.bind('root-a','a','project-commander')
  await h.bind('role-a','a','role:backend')

  const denied=await h.tool('task_dispatch',{workspaceId:'a',operationId:'role-out',target:{kind:'session',sessionId:'root-a'},text:'go',confirmed:true},'role-a')
  assert.equal(denied.ok,false)
  assert.equal(denied.error.code,'MANAGEMENT_FORBIDDEN')
  assert.equal(h.prompts.length,0)
})
