import { canonicalize, validatePayloadShape } from './p0-contract.js'
import { createHash } from 'node:crypto'

const FIELDS={
 'p0-read':[], 'p0-bind':['mode','requestId','expectedRevision','candidateHash','attestation','previousWorkspaceKey','targetSlug'],
 'p0-draft-get':['draftId'],'p0-draft-save':['draftId','requestId','expectedRevision','payload'],
 'p0-reference-preview':['draftId','kind','selection','supplement'],'p0-reference-freeze':['draftId','requestId','expectedRevision','candidate','candidateHash','acknowledgement'],
 'p0-plan-validate':['draftId','expectedRevision'],'p0-plan-confirm':['draftId','requestId','expectedRevision','planRevision','payloadHash','acknowledgement'],
 'p0-plan-cancel':['draftId','requestId','expectedRevision','confirmationId','reason'],'p0-request-get':['requestId'],'p0-export':['draftId','expectedRevision']}
const S=['action','contractVersion','workspaceId','workspaceKey','missionIdentity']
const UUID=/^[0-9a-f]{8}-[0-9a-f]{4}-[1-5][0-9a-f]{3}-[89ab][0-9a-f]{3}-[0-9a-f]{12}$/i
const code=/^[A-Z][A-Z0-9_]{0,63}$/
const pointer=/^(?:\/(?:[A-Za-z0-9_~-]+))*$/
const object=v=>v!==null&&typeof v==='object'&&!Array.isArray(v)
const err=(c,status=400,path='')=>Object.assign(new Error(c),{code:c,status,path})
function exact(v,keys,path){if(!object(v))throw err('INVALID_FIELD',400,path);for(const k of Object.keys(v))if(!keys.includes(k))throw err('UNKNOWN_FIELD',400,path+'/'+(pointer.test('/'+k)?k:'unknown'));for(const k of keys)if(!(k in v))throw err('INVALID_FIELD',400,path+'/'+k)}
function locator(v){return typeof v==='string'&&v.length<=300&&(/^(?:projects\/[a-z0-9][a-z0-9-]{0,47}(?:\/(?:project\.json|tasks\.json|goal\.md|events\.jsonl|decisions\.json))?|teams\/teams\.yaml|\.agent-team-manager\/management\.json|manual:(?:goal|stack|architecture|development|execution|plan|knownIssues)|draft:[0-9a-f-]{36}(?:\/background)?|manual|\.)$/.test(v))?v:null}
function safeError(e){return {code:code.test(e?.code)?e.code:'STORAGE_UNAVAILABLE',message:'本地计划请求未完成，请保留输入并核对状态',fields:(Array.isArray(e?.fields)?e.fields:[]).slice(0,200).map(f=>({path:pointer.test(f.path)?f.path:'',code:code.test(f.code)?f.code:'INVALID_FIELD',message:'请核对该字段',...(Array.isArray(f.cyclePath)?{cyclePath:f.cyclePath.filter(x=>typeof x==='string'&&/^[\w-]{1,200}$/.test(x))}: {})})),currentRevision:null,retryable:e?.retryable===true}}
// Project only diagnostic/source metadata. Business payload and legacy raw values remain exact.
function project(v,key=''){
 if(v===null||typeof v!=='object')return v
 if(['payload','legacy','content','previewPayload','confirmation','effectiveConfirmation','confirmationHistory','resolvedReferences'].includes(key))return structuredClone(v)
 if(key==='validationErrors')return safeError({fields:v}).fields
 if(key==='errors')return Array.isArray(v)?v.map(e=>({scope:locator(e.scope),code:code.test(e.code)?e.code:'SOURCE_READ_FAILED',message:'来源读取失败，请核对授权资料'})):[]
 if(key==='source'||key==='sourceEnvelope')return Object.fromEntries(Object.entries(v).filter(([k])=>['system','locator','sha256','hashMissingReason','observedAt','coverage','stale','errors'].includes(k)).map(([k,x])=>[k,k==='locator'?locator(x):k==='hashMissingReason'?(x===null?null:'unavailable'):project(x,k)]))
 if(Array.isArray(v))return v.map(x=>project(x,key))
 const out={};for(const [k,x]of Object.entries(v)){if(['canonicalPath','pathAliases'].includes(k)){out[k]=k==='pathAliases'?[]:null;continue}out[k]=project(x,k)}return out
}
// Export is a server-generated document, not arbitrary business JSON. Project only
// its schema-defined diagnostic slots; never traverse payload/preview/history by key.
const DRAFT_FIELDS=['schemaVersion','contractVersion','draftId','workspaceKey','missionIdentity','revision','planRevision','payload','payloadHash','confirmedPlanRevision','confirmation','effectiveConfirmation','confirmationHistory','createdBy','createdAt','updatedAt','source','observedAt','coverage','stale','errors','validationErrors','confirmationStatus']
function exportDocument(data){
 try{
  exact(data,['filename','mime','content','sha256'],'')
  if(data.mime!=='application/json'||typeof data.content!=='string'||typeof data.filename!=='string')throw Error()
  const doc=JSON.parse(data.content)
  exact(doc,['draft','previewPayload'],'')
  const d=doc.draft
  exact(d,DRAFT_FIELDS,'/draft')
  exact(d.source,['system','locator','sha256','hashMissingReason'],'/draft/source')
  if(d.schemaVersion!==1||d.contractVersion!==1||!UUID.test(d.draftId)||!UUID.test(d.workspaceKey)||!object(d.payload)||!object(doc.previewPayload)||!Array.isArray(d.confirmationHistory)||!Array.isArray(d.errors)||!Array.isArray(d.validationErrors)||!object(d.coverage))throw Error()
  exact(doc.previewPayload,['contractVersion','workspaceKey','missionIdentity','payload','resolvedReferences','sourceGuards'],'/previewPayload')
  if(doc.previewPayload.contractVersion!==1||!Array.isArray(doc.previewPayload.resolvedReferences)||!object(doc.previewPayload.sourceGuards))throw Error()
  for(const e of d.errors){if(!object(e)||typeof e.code!=='string'||typeof e.scope!=='string'||typeof e.message!=='string')throw Error()}
  const safe=structuredClone(doc)
  safe.draft.source=project(d.source,'source')
  safe.draft.errors=project(d.errors,'errors')
  safe.draft.validationErrors=project(d.validationErrors,'validationErrors')
  const content=canonicalize(safe)
  return {...data,content,sha256:createHash('sha256').update(content,'utf8').digest('hex')}
 }catch{throw err('STORAGE_UNAVAILABLE',503)}
}
function validate(body){
 if(!object(body))throw err('INVALID_JSON');if(!FIELDS[body.action])throw err('INVALID_FIELD',400,'/action')
 exact(body,[...S,...FIELDS[body.action]],'')
 if(Buffer.byteLength(JSON.stringify(body))>1000000)throw err('BODY_TOO_LARGE',413)
 if(body.contractVersion!==1||typeof body.workspaceId!=='string'||!body.workspaceId.trim()||body.workspaceId.length>200)throw err('INVALID_FIELD')
 const bootstrap=['p0-read','p0-bind'].includes(body.action)
 if(!(bootstrap&&body.workspaceKey===null)&&!UUID.test(body.workspaceKey))throw err('INVALID_FIELD',400,'/workspaceKey')
 if(!(bootstrap&&body.missionIdentity===null)){exact(body.missionIdentity,['missionId','generation'],'/missionIdentity');for(const k of ['missionId','generation'])if(!UUID.test(body.missionIdentity[k]))throw err('INVALID_FIELD',400,'/missionIdentity/'+k)}
 for(const k of ['requestId','draftId','confirmationId'])if(k in body&&!UUID.test(body[k]))throw err('INVALID_FIELD',400,'/'+k)
 for(const k of ['expectedRevision','planRevision'])if(k in body&&(!Number.isSafeInteger(body[k])||body[k]<0))throw err('INVALID_FIELD',400,'/'+k)
 if(body.attestation)exact(body.attestation,['label','statement'],'/attestation')
 if(body.selection)exact(body.selection,['locator','teamKey','inlineContent'],'/selection')
 if('previousWorkspaceKey'in body&&body.previousWorkspaceKey!==null&&!UUID.test(body.previousWorkspaceKey))throw err('INVALID_FIELD',400,'/previousWorkspaceKey')
 if('reason'in body&&(typeof body.reason!=='string'||!body.reason.trim()||body.reason.length>4000))throw err('INVALID_FIELD',400,'/reason')
 if(body.action==='p0-draft-save'){const f=validatePayloadShape(body.payload);if(f.length)throw Object.assign(err(f[0].code,400,f[0].path),{fields:f});if(Buffer.byteLength(canonicalize(body.payload))>750*1024)throw err('PAYLOAD_TOO_LARGE',413)}
 const walk=(v,p='')=>{if(typeof v==='string'&&v.length>12000)throw err('INVALID_FIELD',400,p);if(Array.isArray(v)&&v.length>200)throw err('INVALID_FIELD',400,p);if(v&&typeof v==='object')for(const [k,x]of Object.entries(v))walk(x,p+'/'+k)};walk(body)
}
export function createP0Api({resolveAuthorizedWorkspace,readSources,store,confirmAuthority=null}){
 return {capabilities:{contractVersion:1,read:true,drafts:true,confirm:false,execute:false,modelActual:'unknown'},async handle(body){
  let authorized=false
  try{
   const copy=structuredClone(body)
   validate(copy)
   body=copy
   const workspace=await resolveAuthorizedWorkspace(body.workspaceId);authorized=true
   if(!workspace&&workspace!==undefined)throw err('WORKSPACE_FORBIDDEN',403)
   if(['p0-reference-freeze','p0-plan-confirm'].includes(body.action)&&!confirmAuthority)throw err('CONFIRM_AUTHORITY_UNAVAILABLE',503)
   if(['p0-reference-preview','p0-reference-freeze'].includes(body.action)){
    const sel=body.action==='p0-reference-preview'?body.selection:body.candidate?.selection
    if(!object(sel))throw err('INVALID_FIELD',400,'/selection')
    if(sel.locator!==null){
     if(!locator(sel.locator))throw err('PATH_FORBIDDEN',403,'/selection/locator')
     const snapshot=await readSources(body.workspaceId);const allowed=new Set(['teams/teams.yaml',...['goal','stack','architecture','development','execution','plan','knownIssues'].map(k=>'manual:'+k),'draft:'+body.draftId+'/background']);for(const m of snapshot?.missions??[])if(m.missionIdentity?.missionId===body.missionIdentity.missionId&&m.missionIdentity?.generation===body.missionIdentity.generation)for(const source of Object.values(m.sources??{}))allowed.add(source.locator)
     if(!allowed.has(sel.locator))throw err('PATH_FORBIDDEN',403,'/selection/locator')
    }
   }
   const result=await store.request(body.action,body)
   if(result.ok&&body.action==='p0-request-get'){
    const original=result.data?.result?.data
    const identity=original?.missionIdentity??original?.draft?.missionIdentity
    if(original?.binding?.workspaceKey!==body.workspaceKey&&(!identity||identity.missionId!==body.missionIdentity.missionId||identity.generation!==body.missionIdentity.generation)){
     const checked=await store.request('p0-draft-get',{contractVersion:1,workspaceId:body.workspaceId,workspaceKey:body.workspaceKey,missionIdentity:body.missionIdentity,draftId:result.data.scope})
     if(!checked.ok)throw err('WORKSPACE_FORBIDDEN',403)
    }
   }
   if(!result.ok){const error=safeError(result.error);if(authorized&&!['GENERATION_CONFLICT','WORKSPACE_FORBIDDEN','PATH_FORBIDDEN','IDENTITY_REQUIRED','IDENTITY_RECONCILIATION_REQUIRED'].includes(error.code)&&Number.isSafeInteger(result.error?.currentRevision))error.currentRevision=result.error.currentRevision;return {status:[400,403,404,409,413,503].includes(result.status)?result.status:503,body:{ok:false,contractVersion:1,action:body.action,requestId:body.requestId??null,error,notice:'本地输入应保留；未执行'}}}
   if(body.action==='p0-export'){
    const clean=structuredClone(result);clean.data=exportDocument(result.data);delete clean.status
    return {status:200,body:clean}
   }
   const clean=project(result);delete clean.status;return {status:200,body:clean}
  }catch(e){const error=safeError(e.status===403&&!e.code?{...e,code:'WORKSPACE_FORBIDDEN'}:e);if(e.path)error.fields=[{path:e.path,code:error.code,message:'请核对该字段'}];return {status:[400,403,413,503].includes(e.status)?e.status:503,body:{ok:false,contractVersion:1,action:typeof body?.action==='string'&&FIELDS[body.action]?body.action:null,requestId:UUID.test(body?.requestId)?body.requestId:null,error,notice:'本地输入应保留；未执行'}}}
 }}
}
