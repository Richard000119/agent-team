import test from 'node:test';
import assert from 'node:assert/strict';
import {createHash,webcrypto,randomUUID} from 'node:crypto';
import {setImmediate as tick} from 'node:timers/promises';
import {readFileSync,mkdtempSync,mkdirSync,writeFileSync,copyFileSync,appendFileSync,rmSync} from 'node:fs';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
import {pathToFileURL} from 'node:url';
import {createDispatchWorkbench,dispatchDimensions,dispatchTaskOptions,dispatchBusinessReview} from '../src/dispatch-form.js';
import {renderSessionPicker} from '../src/session-picker.js';
import {clientBundle} from '../scripts/client-bundle.mjs';

const nodes=tree=>!tree||typeof tree!=='object'?[]:[tree,...(tree.children||[]).flat(Infinity).flatMap(nodes)];
const text=node=>Array.isArray(node)?node.map(text).join(''):node&&typeof node==='object'?text(node.children):String(node??'');
const hash=value=>createHash('sha256').update(value).digest('hex');
const find=(tree,predicate)=>{const node=nodes(tree).find(predicate);assert.ok(node,'expected control');return node;};
const fixtureSnapshot={binding:{workspaceKey:'actual-key'},missions:[{slug:'actual-group',identityStatus:'registered',missionIdentity:{missionId:'actual-mission',generation:'actual-generation'},taskIdentities:[{identityStatus:'registered',entityId:'actual-task-entity',generation:'actual-task-generation',rawTaskId:'T-1'}]}]};

async function harness(t,options={}){
  let runtime,module;
  const storage=options.storage||new Map(),calls=[],records=options.records||new Map();
  const state={enabled:options.enabled??true,status:options.status||'accepted',fail:options.fail,failList:false,failStatus:false,revision:1,slot:options.slot||'project-commander',rootTitle:options.rootTitle||'Real root',turnOutcome:'unknown',subtle:webcrypto.subtle};
  const previous={storage:globalThis.localStorage,navigator:globalThis.navigator};
  Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)??null,setItem:(key,value)=>{if(options.storageFailure&&key.includes('task-dispatch.v1:'))throw Error('disk full');storage.set(key,value);}}});
  const copied=[];Object.defineProperty(globalThis,'navigator',{configurable:true,value:{clipboard:{writeText:async value=>copied.push(value)}}});
  t.after(()=>{Object.defineProperty(globalThis,'localStorage',{configurable:true,value:previous.storage});Object.defineProperty(globalThis,'navigator',{configurable:true,value:previous.navigator});});
  const bindings=()=>[{bindingId:'real-binding',sessionId:'root-real',workspaceId:'wa',slot:state.slot,revision:state.revision,modelState:'ready'},{bindingId:'foreign-binding',sessionId:'foreign-root',workspaceId:'wb',slot:'project-commander',revision:1,modelState:'ready'}];
  const roots=()=>[{sessionId:'root-real',title:state.rootTitle,modelState:'ready'},{sessionId:'ordinary-root',title:'Ordinary root',modelState:'ready'}];
  async function collaborationApi(body){calls.push(body);if(body.action==='session-root-inspect')return {bindings:bindings()};if(state.failList)throw Object.assign(Error('list failed'),{code:'HOST_UNAVAILABLE'});return {workspaceId:body.workspaceId,sessions:roots()};}
  async function api(body){calls.push(body||{action:'capabilities'});if(!body)return {features:{unifiedDispatch:state.enabled},taskDispatch:{enabled:state.enabled,reason:state.enabled?null:'DISPATCH_DISABLED'}};
    if(body.action==='p0-read')return {data:options.noTasks?null:fixtureSnapshot};
    if(body.action==='snapshot')return {projects:[{slug:'actual-group',tasks:[{id:'T-1',review:{approved:true,reviewer:'real-reviewer'},userAcceptance:{stale:false,latest:{decision:'accepted'}}}]}]};
    if(body.action==='agents')return {root:{id:body.rootSessionId},agents:[{id:'child-real',title:'Real child',parentId:'parent-real',mode:'continuable'},{id:'blocked-child',parentId:'root-real',mode:'ephemeral'}]};
    if(body.action==='task-dispatch'){
      if(state.fail)throw Object.assign(Error('transport interrupted'),{status:state.fail===409?409:503,detail:{code:state.fail===409?'BINDING_STALE':'HOST_UNAVAILABLE'}});
      const command={id:'command-'+body.operationId,workspaceId:body.workspaceId,operationId:body.operationId,target:body.target,text:body.text,textHash:hash(body.text),fingerprint:'server-fingerprint',taskIdentity:body.taskRef||{projectId:null,unknownReason:'IDENTITY_UNKNOWN'},createdAt:'2026-11-26T15:00:00+08:00',status:state.status,delivery:{status:state.status,accepted:state.status==='accepted'}};
      if(options.mismatchReceipt)command.textHash='wrong-hash';records.set(body.operationId,command);return {command,delivery:command.delivery,outcome:{state:'settled',outcome:'succeeded',reason:'completed'},replayed:false};
    }
    if(state.failStatus)throw Object.assign(Error('status unavailable'),{status:503,detail:{code:'HOST_UNAVAILABLE'}});
    const command=records.get(body.operationId);if(!command)throw Object.assign(Error('not found'),{status:404,detail:{code:'OPERATION_NOT_FOUND'}});
    return {command:{...command,status:state.status},delivery:{status:state.status},outcome:{state:state.turnOutcome==='unknown'?'registered':'settled',outcome:state.turnOutcome,reason:state.turnOutcome==='unknown'?'awaiting-claim':'completed'},replayed:true};
  }
  const React={createElement:(type,props,...children)=>({type,props:props||{},children}),useState(initial){const i=runtime.cursor++;if(!(i in runtime.slots))runtime.slots[i]=typeof initial==='function'?initial():initial;return [runtime.slots[i],value=>{runtime.slots[i]=typeof value==='function'?value(runtime.slots[i]):value;}];},useRef(initial){const i=runtime.cursor++;return runtime.slots[i]||={current:initial};},useEffect(fn,deps=[]){const i=runtime.cursor++;if(!runtime.deps[i]||deps.some((d,j)=>d!==runtime.deps[i][j])){runtime.deps[i]=deps;runtime.queue.push(()=>{runtime.cleanups[i]?.();runtime.cleanups[i]=fn();});}}};
  module=createDispatchWorkbench(React,{api,collaborationApi,renderSessionPicker,DraftAssistant:function DraftAssistant(){}});
  function mount(type=module.TaskDispatch,props={workspaceId:'wa',workspaces:[{id:'wa',title:'Workspace A'},{id:'wb',title:'Workspace B'}],prefill:options.prefill||{}}){
    const r={slots:[],deps:[],queue:[],cleanups:[],cursor:0,tree:null,props,render(){runtime=this;this.cursor=0;this.tree=type(this.props);this.queue.splice(0).forEach(fn=>fn());return this.tree;},async settle(){for(let i=0;i<10;i++){this.render();await tick();}return this.tree;},unmount(){this.cleanups.forEach(fn=>fn?.());}};t.after(()=>r.unmount());return r;
  }
  const view=mount();await view.settle();
  const control=name=>find(view.tree,n=>n.props?.['aria-label']===name);
  const button=name=>find(view.tree,n=>n.type==='button'&&text(n)===name);
  async function click(name){const b=button(name);assert.ok(!b.props.disabled,name+' disabled');await b.props.onClick?.();await view.settle();}
  async function select(name,value){const c=control(name);assert.ok(!c.props.disabled);c.props.onChange({target:{value}});await view.settle();}
  async function choose(kind='commander'){
    await select('下发目标类型',kind);const selector=control('下发目标');const option=nodes(selector).find(n=>n.type==='option'&&n.props.value&&!n.props.disabled);assert.ok(option);await select('下发目标',option.props.value);
  }
  async function prepare(value=' human body\n原文 ',kind='commander'){await choose(kind);await click('下一步：正文');control('下发正文').props.onChange({target:{value}});await view.settle();await click('下一步：确认');}
  async function send(){control('确认真实下发').props.onChange({target:{checked:true}});await view.settle();const form=find(view.tree,n=>n.type==='form');await form.props.onSubmit({preventDefault(){}});await view.settle();}
  return {view,control,button,click,select,choose,prepare,send,state,storage,records,calls,copied,text:()=>text(view.tree),module,mount};
}

test('three real target kinds use shared picker and exact fresh payload, with optional task reference',async t=>{
  for(const kind of ['commander','session','member'])await t.test(kind,async t=>{
    const ui=await harness(t);await ui.choose(kind);
    const choices=nodes(ui.control('下发目标')).filter(n=>n.type==='option');assert.ok(!choices.some(n=>n.props.value.includes('foreign-binding')));
    assert.ok(!choices.some(n=>/root-real|ordinary-root|parent-real|child-real/.test(text(n))));
    if(kind==='member')assert.ok(choices.some(n=>n.props.disabled&&text(n).includes('成员不可继续执行')));
    await ui.select('下发关联任务',JSON.stringify(dispatchTaskOptions(fixtureSnapshot,'wa')[0].ref));await ui.click('下一步：正文');ui.control('下发正文').props.onChange({target:{value:' original\n正文 '}});await ui.view.settle();await ui.click('下一步：确认');
    assert.match(ui.text(),/textHash/);
    assert.match(ui.text(),/关联任务：actual-group \/ T-1/);
    const technical=nodes(ui.view.tree).find(n=>n.type==='details'&&text(n).includes('确认目标与请求技术详情'));
    assert.match(text(technical),/actual-task-entity/);
    await ui.send();
    const sent=ui.calls.filter(c=>c.action==='task-dispatch');assert.equal(sent.length,1);assert.equal(sent[0].target.kind,kind);assert.equal(sent[0].text,' original\n正文 ');assert.equal(sent[0].taskRef.taskEntityId,'actual-task-entity');assert.equal(sent[0].confirmed,true);assert.equal(sent[0].contractVersion,undefined);
    if(kind==='commander')assert.equal(sent[0].target.expectedRevision,1);
    if(kind==='member')assert.deepEqual(sent[0].target,{kind:'member',rootSessionId:'root-real',parentSessionId:'parent-real',childSessionId:'child-real'});
    const journal=JSON.parse(ui.storage.get('dsh-agent-team.task-dispatch.v1:wa'));assert.equal(journal.textHash,hash(sent[0].text));assert.equal(journal.payload.operationId,sent[0].operationId);
  });
});

test('feature default false blocks the new dispatch but still mounts an editable no-group flow',async t=>{
  const ui=await harness(t,{enabled:false,noTasks:true});await ui.prepare();ui.control('确认真实下发').props.onChange({target:{checked:true}});await ui.view.settle();assert.ok(ui.button('确认下发任务').props.disabled);await ui.send();assert.equal(ui.calls.filter(c=>c.action==='task-dispatch').length,0);assert.match(ui.text(),/DISPATCH_DISABLED/);
});

test('busy guard defeats duplicate submit and a matching terminal receipt alone enables explicit next request',async t=>{
  const ui=await harness(t);await ui.prepare();ui.control('确认真实下发').props.onChange({target:{checked:true}});await ui.view.settle();const submit=find(ui.view.tree,n=>n.type==='form').props.onSubmit;await Promise.all([submit({preventDefault(){}}),submit({preventDefault(){}})]);await ui.view.settle();assert.equal(ui.calls.filter(c=>c.action==='task-dispatch').length,1);await ui.click('明确开始另一条下发');assert.equal(ui.storage.get('dsh-agent-team.task-dispatch.v1:wa'),'null');await ui.choose();await ui.click('下一步：正文');assert.equal(ui.control('下发正文').props.value,' human body\n原文 ');
});

test('unknown journal survives remount, queries only original ID, and not-found never permits resend',async t=>{
  const ui=await harness(t,{status:'unknown'});await ui.prepare();await ui.send();const id=ui.calls.find(c=>c.action==='task-dispatch').operationId;ui.view.unmount();const next=ui.mount();await next.settle();assert.ok(text(next.tree).includes(id));
  const query=find(next.tree,n=>n.type==='button'&&text(n)==='查询原请求状态');await query.props.onClick();await next.settle();assert.equal(ui.calls.filter(c=>c.action==='task-dispatch').length,1);assert.equal(ui.calls.filter(c=>c.action==='task-dispatch-status').at(-1).operationId,id);
  ui.records.clear();await query.props.onClick();await next.settle();assert.match(text(next.tree),/OPERATION_NOT_FOUND/);assert.ok(!nodes(next.tree).some(n=>n.type==='button'&&text(n)==='明确开始另一条下发'));assert.ok(ui.storage.get('dsh-agent-team.task-dispatch.v1:wa').includes(id));
});

test('journal write failure and corrupt journal stop before business POST',async t=>{
  const ui=await harness(t,{storageFailure:true});await ui.prepare();await ui.send();assert.equal(ui.calls.filter(c=>c.action==='task-dispatch').length,0);assert.match(ui.text(),/disk full/);
  ui.storage.set('dsh-agent-team.task-dispatch.v1:wa','{corrupt');const next=ui.mount();await next.settle();assert.match(text(next.tree),/JSON|journal/);assert.ok(!ui.calls.some(c=>c.action==='task-dispatch'));
});

test('target revision refresh aborts confirmation before POST and retains manual body',async t=>{
  const ui=await harness(t);await ui.prepare();ui.state.revision++;await ui.send();assert.equal(ui.calls.filter(c=>c.action==='task-dispatch').length,0);assert.match(ui.text(),/BINDING_STALE/);await ui.click('返回编辑');assert.equal(ui.control('下发正文').props.value,' human body\n原文 ');
});

test('mismatched receipt and transport failure retain original journal instead of inventing a terminal result',async t=>{
  for(const options of [{mismatchReceipt:true},{fail:true}])await t.test(JSON.stringify(options),async t=>{
    const ui=await harness(t,options);await ui.prepare();await ui.send();assert.equal(ui.calls.filter(c=>c.action==='task-dispatch').length,1);assert.ok(ui.storage.has('dsh-agent-team.task-dispatch.v1:wa'));assert.ok(!nodes(ui.view.tree).some(n=>n.type==='button'&&text(n)==='明确开始另一条下发'));assert.match(ui.text(),/原请求|原下发请求/);
  });
});

test('four dimensions keep turn success distinct from business acceptance and preserve unknown reasons',()=>{
  const result=dispatchDimensions({command:{status:'accepted'},delivery:{status:'accepted'},outcome:{state:'settled',outcome:'succeeded',reason:'completed'}});assert.equal(result.delivered,'宿主已接收');assert.equal(result.execution,'回合正常结束');assert.equal(result.review,'未审核');assert.equal(result.acceptance,'验收状态未知');
  const unknown=dispatchDimensions({command:{status:'unknown'},outcome:{state:'registered',outcome:'unknown',reason:'subscription-unavailable'}});assert.equal(unknown.reason,'结局订阅不可用');assert.equal(unknown.unknown,true);
});

test('011 final HTTP fixtures keep durable acceptance and turn end separate from explicit business decisions',()=>{
  const fixtures=JSON.parse(readFileSync(new URL('../../../projects/workbench-next/artifacts/WB-NEXT-011/ui-response-fixtures.json',import.meta.url),'utf8'));
  const accepted=dispatchDimensions(fixtures.acceptedUnclaimed.body),ended=dispatchDimensions(fixtures.turnEnded.body);
  assert.equal(accepted.delivered,'宿主已接收');assert.equal(accepted.execution,'已关联待执行');assert.equal(accepted.acceptance,'验收状态未知');
  assert.equal(ended.execution,'回合正常结束');assert.equal(ended.review,'未审核');assert.equal(ended.acceptance,'验收状态未知');assert.equal(fixtures.turnEnded.body.command.outcome.status,'unverified');
  const source={source:'explicit ledger',review:{approved:false},userAcceptance:{latest:{decision:'accepted',identityVerified:false}},messageReview:'消息审核已接受'},record={...fixtures.turnEnded.body,businessReview:source};
  const dims=dispatchDimensions(record);assert.equal(dims.review,'审核拒绝');assert.equal(dims.acceptance,'已接受（未认证人工意向）');assert.equal(dims.message,'消息审核已接受');
  const unreadable=dispatchDimensions({...record,readError:'HTTP 503'});assert.equal(unreadable.execution,'未核实');assert.equal(unreadable.review,'未审核');assert.equal(unreadable.acceptance,'验收状态未知');
});

test('011 acceptance-source error withdraws previous acceptance while preserving independently read CLI review',()=>{
  const command={workspaceId:'wa',taskIdentity:dispatchTaskOptions(fixtureSnapshot,'wa')[0].ref},ledger={projects:[{slug:'actual-group',acceptanceError:'ACCEPTANCE_CORRUPT',tasks:[{id:'T-1',review:{approved:true},userAcceptance:{latest:{decision:'accepted',identityVerified:false}}}]}]};
  const review=dispatchBusinessReview(command,fixtureSnapshot,ledger);assert.equal(review.userAcceptance,null);assert.equal(review.acceptanceError,'ACCEPTANCE_CORRUPT');const dims=dispatchDimensions({command,businessReview:review});assert.equal(dims.review,'审核通过');assert.equal(dims.acceptance,'验收状态未知');
});

test('business review joins workspace/mission/task generations and reads real ledger review and user acceptance',()=>{
  const ref=dispatchTaskOptions(fixtureSnapshot,'wa')[0].ref,command={workspaceId:'wa',taskIdentity:ref};
  const ledger={projects:[{slug:'actual-group',tasks:[{id:'T-1',review:{approved:true},userAcceptance:{latest:{decision:'accepted'},stale:true}}]},{slug:'same-name-other-mission',tasks:[{id:'T-1',review:{approved:false}}]}]};
  const view=dispatchBusinessReview(command,fixtureSnapshot,ledger);assert.ok(view.source);assert.equal(view.review.approved,true);assert.equal(dispatchDimensions({command,businessReview:view}).acceptance,'验收已过期');
  for(const [key,value] of [['workspaceId','wb'],['missionGeneration','other'],['taskGeneration','other'],['taskEntityId','other'],['missionId','other']])assert.equal(dispatchBusinessReview({...command,taskIdentity:{...ref,[key]:value}},fixtureSnapshot,ledger).source,null,key);
  assert.equal(dispatchBusinessReview({...command,taskIdentity:{taskId:'T-1'}},fixtureSnapshot,ledger).source,null);
});

test('current task prefill selects only a matching registered mission/task option',async t=>{
  const ui=await harness(t,{prefill:{taskId:'T-1',missionSlug:'actual-group',text:'specific task'}});assert.equal(ui.control('下发关联任务').props.value,JSON.stringify(dispatchTaskOptions(fixtureSnapshot,'wa')[0].ref));
  const missing=await harness(t,{prefill:{taskId:'T-1',missionSlug:'unknown-group'}});assert.equal(missing.control('下发关联任务').props.value,'');
});

test('explicit BINDING_STALE rejection plus original-ID not-found enables correction while network not-found stays locked',async t=>{
  const ui=await harness(t,{fail:409});await ui.prepare();await ui.send();const first=ui.calls.find(c=>c.action==='task-dispatch').operationId;
  await ui.click('查询原请求状态');await ui.click('修正未登记的拒绝并返回目标');assert.equal(ui.storage.get('dsh-agent-team.task-dispatch.v1:wa'),'null');
  ui.state.fail=false;ui.state.revision++;await ui.click('刷新下发目标与能力');await ui.choose();await ui.click('下一步：正文');assert.equal(ui.control('下发正文').props.value,' human body\n原文 ');await ui.click('下一步：确认');await ui.send();
  const sent=ui.calls.filter(c=>c.action==='task-dispatch');assert.equal(sent.length,2);assert.notEqual(sent[1].operationId,first);assert.equal(sent[1].target.expectedRevision,2);assert.equal(ui.records.size,1,'rejected request caused no host delivery');
  const network=await harness(t,{fail:true});await network.prepare();await network.send();await network.click('查询原请求状态');assert.ok(!nodes(network.view.tree).some(n=>n.type==='button'&&text(n)==='修正未登记的拒绝并返回目标'));assert.equal(network.calls.filter(c=>c.action==='task-dispatch').length,1);
});

test('overview refresh key rereads outcome even when the durable command is unchanged',async t=>{
  const ui=await harness(t);await ui.prepare();await ui.send();const command=[...ui.records.values()][0];const view=ui.mount(ui.module.DispatchTracking,{commands:[command],workspaceId:'wa',active:true,refreshKey:1});await view.settle();assert.match(text(view.tree),/已关联待执行/);
  const initial=ui.calls.filter(c=>c.action==='task-dispatch-status').length;ui.state.turnOutcome='succeeded';view.props={...view.props,refreshKey:2};await view.settle();assert.ok(ui.calls.filter(c=>c.action==='task-dispatch-status').length>initial);assert.match(text(view.tree),/回合正常结束/);assert.ok(!text(view.tree).includes('任务成功'));
});

test('Command detail query updates without a parent callback and legacy requestId tracking shares the same query path',async t=>{
  const ui=await harness(t);await ui.prepare();await ui.send();const command=[...ui.records.values()][0];
  const detail=ui.mount(ui.module.DispatchRecord,{record:{command}});await detail.settle();ui.state.turnOutcome='succeeded';
  await find(detail.tree,n=>n.type==='button'&&text(n)==='查询原请求状态').props.onClick();await detail.settle();assert.match(text(detail.tree),/回合正常结束/);
  ui.state.failStatus=true;await find(detail.tree,n=>n.type==='button'&&text(n)==='查询原请求状态').props.onClick();await detail.settle();assert.match(text(detail.tree),/当前证据不可核实/);assert.ok(!text(detail.tree).includes('回合正常结束'));ui.state.failStatus=false;
  const {operationId,...legacy}=command;const tracking=ui.mount(ui.module.DispatchTracking,{commands:[{...legacy,requestId:operationId}],workspaceId:'wa',active:true,refreshKey:1});await tracking.settle();assert.match(text(tracking.tree),/回合正常结束/);
  ui.state.failStatus=true;tracking.props={...tracking.props,refreshKey:2};await tracking.settle();assert.match(text(tracking.tree),/读取失败/);assert.ok(!text(tracking.tree).includes('回合正常结束'));
  find(tracking.tree,n=>n.props?.['aria-label']==='下发追踪筛选').props.onChange({target:{value:'unknown'}});await tracking.settle();assert.match(text(tracking.tree),new RegExp(operationId));
});

test('real task options require stable registered identity and never fabricate slug-based IDs',()=>{
  assert.equal(dispatchTaskOptions({missions:[{slug:'guess',tasks:[{id:'T-1'}]}]},'wa').length,0);
  assert.equal(dispatchTaskOptions({...fixtureSnapshot,partial:true},'wa').length,0);const options=dispatchTaskOptions(fixtureSnapshot,'wa');assert.equal(options.length,1);assert.equal(options[0].ref.projectId,undefined);assert.equal(options[0].ref.missionId,'actual-mission');
});

test('confirmation freezes workspace and authoritative target role independently of conflicting session titles',async t=>{
  const ui=await harness(t,{slot:'overall-commander',rootTitle:'uat项目指挥'});await ui.prepare('完整正文\n'+ '任务细节'.repeat(70));
  const summary=find(ui.view.tree,n=>n.props?.['aria-label']==='下发来源与目标');
  assert.match(text(summary),/人工下发/);assert.match(text(summary),/目标身份总指挥/);assert.match(text(summary),/Workspace A/);assert.doesNotMatch(text(summary),/uat项目指挥|root-real|Workspace A · wa/);
  ui.state.rootTitle='Renamed root';ui.view.props={...ui.view.props,workspaces:[{id:'wa',title:'Renamed workspace'}]};await ui.click('刷新下发目标与能力');
  const frozen=find(ui.view.tree,n=>n.props?.['aria-label']==='下发来源与目标');assert.match(text(frozen),/Workspace A/);assert.ok(!text(frozen).includes('Renamed'));
  await ui.send();const posted=ui.calls.find(c=>c.action==='task-dispatch'),journal=JSON.parse(ui.storage.get('dsh-agent-team.task-dispatch.v1:wa'));
  assert.equal(posted.presentation,undefined);assert.equal(posted.actor,undefined);assert.equal(posted.sourceBindingId,undefined);assert.equal(journal.presentation.slot,'overall-commander');assert.equal(journal.presentation.sessionId,'root-real');assert.equal(journal.receipt.presentation.workspaceLabel,'Workspace A');
  const detail=ui.mount(ui.module.DispatchRecord,{record:journal.receipt});await detail.settle();assert.match(text(detail.tree),/来源未知/);assert.ok(text(detail.tree).includes(posted.text));assert.match(text(detail.tree),/目标身份总指挥/);
});

test('historical dispatch source and target come from command evidence rather than the current workspace',async t=>{
  const ui=await harness(t),body='  原正文\n'+ '完整历史任务'.repeat(70);
  const command={operationId:'old-op',workspaceId:'wb',target:{kind:'commander',bindingId:'historic'},deliveryTarget:{sessionId:'actual-historical-target'},text:body,status:'accepted',actor:{kind:'session',sessionId:'actual-source'}};
  const wrongSnapshot={workspaceId:'wa',workspaceLabel:'Wrong workspace',target:command.target,slot:'overall-commander',sessionTitle:'Wrong title'};
  const detail=ui.mount(ui.module.DispatchRecord,{record:{command,presentation:wrongSnapshot}});await detail.settle();
  const summary=text(find(detail.tree,n=>n.props?.['aria-label']==='下发来源与目标'));
  assert.match(summary,/会话工具调用/);assert.match(summary,/目标工作区wb/);assert.match(summary,/指挥身份未核实/);assert.doesNotMatch(summary,/actual-source|actual-historical-target|Wrong/);assert.ok(text(detail.tree).includes(body));
  const evidence=nodes(detail.tree).find(n=>n.type==='details'&&text(n).includes('完整下发证据'));assert.match(text(evidence),/actual-historical-target/);
  detail.props={record:{command:{...command,actor:{kind:'owner'}}}};await detail.settle();assert.match(text(detail.tree),/人工下发/);assert.ok(!text(detail.tree).includes('actual-source'));
});

test('session and member targets display identity while technical details and payload keep exact routing',async t=>{
  for(const kind of ['session','member'])await t.test(kind,async t=>{
    const ui=await harness(t);await ui.prepare('正文',kind);const summary=text(find(ui.view.tree,n=>n.props?.['aria-label']==='下发来源与目标'));
    assert.match(summary,/Workspace A/);assert.match(summary,/人工下发/);
    assert.match(summary,kind==='member'?/成员（角色未核实）/:/项目指挥/);
    assert.doesNotMatch(summary,/root-real|parent-real|child-real/);
    const evidence=nodes(ui.view.tree).find(n=>n.type==='details'&&text(n).includes('确认目标与请求技术详情'));assert.match(text(evidence),kind==='member'?/child-real/:/root-real/);
  });
});

test('editable identity requirements stay in the draft body and do not override the selected binding',async t=>{
  const ui=await harness(t);await ui.choose();await ui.click('下一步：正文');
  await ui.click('插入可编辑任务模板');
  assert.match(ui.control('下发正文').props.value,/身份要求（可选）/);
  const body='【身份要求】执行人具备只读环境权限；另一人审核。';
  await ui.select('下发正文',body);
  await ui.click('下一步：确认');await ui.send();
  const posted=ui.calls.find(c=>c.action==='task-dispatch');
  assert.equal(posted.text,body);
  assert.deepEqual(posted.target,{kind:'commander',bindingId:'real-binding',expectedRevision:1});
});

test('actual dispatch bundle equals generated source and rejects added imports/exports outside the bounded allowlist',async t=>{
  assert.equal(clientBundle(),readFileSync(new URL('../lib/client.js',import.meta.url),'utf8'));
  const dir=mkdtempSync(join(tmpdir(),'dispatch-bundle-'));t.after(()=>rmSync(dir,{recursive:true,force:true}));for(const folder of ['src','scripts'])mkdirSync(join(dir,folder));writeFileSync(join(dir,'package.json'),'{"type":"module"}');
  for(const file of ['src/client.js','src/session-picker.js','src/dispatch-form.js','src/role-binding-form.js','src/org-binding-form.js','src/draft-editor.js','src/draft-editor-state.js','src/member-topology.js','scripts/client-bundle.mjs'])copyFileSync(new URL('../'+file,import.meta.url),join(dir,file));
  const bundler=await import(pathToFileURL(join(dir,'scripts/client-bundle.mjs')));
  for(const extra of ['\nexport const unapproved=true;\n',"\nimport x from 'unapproved';\n"]){copyFileSync(new URL('../src/dispatch-form.js',import.meta.url),join(dir,'src/dispatch-form.js'));appendFileSync(join(dir,'src/dispatch-form.js'),extra);assert.throws(()=>bundler.readClientSource(),/Unsupported dispatch form dependency/);}
});
