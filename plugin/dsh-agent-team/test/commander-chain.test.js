import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {randomUUID,webcrypto,createHash} from 'node:crypto'

// Actual delivered bundle, independent hooks for Panel and collaboration.
// This is component integration rather than real-host GUI acceptance.
const source=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8')
const nodes=tree=>!tree||typeof tree!=='object'?[]:[tree,...(tree.children||[]).flat(Infinity).flatMap(nodes)]
const text=tree=>Array.isArray(tree)?tree.map(text).join(''):tree&&typeof tree==='object'?text(tree.children||[]):String(tree??'')
const find=(tree,predicate)=>{const node=nodes(tree).find(predicate);assert.ok(node,'expected control');return node}
const button=(tree,label)=>find(tree,n=>n.type==='button'&&text(n)===label)
async function harness(t,{tracker=false,hasGroup=false,dispatch,status,storage:providedStorage,extraWorkspaces=[]}={}){
  let executing,module,panel,dispatchView
  const mounted=[],calls=[],operations=new Map(),bindings=[],remoteCalls=[]
  const ws={id:'ws',title:'Fixture',path:'D:/fixture',tracker}
  const allWorkspaces=[ws,...extraWorkspaces]
  const storage=providedStorage||new Map([['dsh-agent-team.manager.v1',JSON.stringify({mode:'project',workspaceId:'ws'})]])
  const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children}),
    useState(initial){const r=executing,i=r.cursor++;if(!(i in r.slots))r.slots[i]=typeof initial==='function'?initial():initial;return[r.slots[i],value=>{r.slots[i]=typeof value==='function'?value(r.slots[i]):value}]},
    useRef(initial){const r=executing,i=r.cursor++;return r.slots[i]||={current:initial}},
    useCallback(fn,deps=[]){const r=executing,i=r.cursor++,previous=r.callbacks[i];if(!previous||deps.some((v,j)=>v!==previous.deps[j]))r.callbacks[i]={fn,deps};return r.callbacks[i].fn},
    useEffect(fn,deps=[]){const r=executing,i=r.cursor++;if(!r.deps[i]||deps.some((v,j)=>v!==r.deps[i][j])){r.deps[i]=deps;r.queue.push(()=>{r.cleanups[i]?.();r.cleanups[i]=fn()})}}}
  function mount(element){const r={element,slots:[],deps:[],callbacks:[],queue:[],cleanups:[],cursor:0,tree:null,render(){this.cursor=0;executing=this;this.tree=this.element.type(this.element.props);executing=null;this.queue.splice(0).forEach(fn=>fn());return this.tree},async settle(){for(let i=0;i<8;i++){this.render();await tick()}return this.tree},unmount(){this.cleanups.forEach(fn=>fn?.())}};mounted.push(r);return r}
  const response=(data,envelope=false)=>({ok:true,status:200,json:async()=>envelope?{ok:true,data}:{ok:true,...data}})
  async function fetch(url,init={}){
    const body=init.body?JSON.parse(init.body):null;calls.push({url,body})
    if(url.endsWith('/session-link')){
      if(!body)return response({capabilities:{roots:{inspect:true,create:true,bind:true},messages:{},model:{catalog:true}}},true)
      if(body.action==='model-catalog')return response({groups:[{id:'p',name:'Provider',models:[{id:'m',name:'Model',efforts:[]}]}]},true)
      if(body.action==='session-root-inspect'){
        const slotRevisions={'overall-commander:*':bindings.find(b=>b.slot==='overall-commander')?.revision??0}
        for(const item of allWorkspaces)slotRevisions[`project-commander:${item.id}`]=bindings.find(b=>b.slot==='project-commander'&&b.workspaceId===item.id)?.revision??0
        return response(body.operationId?{operation:operations.get(body.operationId)}:{bindings:[...bindings],slotRevisions},true)
      }
      if(body.action==='session-root-list')return response({workspaceId:body.workspaceId||'ws',sessions:body.workspaceId==='ws'?[{sessionId:'root-1',title:'Root',modelState:'ready'}]:[]},true)
      if(body.action==='session-root-ensure'){const operation={state:'created',sessionId:body.mode==='existing'?body.sessionId:'created-root-'+body.workspaceId,modelState:'ready'};operations.set(body.operationId,operation);return response({operation,sessionId:operation.sessionId},true)}
      if(body.action==='session-root-bind'){const binding={bindingId:'role',workspaceId:body.workspaceId,sessionId:body.sessionId,slot:body.slot,revision:body.expectedRevision+1,modelState:'ready'};bindings.push(binding);operations.set(body.operationId,{state:'created',binding});return response({binding},true)}
      throw Error('Unexpected session operation '+body.action)
    }
    if(!body)return response({capabilities:['overview','execution-details'],features:{unifiedDispatch:true},taskDispatch:{enabled:true},workspaces:allWorkspaces,defaultWorkspaceId:'ws'})
    if(body.action==='p0-read')return response({data:{binding:{workspaceKey:'fixture'},missions:[]}})
    if(body.action==='snapshot')return response({projects:hasGroup?[{slug:'group',metadata:{status:'active'},goal:'goal',tasks:[]}]:[],errors:[]})
    if(body.action==='observe')return response({sessions:[],observedAt:'now'})
    if(body.action==='agents')return response({root:{id:'root-1',title:'Root',activity:'idle'},agents:[]})
    if(body.action==='task-dispatch'){operations.set('dispatch:'+body.operationId,body);return dispatch?dispatch(body):response({command:{...body,id:'command-'+body.operationId,textHash:createHash('sha256').update(body.text).digest('hex'),status:'accepted'}})}
    if(['task-dispatch-status','task-dispatch-reconcile'].includes(body.action))return status?status(body):response({command:{operationId:body.operationId,workspaceId:'ws',status:'unknown'}})
    throw Error('Unexpected operation '+body.action)
  }
  vm.runInNewContext(source,{window:{__ModuleLoader__:{load:value=>{module=value}}},console,fetch,AbortController,Intl,Date,URL,TextEncoder,crypto:{randomUUID,subtle:webcrypto.subtle},setTimeout,clearTimeout,setInterval:()=>1,clearInterval:()=>{},localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v)}})
  const ctx={sessions:{list:{getSnapshot:()=>({byId:{'root-1':{id:'root-1',title:'Root',cwd:ws.path}}}),subscribe:()=>()=>{}}},remote:{session:{prompt:async input=>{remoteCalls.push(input);return {ok:true,value:{accepted:true}}}}}}
  const service={ensureSession(){throw Error('Legacy creation transport must never be used')}}
  module.factory(()=>React).apply({...ctx,desktopWorkbenches:{register:(_entry,render)=>{panel=render}},effect:fn=>fn()})
  const root=mount(panel({active:true,service,entry:{}}));await root.settle()
  button(root.tree,'Agent 团队').props.onClick();await root.settle()
  t.after(()=>mounted.forEach(r=>r.unmount()))
  return{root,calls,bindings,remoteCalls,storage,get dispatchView(){return dispatchView},async dispatch(){const entry=button(root.tree,'下发任务');assert.ok(!entry.props.disabled);entry.props.onClick();await root.settle();dispatchView=mount(find(root.tree,n=>n.type?.name==='TaskDispatch'));await dispatchView.settle();return dispatchView},
    async prepare(value){const r=dispatchView;if(!nodes(r.tree).some(n=>n.props['aria-label']==='下发目标类型'))return;find(r.tree,n=>n.props['aria-label']==='下发目标类型').props.onChange({target:{value:'session'}});await r.settle();const select=find(r.tree,n=>n.props['aria-label']==='下发目标');const option=find(select,n=>n.type==='option'&&n.props.value&&!n.props.disabled);select.props.onChange({target:{value:option.props.value}});await r.settle();button(r.tree,'下一步：正文').props.onClick();await r.settle();find(r.tree,n=>n.props['aria-label']==='下发正文').props.onChange({target:{value}});await r.settle();await button(r.tree,'下一步：确认').props.onClick();await r.settle()},
    dispatchText(){return JSON.parse(storage.get('dsh-agent-team.task-dispatch.v1:ws'))?.payload.text},
    forceDispatch(){find(dispatchView.tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});dispatchView.render()},
    async open(label){const entry=button(root.tree,label);assert.equal(entry.props.disabled,false);entry.props.onClick();await root.settle();const element=find(root.tree,n=>n.type?.name==='SessionCollaboration');assert.equal(element.props.active,true);const form=mount(element);await form.settle();return form},
    async remountCollaboration(){await root.settle();const element=find(root.tree,n=>n.type?.name==='SessionCollaboration');assert.equal(element.props.active,true);const form=mount(element);await form.settle();return form},
    change(r,label,value){const node=find(r.tree,n=>n.props['aria-label']===label);assert.ok(!node.props.disabled,label);node.props.onChange({target:{value}});r.render()},
    check(r,label){const holder=find(r.tree,n=>n.type==='label'&&text(n).includes(label));find(holder,n=>n.type==='input'&&n.props.type==='checkbox').props.onChange({target:{checked:true}});r.render()},
    async submit(r,label){const node=button(r.tree,label);assert.ok(!node.props.disabled,label);find(r.tree,n=>n.type==='form'&&nodes(n).includes(node)).props.onSubmit({preventDefault(){}});await r.settle()}}
}

test('commander chain: existing root enters shared form, explicit overall gate binds and identity refreshes',async t=>{
  const h=await harness(t,{tracker:true});assert.match(text(h.root.tree),/未绑定/)
  const form=await h.open('绑定指挥角色…')
  assert.equal(find(form.tree,n=>n.props['aria-label']==='绑定角色').props.value,'project-commander')
  assert.equal(find(form.tree,n=>n.props['aria-label']==='已有普通会话 ID').props.value,'root-1')
  assert.equal(h.calls.some(c=>c.body?.action==='session-root-bind'),false)
  // The role select belongs to step 1. Verifying the session advances the flow to the
  // confirmation step, so the role has to be chosen before the session is verified.
  h.change(form,'绑定角色','overall-commander')
  assert.match(text(form.tree),/总指挥跨工作区唯一/)
  await h.submit(form,'核对并复用（不创建）')
  // Saving is still a separate confirmation that needs its own acknowledgement.
  assert.equal(button(form.tree,'保存角色绑定').props.disabled,true)
  h.check(form,'已核对候选会话');await h.submit(form,'保存角色绑定')
  const bind=h.calls.find(c=>c.body?.action==='session-root-bind').body
  assert.equal(bind.slot,'overall-commander');assert.equal(bind.sessionId,'root-1');assert.equal(bind.expectedRevision,0)
  assert.notEqual(bind.operationId,h.calls.find(c=>c.body?.action==='session-root-ensure').body.operationId)
  await h.root.settle();assert.match(text(h.root.tree),/总指挥 · 模型状态 ready/)
})

test('normal creation works with existing sessions and no ledger/group, defaults project and requires separate bind',async t=>{
  const h=await harness(t);assert.match(text(h.root.tree),/未启用任务账本/)
  const form=await h.open('新建普通会话并绑定角色…')
  assert.equal(find(form.tree,n=>n.props['aria-label']==='绑定角色').props.value,'project-commander')
  assert.ok(button(form.tree,'创建并选择明确模型'));assert.equal(h.calls.some(c=>c.body?.action==='session-root-ensure'),false)
  h.change(form,'提供商','p');h.change(form,'模型','m');h.check(form,'我明确选择此模型');await h.submit(form,'创建并选择明确模型')
  assert.equal(h.calls.filter(c=>c.body?.action==='session-root-ensure').length,1);assert.equal(h.calls.filter(c=>c.body?.action==='session-root-bind').length,0)
  h.check(form,'已核对候选会话');await h.submit(form,'保存角色绑定')
  const create=h.calls.find(c=>c.body?.action==='session-root-ensure').body,bind=h.calls.find(c=>c.body?.action==='session-root-bind').body
  assert.equal(create.mode,'new');assert.equal(create.selection.provider,'p');assert.equal(create.selection.model,'m')
  assert.equal(bind.slot,'project-commander');assert.equal(bind.sessionId,'created-root-ws');assert.notEqual(bind.operationId,create.operationId)
})

test('switching target workspace while creating commander preserves role/mode and writes to new workspace',async t=>{
  const h=await harness(t,{tracker:true,extraWorkspaces:[{id:'ws-2',title:'Second Workspace',path:'D:/second',tracker:true}]})
  const form1=await h.open('新建普通会话并绑定角色…')
  assert.equal(find(form1.tree,n=>n.props['aria-label']==='目标工作区').props.value,'ws')
  h.change(form1,'绑定角色','overall-commander')
  // Switch workspace right inside the commander creation form.
  h.change(form1,'目标工作区','ws-2')
  form1.unmount()
  const form2=await h.remountCollaboration()
  assert.equal(find(form2.tree,n=>n.props['aria-label']==='目标工作区').props.value,'ws-2')
  assert.equal(find(form2.tree,n=>n.props['aria-label']==='绑定角色').props.value,'overall-commander')
  assert.ok(button(form2.tree,'创建并选择明确模型'),'new session mode must be preserved after switching workspace')
  h.change(form2,'提供商','p');h.change(form2,'模型','m');h.check(form2,'我明确选择此模型');await h.submit(form2,'创建并选择明确模型')
  h.check(form2,'已核对候选会话');await h.submit(form2,'保存角色绑定')
  const create=h.calls.find(c=>c.body?.action==='session-root-ensure').body
  const bind=h.calls.find(c=>c.body?.action==='session-root-bind').body
  assert.equal(create.workspaceId,'ws-2');assert.equal(create.mode,'new')
  assert.equal(bind.workspaceId,'ws-2');assert.equal(bind.slot,'overall-commander');assert.equal(bind.sessionId,'created-root-ws-2')
})

test('delivered commander dispatch uses confirmed server contract and never the host prompt',async t=>{
  const h=await harness(t,{tracker:true,hasGroup:true});await h.dispatch();await h.prepare('manual instruction')
  assert.equal(button(h.dispatchView.tree,'确认下发任务').props.disabled,true)
  h.forceDispatch();await h.dispatchView.settle();assert.equal(h.calls.filter(c=>c.body?.action==='task-dispatch').length,0)
  h.check(h.dispatchView,'确认向该目标下发');h.forceDispatch();h.forceDispatch();await h.dispatchView.settle()
  const calls=h.calls.filter(c=>c.body?.action==='task-dispatch');assert.equal(calls.length,1)
  const body=calls[0].body
  assert.equal(calls[0].url,'/api/agent-team');assert.equal(body.workspaceId,'ws');assert.equal(body.text,'manual instruction');assert.equal(body.confirmed,true)
  assert.deepEqual(body.target,{kind:'session',sessionId:'root-1'});assert.ok(body.operationId);assert.equal(typeof body.clientTimeZone,'string')
  assert.equal(body.requestId,undefined);assert.equal(body.sessionId,undefined);assert.equal(h.remoteCalls.length,0)
})

test('unsupported server dispatch fails closed and preserves editable text and target',async t=>{
  const h=await harness(t,{tracker:true,hasGroup:true,dispatch:async()=>({ok:false,status:400,json:async()=>({ok:false,error:{code:'UNKNOWN_ACTION',message:'task-dispatch unavailable'}})})})
  await h.dispatch();await h.prepare('keep this draft');h.check(h.dispatchView,'确认向该目标下发');await h.submit(h.dispatchView,'确认下发任务')
  assert.equal(h.dispatchText(),'keep this draft');assert.match(nodes(h.dispatchView.tree).filter(n=>n.props.role==='alert').map(text).join(' '),/task-dispatch unavailable/)
  const stored=JSON.parse(h.storage.get('dsh-agent-team.task-dispatch.v1:ws'));assert.equal(stored.payload.target.sessionId,'root-1')
  assert.equal(h.remoteCalls.length,0);assert.equal(h.calls.filter(c=>c.body?.action==='task-dispatch').length,1)
})

test('network-unknown dispatch persists original ID across repeat click and remount, then only queries status',async t=>{
  const h=await harness(t,{tracker:true,hasGroup:true,dispatch:async()=>{throw Error('network lost')}})
  await h.dispatch();await h.prepare('persistent draft');h.check(h.dispatchView,'确认向该目标下发');await h.submit(h.dispatchView,'确认下发任务')
  const original=h.calls.find(c=>c.body?.action==='task-dispatch').body
  assert.equal(h.dispatchText(),'persistent draft');assert.ok(!nodes(h.dispatchView.tree).some(n=>n.type==='form'||n.type==='button'&&text(n)==='确认下发任务'))
  const query=button(h.dispatchView.tree,'查询原请求状态').props.onClick;query();query();await h.dispatchView.settle()
  assert.equal(h.calls.filter(c=>c.body?.action==='task-dispatch').length,1)
  assert.equal(h.calls.filter(c=>c.body?.action==='task-dispatch-status').length,1)
  assert.equal(h.calls.find(c=>c.body?.action==='task-dispatch-status').body.operationId,original.operationId)
  assert.match(text(h.dispatchView.tree),new RegExp(original.operationId));assert.equal(h.remoteCalls.length,0)
  h.dispatchView.unmount();h.root.unmount()
  // Opening a drawer persists cockpit mode, so a plain remount lands on the cockpit instead of
  // the project dashboard. Re-entering the project is what a user does after a restart; the
  // dispatch journal surviving that is what this test is about.
  h.storage.set('dsh-agent-team.manager.v1',JSON.stringify({mode:'project',workspaceId:'ws'}))
  const restored=await harness(t,{tracker:true,hasGroup:true,storage:h.storage});await restored.dispatch()
  assert.equal(restored.dispatchText(),'persistent draft');assert.ok(!nodes(restored.dispatchView.tree).some(n=>n.type==='button'&&text(n)==='确认下发任务'))
  button(restored.dispatchView.tree,'按原请求查证').props.onClick();await restored.dispatchView.settle()
  const inspect=restored.calls.find(c=>c.body?.action==='task-dispatch-reconcile').body
  assert.equal(inspect.operationId,original.operationId);assert.equal(inspect.workspaceId,'ws')
  assert.equal(restored.calls.filter(c=>c.body?.action==='task-dispatch').length,0);assert.equal(restored.remoteCalls.length,0)
})

test('unknown dispatch receipt and unavailable status never unlock a fresh dispatch',async t=>{
  const h=await harness(t,{tracker:true,hasGroup:true,
    dispatch:async body=>({ok:true,status:200,json:async()=>({command:{operationId:body.operationId,status:'unknown'}})}),
    status:async()=>({ok:false,status:400,json:async()=>({ok:false,error:{message:'status not implemented'}})})})
  await h.dispatch();await h.prepare('unknown outcome');h.check(h.dispatchView,'确认向该目标下发');await h.submit(h.dispatchView,'确认下发任务')
  const original=h.calls.find(c=>c.body?.action==='task-dispatch').body.operationId
  const reconcile=button(h.dispatchView.tree,'按原请求查证').props.onClick;reconcile();reconcile();await h.dispatchView.settle()
  assert.ok(!nodes(h.dispatchView.tree).some(n=>n.type==='form'||n.type==='button'&&text(n)==='确认下发任务'))
  assert.equal(h.calls.filter(c=>c.body?.action==='task-dispatch-reconcile').length,1)
  assert.equal(h.calls.find(c=>c.body?.action==='task-dispatch-reconcile').body.operationId,original)
  assert.equal(h.dispatchText(),'unknown outcome');assert.equal(h.calls.filter(c=>c.body?.action==='task-dispatch').length,1)
  assert.equal(JSON.parse(h.storage.get('dsh-agent-team.task-dispatch.v1:ws')).payload.operationId,original)
  assert.equal(h.remoteCalls.length,0)
})
