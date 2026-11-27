// Reusable local-only proposal preview shared by task, role and message forms.
// Only local recovery metadata is persisted here; business operations stay explicit.
export function draftFieldDiff(h, current, proposal, labels = {}) {
  const flatten=(value,prefix='',out={})=>{
    if(typeof value==='string'&&/\r?\n/.test(value)){value.split(/\r?\n/).forEach((line,index)=>{out[prefix+' · 行 '+(index+1)]=line});return out;}
    if(Array.isArray(value)){value.forEach((row,index)=>flatten(row,`${prefix}[${index+1}]`,out));if(!value.length)out[prefix]='';return out;}
    if(value&&typeof value==='object'){for(const [key,row] of Object.entries(value))flatten(row,prefix?`${prefix}.${key}`:key,out);return out;}
    out[prefix]=value==null?'':String(value);return out;
  };
  const before=typeof current==='string'&&current?(()=>{try{return JSON.parse(current)}catch{return {text:current}}})():current||{};
  const a=flatten(before),b=flatten(proposal||{}),keys=[...new Set([...Object.keys(a),...Object.keys(b)])];
  const names={title:'标题',goal:'目标',scope:'范围',team:'团队',role:'角色',acceptanceCriteria:'验收标准',dependsOnCandidates:'依赖候选',roleKey:'角色标识',responsibilities:'职责',inputs:'输入',artifacts:'产物',reporting:'汇报',constraints:'约束',intent:'消息用途',targetHint:'目标建议',body:'消息正文',expectedOutcome:'预期结果',references:'引用',...labels};
  return h('div',{'aria-label':'字段差异预览',role:'region',tabIndex:0,className:'atw-draft-diff'},...keys.map(key=>{
    const oldValue=a[key]??'',newValue=b[key]??'',same=oldValue===newValue;
    const root=key.split(/[.[]/)[0],label=(names[root]||root)+key.slice(root.length);
    return h('section',{key,'data-field':key,'data-change':same?'same':!oldValue?'added':!newValue?'removed':'changed',className:'atw-draft-diff-row'},h('strong',null,label),h('p',{className:'atw-draft-old'},'当前：'+(oldValue||'（空）')),h('p',{className:same?'atw-draft-same':'atw-draft-new'},'草稿：'+(newValue||'（空）')));
  }));
}

export function draftFieldProjection(kind, proposal, current = {}) {
  if(kind==='command-message')return {...current,body:proposal?.body??current.body??''}; // target is deliberately untouched
  if(kind==='role-prompt')return {...current,...(proposal||{})};
  return {...current,...(proposal||{}),id:current.id}; // human task ID is immutable through adoption
}

export function draftContextOptions(snapshot, workspaceId, scope) {
  if(!snapshot?.binding?.workspaceKey||snapshot.binding.registryWorkspaceId!==workspaceId||snapshot.stale||snapshot.partial||snapshot.errors?.length)return {tasks:[],contexts:[]};
  const missions=(snapshot.missions||[]).filter(m=>m.identityStatus==='registered'&&m.missionIdentity?.missionId&&m.missionIdentity.generation&&(!scope?.missionId||m.missionIdentity.missionId===scope.missionId));
  const tasks=missions.flatMap(m=>(m.taskIdentities||[]).filter(t=>t.identityStatus==='registered'&&t.entityId&&t.generation&&t.rawTaskId&&m.legacy?.tasks?.filter(row=>row.id===t.rawTaskId).length===1&&m.taskIdentities.filter(row=>row.rawTaskId===t.rawTaskId).length===1).map(t=>({workspaceId,workspaceKey:snapshot.binding.workspaceKey,missionId:m.missionIdentity.missionId,missionGeneration:m.missionIdentity.generation,taskEntityId:t.entityId,taskGeneration:t.generation,taskId:t.rawTaskId,...(m.slug?{legacySlug:m.slug}:{}),...(scope?.projectId?{projectId:scope.projectId}:{})})));
  const allowed=locator=>typeof locator==='string'&&/^(projects\/[\w-]+\/[^:]+|teams\/teams\.yaml|manual:(goal|stack|architecture|development|execution|plan|knownIssues)|draft:[0-9a-f-]{36}(\/background)?)$/i.test(locator)&&!/[\\\0#]/.test(locator)&&!locator.split('/').some(p=>p===''||p==='..'||p==='.')&&!/(^|\/)(\.env[^/]*|[^/]*(credential|secret)[^/]*|id_rsa|[^/]*\.key)$/i.test(locator);
  const manual=snapshot.manual?.context||{},manualSources=['goal','stack','architecture','development','execution','plan','knownIssues'].filter(field=>Object.hasOwn(manual,field)).map(field=>({locator:'manual:'+field,text:manual[field]}));
  const sources=[...missions.flatMap(m=>Object.values(m.sources||{})),snapshot.teams?.source,...manualSources].filter(Boolean);
  const contexts=sources.map(row=>({locator:row.locator,reason:!allowed(row.locator)?'CONTEXT_REF_FORBIDDEN：来源不在允许范围':row.error||row.missingReason||row.exists===false?'来源不可读取或缺失':row.locator.startsWith('manual:')&&(!snapshot.manual?.source?.sha256||typeof row.text!=='string'||!row.text.trim())?'手工背景缺少可核验来源或正文':''})).filter(row=>typeof row.locator==='string');
  return {tasks,contexts:[...new Map(contexts.map(row=>[row.locator,row])).values()]};
}

export function recordDraftOperation(adoption, targetOperationId, state) {
  if(!adoption?.draftRequestId||!targetOperationId)return null;
  const next={...adoption,targetOperationId,operationState:state||'returned'};
  if(!globalThis.localStorage?.setItem)throw Error('本地采用关联存储不可用；请保留业务回执与草稿来源。');
  const key='dsh-agent-team.ai-adoption.v1:'+adoption.draftRequestId,value=JSON.stringify(next);
  globalThis.localStorage.setItem(key,value);if(globalThis.localStorage.getItem(key)!==value)throw Error('采用关联无法读回；业务结果请以原请求查证。');
  return next;
}

export function createDraftWorkbench(React,{api,draftApi,createDraftEditor,reduceDraftEditor}) {
  const h=React.createElement,{useState,useRef,useEffect}=React,array=value=>Array.isArray(value)?value:[];
  let editorSerial=0;
  const stable=value=>JSON.stringify(value,(_key,row)=>row&&typeof row==='object'&&!Array.isArray(row)?Object.fromEntries(Object.keys(row).sort().map(key=>[key,row[key]])):row);
  function validateEditedProposal(kind,proposal,selectedTasks,contextRefs,roleKey){
    const object=value=>value&&typeof value==='object'&&!Array.isArray(value),string=(value,max=12000)=>typeof value==='string'&&value.trim()&&value.length<=max;
    const strings=value=>Array.isArray(value)&&value.length<=20&&value.every(row=>string(row,30000));
    const check=(condition,message)=>{if(!condition)throw Error(message)};
    check(object(proposal),'候选必须为 JSON 对象');
    const allowed=kind==='task'?['title','goal','scope','team','role','acceptanceCriteria','dependsOnCandidates']:kind==='role-prompt'?['roleKey','responsibilities','inputs','artifacts','reporting','constraints']:['intent','targetHint','body','expectedOutcome','references'];
    check(Object.keys(proposal).every(key=>allowed.includes(key)),'候选包含不支持的字段');
    if(kind==='task'){
      check(string(proposal.title,200)&&string(proposal.goal)&&string(proposal.scope)&&strings(proposal.acceptanceCriteria),'任务标题、目标、范围或验收列表无效');
      check(Array.isArray(proposal.dependsOnCandidates)&&proposal.dependsOnCandidates.length<=20,'依赖候选必须为有界列表');
      proposal.dependsOnCandidates.forEach((row,index)=>check(object(row)&&Object.keys(row).every(key=>['taskRef','reason'].includes(key))&&string(row.reason)&&selectedTasks.some(ref=>stable(ref)===stable(row.taskRef)),`依赖候选 ${index+1} 未匹配本次勾选的稳定任务身份`));
      for(const field of ['team','role'])check(proposal[field]===undefined||string(proposal[field],100),field+' 无效');
    }else if(kind==='role-prompt'){
      check(proposal.roleKey===roleKey,'候选角色与当前项目角色不同');
      for(const field of ['responsibilities','inputs','artifacts','constraints'])check(strings(proposal[field]),'角色 '+field+' 必须为文本列表');
      check(object(proposal.reporting)&&Object.keys(proposal.reporting).every(key=>['to','cadence'].includes(key))&&string(proposal.reporting.to,200)&&string(proposal.reporting.cadence,200),'汇报对象和时机无效');
    }else{
      check(['dispatch','follow-up','rework','handover'].includes(proposal.intent)&&string(proposal.body,30000)&&typeof proposal.expectedOutcome==='string'&&proposal.expectedOutcome.length<=12000,'消息用途、正文或预期结果无效');
      check(object(proposal.targetHint)&&Object.keys(proposal.targetHint).every(key=>['bindingId','roleKey'].includes(key))&&Object.values(proposal.targetHint).every(row=>string(row,200)),'目标建议无效');
      check(strings(proposal.references)&&proposal.references.every(ref=>contextRefs.includes(ref)),'消息引用未包含在本次实际发送的上下文中');
    }
  }
  function DraftAssistant({workspaceId,kind='command-message',contextKey,value='',onApply,active=true,missionScope,roles=[],onAdoption,businessOperation,selectedRole}) {
    // The business identity belongs to the editor as well as the request. A
    // human-readable slug is never substituted for a stable project identity.
    const scope=missionScope?.projectId?{projectId:missionScope.projectId,...(missionScope.missionId?{missionId:missionScope.missionId}:{})}:undefined
    const key=JSON.stringify([workspaceId,kind,contextKey,scope])
    const [editor,setEditor]=useState(()=>createDraftEditor({contextKey:key,text:value}))
    const errorId=useRef(null);if(!errorId.current)errorId.current='atw-draft-error-'+(++editorSerial);
    const state=useRef(editor), current=useRef({key,value,active}), alive=useRef(true)
    const [cap,setCap]=useState(null), [structured,setStructured]=useState(null), [previous,setPrevious]=useState(null), [recovery,setRecovery]=useState(null)
    const [instruction,setInstruction]=useState(''), [intent,setIntent]=useState('dispatch'), [roleKey,setRoleKey]=useState('')
    const [profile,setProfile]=useState({workspaceId:null,roles:[],error:null}), [adoption,setAdoption]=useState(null)
    const [references,setReferences]=useState({tasks:[],contexts:[]}),[taskRefs,setTaskRefs]=useState([]),[allowedContextRefs,setContextRefs]=useState([]),[referenceError,setReferenceError]=useState(''),[referenceFields,setReferenceFields]=useState([]),[loadingRefs,setLoadingRefs]=useState(false),[feedback,setFeedback]=useState(''),[highlight,setHighlight]=useState(''),[proposalError,setProposalError]=useState('')
    const request=useRef(null), applying=useRef(null),proposalEdit=useRef(0),[proposalText,setProposalText]=useState('')
    useEffect(()=>{setProposalText(structured?JSON.stringify(structured.proposal,null,2):'');setProposalError('')},[structured?.requestId])
    current.current={key,value,active}
    function transition(event){const next=reduceDraftEditor(state.current,event);state.current=next;setEditor(next);return next}
    async function cancelRemote(handle){if(!handle)return;try{await draftApi({action:'ai-draft-cancel',workspaceId:handle.workspaceId,requestId:handle.requestId})}catch{/* local invalidation remains authoritative */}}
    function invalidate(event){try{globalThis.localStorage?.setItem('dsh-agent-team.ai-adopted-context.v1:'+state.current.contextKey,'null')}catch{}const handle=request.current;if(handle||state.current.proposal)setFeedback(event.type==='CANCEL'?'已取消生成；人工稿已保留。':'上一次生成已过期，未采用；人工稿已保留。');request.current=null;transition(event);setStructured(null);setRecovery(null);setPrevious(null);setAdoption(null);onAdoption?.(null);applying.current=null;cancelRemote(handle)}
    useEffect(()=>{alive.current=true;return()=>{alive.current=false;const handle=request.current;request.current=null;cancelRemote(handle)}},[])
    useEffect(()=>{
      if(state.current.contextKey!==key){invalidate({type:'CONTEXT',contextKey:key,text:value});setPrevious(null);setRoleKey('');setReferences({tasks:[],contexts:[]});setTaskRefs([]);setContextRefs([]);setReferenceError('')}
      else if(applying.current===value){applying.current=null;state.current={...state.current,text:value};setEditor(state.current)}
      else if(state.current.text!==value){invalidate({type:'EDIT',text:value});setPrevious(null)}
      if(!active)invalidate({type:'CANCEL'})
    },[key,value,active])
    useEffect(()=>{if(selectedRole&&selectedRole!==roleKey){invalidate({type:'EDIT',text:value});setRoleKey(selectedRole)}},[selectedRole])
    useEffect(()=>{if(!businessOperation?.targetOperationId||!adoption||businessOperation.draftRequestId!==adoption.draftRequestId)return;const next={...adoption,targetOperationId:businessOperation.targetOperationId,operationState:businessOperation.state};setAdoption(next);try{globalThis.localStorage?.setItem('dsh-agent-team.ai-adoption.v1:'+adoption.draftRequestId,JSON.stringify(next))}catch{setFeedback('业务操作已返回，但采用关联无法保存；请复制来源详情。')}},[businessOperation?.targetOperationId])
    async function loadReferences(){if(loadingRefs)return;setLoadingRefs(true);setReferenceError('');const captured=key;try{const result=await api({action:'p0-read',contractVersion:1,workspaceId,workspaceKey:null,missionIdentity:null});if(!alive.current||current.current.key!==captured||!current.current.active)return;const options=draftContextOptions(result.data,workspaceId,scope);if(!result.data?.binding?.workspaceKey||result.data.binding.registryWorkspaceId!==workspaceId||result.data.stale||result.data.partial||result.data.errors?.length)throw Error('当前项目对象身份不可读取；未发送引用。');invalidate({type:'EDIT',text:value});setReferences(options);setTaskRefs([]);setContextRefs([])}catch(error){if(alive.current&&current.current.key===captured){invalidate({type:'EDIT',text:value});setTaskRefs([]);setContextRefs([]);setReferences({tasks:[],contexts:[]});setReferenceError(error.message)}}finally{if(alive.current)setLoadingRefs(false)}}
    useEffect(()=>{let valid=true;setCap(null);if(!active)return;api(null).then(data=>{if(valid)setCap(data.aiDraft||{available:false,reason:'AI草稿服务尚未接入'})}).catch(()=>{if(valid)setCap({available:false,reason:'无法读取AI模型能力'})});return()=>{valid=false}},[workspaceId,active])
    useEffect(()=>{
      let valid=true
      if(kind!=='role-prompt'||!active||!workspaceId)return
      setProfile({workspaceId,roles:[],error:null});setRoleKey(selectedRole||'')
      api({action:'org',workspaceId}).then(data=>{
        if(!valid)return
        const projectRoles=data?.org?.project?.profile?.roles
        if(data.workspaceId!==workspaceId||data.error||array(data.errors).length||!Array.isArray(projectRoles))throw new Error('当前项目角色模板不可读取')
        setProfile({workspaceId,roles:projectRoles,error:null})
      }).catch(()=>{if(valid)setProfile({workspaceId,roles:[],error:'当前项目角色模板不可读取，请核对项目配置后重新打开。'})})
      return()=>{valid=false}
    },[workspaceId,kind,active])
    useEffect(()=>{if(!active)return;try{const saved=JSON.parse(globalThis.localStorage?.getItem('dsh-agent-team.ai-adopted-context.v1:'+key)||'null');if(saved?.value===value&&saved.metadata?.contextKey===key&&saved.metadata.workspaceId===workspaceId&&saved.metadata.kind===kind&&saved.metadata.draftRequestId){setAdoption(saved.metadata);onAdoption?.(saved.metadata,value)}}catch{setFeedback('采用来源恢复记录不可读取；人工稿仍可使用。')}},[key])
    const roleOptions=roles.length?roles:profile.workspaceId===workspaceId?profile.roles:[]
    const roleId=row=>typeof row==='string'?row:row.roleKey||row.key||row.id
    async function generate(){
      if(!alive.current||!current.current.active||current.current.key!==key||current.current.value!==value||!active||!cap?.available||request.current||(kind==='role-prompt'&&!roleOptions.some(row=>roleId(row)===roleKey)))return
      const requestId=globalThis.crypto?.randomUUID?.()||`draft-${Date.now()}-${Math.random().toString(16).slice(2)}`
      const next=transition({type:'REQUEST',requestId}), handle={requestId,workspaceId,key,revision:next.revision,taskRefs:[...taskRefs],allowedContextRefs:[...allowedContextRefs],roleKey};request.current=handle;setStructured(null);setReferenceFields([]);setProposalError('')
      const input=JSON.stringify({instruction,currentText:value,...(kind==='command-message'?{intent}:{}),...(kind==='role-prompt'?{roleKey}:{})});setFeedback('');setReferenceError('')
      try{
        if(input.length>12000)throw new Error('当前输入和补充要求合计超过12000字符，请精简后生成')
        const response=await draftApi({action:'ai-draft-generate',workspaceId,requestId,kind,editorRevision:handle.revision,input,taskRefs,allowedContextRefs,...(scope?{missionScope:scope}:{})})
        const result=response.result||response
        if(!alive.current||request.current!==handle||current.current.key!==key||current.current.value!==value||!current.current.active)return
        const text=kind==='command-message'?result.proposal?.body:JSON.stringify(result.proposal,null,2)
        if(result.requestId!==requestId||result.editorRevision!==handle.revision||result.workspaceId!==workspaceId||result.kind!==kind)throw Object.assign(new Error('草稿响应范围或版本不匹配'),{code:'DRAFT_SCOPE_MISMATCH'})
        verifyResult(result,handle)
        const accepted=transition({type:'RESOLVE',requestId,contextKey:key,revision:result.editorRevision,proposal:{text,missingInformation:result.missingInformation||[],contextRefs:result.contextRefs||[]}})
        if(accepted.proposal)setStructured({requestId,proposal:result.proposal,modelRoute:result.modelRoute,generatedAt:result.generatedAt,contextRefs:result.contextRefs||[],contextEvidence:result.contextEvidence||[],selectedContexts:[...allowedContextRefs],taskRefs:[...taskRefs]})
      }catch(error){if(alive.current&&request.current===handle){if(error.code||input.length>12000){setReferenceFields(error.fields||[]);if(['CONTEXT_REF_FORBIDDEN','PATH_FORBIDDEN'].includes(error.code))setReferenceError(error.code+'：'+[...allowedContextRefs,...taskRefs.map(ref=>ref.taskId)].join('、')+'；所选引用被服务端拒绝，请重新选择。');transition({type:'REJECT',requestId,contextKey:key,revision:handle.revision,error:{code:error.code,message:error.message}});request.current=null}else{setRecovery(handle)}}}
      finally{if(request.current===handle&&!state.current.pending)request.current=null}
    }
    function verifyResult(result,handle){const actual=result.contextRefs||[];if(kind==='task'&&(result.proposal?.dependsOnCandidates||[]).some(row=>!handle.taskRefs.some(ref=>stable(ref)===stable(row.taskRef)))||kind==='command-message'&&(result.proposal?.references||[]).some(ref=>!actual.includes(ref)))throw Object.assign(Error('候选引用未匹配本次明确选择'),{code:'DRAFT_SCOPE_MISMATCH'});const expected=new Set([...handle.allowedContextRefs,...handle.taskRefs.map(ref=>'projects/'+ref.legacySlug+'/tasks.json#'+ref.taskId)]);if(!Array.isArray(actual)||actual.some(ref=>!expected.has(ref))||handle.allowedContextRefs.some(ref=>!actual.includes(ref))||handle.taskRefs.some(ref=>!actual.includes('projects/'+ref.legacySlug+'/tasks.json#'+ref.taskId))||kind==='role-prompt'&&result.proposal?.roleKey!==handle.roleKey)throw Object.assign(Error('草稿引用或角色与显式选择不一致；未提供采用'),{code:'DRAFT_SCOPE_MISMATCH'});}
    async function queryStatus(){
      const handle=request.current;if(!handle||!recovery)return
      try{const response=await draftApi({action:'ai-draft-status',workspaceId:handle.workspaceId,requestId:handle.requestId});const result=response.result
        if(!alive.current||request.current!==handle||current.current.key!==handle.key||current.current.value!==value||!current.current.active)return
        if(response.state==='ok'&&result){
          if(result.requestId!==handle.requestId||result.workspaceId!==workspaceId||result.kind!==kind||result.editorRevision!==handle.revision)throw Object.assign(new Error('草稿响应范围或版本不匹配'),{code:'DRAFT_SCOPE_MISMATCH'})
          verifyResult(result,handle)
          const text=kind==='command-message'?result.proposal?.body:JSON.stringify(result.proposal,null,2)
          const next=transition({type:'RESOLVE',requestId:handle.requestId,contextKey:handle.key,revision:result.editorRevision,proposal:{text,missingInformation:result.missingInformation||[],contextRefs:result.contextRefs||[]}})
          if(next.proposal)setStructured({requestId:handle.requestId,proposal:result.proposal,modelRoute:result.modelRoute,generatedAt:result.generatedAt,contextRefs:result.contextRefs||[],contextEvidence:result.contextEvidence||[],selectedContexts:[...allowedContextRefs],taskRefs:[...taskRefs]});request.current=null;setRecovery(null)
        }else if(response.error?.code==='DRAFT_OUTCOME_UNKNOWN'){
          transition({type:'REJECT',requestId:handle.requestId,contextKey:handle.key,revision:handle.revision,error:{code:'DRAFT_OUTCOME_UNKNOWN',message:'上次请求结果未知，原稿已保留；不会自动重复生成。你可以明确发起一份新草稿。'}});request.current=null;setRecovery(null)
        }else if(['failed','cancelled','stale'].includes(response.state)){transition({type:'REJECT',requestId:handle.requestId,contextKey:handle.key,revision:handle.revision,error:response.error||{message:'本次草稿已取消或过期'}});request.current=null;setRecovery(null)}
      }catch(error){if(error.code&&alive.current&&request.current===handle){transition({type:'REJECT',requestId:handle.requestId,contextKey:handle.key,revision:handle.revision,error:{code:error.code,message:error.message}});request.current=null;setRecovery(null)}}
    }
    const renderedProposalEdit=proposalEdit.current
    function apply(){
      if(renderedProposalEdit!==proposalEdit.current||!alive.current||!current.current.active||current.current.key!==key||current.current.value!==value||state.current.text!==value||state.current.contextKey!==key||!state.current.proposal||state.current.proposal!==editor.proposal||structured?.requestId!==state.current.proposal.requestId||proposalError)return
      setPrevious(value);const next=transition({type:'APPLY'});applying.current=next.text;const projected=onApply?.(next.text,structured.proposal);if(typeof projected==='string')applying.current=projected
      const provenance={draftRequestId:structured.requestId,kind,modelRoute:structured.modelRoute,generatedAt:structured.generatedAt,adoptedAt:new Date().toISOString(),workspaceId,contextKey:key,contextRefs:structured.contextRefs||[]};setAdoption(provenance);onAdoption?.(provenance,applying.current);try{const storage=globalThis.localStorage;if(storage){const raw=JSON.stringify({metadata:provenance,value:applying.current}),name='dsh-agent-team.ai-adopted-context.v1:'+key;storage.setItem(name,raw);storage.setItem('dsh-agent-team.ai-adoption.v1:'+provenance.draftRequestId,JSON.stringify(provenance));if(storage.getItem(name)!==raw)throw Error('readback')}}catch{setFeedback('采用来源无法持久保存；请复制来源详情。')}setHighlight('adopted');setStructured(null)
    }
    function undo(){if(!alive.current||!current.current.active||current.current.key!==key||current.current.value!==value||previous===null||!state.current.history.length||state.current.text!==value||state.current.contextKey!==key)return;transition({type:'UNDO'});applying.current=previous;onApply?.(previous,null);setPrevious(null);setAdoption(null);onAdoption?.(null);try{globalThis.localStorage?.setItem('dsh-agent-team.ai-adopted-context.v1:'+key,'null')}catch{}setHighlight('undone')}
    const fieldReason=(type,index)=>referenceFields.find(field=>field.path==='/'+type+'/'+index)?.code;
    const routeText=route=>typeof route==='string'?route:route?`${route.provider||''} / ${route.model||''}`:'待核实'
    return h('section',{'aria-label':'AI草稿助手',className:'atw-card atw-draft-editor atw-form-section','data-highlight':highlight},
      h('h3',null,kind==='task'?'AI整理任务':kind==='role-prompt'?'AI角色提示词':'AI辅助指挥消息'),
      h('p',{className:'atw-muted atw-help'},cap?.available?`能力探测路线：${routeText(cap.modelRoute)}`:cap?'AI生成尚未接入：'+cap.reason:'正在检查模型能力…'),
      h('p',{className:'atw-muted atw-help'},'只生成可编辑草稿；采用后仍需单独保存或发送。'),
      kind==='command-message'?h('label',{className:'atw-field'},'消息用途',h('select',{'aria-label':'草稿消息用途',value:intent,onChange:e=>{invalidate({type:'EDIT',text:value});setIntent(e.target.value)}},...['dispatch','follow-up','rework','handover'].map((v,i)=>h('option',{value:v,key:v},['下发','催办','返修','交接'][i])))):null,
      kind==='role-prompt'?h('label',{className:'atw-field'},'项目角色',h('select',{'aria-label':'草稿项目角色',value:roleKey,onChange:e=>{invalidate({type:'EDIT',text:value});setRoleKey(e.target.value)}},h('option',{value:''},'选择真实项目角色'),...roleOptions.map(row=>{const id=roleId(row);return h('option',{value:id,key:id},typeof row==='string'?row:row.label||row.name||id)})),!roleOptions.length?h('small',null,profile.error||'未读取到项目角色模板，请先配置项目模板；不自动创建角色。'):null):null,
      h('details',{className:'atw-disclosure','aria-label':'AI草稿上下文选择'},h('summary',null,'显式选择本项目参考对象（默认不发送）'),h('button',{type:'button',disabled:loadingRefs||!active,onClick:loadReferences},loadingRefs?'正在读取引用…':'读取可选上下文'),...references.tasks.map(row=>{const id=JSON.stringify(row);return h('label',{key:id,className:'atw-field'},h('input',{type:'checkbox','aria-label':'任务引用 '+row.taskId,checked:taskRefs.some(ref=>JSON.stringify(ref)===id),onChange:e=>{invalidate({type:'EDIT',text:value});setTaskRefs(old=>e.target.checked?[...old,row]:old.filter(ref=>JSON.stringify(ref)!==id))}}),'任务 · '+row.taskId+' · '+row.missionId,fieldReason('taskRefs',taskRefs.findIndex(ref=>stable(ref)===stable(row)))?h('small',{role:'alert'},fieldReason('taskRefs',taskRefs.findIndex(ref=>stable(ref)===stable(row)))):null)}),...references.contexts.map(row=>h('label',{key:row.locator,className:'atw-field'},h('input',{type:'checkbox','aria-label':'上下文引用 '+row.locator,checked:allowedContextRefs.includes(row.locator),disabled:!!row.reason,onChange:e=>{invalidate({type:'EDIT',text:value});setContextRefs(old=>e.target.checked?[...old,row.locator]:old.filter(x=>x!==row.locator))}}),row.locator,row.reason?h('small',{role:'status'},row.reason):null,fieldReason('allowedContextRefs',allowedContextRefs.indexOf(row.locator))?h('small',{role:'alert'},fieldReason('allowedContextRefs',allowedContextRefs.indexOf(row.locator))):null)),h('p',null,'只读取你勾选的本项目来源。来源缺失或拒绝会原样说明；不收集全局会话历史。'),referenceError?h('p',{role:'alert'},referenceError):null),
      h('label',{className:'atw-field'},'补充要求（仅发送当前输入）',h('textarea',{'aria-label':'AI草稿补充要求',value:instruction,maxLength:12000,onChange:e=>{invalidate({type:'EDIT',text:value});setInstruction(e.target.value)}})),
      h('div',{className:'atw-row atw-actions'},h('button',{className:'atw-primary',type:'button',disabled:!active||!cap?.available||!!editor.pending||(kind==='role-prompt'&&!roleOptions.some(row=>roleId(row)===roleKey)),onClick:generate},editor.pending?'正在生成…':'生成草稿'),
        editor.pending?h('button',{type:'button',onClick:()=>invalidate({type:'CANCEL'})},'取消生成'):null,
        h('button',{type:'button',disabled:previous===null&&(!editor.proposal||!!proposalError),onClick:previous!==null?undo:apply},previous!==null?'撤销采用':'采用到表单')),
      recovery?h('div',{role:'status'},'生成回执未确认；仅查证原请求，不重复生成。',h('button',{type:'button',onClick:queryStatus},'查证生成')):null,
      editor.error?h('p',{role:'alert'},editor.error.code+'：'+editor.error.message):null,
      ...referenceFields.map((field,index)=>h('p',{key:'ref-error-'+index,role:'alert'},(field.ref||field.path||'引用')+' · '+field.code)),
      feedback?h('p',{role:'status','aria-live':'polite'},feedback):null,
      adoption?h('div',null,h('p',{className:'atw-muted atw-help'},`已采用到本地表单 · 生成模型：${routeText(adoption.modelRoute)} · ${adoption.draftRequestId} · ${adoption.adoptedAt}`+(adoption.targetOperationId?'；已关联业务请求 '+adoption.targetOperationId:'；尚未保存或发送。')),h('details',{className:'atw-disclosure'},h('summary',null,'生成来源与采用关联'),h('pre',{className:'atw-technical'},JSON.stringify(adoption,null,2)))):null,
      editor.proposal?h('div',null,h('h4',null,'草稿预览'),h('p',{role:'status','aria-live':'polite'},'有 AI 草稿待处理；人工输入未被自动改写。'),draftFieldDiff(h,kind==='command-message'?{body:value}:kind==='task'?(()=>{try{const before=JSON.parse(value);return {title:before.title,goal:before.goal,scope:before.scope,team:before.team,role:before.role,acceptanceCriteria:(before.acceptance||'').split(' | ').filter(Boolean),dependsOnCandidates:(before.depends||'').split(',').filter(Boolean).map(taskId=>({taskRef:{taskId}}))}}catch{return value}})():value,structured?.proposal),h('pre',{style:{whiteSpace:'pre-wrap'}},editor.proposal.text),
        h('details',{className:'atw-disclosure'},h('summary',null,'编辑候选 JSON（仅本地）'),h('label',{className:'atw-field'},'编辑候选 JSON（仅本地）',h('textarea',{'aria-label':'编辑AI候选草稿','aria-invalid':!!proposalError,'aria-describedby':proposalError?errorId.current:undefined,value:proposalText,onChange:e=>{proposalEdit.current++;setProposalText(e.target.value);if(!alive.current||!current.current.active||current.current.key!==key||state.current.proposal!==editor.proposal)return;try{const next=JSON.parse(e.target.value);validateEditedProposal(kind,next,structured?.taskRefs||[],structured?.contextRefs||[],roleKey);setStructured(old=>({...old,proposal:next}));const proposal={...state.current.proposal,text:kind==='command-message'?next.body:JSON.stringify(next,null,2)};state.current={...state.current,proposal};setEditor(state.current);setProposalError('')}catch(error){setProposalError(error.message+'；请修正后采用。')}}}))),proposalError?h('p',{id:errorId.current,role:'alert'},proposalError):null,
        h('p',{className:'atw-muted atw-help'},`本次生成模型：${routeText(structured?.modelRoute)}`),
        h('p',null,'生成时间：'+(structured?.generatedAt||'未提供')+' · 实际引用 '+editor.proposal.contextRefs.length+' 项'),
        h('details',{className:'atw-disclosure'},h('summary',null,'本次实际发送上下文（服务审计回显）'),...editor.proposal.contextRefs.map(ref=>h('p',{key:ref},ref)),structured?.contextEvidence?.length?h('pre',{className:'atw-technical'},JSON.stringify(structured.contextEvidence,null,2)):null,...(structured?.selectedContexts||[]).filter(ref=>!editor.proposal.contextRefs.includes(ref)).map(ref=>h('p',{key:ref,role:'alert'},ref+' · 服务端未确认发送，请核对拒绝原因'))),
        kind==='command-message'&&structured?.proposal.expectedOutcome?h('p',null,`预期结果：${structured.proposal.expectedOutcome}`):null,
        ...editor.proposal.contextRefs.map((s,i)=>h('p',{key:`ref-${i}`,className:'atw-muted atw-help'},`上下文：${s}`)),
        ...editor.proposal.missingInformation.map((s,i)=>h('p',{key:i},`待补充：${s}`)),h('div',{className:'atw-row atw-actions'},h('button',{type:'button',onClick:()=>{transition({type:'DISCARD'});setStructured(null)}},'放弃草稿'))):null)
  }

  function RolePromptForm({workspaceId,active=true,missionScope}) {
    const [open,setOpen]=useState(false),[org,setOrg]=useState(null),[role,setRole]=useState(''),[form,setForm]=useState(null),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[journal,setJournal]=useState(null),[provenance,setProvenance]=useState(null);
    const alive=useRef(true),flight=useRef(false),epoch=useRef(0),current=useRef({workspaceId,active,open});current.current={workspaceId,active,open};
    const key='dsh-agent-team.role-prompt.v1:'+workspaceId,journalKey=key+':request',valid=ticket=>alive.current&&epoch.current===ticket&&current.current.workspaceId===workspaceId&&current.current.active&&current.current.open;
    const json=value=>JSON.stringify(value,(_key,row)=>row&&typeof row==='object'&&!Array.isArray(row)?Object.fromEntries(Object.keys(row).sort().map(key=>[key,row[key]])):row),blank=id=>({roleKey:id,responsibilities:[],inputs:[],artifacts:[],reporting:{to:'',cadence:''},constraints:[]});
    const storage=(name,value)=>{if(!globalThis.localStorage?.setItem)throw Error('本地恢复存储不可用，停止角色写入');const raw=json(value);globalThis.localStorage.setItem(name,raw);if(globalThis.localStorage.getItem(name)!==raw)throw Error('本地恢复记录写入失败，停止角色写入')};
    async function read(){const data=await api({action:'org',workspaceId});if(data.workspaceId!==workspaceId||data.error||data.errors?.length||!data.org?.project?.profile?.roles)throw Error('角色来源不可读取；请刷新后再写入');return data.org.project;}
    async function refresh(){const ticket=epoch.current;setBusy(true);setError('');try{const next=await read();if(valid(ticket))setOrg(next)}catch(e){if(valid(ticket))setError(e.message)}finally{if(valid(ticket))setBusy(false)}}
    useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++}},[]);
    useEffect(()=>{const ticket=++epoch.current;if(!active||!open)return;setOrg(null);setRole('');setForm(null);setProvenance(null);setAck(false);read().then(next=>{if(valid(ticket))setOrg(next)}).catch(e=>{if(valid(ticket))setError(e.message)});try{const raw=JSON.parse(globalThis.localStorage?.getItem(journalKey)||'null');if(raw&&(raw.payload?.workspaceId!==workspaceId||raw.payload?.action!=='org-profile'||!raw.payload?.requestId||raw.payload.confirmed!==true||typeof raw.role!=='string'||json(raw.prompt)!==json(raw.payload.rolePrompts?.[raw.role])||raw.prompt?.roleKey!==raw.role))throw Error('角色原请求记录损坏，停止写入并保留原记录');setJournal(raw)}catch(e){setError(e.message);setJournal({corrupt:true})}return()=>{epoch.current++}},[workspaceId,active,open]);
    const change=patch=>{const {provenance:_old,...content}=form||{};const next={...content,...patch};delete next.provenance;setForm(next);setAck(false);setProvenance(null);try{const saved=JSON.parse(globalThis.localStorage?.getItem(key)||'{}');storage(key,{...saved,[role]:next})}catch(e){setError(e.message)}};
    function choose(id){setRole(id);setAck(false);setProvenance(null);try{const saved=JSON.parse(globalThis.localStorage?.getItem(key)||'{}');setForm(saved[id]||org?.rolePrompts?.[id]||blank(id))}catch(e){setError(e.message);setForm(blank(id))}}
    const knownRejection=new Set(['ROLE_PROMPT_INVALID','ROLE_PROMPT_TOO_LARGE','TARGET_OPERATION_MISMATCH','INVALID_FIELD','UNKNOWN_FIELD','CONFIRM_REQUIRED']);
    async function send(work,ticket){let result;try{result=await api(work.payload)}catch(error){if(valid(ticket)&&knownRejection.has(error.code)){const rejected={...work,rejected:true};storage(journalKey,rejected);setJournal(rejected)}throw error;}if(!valid(ticket))return;const actual=result.org?.project;if(result.workspaceId!==workspaceId||result.requestId!==work.payload.requestId||json(actual?.rolePrompts?.[work.role])!==json(work.prompt))throw Error('角色保存回执未包含相同提示词；保留原请求查证，不宣称保存成功');if(work.provenance){const linked=recordDraftOperation(work.provenance,work.payload.requestId,'org-profile returned');setProvenance(linked)}storage(journalKey,null);setJournal(null);setOrg(actual);setAck(false);setNotice('角色提示词已按正常 org-profile 保存。')}
    async function save(event){event.preventDefault();if(flight.current||busy||!ack||journal||!form||!role||!Object.hasOwn(org||{},'rolePrompts'))return;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;try{const fresh=await read();if(!valid(ticket))return;if(json(fresh.profile)!==json(org.profile)||json(fresh.rolePrompts)!==json(org.rolePrompts)){setOrg(fresh);setAck(false);throw Error('组织角色内容已变化，请重新核对；草稿已保留，未发送写请求')}const requestId=globalThis.crypto?.randomUUID?.();if(!requestId)throw Error('请求标识不可用，停止写入');const savedSource=provenance?Object.fromEntries(['draftRequestId','kind','modelRoute','generatedAt','adoptedAt'].map(key=>[key,provenance[key]])):null;const prompt={...form,...(savedSource?{provenance:{...savedSource,targetOperationId:requestId}}:{})};const payload={action:'org-profile',workspaceId,requestId,profileId:fresh.profile.id,roles:fresh.profile.roles,rolePrompts:{[role]:prompt},confirmed:true};const work={payload,role,prompt,provenance};storage(journalKey,work);setJournal(work);await send(work,ticket)}catch(e){if(valid(ticket))setError((e.code?e.code+'：':'')+e.message+'；人工表单已保留。')}finally{flight.current=false;if(valid(ticket))setBusy(false)}}
    async function correct(){if(busy||!journal?.rejected)return;const ticket=epoch.current;setBusy(true);try{const next=await read();if(!valid(ticket))return;storage(journalKey,null);setJournal(null);setOrg(next);setAck(false);setError('');setNotice('已重新读取组织配置；请修改人工稿并重新确认保存。')}catch(error){if(valid(ticket))setError(error.message)}finally{if(valid(ticket))setBusy(false)}}
    async function retry(){if(flight.current||!journal?.payload)return;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;try{await send(journal,ticket)}catch(e){if(valid(ticket))setError(e.message+'；仅保留原请求，不自动发送新请求。')}finally{flight.current=false;if(valid(ticket))setBusy(false)}}
    return h('details',{className:'atw-disclosure',onToggle:e=>setOpen(e.currentTarget.open)},h('summary',null,'组织角色提示词编辑'),open?h('section',{'aria-label':'组织角色提示词编辑'},h('button',{type:'button',disabled:busy,onClick:refresh},'重新读取角色配置'),h('label',{className:'atw-field'},'编辑项目角色',h('select',{'aria-label':'编辑项目角色',value:role,disabled:busy||!!journal,onChange:e=>choose(e.target.value)},h('option',{value:''},'选择当前组织角色'),...(org?.profile?.roles||[]).map(row=>h('option',{key:row.key,value:row.key},row.label||row.key)))),form?h('form',{className:'atw-form-section',onSubmit:save},h(DraftAssistant,{workspaceId,kind:'role-prompt',contextKey:'role:'+role,value:json(form),onApply:(text,proposal)=>{const next=proposal?draftFieldProjection('role-prompt',proposal,form):JSON.parse(text);change(next);return json(next)},onAdoption:setProvenance,active:active&&!busy&&!journal,missionScope,roles:(org?.profile?.roles||[]).filter(row=>row.key===role),selectedRole:role}),...['responsibilities','inputs','artifacts','constraints'].map(name=>h('label',{key:name,className:'atw-field'},({responsibilities:'职责',inputs:'输入',artifacts:'交付产物',constraints:'约束'})[name],h('textarea',{'aria-label':'角色 '+name,value:(form[name]||[]).join('\n'),disabled:busy||!!journal,onChange:e=>change({[name]:e.target.value.split('\n')})}))),...['to','cadence'].map(name=>h('label',{key:name,className:'atw-field'},name==='to'?'汇报对象':'汇报频率',h('input',{'aria-label':'角色 reporting.'+name,value:form.reporting?.[name]||'',disabled:busy||!!journal,onChange:e=>change({reporting:{...form.reporting,[name]:e.target.value}})}))),h('label',null,h('input',{type:'checkbox','aria-label':'确认保存角色提示词',checked:ack,disabled:busy||!!journal,onChange:e=>setAck(e.target.checked)}),'已核对角色内容，单独保存组织配置'),h('button',{className:'atw-primary',type:'submit',disabled:busy||!ack||!!journal||!Object.hasOwn(org||{},'rolePrompts')},'保存角色提示词')):null,!Object.hasOwn(org||{},'rolePrompts')?h('p',{role:'status'},'当前服务尚未确认支持角色提示词保存；人工草稿可编辑，保存暂不可用。'):null,journal?.payload?h('div',null,h('p',{className:'atw-id'},'原角色请求：'+journal.payload.requestId),h('button',{type:'button',disabled:busy,onClick:retry},'按原请求查证角色保存'),journal.rejected?h('button',{type:'button',disabled:busy,onClick:correct},'重新核对并修改角色稿'):null):null,error?h('p',{role:'alert'},error):null,notice?h('p',{role:'status'},notice):null,provenance?h('details',{className:'atw-disclosure'},h('summary',null,'角色生成来源与采用关联'),h('pre',{className:'atw-technical'},JSON.stringify(provenance,null,2))):null):null);
  }
  return {DraftAssistant,RolePromptForm};
}
