import { mkdtemp, mkdir, writeFile, copyFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { randomUUID } from 'node:crypto'
import { p0Store } from '../../src/p0-store.js'
export const python=process.env.TEAM_TEST_PYTHON || join(process.env.LOCALAPPDATA??'','Programs','DSH Desktop','resources','office-runtime','primary-runtime','dependencies','python','python.exe')
export const fixtureAuthority=async()=>({canConfirmLocalPlans:true,actor:{kind:'human',id:'fixture-human',evidenceRef:'fixture:local-test-only'}})
export function payload() {return {mission:{slug:'crm-options',goal:'目标 中文\r\n|原值',scope:'范围 |比较',exclusions:'不执行\n保留',priority:'P1',knowledgeVersionIds:[],teamVersionIds:[],expectedDeliverables:['报告 |甲'],acceptance:['标准\r\n乙'],constraints:['仅授权资料']},background:{goal:'背景目标',authorizedSources:[],content:'背景\n正文|😀',gaps:['缺口待说明']},backgroundRefIds:[],teamCompatibilityRefIds:[],goalResolution:null,tasks:[],progressPolicy:{denominator:'all_legacy_tasks',emptyPercentage:null}}}
export async function fixture({authority=true}={}) {
 const root=await mkdtemp(join(tmpdir(),'p0-fixture-'));await mkdir(join(root,'projects','crm-options'),{recursive:true});await mkdir(join(root,'teams'));await mkdir(join(root,'.agent-team-manager'))
 await copyFile(resolve('../../agent_team.py'),join(root,'agent_team.py'));await copyFile(resolve('../../teams/teams.yaml'),join(root,'teams','teams.yaml'))
 const project={slug:'crm-options',goal:'目标 中文\r\n|原值',created_at:'2026-01-01T00:00:00+00:00',status:'active',unknown:{keep:null}}
 const review={approved:true,at:'重复时间',feedback:' 管道|\n '}; const task={id:'OLD-1',title:' 旧任务 ',team:'engineering',role:'developer',status:'completed',depends_on:[],description:'中文\r\n|',acceptance_criteria:[' 甲 '],artifacts:[],summary:'',review,review_history:[review,review],unknown:['z','z',null]}
 const files={'project.json':JSON.stringify(project),'tasks.json':JSON.stringify({extension:{keep:' 顶层 '},tasks:[task]}),'goal.md':'# 项目目标\n\n'+project.goal+'\n','events.jsonl':Array.from({length:105},(_,i)=>JSON.stringify({index:i})).join('\n'),'decisions.json':JSON.stringify({decisions:[{text:' 决策|\r\n'}]}),'material.txt':'授权背景全文 中文\r\n|😀'}
 for(const [name,content]of Object.entries(files))await writeFile(join(root,'projects','crm-options',name),content)
 const context=Object.fromEntries(['goal','stack','architecture','development','execution','plan','knownIssues'].map(k=>[k,' '+k+' 中文\r\n| ']))
 await writeFile(join(root,'.agent-team-manager','management.json'),JSON.stringify({contexts:{'fixture-root':{...context,source:'manual',updatedAt:null,decisions:[{text:'重复'},{text:'重复'}]}},commands:[]}))
 const store=p0Store({root,python,confirmAuthority:authority?fixtureAuthority:null});const bootstrap={contractVersion:1,workspaceId:'fixture-root',workspaceKey:null,missionIdentity:null}
 const read=await store.request('p0-read',bootstrap)
 if(!read.ok)throw Error(JSON.stringify(read))
 const bound=await store.request('p0-bind',{...bootstrap,mode:'register',requestId:randomUUID(),expectedRevision:0,candidateHash:read.data.bindingCandidateHash,attestation:{label:'fixture','statement':'仅隔离fixture登记'},previousWorkspaceKey:null,targetSlug:null})
 if(!bound.ok)throw Error(JSON.stringify(bound))
 const mission=bound.data.identities.find(i=>i.entityKind==='mission');const scope={contractVersion:1,workspaceId:'fixture-root',workspaceKey:bound.data.binding.workspaceKey,missionIdentity:{missionId:mission.entityId,generation:mission.generation}};const draftId=randomUUID()
 const call=(action,extra={})=>store.request(action,{...scope,draftId,...extra})
 return {root,store,scope,draftId,call,files,context,bootstrap,payload:payload()}
}
export async function freezeValid(f) {
 let saved=await f.call('p0-draft-save',{requestId:randomUUID(),expectedRevision:0,payload:f.payload});if(!saved.ok)throw Error(JSON.stringify(saved));let rev=saved.data.revision
 const refs=[]
 for(const kind of ['background','team_compat']) {
  const selection=kind==='background'?{locator:'projects/crm-options/material.txt',teamKey:null,inlineContent:null}:{locator:'teams/teams.yaml',teamKey:'engineering',inlineContent:null}
  const supplement=kind==='background'?null:{roles:[{key:'developer',responsibilities:['实现 中文|\n'],reviewRoleKeys:['reviewer'],expectedModel:{provider:null,model:null,note:'仅期望，actual unknown'}},{key:'reviewer',responsibilities:['独立审核'],reviewRoleKeys:[],expectedModel:null}],collaborationRules:['先交付后独审'],reviewerPolicy:{independentActorsRequired:true}}
  const pre=await f.call('p0-reference-preview',{kind,selection,supplement});if(!pre.ok)throw Error(JSON.stringify(pre))
  const fr=await f.call('p0-reference-freeze',{requestId:randomUUID(),expectedRevision:rev,candidate:pre.data.candidate,candidateHash:pre.data.candidateHash,acknowledgement:'local-reference-only'});if(!fr.ok)throw Error(JSON.stringify(fr));rev=fr.data.draft.revision;refs.push(fr.data.reference)
 }
 const p=structuredClone(f.payload);p.backgroundRefIds=[refs[0].refId];p.teamCompatibilityRefIds=[refs[1].refId]
 p.tasks=Array.from({length:4},(_,i)=>({rowId:'row-'+i,title:'任务'+i+' 中文|\n',description:'完整描述'+i+'\r\n😀',teamRefId:refs[1].refId,roleKey:'developer',candidate:{kind:'legacy_label',id:'候选-'+i,evidenceRef:null},expectedModel:{provider:null,model:'计划期望-'+i,note:'实际unknown'},acceptance:['验收'+i+' |\n'],requiredDeliverables:[{rowId:'out-'+i,title:'成果'+i,type:'document',expectedLocation:'artifacts/output-'+i+'.md'}],dependencyRowIds:i===0?[]:i===3?['row-1','row-2']:['row-0'],baselineBackgroundRefIds:[refs[0].refId],reviewer:{teamRefId:refs[1].refId,roleKey:'reviewer',candidate:{kind:'legacy_label',id:'独立审核-'+i,evidenceRef:null}}}))
 saved=await f.call('p0-draft-save',{requestId:randomUUID(),expectedRevision:rev,payload:p});if(!saved.ok)throw Error(JSON.stringify(saved))
 const preview=await f.call('p0-plan-validate',{expectedRevision:saved.data.revision});if(!preview.ok||!preview.data.valid)throw Error(JSON.stringify(preview))
 return {payload:p,refs,preview:preview.data,draft:saved.data}
}
export async function businessBytes(f){const result={};for(const name of Object.keys(f.files))result[name]=(await readFile(join(f.root,'projects','crm-options',name))).toString('hex');result.teams=(await readFile(join(f.root,'teams','teams.yaml'))).toString('hex');result.manual=(await readFile(join(f.root,'.agent-team-manager','management.json'))).toString('hex');return result}
