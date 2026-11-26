import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'

const source=await readFile(new URL('../src/client.js',import.meta.url),'utf8')
const component=source.slice(source.indexOf('  function WorkspaceDetails('),source.indexOf('  function Manager('))
const key='dsh-agent-team.enable.v1:w'
function harness({pending=null,enableError=false}={}){
 const slots=[],effects=[],calls=[],storage=new Map(pending?[[key,JSON.stringify(pending)]]:[])
 let cursor=0,tree,failPreview=false,fp='fp1',previewOverride=null
 const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity)})
 const context={h,useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return [slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]},useRef(initial){const i=cursor++;return slots[i]|| (slots[i]={current:initial})},useEffect(fn,deps){const i=cursor++;if(!slots[i]){slots[i]=deps;effects.push(fn)}},asText:v=>typeof v==='string'?v:JSON.stringify(v),uiFailure:e=>e.message,uiReason:v=>v,requestId:()=> 'new-id',localStorage:{getItem:k=>storage.get(k)||null,setItem:(k,v)=>storage.set(k,v),removeItem:k=>storage.delete(k)},api:async body=>{
  calls.push(JSON.parse(JSON.stringify(body)))
  if(body.action==='workspace-status')return {workspace:{workspaceId:'w',canonicalRoot:'/isolated',registered:true,authorized:true,writable:true,initialized:false},reasons:{}}
  if(body.action==='workspace-migration-preview'){if(failPreview)throw Error('offline');if(previewOverride)return previewOverride;return {workspace:{workspaceId:'w',canonicalRoot:'/isolated'},readOnly:true,dryRun:true,identityRegistration:{fingerprint:fp,candidates:[{legacySlug:'alpha',issues:['IDENTITY_MISSING']},{legacySlug:'beta',reason:'ambiguous'}]}}}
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
 async function submit(){await nodes().find(n=>n.type==='form').props.onSubmit({preventDefault(){}});await flush()}
 render()
 return {flush,click,check,submit,text,calls,storage,nodes,preview:v=>previewOverride=v,fp:v=>fp=v,failPreview:v=>failPreview=v,submitDisabled:()=>nodes().find(n=>n.props.type==='submit').props.disabled}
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
