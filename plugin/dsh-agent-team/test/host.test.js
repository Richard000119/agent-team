import test, {after} from 'node:test'
import assert from 'node:assert/strict'
import { readFile,mkdtemp,rm,mkdir,writeFile,copyFile } from 'node:fs/promises'
import { existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { seedRootBinding } from './helpers/roots-binding.js'

// Import installed host entry: its actual Schemastery dependency resolves in profile.
//
// This test exercises the plugin AS INSTALLED. It therefore needs BOTH a
// profile directory AND the plugin present inside it. Checking only for the
// profile was the old behaviour, and it produced a confusing module-not-found
// error whenever the profile existed but the plugin had not been installed.
// When the plugin is absent, these tests are skipped — not failed.
const profile = process.env.DSH_PROFILE_DIR
const installedEntry = profile ? resolve(profile, 'node_modules/dsh-agent-team/src/index.js') : null
// Legacy installed-package smoke is opt-in and is NOT rc2 H evidence.
const installed = process.env.TEAM_TEST_INSTALLED_HOST === '1' && !!(installedEntry && existsSync(installedEntry))
if (installed) {
 const host = await import(pathToFileURL(installedEntry))
 const {fixture,python}=await import('./helpers/p0-fixture.js')
 const {root}=await fixture()
 await writeFile(resolve(root,'.agent-team-manager/workspace.json'),'{}')
 const foreignRoot=await mkdtemp(resolve(tmpdir(),'team-host-foreign-'))
 after(async()=>{await rm(root,{recursive:true,force:true});await rm(foreignRoot,{recursive:true,force:true})})
 const row = {id:'workspace-test',title:'Team',path:root,sessionIds:['root','cold']}
 const other = {id:'other',title:'Other project',path:foreignRoot,sessionIds:['foreign']}
 let route
 let delivered = 0
 const ctx = {
  connection:{fetch:{register:r=>{route=r}}},
  workspaceRegistry:{get:id=>id===row.id?row:id===other.id?other:undefined,list:()=>[row,other]},
  sessions:{get:id=>id==='root'?{header:{cwd:root},snapshotEvents:()=>[{type:'turn/start'}]}:undefined},
  sessionPersistence:{stat:async id=>({header:{cwd:id==='foreign'?foreignRoot:root}})},
  subagents:{listDescendants:async()=>[{kind:'child',id:'child',parentId:'root',mode:'continuable',label:'Worker',activity:'inactive'}],prompt:async()=>{delivered++;return {messageId:'msg-1'}},interruptByParent:()=>{}},
  sessionController:{inspect:async id=>({meta:{id,cwd:root},events:[{type:'model/selection',data:{provider:'fixture',model:'fixture-model'}}]})},
  logger:{warn:()=>{}}
 }
 host.apply(ctx,{workspaceRoot:root,python})
 const post = body=>route.fetch(new Request('http://test/api/agent-team',{method:'POST',body:JSON.stringify({workspaceId:row.id,...body})}))
 test('installed host registers route and snapshots real workspace through bridge',async()=>{
  assert.equal(route.path,'/api/agent-team')
  const get = await (await route.fetch(new Request('http://test/api/agent-team'))).json()
  assert.equal(get.defaultWorkspaceId,row.id)
  const r = await post({action:'snapshot'}); assert.equal(r.status,200)
  const result = await r.json(); assert.equal(result.ok,true)
  assert.equal(result.projects.find(p=>p.slug==='crm-options').metadata.status,'active')
 })
 test('all registered workspace projects are observable but tracker writes stay scoped',async()=>{
  const data=await (await route.fetch(new Request('http://test/api/agent-team'))).json()
  assert.equal(data.workspaces.length,2)
  assert.equal(data.workspaces.find(w=>w.id==='other').tracker,false)
  const observed=await (await post({action:'observe'})).json()
  assert.equal(observed.summary.sessions,2)
  const otherResult=await (await post({action:'snapshot',workspaceId:'other'})).json()
  assert.equal(otherResult.tracker,false)
  assert.equal((await post({action:'command',workspaceId:'other',argv:['create-project','x']})).status,403)
 })
 test('management overview is available without selecting a workspace',async()=>{
  const meta=await (await route.fetch(new Request('http://test/api/agent-team'))).json()
  assert.ok(meta.capabilities.includes('overview'))
  // Compare against the installed package version instead of a hard-coded literal:
  // the literal broke on every version bump (0.5.1 -> 0.5.2) even though the
  // reported version was correct.
  const installedVersion=JSON.parse(await readFile(resolve(profile,'node_modules/dsh-agent-team/package.json'),'utf8')).version
  assert.equal(meta.version,installedVersion)
  const response=await route.fetch(new Request('http://test/api/agent-team',{method:'POST',body:JSON.stringify({action:'overview'})}))
  assert.equal(response.status,200)
  const data=await response.json();assert.equal(data.projects.length,2)
  assert.equal(data.projects.find(p=>p.id===row.id).summary.sessions,2)
 })
 // NOTE (016 fixture sync): unified dispatch (007/010) now requires a real
 // project-commander binding, seeded in a temporary control root — not a
 // boolean stub. The previous version of this test ran against the real repo
 // root and never seeded a binding, so it only passed while the route had no
 // authority gate (and was skipped whenever the plugin was absent).
 test('host only controls catalogued child and deduplicates requests',async()=>{
  const sandbox=await mkdtemp(resolve(tmpdir(),'team-host-child-'))
  try{
   await mkdir(resolve(sandbox,'.agent-team-manager'),{recursive:true})
   await writeFile(resolve(sandbox,'.agent-team-manager/workspace.json'),'{}')
   await copyFile(resolve(root,'agent_team.py'),resolve(sandbox,'agent_team.py'))
   let localRoute;let delivered=0
   const workspace={id:'child-scope',path:sandbox,title:'Child scope',sessionIds:['root']}
   host.apply({...ctx,get:name=>name==='sessionController'?{inspect:async id=>({meta:{id,cwd:sandbox},events:[{type:'model/selection',data:{provider:'fixture',model:'fixture-model'}}]}),prompt:async()=>{delivered++;return {accepted:true}}}:undefined,connection:{fetch:{register:r=>{localRoute=r}}},workspaceRegistry:{get:id=>id===workspace.id?workspace:undefined,list:()=>[workspace]},sessions:{get:id=>id==='root'?{header:{cwd:sandbox},snapshotEvents:()=>[{type:'turn/start'}]}:undefined},subagents:{...ctx.subagents,prompt:async()=>{delivered++;return {messageId:'msg-1'}}}},{workspaceRoot:sandbox,python})
   seedRootBinding(sandbox,workspace.id,'root')
   const call=body=>localRoute.fetch(new Request('http://test/api/agent-team',{method:'POST',body:JSON.stringify({workspaceId:workspace.id,...body})}))
   const agents = await (await call({action:'agents',rootSessionId:'root'})).json()
   assert.equal(agents.agents[0].activity,'inactive'); assert.equal(agents.root.activity,'running')
   const body={action:'agent-message',parentSessionId:'root',childSessionId:'child',requestId:'r-1',text:'work',delivery:'queue'}
   assert.equal((await call(body)).status,200);assert.equal((await call(body)).status,200);assert.equal(delivered,1)
   assert.equal((await call({...body,childSessionId:'unknown'})).status,403)
   assert.equal((await call({action:'agents',rootSessionId:'foreign'})).status,403)
   assert.equal((await call({action:'snapshot',workspaceId:'unknown'})).status,403)
  }finally{await rm(sandbox,{recursive:true,force:true})}
 })
 test('management dispatch confirms scope and persists idempotent receipt independently of outcome',async()=>{
  const sandbox=await mkdtemp(resolve(tmpdir(),'team-host-actions-'))
  try{
   await mkdir(resolve(sandbox,'.agent-team-manager'),{recursive:true})
   await writeFile(resolve(sandbox,'.agent-team-manager/workspace.json'),'{}')
   await copyFile(resolve(root,'agent_team.py'),resolve(sandbox,'agent_team.py'))
   let localRoute;let count=0
   const workspace={id:'isolated',path:sandbox,title:'Isolated',sessionIds:['root']}
   host.apply({...ctx,get:name=>name==='sessionController'?{inspect:async id=>({meta:{id,cwd:sandbox},events:[{type:'model/selection',data:{provider:'fixture',model:'fixture-model'}}]}),prompt:async()=>{count++;return {accepted:true}}}:undefined,connection:{fetch:{register:r=>{localRoute=r}}},workspaceRegistry:{get:id=>id===workspace.id?workspace:undefined,list:()=>[workspace]},sessions:{get:id=>id==='root'?{header:{cwd:sandbox},snapshotEvents:()=>[]}:undefined},subagents:{...ctx.subagents,prompt:async()=>{count++;return {messageId:'accepted'}}}},{workspaceRoot:sandbox,python})
   seedRootBinding(sandbox,workspace.id,'root')
   const call=body=>localRoute.fetch(new Request('http://test/api/agent-team',{method:'POST',body:JSON.stringify({workspaceId:workspace.id,...body})}))
   const decision=await (await call({action:'attention',operation:'create',kind:'blocked',title:'Missing context',detail:'Need API contract',priority:'P0'})).json()
   const body={action:'management-dispatch',decisionId:decision.item.id,managementAction:'provide-context',rootSessionId:'root',parentSessionId:'root',childSessionId:'child',text:'Use reviewed API contract',requestId:'persistent-1',confirmed:true}
   assert.equal((await call({...body,confirmed:false})).status,400)
   assert.equal((await call({...body,childSessionId:'outside'})).status,403)
   const first=await (await call(body)).json();const again=await (await call(body)).json()
   assert.equal(first.command.id,again.command.id);assert.equal(count,1)
   assert.equal(first.command.status,'accepted');assert.equal(first.command.outcome.status,'unverified')
   assert.equal((await call({...body,text:'Different payload'})).status,409)
   assert.equal(decision.item.status,'open')
   assert.equal((await call({action:'context-save',context:{goal:'Test project'}})).status,200)
   assert.equal((await (await call({action:'context'})).json()).context.goal,'Test project')
  }finally{await rm(sandbox,{recursive:true,force:true})}
 })
} else {
 test('installed host smoke requires the plugin to be installed in the profile',{skip:'legacy installed-package smoke: explicitly set TEAM_TEST_INSTALLED_HOST=1; not rc2 H evidence'},()=>{})
}
