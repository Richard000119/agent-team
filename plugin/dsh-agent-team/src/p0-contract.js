import { createHash } from 'node:crypto'

export const CONTRACT_VERSION = 1
export const PAYLOAD_KEYS = ['mission','background','backgroundRefIds','teamCompatibilityRefIds','goalResolution','tasks','progressPolicy']
const cmp = (a,b) => { const aa=Array.from(a,x=>x.codePointAt(0)), bb=Array.from(b,x=>x.codePointAt(0)); for(let i=0;i<Math.min(aa.length,bb.length);i++) if(aa[i]!==bb[i]) return aa[i]-bb[i]; return aa.length-bb.length }
export function canonicalize(value) {
  const seen=new Set()
  function encode(v) {
    if(v===null || typeof v==='boolean' || typeof v==='string') return JSON.stringify(v)
    if(typeof v==='number' && Number.isSafeInteger(v)) return Object.is(v,-0)?'0':String(v)
    if(typeof v!=='object' || seen.has(v)) throw new TypeError('canonical-v1 accepts JSON and safe integers only')
    if(!Array.isArray(v) && Object.getPrototypeOf(v)!==Object.prototype && Object.getPrototypeOf(v)!==null) throw new TypeError('plain JSON object required')
    seen.add(v)
    const result=Array.isArray(v)?'['+Array.from(v,encode).join(',')+']':'{'+Object.keys(v).sort(cmp).map(k=>JSON.stringify(k)+':'+encode(v[k])).join(',')+'}'
    seen.delete(v); return result
  }
  return encode(value)
}
export const sha256Preview = preview => createHash('sha256').update(canonicalize(preview),'utf8').digest('hex')
export function makePreview(scope,payload,refs,guards) {
  return {contractVersion:1,workspaceKey:scope.workspaceKey,missionIdentity:structuredClone(scope.missionIdentity),payload:structuredClone(payload),resolvedReferences:structuredClone(refs).sort((a,b)=>cmp(a.refId,b.refId)),sourceGuards:structuredClone(guards)}
}
export function validatePayloadShape(payload) {
  const errors=[]; const add=(path,code,message)=>errors.push({path,code,message})
  const object=(v,path,keys)=>{if(!v || typeof v!=='object'||Array.isArray(v)){add(path,'INVALID_FIELD','需要对象');return false} for(const k of Object.keys(v)) if(!keys.includes(k)) add(path+'/'+k,'UNKNOWN_FIELD','未知字段'); for(const k of keys) if(!Object.hasOwn(v,k)) add(path+'/'+k,'INVALID_FIELD','字段缺失'); return true}
  const string=(v,path)=>{if(typeof v!=='string'||v.length>12000) add(path,'INVALID_FIELD','需要不超过12000 UTF-16码元的文本')}
  const strings=(v,path)=>{if(!Array.isArray(v)||v.length>200) return add(path,'INVALID_FIELD','需要不超过200项数组');v.forEach((x,i)=>string(x,path+'/'+i))}
  const actor=(v,path)=>{if(object(v,path,['kind','id','evidenceRef'])) {if(!['human','session','legacy_label','unknown'].includes(v.kind)) add(path+'/kind','INVALID_FIELD','未知候选类别'); for(const k of ['id','evidenceRef']) if(v[k]!==null) string(v[k],path+'/'+k)}}
  const model=(v,path)=>{if(v!==null&&object(v,path,['provider','model','note'])) {for(const k of ['provider','model']) if(v[k]!==null) string(v[k],path+'/'+k); string(v.note,path+'/note')}}
  if(!object(payload,'',PAYLOAD_KEYS)) return errors
  if(object(payload.mission,'/mission',['slug','goal','scope','exclusions','priority','knowledgeVersionIds','teamVersionIds','expectedDeliverables','acceptance','constraints'])) {
    for(const k of ['slug','goal','scope','exclusions','priority']) string(payload.mission[k],'/mission/'+k)
    for(const k of ['knowledgeVersionIds','teamVersionIds','expectedDeliverables','acceptance','constraints']) strings(payload.mission[k],'/mission/'+k)
    if(!['P0','P1','P2','P3'].includes(payload.mission.priority)) add('/mission/priority','INVALID_FIELD','非法优先级')
    for(const k of ['knowledgeVersionIds','teamVersionIds']) if(payload.mission[k]?.length) add('/mission/'+k,'INVALID_FIELD','正式版本尚未接入，必须为空')
    if(typeof payload.mission.slug==='string'&&!/^[a-z0-9][a-z0-9-]{0,47}$/.test(payload.mission.slug)) add('/mission/slug','INVALID_FIELD','非法slug')
  }
  if(object(payload.background,'/background',['goal','authorizedSources','content','gaps'])) {
    string(payload.background.goal,'/background/goal');string(payload.background.content,'/background/content'); strings(payload.background.gaps,'/background/gaps')
    if(!Array.isArray(payload.background.authorizedSources)||payload.background.authorizedSources.length>200) add('/background/authorizedSources','INVALID_FIELD','需要数组')
    else payload.background.authorizedSources.forEach((x,i)=>{const p='/background/authorizedSources/'+i;if(object(x,p,['locator','scope','sha256','collectedAt','content','missingReason'])) {for(const k of ['locator','content']) string(x[k],p+'/'+k);for(const k of ['sha256','collectedAt','missingReason']) if(x[k]!==null) string(x[k],p+'/'+k);if(!['project-file','manual-context','inline'].includes(x.scope)) add(p+'/scope','INVALID_FIELD','非法来源')}})
  }
  for(const k of ['backgroundRefIds','teamCompatibilityRefIds']) strings(payload[k],'/'+k)
  if(payload.goalResolution!==null && object(payload.goalResolution,'/goalResolution',['selected','metadataHash','bodyHash','actorAttestation'])) {if(!['metadata','body'].includes(payload.goalResolution.selected)) add('/goalResolution/selected','INVALID_FIELD','选择目标原文');for(const k of ['metadataHash','bodyHash']) string(payload.goalResolution[k],'/goalResolution/'+k);if(object(payload.goalResolution.actorAttestation,'/goalResolution/actorAttestation',['label','statement'])) for(const k of ['label','statement']) string(payload.goalResolution.actorAttestation[k],'/goalResolution/actorAttestation/'+k)}
  if(object(payload.progressPolicy,'/progressPolicy',['denominator','emptyPercentage']) && (payload.progressPolicy.denominator!=='all_legacy_tasks'||payload.progressPolicy.emptyPercentage!==null)) add('/progressPolicy','INVALID_FIELD','固定进度口径')
  if(!Array.isArray(payload.tasks)||payload.tasks.length>200) add('/tasks','INVALID_FIELD','任务必须为0至200项数组')
  else payload.tasks.forEach((t,i)=>{const p='/tasks/'+i;if(!object(t,p,['rowId','title','description','teamRefId','roleKey','candidate','expectedModel','acceptance','requiredDeliverables','dependencyRowIds','baselineBackgroundRefIds','reviewer']))return
    for(const k of ['rowId','title','description','roleKey']) string(t[k],p+'/'+k)
    if(typeof t.rowId!=='string'|| !/^[A-Za-z0-9_-]{1,64}$/.test(t.rowId)) add(p+'/rowId','INVALID_FIELD','非法计划行键')
    if(t.teamRefId!==null) string(t.teamRefId,p+'/teamRefId'); actor(t.candidate,p+'/candidate');model(t.expectedModel,p+'/expectedModel')
    for(const k of ['acceptance','dependencyRowIds','baselineBackgroundRefIds']) strings(t[k],p+'/'+k)
    if(!Array.isArray(t.requiredDeliverables)||t.requiredDeliverables.length>200) add(p+'/requiredDeliverables','INVALID_FIELD','需要交付数组')
    else t.requiredDeliverables.forEach((d,j)=>{const q=p+'/requiredDeliverables/'+j;if(object(d,q,['rowId','title','type','expectedLocation'])){for(const k of ['rowId','title','type','expectedLocation']) string(d[k],q+'/'+k);if(!/^[A-Za-z0-9_-]{1,64}$/.test(d.rowId)) add(q+'/rowId','INVALID_FIELD','非法交付键')}})
    if(object(t.reviewer,p+'/reviewer',['teamRefId','roleKey','candidate'])) {if(t.reviewer.teamRefId!==null) string(t.reviewer.teamRefId,p+'/reviewer/teamRefId'); string(t.reviewer.roleKey,p+'/reviewer/roleKey'); actor(t.reviewer.candidate,p+'/reviewer/candidate')}
  })
  try {if(Buffer.byteLength(canonicalize(payload),'utf8')>750*1024) add('','PAYLOAD_TOO_LARGE','计划过大')}catch {add('','INVALID_FIELD','只允许JSON安全整数')}
  return errors
}
export function validatePlan(payload,resolvedRefs=[]) {
  const errors=validatePayloadShape(payload);if(errors.length)return errors
  const add=(path,code,message,extra={})=>errors.push({path,code,message,...extra});const nonempty=x=>typeof x==='string'&&!!x.trim();const need=(v,p)=>{if(!nonempty(v))add(p,'PLAN_INCOMPLETE','请填写非空内容')};const list=(v,p)=>{if(!v.length||v.some(x=>!nonempty(x)))add(p,'PLAN_INCOMPLETE','至少一项非空内容')}
  for(const k of ['slug','goal','scope','exclusions']) need(payload.mission[k],'/mission/'+k)
  for(const k of ['expectedDeliverables','acceptance'])list(payload.mission[k],'/mission/'+k)
  need(payload.background.goal,'/background/goal');need(payload.background.content,'/background/content')
  const refs=new Map(resolvedRefs.map(r=>[r.refId,r]));
  for(const [key,kind] of [['backgroundRefIds','background'],['teamCompatibilityRefIds','team_compat']]) {if(!payload[key].length)add('/'+key,'REFERENCE_INVALID','需要已确认本地引用');for(const [i,id]of payload[key].entries())if(refs.get(id)?.kind!==kind)add('/'+key+'/'+i,'REFERENCE_INVALID','引用不存在或类型不符')}
  const ids=new Map();payload.tasks.forEach((t,i)=>{if(ids.has(t.rowId))add('/tasks/'+i+'/rowId','DEPENDENCY_INVALID','计划行重复');ids.set(t.rowId,i)})
  if(!payload.tasks.length)add('/tasks','PLAN_INCOMPLETE','至少一个任务')
  payload.tasks.forEach((t,i)=>{const p='/tasks/'+i;for(const k of ['title','description','roleKey'])need(t[k],p+'/'+k);list(t.acceptance,p+'/acceptance');if(!t.requiredDeliverables.length)add(p+'/requiredDeliverables','PLAN_INCOMPLETE','需要交付');const out=new Set();t.requiredDeliverables.forEach((d,j)=>{for(const k of ['title','type','expectedLocation'])need(d[k],p+'/requiredDeliverables/'+j+'/'+k);if(out.has(d.rowId))add(p+'/requiredDeliverables/'+j+'/rowId','INVALID_FIELD','交付键重复');out.add(d.rowId)})
    const team=refs.get(t.teamRefId), reviewerTeam=refs.get(t.reviewer.teamRefId); const roles=team?.content?.roles??team?.roles??[], rr=reviewerTeam?.content?.roles??reviewerTeam?.roles??[]
    const role=roles.find(r=>r.key===t.roleKey), review=rr.find(r=>r.key===t.reviewer.roleKey)
    if(!payload.teamCompatibilityRefIds.includes(t.teamRefId)||!role?.responsibilities?.some(nonempty))add(p+'/teamRefId','REFERENCE_INVALID','需要团队职责快照及有效角色')
    if(!payload.teamCompatibilityRefIds.includes(t.reviewer.teamRefId)||!review?.responsibilities?.some(nonempty)||!role?.reviewRoleKeys?.includes(t.reviewer.roleKey))add(p+'/reviewer','REFERENCE_INVALID','需要有效独立审核职责')
    for(const [a,q]of [[t.candidate,p+'/candidate'],[t.reviewer.candidate,p+'/reviewer/candidate']])if(a.kind==='unknown'||!nonempty(a.id))add(q,'PLAN_INCOMPLETE','需要明确候选')
    if(t.candidate.id===t.reviewer.candidate.id)add(p+'/reviewer/candidate','PLAN_INCOMPLETE','工作与审核候选必须不同')
    if(!t.baselineBackgroundRefIds.length||t.baselineBackgroundRefIds.some(id=>!payload.backgroundRefIds.includes(id)))add(p+'/baselineBackgroundRefIds','REFERENCE_INVALID','背景基线须属本计划')
    const seen=new Set();for(const d of t.dependencyRowIds){if(d===t.rowId||!ids.has(d)||seen.has(d))add(p+'/dependencyRowIds','DEPENDENCY_INVALID','依赖自环、重复或悬空');seen.add(d)}
  })
  const state=new Map(),stack=[];function visit(id){if(state.get(id)===2)return;if(state.get(id)===1){add('/tasks/'+ids.get(id)+'/dependencyRowIds','DEPENDENCY_INVALID','依赖存在循环',{cyclePath:[...stack.slice(stack.indexOf(id)),id]});return}state.set(id,1);stack.push(id);for(const d of payload.tasks[ids.get(id)].dependencyRowIds)if(ids.has(d))visit(d);stack.pop();state.set(id,2)}for(const id of ids.keys())visit(id)
  return errors
}
