import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'

const source=await readFile(new URL('../src/client.js',import.meta.url),'utf8')
const component=source.slice(source.indexOf('  function WorkspaceDetails('),source.indexOf('  function Manager('))
const key='dsh-agent-team.enable.v1:w'
function harness({pending=null,enableError=false,statusWorkspace=null,resetResponse=null}={}){
 const slots=[],effects=[],calls=[],storage=new Map(pending?[[key,JSON.stringify(pending)]]:[])
 let cursor=0,tree,failPreview=false,fp='fp1',previewOverride=null
 const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})
 const context={h,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]},useRef(initial){const i=cursor++;return slots[i]|| (slots[i]={current:initial})},useEffect(fn,deps){const i=cursor++;if(!slots[i]){slots[i]=deps;effects.push(fn)}},asText:v=>typeof v==='string'?v:JSON.stringify(v),uiFailure:e=>e.message,uiReason:v=>v,requestId:()=> 'new-id',localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},api:async body=>{
  calls.push(JSON.parse(JSON.stringify(body)))
  if(body.action==='workspace-status')return {workspace:{workspaceId:'w',canonicalRoot:'/isolated',registered:true,authorized:true,writable:true,initialized:false,...(statusWorkspace||{})},reasons:{}}
  if(body.action==='workspace-migration-preview'){if(failPreview)throw Error('offline');if(previewOverride)return previewOverride;return {workspace:{workspaceId:'w',canonicalRoot:'/isolated'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:fp,candidates:[{legacySlug:'alpha',issues:['IDENTITY_MISSING']},{legacySlug:'beta',reason:'ambiguous'}]}}}
  if(body.action==='workspace-reset-plugin-state'){if(resetResponse instanceof Error)throw resetResponse;return resetResponse||{ok:true,replayed:false,workspaceId:'w',backupDir:'.agent-team-manager/reset-backups/2026-01-01T00-00-00-000Z-abcdef12',backupPath:'/isolated/.agent-team-manager/reset-backups/2026-01-01T00-00-00-000Z-abcdef12',moved:[{from:'projects/workbench-v10/mappings.json'},{from:'.agent-team-workbench-p0'}],kept:{projects:['alpha'],ledgerFiles:[]},checkpointPath:'.agent-team-manager/reset-backups/2026-01-01T00-00-00-000Z-abcdef12/checkpoint.json'}}
 if(enableError)throw Object.assign(Error('checkpoint interrupted'),{detail:{checkpoint:'registered'}})
  return {ok:true,replayed:!!pending}
 }}
 vm.runInNewContext(component+';this.Component=WorkspaceDetails',context)
 function render(){cursor=0;tree=context.Component({workspaceId:'w',workspaces:[]});return tree}
 function nodes(){const out=[];function visit(n){if(n&&typeof n==='object'){out.push(n);n.children?.forEach(visit)}}visit(tree);return out}
 function text(){return nodes().flatMap(n=>n.children.filter(c=>typeof c==='string')).join('\n')}
 async function flush(){for(const effect of effects.splice(0))effect();await new Promise(resolve=>setImmediate(resolve));render()}
 async function click(label){const button=nodes().find(n=>n.type==='button'&&n.children.includes(label));assert.ok(button,label);assert.equal(!!button.props.disabled,false,label+' should be enabled');await button.props.onClick();await flush()}
 function check(index,value=true){nodes().filter(n=>n.type==='input')[index].props.onChange({target:{checked:value}});render()}
 function inputByName(name){return nodes().find(n=>n.type==='input'&&n.props.name===name)}
 function setCheck(name,value=true){const input=inputByName(name);assert.ok(input,name);assert.equal(!!input.props.disabled,false,name+' should be enabled');input.props.onChange({target:{checked:value}});render()}
 function setText(name,value){const input=inputByName(name);assert.ok(input,name);input.props.onChange({target:{value}});render()}
 async function submitNamed(name){const form=nodes().find(n=>n.type==='form'&&n.props.name===name);assert.ok(form,name);await form.props.onSubmit({preventDefault(){}});await flush()}
 async function submit(){await nodes().find(n=>n.type==='form').props.onSubmit({preventDefault(){}});await flush()}
 render()
 return {flush,click,check,submit,setCheck,setText,submitNamed,inputByName,render,text,calls,storage,nodes,preview:v=>previewOverride=v,fp:v=>fp=v,failPreview:v=>failPreview=v,submitDisabled:()=>nodes().find(n=>n.props.type==='submit').props.disabled,submitNamedDisabled:name=>{const button=nodes().find(n=>n.type==='button'&&n.props.type==='submit'&&n.props.name===name);assert.ok(button,name);return button.props.disabled}}
}

test('real component performs read-only preview and requires every explicit identity choice',async()=>{
 const ui=harness();await ui.flush();assert.match(ui.text(),/启用团队协作/,ui.text());assert.equal(ui.submitDisabled(),true)
 await ui.submit();assert.equal(ui.calls.length,1)
 await ui.click('只读预检身份登记');assert.deepEqual(ui.calls.map(c=>c.action),['workspace-status','workspace-migration-preview'])
 assert.match(ui.text(),/projects\/alpha/);assert.match(ui.text(),/ambiguous/);assert.match(ui.text(),/将新增身份/)
 ui.check(2);ui.check(0);assert.equal(ui.submitDisabled(),true);await ui.submit();assert.equal(ui.calls.length,2)
 ui.check(1);assert.equal(ui.submitDisabled(),false);await ui.submit()
 const body=ui.calls.find(c=>c.action==='workspace-enable');assert.deepEqual(body.identityDecision,{fingerprint:'fp1',newProjectSlugs:['alpha','beta']});assert.equal(body.requestId,'new-id')
 assert.deepEqual(JSON.parse(ui.storage.get(key)),body)
})

test('interruption and remount recover exact request ID and payload only after valid preview',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'original-id',confirmed:true,identityDecision:{fingerprint:'fp1',newProjectSlugs:['alpha','beta']}}
 const ui=harness({pending:original,enableError:true});await ui.flush();await ui.click('只读预检身份登记');ui.check(0);ui.check(1);ui.check(2);await ui.submit()
 assert.deepEqual(ui.calls.find(c=>c.action==='workspace-enable'),original);assert.match(ui.text(),/检查点/);assert.equal(ui.submitDisabled(),true)
 assert.deepEqual(JSON.parse(ui.storage.get(key)),original)
 await ui.click('只读预检身份登记');ui.check(0,false);ui.check(0);ui.check(1,false);ui.check(1);ui.check(2);await ui.submit();assert.deepEqual(ui.calls.filter(c=>c.action==='workspace-enable'),[original,original])
})

test('legacy pending is retained and never silently upgraded or replaced',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'legacy-id',confirmed:true}
 const ui=harness({pending:original});await ui.flush();await ui.click('只读预检身份登记');ui.check(0);ui.check(1);ui.check(2);await ui.submit()
 assert.equal(ui.submitDisabled(),true);assert.match(ui.text(),/不能给原请求号补入新 payload/);assert.deepEqual(JSON.parse(ui.storage.get(key)),original);assert.equal(ui.calls.some(c=>c.action==='workspace-enable'),false)
})

test('preview drift preserves visible choices but revokes authority; failure also blocks',async()=>{
 const ui=harness();await ui.flush();await ui.click('只读预检身份登记');ui.check(0);ui.check(1);ui.check(2)
 ui.fp('fp2');await ui.click('只读预检身份登记');assert.equal(ui.nodes().filter(n=>n.type==='input')[0].props.checked,true);ui.check(2);assert.equal(ui.submitDisabled(),true);assert.match(ui.text(),/预检授权已失效/)
 await ui.submit();assert.equal(ui.calls.some(c=>c.action==='workspace-enable'),false)
 ui.failPreview(true);await ui.click('只读预检身份登记');assert.match(ui.text(),/旧授权失效/);assert.equal(ui.submitDisabled(),true)
})

test('empty candidates still bind fingerprint and malformed or wrong-scope previews never authorize',async()=>{
 const ui=harness();await ui.flush()
 const valid={workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'empty',candidates:[]}}
 for(const malformed of [{...valid,workspace:{workspaceId:'other'}},{...valid,readOnly:false},{...valid,identityRegistration:{fingerprint:'x',candidates:[{legacySlug:'a'},{legacySlug:'a'}]}}]){
  ui.preview(malformed);await ui.click('只读预检身份登记');assert.equal(ui.submitDisabled(),true);await ui.submit()
 }
 assert.equal(ui.calls.some(c=>c.action==='workspace-enable'),false)
 ui.preview(valid);await ui.click('只读预检身份登记');ui.check(0);await ui.submit();assert.deepEqual(ui.calls.find(c=>c.action==='workspace-enable').identityDecision,{fingerprint:'empty',newProjectSlugs:[]})
})

test('checkpoint recovery permits only exact original payload after committed mapping changes preview',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'lost-response',confirmed:true,identityDecision:{fingerprint:'fp0',newProjectSlugs:['alpha','beta']}}
 const recovery={readOnly:true,workspaceId:'w',requestId:original.requestId,payload:original,payloadHash:'server-hash',safeReplay:true,identityCommitted:true}
 const ui=harness({pending:original});await ui.flush()
 const preview={workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'post-commit',candidates:[]},recovery}
 ui.preview(preview);await ui.click('只读预检身份登记');ui.check(0);assert.equal(ui.submitDisabled(),false);await ui.submit()
 assert.equal(ui.calls.find(c=>c.action==='workspace-migration-preview').enableRequestId,original.requestId)
 assert.deepEqual(ui.calls.find(c=>c.action==='workspace-enable'),original)
 const drift=harness({pending:original});await drift.flush();drift.preview({...preview,recovery:{...recovery,safeReplay:false}});await drift.click('只读预检身份登记');drift.check(0);assert.equal(drift.submitDisabled(),true)
 const mismatch=harness({pending:original});await mismatch.flush();mismatch.preview({...preview,recovery:{...recovery,payload:{...original,profileId:'changed'}}});await mismatch.click('只读预检身份登记');mismatch.check(0);assert.equal(mismatch.submitDisabled(),true)
})

test('legacy intent can end only after server proof and explicit action; new preview is required',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'rc1',confirmed:true}
 const ui=harness({pending:original});await ui.flush()
 ui.preview({workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'fresh',candidates:[]},recovery:{readOnly:true,workspaceId:'w',requestId:'rc1',payload:original,payloadHash:'server-hash',canEndLegacyIntent:true}})
 await ui.click('只读预检身份登记');assert.equal(ui.calls.some(c=>c.action==='workspace-enable'),false);assert.deepEqual(JSON.parse(ui.storage.get(key)),original)
 await ui.click('结束旧意图并重新开始');assert.equal(ui.storage.has(key),false);assert.equal(ui.submitDisabled(),true)
 await ui.click('只读预检身份登记');ui.check(0);await ui.submit();const next=ui.calls.find(c=>c.action==='workspace-enable');assert.equal(next.requestId,'new-id');assert.notEqual(next.requestId,original.requestId)
})

test('changed fingerprint blocks saved request instead of mutating original authorization',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'saved',confirmed:true,identityDecision:{fingerprint:'fp0',newProjectSlugs:['alpha','beta']}}
 const ui=harness({pending:original});await ui.flush();await ui.click('只读预检身份登记');ui.check(0);ui.check(1);ui.check(2);await ui.submit()
 assert.match(ui.text(),/预检已漂移/);assert.equal(ui.calls.some(c=>c.action==='workspace-enable'),false);assert.deepEqual(JSON.parse(ui.storage.get(key)),original)
})

test('a saved identity decision stays abandonable after the preview drifted',async()=>{
 // Regression: a failed enable that already carried an identityDecision left the panel
 // with both recovery paths closed (safeReplay needs a commit; ending the legacy intent
 // required the absence of that very decision), so the enable button could never recover.
 const original={action:'workspace-enable',workspaceId:'w',requestId:'drifted',confirmed:true,identityDecision:{fingerprint:'fp0',newProjectSlugs:['alpha','beta']}}
 const recovery={readOnly:true,workspaceId:'w',requestId:original.requestId,payload:original,payloadHash:'server-hash',safeReplay:false,canEndLegacyIntent:true,identityCommitted:false}
 const ui=harness({pending:original});await ui.flush()
 ui.preview({workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'fresh',candidates:[]},recovery})
 await ui.click('只读预检身份登记')
 assert.match(ui.text(),/预检已漂移/)
 assert.equal(ui.submitDisabled(),true,'the drifted payload must still be refused')
 await ui.click('结束旧意图并重新开始')
 assert.equal(ui.storage.has(key),false)
 assert.equal(ui.submitDisabled(),true,'a new preview is required after ending the intent')
 await ui.click('只读预检身份登记');ui.check(0);await ui.submit()
 const next=ui.calls.filter(c=>c.action==='workspace-enable').at(-1)
 assert.equal(next.requestId,'new-id');assert.notEqual(next.requestId,original.requestId)
 assert.deepEqual(next.identityDecision,{fingerprint:'fresh',newProjectSlugs:[]})
})

test('a replayable committed request is never offered for abandonment',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'committed',confirmed:true,identityDecision:{fingerprint:'fp0',newProjectSlugs:['alpha','beta']}}
 const recovery={readOnly:true,workspaceId:'w',requestId:original.requestId,payload:original,payloadHash:'server-hash',safeReplay:true,canEndLegacyIntent:true,identityCommitted:true}
 const ui=harness({pending:original});await ui.flush()
 ui.preview({workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'post-commit',candidates:[]},recovery})
 await ui.click('只读预检身份登记')
 assert.equal(ui.nodes().some(n=>n.type==='button'&&n.children.includes('结束旧意图并重新开始')),false,'a committed identity must be replayed, not abandoned')
 ui.check(0);assert.equal(ui.submitDisabled(),false)
})

test('verified absence lets a legacy local intent end without mutating its request',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'never-sent',confirmed:true}
 const ui=harness({pending:original});await ui.flush()
 ui.preview({workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'fresh',candidates:[]},recovery:{readOnly:true,workspaceId:'w',requestId:'never-sent',found:false,absenceVerified:true,canEndLegacyIntent:true}})
 await ui.click('只读预检身份登记')
 assert.equal(ui.submitDisabled(),true)
 assert.equal(ui.calls.some(c=>c.action==='workspace-enable'),false)
 assert.match(ui.text(),/请先结束旧意图/)
 assert.equal(ui.text().includes('旧 pending 请求缺少身份授权'),false)
 ui.check(0);assert.equal(ui.submitDisabled(),true,'legacy payload cannot submit after the global acknowledgement')
 await ui.submit();assert.equal(ui.calls.some(c=>c.action==='workspace-enable'),false)
 await ui.click('结束旧意图并重新开始')
 assert.equal(ui.storage.has(key),false)
 await ui.click('只读预检身份登记');ui.check(0);await ui.submit()
 assert.equal(ui.calls.find(c=>c.action==='workspace-enable').requestId,'new-id')
})

test('a proven committed legacy request replays only its saved payload',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'legacy-committed',confirmed:true}
 const ui=harness({pending:original});await ui.flush()
 ui.preview({workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'post-commit',candidates:[]},recovery:{readOnly:true,workspaceId:'w',requestId:original.requestId,payload:original,payloadHash:'server-hash',identityCommitted:true,safeReplay:true}})
 await ui.click('只读预检身份登记');ui.check(0)
 assert.equal(ui.submitDisabled(),false)
 await ui.submit()
 assert.deepEqual(ui.calls.find(c=>c.action==='workspace-enable'),original)
})

test('compact preview preserves full candidate reasons in expandable details',async()=>{
 const ui=harness();await ui.flush()
 ui.preview({workspace:{workspaceId:'w'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:'fp',candidates:[{legacySlug:'alpha',reason:'首要原因',issues:['冲突一','冲突二']}]}})
 await ui.click('只读预检身份登记')
 const preview=ui.nodes().find(n=>n.props['aria-label']==='身份登记预检')
 assert.ok(preview)
 const details=ui.nodes().find(n=>n.type==='details'&&n.children.some(child=>child?.type==='summary'&&child.children.includes('查看完整原因')))
 assert.ok(details)
 assert.match(ui.text(),/冲突二/)
 assert.equal(preview.children.some(child=>child?.type==='p'&&String(child.children).includes('身份预检指纹')),false)
})
﻿
test('consecutive candidate checks stay authorized inside one preview; only a new preview revokes them',async()=>{
 const ui=harness();await ui.flush()
 await ui.click('只读预检身份登记')
 ui.check(0);ui.check(1);ui.check(2)
 assert.equal(ui.submitDisabled(),false,'two consecutive candidate checks inside one preview must stay valid')
 ui.render();ui.render()
 assert.equal(ui.submitDisabled(),false,'a plain re-render must not rotate the authorization')
 await ui.click('只读预检身份登记')
 assert.equal(ui.submitDisabled(),true,'a new preview result revokes the old checks')
 assert.equal(ui.nodes().filter(n=>n.type==='input')[0].props.checked,true,'the drifted choices stay visible, not silently dropped')
 ui.check(0);ui.check(1);ui.check(2)
 assert.equal(ui.submitDisabled(),false)
 await ui.submit()
 assert.deepEqual(ui.calls.find(c=>c.action==='workspace-enable').identityDecision,{fingerprint:'fp1',newProjectSlugs:['alpha','beta']})
})

test('reset form needs both controls and clears the local intent, preview and choices',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'saved-reset',confirmed:true}
 const ui=harness({pending:original});await ui.flush()
 await ui.click('只读预检身份登记');ui.check(0);ui.check(1);ui.check(2)
 assert.match(ui.text(),/身份预检指纹/)
 assert.equal(ui.submitNamedDisabled('reset-submit'),true,'an unconfirmed reset is disabled')
 ui.setCheck('reset-ack')
 assert.equal(ui.submitNamedDisabled('reset-submit'),true,'the manually typed name is still required')
 ui.setText('reset-name','   ')
 assert.equal(ui.submitNamedDisabled('reset-submit'),true,'whitespace is not a confirmation')
 ui.setText('reset-name','My Workspace')
 assert.equal(ui.submitNamedDisabled('reset-submit'),false)
 await ui.submitNamed('reset-state')
 const body=ui.calls.find(c=>c.action==='workspace-reset-plugin-state')
 assert.deepEqual({action:body.action,workspaceId:body.workspaceId,confirmName:body.confirmName,requestId:body.requestId},{action:'workspace-reset-plugin-state',workspaceId:'w',confirmName:'My Workspace',requestId:'new-id'})
 assert.equal(ui.storage.has(key),false,'the local enable intent key is cleared')
 const text=ui.text()
 assert.match(text,/备份路径/)
 assert.match(text,/2026-01-01T00-00-00-000Z-abcdef12/)
 assert.match(text,/已清项数量：2 个/)
 assert.equal(text.includes('身份预检指纹'),false,'the local preview and choices are cleared')
 assert.equal(text.includes('原启用请求'),false,'the local pending payload is cleared')
 assert.equal(ui.calls.filter(c=>c.action==='workspace-status').length,2,'the four-state detection runs again after reset')
})

test('preview lists one pending reason per legacySlug and folds the rest behind one count',async()=>{
 const ui=harness();await ui.flush()
 ui.preview({workspace:{workspaceId:'w'},readOnly:true,dryRun:true,
  identityRegistration:{fingerprint:'fp1',candidates:[{legacySlug:'alpha',issues:['IDENTITY_MISSING']},{legacySlug:'beta',reason:'ambiguous'}]},
  importPreview:{rows:3,added:0,adopted:0,existing:0,stopped:[{legacySlug:'alpha',issues:['原因X']},{legacySlug:'alpha',issues:['原因X']},{legacySlug:'gamma',issues:['原因Y']}]},
  conflicts:[{kind:'IDENTITY_MISSING',slug:'alpha',message:'原因X'},{kind:'PATH_FORBIDDEN',rel:'projects/delta',message:'原因Z'}]})
 await ui.click('只读预检身份登记')
 const text=ui.text()
 assert.match(text,/本次不处理（3 个）/)
 assert.equal(text.split('原因X').length-1,1,'the same legacySlug reason is shown exactly once')
 assert.equal(text.split('原因Y').length-1,1)
 assert.equal(text.split('原因Z').length-1,1)
 assert.equal(text.split('projects/alpha').length-1,2,'alpha is one checkbox plus one folded row')
 assert.equal(ui.nodes().filter(n=>n.type==='input'&&String(n.props.name||'').startsWith('candidate-')).length,2,'only checkable candidates are listed in the candidate area')
})
﻿
test('a failed reset keeps the local intent and shows the server message',async()=>{
 const original={action:'workspace-enable',workspaceId:'w',requestId:'keep-on-failure',confirmed:true}
 const failure=Object.assign(Error('重置未完成（RESET_PARTIAL，原始错误 PATH_FORBIDDEN）：link refused'),{code:'RESET_PARTIAL',detail:{message:'link refused'}})
 const ui=harness({pending:original,resetResponse:failure})
 await ui.flush()
 ui.setCheck('reset-ack');ui.setText('reset-name','w')
 await ui.submitNamed('reset-state')
 const text=ui.text()
 assert.match(text,/RESET_PARTIAL/,'the honest failure code is shown')
 assert.equal(text.includes('备份路径：'),false,'a failed reset never renders a success backup path')
 assert.equal(ui.storage.has(key),true,'the local enable intent is NOT cleared on failure')
 assert.equal(ui.calls.filter(c=>c.action==='workspace-status').length,2,'the panel re-detects the four states even after a failure')
})
