import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {mkdtemp,mkdir,writeFile,readFile,rm} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'

registerHooks({resolve(specifier,context,next){
  if(specifier==='@deepseek-ai/schemastery')return {url:new URL('./p0-support/schema-stub.js',import.meta.url).href,shortCircuit:true}
  if(specifier==='@deepseek-ai/dsh-tools')return {url:new URL('./helpers/task-dispatch-tool-stub.mjs',import.meta.url).href,shortCircuit:true}
  if(['@deepseek-ai/dsh-llm','@deepseek-ai/dsh-util-values'].includes(specifier))return {url:new URL('./helpers/session-link-host-deps.mjs',import.meta.url).href,shortCircuit:true}
  return next(specifier,context)
}})
const {apply}=await import('../src/index.js')

export async function dispatchFixture(t,{multi=false,enabled=true,subscription=true,rootPath,modelDispatch}={}) {
  const base=rootPath??await mkdtemp(join(tmpdir(),'task-dispatch-'))
  const a={id:'a',path:join(base,'a'),sessionIds:['root-a','child-a'],title:'Same name'}
  const b={id:'b',path:join(base,'b'),sessionIds:['root-b'],title:'Same name'}
  for(const row of [a,b]){
    await mkdir(join(row.path,'.agent-team-manager'),{recursive:true})
    await writeFile(join(row.path,'agent_team.py'),'# fixture: no bridge action is executed\n')
    await writeFile(join(row.path,'.agent-team-manager','workspace.json'),'{}')
  }
  const rows=new Map([['a',a],['b',b]]),sessions=new Map(),definitions=new Map(),routes=new Map(),listeners=new Map(),disposers=[]
  const modelEvents=()=>[{type:'model/selection',data:{provider:'p',model:'m'}}]
  sessions.set('root-a',{header:{id:'root-a',cwd:a.path},events:modelEvents()})
  sessions.set('root-b',{header:{id:'root-b',cwd:b.path},events:modelEvents()})
  sessions.set('child-a',{header:{id:'child-a',cwd:a.path,parentSession:'root-a',origin:'subagent'},events:[]})
  const agents=new Map([...sessions].map(([id,session])=>[id,{id,session}]))
  const prompts=[],beforePrompt=[]
  let behavior=async()=>({accepted:true,messageId:'spy-message'})
  const emit=(name,...args)=>{for(const fn of listeners.get(name)??[])fn(...args)}
  // 跨目录下发（工作区 → 指挥站总指挥）把命令登记在**签发**的工作区，所以目标会话所在
  // 目录可能还没有账本文件。这里按“能读就读，读不到就是 null”记录，避免把夹具假设
  // 当成产品约束；同目录下发的既有断言行为不变。
  const readIfPresent=async file=>{try{return JSON.parse(await readFile(file,'utf8'))}catch{return null}}
  const invoke=async(request,signal,channel)=>{
    prompts.push({request,signal,channel})
    const sessionId=request.sessionId??request.childSessionId
    const row=sessionId==='root-b'?b:a
    const fileRoot=row.path
    const ledger=await readIfPresent(join(fileRoot,'.agent-team-manager','management.json'))
    const outcomes=await readIfPresent(join(fileRoot,'.agent-team-manager','outcomes.json'))
    beforePrompt.push({ledger,outcomes})
    return behavior(request,signal,channel)
  }
  const controller={
    inspect:async id=>{const session=sessions.get(id);if(!session)throw Object.assign(Error('missing'),{code:'SESSION_NOT_FOUND',status:404});return {meta:session.header,events:session.events}},
    prompt:(request,signal)=>invoke(request,signal,'session'),
  }
  const registry={get:id=>rows.get(id),list:()=>[...rows.values()],archivedSessionIds:[]}
  const services={sessionController:controller,agents:{get:id=>agents.get(id)},
    workingDirectory:{get:session=>session.header.cwd},
    tools:{register(definition){definitions.set(definition.name,definition);return ()=>definitions.delete(definition.name)}},
    llm:{resolveCallConfig:async selection=>selection},agentDefaultModel:{currentSelection:()=>({provider:'p',model:'m'})}}
  const ctx={get:name=>services[name],connection:{fetch:{register:route=>routes.set(route.path,route)}},workspaceRegistry:registry,
    sessions:{get:id=>sessions.get(id)},sessionPersistence:{stat:async id=>sessions.has(id)?{header:sessions.get(id).header}:null},
    subagents:{listDescendants:async id=>id==='root-a'?[{kind:'child',id:'child-a',parentId:'root-a',mode:'continuable'}]:[],prompt:(request,signal)=>invoke(request,signal,'member')},
    effect(factory){disposers.push(factory())},logger:{warn(){}},
  }
  if(subscription)ctx.on=(name,fn)=>{if(!listeners.has(name))listeners.set(name,new Set());listeners.get(name).add(fn);return ()=>listeners.get(name).delete(fn)}
  apply(ctx,{workspaceRoot:a.path,python:'unused-python',features:{multiWorkspaceLedger:multi,unifiedDispatch:enabled},...(modelDispatch?{modelDispatch}:{})})
  async function post(body,path='/api/agent-team'){
    const response=await routes.get(path).fetch(new Request(`http://test${path}`,{method:'POST',body:JSON.stringify(body)}))
    return {status:response.status,body:await response.json()}
  }
  const send=(patch={})=>post({action:'task-dispatch',workspaceId:'a',operationId:'op-1',target:{kind:'session',sessionId:'root-a'},text:'真实 UTF-8 指令',confirmed:true,...patch})
  const status=(operationId='op-1',workspaceId='a')=>post({action:'task-dispatch-status',workspaceId,operationId})
  const bind=async(id='root-a',workspaceId='a',slot='project-commander',revision=0)=>{
    const result=await post({contractVersion:1,action:'session-root-bind',workspaceId,operationId:`bind-${id}-${revision}`,sessionId:id,slot,expectedRevision:revision},'/api/agent-team/session-link')
    assert.equal(result.status,200,JSON.stringify(result.body));return result.body.data.binding
  }
  let closed=false
  const close=async()=>{if(closed)return;closed=true;for(const dispose of disposers.reverse())await dispose?.()}
  t?.after(async()=>{await close();if(!rootPath)await rm(base,{recursive:true,force:true})})
  // Wait for optional helper compiler registration only, never a model call.
  for(let i=0;i<100&&!definitions.has('task_dispatch');i++)await new Promise(resolve=>setImmediate(resolve))
  return {base,a,b,rows,registry,sessions,agents,controller,services,ctx,prompts,beforePrompt,definitions,post,send,status,bind,emit,close,
    behavior(fn){behavior=fn},tool:async(name,args,id='root-a',signal=new AbortController().signal)=>JSON.parse(await definitions.get(name).execute(args,{agent:agents.get(id),signal}))}
}
