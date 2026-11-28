import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {randomUUID} from 'node:crypto'
import {draftContextOptions,draftFieldDiff,draftFieldProjection,recordDraftOperation} from '../src/draft-editor.js'
import {setImmediate as tick} from 'node:timers/promises'

function nodes(tree){const result=[];function visit(n){if(!n||typeof n!=='object')return;result.push(n);for(const c of n.children||[])Array.isArray(c)?c.forEach(visit):visit(c)}visit(tree);return result}
function text(n){return Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.children||[]):String(n??'')}
function deferred(){let resolve;const promise=new Promise(r=>resolve=r);return {promise,resolve}}
function harness(t,{kind='command-message',intercept,available=true,roles=['developer'],onApply,initialValue='human original',missionScope,orgError=false}={}){
 let cursor=0,slots=[],deps=[],queue=[],cleanups=[],component,tree
 const adoptions=[]
 let props={workspaceId:'wa',kind,contextKey:'message:a:b',value:initialValue,active:true,missionScope,onApply:(value,proposal)=>{adoptions.push({value,proposal});props={...props,value:onApply?.(value,proposal)??value};return props.value}}
 const calls=[]
 const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children}),useState(init){const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return[slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]},useRef(init){const i=cursor++;return slots[i]||=( {current:init})},useCallback:fn=>fn,useEffect(fn,next=[]){const i=cursor++;if(!deps[i]||next.some((v,j)=>v!==deps[i][j])){deps[i]=next;queue.push(()=>{cleanups[i]?.();cleanups[i]=fn()})}}}
 async function response(data){return{ok:true,json:async()=>({ok:true,data})}}
 async function fetch(url,init={}){const body=init.body?JSON.parse(init.body):null;calls.push({url,body});if(!body)return{ok:true,json:async()=>({ok:true,aiDraft:{available,reason:'disabled',modelRoute:'test/actual-route'}})};const override=await intercept?.(body);if(override)return override;if(body.action==='org')return{ok:true,json:async()=>({ok:true,workspaceId:body.workspaceId,org:{project:{profile:{roles}}},errors:orgError?[{error:'unreadable'}]:[]})};return response({requestId:body.requestId,workspaceId:body.workspaceId,kind:body.kind,editorRevision:body.editorRevision,modelRoute:'test/actual-route',generatedAt:'2026-11-26T12:00:00+08:00',proposal:body.kind==='command-message'?{body:'generated body',expectedOutcome:'review'}:body.kind==='role-prompt'?{roleKey:'developer',responsibilities:['build'],inputs:['goal'],artifacts:['code'],constraints:['review'],reporting:{to:'lead',cadence:'on completion'}}:{title:'Task',goal:'goal',scope:'scope',acceptanceCriteria:['done'],dependsOnCandidates:[]},missingInformation:[],contextRefs:[]})}
 let module
 vm.runInNewContext(readFileSync(new URL('../lib/client.js',import.meta.url),'utf8'),{window:{__ModuleLoader__:{load:value=>module=value}},console,fetch,setTimeout,clearTimeout,AbortController,URL,Intl,Date,crypto:{randomUUID}})
 const plugin=module.factory(()=>React);let panel;plugin.apply({desktopWorkbenches:{register:(_,p)=>panel=p},effect:fn=>fn()})
 const element=panel({active:false,service:{},entry:{}});const panelTree=element.type(element.props)
 const collab=nodes(panelTree).find(n=>n.type?.name==='SessionCollaboration');assert.ok(collab)
 slots=[];deps=[];queue=[];cursor=0
 // DraftAssistant only renders inside the "messages" section of SessionCollaboration, so the
 // default (binding) section legitimately has no draft component. Switch sections first instead
 // of asserting the component out of a view that never shows it.
 const collabProps={...collab.props,workspaceId:'wa',workspaces:[],roots:[],active:false}
 let collabTree=collab.type(collabProps)
 let draftNode=nodes(collabTree).find(n=>n.type?.name==='DraftAssistant')
 if(!draftNode){
  const messagesNav=nodes(collabTree).find(n=>n.type==='button'&&text(n)==='消息协作')
  assert.ok(messagesNav,'会话协作需提供「消息协作」分区入口')
  messagesNav.props.onClick()
  cursor=0
  collabTree=collab.type(collabProps)
  draftNode=nodes(collabTree).find(n=>n.type?.name==='DraftAssistant')
 }
 assert.ok(draftNode,'会话协作的「消息协作」分区需渲染 DraftAssistant 草稿组件')
 component=draftNode.type
 slots=[];deps=[];queue=[];cleanups=[];cursor=0
 function render(){cursor=0;tree=component(props);const pending=queue;queue=[];pending.forEach(fn=>fn());return tree}
 async function settle(){for(let i=0;i<5;i++){render();await tick()}return tree}
 function button(label){const found=nodes(tree).find(n=>n.type==='button'&&text(n)===label);assert.ok(found,label);assert.equal(found.props.type,'button');return found}
 t.after(()=>{for(const fn of cleanups)fn?.()})
 return{render,settle,button,calls,adoptions,get tree(){return tree},get value(){return props.value},setProps(p){props={...props,...p}},unmount(){for(const fn of cleanups)fn?.()},async click(label){const n=button(label);assert.ok(!n.props.disabled,`${label} enabled`);const promise=n.props.onClick();await settle();return promise},async change(value){props={...props,value};await settle()}}
}

test('actual bundle generates preview, adopts explicitly, undo restores human text and never sends business operation',async t=>{
 const ui=harness(t);await ui.settle();await ui.click('生成草稿');assert.equal(ui.value,'human original');assert.ok(text(ui.tree).includes('generated body'));await ui.click('采用到表单');assert.equal(ui.value,'generated body');await ui.click('撤销采用');assert.equal(ui.value,'human original');assert.deepEqual(ui.calls.filter(c=>c.body).map(c=>c.body.action),['ai-draft-generate'])
})

test('013 context selector uses only real stable P0 references and sends only the checked task/source',async t=>{
 const ui=harness(t,{intercept:async body=>body.action==='p0-read'?{ok:true,json:async()=>({ok:true,data:{binding:{workspaceKey:'wk',registryWorkspaceId:'wa'},missions:[{slug:'known',identityStatus:'registered',missionIdentity:{missionId:'m',generation:'mg'},legacy:{tasks:[{id:'T-1'}]},taskIdentities:[{identityStatus:'registered',entityId:'task-real',generation:'tg',rawTaskId:'T-1'}],sources:{goal:{locator:'projects/known/goal.md'},secret:{locator:'projects/known/.env'}}}]}})}:body.action==='ai-draft-generate'?{ok:true,json:async()=>({ok:true,data:{requestId:body.requestId,workspaceId:body.workspaceId,kind:body.kind,editorRevision:body.editorRevision,modelRoute:'provider/real',generatedAt:'now',proposal:{body:'checked only',expectedOutcome:'done',references:[]},missingInformation:[],contextRefs:[...body.allowedContextRefs,...body.taskRefs.map(ref=>'projects/'+ref.legacySlug+'/tasks.json#'+ref.taskId)]}})}:null});await ui.settle();const options=draftContextOptions({binding:{workspaceKey:'wk',registryWorkspaceId:'wa'},missions:[{slug:'known',identityStatus:'registered',missionIdentity:{missionId:'m',generation:'mg'},legacy:{tasks:[{id:'T-1'}]},taskIdentities:[{identityStatus:'registered',entityId:'e',generation:'tg',rawTaskId:'T-1'},{identityStatus:'unregistered',rawTaskId:'T-2'}],sources:{goal:{locator:'projects/known/goal.md'},secret:{locator:'projects/known/.env'}}}]},'wa',{projectId:'p',missionId:'m'});assert.equal(options.tasks.length,1);assert.equal(options.contexts.find(x=>x.locator.includes('.env')).reason.startsWith('CONTEXT_REF_FORBIDDEN'),true);
 await ui.click('读取可选上下文');nodes(ui.tree).find(n=>n.props?.['aria-label']==='上下文引用 projects/known/goal.md').props.onChange({target:{checked:true}});await ui.settle();const taskBox=nodes(ui.tree).find(n=>n.props?.['aria-label']==='任务引用 T-1');assert.ok(taskBox);taskBox.props.onChange({target:{checked:true}});await ui.settle();await ui.click('生成草稿');const request=ui.calls.find(x=>x.body?.action==='ai-draft-generate').body;assert.equal(request.taskRefs[0].taskEntityId,'task-real');assert.deepEqual(request.allowedContextRefs,['projects/known/goal.md']);assert.equal(request.taskRefs.length,1);assert.ok(text(ui.tree).includes('本次实际发送上下文（服务审计回显）'));
});

test('field differences map locally, retain task IDs, and preserve chosen message target',()=>{
 const h=(type,props,...children)=>({type,props,children});const current={id:'KEEP-1',title:'Human',targetBindingId:'target-A'},task=draftFieldProjection('task',{title:'AI',goal:'g',acceptanceCriteria:['a']},current),message=draftFieldProjection('command-message',{body:'proposal',targetHint:{bindingId:'target-B'}},{body:'old',targetBindingId:'target-A'});
 assert.equal(task.id,'KEEP-1');assert.equal(task.title,'AI');assert.equal(message.targetBindingId,'target-A');assert.equal(message.body,'proposal');const diff=draftFieldDiff(h,current,{title:'AI'});assert.ok(diff.children.some(row=>row.props['data-change']==='changed'));assert.ok(diff.children.some(row=>row.props['data-change']==='removed'));
});

test('editable message candidate rejects fabricated refs, adopts valid edits, and old apply cannot bypass invalid JSON',async t=>{
 const ui=harness(t);await ui.settle();await ui.click('生成草稿');const stale=ui.button('采用到表单');
 const edit=value=>nodes(ui.tree).find(n=>n.props?.['aria-label']==='编辑AI候选草稿').props.onChange({target:{value}});
 edit(JSON.stringify({intent:'dispatch',body:'amended',targetHint:{bindingId:'other-target'},expectedOutcome:'evidence',references:['manual:unselected']}));await ui.settle();assert.ok(ui.button('采用到表单').props.disabled);assert.match(text(ui.tree),/消息引用未包含/);stale.props.onClick();assert.equal(ui.value,'human original');
 edit('{');await ui.settle();assert.ok(ui.button('采用到表单').props.disabled);edit(JSON.stringify({intent:'dispatch',body:'amended',targetHint:{bindingId:'other-target'},expectedOutcome:'evidence',references:[]}));await ui.settle();await ui.click('采用到表单');assert.equal(ui.value,'amended');assert.equal(ui.calls.filter(c=>c.body?.action==='ai-draft-generate').length,1);
});

test('editable task candidate cannot introduce unselected dependency identity or malformed acceptance',async t=>{
 const ui=harness(t,{kind:'task'});await ui.settle();await ui.click('生成草稿');const edit=value=>nodes(ui.tree).find(n=>n.props?.['aria-label']==='编辑AI候选草稿').props.onChange({target:{value:JSON.stringify(value)}}),proposal={title:'Task',goal:'g',scope:'s',acceptanceCriteria:['done'],dependsOnCandidates:[]};
 edit({...proposal,dependsOnCandidates:[{taskRef:{taskId:'fabricated'},reason:'invented'}]});await ui.settle();assert.match(text(ui.tree),/依赖候选 1/);assert.ok(ui.button('采用到表单').props.disabled);edit({...proposal,acceptanceCriteria:'not an array'});await ui.settle();assert.match(text(ui.tree),/验收列表无效/);edit(proposal);await ui.settle();assert.ok(!ui.button('采用到表单').props.disabled);
});

test('failed reference refresh invalidates prior preview and clears all selected references before another generation',async t=>{
 let reads=0;const ui=harness(t,{intercept:async body=>{if(body.action==='p0-read'){if(++reads>1)throw Error('source read failed');return{ok:true,json:async()=>({ok:true,data:{binding:{workspaceKey:'wk',registryWorkspaceId:'wa'},missions:[{slug:'known',identityStatus:'registered',missionIdentity:{missionId:'m',generation:'mg'},sources:{goal:{locator:'projects/known/goal.md'}}}]}})}}if(body.action==='ai-draft-generate')return{ok:true,json:async()=>({ok:true,data:{...body,proposal:{body:'first'},contextRefs:body.allowedContextRefs,missingInformation:[]}})}}});
 await ui.settle();await ui.click('读取可选上下文');nodes(ui.tree).find(n=>n.props?.['aria-label']==='上下文引用 projects/known/goal.md').props.onChange({target:{checked:true}});await ui.settle();await ui.click('生成草稿');const stale=ui.button('采用到表单');await ui.click('读取可选上下文');assert.ok(!text(ui.tree).includes('草稿预览'));stale.props.onClick();assert.equal(ui.value,'human original');await ui.click('生成草稿');assert.deepEqual(ui.calls.filter(c=>c.body?.action==='ai-draft-generate').at(-1).body.allowedContextRefs,[]);
});

test('P0 selection requires a unique live ledger join and refuses drifted or foreign snapshot',()=>{
 const mission={slug:'known',identityStatus:'registered',missionIdentity:{missionId:'m',generation:'mg'},legacy:{tasks:[{id:'DUP'},{id:'DUP'}]},taskIdentities:[{identityStatus:'registered',entityId:'e',generation:'tg',rawTaskId:'DUP'},{identityStatus:'registered',entityId:'orphan',generation:'tg',rawTaskId:'MISSING'}]},snapshot={binding:{workspaceKey:'wk',registryWorkspaceId:'wa'},missions:[mission]};
 assert.deepEqual(draftContextOptions(snapshot,'wa').tasks,[]);assert.deepEqual(draftContextOptions({...snapshot,partial:true},'wa').tasks,[]);assert.deepEqual(draftContextOptions(snapshot,'foreign').tasks,[]);
});

test('draft-operation association waits for a genuine target ID and checks durable local readback',t=>{
 const old=globalThis.localStorage,storage=new Map();Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)}});t.after(()=>Object.defineProperty(globalThis,'localStorage',{configurable:true,value:old}));
 const adoption={draftRequestId:'draft-1',kind:'task',modelRoute:'p/m',generatedAt:'then',adoptedAt:'now'};assert.equal(recordDraftOperation(adoption,null),null);const linked=recordDraftOperation(adoption,'actual-operation-1','accepted');assert.equal(linked.targetOperationId,'actual-operation-1');assert.equal(JSON.parse(storage.get('dsh-agent-team.ai-adoption.v1:draft-1')).kind,'task');
});
test('manual parent editing after preview rejects old apply and preserves human text',async t=>{
 const ui=harness(t);await ui.settle();await ui.click('生成草稿');const old=ui.button('采用到表单');await ui.change('new human');old.props.onClick();await ui.settle();assert.equal(ui.value,'new human');assert.ok(!text(ui.tree).includes('草稿预览'))
})
test('late response after parent edit or binding change never replaces human draft',async t=>{
 const wait=deferred();let input
 const ui=harness(t,{intercept:async body=>{if(body.action==='ai-draft-generate'){input=body;return wait.promise}}});await ui.settle();const pending=ui.click('生成草稿');await tick();await ui.change('new manual');ui.setProps({contextKey:'message:a:c'});await ui.settle();wait.resolve({ok:true,json:async()=>({ok:true,data:{...input,proposal:{body:'old'},contextRefs:[],missingInformation:[]}})});await pending;await ui.settle();assert.equal(ui.value,'new manual');assert.ok(!text(ui.tree).includes('草稿预览'));assert.ok(ui.calls.some(c=>c.body?.action==='ai-draft-cancel'))
})
test('explicit cancellation calls original request cancel and leaves manual text',async t=>{
 const wait=deferred();let input;const ui=harness(t,{intercept:async body=>{if(body.action==='ai-draft-generate'){input=body;return wait.promise}}});await ui.settle();const pending=ui.click('生成草稿');await tick();await ui.click('取消生成');assert.ok(ui.calls.some(c=>c.body?.action==='ai-draft-cancel'&&c.body.requestId===input.requestId));wait.resolve({ok:true,json:async()=>({ok:true,data:{...input,proposal:{body:'late'}}})});await pending;assert.equal(ui.value,'human original')
})
test('uncertain generation only queries the same request and does not repeat generate',async t=>{
 let original;const ui=harness(t,{intercept:async body=>{if(body.action==='ai-draft-generate'){original=body;throw Error('receipt lost')}if(body.action==='ai-draft-status')return{ok:true,json:async()=>({ok:true,data:{state:'ok',result:{...original,proposal:{body:'recovered'},missingInformation:[],contextRefs:[]}}})}}});await ui.settle();await ui.click('生成草稿');assert.ok(ui.button('正在生成…').props.disabled);await ui.click('查证生成');await ui.click('采用到表单');assert.equal(ui.value,'recovered');assert.equal(ui.calls.filter(c=>c.body?.action==='ai-draft-generate').length,1);assert.equal(ui.calls.find(c=>c.body?.action==='ai-draft-status').body.requestId,original.requestId)
})
test('missing capability leaves manual editor and disables generation; role must select known profile',async t=>{
 const disabled=harness(t,{available:false});await disabled.settle();assert.ok(disabled.button('生成草稿').props.disabled);assert.equal(disabled.value,'human original')
 const role=harness(t,{kind:'role-prompt'});await role.settle();assert.ok(role.button('生成草稿').props.disabled);const selector=nodes(role.tree).find(n=>n.props?.['aria-label']==='草稿项目角色');assert.ok(text(selector).includes('developer'));selector.props.onChange({target:{value:'developer'}});await role.settle();assert.ok(!role.button('生成草稿').props.disabled)
})

test('actual model route and expected outcome are visible before adopting',async t=>{
 const ui=harness(t);await ui.settle();assert.ok(text(ui.tree).includes('test/actual-route'));await ui.click('生成草稿');assert.ok(text(ui.tree).includes('预期结果：review'));await ui.click('采用到表单');assert.ok(text(ui.tree).includes('已采用到本地表单'));assert.ok(text(ui.tree).includes('尚未保存或发送'))
})

test('preview and adoption show the actual response route after the capability route becomes stale',async t=>{
 const ui=harness(t,{intercept:async body=>body.action==='ai-draft-generate'?{ok:true,json:async()=>({ok:true,data:{requestId:body.requestId,workspaceId:body.workspaceId,kind:body.kind,editorRevision:body.editorRevision,modelRoute:'changed-provider/changed-model',generatedAt:'2026-11-26T12:45:00+08:00',proposal:{body:'new route body'},missingInformation:[],contextRefs:[]}})}:null});await ui.settle();assert.ok(text(ui.tree).includes('能力探测路线：test/actual-route'));await ui.click('生成草稿');assert.ok(text(ui.tree).includes('本次生成模型：changed-provider/changed-model'));assert.equal(ui.value,'human original');await ui.click('采用到表单');assert.ok(text(ui.tree).includes('生成模型：changed-provider/changed-model'));assert.ok(!text(ui.tree).includes('本次生成模型：test/actual-route'));assert.equal(ui.value,'new route body')
})

test('status recovery also displays the recovered result route instead of the older capability route',async t=>{
 let original;const ui=harness(t,{intercept:async body=>{if(body.action==='ai-draft-generate'){original=body;throw Error('receipt lost')}if(body.action==='ai-draft-status')return{ok:true,json:async()=>({ok:true,data:{state:'ok',result:{...original,modelRoute:'recovery-provider/recovery-model',proposal:{body:'recovered body'},missingInformation:[],contextRefs:[]}}})}}});await ui.settle();await ui.click('生成草稿');await ui.click('查证生成');assert.ok(text(ui.tree).includes('能力探测路线：test/actual-route'));assert.ok(text(ui.tree).includes('本次生成模型：recovery-provider/recovery-model'));await ui.click('采用到表单');assert.equal(ui.value,'recovered body');assert.ok(text(ui.tree).includes('生成模型：recovery-provider/recovery-model'));assert.equal(ui.calls.filter(c=>c.body?.action==='ai-draft-generate').length,1)
})

test('discard, close and unmount invalidate previously captured apply callbacks',async t=>{
 for(const reason of ['discard','close','unmount']){
  const ui=harness(t,{kind:'task'});await ui.settle();await ui.click('生成草稿');const stale=ui.button('采用到表单')
  if(reason==='discard')await ui.click('放弃草稿')
  if(reason==='close'){ui.setProps({active:false});await ui.settle()}
  if(reason==='unmount')ui.unmount()
  stale.props.onClick();await ui.settle();assert.equal(ui.value,'human original');assert.equal(ui.adoptions.length,0,reason)
 }
})

test('manual editing after adoption makes an old undo callback powerless',async t=>{
 const ui=harness(t);await ui.settle();await ui.click('生成草稿');await ui.click('采用到表单');const undo=ui.button('撤销采用');await ui.change('human edit after adoption');undo.props.onClick();await ui.settle();assert.equal(ui.value,'human edit after adoption');assert.equal(ui.adoptions.length,1)
})

test('workspace and stable mission identity changes cancel late results without reissuing generation',async t=>{
 for(const patch of [{workspaceId:'wb'},{missionScope:{projectId:'project-a',missionId:'mission-b'}},{active:false}]){
  const wait=deferred();let input
  const ui=harness(t,{missionScope:{projectId:'project-a',missionId:'mission-a'},intercept:async body=>{if(body.action==='ai-draft-generate'){input=body;return wait.promise}}});await ui.settle();const pending=ui.click('生成草稿');await tick();ui.setProps(patch);await ui.settle()
  wait.resolve({ok:true,json:async()=>({ok:true,data:{...input,proposal:{body:'old response'},contextRefs:[],missingInformation:[]}})});await pending;await ui.settle();assert.equal(ui.value,'human original');assert.ok(!text(ui.tree).includes('草稿预览'));assert.equal(ui.calls.filter(c=>c.body?.action==='ai-draft-generate').length,1);assert.ok(ui.calls.some(c=>c.body?.action==='ai-draft-cancel'&&c.body.workspaceId==='wa'))
 }
})

test('project role list is read for the selected workspace and failed reads never synthesize roles',async t=>{
 const ui=harness(t,{kind:'role-prompt',roles:[{key:'analyst',label:'分析师'}]});await ui.settle();const select=nodes(ui.tree).find(n=>n.props?.['aria-label']==='草稿项目角色');assert.ok(text(select).includes('分析师'));assert.ok(!text(select).includes('developer'));assert.deepEqual(ui.calls.filter(c=>c.body?.action==='org').map(c=>c.body),[{action:'org',workspaceId:'wa'}]);select.props.onChange({target:{value:'analyst'}});await ui.settle();assert.ok(!ui.button('生成草稿').props.disabled)
 const bad=harness(t,{kind:'role-prompt',orgError:true});await bad.settle();assert.ok(bad.button('生成草稿').props.disabled);assert.ok(text(bad.tree).includes('角色模板不可读取'))
})

test('selected role changes invalidate pending results and the new request carries that role',async t=>{
 const wait=deferred();let original
 const ui=harness(t,{kind:'role-prompt',roles:['developer','reviewer'],intercept:async body=>{if(body.action==='ai-draft-generate'&&!original){original=body;return wait.promise}}});await ui.settle();function select(value){nodes(ui.tree).find(n=>n.props?.['aria-label']==='草稿项目角色').props.onChange({target:{value}})}
 select('developer');await ui.settle();const pending=ui.click('生成草稿');await tick();select('reviewer');await ui.settle();wait.resolve({ok:true,json:async()=>({ok:true,data:{...original,proposal:{roleKey:'developer'},contextRefs:[],missingInformation:[]}})});await pending;assert.equal(ui.value,'human original');assert.ok(!text(ui.tree).includes('草稿预览'));await ui.click('生成草稿');const latest=ui.calls.filter(c=>c.body?.action==='ai-draft-generate').at(-1).body;assert.equal(JSON.parse(latest.input).roleKey,'reviewer')
})

test('known schema failure preserves text and enables a fresh generation',async t=>{
 let failed=false;const ui=harness(t,{intercept:async body=>{if(body.action==='ai-draft-generate'&&!failed){failed=true;return{ok:false,json:async()=>({ok:false,error:{code:'DRAFT_SCHEMA_INVALID',message:'DRAFT_SCHEMA_INVALID'}})}}}});await ui.settle();await ui.click('生成草稿');assert.equal(ui.value,'human original');assert.ok(text(ui.tree).includes('DRAFT_SCHEMA_INVALID'));await ui.click('生成草稿');assert.ok(text(ui.tree).includes('草稿预览'));assert.equal(ui.calls.filter(c=>c.body?.action==='ai-draft-generate').length,2)
})

test('mismatched response scope is rejected rather than offered for adoption',async t=>{
 const ui=harness(t,{intercept:async body=>body.action==='ai-draft-generate'?{ok:true,json:async()=>({ok:true,data:{...body,workspaceId:'foreign',proposal:{body:'wrong'}}})}:null});await ui.settle();await ui.click('生成草稿');assert.equal(ui.value,'human original');assert.ok(text(ui.tree).includes('范围或版本不匹配'));assert.ok(!text(ui.tree).includes('草稿预览'));assert.ok(!ui.button('生成草稿').props.disabled)
})

test('task adoption uses the structured response and undo restores the complete original form',async t=>{
 const original=JSON.stringify({id:'KEEP-001',title:'manual',confirm:true});const ui=harness(t,{kind:'task',initialValue:original,onApply:(value,p)=>p?JSON.stringify({id:'KEEP-001',title:p.title,acceptance:p.acceptanceCriteria.join(' | '),confirm:false}):value});await ui.settle();await ui.click('生成草稿');assert.equal(ui.value,original);await ui.click('采用到表单');assert.equal(JSON.parse(ui.value).id,'KEEP-001');assert.equal(JSON.parse(ui.value).title,'Task');assert.equal(JSON.parse(ui.value).confirm,false);await ui.click('撤销采用');assert.equal(ui.value,original);assert.ok(ui.adoptions[0].proposal.acceptanceCriteria)
})

test('restart unknown status preserves the original request and only a new explicit click regenerates',async t=>{
 let original;const ui=harness(t,{intercept:async body=>{if(body.action==='ai-draft-generate'&&!original){original=body;throw Error('lost receipt')}if(body.action==='ai-draft-status')return{ok:true,json:async()=>({ok:true,data:{requestId:body.requestId,state:'pending',error:{code:'DRAFT_OUTCOME_UNKNOWN',message:'DRAFT_OUTCOME_UNKNOWN'}}})}}});await ui.settle();await ui.click('生成草稿');await ui.click('查证生成');assert.equal(ui.value,'human original');assert.ok(text(ui.tree).includes('上次请求结果未知'));assert.ok(!ui.button('生成草稿').props.disabled);assert.equal(ui.calls.filter(c=>c.body?.action==='ai-draft-generate').length,1);await ui.click('生成草稿');const generated=ui.calls.filter(c=>c.body?.action==='ai-draft-generate');assert.equal(generated.length,2);assert.notEqual(generated[0].body.requestId,generated[1].body.requestId)
})
