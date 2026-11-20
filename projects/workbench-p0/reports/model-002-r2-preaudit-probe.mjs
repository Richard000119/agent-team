import assert from 'node:assert/strict'
import {readFile,mkdtemp,mkdir,readdir} from 'node:fs/promises'
import {join} from 'node:path'
import {tmpdir} from 'node:os'
import {createHash} from 'node:crypto'
import {DatabaseSync} from 'node:sqlite'
import {registerHooks} from 'node:module'
import {createDispatchStore} from '../../../plugin/dsh-agent-team/src/model-dispatch-store.js'
import {createModelDispatchApi} from '../../../plugin/dsh-agent-team/src/model-dispatch-api.js'
import {createHostDispatchContext} from '../../../plugin/dsh-agent-team/src/model-dispatch-adapter.js'
const rootURL=new URL('../../../',import.meta.url),plugin=new URL('plugin/dsh-agent-team/',rootURL)
const json=async u=>JSON.parse(await readFile(u,'utf8')),hash=b=>createHash('sha256').update(b).digest('hex')
const expected=await json(new URL('projects/workbench-p0/artifacts/model-dispatch-r2-hashes.json',rootURL)),back=await json(new URL('projects/workbench-p0/reports/back-001-v2-hashes.json',rootURL))
const manifestURL=new URL('test/fixtures/p0-contract/manifest.json',plugin),manifest=await json(manifestURL)
assert.equal(manifest.version,'p0-contract-fixtures-v2-incident-rebaseline')
async function sample(){let all={};for(const [p,h] of Object.entries(expected)){const b=await readFile(new URL(p,plugin));assert.equal(hash(b),h);all[p]={hash:hash(b),bytes:b.length}}
 for(const name of [...Object.keys(manifest.files),'manifest.json']){const p='test/fixtures/p0-contract/'+name,b=await readFile(new URL(p,plugin));assert.equal(hash(b).toUpperCase(),back.after[p]);if(name!=='manifest.json'){assert.equal(hash(b).toUpperCase(),manifest.files[name].sha256);assert.equal(b.length,manifest.files[name].bytes)}all[p]={hash:hash(b),bytes:b.length}}return all}
const before=await sample();console.log('BEFORE_7_CANDIDATE_AND_6_FIXTURE '+JSON.stringify(before))
const dir=await mkdtemp(join(tmpdir(),'independent-r2-'));let s=createDispatchStore({root:dir}),calls=0,token='v1',route='m1',clock=0,broken=false,allowed=true,reads=0
const taskRef={workspaceId:'w',workspaceKey:'wk',missionId:'m',missionGeneration:'mg',taskEntityId:'t',taskGeneration:'tg',taskId:'T'}
const text='独立UTF8\r\n😀|末行\n',source=()=>({taskVersionToken:token,templateVersion:'cli-worker-v1',templateHash:'th',promptText:text,promptHash:'sha256:'+hash(Buffer.from(text))})
const make=()=>createModelDispatchApi({store:s,readAuth:async p=>{reads++;return allowed&&p.workspaceId==='w'&&p.rootSessionId==='r'},now:()=>clock,ttlMs:10,resolveContext:async()=>{if(broken)throw Error('llm bad');return {fingerprint:'f',parent:{id:'r'},cwd:dir,maxDepth:1}},resolveDispatchPrompt:async()=>{if(broken)throw Error('source bad');return source()},adapter:{catalog:async()=>{if(broken)throw Error('catalog bad');return {model:route}},resolveSelection:async x=>{if(broken)throw Error('llm bad');return x},dispatch:async()=>{calls++;throw Error('unknown fake only')}},observeChild:async()=>({childSessionId:'fake',requestSeq:999,headerSeq:1000,route:{provider:'p',model:'m1'}})})
let api=make()
const prepare=async id=>{const x=await api.request({action:'prepare',workspaceId:'w',rootSessionId:'r',taskRef,expectedTaskVersionToken:token,requestId:id,choice:{mode:'explicit',selection:{provider:'p',model:route}}});assert.ok(x.ok,JSON.stringify(x));return x.data}
const confirm=(p,id)=>({action:'confirm',previewId:p.previewId,previewHash:p.previewHash,requestId:id,confirmed:true})
const a=await prepare('pa');const ca=confirm(a,'ca');const first=await api.request(ca);assert.equal(first.data.status,'unknown');const id=first.data.dispatchId
const original=await api.request(confirm(a,'ca-new'));assert.equal(original.data.dispatchId,id)
token='v2';route='m2';const b=await prepare('pb'),c=await prepare('pc');let blocked=await Promise.all([api.request(confirm(b,'cb')),api.request(confirm(c,'cc'))]);for(const x of blocked){assert.equal(x.status,409);assert.equal(x.error.dispatchId,id)}assert.equal(calls,1)
s.close();s=createDispatchStore({root:dir});api=make();const again=await api.request(confirm(b,'cb-restart'));assert.equal(again.error.dispatchId,id);assert.equal(calls,1)
s.update(id,{status:'accepted'});clock=100000;const acceptedPrior=await api.request(ca);assert.equal(acceptedPrior.data.status,'accepted');assert.equal(acceptedPrior.data.dispatchId,id)
clock=0;const still=await api.request(confirm(b,'accepted-block'));assert.equal(still.error.dispatchId,id);assert.equal(calls,1)
clock=99999;broken=true;for(const req of [ca,confirm(a,'brand-new-confirm')]){const count=reads;const r=await api.request(req);assert.ok(reads>count);assert.equal(r.data.dispatchId,id)}assert.equal(calls,1)
const conflict=await api.request({...confirm(b,'brand-new-confirm')});assert.equal(conflict.status,409);assert.equal(conflict.error.code,'REQUEST_ID_CONFLICT')
assert.equal((await api.request({...ca,previewHash:'changed'})).status,409)
const foreign=s.prepare('foreign','foreign',{workspaceId:'foreign',rootSessionId:'foreign',taskRef:{...taskRef,workspaceKey:'foreign'},selectionResolved:{provider:'p',model:'m'},expiresAt:0});const foreignDispatch=s.reserve(foreign.previewId,'foreign-c','foreign-c').dispatch
for(const request of [confirm(foreign,'foreign-r'),{action:'status',dispatchId:foreignDispatch.dispatchId}]){const r=await api.request(request);assert.equal(r.status,403);assert.ok(!JSON.stringify(r).includes(foreignDispatch.dispatchId))}
allowed=false;for(const req of [ca,{action:'status',dispatchId:id}]){const r=await api.request(req);assert.equal(r.status,403);assert.ok(!JSON.stringify(r).includes(id))}allowed=true
const st=await api.request({action:'status',dispatchId:id});assert.equal(st.data.hostRequestModel,null);assert.equal(st.data.verificationStatus,'unavailable');s.close()
console.log('P1_P2_RESTART_CONCURRENT_NEW_IDS_TOKENS_ROUTES_ACCEPTED_AUTH_SCOPE_RECOVERY=PASS activations='+calls)
for(const status of ['unknown','accepted']){const root=await mkdtemp(join(tmpdir(),'r2-v1-')),sub=join(root,'.agent-team-model-dispatch');await mkdir(sub);const file=join(sub,'dispatch.sqlite3'),db=new DatabaseSync(file);db.exec('CREATE TABLE records(id TEXT PRIMARY KEY,kind TEXT,value TEXT);PRAGMA user_version=1');db.prepare('INSERT INTO records VALUES(?,?,?)').run('d','dispatch',JSON.stringify({status}));db.close();const old=await readFile(file);for(let i=0;i<2;i++)assert.throws(()=>createDispatchStore({root}),e=>e.code==='SCHEMA_UNSUPPORTED');assert.deepEqual(await readFile(file),old);assert.deepEqual(await readdir(sub),['dispatch.sqlite3'])}
console.log('SCHEMA1_UNKNOWN_ACCEPTED_READONLY_BYTES_UNCHANGED_NO_REPLACEMENT=PASS')
// Exercise only the real exported apply handler in an isolated fake Host.
registerHooks({resolve(spec,ctx,next){if(spec==='@deepseek-ai/schemastery')return {url:new URL('test/p0-support/schema-stub.js',plugin).href,shortCircuit:true};return next(spec,ctx)}})
const {apply}=await import('../../../plugin/dsh-agent-team/src/index.js')
const {fixture,python}=await import('../../../plugin/dsh-agent-team/test/helpers/p0-fixture.js')
const f=await fixture();const identityDb=new DatabaseSync(join(f.root,'.agent-team-workbench-p0','p0.sqlite3'))
const m=identityDb.prepare("SELECT * FROM identities WHERE kind='mission'").get(),t=identityDb.prepare("SELECT * FROM identities WHERE kind='task'").get();identityDb.close()
const ref={workspaceId:'fixture-root',workspaceKey:f.scope.workspaceKey,missionId:m.entity_id,missionGeneration:m.generation,taskEntityId:t.entity_id,taskGeneration:t.generation,taskId:'OLD-1'}
const routes=new Map();let sent=null,hostCalls=0,live=true
const parent={id:'r',session:{header:{cwd:f.root}},options:{provider:'parent',model:'parent',lastUsed:'not-evidence'}}
const config={workspaceRoot:f.root,python}
const ctx={connection:{fetch:{register:r=>{assert.ok(!routes.has(r.path));routes.set(r.path,r)}}},workspaceRegistry:{get:id=>id==='fixture-root'?{id,path:f.root,sessionIds:['r']}:null,list:()=>[]},sessions:{get:()=>null},sessionPersistence:{},agents:{get:id=>live&&id==='r'?parent:null},llm:{resolveCallConfig:async x=>({...x,reasoningEffort:'low'})},sessionController:{modelCatalog:async()=>({groups:[{id:'p',secret:'SECRET',models:[{id:'m',credential:'SECRET',reasoning:{efforts:[{id:'low'}]}}]}]})},sessionProjections:{stateOf:()=>null},subagents:{getProvider:()=>({capabilities:{agentOptions:true,depthLimit:true},prepareContinuable(){}}),resolveMaxDepth:()=>1,startActivation:async spec=>{sent=spec;hostCalls++;return {childId:spec.childId,submittedWatermark:0}}}}
apply(ctx,config);assert.equal(routes.size,2);const endpoint=routes.get('/api/agent-team/model-dispatch');assert.deepEqual(endpoint.methods,['POST']);assert.equal(endpoint.requestBody,'buffered')
const send=async body=>{const r=await endpoint.fetch(new Request('http://fake'+endpoint.path,{method:'POST',body:JSON.stringify(body)}));assert.equal(r.headers.get('cache-control'),'no-store');return {status:r.status,body:await r.json()}}
assert.equal((await send({action:'catalog'})).body.error.code,'DISPATCH_DISABLED');assert.ok(!(await readdir(f.root)).includes('.agent-team-model-dispatch'));assert.equal(hostCalls,0)
config.modelDispatch={enabled:true,allowedRoutes:[{provider:'p',model:'m'}],allowedRootSessionIds:['r'],allowedWorkspaceIds:['fixture-root']}
const scope={workspaceId:'fixture-root',rootSessionId:'r'}
assert.equal((await send({action:'catalog',...scope,ownerEvidence:{scope:'owner'}})).status,400)
assert.equal((await send({action:'catalog',...scope,workspaceId:'foreign'})).status,403)
const catalog=await send({action:'catalog',...scope});assert.equal(catalog.status,200);assert.ok(!JSON.stringify(catalog).includes('SECRET'))
const src=(await send({action:'task-source',...scope,taskRef:ref})).body.data
const p=(await send({action:'prepare',...scope,taskRef:ref,expectedTaskVersionToken:src.taskVersionToken,choice:{mode:'explicit',selection:{provider:'p',model:'m'}},requestId:'entry-p'})).body.data
assert.ok(p.promptText.includes('旧任务'));assert.ok(p.promptText.includes('😀')===false||p.promptText.length>0);assert.equal(p.promptHash,'sha256:'+hash(Buffer.from(p.promptText)))
const conf=confirm(p,'entry-c');const result=await send(conf);assert.equal(result.status,200);assert.equal(result.body.data.status,'accepted');assert.equal(Buffer.from(sent.request.prompt[0].text).toString('hex'),Buffer.from(p.promptText).toString('hex'));assert.deepEqual(sent.request.agentOptions,{provider:'p',model:'m',reasoningEffort:'low'});assert.equal(sent.provider,'spawn');assert.equal(hostCalls,1)
const options={ctx,enabled:true,...config.modelDispatch,resolveAuthorizedWorkspace:async()=>({root:f.root}),ownerEvidence:{kind:'host-owner-route',scope:'owner'}};const fp1=(await createHostDispatchContext(options)(scope)).fingerprint;const fp2=(await createHostDispatchContext({...options,allowedRoutes:[{provider:'p',model:'m'},{provider:'p',model:'other'}]})(scope)).fingerprint;assert.notEqual(fp1,fp2)
delete ctx.llm;delete ctx.sessionController;assert.equal((await send({...conf,requestId:'entry-c-recover'})).body.data.childId,result.body.data.childId);assert.equal(hostCalls,1)
const unverified=(await send({action:'status',dispatchId:result.body.data.dispatchId})).body.data;assert.equal(unverified.hostRequestModel,null);assert.equal(unverified.verificationStatus,'unavailable')
live=false;const denied=await send(conf);assert.equal(denied.status,403);assert.ok(!JSON.stringify(denied).includes(result.body.data.dispatchId));live=true
const noServices=await send({action:'task-source',...scope,taskRef:ref});assert.equal(noServices.status,503);assert.equal(routes.size,2)
console.log('EXACT_ENTRY_DISABLED_LAZY_REAL_CLI_UTF8_NORMALIZED_FAKE_RECOVERY_AUTH_ALLOWLIST_FINGERPRINT_STATUS=PASS fakeHostCalls='+hostCalls)
const after=await sample();assert.deepEqual(after,before);console.log('AFTER_7_CANDIDATE_AND_6_FIXTURE_IDENTICAL=PASS '+JSON.stringify(after))
console.log('R2_INDEPENDENT_NARROW_PROBE=PASS')
