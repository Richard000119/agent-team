import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {setImmediate as tick} from 'node:timers/promises'

const nodes=tree=>!tree||typeof tree!=='object'?[]:[tree,...(tree.children||[]).flat(Infinity).flatMap(nodes)]
const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.children||[]):String(n??'')
const find=(tree,predicate)=>{const n=nodes(tree).find(predicate);assert.ok(n,'expected rendered control');return n}
const button=(tree,label)=>find(tree,n=>n.type==='button'&&text(n)===label)
const named=(tree,name)=>find(tree,n=>n.type?.name===name)

// Render the delivered components with independent hook state for each mounted
// instance. This is component integration, not DOM/layout or real-host evidence.
async function harness(t){
 let executing,module,panel
 const runtimes=[],calls=[],storage=new Map([['dsh-agent-team.manager.v1',JSON.stringify({mode:'project',workspaceId:'wa'})]])
 const bindings=[{bindingId:'source',workspaceId:'wa',slot:'overall-commander',sessionId:'s-source',revision:1,modelState:'ready'},{bindingId:'target',workspaceId:'wa',slot:'project-commander',sessionId:'s-target',revision:1,modelState:'ready'}]
 const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children}),
  useState(initial){const runtime=executing,i=runtime.cursor++;if(!(i in runtime.slots))runtime.slots[i]=typeof initial==='function'?initial():initial;return[runtime.slots[i],value=>{runtime.slots[i]=typeof value==='function'?value(runtime.slots[i]):value}]},
  useRef(initial){const runtime=executing,i=runtime.cursor++;return runtime.slots[i]||={current:initial}},useCallback:fn=>fn,
  useEffect(fn,deps=[]){const runtime=executing,i=runtime.cursor++;if(!runtime.deps[i]||deps.some((v,j)=>v!==runtime.deps[i][j])){runtime.deps[i]=deps;runtime.queue.push(()=>{runtime.cleanups[i]?.();runtime.cleanups[i]=fn()})}}}
 function mount(element){const runtime={element,slots:[],deps:[],queue:[],cleanups:[],cursor:0,tree:null,render(){this.cursor=0;executing=this;this.tree=this.element.type(this.element.props);executing=null;const pending=this.queue.splice(0);pending.forEach(fn=>fn());return this.tree},async settle(){for(let i=0;i<7;i++){this.render();await tick()}return this.tree},update(element){this.element=element},unmount(){this.cleanups.forEach(fn=>fn?.())}};runtimes.push(runtime);return runtime}
 const project={slug:'fixture',metadata:{goal:'goal',status:'active'},goal:'goal',missionIdentity:{missionId:'mission-real'},tasks:[{id:'DEP-001',title:'Dependency',status:'pending',team:'engineering',role:'developer',depends_on:[],acceptance_criteria:[]}],events:[]}
 const response=(data,envelope=false)=>({ok:true,status:200,json:async()=>envelope?{ok:true,data}:{ok:true,...data}})
 async function fetch(url,init={}){
  const body=init.body?JSON.parse(init.body):null;calls.push({url,body})
  if(!body)return response(url.endsWith('session-link')?{capabilities:{roots:{inspect:true},messages:{available:true,send:true,inspect:true},model:{}}}:{capabilities:['observe','task-acceptance','org-model'],workspaces:[{id:'wa',path:'D:/fixture',title:'Fixture',tracker:true,identity:{projectId:'project-real'}}],defaultWorkspaceId:'wa',aiDraft:{available:true,modelRoute:'provider/actual-model',kinds:['task','role-prompt','command-message']}},url.endsWith('session-link'))
  switch(body.action){
   case 'snapshot':return response({projects:[project],errors:[]})
   case 'observe':return response({sessions:[],errors:[],observedAt:'now'})
   case 'session-root-inspect':return response({bindings:bindings.map(row=>({...row}))},true)
   case 'session-root-list':return response({workspaceId:body.workspaceId,sessions:bindings.filter(row=>row.workspaceId===body.workspaceId).map(row=>({sessionId:row.sessionId,title:row.sessionId,modelState:row.modelState}))},true)
   case 'model-catalog':return response({groups:[]},true)
   case 'command-message-inspect':return response({items:[]},true)
   case 'org':return response({workspaceId:body.workspaceId,org:{project:{profile:{roles:[{key:'developer',label:'开发者'}]}}},errors:[]})
   case 'p0-read':return response({binding:{workspaceKey:'wk-real',registryWorkspaceId:'wa'},missions:[{slug:'fixture',identityStatus:'registered',missionIdentity:{missionId:'mission-real',generation:'mg-real'},legacy:{tasks:[{id:'DEP-001'}]},taskIdentities:[{rawTaskId:'DEP-001',identityStatus:'registered',entityId:'dep-entity',generation:'dep-gen'}],sources:{}}]},true)
   case 'ai-draft-cancel':return response({requestId:body.requestId,cancelled:true},true)
   case 'ai-draft-generate':return response({requestId:body.requestId,workspaceId:body.workspaceId,editorRevision:body.editorRevision,kind:body.kind,status:'ok',modelRoute:'provider/actual-model',generatedAt:'2026-11-26T12:00:00+08:00',missingInformation:[],contextRefs:body.taskRefs.map(ref=>'projects/'+ref.legacySlug+'/tasks.json#'+ref.taskId),proposal:body.kind==='task'?{title:'AI title',goal:'goal',scope:'scope',team:'qa',role:'test-engineer',acceptanceCriteria:['first','second'],dependsOnCandidates:body.taskRefs.map(taskRef=>({taskRef,reason:'explicitly selected stable dependency'}))}:body.kind==='role-prompt'?{roleKey:'developer',responsibilities:['implement'],inputs:['goal'],artifacts:['code'],constraints:['review'],reporting:{to:'lead',cadence:'when done'}}:{intent:'dispatch',body:'AI message',expectedOutcome:'evidence',references:[],targetHint:{}}},true)
   default:throw Error(`Unexpected business operation ${body.action}`)
  }
 }
 vm.runInNewContext(readFileSync(new URL('../lib/client.js',import.meta.url),'utf8'),{window:{__ModuleLoader__:{load:v=>module=v}},console,fetch,AbortController,Intl,Date,URL,crypto:{randomUUID},setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}})
 const client=module.factory(()=>React)
 const ctx={desktopWorkbenches:{register:(_entry,render)=>panel=render},effect:fn=>fn()}
 client.apply(ctx)
 const root=mount(panel({active:true,service:{},entry:{}}));await root.settle()
 t.after(()=>runtimes.forEach(r=>r.unmount()))
 return{mount,root,calls,bindings,async click(runtime,label){const b=button(runtime.tree,label);assert.ok(!b.props.disabled,label);b.props.onClick();await runtime.settle()},async taskForm(){await this.click(root,'任务看板');await this.click(root,'+ 新增任务');return root},input(runtime,label,value){const field=find(runtime.tree,n=>n.type==='label'&&text(n.children?.[0])===label);find(field,n=>n.type==='input'||n.type==='textarea').props.onChange({target:{value}});runtime.render()}}
}

test('delivered task drawer adopts real structured fields, preserves manual id and only saves on explicit submit',async t=>{
 const ui=await harness(t);await ui.taskForm();ui.input(ui.root,'任务编号','KEEP-007');ui.input(ui.root,'标题','manual title');ui.input(ui.root,'团队','engineering');ui.input(ui.root,'角色','developer')
 const assistant=ui.mount(named(ui.root.tree,'DraftAssistant'));await assistant.settle();await ui.click(assistant,'读取可选上下文');find(assistant.tree,n=>n.props?.['aria-label']==='任务引用 DEP-001').props.onChange({target:{checked:true}});await assistant.settle();await ui.click(assistant,'生成草稿')
 let form=find(ui.root.tree,n=>n.type==='label'&&text(n.children?.[0])==='标题');assert.equal(find(form,n=>n.type==='input').props.value,'manual title')
 await ui.click(assistant,'采用到表单');await ui.root.settle();assistant.update(named(ui.root.tree,'DraftAssistant'));await assistant.settle()
 const value=label=>find(find(ui.root.tree,n=>n.type==='label'&&text(n.children?.[0])===label),n=>n.type==='input'||n.type==='textarea').props.value
 assert.equal(value('任务编号'),'KEEP-007');assert.equal(value('标题'),'AI title');assert.equal(value('团队'),'qa');assert.equal(value('角色'),'test-engineer');assert.equal(value('验收标准（用 | 分隔）'),'first | second');assert.equal(value('依赖编号（逗号分隔，依赖须已存在）'),'DEP-001')
 const request=ui.calls.find(c=>c.body?.action==='ai-draft-generate').body;assert.deepEqual(request.missionScope,{projectId:'project-real',missionId:'mission-real'});assert.equal(request.taskRefs.length,1);assert.equal(request.taskRefs[0].taskEntityId,'dep-entity');assert.equal(request.taskRefs[0].taskId,'DEP-001');assert.deepEqual(request.allowedContextRefs,[])
 await ui.click(assistant,'撤销采用');await ui.root.settle();assert.equal(value('标题'),'manual title');assert.equal(value('任务编号'),'KEEP-007');assert.ok(!ui.calls.some(c=>['command','task-dispatch','session-root-bind','command-message-send'].includes(c.body?.action)))
})

test('permanent draft entry offers three kinds and role adoption only updates local editable text',async t=>{
 const ui=await harness(t);await ui.click(ui.root,'AI草稿');const page=ui.mount(named(ui.root.tree,'DraftPage'));await page.settle()
 const selector=find(page.tree,n=>n.props?.['aria-label']==='AI草稿类型');assert.deepEqual(nodes(selector).filter(n=>n.type==='option').map(n=>n.props.value),['command-message','task','role-prompt'])
 selector.props.onChange({target:{value:'role-prompt'}});await page.settle();const assistant=ui.mount(named(page.tree,'DraftAssistant'));await assistant.settle()
 const roles=find(assistant.tree,n=>n.props?.['aria-label']==='草稿项目角色');assert.ok(text(roles).includes('开发者'));roles.props.onChange({target:{value:'developer'}});await assistant.settle();await ui.click(assistant,'生成草稿');assert.equal(find(page.tree,n=>n.props?.['aria-label']==='本地AI草稿').props.value,'');await ui.click(assistant,'采用到表单');await page.settle();assert.match(find(page.tree,n=>n.props?.['aria-label']==='本地AI草稿').props.value,/"roleKey": "developer"/)
 assert.equal(ui.calls.filter(c=>c.body?.action==='org').length,1);assert.ok(!ui.calls.some(c=>['org-bind','session-root-bind','command','command-message-send'].includes(c.body?.action)))
})

test('real collaboration editor invalidates draft when source or target binding revision changes',async t=>{
 for(const changed of ['source','target']){
  const ui=await harness(t);const collaboration=ui.mount({...named(ui.root.tree,'SessionCollaboration'),props:{...named(ui.root.tree,'SessionCollaboration').props,active:true}});await collaboration.settle()
  // The message composer and its draft assistant live in the "messages" section; the default
  // section is the role binding one, which renders neither.
  button(collaboration.tree,'消息协作').props.onClick();await collaboration.settle()
  find(collaboration.tree,n=>n.props?.['aria-label']==='发送身份').props.onChange({target:{value:'source'}});await collaboration.settle();find(collaboration.tree,n=>n.props?.['aria-label']==='接收对象').props.onChange({target:{value:'target'}});await collaboration.settle()
  assert.equal(find(collaboration.tree,n=>n.props?.['aria-label']==='发送身份').props.value,'source','source binding must be selected before generating')
  assert.equal(find(collaboration.tree,n=>n.props?.['aria-label']==='接收对象').props.value,'target','target binding must be selected before generating')
  const assistant=ui.mount(named(collaboration.tree,'DraftAssistant'));await assistant.settle();await ui.click(assistant,'生成草稿');assert.ok(text(assistant.tree).includes('草稿预览'),'AI proposal must exist before its stale apply callback is exercised');const stale=button(assistant.tree,'采用到表单');ui.bindings.find(row=>row.bindingId===changed).revision++
  await ui.click(collaboration,'刷新持久绑定');assistant.update(named(collaboration.tree,'DraftAssistant'));await assistant.settle();stale.props.onClick();await collaboration.settle();assert.equal(find(collaboration.tree,n=>n.props?.['aria-label']==='消息正文').props.value,'');assert.ok(!text(assistant.tree).includes('草稿预览'));assert.ok(!ui.calls.some(c=>c.body?.action==='command-message-send'))
 }
})
