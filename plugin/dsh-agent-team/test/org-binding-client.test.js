import test from 'node:test';
import assert from 'node:assert/strict';
import {setImmediate as tick} from 'node:timers/promises';
import {mkdir,rm,writeFile,readFile} from 'node:fs/promises';
import {join} from 'node:path';
import {dispatchFixture} from './task-dispatch-fixtures.mjs';
import {createOrgBindingWorkbench,orgBindingPreview,workbenchApiError} from '../src/org-binding-form.js';

const nodes=tree=>!tree||typeof tree!=='object'?[]:[tree,...(tree.children||[]).flat(Infinity).flatMap(nodes)];
const text=node=>Array.isArray(node)?node.map(text).join(''):node&&typeof node==='object'?text(node.children):String(node??'');
const find=(tree,predicate)=>{const node=nodes(tree).find(predicate);assert.ok(node,'expected control');return node;};

async function harness(t,options={}) {
  const host=await dispatchFixture(t),storage=options.storage||new Map(),calls=[];
  const previous=Object.getOwnPropertyDescriptor(globalThis,'localStorage');
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>{if(options.storageFailure&&key.includes('org-binding.v1:'))throw Error('disk full');storage.set(key,value);}}});
  t.after(()=>previous?Object.defineProperty(globalThis,'localStorage',previous):delete globalThis.localStorage);
  const state={beforeMutation:null,transform:null,failRead:false,holdRead:null};
  async function request(body,path='/api/agent-team') {
    const mutation=['org-bind','org-unbind'].includes(body.action),entry={body:JSON.parse(JSON.stringify(body)),path};calls.push(entry);
    if(mutation)await state.beforeMutation?.(body);
    else {if(state.failRead)throw Error('read unavailable');await state.holdRead?.(body);}
    let result=await host.post(path.endsWith('/session-link')?{contractVersion:1,...body}:body,path);
    result=state.transform?.(body,result)||result;entry.response=result;
    if(result.status>=400||result.body.ok===false)throw workbenchApiError(result.body,result.status);
    return result.body.data??result.body;
  }
  let runtime;
  const React={createElement:(type,props,...children)=>({type,props:props||{},children}),useState(initial){const i=runtime.cursor++;if(!(i in runtime.slots))runtime.slots[i]=typeof initial==='function'?initial():initial;return[runtime.slots[i],value=>{runtime.slots[i]=typeof value==='function'?value(runtime.slots[i]):value;}];},useRef(initial){const i=runtime.cursor++;return runtime.slots[i]||={current:initial};},useEffect(fn,deps=[]){const i=runtime.cursor++;if(!runtime.deps[i]||deps.some((d,j)=>d!==runtime.deps[i][j])){runtime.deps[i]=deps;runtime.queue.push(()=>{runtime.cleanups[i]?.();runtime.cleanups[i]=fn();});}}};
  const {OrgBindings}=createOrgBindingWorkbench(React,{api:body=>request(body),collaborationApi:body=>request(body,'/api/agent-team/session-link')});
  function mount(props={workspaceId:'a',active:true}){const view={slots:[],deps:[],queue:[],cleanups:[],cursor:0,props,render(){runtime=this;this.cursor=0;this.tree=OrgBindings(this.props);this.queue.splice(0).forEach(fn=>fn());},async settle(){for(let i=0;i<12;i++){this.render();await tick();}return this.tree;},unmount(){this.cleanups.forEach(fn=>fn?.());}};t.after(()=>view.unmount());return view;}
  const view=mount();await view.settle();
  const control=name=>find(view.tree,node=>node.props['aria-label']===name),button=name=>find(view.tree,node=>node.type==='button'&&text(node)===name);
  const settle=()=>view.settle();
  async function open(){find(view.tree,node=>node.type==='details').props.onToggle({currentTarget:{open:true}});await settle();for(let i=0;i<100&&button('提交组织变更').props.disabled&&text(view.tree).includes('尚未重新核实');i++)await settle();}
  async function select(name,value){const c=control(name);assert.ok(!c.props.disabled,name);c.props.onChange({target:{value}});await settle();}
  async function click(name){const b=button(name);assert.ok(!b.props.disabled,name);await b.props.onClick?.();await settle();}
  async function ack(){control('确认组织权限变更').props.onChange({target:{checked:true}});await settle();}
  async function submit(){await ack();await find(view.tree,node=>node.type==='form').props.onSubmit({preventDefault(){}});await settle();}
  return {host,view,mount,calls,state,storage,open,control,button,select,click,ack,submit,settle,text:()=>text(view.tree),writes:()=>calls.filter(c=>['org-bind','org-unbind'].includes(c.body.action)),journal:()=>JSON.parse(storage.get('dsh-agent-team.org-binding.v1:a')||'null')};
}

test('normalizes actual main/session-link envelopes and never guesses an absent revision',async()=>{
  const fixtures=JSON.parse(await readFile(new URL('../../../projects/workbench-next/artifacts/WB-NEXT-011/ui-response-fixtures.json',import.meta.url),'utf8'));
  const response=fixtures.staleRevision,error=workbenchApiError(response.body,response.status);
  assert.equal(error.code,'BINDING_STALE');assert.equal(error.currentRevision,1);assert.equal(error.message,response.body.error);assert.equal(error.envelope,response.body);
  const nested=workbenchApiError({ok:false,error:{code:'BINDING_STALE',message:'changed',currentRevision:8}},409);assert.equal(nested.currentRevision,8);assert.equal(nested.message,'changed');
  const partial=workbenchApiError({error:'history',code:'ORG_HISTORY_UNAVAILABLE',operationId:'original',rootResult:{binding:{revision:1}}},503);assert.equal(partial.operationId,'original');assert.equal(partial.rootResult.binding.revision,1);
  assert.equal(workbenchApiError({error:{code:'X'}},503).message,'HTTP 503');
  assert.equal(orgBindingPreview({roots:{bindings:[]}},'a','commander').revision,null);
});

test('real HTTP CAS bind/unbind/rebind reads monotonic revision and explicit binding identity',async t=>{
  const ui=await harness(t);assert.equal(ui.calls.length,0,'closed panel has no reads/writes');await ui.open();assert.match(ui.text(),/当前角色未绑定/);
  const candidate=find(ui.view.tree,n=>n.type==='option'&&n.props.value==='root-a');
  assert.match(candidate.children.join(''),/未绑定/);
  assert.doesNotMatch(candidate.children.join(''),/root-a/);
  await ui.select('组织候选根会话','root-a');await ui.select('组织操作说明人','人工说明原稿');await ui.submit();assert.equal(ui.writes().length,1);assert.equal(ui.writes()[0].body.expectedRevision,0);assert.equal(ui.journal().receipt.binding.revision,1);
  await ui.click('重新核对并返回编辑');assert.equal(ui.control('组织操作说明人').props.value,'人工说明原稿');assert.equal(ui.control('组织候选根会话').props.value,'');
  await ui.select('组织操作','unbind');await ui.submit();const unbind=ui.writes()[1].body;assert.equal(unbind.expectedRevision,1);assert.equal(unbind.bindingId,ui.writes()[0].response.body.binding.bindingId);assert.equal(ui.journal().receipt.revoked.revision,2);
  await ui.click('重新核对并返回编辑');await ui.select('组织操作','bind');await ui.select('组织候选根会话','root-a');await ui.submit();assert.equal(ui.writes()[2].body.expectedRevision,2);assert.equal(ui.journal().receipt.binding.revision,3);const sent=ui.host.prompts.map(entry=>entry.request);assert.equal(sent.length,2,'每一次成功绑定都向被绑会话投递一次身份说明');const bodyOf=request=>String((request?.content??[]).map(part=>part.text??'').join(''));assert.ok(sent.every(request=>bodyOf(request).includes('[[DSH-AGENT-TEAM-IDENTITY]]')),'身份说明带幂等标记');assert.match(bodyOf(sent[0]),/【项目指挥官】/);assert.match(bodyOf(sent[1]),/【项目指挥官】/);assert.match(bodyOf(sent[0]),/slot=project-commander/);assert.equal(sent[0].sessionId,'root-a');assert.notEqual(sent[0].requestId,sent[1].requestId,'重新绑定是新的绑定标识');
});

test('overall commander uses the global slot revision, not the project slot',async t=>{
  const ui=await harness(t);await ui.open();await ui.select('组织指挥角色','overall-commander');await ui.select('组织候选根会话','root-a');await ui.submit();assert.equal(ui.writes()[0].body.kind,'overall-commander');assert.equal(ui.journal().receipt.binding.slot,'overall-commander');assert.equal(ui.journal().receipt.binding.revision,1);
});

test('legacy history stays separate from current roots; explicit cleanup never revokes roots',async t=>{
  const ui=await harness(t);const legacy={version:2,overallCommander:null,projects:{a:{commander:{sessionId:'root-a',source:'manual'},roles:{},history:[]}},history:[],requests:{},dispatches:{}};
  await writeFile(join(ui.host.a.path,'.agent-team-manager','org.json'),JSON.stringify(legacy));await ui.open();assert.match(ui.text(),/当前角色未绑定/);assert.match(ui.text(),/authority.*legacy/s);
  await ui.host.bind();await ui.click('重新检测组织与 roots');const before=orgBindingPreview({roots:ui.calls.filter(c=>c.body.action==='session-root-inspect').at(-1).response.body.data},'a','commander').current;
  await ui.select('组织操作','legacy');await ui.submit();const body=ui.writes()[0].body;assert.equal(body.legacyOnly,true);assert.equal(body.expectedRevision,undefined);assert.equal(body.bindingId,undefined);assert.equal(ui.journal().receipt.rootsUnchanged,true);
  const roots=await ui.host.post({action:'session-root-inspect',contractVersion:1,workspaceId:'a'},'/api/agent-team/session-link');assert.equal(roots.body.data.bindings[0].bindingId,before.bindingId);assert.equal(roots.body.data.slotRevisions['project-commander:a'],1);
});

test('takeover detected in fresh preflight stops POST, clears candidate/ack and retains the human draft',async t=>{
  const ui=await harness(t);await ui.open();await ui.select('组织候选根会话','root-a');await ui.select('组织操作说明人','keep me');await ui.host.bind();await ui.submit();assert.equal(ui.writes().length,0);assert.match(ui.text(),/BINDING_STALE/);assert.equal(ui.control('组织候选根会话').props.value,'');assert.equal(ui.control('组织操作说明人').props.value,'keep me');assert.equal(ui.control('确认组织权限变更').props.checked,false);
});

test('server CAS rejection preserves original journal; fresh correction requires reselect and confirmation',async t=>{
  const ui=await harness(t);await ui.open();await ui.select('组织候选根会话','root-a');await ui.select('组织操作说明人','keep draft');ui.state.beforeMutation=async()=>{ui.state.beforeMutation=null;await ui.host.bind();};await ui.submit();assert.equal(ui.journal().rejected.code,'BINDING_STALE');assert.equal(ui.journal().rejected.currentRevision,1);assert.ok(ui.button('按原请求幂等重试').props.disabled);
  ui.state.failRead=true;await ui.click('重新核对并返回编辑');assert.ok(ui.journal(),'failed refresh cannot discard original request');ui.state.failRead=false;await ui.click('重新核对并返回编辑');assert.equal(ui.journal(),null);assert.equal(ui.control('组织候选根会话').props.value,'');assert.equal(ui.control('组织操作说明人').props.value,'keep draft');assert.ok(ui.button('提交组织变更').props.disabled);
});

test('actual history failure inspects original operation then repairs with the identical request, without rebinding',async t=>{
  const ui=await harness(t);await ui.open();await ui.select('组织候选根会话','root-a');const file=join(ui.host.a.path,'.agent-team-manager','org.json');ui.state.beforeMutation=async()=>{ui.state.beforeMutation=null;await mkdir(file);};await ui.submit();const original=ui.writes()[0].body,journal=ui.journal();assert.ok(journal.operationId);assert.equal(journal.rootResult.binding.revision,1);assert.match(ui.text(),/ORG_HISTORY_UNAVAILABLE/);
  await rm(file,{recursive:true});await ui.click('查证并补记原组织请求');assert.equal(ui.writes().length,2);assert.deepEqual(ui.writes()[1].body,original);assert.ok(ui.calls.some(c=>c.body.action==='session-root-inspect'&&c.body.operationId===journal.operationId));assert.equal(ui.journal().receipt.replayed,true);assert.equal(ui.journal().receipt.binding.revision,1);assert.equal(ui.journal().completed,true);
});

test('uncertain response only retries exact persisted payload; mismatched operation cannot trigger repair',async t=>{
  const ui=await harness(t);await ui.open();await ui.select('组织候选根会话','root-a');ui.state.transform=(body,result)=>{if(body.action==='org-bind'){ui.state.transform=null;throw Error('lost response');}return result;};await ui.submit();const original=ui.writes()[0].body;assert.equal(ui.journal().completed,undefined);await ui.click('按原请求幂等重试');assert.deepEqual(ui.writes()[1].body,original);assert.equal(ui.journal().receipt.binding.revision,1);
  await ui.click('重新核对并返回编辑');await ui.select('组织候选根会话','root-a');const file=join(ui.host.a.path,'.agent-team-manager','org.json');await rm(file);ui.state.beforeMutation=async()=>{ui.state.beforeMutation=null;await mkdir(file);};await ui.submit();const count=ui.writes().length;
  ui.state.transform=(body,result)=>body.operationId?{status:200,body:{ok:true,data:{operation:{operationId:body.operationId,input:{workspaceId:'other'}}}}}:result;
  await ui.click('查证并补记原组织请求');assert.equal(ui.writes().length,count);assert.match(ui.text(),/查证不匹配/);
});

test('duplicate submit, journal failure, corrupt storage, and missing revision all stop unsafe new writes',async t=>{
  const ui=await harness(t);await ui.open();await ui.select('组织候选根会话','root-a');await ui.ack();const submit=find(ui.view.tree,n=>n.type==='form').props.onSubmit;await Promise.all([submit({preventDefault(){}}),submit({preventDefault(){}})]);await ui.settle();assert.equal(ui.writes().length,1);
  const failed=await harness(t,{storageFailure:true});await failed.open();await failed.select('组织候选根会话','root-a');await failed.submit();assert.equal(failed.writes().length,0);assert.match(failed.text(),/disk full/);
  const corrupt=await harness(t,{storage:new Map([['dsh-agent-team.org-binding.v1:a','{bad']])});await corrupt.open();await corrupt.select('组织候选根会话','root-a');await corrupt.submit();assert.equal(corrupt.writes().length,0);assert.ok(corrupt.button('提交组织变更').props.disabled);
  const missing=await harness(t);missing.state.transform=(body,result)=>{if(body.action==='session-root-inspect')delete result.body.data.slotRevisions['project-commander:a'];return result;};await missing.open();await missing.select('组织候选根会话','root-a');await missing.submit();assert.equal(missing.writes().length,0);assert.match(missing.text(),/不能猜测 0/);
});

test('late response after panel hiding cannot replace the next workspace view',async t=>{
  const ui=await harness(t);let release;const gate=new Promise(resolve=>release=resolve);ui.state.holdRead=()=>gate;find(ui.view.tree,n=>n.type==='details').props.onToggle({currentTarget:{open:true}});await ui.settle();ui.view.props={workspaceId:'b',active:false};await ui.settle();release();await ui.settle();assert.ok(!ui.text().includes('root-a'));assert.equal(ui.writes().length,0);assert.ok(ui.button('提交组织变更').props.disabled);
});
