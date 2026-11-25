import test from 'node:test'
import assert from 'node:assert/strict'
import {randomUUID,createHash} from 'node:crypto'
import {canonicalize} from '../src/p0-contract.js'
import {readFile,writeFile,mkdir} from 'node:fs/promises'
import {join} from 'node:path'
import {createP0Api} from '../src/p0-api.js'
import {p0Store} from '../src/p0-store.js'
import {fixture,fixtureAuthority,python} from './helpers/p0-fixture.js'
const setup=async(authority=true)=>{const f=await fixture();const store=p0Store({root:f.root,python,confirmAuthority:authority?fixtureAuthority:null});const api=createP0Api({store,confirmAuthority:authority?fixtureAuthority:null,resolveAuthorizedWorkspace:async id=>{if(id!=='fixture-root')throw Object.assign(Error('SECRET C:\\private\\token'),{status:403,code:'WORKSPACE_FORBIDDEN'})},readSources:async()=> (await store.request('p0-read',f.bootstrap)).data});const call=(action,x={},bootstrap=false)=>api.handle({...bootstrap?f.bootstrap:f.scope,action,...x});return {...f,api,call}}
test('HTTP contract eleven actions: real store refs, complete Chinese payload, confirm, cancel, idempotency, export',async()=>{
 const f=await setup();const metadataPath=join(f.root,'projects','crm-options','project.json');const metadata=JSON.parse(await readFile(metadataPath,'utf8'));metadata.errors={scope:'C:\\业务\\保留',errors:[{message:'WinError 用户业务对象'}]};await writeFile(metadataPath,JSON.stringify(metadata));let r=await f.call('p0-read',{},true);assert.deepEqual(r.body.data.missions[0].legacy.metadata.errors,metadata.errors);assert.equal(r.status,200);assert.equal(r.body.data.binding.canonicalPath,null)
 // New independent store bootstrap exercises bind through API.
 r=await f.call('p0-bind',{mode:'extend',requestId:randomUUID(),expectedRevision:1,candidateHash:r.body.data.bindingCandidateHash,attestation:{label:'fixture',statement:'仅测试'},previousWorkspaceKey:null,targetSlug:null});assert.equal(r.status,200,JSON.stringify(r))
 const draftId=f.draftId;const save={draftId,requestId:randomUUID(),expectedRevision:0,payload:f.payload};r=await f.call('p0-draft-save',save);assert.equal(r.status,200);assert.deepEqual(r.body.data.payload,f.payload);let revision=r.body.data.revision
 assert.equal((await f.call('p0-draft-save',save)).body.replayed,true);assert.equal((await f.call('p0-draft-save',{...save,payload:{...f.payload,mission:{...f.payload.mission,scope:'异载荷'}}})).status,409)
 const golden=JSON.parse(await readFile(new URL('./fixtures/p0-contract/valid-plan.json',import.meta.url)));const refs=[]
 for(const ref of golden.resolvedReferences){const selection=ref.kind==='background'?{locator:'draft:'+draftId+'/background',teamKey:null,inlineContent:'授权背景全文 中文\r\n|😀'}:ref.selection;r=await f.call('p0-reference-preview',{draftId,kind:ref.kind,selection,supplement:ref.supplement});assert.equal(r.status,200);r=await f.call('p0-reference-freeze',{draftId,requestId:randomUUID(),expectedRevision:revision,candidate:r.body.data.candidate,candidateHash:r.body.data.candidateHash,acknowledgement:'local-reference-only'});assert.equal(r.status,200);revision=r.body.data.draft.revision;refs.push(r.body.data.reference)}
 const p=structuredClone(golden.payload);p.background.content='用户正文 C:\\用户\\资料\\file.txt '+JSON.stringify({errors:[{scope:'C:\\业务',message:'WinError 用户原文',code:'业务'}]});p.backgroundRefIds=[refs[0].refId];p.teamCompatibilityRefIds=[refs[1].refId];for(const t of p.tasks){t.teamRefId=refs[1].refId;t.reviewer.teamRefId=refs[1].refId;t.baselineBackgroundRefIds=[refs[0].refId]}
 r=await f.call('p0-draft-save',{draftId,requestId:randomUUID(),expectedRevision:revision,payload:p});assert.equal(r.status,200);revision=r.body.data.revision;assert.deepEqual(r.body.data.payload,p)
 r=await f.call('p0-draft-get',{draftId});assert.equal(r.status,200);assert.deepEqual(r.body.data.payload,p)
 r=await f.call('p0-plan-validate',{draftId,expectedRevision:revision});assert.equal(r.status,200);assert.equal(r.body.data.valid,true);const preview=r.body.data
 const confirm={draftId,requestId:randomUUID(),expectedRevision:revision,planRevision:preview.planRevision,payloadHash:preview.payloadHash,acknowledgement:'local-plan-only-not-executed'};r=await f.call('p0-plan-confirm',confirm);assert.equal(r.status,200);assert.equal(r.body.data.confirmation.executionState,'not-executed');revision=r.body.data.draft.revision;const id=r.body.data.confirmation.id
 r=await f.call('p0-request-get',{requestId:confirm.requestId});assert.equal(r.status,200);assert.equal(r.body.data.result.data.confirmation.id,id)
 const confirmed=await f.call('p0-draft-get',{draftId});const rawExport=await f.store.request('p0-export',{...f.scope,draftId,expectedRevision:revision});assert.equal(rawExport.ok,true)
 r=await f.call('p0-export',{draftId,expectedRevision:revision});assert.equal(r.status,200);assert.ok(r.body.data.content.includes('完整描述'));let exported=JSON.parse(r.body.data.content);assert.deepEqual(exported.draft.payload,p);assert.deepEqual(exported.previewPayload,JSON.parse(rawExport.data.content).previewPayload);assert.deepEqual(exported.draft.confirmationHistory,confirmed.body.data.confirmationHistory);assert.equal(exported.draft.confirmation.canonicalJson,canonicalize(exported.draft.confirmation.previewPayload));assert.deepEqual(exported.draft.confirmation.previewPayload.payload,p)
 // D-13 project boundary: a directory without project.json is not a legacy
 // project and is skipped by the scan (p0-read.py L84). A genuinely broken
 // project must therefore carry the manifest and fail on its ledger files.
 const brokenRoot=join(f.root,'projects','broken-group');await mkdir(brokenRoot,{recursive:true});await writeFile(join(brokenRoot,'project.json'),'{}');await writeFile(join(brokenRoot,'tasks.json'),'{');const badRead=await f.call('p0-read',{},true);assert.equal(badRead.status,200);assert.equal(badRead.body.data.partial,true)
 const saved=await f.call('p0-draft-save',{draftId,requestId:randomUUID(),expectedRevision:revision,payload:p});assert.equal(saved.status,200);revision=saved.body.data.revision
 const get=await f.call('p0-draft-get',{draftId});r=await f.call('p0-export',{draftId,expectedRevision:revision});assert.equal(r.status,200);exported=JSON.parse(r.body.data.content)
 assert.match(exported.draft.observedAt,/T/);assert.deepEqual({...exported.draft,observedAt:null},{...get.body.data,observedAt:null});assert.deepEqual(exported.draft.errors,badRead.body.data.errors);assert.deepEqual(exported.draft.payload,p);assert.deepEqual(exported.previewPayload.payload,p);assert.deepEqual(exported.draft.confirmationHistory,get.body.data.confirmationHistory);assert.equal(r.body.data.content,canonicalize(exported));assert.equal(r.body.data.sha256,createHash('sha256').update(r.body.data.content,'utf8').digest('hex'));assert.equal(exported.draft.payloadHash,saved.body.data.payloadHash)
 for(const e of exported.draft.errors){assert.match(e.code,/^[A-Z][A-Z0-9_]*$/);assert.equal(e.scope,'projects/broken-group');assert.equal(e.message,'来源读取失败，请核对授权资料');assert.doesNotMatch(e.message,/[A-Z]:[\\/]|WinError|project\.json/)}
 assert.ok(exported.draft.payload.background.content.includes('C:\\用户'));assert.deepEqual(JSON.parse(exported.draft.payload.background.content.slice(exported.draft.payload.background.content.indexOf('{'))).errors,[{scope:'C:\\业务',message:'WinError 用户原文',code:'业务'}])
 assert.equal(exported.draft.payload.background.content,p.background.content)
 const failed=await f.call('p0-plan-cancel',{draftId,requestId:randomUUID(),expectedRevision:revision,confirmationId:id,reason:'仅撤本地'});assert.equal(failed.status,200)
})
test('R1 malformed export JSON or server schema fails closed without raw content',async()=>{
 const f=await setup(false)
 for(const content of ['{SECRET C:\\disk invalid',JSON.stringify({draft:{},previewPayload:{},errors:'C:\\raw'}),JSON.stringify({draft:{errors:[]},previewPayload:{}})]){
  const api=createP0Api({resolveAuthorizedWorkspace:async()=>{},store:{request:async()=>({ok:true,contractVersion:1,action:'p0-export',data:{filename:'p0-plan-x.json',mime:'application/json',sha256:'old',content}})}})
  const r=await api.handle({...f.scope,action:'p0-export',draftId:f.draftId,expectedRevision:1});assert.equal(r.status,503);assert.equal(r.body.error.code,'STORAGE_UNAVAILABLE');assert.equal(r.body.data,undefined);assert.doesNotMatch(JSON.stringify(r),/SECRET|disk|raw|content/)
 }
})
test('HTTP strict keys, UTF16 caps, foreign scopes, default authority and diagnostic redaction',async()=>{
 const f=await setup(false);const draftId=f.draftId;let r=await f.call('p0-draft-save',{draftId,requestId:randomUUID(),expectedRevision:0,payload:f.payload});assert.equal(r.status,200)
 for(const key of ['actor','_authority','_observedMissing','actualModel','execute']){r=await f.call('p0-read',{[key]:true},true);assert.equal(r.status,400);assert.equal(r.body.error.fields[0].path,'/'+key)}
 r=await f.call('p0-read',{workspaceId:'foreign'},true);assert.equal(r.status,403);assert.equal(r.body.error.currentRevision,null);assert.ok(!JSON.stringify(r).includes('SECRET'))
 r=await f.call('p0-draft-get',{draftId,workspaceKey:randomUUID()});assert.equal(r.status,409);assert.equal(r.body.error.currentRevision,null)
 r=await f.call('p0-plan-confirm',{draftId,requestId:randomUUID(),expectedRevision:1,planRevision:1,payloadHash:'a'.repeat(64),acknowledgement:'local-plan-only-not-executed'});assert.equal(r.status,503)
 r=await f.call('p0-read',{workspaceId:'x'.repeat(1000001)},true);assert.equal(r.status,413)
 const p=structuredClone(f.payload);p.background.content='😀'.repeat(6001);r=await f.call('p0-draft-save',{draftId,requestId:randomUUID(),expectedRevision:1,payload:p});assert.equal(r.status,400)
 r=await f.call('p0-reference-preview',{draftId,kind:'background',selection:{locator:'../../secrets',teamKey:null,inlineContent:null},supplement:null});assert.equal(r.status,403)
 r=await f.call('p0-draft-save',{draftId,requestId:randomUUID(),expectedRevision:0,payload:f.payload});assert.equal(r.status,409);assert.equal(r.body.error.currentRevision,1)
 await writeFile(join(f.root,'projects','crm-options','tasks.json'),'{');r=await f.call('p0-read',{},true);assert.equal(r.status,200);assert.equal(r.body.data.partial,true);assert.ok(!JSON.stringify(r.body.data.errors).includes(f.root));assert.equal(r.body.data.errors[0].message,'来源读取失败，请核对授权资料');await writeFile(join(f.root,'projects','crm-options','tasks.json'),f.files['tasks.json'])
 r=await f.call('p0-draft-get',{draftId:'not-uuid'});assert.equal(r.status,400)
 r=await f.call('p0-draft-get',{draftId:randomUUID()});assert.equal(r.status,404)
 const foreign=await f.call('p0-request-get',{requestId:randomUUID(),missionIdentity:{missionId:randomUUID(),generation:randomUUID()}});assert.equal(foreign.status,404);assert.equal(foreign.body.error.currentRevision,null)
 const corrupt=await setup(false);await writeFile(join(corrupt.root,'.agent-team-workbench-p0','p0.sqlite3'),'broken sqlite');r=await corrupt.call('p0-draft-get',{draftId:corrupt.draftId});assert.equal(r.status,503);assert.equal(r.body.error.code,'STORAGE_CORRUPT');assert.ok(!JSON.stringify(r).includes(corrupt.root))
 const api=createP0Api({resolveAuthorizedWorkspace:async()=>{},store:{request:async()=>({ok:false,status:503,error:{code:'STORAGE_RESULT_UNKNOWN',message:'C:\\secret token=abc',fields:[{path:'C:\\private',code:'bad token',message:'secret'}],retryable:true,currentRevision:9}})}});r=await api.handle({...f.scope,action:'p0-draft-get',draftId});assert.equal(r.status,503);assert.equal(r.body.error.code,'STORAGE_RESULT_UNKNOWN');assert.ok(!JSON.stringify(r).includes('secret'));assert.equal(r.body.error.fields[0].path,'')
})
