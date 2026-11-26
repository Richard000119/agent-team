import test from 'node:test';
import assert from 'node:assert/strict';
import {randomUUID} from 'node:crypto';
import {setTimeout as tick} from 'node:timers/promises';
import {dispatchFixture} from './task-dispatch-fixtures.mjs';
import {createDraftWorkbench} from '../src/draft-editor.js';
import {createDraftEditor,reduceDraftEditor} from '../src/draft-editor-state.js';
import {workbenchApiError} from '../src/org-binding-form.js';

const nodes=tree=>!tree||typeof tree!=='object'?[]:[tree,...(tree.children||[]).flat(Infinity).flatMap(nodes)];
const text=n=>Array.isArray(n)?n.map(text).join(''):n&&typeof n==='object'?text(n.children):String(n??'');
const find=(tree,fn)=>{const n=nodes(tree).find(fn);assert.ok(n,'rendered control');return n};
const prompt={roleKey:'developer',responsibilities:['build','verify'],inputs:['goal'],artifacts:['code','evidence'],reporting:{to:'commander',cadence:'on completion'},constraints:['independent review']};
async function harness(t){
 const host=await dispatchFixture(t),setup=await host.post({action:'org-profile',workspaceId:'a',requestId:randomUUID(),profileId:'custom',roles:[{key:'developer',label:'开发者'}],confirmed:true});assert.equal(setup.status,200);
 const calls=[],storage=new Map(),prior=globalThis.localStorage;Object.defineProperty(globalThis,'localStorage',{configurable:true,value:{getItem:key=>storage.get(key)||null,setItem:(key,value)=>storage.set(key,value)}});t.after(()=>Object.defineProperty(globalThis,'localStorage',{configurable:true,value:prior}));
 let cursor=0,slots=[],deps=[],queue=[],cleanups=[],tree,props={workspaceId:'a',active:true},lost=false,changeBeforeRead=false;
 const React={createElement:(type,props,...children)=>({type,props:props||{},children}),useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],value=>{slots[i]=typeof value==='function'?value(slots[i]):value}]},useRef(initial){const i=cursor++;return slots[i]||={current:initial}},useEffect(fn,next=[]){const i=cursor++;if(!deps[i]||next.some((d,j)=>d!==deps[i][j])){deps[i]=next;queue.push(()=>{cleanups[i]?.();cleanups[i]=fn()})}}};
 async function api(body){calls.push(structuredClone(body));if(changeBeforeRead&&body.action==='org'){changeBeforeRead=false;await host.post({action:'org-profile',workspaceId:'a',requestId:randomUUID(),profileId:'custom',roles:[{key:'developer',label:'外部已变更角色'}],confirmed:true})}const result=await host.post(body);if(result.status!==200)throw workbenchApiError(result.body,result.status);if(lost&&body.action==='org-profile'){lost=false;throw Error('lost after actual persistence')}return result.body}
 const {RolePromptForm}=createDraftWorkbench(React,{api,draftApi:()=>{throw Error('no AI call in manual save test')},createDraftEditor,reduceDraftEditor});
 function render(){cursor=0;tree=RolePromptForm(props);queue.splice(0).forEach(fn=>fn())}
 async function settle(){for(let i=0;i<10;i++){render();await tick(3)}}
 const control=label=>find(tree,n=>n.props?.['aria-label']===label),button=label=>find(tree,n=>n.type==='button'&&text(n)===label);
 async function edit(label,value){control(label).props.onChange({target:{value}});await settle()}
 async function click(label){const b=button(label);assert.ok(!b.props.disabled,label);await b.props.onClick();await settle()}
 async function adopt(){const assistant=find(tree,n=>n.type?.name==='DraftAssistant');assistant.props.onApply(JSON.stringify(prompt),prompt);await settle();find(tree,n=>n.type?.name==='DraftAssistant').props.onAdoption({draftRequestId:randomUUID(),kind:'role-prompt',modelRoute:'isolated/model',generatedAt:new Date(Date.now()-1000).toISOString(),adoptedAt:new Date().toISOString(),workspaceId:'a',contextKey:'not part of strict provenance'});await settle()}
 async function manual(){for(const field of ['responsibilities','inputs','artifacts','constraints'])await edit('角色 '+field,prompt[field].join('\n'));for(const field of ['to','cadence'])await edit('角色 reporting.'+field,prompt.reporting[field])}
 async function save(){control('确认保存角色提示词').props.onChange({target:{checked:true}});await settle();assert.ok(!button('保存角色提示词').props.disabled);await find(tree,n=>n.type==='form').props.onSubmit({preventDefault(){}});await settle()}
 await settle();assert.equal(calls.length,0);find(tree,n=>n.type==='details').props.onToggle({currentTarget:{open:true}});await settle();await edit('编辑项目角色','developer');
 t.after(()=>cleanups.forEach(fn=>fn?.()));
 return {host,calls,storage,control,button,click,edit,save,adopt,manual,settle,get tree(){return tree},get text(){return text(tree)},lose(){lost=true},stale(){changeBeforeRead=true},async workspace(id){props={...props,workspaceId:id};await settle()}};
}

test('normal manual role form saves all sections through actual org-profile HTTP without any model or roots call',async t=>{
 const ui=await harness(t);await ui.manual();assert.equal(ui.calls.filter(c=>c.action==='org-profile').length,0);await ui.save();const writes=ui.calls.filter(c=>c.action==='org-profile');assert.equal(writes.length,1);assert.deepEqual(writes[0].rolePrompts.developer,prompt);assert.match(ui.text,/已按正常 org-profile 保存/);const read=await ui.host.post({action:'org',workspaceId:'a'});assert.deepEqual(read.body.org.project.rolePrompts.developer,prompt);assert.equal(ui.host.prompts.length,0);
});

test('adoption remains local and strict provenance only gets real save request ID on explicit role save',async t=>{
 const ui=await harness(t);await ui.adopt();assert.equal(ui.calls.filter(c=>c.action==='org-profile').length,0);assert.equal(ui.control('角色 responsibilities').props.value,'build\nverify');await ui.save();const sent=ui.calls.find(c=>c.action==='org-profile'),source=sent.rolePrompts.developer.provenance;assert.equal(source.targetOperationId,sent.requestId);assert.equal(source.kind,'role-prompt');assert.equal('workspaceId' in source,false);assert.equal('contextKey' in source,false);const saved=JSON.parse(ui.storage.get('dsh-agent-team.ai-adoption.v1:'+source.draftRequestId));assert.equal(saved.targetOperationId,sent.requestId);assert.match(ui.text,/已按正常 org-profile 保存/);
});

test('lost actual role save receipt retains exact payload and queries through byte-identical original ID replay',async t=>{
 const ui=await harness(t);await ui.adopt();ui.lose();await ui.save();const original=ui.calls.find(c=>c.action==='org-profile');assert.match(ui.text,/lost after actual persistence/);assert.ok(ui.button('保存角色提示词').props.disabled);await ui.click('按原请求查证角色保存');assert.deepEqual(ui.calls.filter(c=>c.action==='org-profile'),[original,original]);assert.match(ui.text,/已按正常 org-profile 保存/);assert.equal(JSON.parse(ui.storage.get('dsh-agent-team.role-prompt.v1:a:request')),null);
});

test('fresh role change blocks write and workspace switch cannot leave old role fields writable',async t=>{
 const ui=await harness(t);await ui.manual();ui.stale();await ui.save();assert.equal(ui.calls.filter(c=>c.action==='org-profile').length,0);assert.match(ui.text,/内容已变化/);assert.equal(ui.control('角色 responsibilities').props.value,'build\nverify');await ui.workspace('b');assert.ok(!nodes(ui.tree).some(n=>n.props?.['aria-label']==='角色 responsibilities'));assert.equal(ui.control('编辑项目角色').props.value,'');
});

test('known invalid role prompt rejection permits explicit reread/correction while preserving the local form',async t=>{
 const ui=await harness(t);await ui.edit('角色 responsibilities','manual draft');await ui.save();assert.match(ui.text,/ROLE_PROMPT_INVALID/);await ui.click('重新核对并修改角色稿');assert.equal(ui.control('角色 responsibilities').props.value,'manual draft');await ui.manual();await ui.save();assert.match(ui.text,/已按正常 org-profile 保存/);assert.equal(ui.calls.filter(c=>c.action==='org-profile').length,2);
});
