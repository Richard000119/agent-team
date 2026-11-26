import test from 'node:test'
import assert from 'node:assert/strict'
import {writeFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import './task-dispatch-fixtures.mjs'
import {apply} from '../src/index.js'
import {fixture,python} from './helpers/p0-fixture.js'

test('actual HTTP verifies a real CLI TaskRef and refuses forged generation/project/slug before host',async t=>{
  const f=await fixture(),disposers=[],routes=new Map(),calls=[]
  t.after(async()=>{for(const off of disposers.reverse())await off?.();await rm(f.root,{recursive:true,force:true})})
  await writeFile(join(f.root,'.agent-team-manager','workspace.json'),'{}')
  const db=new DatabaseSync(join(f.root,'.agent-team-workbench-p0','p0.sqlite3'))
  const mission=db.prepare("select * from identities where kind='mission'").get()
  const task=db.prepare("select * from identities where kind='task'").get();db.close()
  const ref={workspaceId:'fixture-root',workspaceKey:f.scope.workspaceKey,missionId:mission.entity_id,missionGeneration:mission.generation,
    taskEntityId:task.entity_id,taskGeneration:task.generation,taskId:'OLD-1',legacySlug:'crm-options'}
  const workspace={id:'fixture-root',path:f.root,sessionIds:['root']},header={id:'root',cwd:f.root}
  const ctx={connection:{fetch:{register:route=>routes.set(route.path,route)}},workspaceRegistry:{get:id=>id===workspace.id?workspace:null,list:()=>[workspace]},
    sessions:{get:()=>({header})},sessionPersistence:{},subagents:{listDescendants:async()=>[]},
    sessionController:{inspect:async()=>({meta:header,events:[{type:'model/selection',data:{provider:'fixture',model:'model'}}]}),prompt:async input=>{calls.push(input);return {accepted:true}}},
    on:()=>()=>{},effect:fn=>disposers.push(fn()),logger:{warn(){}}}
  apply(ctx,{workspaceRoot:f.root,python,features:{multiWorkspaceLedger:true,unifiedDispatch:true}})
  const post=async patch=>{
    const response=await routes.get('/api/agent-team').fetch(new Request('http://test/api/agent-team',{method:'POST',body:JSON.stringify({action:'task-dispatch',workspaceId:workspace.id,operationId:'valid',target:{kind:'session',sessionId:'root'},text:'go',confirmed:true,taskRef:ref,...patch})}))
    return {status:response.status,body:await response.json()}
  }
  for(const patch of [{taskGeneration:'stale'},{projectId:'forged'},{legacySlug:'elsewhere'}]){
    const result=await post({operationId:'bad-'+Object.keys(patch)[0],taskRef:{...ref,...patch}})
    assert.equal(result.status,409,JSON.stringify(result.body));assert.equal(result.body.error.code,'TASK_BINDING_UNAVAILABLE')
  }
  assert.equal(calls.length,0)
  const result=await post({});assert.equal(result.status,200,JSON.stringify(result.body))
  assert.equal(result.body.command.taskIdentity.taskEntityId,task.entity_id)
  assert.equal(result.body.command.taskIdentity.projectId,null);assert.equal(result.body.command.taskIdentity.unknownReason,'IDENTITY_UNKNOWN')
  assert.equal((await post({taskRef:{...ref,taskGeneration:'changed'}})).body.error.code,'REQUEST_ID_CONFLICT')
  assert.equal(calls.length,1)
})
