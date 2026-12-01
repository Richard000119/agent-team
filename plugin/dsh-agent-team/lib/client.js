window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{
// Pure editing state only: no model, persistence, task or delivery operations.
// Request IDs are unique for the lifetime of this editor, including cancellation
// and context changes. Reusing an ID is a no-op, not a new generation request.
function createDraftEditor({contextKey,text=''}={}){
  if(!validId(contextKey))throw new TypeError('contextKey must be a nonempty string')
  if(typeof text!=='string')throw new TypeError('text must be a string')
  return {contextKey,text,revision:0,pending:null,proposal:null,history:[],error:null,usedRequestIds:[]}
}

function reduceDraftEditor(state,event){
  if(!event||typeof event!=='object')return state
  switch(event.type){
    case 'EDIT':
      if(typeof event.text!=='string')return state
      return {...state,text:event.text,revision:state.revision+1,pending:null,proposal:null,history:[],error:null}
    case 'CONTEXT':
      if(!validId(event.contextKey)||typeof event.text!=='string')return state
      // Keep the revision and ID ledger monotonic even when returning to an
      // earlier context. Old responses must never become current again.
      return {...state,contextKey:event.contextKey,text:event.text,revision:state.revision+1,pending:null,proposal:null,history:[],error:null}
    case 'REQUEST':
      if(!validId(event.requestId)||state.usedRequestIds.includes(event.requestId))return state
      return {...state,pending:{requestId:event.requestId,contextKey:state.contextKey,revision:state.revision},proposal:null,error:null,usedRequestIds:[...state.usedRequestIds,event.requestId]}
    case 'RESOLVE': {
      if(!matches(state,event))return state
      const proposal=copyProposal(event.proposal)
      if(!proposal)return {...state,pending:null,proposal:null,error:{code:'INVALID_PROPOSAL',message:'Draft response must contain text and string-list metadata'}}
      return {...state,pending:null,proposal:{...proposal,requestId:event.requestId,contextKey:event.contextKey,revision:event.revision},error:null}
    }
    case 'REJECT':
      if(!matches(state,event))return state
      return {...state,pending:null,proposal:null,error:copyError(event.error)}
    case 'CANCEL':
      return {...state,pending:null,proposal:null,error:null}
    case 'APPLY':
      if(!state.proposal||state.proposal.contextKey!==state.contextKey||state.proposal.revision!==state.revision)return state
      return {...state,text:state.proposal.text,revision:state.revision+1,pending:null,proposal:null,history:[...state.history,state.text],error:null}
    case 'DISCARD':
      return {...state,proposal:null,error:null}
    case 'UNDO':
      if(!state.history.length)return state
      return {...state,text:state.history[state.history.length-1],revision:state.revision+1,pending:null,proposal:null,history:state.history.slice(0,-1),error:null}
    default:
      return state
  }
}

function validId(value){return typeof value==='string'&&value.trim().length>0}

function matches(state,event){
  return !!state.pending&&event.requestId===state.pending.requestId&&event.contextKey===state.contextKey&&event.contextKey===state.pending.contextKey&&event.revision===state.revision&&event.revision===state.pending.revision
}

function copyProposal(proposal){
  if(!proposal||typeof proposal!=='object'||typeof proposal.text!=='string')return null
  const missingInformation=proposal.missingInformation??[]
  const contextRefs=proposal.contextRefs??[]
  if(!Array.isArray(missingInformation)||!missingInformation.every(value=>typeof value==='string'))return null
  if(!Array.isArray(contextRefs)||!contextRefs.every(value=>typeof value==='string'))return null
  return {text:proposal.text,missingInformation:[...missingInformation],contextRefs:[...contextRefs]}
}

function copyError(error){
  return {
    code:typeof error?.code==='string'?error.code:'DRAFT_FAILED',
    message:typeof error==='string'?error:typeof error?.message==='string'?error.message:'Draft generation failed',
  }
}

// Reusable local-only proposal preview shared by task, role and message forms.
// Only local recovery metadata is persisted here; business operations stay explicit.
function draftFieldDiff(h, current, proposal, labels = {}) {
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

function draftFieldProjection(kind, proposal, current = {}) {
  if(kind==='command-message')return {...current,body:proposal?.body??current.body??''}; // target is deliberately untouched
  if(kind==='role-prompt')return {...current,...(proposal||{})};
  return {...current,...(proposal||{}),id:current.id}; // human task ID is immutable through adoption
}

function draftContextOptions(snapshot, workspaceId, scope) {
  if(!snapshot?.binding?.workspaceKey||snapshot.binding.registryWorkspaceId!==workspaceId||snapshot.stale||snapshot.partial||snapshot.errors?.length)return {tasks:[],contexts:[]};
  const missions=(snapshot.missions||[]).filter(m=>m.identityStatus==='registered'&&m.missionIdentity?.missionId&&m.missionIdentity.generation&&(!scope?.missionId||m.missionIdentity.missionId===scope.missionId));
  const tasks=missions.flatMap(m=>(m.taskIdentities||[]).filter(t=>t.identityStatus==='registered'&&t.entityId&&t.generation&&t.rawTaskId&&m.legacy?.tasks?.filter(row=>row.id===t.rawTaskId).length===1&&m.taskIdentities.filter(row=>row.rawTaskId===t.rawTaskId).length===1).map(t=>({workspaceId,workspaceKey:snapshot.binding.workspaceKey,missionId:m.missionIdentity.missionId,missionGeneration:m.missionIdentity.generation,taskEntityId:t.entityId,taskGeneration:t.generation,taskId:t.rawTaskId,...(m.slug?{legacySlug:m.slug}:{}),...(scope?.projectId?{projectId:scope.projectId}:{})})));
  const allowed=locator=>typeof locator==='string'&&/^(projects\/[\w-]+\/[^:]+|teams\/teams\.yaml|manual:(goal|stack|architecture|development|execution|plan|knownIssues)|draft:[0-9a-f-]{36}(\/background)?)$/i.test(locator)&&!/[\\\0#]/.test(locator)&&!locator.split('/').some(p=>p===''||p==='..'||p==='.')&&!/(^|\/)(\.env[^/]*|[^/]*(credential|secret)[^/]*|id_rsa|[^/]*\.key)$/i.test(locator);
  const manual=snapshot.manual?.context||{},manualSources=['goal','stack','architecture','development','execution','plan','knownIssues'].filter(field=>Object.hasOwn(manual,field)).map(field=>({locator:'manual:'+field,text:manual[field]}));
  const sources=[...missions.flatMap(m=>Object.values(m.sources||{})),snapshot.teams?.source,...manualSources].filter(Boolean);
  const contexts=sources.map(row=>({locator:row.locator,reason:!allowed(row.locator)?'CONTEXT_REF_FORBIDDEN：来源不在允许范围':row.error||row.missingReason||row.exists===false?'来源不可读取或缺失':row.locator.startsWith('manual:')&&(!snapshot.manual?.source?.sha256||typeof row.text!=='string'||!row.text.trim())?'手工背景缺少可核验来源或正文':''})).filter(row=>typeof row.locator==='string');
  return {tasks,contexts:[...new Map(contexts.map(row=>[row.locator,row])).values()]};
}

function recordDraftOperation(adoption, targetOperationId, state) {
  if(!adoption?.draftRequestId||!targetOperationId)return null;
  const next={...adoption,targetOperationId,operationState:state||'returned'};
  if(!globalThis.localStorage?.setItem)throw Error('本地采用关联存储不可用；请保留业务回执与草稿来源。');
  const key='dsh-agent-team.ai-adoption.v1:'+adoption.draftRequestId,value=JSON.stringify(next);
  globalThis.localStorage.setItem(key,value);if(globalThis.localStorage.getItem(key)!==value)throw Error('采用关联无法读回；业务结果请以原请求查证。');
  return next;
}

function createDraftWorkbench(React,{api,draftApi,createDraftEditor,reduceDraftEditor}) {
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

// Pure preview shared by the role form and every entry into it. A missing
// snapshot stays unavailable: the client must never infer an empty slot.
function roleBindingPreview({workspaceId,slot,bindings = [],slotRevisions}) {
  const key = `${slot}:${slot === 'overall-commander' ? '*' : workspaceId}`
  const revision = slotRevisions?.[key]
  return {
    key,
    revision: Number.isSafeInteger(revision) && revision >= 0 ? revision : null,
    current: bindings.find(row => row.slot === slot && (slot === 'overall-commander' || row.workspaceId === workspaceId)) ?? null,
  }
}

function rootOperationUncertain(work) {
  return !!work && (!work.operation || ['reserved','dispatching','unknown'].includes(work.operation.state))
}

// The control-root store can lose an operation record while the browser still holds the
// local intent (plugin-state reset, reinstall, wiped roots.sqlite3). An `unknown` local
// record then blocks every later create/bind, and both recovery buttons dead-end with
// 404: `session-root-inspect` and `session-root-abandon` cannot find the operation either.
// A 404 is a conclusive answer — the server provably has no such attempt — so the record
// is rewritten as resolved-with-not-found instead of staying "uncertain" forever. The
// operation id and any requested session id are preserved for tracing, and nothing is
// retried or recreated.
function missingOperationRecord(work, { at = new Date().toISOString() } = {}) {
  const previous = work?.operation && typeof work.operation === 'object' ? work.operation : {}
  const operationId = work?.operationId ?? previous.operationId ?? null
  return {
    ...(work && typeof work === 'object' ? work : {}),
    ...(operationId ? { operationId } : {}),
    checked: true,
    serverRecord: 'not-found',
    checkedAt: at,
    operation: {
      ...previous,
      ...(operationId ? { operationId } : {}),
      state: 'rejected',
      resolvedBy: 'server-not-found',
      error: {
        code: 'OPERATION_NOT_FOUND',
        message: '服务端没有这条操作记录（可能已随插件状态重置清空）；按未提交处理：不重建会话，也不再重试。',
      },
    },
  }
}

function roleCandidatePending({rootWork,bindWork,bindings = []}) {
  const receipt = rootWork?.creationReceipt || rootWork
  if (receipt?.input?.mode !== 'new' || receipt.operation?.state !== 'created') return false
  const sessionId = receipt?.operation?.sessionId || receipt?.sessionId
  if (!sessionId) return false
  return !bindings.some(row => row.sessionId === sessionId)
    && bindWork?.operation?.binding?.sessionId !== sessionId
}

function bindingReceiptMatches({receipt,input,workspaceId,slot,candidate,bindings=[],bindingsFresh=false}) {
  if(!bindingsFresh||!receipt||!input||!candidate)return false
  if(input.workspaceId!==workspaceId||input.slot!==slot||input.sessionId!==candidate||!Number.isSafeInteger(input.expectedRevision))return false
  if(receipt.workspaceId!==workspaceId||receipt.slot!==slot||receipt.sessionId!==candidate||!receipt.bindingId||!Number.isSafeInteger(receipt.revision)||receipt.revision<=input.expectedRevision)return false
  return bindings.some(row=>row.bindingId===receipt.bindingId&&row.workspaceId===workspaceId&&row.slot===slot&&row.sessionId===candidate&&row.revision===receipt.revision)
}

function renderRoleBindingForm({
  h,React,busy,workspaceId,workspaceLabel,workspaceOptions=[],hiddenWorkspaceCount=0,workspaceDisabledNotice='',onSelectWorkspace=null,capability,slot,setSlot,previous,expectedRevision,
  mode,setMode,uncertain,rootWork,rootRows,sessionId,setSessionId,title,setTitle,catalogError,
  providerOptions,provider,chooseProvider,modelOptions,model,chooseModel,effortOptions,effort,
  setEffort,catalog,catalogGroups,selectionAck,setSelectionAck,canEnsure,onEnsure,bindWork,
  candidate,bindAck,setBindAck,bindingsFresh,onBind,canOpenConversation,openConversation,button,
  pendingCandidate,onInspectEnsure,onInspectBind,onAbandonEnsure,onAbandonBind,ensureBlocked='',bindBlocked='',label,
  candidateModelState,repairEligible,repairWork,canRepair,onCheckModel,onRepairModel,onInspectRepair,modelObservation,ensureError='',bindError='',rootError='',rootErrorSection='service',
  flowStep='choose',setFlowStep=()=>{},section='binding',completionValid=false,onOpenMessages=()=>{},
}) {
  const details=(title,...children)=>h('details',{className:'atw-disclosure'},h('summary',null,title),...children)
  const card=(heading,...children)=>h('section',{className:'atw-manager-pane atw-form-section'},h('h3',null,heading),...children)
  const field=(label,value,onChange,options={})=>h('label',{className:'atw-field'},h('span',null,label),h('input',{value,'aria-label':label,disabled:busy,onChange:event=>onChange(event.target.value),...options}))
  const selectField=(label,value,onChange,options,placeholder)=>h('label',{className:'atw-field'},h('span',null,label),h('select',{'aria-label':label,value,disabled:busy||!options.length,onChange:event=>onChange(event.target.value)},placeholder?h('option',{value:''},placeholder):null,...options.map(option=>h('option',{key:option.value,value:option.value},option.label))))
  const rootReceipt=rootWork?.operation
  const candidateLabel=candidate?rootRows.find(row=>row.id===candidate)?.label||'已核对的普通会话':'先返回第一步核对或创建'
  const recoverableSessionId=rootReceipt?.sessionId||rootWork?.sessionId||rootReceipt?.requestedSessionId
  const canReuseReceipt=rootReceipt?.error?.code==='ABANDONED_BY_OPERATOR'&&recoverableSessionId
  const previousDescription=previous?`现任：${label(previous)} · 工作区 ${workspaceLabel(previous.workspaceId)} · 版本 ${expectedRevision??'待刷新'}`:expectedRevision===0?'该角色当前没有绑定。':'角色版本尚未确认，请刷新持久绑定。'
  const modelOptionsCount=catalogGroups.reduce((total,group)=>total+(group.models||[]).length,0)
  const modelFields=()=>h(React.Fragment,null,catalogError?h('p',{role:'alert',className:'atw-error'},catalogError):null,
    selectField('提供商',provider,chooseProvider,providerOptions,catalog?'请选择提供商':'目录不可用'),
    selectField('模型',model,chooseModel,modelOptions,!provider?'请先选择提供商':'请选择模型'),
    effortOptions.length?selectField('推理强度（可选）',effort,setEffort,effortOptions,'使用默认强度'):null,
    catalog?h('p',{className:'atw-muted atw-help'},`目录 ${catalogGroups.length} 个提供商 · ${modelOptionsCount} 个模型`):null,
    h('label',null,h('input',{type:'checkbox',checked:selectionAck,disabled:busy,onChange:event=>setSelectionAck(event.target.checked)}),' 我明确选择此模型，并知悉宿主 selectModel 会在后台修改全局默认模型。'))

  // Recovery stays mounted regardless of the selected flow step or section. This
  // keeps original operation IDs, model repair, and query-only controls reachable.
  // Capability gaps and the ordinary "choose/verify a session first" gate are
  // instructions for the current step, not recovery work. Keep the recovery
  // panel for an actual operation/candidate/model item that needs attention.
  const rootNeedsRecovery=!!rootWork&&(!!uncertain(rootWork)||!!rootReceipt?.error||!!canReuseReceipt)
  const bindNeedsRecovery=!!bindWork&&(!!uncertain(bindWork)||!!bindWork.operation?.error||!!bindWork.operation?.binding&&!completionValid)
  const repairNeedsRecovery=!!repairWork&&(!!uncertain(repairWork)||!!repairWork.operation?.error)
  const hasRecovery=rootNeedsRecovery||bindNeedsRecovery||repairNeedsRecovery||!!pendingCandidate||!!candidate&&candidateModelState!=='ready'||!!(rootError&&['ensure','bind'].includes(rootErrorSection))
  const recovery=hasRecovery?card('待处理操作与查证',
    rootError&&['ensure','bind'].includes(rootErrorSection)?h('p',{role:'alert',className:'atw-error'},rootError):null,
    rootWork?h('details',{className:'atw-disclosure','aria-label':'会话核对与恢复',open:!!uncertain(rootWork)},h('summary',null,'会话核对 · '+(rootReceipt?.state||'结果未知')),
      h('p',null,`原请求 ${rootWork.operationId||'编号缺失'} · ${recoverableSessionId||'会话 ID 待确认'} · 模型 ${rootReceipt?.modelState||'未确认'}`),
      canReuseReceipt?button('填入原会话 ID',()=>{setMode('existing');setSessionId(recoverableSessionId);setSelectionAck(false);setFlowStep('choose')},busy||!capability?.roots?.inspect):null,
      button('查证会话操作',onInspectEnsure,!rootWork.operationId||!capability?.roots?.inspect),
      uncertain(rootWork)?h(React.Fragment,null,h('p',{className:'atw-muted atw-help'},rootReceipt?.state==='unknown'?'作废只结束原请求记录，宿主会话可能仍存在；之后可用原 ID 核对。':'请先查证原请求，结果未知后才可作废。'),
        button('放弃未完成操作',onAbandonEnsure,!rootWork.operationId||rootReceipt?.state!=='unknown'||busy)):null):null,
    candidate?h('details',{className:'atw-disclosure',open:candidateModelState!=='ready','aria-label':'候选模型核对与修复'},h('summary',null,'原会话模型 · '+(candidateModelState||'未确认')),
      h('p',null,`候选模型：${candidateModelState||'未确认'}；模型重核只读，不改变宿主默认。`),
      button('模型重核（不选模）',onCheckModel,!capability?.roots?.inspect),
      repairEligible?h(React.Fragment,null,h('p',null,'修复仅作用于原创建成功的会话，不重建。请先重核，再单独选择模型；选择会修改宿主全局默认。'),modelFields(),
        button('选择模型修复原会话',onRepairModel,!canRepair||!capability?.roots?.create||!selectionAck||!provider.trim()||!model.trim())):h('p',null,'已有普通会话保留原模型；此处不会自动选模。'),
      repairWork?h('div',null,h('p',{className:'atw-id'},`模型修复原请求 ${repairWork.operationId||'编号缺失'} · ${repairWork.input?.sessionId||candidate} · ${repairWork.operation?.state||'结果未知'}`),
        repairWork.operation?.error?h('p',{role:'alert'},repairWork.operation.error.code||'模型修复待核对'):null,
        uncertain(repairWork)?h('p',{role:'status'},'修复结果未知；只查证原请求号，不重复提交或重建。'):null,
        button('查证模型修复原请求',onInspectRepair,!repairWork.operationId||!capability?.roots?.inspect)):null,
      modelObservation?h('p',null,`模型重核：${modelObservation.modelState} · ${modelObservation.selection?.provider||'未确认'} / ${modelObservation.selection?.model||'未确认'}`):null):null,
    bindWork?h('details',{className:'atw-disclosure','aria-label':'绑定操作查证',open:!!uncertain(bindWork)},h('summary',null,'角色绑定 · '+(bindWork.operation?.state||'结果未知')),
      h('p',null,`原请求 ${bindWork.operationId||'编号缺失'} · ${bindWork.input?.workspaceId||workspaceLabel(workspaceId)} · ${bindWork.input?.sessionId||'会话未知'}`),
      bindWork.operation?.binding?h('p',null,`回执：${bindWork.operation.binding.slot} · ${bindWork.operation.binding.sessionId} · 版本 ${bindWork.operation.binding.revision}`):null,
      bindWork.operation?.error?h('p',{role:'alert'},bindWork.operation.error.code||'绑定失败，请查证原操作'):null,
      button('查证绑定操作',onInspectBind,!bindWork.operationId||!capability?.roots?.inspect),
      uncertain(bindWork)?button('放弃未完成绑定',onAbandonBind,!bindWork.operationId||bindWork.operation?.state!=='reserved'||busy):null):null,
    pendingCandidate?h('p',{role:'status',className:'atw-muted atw-help'},'已有创建成功的原会话待绑定；不能另建替代会话。'):null):null

  const steps=[['choose','选择角色与会话'],['confirm','核对并确认绑定'],['complete','查看完成回执']]
  const stepper=h('nav',{className:'atw-collab-stepper','aria-label':'指挥角色绑定步骤'},...steps.map(([id,name],index)=>h('button',{key:id,type:'button',className:'atw-collab-step','aria-current':flowStep===id?'step':undefined,
    disabled:busy||id==='confirm'&&!candidate||id==='complete'&&!completionValid,onClick:()=>setFlowStep(id)},h('span',{className:'atw-collab-step-number'},String(index+1)),h('span',null,name))))
  const choose=card('选择角色与会话',
    busy?h('p',{role:'status',className:'atw-muted'},'上一个请求仍在进行，操作按钮已暂时禁用；如无响应，请先重新检测服务并查证原请求。'):null,
    h('p',{className:'atw-scope'},`当前工作区 · ${workspaceLabel(workspaceId)||'未选择'}`),
    onSelectWorkspace&&workspaceOptions.length?h(React.Fragment,null,
      h('label',{className:'atw-field'},h('span',null,'目标工作区'),
        h('select',{'aria-label':'目标工作区',value:workspaceId||'',disabled:busy||workspaceOptions.length<=1,onChange:event=>{const nextId=event.target.value;if(nextId&&nextId!==workspaceId)onSelectWorkspace(nextId)}},
          !workspaceId?h('option',{value:''},'请选择工作区'):null,
          ...workspaceOptions.map(option=>h('option',{key:option.value,value:option.value},option.label)))),
      workspaceDisabledNotice?h('p',{role:'status',className:'atw-banner atw-warning'},workspaceDisabledNotice):null,
      h('p',{className:'atw-muted atw-help'},
        workspaceOptions.length>1
          ? `可直接更换要创建或绑定指挥的工作区；切换后将加载目标工作区的会话、模型与绑定状态${hiddenWorkspaceCount?`（已隐藏 ${hiddenWorkspaceCount} 个未启用协作目录，可在「批量设置」中启用）`:''}。`
          : hiddenWorkspaceCount
            ? `当前仅 1 个已启用协作的工作区；另有 ${hiddenWorkspaceCount} 个未启用目录，可在「批量设置」中启用后再切换。`
            : '当前仅注册了 1 个工作区。')):null,
    h('label',{className:'atw-field'},h('span',null,'绑定角色'),h('select',{'aria-label':'绑定角色',value:slot,disabled:busy||!!uncertain(bindWork),onChange:event=>setSlot(event.target.value)},h('option',{value:'project-commander'},'项目指挥'),h('option',{value:'overall-commander'},'总指挥（可选，全局唯一）'))),
    h('p',{className:'atw-muted atw-help'},slot==='overall-commander'?'总指挥跨工作区唯一；接任会替换现任，且不能撤销已投递指令。':'项目指挥仅作用于当前工作区。'),
    h('p',{className:'atw-status-note'},previousDescription),
    h('div',{className:'atw-row atw-actions'},button('核对已有会话',()=>{setMode('existing');setSelectionAck(false)},!!uncertain(rootWork)),button('新建普通会话',()=>{setMode('new');setSelectionAck(false)},!!uncertain(rootWork)||!canEnsure('new'))),
    h('form',{className:'atw-form-section',onSubmit:onEnsure},h('p',null,`工作区：${workspaceLabel(workspaceId)||'请先选择已登记工作区'}`),
      mode==='existing'?h(React.Fragment,null,details('复用会话说明',h('p',null,'只验证并复用所填根会话，不存在时不会创建。保留原模型；待确认模型仍可绑定，但暂不可下发。')),
        rootRows.length?selectField('从本工作区选择根会话',sessionId,setSessionId,rootRows.map(row=>({value:row.id,label:row.label})),'请选择会话'):null,
        details('通过会话 ID 核对',field('已有普通会话 ID',sessionId,setSessionId)),
        !sessionId.trim()?h('p',{className:'atw-muted atw-help'},rootRows.length?'请选择本工作区的根会话。':'填入现有普通会话 ID 后再核对。'):null)
      :modelFields(),details('显示标题（可选）',field('显示标题（可选）',title,setTitle)),
      h('button',{className:'atw-primary',type:'submit',disabled:busy||!canEnsure(mode)||!workspaceId||!capability?.roots?.inspect||(mode==='new'?!capability?.roots?.create||!selectionAck||!provider.trim()||!model.trim():!sessionId.trim())},mode==='new'?'创建并选择明确模型':'核对并复用（不创建）'),
      ensureBlocked?h('p',{role:'status',className:'atw-muted atw-help'},`新建/核对暂不可用：${ensureBlocked}`):null),
    ensureError?h('p',{role:'alert',className:'atw-error'},ensureError):null,
    candidate?button('继续到绑定核对',()=>setFlowStep('confirm'),false):h('p',{role:'status',className:'atw-muted atw-help'},bindBlocked?`绑定暂不可用：${bindBlocked}`:'核对或创建普通会话后，再查看绑定确认。'))
  const confirm=card('核对并确认绑定',h('p',null,`候选根会话：${candidateLabel}`),
    candidate?details('技术核对',h('p',{className:'atw-id'},`会话 ID：${candidate}`)):null,
    h('p',null,`角色：${slot==='overall-commander'?'总指挥（全局唯一）':'项目指挥'} · 工作区 ${workspaceLabel(workspaceId)} · 模型 ${candidateModelState==='ready'?'就绪':'待设置（仍可绑定，暂不可发送）'}`),
    h('p',null,previous?`当前已绑定：${label(previous)} · 版本 ${expectedRevision??'待刷新'}；保存会替换它`:'该角色当前没有绑定。'),
    h('label',null,h('input',{type:'checkbox',checked:bindAck,disabled:busy||!!uncertain(rootWork)||!!uncertain(bindWork),onChange:event=>setBindAck(event.target.checked)}),' 我已核对候选会话、角色与工作区。'),
    h('form',{className:'atw-form-section',onSubmit:onBind},h('button',{className:'atw-primary',type:'submit',disabled:busy||!candidate||!bindAck||!bindingsFresh||expectedRevision===null||!!uncertain(rootWork)||!!uncertain(bindWork)||!capability?.roots?.bind},'保存角色绑定'),
      bindBlocked?h('p',{role:'status',className:'atw-muted atw-help'},`绑定暂不可用：${bindBlocked}`):null),
    bindError?h('p',{role:'alert',className:'atw-error'},bindError):null,button('返回上一步',()=>{setBindAck(false);setFlowStep('choose')}),
    h('p',{className:'atw-muted atw-help'},'保存是单独确认操作；步骤切换不会提交绑定。'))
  // The receipt is the authority on what was bound; the form slot is only the
  // last pick and must never relabel a completed overall-commander binding.
  const boundSlot=bindWork?.operation?.binding?.slot||slot
  const complete=card('绑定已核对',h('p',{role:'status'},`当前工作区 · ${workspaceLabel(workspaceId)} · ${boundSlot==='overall-commander'?'总指挥（全局唯一）':boundSlot==='project-commander'?'项目指挥':String(boundSlot||'未确认')}`),
    h('p',null,`绑定版本 · ${bindWork?.operation?.binding?.revision??'未知'}`),
    candidate?details('技术核对',h('p',{className:'atw-id'},`会话 ID：${candidate}`)):null,
    button('打开此会话对话',()=>openConversation(candidate),!candidate||!canOpenConversation),button('进入消息协作',onOpenMessages),
    h('p',{className:'atw-muted atw-help'},'真实会话在 DSH 对话中打开；此面板不代替会话发送消息。'))
  const flow=section!=='binding'?null:h(React.Fragment,null,stepper,flowStep==='choose'?choose:flowStep==='confirm'?confirm:completionValid?complete:choose)
  return [recovery,flow]
}

// UI projection only. roots/service validation remains authoritative at send time.
const PICKER_REASONS = Object.freeze({
  BINDING_STALE:'绑定已变化，请重新选择',BINDING_NOT_FOUND:'绑定已失效',BINDING_INVALID:'绑定数据无效',
  DISPOSED:'会话已失效',SESSION_NOT_FOUND:'会话不存在',SESSION_ARCHIVED:'会话已归档',
  SELF_DELIVERY_DENIED:'不能发送给自己',COMMAND_MESSAGE_CROSS_PROJECT_DENIED:'项目指挥之间不允许直接通信',
  COMMAND_MESSAGE_DIRECTION_DENIED:'该方向不允许发送',MODEL_REQUIRED:'模型未就绪，暂不可发送',
  HOST_UNAVAILABLE:'宿主服务不可用',DELIVERY_UNAVAILABLE:'投递通道不可用',
  MANAGEMENT_FORBIDDEN:'当前身份无权发送',IDENTITY_REQUIRED:'当前身份无权发送',
  OPERATION_CHANGED:'原操作状态已变化，请重新查证后再决定是否作废',
  OPERATION_NOT_ABANDONABLE:'当前操作尚不能作废，请先查证原请求',
  STORAGE_UNAVAILABLE:'绑定数据不可用，请重新检测',
});
const pickerSlots=['overall-commander','project-commander'];
const pickerSame=(a,b)=>!!a&&!!b&&['bindingId','sessionId','workspaceId','revision','slot'].every(key=>a[key]===b[key]);

function sessionPickerErrorText(code) { return PICKER_REASONS[code] || ''; }

function sessionPickerReason({row,source,bindings,kind='target',bindingsFresh=true}) {
  if(!row?.bindingId||!row.sessionId||!row.workspaceId||!Number.isInteger(row.revision)||row.revision<1||!pickerSlots.includes(row.slot)
    ||(row.role!==undefined&&row.role!==row.slot))return 'BINDING_INVALID';
  if(!bindingsFresh)return 'STORAGE_UNAVAILABLE';
  if(!bindings.some(current=>pickerSame(row,current)))return 'BINDING_STALE';
  // Optional service status may explain a known failure; absence never invents
  // a liveness claim from an unloaded or cross-workspace session list.
  const reported=row.error?.code || row.failureCode;
  if(reported&&reported!=='MODEL_REQUIRED')return reported;
  if(kind==='target') {
    if(!source)return 'IDENTITY_REQUIRED';
    if(row.sessionId===source.sessionId)return 'SELF_DELIVERY_DENIED';
    if(source.slot==='project-commander'&&row.slot==='project-commander')return 'COMMAND_MESSAGE_CROSS_PROJECT_DENIED';
    if(source.slot===row.slot)return 'COMMAND_MESSAGE_DIRECTION_DENIED';
  }
  return row.modelState==='ready'&&reported!=='MODEL_REQUIRED'?'':'MODEL_REQUIRED';
}

function sessionPickerData({kind,bindings,source,chosen,query='',roots=[],workspaces=[],bindingsFresh=true}) {
  const workspace=id=>workspaces.find(row=>row.id===id)?.title||id;
  const role=row=>row.slot==='overall-commander'?'总指挥':row.slot==='project-commander'?'项目指挥':'未知角色';
  const name=row=>{
    const known=roots.find(root=>(root.id||root.sessionId)===row.sessionId);
    return known?.title&&known.title!==row.sessionId?known.title:row.title&&row.title!==row.sessionId?row.title:'未命名会话';
  };
  const model=row=>{
    const selection=row.selection||row.model;
    const route=typeof selection==='string'?selection:selection?.provider&&selection?.model?`${selection.provider}/${selection.model}`:'';
    return (route?route+' · ':'')+(row.modelState==='ready'?'模型就绪':'待设置模型');
  };
  const reason=row=>sessionPickerReason({row,source,bindings,kind,bindingsFresh});
  const label=row=>role(row);
  const needle=query.trim().toLocaleLowerCase();
  const matches=row=>!needle||[role(row),name(row),workspace(row.workspaceId),row.workspaceId,row.sessionId,row.bindingId,model(row),sessionPickerErrorText(reason(row))].join(' ').toLocaleLowerCase().includes(needle);
  const shown=bindings.filter(matches);
  const hiddenChoice=!!chosen&&!shown.some(row=>pickerSame(row,chosen));
  // Keep stale selections independently from the refreshed option of the same
  // binding ID. Its unique disabled value cannot silently select the new revision.
  if(hiddenChoice)shown.unshift(chosen);
  const groups=new Map();
  for(const row of shown){
    const key=row.slot+':'+row.workspaceId;
    if(!groups.has(key))groups.set(key,{key,label:role(row)+' · '+workspace(row.workspaceId),items:[]});
    const code=reason(row),stale=code==='BINDING_STALE';
    groups.get(key).items.push({row,code,value:stale?`stale:${row.bindingId}:${row.revision}:${row.sessionId}`:row.bindingId,
      label:[name(row)==='未命名会话'?null:name(row),model(row)].filter(Boolean).join(' · ')+(code?' · '+(sessionPickerErrorText(code)||row.error?.message||code):'')
        +(hiddenChoice&&row===chosen?'（保留当前选择）':'')});
  }
  return {groups:[...groups.values()],hiddenChoice,matchCount:bindings.filter(matches).length,
    chosenValid:!!chosen&&!reason(chosen),label,workspace,model};
}

function renderSessionPicker({h,kind,bindings,source,chosen,query,roots,workspaces,bindingsFresh,busy,onQuery,onChoose,onCopy,candidates,selectedKey='',name:customName}) {
  // Dispatch supplies typed, server-derived candidates. No synthetic commander
  // bindings or source/direction rules are applied to ordinary roots/members.
  if(candidates!==undefined){
    const name=customName||'下发目标',needle=(query||'').trim().toLocaleLowerCase();
    const selected=candidates.find(row=>row.key===selectedKey),visible=candidates.filter(row=>!needle||[row.label,row.group,row.key,row.reason].join(' ').toLocaleLowerCase().includes(needle));
    if(selected&&!visible.includes(selected))visible.unshift(selected);
    const groups=new Map();for(const row of visible){const key=row.group||'当前工作区';if(!groups.has(key))groups.set(key,[]);groups.get(key).push(row);}
    return h('div',{className:'atw-form-grid atw-session-picker'},
      h('label',{className:'atw-field'},h('span',null,'搜索'+name),h('input',{type:'search','aria-label':'搜索'+name,value:query||'',disabled:busy,onChange:e=>onQuery(e.target.value),onKeyDown:e=>{if(e.key==='Enter'&&!e.isComposing&&!e.nativeEvent?.isComposing&&e.keyCode!==229)e.preventDefault();}})),
      h('label',{className:'atw-field'},h('span',null,name),h('select',{'aria-label':name,value:selected&&!selected.reason?selectedKey:'',disabled:busy,onChange:e=>{const row=candidates.find(row=>row.key===e.target.value);if(!e.target.value)onChoose(null);else if(row&&!row.reason)onChoose(row);}},
        h('option',{value:''},'请选择'+name),...[...groups].map(([group,rows])=>h('optgroup',{key:group,label:group},...rows.map(row=>h('option',{key:row.key,value:row.key,disabled:!!row.reason},row.label+(row.reason?' · '+row.reason:''))))))),
      selected?h('details',{className:'atw-disclosure atw-span-all'},h('summary',null,'查看'+name+'详情'),...Object.entries(selected.target).map(([key,value])=>h('div',{key,className:'atw-row'},h('span',{className:'atw-id'},key+'：'+value),key!=='kind'?h('button',{type:'button','aria-label':'复制'+name+key,onClick:()=>onCopy(String(value))},'复制'):null))):null,
      !visible.length?h('p',{role:'status'},'没有匹配的授权候选，请刷新目标或调整搜索。'):null);
  }
  const data=sessionPickerData({kind,bindings,source,chosen,query,roots,workspaces,bindingsFresh});
  const isSource=kind==='source',name=isSource?'发送身份':'接收对象';
  const disabled=!isSource&&(busy||!source);
  const detail=(label,value)=>h('div',{className:'atw-row'},h('p',{className:'atw-id'},label+'：'+value),
    h('button',{type:'button','aria-label':'复制'+name+label,onClick:()=>onCopy(String(value))},'复制'+label));
  return h('div',{className:'atw-form-grid atw-session-picker'},
    h('label',{className:'atw-field'},h('span',null,'搜索'+name),h('input',{type:'search','aria-label':'搜索'+name,value:query,placeholder:'角色、会话名称或工作区',disabled,
      onChange:event=>onQuery(event.target.value),onKeyDown:event=>{if(event.key==='Enter'&&!event.isComposing&&!event.nativeEvent?.isComposing&&event.keyCode!==229)event.preventDefault();}})),
    h('label',{className:'atw-field'},h('span',null,name),h('select',{'aria-label':name,value:data.chosenValid?chosen.bindingId:'',disabled,
      onChange:event=>{if(!event.target.value){onChoose(null);return;}const row=bindings.find(item=>item.bindingId===event.target.value);if(!row||sessionPickerReason({row,source,bindings,kind,bindingsFresh}))return;onChoose(row);}},
      h('option',{value:''},isSource?'请选择发送身份':source?'请选择接收对象':'请先选择发送身份'),
      ...data.groups.map(group=>h('optgroup',{key:group.key,label:group.label},...group.items.map(item=>h('option',{
        key:item.value,value:item.value,disabled:!!item.code,'data-reason-code':item.code||undefined},item.label)))))),
    !data.matchCount?h('p',{role:'status',className:'atw-muted atw-help'},!isSource&&!source?'请先选择发送身份。':bindings.length?'没有匹配项，可修改搜索。':'没有可用对象，请核对角色与模型状态。'):null,
    chosen?h('div',{className:'atw-span-all atw-status-note','aria-label':'已选'+name},h('strong',null,data.label(chosen)),h('p',{className:'atw-muted atw-help'},data.workspace(chosen.workspaceId)+' · '+data.model(chosen)),
      data.hiddenChoice?h('p',{role:'status'},'当前选择不匹配搜索，仍保留原对象。'):null,
      h('details',{className:'atw-disclosure atw-span-all'},h('summary',null,'查看'+name+'绑定详情'),detail('会话 ID',chosen.sessionId),detail('绑定 ID',chosen.bindingId),detail('工作区 ID',chosen.workspaceId),h('p',{className:'atw-id'},'版本：'+chosen.revision))):null);
}

const dispatchArray=value=>Array.isArray(value)?value:[];
const dispatchKey=target=>JSON.stringify(target,Object.keys(target||{}).sort());
const dispatchCode=error=>error?.code||error?.detail?.code||'DISPATCH_UNAVAILABLE';
const dispatchFailure=error=>dispatchCode(error)+'：'+(error?.message||'请求失败，原稿已保留');
const dispatchReason=reason=>({'subscription-unavailable':'结局订阅不可用','awaiting-claim':'已投递未确认执行','claimed-without-terminal-event':'已认领，尚无终止事件','claim-timeout':'未捕获执行事件','delivered-not-claimed':'已投递未确认执行','cold-start':'重启后丢失关联'}[reason]||reason||'尚无可核实的执行证据');
// A workspace gate rejection (409 WORKSPACE_NOT_INITIALIZED / 403 ROOT_NOT_WRITABLE)
// happens BEFORE the manager reserves a command, so nothing was registered and no
// delivery was attempted. It used to fall outside this set, which made the panel
// drop the attempt silently: no journal, no recovery hint, and the operator could
// only click 确认下发 again and collect the same error. It is a definite
// non-delivery, so it belongs here and gets the documented 修正并返回目标 path.
const dispatchDefiniteRejections=new Set(['BINDING_STALE','CONFIRM_REQUIRED','WORKSPACE_FORBIDDEN','MANAGEMENT_FORBIDDEN','ROLE_NOT_BOUND','SESSION_NOT_FOUND','SESSION_ARCHIVED','MODEL_REQUIRED','ROOT_REQUIRED','INVALID_FIELD','UNKNOWN_FIELD','TASK_BINDING_UNAVAILABLE','WORKSPACE_NOT_INITIALIZED','ROOT_NOT_WRITABLE']);
// Precondition failures are actionable by the operator without any server change,
// so the panel states the exact next click instead of echoing the raw code.
const dispatchGateAdvice=code=>code==='WORKSPACE_NOT_INITIALIZED'?'此工作区尚未启用团队协作：请先在「工作区状态 → 启用团队协作」或「切换工作区 → 批量设置 → 启用协作」中启用，再回到这里下发。'
  :code==='ROOT_NOT_WRITABLE'?'工作区根目录不可写：请恢复目录写权限后再下发。'
  :code==='ROLE_NOT_BOUND'?'该工作区还没有项目指挥绑定：请先在「创建/绑定指挥」中完成绑定。'
  :code==='MODEL_REQUIRED'?'目标会话的模型尚未确认：请先在角色绑定里确认模型。'
  :null;

async function dispatchTextHash(text){
  if(!globalThis.crypto?.subtle||typeof TextEncoder!=='function')throw new Error('正文 SHA256 能力不可用，不能确认下发');
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
}

function dispatchTaskOptions(snapshot,workspaceId){
  if(!snapshot?.binding?.workspaceKey||snapshot.binding.registryWorkspaceId&&snapshot.binding.registryWorkspaceId!==workspaceId||snapshot.stale||snapshot.partial||dispatchArray(snapshot.errors).length)return [];
  return dispatchArray(snapshot.missions).filter(m=>m.identityStatus==='registered'&&m.missionIdentity?.missionId&&m.missionIdentity?.generation).flatMap(m=>
    dispatchArray(m.taskIdentities).filter(t=>t.identityStatus==='registered'&&t.entityId&&t.generation&&t.rawTaskId).map(t=>{
      const ref={workspaceId,workspaceKey:snapshot.binding.workspaceKey,missionId:m.missionIdentity.missionId,missionGeneration:m.missionIdentity.generation,taskEntityId:t.entityId,taskGeneration:t.generation,taskId:t.rawTaskId};
      return {key:JSON.stringify(ref),label:(m.slug||m.missionIdentity.missionId)+' / '+t.rawTaskId,missionSlug:m.slug,ref};
    }));
}

function dispatchBusinessReview(command,identitySnapshot,ledgerSnapshot){
  const identity=command?.taskIdentity,unknown=reason=>({source:null,reason});
  if(!identity||identity.workspaceId!==command.workspaceId||!['missionId','missionGeneration','taskEntityId','taskGeneration'].every(key=>typeof identity[key]==='string'&&identity[key]))return unknown('任务稳定身份缺失，审核无法关联');
  if(identitySnapshot?.stale||identitySnapshot?.partial||ledgerSnapshot?.stale||ledgerSnapshot?.partial||dispatchArray(identitySnapshot?.errors).length||dispatchArray(ledgerSnapshot?.errors).length)return unknown('审核来源不完整或已过期');
  const binding=identitySnapshot?.binding;
  if(!binding?.workspaceKey||identity.workspaceKey&&identity.workspaceKey!==binding.workspaceKey||binding.registryWorkspaceId&&binding.registryWorkspaceId!==command.workspaceId||identity.projectId&&binding.projectId!==identity.projectId)return unknown('工作区或项目身份无法核对');
  const missions=dispatchArray(identitySnapshot.missions).filter(m=>m.identityStatus==='registered'&&m.missionIdentity?.missionId===identity.missionId&&m.missionIdentity?.generation===identity.missionGeneration);
  if(missions.length!==1)return unknown('任务分组身份或 generation 已变化');
  const mission=missions[0],taskIds=dispatchArray(mission.taskIdentities).filter(t=>t.identityStatus==='registered'&&t.entityId===identity.taskEntityId&&t.generation===identity.taskGeneration);
  if(taskIds.length!==1||identity.taskId&&taskIds[0].rawTaskId!==identity.taskId)return unknown('任务 entity 或 generation 已变化');
  const projects=dispatchArray(ledgerSnapshot?.projects).filter(p=>p.slug===mission.slug);
  const tasks=projects.length===1?dispatchArray(projects[0].tasks).filter(t=>t.id===taskIds[0].rawTaskId):[];
  if(tasks.length!==1)return unknown('已核实身份对应的任务账本不可读');
  return {source:'snapshot.tasks（经 p0-read 稳定身份精确关联）',identity,review:tasks[0].review??null,userAcceptance:projects[0].acceptanceError?null:tasks[0].userAcceptance??null,acceptanceError:projects[0].acceptanceError||null,messageReview:'不适用：指令未关联消息审核',reason:projects[0].acceptanceError||null};
}

function dispatchDimensions(record){
  const command=record?.command||record||{},delivery=record?.delivery||command.delivery||{},outcome=record?.readError?null:record?.outcome?.state?record.outcome:null;
  const registered=({submitted:'已登记',accepted:'登记并回执',unknown:'登记结果未知',rejected:'登记被拒'})[command.status]||'登记状态未知';
  const delivered=({created:'待投递',reserved:'待投递',dispatching:'投递中',accepted:'宿主已接收',failed:'投递失败',rejected:'宿主拒绝',unknown:'投递未知'})[delivery.status]||'投递未知';
  const execution=outcome?.state==='settled'?({succeeded:'回合正常结束',failed:'回合失败',interrupted:'回合中断',truncated:'证据截断',unknown:'未核实'})[outcome.outcome]||'未核实':outcome?.state==='claimed'?'执行中':outcome?.state==='registered'?'已关联待执行':'未核实';
  const cb=outcome?.callback||null;
  const callback=cb?.status==='delivered'?'结果已回传':cb?.status==='failed'?'回传失败'+(cb.failureCode?'（'+cb.failureCode+'）':''):outcome?.callerSessionId&&outcome?.state==='settled'?'待回传':null;
  // Turn evidence never supplies business review. Only explicitly sourced
  // ledger projections may render those decisions.
  const business=record?.readError?null:record?.businessReview;
  const review=business?.source&&business.review?({approved:'审核通过',rejected:'审核拒绝',pending:'待审核'})[business.review?.approved===true?'approved':business.review?.approved===false?'rejected':'pending']:'未审核';
  const acceptance=business?.source?(business.acceptanceError||business.userAcceptance==null?'验收状态未知':business.userAcceptance?.stale?'验收已过期':(({accepted:'已接受',changes_requested:'要求修改'})[business.userAcceptance?.latest?.decision]||'未验收')+(business.userAcceptance?.latest?.identityVerified===false?'（未认证人工意向）':'')):'验收状态未知';
  const message=business?.source?business.messageReview||'无消息审核记录':'消息审核状态未知';
  return {registered,delivered,execution,callback,summaryExcerpt:cb?.summaryExcerpt||null,review,acceptance,message,reason:record?.readError?'当前证据不可核实：'+record.readError:dispatchReason(outcome?.reason),
    unknown:command.status==='unknown'||!delivery.status||delivery.status==='unknown'||!outcome||outcome.outcome==='unknown',
    failed:command.status==='rejected'||['failed','rejected'].includes(delivery.status)||['failed','interrupted'].includes(outcome?.outcome),pendingReview:!business?.source||!business.review||business.review.approved!==true};
}

function createDispatchWorkbench(React,{api,collaborationApi,renderSessionPicker,DraftAssistant,recordDraftOperation}){
  const h=React.createElement,{useState,useEffect,useRef}=React;
  const storeKey=id=>'dsh-agent-team.task-dispatch.v1:'+id;
  const draftKey=id=>'dsh-agent-team.task-dispatch.draft.v1:'+id;
  // Repeat dispatch must be cheap: remember the target TYPE and the last successful
  // target of THIS workspace, so the second instruction of the same shape opens on the
  // body step. Only keys are stored — never the body and never an authority decision.
  const lastKey=id=>'dsh-agent-team.task-dispatch.last.v1:'+id;
  const lastKinds=['auto','commander','member','session'];
  const readLast=id=>{try{const raw=JSON.parse(globalThis.localStorage?.getItem(lastKey(id))||'null');return raw&&lastKinds.includes(raw.kind)?raw:null;}catch{return null;}};
  const writeLast=(id,value)=>{try{globalThis.localStorage?.setItem(lastKey(id),JSON.stringify(value));}catch{/* local memory is optional */}};
  const SKELETON='【目标】要达成什么（一句话）\n【身份要求（可选）】执行或审核需要的角色、权限或分工\n【验收】怎么算完成（可核对）\n【证据】产物与报告存放路径\n【依赖】前置条件；没有写「无」';
  const stringify=value=>JSON.stringify(value,null,2);
  const roleName=slot=>slot==='overall-commander'?'总指挥':slot==='project-commander'?'项目指挥':slot?.startsWith('role:')?'角色：'+slot.slice(5):null;
  const namedSession=(title,id)=>title&&title!==id?title:null;
  function dispatchSummary(command,presentation,{manual=false}={}){
    const target=command.target||{},snapshot=presentation?.workspaceId===command.workspaceId&&dispatchKey(presentation.target)===dispatchKey(target)?presentation:null;
    const actor=command.actor,source=manual||actor?.kind==='owner'?'人工下发':actor?.kind==='session'?'会话工具调用':'来源未知';
    // A member delivery records the parent binding, which is not the child's role.
    const slot=target.kind==='member'?snapshot?.slot:command.deliveryTarget?.slot||snapshot?.slot;
    const identity=target.kind==='auto'?'项目指挥（自动选择）':roleName(slot)||({commander:'指挥身份未核实',member:'成员（角色未核实）',session:'未绑定角色的主会话'}[target.kind]||'身份未知');
    const rows=[['发送方式',source],['目标工作区',snapshot?.workspaceLabel||command.deliveryTarget?.workspaceId||command.workspaceId||'未知'],['目标身份',identity]];
    const name=namedSession(snapshot?.sessionTitle,snapshot?.sessionId);
    if(name&&['session','member'].includes(target.kind))rows.push(['会话名称',name]);
    return h('dl',{className:'atw-dispatch-summary','aria-label':'下发来源与目标'},...rows.map(([label,value])=>h('div',{key:label},h('dt',null,label),h('dd',null,value))));
  }
  async function businessSources(workspaceId){const [identity,ledger]=await Promise.all([api({action:'p0-read',contractVersion:1,workspaceId,workspaceKey:null,missionIdentity:null}),api({action:'snapshot',workspaceId})]);return {identity:identity.data,ledger};}
  async function enrich(record,sources){
    if(!record.command?.taskIdentity?.missionId)return {...record,businessReview:{source:null,reason:'无稳定任务引用，审核无法关联'}};
    try{const data=sources||await businessSources(record.command.workspaceId);return {...record,businessReview:dispatchBusinessReview(record.command,data.identity,data.ledger)};}catch(error){return {...record,businessReview:{source:null,reason:'审核来源读取失败：'+dispatchFailure(error)}};}
  }
  function write(key,value){
    if(typeof globalThis.localStorage?.setItem!=='function')throw new Error('本地存储不可用，已停止下发');
    const encoded=JSON.stringify(value);globalThis.localStorage.setItem(key,encoded);
    if(globalThis.localStorage.getItem(key)!==encoded)throw new Error('原请求无法持久保存，已停止下发');
  }
  function read(id){
    const raw=globalThis.localStorage?.getItem(storeKey(id));
    const legacy=globalThis.localStorage?.getItem('dsh-agent-team.commander-dispatch.v1:'+id);
    let work=raw?JSON.parse(raw):null;
    if(!work&&legacy){const payload=JSON.parse(legacy);if(payload)work={version:1,payload,legacy:true};}
    if(work&&(!work.payload||work.payload.workspaceId!==id||typeof work.payload.operationId!=='string'||!work.payload.operationId||work.payload.action!=='task-dispatch'||typeof work.payload.text!=='string'||!work.payload.target||!['auto','commander','session','member'].includes(work.payload.target.kind)))throw new Error('原下发 journal 损坏，已停止新发送；请保留原记录查证');
    return work;
  }
  async function clipboard(value,setNotice,setError){try{if(!globalThis.navigator?.clipboard?.writeText)throw new Error('剪贴板不可用，请在详情中手动复制');await globalThis.navigator.clipboard.writeText(String(value));setNotice('已复制');}catch(error){setError(error.message);}}

  function DispatchModal({title,onClose,children}){
    const opener=useRef(globalThis.document?.activeElement),shell=useRef(null),focus=useRef(null);
    if(!focus.current)focus.current=node=>{shell.current=node;node?.focus();};
    useEffect(()=>()=>{if(opener.current?.isConnected)opener.current.focus();},[]);
    return h('div',{className:'atw-modal-overlay',onClick:e=>{if(e.target===e.currentTarget)onClose();}},h('section',{className:'dsh-agt atw-modal w1080',role:'dialog','aria-label':title,'aria-modal':true,tabIndex:-1,ref:focus.current,onKeyDown:e=>{
      if(e.key==='Escape'){e.stopPropagation();onClose();}
      if(e.key==='Tab'){const controls=[...shell.current.querySelectorAll('button,input,select,textarea,[tabindex="0"],summary')].filter(el=>!el.disabled&&el.getClientRects().length),first=controls[0],last=controls.at(-1);if(!first){e.preventDefault();shell.current.focus();}else if(e.shiftKey&&(globalThis.document.activeElement===first||globalThis.document.activeElement===shell.current)){e.preventDefault();last.focus();}else if(!e.shiftKey&&(globalThis.document.activeElement===last||globalThis.document.activeElement===shell.current)){e.preventDefault();first.focus();}}
    }},h('div',{className:'atw-modal-head'},h('h3',null,title),h('span',{className:'atw-spacer'}),h('button',{type:'button',className:'atw-icon-button','aria-label':'关闭',title:'关闭',onClick:onClose},h('svg',{width:16,height:16,viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,'aria-hidden':true},h('path',{d:'M6 6l12 12M18 6L6 18'})))),h('div',{className:'atw-modal-body'},children)));
  }

  function DispatchRecord({record,onUpdate,hideQueryActions=false}){
    const [busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState('');
    const [queried,setQueried]=useState(null);
    const supplied=record;record=queried?.source===supplied?queried.record:supplied;
    const flight=useRef(false),alive=useRef(true);useEffect(()=>{alive.current=true;return()=>{alive.current=false;};},[]);
    const command=record?.command||record||{},dims=dispatchDimensions(record),id=command.operationId||command.requestId;
    async function query(action){if(flight.current||!id)return;flight.current=true;setBusy(true);setError('');try{
      const result=await api({action,workspaceId:command.workspaceId,operationId:id});
      if((result.command?.operationId||result.command?.requestId)!==id||result.command?.workspaceId!==command.workspaceId||command.textHash&&command.textHash!==result.command.textHash||typeof command.text==='string'&&command.text!==result.command.text||command.target&&dispatchKey(command.target)!==dispatchKey(result.command.target))throw new Error('查询回执与原请求不匹配');
      const next=await enrich({...result,presentation:record?.presentation});if(alive.current){setQueried({source:supplied,record:next});await onUpdate?.(next);}
    }catch(error){if(alive.current){const message=dispatchFailure(error);setError(message);setQueried({source:supplied,record:{...record,readError:message}});}}finally{flight.current=false;if(alive.current)setBusy(false);}}
    const copy=value=>clipboard(value,setNotice,setError);
    return h('article',{className:'atw-member','aria-label':'下发四维状态'},
      h('p',{className:'atw-id'},'operationId：'+(id||'未知')+' · '+(command.createdAt||'时间未知')),
      dispatchSummary(command,record?.presentation),
      h('div',{className:'atw-summary-grid atw-dispatch-dimensions'},
        h('div',null,h('strong',null,'① 指令登记'),h('p',null,dims.registered),h('p',{className:'atw-muted atw-help'},'来源：manager command')),
        h('div',null,h('strong',null,'② 宿主投递'),h('p',null,dims.delivered),h('p',{className:'atw-muted atw-help'},'来源：durable delivery；接收不代表完成')),
        h('div',null,h('strong',null,'③ 会话执行证据'),h('p',null,dims.execution+(dims.callback?' · '+dims.callback:'')),h('p',{className:'atw-muted atw-help'},dims.reason),dims.summaryExcerpt?h('p',{className:'atw-muted atw-help'},'下游回复摘要：'+dims.summaryExcerpt):null,h('p',{className:'atw-muted atw-help'},'运行时推断 · 账本仍未核实')),
        h('div',null,h('strong',null,'④ 业务审核'),h('p',null,'技术审核（task.review）：'+dims.review),h('p',null,'人工验收（task.userAcceptance）：'+dims.acceptance),h('p',null,'消息审核（messages.reviewStatus）：'+dims.message),h('p',{className:'atw-muted atw-help'},record?.businessReview?.source||record?.businessReview?.reason||'尚未读取真实业务审核来源，不能推断验收通过'))),
      h('h4',null,'已下发正文'),
      typeof command.text==='string' && (command.text.length > 240 || command.text.split('\n').length > 4)
        ? h(React.Fragment,null,
            h('p',{className:'atw-muted',style:{margin:'4px 0 6px',whiteSpace:'pre-wrap',overflowWrap:'anywhere'}},command.text.slice(0,220)+'…'),
            h('details',{className:'atw-disclosure'},h('summary',null,`展开完整下发正文（${command.text.length} 字）`),h('pre',{className:'atw-dispatch-body',style:{whiteSpace:'pre-wrap'}},command.text)))
        : h('pre',{className:'atw-dispatch-body',style:{whiteSpace:'pre-wrap'}},typeof command.text==='string'?command.text:'正文未提供'),
      record.replayed?h('p',{role:'status'},'已回放原回执，未重复投递'):null,
      record.notice?h('p',{role:'status'},record.notice):null,
      h('div',{className:'atw-row atw-actions'},!hideQueryActions?h('button',{type:'button',disabled:busy||!id,onClick:()=>query('task-dispatch-status')},'查询原请求状态'):null,!hideQueryActions?h('button',{type:'button',disabled:busy||!id,onClick:()=>query('task-dispatch-reconcile')},'按原请求查证'):null,h('button',{type:'button',disabled:!id,onClick:()=>copy(id)},'复制 operationId')),
      h('details',{className:'atw-disclosure'},h('summary',null,'完整下发证据'),...['textHash','fingerprint'].map(key=>h('div',{key,className:'atw-row atw-actions'},h('p',{className:'atw-id'},key+'：'+(command[key]||'未返回')),command[key]?h('button',{type:'button','aria-label':'复制'+key,onClick:()=>copy(command[key])},'复制'+key):null)),h('pre',{className:'atw-technical'},stringify({target:command.target,taskIdentity:command.taskIdentity,command,delivery:record.delivery,outcome:record.outcome,businessReview:record.businessReview})),h('button',{type:'button',onClick:()=>copy(stringify(record))},'复制完整下发证据')),
      error?h('p',{role:'alert'},error):null,notice?h('p',{role:'status'},notice):null);
  }

  function DispatchTracking({commands=[],workspaceId,active=true,recent=false,refreshKey}){
    const [records,setRecords]=useState({}),[filter,setFilter]=useState('all'),[error,setError]=useState(''),[expanded,setExpanded]=useState('');
    const rows=commands.filter(c=>c.workspaceId===workspaceId&&(c.operationId||c.requestId)&&['commander','member','session'].includes(c.target?.kind)).map(c=>({...c,operationId:c.operationId||c.requestId})).sort((a,b)=>String(b.createdAt).localeCompare(String(a.createdAt)));
    const signature=JSON.stringify(rows.map(c=>[c.operationId,c.status,c.updatedAt]));
    useEffect(()=>{if(!active||!workspaceId||globalThis.document?.hidden)return;let cancelled=false;
      const refresh=async()=>{const failures=[];let sources;try{if(rows.some(c=>c.taskIdentity?.missionId))sources=await businessSources(workspaceId);}catch(error){failures.push(dispatchFailure(error));sources={identity:null,ledger:null};}for(const command of rows.slice(0,100)){if(cancelled)return;try{const result=await api({workspaceId,action:'task-dispatch-status',operationId:command.operationId});if((result.command?.operationId||result.command?.requestId)!==command.operationId||result.command.workspaceId!==workspaceId)throw new Error('追踪响应范围不符');const enriched=await enrich(result,sources);if(!cancelled)setRecords(old=>({...old,[workspaceId+':'+command.operationId]:enriched}));}catch(error){const message=dispatchFailure(error);failures.push(message);if(!cancelled)setRecords(old=>({...old,[workspaceId+':'+command.operationId]:{...(old[workspaceId+':'+command.operationId]||{command}),readError:message}}));}}if(!cancelled)setError(failures.join('；'));};refresh();return()=>{cancelled=true;};
    },[workspaceId,signature,active,refreshKey]);
    const shown=rows.filter(c=>{const d=dispatchDimensions(records[workspaceId+':'+c.operationId]||{command:c});return filter==='all'||filter==='unknown'&&d.unknown||filter==='failed'&&d.failed||filter==='review'&&d.pendingReview;}).slice(0,recent?3:100);
    return h('section',{'aria-label':recent?'最近下发结局':'下发追踪'},h('h3',null,recent?'最近下发结局':'下发追踪'),!recent?h('label',null,'追踪筛选',h('select',{'aria-label':'下发追踪筛选',value:filter,onChange:e=>setFilter(e.target.value)},...Object.entries({all:'全部',unknown:'未核实',failed:'失败',review:'待审核'}).map(([value,label])=>h('option',{key:value,value},label)))):null,
      error?h('p',{role:'alert'},'追踪读取失败，保留上次数据：'+error):null,
      ...shown.map(command=>{const id=command.operationId,record=records[workspaceId+':'+id]||{command},d=dispatchDimensions(record),targetLabel=roleName(command.deliveryTarget?.slot)||command.target?.kind||'目标';return h('article',{key:id,className:'atw-session-row'},h('button',{type:'button','aria-expanded':expanded===id,onClick:()=>setExpanded(expanded===id?'':id)},'Command · '+id+' · '+d.registered+' / '+d.delivered+' / '+d.execution+(d.callback?' / '+d.callback:'')+' / '+d.review),h('div',{className:'atw-row',style:{marginTop:4}},h('span',{className:'atw-mini-badge'},'目标：'+targetLabel),d.callback?h('span',{className:'atw-mini-badge atw-status-chip','data-state':d.callback==='结果已回传'?'ready':'unknown'},d.callback):null),d.summaryExcerpt?h('p',{className:'atw-muted',style:{margin:'4px 0 0',fontSize:12}},'回报摘要：'+d.summaryExcerpt.slice(0,140)+(d.summaryExcerpt.length>140?'…':'')):null,h('details',{className:'atw-disclosure'},h('summary',null,'查看下发目标'),h('pre',{className:'atw-technical'},stringify(command.target))),h('p',null,(command.text||'').slice(0,120)+' · '+(command.createdAt||'时间未知')),expanded===id?h(DispatchModal,{title:'Command · '+id,onClose:()=>setExpanded('')},h(DispatchRecord,{record,onUpdate:next=>setRecords(old=>({...old,[workspaceId+':'+id]:next}))})):null);}),
      !shown.length?h('p',{role:'status'},rows.length?'没有匹配的下发记录。':'尚无持久下发记录。'):null,rows.length>100&&!recent?h('p',null,'当前显示最近 100 条持久记录。'):null);
  }

  function TaskDispatch({workspaceId,workspaces=[],active=true,prefill={}}){
    // Default route is `auto`: when the project commander exists, the target is a
    // read-only chip and the operator only writes the body. A remembered target type
    // wins over the default; an unknown stored value falls back to `auto`.
    const [kind,setKind]=useState(()=>prefill?.preferOverseer?'commander':readLast(workspaceId)?.kind||'auto'),[picked,setPicked]=useState(null),[query,setQuery]=useState(''),[catalog,setCatalog]=useState({bindings:[],roots:[],members:[]}),[fresh,setFresh]=useState(false),[capability,setCapability]=useState(null),[gate,setGate]=useState(null),[tasks,setTasks]=useState([]),[taskKey,setTaskKey]=useState(''),[taskError,setTaskError]=useState('');
    const [text,setText]=useState(()=>{try{return JSON.parse(globalThis.localStorage?.getItem(draftKey(workspaceId))||'null')?.text||prefill.text||'';}catch{return prefill.text||'';}}),[step,setStep]=useState(1),[confirmation,setConfirmation]=useState(null),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[receipt,setReceipt]=useState(null),[journal,setJournal]=useState(null),[journalError,setJournalError]=useState('');
    const alive=useRef(true),flight=useRef(false),epoch=useRef(0),adoption=useRef(null),context=useRef({workspaceId,active});context.current={workspaceId,active};
    const valid=ticket=>alive.current&&context.current.workspaceId===workspaceId&&context.current.active&&ticket===epoch.current;
    useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++;};},[]);
    const enabled=capability?.features?.unifiedDispatch===true&&capability?.taskDispatch?.enabled===true;
    const reason=capability?.taskDispatch?.reason||'DISPATCH_DISABLED：统一任务下发未启用';
    // The workspace gate belongs to THIS workspace, not to the global flag. Reading it
    // here lets the form state the fix before the operator writes a body and clicks
    // 确认下发; previously only the host rejected it, after a full round trip.
    const gateCode=gate?.error?'WORKSPACE_FORBIDDEN':gate&&gate.initialized!==true?'WORKSPACE_NOT_INITIALIZED':gate&&gate.writable!==true?'ROOT_NOT_WRITABLE':null;
    const gateAdvice=dispatchGateAdvice(gateCode);
    async function readGate(){const value=await api({action:'workspace-status',workspaceId});const workspace=value?.workspace;if(workspace?.workspaceId!==workspaceId)throw Object.assign(new Error('工作区状态范围不符'),{code:'WORKSPACE_FORBIDDEN'});return workspace;}
    function edit(value){setText(value);setAck(false);setConfirmation(null);try{write(draftKey(workspaceId),{text:value});}catch(error){setError(error.message);}}
    const group=workspaces.find(w=>w.id===workspaceId)?.title||workspaceId;
    // 指挥站 = 全局总指挥绑定所在的注册目录。loadTargets 只保留本工作区的绑定，
    // 所以总指挥只会出现在它自己的那个目录里；据此判断是否正站在指挥站。
    const isStation=catalog.bindings.some(binding=>binding.slot==='overall-commander'&&binding.workspaceId===workspaceId);
    // `forcedKind` lets the caller ask "what WOULD the commander list be" without
    // changing the current selection (used by the first-load fallback below).
    function candidates(data=catalog,forcedKind=kind){
      const activeKind=forcedKind;
      // Auto routing: the overall commander does not pick a person by hand. The route
      // resolves the project-commander binding of THIS workspace at dispatch time, so the
      // task text decides the work while the workspace decides who coordinates it.
      if(activeKind==='auto'){const bound=data.bindings.find(binding=>binding.slot==='project-commander'&&binding.workspaceId===workspaceId)||null;
        return [{key:dispatchKey({kind:'auto'}),target:{kind:'auto'},slot:bound?.slot,sessionId:bound?.sessionId,group:'自动路由',
          label:bound?'项目指挥 · '+group+' · '+(bound.modelState==='ready'?'模型就绪':'模型未就绪'):'该工作区尚未绑定项目指挥',
          reason:bound?(bound.modelState==='ready'?'':'MODEL_REQUIRED：项目指挥官模型未就绪'):'ROLE_NOT_BOUND：该工作区尚未绑定项目指挥官；可改用「指挥」直接下发给已有的总指挥'}];}
      if(activeKind==='commander')return data.bindings.filter(binding=>['overall-commander','project-commander'].includes(binding.slot)).map(binding=>{
        // 总指挥属于指挥站（全局唯一），可以从任何工作区下发；它的 session 不在本工作区，
        // 所以标题与分组要用指挥站自己的目录名，不能当成当前工作区。
        const overseer=binding.slot==='overall-commander'
        const cross=overseer&&binding.workspaceId!==workspaceId
        const where=workspaces.find(w=>w.id===binding.workspaceId)?.title||binding.workspaceId
        return {key:dispatchKey({kind:'commander',bindingId:binding.bindingId,expectedRevision:binding.revision}),target:{kind:'commander',bindingId:binding.bindingId,expectedRevision:binding.revision},slot:binding.slot,sessionId:binding.sessionId,workspaceLabel:cross?where:group,
          group:overseer?'指挥站':'工作区',
          label:roleName(binding.slot)+' · '+(cross?where:group)+' · '+(binding.modelState==='ready'?'模型就绪':'模型未就绪'),
          reason:binding.error?.message||binding.error?.code||(binding.modelState==='ready'?'':'MODEL_REQUIRED：模型未就绪')};
      });
      const entries=activeKind==='session'?data.roots.map(root=>{
        const binding=data.bindings.find(b=>b.sessionId===root.sessionId);
        const title=namedSession(root.title,root.sessionId);
        return {key:dispatchKey({kind:'session',sessionId:root.sessionId})+(binding?'@'+binding.bindingId+':'+binding.revision:''),target:{kind:'session',sessionId:root.sessionId},slot:binding?.slot,sessionId:root.sessionId,sessionTitle:title,group:'主会话 · '+group,label:[roleName(binding?.slot)||'未绑定角色',title,root.modelState==='ready'?'模型就绪':'模型未就绪'].filter(Boolean).join(' · '),reason:root.modelState==='ready'?'':'MODEL_REQUIRED：模型未就绪'};
      }):data.members.map(member=>{
        const slot=data.bindings.find(binding=>binding.sessionId===member.id)?.slot;
        const title=namedSession(member.title,member.id)||namedSession(member.label,member.id);
        return {key:dispatchKey(member.target)+'@'+member.revision,target:member.target,slot,sessionId:member.id,sessionTitle:title,group:'成员 · '+group,label:[roleName(slot)||'成员（角色未核实）',title].filter(Boolean).join(' · '),reason:member.rootModelState!=='ready'?'MODEL_REQUIRED：所属指挥模型未就绪':member.mode==='continuable'?'':'成员不可继续执行'};
      });
      const counts=new Map();
      for(const row of entries)counts.set(row.label,(counts.get(row.label)||0)+1);
      const occurrences=new Map();
      for(const row of entries)if(counts.get(row.label)>1){
        const ordinal=(occurrences.get(row.label)||0)+1;
        occurrences.set(row.label,ordinal);
        row.label+=' · '+ordinal+'/'+counts.get(row.label);
      }
      return entries;
    }
    async function loadTargets(ticket){
      setFresh(false);
      const bindings=await collaborationApi({action:'session-root-inspect',workspaceId});
      const roots=await collaborationApi({action:'session-root-list',workspaceId});
      if(!Array.isArray(bindings.bindings)||roots.workspaceId!==workspaceId||!Array.isArray(roots.sessions))throw new Error('授权目标响应范围不完整');
      // 总指挥（指挥站）允许跨目录作为目标；其余绑定仍只保留本工作区的。
      const local=bindings.bindings.filter(b=>b.workspaceId===workspaceId||b.slot==='overall-commander'),members=[];
      for(const binding of local.filter(b=>b.workspaceId===workspaceId)){try{const topology=await api({action:'agents',workspaceId,rootSessionId:binding.sessionId});if(topology.root?.id!==binding.sessionId||!Array.isArray(topology.agents))throw new Error('成员拓扑范围不符');for(const row of topology.agents)if(row.id&&row.parentId)members.push({...row,revision:binding.revision,rootModelState:binding.modelState,target:{kind:'member',rootSessionId:binding.sessionId,parentSessionId:row.parentId,childSessionId:row.id}});}catch(error){if(valid(ticket))setError('部分成员拓扑读取失败：'+dispatchFailure(error));}}
      const next={bindings:local,roots:roots.sessions,members};if(valid(ticket)){setCatalog(next);setFresh(true);}return next;
    }    async function refresh(){if(flight.current)return;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;try{const caps=await api();if(valid(ticket))setCapability(caps);const status=await readGate().catch(error=>{if(valid(ticket))setGate({error:dispatchFailure(error)});return null;});if(status&&valid(ticket))setGate(status);await loadTargets(ticket);}catch(error){if(valid(ticket)){setFresh(false);setError(dispatchFailure(error));}}finally{flight.current=false;if(valid(ticket))setBusy(false);}}
    useEffect(()=>{if(!active)return;const ticket=++epoch.current;try{const work=read(workspaceId);setJournal(work);if(work){setText(work.payload.text);setStep(3);setReceipt(work.receipt||null);}}catch(error){setJournalError(error.message);}
      refresh();api({action:'p0-read',contractVersion:1,workspaceId,workspaceKey:null,missionIdentity:null}).then(result=>{if(valid(ticket)){const options=dispatchTaskOptions(result.data,workspaceId);setTasks(options);const prefilled=options.filter(row=>row.ref.taskId===prefill.taskId&&row.missionSlug===prefill.missionSlug);if(prefilled.length===1)setTaskKey(prefilled[0].key);setTaskError(prefill.taskId&&prefilled.length!==1?'当前任务的稳定身份无法唯一核实；未自动关联，可手动选择或不关联任务。':'');}}).catch(error=>{if(valid(ticket))setTaskError('任务引用暂不可用：'+dispatchFailure(error)+'；仍可不关联任务下发。');});return()=>{epoch.current++;};
    },[workspaceId,active]);
    // Restore the remembered target once the catalog is fresh and nothing is picked
    // yet. A remembered target that no longer resolves (rebind, archived session) is
    // ignored rather than forced, so authorization is always re-derived from the host.
    const restored=useRef(false),userChose=useRef(false);
    useEffect(()=>{
      if(restored.current||!fresh||picked||journal)return;
      // 「下发给总指挥」入口：直接选中指挥站的总指挥，无论当前站在哪个目录。
      if(prefill?.preferOverseer){
        const overseer=candidates(catalog,'commander').find(item=>item.slot==='overall-commander'&&!item.reason);
        if(overseer){restored.current=true;setKind('commander');setPicked(overseer);}
        return;
      }
      // `auto` has exactly one candidate by construction: the project commander of this
      // workspace, re-resolved by the host at dispatch time. Picking it for the operator
      // removes a click without weakening anything — the server still authorizes.
      if(kind==='auto'){
        const row=candidates().find(item=>!item.reason);
        if(row){restored.current=true;setPicked(row);}
        else if(!userChose.current){
          // A workspace that has only the global overseer (no project commander) would
          // otherwise be stuck on a dead `auto` default: fall back ONCE, on first load, to
          // the real commander binding. An explicit operator choice is never overridden.
          const alt=candidates(catalog,'commander').find(item=>!item.reason);
          if(alt){restored.current=true;setKind('commander');setPicked(alt);}
        }
        return;
      }
      const last=readLast(workspaceId);
      if(!last?.target)return;
      const row=candidates().find(item=>!item.reason&&dispatchKey(item.target)===dispatchKey(last.target));
      if(!row)return;
      restored.current=true;setPicked(row);
    },[fresh,catalog,kind,picked,journal,workspaceId,prefill]);
    const available=candidates(),current=picked&&available.find(row=>row.key===picked.key),chosenValid=!!current&&!current.reason&&fresh;
    const latestInput=useRef({text,targetKey:picked?.key,taskKey});latestInput.current={text,targetKey:picked?.key,taskKey};
    const selectedTask=tasks.find(row=>row.key===taskKey);
    async function prepare(){if(!chosenValid||!text.trim()||text.length>30000||flight.current||journal)return;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;try{const textHash=await dispatchTextHash(text);if(!globalThis.crypto?.randomUUID)throw new Error('安全 operationId 能力不可用');if(valid(ticket)&&latestInput.current.text===text&&latestInput.current.targetKey===picked.key&&latestInput.current.taskKey===taskKey){setConfirmation({operationId:globalThis.crypto.randomUUID(),targetKey:picked.key,target:picked.target,text,textHash,taskRef:selectedTask?.ref,taskLabel:selectedTask?.label,presentation:{workspaceId,workspaceLabel:picked.workspaceLabel||group,target:{...picked.target},slot:picked.slot,sessionTitle:picked.sessionTitle,sessionId:picked.sessionId}});setAck(false);setStep(3);}}catch(error){if(valid(ticket))setError(error.message);}finally{flight.current=false;if(valid(ticket))setBusy(false);}}
    function persist(work){write(storeKey(workspaceId),work);setJournal(work);}
    async function consume(work,result){
      const c=result?.command,p=work.payload;
      if(c?.operationId!==p.operationId||c.workspaceId!==p.workspaceId||c.text!==p.text||dispatchKey(c.target)!==dispatchKey(p.target)||work.textHash&&c.textHash!==work.textHash)throw new Error('回执未匹配原请求、目标、正文及 SHA256；保留原 ID 查证');
      if(p.taskRef&&!['workspaceId','missionId','missionGeneration','taskEntityId','taskGeneration','taskId'].every(key=>p.taskRef[key]===c.taskIdentity?.[key]))throw new Error('回执任务身份与确认任务不匹配；保留原 ID 查证');
      const displayed={...result,presentation:work.presentation};
      const next={...work,verifiedNotRegistered:false,receipt:displayed};write(storeKey(workspaceId),next);
      // Remember the shape of a SUCCESSFUL dispatch (target type + resolved target),
      // so the next one starts where this one ended. A rejected attempt never writes it.
      if(c.status==='accepted')writeLast(workspaceId,{kind:p.target.kind,target:p.target});
      if(work.draftAdoption)recordDraftOperation?.(work.draftAdoption,p.operationId,c.status);
      const enriched=await enrich(displayed);
      if(valid(work.ticket??epoch.current)){setJournal(next);setReceipt(enriched);setNotice(result.replayed?'已回放原回执，未重复投递':result.notice||'回执已保存');}
    }
    async function send(event){event?.preventDefault();if(flight.current||!enabled||!ack||!confirmation||confirmation.text!==text||confirmation.targetKey!==picked?.key||!chosenValid||journal||journalError)return;
      flight.current=true;setBusy(true);setError('');const ticket=epoch.current;let work;
      try{
        // Workspace gate BEFORE any target work: an uninitialized workspace cannot
        // accept a command, and discovering that only at the host costs a full
        // round trip and leaves the operator with an unexplained "下发中…".
        // Best effort by design: if the status read itself fails the host is still the
        // authoritative gate, so an older host must not lose the ability to dispatch.
        const status=await readGate().catch(()=>null);
        if(status){
          if(valid(ticket))setGate(status);
          if(status.initialized!==true)throw Object.assign(new Error(dispatchGateAdvice('WORKSPACE_NOT_INITIALIZED')),{status:409,detail:{code:'WORKSPACE_NOT_INITIALIZED'}});
          if(status.writable!==true)throw Object.assign(new Error(dispatchGateAdvice('ROOT_NOT_WRITABLE')),{status:403,detail:{code:'ROOT_NOT_WRITABLE'}});
        }
        const data=await loadTargets(ticket);if(!valid(ticket))return;
        if(!candidates(data).some(row=>row.key===picked.key&&!row.reason)){setAck(false);throw new Error('BINDING_STALE：目标已变化，请刷新并重新选择、确认；原稿已保留');}
        const caps=await api();if(!valid(ticket))return;setCapability(caps);if(caps.features?.unifiedDispatch!==true||caps.taskDispatch?.enabled!==true)throw new Error('DISPATCH_DISABLED：统一下发未开启，未发送');
        if(read(workspaceId))throw new Error('原 journal 已有请求，必须先查证，不能覆盖');
        const payload={action:'task-dispatch',workspaceId,operationId:confirmation.operationId,target:confirmation.target,text:confirmation.text,confirmed:true,...(confirmation.taskRef?{taskRef:confirmation.taskRef}:{}),clientTimeZone:Intl.DateTimeFormat().resolvedOptions().timeZone||'UTC'};
        work={version:1,payload,presentation:confirmation.presentation,textHash:confirmation.textHash,ticket,draftAdoption:adoption.current?.value===payload.text?adoption.current.metadata:null};persist(work);
        const result=await api(payload);await consume(work,result);
      }catch(error){if(work&&error.status>=400&&error.status<500&&error.status!==408&&dispatchDefiniteRejections.has(error.detail?.code)){work={...work,rejection:{code:error.detail.code,status:error.status}};try{write(storeKey(workspaceId),work);if(valid(ticket))setJournal(work);}catch(storageError){if(valid(ticket))setJournalError(storageError.message);}}if(valid(ticket)){setError(dispatchFailure(error));if(work)setNotice('原下发请求已保留；仅查询或查证，不会自动重投。');}}finally{flight.current=false;if(valid(ticket))setBusy(false);}
    }
    async function queryPending(action){if(flight.current||!journal)return;flight.current=true;setBusy(true);setError('');try{const work={...journal,ticket:epoch.current};const result=await api({action,workspaceId,operationId:work.payload.operationId});await consume(work,result);}catch(error){if(error.status===404&&error.detail?.code==='OPERATION_NOT_FOUND'&&journal.rejection&&dispatchDefiniteRejections.has(journal.rejection.code)){try{persist({...journal,verifiedNotRegistered:true});setNotice('原请求曾被服务端明确拒绝，按原 ID 已确认未登记；可保留原稿返回目标修正。');}catch(storageError){setJournalError(storageError.message);}}setError(dispatchFailure(error)+'；普通未找到记录不授权重发。');}finally{flight.current=false;if(alive.current)setBusy(false);}}
    function correctRejected(){if(flight.current||!journal?.verifiedNotRegistered||!dispatchDefiniteRejections.has(journal.rejection?.code))return;try{write(storeKey(workspaceId),null);setJournal(null);setReceipt(null);setConfirmation(null);setPicked(null);setAck(false);setStep(1);setNotice('明确拒绝且未登记的旧请求已结束；原稿保留，需重新选择和确认。');}catch(error){setJournalError(error.message);}}
    function newRequest(){if(flight.current||!['accepted','rejected'].includes(receipt?.command?.status))return;try{write(storeKey(workspaceId),null);if(journal?.legacy)write('dsh-agent-team.commander-dispatch.v1:'+workspaceId,null);setJournal(null);setReceipt(null);setConfirmation(null);setAck(false);setStep(1);setNotice('新的下发需重新选择、确认；正文保留。');}catch(error){setJournalError(error.message);}}
    const copy=value=>clipboard(value,setNotice,setError);
    return h('section',{className:'atw-form-section','aria-label':'下发任务表单'},h('p',{role:'status'},'目标 → 正文 → 确认与回执'),
      !enabled?h('p',{role:'status'},reason+'；新下发已禁用，旧请求仍可查询。'):null,
      gateAdvice?h('p',{role:'alert'},gateAdvice):null,
      h('div',{className:'atw-row atw-actions'},h('button',{type:'button',onClick:refresh,disabled:busy},'刷新下发目标与能力'),h('span',null,'目标工作区：'+group)),
      !journal&&step<3&&picked?dispatchSummary({workspaceId,target:picked.target},{workspaceId,workspaceLabel:picked.workspaceLabel||group,target:picked.target,slot:picked.slot,sessionTitle:picked.sessionTitle,sessionId:picked.sessionId},{manual:true}):null,
      step===1?h('div',null,
        // 术语（操作者定义）：总指挥所在目录 = 指挥站；其余目录 = 工作区。
        h('p',{className:'atw-muted'},isStation?'当前签发目录：指挥站（总指挥所在）· 下发给总指挥，由它分派到各工作区的项目指挥。':'当前签发目录：工作区 · 「自动」下发给本工作区的项目指挥；目标类型选「指挥」可直接下发给指挥站的总指挥。'),
        h('label',{className:'atw-field'},'目标类型',h('select',{'aria-label':'下发目标类型',value:kind,disabled:busy||!!journal,onChange:e=>{userChose.current=true;setKind(e.target.value);setPicked(null);setQuery('');setConfirmation(null);setAck(false);}},...Object.entries({auto:'自动（本工作区项目指挥）',commander:'指挥（总指挥 / 项目指挥）',member:'成员',session:'会话'}).map(([value,label])=>h('option',{key:value,value},label)))),renderSessionPicker({h,candidates:available,selectedKey:chosenValid?picked.key:'',name:'下发目标',query,busy,onQuery:setQuery,onChoose:row=>{setPicked(row);setConfirmation(null);setAck(false);},onCopy:copy}),
        h('label',{className:'atw-field'},'关联任务（可选）',h('select',{'aria-label':'下发关联任务',value:taskKey,disabled:busy,onChange:e=>{setTaskKey(e.target.value);setConfirmation(null);}},h('option',{value:''},'不关联任务（无任务分组也可下发）'),...tasks.map(row=>h('option',{key:row.key,value:row.key},row.label)))),taskError?h('p',{role:'status'},taskError):null,
        picked&&!chosenValid?h('p',{role:'alert'},'目标已变化或不可用，请刷新并重新选择。'):null,
        h('button',{className:'atw-primary',type:'button',disabled:busy||!chosenValid||!!journal||!!gateAdvice,onClick:()=>setStep(2)},'下一步：正文')):null,
      step===2?h('div',null,h('label',{className:'atw-field'},'下发正文',h('textarea',{'aria-label':'下发正文',value:text,maxLength:30000,rows:7,onChange:e=>edit(e.target.value)})),h('p',null,text.length+' / 30000'),
        h('p',{className:'atw-muted atw-help'},'可在正文中增删执行或审核的身份要求。修改实际接收身份，请返回目标重新选择。'),
        h('button',{type:'button',disabled:busy||!!journal,onClick:()=>edit(text.trim()?text.replace(/\s+$/,'')+'\n'+SKELETON:SKELETON)},'插入可编辑任务模板'),
        h(DraftAssistant,{workspaceId,kind:'command-message',contextKey:JSON.stringify(['task-dispatch',workspaceId,picked?.target,taskKey]),value:text,onApply:edit,onAdoption:(metadata,value)=>{adoption.current=metadata?{metadata,value}:null},active:active&&!journal}),h('button',{type:'button',disabled:busy,onClick:()=>setStep(1)},'返回目标'),h('button',{className:'atw-primary',type:'button',disabled:busy||!text.trim()||text.length>30000||!chosenValid||!!gateAdvice,onClick:prepare},'下一步：确认')):null,
      step===3?h('div',null,confirmation&&!journal?h('form',{className:'atw-form-section',onSubmit:send},h('h3',null,'确认下发'),dispatchSummary({workspaceId:confirmation.presentation.workspaceId,target:confirmation.target},confirmation.presentation,{manual:true}),h('details',{className:'atw-disclosure'},h('summary',null,'确认目标与请求技术详情'),h('pre',{className:'atw-technical'},stringify({target:confirmation.target,sessionId:confirmation.presentation.sessionId,taskRef:confirmation.taskRef})),h('p',{className:'atw-id'},'operationId：'+confirmation.operationId),h('p',{className:'atw-id'},'textHash：'+confirmation.textHash),h('button',{type:'button',onClick:()=>copy(confirmation.operationId)},'复制确认 operationId')),h('pre',{style:{whiteSpace:'pre-wrap'}},confirmation.text),h('p',null,confirmation.taskRef?'关联任务：'+(confirmation.taskLabel||confirmation.taskRef.taskId):'未关联任务'),h('label',null,h('input',{type:'checkbox','aria-label':'确认真实下发',checked:ack,disabled:busy||!!journal,onChange:e=>setAck(e.target.checked)}),'确认向该目标下发以上正文；接收不代表完成。'),h('div',{className:'atw-row atw-actions'},h('button',{type:'button',disabled:busy||!!journal,onClick:()=>{setAck(false);setStep(2);}},'返回编辑'),h('button',{type:'submit',className:'atw-primary',disabled:busy||!enabled||!ack||!chosenValid||!!journal||!!journalError||!!gateAdvice},busy?'下发中…':'确认下发任务'))):null,
        journal?h('div',{role:'status'},h('p',{className:'atw-id'},'原请求：'+journal.payload.operationId),!receipt?dispatchSummary({workspaceId:journal.payload.workspaceId,target:journal.payload.target},journal.presentation,{manual:true}):null,h('p',null,'查询状态读取已保存回执；查证会向宿主核对原请求，不会重新下发。'),h('button',{type:'button',disabled:busy,onClick:()=>queryPending('task-dispatch-status')},'查询原请求状态'),h('button',{type:'button',disabled:busy,onClick:()=>queryPending('task-dispatch-reconcile')},'按原请求查证'),journal.verifiedNotRegistered?h('button',{type:'button',disabled:busy,onClick:correctRejected},'修正未登记的拒绝并返回目标'):null,h('details',{className:'atw-disclosure'},h('summary',null,'原请求正文与目标'),h('pre',{className:'atw-technical'},stringify(journal.payload)))):null,
        receipt?h(DispatchRecord,{record:receipt,hideQueryActions:true,onUpdate:result=>consume({...journal,ticket:epoch.current},result).catch(error=>setError(dispatchFailure(error)))}):null,
        ['accepted','rejected'].includes(receipt?.command?.status)?h('button',{type:'button',disabled:busy,onClick:newRequest},'明确开始另一条下发'):null):null,
      journalError?h('p',{role:'alert'},journalError):null,error?h('p',{role:'alert'},error):null,notice?h('p',{role:'status'},notice):null);
  }
  return {TaskDispatch,DispatchRecord,DispatchTracking,DispatchModal};
}

// Main API keeps legacy string errors at the top level; session-link uses an
// object envelope. Normalize both without losing recovery/CAS evidence.
function workbenchApiError(payload,status) {
  const detail=payload?.error&&typeof payload.error==='object'?{...payload.error}:{message:typeof payload?.error==='string'?payload.error:payload?.message};
  for(const key of ['code','currentRevision','operationId','rootResult','reasons'])if(payload?.[key]!==undefined&&detail[key]===undefined)detail[key]=payload[key];
  const error=new Error(detail.message||`HTTP ${status}`);
  return Object.assign(error,{...detail,message:detail.message||`HTTP ${status}`,detail,status,envelope:payload});
}

function orgBindingPreview(snapshot,workspaceId,kind) {
  const slot=kind==='overall-commander'?'overall-commander':'project-commander',key=slot+':'+(slot==='overall-commander'?'*':workspaceId),revision=snapshot?.roots?.slotRevisions?.[key];
  const current=snapshot?.roots?.bindings?.find(row=>row.slot===slot&&(slot==='overall-commander'||row.workspaceId===workspaceId))||null;
  return {slot,current,revision:Number.isSafeInteger(revision)&&revision>=0?revision:null};
}

function createOrgBindingWorkbench(React,{api,collaborationApi}) {
  const h=React.createElement,{useState,useRef,useEffect}=React;
  const journalKey=id=>'dsh-agent-team.org-binding.v1:'+id,draftKey=id=>'dsh-agent-team.org-binding-draft.v1:'+id;
  const encode=value=>JSON.stringify(value,null,2),failure=error=>[error.code,error.status?'HTTP '+error.status:null,error.message,Number.isSafeInteger(error.currentRevision)?'当前版本 '+error.currentRevision:null].filter(Boolean).join(' · ');
  const rejected=new Set(['BINDING_STALE','INVALID_REVISION','ROOT_REQUIRED','SESSION_NOT_FOUND','SESSION_ARCHIVED','SESSION_ALREADY_BOUND','CONFIRM_REQUIRED','INVALID_FIELD','MANAGEMENT_FORBIDDEN','WORKSPACE_FORBIDDEN']);
  const write=(key,value)=>{if(!globalThis.localStorage?.setItem)throw Error('本地存储不可用，停止新写入');const text=JSON.stringify(value);globalThis.localStorage.setItem(key,text);if(globalThis.localStorage.getItem(key)!==text)throw Error('原请求无法持久保存，停止新写入');};
  const restore=id=>{const raw=globalThis.localStorage?.getItem(journalKey(id)),value=raw?JSON.parse(raw):null,p=value?.payload;if(value&&(!p||p.workspaceId!==id||!['org-bind','org-unbind'].includes(p.action)||!p.requestId||!p.sessionId||!['commander','overall-commander'].includes(p.kind)||p.confirmed!==true))throw Error('组织原请求记录损坏，停止新写入并保留原记录');return value;};
  // Provisioning every workspace from one gesture: the operator picks ONE model, and each
  // workspace gets its own project commander pinned to it. Existing commanders are kept
  // unless the operator explicitly asks to replace them.
  function ProjectCommanders({workspaceId,disabled,standalone=false,workspaceList=null,statusRows=null,onChanged}) {
    const [opened,setOpen]=useState(standalone),[catalog,setCatalog]=useState(null),[provider,setProvider]=useState(''),[model,setModel]=useState(''),[effort,setEffort]=useState(''),[busy,setBusy]=useState(false),[rows,setRows]=useState([]),[error,setError]=useState('');
    const [filter,setFilter]=useState('all'),[query,setQuery]=useState('');
    // Scope selection. The server treats an empty workspaceIds list as "all", so the UI
    // always sends an explicit list and refuses to write when nothing is selected.
    const status=(Array.isArray(statusRows)?statusRows:[]);
    const scope=(Array.isArray(workspaceList)?workspaceList:[]).map(row=>{
      const live=status.find(item=>item.workspaceId===row.id)||null;
      return {id:row.id,label:row.title||row.path||row.id,path:row.path||live?.path||'',
        initialized:live?.enabled,
        // 指挥站 = 全局总指挥绑定落在的那个注册目录（术语见 client.js 的说明）。
        station:live?.overallCommander?true:live?.commanderKnown===true?false:null,
        commander:live?.projectCommander?true:live?.commanderKnown===true?false:null,
        modelState:live?.projectCommander?.modelState??null}
    });
    const [scopePick,setScopePick]=useState(null);
    const chosen=(scopePick??[]).filter(id=>scope.some(row=>row.id===id));
    const none=Array.isArray(workspaceList)&&chosen.length===0;
    const chosenRows=scope.filter(row=>chosen.includes(row.id));
    // 创建项目指挥是「启用协作之后」的动作：未启用的目录服务端会以
    // CAPABILITY_UNAVAILABLE / WORKSPACE_NOT_INITIALIZED 拒绝，所以按钮先禁用并说明原因，
    // 而不是让操作者点一次、读一条错误码。状态未知（null）按“未确认”处理。
    const notEnabled=chosenRows.filter(row=>row.initialized!==true);
    const allEnabled=chosenRows.length>0&&notEnabled.length===0;
    const toggleScope=id=>setScopePick(chosen.includes(id)?chosen.filter(item=>item!==id):[...chosen,id]);
    const setAll=on=>setScopePick(on?scope.map(row=>row.id):[]);
    const pickBy=predicate=>setScopePick(scope.filter(predicate).map(row=>row.id));
    const enabledCount=scope.filter(row=>row.initialized===true).length;
    const disabledCount=scope.filter(row=>row.initialized===false).length;
    const boundCount=scope.filter(row=>row.commander===true).length;
    const needle=query.trim().toLocaleLowerCase();
    const filteredScope=scope.filter(row=>{
      if(filter==='disabled'&&row.initialized!==false)return false;
      if(filter==='enabled'&&row.initialized!==true)return false;
      if(filter==='unbound'&&row.commander!==false)return false;
      if(!needle)return true;
      return [row.label,row.path,row.id].some(value=>String(value||'').toLocaleLowerCase().includes(needle));
    });
    const open=opened;
    useEffect(()=>{
      if(!open||catalog)return;let live=true;
      collaborationApi({action:'model-catalog',workspaceId}).then(result=>{
        if(!live)return;
        const groups=(Array.isArray(result?.groups)?result.groups:[]).filter(group=>Array.isArray(group.models)&&group.models.length);
        if(!groups.length)throw Error('模型列表为空，请先在宿主确认可用模型');
        const first=groups[0],picked=first.models[0];
        setCatalog(groups);setProvider(first.id);setModel(picked.id);setEffort(picked.defaultEffort||'');
      }).catch(error=>{if(live)setError(failure(error))});
      return()=>{live=false};
    },[open,workspaceId,catalog]);
    const groups=catalog||[],group=groups.find(row=>row.id===provider)||null,models=group?.models||[],picked=models.find(row=>row.id===model)||null;
    // The host catalog reports efforts as {id,name} objects (session-root-service.js:384).
    // Rendering the object itself is React error #31, so normalize to {id,name} and never
    // pass a raw catalog entry as a child.
    const efforts=(picked?.efforts||[]).map(item=>typeof item==='string'?{id:item,name:item}:(item&&typeof item==='object'?{id:item.id==null?'':String(item.id),name:String(item.name??item.id??'')}:null)).filter(item=>item&&item.id);
    async function run(){
      if(busy||disabled||none||!allEnabled)return;setBusy(true);setError('');
      // 创建 = 建会话 + 立刻把身份说明作为第一条消息投递，不再提供“只建不发”的选项。
      try{const result=await api({action:'project-commanders-ensure',workspaceId,...(scope.length?{workspaceIds:chosen}:{}),selection:{provider,model,...(effort?{reasoningEffort:effort}:{})},deliverIdentity:true});setRows(Array.isArray(result?.rows)?result.rows:[]);}
      catch(error){setError(failure(error))}
      finally{setBusy(false);onChanged?.()}
    }
    const enabledChosen=chosenRows.filter(row=>row.initialized===true);
    const [enableRows,setEnableRows]=useState([]);
    const [disableRows,setDisableRows]=useState([]);
    // Batch enable is a separate write path from provisioning: it never touches a
    // workspace whose preview reports a path violation.
    async function runWorkspaces(){
      if(busy||disabled||none)return;setBusy(true);setError('');
      try{
        const result=await api({action:'workspaces-ensure',workspaceId,...(scope.length?{workspaceIds:chosen}:{})});
        setEnableRows(Array.isArray(result?.rows)?result.rows:[]);
      }
      catch(error){setError(failure(error))}
      finally{setBusy(false);onChanged?.()}
    }
    async function runDisableWorkspaces(){
      if(busy||disabled||none||!enabledChosen.length)return;setBusy(true);setError('');
      try{
        const result=await api({action:'workspaces-disable',workspaceId,workspaceIds:enabledChosen.map(row=>row.id)});
        setDisableRows(Array.isArray(result?.rows)?result.rows:[]);
      }
      catch(error){setError(failure(error))}
      finally{setBusy(false);onChanged?.()}
    }
    const identityLine=row=>{
      if(!row.identity)return '';
      if(row.identity.status==='accepted')return ' · 身份说明已发送';
      if(row.identity.status==='skipped')return ' · 身份说明未发送';
      return ` · 身份说明${row.identity.status}${row.identity.code?' '+row.identity.code:''}`;
    };
    const lines=rows.map(row=>{
      const workspace=scope.find(item=>item.id===row.workspaceId)?.label||row.workspaceId;
      const outcome=row.status==='bound'?'已创建并绑定':row.status==='kept'?'已保留':`失败 ${row.code||''}`;
      return `${workspace} · 项目指挥 · ${outcome}${row.status==='failed'&&row.message?' · '+row.message:identityLine(row)}`;
    });
    const enableLines=enableRows.map(row=>`${row.workspaceId} · ${row.status==='enabled'?(row.kept?'已启用（保留）':'已启用'):row.status==='blocked'?'阻断 '+(row.code||''):'失败 '+(row.code||'')} · ${row.enabledAt||row.message||''}`);
    const disableLines=disableRows.map(row=>`${row.workspaceId} · ${row.status==='disabled'?(row.kept?'未启用（无需关闭）':'已关闭协作'):'失败 '+(row.code||'')} · ${row.disabledAt||row.message||''}`);
    const filterTabs=[
      ['all',`全部 ${scope.length}`],
      ['disabled',`未启用 ${disabledCount}`],
      ['enabled',`已启用 ${enabledCount}`],
      ['unbound',`无指挥 ${scope.filter(row=>row.commander===false).length}`],
    ];
    const body=h('section',{className:'atw-form-section atw-bulk-wrap','aria-label':'批量项目指挥官'},
      h('div',{className:'atw-bulk-intro'},
        h('p',{className:'atw-muted'},'此处展示全部注册目录（含未启用协作目录）。先勾选目标，再按步骤启用协作或配置项目指挥；单行失败不影响其它行。'),
        scope.length?h('div',{className:'atw-bulk-stats'},
          h('span',{className:'atw-mini-badge atw-status-chip','data-state':'ready'},`已启用 ${enabledCount}`),
          h('span',{className:'atw-mini-badge atw-status-chip','data-state':'inactive'},`未启用 ${disabledCount}`),
          h('span',{className:'atw-mini-badge atw-status-chip','data-state':boundCount?'ready':'inactive'},`已绑指挥 ${boundCount}`)):null),
      scope.length?h('div',{className:'atw-bulk-card'},
        h('div',{className:'atw-bulk-card-head'},
          h('h4',null,'1. 选择指挥站 / 工作区'),
          h('div',{className:'atw-bulk-quick-actions'},
            h('button',{type:'button',className:'atw-link',disabled:busy,onClick:()=>setAll(true)},'全选'),
            h('button',{type:'button',className:'atw-link',disabled:busy||!disabledCount,onClick:()=>pickBy(row=>row.initialized===false)},'选未启用'),
            h('button',{type:'button',className:'atw-link',disabled:busy||!enabledCount,onClick:()=>pickBy(row=>row.initialized===true)},'选已启用'),
            h('button',{type:'button',className:'atw-link',disabled:busy||!chosen.length,onClick:()=>setAll(false)},'清空'))),
        h('div',{className:'atw-bulk-toolbar'},
          h('input',{type:'search','aria-label':'搜索批量设置目录',placeholder:'按目录名或路径筛选…',value:query,onChange:event=>setQuery(event.target.value)}),
          h('div',{className:'atw-bulk-filters',role:'group','aria-label':'按协作状态筛选'},
            ...filterTabs.map(([key,label])=>h('button',{type:'button',key,'aria-pressed':filter===key,onClick:()=>setFilter(key)},label)))),
        h('div',{className:'atw-bulk-quick atw-muted'},
          h('span',null,`启用范围 · 已选 ${chosen.length}/${scope.length} 个目录（指挥站 + 工作区）`),
          filteredScope.length!==scope.length?h('span',null,`当前筛选显示 ${filteredScope.length} 项`):null),
        filteredScope.length?h('div',{className:'atw-bulk-grid'},...filteredScope.map(row=>{
          const selected=chosen.includes(row.id);
          const showPath=row.path&&row.path!==row.label;
          return h('label',{key:row.id,title:row.path||row.label,className:'atw-bulk-item','data-selected':selected?'true':undefined},
            h('input',{type:'checkbox',style:{marginTop:2},checked:selected,disabled:busy,onChange:()=>toggleScope(row.id)}),
            h('span',{className:'atw-bulk-item-head'},
              h('span',{className:'atw-bulk-item-title'},row.label),
              h('span',{className:'atw-mini-badge atw-status-chip','data-state':row.station?'ready':'inactive'},row.station?'指挥站':'工作区')),
            showPath?h('span',{className:'atw-bulk-item-path',title:row.path},row.path):null,
            h('span',{className:'atw-bulk-item-badges'},
              h('span',{className:'atw-mini-badge atw-status-chip','data-state':row.initialized===true?'ready':row.initialized===false?'inactive':'unknown'},row.initialized===true?'协作 已启用':row.initialized===false?'协作 未启用':'协作 未知'),
              h('span',{className:'atw-mini-badge atw-status-chip','data-state':row.commander===true?(row.modelState==='ready'?'ready':'unknown'):row.commander===false?'inactive':'unknown'},row.commander===true?(row.modelState==='ready'?'项目指挥 已绑定':'项目指挥 已绑定（模型未确认）'):row.commander===false?'项目指挥 无':'项目指挥 未知')));
        })):h('p',{className:'atw-empty'},'当前筛选条件下没有匹配的目录。')) : null,
      h('div',{className:'atw-bulk-ops'},
        h('div',{className:'atw-bulk-panel'},
          h('h4',null,'2. 启用 / 关闭目录协作'),
          h('p',{className:'atw-muted'},'启用会为目录写入协作标记与任务账本脚手架；关闭仅移除协作标记，保留项目账本与历史数据，可随时重新启用。'),
          none?h('p',{className:'atw-muted'},'勾选要操作的指挥站或工作区后继续。'):null,
          h('div',{className:'atw-bulk-panel-foot'},
            h('button',{type:'button',disabled:busy||disabled||none,onClick:runWorkspaces},busy?'处理中…':`启用选中的 ${chosen.length} 个目录协作`),
            h('button',{type:'button',className:'atw-danger',disabled:busy||disabled||!enabledChosen.length,title:enabledChosen.length?'关闭所选已启用目录的团队协作（保留账本与历史）':'所选目录均未启用协作',onClick:runDisableWorkspaces},busy?'处理中…':`关闭选中的 ${enabledChosen.length} 个目录协作`))),
        h('div',{className:'atw-bulk-panel'},
          h('h4',null,'3. 配置模型并批量分配项目指挥'),
          h('p',{className:'atw-muted'},'创建项目指挥会新建一个会话，并把身份说明作为它的第一条消息投递过去。'),
          // 未启用协作的目录不能创建项目指挥：先点“启用协作”，按钮会变成可用。
          notEnabled.length?h('p',{role:'status',className:'atw-bulk-notice'},'以下目录尚未启用协作，需先启用才能创建项目指挥：'+notEnabled.map(row=>row.label).join('、')):null,
          catalog===null?h('p',{role:'status',className:'atw-muted'},error?'模型列表读取失败：'+error:'正在读取模型列表…'):
          h('div',{className:'atw-bulk-models'},
            h('label',{className:'atw-field'},h('span',null,'模型提供方'),h('select',{'aria-label':'批量模型提供方',value:provider,disabled:busy,onChange:event=>{const next=groups.find(row=>row.id===event.target.value),first=next?.models?.[0];setProvider(event.target.value);setModel(first?.id||'');setEffort(first?.defaultEffort||'')}},...groups.map(row=>h('option',{key:row.id,value:row.id},row.name||row.id)))),
            h('label',{className:'atw-field'},h('span',null,'模型'),h('select',{'aria-label':'批量模型',value:model,disabled:busy,onChange:event=>{setModel(event.target.value);setEffort((models.find(row=>row.id===event.target.value)?.defaultEffort)||'')}},...models.map(row=>h('option',{key:row.id,value:row.id},row.name||row.id)))),
            efforts.length?h('label',{className:'atw-field'},h('span',null,'推理力度'),h('select',{'aria-label':'批量推理力度',value:effort,disabled:busy,onChange:event=>setEffort(event.target.value)},h('option',{value:''},'默认'),...efforts.map(item=>h('option',{key:item.id,value:item.id},item.name||item.id)))):null),
          h('div',{className:'atw-bulk-panel-foot'},
            h('button',{type:'button',className:'atw-primary',disabled:busy||disabled||none||!provider||!model||!allEnabled,title:allEnabled?'':'先启用所选目录的协作，再创建项目指挥',onClick:run},busy?'正在创建…':`为选中的 ${chosen.length} 个目录创建项目指挥`)))),
      enableLines.length?h('div',{className:'atw-bulk-card'},h('h4',null,'协作启用结果'),h('pre',{className:'atw-technical'},enableLines.join('\n'))):null,
      disableLines.length?h('div',{className:'atw-bulk-card'},h('h4',null,'协作关闭结果'),h('pre',{className:'atw-technical'},disableLines.join('\n'))):null,
      lines.length?h('div',{className:'atw-bulk-card'},h('h4',null,'项目指挥结果'),h('pre',{className:'atw-technical'},lines.join('\n'))):null,
      error?h('p',{role:'alert',className:'atw-banner atw-error'},error):null);
    if(standalone)return body;
    return h('details',{className:'atw-disclosure',onToggle:event=>setOpen(event.currentTarget.open)},
      h('summary',null,'批量启用 / 关闭协作与创建项目指挥（指挥站 + 工作区）'),
      open?body:null);
  }

  function OrgBindings({workspaceId,active=true,onBindingsChange}) {
    const [open,setOpen]=useState(false),[snapshot,setSnapshot]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[fresh,setFresh]=useState(false)
    // Binding a commander is an authority write; telling the session what it is, is a
    // separate act the operator opts into. Default on, so the bound commander can answer
    // "who am I" without anyone pasting the rules in by hand.
    const [identityChecked,setIdentityChecked]=useState(true),[identityResult,setIdentityResult]=useState(null),[ack,setAck]=useState(false),[journal,setJournal]=useState(null),[journalError,setJournalError]=useState('');
    const [draft,setDraft]=useState(()=>{try{return {...{kind:'commander',mode:'bind',sessionId:'',declaredBy:''},...JSON.parse(globalThis.localStorage?.getItem(draftKey(workspaceId))||'{}')}}catch{return {kind:'commander',mode:'bind',sessionId:'',declaredBy:''}}});
    const alive=useRef(true),flight=useRef(false),epoch=useRef(0),context=useRef({workspaceId,active,open});context.current={workspaceId,active,open};
    const valid=ticket=>alive.current&&context.current.workspaceId===workspaceId&&context.current.active&&context.current.open&&ticket===epoch.current;
    const persist=value=>{write(journalKey(workspaceId),value);setJournal(value);};
    const edit=patch=>{const next={...draft,...patch};setDraft(next);setAck(false);try{write(draftKey(workspaceId),next)}catch(error){setError(error.message)}};
    async function inspect(ticket=epoch.current) {
      setFresh(false);
      const [org,roots,listed]=await Promise.all([api({action:'org',workspaceId}),collaborationApi({action:'session-root-inspect',workspaceId}),collaborationApi({action:'session-root-list',workspaceId})]);
      if(org.workspaceId!==workspaceId||org.error||org.errors?.length||!org.org||!Array.isArray(roots.bindings)||!roots.slotRevisions||listed.workspaceId!==workspaceId||!Array.isArray(listed.sessions))throw Error('组织或 roots 范围/来源不完整，请刷新，停止新写入');
      const next={org:org.org,roots,sessions:listed.sessions};
      if(valid(ticket)){setSnapshot(next);setFresh(true);setAck(false);onBindingsChange?.(roots.bindings);}
      return next;
    }
    async function refresh(){if(flight.current)return false;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;try{await inspect(ticket);return valid(ticket)}catch(error){if(valid(ticket))setError(failure(error));return false}finally{flight.current=false;if(alive.current)setBusy(false)}}
    useEffect(()=>{alive.current=true;return()=>{alive.current=false;epoch.current++}},[]);
    useEffect(()=>{const ticket=++epoch.current;if(!active||!open)return;setAck(false);setError('');try{setJournal(restore(workspaceId));setJournalError('')}catch(error){setJournalError(error.message)}inspect(ticket).catch(error=>{if(valid(ticket))setError(failure(error))});return()=>{epoch.current++;setFresh(false)}},[workspaceId,active,open]);
    const preview=orgBindingPreview(snapshot,workspaceId,draft.kind),legacy=snapshot?.org?.legacyBindings?.[draft.kind==='overall-commander'?'overallCommander':'commander'];
    // Organization writes are reserved by the host authority and settled by the org model. A
    // crash between the two leaves a record with no binding and no verdict; before this panel
    // offered a way out, such a row simply blocked every later action forever.
    const unsettledOps=(snapshot?.org?.orgOperations||[]).filter(row=>row.unsettled);
    async function settleOrg(row,action){
      if(flight.current)return;
      flight.current=true;setBusy(true);setError('');const ticket=epoch.current;
      try{
        const body={action,workspaceId,operationId:row.operationId,confirmed:true};
        if(action==='org-abandon')body.reason='界面收口无法核实的组织写操作';
        const result=await api(body);
        if(!valid(ticket))return;
        if(action==='org-reconcile'){
          const state=result.operation?.state??'unknown',message=result.operation?.error?.message;
          setNotice('已查证 '+row.operationId+'：'+state+(message?'——'+message:'')+(state==='unknown'?'（确认可以放弃时可作废本地记录）':''));
        }else setNotice('已作废 '+row.operationId+' 的本地记录；宿主上的绑定没有改动');
        await inspect(ticket);
      }catch(error){if(valid(ticket))setError(failure(error))}
      finally{flight.current=false;if(alive.current)setBusy(false)}
    }
    async function send(work,ticket){
      try{
        const result=await api(work.payload);
        if(!valid(ticket))return;
        // A success receipt does not replace a fresh authority read.
        const isLegacy=work.payload.legacyOnly===true;
        const binding=work.payload.action==='org-bind'?result.binding:result.revoked,slot=work.payload.kind==='commander'?'project-commander':'overall-commander';
        if(result.workspaceId!==workspaceId||isLegacy&&(result.legacyOnly!==true||result.rootsUnchanged!==true)||!isLegacy&&(!binding?.bindingId||binding.sessionId!==work.payload.sessionId||binding.workspaceId!==workspaceId||binding.slot!==slot||binding.revision!==work.payload.expectedRevision+1||work.payload.bindingId&&binding.bindingId!==work.payload.bindingId))throw Error('组织回执范围或身份不符；保留原请求查证');
        persist({...work,completed:true,receipt:result});setIdentityResult(result.identity??null);setNotice(result.replayed?'已回放原组织请求，没有重复变更':'组织操作已返回；以重新检测的 roots 为准');setAck(false);await inspect(ticket);
      }catch(error){
        if(!valid(ticket))return;
        const next={...work,...(error.operationId?{operationId:error.operationId,rootResult:error.rootResult}:{}),...(rejected.has(error.code)?{rejected:{code:error.code,currentRevision:error.currentRevision}}:{})};
        try{persist(next)}catch(error){setJournalError(error.message)}setFresh(false);setAck(false);setError(failure(error)+'；草稿和原请求已保留。');
      }
    }
    async function submit(event){event.preventDefault();if(flight.current||busy||!fresh||!ack||journal&&!journal.completed||journalError)return;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;
      try{
        const next=await inspect(ticket);if(!valid(ticket))return;
        const latest=orgBindingPreview(next,workspaceId,draft.kind),history=next.org.legacyBindings?.[draft.kind==='overall-commander'?'overallCommander':'commander'];
        if(draft.mode!=='legacy'&&(latest.revision===null||latest.revision!==preview.revision||(latest.current?.bindingId||null)!==(preview.current?.bindingId||null)||(latest.current?.sessionId||null)!==(preview.current?.sessionId||null)))throw Object.assign(Error('绑定已变化，请重新选择并确认；未发送写请求'),{code:'BINDING_STALE',currentRevision:latest.revision});
        const sessionId=draft.mode==='legacy'?history?.sessionId:draft.mode==='unbind'?latest.current?.sessionId:draft.sessionId;
        if(!sessionId||draft.mode==='legacy'&&history?.sessionId!==legacy?.sessionId||draft.mode==='bind'&&!next.sessions.some(row=>row.sessionId===sessionId))throw Error('目标已变化或不是当前授权根会话，请重新核对');
        const payload={action:draft.mode==='bind'?'org-bind':'org-unbind',workspaceId,requestId:globalThis.crypto?.randomUUID?.()||`org-${Date.now()}-${Math.random().toString(36).slice(2)}`,kind:draft.kind,sessionId,confirmed:true,declaredBy:draft.declaredBy||undefined,...(draft.mode==='legacy'?{legacyOnly:true}:{expectedRevision:latest.revision,...(draft.mode==='unbind'?{bindingId:latest.current.bindingId}:{}),...(draft.mode==='bind'&&identityChecked?{deliverIdentity:true}:{})})};
        const work={version:1,payload};persist(work);await send(work,ticket);
      }catch(error){if(valid(ticket)){setError(failure(error));setAck(false);if(error.code==='BINDING_STALE')edit({sessionId:''})}}finally{flight.current=false;if(alive.current)setBusy(false)}
    }
    async function recover(){if(flight.current||!journal||journal.completed)return;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;try{
      if(journal.operationId){const inspected=await collaborationApi({action:'session-root-inspect',workspaceId,operationId:journal.operationId});if(!valid(ticket))return;const operation=inspected.operation,payload=journal.payload;if(operation?.operationId!==journal.operationId||operation.input?.workspaceId!==workspaceId||operation.input?.sessionId!==payload.sessionId||operation.input?.slot!==(payload.kind==='commander'?'project-commander':'overall-commander')||operation.input?.expectedRevision!==payload.expectedRevision)throw Error('原 operationId 查证不匹配，停止补记');persist({...journal,inspection:inspected});setNotice('已查证原 operationId；仅补记原请求，不创建新请求。');}
      await send(journal,ticket);
    }catch(error){if(valid(ticket))setError(failure(error))}finally{flight.current=false;if(alive.current)setBusy(false)}}
    async function correct(){if(!journal?.completed&&!journal?.rejected)return;try{if(!await refresh())return;persist(null);edit({sessionId:''});setAck(false);setNotice('已保留草稿；请重新选择会话并人工确认。')}catch(error){setError(failure(error))}}
    const current=preview.current;
    // The selector below is a draft, not the truth: print both real slots so an
    // existing overall-commander binding can never read as 项目指挥.
    const allBindings=Array.isArray(snapshot?.roots?.bindings)?snapshot.roots.bindings:[];
    const actualSlot=slot=>allBindings.find(row=>row.slot===slot&&(slot==='overall-commander'||row.workspaceId===workspaceId))||null;
    const roleLabel=slot=>slot==='overall-commander'?'总指挥':slot==='project-commander'?'项目指挥':slot?.startsWith('role:')?slot.slice(5):'未绑定';
    const currentText=current?roleLabel(current.slot)+'已绑定':'当前角色未绑定';
    const actualText=['overall-commander','project-commander'].map(slot=>roleLabel(slot)+' '+(actualSlot(slot)?'已绑定（版本 '+actualSlot(slot).revision+'）':'未绑定')).join(' · ');
    return h('details',{className:'atw-disclosure',onToggle:event=>setOpen(event.currentTarget.open)},h('summary',null,'组织权限与遗留历史'),open?h('section',{className:'atw-form-section','aria-label':'组织绑定与历史'},
      h('p',null,'当前指挥身份只来自 roots。遗留信息仅供核对；组织角色映射不授予指挥权限。'),h('button',{type:'button',disabled:busy,onClick:refresh},'重新检测组织与 roots'),
      h('p',null,currentText),h('p',null,'槽位版本：'+(preview.revision??'未知，不能猜测 0')),h('p',null,'实际绑定 · '+actualText),
      current?h('details',{className:'atw-disclosure'},h('summary',null,'查看当前绑定详情'),h('pre',{className:'atw-technical'},encode(current))):null,
      h('form',{className:'atw-form-section',onSubmit:submit},h('label',{className:'atw-field'},'组织指挥角色',h('select',{'aria-label':'组织指挥角色',value:draft.kind,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({kind:e.target.value,sessionId:''})},h('option',{value:'commander'},'项目指挥'),h('option',{value:'overall-commander'},'总指挥'))),
        h('label',{className:'atw-field'},'组织操作',h('select',{'aria-label':'组织操作',value:draft.mode,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({mode:e.target.value})},h('option',{value:'bind'},'绑定 / 接任当前指挥'),h('option',{value:'unbind'},'撤销当前 roots 绑定'),h('option',{value:'legacy'},'仅清除遗留历史提示'))),
        draft.mode==='bind'?h('label',{className:'atw-field'},'组织候选根会话',h('select',{'aria-label':'组织候选根会话',value:draft.sessionId,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({sessionId:e.target.value})},h('option',{value:''},'请选择授权根会话'),...(snapshot?.sessions||[]).map((row,index)=>{
          const binding=allBindings.find(item=>item.sessionId===row.sessionId&&item.workspaceId===workspaceId);
          const title=row.title&&row.title!==row.sessionId?row.title:'会话 '+(index+1);
          return h('option',{key:row.sessionId,value:row.sessionId,disabled:row.archived===true},roleLabel(binding?.slot)+' · '+title);
        }))):null,
        h('label',{className:'atw-field'},'组织操作说明人（仅声明）',h('input',{'aria-label':'组织操作说明人',value:draft.declaredBy,maxLength:200,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({declaredBy:e.target.value})})),
        draft.mode==='legacy'?h('p',null,legacy?'此角色有待清除的遗留提示，当前指挥绑定继续有效。':'没有此角色的遗留提示'):null,
        h('label',null,h('input',{type:'checkbox','aria-label':'确认组织权限变更',checked:ack,disabled:busy||!fresh||!!journal&&!journal.completed,onChange:e=>setAck(e.target.checked)}),'我已核对真实目标、版本与操作范围'),
        draft.mode==='bind'?h('label',{title:'勾选后绑定成功即向该会话发一条身份说明；取消勾选则绑定只授予权限，会话里没有任何身份说明。'},h('input',{type:'checkbox','aria-label':'绑定后发送身份说明',checked:identityChecked,disabled:busy||!!journal&&!journal.completed,onChange:e=>setIdentityChecked(e.target.checked)}),'绑定后发送身份说明（总指挥 / 项目指挥的角色定义）'):null,
        identityResult?h('p',{role:'status'},'身份说明：'+(identityResult.status==='accepted'?'已发送':identityResult.status==='failed'||identityResult.status==='rejected'?'失败 '+(identityResult.code||''):identityResult.status)):null,
        h('button',{className:'atw-primary',type:'submit',disabled:busy||!ack||!fresh||!!journal&&!journal.completed||!!journalError||draft.mode==='bind'&&(!draft.sessionId||preview.revision===null)||draft.mode==='unbind'&&(!current||preview.revision===null)||draft.mode==='legacy'&&!legacy},'提交组织变更')),
      h('h3',null,'遗留信息待确认'),h('details',{className:'atw-disclosure'},h('summary',null,'查看遗留绑定原文'),h('pre',{className:'atw-technical'},encode(snapshot?.org?.legacyBindings||{}))),h('details',{className:'atw-disclosure'},h('summary',null,'组织投影和历史原文（只读）'),h('pre',{className:'atw-technical'},encode(snapshot?.org||{}))),
      journal?h('div',null,h('p',{className:'atw-id'},'原组织请求：'+journal.payload.requestId),journal.operationId?h('p',{className:'atw-id'},'原 operationId：'+journal.operationId):null,h('details',{className:'atw-disclosure'},h('summary',null,'原组织请求详情'),h('pre',{className:'atw-technical'},encode(journal.payload))),!journal.completed?h('button',{type:'button',disabled:busy||!!journal.rejected,onClick:recover},journal.operationId?'查证并补记原组织请求':'按原请求幂等重试'):null,journal.completed||journal.rejected?h('button',{type:'button',disabled:busy,onClick:correct},'重新核对并返回编辑'):null):null,
      unsettledOps.length?h('div',{className:'atw-form-section'},
        h('h3',null,'未结算的组织写操作（'+unsettledOps.length+'）'),
        h('p',{className:'atw-muted'},'这些记录停在半途：既没有绑定，也没有结论，会一直挡着后续动作。查证只读取目标槽位并把结论写回记录；作废只改本地记录，宿主上的绑定不动，也不会新建会话。'),
        unsettledOps.map(row=>h('div',{key:row.operationId,className:'atw-row'},
          h('span',{className:'atw-id'},(row.action==='org-bind'?'绑定':'撤销')+' · '+(row.slot||'未记录槽位')+' · '+row.state),
          h('span',{className:'atw-muted'},row.createdAt?new Date(row.createdAt).toLocaleString():''),
          row.error?.message?h('p',{className:'atw-muted'},row.error.message):null,
          h('button',{type:'button',disabled:busy,onClick:()=>settleOrg(row,'org-reconcile')},'查证'),
          h('button',{type:'button',disabled:busy,onClick:()=>settleOrg(row,'org-abandon')},'作废本地记录')))):null,
      !fresh?h('p',{role:'status'},'组织快照尚未重新核实；停止新写入。'):null,error?h('p',{role:'alert'},error):null,journalError?h('p',{role:'alert'},journalError):null,notice?h('p',{role:'status'},notice):null):null);
  }
  return {OrgBindings,ProjectCommanders};
}

function buildMemberTopology({rootId, members, projects, organization}) {
  const byId = new Map()
  for (const member of members) {
    if (member?.id && member.id !== rootId && !byId.has(member.id)) byId.set(member.id, member)
  }

  const children = new Map()
  for (const member of byId.values()) {
    const siblings = children.get(member.parentId) || []
    siblings.push(member)
    children.set(member.parentId, siblings)
  }

  const assignments = new Map()
  for (const project of projects) {
    for (const task of project.tasks || []) {
      if (!byId.has(task.assignee)) continue
      const assigned = assignments.get(task.assignee) || []
      assigned.push({...task, project: project.slug})
      assignments.set(task.assignee, assigned)
    }
  }

  const registeredRoles = new Map()
  const roleLabels = new Map()
  if (organization?.commander?.sessionId === rootId) {
    for (const role of organization.profile?.roles || []) {
      if (role.label) roleLabels.set(role.key, role.label)
      const sessionId = organization.roles?.[role.key]?.sessionId
      if (byId.get(sessionId)?.parentId === rootId) registeredRoles.set(sessionId, role.key)
    }
  }

  function agreedValue(tasks, field) {
    const value = tasks[0]?.[field]
    return typeof value === 'string' && value && tasks.every(task => task[field] === value) ? value : null
  }

  const visited = new Set()
  function groupsFor(parentId) {
    const teams = new Map()
    for (const member of children.get(parentId) || []) {
      if (visited.has(member.id)) continue
      visited.add(member.id)
      const history = assignments.get(member.id) || []
      const tasks = history.filter(task => task.status === 'in_progress')
      const assignmentEvidence = tasks.length ? tasks : history
      const team = agreedValue(assignmentEvidence, 'team')
      const roleKey = registeredRoles.get(member.id) || agreedValue(assignmentEvidence, 'role')
      const roleLabel = roleLabels.get(roleKey) || roleKey
      if (!teams.has(team)) teams.set(team, new Map())
      const roles = teams.get(team)
      const groupKey = team && roleKey ? 'role:' + roleKey : 'member:' + member.id
      if (!roles.has(groupKey)) roles.set(groupKey, {key: groupKey, roleLabel, entries: [], idle: 0})
      const group = roles.get(groupKey)
      group.entries.push({member, tasks, teams: groupsFor(member.id)})
      if (member.activity === 'idle') group.idle++
    }
    return [...teams].map(([team, roles]) => ({team, groups: [...roles.values()]}))
  }

  const teams = groupsFor(rootId)
  return {teams, unattached: [...byId.values()].filter(member => !visited.has(member.id))}
}

const ROLE_ACCENTS = ['role-0', 'role-1', 'role-2', 'role-3', 'role-4', 'role-5']
const DEFAULT_ROLE_LABELS = {
  analyst: '项目分析',
  architect: '项目架构',
  frontend: '前端开发',
  backend: '后端开发',
  test: '测试',
  audit: '审计',
  reviewer: '独立评审',
  executor: '执行者',
}

/**
 * 构建「强身份约束」的 XMind 分支架构树（总指挥 → 项目指挥 → 角色/有身份成员）。
 *
 * 规则（不伪造、不推断）：
 * 1. 只展示已启用协作且已绑定指挥身份的指挥站 / 工作区；未启用或未绑定的目录计数至 `stats.hiddenWorkspaces`。
 * 2. 下属成员必须具备已核实角色身份（组织角色绑定或账本任务角色）；无身份匿名会话不进入架构树，计数至 `stats.filteredAnonymous`。
 */
function buildIdentifiedOrgTree({
  workspaces = [],
  collabRows = [],
  overviewProjects = [],
  agentsByWorkspace = {},
  scopeWorkspaceId = null,
} = {}) {
  const wsList = Array.isArray(workspaces) ? workspaces : []
  const collabById = new Map((Array.isArray(collabRows) ? collabRows : []).map(row => [row.workspaceId, row]))
  const overviewById = new Map((Array.isArray(overviewProjects) ? overviewProjects : []).map(row => [row.id, row]))

  const stats = {
    stations: 0,
    commanders: 0,
    members: 0,
    running: 0,
    hiddenWorkspaces: 0,
    filteredAnonymous: 0,
  }

  function findSession(wsId, sessionId) {
    if (!sessionId) return null
    const ov = overviewById.get(wsId)
    const ovMatch = (ov?.sessions || []).find(s => s?.id === sessionId)
    const agentSnap = agentsByWorkspace?.[wsId]
    const rootMatch = agentSnap?.root?.id === sessionId ? agentSnap.root : null
    const memberMatch = (agentSnap?.members || []).find(m => m?.id === sessionId)
    return {
      title: rootMatch?.title || ovMatch?.title || memberMatch?.label || '',
      activity: rootMatch?.activity || ovMatch?.activity || memberMatch?.activity || 'unknown',
      lastEventTime: rootMatch?.lastEventTime || ovMatch?.lastEventTime || memberMatch?.lastEventTime || null,
      lastText: ovMatch?.lastText || memberMatch?.lastText || '',
      route: memberMatch?.route || null,
      raw: ovMatch || memberMatch || rootMatch || null,
    }
  }

  function buildIdentifiedSubtree(wsId, rootSessionId, accentSeed = 0, roleBindings = []) {
    const agentSnap = agentsByWorkspace?.[wsId]
    const ov = overviewById.get(wsId)
    const ledgerProjects = Array.isArray(ov?.ledger?.projects) ? ov.ledger.projects : []
    const organization = agentSnap?.organization || null

    // 优先采用 agents 接口返回的真实子成员列表；若尚未拉取则回退至 overview 中挂在 rootSessionId 下的真实子会话。
    let rawMembers = Array.isArray(agentSnap?.members) ? agentSnap.members : null
    if (!rawMembers && Array.isArray(ov?.sessions)) {
      rawMembers = ov.sessions
        .filter(s => s?.id && s.id !== rootSessionId && s.parentId)
        .map(s => ({
          id: s.id,
          parentId: s.parentId,
          label: s.title || '',
          activity: s.activity || 'unknown',
          lastEventTime: s.lastEventTime || null,
          lastText: s.lastText || '',
          mode: s.mode || null,
          route: s.route || null,
        }))
    }
    rawMembers = Array.isArray(rawMembers) ? rawMembers : []

    const roleLabelByKey = new Map(Object.entries(DEFAULT_ROLE_LABELS))
    for (const role of organization?.profile?.roles || []) {
      if (role?.key && role?.label) roleLabelByKey.set(role.key, role.label)
    }

    const registeredIds = new Set()
    if (organization?.commander?.sessionId === rootSessionId) {
      for (const role of organization.profile?.roles || []) {
        const sid = organization.roles?.[role.key]?.sessionId
        if (sid) registeredIds.add(sid)
      }
    }

    const topology = rawMembers.length
      ? buildMemberTopology({
          rootId: rootSessionId,
          members: rawMembers,
          projects: ledgerProjects,
          organization,
        })
      : { teams: [], unattached: [] }

    // 未挂到当前指挥官的散落子会话按未核实统计，不混入架构树。
    stats.filteredAnonymous += topology.unattached.length

    let roleIndex = accentSeed
    const seenSessionIds = new Set()

    function convertTeams(teams, parentPath) {
      const result = []
      for (const teamBlock of teams) {
        for (const group of teamBlock.groups) {
          // 强身份约束：没有组织角色绑定且没有账本角色身份的成员，不绘制到成员拓扑树上。
          if (!group.roleLabel) {
            stats.filteredAnonymous += countEntries(group.entries)
            continue
          }
          const accent = ROLE_ACCENTS[roleIndex++ % ROLE_ACCENTS.length]
          if (group.entries.length === 1) {
            const entry = group.entries[0]
            result.push(convertMember(entry, group.roleLabel, teamBlock.team, accent, `${parentPath}/${group.key}`))
          } else {
            const groupPath = `${parentPath}/${group.key}`
            const children = group.entries.map(entry =>
              convertMember(entry, group.roleLabel, teamBlock.team, accent, groupPath))
            result.push({
              id: `role:${wsId}:${groupPath}`,
              kind: 'role-group',
              identity: group.roleLabel,
              identitySource: group.entries.some(e => registeredIds.has(e.member.id)) ? 'org' : 'ledger',
              title: `${group.roleLabel} · ${group.entries.length} 人`,
              subtitle: [teamBlock.team ? `团队 ${teamBlock.team}` : null, `空闲 ${group.idle}/${group.entries.length}`].filter(Boolean).join(' · '),
              workspaceId: wsId,
              sessionId: null,
              activity: group.entries.some(e => e.member.activity === 'running') ? 'running' : group.idle > 0 ? 'idle' : 'inactive',
              modelState: null,
              route: null,
              tasks: [],
              accent,
              children,
            })
          }
        }
      }
      return result
    }

    function countEntries(entries) {
      let total = 0
      for (const entry of entries) {
        total += 1
        for (const t of entry.teams || []) {
          for (const g of t.groups || []) total += countEntries(g.entries || [])
        }
      }
      return total
    }

    function convertMember(entry, roleLabel, teamName, accent, parentPath) {
      const m = entry.member
      seenSessionIds.add(m.id)
      stats.members += 1
      if (m.activity === 'running') stats.running += 1
      const idSource = registeredIds.has(m.id) ? 'org' : 'ledger'
      return {
        id: `member:${wsId}:${m.id}`,
        kind: 'member',
        identity: roleLabel,
        identitySource: idSource,
        title: m.label && m.label !== m.id ? m.label : roleLabel,
        subtitle: [teamName ? `团队 ${teamName}` : null, idSource === 'org' ? '组织角色绑定' : '账本任务身份'].filter(Boolean).join(' · '),
        workspaceId: wsId,
        sessionId: m.id,
        activity: m.activity || 'unknown',
        modelState: null,
        route: m.route || null,
        tasks: Array.isArray(entry.tasks) ? entry.tasks : [],
        lastEventTime: m.lastEventTime || null,
        lastText: m.lastText || '',
        raw: m,
        accent,
        children: convertTeams(entry.teams || [], `${parentPath}/${m.id}`),
      }
    }

    const subagentNodes = convertTeams(topology.teams, wsId)

    // 顶级角色执行会话（parentId 为 null，通过 roots role:* 绑定或组织角色绑定存在）：
    // 它们不是指挥官的子会话，之前被 parentId===rootId 过滤掉了，这里统一挂载到对应项目指挥下。
    const topLevelRoleEntries = new Map()
    for (const binding of Array.isArray(roleBindings) ? roleBindings : []) {
      const sid = binding?.sessionId
      if (!sid || sid === rootSessionId || seenSessionIds.has(sid)) continue
      const roleKey = binding.role || (typeof binding.slot === 'string' && binding.slot.startsWith('role:') ? binding.slot.slice(5) : null)
      if (!roleKey) continue
      topLevelRoleEntries.set(sid, {
        sessionId: sid,
        roleKey,
        roleLabel: roleLabelByKey.get(roleKey) || roleKey,
        identitySource: 'roots',
        bindingId: binding.bindingId || null,
        modelState: binding.modelState || null,
      })
    }
    if (organization?.roles && typeof organization.roles === 'object') {
      for (const [roleKey, entry] of Object.entries(organization.roles)) {
        const sid = entry?.sessionId
        if (!sid || sid === rootSessionId || seenSessionIds.has(sid) || topLevelRoleEntries.has(sid)) continue
        topLevelRoleEntries.set(sid, {
          sessionId: sid,
          roleKey,
          roleLabel: roleLabelByKey.get(roleKey) || roleKey,
          identitySource: entry?.authority === 'roots' ? 'roots' : 'org',
          bindingId: entry?.bindingId || null,
          modelState: entry?.modelState || null,
        })
      }
    }

    // 账本中按真实 sessionId 指派的顶级执行会话（即使尚未在 collabRows.roleBindings 中出现）也纳入展示。
    const ovSessionById = new Map((ov?.sessions || []).filter(s => s?.id).map(s => [s.id, s]))
    const activeTasksBySession = new Map()
    const anyTasksBySession = new Map()
    for (const project of ledgerProjects) {
      for (const task of project.tasks || []) {
        const sid = task?.assignee
        if (!sid || sid === rootSessionId) continue
        const enriched = { ...task, project: project.slug }
        const allList = anyTasksBySession.get(sid) || []
        allList.push(enriched)
        anyTasksBySession.set(sid, allList)
        if (task.status === 'in_progress' || task.status === 'review') {
          const list = activeTasksBySession.get(sid) || []
          list.push(enriched)
          activeTasksBySession.set(sid, list)
        }
      }
    }
    for (const [sid, taskList] of anyTasksBySession.entries()) {
      if (seenSessionIds.has(sid) || topLevelRoleEntries.has(sid)) continue
      const ovSession = ovSessionById.get(sid)
      if (!ovSession || ovSession.parentId) continue
      const roleKey = taskList[0]?.role || 'executor'
      topLevelRoleEntries.set(sid, {
        sessionId: sid,
        roleKey,
        roleLabel: roleLabelByKey.get(roleKey) || roleKey,
        identitySource: 'ledger',
        bindingId: null,
        modelState: null,
      })
    }

    const topLevelNodes = []
    for (const roleEntry of topLevelRoleEntries.values()) {
      seenSessionIds.add(roleEntry.sessionId)
      const sessionInfo = findSession(wsId, roleEntry.sessionId)
      const tasks = activeTasksBySession.get(roleEntry.sessionId) || []
      const accent = ROLE_ACCENTS[roleIndex++ % ROLE_ACCENTS.length]
      stats.members += 1
      if (sessionInfo.activity === 'running') stats.running += 1
      const cleanTitle = cleanSessionSubtitle(sessionInfo.title, roleEntry.sessionId, '')
      const sourceLabel = roleEntry.identitySource === 'roots'
        ? '顶级执行会话 · roots 绑定'
        : roleEntry.identitySource === 'org'
          ? '顶级执行会话 · 组织角色绑定'
          : '顶级执行会话 · 账本任务身份'
      topLevelNodes.push({
        id: `member:${wsId}:${roleEntry.sessionId}`,
        kind: 'member',
        identity: roleEntry.roleLabel,
        identitySource: roleEntry.identitySource,
        title: cleanTitle || roleEntry.roleLabel,
        subtitle: sourceLabel,
        workspaceId: wsId,
        sessionId: roleEntry.sessionId,
        bindingId: roleEntry.bindingId,
        activity: sessionInfo.activity,
        modelState: roleEntry.modelState,
        route: sessionInfo.route,
        tasks,
        lastEventTime: sessionInfo.lastEventTime,
        lastText: sessionInfo.lastText,
        raw: sessionInfo.raw,
        accent,
        children: [],
      })
    }

    return [...topLevelNodes, ...subagentNodes]
  }

  const targetWorkspaces = scopeWorkspaceId
    ? wsList.filter(ws => ws.id === scopeWorkspaceId)
    : wsList

  const overallRow = (Array.isArray(collabRows) ? collabRows : []).find(row => row?.overallCommander?.sessionId) || null
  const overallState = (Array.isArray(collabRows) ? collabRows : []).find(row => row?.overallState)?.overallState || (overallRow ? 'ready' : 'unbound')
  const overallBound = Boolean(overallRow?.overallCommander?.sessionId && overallState !== 'session-missing')
  const stationWsId = (Array.isArray(collabRows) ? collabRows : []).find(row => row?.station === true)?.workspaceId || overallRow?.overallStation || overallRow?.workspaceId || null

  function cleanSessionSubtitle(rawTitle, sessionId, fallback) {
    const text = typeof rawTitle === 'string' ? rawTitle.trim() : ''
    if (!text || text === sessionId || text.startsWith('[[DSH-AGENT-TEAM-IDENTITY]]')) {
      return fallback
    }
    return text
  }

  const commanderNodes = []
  let stationSharedWithProject = false
  let stationDirectMembers = []
  for (const ws of targetWorkspaces) {
    const row = collabById.get(ws.id) || null
    const isEnabled = row?.enabled === true
    const projectCmd = row?.projectCommander?.sessionId ? row.projectCommander : null
    const isStation = Boolean(overallBound && ws.id === stationWsId)
    const fallbackStationCmd = isStation && overallBound ? overallRow.overallCommander : null
    const effectiveCmd = projectCmd || fallbackStationCmd

    if (!isEnabled || !effectiveCmd) {
      stats.hiddenWorkspaces += 1
      continue
    }

    const sessionInfo = findSession(ws.id, effectiveCmd.sessionId)
    const sharedWithOverall = Boolean(overallBound && projectCmd && projectCmd.sessionId === overallRow.overallCommander.sessionId)
    const stationOnly = Boolean(!projectCmd && fallbackStationCmd)
    const children = buildIdentifiedSubtree(ws.id, effectiveCmd.sessionId, commanderNodes.length, row?.roleBindings || [])

    // 全局视角下，总指挥已作为第一层根节点展示；同一总指挥会话不再重复出现在第二层。
    if (!scopeWorkspaceId && overallBound && effectiveCmd.sessionId === overallRow.overallCommander.sessionId) {
      if (sharedWithOverall) stationSharedWithProject = true
      if (children.length) stationDirectMembers = [...stationDirectMembers, ...children]
      continue
    }

    stats.commanders += 1
    if (sessionInfo.activity === 'running') stats.running += 1

    commanderNodes.push({
      id: `commander:${ws.id}:${effectiveCmd.sessionId}`,
      kind: 'commander',
      identity: stationOnly ? '指挥站 · 总指挥' : sharedWithOverall ? '项目指挥（兼总指挥）' : '项目指挥',
      identitySource: 'roots',
      title: ws.title || ws.id,
      subtitle: cleanSessionSubtitle(sessionInfo.title, effectiveCmd.sessionId, ws.path || ws.id),
      workspaceId: ws.id,
      workspacePath: ws.path || row?.path || '',
      isStation,
      sessionId: effectiveCmd.sessionId,
      bindingId: effectiveCmd.bindingId || null,
      activity: sessionInfo.activity,
      modelState: effectiveCmd.modelState || null,
      route: sessionInfo.route,
      tasks: [],
      lastEventTime: sessionInfo.lastEventTime,
      lastText: sessionInfo.lastText,
      raw: sessionInfo.raw,
      accent: 'commander',
      children,
    })
  }

  // 全局视角且已绑定总指挥时，以「全局总指挥（指挥站）」作为 XMind 中央根节点展开各工作区指挥分支。
  if (!scopeWorkspaceId && overallBound) {
    stats.stations = 1
    const stationWs = wsList.find(ws => ws.id === stationWsId)
    const stationSession = findSession(stationWsId, overallRow.overallCommander.sessionId)
    if (stationSession.activity === 'running' && !commanderNodes.some(n => n.sessionId === overallRow.overallCommander.sessionId)) {
      stats.running += 1
    }
    const stationNode = {
      id: `station:${stationWsId || 'global'}:${overallRow.overallCommander.sessionId}`,
      kind: 'station',
      identity: stationSharedWithProject ? '全局总指挥（兼项目指挥）' : '全局总指挥',
      identitySource: 'roots',
      title: stationWs?.title || stationWsId || '指挥站',
      subtitle: cleanSessionSubtitle(stationSession.title, overallRow.overallCommander.sessionId, '全局统筹指挥站'),
      workspaceId: stationWsId,
      workspacePath: stationWs?.path || '',
      isStation: true,
      sessionId: overallRow.overallCommander.sessionId,
      bindingId: overallRow.overallCommander.bindingId || null,
      activity: stationSession.activity,
      modelState: overallRow.overallCommander.modelState || null,
      route: stationSession.route,
      tasks: [],
      lastEventTime: stationSession.lastEventTime,
      lastText: stationSession.lastText,
      raw: stationSession.raw,
      accent: 'station',
      children: [...commanderNodes, ...stationDirectMembers],
    }
    return {
      roots: [stationNode],
      stats,
      overallBound: true,
      overallMissingNote: null,
    }
  }

  return {
    roots: commanderNodes,
    stats,
    overallBound,
    overallMissingNote: overallState === 'session-missing'
      ? '全局总指挥绑定的会话在本机不存在，当前仅展示已绑定项目指挥的工作区分支。'
      : !overallBound
        ? '尚未绑定全局总指挥；当前直接以各已绑定项目指挥的工作区作为顶层分支。'
        : null,
  }
}

/**
 * XMind 风格自上而下组织架构图（强身份约束的成员拓扑面板）。
 *
 * 复用于顶层「成员拓扑」主视图与项目内「Agent 团队」视图：
 * - 自上而下三层展开：第 1 行全局总指挥（指挥站）→ 第 2 行各工作区项目指挥 → 第 3 行各项目下的执行角色 / 有身份成员
 * - 每个节点必须带已核实身份徽章（roots / 组织绑定 / 账本任务角色），匿名会话已在上游过滤并如实计数
 * - 支持节点折叠/展开、缩放、全局/当前工作区切换与节点详情钻取
 */
function createTopologyPanel(React, { buildIdentifiedOrgTree, activityLabel, date }) {
  const h = React.createElement
  const { useState } = React

  const SOURCE_LABEL = {
    roots: 'roots 权威绑定',
    org: '组织角色绑定',
    ledger: '账本任务身份',
  }

  function countDescendants(node) {
    let total = 0
    for (const child of node.children || []) {
      total += 1 + countDescendants(child)
    }
    return total
  }

  function routeText(route) {
    if (!route || typeof route !== 'object') return ''
    const provider = typeof route.provider === 'string' ? route.provider.trim() : ''
    const model = typeof route.model === 'string' ? route.model.trim() : ''
    if (!provider || !model) return ''
    const effort = typeof route.reasoningEffort === 'string' && route.reasoningEffort.trim() ? ` · ${route.reasoningEffort.trim()}` : ''
    return `${provider}/${model}${effort}`
  }

  function XMindBranchTree({
    roots,
    collapsedMap = {},
    selectedId = '',
    onToggle,
    onSelect,
  }) {
    function renderNode(node, isRoot = false) {
      const children = Array.isArray(node.children) ? node.children : []
      const hasChildren = children.length > 0
      const collapsed = Boolean(collapsedMap[node.id])
      const expanded = hasChildren && !collapsed
      const descCount = hasChildren ? countDescendants(node) : 0
      const route = routeText(node.route)
      const isSelected = selectedId && selectedId === node.id
      const sourceText = SOURCE_LABEL[node.identitySource] || '已核实身份'

      return h('div', {
        key: node.id,
        className: `atw-xmind-node${isRoot ? ' is-root' : ''}${expanded ? ' is-expanded' : ''}`,
      },
        h('div', { className: 'atw-xmind-card-wrap' },
          h('button', {
            type: 'button',
            className: 'atw-xmind-card',
            'data-kind': node.kind,
            'data-accent': node.accent || node.kind,
            'data-selected': isSelected ? 'true' : undefined,
            'aria-pressed': isSelected,
            title: `${node.identity} · ${sourceText}`,
            onClick: () => onSelect?.(node),
          },
            h('div', { className: 'atw-xmind-card-top' },
              h('span', { className: 'atw-xmind-identity', 'data-accent': node.accent || node.kind }, node.identity),
              node.isStation && node.kind === 'commander' ? h('span', { className: 'atw-mini-badge' }, '指挥站') : null,
              h('span', { className: 'atw-xmind-activity' },
                h('i', { className: `atw-dot ${node.activity || 'unknown'}` }),
                activityLabel(node.activity))),
            h('div', { className: 'atw-xmind-title' }, node.title || node.identity),
            node.subtitle ? h('div', { className: 'atw-xmind-sub', title: node.subtitle }, node.subtitle) : null,
            (node.modelState || route || (node.tasks && node.tasks.length > 0)) ? h('div', { className: 'atw-xmind-meta' },
              node.modelState ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': node.modelState === 'ready' ? 'ready' : 'unknown' }, node.modelState === 'ready' ? '模型就绪' : `模型 ${node.modelState}`) : null,
              route ? h('span', { className: 'atw-mini-badge atw-xmind-route', title: route }, route) : null,
              ...(node.tasks || []).slice(0, 2).map((task, idx) =>
                h('span', { key: `${task.id || idx}`, className: 'atw-pill atw-xmind-task' }, `${task.id} · ${task.title || task.id}`)),
              (node.tasks || []).length > 2 ? h('span', { className: 'atw-mini-badge' }, `+${node.tasks.length - 2} 项任务`) : null) : null),
          hasChildren ? h('button', {
            type: 'button',
            className: 'atw-xmind-toggle',
            'aria-label': collapsed ? `展开 ${node.title} 下级分支（${descCount} 个节点）` : `折叠 ${node.title} 下级分支`,
            'aria-expanded': !collapsed,
            onClick: event => { event.stopPropagation(); onToggle?.(node.id) },
          }, collapsed ? `+${descCount}` : '−') : null),
        expanded ? h('ul', { className: 'atw-xmind-children' },
          ...children.map(child => h('li', { key: child.id, className: 'atw-xmind-branch' }, renderNode(child, false)))) : null)
    }

    return h('div', { className: 'atw-xmind-forest', role: 'tree', 'aria-label': 'XMind 成员分支架构图' },
      ...roots.map(root => renderNode(root, true)))
  }

  function TopologyPage({
    workspaceId,
    workspaces = [],
    collabRows = null,
    collabLoading = false,
    collabError = '',
    overviewProjects = [],
    agentsByWorkspace = {},
    topologyLoading = false,
    onRefresh,
    onSelectWorkspace,
    onEnterProject,
    onOpenExec,
    onOpenChat,
    onOpenCommanders,
    onOpenBatch,
    onBind,
    onQuickModelSwitch,
    onBatchModelSwitch,
  }) {
    const [scopeMode, setScopeMode] = useState('global') // 'global' | 'workspace'
    const [scale, setScale] = useState(1)
    const [collapsedMap, setCollapsedMap] = useState({})
    const [selectedNodeId, setSelectedNodeId] = useState('')

    const scopeWsId = scopeMode === 'workspace' ? workspaceId : null
    const tree = buildIdentifiedOrgTree({
      workspaces,
      collabRows: Array.isArray(collabRows) ? collabRows : [],
      overviewProjects,
      agentsByWorkspace,
      scopeWorkspaceId: scopeWsId,
    })

    const allNodes = []
    const walk = node => {
      allNodes.push(node)
      for (const child of node.children || []) walk(child)
    }
    tree.roots.forEach(walk)
    const selectedNode = allNodes.find(n => n.id === selectedNodeId) || null

    const toggleNode = id => setCollapsedMap(old => ({ ...old, [id]: !old[id] }))
    const expandAll = () => setCollapsedMap({})
    const collapseToCommanders = () => {
      const next = {}
      for (const node of allNodes) {
        if (node.kind === 'commander' && node.children.length) next[node.id] = true
      }
      setCollapsedMap(next)
    }
    const zoomIn = () => setScale(v => Math.min(1.4, Math.round((v + 0.1) * 10) / 10))
    const zoomOut = () => setScale(v => Math.max(0.65, Math.round((v - 0.1) * 10) / 10))
    const resetZoom = () => setScale(1)

    const ready = Array.isArray(collabRows)

    return h('div', { className: 'atw-topology-page', 'aria-label': '成员拓扑视图' },
      h('div', { className: 'atw-xmind-bar' },
        h('div', { className: 'atw-xmind-bar-left' },
          h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '拓扑范围' },
            h('button', { type: 'button', 'aria-pressed': scopeMode === 'global', onClick: () => setScopeMode('global') }, '全局架构'),
            h('button', { type: 'button', 'aria-pressed': scopeMode === 'workspace', disabled: !workspaceId, onClick: () => setScopeMode('workspace') }, '仅当前工作区')),
          h('div', { className: 'atw-xmind-stats' },
            tree.stats.stations ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, `总指挥 ${tree.stats.stations}`) : null,
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.stats.commanders ? 'ready' : 'inactive' }, `项目指挥 ${tree.stats.commanders}`),
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.stats.members ? 'ready' : 'inactive' }, `有身份成员 ${tree.stats.members}`),
            h('span', { className: 'atw-mini-badge' }, `运行中 ${tree.stats.running}`),
            tree.stats.filteredAnonymous > 0 ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown', title: '成员拓扑仅展示已绑定角色或有账本身份的真实成员，匿名/未核实会话已自动过滤' }, `已过滤 ${tree.stats.filteredAnonymous} 个无身份会话`) : null,
            tree.stats.hiddenWorkspaces > 0 ? h('button', { type: 'button', className: 'atw-link', style: { fontSize: 12 }, onClick: onOpenBatch }, `另有 ${tree.stats.hiddenWorkspaces} 个未启用/未绑定目录`) : null)),
        h('div', { className: 'atw-xmind-bar-right' },
          h('div', { className: 'atw-xmind-zoom', role: 'group', 'aria-label': '画布缩放' },
            h('button', { type: 'button', 'aria-label': '缩小画布', onClick: zoomOut }, '−'),
            h('span', { className: 'atw-muted' }, `${Math.round(scale * 100)}%`),
            h('button', { type: 'button', 'aria-label': '放大画布', onClick: zoomIn }, '+'),
            scale !== 1 ? h('button', { type: 'button', className: 'atw-link', onClick: resetZoom }, '重置') : null),
          h('button', { type: 'button', onClick: expandAll }, '全部展开'),
          h('button', { type: 'button', onClick: collapseToCommanders }, '仅看指挥层'),
          onBatchModelSwitch ? h('button', { type: 'button', className: 'atw-primary', onClick: onBatchModelSwitch }, '⚡ 批量换模型') : null,
          h('button', { type: 'button', disabled: collabLoading || topologyLoading, onClick: onRefresh }, (collabLoading || topologyLoading) ? '读取中…' : '刷新拓扑'))),
      collabError ? h('div', { role: 'alert', className: 'atw-banner atw-error', style: { margin: '0 0 8px' } }, `拓扑状态读取失败：${collabError}`) : null,
      ready && tree.overallMissingNote && tree.roots.length > 0 ? h('p', { role: 'status', className: 'atw-muted', style: { margin: '0 0 6px' } },
        tree.overallMissingNote, ' ',
        h('button', { type: 'button', className: 'atw-link', onClick: onOpenCommanders }, '去设置全局总指挥')) : null,
      h('div', { className: 'atw-xmind-canvas' },
        !ready && collabLoading ? h('div', { className: 'atw-empty' }, '正在读取各指挥站与工作区的已核实身份拓扑…') :
        !tree.roots.length ? h('div', { className: 'atw-empty atw-xmind-empty' },
          h('h3', null, scopeMode === 'workspace' ? '当前工作区尚未绑定指挥身份' : '暂无已绑定身份的指挥站或工作区'),
          h('p', { className: 'atw-muted' }, '成员拓扑只展示已启用协作并完成指挥/角色身份绑定的真实节点，不会虚构无身份成员。'),
          h('div', { className: 'atw-row', style: { justifyContent: 'center', marginTop: 12 } },
            h('button', { type: 'button', className: 'atw-primary', onClick: onBind }, '创建/绑定指挥'),
            h('button', { type: 'button', onClick: onOpenCommanders }, '管理指挥官'),
            h('button', { type: 'button', onClick: onOpenBatch }, '批量设置'))) :
        h('div', { className: 'atw-xmind-stage', style: { zoom: scale } },
          h(XMindBranchTree, {
            roots: tree.roots,
            collapsedMap,
            selectedId: selectedNodeId,
            onToggle: toggleNode,
            onSelect: node => setSelectedNodeId(old => old === node.id ? '' : node.id),
          }))),
      selectedNode ? h('section', { className: 'atw-xmind-inspector', 'aria-label': '选中成员详情' },
        h('div', { className: 'atw-row' },
          h('span', { className: 'atw-xmind-identity', 'data-accent': selectedNode.accent || selectedNode.kind }, selectedNode.identity),
          h('strong', null, selectedNode.title),
          h('span', { className: 'atw-mini-badge' }, SOURCE_LABEL[selectedNode.identitySource] || '已核实身份'),
          h('span', { className: 'atw-muted' }, `${activityLabel(selectedNode.activity)}${selectedNode.lastEventTime ? ` · 最近事件 ${date(selectedNode.lastEventTime)}` : ''}`),
          h('span', { className: 'atw-spacer' }),
          selectedNode.workspaceId && selectedNode.workspaceId !== workspaceId ? h('button', { type: 'button', onClick: () => onSelectWorkspace?.(selectedNode.workspaceId) }, '切到此工作区') : null,
          selectedNode.workspaceId ? h('button', { type: 'button', className: 'atw-primary', onClick: () => onEnterProject?.(selectedNode.workspaceId, selectedNode.sessionId ? { sessionId: selectedNode.sessionId } : undefined) }, '进入任务看板') : null,
          onQuickModelSwitch && selectedNode.workspaceId && selectedNode.sessionId ? h('button', { type: 'button', onClick: () => onQuickModelSwitch({ workspaceId: selectedNode.workspaceId, sessionId: selectedNode.sessionId, label: `${selectedNode.identity} · ${selectedNode.title}` }) }, '快捷换模型') : null,
          selectedNode.raw && selectedNode.sessionId ? h('button', { type: 'button', onClick: () => onOpenExec?.(selectedNode) }, '执行详情') : null,
          onOpenChat && selectedNode.sessionId ? h('button', { type: 'button', onClick: () => onOpenChat(selectedNode.sessionId) }, '↗ 去聊天窗口') : null,
          h('button', { type: 'button', className: 'atw-link', onClick: () => setSelectedNodeId('') }, '收起')),
        selectedNode.tasks?.length ? h('div', { className: 'atw-row', style: { marginTop: 6 } },
          h('span', { className: 'atw-muted' }, '当前任务：'),
          ...selectedNode.tasks.map((task, idx) => h('span', { key: `${task.id || idx}`, className: 'atw-pill' }, `${task.id} · ${task.title || task.id} (${task.project || '账本'})`))) : null) : null)
  }

  return { XMindBranchTree, TopologyPage }
}

/**
 * 纯函数：基于任务账本 `depends_on` 构造任务依赖树（兼容菱形 DAG、缺失依赖与循环依赖）。
 *
 * 所有状态均严格来自账本字段（`status` / `depends_on`），不推断、不改写任何业务状态。
 * - 菱形多父节点：首次出现处展开完整子树，其余上游下渲染轻量引用节点（`ref: true`），避免指数级重复。
 * - 循环依赖或自环：检测并隔离到 `cycles`，不陷入死循环，也不静默丢弃任务。
 */
function buildTaskDependencyTree(tasks, { match } = {}) {
  const list = Array.isArray(tasks) ? tasks.filter(task => task && typeof task.id === 'string' && task.id) : []
  const byId = new Map()
  for (const task of list) {
    if (!byId.has(task.id)) byId.set(task.id, task)
  }

  const dependents = new Map()
  const metaById = new Map()
  for (const task of byId.values()) dependents.set(task.id, [])

  for (const task of byId.values()) {
    const rawDeps = Array.isArray(task.depends_on) ? task.depends_on : []
    const seen = new Set()
    const knownDeps = []
    const missingDeps = []
    let selfDep = false
    for (const dep of rawDeps) {
      if (typeof dep !== 'string' || !dep || seen.has(dep)) continue
      seen.add(dep)
      if (dep === task.id) {
        selfDep = true
        continue
      }
      if (byId.has(dep)) {
        knownDeps.push(dep)
        dependents.get(dep).push(task.id)
      } else {
        missingDeps.push(dep)
      }
    }
    const waitingDeps = knownDeps.filter(depId => byId.get(depId).status !== 'completed')
    const blockedByFailed = knownDeps.some(depId => ['blocked', 'cancelled'].includes(byId.get(depId).status))
    const blockedByUpstream = waitingDeps.length > 0 || missingDeps.length > 0 || selfDep
    const ready = task.status === 'pending' && !blockedByUpstream
    const matched = typeof match === 'function' ? Boolean(match(task)) : true
    metaById.set(task.id, {
      task,
      id: task.id,
      knownDeps,
      missingDeps,
      waitingDeps,
      blockedByUpstream,
      blockedByFailed,
      selfDep,
      ready,
      matched,
      downstreamCount: 0,
    })
  }

  for (const [id, childrenIds] of dependents.entries()) {
    metaById.get(id).downstreamCount = childrenIds.length
  }

  const expanded = new Map() // id -> primaryParentId (null for roots)
  const expandedNodes = new Map() // id -> full node (for ref subtreeMatched lookup)
  let maxDepth = 0

  function buildNode(id, depth, parentId, ancestors) {
    if (depth > maxDepth) maxDepth = depth
    const meta = metaById.get(id)
    if (expanded.has(id)) {
      const target = expandedNodes.get(id)
      return {
        ...meta,
        depth,
        ref: true,
        cycleRef: ancestors.has(id),
        primaryParentId: expanded.get(id),
        subtreeMatched: target ? target.subtreeMatched : meta.matched,
        children: [],
      }
    }
    expanded.set(id, parentId)
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(id)
    const node = {
      ...meta,
      depth,
      ref: false,
      cycleRef: false,
      primaryParentId: parentId,
      subtreeMatched: meta.matched,
      children: [],
    }
    expandedNodes.set(id, node)
    const childIds = dependents.get(id) || []
    for (const childId of childIds) {
      const childNode = buildNode(childId, depth + 1, id, nextAncestors)
      node.children.push(childNode)
      if (childNode.subtreeMatched) node.subtreeMatched = true
    }
    return node
  }

  const rootIds = [...byId.values()]
    .filter(task => metaById.get(task.id).knownDeps.length === 0)
    .map(task => task.id)

  const roots = rootIds.map(id => buildNode(id, 0, null, new Set()))

  // Any node not reached from roots belongs to (or depends on) a cycle.
  const cycles = []
  const cycleIds = []
  for (const id of byId.keys()) {
    if (expanded.has(id)) continue
    cycleIds.push(id)
    cycles.push(buildNode(id, 0, null, new Set()))
  }

  // Re-propagate subtreeMatched for reference nodes created before their target finished.
  function syncRefMatches(node) {
    if (node.ref) {
      const target = expandedNodes.get(node.id)
      if (target) node.subtreeMatched = target.subtreeMatched
      return node.subtreeMatched
    }
    let any = node.matched
    for (const child of node.children) {
      if (syncRefMatches(child)) any = true
    }
    node.subtreeMatched = any
    return any
  }
  roots.forEach(syncRefMatches)
  cycles.forEach(syncRefMatches)

  const allMetas = [...metaById.values()]
  const summary = {
    total: allMetas.length,
    roots: roots.length,
    ready: allMetas.filter(m => m.ready).length,
    blocked: allMetas.filter(m => m.task.status === 'blocked' || m.blockedByFailed || m.missingDeps.length > 0).length,
    completed: allMetas.filter(m => m.task.status === 'completed').length,
    inProgress: allMetas.filter(m => m.task.status === 'in_progress').length,
    review: allMetas.filter(m => m.task.status === 'review').length,
    cycleCount: new Set([...cycleIds, ...allMetas.filter(m => m.selfDep).map(m => m.id)]).size,
    cycleIds: [...new Set([...cycleIds, ...allMetas.filter(m => m.selfDep).map(m => m.id)])],
    maxDepth: allMetas.length ? maxDepth + 1 : 0,
  }

  return { roots, cycles, summary }
}

// 批次下发草稿：多行原格式保留 + 解析失败保稿（BT-P1-01 AC-2）。
//
// 草稿是操作者手写或粘贴的多行文本，按「### 目标编号」分段。这里只做两件事：
//   1. 编辑时逐字节保留原文：不 trim、不折叠空行、不改写换行符与行尾空格；
//   2. 解析失败时保留草稿原文，只回一条错误说明（单条字符串，不是错误列表）。
// 解析与状态推进都是纯函数，与 DOM 无关，测试直接对判据，不依赖浏览器。

/**
 * 草稿正文里的分段标题：三个井号 + 目标编号，编号后只允许空白。
 * 允许行尾的 \r：Windows 剪贴板里的草稿是 CRLF，换行符要原样留在正文里，
 * 但分段标题本身必须认得出来（否则 CRLF 草稿整份都解析不了）。
 */
const HEADER = /^###[ \t]+(\S+)[ \t]*\r?$/

/** 草稿原文：只接受字符串，其他一律按空草稿处理，绝不擅自 String() 掉 null/undefined 的语义。 */
function batchDraftText(value) {
  return typeof value === 'string' ? value : ''
}

/**
 * 生成草稿模板：每个可见目标一段，段正文是一行占位说明。
 * 生成结果可以直接被 batchDraftParse 解析回同样的目标清单（往返一致）。
 */
function batchDraftTemplate(targets) {
  const rows = Array.isArray(targets) ? targets : []
  const blocks = []
  for (const row of rows) {
    const targetId = typeof row === 'string' ? row.trim() : batchDraftText(row?.targetId).trim()
    if (!targetId) continue
    const displayName = typeof row === 'object' && row ? batchDraftText(row.displayName).trim() : ''
    const body = typeof row === 'object' && row && typeof row.template === 'string' && row.template.trim()
      ? row.template
      : `（在这里写目标 ${targetId} 的指令正文，可多行）`
    blocks.push(`### ${targetId}${displayName ? `\n${displayName}` : ''}\n${body}`)
  }
  return blocks.join('\n\n')
}

/** 分段标题里的目标编号；不是标题返回 null，是标题但没有编号返回空串（由调用方报错）。 */
function headerOf(line) {
  if (!/^###/.test(line)) return null
  const match = HEADER.exec(line)
  return match ? match[1] : ''
}

/**
 * 解析草稿。
 * @param {string} text 草稿原文
 * @param {Iterable<string>|null} knownTargetIds 允许的目标编号；null 表示不校验目标范围
 * @returns {{ok:true,draft:string,blocks:Array<{targetId:string,text:string}>}|{ok:false,draft:string,error:string}}
 */
function batchDraftParse(text, knownTargetIds = null) {
  const draft = batchDraftText(text)
  const reject = error => ({ ok: false, draft, error })
  if (!draft.trim()) return reject('草稿为空：先用「生成模板」按「### 目标编号」分段写指令。')

  const known = knownTargetIds === null || knownTargetIds === undefined
    ? null
    : new Set([...knownTargetIds].map(id => batchDraftText(id).trim()).filter(Boolean))

  const lines = draft.split('\n')
  const blocks = []
  const seen = new Set()
  let current = null
  for (let index = 0; index < lines.length; index += 1) {
    const line = lines[index]
    const header = headerOf(line)
    if (header === '') return reject(`第 ${index + 1} 行的分段标题缺少目标编号：应写成「### 目标编号」。`)
    if (header !== null) {
      if (seen.has(header)) return reject(`目标 ${header} 出现了多段：每个目标只保留一段指令。`)
      if (known && !known.has(header)) return reject(`目标 ${header} 不在本批次可见目标内，请核对编号。`)
      seen.add(header)
      current = { targetId: header, lines: [] }
      blocks.push(current)
      continue
    }
    if (!current) {
      if (line.trim()) return reject(`第 ${index + 1} 行不属于任何目标分段：每段指令前要有「### 目标编号」。`)
      continue
    }
    current.lines.push(line)
  }

  if (!blocks.length) return reject('草稿里没有分段：每段指令前要有「### 目标编号」。')
  const parsed = []
  for (const block of blocks) {
    // 只裁掉分段之间的分隔空行；分段内部的缩进、空行和行尾空格原样保留。
    const body = [...block.lines]
    while (body.length && !body[0].trim()) body.shift()
    while (body.length && !body[body.length - 1].trim()) body.pop()
    if (!body.length) return reject(`目标 ${block.targetId} 的分段没有指令正文。`)
    parsed.push({ targetId: block.targetId, text: body.join('\n') })
  }
  return { ok: true, draft, blocks: parsed }
}

/** 新建草稿状态：原文、单条错误、上次解析出的分段。 */
function batchDraftState(text = '') {
  return { text: batchDraftText(text), error: '', blocks: null }
}

/** 编辑：保留操作者输入的原文（不 trim、不折叠），并清掉上一次的提示。 */
function nextBatchDraft(state, text) {
  return { text: batchDraftText(text), error: '', blocks: state?.blocks ?? null }
}

/**
 * 应用解析结果：成功则记住分段并清错误；失败则**原文不动**，只写一条错误。
 * 这是 AC-2「解析失败保稿」的可执行判据。
 */
function applyBatchDraftResult(state, result) {
  const text = state?.text ?? ''
  if (result?.ok) return { text, error: '', blocks: result.blocks }
  return { text, error: batchDraftText(result?.error), blocks: state?.blocks ?? null }
}

/** 草稿在本机的存储键：同一工作区同一批次一条草稿。 */
function batchDraftKey(workspaceId, batchId) {
  return `dsh-agent-team.batch-draft.v1:${JSON.stringify([batchDraftText(workspaceId), batchDraftText(batchId)])}`
}

// ── 批次看板（BT-P1-01 · AC-1/AC-2/AC-3）────────────────────────────────
// 数据只来自 batch-list / batch-board / batch-artifacts 三个只读动作：派发、
// 交付、审核、回报的结论都由服务端按权威来源汇总，界面不另算一套，只负责
// 引用账本任务号、打开产物与审核，并把当前焦点翻译成角色化下一步提示。
function createBatchBoardPanel(React, {
  api,
  date,
  batchDraftState,
  batchDraftKey,
  batchDraftParse,
  batchDraftTemplate,
  nextBatchDraft,
  applyBatchDraftResult,
}) {
  const { createElement: h, useState, useEffect } = React
  const BATCH_DELIVERY_LABELS = { pending: '待提交', review_pending: '待审核', changes_requested: '要求修改', approved: '已通过' }
  const BATCH_DISPATCH_LABELS = { pending: '未下发', reserved: '已预留', dispatching: '下发中', dispatched: '已下发', accepted: '已接收', rejected: '被拒绝', failed: '失败', unknown: '结果未知', linked: '已关联' }
  const BATCH_REASON_LABELS = { NO_SUBMISSION: '未提交', REVIEW_PENDING: '等技术审核', CHANGES_REQUESTED: '已要求修改', REPORT_MISSING: '已通过 · 未回报' }
  const BATCH_ROLE_LABELS = { commander: '项目指挥', executor: '执行者', reviewer: '独立审核者' }
  const plainText = value => (typeof value === 'string' ? value : '')
  const newRequestId = () => `ui-${Date.now().toString(36)}-${Math.random().toString(36).slice(2, 10)}`

  return function BatchBoard({ workspaceId, active, projects = [], onOpenTask, onOpenProject, onViewArtifact }) {
    const [batches, setBatches] = useState(null)
    const [batchId, setBatchId] = useState('')
    const [board, setBoard] = useState(null)
    const [draft, setDraft] = useState(batchDraftState())
    const [artifacts, setArtifacts] = useState({})
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [loading, setLoading] = useState(false)
    const [reloadKey, setReloadKey] = useState(0)
    const button = (label, onClick, disabled = false, className = '', extra = {}) => h('button', { type: 'button', onClick, disabled, className, ...extra }, label)
    const empty = text => h('div', { className: 'atw-empty' }, text)

    const projectSummaries = (Array.isArray(projects) ? projects : []).map(proj => {
      const list = Array.isArray(proj?.tasks) ? proj.tasks : []
      const done = list.filter(t => t.status === 'done' || t.status === 'completed').length
      const inProgress = list.filter(t => t.status === 'in_progress').length
      const review = list.filter(t => t.status === 'review').length
      const blocked = list.filter(t => t.status === 'blocked').length
      const pending = list.filter(t => t.status === 'pending').length
      const unfinished = list.length - done
      const pct = list.length ? Math.round((done / list.length) * 100) : 0
      return { slug: proj.slug, goal: proj.goal || proj.title || proj.slug, total: list.length, done, inProgress, review, blocked, pending, unfinished, pct }
    }).filter(p => p.total > 0)
    const activeProjects = projectSummaries.filter(p => p.unfinished > 0)
      .sort((a, b) => (b.inProgress - a.inProgress) || (b.blocked - a.blocked) || (b.review - a.review) || (b.unfinished - a.unfinished))

    useEffect(() => {
      if (active === false || !workspaceId) return
      const controller = new AbortController()
      setLoading(true); setError('')
      api({ workspaceId, action: 'batch-list' }, controller.signal).then(result => {
        if (controller.signal.aborted) return
        const rows = Array.isArray(result.batches) ? result.batches : []
        // 进行中的批次优先排在前面，避免默认落到历史已关闭批次造成“误以为当前任务已完成”的错觉。
        const ordered = [...rows].sort((a, b) => Number(a?.state === 'closed') - Number(b?.state === 'closed'))
        setBatches(ordered)
        setBatchId(old => (ordered.some(row => row?.batchId === old) ? old : (ordered[0]?.batchId || '')))
      }).catch(failure => {
        if (controller.signal.aborted) return
        setBatches([]); setBatchId(''); setError(failure.message || String(failure))
      }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
      return () => controller.abort()
    }, [active, workspaceId, reloadKey])

    useEffect(() => {
      let text = ''
      try { text = globalThis.localStorage?.getItem(batchDraftKey(workspaceId, batchId)) || '' } catch { text = '' }
      setDraft(batchDraftState(text)); setArtifacts({}); setNotice('')
    }, [workspaceId, batchId])

    useEffect(() => {
      if (active === false || !workspaceId || !batchId) { setBoard(null); return }
      const controller = new AbortController()
      setLoading(true); setError('')
      api({ action: 'batch-board', batchId }, controller.signal).then(result => {
        if (!controller.signal.aborted) setBoard(result)
      }).catch(failure => {
        if (controller.signal.aborted) return
        setBoard(null); setError(failure.message || String(failure))
      }).finally(() => { if (!controller.signal.aborted) setLoading(false) })
      return () => controller.abort()
    }, [active, workspaceId, batchId, reloadKey])

    const saveDraft = text => {
      try { globalThis.localStorage?.setItem(batchDraftKey(workspaceId, batchId), text) } catch { /* 本机存储不可用时草稿只留在当前视图 */ }
      setDraft(state => nextBatchDraft(state, text))
      setNotice('')
    }
    const fillTemplate = () => saveDraft(batchDraftTemplate(Array.isArray(board?.targets) ? board.targets : []))
    const parseDraft = () => {
      const known = Array.isArray(board?.targets) ? board.targets.map(row => row?.targetId).filter(Boolean) : null
      const result = batchDraftParse(draft.text, known)
      setDraft(state => applyBatchDraftResult(state, result))
      setNotice(result.ok ? `草稿解析通过：${result.blocks.length} 个目标分段，原文按输入保留。` : '')
    }
    const copy = async text => {
      try { await globalThis.navigator?.clipboard?.writeText(text); setNotice('已复制到剪贴板。') }
      catch { setNotice('复制失败：请手动选择文本。') }
    }
    const loadArtifacts = targetId => {
      if (artifacts[targetId]) { setArtifacts(old => ({ ...old, [targetId]: null })); return }
      api({ action: 'batch-artifacts', batchId, targetId })
        .then(result => setArtifacts(old => ({ ...old, [targetId]: result })))
        .catch(failure => setError(failure.message || String(failure)))
    }
    const selected = Array.isArray(batches) ? batches.find(row => row?.batchId === batchId) : null
    const rows = Array.isArray(board?.targets) ? board.targets : []
    // 产物索引只在展开时按需读取；每条提交都带清单、审核与回报，读原文走 artifact 动作。
    const renderArtifacts = targetId => {
      const detail = artifacts[targetId]
      if (!detail) return null
      const submissions = Array.isArray(detail.submissions) ? detail.submissions : []
      if (!submissions.length) return h('p', { className: 'atw-muted' }, '该目标还没有提交记录。')
      return h('div', { className: 'atw-banner' }, ...submissions.map(row => {
        const manifest = Array.isArray(row.manifest) ? row.manifest : []
        const reviews = Array.isArray(row.reviews) ? row.reviews : []
        const reports = Array.isArray(row.reports) ? row.reports : []
        return h('section', { key: row.submissionId, className: 'atw-section' },
          h('h3', null, `提交 #${row.seq ?? 1} · ${plainText(row.summary) || '摘要缺失'}`),
          h('p', { className: 'atw-muted' }, `时间：${date(row.createdAt)} · 主体：${row.principalKey || '未提供'}（${row.identitySource || '来源未知'}）· 清单哈希 ${String(row.manifestHash || '未提供').slice(0, 16)}`),
          h('p', { className: 'atw-muted' }, `冻结位置：${plainText(row.location) || '未提供'}`),
          manifest.length ? h('ul', null, ...manifest.map((entry, index) => h('li', { key: index }, `${plainText(entry?.path) || '未命名'}${entry?.bytes != null ? ` · ${entry.bytes} 字节` : ''}${entry?.sha256 ? ` · ${String(entry.sha256).slice(0, 12)}` : ''}`))) : h('p', { className: 'atw-muted' }, '清单为空'),
          reviews.length ? h('div', null, h('p', null, '审核记录'),
            ...reviews.map(item => h('p', { key: item.reviewId }, `${item.decision === 'approved' ? '通过' : '要求修改'} · ${item.principalKey || '未提供'} · 独立性 ${item.independenceVerified === true ? '已核验' : '未核验'} · ${date(item.createdAt)}`, h('br'), h('span', { className: 'atw-muted' }, plainText(item.feedback) || '无审核意见')))) : h('p', { className: 'atw-muted' }, '尚无审核记录'),
          reports.length ? h('div', null, h('p', null, '回报记录'),
            ...reports.map(item => h('div', { className: 'atw-row', key: item.reportId }, h('span', { className: 'atw-muted' }, `${item.reportPath} · 修订 ${item.reportRevision} · ${date(item.createdAt)}`), button('阅读回报', () => onViewArtifact(item.reportPath))))) : h('p', { className: 'atw-muted' }, '尚无回报记录'))
      }))
    }
    const renderStepper = target => {
      const delivery = target.delivery || {}
      const dispatched = Boolean(target.dispatch?.status && !['pending'].includes(target.dispatch.status))
      const accepted = Boolean(target.taskId || target.association)
      const submitted = Boolean(delivery.submission)
      const reviewed = delivery.review?.decision === 'approved'
      const reported = Boolean(delivery.report)
      const waived = Boolean(target.waiver)
      const closed = board?.state === 'closed'
      const steps = [
        { key: 'dispatch', label: '派发', state: dispatched ? 'done' : 'pending' },
        { key: 'accept', label: '接单', state: accepted ? 'done' : dispatched ? 'active' : 'pending' },
        { key: 'submit', label: '提交', state: submitted ? 'done' : accepted ? 'active' : 'pending' },
        { key: 'review', label: '审核', state: reviewed ? 'done' : delivery.review?.decision === 'changes_requested' ? 'warn' : submitted ? 'active' : 'pending' },
        { key: 'report', label: waived ? '豁免' : '回报', state: (reported || waived) ? 'done' : reviewed ? 'active' : 'pending' },
        { key: 'close', label: '关批', state: closed ? 'done' : (reported || waived) ? 'active' : 'pending' },
      ]
      return h('div', { className: 'atw-batch-stepper', 'aria-label': '目标执行进度' },
        ...steps.map(step => h('span', { key: step.key, className: 'atw-batch-step', 'data-state': step.state },
          h('i', { className: 'atw-batch-step-dot' }),
          step.label)))
    }
    const renderRow = target => {
      const delivery = target.delivery || {}
      const guide = target.guide || {}
      const review = delivery.review
      const basis = delivery.independenceBasis
      const detail = artifacts[target.targetId]
      const dispatchLabel = BATCH_DISPATCH_LABELS[target.dispatch?.status] || target.dispatch?.status || '未知'
      const deliveryLabel = BATCH_DELIVERY_LABELS[delivery.state] || delivery.state || '未知'
      const reasonLabel = target.unreportedReason ? ` · ${BATCH_REASON_LABELS[target.unreportedReason] || target.unreportedReason}` : ''
      const linkedSlug = target.association?.taskRef?.legacySlug || delivery.submission?.taskRef?.legacySlug || ''
      return h('article', { className: 'atw-member atw-batch-card', key: target.targetId },
        h('div', { className: 'atw-row' },
          h('strong', null, target.displayName || target.targetId),
          h('span', { className: 'atw-pill' }, target.targetId),
          linkedSlug ? h('span', { className: 'atw-mini-badge' }, `项目 ${linkedSlug}`) : null,
          target.taskId ? button(`账本任务 ${target.taskId}`, () => onOpenTask(target.taskId), false, 'atw-primary') : h('span', { className: 'atw-muted' }, '未接单')),
        renderStepper(target),
        h('p', { className: 'atw-muted' }, `派发：${dispatchLabel} · 交付：${deliveryLabel}${reasonLabel}`),
        target.commander ? null : h('p', { className: 'atw-muted' }, '项目指挥：未绑定（派发会被拒绝 ROLE_NOT_BOUND；先在目标工作区绑定项目指挥）'),
        delivery.submission ? h('p', { className: 'atw-muted' }, `提交 #${delivery.submission.seq ?? 1} · ${plainText(delivery.submission.summary) || '摘要缺失'} · 清单哈希 ${String(delivery.submission.manifestHash || '未提供').slice(0, 12)}`) : null,
        review ? h('div', null,
          h('p', null, `审核：${review.decision === 'approved' ? '通过' : '要求修改'} · 独立性：${basis?.verified ? '已核验' : '未核验'}（来源 ${basis?.identitySource || review.identitySource || '未提供'}）`),
          h('p', { className: 'atw-muted', style: { whiteSpace: 'pre-wrap' } }, plainText(review.feedback) || '无审核意见')) : null,
        delivery.staleReview ? h('p', { className: 'atw-muted' }, `旧版审核结论不再适用（${delivery.staleReview.decision === 'approved' ? '通过' : '要求修改'} · ${delivery.staleReview.submissionId}），需针对当前提交重新审核。`) : null,
        delivery.report ? h('div', { className: 'atw-row' }, h('span', { className: 'atw-muted' }, `回报：${delivery.report.reportPath} · 修订 ${delivery.report.reportRevision}`), button('阅读回报', () => onViewArtifact(delivery.report.reportPath))) : null,
        target.waiver ? h('div', { className: 'atw-banner' },
          h('p', null, `豁免 · ${target.waiver.scope === 'batch' ? '整批' : '单目标'} · 批准主体 ${plainText(target.waiver.subject) || '未提供'}`),
          h('p', { className: 'atw-muted' }, plainText(target.waiver.reason) || '无豁免理由'),
          target.waiver.pendingOperationId ? h('p', { className: 'atw-muted' }, `原查证事项保留：${target.waiver.pendingOperationId}（关批后仍可对账）`) : null) : null,
        h('div', { className: 'atw-banner' },
          h('div', { className: 'atw-row' }, h('strong', null, `下一步 · ${BATCH_ROLE_LABELS[guide.role] || guide.role || '待核实'}`), h('span', { className: 'atw-pill' }, guide.action || '只读')),
          h('p', { className: 'atw-muted' }, plainText(guide.title) || '暂无提示'),
          plainText(guide.nextStep) ? h('p', { className: 'atw-muted' }, guide.nextStep) : null,
          plainText(guide.template) ? h('details', null, h('summary', null, '角色化下正文（可直接编辑）'), h('pre', null, guide.template), button('复制这段正文', () => copy(guide.template))) : null),
        h('div', { className: 'atw-row' },
          button(detail ? '收起产物索引' : '产物与审核记录', () => loadArtifacts(target.targetId)),
          target.taskId ? button('打开任务详情', () => onOpenTask(target.taskId)) : null),
        detail ? renderArtifacts(target.targetId) : null)
    }
    const renderStats = () => h('section', { className: 'atw-stats', 'aria-label': '批次统计' },
      ...[
        ['批次', board.batchId],
        ['状态', board.state === 'closed' ? '已关闭' : '进行中'],
        ['修订号', board.revision],
        ['可见目标', `${board.visibleTargetCount ?? rows.length}/${board.totalTargetCount ?? rows.length}`],
        ['待决定', rows.filter(row => row.unreportedReason === 'REPORT_MISSING' || row.delivery?.state === 'changes_requested').length],
      ].map(([label, value]) => h('div', { className: 'atw-stat', key: label }, h('b', null, value ?? '未知'), h('span', null, label))))
    const renderSelector = () => {
      const options = []
      if (!Array.isArray(batches) || !batches.length) options.push(h('option', { key: 'empty', value: '' }, loading ? '正在读取批次…' : '没有可见批次'))
      for (const row of Array.isArray(batches) ? batches : []) {
        const state = row.state === 'closed' ? '已关闭' : '进行中'
        options.push(h('option', { key: row.batchId, value: row.batchId }, `${row.title || row.batchId} · ${state} · ${row.visibleTargetCount}/${row.targetCount} 目标`))
      }
      const select = h('select', { 'aria-label': '选择批次', value: batchId, disabled: loading || !options.length, onChange: event => setBatchId(event.target.value) }, ...options)
      return h('div', { className: 'atw-row' },
        h('label', { className: 'atw-field', style: { flex: 1, minWidth: 220 } }, h('span', null, '批次'), select),
        button(loading ? '读取中…' : '刷新', () => setReloadKey(key => key + 1), loading))
    }
    const renderDraft = () => {
      const blocks = Array.isArray(draft.blocks) ? draft.blocks : []
      const list = blocks.map(row => h('details', { key: row.targetId },
        h('summary', null, `${row.targetId} · ${row.text.split('\n').length} 行`),
        h('pre', null, row.text)))
      return h('section', { className: 'atw-section' },
        h('h3', null, '下发草稿（按「### 目标编号」分段）'),
        h('p', { className: 'atw-muted' }, '草稿按原格式保存：换行、缩进与行尾空格都不改写；解析失败时原文保留，只提示一次错误。草稿只存在本机，不会自动下发。'),
        h('textarea', { 'aria-label': '批次下发草稿', value: draft.text, rows: 10, style: { width: '100%', fontFamily: 'ui-monospace,SFMono-Regular,Menlo,monospace' }, placeholder: '### 目标编号\n指令正文…', onChange: event => saveDraft(event.target.value) }),
        draft.error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, draft.error) : null,
        h('div', { className: 'atw-row' }, button('生成模板', fillTemplate), button('解析草稿', parseDraft), button('复制草稿', () => copy(draft.text))),
        blocks.length ? h('div', { className: 'atw-banner' }, h('p', null, `解析结果：${blocks.length} 个分段`), ...list) : null)
    }
    const closeReady = () => {
      if (!board || board.state === 'closed' || !rows.length) return false
      return rows.every(row => Boolean(row.delivery?.report) || Boolean(row.waiver))
    }
    const closeBatch = async () => {
      setError(''); setNotice('')
      const adopt = rows.map(row => row.delivery?.report
        ? { targetId: row.targetId, reportId: row.delivery.report.reportId }
        : { targetId: row.targetId, waived: true })
      try {
        const result = await api({
          action: 'batch-close', requestId: newRequestId(),
          batchId: board.batchId, expectedRevision: board.revision, adopt,
        })
        setNotice(`批次已关闭：${result?.closedAt || ''}`)
        setReloadKey(key => key + 1)
      } catch (failure) {
        setError(`关批失败：${failure.message || failure}`)
      }
    }
    const renderClose = () => {
      const decision = board?.closeDecision
      if (decision) {
        return h('section', { className: 'atw-section' },
          h('h3', null, '关批依据'),
          h('p', { className: 'atw-muted' }, `关闭时间 ${decision.closedAt || '未记录'} · 决定主体 ${plainText(decision.subject) || '未提供'} · 依据哈希 ${String(decision.basisHash || '').slice(0, 12)}`),
          ...(Array.isArray(decision.targets) ? decision.targets : []).map(row => h('p', { key: row.targetId, className: 'atw-muted' },
            row.kind === 'report'
              ? `${row.targetId}：采纳回报 ${row.reportPath}（修订 ${row.reportRevision}，独立性 ${row.independenceBasis?.identitySource || '未提供'}${row.independenceBasis?.verified ? '·已核验' : '·未核验'}）`
              : `${row.targetId}：豁免结项（${row.waiver?.reason || '无理由'}）未回报原因 ${BATCH_REASON_LABELS[row.unreportedReason] || row.unreportedReason || '—'}`)))
      }
      if (board?.state === 'closed') return h('p', { className: 'atw-muted' }, '批次已关闭：只允许对账、生成汇总与读取历史。')
      if (!closeReady()) return null
      return h('section', { className: 'atw-section' },
        h('h3', null, '关批'),
        h('p', { className: 'atw-muted' }, '每个目标都有已通过的回报或显式豁免，可以关批。关批会固定当前证据版本，之后只能对账与读取。'),
        h('div', { className: 'atw-row' }, button('关批并固定依据', closeBatch, false, 'atw-primary')))
    }
    const renderActiveProjects = () => {
      if (!activeProjects.length) return null
      const selectedClosed = board?.state === 'closed'
      return h('section', { className: 'atw-progress-panel', 'aria-label': '当前工作区进行中的任务分组' },
        h('div', { className: 'atw-progress-head' },
          h('h2', null, `本工作区进行中的任务分组（${activeProjects.length}）`),
          h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, '实时账本'),
          h('span', { className: 'atw-muted', style: { fontSize: 12 } }, '直接派发到项目指挥的任务记录在任务分组账本中，不自动创建正式批次')),
        selectedClosed ? h('div', { role: 'status', className: 'atw-banner atw-warning', style: { margin: 0 } },
          `注意：下方选中的批次「${selected?.title || board.batchId}」属于已关闭的历史批次；本工作区仍有 ${activeProjects.length} 个未完成的任务分组正在推进，切勿将其误判为已完成。`) : null,
        h('div', { className: 'atw-progress-rows' },
          ...activeProjects.map(proj => h('div', { key: proj.slug, className: 'atw-progress-row' },
            h('span', { className: `atw-cb ${proj.blocked ? 'err' : proj.inProgress ? 'ok' : 'info'}` }, `${proj.done}/${proj.total} (${proj.pct}%)`),
            h('span', { className: 'atw-progress-row-title', title: `${proj.slug} · ${proj.goal}` }, `${proj.slug} · ${proj.goal}`),
            h('span', { className: 'atw-progress-row-who' }, [
              proj.inProgress ? `进行中 ${proj.inProgress}` : null,
              proj.review ? `待审核 ${proj.review}` : null,
              proj.blocked ? `阻塞 ${proj.blocked}` : null,
              proj.pending ? `待开始 ${proj.pending}` : null,
            ].filter(Boolean).join(' · ')),
            h('div', { className: 'atw-progress-track', role: 'progressbar', 'aria-valuenow': proj.pct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
              h('div', { className: 'atw-progress-fill', style: { width: `${proj.pct}%` } })),
            onOpenProject ? button('查看任务', () => onOpenProject(proj.slug), false, 'atw-link') : null))))
    }
    const renderBody = () => {
      if (!Array.isArray(batches)) return empty('正在读取批次目录…')
      if (!batches.length) return empty(error ? '批次目录不可读取，请重试。' : '当前身份下没有可见批次；批次的创建与派发仍在指挥台完成。')
      if (!board) return empty(error ? '批次看板不可读取。' : '正在读取批次看板…')
      const grid = rows.length ? h('div', { className: 'atw-grid' }, ...rows.map(renderRow)) : empty('该批次没有你可见的目标。')
      return h(React.Fragment, null, renderStats(), renderClose(), grid, renderDraft())
    }
    return h(React.Fragment, null,
      h('p', { className: 'atw-muted atw-toolbar-note' }, '批次看板只读：派发、交付、审核与回报按账本汇总，界面不另算状态，也不代替你下发指令。范围：' + (board?.scope || selected?.scope || '按当前身份裁剪')),
      renderActiveProjects(),
      renderSelector(),
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error) : null,
      notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null,
      renderBody())
  }
}

// P0 is an isolated preparation surface. It receives no host service or control callbacks.
function createP0WorkbenchPanel(React, { api, array }) {
  const { createElement: h, useState, useEffect, useRef } = React
  return function P0Workbench({ workspaceId, enabled, active }) {
    const [snapshot, setSnapshot] = useState(null)
    const [selected, setSelected] = useState('')
    const [page, setPage] = useState('overview')
    const [step, setStep] = useState(0)
    const [draftId, setDraftId] = useState('')
    const [restoreId, setRestoreId] = useState('')
    const [envelope, setEnvelope] = useState(null)
    const [payload, setPayload] = useState(null)
    const [dirty, setDirty] = useState(false)
    const [preview, setPreview] = useState(null)
    const [error, setError] = useState(null)
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [comparison, setComparison] = useState(null)
    const [exported, setExported] = useState(null)
    const [ack, setAck] = useState(false)
    const [attestation, setAttestation] = useState({ label: '', statement: '' })
    const [referenceForm, setReferenceForm] = useState({ kind: 'background', locator: '', teamKey: '', inlineContent: '', supplement: null })
    const [referencePreview, setReferencePreview] = useState(null)
    const pending = useRef(null), flight = useRef(false), editVersion = useRef(0), alive = useRef(true)
    const editingScope = useRef(null)
    const [readFailed, setReadFailed] = useState(false)
    const readEpoch = useRef(0)
    const missions = array(snapshot?.missions)
    const mission = missions.find(row => (row.missionIdentity?.missionId || row.slug) === selected)
    const identity = mission?.missionIdentity || null
    const currentScope = { contractVersion: 1, workspaceId, workspaceKey: snapshot?.binding?.workspaceKey || null, missionIdentity: identity }
    const scope = editingScope.current || currentScope
    const scopeUnavailable = !!editingScope.current && (readFailed || snapshot?.stale || snapshot?.partial || array(snapshot?.errors).length > 0 || currentScope.workspaceId !== scope.workspaceId || currentScope.workspaceKey !== scope.workspaceKey || identity?.missionId !== scope.missionIdentity?.missionId || identity?.generation !== scope.missionIdentity?.generation || !mission || ['identity_conflict', 'conflict', 'missing', 'unregistered'].includes(mission.identityStatus))
    const bound = !!scope.workspaceKey && !!identity?.missionId && !!identity?.generation && !['identity_conflict', 'conflict', 'missing', 'unregistered'].includes(mission?.identityStatus)
    const authority = snapshot?.capabilities?.confirmCapability
    const canConfirm = authority?.available === true
    const authorityReason = authority?.reason || 'ACTOR_AUTHORITY_UNCONNECTED'
    const uuid = () => { if (!globalThis.crypto?.randomUUID) throw new Error('安全UUID能力不可用；不能保存新草稿'); return globalThis.crypto.randomUUID() }
    const clone = value => JSON.parse(JSON.stringify(value))
    const fail = err => setError({ code: err.detail?.code || 'REQUEST_FAILED', message: err.message || String(err), fields: array(err.detail?.fields), currentRevision: err.detail?.currentRevision ?? null })
    async function call(action, fields = {}, bootstrap = false, requestScope = scope) {
      if (!bootstrap && scopeUnavailable && !['p0-request-get'].includes(action)) throw new Error('EDITING_SCOPE_UNAVAILABLE：来源身份已变化；保留原草稿与请求，恢复原来源后继续')
      const result = await api({ action, ...requestScope, ...(bootstrap ? { workspaceKey: snapshot?.binding?.workspaceKey || null, missionIdentity: null } : {}), ...fields })
      if (result.contractVersion !== 1) throw new Error('P0合同版本不匹配，输入保留')
      return result
    }
    async function run(operation) {
      if (flight.current || !active || !enabled) return
      flight.current = true; setBusy(true); setError(null); setNotice('')
      try { await operation() } catch (err) { if (alive.current) fail(err) }
      finally { flight.current = false; if (alive.current) setBusy(false) }
    }
    async function readSnapshot() {
      const ticket = ++readEpoch.current
      try {
        const result = await call('p0-read', {}, true)
        if (!alive.current || ticket !== readEpoch.current) return
        setSnapshot(result.data); setReadFailed(!result.data)
        setSelected(old => old || (editingScope.current ? '' : result.data?.missions?.[0]?.missionIdentity?.missionId || result.data?.missions?.[0]?.slug || ''))
      } catch (err) { if (ticket === readEpoch.current) setReadFailed(true); throw err }
    }
    useEffect(() => { alive.current = true; if (enabled && active && workspaceId) run(readSnapshot); return () => { alive.current = false; readEpoch.current++ } }, [enabled, active, workspaceId])
    const pointerKey = `dsh-agent-team.p0.pointer:${workspaceId}:${selected}`
    useEffect(() => { try { setRestoreId(globalThis.localStorage?.getItem(pointerKey) || '') } catch { /* optional index unavailable */ } }, [pointerKey])
    function selectMission(value) {
      if (payload || envelope || dirty || pending.current || flight.current) return
      setSelected(value)
    }
    function changed(next) { if (pending.current) return; if (!editingScope.current) editingScope.current = clone(scope); editVersion.current++; setPayload(next); setDirty(true); setPreview(null); setAck(false); setExported(null) }
    function acceptDraft(next, replaceInput = true) {
      if (!editingScope.current) editingScope.current = clone({ ...scope, workspaceKey: next.workspaceKey, missionIdentity: next.missionIdentity })
      setEnvelope(next); setDraftId(next.draftId); setRestoreId(next.draftId)
      if (replaceInput) { setPayload(clone(next.payload)); setDirty(false); setPreview(null); setAck(false) }
      try { globalThis.localStorage?.setItem(pointerKey, next.draftId) } catch { setNotice('草稿已持久保存；本地恢复索引不可用，请保留草稿ID') }
    }
    function newDraft() {
      if (!bound || payload) return
      try {
        const id = uuid(); setDraftId(id)
        changed({ mission: { slug: mission.slug || mission.legacy?.metadata?.slug || '', goal: mission.legacy?.metadata?.goal || '', scope: '', exclusions: '', priority: 'P1', knowledgeVersionIds: [], teamVersionIds: [], expectedDeliverables: [], acceptance: [], constraints: [] }, background: { goal: '', authorizedSources: [], content: '', gaps: [] }, backgroundRefIds: [], teamCompatibilityRefIds: [], goalResolution: null, tasks: [], progressPolicy: { denominator: 'all_legacy_tasks', emptyPercentage: null } })
        setPage('plan')
      } catch (err) { fail(err) }
    }
    async function mutate(action, fields, apply, retry = false) {
      const retryingUnknown = !!pending.current
      if (retryingUnknown && (!retry || action !== pending.current.action)) throw new Error('原请求结果未知：必须先按原ID查询或重试，不能替换操作')
      if (!pending.current && scopeUnavailable) throw new Error('EDITING_SCOPE_UNAVAILABLE：不能将编辑迁移到新身份；原输入已保留')
      const body = pending.current || clone({ action, ...scope, draftId, requestId: uuid(), expectedRevision: envelope?.revision || 0, ...fields })
      pending.current = body
      const version = editVersion.current
      try {
        const result = await api(body)
        if (result.contractVersion !== 1) throw new Error('P0合同版本不匹配')
        if (!alive.current) return
        pending.current = null
        apply(result.data, version === editVersion.current, result)
        setNotice(result.notice || '已保存本地计划；未执行，未投递')
      } catch (err) {
        if (!retryingUnknown && err.status && err.detail?.code !== 'STORAGE_RESULT_UNKNOWN' && err.status < 500) pending.current = null
        throw err
      }
    }
    const save = () => run(() => mutate('p0-draft-save', { payload }, (data, unchanged, result) => {
      if (result.replayed && data.revision < (envelope?.revision || 0)) { setNotice('旧幂等结果未覆盖当前输入；请查询当前版本'); return }
      acceptDraft(data, unchanged)
    }))
    const restore = compare => run(async () => {
      if (pending.current) return
      const version = editVersion.current
      const result = await call('p0-draft-get', { draftId: restoreId })
      if (compare || dirty || pending.current || version !== editVersion.current) { setComparison(result.data); return }
      acceptDraft(result.data); setPage('plan')
    })
    const validate = () => run(async () => { const result = await call('p0-plan-validate', { draftId, expectedRevision: envelope.revision }); setPreview(result.data); setAck(false); setStep(3); setPage('plan') })
    function button(text, fn, disabled = false, extra = {}) { return h('button', { type: 'button', disabled: busy || disabled, onClick: fn, ...extra }, text) }
    function field(label, value, update, options = {}) {
      return h('label', { className: 'atw-field' }, h('span', null, label), h(options.multiline ? 'textarea' : 'input', { 'aria-label': label, value: value ?? '', maxLength: 12000, disabled: busy || !!pending.current || options.disabled, onChange: e => update(e.target.value), ...options, multiline: undefined }))
    }
    const names = { mission: '目标与范围', slug: '既有任务组标识', goal: '目标', scope: '范围', exclusions: '排除范围', priority: '优先级', expectedDeliverables: '预期交付物', acceptance: '验收标准', constraints: '约束', background: '背景草稿', authorizedSources: '授权资料', locator: '来源位置', content: '完整内容', gaps: '资料缺口', backgroundRefIds: '本地背景引用', teamCompatibilityRefIds: '兼容团队引用', goalResolution: '目标冲突人工选择', title: '标题', description: '描述', teamRefId: '团队引用', roleKey: '角色', candidate: '候选负责者（非分配）', expectedModel: '期望模型（只记录）', requiredDeliverables: '必需交付', dependencyRowIds: '前置任务行ID', baselineBackgroundRefIds: '背景基线引用', reviewer: '独立审核分工', expectedLocation: '预期位置', type: '类型', rowId: '稳定计划行ID', knowledgeVersionIds: '正式知识版本（未接入）', teamVersionIds: '正式团队版本（未接入）' }
    const templates = { roles: { key: '', responsibilities: [], reviewRoleKeys: [], expectedModel: null }, authorizedSources: { locator: '', scope: 'inline', sha256: null, collectedAt: null, content: '', missingReason: '待核实' }, requiredDeliverables: { rowId: '', title: '', type: '', expectedLocation: '' } }
    function editor(value, update, path, key = '', locked = false) {
      const label = `${names[key] || key} · ${path}`
      if (Array.isArray(value)) return h('fieldset', { key: path, disabled: busy || !!pending.current || locked }, h('legend', null, label), ...value.map((item, i) => h('div', { key: i, className: 'p0-array-row' }, editor(item, next => update(value.map((row, n) => n === i ? next : row)), `${path}/${i}`, typeof item === 'object' ? '' : key), button(`删除 ${path}/${i}`, () => update(value.filter((_, n) => n !== i)), locked))), button(`添加 ${path}`, () => { const item = clone(templates[key] || ''); if (item && typeof item === 'object' && 'rowId' in item) item.rowId = `out-${uuid()}`; update([...value, item]) }, locked || value.length >= 200))
      if (value && typeof value === 'object') return h('fieldset', { key: path, disabled: busy || !!pending.current || locked }, h('legend', null, label), ...Object.entries(value).map(([name, item]) => editor(item, next => update({ ...value, [name]: next }), `${path}/${name}`, name, locked || ['knowledgeVersionIds', 'teamVersionIds', 'slug'].includes(name))))
      if (typeof value === 'boolean') return h('label', { key: path }, h('input', { type: 'checkbox', checked: value, disabled: locked || busy, onChange: e => update(e.target.checked) }), label)
      if (value === null && ['candidate', 'expectedModel', 'goalResolution'].includes(key)) return h('div', { key: path }, h('p', null, `${label}：null`), button(`填写 ${path}`, () => update(key === 'expectedModel' ? { provider: null, model: null, note: '' } : key === 'goalResolution' ? { selected: 'metadata', metadataHash: '', bodyHash: '', actorAttestation: '' } : { kind: 'unknown', id: null, evidenceRef: null }), locked))
      return h('div', { key: path }, field(label, value, next => update(next), { multiline: true, disabled: locked }), value === null ? h('small', null, '当前 null；输入后成为文本，留空不等于 null') : null, !locked && ['id', 'evidenceRef', 'provider', 'model', 'teamRefId', 'sha256', 'collectedAt', 'missingReason'].includes(key) ? button(`设为 null ${path}`, () => update(null)) : null)
    }
    const section = (title, child) => h('section', { className: 'p0-card' }, h('h3', null, title), child)
    const json = (title, data) => h('details', null, h('summary', null, title), h('pre', null, JSON.stringify(data, null, 2)))
    function fullPreview(value, path = '') {
      if (value !== null && typeof value === 'object') return h('div', { className: 'p0-preview-tree', key: path }, h('strong', null, path || 'PreviewPayload'), Object.keys(value).length ? Object.entries(value).map(([key, child]) => fullPreview(child, `${path}/${key}`)) : h('p', null, Array.isArray(value) ? '[]' : '{}'))
      return h('p', { key: path, style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, h('b', null, `${path}：`), JSON.stringify(value))
    }
    return h('div', { className: 'p0-workbench', 'aria-label': 'P0项目准备工作台', 'aria-busy': busy }, h('style', null, `
      :is(.atw,.dsh-agt) .p0-workbench{display:flex;flex:1;min-height:0;min-width:0;background:var(--atw-bg);color:var(--atw-text)}:is(.atw,.dsh-agt) .p0-nav{background:var(--atw-bg);color:var(--atw-text);width:190px;padding:16px 12px;flex-shrink:0;overflow:auto;border-right:1px solid var(--atw-line)}:is(.atw,.dsh-agt) .p0-nav h2{font-size:14px}:is(.atw,.dsh-agt) .p0-nav>p{color:var(--atw-muted);font-size:12px;margin-top:4px}:is(.atw,.dsh-agt) .p0-nav button{display:block;width:100%;text-align:left;margin:6px 0;background:transparent;color:inherit;border-color:transparent}:is(.atw,.dsh-agt) .p0-nav button[aria-current=page]{background:var(--atw-card);color:var(--atw-text);border-color:var(--atw-line);font-weight:650}:is(.atw,.dsh-agt) .p0-content{padding:16px;overflow:auto;min-width:0;min-height:0;flex:1;overscroll-behavior:contain}:is(.atw,.dsh-agt) .p0-content>p{margin-top:5px;color:var(--atw-muted)}:is(.atw,.dsh-agt) .p0-card{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:12px;padding:14px;margin:10px 0;min-width:0}:is(.atw,.dsh-agt) .p0-card h3{margin-bottom:8px}:is(.atw,.dsh-agt) .p0-workbench fieldset{border:1px solid var(--atw-line);border-radius:8px;margin:8px 0;padding:10px;min-width:0}:is(.atw,.dsh-agt) .p0-workbench legend{overflow-wrap:anywhere;max-width:100%}:is(.atw,.dsh-agt) .p0-workbench pre{white-space:pre-wrap;overflow-wrap:anywhere}:is(.atw,.dsh-agt) .p0-array-row{border-bottom:1px solid var(--atw-line);padding:8px 0}:is(.atw,.dsh-agt) .p0-preview-tree{padding-left:12px;border-left:2px solid var(--atw-line);overflow-wrap:anywhere}:is(.atw,.dsh-agt) .p0-stepper{display:flex;gap:6px;overflow:auto;margin:10px 0}:is(.atw,.dsh-agt) .p0-stepper button{white-space:nowrap}:is(.atw,.dsh-agt) .p0-workbench .atw-field{display:flex;flex-direction:column;gap:4px;margin:8px 0}:is(.atw,.dsh-agt) .p0-workbench button{white-space:normal}:is(.atw,.dsh-agt) .p0-workbench button[aria-current=step]{background:var(--atw-accent);color:var(--atw-accent-foreground)}
      @container(max-width:950px){:is(.atw,.dsh-agt) .p0-nav{width:165px}:is(.atw,.dsh-agt) .p0-content{padding:14px}}@container(max-width:680px){:is(.atw,.dsh-agt) .p0-workbench{display:flex;flex-direction:column;overflow:hidden}:is(.atw,.dsh-agt) .p0-nav{width:100%;padding:8px 12px;display:flex;gap:6px;flex-wrap:wrap;border-right:0;border-bottom:1px solid var(--atw-line);max-height:100px}:is(.atw,.dsh-agt) .p0-nav h2,:is(.atw,.dsh-agt) .p0-nav>p{align-self:center}:is(.atw,.dsh-agt) .p0-nav button{width:auto;margin:0}:is(.atw,.dsh-agt) .p0-content{padding:12px}:is(.atw,.dsh-agt) .p0-card{padding:12px}}`),
      h('nav', { className: 'p0-nav', 'aria-label': '项目准备导航' }, h('h2', null, '项目指挥台'), h('p', null, '兼容数据 · 本地计划'), ...[['overview', '项目概览'], ['background', '项目背景'], ['plan', '结构化计划']].map(([key, title]) => button(title, () => setPage(key), false, { key, 'aria-current': page === key ? 'page' : undefined }))),
      h('main', { className: 'p0-content' }, h('h2', null, '把目标变成可验收的成果'), h('p', null, '我要完成什么 → 谁来帮我完成 → 怎样才算完成'), h('p', { id: 'p0-execute-reason' }, 'P0仅准备计划，执行未接入。未创建CLI任务组，候选人不是Assignment。'),
        !enabled ? h('p', { role: 'status' }, '服务未提供 p0-contract-v1；只读入口不可用，请等待候选接入。') : null,
        button('刷新来源', () => run(readSnapshot), !enabled),
        error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, h('strong', null, `${error.code}：${error.message}`), h('p', null, `本地输入保留；未执行。服务端当前修订：${error.currentRevision ?? '未知'}。请读取当前版本比较；不会自动覆盖。`), ...error.fields.map((row, i) => h('p', { key: i }, `${row.path}：${row.code} ${row.message}`))) : null,
        scopeUnavailable ? section('EDITING_SCOPE_UNAVAILABLE：来源身份冲突', h(React.Fragment, null, h('p', { role: 'alert' }, '当前来源缺失、过期或世代/绑定已变化。原编辑scope、输入、持久Envelope和未知请求均保留；不迁移到新身份。恢复原来源后可继续；未知请求仍按原scope查询/重试。'), json('保留的编辑scope', editingScope.current))) : null,
        notice ? h('p', { role: 'status' }, notice) : null,
        pending.current ? section('请求结果未知：禁止新意图覆盖', h(React.Fragment, null, h('p', null, `requestId=${pending.current.requestId}；输入及完整原请求已保留在本页内存，关闭页面前请复制。`), json('原请求', pending.current), button('查询原请求', () => run(async () => { const result = await call('p0-request-get', { requestId: pending.current.requestId }, false, { contractVersion: pending.current.contractVersion, workspaceId: pending.current.workspaceId, workspaceKey: pending.current.workspaceKey, missionIdentity: pending.current.missionIdentity }); setComparison(result.data); })), button('同ID原载荷重试', () => run(() => mutate(pending.current.action, {}, (data, unchanged) => { const next = data.draft || data; if (next.payload) acceptDraft(next, unchanged); else setComparison(data) }, true))))) : null,
        snapshot ? section('数据来源与覆盖', h(React.Fragment, null, h('p', null, `采集时间：${snapshot.observedAt || 'unknown'} · ${snapshot.stale || error ? 'stale / 已过期' : '按来源报告'} · events仅尾部窗口，非完整历史`), json('完整来源 / 覆盖 / 错误', { source: snapshot.source, coverage: snapshot.coverage, errors: snapshot.errors }), h('label', { className: 'atw-field' }, '既有任务组', h('select', { 'aria-label': '既有任务组', value: selected, disabled: busy || dirty || !!pending.current, onChange: e => selectMission(e.target.value) }, h('option', { value: '' }, '请选择既有任务组'), ...missions.map(row => h('option', { key: row.missionIdentity?.missionId || row.slug, value: row.missionIdentity?.missionId || row.slug }, row.slug || row.legacy?.metadata?.goal || '身份未知')))), !missions.length ? h('p', null, '尚无既有任务组。P0不创建CLI组，请由Commander按原流程建立。') : null)) : null,
        !bound ? section('先核对身份登记', h(React.Fragment, null, h('p', null, '未登记只兼容读；不能保存、冻结或确认。相同字节离线重建无法完备识别；复制/重建须重新绑定，不从角色猜会话。'), json('绑定候选（请逐项核对）', snapshot?.bindingCandidate), field('人工核对标签（未认证）', attestation.label, label => setAttestation(old => ({ ...old, label }))), field('路径与来源核对声明', attestation.statement, statement => setAttestation(old => ({ ...old, statement }))), button('明确登记当前候选', () => run(async () => { await call('p0-bind', { mode: snapshot?.binding ? 'extend' : 'register', requestId: uuid(), expectedRevision: snapshot?.binding?.revision || 0, candidateHash: snapshot.bindingCandidateHash, attestation, previousWorkspaceKey: null, targetSlug: null }, true); await readSnapshot() }), !snapshot?.bindingCandidateHash || !attestation.label || !attestation.statement))) : null,
        page === 'overview' ? section('项目进展与下一步', h(React.Fragment, null, fullPreview(snapshot?.overview || {}), json('既有任务组原值、映射与来源（不裁剪）', mission || null), h('p', null, 'completed / 全部Task；空组无百分比。历史账本通过，版本绑定未核实；会话运行不计完成。'), h('p', null, error || snapshot?.stale || array(snapshot?.errors).length ? '下一步：核对数据' : !payload ? '下一步：整理背景 / 恢复或建立本地草稿' : dirty ? '下一步：保存草稿后预览' : '下一步：补缺项并服务端预览；已确认也未执行'), button('整理背景', () => setPage('background')), button('建立既有Mission本地草稿', newDraft, !bound || !!payload))) : null,
        section('草稿保存与恢复', h(React.Fragment, null, h('p', null, `草稿 ${draftId || '未建立'} · revision=${envelope?.revision || 0} · planRevision=${envelope?.planRevision || 0} · ${dirty ? '本地未保存；旧确认不可用于当前输入' : '当前存储版本'} · 未执行`), button('建立本地草稿', newDraft, !bound || !!payload), button('保存草稿（不执行）', save, !payload || !bound || !!pending.current), field('恢复草稿UUID', restoreId, setRestoreId), button('读取持久草稿', () => restore(false), !bound || !restoreId), button('读取当前版本用于比较（保留输入）', () => restore(true), !bound || !restoreId), comparison ? h('div', null, json('服务端版本 / 请求结果（本地输入未覆盖）', comparison), comparison.payload ? button('明确采用服务端版本（替换本地输入）', () => { acceptDraft(comparison); setComparison(null) }, !!pending.current) : null, comparison.payload ? button('保留本地输入，以服务端revision重新保存', () => { setEnvelope(comparison); setComparison(null); setPreview(null); setAck(false); setDirty(true) }, !!pending.current) : null) : null)),
        payload && (page === 'background' || page === 'plan' && step === 1) ? section('背景草稿 / 兼容团队职责', h(React.Fragment, null, editor(payload.background, background => changed({ ...payload, background }), '/background', 'background'), json('目标原文 / 双源hash / 冲突（只读）', { metadataGoal: mission?.legacy?.metadata?.goal, goalText: mission?.legacy?.goalText, goalComparison: mission?.goalComparison, sources: mission?.sources }), button('显式导入manual原文为背景副本', () => { const manual = mission?.legacy?.manualContext; if (!manual) { setError({ code: 'MANUAL_MISSING', message: '来源未提供manual原文', fields: [] }); return } changed({ ...payload, background: { ...payload.background, content: JSON.stringify(manual, null, 2), authorizedSources: [...payload.background.authorizedSources, { locator: 'manual-context:goal', scope: 'manual-context', sha256: snapshot?.manual?.source?.sha256 || null, collectedAt: snapshot?.observedAt || null, content: JSON.stringify(manual, null, 2), missingReason: snapshot?.manual?.source?.sha256 ? null : 'manual原文件hash未接入；副本非确认版本' }] } }) }), h('p', null, 'manual只读；导入不会双向同步。delivery=not_provided，历史资料接收=unknown。'), editor(payload.backgroundRefIds, backgroundRefIds => changed({ ...payload, backgroundRefIds }), '/backgroundRefIds', 'backgroundRefIds'), editor(payload.teamCompatibilityRefIds, teamCompatibilityRefIds => changed({ ...payload, teamCompatibilityRefIds }), '/teamCompatibilityRefIds', 'teamCompatibilityRefIds'), field('引用类别 background / team_compat', referenceForm.kind, kind => { setReferenceForm(old => ({ ...old, kind })); setReferencePreview(null) }), field('授权来源locator（服务端白名单）', referenceForm.locator, locator => { setReferenceForm(old => ({ ...old, locator })); setReferencePreview(null) }), field('团队key（背景可留空）', referenceForm.teamKey, teamKey => { setReferenceForm(old => ({ ...old, teamKey })); setReferencePreview(null) }), field('人工inline原文', referenceForm.inlineContent, inlineContent => { setReferenceForm(old => ({ ...old, inlineContent })); setReferencePreview(null) }, { multiline: true }), json('团队原配置及缺少职责说明', snapshot?.teams || mission?.teams || null), referenceForm.supplement ? editor(referenceForm.supplement, supplement => { setReferenceForm(old => ({ ...old, supplement })); setReferencePreview(null) }, '/supplement') : button('填写兼容团队职责（非TeamVersion）', () => setReferenceForm(old => ({ ...old, supplement: { teamKey: old.teamKey, configLocator: 'teams/teams.yaml', configSha256: '', rawTeam: {}, roles: [{ key: '', responsibilities: [], reviewRoleKeys: [], expectedModel: null }], collaborationRules: [], reviewerPolicy: { independentActorsRequired: true } } }))), button('服务端预览引用', () => run(async () => { const result = await call('p0-reference-preview', { draftId, kind: referenceForm.kind, selection: { locator: referenceForm.locator, teamKey: referenceForm.teamKey || null, inlineContent: referenceForm.inlineContent || null }, supplement: referenceForm.supplement }); setReferencePreview(result.data) }), !envelope || dirty), referencePreview ? json('引用完整候选与hash', referencePreview) : null, h('p', { id: 'p0-authority-reason' }, `本地资料freeze / plan-confirm权限：${canConfirm ? '服务端能力可用，仍需最终校验' : `unknown / 禁用：${authorityReason}`}`), button('确认本地资料版本（非知识发布）', () => { if (!canConfirm) return; run(() => mutate('p0-reference-freeze', { candidate: referencePreview.candidate, candidateHash: referencePreview.candidateHash, acknowledgement: 'local-reference-only' }, data => { acceptDraft(data.draft); setNotice(`已冻结本地引用 ${data.reference.localReferenceId}；须明确选入草稿再保存`); setComparison(data.reference) })) }, !canConfirm || !referencePreview || dirty, { 'aria-describedby': 'p0-authority-reason' }))) : null,
        page === 'plan' && payload ? h(React.Fragment, null, h('nav', { className: 'p0-stepper', 'aria-label': '四步结构化计划' }, ...['①目标与范围', '②背景与团队', '③任务与验收', '④完整预览与人工确认'].map((label, i) => button(label, () => setStep(i), false, { key: i, 'aria-current': step === i ? 'step' : undefined }))),
          step === 0 ? section('① 目标与范围', h(React.Fragment, null, editor(payload.mission, mission => changed({ ...payload, mission }), '/mission', 'mission'), editor(payload.goalResolution, goalResolution => changed({ ...payload, goalResolution }), '/goalResolution', 'goalResolution'), h('p', null, '正式知识/团队版本未接入，必须[]；slug绑定既有Mission，不支持改名。'))) : null,
          step === 2 ? section('③ 任意任务行与依赖DAG', h(React.Fragment, null, h('p', null, '计划行不是CLI任务；依赖引用同草稿rowId。删除行不静默移除其他依赖，悬空将由服务端定位。'), ...payload.tasks.map((task, i) => h('article', { className: 'p0-card', key: task.rowId }, h('h3', null, `${i + 1}. ${task.title || '待填写任务'} · ${task.rowId}`), editor(task, next => changed({ ...payload, tasks: payload.tasks.map((row, n) => n === i ? next : row) }), `/tasks/${i}`), button(`删除任务 ${task.rowId}`, () => changed({ ...payload, tasks: payload.tasks.filter((_, n) => n !== i) }), !!pending.current))), button('添加任务', () => changed({ ...payload, tasks: [...payload.tasks, { rowId: `row-${uuid()}`, title: '', description: '', teamRefId: null, roleKey: '', candidate: { kind: 'unknown', id: null, evidenceRef: null }, expectedModel: null, acceptance: [], requiredDeliverables: [], dependencyRowIds: [], baselineBackgroundRefIds: [], reviewer: { teamRefId: null, roleKey: '', candidate: { kind: 'unknown', id: null, evidenceRef: null } } }] }), payload.tasks.length >= 200 || !!pending.current), section('模型能力接缝', h(React.Fragment, null, h('p', null, 'expectedModel只记录期望；actualModel=unknown（未接入生效回读）。模型目录/选择由独立能力接缝核实，本页不调宿主session/model API。'), json('服务端实际报告的模型能力', snapshot?.capabilities?.models || { catalog: 'unknown', selection: 'unknown', actual: 'unknown' }), h('select', { disabled: true, 'aria-label': '宿主模型选择（正式接缝待接入）', 'aria-describedby': 'p0-model-reason' }, h('option', null, 'unknown · 正式模型接缝未接入')), h('p', { id: 'p0-model-reason' }, '宿主模型选择正式接口尚未路由；可在任务expectedModel记录期望，不表示真实选择或生效。'))))) : null,
          step === 3 ? section('④ 同一服务端完整预览', h(React.Fragment, null, button('服务端完整预览 / DAG校验', validate, dirty || !envelope || !!pending.current), h('p', null, '任何本地编辑立即撤UI确认；先保存→服务端预览，不另拼摘要。'), preview ? h(React.Fragment, null, h('p', null, `payloadHash=${preview.payloadHash} · planRevision=${preview.planRevision} · valid=${preview.valid}`), ...array(preview.validationErrors).map((row, i) => h('p', { key: i, role: 'alert' }, `${row.path}：${row.code} ${row.message} ${JSON.stringify(row.cyclePath || '')}`)), fullPreview(preview.previewPayload), json('同一规范JSON（完整）', preview.canonicalJson), h('label', null, h('input', { type: 'checkbox', checked: ack, disabled: dirty, onChange: e => setAck(e.target.checked) }), '已逐字段核对：只确认本地计划，不执行、不投递')) : null, h('p', { id: 'p0-confirm-reason' }, !canConfirm ? `确认禁用：${authorityReason}，服务端authority未知` : '确认仍由服务端重新核验身份/来源/hash/权限。'), button('确认此本地计划版本（未执行）', () => { if (!canConfirm || dirty || !preview?.valid || !ack) return; run(() => mutate('p0-plan-confirm', { planRevision: preview.planRevision, payloadHash: preview.payloadHash, acknowledgement: 'local-plan-only-not-executed' }, data => acceptDraft(data.draft))) }, !canConfirm || dirty || !preview?.valid || !ack || !!pending.current, { 'aria-describedby': 'p0-confirm-reason' }), button('检查并执行（永久禁用）', () => {}, true, { 'aria-describedby': 'p0-execute-reason' }), envelope?.effectiveConfirmation && !dirty ? h(React.Fragment, null, json('有效本地确认；未执行', envelope.effectiveConfirmation), button('撤销本地确认（未执行）', () => run(() => mutate('p0-plan-cancel', { confirmationId: envelope.effectiveConfirmation.id, reason: '用户明确撤销本地确认' }, data => acceptDraft(data.draft))))) : null, button('服务端导出当前持久版本', () => run(async () => { const result = await call('p0-export', { draftId, expectedRevision: envelope.revision }); setExported(result.data) }), !envelope || dirty || !!pending.current), exported ? h('div', null, h('p', null, `SHA256 ${exported.sha256}`), h('a', { download: exported.filename, href: `data:application/json;charset=utf-8,${encodeURIComponent(exported.content)}` }, '下载服务端完整导出'), h('pre', null, exported.content)) : null, json('确认历史 / 来源 / 保存校验', { confirmationHistory: envelope?.confirmationHistory, source: envelope?.source, observedAt: envelope?.observedAt, coverage: envelope?.coverage, stale: envelope?.stale, errors: envelope?.errors, validationErrors: envelope?.validationErrors }))) : null,
          button('上一步', () => setStep(Math.max(0, step - 1)), step === 0), button('下一步', () => setStep(Math.min(3, step + 1)), step === 3), button('取消向导（保留本页输入，不写接口）', () => setPage('overview'))) : null))
  }
}

// MODEL-003: an isolated top-level model dispatch surface. It owns its own exact
// route client, never touches the P0 pages, and never calls host control services.
// Contract: explicit-only. `inherit` and any silent fallback are not implemented.
function createModelDispatchPanel(React, {
  api,
  modelApi,
  array,
  MODEL_CSS,
  MODEL_ERROR_CODES,
  MODEL_ERROR_TEXT,
}) {
  const { createElement: h, useState, useEffect, useRef } = React
  const MODEL_OPERATION_STORE = new Map()
  const MODEL_OPERATION_STORAGE_PREFIX = 'dsh-agent-team.model-dispatch.op.'
  const MODEL_PERSISTED_KEYS = ['action', 'requestId', 'previewId', 'previewHash', 'dispatchId', 'taskId', 'workspaceId', 'rootSessionId', 'createdAt', 'body']

  function modelSubjectKey({ workspaceId, rootSessionId, taskId }) {
    return [workspaceId || '', rootSessionId || '', taskId || ''].join('|')
  }
  function readStoredOperation(subjectKey) {
    try {
      const raw = globalThis.localStorage?.getItem(MODEL_OPERATION_STORAGE_PREFIX + subjectKey)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return null
      const kept = {}
      for (const key of MODEL_PERSISTED_KEYS) if (key in parsed) kept[key] = parsed[key]
      kept.subjectKey = subjectKey
      return kept
    } catch { return null }
  }
  function writeStoredOperation(subjectKey, operation) {
    try {
      if (!operation) { globalThis.localStorage?.removeItem(MODEL_OPERATION_STORAGE_PREFIX + subjectKey); return }
      const kept = {}
      for (const key of MODEL_PERSISTED_KEYS) if (key in operation) kept[key] = operation[key]
      globalThis.localStorage?.setItem(MODEL_OPERATION_STORAGE_PREFIX + subjectKey, JSON.stringify(kept))
    } catch { /* storage unavailable: the in-memory store still holds the handle */ }
  }
  function storeOperation(subjectKey, operation) {
    if (operation) MODEL_OPERATION_STORE.set(subjectKey, operation)
    else MODEL_OPERATION_STORE.delete(subjectKey)
    writeStoredOperation(subjectKey, operation)
  }
  function loadOperation(subjectKey) {
    const live = MODEL_OPERATION_STORE.get(subjectKey)
    if (live) return live
    const stored = readStoredOperation(subjectKey)
    if (stored) MODEL_OPERATION_STORE.set(subjectKey, stored)
    return stored
  }

  return function ModelDispatch({ workspaceId, rootSessionId, enabled, active, roots, boundRootSessionId = null, onPickRoot = null, ledgerTasks = [] }) {
    const [snapshot, setSnapshot] = useState(null)
    const [readFailed, setReadFailed] = useState(false)
    const [readError, setReadError] = useState(null)
    const [catalog, setCatalog] = useState(null)
    const [catalogError, setCatalogError] = useState(null)
    const [selection, setSelection] = useState(null)
    const [role, setRole] = useState('')
    const [promptExtra, setPromptExtra] = useState('')
    const [effort, setEffort] = useState('')
    const [source, setSource] = useState(null)
    const [sourceError, setSourceError] = useState(null)
    const [preview, setPreview] = useState(null)
    const [previewStale, setPreviewStale] = useState(false)
    const [ack, setAck] = useState(false)
    const [dispatch, setDispatch] = useState(null)
    const [pending, setPending] = useState(null)
    const [operation, setOperation] = useState(null)
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState('')
    const alive = useRef(true)
    const pendingRef = useRef(null)
    const preparedTaskRefRef = useRef(null)
    const staleFromServer = useRef(false)
    const generation = useRef(0)
    const inflight = useRef({})
    pendingRef.current = pending
    const clone = value => JSON.parse(JSON.stringify(value))
    const uuid = () => { if (!globalThis.crypto?.randomUUID) throw new Error('安全UUID能力不可用；不能准备预览'); return globalThis.crypto.randomUUID() }
    const deriveFrom = (snap, wantedTaskId) => {
      const rows = array(snap?.missions)
      const wanted = rows.find(row => row.slug === missionSlug)
      const group = wanted || rows.find(row => row.identityStatus === 'registered') || rows[0] || null
      const groupIdentity = group?.missionIdentity || null
      const groupBound = !!snap?.binding?.workspaceKey && !!groupIdentity?.missionId && !!groupIdentity?.generation && group?.identityStatus === 'registered'
      const groupTasks = array(group?.taskIdentities).filter(row => row.identityStatus === 'registered' && row.entityId)
      const picked = groupTasks.find(row => row.rawTaskId === wantedTaskId) || groupTasks[0] || null
      const ref = groupBound && picked && picked.entityId && picked.generation
        ? { workspaceId, workspaceKey: snap.binding.workspaceKey, missionId: groupIdentity.missionId, missionGeneration: groupIdentity.generation, taskEntityId: picked.entityId, taskGeneration: picked.generation, taskId: picked.rawTaskId }
        : null
      return { group, groupIdentity, groupBound, groupTasks, picked, ref }
    }
    const missions = array(snapshot?.missions)
    const [missionSlug, setMissionSlug] = useState('')
    const mission = missions.find(row => row.slug === missionSlug)
      || missions.find(row => row.identityStatus === 'registered')
      || missions[0]
      || null
    const identity = mission?.missionIdentity || null
    const taskIdentities = array(mission?.taskIdentities)
    const bound = !!snapshot?.binding?.workspaceKey && !!identity?.missionId && !!identity?.generation && mission?.identityStatus === 'registered'
    const registeredTasks = taskIdentities.filter(row => row.identityStatus === 'registered' && row.entityId)
    const [taskId, setTaskId] = useState('')
    const task = registeredTasks.find(row => row.rawTaskId === taskId) || registeredTasks[0] || null
    const taskRef = bound && task && task.entityId && task.generation
      ? { workspaceId, workspaceKey: snapshot.binding.workspaceKey, missionId: identity.missionId, missionGeneration: identity.generation, taskEntityId: task.entityId, taskGeneration: task.generation, taskId: task.rawTaskId }
      : null
    const bindingReason = !snapshot ? '尚未读取绑定来源。' : !snapshot.binding?.workspaceKey ? 'TASK_BINDING_UNAVAILABLE：当前工作区没有已登记绑定。' : !identity?.missionId ? 'TASK_BINDING_UNAVAILABLE：既有任务组没有登记身份。' : mission?.identityStatus !== 'registered' ? `TASK_BINDING_UNAVAILABLE：任务组身份状态为 ${mission?.identityStatus || '未知'}。` : !registeredTasks.length ? 'TASK_BINDING_UNAVAILABLE：该任务组没有已登记的任务身份。' : ''
    const routes = array(catalog?.allowedRoutes)
    const route = selection ? routes.find(row => row.provider === selection.provider && row.model === selection.model) : null
    const efforts = array(route?.reasoning?.efforts)
    const selectedRoute = selection ? { provider: selection.provider, model: selection.model, ...(effort ? { reasoningEffort: effort } : {}) } : null
    const hasSelection = !!(selectedRoute?.provider && selectedRoute?.model)
    const catalogReady = catalog?.status === 'ready'
    const subjectKey = modelSubjectKey({ workspaceId, rootSessionId, taskId: task?.rawTaskId || taskId })
    const ledgerRole = (() => {
      const ledger = array(ledgerTasks).find(row => row && (row.id === (task?.rawTaskId || taskId)))
      return ledger && typeof ledger.role === 'string' ? ledger.role : ''
    })()
    const defaultRole = ledgerRole || (typeof task?.role === 'string' ? task.role : '')
    useEffect(() => { setRole(defaultRole) }, [subjectKey, defaultRole])
    const blockedByOperation = !!operation
    const roleReady = role.trim().length > 0
    const canPrepare = !!(enabled && active && workspaceId && rootSessionId && taskRef && source?.taskVersionToken && hasSelection && !blockedByOperation)
    useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
    useEffect(() => {
      if (!enabled || !active || !workspaceId) return
      let cancelled = false
      setReadFailed(false); setReadError(null)
      api({ action: 'p0-read', contractVersion: 1, workspaceId, workspaceKey: null, missionIdentity: null }).then(result => {
        if (cancelled || !alive.current) return
        setSnapshot(result.data); setReadFailed(!result.data)
      }).catch(err => { if (!cancelled && alive.current) { setReadFailed(true); setReadError({ code: err?.code ?? null, message: err?.message ?? String(err) }) } })
      return () => { cancelled = true }
    }, [enabled, active, workspaceId])
    useEffect(() => {
      if (!enabled || !active) return
      const stored = loadOperation(subjectKey)
      if (!stored) { setOperation(null); setPending(null); return }
      setOperation(stored)
      const sameSubject = stored.workspaceId === workspaceId
        && stored.rootSessionId === rootSessionId
        && (stored.taskId ?? '') === (task?.rawTaskId || taskId || '')
      if (!sameSubject) { setOperation(null); setPending(null); return }
      if (stored.body) setPending({ action: stored.action, requestId: stored.requestId, body: stored.body })
      else setPending(null)
      if (stored.dispatchId) setDispatch({ dispatchId: stored.dispatchId, status: 'unknown', restored: true })
      setNotice(stored.body
        ? '存在未决请求：必须先同 ID 重试或查询分派状态，不会静默丢弃。'
        : '存在未决请求，但原载荷已不可得：只能查询分派状态，不能重建请求冒充原意图。')
    }, [subjectKey, enabled, active, workspaceId, rootSessionId, task?.rawTaskId, taskId])
    useEffect(() => {
      if (!preview) return
      const boundTaskRef = preview.targetBinding?.taskRef || null
      const boundRoot = preview.targetBinding?.rootSessionId || null
      const sentTaskRef = preparedTaskRefRef.current
      const echoKeys = boundTaskRef && typeof boundTaskRef === 'object' ? Object.keys(boundTaskRef) : []
      const echoIsEmpty = !boundTaskRef || echoKeys.length === 0
      const currentMatchesSent = !!sentTaskRef && !!taskRef
        && Object.keys(sentTaskRef).every(key => sentTaskRef[key] === taskRef[key])
        && Object.keys(taskRef).every(key => taskRef[key] === sentTaskRef[key])
      const echoMatches = echoIsEmpty
        ? true
        : (!!sentTaskRef
          && Object.keys(sentTaskRef).every(key => sentTaskRef[key] === boundTaskRef[key])
          && echoKeys.every(key => boundTaskRef[key] === sentTaskRef[key]))
      const sameRoot = !boundRoot || boundRoot === rootSessionId
      if (!currentMatchesSent || !echoMatches || !sameRoot) {
        setPreviewStale(true); setAck(false)
        setNotice('绑定已变化（任务或根会话），请重新 prepare；旧预览已失效。')
      } else if (previewStale && !staleFromServer.current) {
        setPreviewStale(false); setAck(false)
        setNotice('')
      }
    }, [preview, taskRef, rootSessionId])
    const fail = (err, scope) => {
      const code = typeof err?.code === 'string' && MODEL_ERROR_CODES.includes(err.code) ? err.code : 'DISPATCH_UNAVAILABLE'
      const payload = { code, message: MODEL_ERROR_TEXT[code] || '请求被拒绝，详情以服务端为准。', scope, dispatchId: err?.dispatchId || null, unknown: !err?.status }
      if (scope === 'catalog') setCatalogError(payload)
      else if (scope === 'source') setSourceError(payload)
      else setNotice('')
      return payload
    }
    async function loadCatalog() {
      if (!enabled || !active || !workspaceId || !rootSessionId) return
      setBusy(true); setCatalogError(null)
      try {
        const data = await modelApi({ action: 'catalog', workspaceId, rootSessionId })
        if (!alive.current) return
        setCatalog(data); setNotice('')
      } catch (err) { if (alive.current) fail(err, 'catalog') }
      finally { if (alive.current) setBusy(false) }
    }
    async function loadSource() {
      if (!taskRef) { setSourceError({ code: 'TASK_BINDING_UNAVAILABLE', message: MODEL_ERROR_TEXT.TASK_BINDING_UNAVAILABLE, scope: 'source', dispatchId: null }); return }
      setBusy(true); setSourceError(null)
      try {
        const fresh = await api({ action: 'p0-read', contractVersion: 1, workspaceId, workspaceKey: null, missionIdentity: null })
        if (!alive.current) return
        if (fresh?.data) setSnapshot(fresh.data)
        const data = await modelApi({ action: 'task-source', workspaceId, rootSessionId, taskRef })
        if (!alive.current) return
        setSource(data); setNotice('')
      } catch (err) { if (alive.current) fail(err, 'source') }
      finally { if (alive.current) setBusy(false) }
    }
    async function readFreshSource() {
      const fresh = await api({ action: 'p0-read', contractVersion: 1, workspaceId, workspaceKey: null, missionIdentity: null })
      const snap = fresh?.data || null
      if (!snap) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：无法读取绑定与身份来源'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      const derived = deriveFrom(snap, task?.rawTaskId || taskId)
      if (!derived.ref) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：刷新后该任务身份已不存在或未登记，请重新选择任务。'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      const sameSubject = taskRef
        && Object.keys(taskRef).every(key => taskRef[key] === derived.ref[key])
        && Object.keys(derived.ref).every(key => derived.ref[key] === taskRef[key])
      if (!sameSubject) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：刷新后任务身份已改变，请重新选择任务后再准备。'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      const data = await modelApi({ action: 'task-source', workspaceId, rootSessionId, taskRef: derived.ref })
      if (!data?.taskVersionToken) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：刷新未取得任务来源版本标识。'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      return { snapshot: snap, taskRef: derived.ref, taskVersionToken: data.taskVersionToken, source: data }
    }
    async function prepare(retry = false) {
      if (inflight.current.prepare) return
      if (!retry && pendingRef.current) return
      if (!retry && !canPrepare) return
      let body = retry && pendingRef.current?.body
        ? clone(pendingRef.current.body)
        : { action: 'prepare', workspaceId, rootSessionId, taskRef, role: role.trim(), promptExtra: promptExtra.trim(), expectedTaskVersionToken: source.taskVersionToken, choice: { mode: 'explicit', selection: selectedRoute }, requestId: uuid() }
      if (!retry && previewStale) {
        const myGeneration = ++generation.current
        inflight.current.prepare = true
        setBusy(true); setNotice(''); setSourceError(null)
        let fresh = null
        try {
          fresh = await readFreshSource()
        } catch (err) {
          if (alive.current && myGeneration === generation.current) {
            const info = fail(err, 'source')
            setNotice(`${info.code}：${info.message} 未发送准备请求。`)
          }
          inflight.current.prepare = false
          if (alive.current) setBusy(false)
          return
        }
        if (!alive.current || myGeneration !== generation.current) { inflight.current.prepare = false; return }
        setSnapshot(fresh.snapshot); setSource(fresh.source)
        body = { action: 'prepare', workspaceId, rootSessionId, taskRef: fresh.taskRef, role: role.trim(), promptExtra: promptExtra.trim(), expectedTaskVersionToken: fresh.taskVersionToken, choice: { mode: 'explicit', selection: selectedRoute }, requestId: uuid() }
        generation.current = myGeneration
      }
      const myGeneration = ++generation.current
      inflight.current.prepare = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi(body)
        if (!alive.current || myGeneration !== generation.current) return
        setPending(null); setOperation(null); storeOperation(subjectKey, null)
        preparedTaskRefRef.current = clone(body.taskRef)
        staleFromServer.current = false
        setPreview({ ...data, requestId: body.requestId }); setPreviewStale(false); setAck(false); setDispatch(null)
        setNotice('已冻结预览；尚未创建任何成员。')
      } catch (err) {
        if (!alive.current || myGeneration !== generation.current) return
        const info = fail(err, 'prepare')
        if (err?.code === 'SOURCE_OR_TEMPLATE_CHANGED') { staleFromServer.current = true; setPreviewStale(true); setPreview(null); setAck(false) }
        if (err?.status && err.status < 500) { setPending(null); setOperation(null); storeOperation(subjectKey, null) }
        else {
          setPending({ action: 'prepare', requestId: body.requestId, body })
          const record = { action: 'prepare', requestId: body.requestId, body, taskId: task?.rawTaskId || taskId, workspaceId, rootSessionId, createdAt: Date.now() }
          setOperation(record); storeOperation(subjectKey, record)
        }
        setNotice(err?.status ? `${info.code}：${info.message}` : `请求结果未知：${info.message} 原请求标识 ${body.requestId} 与原载荷已保留。`)
      } finally { inflight.current.prepare = false; if (alive.current) setBusy(false) }
    }
    async function confirm(retry = false) {
      if (inflight.current.confirm) return
      if (!retry && pendingRef.current) return
      if (!retry && !(preview && ack && !previewStale)) return
      const body = retry && pendingRef.current?.body
        ? clone(pendingRef.current.body)
        : { action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: uuid(), confirmed: true }
      const myGeneration = ++generation.current
      inflight.current.confirm = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi(body)
        if (!alive.current || myGeneration !== generation.current) return
        setPending(null); setOperation(null); storeOperation(subjectKey, null)
        setDispatch(data)
        const handle = { action: 'confirm', requestId: body.requestId, dispatchId: data?.dispatchId || null, previewId: body.previewId, taskId: task?.rawTaskId || taskId, workspaceId, rootSessionId, createdAt: Date.now() }
        if (data?.status === 'accepted') {
          setOperation(handle); storeOperation(subjectKey, handle)
          setNotice('已接收，尚无本次请求模型证据。')
        } else {
          setPending({ action: 'confirm', requestId: body.requestId, body })
          setOperation({ ...handle, body }); storeOperation(subjectKey, { ...handle, body })
          setNotice('请求结果未知，保留原分派句柄供查询。')
        }
      } catch (err) {
        if (!alive.current || myGeneration !== generation.current) return
        const info = fail(err, 'confirm')
        if (['SOURCE_OR_TEMPLATE_CHANGED', 'BINDING_STALE', 'ROLE_NOT_BOUND', 'WORKSPACE_FORBIDDEN', 'MANAGEMENT_FORBIDDEN'].includes(err?.code)) { staleFromServer.current = true; setPreviewStale(true); setAck(false) }
        if (err?.code === 'PENDING_DISPATCH_EXISTS') { setDispatch({ dispatchId: err.dispatchId, status: 'unknown', existing: true }) }
        if (err?.status && err.status < 500) { setPending(null); setOperation(null); storeOperation(subjectKey, null) }
        else {
          setPending({ action: 'confirm', requestId: body.requestId, body })
          const record = { action: 'confirm', requestId: body.requestId, body, previewId: body.previewId, dispatchId: err?.dispatchId || null, taskId: task?.rawTaskId || taskId, workspaceId, rootSessionId, createdAt: Date.now() }
          setOperation(record); storeOperation(subjectKey, record)
        }
        setNotice(err?.status ? `${info.code}：${info.message}` : `请求结果未知：${info.message} 原请求标识 ${body.requestId} 与原载荷已保留，不会再次创建。`)
      } finally { inflight.current.confirm = false; if (alive.current) setBusy(false) }
    }
    async function queryStatus() {
      const dispatchId = dispatch?.dispatchId || operation?.dispatchId
      if (!dispatchId) { setNotice('没有可查询的分派：尚未产生 dispatchId。'); return }
      if (inflight.current.status) return
      const myGeneration = ++generation.current
      inflight.current.status = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi({ action: 'status', dispatchId })
        if (!alive.current || myGeneration !== generation.current) return
        setDispatch(old => ({ ...(old || {}), ...data }))
        if (data?.status === 'accepted' || data?.status === 'failed') {
          setPending(null); setOperation(null); storeOperation(subjectKey, null)
        }
        setNotice(`已查询：${data?.status || 'unknown'}${data?.hostChild ? ` · 宿主子会话=${data.hostChild}` : ''}${data?.errorCode ? ` · ${data.errorCode}` : ''}${data?.errorMessage ? ` · ${data.errorMessage}` : ''}`)
      } catch (err) {
        if (!alive.current || myGeneration !== generation.current) return
        const info = fail(err, 'status')
        setNotice(`${info.code}：${info.message}`)
      } finally { inflight.current.status = false; if (alive.current) setBusy(false) }
    }
    async function cancelDispatch() {
      const dispatchId = dispatch?.dispatchId || operation?.dispatchId
      if (!dispatchId) { setNotice('没有可放弃的分派。'); return }
      if (inflight.current.status) return
      inflight.current.status = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi({ action: 'cancel', dispatchId })
        if (!alive.current) return
        setDispatch(old => ({ ...(old || {}), ...data }))
        setPending(null); setOperation(null); storeOperation(subjectKey, null)
        setNotice(`已放弃分派 ${dispatchId} 并释放任务占用，可以重新准备。`)
      } catch (err) {
        if (!alive.current) return
        const info = fail(err, 'status')
        setNotice(`${info.code}：${info.message}`)
      } finally { inflight.current.status = false; if (alive.current) setBusy(false) }
    }
    function pickRoute(provider, model) {
      if (blockedByOperation) { setNotice('存在未决请求，必须先同 ID 重试或查询分派状态；不能静默更换模型。'); return }
      const next = { provider, model }
      setSelection(next)
      setEffort('')
      setPreview(null); setPreviewStale(false); setAck(false); setPending(null)
      preparedTaskRefRef.current = null
      staleFromServer.current = false
      setDispatch(null)
    }
    const providerIds = [...new Set(routes.map(row => row.provider))]
    const kv = (label, value) => h('div', { className: 'atw-model-kv' }, h('b', null, label), h('span', null, value == null || value === '' ? '未提供' : String(value)))
    const card = (title, child) => h('section', { className: 'atw-model-card' }, h('h3', null, title), child)
    const hostModelText = dispatch?.hostRequestModel == null ? '尚无本次请求模型证据（hostRequestModel=null）' : `宿主请求模型：${dispatch.hostRequestModel}`
    const supplierText = dispatch?.supplierExecution === 'unknown' || !dispatch ? '供应商实际执行：未知' : `供应商实际执行：${dispatch.supplierExecution}`
    const selectedText = dispatch?.expected?.provider
      ? `${dispatch.expected.provider} / ${dispatch.expected.model}${dispatch.expected.reasoningEffort ? ` / effort=${dispatch.expected.reasoningEffort}` : ''}`
      : preview?.selectionResolved?.provider
        ? `${preview.selectionResolved.provider} / ${preview.selectionResolved.model}${preview.selectionResolved.reasoningEffort ? ` / effort=${preview.selectionResolved.reasoningEffort}` : ''}`
        : hasSelection ? `${selectedRoute.provider} / ${selectedRoute.model}${selectedRoute.reasoningEffort ? ` / effort=${selectedRoute.reasoningEffort}` : ''}` : '尚未选择模型'
    const dispatchState = !dispatch ? (pending?.action === 'confirm' ? 'unknown' : null) : dispatch.status === 'accepted' ? 'accepted' : dispatch.status === 'unknown' ? 'unknown' : 'failed'
    const stateLabel = { accepted: '已接收（accepted）', unknown: '结果未知（unknown）', failed: '失败（failed）' }
    return h('div', { className: 'atw-model', 'aria-label': '模型分派', 'aria-busy': busy },
      h('style', null, MODEL_CSS),
      h('div', { className: 'atw-model-scroll' }, h('div', { className: 'atw-model-inner' },
        h('h2', null, '模型分派'),
        h('p', { className: 'atw-muted' }, '为单个已绑定 CLI 任务显式选择一个模型并真实创建一个成员。'),
        h('div', { className: 'atw-row', style: { marginBottom: 12 } },
          h('button', { type: 'button', className: 'atw-primary', disabled: busy || !enabled || !active || !workspaceId || !rootSessionId, onClick: loadCatalog }, '读取模型目录'),
          h('button', { type: 'button', disabled: busy || !enabled || !active || !taskRef, onClick: loadSource }, '读取任务来源'),
          h('button', { type: 'button', disabled: busy || !canPrepare, onClick: () => prepare(false), 'aria-describedby': 'atw-model-prepare-reason' }, previewStale ? '刷新来源并重新准备' : '准备冻结预览'),
          h('span', { id: 'atw-model-prepare-reason', className: 'atw-model-reasons' }, !enabled ? '模型分派能力未启用。' : !rootSessionId ? '未选定根会话。' : !taskRef ? bindingReason : !source?.taskVersionToken ? '尚未读取任务来源。' : !hasSelection ? '尚未选择模型。' : previewStale ? '预览已过期，必须重新准备；点击「刷新来源并重新准备」将先只读刷新任务来源与版本标识，再以新的请求标识发送一次新的准备请求（不会重放被拒绝的那次）。' : '将读取服务端正文并冻结预览，不创建成员。')),
        !enabled ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, '请先选择工作区。模型分派必须绑定到当前工作区的真实根会话。') : null,
        readFailed ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `${readError?.code || 'TASK_BINDING_UNAVAILABLE'}：${readError?.message || '无法读取绑定与身份来源'}（模型分派已安全禁用；不会凭猜测构造任务引用）`) : null,
        catalogError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `${catalogError.code}：${catalogError.message}`, catalogError.code === 'DISPATCH_DISABLED' ? h('p', { className: 'atw-muted' }, '模型分派未启用；候选不可用，且不会自动启用。') : null) : null,
        operation ? h('div', { role: 'alert', className: 'atw-banner atw-error' },
          `存在未决请求（${operation.action}），必须先同 ID 重试或查询分派状态；不会静默丢弃，也不允许更换模型/任务/根会话/工作区。`,
          h('div', { className: 'atw-model-kv' },
            kv('动作', operation.action),
            kv('requestId', operation.requestId),
            kv('dispatchId', operation.dispatchId || '未产生'),
            kv('previewId', operation.previewId || '未产生')),
          h('div', { className: 'atw-row' },
            operation.body ? h('button', { type: 'button', disabled: busy, onClick: () => operation.action === 'confirm' ? confirm(true) : prepare(true) }, '同 ID 原载荷重试') : null,
            operation.dispatchId ? h('button', { type: 'button', disabled: busy, onClick: queryStatus }, '查询分派状态') : null,
            h('button', { type: 'button', disabled: busy, onClick: async () => { if (operation.action === 'confirm' && operation.dispatchId) { try { await modelApi({ action: 'cancel', dispatchId: operation.dispatchId }) } catch { /* local abandon still proceeds; occupancy may be released later */ } } setOperation(null); setPending(null); setDispatch(null); storeOperation(subjectKey, null); setNotice('已显式放弃未决请求，并释放该分派的任务占用。') } }, '显式放弃未决请求'))) : null,
        notice && !(operation && notice.startsWith('存在未决请求')) ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null,
        card('① 绑定与父会话', h(React.Fragment, null,
          h('details', { className: 'atw-disclosure' }, h('summary', null, '绑定身份与追踪详情'), h('div', { className: 'atw-model-grid' },
            kv('工作区', workspaceId || '未选择'),
            kv('rootSessionId', rootSessionId || '未选定'),
            kv('绑定状态', snapshot?.binding ? '已登记（项目绑定）' : '未登记（项目绑定缺失：需要 workspaceKey + missionIdentity）'),
            kv('指挥绑定', boundRootSessionId ? `已绑定 ${boundRootSessionId}` : '未绑定指挥'),
            kv('任务组身份', identity?.missionId ? `${identity.missionId} · generation=${identity.generation}` : '未登记'),
            kv('任务组身份状态', mission?.identityStatus || '未登记'),
            kv('任务身份', task ? `${task.rawTaskId} · entityId=${task.entityId} · generation=${task.generation} · ${task.identityStatus}` : '未登记'))),
          h('p', { className: 'atw-muted' }, '任务引用完全来自服务端读取的绑定与身份，前端不编造路径、slug 或会话。'),
          !missions.length ? h('p', { className: 'atw-muted' }, '该工作区账本里还没有任务组与任务身份（missions 为空），因此「任务组身份」「任务身份」只能显示未登记；这不影响指挥绑定，但下发前必须先在项目里创建任务。') : null,
          !bound || !task ? h('p', { role: 'alert', className: 'atw-model-reasons' }, bindingReason) : null,
          missions.length > 1 ? h('label', { className: 'atw-field' }, h('span', null, '选择任务组'), h('select', { 'aria-label': '选择任务组', value: mission?.slug || '', disabled: busy || blockedByOperation, onChange: e => { setMissionSlug(e.target.value); setTaskId(''); setSource(null); setPreview(null); setPreviewStale(false); setAck(false); preparedTaskRefRef.current = null; staleFromServer.current = false } }, ...missions.map(row => h('option', { key: row.slug, value: row.slug }, `${row.slug} · ${row.identityStatus}`)))) : null,
          missions.length === 1 ? h('p', { className: 'atw-muted' }, `当前仅使用任务组：${mission?.slug || '未登记'}；其余任务组未使用。`) : null,
          h('label', { className: 'atw-field' }, h('span', null, '执行角色（顶级会话身份）'), h('input', { 'aria-label': '执行角色', value: role, disabled: busy || blockedByOperation, placeholder: '例如：后端开发工程师', onChange: e => setRole(e.target.value) })),
          h('p', { className: 'atw-muted' }, '角色会以 role:<名称> 绑定到新建的顶级会话，并写进会话标题；它只代表身份，不授予指挥权限。'),
          !roleReady ? h('p', { role: 'alert', className: 'atw-model-reasons' }, '请填写执行角色：顶级会话必须有身份，未填写时不会绑定身份、标题也不含角色。') : null,
          h('label', { className: 'atw-field' }, h('span', null, '补充提示（可选，会追加到冻结正文）'), h('textarea', { rows: 3, 'aria-label': '补充提示', value: promptExtra, disabled: busy || blockedByOperation, placeholder: '例如：只跑与本任务相关的 3 个用例；不要重跑全量回归；预算 10 分钟', onChange: e => setPromptExtra(e.target.value) })),
          h('p', { className: 'atw-muted' }, '补充提示与正文一起冻结、一起哈希；可在准备后展开「完整投递正文」核对。'),
          roots?.length ? h('details', { className: 'atw-disclosure' }, h('summary', null, `根会话（${roots.length}）与切换说明`), h('p', { className: 'atw-muted' }, `可选根会话 ${roots.length} 个。请在「Agent 团队」按身份选择根会话。`)) : null,
          boundRootSessionId && rootSessionId !== boundRootSessionId
            ? h('div', { role: 'alert', className: 'atw-model-reasons' },
                h('p', null, '请选择本工作区已绑定的项目指挥，再进行模型分派。'),
                onPickRoot ? h('button', { type: 'button', className: 'atw-primary', disabled: busy, onClick: () => onPickRoot(boundRootSessionId) }, '改用已绑定的指挥会话') : null)
            : null,
          registeredTasks.length > 1 ? h('label', { className: 'atw-field' }, h('span', null, '选择已登记任务'), h('select', { 'aria-label': '选择已登记任务', value: task?.rawTaskId || '', disabled: busy || blockedByOperation, onChange: e => { setTaskId(e.target.value); setSource(null); setPreview(null); setPreviewStale(false); setAck(false); preparedTaskRefRef.current = null; staleFromServer.current = false } }, ...registeredTasks.map(row => h('option', { key: row.rawTaskId, value: row.rawTaskId }, `${row.rawTaskId} · ${row.identityStatus}`)))) : null,
          taskRef ? h('details', null, h('summary', null, '任务引用原文（只读）'), h('pre', { className: 'atw-model-prompt' }, JSON.stringify(taskRef, null, 2))) : null)),
        card('② 模型选择（仅 explicit）', h(React.Fragment, null,
          h('p', { className: 'atw-muted' }, '继承父/主模型：本期不可用（explicit-only，服务端 400 CHOICE_REQUIRED）。本页不发送 inherit，不回落父会话模型，也不静默换模。'),
          catalogError ? h('p', { className: 'atw-model-reasons' }, `目录不可用（${catalogError.code}），无可选模型。`) : null,
          catalogReady && !routes.length ? h('p', { role: 'alert', className: 'atw-model-reasons' }, '允许清单与运行目录的交集为空，没有可选模型；请勿手填模型 ID。') : null,
          h('div', null, ...providerIds.map(provider => h('div', { key: provider, style: { marginBottom: 10 } },
            h('h4', null, provider),
            h('div', { className: 'atw-row' }, ...routes.filter(row => row.provider === provider).map(row => h('button', {
              key: `${row.provider}/${row.model}`,
              type: 'button',
              'aria-label': `选择模型 ${row.provider}/${row.model}`,
              'aria-pressed': selection?.provider === row.provider && selection?.model === row.model,
              disabled: busy || blockedByOperation,
              onClick: () => pickRoute(row.provider, row.model),
            }, `${row.model}${selection?.provider === row.provider && selection?.model === row.model ? ' ✓' : ''}`)))))),
          efforts.length ? h('label', { className: 'atw-field' }, h('span', null, '推理强度（reasoningEffort）'), h('select', { 'aria-label': '推理强度', value: effort, disabled: busy || !route || blockedByOperation, onChange: e => setEffort(e.target.value) }, h('option', { value: '' }, '不指定'), ...efforts.map(item => h('option', { key: item.id, value: item.id }, item.name || item.id)))) : null,
          !efforts.length ? h('p', { className: 'atw-model-reasons' }, '该路由未提供 reasoningEffort；不携带该字段。') : null,
          catalog?.price ? h('p', { className: 'atw-model-reasons' }, `价格：${catalog.price === 'unknown' ? '未知' : catalog.price}（不按模型 ID 推断成本或质量）`) : null,
          h('p', { className: 'atw-model-reasons' }, `目录状态：${catalog?.status || '未读取'} · 供应商执行：${catalog?.supplierExecution || 'unknown'}`))),
        card('③ 准备与冻结预览', h(React.Fragment, null,
          source ? h('details', { className: 'atw-disclosure' }, h('summary', null, '任务来源技术详情'), h('div', { className: 'atw-model-grid atw-technical' }, kv('taskVersionToken', source.taskVersionToken), kv('templateVersion', source.templateVersion))) : null,
          sourceError ? h('div', { role: 'alert', className: 'atw-model-reasons' }, `${sourceError.code}：${sourceError.message}`) : null,
          previewStale ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, '预览已过期（SOURCE_OR_TEMPLATE_CHANGED）：必须重新准备预览后才能确认；请在上方点击「刷新来源并重新准备」，该操作会先只读刷新来源与版本标识再发送一次新的准备请求，确认按钮在重新准备成功前保持禁用。') : null,
          pending ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `请求结果未知：${pending.action} 的请求标识 ${pending.requestId} 已保留；原载荷逐字节保留，可同 ID 重试，不会换模型或重建。`) : null,
          pending ? h('button', { type: 'button', disabled: busy, onClick: () => (pending.action === 'confirm' ? confirm(true) : prepare(true)) }, '同 ID 原载荷重试') : null,
          preview ? h(React.Fragment, null,
            h('details', { className: 'atw-disclosure' }, h('summary', null, '预览技术详情'), h('div', { className: 'atw-model-grid atw-technical' },
              kv('previewId', preview.previewId), kv('previewHash', preview.previewHash), kv('revision', preview.revision),
              kv('taskVersionToken', preview.taskVersionToken), kv('templateVersion', preview.templateVersion), kv('templateHash', preview.templateHash),
              kv('promptHash', preview.promptHash), kv('catalogHash', preview.catalogHash), kv('expiresAt', preview.expiresAt),
              kv('selectionSource', preview.selectionSource), kv('选择已解析', preview.selectionResolved ? `${preview.selectionResolved.provider} / ${preview.selectionResolved.model}${preview.selectionResolved.reasoningEffort ? ` / effort=${preview.selectionResolved.reasoningEffort}` : ''}` : '未提供'))),
            h('p', { className: 'atw-status-note' }, '冻结预览已准备 · 请核对完整正文后确认'),
            h('h4', null, '完整冻结正文（逐字可读）'),
            h('details', { className: 'atw-disclosure' }, h('summary', null, '展开完整投递正文'), h('pre', { className: 'atw-model-prompt' }, preview.promptText)),
            h('details', { className: 'atw-disclosure' }, h('summary', null, '来源证据'), h('div', { className: 'atw-model-grid atw-technical' }, kv('bindingRevision', preview.sourceEvidence?.bindingRevision), kv('schema', preview.sourceEvidence?.schema)), ...Object.entries(preview.sourceEvidence?.sources || {}).map(([name, hash]) => kv(name, hash))),
            preview.targetBinding ? h('details', null, h('summary', null, '目标绑定（只读）'), h('pre', { className: 'atw-model-prompt' }, JSON.stringify(preview.targetBinding, null, 2))) : null) : null,
          !preview && !pending ? h('p', { className: 'atw-muted' }, '尚未准备预览。正文由服务端按固定模板构造并冻结；前端不接受客户端正文或正文哈希。') : null)),
        card('④ 确认', h(React.Fragment, null,
          h('p', null, '确认将真实创建一个成员并下发此冻结正文。'),
          h('label', { className: 'atw-row' }, h('input', { type: 'checkbox', checked: ack, disabled: busy || !preview || previewStale || !!pending, onChange: e => setAck(e.target.checked) }), '我已逐字核对冻结正文，确认真实创建一个成员并下发'),
          h('button', { type: 'button', className: 'atw-primary', disabled: busy || !preview || previewStale || !ack || !!pending, onClick: () => confirm(false) }, '确认创建并下发'),
          pending && pending.action === 'confirm' ? h('button', { type: 'button', disabled: busy, onClick: () => confirm(true) }, '同 ID 原载荷重试') : null,
          h('p', { className: 'atw-model-reasons' }, '确认仅对当前 previewId/previewHash 与本次 confirm 自己的新 requestId 生效（不复用 prepare 的 requestId）；服务端会重新核验来源、模板、目录与权限，变化时返回 409。'))),
        card('⑤ 结果', h(React.Fragment, null,
          h('div', { className: 'atw-model-state' },
            h('div', null, h('b', null, '所选模型（explicit）'), h('span', null, selectedText)),
            h('div', null, h('b', null, '宿主请求模型'), h('span', null, hostModelText)),
            h('div', null, h('b', null, '供应商执行'), h('span', null, supplierText))),
          h('p', { style: { marginTop: 10 } }, `分派状态：${dispatchState ? stateLabel[dispatchState] : '尚未发起分派'}`),
          dispatch?.workerKind === 'root-session' ? h('p', { className: 'atw-muted' }, '该 Worker 是顶级会话：可在左侧边栏直接打开，子会话由它自己派生。') : null,
          dispatch?.dispatchId ? kv('dispatchId', dispatch.dispatchId) : null,
          dispatch?.childId ? kv('childId', dispatch.childId) : null,
          dispatch?.verificationStatus ? kv('verificationStatus', dispatch.verificationStatus) : null,
          dispatch?.hostChild ? kv('宿主子会话', dispatch.hostChild) : null,
          dispatch?.role ? kv('执行角色', dispatch.role) : null,
          dispatch?.role ? kv('角色绑定', dispatch.roleBound ? `已绑定（role:${dispatch.role}）` : `未绑定：${dispatch.roleError || '未知原因'}`) : null,
          dispatch?.errorCode ? kv('失败代码', `${dispatch.errorCode}${dispatch.errorMessage ? ` · ${dispatch.errorMessage}` : ''}`) : null,
          dispatch?.dispatchId ? h('button', { type: 'button', disabled: busy, onClick: queryStatus }, '查询分派状态') : null,
          dispatch?.dispatchId && dispatch.status !== 'accepted' ? h('button', { type: 'button', disabled: busy, onClick: cancelDispatch, style: { marginLeft: 8 } }, '放弃该分派并释放占用') : null,
          h('p', { className: 'atw-model-reasons' }, 'accepted 只表示已接收创建与投递，不代表已推理、更不代表供应商内部使用了该模型。unknown 状态只允许用同一 dispatchId 查询，不会再次创建。'))),
        h('section', { className: 'atw-model-card atw-model-foot' },
          h('h3', null, '四个能力门（分别展示，不互相推导）'),
          h('ul', null,
            h('li', null, '① 候选实现独审：本页为候选前端实现，尚未获得独立审核结论。'),
            h('li', null, '② 真实运行创建接收：尚未验收；真实 owner、真实目录、真实 child 请求均未验证。'),
            h('li', null, '③ 本次请求模型证据：尚无（hostRequestModel=null，verificationStatus=unavailable）。'),
            h('li', null, '④ 供应商实际执行证明：未知（supplierExecution=unknown）。')),
          h('p', { className: 'atw-muted' }, '本页不继承父/主模型，不静默换模；价格与可用性未知。候选实现独审 ≠ 真实运行创建 ≠ 本次请求模型证据 ≠ 供应商证明。')))))
  }
}

/**
 * 快捷处置中心（QuickActionCenter）与快捷/批量换模型（BatchModelSwitchModal）。
 *
 * 设计目标：
 * - 一屏聚合跨工作区/当前工作区的未完结与异常项：阻塞（blocked）、停滞/执行中（in_progress）、
 *   待审核（review）、依赖就绪待拉起（pending）以及模型/额度/回合异常会话。
 * - 每张卡片提供就地微操作：一键拉起续跑（按状态预填角色中立提示词）、标为阻塞以便转交（block-task）、
 *   快捷换模型（session-root-model-repair）、查看任务详情与直达原生聊天窗口。
 * - 批量换模型支持 Plan/额度用尽时一键将多个已绑定指挥或角色会话切换到有额度的新模型，复用既有
 *   `model-catalog` + `session-root-model-repair` 契约，不绕过人工确认与宿主权限。
 */
function createRecoveryCenterPanel(React, {
  collaborationApi,
  array,
  date,
  requestId,
  slotName,
  sessionName,
  activityLabel,
  uiFailure,
  decisionDigest,
}) {
  const h = React.createElement
  const { useState, useEffect, useRef } = React

  const STALL_MS = 15 * 60 * 1000
  const QUOTA_PATTERN = /(quota|rate\s*limit|insufficient|credit|balance|429|max[-_\s]?tokens|token\s*limit|limit\s*exceeded|plan\s*limit|额度|限流|配额|余额不足|超限|用尽)/i

  function buildResumeInstruction(task, workspace, kind) {
    const base = [
      '请先核对当前工作区任务账本（projects/' + (task._projectSlug || 'unknown') + '/tasks.json）及已有产物，不重复已通过的工作。此正文不授予或更改任何指挥角色；按已确认的身份、目标和权限处理。',
      '工作区：' + (workspace?.path || workspace?.title || task._workspaceId || '未知'),
      '项目分组：' + (task._projectSlug || '未知'),
      '任务 ' + task.id + '：' + (task.title || task.id),
      '当前账本状态：' + (task.status || '未知') + ' · 团队：' + (task.team || '未指定') + ' · 角色：' + (task.role || '未指定'),
    ]
    if (task.description) base.push('任务目标：' + task.description)
    const criteria = array(task.acceptance_criteria)
    if (criteria.length) base.push('验收标准：' + criteria.join('；'))
    const deps = array(task.depends_on)
    if (deps.length) base.push('依赖：' + deps.join(', '))
    if (task.block_reason) base.push('阻塞原因：' + task.block_reason)
    if (task.review?.feedback) base.push('上次审核意见（' + (task.review.approved ? '通过' : '退回') + '）：' + task.review.feedback)
    if (array(task.artifacts).length) base.push('已有产物：' + array(task.artifacts).join(', '))

    if (kind === 'blocked') {
      base.push('续跑要求：请针对上述阻塞原因/审核意见完成修复或解阻后，执行 start-task 重新开工，完成后提交 complete-task 并安排独立审核。')
    } else if (kind === 'review') {
      base.push('审核要求：该任务已提交待审，请安排与执行者（' + (task.assignee || '未知') + '）不同的独立审核会话核验产物与验收标准，并执行 review-task 留下结论。')
    } else if (kind === 'in_progress') {
      base.push('续跑要求：该任务停留在 in_progress（原执行者：' + (task.assignee || '未知') + '）。请先核对原会话是否已停止；若原会话可继续则基于已有产物续跑并提交 complete-task，若原会话失效请先 block-task 再转交新角色会话续跑。')
    } else {
      base.push('拉起要求：上游依赖均已完成，请派发给对应已绑定角色会话执行 start-task，按验收标准交付产物并提交 complete-task。')
    }
    return base.join('\n')
  }

  function extractRecoveryItems({
    projects = [],
    workspaces = [],
    bindings = [],
    scopeWorkspaceId = '',
    nowMs = Date.now(),
  }) {
    const wsById = new Map(array(workspaces).map(w => [w.id, w]))
    const bindingBySession = new Map(array(bindings).filter(b => b?.sessionId).map(b => [b.sessionId, b]))
    const scopedProjects = scopeWorkspaceId
      ? array(projects).filter(p => p && p.id === scopeWorkspaceId)
      : array(projects).filter(Boolean)

    const items = []

    for (const proj of scopedProjects) {
      const ws = wsById.get(proj.id) || { id: proj.id, title: proj.title || proj.id, path: proj.path || '' }
      const sessions = array(proj.sessions)
      const sessionById = new Map(sessions.map(s => [s.id, s]))

      // 1. Ledger tasks (blocked, in_progress, review, ready pending)
      for (const group of array(proj.ledger?.projects)) {
        const groupTasks = array(group?.tasks)
        const byId = new Map(groupTasks.map(t => [t.id, t]))
        for (const task of groupTasks) {
          if (!task || task.status === 'completed' || task.status === 'done' || task.status === 'cancelled') continue
          const enriched = { ...task, _projectSlug: group.slug, _workspaceId: proj.id, _workspaceTitle: ws.title || proj.id }
          const matchedSession = task.assignee ? sessionById.get(task.assignee) : null
          const matchedBinding = task.assignee ? bindingBySession.get(task.assignee) : null
          const lastAt = Date.parse(matchedSession?.lastEventTime || task.updated_at || '')
          const ageMs = Number.isFinite(lastAt) ? nowMs - lastAt : 0

          if (task.status === 'blocked') {
            const isRework = task.review && task.review.approved === false
            items.push({
              key: `task:${proj.id}:${group.slug}:${task.id}`,
              category: 'attention',
              kind: 'blocked',
              priority: 0,
              badge: isRework ? '退回返工' : '已阻塞',
              badgeTone: 'err',
              workspaceId: proj.id,
              workspace: ws,
              slug: group.slug,
              task: enriched,
              sessionId: matchedSession?.id || matchedBinding?.sessionId || null,
              hasBoundSession: Boolean(matchedBinding),
              title: `${task.id} · ${task.title || task.id}`,
              reason: task.block_reason || task.review?.feedback || '任务处于阻塞状态，等待处理后重新拉起',
              updatedAt: task.updated_at || null,
            })
          } else if (task.status === 'in_progress') {
            const stalled = !matchedSession || matchedSession.activity !== 'running' || ageMs > STALL_MS
            items.push({
              key: `task:${proj.id}:${group.slug}:${task.id}`,
              category: stalled ? 'attention' : 'in_progress',
              alsoInProgress: true,
              kind: 'in_progress',
              priority: stalled ? 1 : 3,
              badge: stalled ? '停滞进行中' : '执行中',
              badgeTone: stalled ? 'warn' : 'ok',
              workspaceId: proj.id,
              workspace: ws,
              slug: group.slug,
              task: enriched,
              sessionId: matchedSession?.id || matchedBinding?.sessionId || null,
              sessionActivity: matchedSession?.activity || 'inactive',
              hasBoundSession: Boolean(matchedBinding),
              title: `${task.id} · ${task.title || task.id}`,
              reason: stalled
                ? `执行会话当前为「${activityLabel(matchedSession?.activity || 'inactive')}」${task.assignee ? `（${task.assignee}）` : ''}，可向原会话续跑或标为阻塞后转交`
                : `执行中（${matchedBinding ? slotName(matchedBinding.slot) : (task.assignee || '已认领')}）`,
              updatedAt: matchedSession?.lastEventTime || task.updated_at || null,
            })
          } else if (task.status === 'review') {
            items.push({
              key: `task:${proj.id}:${group.slug}:${task.id}`,
              category: 'review',
              kind: 'review',
              priority: 2,
              badge: '待审核',
              badgeTone: 'info',
              workspaceId: proj.id,
              workspace: ws,
              slug: group.slug,
              task: enriched,
              sessionId: matchedSession?.id || matchedBinding?.sessionId || null,
              hasBoundSession: Boolean(matchedBinding),
              title: `${task.id} · ${task.title || task.id}`,
              reason: task.summary || '已提交交付物，等待独立审核人核验并 review-task',
              updatedAt: task.updated_at || null,
            })
          } else if (task.status === 'pending') {
            const deps = array(task.depends_on)
            const allDepsDone = deps.every(depId => {
              const dep = byId.get(depId)
              return dep && (dep.status === 'completed' || dep.status === 'done')
            })
            if (allDepsDone) {
              items.push({
                key: `task:${proj.id}:${group.slug}:${task.id}`,
                category: 'ready',
                kind: 'pending',
                priority: 4,
                badge: '依赖就绪',
                badgeTone: 'ok',
                workspaceId: proj.id,
                workspace: ws,
                slug: group.slug,
                task: enriched,
                sessionId: null,
                hasBoundSession: false,
                title: `${task.id} · ${task.title || task.id}`,
                reason: deps.length ? `上游依赖（${deps.join(', ')}）均已完成，可直接拉起派发` : '无前置依赖，可直接拉起派发',
                updatedAt: task.updated_at || null,
              })
            }
          }
        }
      }

      // 2. Sessions with quota / model / error issues (especially bound sessions)
      for (const sess of sessions) {
        if (!sess?.id) continue
        const bound = bindingBySession.get(sess.id) || null
        const recent = array(sess.recent)
        const failedEvent = [...recent].reverse().find(evt => evt && evt.type === 'tool/result' && evt.error && !/^(?:Error:\s*)?tool call aborted$/i.test(String(evt.text || '').trim()))
        const digest = decisionDigest ? decisionDigest(sess.lastText, 160) : { summary: sess.lastText || '', blocker: '' }
        const combined = [failedEvent?.text, sess.lastText, digest.blocker].filter(Boolean).join('\n')
        const isQuota = QUOTA_PATTERN.test(combined)
        const modelNotReady = Boolean(bound && bound.modelState && bound.modelState !== 'ready')
        if (!isQuota && !modelNotReady && !failedEvent) continue
        items.push({
          key: `session:${proj.id}:${sess.id}`,
          category: 'attention',
          kind: 'session_fault',
          priority: isQuota || modelNotReady ? 0 : 2,
          badge: isQuota ? '疑似额度/限流' : modelNotReady ? '模型未就绪' : '工具报错',
          badgeTone: 'err',
          workspaceId: proj.id,
          workspace: ws,
          slug: null,
          task: null,
          sessionId: sess.id,
          binding: bound,
          hasBoundSession: Boolean(bound),
          title: sessionName({ ...sess, binding: bound }),
          reason: isQuota
            ? '检测到模型额度/限流或上限提示：建议立即切换备用模型后继续任务'
            : modelNotReady
              ? `会话绑定模型状态为 ${bound.modelState}，请重新确认或切换模型`
              : String(failedEvent?.text || digest.blocker || '最近工具调用返回错误').slice(0, 180),
          updatedAt: sess.lastEventTime || null,
        })
      }
    }

    items.sort((a, b) => a.priority - b.priority || String(b.updatedAt || '').localeCompare(String(a.updatedAt || '')))
    return items
  }

  function QuickActionCenter({
    workspaceId,
    workspaces = [],
    projects = [],
    bindings = [],
    autoDecision = null,
    autoDecisionBusy = false,
    onToggleAutoDecision,
    onUpdateAutoDecisionPolicy,
    onRunAutoDecision,
    onResumeTask,
    onBlockTask,
    onReviewTask,
    onOpenTask,
    onQuickModelSwitch,
    onOpenBatchModelSwitch,
    onOpenChat,
    busy = false,
  }) {
    const [scope, setScope] = useState('all') // 'all' | 'current'
    const [activeTab, setActiveTab] = useState('auto') // 'auto' | 'attention' | 'review' | 'in_progress' | 'ready'
    const [blockingKey, setBlockingKey] = useState('')
    const [blockReason, setBlockReason] = useState('原会话中断或停滞，标为阻塞以便重新派发续跑')
    const [reviewingKey, setReviewingKey] = useState('')
    const [reviewerName, setReviewerName] = useState('owner')
    const [reviewFeedback, setReviewFeedback] = useState('')
    const [reviewConfirm, setReviewConfirm] = useState(false)
    const [showAutoPanel, setShowAutoPanel] = useState(false)
    const [actionBusyKey, setActionBusyKey] = useState('')
    const [feedback, setFeedback] = useState(null)

    const items = extractRecoveryItems({
      projects,
      workspaces,
      bindings,
      scopeWorkspaceId: scope === 'current' ? workspaceId : '',
    })

    // Map preflight diagnostics from autoDecision status and overview attention items
    const preflightByKey = new Map()
    for (const proj of array(projects)) {
      for (const att of array(proj?.attention)) {
        if (att?.source === 'ledger' && att?.kind === 'review' && att?.slug && att?.taskId && att?.preflight) {
          preflightByKey.set(`${proj.id}:${att.slug}:${att.taskId}`, { preflight: att.preflight, dispatchStatus: null, dispatchReason: null })
        }
      }
    }
    if (autoDecision?.workspaceId && Array.isArray(autoDecision.reviewTasks)) {
      for (const row of autoDecision.reviewTasks) {
        if (row?.slug && row?.taskId) {
          preflightByKey.set(`${autoDecision.workspaceId}:${row.slug}:${row.taskId}`, {
            preflight: row.preflight || null,
            dispatchStatus: row.dispatchStatus || null,
            dispatchVerdict: row.dispatchVerdict || null,
            dispatchReason: row.dispatchReason || null,
          })
        }
      }
    }

    async function handleRunAuto(opts = {}) {
      if (!onRunAutoDecision || autoDecisionBusy) return
      setFeedback(null)
      try {
        const res = await onRunAutoDecision(opts)
        const s = res?.summary || {}
        setFeedback({
          ok: true,
          text: `自动决策巡检完成：自动通过 ${s.approved || 0} · 退回返工 ${s.rejected || 0}${s.reworked ? `（已派返工 ${s.reworked}）` : ''} · 派决策角色核验 ${s.dispatched || 0} · 升级人工 ${s.escalated || 0}${s.woken ? ` · 唤醒下游 ${s.woken}` : ''}`,
        })
      } catch (error) {
        setFeedback({ ok: false, text: `自动决策巡检失败：${uiFailure(error)}` })
      }
    }

    async function handleToggleAuto(nextEnabled) {
      if (!onToggleAutoDecision || autoDecisionBusy) return
      setFeedback(null)
      try {
        await onToggleAutoDecision(nextEnabled)
        setFeedback({
          ok: true,
          text: nextEnabled
            ? '已开启全自动决策闭环：后台每 12 秒自动预检产物、派发决策角色核验、自动通过/退回返工并唤醒下游；真机验证/高风险/超次返工项仍会升级给你拍板。'
            : '已暂停全自动决策闭环（你仍可随时点击「立即自动巡检」手动触发一次）。',
        })
      } catch (error) {
        setFeedback({ ok: false, text: `切换全自动决策失败：${uiFailure(error)}` })
      }
    }

    const attentionItems = items.filter(item => item.category === 'attention')
    const reviewItems = items.filter(item => item.category === 'review')
    const inProgressItems = items.filter(item => item.kind === 'in_progress')
    const readyItems = items.filter(item => item.category === 'ready')

    const resolvedTab = activeTab !== 'auto'
      ? activeTab
      : attentionItems.length ? 'attention'
        : reviewItems.length ? 'review'
          : inProgressItems.length ? 'in_progress'
            : 'ready'

    const visibleItems = resolvedTab === 'attention' ? attentionItems
      : resolvedTab === 'review' ? reviewItems
        : resolvedTab === 'in_progress' ? inProgressItems
          : readyItems

    async function confirmBlock(item) {
      if (!onBlockTask || !item.task || actionBusyKey) return
      const reason = blockReason.trim() || '原会话中断或停滞，标为阻塞以便重新派发续跑'
      setActionBusyKey(item.key)
      setFeedback(null)
      try {
        await onBlockTask({ workspaceId: item.workspaceId, slug: item.slug, taskId: item.task.id, reason })
        setBlockingKey('')
        setFeedback({ ok: true, text: `已将 ${item.task.id} 标为阻塞；现在可以直接点击「一键拉起续跑」派给新会话接手。` })
      } catch (error) {
        setFeedback({ ok: false, text: `标记阻塞失败：${uiFailure(error)}` })
      } finally {
        setActionBusyKey('')
      }
    }

    async function confirmReview(item, approve) {
      if (!onReviewTask || !item.task || actionBusyKey) return
      const reviewer = reviewerName.trim() || 'owner'
      const text = reviewFeedback.trim()
      if (!text) {
        setFeedback({ ok: false, text: '请先填写审核意见（说明通过依据或退回修改点）。' })
        return
      }
      if (!reviewConfirm) {
        setFeedback({ ok: false, text: '请先勾选确认已核对交付产物与验收标准。' })
        return
      }
      if (item.task.assignee && item.task.assignee === reviewer) {
        setFeedback({ ok: false, text: `审核人不能与执行者（${item.task.assignee}）相同，请更换审核人标识。` })
        return
      }
      setActionBusyKey(item.key)
      setFeedback(null)
      try {
        await onReviewTask({
          workspaceId: item.workspaceId,
          slug: item.slug,
          taskId: item.task.id,
          reviewer,
          approve,
          feedback: text,
        })
        setReviewingKey('')
        setReviewFeedback('')
        setReviewConfirm(false)
        setFeedback({
          ok: true,
          text: approve
            ? `已审核通过 ${item.task.id}，账本状态已更新为 completed。`
            : `已退回 ${item.task.id}，账本状态已更新为 blocked（返工）。`,
        })
      } catch (error) {
        setFeedback({ ok: false, text: `写入账本审核失败：${uiFailure(error)}` })
      } finally {
        setActionBusyKey('')
      }
    }

    const tabs = [
      ['attention', '需介入', attentionItems.length],
      ['review', '待审核', reviewItems.length],
      ['in_progress', '进行中', inProgressItems.length],
      ['ready', '待拉起', readyItems.length],
    ]

    const autoPolicy = autoDecision?.policy || null
    const autoEnabled = autoPolicy?.enabled === true
    const autoBar = onToggleAutoDecision ? h('div', {
      className: 'atw-auto-decision-bar',
      'aria-label': '全自动决策闭环控制',
      style: {
        display: 'flex',
        flexDirection: 'column',
        gap: 8,
        margin: '8px 0 4px',
        padding: '9px 12px',
        borderRadius: 8,
        border: `1px solid ${autoEnabled ? 'color-mix(in srgb, var(--atw-ok, #16a34a) 38%, var(--atw-line))' : 'var(--atw-line)'}`,
        background: autoEnabled ? 'color-mix(in srgb, var(--atw-ok, #16a34a) 6%, var(--atw-card))' : 'var(--atw-bg)',
      },
    },
      h('div', { className: 'atw-row', style: { justifyContent: 'space-between', flexWrap: 'wrap', gap: 8 } },
        h('div', { className: 'atw-row', style: { flexWrap: 'wrap', gap: 6 } },
          h('strong', { style: { fontSize: 12.5 } }, '🤖 全自动决策闭环'),
          h('span', { className: `atw-cb ${autoEnabled ? 'ok' : 'info'}` }, autoEnabled ? '已开启（12s 后台巡检）' : '未开启'),
          autoDecision?.decisionTarget
            ? h('span', { className: 'atw-mini-badge', title: autoDecision.decisionTarget.sessionId }, `决策角色：${autoDecision.decisionTarget.label}`)
            : h('span', { className: 'atw-mini-badge' }, '决策角色：未绑定（请先绑定审计/项目指挥会话）'),
          autoDecision?.lastSummary
            ? h('span', { className: 'atw-muted', style: { fontSize: 11.5 } },
                `上次巡检：过 ${autoDecision.lastSummary.approved || 0} / 退 ${autoDecision.lastSummary.rejected || 0} / 派审 ${autoDecision.lastSummary.dispatched || 0} / 升人 ${autoDecision.lastSummary.escalated || 0}`)
            : null),
        h('div', { className: 'atw-row', style: { gap: 6 } },
          h('button', {
            type: 'button',
            className: autoEnabled ? '' : 'atw-primary',
            disabled: busy || autoDecisionBusy || !workspaceId,
            onClick: () => handleToggleAuto(!autoEnabled),
          }, autoDecisionBusy ? '处理中…' : autoEnabled ? '暂停全自动' : '开启全自动决策'),
          onRunAutoDecision ? h('button', {
            type: 'button',
            disabled: busy || autoDecisionBusy || !workspaceId,
            onClick: () => handleRunAuto({}),
          }, '⚡ 立即巡检并结单') : null,
          h('button', {
            type: 'button',
            className: 'atw-link',
            onClick: () => setShowAutoPanel(v => !v),
          }, showAutoPanel ? '收起策略与日志' : '策略与日志'))),
      showAutoPanel && autoPolicy ? h('div', { style: { display: 'flex', flexDirection: 'column', gap: 8, paddingTop: 6, borderTop: '1px dashed var(--atw-line)' } },
        h('div', { className: 'atw-row', style: { flexWrap: 'wrap', gap: 12, fontSize: 12 } },
          h('label', { className: 'atw-row' },
            h('input', { type: 'checkbox', checked: autoPolicy.autoApproveOnAuditPass !== false, disabled: autoDecisionBusy, onChange: e => onUpdateAutoDecisionPolicy?.({ autoApproveOnAuditPass: e.target.checked }) }),
            '预检/决策角色通过后自动结单（--approve）'),
          h('label', { className: 'atw-row' },
            h('input', { type: 'checkbox', checked: autoPolicy.autoRejectAndRework !== false, disabled: autoDecisionBusy, onChange: e => onUpdateAutoDecisionPolicy?.({ autoRejectAndRework: e.target.checked }) }),
            '缺产物/退回时自动 --reject 并派发返工'),
          h('label', { className: 'atw-row' },
            h('input', { type: 'checkbox', checked: autoPolicy.autoWakeDownstream !== false, disabled: autoDecisionBusy, onChange: e => onUpdateAutoDecisionPolicy?.({ autoWakeDownstream: e.target.checked }) }),
            '通过后自动唤醒下游就绪任务'),
          h('label', { className: 'atw-row' },
            '最大自动返工次数',
            h('select', {
              'aria-label': '最大自动返工次数',
              value: String(autoPolicy.maxAutoRework ?? 2),
              disabled: autoDecisionBusy,
              onChange: e => onUpdateAutoDecisionPolicy?.({ maxAutoRework: Number(e.target.value) }),
            }, ...[0, 1, 2, 3, 4, 5].map(n => h('option', { key: n, value: String(n) }, `${n} 次`))))),
        h('div', { style: { fontSize: 11.5 } },
          h('strong', { className: 'atw-muted' }, `最近自动决策日志（${array(autoDecision?.history).length}）`),
          !array(autoDecision?.history).length
            ? h('p', { className: 'atw-muted', style: { margin: '4px 0 0' } }, '尚无自动决策记录。')
            : h('ul', { style: { margin: '4px 0 0', paddingLeft: 16, display: 'flex', flexDirection: 'column', gap: 3 } },
                ...array(autoDecision.history).slice(0, 6).map((row, idx) => h('li', { key: `${row.at || idx}-${idx}`, className: 'atw-muted' },
                  `${row.at ? date(row.at) + ' · ' : ''}[${row.action}] ${row.slug ? row.slug + '/' : ''}${row.taskId || ''} ${row.reason || ''}`))))) : null) : null

    return h('section', { className: 'atw-recovery-panel', 'aria-label': '快捷处置与任务拉起中心' },
      h('div', { className: 'atw-recovery-head' },
        h('div', { className: 'atw-row' },
          h('h2', null, '快捷处置与任务拉起'),
          h('span', { className: 'atw-muted', style: { fontSize: 12 } }, '一屏解决阻塞、全自动决策结单与 Plan 额度换模型')),
        h('div', { className: 'atw-row' },
          h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '处置范围' },
            h('button', { type: 'button', 'aria-pressed': scope === 'all', onClick: () => setScope('all') }, '全部工作区'),
            h('button', { type: 'button', 'aria-pressed': scope === 'current', disabled: !workspaceId, onClick: () => setScope('current') }, '仅当前工作区')),
          h('button', { type: 'button', className: 'atw-primary', disabled: busy, onClick: () => onOpenBatchModelSwitch?.() }, '⚡ 批量换模型'))),
      autoBar,
      h('div', { className: 'atw-recovery-tabs', role: 'tablist', 'aria-label': '快捷处置分类' },
        ...tabs.map(([key, label, count]) => h('button', {
          key,
          type: 'button',
          role: 'tab',
          className: 'atw-tab',
          'aria-selected': resolvedTab === key,
          onClick: () => setActiveTab(key),
        }, `${label} · ${count}`))),
      feedback ? h('div', { role: feedback.ok ? 'status' : 'alert', className: `atw-banner ${feedback.ok ? '' : 'atw-error'}`, style: { margin: '8px 0 0' } }, feedback.text) : null,
      !visibleItems.length
        ? h('div', { className: 'atw-recovery-empty' },
            resolvedTab === 'attention' ? '当前没有阻塞、停滞或额度报错项，整体运行平稳。'
              : resolvedTab === 'review' ? '当前没有等待独立审核的任务。'
                : resolvedTab === 'in_progress' ? '当前没有进行中的未完结任务。'
                  : '当前没有依赖就绪的待拉起任务。')
        : h('div', { className: 'atw-recovery-grid' },
            ...visibleItems.slice(0, 12).map(item => {
              const diag = item.kind === 'review' && item.task ? preflightByKey.get(`${item.workspaceId}:${item.slug}:${item.task.id}`) : null
              const pf = diag?.preflight || null
              return h('article', { key: item.key, className: 'atw-recovery-card', 'data-tone': pf?.tone || item.badgeTone },
              h('div', { className: 'atw-row', style: { justifyContent: 'space-between' } },
                h('div', { className: 'atw-row' },
                  h('span', { className: `atw-cb ${item.badgeTone === 'warn' ? 'info' : item.badgeTone}` }, item.badge),
                  pf ? h('span', { className: `atw-cb ${pf.tone === 'warn' ? 'info' : pf.tone}`, title: pf.reason }, pf.label) : null,
                  diag?.dispatchStatus === 'dispatched' ? h('span', { className: 'atw-mini-badge' }, '决策角色核验中…') : null,
                  h('strong', { className: 'atw-recovery-title', title: item.title }, item.title)),
                h('span', { className: 'atw-muted', style: { fontSize: 11.5 } },
                  `${item.workspace?.title || item.workspaceId}${item.slug ? ' / ' + item.slug : ''}${item.updatedAt ? ' · ' + date(item.updatedAt) : ''}`)),
              h('p', { className: 'atw-recovery-reason', title: pf?.reason || item.reason }, pf?.reason || item.reason),
              blockingKey === item.key ? h('div', { className: 'atw-recovery-inline-form' },
                h('input', {
                  type: 'text',
                  'aria-label': '阻塞转交原因',
                  value: blockReason,
                  onChange: e => setBlockReason(e.target.value),
                  disabled: actionBusyKey === item.key,
                }),
                h('button', { type: 'button', className: 'atw-danger', disabled: actionBusyKey === item.key, onClick: () => confirmBlock(item) }, actionBusyKey === item.key ? '处理中…' : '确认标为阻塞'),
                h('button', { type: 'button', disabled: actionBusyKey === item.key, onClick: () => setBlockingKey('') }, '取消')) : null,
              reviewingKey === item.key && item.task ? h('div', { className: 'atw-recovery-inline-form', style: { flexDirection: 'column', alignItems: 'stretch', padding: '8px', border: '1px solid var(--atw-line)', borderRadius: 7, background: 'var(--atw-card)' } },
                h('p', { className: 'atw-muted', style: { fontSize: 11.5, margin: 0 } },
                  `声明产物（${array(item.task.artifacts).length}）：${array(item.task.artifacts).length ? array(item.task.artifacts).join(', ') : '无（缺少产物将无法通过审核）'}`),
                h('div', { className: 'atw-row' },
                  h('input', { type: 'text', 'aria-label': '审核人标识', placeholder: '审核人（如 owner）', value: reviewerName, disabled: actionBusyKey === item.key, onChange: e => setReviewerName(e.target.value), style: { maxWidth: 160 } }),
                  h('input', { type: 'text', 'aria-label': '审核意见', placeholder: '填写通过依据或退回原因（必填）', value: reviewFeedback, disabled: actionBusyKey === item.key, onChange: e => setReviewFeedback(e.target.value), style: { flex: 1 } })),
                h('label', { className: 'atw-row', style: { fontSize: 12 } },
                  h('input', { type: 'checkbox', checked: reviewConfirm, disabled: actionBusyKey === item.key, onChange: e => setReviewConfirm(e.target.checked) }),
                  '已核对交付产物与验收标准，确认写入任务账本（review-task）'),
                h('div', { className: 'atw-row' },
                  h('button', { type: 'button', className: 'atw-primary', disabled: actionBusyKey === item.key || !reviewConfirm || !reviewFeedback.trim(), onClick: () => confirmReview(item, true) }, actionBusyKey === item.key ? '提交中…' : '审核通过（结单）'),
                  h('button', { type: 'button', className: 'atw-danger', disabled: actionBusyKey === item.key || !reviewConfirm || !reviewFeedback.trim(), onClick: () => confirmReview(item, false) }, '退回返工'),
                  h('button', { type: 'button', disabled: actionBusyKey === item.key, onClick: () => { setReviewingKey(''); setReviewConfirm(false) } }, '取消'))) : null,
              h('div', { className: 'atw-recovery-actions' },
                item.kind === 'review' && item.task && onRunAutoDecision && item.workspaceId === workspaceId ? h('button', {
                  type: 'button',
                  className: 'atw-primary',
                  disabled: busy || autoDecisionBusy,
                  onClick: () => handleRunAuto({ slug: item.slug, taskId: item.task.id }),
                }, '🤖 自动核验裁决') : null,
                item.kind === 'review' && item.task && onReviewTask && reviewingKey !== item.key ? h('button', {
                  type: 'button',
                  className: onRunAutoDecision && item.workspaceId === workspaceId ? '' : 'atw-primary',
                  disabled: busy,
                  onClick: () => { setReviewingKey(item.key); setReviewFeedback(pf?.reason || ''); setReviewConfirm(false); setBlockingKey('') },
                }, '账本审核结单') : null,
                item.task ? h('button', {
                  type: 'button',
                  className: item.kind === 'review' ? '' : 'atw-primary',
                  disabled: busy,
                  onClick: () => onResumeTask?.({
                    workspaceId: item.workspaceId,
                    slug: item.slug,
                    task: item.task,
                    text: buildResumeInstruction(item.task, item.workspace, item.kind),
                  }),
                }, item.kind === 'review' ? '派发独立审核' : item.kind === 'pending' ? '一键拉起任务' : '一键拉起续跑') : null,
                item.kind === 'in_progress' && item.task && onBlockTask && blockingKey !== item.key ? h('button', {
                  type: 'button',
                  disabled: busy,
                  title: '当原会话已失效时，先标为 blocked 解除占用，即可重新 start-task 转交新会话',
                  onClick: () => { setBlockingKey(item.key); setBlockReason('原会话中断或停滞，标为阻塞以便重新派发续跑') },
                }, '标为阻塞转交') : null,
                item.sessionId ? h('button', {
                  type: 'button',
                  disabled: busy,
                  title: 'Plan 额度用尽或模型报错时，直接切换此会话的模型',
                  onClick: () => onQuickModelSwitch?.({
                    workspaceId: item.workspaceId,
                    sessionId: item.sessionId,
                    label: item.title,
                    resumeContext: item.task ? {
                      workspaceId: item.workspaceId,
                      slug: item.slug,
                      task: item.task,
                      text: buildResumeInstruction(item.task, item.workspace, item.kind),
                    } : null,
                  }),
                }, '快捷换模型') : null,
                item.task ? h('button', {
                  type: 'button',
                  className: 'atw-link',
                  onClick: () => onOpenTask?.(item.workspaceId, { source: 'ledger', slug: item.slug, taskId: item.task.id }),
                }, '任务详情') : null,
                item.sessionId && onOpenChat ? h('button', {
                  type: 'button',
                  className: 'atw-link',
                  title: '在 DSH 原生聊天窗口打开此对话',
                  onClick: () => onOpenChat(item.sessionId),
                }, '↗ 原生对话') : null))
            })))
  }

  function BatchModelSwitchModal({
    open,
    workspaceId,
    workspaces = [],
    bindings = [],
    initialTarget = null, // { workspaceId, sessionId, label, resumeContext }
    onClose,
    onCompleted,
    onResumeAfterSwitch,
  }) {
    const [catalog, setCatalog] = useState(null)
    const [catalogError, setCatalogError] = useState('')
    const [loadingCatalog, setLoadingCatalog] = useState(false)
    const [filterWs, setFilterWs] = useState('')
    const [selectedKeys, setSelectedKeys] = useState(() => new Set())
    const [provider, setProvider] = useState('')
    const [model, setModel] = useState('')
    const [reasoningEffort, setReasoningEffort] = useState('')
    const [ack, setAck] = useState(false)
    const [running, setRunning] = useState(false)
    const [results, setResults] = useState([])
    const alive = useRef(true)
    const userTouchedSelection = useRef(false)

    const wsTitle = id => String(workspaces.find(w => w.id === id)?.title || id || '未命名工作区')

    // Build selectable targets: all bound sessions + optional single unbound target if passed in
    const boundTargets = array(bindings)
      .filter(row => row && typeof row.sessionId === 'string' && row.sessionId && typeof row.workspaceId === 'string' && row.workspaceId)
      .map(row => ({
        key: `${row.workspaceId}::${row.sessionId}`,
        workspaceId: row.workspaceId,
        sessionId: row.sessionId,
        slot: String(row.slot || 'role'),
        label: `${wsTitle(row.workspaceId)} · ${slotName(row.slot)}`,
        modelState: String(row.modelState || 'unknown'),
      }))

    const allTargets = [...boundTargets]
    if (initialTarget?.sessionId && initialTarget?.workspaceId) {
      const k = `${initialTarget.workspaceId}::${initialTarget.sessionId}`
      if (!allTargets.some(t => t.key === k)) {
        allTargets.unshift({
          key: k,
          workspaceId: String(initialTarget.workspaceId),
          sessionId: String(initialTarget.sessionId),
          slot: 'session',
          label: `${wsTitle(initialTarget.workspaceId)} · ${String(initialTarget.label || initialTarget.sessionId)}`,
          modelState: 'unknown',
        })
      }
    }

    const visibleTargets = filterWs ? allTargets.filter(t => t.workspaceId === filterWs) : allTargets
    const targetKeysSignature = allTargets.map(t => t.key).join('|')

    useEffect(() => {
      alive.current = true
      return () => { alive.current = false }
    }, [])

    useEffect(() => {
      if (!open) return
      setResults([])
      setAck(false)
      userTouchedSelection.current = false
      if (initialTarget?.sessionId && initialTarget?.workspaceId) {
        setFilterWs(initialTarget.workspaceId)
        setSelectedKeys(new Set([`${initialTarget.workspaceId}::${initialTarget.sessionId}`]))
      } else {
        setFilterWs('')
        setSelectedKeys(new Set(allTargets.map(t => t.key)))
      }
      const catalogWs = initialTarget?.workspaceId || workspaceId || workspaces[0]?.id || ''
      if (!catalogWs) return
      setLoadingCatalog(true)
      setCatalogError('')
      collaborationApi({ action: 'model-catalog', workspaceId: catalogWs }).then(data => {
        if (!alive.current) return
        setCatalog(data)
        const groups = array(data?.groups).filter(g => g && typeof g.id === 'string')
        const firstGroup = groups.find(g => array(g.models).length > 0)
        if (firstGroup) {
          const firstModel = array(firstGroup.models).find(m => m && typeof m.id === 'string')
          setProvider(old => old || firstGroup.id || '')
          setModel(old => old || firstModel?.id || '')
          if (typeof firstModel?.defaultEffort === 'string') {
            setReasoningEffort(old => old || firstModel.defaultEffort)
          }
        }
      }).catch(err => {
        if (alive.current) setCatalogError(uiFailure(err))
      }).finally(() => {
        if (alive.current) setLoadingCatalog(false)
      })
    }, [open, initialTarget?.sessionId, initialTarget?.workspaceId])

    // When bindings arrive asynchronously after modal opens in batch mode, auto-select them unless user already modified selection.
    useEffect(() => {
      if (!open || initialTarget?.sessionId || userTouchedSelection.current) return
      if (allTargets.length > 0) setSelectedKeys(new Set(allTargets.map(t => t.key)))
    }, [open, targetKeysSignature, initialTarget?.sessionId])

    if (!open) return null

    const groups = array(catalog?.groups).filter(g => g && typeof g.id === 'string')
    const activeGroup = groups.find(g => g.id === provider) || groups[0] || null
    const models = array(activeGroup?.models).filter(m => m && typeof m.id === 'string')
    const activeModel = models.find(m => m.id === model) || models[0] || null
    // Host model-catalog reports efforts as `{ id, name }` objects (not plain strings);
    // normalize every entry so an object is never rendered directly as a React child (#31).
    const rawEfforts = array(activeModel?.efforts ?? activeModel?.reasoning?.efforts ?? activeModel?.reasoningEfforts)
    const efforts = rawEfforts
      .map(item => typeof item === 'string'
        ? { id: item, name: item }
        : (item && typeof item === 'object' && typeof item.id === 'string'
            ? { id: item.id, name: typeof item.name === 'string' && item.name ? item.name : item.id }
            : null))
      .filter(Boolean)

    const toggleKey = key => {
      userTouchedSelection.current = true
      setSelectedKeys(old => {
        const next = new Set(old)
        if (next.has(key)) next.delete(key)
        else next.add(key)
        return next
      })
    }
    const selectAllVisible = () => {
      userTouchedSelection.current = true
      setSelectedKeys(old => {
        const next = new Set(old)
        for (const row of visibleTargets) next.add(row.key)
        return next
      })
    }
    const clearVisible = () => {
      userTouchedSelection.current = true
      setSelectedKeys(old => {
        const next = new Set(old)
        for (const row of visibleTargets) next.delete(row.key)
        return next
      })
    }

    const chosenTargets = allTargets.filter(t => selectedKeys.has(t.key))
    const canSubmit = !running && ack && chosenTargets.length > 0 && Boolean(activeGroup?.id && activeModel?.id)

    async function applySwitch(event) {
      event.preventDefault()
      if (!canSubmit) return
      setRunning(true)
      const selection = {
        provider: activeGroup.id,
        model: activeModel.id,
        ...(reasoningEffort ? { reasoningEffort } : {}),
      }
      const nextResults = []
      for (const target of chosenTargets) {
        try {
          await collaborationApi({
            action: 'session-root-model-repair',
            workspaceId: target.workspaceId,
            sessionId: target.sessionId,
            operationId: requestId(),
            selection,
          })
          nextResults.push({ ...target, ok: true, message: `已切换至 ${selection.provider}/${selection.model}` })
        } catch (error) {
          nextResults.push({ ...target, ok: false, message: uiFailure(error) })
        }
        if (alive.current) setResults([...nextResults])
      }
      if (alive.current) {
        setRunning(false)
        onCompleted?.(nextResults)
      }
    }

    const succeededCount = results.filter(r => r.ok).length

    return h('div', { className: 'atw-modal-overlay', style: { zIndex: 90 } },
      h('section', { className: 'atw-modal w880 dsh-agt', role: 'dialog', 'aria-modal': true, 'aria-label': initialTarget ? '快捷换模型' : '批量切换模型' },
        h('div', { className: 'atw-modal-head' },
          h('div', { className: 'atw-modal-heading' },
            h('h3', null, initialTarget ? '快捷换模型（Plan 额度应急切换）' : '批量切换模型（Plan 额度应急切换）'),
            h('p', null, '不丢任务账本与产物；切换完成后可直接续跑原任务。')),
          h('button', { type: 'button', 'aria-label': '关闭', disabled: running, onClick: onClose }, '关闭')),
        h('div', { className: 'atw-modal-body' },
          h('form', { onSubmit: applySwitch, className: 'atw-batch-model-form' },
            catalogError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `无法读取宿主模型目录：${catalogError}`) : null,
            h('div', { className: 'atw-form-grid' },
              h('label', { className: 'atw-field' },
                h('span', null, '目标 Provider'),
                h('select', {
                  'aria-label': '目标 Provider',
                  value: activeGroup?.id || '',
                  disabled: running || loadingCatalog || !groups.length,
                  onChange: e => {
                    const nextId = e.target.value
                    setProvider(nextId)
                    const nextGroup = groups.find(g => g.id === nextId)
                    setModel(nextGroup?.models?.[0]?.id || '')
                    setReasoningEffort('')
                  },
                }, ...groups.map(g => h('option', { key: g.id, value: g.id }, String(g.name || g.id))))),
              h('label', { className: 'atw-field' },
                h('span', null, '目标模型'),
                h('select', {
                  'aria-label': '目标模型',
                  value: activeModel?.id || '',
                  disabled: running || loadingCatalog || !models.length,
                  onChange: e => {
                    const nextModelId = e.target.value
                    setModel(nextModelId)
                    const picked = models.find(m => m.id === nextModelId)
                    setReasoningEffort(typeof picked?.defaultEffort === 'string' ? picked.defaultEffort : '')
                  },
                }, ...models.map(m => h('option', { key: m.id, value: m.id }, String(m.name || m.id))))),
              efforts.length ? h('label', { className: 'atw-field' },
                h('span', null, '推理强度（可选）'),
                h('select', {
                  'aria-label': '推理强度',
                  value: reasoningEffort,
                  disabled: running,
                  onChange: e => setReasoningEffort(e.target.value),
                }, h('option', { value: '' }, '默认'), ...efforts.map(e => h('option', { key: e.id, value: e.id }, e.name)))) : null),
            h('div', { className: 'atw-row', style: { marginTop: 10, justifyContent: 'space-between' } },
              h('div', { className: 'atw-row' },
                h('strong', null, `选择要切换模型的会话（已选 ${chosenTargets.length}/${allTargets.length}）`),
                h('select', {
                  'aria-label': '按工作区筛选会话',
                  value: filterWs,
                  disabled: running,
                  onChange: e => setFilterWs(e.target.value),
                }, h('option', { value: '' }, '全部工作区'), ...workspaces.map(w => h('option', { key: w.id, value: w.id }, w.title || w.id)))),
              h('div', { className: 'atw-row' },
                h('button', { type: 'button', disabled: running, onClick: selectAllVisible }, '全选当前'),
                h('button', { type: 'button', disabled: running, onClick: clearVisible }, '清空当前'))),
            !visibleTargets.length
              ? h('p', { className: 'atw-muted' }, '当前范围内没有已绑定角色会话；请先在工作区绑定项目指挥或角色会话。')
              : h('div', { className: 'atw-batch-model-list' },
                  ...visibleTargets.map(target => h('label', { key: target.key, className: 'atw-batch-model-row' },
                    h('input', {
                      type: 'checkbox',
                      checked: selectedKeys.has(target.key),
                      disabled: running,
                      onChange: () => toggleKey(target.key),
                    }),
                    h('strong', null, target.label),
                    h('span', { className: 'atw-id atw-muted' }, target.sessionId),
                    h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': target.modelState === 'ready' ? 'ready' : 'unknown' }, target.modelState === 'ready' ? '模型就绪' : target.modelState)))),
            h('label', { className: 'atw-row atw-toolbar-note', style: { marginTop: 10 } },
              h('input', { type: 'checkbox', checked: ack, disabled: running, onChange: e => setAck(e.target.checked) }),
              '我明确选择上述备用模型，并知悉宿主 selectModel 会更新对应会话（及全局默认）模型。'),
            h('div', { className: 'atw-row', style: { marginTop: 12 } },
              h('button', { type: 'submit', className: 'atw-primary', disabled: !canSubmit }, running ? `正在切换（${results.length}/${chosenTargets.length}）…` : `应用新模型（${chosenTargets.length} 个会话）`),
              h('button', { type: 'button', disabled: running, onClick: onClose }, '关闭')),
            results.length ? h('div', { className: 'atw-batch-model-results', role: 'status' },
              h('p', { style: { fontWeight: 600, margin: '8px 0 4px' } }, `执行结果：成功 ${succeededCount} / ${results.length}`),
              ...results.map(r => h('p', { key: r.key, className: r.ok ? 'atw-muted' : 'atw-error', style: { margin: '2px 0', fontSize: 12 } },
                `${r.ok ? '✓' : '✗'} ${r.label}：${r.message}`)),
              succeededCount > 0 && initialTarget?.resumeContext ? h('div', { className: 'atw-row', style: { marginTop: 8 } },
                h('button', {
                  type: 'button',
                  className: 'atw-primary',
                  onClick: () => { onClose?.(); onResumeAfterSwitch?.(initialTarget.resumeContext) },
                }, '立即拉起该任务续跑')) : null) : null))))
  }

  return { QuickActionCenter, BatchModelSwitchModal, extractRecoveryItems, buildResumeInstruction }
}

/* Dependency-free desktop workbench client. React is supplied by the host. */
const API = '/api/agent-team'
// The model dispatch contract has its own exact route. It is never reached through
// the legacy command / agent-message / context-save surface.
const MODEL_API = '/api/agent-team/model-dispatch'
const AI_DRAFT_API = '/api/agent-team/ai-draft'
async function draftApi(body) {
  const controller=new AbortController(),timer=setTimeout(()=>controller.abort(),75000)
  try {
    const response=await fetch(AI_DRAFT_API,{method:'POST',headers:{'Content-Type':'application/json'},body:JSON.stringify({contractVersion:1,...body}),signal:controller.signal})
    const payload=await response.json()
    if(!response.ok||payload.ok===false)throw workbenchApiError(payload,response.status)
    return payload.data??payload
  } finally {clearTimeout(timer)}
}
const SESSION_LINK_API = '/api/agent-team/session-link'
const MODEL_ERROR_CODES = ['CHOICE_REQUIRED', 'INVALID_ACTION', 'UNKNOWN_FIELD', 'MISSING_FIELD', 'REQUEST_ID_REQUIRED', 'CONFIRM_REQUIRED', 'OWNER_REQUIRED', 'ROUTE_NOT_ALLOWED', 'PREVIEW_NOT_FOUND', 'DISPATCH_NOT_FOUND', 'SOURCE_OR_TEMPLATE_CHANGED', 'PREVIEW_HASH_MISMATCH', 'REQUEST_ID_CONFLICT', 'PENDING_DISPATCH_EXISTS', 'DISPATCH_DISABLED', 'BACKEND_UNAVAILABLE', 'DISPATCH_UNAVAILABLE', 'MODEL_SERVICES_UNAVAILABLE', 'TASK_BINDING_UNAVAILABLE']
const MODEL_ERROR_TEXT = {
  BINDING_STALE: '指挥绑定已变化，旧预览已停用；请重新准备并人工确认。',
  ROOT_REQUIRED: '请选择真实普通根会话。',
  WORKSPACE_FORBIDDEN: '当前会话无权操作此工作区。',
  MANAGEMENT_FORBIDDEN: '当前身份无权分派。',
  SESSION_ARCHIVED: '会话已归档，请重新选择。',
  SESSION_NOT_FOUND: '会话不存在，请重新选择。',
  CHOICE_REQUIRED: '必须显式选择一个可用模型；本期不支持继承父/主模型，也不回落默认模型。',
  INVALID_ACTION: '不支持的动作。',
  UNKNOWN_FIELD: '请求包含不被允许的字段。',
  MISSING_FIELD: '请求缺少必填字段。',
  REQUEST_ID_REQUIRED: '缺少请求标识。',
  CONFIRM_REQUIRED: '必须明确确认后才会下发。',
  OWNER_REQUIRED: '当前会话不是该工作区的授权所有者，服务端拒绝了该请求。',
  ROLE_NOT_BOUND: '当前根会话不是该工作区已绑定的项目指挥/总指挥；请先在「创建·绑定指挥」绑定它，或在 Agent 页切到已绑定的指挥会话。',
  ROUTE_NOT_ALLOWED: '所选模型不在允许清单与运行目录的交集内。',
  PREVIEW_NOT_FOUND: '预览不存在或已过期。',
  DISPATCH_NOT_FOUND: '分派记录不存在。',
  SOURCE_OR_TEMPLATE_CHANGED: '任务来源或正文模板已变化，必须重新准备预览。',
  PREVIEW_HASH_MISMATCH: '预览校验值不一致，必须重新准备预览。',
  REQUEST_ID_CONFLICT: '同一请求标识已用于不同的载荷。',
  PENDING_DISPATCH_EXISTS: '该任务已存在未完成的分派，不会再次创建。',
  DISPATCH_DISABLED: '模型分派未启用。',
  BACKEND_UNAVAILABLE: '宿主分派后端不可用。',
  DISPATCH_UNAVAILABLE: '模型分派服务不可用。',
  MODEL_SERVICES_UNAVAILABLE: '宿主模型服务不可用。',
  TASK_BINDING_UNAVAILABLE: '任务绑定不可用，无法构造任务引用。',
  UNREAD_RELAYS_PENDING: '指挥会话有刚到达的下游回执尚未消化，已拦截过时派发并返回最新回执与任务板快照。',
  BOARD_SNAPSHOT_STALE: '任务板快照已过期（其他角色已推进或修复），请刷新核对最新状态后再决定是否派发。',
  TASK_ALREADY_COMPLETED: '该任务已完成（completed），已拦截重复派发。',
  TASK_CANCELLED: '该任务已取消（cancelled），已拦截重复派发。',
}
MODEL_ERROR_CODES.push('BINDING_STALE','ROLE_NOT_BOUND','ROOT_REQUIRED','WORKSPACE_FORBIDDEN','MANAGEMENT_FORBIDDEN','SESSION_ARCHIVED','SESSION_NOT_FOUND',
  'MODEL_REQUIRED','MODEL_SELECTION_UNKNOWN','MODEL_STATE_UNKNOWN','PARENT_NOT_LIVE','DEPTH_UNAVAILABLE','TASK_NOT_FOUND','HOST_UNAVAILABLE')
Object.assign(MODEL_ERROR_TEXT,{
  MODEL_REQUIRED:'该指挥会话还没有确认模型，服务端拒绝下发；请在下方选择模型后再下发。',
  MODEL_SELECTION_UNKNOWN:'会话的模型选择无法核实（日志与请求不一致），请重新选择模型。',
  MODEL_STATE_UNKNOWN:'无法判定该会话的模型状态，请重新选择模型。',
  PARENT_NOT_LIVE:'父会话未在运行，无法按子代理通道下发；请用主会话通道或先恢复父会话。',
  DEPTH_UNAVAILABLE:'当前下属层级不可用，请改用直接下属。',
  TASK_NOT_FOUND:'任务不存在或账本不可读。',
  HOST_UNAVAILABLE:'宿主服务不可用。',
})
const STATES = [
  ['pending', '待分派'], ['in_progress', '执行中'], ['blocked', '阻塞'],
  ['review', '待审核'], ['completed', '已完成'], ['cancelled', '已取消'],
]
const EMPTY_LIST = Object.freeze({ byId: {} })
const PREFERENCE_KEY = 'dsh-agent-team.manager.v1'
const preference = () => { try { return JSON.parse(globalThis.localStorage?.getItem(PREFERENCE_KEY) || '{}') || {} } catch { return {} } }
const remember = (mode, workspaceId) => { try { globalThis.localStorage?.setItem(PREFERENCE_KEY, JSON.stringify({ mode, workspaceId })) } catch { /* storage may be unavailable */ } }
const KINDS = [['decision', '待决策'], ['review', '待验收'], ['blocked', '阻塞'], ['data', '数据异常']]
const openAttention = item => item && (!item.status || item.status === 'open')
const attentionKey = item => JSON.stringify([item.workspaceId, item.source, item.id])
function overviewAttention(data) {
  const rows = new Map()
  for (const project of array(data?.projects)) for (const item of array(project.attention)) {
    const row = { ...item, workspaceId: item.workspaceId || project.id }
    if (openAttention(row)) rows.set(attentionKey(row), row)
  }
  for (const item of array(data?.attention)) if (openAttention(item)) rows.set(attentionKey(item), item)
  return [...rows.values()]
}
const asText = value => typeof value === 'string' ? value : value == null ? '' : JSON.stringify(value, null, 2)
const array = value => Array.isArray(value) ? value : []
const normalizePath = value => String(value || '').replace(/\\/g, '/').replace(/\/+$/, '').toLowerCase()
const timeZone = () => { try { return Intl.DateTimeFormat().resolvedOptions().timeZone } catch { return undefined } }
const requestId = () => globalThis.crypto?.randomUUID?.() || `atw-${Date.now()}-${Math.random().toString(36).slice(2)}`
const date = value => { if (!value) return '暂无时间'; const d = new Date(value); return Number.isNaN(d.getTime()) ? String(value) : d.toLocaleString() }
const activityLabel = value => ({ running: '运行中', idle: '空闲', inactive: '非运行（不代表完成）', unknown: '状态未知' }[value] || '状态未知')
const slotName = slot => { const text = String(slot || ''); if (text === 'overall-commander') return '总指挥'; if (text === 'project-commander') return '项目指挥'; if (text.startsWith('role:')) return '角色：' + text.slice(5); return text || '未绑定' }
const sessionTitle = row => [row.title, row.displayTitle].find(title => title && title !== row.id && title !== row.sessionId)
const sessionIdentity = row => row.binding?.slot ? slotName(row.binding.slot) : row.parentId ? '团队成员' : '未绑定会话'
const sessionName = row => [sessionIdentity(row), sessionTitle(row)].filter(Boolean).join(' · ')
const UI_REASONS = {
  HOST_UNAVAILABLE:['宿主服务不可用，无法操作会话','重新检测；保留会话快照'],
  MODEL_SERVICES_UNAVAILABLE:['模型服务不可用，无法选模或生成','查看模型配置；手工编辑仍可继续'],
  CREATE_UNAVAILABLE:['当前无法创建会话','改用核对已有会话'],
  DELIVERY_UNAVAILABLE:['投递通道不可用，暂不能发送','重新检测；草稿保留'],
  STORAGE_UNAVAILABLE:['本地绑定/消息数据不可用','保留原请求，修复存储后重新检测'],
  TRACKER_ABSENT:['此工作区缺少任务账本运行文件','启用团队协作或查看安装说明'],
  PYTHON_UNAVAILABLE:['未找到可用 Python，账本功能不可用','检查环境配置；观察功能不受影响'],
  WORKSPACE_NOT_INITIALIZED:['此工作区尚未启用团队协作','启用团队协作；仍可只读查看'],
  ROOT_NOT_WRITABLE:['工作区目录不可写','检查目录权限后重新检测'],
  OUTCOME_SUBSCRIPTION_UNAVAILABLE:['结局订阅不可用，执行结果只能停在「未核实」','不代表命令没有执行；可查账本口径'],
  AI_DRAFT_DISABLED:['AI 草稿功能未启用','手工编辑完整可用'],
  MODEL_CATALOG_UNAVAILABLE:['模型目录不可用，无法列出可选模型','重新检测，不填写虚构模型'],
  WORKSPACE_FORBIDDEN:['工作区不可访问或未授权','核对注册表和目录权限'],
  PATH_FORBIDDEN:['路径不符合安全策略（链接/越界）','核对具体路径与原因'],
  MAPPING_NOT_FOUND:['项目身份映射不存在，身份未知','查看启用/迁移说明，不猜测身份'],
  MAPPING_UNREADABLE:['项目身份映射损坏，身份未知','查看修复/迁移说明；历史仍可查'],
  IDENTITY_UNKNOWN:['身份未知','展开来源证据核对缺失字段'],
  DISPOSED:['会话已失效','重新选择会话；旧记录保留'],
}
const uiReason = code => UI_REASONS[code] ? code+'：'+UI_REASONS[code].join('；') : String(code || '原因未知，请重新检测')
const uiFailure = error => [error?.code || error?.detail?.code,error?.status?'HTTP '+error.status:null,error?.message || String(error)].filter(Boolean).join(' · ')
const recentSession = (row,now) => { const at=Date.parse(row.lastEventTime); return Number.isFinite(at)&&now-at<=15*60*1000&&now-at>=-60000 }
// Runtime command outcomes (V07-CMD-002). These are WITNESSED verdicts from the
// read-only `action:command-outcome` route (src/command-outcome.js:565-601,
// describe()), never ledger claims: the ledger record keeps
// `outcome.status:'unverified'` forever (src/manager-store.js:17). `unknown` is a
// first-class value and is never rendered as success; `truncated` really was cut
// off and is never folded into success either. `pending` is only a forward-
// compatible label for a host that reports an open turn — it is never inferred.
const OUTCOME_BADGES = Object.freeze({
  succeeded: ['成功', 'atw-outcome-succeeded'],
  interrupted: ['中断', 'atw-outcome-interrupted'],
  failed: ['失败', 'atw-outcome-failed'],
  truncated: ['截断', 'atw-outcome-truncated'],
  unknown: ['未验证', 'atw-outcome-unknown'],
  pending: ['待定', 'atw-outcome-pending'],
})
// Reason codes are the backend's: four non-terminal codes plus
// `subscription-unavailable` from deriveOutcome(), and the turn/end reason kinds.
const OUTCOME_REASON_TEXT = Object.freeze({
  'awaiting-claim': '指令尚未被成员领取，没有可归因的 turn',
  'delivered-not-claimed': '已投递到成员收件箱，但成员尚未领取',
  'claim-timeout': '超过领取时限仍未被领取',
  'claimed-without-terminal-event': '成员已领取，但未观测到该 turn 的结束事件',
  'subscription-unavailable': '宿主未提供事件订阅，结局归因不可用',
  completed: '宿主报告 turn 正常结束（completed）',
  aborted: '宿主报告 turn 被中止（aborted）',
  interrupted: '宿主报告 turn 被中断（interrupted）',
  error: '宿主报告 turn 以错误结束（error）',
  blocked: '宿主报告 turn 被阻塞（blocked）',
  'max-tokens': '宿主报告 token 上限截断，工作被截断（max-tokens）',
  forked: '宿主报告 turn 以 fork 结束，无完成含义（forked）',
})
const outcomeKey = value => typeof value === 'string' && Object.hasOwn(OUTCOME_BADGES, value) ? value : 'unknown'
// Fold one or more read-only `command-outcome` responses into lookups. Ledger
// commands are per workspace (src/index.js:163-189), so the page may read several;
// `requestId` is the durable join key and `commandId` the ledger join key. A
// response row without `resolved` (no runtime record) stays absent so the UI can
// say "未观测到运行时记录" instead of inventing a verdict.
function mergeCommandOutcomes(responses, at) {
  const byCommandId = new Map(), byRequestId = new Map(), errors = []
  let subscription = null, stats = null, observed = 0
  for (const response of array(responses)) {
    if (!response || typeof response !== 'object') continue
    const found = response.subscription && typeof response.subscription === 'object' ? response.subscription : null
    // One shared store backs every workspace; if any read reports the subscription
    // as unavailable the page must say so rather than imply "no outcome = no run".
    if (found && (!subscription || (found.available === false && subscription.available !== false))) subscription = found
    if (!stats && response.stats && typeof response.stats === 'object') stats = response.stats
    for (const error of array(response.errors)) errors.push(error)
    for (const row of array(response.commands)) {
      const resolved = row && typeof row === 'object' && row.resolved && typeof row.resolved === 'object' ? row.resolved : null
      if (!resolved) continue
      const commandId = typeof row.commandId === 'string' && row.commandId ? row.commandId : (typeof resolved.commandId === 'string' && resolved.commandId ? resolved.commandId : null)
      const record = commandId ? { ...resolved, commandId } : resolved
      if (commandId) byCommandId.set(commandId, record)
      if (typeof record.requestId === 'string' && record.requestId) byRequestId.set(record.requestId, record)
      observed++
    }
    // `records` also carries verdicts for commands outside the bounded ledger slice;
    // it must never overwrite a `commands[].resolved` verdict that was already read.
    for (const record of array(response.records)) {
      if (!record || typeof record !== 'object') continue
      if (typeof record.commandId === 'string' && record.commandId && !byCommandId.has(record.commandId)) byCommandId.set(record.commandId, record)
      if (typeof record.requestId === 'string' && record.requestId && !byRequestId.has(record.requestId)) byRequestId.set(record.requestId, record)
    }
  }
  return { at, byCommandId, byRequestId, subscription, stats, observed, errors }
}
async function api(body, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  const timer = setTimeout(abort, 30000)
  try {
    const response = await fetch(API, { method: body ? 'POST' : 'GET', headers: body ? { 'Content-Type': 'application/json' } : undefined, body: body ? JSON.stringify(body) : undefined, signal: controller.signal })
    let data
    try { data = await response.json() } catch { throw new Error(`服务未返回 JSON（HTTP ${response.status}）`) }
    if (!response.ok || data?.ok === false) throw workbenchApiError(data,response.status)
    return data
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
// Model dispatch uses the exact model-dispatch route only. A rejected request keeps
// its own code; it is never rewritten into a success and never retried silently.
async function modelApi(body, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  const timer = setTimeout(abort, 30000)
  try {
    const response = await fetch(MODEL_API, { method: 'POST', headers: { 'Content-Type': 'application/json' }, body: JSON.stringify(body), signal: controller.signal })
    let data
    try { data = await response.json() } catch { throw Object.assign(new Error(`服务未返回 JSON（HTTP ${response.status}）`), { code: 'DISPATCH_UNAVAILABLE', status: response.status }) }
    if (!response.ok || data?.ok === false) {
      const code = typeof data?.error?.code === 'string' && MODEL_ERROR_CODES.includes(data.error.code) ? data.error.code : 'DISPATCH_UNAVAILABLE'
      const error = new Error(data?.error?.message ? `${code}：${data.error.message}` : code)
      error.code = code
      error.detail = data?.error
      error.status = response.status
      error.dispatchId = data?.error?.dispatchId || null
      throw error
    }
    return data?.data
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
async function collaborationApi(body, signal) {
  const controller = new AbortController()
  const abort = () => controller.abort()
  signal?.addEventListener('abort', abort, { once: true })
  if (signal?.aborted) controller.abort()
  const timer = setTimeout(abort, 30000)
  try {
    const response = await fetch(SESSION_LINK_API, { method: body ? 'POST' : 'GET',
      headers: body ? { 'Content-Type': 'application/json' } : undefined,
      body: body ? JSON.stringify({ contractVersion: 1, ...body }) : undefined, signal: controller.signal })
    const result = await response.json()
    if (!response.ok || result?.ok !== true) throw Object.assign(new Error(result?.error?.message || `HTTP ${response.status}`), { code: result?.error?.code, status: response.status, currentRevision: result?.error?.currentRevision })
    return result.data
  } finally { clearTimeout(timer); signal?.removeEventListener('abort', abort) }
}
const MANAGER_CSS = `
.atw-mini-badge{font-size:12px;padding:2px 5px;border-radius:4px;background:var(--atw-bg);border:1px solid var(--atw-line);white-space:nowrap}
.atw-manager-pane{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:8px;padding:16px;min-width:0}.atw-manager-pane>h3{margin-bottom:10px}
.atw-link{border:0!important;padding:0!important;background:transparent!important;color:var(--atw-accent-text)!important;text-align:left;text-decoration:underline;text-decoration-thickness:1px;text-underline-offset:3px;white-space:normal;overflow-wrap:anywhere}.atw-link:hover{text-decoration-thickness:2px}
.atw-clip{display:block;max-width:260px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-session-row{padding:12px 0;border-top:1px solid var(--atw-line)}.atw-session-row:first-child{border-top:0}
.atw-banner.atw-warning{--atw-text:#7a5200;--atw-muted:#725214;border-color:#d3a13f;background:#fff8e7;color:var(--atw-text)}
.atw-outcome-badge{display:inline-block;font-size:12px;font-weight:700;line-height:1.6;padding:1px 8px;border-radius:999px;border:1px solid var(--atw-line);background:var(--atw-bg);white-space:nowrap;letter-spacing:.2px}
.atw-outcome-succeeded{color:#0b6b3a;background:#e5f6ec;border-color:#8ec9a6}
.atw-outcome-interrupted{color:#7a4a00;background:#fdf1dc;border-color:#e3b871}
.atw-outcome-failed{color:#9c1c1c;background:#fdeaea;border-color:#ecaaaa}
.atw-outcome-truncated{color:#5d2a8a;background:#f3e9fc;border-color:#c4a4e6}
.atw-outcome-unknown{color:#45525c;background:#eef1f4;border-color:#c0cad1}
.atw-outcome-pending{color:#14506e;background:#e6f1f9;border-color:#a3c6df}
.atw-outcome-evidence{overflow-wrap:anywhere}
.atw-agent-route{display:flex;gap:6px;align-items:baseline;flex-wrap:wrap}
.atw-agent-route code{font-size:12px;background:var(--atw-bg);border:1px solid var(--atw-line);border-radius:5px;padding:1px 6px;overflow-wrap:anywhere}
.atw-recovery-panel{margin:0 0 14px;padding:14px 16px;background:var(--atw-card);border:1px solid var(--atw-line);border-radius:12px;box-shadow:0 2px 8px rgba(0,0,0,.03)}
.atw-recovery-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}
.atw-recovery-head h2{font-size:14.5px;font-weight:700}
.atw-recovery-tabs{display:flex;gap:4px;flex-wrap:wrap;padding:3px;border-radius:9px;background:color-mix(in srgb,var(--atw-line) 26%,var(--atw-bg));width:max-content;max-width:100%}
.atw-recovery-empty{margin-top:10px;padding:14px;border:1px dashed var(--atw-line);border-radius:9px;color:var(--atw-muted);font-size:12.5px;text-align:center}
.atw-recovery-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(320px,1fr));gap:10px;margin-top:10px}
.atw-recovery-card{border:1px solid var(--atw-line);border-left:3px solid var(--atw-accent);border-radius:9px;padding:11px 13px;background:color-mix(in srgb,var(--atw-card) 85%,var(--atw-bg));display:flex;flex-direction:column;gap:8px;min-width:0}
.atw-recovery-card[data-tone=err]{border-left-color:#dc2626}
.atw-recovery-card[data-tone=warn]{border-left-color:#d97706}
.atw-recovery-card[data-tone=info]{border-left-color:#7c3aed}
.atw-recovery-card[data-tone=ok]{border-left-color:#059669}
.atw-recovery-title{font-size:13px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:260px}
.atw-recovery-reason{margin:0;font-size:12.5px;color:var(--atw-muted);line-height:1.5;display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.atw-recovery-actions{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin-top:auto}
.atw-recovery-actions button{min-height:28px;padding:3px 9px;font-size:12px}
.atw-recovery-inline-form{display:flex;gap:6px;align-items:center;flex-wrap:wrap}
.atw-recovery-inline-form input{flex:1;min-width:160px;min-height:28px;font-size:12px}
.atw-batch-model-list{display:grid;gap:6px;max-height:240px;overflow:auto;margin-top:8px;padding:8px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg)}
.atw-batch-model-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 8px;border-radius:6px;background:var(--atw-card);border:1px solid var(--atw-line);cursor:pointer}
.atw-batch-model-results{margin-top:10px;padding:10px 12px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg)}
`
  const CSS = `
.atw-form-section{margin-bottom:24px;display:grid;gap:16px;min-width:0}.atw-form-section>h3{font-size:14px}.atw-form-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:16px}.atw-span-all{grid-column:1/-1}.atw-help{font-size:13px;line-height:1.6;color:var(--atw-muted);margin-top:6px}.atw-actions{display:flex;flex-wrap:wrap;gap:8px;align-items:center;margin-top:16px}.atw-summary-grid{display:grid;grid-template-columns:repeat(auto-fit,minmax(180px,1fr));gap:16px;margin:16px 0}.atw-summary-grid>p{padding:12px;background:var(--atw-bg);border-radius:8px}.atw-technical{font:11.5px/1.65 ui-monospace,SFMono-Regular,Consolas,monospace;overflow-wrap:anywhere;max-height:260px;overflow:auto;background:color-mix(in srgb,var(--atw-text) 4%,var(--atw-bg));border:1px solid color-mix(in srgb,var(--atw-line) 80%,transparent);border-radius:6px;padding:8px 12px}.atw-status-note{padding:12px 16px;background:var(--atw-bg);border:1px solid var(--atw-line);border-radius:8px;margin:12px 0}:is(.atw,.dsh-agt) input:is([type=checkbox],[type=radio]){width:16px;height:16px;min-height:0;padding:0;flex:none;accent-color:var(--atw-accent)}
:is(.atw,.dsh-agt) details{border:1px solid var(--atw-line);border-radius:8px;background:color-mix(in srgb,var(--atw-card) 60%,var(--atw-bg));overflow:hidden;margin:8px 0;transition:border-color 150ms}:is(.atw,.dsh-agt) details:hover{border-color:color-mix(in srgb,var(--atw-accent) 35%,var(--atw-line))}:is(.atw,.dsh-agt) details[open]{background:var(--atw-card)}:is(.atw,.dsh-agt) details>summary{cursor:pointer;min-height:30px;padding:6px 10px;list-style:none;display:flex;align-items:center;user-select:none;transition:background-color 140ms;border-radius:6px;font-weight:600;font-size:12.5px}:is(.atw,.dsh-agt) details>summary::-webkit-details-marker{display:none}:is(.atw,.dsh-agt) details>summary:hover{background:color-mix(in srgb,var(--atw-line) 25%,transparent)}:is(.atw,.dsh-agt) details>summary::before{content:"";display:inline-block;width:5px;height:5px;border-right:2px solid var(--atw-muted);border-bottom:2px solid var(--atw-muted);transform:rotate(-45deg);transition:transform 160ms cubic-bezier(0.4,0,0.2,1),border-color 140ms;flex:none;margin-inline:2px 8px}:is(.atw,.dsh-agt) details[open]>summary::before{transform:rotate(45deg);border-color:var(--atw-accent)}:is(.atw,.dsh-agt) details[open]>summary{border-bottom:1px solid color-mix(in srgb,var(--atw-line) 55%,transparent);background:color-mix(in srgb,var(--atw-accent) 4%,transparent);border-radius:0}:is(.atw,.dsh-agt) details>:not(summary){padding-inline:12px}:is(.atw,.dsh-agt) details>:not(summary):first-of-type{padding-top:10px}:is(.atw,.dsh-agt) details>:not(summary):last-child{padding-bottom:10px}
:is(.atw,.dsh-agt) summary:focus-visible{outline:2px solid var(--atw-accent-text);outline-offset:2px}:is(.atw,.dsh-agt) h4{font-size:14px;margin:16px 0 8px}.atw-manager-pane+.atw-manager-pane{margin-top:16px}.atw-workspace-details{display:grid;gap:12px}.atw-workspace-details>.atw-summary-grid{grid-template-columns:repeat(auto-fit,minmax(min(240px,100%),1fr));gap:12px;margin:0}.atw-service-summary{margin:12px 0;padding:12px 16px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-card)}.atw-service-summary>.atw-disclosure{padding:0;border:0;background:none;margin:4px 0 0}.atw-service-summary>.atw-row>.atw-help{margin:0}.atw-service-summary>button{margin:8px 8px 0 0}.atw-collaboration>.atw-manager-pane{padding:16px;margin-top:12px}.atw-collaboration>.atw-manager-pane>h3{margin-bottom:8px}.atw-collaboration .atw-form-section{gap:10px;margin-bottom:8px}.atw-collaboration .atw-form-section .atw-field{margin-bottom:4px}.atw-collaboration .atw-actions{margin-top:8px}.atw-collaboration .atw-disclosure{margin:6px 0;padding:6px 10px}.atw-workspace-details>form{padding:20px;border:1px solid var(--atw-line);border-radius:10px}.atw-workspace-details>form>p{margin:8px 0}.atw-workspace-details [role=alert]{--atw-text:#B42318;--atw-muted:#8d2921;color:var(--atw-text);background:#FEF3F2;padding:12px;border-radius:8px}.atw-model-scroll{scrollbar-gutter:stable}
.atw-collaboration{container:collaboration / inline-size}.atw-collab-nav{display:flex;flex-wrap:wrap;gap:6px;padding:4px;margin:12px 0;background:color-mix(in srgb,var(--atw-line) 24%,var(--atw-bg));border:1px solid var(--atw-line);border-radius:10px}.atw-collab-nav button{border-color:transparent;background:transparent}.atw-collab-nav button[aria-current=page]{background:var(--atw-card);border-color:var(--atw-line);font-weight:650}.atw-collab-layout{display:grid;grid-template-columns:minmax(210px,.32fr) minmax(0,1fr);gap:14px;align-items:start;min-width:0}.atw-collab-layout>*{min-width:0}.atw-collab-stepper{display:flex;flex-wrap:wrap;gap:7px;margin-bottom:12px}.atw-collab-step{display:inline-flex;align-items:center;gap:7px}.atw-collab-step[aria-current=step]{border-color:var(--atw-accent);background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}.atw-collab-step-number{display:grid;place-items:center;border-radius:50%;width:22px;height:22px;background:var(--atw-bg);font-weight:700}.atw-collab-summary-mobile{display:none}@container collaboration (max-width:820px){.atw-collab-layout{grid-template-columns:minmax(0,1fr)}.atw-collab-summary-desktop{display:none}.atw-collab-summary-mobile{display:block}}

@media(max-width:760px){.atw-form-grid{grid-template-columns:1fr}.atw-modal-overlay{padding:12px}.atw-project-dialog{padding:12px}.atw-modal-body{padding:16px}.atw-archive-tools input{flex:1;min-width:0}}

.atw-disclosure{margin:8px 0;border:1px solid var(--atw-line);border-radius:8px;background:color-mix(in srgb,var(--atw-card) 60%,var(--atw-bg));overflow:hidden;overflow-wrap:anywhere;transition:border-color 150ms}.atw-disclosure:hover{border-color:color-mix(in srgb,var(--atw-accent) 35%,var(--atw-line))}.atw-disclosure[open]{background:var(--atw-card);box-shadow:0 1px 3px rgba(0,0,0,.03)}.atw-disclosure>summary{cursor:pointer;font-weight:600;font-size:12.5px;padding:8px 12px;display:flex;align-items:center;min-height:30px;user-select:none;list-style:none}.atw-disclosure>summary::-webkit-details-marker{display:none}.atw-disclosure[open]>summary{margin-bottom:0;border-bottom:1px solid color-mix(in srgb,var(--atw-line) 55%,transparent);background:color-mix(in srgb,var(--atw-accent) 4%,transparent)}.atw-disclosure>:not(summary){padding-inline:12px}.atw-disclosure>:not(summary):first-of-type{padding-top:10px}.atw-disclosure>:not(summary):last-child{padding-bottom:10px}.atw-manager-pane h3{margin:0 0 14px}.atw-manager-pane .atw-primary{margin-top:12px}.atw-manager-pane .atw-error{padding:10px;border-left:3px solid currentColor}

.atw-chain-hero{margin-bottom:14px;padding-bottom:12px;border-bottom:1px solid var(--atw-line)}.atw-chain-title{display:flex;align-items:center;gap:10px;font-size:15px;font-weight:700;margin-bottom:6px;line-height:1.4}.atw-chain-meta{font-size:12px;color:var(--atw-muted);margin:0 0 10px}.atw-chain-why{padding:8px 12px;background:color-mix(in srgb,var(--atw-accent) 5%,var(--atw-bg));border-left:3px solid var(--atw-accent);border-radius:6px;font-size:12.5px;line-height:1.6;margin:8px 0;color:var(--atw-text)}.atw-chain-why strong{color:var(--atw-accent-text);font-weight:650}.atw-chain-action{margin:14px 0;padding:14px;border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-card);box-shadow:0 1px 4px rgba(0,0,0,.03)}.atw-chain-action h4{margin:0 0 10px;font-size:13.5px;font-weight:650}.atw-chain-note{padding:10px 14px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg);margin:12px 0}.atw-chain-evidence{margin-top:14px;display:grid;gap:8px}

.atw{display:flex;flex-direction:column;flex:1;min-width:0;min-height:0;height:100%;width:100%;overflow:hidden;color:var(--atw-text);background:var(--atw-bg);background:linear-gradient(145deg,color-mix(in srgb,var(--atw-accent) 4%,var(--atw-bg)),var(--atw-bg) 55%);font-family:inherit;font-size:13px;line-height:20px;isolation:isolate;position:relative;container-type:inline-size}
.atw,.dsh-agt{--atw-text:var(--dsw-alias-label-primary,#202124);--atw-muted:var(--dsw-alias-label-secondary,#565b66);--atw-bg:var(--dsw-alias-bg-layer-1,#f3f4f7);--atw-card:var(--dsw-alias-bg-layer-2,#fff);--atw-line:var(--dsw-alias-border-l2,rgba(25,30,40,.13));--atw-accent:var(--dsw-static-blue-600,#2563eb);--atw-accent-foreground:#fff;--atw-accent-text:var(--atw-accent);--atw-material:color-mix(in srgb,var(--atw-card) 82%,transparent);--atw-material-strong:color-mix(in srgb,var(--atw-card) 94%,transparent);--atw-shadow:0 16px 48px rgba(0,0,0,.16),0 2px 8px rgba(0,0,0,.08);--atw-radius-control:7px;--atw-radius-panel:12px;--atw-control-text:var(--atw-text)}
:is(.atw,.dsh-agt) *{box-sizing:border-box}:is(.atw,.dsh-agt) h1,:is(.atw,.dsh-agt) h2,:is(.atw,.dsh-agt) h3,:is(.atw,.dsh-agt) p{margin:0}:is(.atw,.dsh-agt) h1{font-size:19px;letter-spacing:-.4px}:is(.atw,.dsh-agt) h2{font-size:14px}:is(.atw,.dsh-agt) h3{font-size:14px}:is(.atw,.dsh-agt) button,:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) textarea,:is(.atw,.dsh-agt) select{font:inherit;color:inherit}:is(.atw,.dsh-agt) button{cursor:pointer;box-shadow:0 1px 2px rgba(0,0,0,.04),inset 0 1px 0 rgba(255,255,255,.18);transition:background-color 140ms,border-color 140ms,box-shadow 140ms}:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) select{padding-inline:8px}:is(.atw,.dsh-agt) button:active:not(:disabled){box-shadow:inset 0 1px 2px rgba(0,0,0,.12)}:is(.atw,.dsh-agt) button:disabled{opacity:.48;cursor:not-allowed}:is(.atw,.dsh-agt) button,:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) textarea,:is(.atw,.dsh-agt) select{border:1px solid var(--atw-line);border-radius:var(--atw-radius-control);background:var(--atw-card);padding:5px 10px;min-height:32px}:is(.atw,.dsh-agt) textarea{resize:vertical;min-height:95px;width:100%}:is(.atw,.dsh-agt) input,:is(.atw,.dsh-agt) select{min-width:0;max-width:100%;padding-inline:8px}:is(.atw,.dsh-agt) :is(button,input,textarea,select):focus-visible{outline:2px solid var(--atw-accent-text);outline-offset:2px}:is(.atw,.dsh-agt) button:hover:not(:disabled){border-color:var(--atw-accent)}.atw .atw-primary,.dsh-agt .atw-primary{background:var(--atw-accent);color:var(--atw-accent-foreground);border-color:transparent}.atw .atw-danger,.dsh-agt .atw-danger{color:var(--dsw-alias-state-error-primary,#c34141)}
.atw-header{padding:12px 22px;border-bottom:1px solid var(--atw-line);display:flex;align-items:center;gap:14px;flex-wrap:wrap;background:var(--atw-card)}.atw-brand{display:flex;align-items:center;gap:10px}.atw-mark{background:var(--atw-accent);color:white;border-radius:10px;padding:7px 10px;font-weight:800}.atw-muted{color:var(--atw-muted);font-size:13px}.atw-spacer{flex:1}.atw-row{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-body{display:flex;flex:1;min-height:0;overflow:hidden}.atw-sidebar{width:200px;flex-shrink:0;border-right:1px solid var(--atw-line);padding:14px 12px;overflow:auto;background:var(--atw-card)}.atw-sidebar-head{padding:0 8px 14px;display:flex;flex-wrap:wrap;gap:8px;justify-content:space-between;align-items:center}.atw-sidebar-head>strong{flex:1 1 100%}.atw-project{width:100%;text-align:left;margin-bottom:7px;padding:11px;border-color:transparent;display:block;overflow-wrap:anywhere}.atw-project[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));border-color:color-mix(in srgb,var(--atw-accent) 30%,var(--atw-line))}.atw-project strong{display:block;margin-bottom:3px}.atw-main{padding:24px;flex:1;min-width:0;overflow:auto}.atw-title{display:flex;align-items:flex-start;gap:12px;margin-bottom:18px}.atw-title p{margin-top:5px;white-space:pre-wrap;overflow-wrap:anywhere;max-height:100px;overflow:auto}.atw-stats{display:grid;grid-template-columns:repeat(5,minmax(90px,1fr));gap:8px;margin-bottom:12px;flex:none}.atw-stat{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:8px;padding:8px 12px}.atw-stat b{font-size:20px;display:block;font-variant-numeric:tabular-nums}.atw-stat span{font-size:13px;color:var(--atw-muted)}.atw-tabs{display:flex;flex-wrap:wrap;gap:3px;border:0;border-radius:9px;background:color-mix(in srgb,var(--atw-line) 28%,var(--atw-bg));margin-bottom:12px;padding:3px;width:max-content;max-width:100%}.atw-tab{border-color:transparent;background:transparent;padding:4px 11px;min-height:28px;border-radius:7px;white-space:nowrap}.atw-tab[aria-selected=true]{color:var(--atw-text);font-weight:650;background:var(--atw-card);box-shadow:0 1px 3px rgba(0,0,0,.14)}.atw-filters{display:flex;gap:9px;flex-wrap:wrap;margin-bottom:15px}.atw-filters input{flex:1;min-width:150px}.atw-board{display:grid;grid-template-columns:repeat(6,minmax(220px,1fr));gap:10px;overflow-x:auto;overflow-y:hidden;padding-bottom:8px;flex:1;min-height:0;overscroll-behavior:contain}.atw-column{background:color-mix(in srgb,var(--atw-line) 23%,var(--atw-bg));border-radius:8px;padding:8px;min-width:0;min-height:0;overflow-y:auto;overscroll-behavior:contain}.atw-column-title{display:flex;gap:7px;align-items:center;padding:1px 2px 8px;font-weight:650;position:sticky;top:-8px;background:var(--atw-bg);z-index:1}.atw-dot{height:7px;width:7px;border-radius:50%;background:var(--atw-muted);display:inline-block;flex-shrink:0}.atw-dot.in_progress,.atw-dot.running{background:#2496ca}.atw-dot.blocked{background:#dc7950}.atw-dot.completed{background:#14a184}.atw-dot.review{background:#8b79c3}.atw-card{display:block;text-align:left;width:100%;padding:13px;margin-bottom:10px;border-radius:9px;box-shadow:0 2px 3px #00000004;overflow-wrap:anywhere}.atw-card h3{margin:5px 0 10px;font-weight:600}.atw-pill{display:inline-block;padding:2px 7px;border-radius:5px;font-size:12px;background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card));color:var(--atw-accent-text)}.atw-empty{padding:32px 15px;text-align:center;color:var(--atw-muted);border:1px dashed var(--atw-line);border-radius:10px}.atw-banner{padding:10px 15px;border:1px solid var(--atw-line);border-radius:8px;margin-bottom:14px;white-space:pre-wrap;overflow-wrap:anywhere;background:var(--atw-card)}.atw-error{--atw-text:#B42318;--atw-muted:#8d2921;border-color:#FDA29B;color:var(--atw-text);background:#FEF3F2}.atw-error button,.atw-warning button,.atw-workspace-details [role=alert] button{color:var(--atw-control-text)}.atw-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(270px,1fr));gap:12px}.atw-member{border:1px solid var(--atw-line);background:var(--atw-card);border-radius:10px;padding:16px;min-width:0}.atw-member p{margin:9px 0}.atw-member pre{max-height:130px}.atw-id{font-family:ui-monospace,monospace;font-size:12px;overflow-wrap:anywhere}:is(.atw,.dsh-agt) pre{font:12px/1.7 ui-monospace,monospace;white-space:pre-wrap;overflow-wrap:anywhere;margin:8px 0;overflow:auto}.atw-events{display:flex;flex-direction:column;gap:9px}.atw-event{border-left:3px solid var(--atw-accent);background:var(--atw-card);border-radius:0 7px 7px 0;padding:12px 15px}.atw-event summary{cursor:pointer}.atw-overlay{position:absolute;inset:0;background:#0005;z-index:60;display:flex;justify-content:flex-end}.atw-drawer{height:100%;width:min(560px,100%);background:var(--atw-card);border-left:1px solid var(--atw-line);box-shadow:-8px 0 40px #0002;display:flex;flex-direction:column}.atw-drawer-head{display:flex;align-items:center;justify-content:space-between;padding:17px 20px;border-bottom:1px solid var(--atw-line)}.atw-drawer-body{padding:20px;overflow:auto;flex:1;min-height:0}.atw-field{display:flex;flex-direction:column;gap:6px;margin-bottom:15px}.atw-field span{font-weight:600;font-size:13px}.atw-section{margin-bottom:21px}.atw-section h3{margin-bottom:7px;color:var(--atw-muted);font-size:13px}.atw-section p{white-space:pre-wrap;overflow-wrap:anywhere}.atw-conversation{height:480px;min-height:250px;display:flex;flex-direction:column;overflow:hidden;border:1px solid var(--atw-line);border-radius:10px;margin-top:16px}.atw-toolbar-note{margin:9px 0 16px}.atw-loading{padding:6px;color:var(--atw-muted)}
.atw-manager{width:100%;max-width:1300px;margin-inline:auto}.atw-manager-section{margin-bottom:22px}.atw-manager-section>h2{margin-bottom:9px}.atw-attention-group{margin-top:12px}.atw-attention-item{margin-top:7px;overflow-wrap:anywhere}.atw-attention-item summary,.atw-create summary{cursor:pointer}.atw-attention-item pre{margin-block:10px}.atw-manager .atw-create{margin-block:10px 16px}.atw-manager .atw-create form{max-width:640px;margin-top:10px}.atw-manager .atw-manager-project{margin:0;border-color:var(--atw-line)}.atw-manager-project .atw-preview{white-space:pre-line;display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;margin-top:7px}.atw-mode[aria-pressed=true]{border-color:var(--atw-accent);color:var(--atw-accent)}
.atw-identity-preview{margin:12px 0;padding:14px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-bg)}.atw-identity-preview>p{margin-bottom:10px}.atw-identity-list{display:grid;gap:8px;margin:10px 0}.atw-identity-choice{padding:10px 12px;border:1px solid var(--atw-line);border-radius:7px;background:var(--atw-card)}.atw-identity-choice label{display:flex;align-items:flex-start;gap:8px;font-weight:600}.atw-identity-choice label input{flex:none;margin-top:3px}.atw-identity-choice p{margin:5px 0 0 25px;font-size:12px;overflow-wrap:anywhere}.atw-identity-preview details{margin-top:9px}.atw-identity-preview summary{cursor:pointer}.atw-identity-preview details p{margin-top:6px}
@media (max-width:850px){.atw-sidebar{width:165px}.atw-main{padding:15px}.atw-stats{grid-template-columns:repeat(3,1fr)}.atw-header{padding:12px}.atw-brand .atw-muted{display:none}}
@media (max-width:760px){.atw-project-body{flex-direction:column}.atw-project-body>.atw-sidebar{width:100%;height:112px;max-height:112px;display:flex;flex-direction:row;gap:8px;overflow-x:auto;border-right:0;border-bottom:1px solid var(--atw-line);padding:8px}.atw-project-body>.atw-sidebar>.atw-project{flex:0 0 170px;max-width:170px;margin:0;padding:8px}.atw-project-body .atw-sidebar-head{flex:0 0 100px;padding:0;align-content:center}.atw-project-body>.atw-main{width:100%;padding:16px}}

@media (max-width:550px){.atw-body{flex-direction:column}.atw-sidebar{width:100%;max-height:160px;border-right:0;border-bottom:1px solid var(--atw-line);padding:8px;display:flex;gap:6px;overflow:auto;flex-shrink:0}.atw-sidebar-head{min-width:95px;padding:0}.atw-project{min-width:140px;width:140px;margin:0}.atw-stats{grid-template-columns:repeat(2,1fr)}.atw-title{flex-wrap:wrap}}
`
// Persistent shell fragments. The cockpit owns the full-height column layout
// (see COCKPIT_CSS); the host may mount this subtree directly under its own
// frame. Dialog boundaries also support independent mounting.
const SHELL_CSS = `
.atw-modal.dsh-agt{font-family:inherit;font-size:13px;line-height:20px;color:var(--atw-text)}
.atw-project-body{display:flex;min-width:0;overflow:hidden;padding:0;flex:1;min-height:0;height:100%}.atw-project-body>.atw-body{min-height:0;overflow:hidden}.atw-project-body .atw-main{display:flex;flex-direction:column;overflow:hidden;min-height:0;padding:16px}.atw-project-body .atw-project-path{white-space:nowrap;text-overflow:ellipsis;overflow:hidden;max-width:100%;margin-top:3px}.atw-project-body .atw-main>[role=tabpanel]{flex:1;min-height:0;overflow:auto}.atw-project-body .atw-main>[role=tabpanel].atw-task-panel{display:flex;flex-direction:column;overflow:hidden}.atw-task-panel>.atw-banner{flex:none;max-height:28%;overflow:auto;margin-bottom:8px}.atw-task-panel>.atw-filters{flex:none;margin-bottom:8px}.atw-tools-body{overflow:hidden;flex:1;min-height:0;height:100%;padding:0}.atw-tools-body>.atw-body{flex:1;min-height:0}.atw-tools-body .atw-main{padding:24px}.atw-tools-body .atw-main>h2{margin-bottom:16px}
.atw-foot{margin:0;padding:8px 22px 12px;font-size:12px;opacity:.7;flex:0 0 auto}
/* Breakpoints test the VIEWPORT, never this panel: the host controls the slot
   width, and a container query here once collapsed the shell at full window. */
@media (max-width:1100px){.atw-modal{width:100%}.atw-mission{padding:8px 12px}}
`
const MODEL_CSS = `
.atw-model{flex:1;min-width:0;min-height:0;display:flex;flex-direction:column;overflow:hidden;background:var(--atw-bg)}
.atw-model-scroll{flex:1;min-height:0;overflow:auto;padding:22px}
.atw-model-inner{width:100%;max-width:1100px;margin-inline:auto}
.atw-model-card{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:10px;padding:20px;margin-bottom:16px;min-width:0}
.atw-model-card>h3{margin-bottom:8px}
.atw-model-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}
.atw-model-kv{display:flex;gap:8px;flex-wrap:wrap;align-items:baseline;min-width:0}
.atw-model-kv>b{color:var(--atw-muted);font-weight:600;font-size:12px;min-width:104px}
.atw-model-kv>span{overflow-wrap:anywhere;min-width:0}
.atw-model-prompt{white-space:pre-wrap;overflow-wrap:anywhere;max-height:420px;overflow:auto;background:var(--atw-bg);border:1px solid var(--atw-line);border-radius:6px;padding:10px;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:12px;line-height:1.5}
.atw-model-state{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:10px}
.atw-model-state>div{border:1px solid var(--atw-line);border-radius:6px;padding:10px;min-width:0}
.atw-model-state b{display:block;font-size:13px;color:var(--atw-muted);margin-bottom:4px}
.atw-model-foot{border-top:1px solid var(--atw-line);margin-top:6px;padding-top:12px}
.atw-model-foot li{margin-bottom:4px}
.atw-model-reasons{color:var(--atw-muted);font-size:13px;margin-top:4px}
@media (max-width:950px){.atw-model-scroll{padding:16px}.atw-model-state{grid-template-columns:1fr}}
@media (max-width:680px){.atw-model-scroll{padding:12px}.atw-model-grid{grid-template-columns:1fr}.atw-model-card{padding:12px}}
`

// v0.6 cockpit shell: one screen (mission bar / decision queue / team board /
// outcome strip) plus wide-modal drill-downs. Semantic hexes mirror the
// approved prototype, which derived them from the .atw-outcome-* palette.
const COCKPIT_CSS = `
.atw-cockpit-root{flex:1;min-height:0;display:flex;flex-direction:column;overflow:hidden}
.atw-mission{flex:0 0 auto;display:flex;align-items:center;gap:10px;padding:8px 16px;border-bottom:1px solid var(--atw-line);background:var(--atw-card);flex-wrap:wrap;box-shadow:0 1px 2px rgba(0,0,0,.02)}
.atw-mission-proj{font-weight:700;font-size:13.5px;padding:4px 10px;border-radius:6px;border:1px solid var(--atw-line);background:color-mix(in srgb,var(--atw-line) 15%,var(--atw-bg));color:var(--atw-text);cursor:pointer;display:inline-flex;align-items:center;gap:6px;transition:border-color 140ms}
.atw-mission-proj:hover{border-color:var(--atw-accent)}
.atw-cockpit-wrap{flex:1;min-height:0;overflow:hidden;padding:12px 16px;display:flex;flex-direction:column;gap:8px;container:cockpit-layout / inline-size}
.atw-cockpit-notices{flex:none;min-height:0;max-height:30%;overflow:auto;overscroll-behavior:contain}.atw-cockpit-notices:empty{display:none}.atw-cockpit-notices>.atw-banner{margin-bottom:8px}
.atw-cockpit{display:grid;grid-template-columns:minmax(0,1.7fr) minmax(280px,.8fr);grid-template-areas:'queue team' 'queue outcomes';grid-template-rows:minmax(0,1fr) minmax(96px,.6fr);gap:12px;flex:1;min-height:0;min-width:0;overflow:hidden}.atw-cockpit.has-empty-team{grid-template-rows:auto minmax(0,1fr)}.atw-cockpit.has-empty-outcomes{grid-template-rows:minmax(0,1fr) auto}.atw-cockpit.has-empty-team.has-empty-outcomes{grid-template-rows:auto minmax(0,1fr);align-content:start}.atw-cockpit.has-empty-team.has-empty-outcomes>.atw-zone-out{align-self:start}
.atw-zone{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:12px;padding:12px;min-width:0;display:flex;flex-direction:column;min-height:0;overflow:hidden;box-shadow:0 1px 3px rgba(0,0,0,.02)}
.atw-zone-queue{grid-area:queue}
.atw-zone-team{grid-area:team;overflow:auto;overscroll-behavior:contain}.atw-zone-team>.atw-zone-head,.atw-zone-team>.atw-team-more,.atw-zone-team>.atw-team-foot{flex-shrink:0}.atw-zone-team>.atw-teamlist{flex:1 0 auto;min-height:40px;overflow:visible}
.atw-zone-out{grid-area:outcomes;min-height:0;overflow:auto;background:none;border:0;padding:0;overscroll-behavior:contain}.atw-zone-team.is-empty{gap:8px;display:grid;grid-template-columns:minmax(0,1fr) auto;align-content:start}.atw-zone-team.is-empty>.atw-zone-head,.atw-zone-team.is-empty>.atw-team-foot{grid-column:1/-1;margin:0}.atw-zone-team.is-empty>.atw-teamlist{min-height:0;align-self:center;color:var(--atw-muted)}.atw-zone-team.is-empty>.atw-team-more{margin:0;align-self:center}.atw-zone-out.is-empty{display:flex;align-items:center;gap:6px 12px;flex-wrap:wrap}.atw-zone-out.is-empty>.atw-zone-head{margin:0}.atw-zone-out.is-empty .atw-outcomes{display:block}.atw-zone-out>.atw-outcomes{grid-template-columns:1fr;gap:8px}.atw-zone-out .atw-outcome{min-width:0}
.atw-zone-head{display:flex;align-items:center;gap:8px;margin-bottom:10px}
.atw-zone-head h2{font-size:14px;font-weight:650}
.atw-qlist{display:flex;flex-direction:column;gap:8px;flex:1;overflow:auto;min-height:0;overscroll-behavior:contain}
.atw-qcard{display:grid;grid-template-columns:auto minmax(0,1fr) auto;gap:6px 14px;align-items:start;border:1px solid var(--atw-line);border-radius:10px;padding:12px 14px;background:var(--atw-card);box-shadow:0 1px 2px rgba(0,0,0,.02);transition:border-color 160ms,box-shadow 160ms,transform 120ms}
.atw-qcard:hover{border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line));box-shadow:0 3px 12px rgba(0,0,0,.05)}
.atw-qcard .atw-prio{grid-row:1/span 4;margin-top:2px}
.atw-qttl{font-size:13.5px;font-weight:700;color:var(--atw-text);line-height:1.45;letter-spacing:-.1px}
.atw-qmeta{grid-column:2;font-size:11.5px;color:var(--atw-muted);margin-top:1px}
.atw-qwhy{grid-column:2;font-size:12.5px;line-height:1.55;margin-top:4px;padding:6px 10px;background:color-mix(in srgb,var(--atw-accent) 4%,var(--atw-bg));border-radius:6px;border-left:3px solid var(--atw-accent);color:var(--atw-text)}
.atw-qwhy strong{color:var(--atw-accent-text);font-weight:650}
.atw-qrel{grid-column:2;font-size:11.5px;color:var(--atw-muted);margin-top:3px}
.atw-qgo{grid-column:3;grid-row:1/span 4;display:flex;flex-direction:column;gap:6px;align-items:stretch;min-width:68px}
.atw-qgo button.atw-primary{padding:5px 12px;font-weight:650;font-size:12px;border-radius:6px;text-align:center;box-shadow:0 1px 3px rgba(37,99,235,.2)}
.atw-qgo button.atw-link{text-decoration:none!important;font-size:11.5px;text-align:center;color:var(--atw-muted)!important;padding:3px 6px;border-radius:5px}
.atw-qgo button.atw-link:hover{color:var(--atw-accent-text)!important;background:color-mix(in srgb,var(--atw-line) 25%,transparent)!important;text-decoration:none!important}
.atw-qcard.suggested{border-style:dashed}
.atw-qcard.suggested .atw-qttl{font-size:13px;font-weight:600;color:var(--atw-muted)}
.atw-qsep{display:flex;align-items:center;gap:8px;font-size:13px;color:var(--atw-muted)}
.atw-qsep::before,.atw-qsep::after{content:"";flex:1;border-top:1px dashed var(--atw-line)}
.atw-prio{display:inline-grid;place-items:center;min-width:26px;height:20px;padding:0 6px;font-size:12px;font-weight:800;border-radius:4px;border:1px solid}
.atw-prio.P0{color:#b4231f;background:#fdecea;border-color:#f0b4af}
.atw-prio.P1{color:#9a5b00;background:#fef3e0;border-color:#e8c489}
.atw-prio.P2{color:#14506e;background:#e6f1f9;border-color:#a3c6df}
.atw-prio.P3{color:#45525c;background:#eef1f4;border-color:#c0cad1}
.atw-prio.PX{color:var(--atw-muted);background:var(--atw-bg);border-color:var(--atw-line)}
.atw-teamlist{display:flex;flex-direction:column;overflow:auto;flex:1;min-height:0;overscroll-behavior:contain}
.atw-topology{margin-block:12px}.atw-topology-list{list-style:none;margin:8px 0;padding-inline-start:12px;border-inline-start:1px solid var(--atw-line)}.atw-topology-list>li{margin-block:8px;min-width:0;overflow-wrap:anywhere}.atw-topology summary{cursor:pointer}.atw-topology-heading{margin-block:8px}.atw-topology .atw-member{margin-top:6px}
.atw-view-switch{display:inline-flex;align-items:center;gap:3px;padding:3px;border-radius:8px;background:color-mix(in srgb,var(--atw-line) 24%,var(--atw-bg));border:1px solid var(--atw-line);flex-wrap:wrap}.atw-view-switch>button{min-height:26px;padding:2px 10px;font-size:12px;border-color:transparent;background:transparent;box-shadow:none;border-radius:6px;white-space:nowrap}.atw-view-switch>button[aria-pressed=true]{background:var(--atw-card);border-color:var(--atw-line);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.08)}
.atw-top-mode-switch{display:inline-flex;align-items:center;gap:2px;padding:2px;border-radius:8px;background:color-mix(in srgb,var(--atw-line) 26%,var(--atw-bg));border:1px solid var(--atw-line);flex:none}.atw-top-mode-switch>button{min-height:26px;padding:2px 11px;font-size:12.5px;font-weight:600;border-color:transparent;background:transparent;box-shadow:none;border-radius:6px;white-space:nowrap;color:var(--atw-muted)}.atw-top-mode-switch>button:hover{color:var(--atw-text)}.atw-top-mode-switch>button[aria-selected=true]{background:var(--atw-accent);color:var(--atw-accent-foreground);border-color:transparent;box-shadow:0 1px 3px color-mix(in srgb,var(--atw-accent) 35%,transparent)}
.atw-topology-page{flex:1;min-height:0;min-width:0;padding:12px 16px;display:flex;flex-direction:column;gap:10px;overflow:hidden}
.atw-xmind-bar{flex:none;display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-card)}
.atw-xmind-bar-left,.atw-xmind-bar-right,.atw-xmind-stats,.atw-xmind-zoom{display:flex;align-items:center;gap:8px;flex-wrap:wrap}
.atw-xmind-zoom>button{min-width:28px;min-height:26px;padding:0 6px;font-weight:700}
.atw-xmind-canvas{--atw-xmind-line:color-mix(in srgb,var(--atw-accent) 38%,var(--atw-line));flex:1;min-height:0;min-width:0;overflow:auto;overscroll-behavior:contain;border:1px solid var(--atw-line);border-radius:12px;padding:32px 36px;background-color:var(--atw-bg);background-image:radial-gradient(color-mix(in srgb,var(--atw-line) 95%,transparent) 1px,transparent 1px);background-size:18px 18px}
.atw-xmind-stage{display:inline-flex;min-width:100%;min-height:100%;align-items:flex-start;justify-content:center}
.atw-xmind-forest{display:flex;flex-direction:row;gap:36px;align-items:flex-start;justify-content:center;padding:8px 12px 20px}
.atw-xmind-node{display:flex;flex-direction:column;align-items:center}
.atw-xmind-card-wrap{position:relative;display:inline-flex;flex-direction:column;align-items:center;flex:none}
.atw-xmind-node.is-expanded>.atw-xmind-card-wrap::after{content:"";display:block;width:2px;height:22px;background:var(--atw-xmind-line);flex:none}
.atw-xmind-children{list-style:none;margin:0;padding:0;display:flex;flex-direction:row;align-items:flex-start;justify-content:center}
.atw-xmind-branch{position:relative;display:flex;flex-direction:column;align-items:center;padding:24px 12px 0}
.atw-xmind-branch:only-child::before{content:"";position:absolute;left:calc(50% - 1px);top:0;width:2px;height:24px;background:var(--atw-xmind-line)}
.atw-xmind-branch:first-child:not(:only-child)::before{content:"";position:absolute;left:calc(50% - 1px);right:0;top:0;height:24px;border-top:2px solid var(--atw-xmind-line);border-left:2px solid var(--atw-xmind-line);border-top-left-radius:12px;box-sizing:border-box}
.atw-xmind-branch:last-child:not(:only-child)::before{content:"";position:absolute;left:0;width:calc(50% + 1px);top:0;height:24px;border-top:2px solid var(--atw-xmind-line);border-right:2px solid var(--atw-xmind-line);border-top-right-radius:12px;box-sizing:border-box}
.atw-xmind-branch:not(:first-child):not(:last-child)::before{content:"";position:absolute;left:0;right:0;top:0;height:0;border-top:2px solid var(--atw-xmind-line)}
.atw-xmind-branch:not(:first-child):not(:last-child)::after{content:"";position:absolute;left:calc(50% - 1px);top:0;width:2px;height:24px;background:var(--atw-xmind-line)}
.atw .atw-xmind-card{--atw-branch-color:#2563eb;display:flex;flex-direction:column;gap:5px;text-align:left;min-width:215px;max-width:270px;min-height:0;padding:12px 14px;border:1px solid var(--atw-line);border-top:4px solid var(--atw-branch-color);border-radius:11px;background:var(--atw-card);box-shadow:0 2px 8px rgba(0,0,0,.05);transition:border-color 140ms,box-shadow 140ms,transform 120ms}
.atw .atw-xmind-card:hover{border-color:var(--atw-branch-color);box-shadow:0 5px 16px rgba(0,0,0,.09);transform:translateY(-1px)}
.atw .atw-xmind-card[data-selected=true]{border-color:var(--atw-branch-color);box-shadow:0 0 0 2px color-mix(in srgb,var(--atw-branch-color) 28%,transparent),0 6px 18px rgba(0,0,0,.1)}
.atw .atw-xmind-card[data-accent=station]{--atw-branch-color:#2563eb;background:color-mix(in srgb,#2563eb 7%,var(--atw-card));border-width:1.5px;border-top-width:5px;border-top-color:#2563eb;min-width:248px;padding:13px 16px}
.atw .atw-xmind-card[data-accent=commander]{--atw-branch-color:#0d9488;background:color-mix(in srgb,#0d9488 4%,var(--atw-card));border-top-color:#0d9488}
.atw .atw-xmind-card[data-accent=role-0]{--atw-branch-color:#7c3aed}
.atw .atw-xmind-card[data-accent=role-1]{--atw-branch-color:#d97706}
.atw .atw-xmind-card[data-accent=role-2]{--atw-branch-color:#059669}
.atw .atw-xmind-card[data-accent=role-3]{--atw-branch-color:#db2777}
.atw .atw-xmind-card[data-accent=role-4]{--atw-branch-color:#0284c7}
.atw .atw-xmind-card[data-accent=role-5]{--atw-branch-color:#ea580c}
.atw-xmind-card-top{display:flex;align-items:center;justify-content:space-between;gap:6px;flex-wrap:wrap}
.atw-xmind-identity{--atw-branch-color:#2563eb;display:inline-flex;align-items:center;padding:1px 8px;border-radius:999px;font-size:11.5px;font-weight:700;color:#fff;background:var(--atw-branch-color);white-space:nowrap}
.atw-xmind-identity[data-accent=station]{--atw-branch-color:#2563eb}
.atw-xmind-identity[data-accent=commander]{--atw-branch-color:#0d9488}
.atw-xmind-identity[data-accent=role-0]{--atw-branch-color:#7c3aed}
.atw-xmind-identity[data-accent=role-1]{--atw-branch-color:#d97706}
.atw-xmind-identity[data-accent=role-2]{--atw-branch-color:#059669}
.atw-xmind-identity[data-accent=role-3]{--atw-branch-color:#db2777}
.atw-xmind-identity[data-accent=role-4]{--atw-branch-color:#0284c7}
.atw-xmind-identity[data-accent=role-5]{--atw-branch-color:#ea580c}
.atw-xmind-activity{display:inline-flex;align-items:center;gap:5px;font-size:11.5px;color:var(--atw-muted);white-space:nowrap}
.atw-xmind-title{font-size:13.5px;font-weight:700;line-height:1.35;overflow-wrap:anywhere;color:var(--atw-text)}
.atw-xmind-sub{font-size:11.5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:255px}
.atw-xmind-meta{display:flex;align-items:center;gap:5px;flex-wrap:wrap;margin-top:2px}
.atw-xmind-route{max-width:190px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-xmind-task{max-width:220px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw .atw-xmind-toggle{margin-top:-11px;z-index:2;min-width:22px;height:22px;min-height:22px;line-height:1;padding:0 5px!important;border-radius:999px;font-size:11px;font-weight:700;display:inline-flex;align-items:center;justify-content:center;background:var(--atw-card);border:1.5px solid var(--atw-xmind-line);color:var(--atw-text);box-shadow:0 1px 3px rgba(0,0,0,.08)}
.atw .atw-xmind-toggle:hover{border-color:var(--atw-accent);color:var(--atw-accent-text)}
.atw-xmind-empty{margin:auto;max-width:520px;background:var(--atw-card)}
.atw-xmind-inline{min-height:280px;max-height:520px;padding:22px 26px}
.atw-xmind-inspector{flex:none;padding:10px 14px;border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-card);box-shadow:0 2px 8px rgba(0,0,0,.04)}
.atw-project-sidebar{width:272px;flex-shrink:0;border-right:1px solid var(--atw-line);padding:12px;overflow:auto;overscroll-behavior:contain;background:color-mix(in srgb,var(--atw-bg) 70%,var(--atw-card));display:flex;flex-direction:column;gap:12px}
.atw-sb-section{display:flex;flex-direction:column;gap:6px;min-width:0}
.atw-sb-section+.atw-sb-section{padding-top:10px;border-top:1px solid var(--atw-line)}
.atw-sb-head{display:flex;align-items:center;justify-content:space-between;gap:6px;padding:0 2px;min-height:24px}
.atw-sb-head-title{display:inline-flex;align-items:center;gap:6px;font-size:12px;font-weight:700;color:var(--atw-muted);letter-spacing:.2px}
.atw-sb-head>button{min-height:24px;padding:1px 8px;font-size:12px}
.atw-sb-ws-group{border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card);padding:6px;display:flex;flex-direction:column;gap:4px;min-width:0;transition:border-color 140ms,background-color 140ms}
.atw-sb-ws-group[data-active=true]{border-color:color-mix(in srgb,var(--atw-accent) 55%,var(--atw-line));background:color-mix(in srgb,var(--atw-accent) 4%,var(--atw-card));box-shadow:0 1px 4px color-mix(in srgb,var(--atw-accent) 10%,transparent)}
.atw-sb-ws-btn{width:100%;display:flex;align-items:center;justify-content:space-between;gap:6px;text-align:left;padding:5px 7px;min-height:28px;border:0;border-radius:6px;background:transparent;box-shadow:none}
.atw-sb-ws-btn:hover:not(:disabled){background:color-mix(in srgb,var(--atw-line) 28%,transparent)}
.atw-sb-ws-btn[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 11%,transparent);color:var(--atw-accent-text)}
.atw-sb-ws-btn>strong{font-size:13px;font-weight:650;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-sb-sessions{display:flex;flex-direction:column;gap:3px;margin:2px 0 2px 10px;padding-left:8px;border-left:2px solid var(--atw-line)}
.atw-sb-sess-row{display:flex;align-items:center;gap:4px;min-width:0}
.atw-sb-sess-btn{flex:1;display:flex;align-items:center;gap:6px;text-align:left;padding:4px 7px;min-height:26px;border:1px solid transparent;border-radius:6px;background:transparent;box-shadow:none;min-width:0}
.atw-sb-sess-btn:hover:not(:disabled){background:color-mix(in srgb,var(--atw-line) 24%,transparent);border-color:var(--atw-line)}
.atw-sb-sess-btn[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));border-color:color-mix(in srgb,var(--atw-accent) 35%,var(--atw-line))}
.atw-sb-jump-btn{flex:none;width:24px;min-width:24px;height:24px;min-height:24px;padding:0!important;display:inline-flex;align-items:center;justify-content:center;font-size:12px;border-radius:5px;border:1px solid transparent;background:transparent;color:var(--atw-muted);box-shadow:none}
.atw-sb-jump-btn:hover:not(:disabled){border-color:var(--atw-accent);color:var(--atw-accent-text);background:color-mix(in srgb,var(--atw-accent) 8%,var(--atw-card))}
.atw-host-sync-bar{flex:none;display:flex;align-items:center;gap:8px;flex-wrap:wrap;padding:6px 16px;font-size:12.5px;border-bottom:1px solid var(--atw-line);background:color-mix(in srgb,var(--atw-accent) 6%,var(--atw-card))}
.atw-host-sync-bar>button{min-height:24px;padding:1px 9px;font-size:12px}
.atw-sb-role{flex:none;font-size:11px;font-weight:700;padding:1px 6px;border-radius:4px;background:color-mix(in srgb,var(--atw-accent) 11%,var(--atw-card));color:var(--atw-accent-text);white-space:nowrap}
.atw-sb-sess-title{font-size:12px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-sb-mission-btn{width:100%;display:flex;flex-direction:column;gap:2px;text-align:left;padding:7px 9px;min-height:32px;border:1px solid transparent;border-radius:8px;background:var(--atw-card);box-shadow:none;overflow-wrap:anywhere}
.atw-sb-mission-btn:hover:not(:disabled){border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line))}
.atw-sb-mission-btn[aria-current=true]{background:color-mix(in srgb,var(--atw-accent) 10%,var(--atw-card));border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line))}
.atw-sb-mission-btn>strong{font-size:12.5px;font-weight:650}
.atw-sb-mission-meta{font-size:11.5px;color:var(--atw-muted)}
.atw-sb-disclosure{margin:0!important;border-radius:9px!important}
.atw-sb-disclosure>summary{font-size:12px!important;padding:6px 9px!important}
.atw-sb-disclosure-body{display:flex;flex-direction:column;gap:5px}
.atw-project-hero{flex:none;display:flex;align-items:center;justify-content:space-between;gap:12px;flex-wrap:wrap;padding-bottom:10px;margin-bottom:10px;border-bottom:1px solid var(--atw-line)}
.atw-project-hero-id{min-width:0;flex:1 1 220px}
.atw-project-hero-id h2{font-size:15px;font-weight:700;line-height:1.3}
.atw-project-hero-id .atw-project-path{font-size:11.5px;margin-top:2px}
.atw-stats.atw-stats-inline{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:0}
.atw-stats.atw-stats-inline .atw-stat{display:inline-flex;align-items:baseline;gap:5px;padding:4px 10px;border-radius:7px;background:var(--atw-bg)}
.atw-stats.atw-stats-inline .atw-stat b{font-size:14px;display:inline}
.atw-stats.atw-stats-inline .atw-stat span{font-size:11.5px}
.atw-decision-strip{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;padding:7px 12px;margin-bottom:8px}
@media(max-width:960px){.atw-project-sidebar{width:232px}}
@media(max-width:760px){.atw-project-body>.atw-project-sidebar{width:100%;height:auto;max-height:165px;border-right:0;border-bottom:1px solid var(--atw-line);flex-direction:column;padding:10px}}.atw-agents-switch-bar{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;margin-bottom:10px}.atw-task-tree-wrap{flex:1;min-height:0;overflow:auto;overscroll-behavior:contain;display:flex;flex-direction:column;gap:10px;padding-bottom:8px}.atw-tree-summary{display:flex;align-items:center;justify-content:space-between;gap:8px;flex-wrap:wrap;padding:8px 12px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card)}.atw-tree-summary-badges{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.atw-tree-list{list-style:none;margin:6px 0 0;padding-inline-start:20px;border-inline-start:2px solid var(--atw-line)}.atw-tree-list.atw-tree-roots{margin-top:0;padding-inline-start:0;border-inline-start:0}.atw-tree-item{position:relative;margin-block:8px;min-width:0}.atw-tree-list:not(.atw-tree-roots)>.atw-tree-item::before{content:"";position:absolute;left:-20px;top:18px;width:14px;border-top:2px solid var(--atw-line)}.atw-tree-row{display:flex;align-items:stretch;gap:6px;min-width:0}.atw-tree-toggle{width:24px;min-width:24px;min-height:28px;padding:0!important;flex:none;align-self:center;display:inline-flex;align-items:center;justify-content:center;font-size:11px;border-radius:6px}.atw-tree-card{flex:1;min-width:0;display:flex;flex-direction:column;gap:5px;text-align:left;padding:10px 12px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card);transition:border-color 140ms,box-shadow 140ms}.atw-tree-card:hover{border-color:var(--atw-accent);box-shadow:0 2px 8px rgba(0,0,0,.05)}.atw-tree-card[data-ready=true]{border-color:color-mix(in srgb,#14a184 55%,var(--atw-line));background:color-mix(in srgb,#14a184 5%,var(--atw-card))}.atw-tree-card[data-status=blocked]{border-color:color-mix(in srgb,#dc7950 60%,var(--atw-line))}.atw-tree-card[data-dim=true]{opacity:.58}.atw-tree-card-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}.atw-tree-title{font-weight:650;font-size:13px;overflow-wrap:anywhere;min-width:0}.atw-tree-meta{display:flex;align-items:center;gap:8px;flex-wrap:wrap;font-size:12px;color:var(--atw-muted)}.atw-tree-ref{display:inline-flex;align-items:center;gap:6px;padding:5px 10px;border:1px dashed var(--atw-line);border-radius:7px;background:var(--atw-bg);color:var(--atw-muted);font-size:12px;text-align:left}.atw-tree-ref:hover{border-color:var(--atw-accent);color:var(--atw-text)}
.atw-teamrow{display:grid;grid-template-columns:10px minmax(0,1fr) auto;gap:3px 9px;align-items:center;width:100%;text-align:left;padding:7px 10px;background:none;border:0;border-bottom:1px solid var(--atw-line);border-radius:6px;transition:background-color 140ms}
.atw-teamrow:hover{background:color-mix(in srgb,var(--atw-line) 25%,transparent)}
.atw-teamrow .atw-dot{grid-column:1;grid-row:1/span 2}
.atw-teamnm{grid-column:2;grid-row:1;font-size:13px;font-weight:600;display:flex;gap:6px;align-items:baseline;min-width:0}
.atw-teamrow .atw-cb{grid-column:3;grid-row:1/span 2}
.atw-teamtk{grid-column:2;grid-row:2;font-size:13px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-team-foot{margin-top:auto;padding-top:10px;border-top:1px solid var(--atw-line);font-size:13px;color:var(--atw-muted)}
.atw-cb{display:inline-flex;align-items:center;font-size:12px;font-weight:600;line-height:1.7;padding:1px 8px;border-radius:999px;border:1px solid var(--atw-line);background:var(--atw-bg);color:var(--atw-muted);white-space:nowrap}
.atw-cb.info{color:#14506e;background:#e6f1f9;border-color:#a3c6df}
.atw-cb.ok{color:#0b6b3a;background:#e5f6ec;border-color:#8ec9a6}
.atw-cb.err{color:#9c1c1c;background:#fdeaea;border-color:#ecaaaa}
.atw-cb.neutral{color:#45525c;background:#eef1f4;border-color:#c0cad1}
.atw-cb.unknown{color:#45525c;background:#eef1f4;border-color:#c0cad1;border-style:dashed}
.atw-outcomes{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.atw-outcome{display:flex;gap:9px;align-items:flex-start;text-align:left;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-card);padding:10px 12px;min-width:0}
.atw-oic{font-size:14px;font-weight:800;line-height:1.4;flex:0 0 auto}
.atw-outcome.ok .atw-oic{color:#0b6b3a}
.atw-outcome.err .atw-oic{color:#9c1c1c}
.atw-outcome.unknown .atw-oic{color:var(--atw-muted)}
.atw-progress-panel{border:1px solid var(--atw-line);border-radius:12px;background:var(--atw-card);padding:12px 14px;margin-bottom:12px;display:flex;flex-direction:column;gap:10px;min-width:0}
.atw-progress-head{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0}
.atw-progress-head h2{margin:0;font-size:14px;font-weight:700}
.atw-progress-track{height:7px;border-radius:999px;background:color-mix(in srgb,var(--atw-line) 55%,var(--atw-bg));overflow:hidden;flex:1 1 140px;min-width:100px}
.atw-progress-fill{height:100%;border-radius:999px;background:var(--atw-accent);transition:width 180ms ease}
.atw-progress-projects{display:flex;gap:8px;flex-wrap:wrap}
.atw-progress-proj{display:inline-flex;align-items:center;gap:6px;padding:4px 9px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg);font-size:12px;min-width:0}
.atw-progress-rows{display:flex;flex-direction:column;gap:6px;max-height:210px;overflow:auto;overscroll-behavior:contain}
.atw-progress-row{display:grid;grid-template-columns:auto minmax(0,1.2fr) minmax(0,.9fr) minmax(0,1.6fr) auto;gap:8px;align-items:center;padding:7px 10px;border:1px solid var(--atw-line);border-radius:8px;background:var(--atw-bg);font-size:12.5px;min-width:0}
.atw-progress-row-title{font-weight:600;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0;display:inline-flex;align-items:center;gap:6px}
.atw-progress-row-who{display:inline-flex;align-items:center;gap:5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-progress-row-sum{color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;min-width:0}
.atw-stage-pill{display:inline-flex;align-items:center;gap:4px;padding:1px 7px;border-radius:999px;font-size:11px;font-weight:600;color:#14506e;background:#e6f1f9;border:1px solid #b5d2e6;flex:0 0 auto;white-space:nowrap}
.atw-progress-live{font-size:11px;color:var(--atw-accent-text);background:color-mix(in srgb,var(--atw-accent) 10%,transparent);padding:1px 6px;border-radius:6px;flex:0 0 auto}
.atw-card-progress{margin:6px 0 0;font-size:12px;line-height:1.45;color:var(--atw-muted);display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.atw-progress-timeline{display:flex;flex-direction:column;gap:8px;margin-top:6px}
.atw-progress-entry{border-left:2px solid var(--atw-accent);padding:4px 0 4px 10px;font-size:12.5px}
.atw-board-progress{display:flex;align-items:center;gap:10px;flex-wrap:wrap;padding:8px 12px;margin-bottom:8px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-card);font-size:12.5px}
.atw-batch-stepper{display:flex;align-items:center;gap:6px;flex-wrap:wrap;margin:8px 0}
.atw-batch-step{display:inline-flex;align-items:center;gap:5px;padding:2px 8px;border-radius:999px;border:1px solid var(--atw-line);font-size:11.5px;color:var(--atw-muted);background:var(--atw-bg)}
.atw-batch-step-dot{width:7px;height:7px;border-radius:50%;background:var(--atw-line);display:inline-block}
.atw-batch-step[data-state=done]{color:#0b6b3a;border-color:#8ec9a6;background:#e5f6ec}.atw-batch-step[data-state=done] .atw-batch-step-dot{background:#12805c}
.atw-batch-step[data-state=active]{color:#14506e;border-color:#a3c6df;background:#e6f1f9;font-weight:600}.atw-batch-step[data-state=active] .atw-batch-step-dot{background:#14506e}
.atw-batch-step[data-state=warn]{color:#9c1c1c;border-color:#ecaaaa;background:#fdeaea;font-weight:600}.atw-batch-step[data-state=warn] .atw-batch-step-dot{background:#9c1c1c}
.atw-decision-digest{border:1px solid var(--atw-line);border-radius:10px;background:var(--atw-bg);padding:10px 12px;margin:10px 0;display:flex;flex-direction:column;gap:6px;min-width:0}
.atw-digest-preview{margin:4px 0 6px;font-size:12.5px;line-height:1.5;color:var(--atw-text);display:-webkit-box;-webkit-line-clamp:3;-webkit-box-orient:vertical;overflow:hidden;overflow-wrap:anywhere}
.atw-digest-full{max-height:240px;overflow:auto;white-space:pre-wrap;overflow-wrap:anywhere;margin-top:6px}
.atw-session-group-head{margin:12px 0 6px;font-size:12.5px;font-weight:700;color:var(--atw-muted);display:flex;align-items:center;gap:6px}
@media(max-width:860px){.atw-progress-row{grid-template-columns:auto minmax(0,1fr) auto}.atw-progress-row-who,.atw-progress-row-sum{display:none}}
.atw-ot{display:block;font-size:12px;font-weight:600;line-height:1.45}
.atw-od{display:block;font-size:13px;color:var(--atw-muted);margin-top:2px;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-modal-overlay{position:absolute;inset:0;background:#0f111552;z-index:40;display:flex;align-items:center;justify-content:center;padding:24px}
.atw-project-dialog{position:fixed;inset:0;width:100vw;height:100vh;height:100dvh;max-width:none;max-height:none;margin:0;padding:24px;border:0;box-sizing:border-box;background:transparent;color:inherit;display:flex;align-items:center;justify-content:center;overflow:hidden}.atw-project-dialog::backdrop{background:#0f111552}.atw-project-dialog:not([open]){display:none}
.atw-modal{background:var(--atw-card);border:1px solid var(--atw-line);border-radius:16px;width:880px;max-width:100%;max-height:100%;display:flex;flex-direction:column;box-shadow:var(--atw-shadow)}
.atw-modal.w1080{width:1080px}.atw-modal.w1440{width:1440px}.atw-modal-workspace{height:100%}
.atw-modal.w640{width:640px}
.atw-dispatch-summary{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:10px 20px;margin:12px 0 18px}.atw-dispatch-summary>div{min-width:0;padding:8px 0;border-bottom:1px solid var(--atw-line)}.atw-dispatch-summary dt{font-size:12px;color:var(--atw-muted);margin-bottom:4px}.atw-dispatch-summary dd{margin:0;white-space:pre-wrap;overflow-wrap:anywhere}.atw-dispatch-summary>p{grid-column:1/-1}.atw-dispatch-dimensions{grid-template-columns:repeat(2,minmax(0,1fr));gap:10px}.atw-dispatch-dimensions>p{padding:10px;margin:0}.atw-dispatch-body{border:1px solid var(--atw-line);background:var(--atw-bg);border-radius:8px;padding:12px;max-height:300px;overflow:auto}@media(max-width:620px){.atw-dispatch-summary,.atw-dispatch-dimensions{grid-template-columns:1fr}}
.atw-modal.w880{width:880px}.atw-modal-heading{flex:1;min-width:0}.atw-modal-heading p{margin:3px 0 0;font-size:12px;color:var(--atw-muted)}.atw-modal-actions{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-modal-tools-tabs{flex:none;padding:8px 16px 0;border-bottom:1px solid var(--atw-line);background:var(--atw-card)}.atw-modal-tools-tabs .atw-tabs{margin:0;border:0;padding:0}.atw-icon-button{width:32px;height:32px;min-width:32px;padding:0!important;display:inline-flex;align-items:center;justify-content:center;flex:none;border-radius:8px}.atw-icon-button svg{width:16px;height:16px;pointer-events:none}.atw-guide{padding-left:22px;display:grid;gap:18px}.atw-guide li p{margin:4px 0 8px;color:var(--atw-muted)}.atw-workspace-details>button{justify-self:start}.atw-workspace-details>details:last-of-type{margin-top:12px;padding-top:12px;border-top:1px solid var(--atw-line)}.atw-identity-card{margin:12px 0}.atw-identity-card h4{margin:10px 0 4px}.atw-identity-card .atw-actions{margin-top:8px}.atw-mission-nav{display:flex;gap:4px;align-items:center;flex-wrap:wrap}.atw-mission-nav button.atw-link{text-decoration:none!important;font-weight:600;font-size:12px;color:var(--atw-accent-text)!important;padding:4px 9px;border-radius:6px;border:1px solid transparent!important;background:transparent!important;transition:all 140ms}.atw-mission-nav button.atw-link:hover{color:var(--atw-accent)!important;background:color-mix(in srgb,var(--atw-accent) 10%,transparent)!important;border-color:color-mix(in srgb,var(--atw-accent) 26%,transparent)!important;text-decoration:none!important}.atw-mission-nav button.atw-link:focus-visible{outline:2px solid color-mix(in srgb,var(--atw-accent) 55%,transparent);outline-offset:1px}.atw-mission-read{display:flex;gap:8px;align-items:center;flex-wrap:wrap;border-left:1px solid var(--atw-line);padding-left:12px}
.atw-modal-head{display:flex;align-items:center;gap:10px;padding:10px 16px;border-bottom:1px solid var(--atw-line);flex-wrap:wrap;background:var(--atw-card)}
.atw-modal-head h3{font-size:14px;font-weight:700}
.atw-modal-body{padding:24px;overflow:auto;min-height:0;min-width:0}
.atw-modal-foot{margin:0;padding:8px 16px 10px;border-top:1px solid var(--atw-line);font-size:13px;color:var(--atw-muted);background:var(--atw-card)}
.atw-pgrid{display:grid;grid-template-columns:repeat(3,minmax(0,1fr));gap:14px}
.atw-pcell{display:flex;flex-direction:column;gap:4px;align-items:flex-start;text-align:left;border:1px solid var(--atw-line);border-radius:8px;padding:11px 12px;background:var(--atw-card);min-width:0}
.atw-pcell[aria-current]{border-color:var(--atw-accent);background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}
.atw-portfolio-toolbar{display:flex;align-items:center;flex-wrap:wrap;gap:8px;margin-bottom:12px}.atw-portfolio-toolbar>input{flex:1 1 230px}.atw-portfolio-toolbar>h3{flex:1}.atw-commander-line{display:flex;align-items:center;flex-wrap:wrap;gap:8px;padding:12px 0;border-bottom:1px solid var(--atw-line);overflow-wrap:anywhere}.atw-commander-line>div{flex:1 1 190px;min-width:0}.atw-commander-line+.atw-portfolio-toolbar{margin-top:16px}.atw-status-chip{color:var(--atw-muted)}.atw-status-chip[data-state=ready]{color:var(--atw-accent-text);border-color:color-mix(in srgb,var(--atw-accent) 40%,var(--atw-line));background:color-mix(in srgb,var(--atw-accent) 9%,var(--atw-card))}.atw-status-chip[data-state=inactive]{color:var(--atw-muted);border-color:var(--atw-line);background:color-mix(in srgb,var(--atw-muted) 7%,var(--atw-card))}.atw-status-chip[data-state=unknown]{border-style:dashed;color:var(--atw-muted)}.atw-status-link .atw-status-chip{display:inline-block}.atw-pcell .atw-row{max-width:100%;flex-wrap:wrap}.atw-pcell>span{max-width:100%}
.atw-bulk-wrap{display:flex;flex-direction:column;gap:14px;min-width:0;margin-bottom:0}.atw-bulk-intro{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.atw-bulk-stats{display:flex;align-items:center;gap:6px;flex-wrap:wrap}.atw-bulk-card{border:1px solid var(--atw-line);border-radius:10px;padding:14px 16px;background:var(--atw-card);display:flex;flex-direction:column;gap:12px;min-width:0}.atw-bulk-card-head{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap}.atw-bulk-card-head h4{margin:0;font-size:13.5px;font-weight:700}.atw-bulk-toolbar{display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-bulk-toolbar>input{flex:1 1 200px;min-width:150px}.atw-bulk-filters{display:inline-flex;gap:4px;flex-wrap:wrap;padding:3px;border-radius:8px;background:color-mix(in srgb,var(--atw-line) 24%,var(--atw-bg));border:1px solid var(--atw-line)}.atw-bulk-filters>button{min-height:26px;padding:2px 9px;font-size:12px;border-color:transparent;background:transparent;box-shadow:none;border-radius:6px}.atw-bulk-filters>button[aria-pressed=true]{background:var(--atw-card);border-color:var(--atw-line);font-weight:650;box-shadow:0 1px 2px rgba(0,0,0,.08)}.atw-bulk-quick{display:flex;align-items:center;justify-content:space-between;gap:10px;flex-wrap:wrap;font-size:12.5px}.atw-bulk-quick-actions{display:inline-flex;align-items:center;gap:10px;flex-wrap:wrap}.atw-bulk-grid{display:grid;grid-template-columns:repeat(auto-fill,minmax(min(100%,265px),1fr));gap:10px;max-height:290px;overflow:auto;padding:2px;overscroll-behavior:contain}.atw-bulk-item{display:grid;grid-template-columns:auto minmax(0,1fr);align-items:start;column-gap:10px;row-gap:5px;min-width:0;padding:10px 12px;border:1px solid var(--atw-line);border-radius:9px;background:var(--atw-bg);cursor:pointer;transition:border-color 140ms,background-color 140ms,box-shadow 140ms}.atw-bulk-item:hover{border-color:color-mix(in srgb,var(--atw-accent) 45%,var(--atw-line));background:var(--atw-card)}.atw-bulk-item[data-selected=true]{border-color:var(--atw-accent);background:color-mix(in srgb,var(--atw-accent) 7%,var(--atw-card));box-shadow:0 1px 4px color-mix(in srgb,var(--atw-accent) 14%,transparent)}.atw-bulk-item-head{display:flex;align-items:center;gap:6px;flex-wrap:wrap;min-width:0}.atw-bulk-item-title{font-weight:650;font-size:13px;overflow-wrap:anywhere;min-width:0}.atw-bulk-item-path{grid-column:2;font-family:ui-monospace,SFMono-Regular,Consolas,monospace;font-size:11.5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap;max-width:100%}.atw-bulk-item-badges{grid-column:2;display:flex;align-items:center;gap:5px;flex-wrap:wrap;min-width:0}.atw-bulk-ops{display:grid;grid-template-columns:minmax(220px,.8fr) minmax(0,1.4fr);gap:12px;align-items:stretch}.atw-bulk-panel{border:1px solid var(--atw-line);border-radius:10px;padding:14px 16px;background:var(--atw-card);display:flex;flex-direction:column;gap:10px;min-width:0}.atw-bulk-panel h4{margin:0;font-size:13.5px;font-weight:700}.atw-bulk-panel-foot{margin-top:auto;padding-top:6px;display:flex;align-items:center;gap:8px;flex-wrap:wrap}.atw-bulk-models{display:grid;grid-template-columns:repeat(auto-fit,minmax(160px,1fr));gap:10px;align-items:end}.atw-bulk-models .atw-field{margin-bottom:0;gap:4px}.atw-bulk-notice{margin:0;padding:8px 10px;border-radius:7px;font-size:12.5px;background:color-mix(in srgb,#d3a13f 12%,var(--atw-bg));border:1px solid color-mix(in srgb,#d3a13f 45%,var(--atw-line));color:var(--atw-text)}@media(max-width:820px){.atw-bulk-ops{grid-template-columns:1fr}}
.atw-archive{flex:1;min-height:0;overflow:auto;padding:16px 22px}
.atw-archive-tools{margin-bottom:14px}
.atw-archive-tools input{flex:0 0 320px}
.atw-archive-sec{position:sticky;top:0;background:var(--atw-bg);padding:8px 0;margin:18px 0 10px;border-bottom:1px solid var(--atw-line);font-size:15px}
@media (max-width:1100px){.atw-pgrid{grid-template-columns:1fr}}
@container cockpit-layout (max-width:800px){.atw-cockpit{grid-template-columns:minmax(0,1fr);grid-template-areas:'queue' 'team' 'outcomes';grid-template-rows:minmax(0,1fr) minmax(72px,.28fr) minmax(56px,.22fr)}.atw-cockpit.has-empty-team{grid-template-rows:minmax(0,1fr) auto minmax(56px,.22fr)}.atw-cockpit.has-empty-outcomes{grid-template-rows:minmax(0,1fr) minmax(72px,.28fr) auto}.atw-cockpit.has-empty-team.has-empty-outcomes{grid-template-rows:minmax(0,1fr) auto auto}.atw-zone-team.is-empty{display:flex;flex-direction:column;gap:4px}.atw-zone-team.is-empty>.atw-teamlist{align-self:stretch}.atw-zone-team.is-empty>.atw-team-more{align-self:flex-start}.atw-zone-out.is-empty{gap:4px 10px}.atw-zone-out.is-empty>.atw-zone-head{gap:6px}.atw-zone-team.is-empty>.atw-team-foot{font-size:12px}.atw-zone-out>.atw-outcomes{grid-template-columns:1fr}}

.atw :focus-visible{outline:2px solid var(--atw-accent-text);outline-offset:3px}.atw button{min-height:32px}.atw .atw-link{min-height:28px}
.atw-mission{gap:8px}.atw-mission-context{display:flex;align-items:center;gap:8px;flex-wrap:wrap;min-width:0;flex:1 0 100%}.atw-mission-actions{display:flex;gap:8px;align-items:center;flex-wrap:wrap}.atw-mission-secondary{display:flex;gap:6px 12px;align-items:center;flex-wrap:wrap;justify-content:flex-start;flex:1 1 560px;min-width:0;font-size:12px}.atw-mission-path{max-width:180px;font-size:12px}.atw-mission select{max-width:230px;min-width:0}.atw-scope{font-size:13px;color:var(--atw-muted)}
.atw-queue-toggle{flex:none;align-self:flex-start;margin-top:8px}.atw-qcard{padding:9px 10px;gap:4px 10px;flex:none;border-radius:9px}.atw-qwhy{display:-webkit-box;-webkit-line-clamp:2;-webkit-box-orient:vertical;overflow:hidden;margin:0}.atw-qrel{margin:0}.atw-zone-head{flex-wrap:wrap}.atw-teamnm{overflow:hidden;white-space:nowrap;text-overflow:ellipsis}.atw-team-foot{font-size:12px}.atw-team-more{margin-top:8px;align-self:flex-start}.atw-identity-grid{display:grid;grid-template-columns:repeat(2,minmax(0,1fr));gap:12px}.atw-identity-grid>*{min-width:0}.atw-modal-body pre{white-space:pre-wrap;overflow-wrap:anywhere}.atw-modal-overlay{position:fixed;padding:24px}.atw-modal-head,.atw-modal-foot{flex-shrink:0}.atw-modal-body{overscroll-behavior:contain}@media(max-height:650px){.atw-project-body .atw-main{overflow:auto;display:block;padding:8px 12px}.atw-project-body .atw-main>[role=tabpanel].atw-task-panel{overflow:visible;display:block}.atw-project-body .atw-title{margin-bottom:5px}.atw-project-body .atw-title p{max-height:20px}.atw-task-panel>.atw-banner{max-height:90px;margin-bottom:4px}.atw-task-panel>.atw-filters{margin-bottom:4px}.atw-task-panel>.atw-board{height:auto;min-height:240px}.atw-project-body>.atw-sidebar{max-height:60px}.atw-project-body .atw-stats{grid-template-columns:repeat(5,minmax(0,1fr));gap:4px;margin-bottom:5px}.atw-project-body .atw-stat{padding:3px 5px}.atw-project-body .atw-stat b{font-size:15px}.atw-project-body .atw-tabs{margin-bottom:5px}}.atw-modal-head h3{overflow-wrap:anywhere;min-width:0}.atw-modal label input,.atw-modal label select,.atw-modal label textarea{max-width:100%;box-sizing:border-box}
.atw-teamlist .atw-teamrow:nth-child(n+9){display:none}
.atw-draft-editor{min-width:0}.atw-draft-editor[data-highlight="adopted"],.atw-draft-editor[data-highlight="undone"]{animation:atw-draft-adopt 1.8s ease-out}.atw-draft-diff{max-height:320px;overflow:auto;overscroll-behavior:contain}.atw-draft-diff-row{display:grid;grid-template-columns:minmax(100px,.5fr) minmax(0,1fr) minmax(0,1fr);gap:8px;padding:8px 0;border-bottom:1px solid var(--atw-border,#ccd4dc)}.atw-draft-diff-row p{white-space:pre-wrap;overflow-wrap:anywhere;margin:0}.atw-draft-old{background:#fce8e6;color:#7b2621}.atw-draft-new{background:#e5f4ea;color:#19552b}.atw-draft-editor details{margin:8px 0}.atw-draft-editor pre{white-space:pre-wrap;overflow-wrap:anywhere}.atw-draft-editor textarea{min-height:80px}.atw-draft-editor [role="alert"]{overflow-wrap:anywhere}@keyframes atw-draft-adopt{from{outline:3px solid #a96a13;background:#fff2cb}to{outline:0 solid transparent}}@media(prefers-reduced-motion:reduce){.atw-draft-editor{animation:none!important}}@media(max-width:760px){.atw-draft-diff-row{grid-template-columns:minmax(0,1fr)}.atw-draft-diff-row strong{overflow-wrap:anywhere}}
@media (min-width:1101px) and (max-width:1300px){.atw-teamlist .atw-teamrow:nth-child(n+7){display:none}.atw-qwhy{-webkit-line-clamp:1}.atw-qcard{font-size:12px}.atw-mission-path{max-width:140px}}
@media (max-width:1100px){.atw-zone{min-height:0}.atw-qlist{min-height:0}.atw-mission{padding:10px 16px}.atw-mission-context{flex-basis:100%}.atw-mission-actions{flex:0 1 auto}.atw-mission-secondary{flex-basis:420px}.atw-identity-grid{grid-template-columns:1fr}.atw-modal-overlay{padding:16px}.atw-project-dialog{padding:16px}.atw-modal{max-height:calc(100dvh - 32px)}.atw-cockpit-wrap{padding:12px 16px}}
.atw-mission-context{flex:1 1 460px}.atw-mission-context>.atw-mission-proj{max-width:min(240px,100%)}.atw-mission-secondary{flex:1 0 100%;justify-content:space-between;border-top:1px solid var(--atw-line);padding-top:6px}.atw-mission-read{border:0;padding:0}.atw-pgrid{grid-template-columns:repeat(auto-fit,minmax(min(235px,100%),1fr));gap:10px;margin-top:12px}
@media(max-height:650px){
@container cockpit-layout (max-width:800px){.atw-cockpit{display:flex;flex-direction:column;overflow:auto;overscroll-behavior:contain;gap:8px}.atw-zone-queue{flex:0 0 240px;min-height:240px;overflow:auto}.atw-zone-team,.atw-zone-team.is-empty{flex:0 0 110px;min-height:0;max-height:110px;overflow:auto}.atw-zone-out,.atw-zone-out.is-empty{flex:0 0 90px;min-height:0;max-height:90px;overflow:auto}.atw-cockpit.has-empty-team.has-empty-outcomes>.atw-zone-out{align-self:stretch}}
}
@supports (background:color-mix(in srgb,white 80%,transparent)){.atw,.dsh-agt{--atw-bg:color-mix(in srgb,var(--atw-accent) 6%,var(--dsw-alias-bg-layer-1,#f3f4f7));--atw-accent-text:color-mix(in srgb,var(--atw-accent) 55%,var(--atw-text));--atw-material-color:color-mix(in srgb,var(--atw-accent) 4%,var(--atw-card));--atw-material:color-mix(in srgb,var(--atw-material-color) 82%,transparent)}}
@supports (background:color-mix(in srgb,white 80%,transparent)) and ((backdrop-filter:blur(1px)) or (-webkit-backdrop-filter:blur(1px))){.atw-header,.atw-sidebar,.atw-mission,.atw-modal{background:var(--atw-material);-webkit-backdrop-filter:saturate(145%) blur(18px);backdrop-filter:saturate(145%) blur(18px)}.atw-modal .atw-sidebar{backdrop-filter:none;-webkit-backdrop-filter:none}.atw-modal-head,.atw-modal-foot{background:transparent}.atw-modal-body{background:var(--atw-card);background:var(--atw-material-strong)}}
@media(prefers-color-scheme:dark){.atw:not([data-theme="light"]),.dsh-agt:not([data-theme="light"]){--atw-text:var(--dsw-alias-label-primary,#f2f3f5);--atw-muted:var(--dsw-alias-label-secondary,#b5b8c0);--atw-bg:var(--dsw-alias-bg-layer-1,#202124);--atw-card:var(--dsw-alias-bg-layer-2,#2b2d31);--atw-line:var(--dsw-alias-border-l2,rgba(255,255,255,.16))}}
@supports (background:color-mix(in srgb,white 80%,transparent)){@media(prefers-color-scheme:dark){.atw:not([data-theme="light"]),.dsh-agt:not([data-theme="light"]){--atw-bg:color-mix(in srgb,var(--atw-accent) 6%,var(--dsw-alias-bg-layer-1,#202124))}}}
@media(prefers-reduced-transparency:reduce),(prefers-contrast:more){.atw-header,.atw-sidebar,.atw-mission,.atw-modal,.atw-modal-head,.atw-modal-foot,.atw-modal-body{background:var(--atw-card);-webkit-backdrop-filter:none;backdrop-filter:none}}
@media(forced-colors:active){.atw,.dsh-agt{--atw-control-text:ButtonText;--atw-text:CanvasText;--atw-muted:CanvasText;--atw-bg:Canvas;--atw-card:Canvas;--atw-line:CanvasText;--atw-accent:Highlight;--atw-accent-foreground:HighlightText;--atw-accent-text:Highlight}.atw,.atw-header,.atw-sidebar,.atw-mission,.atw-modal,.atw-modal-head,.atw-modal-foot,.atw-modal-body{background:Canvas;backdrop-filter:none;box-shadow:none}.atw-tabs{background:Canvas}.atw-tab[aria-selected=true]{background:ButtonFace;color:ButtonText;outline:1px solid Highlight}.atw :focus-visible,.dsh-agt :focus-visible{outline:2px solid Highlight}}
@media(prefers-reduced-motion:reduce){:is(.atw,.dsh-agt) :is(button,input,textarea,select),.atw *, .dsh-agt *{scroll-behavior:auto;transition:none}}
`

function buildClient(React) {
  const h = React.createElement
  const { useState, useEffect, useRef, useCallback } = React
  const {DraftAssistant,RolePromptForm}=createDraftWorkbench(React,{api,draftApi,createDraftEditor,reduceDraftEditor})
  const { TaskDispatch, DispatchRecord, DispatchTracking, DispatchModal } = createDispatchWorkbench(React,{api,collaborationApi,renderSessionPicker,DraftAssistant,recordDraftOperation})
  const {OrgBindings,ProjectCommanders}=createOrgBindingWorkbench(React,{api,collaborationApi})
  const { XMindBranchTree, TopologyPage } = createTopologyPanel(React, { buildIdentifiedOrgTree, activityLabel, date })
  // A single broken pane must never take the whole workbench down: the host turns an
  // uncaught render error into 「工作台加载失败」 and the operator loses every other panel.
  // Test harnesses build this bundle with a minimal React shim that has no Component base.
  // Fall back to a passthrough class so the module still evaluates; the real host always
  // supplies Component and gets the error boundary behaviour.
  const PaneBase = React.Component || class { constructor(props){this.props=props||{};this.state={}} render(){return this.props.children} }
  class SafePane extends PaneBase {
    constructor(props){super(props);this.state={error:''}}
    static getDerivedStateFromError(error){return {error:String(error&&error.message||error||'未知错误')}}
    componentDidCatch(error){try{console.warn('[dsh-agent-team] pane failure',error&&error.stack||error)}catch{}}
    render(){
      if(!this.state.error)return this.props.children
      return h('section',{className:'atw-banner atw-error',role:'alert'},
        h('p',null,'这块面板渲染失败：'+this.state.error),
        h('p',{className:'atw-muted'},'其余功能仍可用。请把上面这句话原样发给开发定位。'),
        this.props.onRetry?h('button',{type:'button',onClick:()=>this.setState({error:''})},'重试渲染'):null)
    }
  }
  function useModalFocus(open,onClose,busy=false) {
    const shell=useRef(null),opener=useRef(null),yielded=useRef(false),state=useRef({open,onClose,busy});state.current={open,onClose,busy}
    const ref=useCallback(node=>{shell.current=node},[])
    useEffect(()=>{
      if(!open)return
      yielded.current=false
      opener.current=globalThis.document?.activeElement
      shell.current?.focus({preventScroll:true})
      const contain=event=>{
        if(yielded.current)return
        const dialogs=[...globalThis.document.querySelectorAll('[role="dialog"],dialog:modal')].filter(el=>el.getClientRects().length)
        if(dialogs.at(-1)===shell.current&&!shell.current.contains(event.target))shell.current.focus({preventScroll:true})
      }
      globalThis.document?.addEventListener('focusin',contain)
      globalThis.document?.addEventListener('keydown',onKeyDown)
      return()=>{globalThis.document?.removeEventListener('focusin',contain);globalThis.document?.removeEventListener('keydown',onKeyDown);if(!yielded.current&&opener.current?.isConnected)opener.current.focus({preventScroll:true})}
    },[open])
    function onKeyDown(event){
      const dialogs=[...globalThis.document.querySelectorAll('[role="dialog"],dialog:modal')].filter(el=>el.getClientRects().length)
      if(event.defaultPrevented||yielded.current||!state.current.open||dialogs.at(-1)!==shell.current)return
      if(event.key==='Escape'&&!state.current.busy){event.preventDefault();event.stopPropagation();state.current.onClose()}
      if(event.key==='Tab'){
        const controls=[...shell.current.querySelectorAll('button,input,select,textarea,a[href],summary,[tabindex="0"]')].filter(el=>!el.disabled&&el.getClientRects().length&&!el.closest('[hidden],[inert]'))
        const first=controls[0],last=controls.at(-1),active=globalThis.document.activeElement
        if(!first){event.preventDefault();shell.current.focus()}
        else if(event.shiftKey&&(active===first||active===shell.current)){event.preventDefault();last.focus()}
        else if(!event.shiftKey&&(active===last||active===shell.current)){event.preventDefault();first.focus()}
      }
    }
    return {ref,onKeyDown,yieldFocus:()=>{yielded.current=true},resumeFocus:()=>{yielded.current=false}}
  }
  function useNativeDialog(open,onClose,busy=false) {
    const element=useRef(null),state=useRef({onClose,busy})
    state.current={onClose,busy}
    const ref=useCallback(node=>{element.current=node},[])
    // A native <dialog> in the top layer paints a viewport-sized ::backdrop. When the
    // panel that owns the dialog is hidden — an ancestor with display:none collapses
    // the dialog to nothing — that backdrop still swallows every click on the page
    // while no dialog is visible at all. So the top layer is only kept while the
    // dialog really has a box, and it is dropped again as soon as that box vanishes.
    const hasBox=dialog=>!!dialog.getClientRects?.().length
    useEffect(()=>{
      if(!open)return
      const dialog=element.current
      if(!dialog||typeof dialog.showModal!=='function')return
      const cancel=event=>{event.preventDefault();if(!state.current.busy)state.current.onClose()}
      const backdrop=event=>{if(event.target===dialog&&!state.current.busy)state.current.onClose()}
      const leaveTopLayer=()=>{if(dialog.open&&!hasBox(dialog))dialog.close()}
      if(!dialog.open){dialog.showModal();leaveTopLayer()}
      dialog.addEventListener('cancel',cancel)
      dialog.addEventListener('click',backdrop)
      const observer=typeof ResizeObserver==='function'?new ResizeObserver(leaveTopLayer):null
      observer?.observe(dialog)
      return()=>{observer?.disconnect();dialog.removeEventListener('cancel',cancel);dialog.removeEventListener('click',backdrop);if(dialog.open)dialog.close()}
    },[open])
    return {ref, close: () => { if (element.current?.open) element.current.close() },
      reopen: () => { const dialog=element.current;if(dialog?.isConnected&&!dialog.open){dialog.showModal?.();if(dialog.open&&!hasBox(dialog))dialog.close()} }}
  }
  // The stylesheet is attached to document.head independently of panel visibility.
  // Detached modal boundaries also carry dsh-agt so scoped controls and tokens
  // remain styled without relying on a particular outer workbench wrapper.
  // The token keeps a second mount from duplicating the sheet.
  const STYLE_ID = 'dsh-agent-team:panels'
  // Call-chain presentation (BU-02): foldable entries, single-line summaries,
  // truncation with an explicit expand control, and a bounded height for the
  // tool output <pre> so a 2910-char result can no longer become an 816px block.
  const CHAIN_CSS = `
.atw-limitations{margin:8px 0;padding-left:18px;min-width:0}
.atw-limitations li{margin:4px 0;overflow-wrap:anywhere}
.atw-chain{display:flex;flex-direction:column;gap:6px;min-width:0;max-width:100%}
.atw-chain>.atw-chain-entry,.atw-chain>.atw-chain-group{min-width:0;max-width:100%;border-left:3px solid var(--atw-accent);background:var(--atw-card);border-radius:0 7px 7px 0;padding:8px 12px}
.atw-chain-error{border-left-color:#c0392b}
.atw-chain-summary{display:flex;flex-direction:column;align-items:stretch;gap:2px;min-width:0;max-width:100%;cursor:pointer}
.atw-chain-head{display:flex;align-items:baseline;flex-wrap:nowrap;gap:6px;min-width:0;width:100%;max-width:100%}
.atw-chain-head>strong{flex:0 1 auto;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-chain-head>.atw-mini-badge{flex:0 0 auto}
.atw-chain-index{flex:0 0 auto;color:var(--atw-muted);font-size:12px;font-variant-numeric:tabular-nums}
.atw-chain-dur{flex:0 0 auto;font-size:12px}
.atw-chain-time{flex:0 1 96px;min-width:0;max-width:100%;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px}
.atw-chain-preview{display:block;width:100%;max-width:100%;min-width:0;overflow:hidden;text-overflow:ellipsis;white-space:nowrap;font-size:12px;color:var(--atw-muted)}
.atw-chain-body{min-width:0;padding-top:8px}
.atw-chain-body>p{margin:4px 0}
.atw-chain-args{margin:6px 0;min-width:0}
.atw-chain-args>summary,.atw-long>summary{cursor:pointer;font-size:12.5px;color:var(--atw-muted);overflow:hidden;text-overflow:ellipsis;white-space:nowrap}
.atw-chain-text{min-width:0}
.atw-chain-cut{margin:4px 0 0;font-size:12px}
.atw-member .atw-chain pre,.atw-recent-events .atw-chain pre,.atw-modal .atw-chain pre{max-height:240px;overflow:auto;overscroll-behavior:contain;white-space:pre-wrap;overflow-wrap:anywhere}
.atw-modal-body pre{max-height:320px;overflow:auto;overscroll-behavior:contain}
.atw-chain-clip{margin:4px 0}
.atw-chain-group-body{display:flex;flex-direction:column;gap:6px}
.atw-chain-group-body .atw-chain-entry{background:color-mix(in srgb,var(--atw-card) 88%,var(--atw-bg))}
.atw-event{min-width:0}
@media(max-width:760px){.atw-chain-time{display:none}.atw-chain-summary>strong{max-width:55%}}
`
  function ensureStyles() {
    if (typeof document === 'undefined' || !document.head) return
    let node = document.getElementById(STYLE_ID)
    if (!node) {
      node = document.createElement('style')
      node.id = STYLE_ID
      document.head.appendChild(node)
    }
    node.textContent = [CSS, SHELL_CSS, COCKPIT_CSS, MODEL_CSS, MANAGER_CSS, CHAIN_CSS].join('\n')
  }  function useStore(store) {
    const [snapshot, setSnapshot] = useState(() => store?.getSnapshot?.() || EMPTY_LIST)
    useEffect(() => {
      const update = () => setSnapshot(store?.getSnapshot?.() || EMPTY_LIST)
      update()
      return store?.subscribe?.(update)
    }, [store])
    return snapshot
  }
  function HealthDimensions({ project }) {
    const dimensions = array(project.health?.dimensions || project.health)
    return h('details', null, h('summary', null, `健康维度 · ${dimensions.length || '未知'}${project.error ? ' · 数据已过期' : ''}`),
      ...dimensions.map((dimension, index) => h('div', { key: dimension.key || index, className: 'atw-session-row' }, h('strong', null, `${dimension.label || dimension.key || '维度'} · ${{ attention: '需关注', observed: '已观察', unknown: '未知' }[dimension.status] || '未知'}`), h('p', null, asText(dimension.reason) || '未提供判断依据'), h('p', { className: 'atw-muted' }, `来源：${asText(dimension.source) || '未知'}`))),
      !dimensions.length ? h('p', { className: 'atw-muted' }, '服务尚未提供健康维度，不计算健康分数。') : null)
  }
  // —— 工具调用链（BU-02）：tool/call 与 tool/result 按调用配对、相邻同名调用合并、
  //    默认折叠、长参数与长输出分别折叠、长文本截断后给出展开入口。 ——
  // observe 端已给出 recentGroups；旧 payload 或概览路径没有该字段时，前端用同一规则
  // 现场分组，保证两个渲染点的条目数一致。
  const CHAIN_TEXT_LIMIT = 600
  const chainMs = (from, to) => {
    const a = typeof from === 'number' ? from : Date.parse(from ?? '')
    const b = typeof to === 'number' ? to : Date.parse(to ?? '')
    return Number.isFinite(a) && Number.isFinite(b) && b >= a ? b - a : null
  }
  const chainDuration = ms => !Number.isFinite(ms) ? '' : ms < 1000 ? `${Math.round(ms)}ms` : `${(ms / 1000).toFixed(ms < 10000 ? 1 : 0)}s`
  const chainPreview = (value, limit = 90) => {
    const line = asText(value).replace(/\s+/g, ' ').trim()
    return line.length > limit ? `${line.slice(0, limit)}…` : line
  }
  const chainStatus = item => item.pending ? { label: '调用中', state: 'unknown' } : item.error ? { label: '失败', state: 'blocked' } : { label: '完成', state: 'ready' }
  function groupChainItems(items) {
    const groups = []
    for (const item of array(items)) {
      const runnable = item.kind === 'tool' || item.kind === 'tool-result'
      const last = groups[groups.length - 1]
      if (runnable && last && last.kind === 'tool-run' && last.name === (item.name ?? null)) { last.items.push(item); last.count += 1; continue }
      if (runnable && last && (last.kind === 'tool' || last.kind === 'tool-result') && last.name === (item.name ?? null)) {
        groups[groups.length - 1] = { kind: 'tool-run', key: `run-${item.name ?? 'tool'}-${last.seq ?? last.key}`, name: item.name ?? null, count: 2, items: [last, item] }
        continue
      }
      groups.push(item)
    }
    return groups
  }
  function chainFromRecent(events) {
    const items = []; const byId = new Map()
    array(events).slice(-12).forEach((event, index) => {
      const base = { seq: event.seq ?? null, time: event.time ?? null }
      const text = asText(event.text ?? '')
      const error = Boolean(event.error)
      if (event.type === 'tool/call') {
        const item = { kind: 'tool', key: `tool-${event.toolId ?? 'x'}-${event.seq ?? index}`, name: event.toolName ?? null, id: event.toolId ?? null, ...base,
          argsText: asText(event.args ?? ''), argsChars: 0, argsTruncated: false, text: '', chars: 0, truncated: false, error, pending: true, duration: null }
        if (event.toolId != null) byId.set(event.toolId, item)
        items.push(item); return
      }
      if (event.type === 'tool/result') {
        const paired = event.toolId != null ? byId.get(event.toolId) : null
        if (paired && paired.pending) {
          paired.text = text; paired.chars = text.length; paired.error = error; paired.pending = false
          paired.duration = chainMs(paired.time, event.time); return
        }
        items.push({ kind: 'tool-result', key: `res-${event.toolId ?? 'x'}-${event.seq ?? index}`, name: event.toolName ?? null, id: event.toolId ?? null, ...base,
          argsText: '', argsChars: 0, argsTruncated: false, text, chars: text.length, truncated: false, error, pending: false, duration: null }); return
      }
      items.push({ kind: 'event', key: `evt-${event.seq ?? index}-${index}`, type: event.type || '事件', ...base,
        argsText: '', argsChars: 0, argsTruncated: false, text, chars: text.length, truncated: false, error, pending: false, duration: null })
    })
    return groupChainItems(items)
  }
  function chainGroups(events, groups) {
    const provided = array(groups)
    if (provided.length) return provided.map((entry, index) => entry && typeof entry === 'object'
      ? { ...entry, key: entry.key ?? `grp-${entry.seq ?? index}-${index}` }
      : { kind: 'event', key: `grp-${index}`, type: '事件', text: asText(entry), truncated: false, chars: 0, pending: false, duration: null })
    return chainFromRecent(events)
  }
  // Text that is truncated by the data layer says so; text that is only long is
  // clipped here and expands in place. Neither path hides content silently.
  function ChainText({ text, truncated, chars }) {
    const value = asText(text)
    if (!value) return h('p', { className: 'atw-muted' }, '无文本内容')
    const clip = !truncated && value.length > CHAIN_TEXT_LIMIT
    return h('div', { className: 'atw-chain-text' },
      h('pre', { className: 'atw-chain-clip' }, clip ? `${value.slice(0, CHAIN_TEXT_LIMIT)}…` : value),
      clip ? h('details', { className: 'atw-long' }, h('summary', null, `展开全部（共 ${value.length} 字）`), h('pre', null, value)) : null,
      truncated ? h('p', { className: 'atw-muted atw-chain-cut' }, `内容过长：数据层仅保留最近 2000 字（原始 ${chars || '未知'} 字），头部已截断，无法展开。`) : null)
  }
  function ChainEntry({ item, order }) {
    const isTool = item.kind === 'tool' || item.kind === 'tool-result'
    const status = chainStatus(item)
    const duration = isTool ? chainDuration(item.duration) : ''
    const preview = chainPreview(item.text || item.argsText || '') || (isTool ? '等待输出' : '无文本内容')
    return h('details', { className: `atw-chain-entry atw-event${item.error ? ' atw-chain-error' : ''}`, key: item.key, 'data-kind': item.kind },
      h('summary', { className: 'atw-chain-summary' },
        h('span', { className: 'atw-chain-head' },
          h('span', { className: 'atw-chain-index' }, String(order)),
          h('strong', null, isTool ? item.name || '工具' : item.type || '事件'),
          isTool ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': status.state }, status.label) : null,
          duration ? h('span', { className: 'atw-muted atw-chain-dur' }, duration) : null,
          h('span', { className: 'atw-muted atw-chain-time' }, date(item.time))),
        h('span', { className: 'atw-chain-preview', title: preview }, preview)),
      h('div', { className: 'atw-chain-body' },
        isTool && item.id ? h('p', { className: 'atw-id atw-muted' }, `调用：${item.id}`) : null,
        isTool && item.argsText ? h('details', { className: 'atw-chain-args' },
          h('summary', null, `工具参数（${item.argsChars || item.argsText.length} 字）· 展开`),
          h('pre', null, item.argsText),
          item.argsTruncated ? h('p', { className: 'atw-muted atw-chain-cut' }, '参数过长：仅保留前 2000 字。') : null) : null,
        h('p', { className: 'atw-muted' }, isTool ? '输出' : '内容'),
        ChainText({ text: item.text, truncated: item.truncated, chars: item.chars }),
        asText(item.text).includes('\uFFFD') ? h('p', { className: 'atw-muted atw-chain-cut' }, '原始输出含非 UTF-8 的替换字符（\\uFFFD），无法还原。') : null))
  }
  function ChainGroup({ group, start }) {
    const items = array(group.items)
    const failed = items.filter(item => item.error).length
    const preview = chainPreview(items.map(item => item.text || item.argsText || '').filter(Boolean).join(' · ')) || '相邻同类调用'
    return h('details', { className: 'atw-chain-group atw-event', key: group.key, 'data-kind': 'tool-run', 'data-count': items.length },
      h('summary', { className: 'atw-chain-summary' },
        h('span', { className: 'atw-chain-head' },
          h('span', { className: 'atw-chain-index' }, `${start}–${start + Math.max(items.length, 1) - 1}`),
          h('strong', null, `${group.name || '工具'} ×${items.length}`),
          failed ? h('span', { className: 'atw-mini-badge atw-danger' }, `失败 ${failed}`) : h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, '全部完成'),
          h('span', { className: 'atw-muted atw-chain-time' }, items[0] ? `${date(items[0].time)} 起` : '暂无时间')),
        h('span', { className: 'atw-chain-preview', title: preview }, preview)),
      h('div', { className: 'atw-chain-body atw-chain-group-body' },
        ...items.map((item, index) => h(ChainEntry, { item, order: start + index, key: item.key ?? `run-item-${start + index}` }))))
  }
  function EventChain({ events, groups, emptyText = '暂无可用的最近事件。' }) {
    const list = chainGroups(events, groups)
    if (!list.length) return h('p', { className: 'atw-muted' }, emptyText)
    let order = 0
    return h('div', { className: 'atw-chain', 'data-chain-entries': list.length },
      ...list.map((entry, index) => {
        if (entry && entry.kind === 'tool-run') {
          const start = order + 1; order += array(entry.items).length || 1
          return h(ChainGroup, { group: entry, start, key: entry.key ?? `run-${start}` })
        }
        order += 1
        return h(ChainEntry, { item: entry, order, key: entry?.key ?? `entry-${order}-${index}` })
      }))
  }
  // Progressive-disclosure helper: strips internal protocol headers and extracts
  // explicitly marked report sections (【结论】【阻塞】【证据】) when present, without
  // ever inventing text. Falls back to a clean clipped preview of the real text.
  function decisionDigest(raw, limit = 160) {
    const original = typeof raw === 'string' ? raw.trim() : ''
    if (!original) return { summary: '', conclusion: '', blocker: '', evidence: '', cleaned: '', truncated: false }
    let cleaned = original
    if (cleaned.startsWith('[[DSH-AGENT-TEAM-IDENTITY]]')) {
      const sepIdx = cleaned.indexOf('\n---\n')
      if (sepIdx !== -1) cleaned = cleaned.slice(sepIdx + 5).trim()
    } else if (cleaned.startsWith('[[DSH-AGENT-TEAM-RESULT]]')) {
      const marker = '下游最终回复摘要：'
      const idx = cleaned.indexOf(marker)
      if (idx !== -1) cleaned = cleaned.slice(idx + marker.length).trim()
    }
    const grab = pattern => {
      const match = cleaned.match(pattern)
      return match && match[1] ? match[1].trim().replace(/\s+/g, ' ') : ''
    }
    const conclusion = grab(/【结论】\s*[:：]?\s*([^\n]+)/)
    const blocker = grab(/【阻塞(?:\/决策)?】\s*[:：]?\s*([^\n]+)/)
    const evidence = grab(/【证据(?:路径)?】\s*[:：]?\s*([^\n]+)/)
    let summary = conclusion
    if (!summary) {
      const flat = cleaned.replace(/\r/g, '').split('\n').map(l => l.trim()).filter(Boolean).join(' ')
      summary = flat.length > limit ? `${flat.slice(0, limit)}…` : flat
    } else if (summary.length > limit) {
      summary = `${summary.slice(0, limit)}…`
    }
    const truncated = cleaned.length > limit || original.length > limit || (Boolean(conclusion) && cleaned.length > conclusion.length + 20)
    return { summary, conclusion, blocker, evidence, cleaned, truncated }
  }
  const { QuickActionCenter, BatchModelSwitchModal } = createRecoveryCenterPanel(React, {
    collaborationApi,
    array,
    date,
    requestId,
    slotName,
    sessionName,
    activityLabel,
    uiFailure,
    decisionDigest,
  })
  function ExecutionDetail({ row, onClose, onProject }) {
    if (!row) return null
    const execution = row.execution || {}, tool = execution.latestTool
    const phase = { tool_calling: '调用工具', working: '执行中', idle: '空闲', unknown: '未知' }[execution.phase] || '未知'
    const limitations = [...new Set(array(execution.limitations).map(asText).filter(Boolean))]
    const recentEvents = array(row.recent).slice(-12)
    const toolArgs = tool && tool.args != null ? asText(tool.args) : ''
    const digest = decisionDigest(row.lastText, 200)
    const hasBlocker = Boolean(digest.blocker && !/^无[。.]?$/.test(digest.blocker))
    return h('section', { className: 'atw-manager-pane', 'aria-label': '执行详情', style: { marginBottom: 16 } },
      h('div', { className: 'atw-row' }, h('h3', { className: 'atw-spacer' }, `执行详情 · ${sessionName(row)}`), closeControl(onClose)),
      row.stale ? h('p', { role: 'status', className: 'atw-danger' }, '此项目数据已过期。') : null,
      h('div', { className: 'atw-decision-digest', 'aria-label': '决策摘要' },
        h('div', { className: 'atw-row' },
          h('strong', null, '决策摘要'),
          h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': execution.phase === 'tool_calling' || execution.phase === 'working' ? 'ready' : 'inactive' }, phase),
          hasBlocker ? h('span', { className: 'atw-mini-badge atw-danger' }, '存在阻塞') : null,
          h('span', { className: 'atw-muted', style: { fontSize: 12 } }, `轮次开始：${execution.turnStartedAt ? date(execution.turnStartedAt) : '未知'}`)),
        h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12 } }, `执行阶段：${phase} · 来源：${asText(execution.source) || '未知'} · 当前任务：${asText(execution.task) || '未知（无任务关联）'} · Run：${asText(execution.runId) || '未知（无 Run 关联）'}`),
        digest.summary ? h('p', { className: 'atw-digest-preview', style: { margin: 0 } }, digest.conclusion ? `结论：${digest.conclusion}` : digest.summary) : h('p', { className: 'atw-muted', style: { margin: 0 } }, '暂无最新回复摘要。'),
        hasBlocker ? h('p', { className: 'atw-danger', style: { margin: 0, fontSize: 12.5 } }, `阻塞 / 待决策：${digest.blocker}`) : null,
        digest.evidence ? h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12 } }, `证据：${digest.evidence}`) : null,
        digest.truncated ? h('details', { className: 'atw-disclosure' },
          h('summary', null, `展开最新回复全文（${digest.cleaned.length} 字）`),
          h('pre', { className: 'atw-digest-full' }, digest.cleaned)) : null),
      h('h3', null, '最近工具'),
      // One summary line; long arguments live in their own folded block instead of
      // being stringified into the same pre as the metadata.
      tool ? h('div', { className: 'atw-chain-tool' },
        h('p', null, `工具：${asText(tool.name) || '未知'} · 调用：${asText(tool.id) || '未知'} · 时间：${date(tool.time)}${tool.error ? ' · 失败' : ''}`),
        toolArgs ? h('details', { className: 'atw-chain-args' }, h('summary', null, `最近工具参数（${toolArgs.length} 字）· 展开`), h('pre', null, toolArgs)) : null)
        : h('p', { className: 'atw-muted' }, '未提供最近工具调用。'),
      limitations.length ? h('ul', { className: 'atw-limitations' },
        ...limitations.map((text, index) => h('li', { className: 'atw-muted', key: `lim-${index}` }, text))) : null,
      h('details', { className: 'atw-disclosure', style: { marginTop: 10 } },
        h('summary', null, `过程事件与工具调用链（${recentEvents.length} 条原始事件 · 默认折叠，排障时展开）`),
        h('p', { className: 'atw-muted', style: { margin: '6px 0' } }, `会话来源：${row.origin || '未知'} · 事件来源以服务字段为准；未提供 token、Git 或测试数据。`),
        h('div', { className: 'atw-recent-events' },
          h(EventChain, { events: recentEvents, groups: row.recentGroups, emptyText: '暂无可用的最近事件。' }))),
      onProject ? h('button', { type: 'button', style: { marginTop: 10 }, onClick: () => onProject(row.workspaceId, { sessionId: row.id }) }, '进入项目观察') : null)
  }
  function closeControl(onClose,busy=false) {
    return h('button',{type:'button',className:'atw-icon-button','aria-label':'关闭',title:'关闭',disabled:busy,onClick:onClose},h('svg',{viewBox:'0 0 24 24',fill:'none',stroke:'currentColor',strokeWidth:1.8,'aria-hidden':true},h('path',{d:'M6 6l12 12M18 6L6 18',strokeLinecap:'round'})))
  }
  function Modal({ title, width='w880', height='natural', scope, onClose, foot, children, busy=false }) {
    // Stable identity: an inline ref would re-run focus() on every render (the
    // 5s sync re-renders), stealing the caret from whatever input is typing.
    const focus = useModalFocus(true,onClose,busy)
    return h('div', { className: 'atw-modal-overlay', onClick: e => { if (e.target === e.currentTarget&&!busy) onClose() } },
      h('section', { className: `atw-modal dsh-agt ${width} ${height==='workspace'?'atw-modal-workspace':''}`, role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex: -1, ...focus },
        h('div', { className: 'atw-modal-head' }, h('div',{className:'atw-modal-heading'},h('h3', null, title),scope?h('p',null,scope):null),closeControl(onClose,busy)),
        h('div', { className: 'atw-modal-body' }, children),
        foot ? h('p', { className: 'atw-modal-foot' }, foot) : null))
  }
  function OperationGuide({scope,onClose,onWorkspace,onBind,onDispatch,onTasks,canBind=true,canDispatch=true,reason=''}) {
    const go=action=>()=>{onClose();action?.()}
    const step=(title,text,label,action,disabled=false)=>h('li',null,h('strong',null,title),h('p',null,text),label?h('button',{type:'button',onClick:go(action),disabled},label):null,disabled&&reason?h('p',null,reason):null)
    return h(Modal,{title:'操作指引',width:'w880',scope,onClose},h('ol',{className:'atw-guide'},
      step('选择工作区','先选择已注册工作区并查看状态。只读查看不会初始化目录。','查看工作区状态',onWorkspace,!onWorkspace),
      step('确认是否启用','需要写入任务账本时，在工作区状态页显式预检并确认启用。遇到旧请求，先按原请求 ID 查证。'),
      step('核对会话与角色','使用已有根会话，或明确选择模型新建普通会话，再单独绑定项目指挥或全局唯一总指挥。创建会话与绑定角色分别确认。','创建/绑定指挥',onBind,!canBind),
      step('准备下发内容','依次选择目标、填写正文、核对确认与回执。AI 采用只填入本地表单；任务身份关联可选，发送仍需人工确认。','下发任务',onDispatch,!canDispatch),
      step('核查执行与验收','分别查看登记、投递、执行、技术审核与用户验收。accepted 仅代表已接收；unknown 只查原请求号，不自动重发。','任务看板',onTasks,!onTasks)))
  }
  function WorkspaceDetails({workspaceId,workspaces,onEnabled}) {
    const storageKey='dsh-agent-team.enable.v1:'+workspaceId
    const [snapshot,setSnapshot]=useState(null),[error,setError]=useState(''),[ack,setAck]=useState(false),[busy,setBusy]=useState(false),[pending,setPending]=useState(()=>{try{const value=JSON.parse(globalThis.localStorage?.getItem('dsh-agent-team.enable.v1:'+workspaceId)||'null');return value===null?null:value?.action==='workspace-enable'&&value.workspaceId===workspaceId&&typeof value.requestId==='string'&&value.requestId&&value.confirmed===true?value:{corrupt:true}}catch{return {corrupt:true}}}),[notice,setNotice]=useState('')
    const [preview,setPreview]=useState(null),[choices,setChoices]=useState({}),[previewBusy,setPreviewBusy]=useState(false)
    const [disableAck,setDisableAck]=useState(false),[disableBusy,setDisableBusy]=useState(false)
    const [resetAck,setResetAck]=useState(false),[resetName,setResetName]=useState(''),[resetBusy,setResetBusy]=useState(false),[resetResult,setResetResult]=useState(null)
    const flight=useRef(false),alive=useRef(true),previewFlight=useRef(false),scope=useRef(workspaceId),previewTicket=useRef(0),disableFlight=useRef(false),resetFlight=useRef(false)
    scope.current=workspaceId
    useEffect(()=>{alive.current=true;setPreview(null);setAck(false);setDisableAck(false);read();return()=>{alive.current=false}},[workspaceId])
    // Authorization derives from the preview RESULT (fingerprint + candidate set),
    // never from a render-time epoch. Several checks inside one preview therefore
    // stay valid, and only a NEW successful preview result replaces the key.
    const authorizationKey=preview?.authorizationKey||null
    async function inspect(){
      if(flight.current||previewFlight.current)return
      const target=workspaceId;previewFlight.current=true;setPreviewBusy(true);setError('')
      try{
        const next=await api({action:'workspace-migration-preview',workspaceId:target,...(pending&&!pending.corrupt?{enableRequestId:pending.requestId}:{})}),registration=next.identityRegistration
        if(next.workspace?.workspaceId!==target||next.readOnly!==true||next.dryRun!==true||typeof registration?.fingerprint!=='string'||!registration.fingerprint||!Array.isArray(registration.candidates))throw Error('预检范围或身份登记契约不完整，停止启用')
        const slugs=registration.candidates.map(row=>row?.legacySlug)
        if(slugs.some(slug=>typeof slug!=='string'||!slug.trim())||new Set(slugs).size!==slugs.length)throw Error('预检候选目录缺失或重复，停止启用')
        if(alive.current&&scope.current===target)setPreview({...next,authorizationKey:registration.fingerprint+':'+JSON.stringify(slugs)+':'+String(++previewTicket.current)})
      }catch(error){if(alive.current&&scope.current===target)setError('只读预检失败：'+uiFailure(error)+'；本次未产生新的预检结果，上一次预检与用户输入保留（只有一次成功的新预检才会使旧授权失效）。')}
      finally{previewFlight.current=false;if(alive.current&&scope.current===target)setPreviewBusy(false)}
    }
    async function read(){try{const next=await api({action:'workspace-status',workspaceId});if(next.workspace?.workspaceId!==workspaceId)throw Error('工作区状态范围不符');if(alive.current){setSnapshot(next);setError('')}}catch(error){if(alive.current){setSnapshot(null);setError(uiFailure(error))}}}
    async function copy(value){try{await globalThis.navigator.clipboard.writeText(String(value));setNotice('已复制')}catch(error){setError('复制失败：'+error.message)}}
    const registration=preview?.identityRegistration,candidates=registration?.candidates||[],fingerprint=registration?.fingerprint
    const allHandled=!!preview&&candidates.every(row=>choices[row.legacySlug]===authorizationKey)
    // Preview display is de-duplicated by legacySlug: one reason / one pending row
    // per directory, folded under a single "本次不处理 (N 个)" list.
    const oneReason=value=>{const list=Array.isArray(value)?value:[value];const first=list.find(item=>item!==undefined&&item!==null&&String(item).trim());const text=first===undefined?'需人工确认':String(typeof first==='string'?first:asText(first));const line=text.split('\n')[0];return line.length>140?line.slice(0,140)+'…':line}
    const pendingSeen=new Set(),pendingRows=[]
    for(const row of preview?.importPreview?.stopped||[]){
      const slug=typeof row?.legacySlug==='string'?row.legacySlug:'',key=slug||('stopped:'+asText(row))
      if(pendingSeen.has(key))continue
      pendingSeen.add(key)
      pendingRows.push({key:'step-'+key,title:slug?'projects/'+slug:'待处理目录',reason:oneReason(row?.issues)})
    }
    for(const row of preview?.conflicts||[]){
      const slug=typeof row?.slug==='string'&&row.slug?row.slug:'',key=slug||('conflict:'+asText(row?.kind||'')+':'+asText(row?.rel||''))
      if(pendingSeen.has(key))continue
      pendingSeen.add(key)
      pendingRows.push({key:'conflict-'+key,title:slug?'projects/'+slug:asText(row?.rel||row?.kind||'预检冲突'),reason:oneReason(row?.message||row?.kind||row)})
    }
    const pendingDecision=pending?.identityDecision,recovery=preview?.recovery
    const exactPayload=(a,b)=>{const normalize=value=>Array.isArray(value)?value.map(normalize):value&&typeof value==='object'?Object.fromEntries(Object.keys(value).sort().map(key=>[key,normalize(value[key])])):value;return JSON.stringify(normalize(a))===JSON.stringify(normalize(b))}
    const sameRecoveryScope=!!pending&&recovery?.readOnly===true&&recovery.workspaceId===workspaceId&&recovery.requestId===pending.requestId
    const trustedRecovery=sameRecoveryScope&&typeof recovery.payloadHash==='string'&&exactPayload(recovery.payload,pending)
    const verifiedAbsent=sameRecoveryScope&&recovery.found===false&&recovery.absenceVerified===true
    const safeReplay=trustedRecovery&&recovery.safeReplay===true&&recovery.identityCommitted===true
    // A saved request that already carries an identityDecision still has to be
    // abandonable: when the preview drifted, the old authorization can never be
    // replayed and the panel would otherwise offer no way forward at all.
    const canEndLegacy=(trustedRecovery||verifiedAbsent)&&!safeReplay&&recovery.canEndLegacyIntent===true
    function endLegacyIntent(){if(!canEndLegacy||flight.current||previewFlight.current)return;try{globalThis.localStorage.removeItem(storageKey);if(globalThis.localStorage.getItem(storageKey)!==null)throw Error('旧意图未能结束');setPending(null);setPreview(null);setChoices({});setAck(false);setNotice('已显式结束本地旧意图；服务端原检查点保留。请重新只读预检，确认后使用新请求号。')}catch(error){setError(uiFailure(error))}}
    const pendingIssue=pending&&pending.workspaceId!==workspaceId&&!pending.corrupt?'工作区已切换，原请求属于其他工作区；请重新打开此工作区面板，不发送原请求。':pending?.corrupt?'原启用请求记录损坏，停止新写入；请保留原记录核查。':pending&&!pendingDecision&&!safeReplay&&!canEndLegacy?'旧 pending 请求缺少身份授权，不能给原请求号补入新 payload；原记录已保留。请由管理者核查原请求检查点，确认未执行或完成恢复后再处理，不能自动换号重试。':pending&&pendingDecision&&(!Array.isArray(pendingDecision.newProjectSlugs)||typeof pendingDecision.fingerprint!=='string')?'原启用请求身份授权损坏；保留记录并停止提交。':pending&&pendingDecision&&preview&&!safeReplay&&(pendingDecision.fingerprint!==fingerprint||JSON.stringify([...pendingDecision.newProjectSlugs].sort())!==JSON.stringify(candidates.map(row=>row.legacySlug).sort()))?'预检已漂移，原请求授权不再匹配。保留原请求和用户输入；禁止沿用旧授权或换 payload 重试，请核查检查点后安全恢复。':''
    const ws=snapshot?.workspace,identity=snapshot?.identity||workspaces.find(w=>w.id===workspaceId)?.identity
    const canEnable=ack&&(pending?(safeReplay||!!pendingDecision&&allHandled):allHandled)&&!pendingIssue&&ws?.workspaceId===workspaceId&&preview?.workspace?.workspaceId===workspaceId&&(ws?.initialized===false||safeReplay)&&ws.registered===true&&ws.authorized===true&&ws.writable===true&&!Object.values(snapshot?.reasons||{}).includes('PYTHON_UNAVAILABLE')
    async function enable(event){event.preventDefault();if(!canEnable||flight.current||previewFlight.current)return;flight.current=true;setBusy(true);setError('');try{
      const body=pending||{action:'workspace-enable',workspaceId,requestId:requestId(),confirmed:true,identityDecision:{fingerprint,newProjectSlugs:candidates.map(row=>row.legacySlug)}},encoded=JSON.stringify(body)
      if(!globalThis.localStorage?.setItem)throw Error('无法保存启用请求，请恢复本地存储')
      globalThis.localStorage.setItem(storageKey,encoded);if(globalThis.localStorage.getItem(storageKey)!==encoded)throw Error('启用请求无法持久保存');setPending(body)
      const result=await api(body);if(alive.current){setNotice((result.replayed?'已回放原启用请求':'启用操作已返回，请重新检测四态')+(result.checkpoint?' · 检查点：'+asText(result.checkpoint):''));setAck(false);setPreview(null);await read();onEnabled?.()}
    }catch(error){if(alive.current){setPreview(null);setAck(false);setError(uiFailure(error)+(error.detail?' · 检查点：'+asText(error.detail):'')+'；原请求号与完整 payload 保留，用户输入保留但旧授权失效，必须重新只读预检。')}}finally{flight.current=false;if(alive.current)setBusy(false)}}
    const canDisable=disableAck===true&&ws?.workspaceId===workspaceId&&ws?.initialized===true
    async function disableCollab(event){
      event.preventDefault()
      if(!canDisable||flight.current||previewFlight.current||disableFlight.current||resetFlight.current)return
      disableFlight.current=true;setDisableBusy(true);setError('');setNotice('')
      const target=workspaceId
      try{
        const result=await api({action:'workspace-disable',workspaceId:target,confirmed:true})
        if(result?.workspace?.workspaceId!==target)throw Error('关闭协作结果范围不符')
        try{globalThis.localStorage?.removeItem?.(storageKey)}catch{/* best effort */}
        if(alive.current){
          setPending(null);setPreview(null);setChoices({});setAck(false);setDisableAck(false)
          setNotice(result.notice||'已关闭该工作区的团队协作；项目账本与历史数据原位保留，可随时重新启用。')
          await read();onEnabled?.()
        }
      }catch(error){if(alive.current)setError('关闭协作失败：'+uiFailure(error))}
      finally{disableFlight.current=false;if(alive.current)setDisableBusy(false)}
    }
    // Reset (A 方案): plugin state ONLY. `projects/*` task content is never moved;
    // the server records each moved item with bytes/sha256 in a backup directory.
    const canReset=resetAck===true&&resetName.trim().length>0&&ws?.workspaceId===workspaceId
    async function resetState(event){
      event.preventDefault()
      if(!canReset||flight.current||previewFlight.current||resetFlight.current)return
      resetFlight.current=true;setResetBusy(true);setError('');setNotice('');setResetResult(null)
      const target=workspaceId
      let succeeded=false,failure=''
      try{
        const result=await api({action:'workspace-reset-plugin-state',workspaceId:target,confirmName:resetName.trim(),requestId:requestId()})
        if(result?.workspaceId!==target)throw Error('重置结果范围不符')
        if(result?.ok!==true)throw Error('服务端未确认重置成功')
        let remaining=null
        try{globalThis.localStorage?.removeItem?.(storageKey);remaining=globalThis.localStorage?.getItem?.(storageKey)??null}catch{remaining='unavailable'}
        if(remaining!==null)throw Error('本地启用请求未能清空；已停止，请在浏览器控制台检查 localStorage')
        setPending(null);setPreview(null);setChoices({});setAck(false);setResetAck(false);setResetName('')
        setResetResult({backupPath:result.backupPath||result.backupDir||'',backupDir:result.backupDir||'',moved:Array.isArray(result.moved)?result.moved.length:0,replayed:result.replayed===true})
        setNotice((result.replayed?'已回放同一重置请求，未重复移动。':'已重置本工作区插件状态。')+(result.backupPath?'备份：'+asText(result.backupPath):''))
        succeeded=true
      }catch(error){failure=uiFailure(error)+'；重试请使用新的请求号，原备份与回执路径已在错误信息中给出并保留。'}
      finally{resetFlight.current=false;if(alive.current)setResetBusy(false);await read();if(alive.current&&failure)setError(failure);if(succeeded)onEnabled?.()}
    }
    return h('section',{className:'atw-workspace-details','aria-label':'工作区状态与身份'},h('p',null,'工作区 · '+(workspaces.find(w=>w.id===workspaceId)?.title||workspaceId)),h('details',{className:'atw-disclosure'},h('summary',null,'工作区身份与目录'),h('p',{className:'atw-id'},'workspaceId：'+workspaceId),h('button',{type:'button',onClick:()=>copy(workspaceId)},'复制工作区 ID'),
      h('p',{className:'atw-id'},'规范根路径：'+(ws?.canonicalRoot||'未知')),ws?.canonicalRoot?h('button',{type:'button',onClick:()=>copy(ws.canonicalRoot)},'复制规范根路径'):null,
      h('p',{className:'atw-id'},'项目身份：'+(identity?.projectId||'身份未知（历史记录）')),identity?.projectId?h('button',{type:'button',onClick:()=>copy(identity.projectId)},'复制项目身份'):h('p',null,uiReason(identity?.unknownReason||'IDENTITY_UNKNOWN'))),
      h('div',{className:'atw-summary-grid'},...Object.entries({registered:'已注册',authorized:'已授权',writable:'可写',initialized:'已启用'}).map(([key,label])=>h('p',{key},label+'：'+(typeof ws?.[key]==='boolean'&&!(key==='initialized'&&ws.markerError)?(ws[key]?'是':'否'):'未知')))),
      ws?.markerError?h('p',{role:'alert'},'启用记录无法读取，请核查工作区状态。'):null,
      ws?.initialized===true?h('form',{className:'atw-form-section',onSubmit:disableCollab},
        h('h3',null,'关闭团队协作'),
        h('p',{className:'atw-muted'},'关闭后将移除本工作区的协作启用标记，不再出现在已启用切换列表与拓扑图中；projects/* 任务账本、绑定记录与历史数据原位保留，可随时重新启用。若要中止正在运行的会话，请在 DSH 对话中手动停止。'),
        h('label',null,h('input',{type:'checkbox',name:'disable-ack',checked:disableAck,disabled:busy||disableBusy||resetBusy,onChange:e=>setDisableAck(e.target.checked)}),'我确认关闭此工作区的团队协作（保留账本与历史）'),
        h('button',{type:'submit',name:'disable-submit',disabled:busy||disableBusy||resetBusy||!canDisable},disableBusy?'正在关闭…':'确认关闭团队协作')):null,
      h('h3',null,'能力与原因'),h('div',{className:'atw-summary-grid'},...Object.entries(snapshot?.capabilities||{}).map(([key,value])=>h('p',{key},({sessionCreate:'创建会话',roleBind:'角色绑定',ledgerRead:'读取任务账本',ledgerWrite:'写入任务账本',taskDispatch:'任务下发',aiDraft:'AI 草稿'}[key]||key)+'：'+(value?'可用':'不可用')+(snapshot.reasons?.[key]?' · '+uiReason(snapshot.reasons[key]):'')))),
      h('button',{type:'button',disabled:busy||resetBusy,onClick:read},'重新检测工作区'),
      // The enable form is a WRITE surface, so it must disappear the moment the
      // workspace reports enabled: keeping it mounted because a local request journal
      // still exists made a finished enable look unfinished ("启用团队协作" + a
      // permanently disabled 「原请求不可重试」 button). The retained journal is still
      // reported, just without offering a second enable.
      ws?.initialized===true&&pending&&!pending.corrupt?h('p',{className:'atw-status-note'},'本地仍保存着一条启用请求记录（'+pending.requestId+'）；当前工作区已处于启用状态，本次不再重放。该记录仅用于对账。'):null,
      ws?.initialized!==true&&(ws?.workspaceId===workspaceId&&ws?.initialized===false||!!pending&&!pending.corrupt)?h('form',{onSubmit:enable},h('h3',null,'启用团队协作'),h('p',null,'先只读预检目录与身份原因，再逐项确认将新增的项目身份。启用保留已有文件，不移动目录、不自动创建或下发任务。'),
        h('button',{type:'button',disabled:busy||previewBusy,onClick:inspect},previewBusy?'只读预检中…':'只读预检身份登记'),
        preview?h('section',{className:'atw-identity-preview','aria-label':'身份登记预检'},h('strong',null,`身份登记预检 · ${candidates.length} 个待确认项目`),
          candidates.length?h('div',{className:'atw-identity-list','aria-label':'可勾选的新项目身份'},...candidates.map(row=>h('div',{className:'atw-identity-choice',key:row.legacySlug},h('label',null,h('input',{type:'checkbox',name:'candidate-'+row.legacySlug,checked:!!choices[row.legacySlug],disabled:busy||previewBusy,onChange:e=>setChoices(old=>({...old,[row.legacySlug]:e.target.checked?authorizationKey:false}))}),'确认登记 projects/'+row.legacySlug),h('p',null,'将新增身份：'+asText(row.projectId||row.proposedProjectId||('新项目 · '+row.legacySlug))),h('p',{className:'atw-muted'},'原因：'+oneReason(row.reason||row.issues||'缺少项目身份，需显式登记')),h('details',null,h('summary',null,'查看完整原因'),h('pre',null,asText(row.reason&&row.issues?{reason:row.reason,issues:row.issues}:row.issues||row.reason||'缺少项目身份，需显式登记'))),choices[row.legacySlug]&&choices[row.legacySlug]!==authorizationKey?h('p',{role:'status'},'此前选择已保留，但预检授权已失效；请取消后重新勾选确认。'):null))):h('p',{className:'atw-muted'},'无需登记新项目身份。'),
          pendingRows.length?h('details',{'aria-label':'本次不处理'},h('summary',null,'本次不处理（'+pendingRows.length+' 个）'),...pendingRows.map(row=>h('p',{key:row.key,className:'atw-id'},row.title+' · '+row.reason))):null,
          h('details',null,h('summary',null,'预检范围与指纹'),h('p',{className:'atw-id'},'预检目录：'+(preview.workspace.canonicalRoot||ws.canonicalRoot||'未知')),h('p',{className:'atw-id'},'身份预检指纹：'+fingerprint))):h('p',{role:'status'},'尚无有效预检，不能提交；此前输入保留但不构成授权。'),
        Object.values(snapshot?.reasons||{}).includes('PYTHON_UNAVAILABLE')?h('p',{role:'status'},uiReason('PYTHON_UNAVAILABLE')):null,
        pending?.requestId?h('p',{className:'atw-id'},'原启用请求：'+pending.requestId+'；恢复仅重放已保存的完整 payload，不更换请求号。'):null,
        canEndLegacy?h('p',{role:'status'},'当前工作区未发现原请求的启用提交证据，身份状态也未提交。请先结束本地旧意图，再重新预检并确认。'):null,
        canEndLegacy?h('button',{type:'button',disabled:busy||previewBusy,onClick:endLegacyIntent},'结束旧意图并重新开始'):null,
        safeReplay?h('p',{role:'status'},'服务端检查点证明身份已提交且 mapping / p0 / ledger 一致；仅允许回放原 payload。'):null,
        h('label',null,h('input',{type:'checkbox',name:'enable-ack',checked:ack,disabled:busy||previewBusy||!preview,onChange:e=>setAck(e.target.checked)}),'我确认仅在上述工作区启用团队协作'),h('button',{type:'submit',name:'enable-submit',disabled:busy||previewBusy||!canEnable},pending?(safeReplay?'重试原启用请求':canEndLegacy?'请先结束旧意图':'原请求不可重试'):'确认启用团队协作')):null,
      h('details',null,h('summary',null,'维护：重置本工作区插件状态'),h('form',{onSubmit:resetState,'aria-label':'重置本工作区插件状态',name:'reset-state'},h('p',null,'重置会将本工作区的启用标记及可重置的插件状态移入备份目录。任务账本与宿主会话保留。再次协作时需重新启用并核对指挥绑定。'),
        h('label',null,h('input',{type:'checkbox',name:'reset-ack',checked:resetAck,disabled:resetBusy,onChange:e=>setResetAck(e.target.checked)}),'我确认重置本工作区的插件状态'),
        h('label',null,'确认名称（手动输入工作区标题或 ID）：',h('input',{type:'text',name:'reset-name',value:resetName,disabled:resetBusy,placeholder:workspaceId,onChange:e=>setResetName(e.target.value)})),
        h('button',{type:'submit',name:'reset-submit',disabled:busy||resetBusy||!canReset},resetBusy?'重置中…':'重置插件状态'),
        resetResult?h('section',{'aria-label':'重置结果'},h('p',null,'备份路径：'+(resetResult.backupPath||'（无可移动项）')),h('p',null,'已清项数量：'+resetResult.moved+' 个'),resetResult.replayed?h('p',{role:'status'},'同一 requestId 幂等回放，未重复移动。'):null):null)),
      pendingIssue?h('p',{role:'alert'},pendingIssue):null,error?h('p',{role:'alert'},error):null,notice?h('p',{role:'status'},notice):null)
  }
  function Manager({ guideRequest=0, onDraft, active, enabled, writable, mismatch, workspaces, onProject, catalogError, retryCatalog, capabilities, catalogMeta, onBind, onOverallBind, onBindWorkspace, bindingOpen = false, onCollabRows, onCollaboration, missionSlug='',onMission,onMissions, page = 'cockpit', workspaceId, onWorkspace, onTasks, onDispatch, onDispatchOverseer, onTools, onArchive, onTopology, onBack, hostSyncWorkspace = null, onSyncHostWorkspace, onDismissHostSync, onOpenHostChat, onResumeTask, onQuickModelSwitch, onOpenBatchModelSwitch }) {
    const [data, setData] = useState(null)
    const [error, setError] = useState('')
    const [loading, setLoading] = useState(false)
    const [auto, setAuto] = useState(true)
    const [modal, setModal] = useState(null)
    useEffect(()=>{if(guideRequest)setModal({type:'guide'})},[guideRequest])
    const [expandedQueue,setExpandedQueue]=useState(()=>{try{return globalThis.localStorage?.getItem('dsh-agent-team.queue-expanded')==='true'}catch{return false}})
    const [sessionSearch,setSessionSearch]=useState(''),[sessionFilter,setSessionFilter]=useState('all')
    const [shell,setShell]=useState(null),[shellVersion,setShellVersion]=useState(0)
    const [now,setNow]=useState(Date.now),[lastSuccess,setLastSuccess]=useState(null)
    const [archiveSearch, setArchiveSearch] = useState('')
    const [responses, setResponses] = useState(()=>{try{return JSON.parse(globalThis.localStorage?.getItem('dsh-agent-team.attention-drafts.v1')||'{}')||{}}catch{return {}}})
    function editResponse(key,value){setResponses(old=>{const next={...old,[key]:value};try{globalThis.localStorage?.setItem('dsh-agent-team.attention-drafts.v1',JSON.stringify(next))}catch{}return next})}
    const [managementForms, setManagementForms] = useState({})
    // Runtime outcome observations are kept apart from the ledger snapshot so a
    // failed read can never erase or upgrade a ledger row.
    const [outcomeData, setOutcomeData] = useState(null)
    const [outcomeError, setOutcomeError] = useState('')
    const dispatchFlight = useRef(false)
    const managementRequests = useRef(new Map())
    const outcomeFlight = useRef(null)
    const outcomeReader = useRef(null)
    const [form, setForm] = useState({ workspaceId: '', kind: 'decision', title: '', detail: '' })
    const [chainReview, setChainReview] = useState({ reviewer: 'owner', feedback: '', confirm: false })
    const [autoDecision, setAutoDecision] = useState(null)
    const [autoDecisionBusy, setAutoDecisionBusy] = useState(false)
    const [autoDecisionRev, setAutoDecisionRev] = useState(0)
    const [mutationError, setMutationError] = useState('')
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState('')
    const flight = useRef(null)
    const mutation = useRef(false)
    const alive = useRef(true)
    const state = useRef({ active, enabled })
    state.current = { active, enabled }
    useEffect(() => { alive.current = true; return () => { alive.current = false; flight.current?.abort(); outcomeFlight.current?.abort() } }, [])
    const refresh = useCallback(async () => {
      if (!state.current.active || !state.current.enabled || globalThis.document?.hidden || flight.current) return
      const controller = new AbortController()
      flight.current = controller; setLoading(true)
      try {
        const next = await api({ action: 'overview' }, controller.signal)
        if (alive.current && !controller.signal.aborted) {
          setData(old => ({ ...next, projects: array(next.projects).map(project => {
            const previous = array(old?.projects).find(row => row.id === project.id)
            return project.error && previous ? { ...project, summary: previous.summary, sessions: previous.sessions, lastText: previous.lastText, lastEventTime: previous.lastEventTime, staleAt: previous.staleAt || old.observedAt } : project
          }) }))
          setError('')
          setLastSuccess(Date.now());setNow(Date.now())
        }
      } catch (err) { if (alive.current && !controller.signal.aborted) setError(uiFailure(err)) }
      finally {
        if (flight.current === controller) {
          flight.current = null
          if (alive.current) setLoading(false)
        }
      }
    }, [])
    // Read the runtime verdict only beside the ledger rows it belongs to. This adds
    // no timer of its own: the page effect below rides the existing overview refresh
    // rhythm (and opening the page with data already loaded) and is the only caller.
    outcomeReader.current = async commands => {
      const workspaceIds = [...new Set(array(commands).map(row => row?.workspaceId).filter(id => typeof id === 'string' && id))].slice(0, 8)
      if (!workspaceIds.length) { setOutcomeData(null); setOutcomeError(''); return }
      if (!capabilities?.includes('command-outcome')) { setOutcomeData(null); setOutcomeError('后端未提供 command-outcome 能力'); return }
      outcomeFlight.current?.abort()
      const controller = new AbortController()
      outcomeFlight.current = controller
      try {
        // One workspace may be gone or unauthorized while the others are readable.
        // A per-workspace failure is reported, never allowed to fabricate a verdict.
        const settled = await Promise.all(workspaceIds.map(workspaceId => api({ action: 'command-outcome', workspaceId, limit: 100 }, controller.signal)
          .then(data => ({ data, error: null }))
          .catch(error => ({ data: null, error }))))
        if (!alive.current || controller.signal.aborted) return
        const responses = settled.filter(row => row.data).map(row => row.data)
        const failures = settled.filter(row => !row.data).map(row => row.error?.message || String(row.error))
        if (!responses.length) { setOutcomeData(null); setOutcomeError(failures.join('；') || '结局读取失败'); return }
        setOutcomeData(mergeCommandOutcomes(responses, new Date().toISOString()))
        setOutcomeError(failures.length ? failures.join('；') : '')
      } catch (err) {
        // A failed read degrades to the ledger view. It never breaks the page and
        // never becomes a success verdict.
        if (!alive.current || controller.signal.aborted) return
        setOutcomeData(null)
        setOutcomeError(err?.message || String(err))
      } finally {
        if (outcomeFlight.current === controller) outcomeFlight.current = null
      }
    }
    useEffect(() => {
      if (!active || !enabled) return
      const visibility = () => { if (globalThis.document?.hidden) { flight.current?.abort(); flight.current = null; setLoading(false) } else refresh() }
      globalThis.document?.addEventListener?.('visibilitychange', visibility)
      if (!globalThis.document?.hidden) refresh()
      return () => {
        globalThis.document?.removeEventListener?.('visibilitychange', visibility)
        flight.current?.abort()
        flight.current = null
        setLoading(false)
      }
    }, [active, enabled, refresh])
    useEffect(() => {
      if (!active || !enabled) return
      let timer
      const start=()=>{clearInterval(timer);if(!globalThis.document?.hidden)timer=setInterval(()=>{setNow(Date.now());if(auto)refresh()},5000)}
      start();globalThis.document?.addEventListener?.('visibilitychange',start)
      return()=>{clearInterval(timer);globalThis.document?.removeEventListener?.('visibilitychange',start)}
    }, [active, enabled, auto, refresh])
    useEffect(()=>{
      if(!active||!workspaceId||globalThis.document?.hidden)return
      const controller=new AbortController(),previous=shell?.workspaceId===workspaceId?shell:null
      let cancelled=false
      const read=async()=>{
        const result={workspaceId,at:new Date().toISOString(),status:null,missions:previous?.missions||[],bindings:null,childIds:[],errors:[]}
        await Promise.all([
          api({action:'workspace-status',workspaceId},controller.signal).then(value=>{if(value.workspace?.workspaceId!==workspaceId)throw Error('工作区状态范围不符');result.status=value}).catch(error=>result.errors.push('工作区状态：'+uiFailure(error))),
          capabilities?.includes('snapshot')||workspaces.find(w=>w.id===workspaceId)?.tracker?api({action:'snapshot',workspaceId},controller.signal).then(value=>{if(array(value.errors).length)throw Error(asText(value.errors));result.missions=array(value.projects);result.missionsFresh=true}).catch(error=>result.errors.push('任务分组：'+uiFailure(error))):Promise.resolve(),
          collaborationApi({action:'session-root-inspect',workspaceId},controller.signal).then(async value=>{
            if(!Array.isArray(value.bindings))throw Error('指挥绑定响应不完整');result.bindings=value.bindings;result.slotRevisions=value.slotRevisions
            await Promise.all(value.bindings.filter(b=>b.workspaceId===workspaceId).map(async binding=>{try{const topology=await api({action:'agents',workspaceId,rootSessionId:binding.sessionId},controller.signal);if(topology.root?.id!==binding.sessionId||!Array.isArray(topology.agents))throw Error('成员拓扑范围不符');const allowed=new Set([binding.sessionId]);let size;do{size=allowed.size;for(const row of topology.agents)if(row.id&&allowed.has(row.parentId))allowed.add(row.id)}while(size!==allowed.size);result.childIds.push(...[...allowed].filter(id=>id!==binding.sessionId))}catch(error){result.errors.push('成员拓扑：'+uiFailure(error))}}))
          }).catch(error=>result.errors.push('指挥身份：'+uiFailure(error))),
        ])
        if(!cancelled&&!controller.signal.aborted){setShell(result);if(result.missionsFresh)onMissions?.(result.missions)}
      };read();return()=>{cancelled=true;controller.abort()}
    },[active,workspaceId,data,shellVersion,capabilities,workspaces])
    useEffect(() => {
      if (!active || !enabled || !workspaceId) { setAutoDecision(null); return }
      const controller = new AbortController()
      api({ workspaceId, action: 'auto-decision-status' }, controller.signal).then(res => {
        if (!controller.signal.aborted && alive.current && res?.ok) setAutoDecision(res)
      }).catch(() => {
        if (!controller.signal.aborted && alive.current) setAutoDecision(null)
      })
      return () => controller.abort()
    }, [active, enabled, workspaceId, lastSuccess, autoDecisionRev])
    // Runtime outcomes are read whenever Command rows can render (cockpit
    // outcome strip, chain modal, archive). `data` identity changes once per
    // overview refresh, so this follows the existing rhythm exactly.
    useEffect(() => {
      if (!active || !enabled) return
      const rows = array(data?.commands)
      if (!rows.length) { setOutcomeData(null); setOutcomeError(''); return }
      outcomeReader.current?.(rows)
    }, [active, enabled, data])
    async function submit(body, success) {
      if (mutation.current || !writable) return
      mutation.current = true; setBusy(true); setMutationError(''); setNotice('')
      try {
        const result = await api({ action: 'attention', ...body })
        if (!alive.current) return
        // A pending poll may predate the mutation. Do not let it restore resolved items.
        flight.current?.abort(); flight.current = null
        success(result)
        setNotice(body.operation === 'create' ? '事项已正式提交。' : '回复已保存，事项已解决。保存决定不会自动向 Agent 发送指令。')
        refresh()
      } catch (err) { if (alive.current) setMutationError(err.message || String(err)) }
      finally { mutation.current = false; if (alive.current) setBusy(false) }
    }
    const attention = overviewAttention(data)
    const formal = attention.filter(item => item.kind !== 'suggestion')
    const workspaceCounts = new Map()
    for (const item of formal) workspaceCounts.set(item.workspaceId, (workspaceCounts.get(item.workspaceId) || 0) + 1)
    const count = id => workspaceCounts.get(id) || 0
    const running = project => project.error ? 0 : project.summary?.running || 0
    const projects = array(data?.projects).slice().sort((a, b) => count(b.id) - count(a.id) || running(b) - running(a) || String(a.title || a.id).localeCompare(String(b.title || b.id)))
    const options = workspaces.length ? workspaces : projects
    // Portfolio status: one read tells us, per workspace, whether collaboration is on and
    // whether a commander already exists. The switcher shows exactly that, so an operator
    // never has to open each workspace to find out.
    const [collab, setCollab] = useState(null)
    const [collabError, setCollabError] = useState('')
    const [collabVersion, setCollabVersion] = useState(0)
    const [workspaceSearch, setWorkspaceSearch] = useState('')
    const [topoAgents, setTopoAgents] = useState({})
    const [topoLoading, setTopoLoading] = useState(false)
    const [progressExpanded, setProgressExpanded] = useState(false)
    const [progressShowAll, setProgressShowAll] = useState(false)
    const collabOpen = page === 'topology' || ['portfolio','commanders','batch'].includes(modal?.type) || (active && enabled && bindingOpen)
    const collabScope = JSON.stringify(options.map(row => row.id))
    const reloadCollab = () => { setCollab(null); setCollabError(''); setCollabVersion(v => v + 1) }
    useEffect(() => {
      if (!collabOpen || !workspaceId) return
      const controller = new AbortController()
      setCollab(null)
      setCollabError('')
      api({ action: 'collab-status', workspaceId, workspaceIds: JSON.parse(collabScope) }, controller.signal).then(result => {
        if (result?.workspaceId !== workspaceId || !Array.isArray(result.rows)) throw Error('工作区状态范围不符')
        if (!controller.signal.aborted) setCollab({scope:collabScope,workspaceId,rows:result.rows})
      }).catch(error => { if (!controller.signal.aborted) setCollabError(uiFailure(error)) })
      return () => controller.abort()
    }, [collabOpen, collabScope, workspaceId, collabVersion, api])
    const collabRows = collab?.scope === collabScope && collab.workspaceId === workspaceId ? collab.rows : null
    useEffect(() => {
      if (Array.isArray(collabRows)) onCollabRows?.(collabRows)
    }, [collabRows])
    useEffect(() => {
      if (page !== 'topology' || !Array.isArray(collabRows)) return
      const targets = collabRows
        .filter(row => row?.enabled === true && (row?.projectCommander?.sessionId || (row?.station && row?.overallCommander?.sessionId)))
        .map(row => ({
          wsId: row.workspaceId,
          rootId: row.projectCommander?.sessionId || row.overallCommander?.sessionId,
        }))
      if (!targets.length) { setTopoAgents({}); setTopoLoading(false); return }
      const controller = new AbortController()
      setTopoLoading(true)
      Promise.all(targets.map(async ({ wsId, rootId }) => {
        const [agentsRes, orgRes] = await Promise.allSettled([
          api({ workspaceId: wsId, action: 'agents', rootSessionId: rootId }, controller.signal),
          api({ workspaceId: wsId, action: 'org' }, controller.signal),
        ])
        return [wsId, {
          root: agentsRes.status === 'fulfilled' ? agentsRes.value?.root || null : null,
          members: agentsRes.status === 'fulfilled' && Array.isArray(agentsRes.value?.agents) ? agentsRes.value.agents : null,
          organization: orgRes.status === 'fulfilled' && !orgRes.value?.error ? orgRes.value?.org?.project || null : null,
        }]
      })).then(entries => {
        if (!controller.signal.aborted) setTopoAgents(Object.fromEntries(entries))
      }).finally(() => {
        if (!controller.signal.aborted) setTopoLoading(false)
      })
      return () => controller.abort()
    }, [page, collabRows, collabVersion])
    const collabRow = id => collabRows?.find(row => row.workspaceId === id)
    const collabLoading = !!workspaceId && !collabRows && !collabError
    const statusChip = (label,value,pending=false) => h('span',{className:'atw-mini-badge atw-status-chip', 'data-state':value === true?'ready':value === false?'inactive':'unknown'},`${label} · ${pending?'读取中':value === true?'已启用':value === false?'未启用':'未知'}`)
    const commanderChip = (label,binding,known,pending=false,note='') => h('span',{className:'atw-mini-badge atw-status-chip','data-state':binding?'ready':known?'inactive':'unknown'},`${label} · ${note || (binding?'已绑定':known?'未绑定':pending?'读取中':'未知')}`)
    const openPortfolio = () => { setWorkspaceSearch(''); reloadCollab(); setModal({type:'portfolio'}) }
    const openCommanders = () => { reloadCollab(); setModal({type:'commanders'}) }
    const title = id => id ? options.find(item => item.id === id)?.title || projects.find(item => item.id === id)?.title || id : '全局管理数据'
    const resolved = array(data?.resolved)
    const canEnter = id => options.some(item => item.id === id) || projects.some(item => item.id === id)
    const sessionRows = projects.flatMap(project => array(project?.sessions).map(session => ({ ...session, stale: !!project.error, workspaceId: project.id, projectTitle: project.title || project.id })))
    const projectRunning = project => project.error || project.summary?.running == null ? null : Number(project.summary.running)
    const openProject = id => onProject(id)
    const priorityRank = item => /^P[0-3]$/.test(item.priority) ? Number(item.priority.slice(1)) : 4
    const commands = array(data?.commands)
    // Ledger rows join to runtime observations by commandId, then by requestId.
    // There is no fallback to another command's or another agent's values.
    function observedOutcome(command) {
      if (!outcomeData) return null
      const byCommand = command?.id ? outcomeData.byCommandId.get(command.id) : null
      if (byCommand) return byCommand
      return command?.requestId ? outcomeData.byRequestId.get(command.requestId) || null : null
    }
    const subscription = outcomeData?.subscription || null
    function outcomeBadge(value, extra) {
      const key = outcomeKey(value)
      const [label, className] = OUTCOME_BADGES[key]
      return h('span', { className: `atw-outcome-badge ${className}`, 'data-outcome': key, title: extra || label }, label)
    }
    // Reason + evidence shown under every Command. `unknown` is explicit about WHY:
    // the backend reason code (awaiting-claim / delivered-not-claimed /
    // claim-timeout / claimed-without-terminal-event / subscription-unavailable), or
    // the honest client-side statement that no runtime record was returned at all.
    function commandRuntime(command) {
      const observed = observedOutcome(command)
      const key = outcomeKey(observed?.outcome)
      const reason = observed && typeof observed.reason === 'string' && observed.reason ? observed.reason : null
      const explanation = reason ? OUTCOME_REASON_TEXT[reason] : null
      const unmapped = !!observed && observed.basis === 'turn/end' && observed.reasonMapped === false
      let reasonText
      if (!outcomeData) reasonText = outcomeError ? `结局读取失败：${outcomeError}` : '尚未读取运行时结局'
      else if (!observed) reasonText = '未观测到运行时记录（可能未登记，或超出本次读取范围）'
      else reasonText = `原因：${reason || '未观测'}${explanation ? ` · ${explanation}` : unmapped ? ' · 宿主报告了未映射的结束原因，按未验证处理' : ''}${key === 'unknown' && subscription?.available === false ? ' · 事件订阅不可用，无法归因' : ''}`
      const turn = observed && Number.isInteger(observed.turn) ? String(observed.turn) : '未观测'
      const reasonKind = observed?.evidence?.reasonKind || (observed?.basis === 'turn/end' ? observed?.reason : null) || '未观测'
      const claimedAt = observed?.times?.claimedAt ? date(observed.times.claimedAt) : '未观测'
      const settledAt = observed?.times?.settledAt ? date(observed.times.settledAt) : '未观测'
      const recordState = observed?.state || '未观测'
      return {
        key,
        reasonText,
        evidence: `证据：turn=${turn} · reasonKind=${reasonKind} · claimedAt=${claimedAt} · settledAt=${settledAt} · 记录状态=${recordState}`,
      }
    }
    function commandRecord(command) {
      if(command.operationId&&['commander','member','session'].includes(command.target?.kind))return h(DispatchRecord,{key:command.id,record:{command}})
      const runtime = commandRuntime(command)
      return h('article', { key: command.id, className: 'atw-member atw-attention-item' },
        h('div', { className: 'atw-row' }, h('h3', { className: 'atw-spacer' }, `Command · ${{ 'provide-context': '提供上下文', 'request-rework': '要求返工' }[command.action] || command.action || '管理动作'}`), h('span', { className: 'atw-muted' }, '运行时观测'), outcomeBadge(runtime.key)),
        h('p', { className: 'atw-muted' }, `${title(command.workspaceId)} · ${date(command.createdAt)} · ${command.id || '未知 ID'}`),
        h('p', null, `Decision：${command.decisionId || '未知'} · Command：${{ submitted: '已提交', accepted: '已接收（不代表完成）', failed: '投递失败', unknown: '结果未知' }[command.status] || '结果未知'}`),
        h('details',{className:'atw-disclosure'},h('summary',null,'目标与完整正文'),h('pre',{className:'atw-technical'},asText(command.target)),h('pre',{className:'atw-technical'},command.text || '')),
        command.receipt ? h('details', null, h('summary', null, '接收回执'), h('pre', null, asText(command.receipt))) : null,
        command.error ? h('p', { className: 'atw-danger' }, asText(command.error)) : null,
        h('p', null, `账本口径：Outcome 未核实（unverified） · ${command.outcome?.note || '尚无执行结果证据，接收回执不代表执行完成。'}`),
        h('p', { className: 'atw-outcome-evidence' }, `运行时观测：${runtime.reasonText}`),
        h('p', { className: 'atw-muted atw-outcome-evidence' }, runtime.evidence))
    }
    function managementForm(item) {
      const key = attentionKey(item), project = projects.find(row => row.id === item.workspaceId)
      if (item.source !== 'explicit' || !(project?.tracker || workspaces.find(row => row.id === item.workspaceId)?.tracker) || !capabilities?.includes('management-actions')) return null
      const draft = managementForms[key] || { managementAction: 'provide-context', rootSessionId: '', parentSessionId: '', childSessionId: '', text: '', confirmed: false }
      const pending = managementRequests.current.get(key)
      const update = patch => setManagementForms(old => ({ ...old, [key]: { ...draft, ...patch, confirmed: false } }))
      const locked = busy || !!pending
      return h('details', { style: { marginTop: 16 } }, h('summary', null, '执行管理动作'),
        h('p', { className: 'atw-muted' }, '只向指定的 tracker 下可继续执行的真实成员发送；目标关系与权限由后端最终校验。发送不会改变 Decision 状态，也不代表任务完成。'),
        h('form', { onSubmit: async event => {
          event.preventDefault()
          if (dispatchFlight.current || busy) return
          if (!draft.confirmed || !draft.text.trim() || !draft.rootSessionId.trim() || !draft.parentSessionId.trim() || !draft.childSessionId.trim()) { setMutationError('请填写真实 root / parent / child ID、动作说明，并确认。'); return }
          const body = pending || { action: 'management-dispatch', workspaceId: item.workspaceId, decisionId: item.id, managementAction: draft.managementAction, rootSessionId: draft.rootSessionId.trim(), parentSessionId: draft.parentSessionId.trim(), childSessionId: draft.childSessionId.trim(), text: draft.text.trim(), requestId: requestId(), confirmed: true }
          managementRequests.current.set(key, body)
          dispatchFlight.current = true; setBusy(true); setMutationError(''); setNotice('')
          try {
            const result = await api(body)
            if (!alive.current) return
            const command = result.command
            if (command) setData(old => ({ ...(old || {}), commands: [command, ...array(old?.commands).filter(row => row.id !== command.id)] }))
            if (command && ['accepted', 'failed'].includes(command.status)) {
              managementRequests.current.delete(key)
              if (command.status === 'accepted') setManagementForms(old => ({ ...old, [key]: { ...draft, text: '', confirmed: false } }))
              else setManagementForms(old => ({ ...old, [key]: { ...draft, confirmed: false } }))
            }
            setNotice(command?.status === 'accepted' ? '管理命令已接收；执行结果尚未核实，事项状态未改变。' : command?.status === 'failed' ? '管理命令投递失败，输入已保留。' : '管理命令结果尚未明确，保留同一请求标识供重试。')
            flight.current?.abort(); flight.current = null; refresh()
          } catch (err) { if (alive.current) setMutationError(`${err.message || err}。请求结果未明确，输入和 requestId 已保留；重试将使用同一请求。`) }
          finally { dispatchFlight.current = false; if (alive.current) setBusy(false) }
        } },
          h('label', { className: 'atw-field' }, h('span', null, '动作类型'), h('select', { value: draft.managementAction, disabled: locked, onChange: e => update({ managementAction: e.target.value }) }, h('option', { value: 'provide-context' }, '提供上下文'), h('option', { value: 'request-rework' }, '要求返工'))),
          h('label', { className: 'atw-field' }, h('span', null, '从当前项目会话辅助选择 child（不推断 root）'), h('select', { value: '', disabled: locked, onChange: e => { const row = array(project?.sessions).find(row => row.id === e.target.value); if (row) update({ childSessionId: row.id, parentSessionId: row.parentId || '' }) } }, h('option', { value: '' }, '选择真实会话 ID；后端校验 continuable 与权限'), ...array(project?.sessions).filter(row => row.parentId && row.mode !== 'external' && row.continuable !== false).map(row => h('option', { key: row.id, value: row.id }, `${row.title || row.id} · ${row.id}`)))),
          ...[['rootSessionId', 'Root 真实会话 ID'], ['parentSessionId', 'Parent 真实会话 ID'], ['childSessionId', 'Child 真实成员 ID'], ['text', '管理指令内容']].map(([field, label]) => h('label', { className: 'atw-field', key: field }, h('span', null, label), h(field === 'text' ? 'textarea' : 'input', { value: draft[field], required: true, maxLength: field === 'text' ? 12000 : 240, disabled: locked, onChange: e => update({ [field]: e.target.value }) }))),
          h('label', { className: 'atw-row' }, h('input', { type: 'checkbox', checked: draft.confirmed, disabled: busy || !!pending, onChange: e => setManagementForms(old => ({ ...old, [key]: { ...draft, confirmed: e.target.checked } })) }), '确认向以上指定真实成员执行此管理动作'),
          pending ? h('p', { className: 'atw-muted' }, `请求 ${pending.requestId} 结果尚未明确；保持原内容重试以避免重复投递。`) : null,
          h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !draft.confirmed }, pending ? '使用同一请求重试' : '确认提交管理动作')),
        ...commands.filter(command => command.workspaceId === item.workspaceId && command.decisionId === item.id).map(commandRecord))
    }
    const itemView = item => {
      const key = attentionKey(item)
      const explicit = item.source === 'explicit'
      const ledgerReviewable = item.source === 'ledger' && item.kind === 'review' && Boolean(item.slug && item.taskId)
      const submitChainReview = async approve => {
        if (busy || !ledgerReviewable) return
        const reviewer = (chainReview.reviewer || '').trim() || 'owner'
        const fb = (chainReview.feedback || '').trim()
        if (!fb) { setMutationError('请先填写审核意见（说明通过依据或退回修改点）。'); return }
        if (!chainReview.confirm) { setMutationError('请先勾选确认已核对交付产物与验收标准。'); return }
        setBusy(true); setMutationError(''); setNotice('')
        try {
          await api({ workspaceId: item.workspaceId, action: 'command', argv: ['review-task', item.slug, item.taskId, '--reviewer', reviewer, approve ? '--approve' : '--reject', '--feedback', fb] })
          if (alive.current) {
            setChainReview({ reviewer, feedback: '', confirm: false })
            setModal(null)
            setNotice(approve ? `已审核通过 ${item.taskId}，账本状态已更新为 completed。` : `已退回 ${item.taskId}，账本状态已更新为 blocked。`)
            flight.current?.abort(); flight.current = null; refresh()
          }
        } catch (err) {
          if (alive.current) setMutationError(`写入账本审核失败：${uiFailure(err)}`)
        } finally { if (alive.current) setBusy(false) }
      }
      return h('article', { key, className: 'atw-attention-item' },
        h('div', { className: 'atw-chain-hero' },
          h('h3', { className: 'atw-chain-title' }, prioBadge(item), ' ', item.title || '未命名事项'),
          h('p', { className: 'atw-chain-meta' }, `${title(item.workspaceId)} · ${{ explicit: '正式提交', ledger: '任务账本', observation: '观察信息' }[item.source] || item.source || '未知来源'} · ${date(item.createdAt || item.updatedAt)}`),
          h('div', { className: 'atw-chain-why' },
            h('p', null, h('strong', null, '介入原因：'), asText(item.reason) || '未提供'),
            h('p', { style: { marginTop: 4 } }, h('strong', null, '建议动作：'), asText(item.suggestedAction) || '未提供'))),
        item.evidence ? h('details', { className: 'atw-disclosure' }, h('summary', null, '原始证据'), h('pre', { className: 'atw-technical' }, asText(item.evidence))) : null,
        item.detail ? h('details', { className: 'atw-disclosure' }, h('summary', null, '原始事项说明详情'), h('pre', { className: 'atw-technical' }, asText(item.detail))) : h('p', { className: 'atw-muted' }, '暂无详情'),
        explicit ? h('div', { className: 'atw-chain-action' },
          h('h4', null, '处理决定'),
          h('form', { onSubmit: event => {
            event.preventDefault()
            const response = (responses[key] || '').trim()
            if (!response) { setMutationError('请填写回复或处理意见。'); return }
            submit({ workspaceId: item.workspaceId, operation: 'resolve', id: item.id, response }, result => {
              setData(old => old ? {
                ...old,
                attention: array(old.attention).filter(row => attentionKey(row) !== key),
                projects: array(old.projects).map(project => ({ ...project, attention: array(project.attention).filter(row => attentionKey({ ...row, workspaceId: row.workspaceId || project.id }) !== key) })),
                resolved: result.item ? [result.item, ...array(old.resolved).filter(row => attentionKey(row) !== key)].slice(0, 100) : old.resolved,
              } : old)
              editResponse(key,'')
            })
          } }, h('label', { className: 'atw-field' }, h('span', null, '回复 / 处理意见'), h('textarea', { value: responses[key] || '', required: true, maxLength: 12000, disabled: busy || !writable, onChange: e => editResponse(key,e.target.value) })), h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !writable }, '提交回复并解决')))
        : ledgerReviewable ? h('div', { className: 'atw-chain-action' },
            h('h4', null, '账本技术审核结单（review-task）'),
            h('p', { className: 'atw-muted', style: { marginBottom: 8 } }, '提交「审核通过」会将任务账本状态从 review 更新为 completed 并从「待你决定」移除；提交「退回返工」会将状态置为 blocked。建议先点下方「进入任务分组核验原文」查看产物。'),
            mutationError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, mutationError) : null,
            h('label', { className: 'atw-field' }, h('span', null, '审核人标识（不得与执行者同名）'), h('input', { type: 'text', value: chainReview.reviewer, disabled: busy, maxLength: 120, onChange: e => setChainReview(old => ({ ...old, reviewer: e.target.value })) })),
            h('label', { className: 'atw-field' }, h('span', null, '审核意见（必填）'), h('textarea', { value: chainReview.feedback, disabled: busy, maxLength: 4000, placeholder: '写明验收通过的证据核对结论，或退回返工的具体修改要求…', onChange: e => setChainReview(old => ({ ...old, feedback: e.target.value })) })),
            h('label', { className: 'atw-row', style: { marginBottom: 10 } }, h('input', { type: 'checkbox', checked: chainReview.confirm, disabled: busy, onChange: e => setChainReview(old => ({ ...old, confirm: e.target.checked })) }), '我已核对交付产物与验收标准，确认写入任务账本'),
            h('div', { className: 'atw-row' },
              h('button', { type: 'button', className: 'atw-primary', disabled: busy || !chainReview.confirm || !chainReview.feedback.trim(), onClick: () => submitChainReview(true) }, busy ? '提交中…' : '审核通过（结单）'),
              h('button', { type: 'button', className: 'atw-danger', disabled: busy || !chainReview.confirm || !chainReview.feedback.trim(), onClick: () => submitChainReview(false) }, '退回返工')))
        : h('div', { className: 'atw-chain-note' }, h('p', { className: 'atw-muted' }, item.source === 'ledger' ? '请在项目任务账本中处理；此处不会改变账本状态。' : '观察信息供核查，不作为正式待决策事项。')),
        h('div', { className: 'atw-chain-evidence' },
          managementForm(item),
          h('button', { type: 'button', disabled: busy || !canEnter(item.workspaceId), style: { marginTop: 8 }, onClick: () => { setModal(null); onProject(item.workspaceId, item) } }, item.source === 'ledger' ? '进入任务分组核验原文' : '查看工作区')))
    }
    const queueItems = formal.slice().sort((a, b) => priorityRank(a) - priorityRank(b) || String(b.updatedAt || b.createdAt || '').localeCompare(String(a.updatedAt || a.createdAt || '')))
    const suggestions = attention.filter(item => item.kind === 'suggestion')
    const wsProject = projects.find(row => row.id === workspaceId)
    const context=shell?.workspaceId===workspaceId?shell:null,workspaceState=context?.status?.workspace
    const missions=context?.missions||[],bindings=context?.bindings
    const collaborationEnabled = workspaceState?.markerError ? null : workspaceState?.initialized
    const projectCommander = array(bindings).find(row => row.slot === 'project-commander' && row.workspaceId === workspaceId)
    const overallCommander = array(bindings).find(row => row.slot === 'overall-commander')
    const currentMission=missions.find(m=>m.slug===missionSlug)
    const boundIds=new Set(array(bindings).filter(b=>b.workspaceId===workspaceId).map(b=>b.sessionId)),childIds=new Set(context?.childIds||[])
    const allSessions=sessionRows.filter(row=>row.workspaceId===workspaceId)
    const blockedFor=row=>missions.flatMap(m=>array(m.tasks)).filter(t=>t.status==='blocked'&&(t.sessionId===row.id||t.execution?.sessionId===row.id))
    const teamRows=allSessions.filter(row=>boundIds.has(row.id)||childIds.has(row.id)||row.activity==='running'||recentSession(row,now)).map(row=>({...row,blockedTasks:blockedFor(row)})).sort((a,b)=>(a.activity==='running'?0:a.blockedTasks.length?1:2)-(b.activity==='running'?0:b.blockedTasks.length?1:2)||String(b.lastEventTime||'').localeCompare(String(a.lastEventTime||'')))
    const stale=!!data&&(!!error||lastSuccess!==null&&now-lastSuccess>60000)
    const incomplete=!data||!!error||array(data.errors).length>0
    const totalCount=!data?'未知':incomplete?'已知 '+formal.length:formal.length
    const canBind=!!workspaceId&&(context?.status?workspaceState.authorized===true&&(context.status.capabilities?.sessionCreate===true||context.status.capabilities?.roleBind===true):true)
    const dispatchEnabled=!!workspaceId&&catalogMeta?.taskDispatch?.enabled===true&&context?.status?.capabilities?.taskDispatch===true&&workspaceState?.authorized===true&&collaborationEnabled===true&&workspaceState?.writable===true
    const dispatchWhy=!workspaceId?'请选择工作区':collaborationEnabled==null?'协作状态未知，请重新检测':collaborationEnabled===false?uiReason('WORKSPACE_NOT_INITIALIZED'):workspaceState.writable!==true?uiReason('ROOT_NOT_WRITABLE'):catalogMeta?.taskDispatch?.enabled!==true?(catalogMeta?.taskDispatch?.reason||'DISPATCH_DISABLED：任务下发未启用'):uiReason(context.status.reasons?.taskDispatch)
    async function copyIdentity(value){try{if(!globalThis.navigator?.clipboard?.writeText)throw Error('剪贴板不可用，请手动复制');await globalThis.navigator.clipboard.writeText(String(value));setNotice('已复制')}catch(error){setMutationError('复制失败：'+error.message)}}
    const withSessionBinding = row => ({
      ...row,
      binding: array(bindings).find(item => item.sessionId === row.id && item.workspaceId === row.workspaceId),
    })
    const sessionRow=(row,index,compact=false)=>{
      const digest = decisionDigest(row.lastText, 90)
      const tail = asText(row.execution?.task) || (digest.summary ? (digest.conclusion ? '结论：'+digest.conclusion : '进展：'+digest.summary) : '尚无任务关联')
      return h('button',{type:'button',key:row.workspaceId+':'+row.id,className:compact?'atw-teamrow':'atw-session-row',onClick:()=>setModal({type:'exec',row:withSessionBinding(row),returnToSessions:modal?.type==='sessions'})},
        h('i',{className:'atw-dot '+row.activity}),h('span',{className:'atw-teamnm'},sessionName(withSessionBinding(row))),activityBadge(row.activity),h('span',{className:'atw-teamtk'},(row.blockedTasks?.length?'阻塞 · '+row.blockedTasks.map(t=>t.id).join(', ')+' · ':'')+tail+' · '+date(row.lastEventTime)))
    }
    const kindAction = { decision: '决策', review: '验收', blocked: '解决', data: '核查' }
    const sourceLabel = { explicit: '正式提交', ledger: '任务账本', observation: '观察信息' }
    const prioBadge = item => h('span', { className: `atw-prio ${/^P[0-3]$/.test(item.priority) ? item.priority : 'PX'}` }, /^P[0-3]$/.test(item.priority) ? item.priority : '未知')
    const activityBadge = value => h('span', { className: `atw-cb ${{ running: 'info', idle: 'neutral', inactive: 'neutral' }[value] || 'unknown'}` }, activityLabel(value))
    const downstream = item => commands.filter(command => command.decisionId === item.id)
    const commandLabel = command => ({ 'provide-context': '提供上下文', 'request-rework': '要求返工' }[command.action] || command.action || '管理动作')
    function createForm() {
      return h('form', { onSubmit: event => {
        event.preventDefault()
        const selected = form.workspaceId || options[0]?.id
        if (!selected || !form.title.trim() || !form.detail.trim()) { setMutationError('请选择工作区并填写标题和说明。'); return }
        submit({ workspaceId: selected, operation: 'create', kind: form.kind, title: form.title.trim(), detail: form.detail.trim(), ...(form.priority ? { priority: form.priority } : {}) }, result => {
          if (result.item) setData(old => ({ ...(old || {}), attention: [...array(old?.attention), result.item] }))
          setForm(old => ({ ...old, title: '', detail: '' }))
          setModal(null)
        })
      } }, h('label', { className: 'atw-field' }, h('span', null, '工作区'), h('select', { value: form.workspaceId || options[0]?.id || '', required: true, disabled: busy, onChange: e => setForm(old => ({ ...old, workspaceId: e.target.value })) }, !options.length ? h('option', { value: '' }, '暂无可用工作区') : null, ...options.map(project => h('option', { key: project.id, value: project.id }, project.title || project.path || project.id)))),
        h('label', { className: 'atw-field' }, h('span', null, '事项类型'), h('select', { value: form.kind, disabled: busy, onChange: e => setForm(old => ({ ...old, kind: e.target.value })) }, ...KINDS.slice(0, 3).map(([kind, label]) => h('option', { key: kind, value: kind }, label)))),
        h('label', { className: 'atw-field' }, h('span', null, '人工管理优先级'), h('select', { value: form.priority || '', disabled: busy, onChange: e => setForm(old => ({ ...old, priority: e.target.value })) }, h('option', { value: '' }, '按服务规则确定'), ...['P0', 'P1', 'P2', 'P3'].map(priority => h('option', { key: priority, value: priority }, priority)))),
        ...[['title', '标题', 200], ['detail', '说明', 12000]].map(([key, label, maxLength]) => h('label', { key, className: 'atw-field' }, h('span', null, label), h(key === 'detail' ? 'textarea' : 'input', { value: form[key], required: true, maxLength, disabled: busy, onChange: e => setForm(old => ({ ...old, [key]: e.target.value })) }))),
        h('p', { className: 'atw-muted' }, '只有明确提交才成为正式待决策事项；优先级留空则由结构化状态与规则生成，不从会话文本推断。'),
        h('button', { type: 'submit', className: 'atw-primary', disabled: busy || !writable || !options.length }, busy ? '提交中…' : '正式提交'))
    }
    const topModeSwitch = h('div', { className: 'atw-top-mode-switch', role: 'tablist', 'aria-label': '工作台主视图切换' },
      h('button', { type: 'button', role: 'tab', 'aria-selected': page === 'cockpit', onClick: onBack }, '首页'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': false, onClick: onTasks }, '任务看板'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': page === 'topology', onClick: () => { reloadCollab(); onTopology?.() } }, '成员拓扑'),
      h('button', { type: 'button', role: 'tab', 'aria-selected': page === 'archive', onClick: onArchive }, '档案'))
    const missionBar = () => page === 'archive'
      ? h('div', { className: 'atw-mission' }, topModeSwitch, h('button', { type: 'button', className: 'atw-link', onClick: onBack }, '← 指挥舱'), h('span', { className: 'atw-muted' }, '复盘模式：只读追溯，不在此下达命令'),h('button',{type:'button',onClick:onDraft,disabled:!workspaceId},'AI草稿'), h('span', { className: 'atw-spacer' }), h('span', { className: 'atw-muted' }, `账本快照 · ${date(data?.observedAt)}`))
      : h('header', { className: 'atw-mission' },
        h('div',{className:'atw-mission-context'},topModeSwitch,h('button', { type: 'button', className: 'atw-mission-proj atw-clip','aria-label':'切换工作区','aria-haspopup':'dialog',title:title(workspaceId),onClick:openPortfolio }, `${workspaceId?title(workspaceId):'选择工作区'} ▾`),
          workspaceId?h('button',{type:'button',className:'atw-link atw-status-link','aria-label':'工作区状态',onClick:()=>setModal({type:'workspace'})},statusChip('协作',collaborationEnabled,!context)):null,
          workspaceId?h('button',{type:'button',className:'atw-link atw-status-link','aria-label':'查看本区指挥身份',onClick:()=>setModal({type:'identity'})},commanderChip('项目指挥',projectCommander,Array.isArray(bindings),!context)):null,
          h('label',null,'任务分组 ',h('select',{'aria-label':'当前任务分组',value:currentMission?missionSlug:'',disabled:!missions.length,onChange:e=>onMission?.(e.target.value)},h('option',{value:''},missions.length?'全部分组':'尚无任务分组'),...missions.map(m=>h('option',{value:m.slug,key:m.slug},(m.title||m.metadata?.title||m.slug)+' · '+m.slug))))),
        h('div',{className:'atw-mission-actions'},h('button',{type:'button',className:'atw-primary',disabled:!canBind,title:canBind?'角色绑定与任务绑定是两个独立动作':uiReason(context?.status?.reasons?.roleBind||'WORKSPACE_FORBIDDEN'),onClick:()=>onBind?.()},'创建/绑定指挥'),
          // 总览页直达指挥站：总指挥是全局角色，允许从任何工作区向它下发。
          overallRow?h('button',{type:'button',className:'atw-primary',disabled:!workspaceId,title:'下发给指挥站的总指挥，由它分配到各工作区的项目指挥',onClick:()=>onDispatchOverseer?.()},'下发给总指挥'):null,
          h('button',{type:'button',className:'atw-primary',disabled:!dispatchEnabled,title:dispatchEnabled?'下发需再次确认目标和正文':dispatchWhy,onClick:onDispatch},'下发任务')),
        h('div',{className:'atw-mission-secondary'},
          h('nav',{className:'atw-mission-nav','aria-label':'工作台导航'},h('button',{type:'button',className:'atw-link',onClick:onTasks},'任务看板'),h('button',{type:'button',className:'atw-link',onClick:onDraft,disabled:!workspaceId},'AI 草稿'),h('button',{type:'button',className:'atw-link',onClick:onArchive},'档案'),h('button',{type:'button',className:'atw-link',onClick:openCommanders},'指挥官'),h('button',{type:'button',className:'atw-link',onClick:onTools},'工具'),h('button',{type:'button',className:'atw-link',onClick:()=>onOpenBatchModelSwitch?.()},'批量换模型'),h('button',{type:'button',className:'atw-link',onClick:()=>setModal({type:'guide'})},'操作指南'),!dispatchEnabled&&workspaceId?h('button',{type:'button',className:'atw-link',onClick:onDispatch},'查询原下发请求'):null),
          h('div',{className:'atw-mission-read'},h('label',{className:'atw-row atw-muted'},h('input',{type:'checkbox',checked:auto,onChange:e=>setAuto(e.target.checked)}),'5 秒同步'),h('button',{type:'button',disabled:loading||!enabled||!active,onClick:()=>{setShellVersion(v=>v+1);refresh()}},loading?'刷新中…':'刷新'),h('span',{className:'atw-muted'},'快照 · '+date(data?.observedAt)))))
    const banners = h(React.Fragment, null,
      mismatch ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, '前后端版本不一致：后端未提供管理总览能力。请结束当前任务后重启 Harness，再打开指挥舱。') : null,
      catalogError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `读取服务能力失败：${catalogError}`, h('button', { type: 'button', onClick: retryCatalog }, '重新连接')) : null,
      !enabled && !mismatch && !catalogError ? h('p', { className: 'atw-muted' }, '正在确认管理总览服务能力…') : null,
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `总览刷新失败：${error}。${data ? '下列内容为上次成功数据，已过期。' : '尚无成功数据，请刷新重试。'}`) : null,
      stale?h('p',{role:'status',className:'atw-banner atw-warning'},'已过期 · 上次成功快照 '+date(data?.observedAt)+'；提交仍由服务端核对最新版本。',h('button',{type:'button',disabled:loading,onClick:refresh},'刷新重试')):null,
      !workspaceId?h('p',{role:'status'},'尚无注册工作区，请先在宿主中注册工作区；纯观察不会自动创建身份。'):null,
      context?.errors?.length?h('div',{role:'alert',className:'atw-banner atw-warning'},...context.errors.map((message,i)=>h('p',{key:i},message)),h('button',{type:'button',onClick:()=>setShellVersion(v=>v+1)},'重新检测')):null,
      ...array(data?.errors).map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${title(item.workspaceId)}：${asText(item.error || item)}`)),
      outcomeError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, outcomeData ? `部分工作区结局读取失败：${outcomeError}。已读取的结局照常显示，失败部分不推断成功或完成。` : `结局读取失败：${outcomeError}。命令只显示账本口径与投递状态，不推断成功或完成。`) : null,
      mutationError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, mutationError) : null,
      notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null)
    const workspaceQuery = workspaceSearch.trim().toLocaleLowerCase()
    const portfolioReady = Array.isArray(collabRows)
    // 切换指挥站/工作区时仅展示已启用协作的目录；未启用目录统一在「批量设置」中查看与启用。
    const enabledWorkspaces = portfolioReady
      ? options.filter(row => collabRow(row.id)?.enabled === true)
      : []
    const hiddenUnenabledCount = portfolioReady
      ? options.filter(row => collabRow(row.id)?.enabled !== true).length
      : 0
    const visibleWorkspaces = enabledWorkspaces
      .filter(row => [row.title,row.path,row.id].some(value => String(value ?? '').toLocaleLowerCase().includes(workspaceQuery)))
      .sort((a,b) => Number(b.id===workspaceId)-Number(a.id===workspaceId))
    const collabFeedback = collabError
      ? h('p',{role:'alert',className:'atw-banner atw-error'},`状态读取失败：${collabError}`)
      : collabLoading ? h('p',{role:'status',className:'atw-muted'},'正在读取工作区状态…')
        : collabRows?.some(row => row.enabled == null || row.commanderKnown !== true)
          ? h('p',{role:'status',className:'atw-muted'},'部分状态无法核实，已标为未知。') : null
    const reloadButton = h('button',{type:'button',disabled:collabLoading||!workspaceId,onClick:reloadCollab},'重新检测')
    const openBulk = () => setModal({type:'batch',back:modal?.type})
    const overallRow = collabRows?.find(row => row.overallCommander)
    const overallStationId = collabRows?.find(row => row.station === true)?.workspaceId ?? overallRow?.overallStation ?? null
    // 绑定记录存在不等于会话存在：本机没有可用的总指挥会话时按「未设置」显示。
    const overallState = collabRows?.find(row => row.overallState)?.overallState ?? (overallRow ? 'ready' : 'unbound')
    // 宿主明确给出状态时才写「未设置」；没有该字段（老宿主或测试夹具）保持原来的「未知」措辞。
    const overallNote = overallState === 'session-missing' ? '未设置：绑定会话不存在' : overallState === 'unbound' && collabRows?.some(row => row.overallState) ? '未设置' : ''
    const overallKnown = options.length>0 && options.every(row => collabRow(row.id)?.commanderKnown===true)
    const modals = h(React.Fragment, null,
      modal?.type === 'chain' ? h(Modal, { title: modal.item.title || '事项详情', scope:'工作区 · '+title(modal.item.workspaceId||workspaceId), onClose: () => setModal(null), foot: 'Decision / Command / Outcome 是三条独立记录；accepted ≠ 完成。' }, h('details',null,h('summary',null,'记录标识'),h('p',{className:'atw-id'},modal.item.id||'未知')),itemView(modal.item)) : null,
      modal?.type==='guide'?h(OperationGuide,{scope:'工作区 · '+title(workspaceId),onClose:()=>setModal(null),onWorkspace:workspaceId?()=>setModal({type:'workspace'}):null,onBind,onDispatch,onTasks,canBind,canDispatch:dispatchEnabled,reason:dispatchWhy}):null,
      modal?.type === 'exec' ? h(Modal, { title: `执行详情 · ${sessionName(modal.row)}`, onClose: () => setModal(modal.returnToSessions?{type:'sessions'}:null), foot: '消息与工具统计仅来自已载入会话的内存事件，不代表完整历史或 token 计费。' }, h(ExecutionDetail, { row: modal.row, onClose: () => setModal(modal.returnToSessions?{type:'sessions'}:null), onProject })) : null,
      modal?.type==='sessions'?(()=>{
        const filteredSessions = allSessions.filter(row=>(sessionFilter==='all'||(row.activity||'unknown')===sessionFilter)&&[sessionName(withSessionBinding(row)),row.lastText].join(' ').toLocaleLowerCase().includes(sessionSearch.toLocaleLowerCase()))
        const boundSessions = filteredSessions.filter(row => boundIds.has(row.id))
        const otherSessions = filteredSessions.filter(row => !boundIds.has(row.id))
        return h(Modal,{title:'全部会话 · '+title(workspaceId),onClose:()=>setModal(null)},
          h('p',{className:'atw-scope'},'工作区 · '+title(workspaceId)+' · 已绑定协作角色置顶展示，其余历史/未绑定会话默认折叠'),
          h('label',{className:'atw-field'},'搜索会话',h('input',{type:'search','aria-label':'搜索全部会话',value:sessionSearch,onChange:e=>setSessionSearch(e.target.value)})),
          h('label',{className:'atw-field'},'活动筛选',h('select',{'aria-label':'全部会话活动筛选',value:sessionFilter,onChange:e=>setSessionFilter(e.target.value)},...Object.entries({all:'全部',running:'运行中',idle:'空闲',inactive:'非运行',unknown:'未知'}).map(([key,label])=>h('option',{key,value:key},label)))),
          boundSessions.length ? h(React.Fragment, null,
            h('div', { className: 'atw-session-group-head' }, '已绑定协作角色', h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, boundSessions.length)),
            ...boundSessions.map((row,i)=>sessionRow(row,i))) : null,
          otherSessions.length ? h('details', { className: 'atw-disclosure', open: !boundSessions.length || Boolean(sessionSearch.trim()), style: { marginTop: 10 } },
            h('summary', null, `其他会话（${otherSessions.length} 个未绑定 / 历史会话）`),
            ...otherSessions.map((row,i)=>sessionRow(row,i))) : null,
          !allSessions.length?h('p',null,wsProject?.error?'会话观察不可用，请重新检测。':'当前工作区没有已观察会话。'):(!filteredSessions.length?h('p',{className:'atw-muted'},'没有匹配的会话。'):null))
      })():null,
      modal?.type==='workspace'?h(Modal,{title:'工作区状态与身份',scope:'当前工作区 · '+title(workspaceId),onClose:()=>setModal(null)},h(WorkspaceDetails,{key:workspaceId,workspaceId,workspaces,onEnabled:()=>{setShellVersion(v=>v+1);retryCatalog?.();refresh()}})):null,
      modal?.type==='identity'?h(Modal,{title:'指挥身份与来源',width:'w640',scope:'当前工作区 · '+title(workspaceId),onClose:()=>setModal(null)},!Array.isArray(bindings)?h('p',{role:'status'},context?'身份未知，请重新检测。':'正在读取指挥身份…'):!array(bindings).some(b=>b.workspaceId===workspaceId)?h('p',null,'本工作区暂无角色绑定'):null,
        ...array(bindings).filter(b=>b.workspaceId===workspaceId).map(binding=>h('article',{key:binding.bindingId,className:'atw-member atw-identity-card'},h('span',{className:'atw-pill'},slotName(binding.slot)),h('h4',null,sessionTitle(allSessions.find(s=>s.id===binding.sessionId)||{})||'已绑定会话'),h('p',null,'模型状态：'+(binding.modelState==='ready'?'就绪':binding.modelState||'未知')),h('details',{className:'atw-disclosure'},h('summary',null,'完整绑定信息'),h('pre',{className:'atw-technical'},asText(binding))),h('div',{className:'atw-actions'},h('button',{type:'button',onClick:()=>copyIdentity(binding.sessionId)},'复制会话 ID'),h('button',{type:'button',onClick:()=>copyIdentity(binding.bindingId)},'复制绑定 ID')))),
        currentMission?h('details',null,h('summary',null,'任务分组来源证据'),h('p',null,'legacySlug：'+currentMission.slug),h('p',null,'物理路径：projects/'+currentMission.slug+'/'),h('p',{className:'atw-id'},asText(currentMission.missionIdentity||{unknownReason:'IDENTITY_UNKNOWN'})),currentMission.missionIdentity?.missionId?h('button',{type:'button',onClick:()=>copyIdentity(asText(currentMission.missionIdentity))},'复制任务分组身份'):h('p',null,uiReason('IDENTITY_UNKNOWN'))):h('p',null,'全部分组 / 尚无任务分组；会话协作不要求任务分组。'),
        h('button',{type:'button',onClick:()=>{setModal(null);onBind?.()}},'绑定指挥角色'),h('button',{type:'button',onClick:()=>setShellVersion(v=>v+1)},'重新检测指挥身份')):null,
      modal?.type === 'command' ? h(Modal, { title: '下发记录详情',scope:'工作区 · '+title(modal.command.workspaceId||workspaceId), onClose: () => setModal(null), foot: '账本未核实不等于未执行；accepted 不代表完成。' },
        commandRecord(modal.command),
        (() => { const decision = resolved.find(item => item.id === modal.command.decisionId) || attention.find(item => item.id === modal.command.decisionId); return decision ? h('article', { className: 'atw-member atw-attention-item' }, h('h3', null, `Decision · ${decision.title || '未命名事项'}`), h('p', { className: 'atw-muted' }, `${title(decision.workspaceId)} · ${date(decision.resolvedAt || decision.createdAt)}`), h('p', { style: { whiteSpace: 'pre-wrap' } }, asText(decision.response) || '尚无回复')) : h('p', { className: 'atw-muted' }, '未找到该命令对应的 Decision 记录。') })()) : null,
      // 术语（操作者定义，2026-11-28）：总指挥所在的那一个注册目录叫「指挥站」，
      // 其余承载项目指挥的注册目录叫「工作区」。两者都是宿主注册目录，区别只有一点：
      // 全局总指挥的绑定落在哪一个，哪一个就是指挥站。界面上必须用这两个词，
      // 不能把指挥站笼统说成“工作区”。
      modal?.type === 'portfolio' ? h(Modal, { title: '切换指挥站 / 工作区', width: 'w880', onClose: () => setModal(null), foot: !portfolioReady ? `正在核验 ${options.length} 个注册目录的协作状态…` : `${visibleWorkspaces.length} / ${enabledWorkspaces.length} 个已启用协作目录${hiddenUnenabledCount ? `（已隐藏 ${hiddenUnenabledCount} 个未启用目录，可在「批量设置」中管理）` : ''}` },
        h('div',{className:'atw-portfolio-toolbar'},h('input',{type:'search','aria-label':'搜索指挥站或工作区',placeholder:'搜索已启用协作的名称、目录或 ID',value:workspaceSearch,onChange:e=>setWorkspaceSearch(e.target.value)}),reloadButton,h('button',{type:'button',disabled:!workspaceId,onClick:openBulk},'批量设置')),
        collabFeedback,
        portfolioReady && !visibleWorkspaces.length ? h('div',{className:'atw-empty'},
          h('p',null,enabledWorkspaces.length ? '没有匹配的已启用指挥站或工作区。' : options.length ? `当前没有已启用协作的目录（共有 ${options.length} 个未启用注册目录）。` : '暂无注册目录。'),
          !enabledWorkspaces.length && options.length ? h('button',{type:'button',className:'atw-primary',style:{marginTop:10},disabled:!workspaceId,onClick:openBulk},'打开批量设置启用协作') : null) : null,
        portfolioReady && visibleWorkspaces.length ? h('div',{className:'atw-pgrid'},...visibleWorkspaces.map(option=>{
          const row=collabRow(option.id),selected=option.id===workspaceId,path=option.path||row?.path||option.id,station=row?.station===true
          return h('button',{type:'button',key:option.id,className:'atw-pcell','aria-current':selected||undefined,onClick:()=>{if(!selected)onWorkspace(option.id);setModal(null)}},
            h('span',{className:'atw-row'},h('strong',{className:'atw-clip'},option.title||option.id),station?h('span',{className:'atw-mini-badge'},'指挥站'):null,selected?h('span',{className:'atw-mini-badge'},'当前'):null),
            h('span',{className:'atw-id atw-muted atw-clip',title:path},path),
            h('span',{className:'atw-row'},statusChip('协作',row?.enabled,collabLoading),station?commanderChip('总指挥/指挥站',row?.overallCommander,row?.commanderKnown,collabLoading):null,commanderChip('项目指挥',row?.projectCommander,row?.commanderKnown,collabLoading)))
        })) : null) : null,
      modal?.type==='commanders'?h(Modal,{title:'指挥站与工作区的指挥',width:'w880',onClose:()=>setModal(null)},
        h('p',{className:'atw-muted'},'总指挥只有一个，它所在的那个注册目录就是「指挥站」；其余注册目录是「工作区」，每个工作区由自己的项目指挥负责。'),
        h('div',{className:'atw-commander-line'},h('div',null,h('h3',null,'全局指挥官'),overallRow?h('p',{className:'atw-muted'},'指挥站：'+title(overallStationId)):h('p',{className:'atw-muted'},overallState==='session-missing'?'未设置：原绑定指向的会话在本机不存在或为空，已按未设置处理。/ 重新设置后会新建或选择一条真实会话。':'未设置：还没有绑定全局指挥官；绑定后该目录即成为指挥站。')),commanderChip('全局总指挥',overallRow?.overallCommander,overallKnown,collabLoading, overallNote),h('button',{type:'button',disabled:!canBind,onClick:()=>{setModal(null);onOverallBind?.(overallCommander?.workspaceId===workspaceId?overallCommander.sessionId:'')}},'设置全局总指挥')),
        h('div',{className:'atw-portfolio-toolbar'},h('h3',null,'工作区的项目指挥'),reloadButton,h('button',{type:'button',disabled:!workspaceId,onClick:openBulk},'批量设置')),
        collabFeedback,
        ...options.map(option=>{const row=collabRow(option.id),binding=row?.projectCommander,station=row?.station===true;return h('div',{className:'atw-commander-line',key:option.id},h('div',null,h('strong',null,title(option.id)),station?h('span',{className:'atw-mini-badge'},'指挥站'):null,binding?h('p',{className:'atw-id atw-muted'},binding.modelState==='ready'?'模型就绪':'模型未确认'):null),commanderChip('项目指挥',binding,row?.commanderKnown,collabLoading),row?.enabled===true&&onBindWorkspace?h('button',{type:'button',onClick:()=>{setModal(null);onBindWorkspace(option.id,binding?.sessionId||'')}},binding?'更换项目指挥':'创建项目指挥'):null)})) : null,
      modal?.type==='batch'?h(Modal,{title:'批量设置（指挥站与工作区）',width:'w1080',onClose:()=>setModal({type:modal.back||'portfolio'})},
        collabFeedback,h(SafePane,{onRetry:true},h(ProjectCommanders,{key:workspaceId,workspaceId,standalone:true,workspaceList:options,statusRows:collabRows,onChanged:()=>{reloadCollab();setShellVersion(v=>v+1);retryCatalog?.();refresh()}}))) : null,
      modal?.type === 'submit' ? h(Modal, { title: '正式提交事项', width: 'w640', busy,onClose: () => setModal(null) }, createForm()) : null)
    const hostSyncBar = hostSyncWorkspace && hostSyncWorkspace.id !== workspaceId
      ? h('div', { className: 'atw-host-sync-bar', role: 'status', 'aria-label': '宿主工作区同步提示' },
          h('span', null, `宿主当前对话位于「${hostSyncWorkspace.title || hostSyncWorkspace.id}」，工作台当前查看「${title(workspaceId)}」。`),
          h('button', { type: 'button', className: 'atw-primary', onClick: () => onSyncHostWorkspace?.() }, '切换到此工作区'),
          h('button', { type: 'button', className: 'atw-link', onClick: () => onDismissHostSync?.() }, '暂不切换'))
      : null
    if (page === 'topology') {
      return h('div', { className: 'atw-cockpit-root', 'aria-busy': loading || topoLoading }, h('style', null, MANAGER_CSS), missionBar(), hostSyncBar,
        h('div', { className: 'atw-cockpit-notices', style: { padding: '0 16px' } }, banners),
        h(SafePane, { onRetry: true }, h(TopologyPage, {
          workspaceId,
          workspaces: options,
          collabRows,
          collabLoading,
          collabError,
          overviewProjects: projects,
          agentsByWorkspace: topoAgents,
          topologyLoading: topoLoading,
          onRefresh: () => { reloadCollab(); setShellVersion(v => v + 1); refresh() },
          onSelectWorkspace: id => onWorkspace?.(id),
          onEnterProject: (id, item) => onProject?.(id, item),
          onOpenExec: node => setModal({ type: 'exec', row: { ...(node.raw || {}), id: node.sessionId, title: node.title, activity: node.activity, workspaceId: node.workspaceId, projectTitle: title(node.workspaceId) } }),
          onOpenChat: onOpenHostChat ? (sessionId => onOpenHostChat(sessionId)) : null,
          onOpenCommanders: openCommanders,
          onOpenBatch: openBulk,
          onBind: () => onBind?.(),
          onQuickModelSwitch: target => onQuickModelSwitch?.(target),
          onBatchModelSwitch: () => onOpenBatchModelSwitch?.(),
        })),
        modals)
    }
    if (page === 'archive') {
      const match = value => String(value || '').toLowerCase().includes(archiveSearch.toLowerCase())
      const shownCommands = commands.filter(command => match(command.id) || match(command.operationId) || match(command.requestId) || match(command.text) || match(command.decisionId) || match(JSON.stringify(command.target)) || match(JSON.stringify(command.taskIdentity)))
      const shownResolved = resolved.filter(item => match(item.id) || match(item.title) || match(item.response))
      return h('div', { className: 'atw-cockpit-root', 'aria-busy': loading }, h('style', null, MANAGER_CSS), missionBar(), hostSyncBar,
        h('div', { className: 'atw-archive' }, banners,
          h('div', { className: 'atw-title' }, h('div', null, h('h2', null, '档案'), h('p', { className: 'atw-muted' }, '处理记录、决策与证据链 · 供复盘与追溯'))),
          h('div', { className: 'atw-row atw-archive-tools' }, h('input', { value: archiveSearch, placeholder: '搜索命令 / 决策 / 任务 ID', 'aria-label': '搜索档案', onChange: e => setArchiveSearch(e.target.value) }), h('span', { className: 'atw-mini-badge' }, `命令 ${commands.length}`), h('span', { className: 'atw-mini-badge' }, `决策 ${resolved.length}`)),
          subscription && subscription.available === false ? h('div', { role: 'alert', className: 'atw-banner atw-warning' }, `结局归因不可用：${subscription.reason || '宿主未提供事件订阅'}。运行时结局只能停在“未验证”，这不代表命令没有执行；账本口径仍是“未核实”。`) : null,
          outcomeError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, outcomeData ? `部分工作区结局读取失败：${outcomeError}。已读取的结局照常显示，失败部分不推断成功或完成。` : `结局读取失败：${outcomeError}。下列 Command 只显示账本口径与投递状态，不推断成功或完成。`) : null,
          h('h3', { className: 'atw-archive-sec' }, '处理记录 · Command'),
          h(DispatchTracking,{commands:shownCommands,workspaceId,active,refreshKey:data}),
          ...shownCommands.filter(command=>!((command.operationId||command.requestId)&&['commander','member','session'].includes(command.target?.kind))).map(commandRecord),
          !shownCommands.length ? h('div', { className: 'atw-empty' }, commands.length ? '没有匹配的命令记录。' : '尚无管理命令记录。') : null,
          h('h3', { className: 'atw-archive-sec' }, '决策记录 · Decision'),
          ...shownResolved.map(item => h('article', { className: 'atw-member atw-attention-item', key: attentionKey(item) }, h('h3', null, `Decision · ${item.title || '未命名事项'}`), h('p', { className: 'atw-muted' }, `${title(item.workspaceId)} · ${date(item.resolvedAt)} · ${item.id}`), h('p', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, asText(item.response) || '暂无回复'), item.detail ? h('details', null, h('summary', null, '原始事项说明'), h('pre', null, asText(item.detail))) : null)),
          !shownResolved.length ? h('div', { className: 'atw-empty' }, resolved.length ? '没有匹配的决策记录。' : '尚无已解决事项；在指挥舱提交回复并解决正式事项后，处理意见会保留在这里。') : null),
        h('p', { className: 'atw-muted' }, '档案只读：追溯不改变任何状态。'), modals)
    }
    const ledgerProjects = array(wsProject?.ledger?.projects)
    const allLedgerTasks = ledgerProjects.flatMap(proj => array(proj?.tasks).map(task => ({ ...task, _projectSlug: proj.slug || 'default', _projectTitle: proj.goal || proj.title || proj.slug || 'default' })))
    const taskCounts = { total: allLedgerTasks.length, done: 0, in_progress: 0, review: 0, blocked: 0, pending: 0 }
    for (const t of allLedgerTasks) {
      if (t.status === 'done' || t.status === 'completed') taskCounts.done += 1
      else if (t.status === 'in_progress') taskCounts.in_progress += 1
      else if (t.status === 'review') taskCounts.review += 1
      else if (t.status === 'blocked') taskCounts.blocked += 1
      else taskCounts.pending += 1
    }
    const completionPct = taskCounts.total ? Math.round((taskCounts.done / taskCounts.total) * 100) : 0
    const statusOrder = { in_progress: 0, blocked: 1, review: 2, pending: 3, done: 4, completed: 4 }
    const statusTextMap = { in_progress: '进行中', review: '待审核', blocked: '阻塞', pending: '待开始', done: '已完成', completed: '已完成' }
    const activeTasks = allLedgerTasks
      .filter(t => ['in_progress', 'review', 'blocked'].includes(t.status))
      .sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || String(b.progress_updated_at || b.updated_at || '').localeCompare(String(a.progress_updated_at || a.updated_at || '')))
    const orderedAllTasks = [...allLedgerTasks]
      .sort((a, b) => (statusOrder[a.status] ?? 9) - (statusOrder[b.status] ?? 9) || String(b.progress_updated_at || b.updated_at || '').localeCompare(String(a.progress_updated_at || a.updated_at || '')))
    const visibleBoardTasks = progressShowAll ? orderedAllTasks : activeTasks
    const assigneeInfo = task => {
      const assignee = task?.assignee
      let matchedSession = assignee ? allSessions.find(s => s.id === assignee) : null
      let matchedBinding = assignee ? array(bindings).find(b => b.sessionId === assignee || b.slot === assignee) : null
      if (!matchedBinding && task?.role) {
        const roleSlot = String(task.role).startsWith('role:') ? task.role : `role:${task.role}`
        matchedBinding = array(bindings).find(b => b.slot === roleSlot) || null
      }
      if (!matchedSession && matchedBinding?.sessionId) {
        matchedSession = allSessions.find(s => s.id === matchedBinding.sessionId) || null
      }
      const label = matchedBinding
        ? `${slotName(matchedBinding.slot)}${matchedSession?.title && matchedSession.title !== matchedBinding.sessionId ? ' · ' + matchedSession.title : ''}`
        : matchedSession ? sessionName(withSessionBinding(matchedSession))
        : (assignee || (task?.role ? `待认领 (${task.role})` : '未指派'))
      const exec = matchedSession?.execution || {}
      const latestToolName = typeof exec.latestTool === 'string' ? exec.latestTool : (exec.latestTool?.name || '')
      const liveHint = (exec.phase === 'tool_calling' || exec.phase === 'tool') && latestToolName ? `工具:${latestToolName}`
        : exec.phase === 'working' ? '工作中'
        : matchedSession?.activity === 'running' ? '运行中' : ''
      return { label, activity: matchedSession?.activity || (assignee ? 'unknown' : 'inactive'), liveHint, sessionId: matchedSession?.id || matchedBinding?.sessionId || null }
    }
    const progressOverview = taskCounts.total > 0
      ? h('section', { className: 'atw-progress-panel', 'aria-label': '项目任务板与实时进展' },
          h('div', { className: 'atw-progress-head' },
            h('h2', null, '项目任务板 · 实时进展'),
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': completionPct === 100 ? 'ready' : 'unknown' }, `${taskCounts.done}/${taskCounts.total}（${completionPct}%）`),
            h('div', { className: 'atw-progress-track', role: 'progressbar', 'aria-valuenow': completionPct, 'aria-valuemin': 0, 'aria-valuemax': 100, 'aria-label': '总体任务完成进度' },
              h('div', { className: 'atw-progress-fill', style: { width: `${completionPct}%` } })),
            taskCounts.in_progress ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, `进行中 ${taskCounts.in_progress}`) : null,
            taskCounts.review ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown' }, `待审核 ${taskCounts.review}`) : null,
            taskCounts.blocked ? h('span', { className: 'atw-mini-badge atw-danger' }, `阻塞 ${taskCounts.blocked}`) : null,
            taskCounts.pending ? h('span', { className: 'atw-mini-badge' }, `待开始 ${taskCounts.pending}`) : null,
            h('span', { className: 'atw-spacer' }),
            h('button', { type: 'button', className: 'atw-link', onClick: () => setProgressShowAll(v => !v) }, progressShowAll ? '只看推进中' : `显示全部 (${taskCounts.total})`),
            h('button', { type: 'button', className: 'atw-link', onClick: onTasks }, '打开完整看板')),
          ledgerProjects.length > 1 ? h('div', { className: 'atw-progress-projects' },
            ...ledgerProjects.slice(0, 6).map(proj => {
              const list = array(proj.tasks)
              const done = list.filter(t => t.status === 'done' || t.status === 'completed').length
              const activeCnt = list.filter(t => ['in_progress', 'review', 'blocked'].includes(t.status)).length
              const pct = list.length ? Math.round((done / list.length) * 100) : 0
              return h('span', { key: proj.slug, className: 'atw-progress-proj' },
                h('strong', null, proj.slug),
                h('span', { className: 'atw-muted' }, `${done}/${list.length} (${pct}%)`),
                activeCnt ? h('span', { className: 'atw-mini-badge' }, `推进中 ${activeCnt}`) : null)
            })) : null,
          visibleBoardTasks.length ? h('div', { className: 'atw-progress-rows' },
            ...(progressExpanded ? visibleBoardTasks : visibleBoardTasks.slice(0, 6)).map(task => {
              const who = assigneeInfo(task)
              const stageLabel = [task.stage, Number.isInteger(task.progress_percent) ? `${task.progress_percent}%` : ''].filter(Boolean).join(' · ')
              const rawNote = task.progress_note || task.block_reason || task.summary || (task.status === 'review' ? '已提交，等待独立评审' : task.status === 'blocked' ? '任务阻塞，待处理' : task.status === 'pending' ? '待前置或认领开工' : '执行中（尚未上报阶段进展）')
              const updatedHint = task.progress_updated_at ? ` · ${date(task.progress_updated_at)}` : ''
              const progressText = `${rawNote}${updatedHint}`
              return h('div', { key: `${task._projectSlug}:${task.id}`, className: 'atw-progress-row' },
                h('span', { className: `atw-cb ${task.status === 'blocked' ? 'err' : task.status === 'review' ? 'info' : task.status === 'completed' || task.status === 'done' ? 'ok' : task.status === 'in_progress' ? 'ok' : ''}` }, statusTextMap[task.status] || task.status),
                h('span', { className: 'atw-progress-row-title', title: `${task._projectSlug} / ${task.id} · ${task.title}` },
                  h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, `${task.id} · ${task.title}`),
                  stageLabel ? h('span', { className: 'atw-stage-pill' }, stageLabel) : null),
                h('span', { className: 'atw-progress-row-who', title: `${who.label}${who.liveHint ? ' · ' + who.liveHint : ''}` },
                  h('i', { className: `atw-dot ${who.activity}` }),
                  h('span', { style: { overflow: 'hidden', textOverflow: 'ellipsis' } }, who.label),
                  who.liveHint ? h('span', { className: 'atw-progress-live' }, who.liveHint) : null),
                h('span', { className: 'atw-progress-row-sum', title: progressText }, progressText),
                h('button', { type: 'button', className: 'atw-link', onClick: () => onProject?.(workspaceId, { slug: task._projectSlug, taskId: task.id }) }, '查看'))
            })) : h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12.5 } }, taskCounts.done === taskCounts.total ? '当前工作区所有已登记任务均已完成。' : `当前无进行中/待审核/阻塞任务，尚有 ${taskCounts.pending} 项待开始任务；可点右上角「显示全部」查看。`),
          visibleBoardTasks.length > 6 ? h('button', { type: 'button', className: 'atw-link', style: { alignSelf: 'flex-start' }, onClick: () => setProgressExpanded(v => !v) }, progressExpanded ? '收起为前 6 项' : `展开全部 ${visibleBoardTasks.length} 项任务`) : null)
      : (allSessions.length > 0 ? h('section', { className: 'atw-progress-panel', 'aria-label': '项目任务板提示' },
          h('div', { className: 'atw-progress-head' },
            h('h2', null, '项目任务板 · 暂无已登记任务'),
            h('span', { className: 'atw-spacer' }),
            h('button', { type: 'button', className: 'atw-link', onClick: onTasks }, '打开任务看板')),
          h('p', { className: 'atw-muted', style: { margin: 0, fontSize: 12.5 } }, `当前工作区有 ${allSessions.length} 个会话，但尚未登记任务账本（projects/<slug>/tasks.json）。各角色可使用共享任务板工具 project_board_read / task_progress_update 同步阶段进展。`)) : null)
    async function toggleAutoDecision(nextEnabled) {
      if (!workspaceId || autoDecisionBusy) return
      setAutoDecisionBusy(true); setMutationError('')
      try {
        await api({ workspaceId, action: 'auto-decision-config', policy: { enabled: Boolean(nextEnabled) } })
        setAutoDecisionRev(v => v + 1)
        if (nextEnabled) {
          await api({ workspaceId, action: 'auto-decision-run', force: true }).catch(() => null)
          refresh()
          setAutoDecisionRev(v => v + 1)
        }
      } finally {
        if (alive.current) setAutoDecisionBusy(false)
      }
    }
    async function updateAutoDecisionPolicy(patch) {
      if (!workspaceId || autoDecisionBusy) return
      setAutoDecisionBusy(true); setMutationError('')
      try {
        await api({ workspaceId, action: 'auto-decision-config', policy: patch })
        setAutoDecisionRev(v => v + 1)
      } finally {
        if (alive.current) setAutoDecisionBusy(false)
      }
    }
    async function runAutoDecision(opts = {}) {
      if (!workspaceId || autoDecisionBusy) return null
      setAutoDecisionBusy(true); setMutationError(''); setNotice('')
      try {
        const res = await api({ workspaceId, action: 'auto-decision-run', force: true, ...(opts?.slug ? { slug: opts.slug } : {}), ...(opts?.taskId ? { taskId: opts.taskId } : {}) })
        refresh()
        setAutoDecisionRev(v => v + 1)
        const s = res?.summary || {}
        setNotice(`自动决策巡检完成：通过 ${s.approved || 0} · 退回返工 ${s.rejected || 0} · 派审 ${s.dispatched || 0} · 升级人工 ${s.escalated || 0}。`)
        return res
      } finally {
        if (alive.current) setAutoDecisionBusy(false)
      }
    }
    async function quickBlockTask({ workspaceId: targetWsId, slug: targetSlug, taskId, reason }) {
      await api({ workspaceId: targetWsId, action: 'command', argv: ['block-task', targetSlug, taskId, '--reason', reason] })
      refresh()
    }
    async function quickReviewTask({ workspaceId: targetWsId, slug: targetSlug, taskId, reviewer, approve, feedback }) {
      await api({ workspaceId: targetWsId, action: 'command', argv: ['review-task', targetSlug, taskId, '--reviewer', reviewer, approve ? '--approve' : '--reject', '--feedback', feedback] })
      refresh()
    }
    return h('div', { className: 'atw-cockpit-root', 'aria-busy': loading }, h('style', null, MANAGER_CSS), missionBar(), hostSyncBar,
      h('div', { className: 'atw-cockpit-wrap' }, h('div',{className:'atw-cockpit-notices'},banners),
        h(QuickActionCenter, {
          workspaceId,
          workspaces: options,
          projects,
          bindings: array(bindings),
          autoDecision,
          autoDecisionBusy,
          onToggleAutoDecision: toggleAutoDecision,
          onUpdateAutoDecisionPolicy: updateAutoDecisionPolicy,
          onRunAutoDecision: runAutoDecision,
          busy: busy || loading,
          onResumeTask: payload => onResumeTask?.(payload),
          onBlockTask: quickBlockTask,
          onReviewTask: quickReviewTask,
          onOpenTask: (wsId, item) => onProject?.(wsId, item),
          onQuickModelSwitch: target => onQuickModelSwitch?.(target),
          onOpenBatchModelSwitch: () => onOpenBatchModelSwitch?.(),
          onOpenChat: onOpenHostChat,
        }),
        progressOverview,
        h('div', { className: 'atw-cockpit'+(!teamRows.length?' has-empty-team':'')+(!commands.length?' has-empty-outcomes':'') },
          h('section', { className: 'atw-zone atw-zone-queue', 'aria-label': '待你决定' },
            h('div', { className: 'atw-zone-head' }, h('h2', null, '待你决定'), h('span', { className: 'atw-cb info' }, '全局 '+totalCount), h('span', { className: 'atw-muted', style: { fontSize: 12 } }, '按优先级与更新时间排序'), h('span', { className: 'atw-spacer' }), workspaceId ? h('button', { type: 'button', disabled: busy || autoDecisionBusy, onClick: () => runAutoDecision({}) }, autoDecisionBusy ? '巡检中…' : '🤖 全自动巡检') : null, h('button', { type: 'button', onClick: () => setModal({ type: 'submit' }) }, '＋ 正式提交')),
            h('div', { className: 'atw-qlist' },
              ...(expandedQueue?queueItems:queueItems.slice(0,5)).map(item => h('article', { key: attentionKey(item), className: 'atw-qcard' },
                prioBadge(item),
                h('div', { className: 'atw-qttl' }, item.title || '未命名事项', item.preflight ? h('span', { className: `atw-cb ${item.preflight.tone === 'warn' ? 'info' : item.preflight.tone}`, style: { marginLeft: 8, fontSize: 11 }, title: item.preflight.reason }, item.preflight.label) : null),
                h('div', { className: 'atw-qmeta' }, `工作区 · ${title(item.workspaceId)} · ${sourceLabel[item.source] || item.source || '未知来源'} · ${date(item.createdAt || item.updatedAt)}`),
                h('div', { className: 'atw-qwhy' }, item.preflight ? `预检结论：${item.preflight.reason}` : `介入原因：${asText(item.reason) || '未提供'}。建议：`, item.preflight ? null : h('strong', null, asText(item.suggestedAction) || '未提供')),
                h('div', { className: 'atw-qrel' }, downstream(item).length ? `下游 ${downstream(item).map(command => `${command.id} ${{ submitted: '已提交', accepted: '已接收', failed: '投递失败' }[command.status] || command.status}`).join(' · ')}` : '下游命令：无'),
                h('div', { className: 'atw-qgo' }, h('button', { type: 'button', className: 'atw-primary', onClick: () => setModal({ type: 'chain', item }) }, kindAction[item.kind] || '处理'), h('button', { type: 'button', className: 'atw-link', onClick: () => setModal({ type: 'chain', item }) }, '证据')))),
              suggestions.length ? h('div', { className: 'atw-qsep' }, '建议关注 · 不计入上方计数') : null,
              ...suggestions.map(item => h('article', { key: attentionKey(item), className: 'atw-qcard suggested' },
                h('span', { className: 'atw-prio PX' }, '观'),
                h('div', { className: 'atw-qttl' }, item.title || '未命名事项'),
                h('div', { className: 'atw-qmeta' }, `${title(item.workspaceId)} · 观察信息 · ${date(item.createdAt || item.updatedAt)}`),
                h('div', { className: 'atw-qgo' }, h('button', { type: 'button', onClick: () => setModal({ type: 'chain', item }) }, '核查')))),
              !queueItems.length && !suggestions.length ? h('div', { className: 'atw-empty' }, data ? '目前没有正式待处理事项；需要人工决定时，点「＋ 正式提交」。' : '等待管理数据。') : null),queueItems.length>5?h('button',{type:'button',className:'atw-queue-toggle','aria-expanded':expandedQueue,onClick:()=>{setExpandedQueue(v=>!v);try{globalThis.localStorage?.setItem('dsh-agent-team.queue-expanded',String(!expandedQueue))}catch{}}},expandedQueue?'收起为前 5 条':'查看全部（'+queueItems.length+'）'):null),
          h('section', { className: 'atw-zone atw-zone-team'+(!teamRows.length?' is-empty':''), 'aria-label': '团队实时板' },
            h('div', { className: 'atw-zone-head' }, h('h2', null, '团队实时板'), h('span', { className: 'atw-scope' },'工作区 · '+title(workspaceId)),h('button',{type:'button',onClick:onCollaboration},'会话协作')),
            h('div', { className: 'atw-teamlist' }, ...teamRows.slice(0,8).map((row,i)=>sessionRow(row,i,true)),!teamRows.length?h('p',null,wsProject?.error?'会话观察不可用，请重新检测。':data?'当前工作区没有活跃或已绑定协作成员。':'等待会话观察数据。'):null),
            h('button',{type:'button',className:'atw-team-more',onClick:()=>setModal({type:'sessions'})},'全部会话（'+(data&&!wsProject?.error?allSessions.length:'未知')+'）'),
            h('div', { className: 'atw-team-foot' },'● 运行中 · ● 空闲 · ○ 非运行/未载入 · ？未知 · 非运行不代表完成')),
          h('section', { className: 'atw-zone-out'+(!commands.length?' is-empty':''), 'aria-label': '最近结局' },
            h('div', { className: 'atw-zone-head' }, h('h2', null, '最近结局'), h('span', { className: 'atw-muted', style: { fontSize: 13 } }, '结局以审核证据为准 · 点条目看决策链')),
            h(DispatchTracking,{commands,workspaceId,active,recent:true,refreshKey:data}),
            h('div', { className: 'atw-outcomes' }, ...commands.filter(command=>!((command.operationId||command.requestId)&&['commander','member','session'].includes(command.target?.kind))).slice(0, 3).map(command => {
              const runtime = commandRuntime(command)
              const tone = runtime.key === 'succeeded' ? 'ok' : ['failed', 'interrupted'].includes(runtime.key) ? 'err' : 'unknown'
              return h('button', { type: 'button', key: command.id, className: `atw-outcome ${tone}`, onClick: () => setModal({ type: 'command', command }) },
                h('span', { className: 'atw-oic' }, tone === 'ok' ? '✔' : tone === 'err' ? '✘' : '?'),
                h('span', null, h('span', { className: 'atw-ot' }, `${command.id || '未知 ID'} · ${commandLabel(command)}`), h('span', { className: 'atw-od', title: runtime.reasonText }, runtime.reasonText)))
            }), !commands.length ? h('p', { className: 'atw-muted' }, '尚无管理命令记录。') : null)))),
      modals)
  }
  const BatchBoard = createBatchBoardPanel(React, {
    api,
    date,
    batchDraftState,
    batchDraftKey,
    batchDraftParse,
    batchDraftTemplate,
    nextBatchDraft,
    applyBatchDraftResult,
  })
  const CONTEXT_FIELDS = [['goal', '项目目标'], ['stack', '技术栈'], ['architecture', '架构说明'], ['development', '开发规范'], ['execution', '执行规范'], ['plan', '当前计划'], ['knownIssues', '已知问题']]
  function ProjectContext({ workspaceId, enabled, writable }) {
    const [context, setContext] = useState(null)
    const [draft, setDraft] = useState({})
    const [decision, setDecision] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [revision, setRevision] = useState(0)
    const pending = useRef(false)
    const controller = useRef(null)
    useEffect(() => {
      if (!enabled || !workspaceId) return
      const request = new AbortController()
      controller.current = request
      setBusy(true); setError('')
      api({ action: 'context', workspaceId }, request.signal).then(result => {
        if (request.signal.aborted) return
        setContext(result.context || {}); setDraft(Object.fromEntries(CONTEXT_FIELDS.map(([key]) => [key, asText(result.context?.[key])])))
      }).catch(err => { if (!request.signal.aborted) setError(err.message || String(err)) }).finally(() => { if (!request.signal.aborted) setBusy(false) })
      return () => request.abort()
    }, [workspaceId, enabled, revision])
    async function save(action) {
      if (!enabled || !writable || busy || pending.current) return
      if (action === 'context-decision' && !decision.trim()) { setError('请填写技术决策。'); return }
      pending.current = true; setBusy(true); setError(''); setNotice('')
      const request = controller.current
      try {
        const result = await api({ action, workspaceId, ...(action === 'context-save' ? { context: Object.fromEntries(CONTEXT_FIELDS.map(([key]) => [key, draft[key] || ''])) } : { text: decision.trim() }) }, request?.signal)
        if (request?.signal.aborted) return
        if (result.context) setContext(result.context)
        else if (action === 'context-save') setContext(old => ({ ...old, ...draft }))
        else if (result.decision) setContext(old => ({ ...old, decisions: [...array(old?.decisions), result.decision] }))
        else setRevision(old => old + 1)
        if (action === 'context-decision') setDecision('')
        setNotice(action === 'context-save' ? '人工项目背景已保存。' : '技术决策已追加。')
      } catch (err) { if (!request?.signal.aborted) setError(err.message || String(err)) }
      finally { pending.current = false; if (!request?.signal.aborted) setBusy(false) }
    }
    return h('section', { className: 'atw-section', 'aria-label': '项目背景' }, h('h3', null, '项目背景'),
      h('p', { className: 'atw-muted' }, '人工维护的管理元数据，集中存放于配置 root；不写入其他工作区文件，不自动注入 Agent。'),
      !writable ? h('p', { className: 'atw-muted' }, '此项目未启用 tracker，项目背景仅供读取，不可保存或追加决策。') : null,
      !enabled ? h('p', { className: 'atw-muted' }, '服务尚未提供 project-context 能力，表单不可用。') : null,
      error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error, !context ? h('button', { disabled: busy, onClick: () => setRevision(old => old + 1) }, '重新读取') : null) : null,
      notice ? h('p', { role: 'status' }, notice) : null,
      h('form', { onSubmit: e => { e.preventDefault(); save('context-save') } }, ...CONTEXT_FIELDS.map(([key, label]) => h('label', { className: 'atw-field', key }, h('span', null, label), h('textarea', { value: draft[key] || '', maxLength: 20000, disabled: !enabled || !writable || busy || !context, onChange: e => setDraft(old => ({ ...old, [key]: e.target.value })) }))), h('button', { type: 'submit', className: 'atw-primary', disabled: !enabled || !writable || busy || !context }, busy ? '处理中…' : '保存人工项目背景')),
      h('h3', null, '技术决策日志'), ...array(context?.decisions).map((item, index) => h('article', { className: 'atw-event', key: item.id || index }, h('p', { className: 'atw-muted' }, `${date(item.time)} · ${item.id || ''}`), h('pre', null, asText(item.text)))),
      h('form', { onSubmit: e => { e.preventDefault(); save('context-decision') } }, h('label', { className: 'atw-field' }, h('span', null, '追加技术决策'), h('textarea', { value: decision, required: true, maxLength: 12000, disabled: !enabled || !writable || busy || !context, onChange: e => setDecision(e.target.value) })), h('button', { type: 'submit', disabled: !enabled || !writable || busy || !context || !decision.trim() }, '追加决策日志')))
  }
  const P0Workbench = createP0WorkbenchPanel(React, { api, array })
  const ModelDispatch = createModelDispatchPanel(React, {
    api,
    modelApi,
    array,
    MODEL_CSS,
    MODEL_ERROR_CODES,
    MODEL_ERROR_TEXT,
  })
  function DraftPage({workspaceId,active,missionScope,contextKey=''}){
    const draftKey='dsh-agent-team.ai-local.v1:'+JSON.stringify([workspaceId,contextKey,missionScope])
    const saved=()=>{try{return JSON.parse(globalThis.localStorage?.getItem(draftKey)||'{}')||{}}catch{return {}}}
    const [kind,setKind]=useState(()=>saved().kind||'command-message'),[text,setText]=useState(()=>saved().texts?.[saved().kind||'command-message']||'')
    function edit(value){setText(value);try{const old=saved();globalThis.localStorage?.setItem(draftKey,JSON.stringify({kind,texts:{...old.texts,[kind]:value}}))}catch{}}
    function choose(next){setKind(next);setText(saved().texts?.[next]||'');try{const old=saved();globalThis.localStorage?.setItem(draftKey,JSON.stringify({...old,kind:next}))}catch{}}
    return h('section',null,h('label',{className:'atw-field'},'草稿类型',h('select',{'aria-label':'AI草稿类型',value:kind,onChange:e=>choose(e.target.value)},...['command-message','task','role-prompt'].map((v,i)=>h('option',{key:v,value:v},['指挥消息','任务','角色提示词'][i])))),
      h('label',{className:'atw-field'},'本地草稿（可编辑）',h('textarea',{'aria-label':'本地AI草稿',value:text,onChange:e=>edit(e.target.value)})),
      h(DraftAssistant,{workspaceId,kind,contextKey:'standalone',value:text,onApply:edit,active,missionScope}))
  }

  function SessionCollaboration({ ctx, workspaceId, workspaces, workspaceOptions = null, hiddenWorkspaceCount = 0, workspaceDisabledNotice = '', onSelectWorkspace = null, active, roots, selectedSession, onSelectSession, missionScope, roleEntry, onBindingsChange, onOpenConversation }) {
    const storageKey = `dsh-agent-team.collaboration.v1:${workspaceId}`
    // Bindings are globally unique. Keep one journal across workspace selectors
    // so choosing the same source in another view cannot bypass its uncertainty.
    const messageStorageKey = 'dsh-agent-team.collaboration.messages.v1'
    function readMessageJournal() {
      try {
        if (typeof globalThis.localStorage?.getItem !== 'function' || typeof globalThis.localStorage?.setItem !== 'function') throw new Error('本地持久存储不可用')
        const raw = globalThis.localStorage.getItem(messageStorageKey)
        if (!raw) return { records: {}, error: '' }
        const value = JSON.parse(raw)
        if (value?.version !== 1 || !value.records || typeof value.records !== 'object' || Array.isArray(value.records)) throw new Error('发送恢复记录格式不完整')
        for (const [id, row] of Object.entries(value.records)) {
          if (!row?.workspaceId || row.sourceBindingId !== id || !row.requestId || row.payload?.requestId !== row.requestId || row.payload?.sourceBindingId !== id || !['command-message-send', 'command-message-reply'].includes(row.payload?.action) || typeof row.payload?.body !== 'string' || row.source?.bindingId !== id || !row.source?.workspaceId || !row.source?.sessionId || !row.target?.sessionId) throw new Error('发送恢复记录不能确认，已停止新发送')
        }
        return { records: value.records, error: '' }
      } catch (error) { return { records: {}, error: error.message } }
    }
    const saved = () => { try { const value = JSON.parse(globalThis.localStorage?.getItem(storageKey) || '{}'); return value && typeof value === 'object' && !Array.isArray(value) ? value : {} } catch { return {} } }
    const [bindings, setBindings] = useState([])
    const [slotRevisions, setSlotRevisions] = useState(null)
    const [bindingsFresh, setBindingsFresh] = useState(false)
    const [pickerRoots, setPickerRoots] = useState([])
    const [pickerIssues, setPickerIssues] = useState({})
    const [capability, setCapability] = useState(null)
    const [rootError, setRootError] = useState('')
    const [rootErrorSection,setRootErrorSection] = useState('service')
    const [messageError, setMessageError] = useState('')
    const [notice, setNotice] = useState('')
    const [busy, setBusy] = useState(false)
    const [detection, setDetection] = useState(0)
    const [mode, setMode] = useState('existing')
    const [flowStep,setFlowStep] = useState(()=>saved().ensure?.operation?.state==='created'?'confirm':'choose')
    const [section,setSection] = useState('binding')
    const [sessionId, setSessionId] = useState('')
    const [provider, setProvider] = useState('')
    const [model, setModel] = useState('')
    const [effort, setEffort] = useState('')
    const [catalog, setCatalog] = useState(null)
    const [catalogError, setCatalogError] = useState('')
    const [title, setTitle] = useState('')
    const [selectionAck, setSelectionAck] = useState(false)
    const [slot, setSlot] = useState('project-commander')
    const [bindAck, setBindAck] = useState(false)
    const [rootWork, setRootWork] = useState(() => saved().ensure || null)
    const [bindWork, setBindWork] = useState(() => saved().bind || null)
    const [modelObservation, setModelObservation] = useState(null)
    const [repairWork, setRepairWork] = useState(() => saved().repair || null)
    const [sourceId, setSourceId] = useState('')
    const [target, setTarget] = useState(null)
    const [sourceQuery, setSourceQuery] = useState('')
    const [targetQuery, setTargetQuery] = useState('')
    const [body, setBody] = useState('')
    const messageAdoption=useRef(null)
    const [replyTo, setReplyTo] = useState(null)
    const [items, setItems] = useState([])
    const [pendingMessage, setPendingMessage] = useState(null)
    const [journalError, setJournalError] = useState(() => readMessageJournal().error)
    const [pendingCount, setPendingCount] = useState(() => Object.keys(readMessageJournal().records).length)
    const alive = useRef(true), generation = useRef(0), flight = useRef(false)
    const sourceSelection = useRef(null)
    const draftCache = useRef(null)
    // S5: human text belongs to workspace/source/reply, while target changes
    // invalidate AI proposals independently. Workspace changes clear recipients.
    const messageDraftKey = (sender, _recipient, reply) => JSON.stringify([workspaceId,
      sender ? [sender.bindingId,sender.sessionId,sender.workspaceId,sender.revision] : null,
      reply?.messageId || null])
    function readMessageDrafts() {
      if (draftCache.current) return draftCache.current
      const raw = globalThis.localStorage?.getItem(`dsh-agent-team.collaboration.drafts.v1:${workspaceId}`)
      const value = raw ? JSON.parse(raw) : {version:1,entries:{}}
      if (value?.version !== 1 || !value.entries || Array.isArray(value.entries) || typeof value.entries !== 'object'
        || Object.values(value.entries).some(text => typeof text !== 'string' || text.length > 30000)) throw new Error('消息草稿存储无法确认，请保留原文后核对本地存储。')
      draftCache.current = value
      return value
    }
    function restoreDraft(sender, recipient = null, reply = null) {
      try { return readMessageDrafts().entries[messageDraftKey(sender,recipient,reply)] ?? '' }
      catch (error) { setMessageError(error.message); return '' }
    }
    function editBody(text, recipient = replyTo ? replyTo.source || target : target, reply = replyTo, sender = sourceSelection.current) {
      setBody(text)
      if (!sender) return
      try {
        const drafts = readMessageDrafts(), key = messageDraftKey(sender,recipient,reply)
        const entries = {...drafts.entries}; if (text) entries[key] = text; else delete entries[key]
        draftCache.current = {version:1,entries}
        const storageKey = `dsh-agent-team.collaboration.drafts.v1:${workspaceId}`, encoded = JSON.stringify(draftCache.current)
        if (typeof globalThis.localStorage?.setItem !== 'function') throw new Error('本地存储不可用')
        globalThis.localStorage.setItem(storageKey,encoded)
        if (globalThis.localStorage.getItem(storageKey) !== encoded) throw new Error('草稿未持久保存')
      } catch (error) { setMessageError(`消息草稿未能持久保存，请保留原文：${error.message}`) }
    }
    function chooseTarget(row) {
      if (row && !permitted(row)) return
      const text = restoreDraft(sourceSelection.current,row) || (!target && !replyTo ? body : '')
      setTarget(row); editBody(text,row,null)
    }
    const latest = useRef({ workspaceId, sourceId, active })
    latest.current = { workspaceId, sourceId, active }
    const valid = (ticket, source) => alive.current && generation.current === ticket && latest.current.workspaceId === workspaceId && latest.current.active && (source === undefined || latest.current.sourceId === source)
    function saveMessageHandle(selected, handle, expectedId) {
      try {
        const journal = readMessageJournal()
        if (journal.error) throw new Error(journal.error)
        const existing = journal.records[selected]
        if (existing && existing.requestId !== expectedId) throw new Error('该来源已有另一条未决发送，不能覆盖其请求标识')
        if (handle) journal.records[selected] = handle
        else delete journal.records[selected]
        const encoded = JSON.stringify({ version: 1, records: journal.records })
        globalThis.localStorage.setItem(messageStorageKey, encoded)
        if (globalThis.localStorage.getItem(messageStorageKey) !== encoded) throw new Error('发送记录未能持久保存')
        if (alive.current) { setJournalError(''); setPendingCount(Object.keys(journal.records).length) }
      } catch (error) {
        if (alive.current) setJournalError(`持久发送记录不可用，已停止新发送：${error.message}`)
        throw error
      }
    }
    function restoreMessageHandle(selected) {
      const journal = readMessageJournal()
      setJournalError(journal.error); setPendingCount(Object.keys(journal.records).length)
      const handle = journal.records[selected] || null
      setPendingMessage(handle)
      if (handle) {
        setBody(handle.payload.body); setTarget(handle.target)
        setReplyTo(handle.payload.replyToMessageId ? { messageId: handle.payload.replyToMessageId, senderSessionId: handle.target.sessionId } : null)
      }
      return handle
    }
    function matchingReceipt(handle, message) {
      return message?.messageId && message.requestId === handle.requestId && message.senderSessionId === handle.source.sessionId && message.recipientSessionId === handle.target.sessionId && message.body === handle.payload.body
    }
    function recordMessageReceipt(handle, message) {
      if (!matchingReceipt(handle, message)) throw new Error('回执未能对应原始来源、目标和请求，请继续查证')
      const resolved = ['accepted', 'rejected'].includes(message.deliveryState)
      if(handle.draftAdoption)recordDraftOperation(handle.draftAdoption,handle.requestId,message.deliveryState)
      const next = { ...handle, messageId: message.messageId, deliveryState: message.deliveryState }
      saveMessageHandle(handle.sourceBindingId, resolved ? null : next, handle.requestId)
      return resolved ? null : next
    }
    const rememberWork = (kind, value) => {
      try {
        if (typeof globalThis.localStorage?.setItem !== 'function') throw new Error('存储不可用')
        const raw = globalThis.localStorage.getItem(storageKey)
        const previous = raw ? JSON.parse(raw) : {}
        if (!previous || typeof previous !== 'object' || Array.isArray(previous)) throw new Error('原操作恢复记录无法确认')
        const encoded = JSON.stringify({ ...previous, [kind]: value })
        globalThis.localStorage.setItem(storageKey, encoded)
        if (globalThis.localStorage.getItem(storageKey) !== encoded) throw new Error('写入未持久保存')
      } catch (error) { throw new Error(`操作恢复记录无法安全保存，请查证原操作：${error.message}`) }
      if (kind === 'ensure') setRootWork(value); else if (kind === 'repair') setRepairWork(value); else setBindWork(value)
    }
    const uncertain = rootOperationUncertain
    const source = bindings.find(row => row.bindingId === sourceId)
    const workspaceLabel = id => workspaces.find(row => row.id === id)?.title || id
    const roleLabel = row => slotName(row.slot)
    const modelLabel = row => row.modelState === 'ready' ? '模型就绪' : '待设置模型'
    const label = row => roleLabel(row) + ' · ' + workspaceLabel(row.workspaceId) + ' · ' + modelLabel(row)
    const pickerRow = row => row && pickerIssues[row.workspaceId] ? {...row,error:pickerIssues[row.workspaceId]} : row
    async function copyPickerId(value) {
      try {
        if (!globalThis.navigator?.clipboard?.writeText) throw new Error('剪贴板不可用，请在详情中手动复制')
        await globalThis.navigator.clipboard.writeText(value)
        if (alive.current) setNotice('已复制')
      } catch (error) { if (alive.current) setMessageError(error.message || '复制失败，请在详情中手动复制') }
    }
    function bindingPicker(kind) {
      return renderSessionPicker({h,kind,bindings:bindings.map(pickerRow),source:pickerRow(source),chosen:pickerRow(kind==='source'?source:target),
        query:kind==='source'?sourceQuery:targetQuery,roots:[...array(roots),...pickerRoots],workspaces,bindingsFresh,busy,
        onQuery:kind==='source'?setSourceQuery:setTargetQuery,
        onChoose:row=>kind==='source'?chooseSource(row?.bindingId || ''):chooseTarget(row),onCopy:copyPickerId})
    }
    const currentTarget = bindings.find(row => row.bindingId === target?.bindingId)
    const targetFresh = target && currentTarget?.revision === target.revision && currentTarget?.sessionId === target.sessionId
    const sourceReady = !!source && !sessionPickerReason({row:pickerRow(source),bindings,kind:'source',bindingsFresh})
    const permitted = row => sourceReady && !sessionPickerReason({row:pickerRow(row),source,bindings,kind:'target',bindingsFresh})
    const {current:previous,revision:expectedRevision} = roleBindingPreview({workspaceId,slot,bindings,slotRevisions})
    const candidateReceipt = rootWork?.operation?.state === 'created' ? rootWork : rootWork?.creationReceipt
    const candidate = candidateReceipt?.operation?.sessionId || candidateReceipt?.sessionId || null
    const completionValid = bindingReceiptMatches({receipt:bindWork?.operation?.binding,input:bindWork?.input,workspaceId,slot,candidate,bindings,bindingsFresh})
    useEffect(()=>{if(completionValid){setFlowStep('complete');setNotice('角色绑定已核对；请选择发送身份。')}},[completionValid])
    const pendingCandidate = roleCandidatePending({rootWork,bindWork,bindings})
    const creationReceipt = rootWork?.creationReceipt || rootWork
    const repairEligible = creationReceipt?.input?.mode === 'new' && creationReceipt?.operation?.state === 'created' && candidate === (creationReceipt.operation.sessionId || creationReceipt.sessionId)
    const candidateModelState = modelObservation?.sessionId === candidate ? modelObservation.modelState
      : repairWork?.input?.sessionId === candidate ? repairWork.operation?.modelState : rootWork?.operation?.modelState
    const repairUnresolved = !!repairWork && uncertain(repairWork) && !repairWork.checked
    const canRepair = repairEligible && modelObservation?.sessionId === candidate && modelObservation.modelState === 'model-required' && !repairUnresolved
    const canEnsure = nextMode => !uncertain(rootWork) && !uncertain(bindWork) && !repairUnresolved
      && (!pendingCandidate || (nextMode === 'existing' && sessionId.trim() === candidate))
    // A disabled button must say why. Every gate below mirrors one conjunct of
    // canEnsure/bindRoot above so the operator never has to guess.
    const ensureBlocked = uncertain(rootWork) ? rootWork.operation?.state==='unknown'
      ? '上一步会话操作结果未知，可查证原请求或作废记录。'
      : '上一步会话操作尚未查证，请先查证原请求。'
      : uncertain(bindWork) ? '请先查证上一条绑定操作。确认尚未提交时可以作废。'
      : repairUnresolved ? '模型修复结果未知，请先查证原修复请求。'
      : pendingCandidate ? '已有创建成功的会话待绑定，请先完成绑定或核对原候选。'
      : !capability?.roots?.inspect ? '工作区能力不足：inspect。'
      : ''
    const bindBlocked = !candidate ? '请先在①完成会话核对或创建；没有候选会话时不能绑定。'
      : !bindAck ? '请先勾选「我已核对候选会话与上述角色绑定」。'
      : !bindingsFresh ? '持久绑定尚未刷新完成，请稍候或点「刷新持久绑定」。'
      : expectedRevision === null ? '角色版本尚未确认，请点「刷新持久绑定」后再试。'
      : uncertain(rootWork) ? '上一步会话操作结果未知，请先查证或放弃。'
      : uncertain(bindWork) ? '上一条绑定操作结果未知，请先查证或放弃。'
      : !capability?.roots?.bind ? '工作区能力不足：roleBind。'
      : ''
    async function discover(ticket) {
      setBindingsFresh(false)
      const result = await collaborationApi({ action: 'session-root-inspect', workspaceId })
      if (!Array.isArray(result?.bindings)) throw new Error('持久绑定响应不完整，暂不能确认路由。')
      // Enrich only workspaces already authorized/returned to this owner. A
      // missing root in this filtered listing is not proof of archive/deletion.
      const metadata = [], issues = {}
      for (const id of [...new Set(result.bindings.map(row => row.workspaceId))].filter(id => workspaces.some(row => row.id === id))) {
        if (!valid(ticket)) return result
        try {
          const listed = await collaborationApi({action:'session-root-list',workspaceId:id})
          if (listed.workspaceId !== id || !Array.isArray(listed.sessions)) throw new Error('根会话列表范围无法确认')
          metadata.push(...listed.sessions.map(row => ({...row,id:row.sessionId})))
        } catch (error) { issues[id] = {code:error.code || 'HOST_UNAVAILABLE',message:error.message} }
      }
      if (valid(ticket)) { setBindings(array(result.bindings)); setPickerRoots(metadata); setPickerIssues(issues); setSlotRevisions(result.slotRevisions || null); setBindingsFresh(true); setRootError(''); setBindAck(false); onBindingsChange?.(array(result.bindings)) }
      return result
    }
    async function loadMessages(ticket = generation.current, selected = sourceId) {
      if (!selected) return
      try {
        const result = await collaborationApi({ action: 'command-message-inspect', sourceBindingId: selected, limit: 200 })
        if (!Array.isArray(result?.items)) throw new Error('消息记录响应不完整，请稍后查证。')
        if (valid(ticket, selected)) {
          setItems(array(result.items)); setMessageError('')
          const journal = readMessageJournal()
          if (journal.error) throw new Error(journal.error)
          const handle = journal.records[selected]
          const match = handle && result.items.find(row => matchingReceipt(handle, row))
          if (match) {
            const next = recordMessageReceipt(handle, match)
            setPendingMessage(next)
            if (!next) { editBody(''); setReplyTo(null) }
          }
        }
        return array(result.items)
      } catch (error) { if (valid(ticket, selected)) setMessageError(`${error.code || '读取失败'}：${error.message}`); return null }
    }
    useEffect(() => { alive.current = true; return () => { alive.current = false; generation.current++ } }, [])
    useEffect(() => {
      const ticket = ++generation.current
      if (!active) return
      setCapability(null); setBindingsFresh(false); setRootErrorSection('service'); setRootError('')
      restoreMessageHandle(sourceId)
      ;(async () => {
        try {
          const result = await collaborationApi()
          if (!valid(ticket)) return
          const caps = result?.capabilities
          setCapability(caps)
          if (caps?.model?.catalog) {
            try {
              const modelCatalog = await collaborationApi({ action: 'model-catalog', workspaceId })
              if (valid(ticket)) { setCatalog(modelCatalog); setCatalogError('') }
            } catch (error) { if (valid(ticket)) { setCatalog(null); setCatalogError(`${error.code || '模型目录不可用'}：${error.message}`) } }
          } else if (valid(ticket)) { setCatalog(null); setCatalogError('宿主未提供模型目录，无法以下拉方式选择模型。') }
          if (caps?.roots?.inspect) await discover(ticket)
          else { setRootErrorSection('service'); setRootError(caps?.roots?.reason || '普通会话读取能力不可用。') }
        } catch (error) { if (valid(ticket)) { setRootErrorSection('service'); setRootError(`${error.code || '连接失败'}：${error.message}`) } }
      })()
      return () => { generation.current++ }
    }, [workspaceId, active, detection])
    // The entry is applied exactly once per navigation (`entryId`). `active`
    // flips on every tab switch, and re-running the reset there silently
    // rewrote the chosen slot back to 项目指挥 — the completion receipt then
    // reported a role the operator never picked.
    const appliedEntry = useRef(null)
    useEffect(() => {
      if (!active || roleEntry?.workspaceId !== workspaceId) return
      if (appliedEntry.current === roleEntry.entryId) return
      // Entry navigation may prefill a candidate but cannot erase a pending receipt.
      if (uncertain(rootWork) || uncertain(bindWork)) { setRootErrorSection(uncertain(bindWork)?'bind':'ensure'); setRootError('原操作仍待查证，请先查证后再开始。'); return }
      if (pendingCandidate && (roleEntry.mode === 'new' || roleEntry.sessionId !== candidate)) { setRootErrorSection('bind'); setRootError('已有创建成功的会话待绑定，请先完成或核对原候选。'); return }
      appliedEntry.current = roleEntry.entryId
      setSection('binding'); setFlowStep('choose')
      setMode(roleEntry.mode === 'new' ? 'new' : 'existing')
      if (roleEntry.sessionId) setSessionId(roleEntry.sessionId)
      setSlot(roleEntry.slot||'project-commander'); setBindAck(false); setSelectionAck(false)
    }, [roleEntry, active])
    useEffect(() => { if (active && sourceId && capability?.messages?.inspect) loadMessages(generation.current, sourceId) }, [active, workspaceId, sourceId, capability])
    useEffect(() => {
      const original = sourceSelection.current
      if (original && (source?.revision !== original.revision || source?.sessionId !== original.sessionId)) {
        chooseSource(''); setMessageError('来源绑定已变化，请重新明确选择发送身份。')
      }
    }, [bindings])
    function chooseSource(id) {
      sourceSelection.current = bindings.find(row => row.bindingId === id) || null
      setTargetQuery('')
      generation.current++; latest.current = { ...latest.current, sourceId: id }
      setSourceId(id); setTarget(null); setReplyTo(null); setItems([]); setPendingMessage(null); setMessageError(''); setNotice('')
      setBody(restoreDraft(sourceSelection.current))
      restoreMessageHandle(id)
    }
    // Synchronous guard protects double clicks before React has rerendered.
    async function run(channel, operation, section = 'ensure') {
      if (flight.current || !active) return
      if(channel !== 'message') { setRootErrorSection(channel === 'bind'?'bind':section); setRootError('') }
      flight.current = true; setBusy(true); setNotice('')
      const ticket = generation.current, selected = sourceId
      try { await operation(ticket, selected) }
      catch (error) {
        if (valid(ticket, channel === 'message' ? selected : undefined)) {
          const text = `${error.code || '结果未知'}：${sessionPickerErrorText(error.code) || error.message}`
          if (channel === 'message') setMessageError(text); else setRootError(text)
        }
      } finally { flight.current = false; if (alive.current) setBusy(false) }
    }
    function ensureRoot(event) {
      event?.preventDefault()
      if (!workspaceId || !canEnsure(mode) || !capability?.roots?.inspect || (mode === 'new' && (!capability.roots.create || !selectionAck || !provider.trim() || !model.trim())) || (mode === 'existing' && !sessionId.trim())) return
      const input = { workspaceId, mode, modelPolicy: mode === 'new' ? 'explicit' : 'preserve',
        ...(mode === 'existing' ? { sessionId: sessionId.trim() } : { selection: { provider: provider.trim(), model: model.trim(), ...(effort.trim() ? { reasoningEffort: effort.trim() } : {}) } }),
        ...(title.trim() ? { title: title.trim() } : {}) }
      run('root', async ticket => {
        const operationId = requestId()
        const work = { input, operationId, ...(pendingCandidate ? {creationReceipt:rootWork.creationReceipt || rootWork} : {}) }
        rememberWork('ensure', work)
        let result
        try { result = await collaborationApi({ action: 'session-root-ensure', operationId, ...input }) }
        catch (error) {
          if (valid(ticket) && error.status && error.status < 500) rememberWork('ensure', { ...work, operation: { state: 'rejected', error: { code: error.code } } })
          throw error
        }
        if (!valid(ticket)) return
        rememberWork('ensure', { ...work, ...result }); setBindAck(false); setModelObservation(null)
        // A new candidate must not inherit another session's repair observation.
        if (!pendingCandidate) rememberWork('repair', null)
        if (result.operation?.sessionId || result.sessionId) setSessionId(result.operation?.sessionId || result.sessionId)
        if(result.operation?.state==='created')setFlowStep('confirm')
        setRootError(result.operation?.error ? `会话操作详情：${result.operation.error.code || asText(result.operation.error)}` : result.operation?.state === 'rejected' ? '会话操作未成功：rejected' : '')
        setNotice(result.operation?.state === 'created'
          ? result.operation?.modelState === 'model-required'
            ? '会话已核对；可绑定角色，但模型待确认，确认前不可下发。'
            : '会话已核对；请在下一步明确绑定角色。'
          : result.operation?.state === 'rejected'
            ? '会话操作已明确拒绝；请修正原因后重新核对，不会自动创建会话。'
            : '创建结果未知，请只查证，不重复创建。')
      })
    }
    function checkModel() {
      if (!candidate || !capability?.roots?.inspect) return
      run('root', async ticket => {
        // Unknown mutations are inspected using their original ID, never replayed.
        let observedRepair = repairWork
        if (repairWork?.input?.sessionId === candidate) {
          const receipt = await collaborationApi({action:'session-root-inspect',operationId:repairWork.operationId})
          if (!valid(ticket)) return
          observedRepair = {...repairWork,...receipt}
          rememberWork('repair', observedRepair)
        }
        const observation = await collaborationApi({action:'session-root-model-check',workspaceId,sessionId:candidate})
        if (!valid(ticket)) return
        if (observation.workspaceId !== workspaceId || observation.sessionId !== candidate || !['ready','model-required'].includes(observation.modelState) || observation.changesHostDefault !== false) throw new Error('模型核对响应范围无法确认')
        setModelObservation(observation); setSelectionAck(false)
        if (observedRepair?.input?.sessionId === candidate) rememberWork('repair',{...observedRepair,checked:['created','unknown','rejected'].includes(observedRepair.operation?.state),observation})
        await discover(ticket)
        if (valid(ticket)) setNotice(observation.modelState === 'ready' ? '模型重核就绪；未选择模型，也未修改宿主默认。' : '模型重核仍待设置；保留原会话，可明确选择修复，不会重建。')
      })
    }
    function repairModel() {
      const recorded = saved().repair
      // Read the durable gate too: a stale event handler must not re-submit an
      // unknown request after the first async turn has already completed.
      if (recorded && uncertain(recorded) && !recorded.checked) return
      if (!canRepair || !selectionAck || !provider.trim() || !model.trim() || !capability?.roots?.create) return
      run('root', async ticket => {
        const input = {workspaceId,sessionId:candidate,selection:{provider:provider.trim(),model:model.trim(),...(effort.trim()?{reasoningEffort:effort.trim()}:{})}}
        const work = {operationId:requestId(),input,...(recorded ? {previousRepairs:[...(recorded.previousRepairs || []),{operationId:recorded.operationId,input:recorded.input,operation:recorded.operation,checked:recorded.checked,observation:recorded.observation}]} : {})}
        rememberWork('repair',work); setModelObservation(null); setSelectionAck(false)
        let result
        try { result = await collaborationApi({action:'session-root-model-repair',operationId:work.operationId,...input}) }
        catch (error) {
          if (valid(ticket)) rememberWork('repair',{...work,operation:{state:'unknown',sessionId:candidate,modelState:'model-required',error:{code:error.code || 'RECEIPT_UNKNOWN'}}})
          throw error
        }
        if (!valid(ticket)) return
        rememberWork('repair',{...work,...result})
        setNotice(result.operation?.state === 'created' && result.operation?.modelState === 'ready'
          ? '原会话模型修复成功；未创建另一会话。' : '模型修复结果未知；保留原请求号，请先模型重核与查证，不会重复选模或重建。')
        await discover(ticket)
      })
    }
    function bindRoot(event) {
      event?.preventDefault()
      if (!candidate || !bindAck || !bindingsFresh || expectedRevision === null || uncertain(rootWork) || uncertain(bindWork) || !capability?.roots?.bind) return
      // Commander slots get their identity descriptor delivered on bind: the binding grants
      // authority, the descriptor is what the session reads to know what it now is.
      const input = { workspaceId, slot, sessionId: candidate, expectedRevision, ...(String(slot).startsWith('role:') ? {} : { deliverIdentity: true }) }
      run('bind', async ticket => {
        const operationId = requestId()
        const work = { input, operationId }; rememberWork('bind', work)
        let result
        try { result = await collaborationApi({ action: 'session-root-bind', operationId, ...input }) }
        catch (error) {
          if (valid(ticket) && error.status && error.status < 500) { rememberWork('bind', { ...work, operation: { state: 'rejected', error: { code: error.code } } }); setBindAck(false); await discover(ticket) }
          throw error
        }
        if (!valid(ticket)) return
        rememberWork('bind', { ...work, operation: { state: 'created', binding: result.binding } }); setBindAck(false)
        await discover(ticket)
        if (valid(ticket)) setNotice('绑定请求已返回；正在核对持久绑定快照。')
      })
    }
    function inspectWork(kind, work) {
      run(kind === 'bind' ? 'bind' : 'root', async ticket => {
        let result
        try {
          result = await collaborationApi({ action: 'session-root-inspect', operationId: work.operationId })
        } catch (error) {
          // A 404 is conclusive: the server kept no such attempt, so there is nothing
          // left to reconcile. Rewrite the local record instead of blocking the panel.
          if (error?.code !== 'OPERATION_NOT_FOUND') throw error
          if (valid(ticket)) {
            rememberWork(kind, missingOperationRecord(work))
            setNotice('服务端没有这条操作记录；已按未提交处理，可以重新新建/核对会话。')
          }
          await discover(ticket)
          return
        }
        if (!valid(ticket)) return
        rememberWork(kind, { ...work, ...result })
        await discover(ticket)
      })
    }
    // Abandoning is the only way out of an attempt that can never be resolved.
    // It rewrites the local record only, so a host session that may exist stays
    // untouched and its id remains visible for a manual bind or delete.
    function abandonWork(kind, work) {
      if (!work?.operationId) return
      run(kind === 'bind' ? 'bind' : 'root', async ticket => {
        let result
        try {
          result = await collaborationApi({ action: 'session-root-abandon', operationId: work.operationId })
        } catch (error) {
          // Same conclusion as inspect: no server record means the attempt never
          // committed there. Keep the ids, drop the "uncertain" gate.
          if (error?.code !== 'OPERATION_NOT_FOUND') throw error
          if (valid(ticket)) {
            rememberWork(kind, missingOperationRecord(work))
            setNotice('服务端没有这条操作记录；已就地作废本地记录，宿主会话未被删除。')
          }
          await discover(ticket)
          return
        }
        if (!valid(ticket)) return
        rememberWork(kind, { ...work, operation: result.operation, abandoned: result.abandoned === true })
        await discover(ticket)
      })
    }
    function send(event) {
      event?.preventDefault()
      if (!bindingsFresh || journalError || !sourceReady || sourceSelection.current?.sessionId !== source.sessionId || sourceSelection.current?.revision !== source.revision || !body.trim() || body.length > 30000 || pendingMessage || (!replyTo && (!targetFresh || !permitted(target)))) return
      if (replyTo ? !capability?.messages?.reply : !capability?.messages?.send) return
      const input = replyTo ? { replyToMessageId: replyTo.messageId, body } : { targetBindingId: target.bindingId, expectedRevision: target.revision, body, kind: 'request' }
      const action = replyTo ? 'command-message-reply' : 'command-message-send'
      const adopted=messageAdoption.current?.value===body?messageAdoption.current.metadata:null
      run('message', async (ticket, selected) => {
        const journal = readMessageJournal()
        if (journal.error) { setJournalError(journal.error); throw new Error(journal.error) }
        if (journal.records[selected]) { restoreMessageHandle(selected); throw new Error('原发送仍待查证，不创建新的请求标识') }
        // A fresh deliberate submission owns a fresh ID. Only this in-flight
        // lifetime retains it, durably, BEFORE any POST may reach the backend.
        const key = requestId()
        const handle = { workspaceId, sourceBindingId: selected, requestId: key, source, target: replyTo ? items.find(row => row.messageId === replyTo.messageId)?.source : target,
          payload: { action, sourceBindingId: selected, requestId: key, ...input }, createdAt: new Date().toISOString(),draftAdoption:adopted }
        if (!handle.target?.sessionId) throw new Error('不能确认原回复端点，请重新读取消息记录')
        saveMessageHandle(selected, handle)
        setPendingMessage(handle)
        let result
        try { result = await collaborationApi({ action, sourceBindingId: selected, requestId: key, ...input }) }
        catch (error) {
          if (error.status && error.status < 500) { saveMessageHandle(selected, null, key); if (valid(ticket, selected)) setPendingMessage(null) }
          throw error
        }
        // Persist late receipts in their original workspace/source, even after
        // unmount; only the current matching view may consume the UI update.
        const next = recordMessageReceipt(handle, result?.message)
        if (!valid(ticket, selected)) return
        setPendingMessage(next); if (!next) { editBody(''); setReplyTo(null) }; setMessageError('')
        setItems(old => [result.message, ...old.filter(row => row.messageId !== result.message.messageId)])
        setNotice(result.message.deliveryState === 'unknown' ? '投递结果未知；仅可查证，不会自动重发。' : '消息已保存；接收、执行与回复状态分别显示。')
      })
    }
    function reconcile(messageId) {
      run('message', async (ticket, selected) => {
        const result = await collaborationApi({ action: 'command-message-reconcile', sourceBindingId: selected, messageId })
        const journal = readMessageJournal()
        if (journal.error) throw new Error(journal.error)
        const handle = journal.records[selected]
        const next = handle && matchingReceipt(handle, result.message) ? recordMessageReceipt(handle, result.message) : handle
        if (valid(ticket, selected)) {
          setItems(old => [result.message, ...old.filter(row => row.messageId !== messageId)])
          setPendingMessage(next || null); if (handle && !next) { editBody(''); setReplyTo(null) }
        }
      })
    }
    const button = (text, onClick, disabled = false) => h('button', { type: 'button', onClick, disabled: busy || disabled }, text)
    const card = (heading, ...children) => h('section', { className: 'atw-manager-pane', style: { marginBottom: 14 } }, h('h3', null, heading), ...children)
    const catalogGroups = array(catalog?.groups)
    const providerOptions = catalogGroups.map(group => ({ value: group.id, label: group.name }))
    const currentGroup = catalogGroups.find(group => group.id === provider) || null
    const modelOptions = array(currentGroup?.models).map(item => ({ value: item.id, label: item.name }))
    const currentModel = array(currentGroup?.models).find(item => item.id === model) || null
    const effortOptions = array(currentModel?.efforts).map(item => ({ value: item.id, label: item.name }))
    // The pick list shows the title but keys on the session id; a session with no
    // title falls back to the id rather than to an empty clickable row.
    const rootRows = array(roots).map(row => ({
      ...row,
      label: sessionName({ ...row, binding: bindings.find(binding => binding.sessionId === row.id) }),
    }))
    // Choosing a provider invalidates the model below it: a route only exists as
    // (provider, model) and keeping a stale model would send an impossible pair.
    const chooseProvider = value => { setProvider(value); setModel(''); setEffort(''); setSelectionAck(false) }
    const chooseModel = value => {
      const next = array(catalogGroups.find(group => group.id === provider)?.models).find(item => item.id === value)
      setModel(value); setEffort(next?.defaultEffort || ''); setSelectionAck(false)
    }
    const stateLabel = (kind, value) => ({ delivery: { reserved: '已预留', dispatching: '投递中，结果待确认', accepted: '宿主已接收（不代表执行完成）', rejected: '明确拒绝', unknown: '结果未知' }, execution: { unknown: '未观测', claimed: '已领取', running: '运行中', ended: '已结束（需核对结果）' }, response: { pending: '尚无关联回复', replied: '已有持久回复' } }[kind]?.[value] || '未知')
    // Opening a real conversation is the host's job, not this panel's: the workbench
    // renders a control plane, so binding and messaging happen here while the actual
    // chat lives in the host's conversation view. `uiWorkspace.openSession(id)` is the
    // documented host seam (the chat UI injects it for exactly this purpose) and it
    // switches the shell to that session; without it a session row is a dead end.
    const hostWorkspace = (() => { try { return ctx?.get?.('uiWorkspace') ?? ctx?.uiWorkspace ?? null } catch { return null } })()
    const canOpenConversation = typeof hostWorkspace?.openSession === 'function' && typeof onOpenConversation === 'function'
    const [openError, setOpenError] = useState('')
    const openConversation = async sessionId => {
      if (!sessionId) return
      if (!canOpenConversation) { setOpenError('宿主未提供 openSession，无法在此打开对话。'); return }
      try { await onOpenConversation(sessionId); setOpenError('') }
      catch (error) { setOpenError(`打开对话失败：${error?.message ?? error}`) }
    }
    const effectiveWorkspaceOptions = Array.isArray(workspaceOptions) && workspaceOptions.length
      ? workspaceOptions
      : array(workspaces).map(row => ({ value: row.id, label: row.title || row.path || row.id }))
    const roleForm = renderRoleBindingForm({
      h,React,busy,workspaceId,workspaceLabel,workspaceOptions:effectiveWorkspaceOptions,hiddenWorkspaceCount,workspaceDisabledNotice,
      onSelectWorkspace:onSelectWorkspace?(nextId=>onSelectWorkspace(nextId,{slot,mode})):null,capability,slot,setSlot:value=>{setSlot(value);setBindAck(false)},previous,expectedRevision,
      mode,setMode,uncertain,rootWork,rootRows,sessionId,setSessionId,title,setTitle,catalogError,
      providerOptions,provider,chooseProvider,modelOptions,model,chooseModel,effortOptions,effort,
      setEffort:value=>{setEffort(value);setSelectionAck(false)},catalog,catalogGroups,selectionAck,setSelectionAck,canEnsure,onEnsure:ensureRoot,bindWork,
      candidate,bindAck,setBindAck,bindingsFresh,onBind:bindRoot,canOpenConversation,openConversation,button,
      pendingCandidate,onInspectEnsure:()=>inspectWork('ensure',rootWork),onInspectBind:()=>inspectWork('bind',bindWork),label,
      onAbandonEnsure:()=>abandonWork('ensure',rootWork),onAbandonBind:()=>abandonWork('bind',bindWork),
      ensureBlocked,bindBlocked,ensureError:rootErrorSection==='ensure'?rootError:'',bindError:rootErrorSection==='bind'?rootError:'',rootError,rootErrorSection,
      candidateModelState,repairEligible,repairWork,canRepair,onCheckModel:checkModel,onRepairModel:repairModel,onInspectRepair:()=>inspectWork('repair',repairWork),modelObservation,
      flowStep,setFlowStep,section,completionValid,onOpenMessages:()=>setSection('messages'),
    })
    const roleSlots=[['overall-commander','总指挥'],['project-commander','项目指挥']]
    const bindingSummary=()=>h(React.Fragment,null,...roleSlots.map(([key,name])=>{
      const row=bindings.find(item=>item.slot===key&&(key==='overall-commander'||item.workspaceId===workspaceId))
      return h('p',{key},h('strong',null,name),h('br'),row?label(row):'尚未绑定',h('br'),h('span',{className:'atw-muted'},row?`${modelLabel(row)} · 版本 ${row.revision??'未知'}`:'等待绑定快照'))
    }))
    return h('main', { className: 'atw-main atw-collaboration', 'aria-label': '会话协作', 'aria-busy': busy },
      h('h2', null, '会话协作'),
      h('p',{className:'atw-scope'},'当前管理工作区 · '+workspaceLabel(workspaceId)),
      h('p', { className: 'atw-help' }, 'owner 人工代发，不代表模型会话已认证调用。无需先创建任务分组；接收不等于执行，重绑不能撤销已投递指令。'),
      !canOpenConversation?h('p',{role:'status',className:'atw-muted atw-help'},'宿主未提供 openSession；会话可查看，暂不能从这里切换到对话。'):null,
      notice ? h('p', { role: 'status', 'aria-live': 'polite', className: 'atw-banner' }, notice) : null,
      h('section',{className:'atw-service-summary','aria-label':'服务能力'},h('div',{className:'atw-row'},h('h3',null,'服务能力'),h('p', {className:'atw-help'}, `会话管理：${capability?.roots?.inspect ? '可读取' : '不可用 / 检测中'} · 消息：${capability?.messages?.available ? '可用' : '不可用 / 检测中'} · 会话工具：${capability?.tools?.available ? '已注册（仍待真实可见性验收）' : '不可用'}`)),
        capability?.messages?.reason ? h('p', null, asText(capability.messages.reason)) : null,
        capability?.tools?.reason ? h('p', null, asText(capability.tools.reason)) : null,
        rootError && rootErrorSection === 'service' ? h('p', { role: 'alert', className: 'atw-error' }, rootError,
          uncertain(rootWork) || uncertain(bindWork) ? ' 操作结果不明时请查证原操作，不要重新创建。' : '') : null,
        button('重新检测服务', () => setDetection(value => value + 1)), button('刷新持久绑定', () => run('root', ticket => discover(ticket)), !capability?.roots?.inspect),
        h('details',{className:'atw-disclosure'},h('summary',null,'已绑定会话（'+bindings.length+'）'),...bindings.map(row => h('div', { key: row.bindingId, className: 'atw-row' },
          h('span', { className: 'atw-id' }, label(row)),
          button('打开对话', () => openConversation(row.sessionId), !row.sessionId || !canOpenConversation))))),
      openError ? h('p', { role: 'alert', className: 'atw-error' }, openError) : null,
      roleForm[0],
      journalError?h('div',{role:'alert',className:'atw-banner atw-error'},journalError,' 请恢复本地存储后重新检测服务；当前不会发送。'):null,
      pendingCount?h('p',{role:'status',className:'atw-status-note'},`有 ${pendingCount} 项持久发送记录待查证；请选择对应来源，不会因刷新或切换自动重发。`,button('打开消息协作查证',()=>setSection('messages'))):null,
      pendingMessage?h('div',{role:'status',className:'atw-status-note'},'本次发送结果未知；此消息不会自动重发。 ',h('span',{className:'atw-id'},`原请求：${pendingMessage.requestId}`),pendingMessage.messageId?button('查证原请求投递',()=>reconcile(pendingMessage.messageId),!capability?.messages?.reconcile):null,button('查看消息工作区',()=>setSection('messages'))):null,
      h('nav',{className:'atw-collab-nav','aria-label':'会话协作区域'},...[["binding","角色绑定"],["messages","消息协作"],["organization","组织权限"],["prompts","角色提示词"]].map(([id,name])=>h('button',{key:id,type:'button','aria-current':section===id?'page':undefined,onClick:()=>setSection(id)},name))),
      section==='binding'?h('div',{className:'atw-collab-layout'},
        h('aside',{className:'atw-manager-pane atw-collab-summary-desktop','aria-label':'已绑定会话摘要'},h('h3',null,'绑定摘要'),bindingSummary(),!bindingsFresh?h('p',{className:'atw-muted'},'绑定快照尚未确认。'):null),
        h('details',{className:'atw-disclosure atw-collab-summary-mobile',open:uncertain(rootWork)||uncertain(bindWork),'aria-label':'已绑定会话摘要'},h('summary',null,'查看已绑定会话（'+bindings.length+'）'),bindingSummary(),!bindingsFresh?h('p',{className:'atw-muted'},'绑定快照尚未确认。'):null),
        h('div',{className:'atw-collab-current'},roleForm[1])):null,
      section==='messages'?card('指挥消息与关联回复',
        h('p',{className:'atw-status-note'},'消息方向：'+(source?.workspaceId?workspaceLabel(source.workspaceId):'来源工作区未选择')+' → '+((replyTo?items.find(row=>row.messageId===replyTo.messageId)?.source:target)?.workspaceId?workspaceLabel((replyTo?items.find(row=>row.messageId===replyTo.messageId)?.source:target).workspaceId):'目标工作区未核实')),
        bindingPicker('source'),
        h('form', { onSubmit: send },
          replyTo ? h('div', null, h('p', { className: 'atw-id' }, `关联回复：${replyTo.messageId} → ${replyTo.senderSessionId}`), button('取消关联回复', () => { setReplyTo(null); editBody(restoreDraft(sourceSelection.current,target),target,null) })) : bindingPicker('target'),
          target && !targetFresh ? h('p', { role: 'alert' }, '目标绑定已变化，请重新选择目标。') : null,
          h('p',{className:'atw-help'},'AI 草稿上下文：当前管理工作区 · '+workspaceLabel(workspaceId)+'；采用仅填入本地正文，消息仍按上方来源 → 目标发送。'),
          h(DraftAssistant,{workspaceId,kind:'command-message',contextKey:JSON.stringify([sourceId,source?.sessionId,source?.revision,target,currentTarget?.sessionId,currentTarget?.revision,replyTo?.messageId]),value:body,onApply:text=>editBody(text),onAdoption:(metadata,value)=>{messageAdoption.current=metadata?{metadata,value}:null},active:active&&!busy&&!pendingMessage,missionScope}),
          h('label', { className: 'atw-field' }, h('span', null, '消息正文'), h('textarea', { 'aria-label': '消息正文', value: body, maxLength: 30000, rows: 5, disabled: busy || !!pendingMessage, onChange: event => editBody(event.target.value) })),
          h('button', { type: 'submit', disabled: busy || !!journalError || !bindingsFresh || !!pendingMessage || !sourceReady || !body.trim() || (replyTo ? !capability?.messages?.reply : !capability?.messages?.send || !targetFresh || !permitted(target)) }, replyTo ? '发送关联回复' : '发送消息')),
        messageError ? h('p', { role: 'alert', className: 'atw-error' }, messageError) : null,
        journalError ? h('p', { role: 'alert', className: 'atw-error' }, journalError, ' 请恢复本地存储后重新检测服务；当前不会发送。') : null,
        pendingCount ? h('p', { role: 'status' }, `有 ${pendingCount} 项持久发送记录待查证；请选择对应来源，不会因刷新或切换自动重发。`) : null,
        pendingMessage ? h('div', null, h('p', { role: 'status' }, '本次发送结果未知。请读取消息记录查证；不会自动重发。'),
          h('p', { className: 'atw-id' }, `原请求：${pendingMessage.requestId} · 目标版本 ${pendingMessage.target.revision}`),
          h('p', { className: 'atw-muted' }, '查不到记录时仍保持未知并禁止隐式新发；新建另一请求可能重复执行，需人工核查。'),
          pendingMessage.messageId ? button('查证原请求投递', () => reconcile(pendingMessage.messageId), !capability?.messages?.reconcile) : null) : null,
        button('读取消息记录', () => run('message', (ticket, selected) => loadMessages(ticket, selected)), !sourceId || !capability?.messages?.inspect),
        ...items.map(message => h('article', { key: message.messageId, className: 'atw-session-row' },
          h('p', { className: 'atw-id' }, `消息：${message.messageId} · 来源：${message.senderSessionId} → 目标：${message.recipientSessionId}`),
          h('p', null, `投递：${stateLabel('delivery', message.deliveryState)} · 执行：${stateLabel('execution', message.executionState)} · 回复：${stateLabel('response', message.responseState)}`),
          h('p',null,'消息审核：'+({accepted:'消息审核已接受',rejected:'消息审核已拒绝',pending:'消息待审核'}[message.reviewStatus]||'消息审核状态未知')+' · 来源 messages.reviewStatus；独立于任务审核和用户验收'),
          h('p', null, `来源类型：${message.actor?.kind === 'owner-on-behalf' ? '人工代发' : message.actor?.kind === 'session' ? '会话工具' : '未知（历史来源未标注）'} · 绑定版本 ${message.source?.revision ?? '未知'} → ${message.target?.revision ?? '未知'}`),
          message.replyToMessageId ? h('p', { className: 'atw-id' }, `关联原消息：${message.replyToMessageId}；本回复默认无需再回复。`) : null,
          h('pre', { style: { whiteSpace: 'pre-wrap', overflowWrap: 'anywhere' } }, message.body),
          message.failureCode ? h('p', null, `${message.failureCode}：${message.failureMessage || '请核对投递记录'}`) : null,
          message.deliveryState === 'unknown' ? button('查证投递', () => reconcile(message.messageId), !capability?.messages?.reconcile) : null,
          source?.sessionId === message.recipientSessionId ? button('关联回复', () => { setReplyTo(message); editBody(restoreDraft(sourceSelection.current,message.source,message),message.source,message) }, !!pendingMessage || !capability?.messages?.reply) : null))):null,
      section==='organization'?h(OrgBindings,{key:workspaceId,workspaceId,active,onBindingsChange}):null,
      section==='prompts'?h(RolePromptForm,{key:'role-prompts:'+workspaceId,workspaceId,active,missionScope}):null)
  }
  function Panel({ ctx, service, entry, active, conversation }) {
    const sessions = useStore(ctx.sessions?.list)
    const hostWorkspaces = useStore(ctx.workspaces?.list)
    const [workspaces, setWorkspaces] = useState([])
    const [workspaceId, setWorkspaceId] = useState(() => preference().workspaceId || '')
    const [mode, setMode] = useState(() => ['archive', 'project', 'topology'].includes(preference().mode) ? preference().mode : 'cockpit')
    const [projectModal, setProjectModal] = useState(() => preference().mode === 'project')
    const [sidebarOpen, setSidebarOpen] = useState(true)
    const [dismissedHostWsId, setDismissedHostWsId] = useState('')
    const [hostDefaultWorkspace, setHostDefaultWorkspace] = useState(null)
    const [toolsOpen, setToolsOpen] = useState(false)
    const [guideRequest,setGuideRequest]=useState(0)
        const [toolsTab, setToolsTab] = useState('p0')
    const [toolsPurpose,setToolsPurpose]=useState('tools')
    const [roleEntry, setRoleEntry] = useState(null)
    const [knownCollabRows, setKnownCollabRows] = useState(null)
    const [capabilities, setCapabilities] = useState(null)
    const [catalogMeta,setCatalogMeta]=useState(null)
    const [catalogError, setCatalogError] = useState('')
    const [projectAuto, setProjectAuto] = useState(true)
    const [projects, setProjects] = useState([])
    const [snapshotErrors, setSnapshotErrors] = useState([])
    const [slug, setSlug] = useState('')
    const [tab, setTab] = useState('tasks')
    const [taskView, setTaskView] = useState('kanban')
    const [collapsedTreeIds, setCollapsedTreeIds] = useState({})
    const [agentTopoCollapsed, setAgentTopoCollapsed] = useState({})
    const [agentTopoSelectedId, setAgentTopoSelectedId] = useState('')
    const [observeData, setObserveData] = useState(null)
    const [observeError, setObserveError] = useState('')
    const [expandedSession, setExpandedSession] = useState('')
    const [search, setSearch] = useState('')
    const [team, setTeam] = useState('')
    const [rootId, setRootId] = useState('')
    const [agentData, setAgentData] = useState(null)
    const [agentError, setAgentError] = useState('')
    const [error, setError] = useState('')
    const [notice, setNotice] = useState('')
    const [loading, setLoading] = useState(false)
    const [busy, setBusy] = useState(false)
    const [lastRefresh, setLastRefresh] = useState(null)
    const [drawer, setDrawer] = useState(null)
    const [dispatchOpen,setDispatchOpen] = useState(false)
    const [dispatchPrefill,setDispatchPrefill] = useState({})
    const [modelSwitchModal, setModelSwitchModal] = useState(null)
    const [drawerBlockOpen, setDrawerBlockOpen] = useState(false)
    const [drawerBlockReason, setDrawerBlockReason] = useState('原会话中断或停滞，标为阻塞以便重新派发续跑')
    const [drawerProgressOpen, setDrawerProgressOpen] = useState(false)
    const [drawerProgress, setDrawerProgress] = useState({ stage: '', percent: '', note: '' })
    const [drawerReview, setDrawerReview] = useState({ reviewer: 'owner', feedback: '', confirm: false })
    const [ledgerTarget, setLedgerTarget] = useState(null)
    const [form, setForm] = useState({})
    const taskAdoption=useRef(null)
    const [formError, setFormError] = useState('')
    const [artifact, setArtifact] = useState(null)
    const [showConversation, setShowConversation] = useState(false)
    const [catalogVersion, setCatalogVersion] = useState(0)
    const [rootBindings, setRootBindings] = useState(null)
    const flight = useRef(null)
    const mutation = useRef(false)
    const generation = useRef(0)
    const mounted = useRef(true)
    const current = useRef({ workspaceId, rootId, active, mode })
    current.current = { workspaceId, rootId, active, mode }
    useEffect(() => { remember(mode, workspaceId) }, [mode, workspaceId])
    const workspace = workspaces.find(item => item.id === workspaceId)
    const project = projects.find(item => item.slug === slug)
    const tasks = array(project?.tasks)
    const draftScope=workspace?.identity?.projectId?{projectId:workspace.identity.projectId,...(project?.missionIdentity?.missionId?{missionId:project.missionIdentity.missionId}:{})}:undefined
    // The acceptance projection is built per project: when it cannot be
    // built the backend records the reason on the project, not on each task.
    // Reading it from the task would silently lose the reason, so this
    // project-level field is the single source for both the board banner and
    // the task drawer.
    const acceptanceError = project?.acceptanceError || ''
    // Commander candidates are ordinary root sessions of this workspace. Auxiliary
    // sessions spawned by other plugins (mnemon task/review/run workers) share the same
    // cwd but can never be a commander, and they used to win the default selection.
    const AUXILIARY_SESSION_PREFIXES = ['mnemon-task-v1-', 'mnemon-review-v1-', 'mnemon-run-v1-']
    const isAuxiliarySession = id => AUXILIARY_SESSION_PREFIXES.some(prefix => String(id).startsWith(prefix))
    const roots = Object.values(sessions.byId || {}).filter(row => !row.parentId && normalizePath(row.cwd) === normalizePath(workspace?.path) && workspace?.path && !isAuxiliarySession(row.id))
    // The client-side session store carries no title; the server resolves it from the
    // session projection (live or cached) and this map feeds the commander picker.
    const [rootTitles, setRootTitles] = useState({})
    const [workspaceSessionSnapshot, setWorkspaceSessionSnapshot] = useState(null)
    const workspaceSessionRows = workspaceSessionSnapshot?.workspaceId === workspaceId ? workspaceSessionSnapshot.rows : null
    const workspaceSessionError = workspaceSessionSnapshot?.workspaceId === workspaceId ? workspaceSessionSnapshot.error : ''
    useEffect(() => {
      if (!workspaceId || active === false) return
      let live = true
      collaborationApi({ action: 'session-root-list', workspaceId }).then(result => {
        if (!live) return
        const map = {}
        const rows = array(result?.sessions).filter(row => row && typeof row.sessionId === 'string' && row.sessionId)
        for (const row of rows) if (typeof row.title === 'string') map[row.sessionId] = row.title
        setRootTitles(map)
        setWorkspaceSessionSnapshot({workspaceId,rows,error:''})
      }).catch(error => { if (live) { setRootTitles({}); setWorkspaceSessionSnapshot({workspaceId,rows:[],error:error.message || '读取工作区会话失败'}) } })
      return () => { live = false }
    }, [workspaceId, active, catalogVersion, rootBindings])
    const rootLabel = row => {
      const bound = array(rootBindings).find(item => item.sessionId === row.id)
      return [sessionIdentity({...row, binding: bound}), sessionTitle({...row, title: rootTitles[row.id] || row.title}), ownCurrent?.id === row.id ? '当前会话' : null].filter(Boolean).join(' · ')
    }
    // The bound project commander of THIS workspace: model dispatch authorizes only a
    // bound root, so the panel offers a one-click switch instead of a bare error.
    const boundRootSessionId = (array(rootBindings).find(row => row && row.sessionId && row.slot !== 'overall-commander' && (row.workspaceId === undefined || row.workspaceId === workspaceId)) || {}).sessionId || null
    const pickRoot = id => {
      if (!id) return
      current.current.rootId = id
      setRootId(id)
    }
    const owned = id => !!id && !!entry?.id && service?.state?.sessionBindings?.[id] === entry.id
    const currentSession = mode === 'project' ? service?.currentSession?.() : null
    const ownCurrent = roots.find(row => row.id === currentSession && owned(row.id))
    let hostWorkspace = null
    try { hostWorkspace = ctx?.get?.('uiWorkspace') ?? ctx?.uiWorkspace ?? null } catch { /* reported in the session section below */ }
    const canOpenHostSession = typeof hostWorkspace?.openSession === 'function'
    const hostSessionOpening = useRef(false)
    const canRestoreProjectDialog = useRef(false)
    canRestoreProjectDialog.current = active && mode === 'project' && projectModal
    const openHostSession = async id => {
      if (!id || hostSessionOpening.current) return
      if (!canOpenHostSession) { setFormError('宿主未提供 openSession，无法从工作区打开此会话。'); return }
      hostSessionOpening.current = true
      setFormError('')
      try {
        projectModalFocus.yieldFocus()
        projectDialog.close()
        await hostWorkspace.openSession(id)
        if (mounted.current) {
          setProjectModal(false)
          setMode('cockpit')
        }
      } catch (error) {
        if (mounted.current && canRestoreProjectDialog.current) {
          projectModalFocus.resumeFocus()
          projectDialog.reopen()
          setFormError(`打开会话失败：${error?.message ?? error}`)
        }
      } finally {
        hostSessionOpening.current = false
      }
    }
    const openHostChatDirect = async id => {
      if (!id || !canOpenHostSession || hostSessionOpening.current) return
      hostSessionOpening.current = true
      try { await hostWorkspace.openSession(id) } catch (error) { if (mounted.current) setFormError(`打开会话失败：${error?.message ?? error}`) }
      finally { hostSessionOpening.current = false }
    }
    const focusWorkbenchSession = (targetWsId, sessionId, targetTab = 'agents') => {
      if (!sessionId) return
      if (targetWsId && targetWsId !== workspaceId) switchWorkspace(targetWsId)
      current.current.rootId = sessionId
      setRootId(sessionId)
      setExpandedSession(sessionId)
      setTab(targetTab)
    }
    useEffect(() => {
      if (active === false) return
      let next = null
      try { next = service?.defaultWorkspace?.() || null } catch { next = null }
      setHostDefaultWorkspace(old => (old?.workspaceId === next?.workspaceId && old?.path === next?.path) ? old : next)
    }, [active, service, workspaces, sessions, hostWorkspaces])
    const hostMatchedWorkspace = hostDefaultWorkspace
      ? workspaces.find(item => item.id === hostDefaultWorkspace.workspaceId || (hostDefaultWorkspace.path && normalizePath(item.path) === normalizePath(hostDefaultWorkspace.path))) || null
      : null
    const hostSyncWorkspace = hostMatchedWorkspace && workspaceId && hostMatchedWorkspace.id !== workspaceId && dismissedHostWsId !== hostMatchedWorkspace.id
      ? hostMatchedWorkspace
      : null
    const allEvents = array(project?.events).slice().reverse()
    useEffect(() => { mounted.current = true; return () => { mounted.current = false; generation.current++; flight.current?.controller.abort() } }, [])
    useEffect(() => {
      if (active === false) return
      const controller = new AbortController()
      setCatalogError('')
      api(null, controller.signal).then(data => {
        if (controller.signal.aborted || !mounted.current) return
        setCapabilities(array(data.capabilities))
        setCatalogMeta(data)
        setCatalogError('')
        const items = array(data.workspaces)
        setWorkspaces(items)
        let currentWorkspace
        try { currentWorkspace = service?.defaultWorkspace?.() } catch { /* fallback to server default */ }
        const selected = items.find(item => item.id === currentWorkspace?.workspaceId || normalizePath(item.path) === normalizePath(currentWorkspace?.path))
        setWorkspaceId(old => items.some(item => item.id === old) ? old : selected?.id || data.defaultWorkspaceId || items[0]?.id || '')
      }).catch(err => { if (!controller.signal.aborted) setCatalogError(err.message || String(err)) })
      return () => controller.abort()
    }, [active, catalogVersion, service])
    // Choose a root only from the current cwd. Never adopt/rebind native sessions.
    useEffect(() => {
      setRootId(old => {
        if (roots.some(row => row.id === old) && !isAuxiliarySession(old)) return old
        const bound = new Set(array(rootBindings).map(row => row.sessionId))
        return ownCurrent?.id || roots.find(row => bound.has(row.id))?.id || roots[0]?.id || ''
      })
    }, [workspaceId, workspace?.path, sessions, currentSession, rootBindings])
    const refresh = useCallback(async () => {
      const state = current.current
      if (!state.workspaceId || state.active === false || state.mode !== 'project' || globalThis.document?.hidden || flight.current) return
      const controller = new AbortController()
      const ticket = generation.current
      let settle
      const record = { controller, workspaceId: state.workspaceId, rootId: state.rootId, done: new Promise(resolve => { settle = resolve }) }
      flight.current = record
      setLoading(true)
      const valid = () => mounted.current && !controller.signal.aborted && ticket === generation.current && current.current.mode === 'project' && current.current.active !== false && current.current.workspaceId === state.workspaceId && current.current.rootId === state.rootId
      try {
        await Promise.all([
          api({ workspaceId: state.workspaceId, action: 'snapshot' }, controller.signal).then(data => {
            if (!valid()) return
            const next = array(data.projects)
            setProjects(next); setSnapshotErrors(array(data.errors)); setError('')
            setSlug(old => next.some(item => item.slug === old) ? old : next[0]?.slug || '')
            setLastRefresh(new Date().toISOString())
          }).catch(err => { if (valid()) setError(err.message) }),
          api({ workspaceId: state.workspaceId, action: 'observe' }, controller.signal).then(data => {
            if (valid()) { setObserveData(data); setObserveError(''); setLastRefresh(data.observedAt || new Date().toISOString()) }
          }).catch(err => { if (valid()) setObserveError(err.message) }),
          state.rootId ? api({ workspaceId: state.workspaceId, action: 'agents', rootSessionId: state.rootId }, controller.signal).then(data => {
            if (valid()) { setAgentData(data); setAgentError('') }
          }).catch(err => { if (valid()) { setAgentError(err.message); setAgentData(null) } }) : Promise.resolve(),
        ])
      } finally {
        if (flight.current === record) flight.current = null
        settle()
        if (mounted.current && ticket === generation.current) setLoading(false)
      }
    }, [])
    useEffect(() => {
      generation.current++
      const previous = flight.current
      previous?.controller.abort()
      // An aborted fetch still owns the single-flight slot until it settles.
      const start = async () => {
        if (previous) await previous.done
        if (!cancelled) refresh()
      }
      let cancelled = false
      setLoading(false); setAgentData(null); setAgentError('')
      if (active !== false && mode === 'project') start()
      return () => { cancelled = true; generation.current++; flight.current?.controller.abort() }
    }, [workspaceId, rootId, active, mode, refresh])
    useEffect(() => {
      if (active === false || mode !== 'project' || !projectAuto) return
      // Same policy as the Manager poll: a hidden page does not keep spawning snapshot
      // (Python) / observe / agents requests; coming back refreshes once, then resumes.
      let interval
      const start = () => {
        clearInterval(interval)
        if (globalThis.document?.hidden) return
        interval = setInterval(refresh, 5000)
      }
      const onVisibility = () => { if (!globalThis.document?.hidden) refresh(); start() }
      start(); globalThis.document?.addEventListener?.('visibilitychange', onVisibility)
      return () => { clearInterval(interval); globalThis.document?.removeEventListener?.('visibilitychange', onVisibility) }
    }, [active, mode, projectAuto, refresh])
    useEffect(() => {
      if (active === false || !workspaceId || (mode !== 'project' && !modelSwitchModal)) return
      const controller = new AbortController()
      collaborationApi({ action: 'session-root-inspect' }, controller.signal)
        .then(data => { if (!controller.signal.aborted) setRootBindings(array(data.bindings)) })
        .catch(() => { if (!controller.signal.aborted) setRootBindings(null) })
      return () => controller.abort()
    }, [active, mode, workspaceId, rootId, lastRefresh, modelSwitchModal])
    function switchWorkspace(id) {
      generation.current++
      current.current = { ...current.current, workspaceId: id, rootId: '' }
      flight.current?.controller.abort()
      setWorkspaceId(id); setRootId(''); setProjects([]); setSnapshotErrors([]); setSlug(''); setAgentData(null); setObserveData(null); setObserveError(''); setExpandedSession(''); setDrawer(null); setError(''); setNotice(''); setSearch(''); setTeam(''); setLastRefresh(null); setShowConversation(false)
    }
    useEffect(() => {
      if (!ledgerTarget || ledgerTarget.workspaceId !== workspaceId || mode !== 'project') return
      const group = projects.find(item => item.slug === ledgerTarget.slug)
      if (!group) return
      setSlug(group.slug); setTab('tasks')
      if (array(group.tasks).some(task => task.id === ledgerTarget.taskId)) { setDrawerBlockOpen(false); setDrawerProgressOpen(false); setDrawer({ type: 'task', taskId: ledgerTarget.taskId }) }
      setLedgerTarget(null)
    }, [ledgerTarget, projects, workspaceId, mode])
    function enterProject(id, item) {
      switchWorkspace(id)
      if (item?.sessionId) setExpandedSession(item.sessionId)
      setProjectModal(true)
      setMode('project')
      setTab(item?.source === 'ledger' || item?.slug ? 'tasks' : 'observe')
      setLedgerTarget(item?.slug ? { ...item, workspaceId: id } : null)
    }
    function open(type, details = {}) { let saved={};if(type==='task-form')try{saved=JSON.parse(globalThis.localStorage?.getItem('dsh-agent-team.task-form.v1:'+JSON.stringify([workspaceId,slug,draftScope]))||'{}')}catch{}taskAdoption.current=null;setForm(saved); setFormError(''); setArtifact(null); setDrawerBlockOpen(false); setDrawerProgressOpen(false); setDrawer({ type, ...details }) }
    async function run(operation, success) {
      if (mutation.current) return
      mutation.current = true; setBusy(true); setFormError(''); setNotice('')
      const selectedWorkspace = workspaceId
      try {
        const result = await operation()
        if (mounted.current && current.current.workspaceId === selectedWorkspace) {
          success?.(result); setNotice('操作成功。指令入队不代表任务已完成。'); refresh()
        }
      } catch (err) {
        if (mounted.current && current.current.workspaceId === selectedWorkspace) setFormError(err.message || String(err))
      } finally { mutation.current = false; if (mounted.current) setBusy(false) }
    }
    function command(argv) {
      if (!workspace?.tracker) return Promise.reject(new Error('此项目未启用任务账本，仅支持只读观察。'))
      return api({ workspaceId, action: 'command', argv })
    }
    function submitProject(event) {
      event.preventDefault()
      const goal = (form.goal || '').trim(), newSlug = (form.slug || '').trim()
      if (!goal || !/^[a-z0-9][a-z0-9-]*$/.test(newSlug)) { setFormError('请填写目标及小写英文/数字/连字符组成的项目标识。'); return }
      run(() => command(['create-project', goal, '--slug', newSlug]), () => { setDrawer(null); setSlug(newSlug) })
    }
    function submitTask(event) {
      event.preventDefault()
      if (!project) return
      if (['id', 'title', 'team', 'role', 'acceptance'].some(key => !(form[key] || '').trim())) { setFormError('请填写任务编号、标题、团队、角色和验收标准。'); return }
      const argv = ['add-task', project.slug, form.id.trim(), form.title.trim(), '--team', form.team.trim(), '--role', form.role.trim(), '--acceptance', form.acceptance.trim()]
      if (form.depends?.trim()) argv.push('--depends-on', form.depends.split(',').map(x => x.trim()).filter(Boolean).join(','))
      if(form.goal?.trim()||form.scope?.trim())argv.push('--description',[form.goal?.trim(),form.scope?.trim()?'范围：'+form.scope.trim():''].filter(Boolean).join('\n'))
      const adopted=taskAdoption.current?.value===JSON.stringify(form)?taskAdoption.current.metadata:null
      run(() => command(argv), result => {if(adopted)try{if(result.operationId||result.requestId)recordDraftOperation(adopted,result.operationId||result.requestId,'CLI task created');else globalThis.localStorage?.setItem('dsh-agent-team.ai-adoption.v1:'+adopted.draftRequestId,JSON.stringify({...adopted,targetOperationId:null,targetEntity:{workspaceId,mission:project.slug,taskId:form.id.trim()},operationState:'CLI add-task returned; route supplies no operationId'}))}catch(error){setFormError(error.message)}setDrawer(null)})
    }
    function instruction(task) {
      return [
        '请先读取工作区 README.md、AGENTS.md 及适用的项目规则，核对当前任务账本和已有会话。此正文不授予或更改任何指挥角色；按已确认的身份、目标和权限处理。',
        '工作区：'+(workspace?.path||'未知'),
        '项目：'+(project?.slug||'未关联任务分组'),
        '目标：'+(project?.metadata?.goal||project?.goal||'未提供'),
        task ? ['本次任务 '+task.id+'：'+task.title,'任务内容：'+(task.description||'未提供'),'团队：'+task.team+'；任务角色：'+task.role,'验收：'+array(task.acceptance_criteria).join('；'),'依赖：'+(array(task.depends_on).join(', ')||'无')].join('\n') : '请核对任务目标、依赖及已有进度，按当前真实职责处理；不得据此正文自动取得指挥身份或重复启动仍在工作的会话。',
        '执行、产物、技术审核和用户验收分别记录；投递被接收不代表任务完成。需要额外权限或不可逆操作时先明确确认。'
      ].join('\n')
    }
    function writable() {
      if (workspace?.tracker) return true
      setFormError('此项目未启用任务账本，仅支持只读观察。')
      return false
    }
    function openRoleBinding(mode = 'existing', sessionId = '', slot = 'project-commander') {
      setRoleEntry({workspaceId,mode,sessionId,slot,entryId:requestId()})
      setDrawer(null);setToolsPurpose('binding'); setToolsOpen(true); setToolsTab('collaboration')
    }
    function openRoleBindingForWorkspace(targetWorkspaceId, sessionId = '', slot = 'project-commander') {
      const nextId = targetWorkspaceId || workspaceId
      if (nextId && nextId !== workspaceId) switchWorkspace(nextId)
      setRoleEntry({workspaceId:nextId,mode:sessionId?'existing':'new',sessionId:sessionId||'',slot,entryId:requestId()})
      setDrawer(null);setToolsPurpose('binding'); setToolsOpen(true); setToolsTab('collaboration')
    }
    function switchBindingWorkspace(nextId, preserve = {}) {
      if (!nextId || nextId === workspaceId) return
      switchWorkspace(nextId)
      if (toolsOpen && toolsTab === 'collaboration') {
        const nextSlot = preserve.slot || roleEntry?.slot || 'project-commander'
        const nextMode = preserve.mode || roleEntry?.mode || 'existing'
        setRoleEntry({workspaceId:nextId,mode:nextMode,sessionId:'',slot:nextSlot,entryId:requestId()})
      }
    }
    function openCollaboration(){setToolsPurpose('collaboration');setToolsTab('collaboration');setToolsOpen(true)}
    function restoreCommander() {
      if (!writable()) return
      if (!owned(rootId) || !workspace?.path || !service?.ensureSession) return
      run(() => service.ensureSession({ folder: workspace.path, sessionId: rootId }), () => { setShowConversation(true); setFormError('') })
    }
    function prepareSend(task, extra) {
      setDispatchPrefill({text:task||project?instruction(task):'',taskId:task?.id,missionSlug:project?.slug,...(extra||{})})
      setDispatchOpen(true)
    }
    function handleResumeTask(payload) {
      if (!payload) return
      if (payload.workspaceId && payload.workspaceId !== workspaceId) switchWorkspace(payload.workspaceId)
      setDispatchPrefill({
        text: payload.text || '',
        taskId: payload.task?.id,
        missionSlug: payload.slug,
      })
      setDispatchOpen(true)
    }
    function openModelSwitch(target = null) {
      setModelSwitchModal({ initialTarget: target || null })
    }
    function memberAction(event) {
      event.preventDefault()
      if (!writable()) return
      if (!form.confirm) { setFormError('请勾选确认此成员操作。'); return }
      if (drawer.type === 'message' && !form.text?.trim()) { setFormError('消息不能为空。'); return }
      const member = drawer.member
      run(() => api({ workspaceId, action: drawer.type === 'message' ? 'agent-message' : 'agent-interrupt', rootSessionId: rootId, parentSessionId: member.parentId || rootId, childSessionId: member.id, ...(drawer.type === 'message' ? { text: form.text.trim(), delivery: 'queue', requestId: requestId(), clientTimeZone: timeZone() } : {}) }), () => setDrawer(null))
    }
    function viewArtifact(path) {
      if (!writable()) return
      open('artifact', { path, slug: project.slug })
      run(() => api({ workspaceId, action: 'artifact', slug: project.slug, path }), data => setArtifact(data))
    }
    const button = (label, onClick, disabled = false, className = '', extra = {}) => h('button', { type: 'button', onClick, disabled: busy || disabled, className, ...extra }, label)
    const empty = text => h('div', { className: 'atw-empty' }, text)
    const section = (title, content) => h('section', { className: 'atw-section' }, h('h3', null, title), content)
    const field = (name, label, options = {}) => h('label', { className: 'atw-field', key: name }, h('span', null, label), h(options.multiline ? 'textarea' : 'input', { 'aria-label': label, value: form[name] || '', required: options.required, placeholder: options.placeholder, maxLength: options.maxLength || 20000, onChange: e => setForm(old => {const next={...old,[name]:e.target.value};if(drawer?.type==='task-form')try{globalThis.localStorage?.setItem('dsh-agent-team.task-form.v1:'+JSON.stringify([workspaceId,slug,draftScope]),JSON.stringify(next))}catch{}return next}), disabled: busy }))
    const confirmation = label => h('label', { className: 'atw-row atw-toolbar-note' }, h('input', { type: 'checkbox', checked: !!form.confirm, disabled: busy, onChange: e => setForm(old => ({ ...old, confirm: e.target.checked })) }), label)
    const submit = label => h('button', { type: 'submit', className: 'atw-primary', disabled: busy }, busy ? '处理中…' : label)
    function renderObserve() {
      const summary = observeData?.summary
      const cards = [['会话总数', 'sessions'], ['已载入', 'loaded'], ['运行中', 'running'], ['空闲', 'idle'], ['非运行', 'inactive'], ['消息', 'messages'], ['工具调用', 'toolCalls'], ['工具结果', 'toolResults']]
      return h(React.Fragment, null,
        h('p', { className: 'atw-muted atw-toolbar-note' }, '只读观察当前项目的所有会话，不主动恢复会话。消息与工具统计仅来自已载入会话的内存事件，不代表完整历史或 token 计费；非运行不代表任务完成。'),
        observeError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `观察失败：${observeError}${observeData ? '。下列内容为上次成功数据，已过期。' : ''}`) : null,
        !observeData ? empty(observeError ? '当前没有有效观察数据，请刷新重试。' : loading ? '正在观察会话…' : '等待项目观察数据。') : h(React.Fragment, null,
          h('section', { className: 'atw-stats', 'aria-label': '项目会话统计' }, ...cards.map(([label, key]) => h('div', { className: 'atw-stat', key }, h('b', null, summary?.[key] ?? '未知'), h('span', null, label)))),
          h('p', { className: 'atw-muted atw-toolbar-note' }, `观察时间：${date(observeData.observedAt)}`),
          ...array(observeData.errors).map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${item.id || '会话'}：${asText(item.error || item)}`)),
          !array(observeData.sessions).length ? empty('此项目暂无会话。') : h('div', { className: 'atw-grid' }, ...array(observeData.sessions).map(row => {
            const digest = decisionDigest(row.lastText, 140)
            const hasBlocker = Boolean(digest.blocker && !/^无[。.]?$/.test(digest.blocker))
            return h('article', { className: 'atw-member', key: row.id },
              h('div', { className: 'atw-row' }, h('i', { className: `atw-dot ${row.activity}` }), h('h3', null, sessionName({...row, binding: array(rootBindings).find(binding => binding.sessionId === row.id)})), h('span', { className: 'atw-pill' }, activityLabel(row.activity)), hasBlocker ? h('span', { className: 'atw-mini-badge atw-danger' }, '有阻塞') : null),
              h('p', { className: 'atw-muted' }, `${row.loaded ? '已载入' : '未载入 · 不扫描事件'} · 来源：${row.origin || '未知'} · 最新事件：${date(row.lastEventTime)}`),
              h('p', { className: 'atw-digest-preview', title: digest.summary || '' }, digest.summary ? (digest.conclusion ? `结论：${digest.conclusion}` : digest.summary) : (row.loaded ? '暂无文本事件' : '未载入会话，暂无内存事件文本')),
              hasBlocker ? h('p', { className: 'atw-danger', style: { margin: '0 0 6px', fontSize: 12 } }, `阻塞：${digest.blocker}`) : null,
              digest.truncated ? h('details', { className: 'atw-disclosure', style: { marginBottom: 6 } },
                h('summary', null, `展开最新回复全文（${digest.cleaned.length} 字）`),
                h('pre', { className: 'atw-digest-full' }, digest.cleaned)) : null,
              row.loaded ? h('p', { className: 'atw-muted' }, `消息 ${row.metrics?.messages ?? 0} · 工具调用 ${row.metrics?.toolCalls ?? 0} · 工具结果 ${row.metrics?.toolResults ?? 0}`) : null,
              capabilities?.includes('execution-details') ? button(expandedSession === row.id ? '收起执行详情' : '查看执行详情', () => setExpandedSession(old => old === row.id ? '' : row.id)) : null,
              expandedSession === row.id && capabilities?.includes('execution-details') ? h(ExecutionDetail, { row, onClose: () => setExpandedSession('') }) : null,
              row.loaded ? button(expandedSession === row.id ? '收起最近事件' : '展开最近事件（最多 12 条）', () => setExpandedSession(old => old === row.id ? '' : row.id), false, '', { 'aria-expanded': expandedSession === row.id }) : null,
              expandedSession === row.id && row.loaded ? h('div', { className: 'atw-events', style: { marginTop: 10 } }, h(EventChain, { events: array(row.recent).slice(-12), groups: row.recentGroups, emptyText: '暂无内存事件。' })) : null)
          }))))
    }
    function renderBoard() {
      const selectedTasks = tasks.filter(task => (!team || task.team === team) && `${task.id} ${task.title} ${task.role} ${task.stage || ''} ${task.progress_note || ''} ${task.summary}`.toLowerCase().includes(search.toLowerCase()))
      // A task whose acceptance state could not be projected has an UNKNOWN
      // state — it is not "approved but not yet accepted". Two signals say so:
      // the project-level failure, and the task itself carrying
      // userAcceptance === null (the backend writes that explicitly when the
      // projection fails). Either one must exclude the task, so the client
      // does not depend on the backend always setting both together.
      // The check is "not an object" rather than "=== null" so that the
      // MISSING-field shape is excluded too: `review?.approved &&
      // !userAcceptance?.latest` is true for a task that has no
      // userAcceptance field at all, which would again present an unknown
      // state as an approved one.
      const unprojected=task=>!task.userAcceptance||typeof task.userAcceptance!=='object'||Array.isArray(task.userAcceptance)
      // A recorded decision value outside the known set means the record
      // comes from a version this build does not understand. The workbench
      // cannot tell what it is asking you to decide, so it must not guess
      // — such a task is not listed as a pending decision.
      const knownDecisions=['accepted','changes_requested']
      const undecidable=task=>{
        const decision=task.userAcceptance?.latest?.decision
        return decision!==undefined && !knownDecisions.includes(decision)
      }
      const userDecisionTasks=acceptanceError?[]:tasks.filter(task=>!unprojected(task) && !undecidable(task) && (task.userAcceptance?.stale || task.userAcceptance?.latest?.decision==='changes_requested' || (task.review?.approved && !task.userAcceptance?.latest)))
      // Order by how much the decision actually matters: a task you already
      // asked to change and a task whose delivery moved are waiting on you
      // again, while a freshly approved task is still untouched. Without this
      // the banner would open on an arbitrary first row.
      const decisionRank=task=>task.userAcceptance?.latest?.decision==='changes_requested'?0:task.userAcceptance?.stale?1:2
      const orderedDecisionTasks=[...userDecisionTasks].sort((a,b)=>decisionRank(a)-decisionRank(b))
      const shownDecisionTasks=orderedDecisionTasks.slice(0,4)
      const hiddenDecisionCount=orderedDecisionTasks.length-shownDecisionTasks.length
      // The label and the priority must agree. A task that was sent back for
      // changes AND whose delivery moved is still "you asked for a change,
      // waiting on you" — so the label follows the same order as the sort.
      // The label must describe a state the ledger supports. Three are
      // legitimate: you asked for changes, the delivery moved, or the
      // technical review passed and you have not accepted it yet.
      //
      // There is deliberately no catch-all for an unrecognised decision:
      // the filter excludes such a task from the pending list entirely, so
      // the label is never asked to describe it. An earlier version had a
      // fourth branch here; it was unreachable, so no test could pin it,
      // and a mutation to it survived the suite.
      const decisionLabel=task=>task.userAcceptance?.latest?.decision==='changes_requested'?'（修改后待复验）':task.userAcceptance?.stale?'（验收过时）':'（审核已通过）'
      const hasFilter = Boolean(team || search.trim())
      const taskMatches = task => (!team || task.team === team) && `${task.id} ${task.title} ${task.role} ${task.stage || ''} ${task.progress_note || ''} ${task.summary}`.toLowerCase().includes(search.toLowerCase())
      const stateLabel = status => STATES.find(item => item[0] === status)?.[1] || status || '未知'
      const renderWorkViewSwitcher = activeView => h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '任务与拓扑视图切换' },
        h('button', { type: 'button', 'aria-pressed': activeView === 'kanban', onClick: () => { setTaskView('kanban'); if (tab !== 'tasks') setTab('tasks') } }, '状态看板'),
        h('button', { type: 'button', 'aria-pressed': activeView === 'tree', onClick: () => { setTaskView('tree'); if (tab !== 'tasks') setTab('tasks') } }, '依赖树'),
        h('button', { type: 'button', 'aria-pressed': activeView === 'topology', onClick: () => { if (tab !== 'agents') setTab('agents') } }, '成员拓扑图'))
      function renderTaskTree() {
        const tree = buildTaskDependencyTree(tasks, { match: hasFilter ? taskMatches : null })
        const parentIds = []
        const collectParents = node => {
          if (!node.ref && node.children.length) parentIds.push(node.id)
          node.children.forEach(collectParents)
        }
        tree.roots.forEach(collectParents)
        tree.cycles.forEach(collectParents)
        const toggleNode = id => setCollapsedTreeIds(old => ({ ...old, [id]: !old[id] }))
        const expandAll = () => setCollapsedTreeIds({})
        const collapseAll = () => setCollapsedTreeIds(Object.fromEntries(parentIds.map(id => [id, true])))
        function renderNode(node, pathKey) {
          if (hasFilter && !node.subtreeMatched) return null
          const key = `${pathKey}/${node.id}${node.ref ? ':ref' : ''}`
          if (node.ref) {
            return h('li', { key, className: 'atw-tree-item' },
              h('button', { type: 'button', className: 'atw-tree-ref', onClick: () => open('task', { taskId: node.id }) },
                `${node.cycleRef ? '↻ 循环指向' : '↳ 已在上方展开'}：${node.id} · ${node.task.title}`,
                node.primaryParentId && !node.cycleRef ? h('span', { className: 'atw-mini-badge' }, `主上游 ${node.primaryParentId}`) : null))
          }
          const visibleChildren = node.children.filter(child => !hasFilter || child.subtreeMatched)
          const collapsed = Boolean(collapsedTreeIds[node.id])
          return h('li', { key, className: 'atw-tree-item' },
            h('div', { className: 'atw-tree-row' },
              visibleChildren.length ? h('button', {
                type: 'button', className: 'atw-tree-toggle',
                'aria-label': collapsed ? `展开 ${node.id} 下游任务` : `折叠 ${node.id} 下游任务`,
                'aria-expanded': !collapsed,
                onClick: () => toggleNode(node.id),
              }, collapsed ? '▸' : '▾') : null,
              h('button', {
                type: 'button', className: 'atw-tree-card',
                'data-status': node.task.status,
                'data-ready': node.ready ? 'true' : undefined,
                'data-dim': hasFilter && !node.matched ? 'true' : undefined,
                onClick: () => open('task', { taskId: node.id }),
              },
                h('div', { className: 'atw-tree-card-head' },
                  h('i', { className: `atw-dot ${node.task.status}` }),
                  h('span', { className: 'atw-id atw-muted' }, node.id),
                  h('span', { className: 'atw-tree-title' }, node.task.title),
                  h('span', { className: 'atw-mini-badge' }, stateLabel(node.task.status)),
                  (node.task.stage || Number.isInteger(node.task.progress_percent)) ? h('span', { className: 'atw-stage-pill' }, [node.task.stage, Number.isInteger(node.task.progress_percent) ? `${node.task.progress_percent}%` : ''].filter(Boolean).join(' · ')) : null,
                  node.ready ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, '可开工') : null,
                  node.blockedByFailed ? h('span', { className: 'atw-mini-badge atw-danger' }, '上游阻塞') : null,
                  node.missingDeps.length ? h('span', { className: 'atw-mini-badge atw-danger' }, `缺失依赖 ${node.missingDeps.join(', ')}`) : null),
                h('div', { className: 'atw-tree-meta' },
                  h('span', { className: 'atw-pill' }, node.task.team),
                  h('span', null, node.task.role),
                  node.task.assignee ? h('span', null, `执行者 ${node.task.assignee}`) : null,
                  node.knownDeps.length > 1 ? h('span', null, `全部前置：${node.knownDeps.join(', ')}`) : null,
                  node.downstreamCount ? h('span', null, `下游 ${node.downstreamCount}`) : null),
                (node.task.progress_note || node.task.block_reason) ? h('p', { className: 'atw-card-progress' }, node.task.progress_note || node.task.block_reason) : null)),
            visibleChildren.length && !collapsed ? h('ul', { className: 'atw-tree-list' }, ...visibleChildren.map(child => renderNode(child, key))) : null)
        }
        const rootElements = tree.roots.map(node => renderNode(node, 'root')).filter(Boolean)
        const cycleElements = tree.cycles.map(node => renderNode(node, 'cycle')).filter(Boolean)
        return h('section', { className: 'atw-task-tree-wrap', 'aria-label': '任务依赖树' },
          h('div', { className: 'atw-tree-summary' },
            h('div', { className: 'atw-tree-summary-badges' },
              h('span', { className: 'atw-mini-badge' }, `总计 ${tree.summary.total}`),
              h('span', { className: 'atw-mini-badge' }, `根任务 ${tree.summary.roots}`),
              h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.summary.ready ? 'ready' : 'inactive' }, `可开工 ${tree.summary.ready}`),
              h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.summary.blocked ? 'unknown' : 'inactive' }, `阻塞/缺依赖 ${tree.summary.blocked}`),
              h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.summary.completed ? 'ready' : 'inactive' }, `已完成 ${tree.summary.completed}`),
              tree.summary.cycleCount ? h('span', { className: 'atw-mini-badge atw-danger' }, `循环依赖 ${tree.summary.cycleCount}`) : null),
            parentIds.length ? h('div', { className: 'atw-row' },
              h('button', { type: 'button', className: 'atw-link', onClick: expandAll }, '全部展开'),
              h('button', { type: 'button', className: 'atw-link', onClick: collapseAll }, '全部折叠')) : null),
          tree.cycles.length ? h('p', { role: 'alert', className: 'atw-banner atw-warning' }, `检测到循环依赖，已单独列出避免遗漏：${tree.summary.cycleIds.join(', ')}`) : null,
          !rootElements.length && !cycleElements.length ? empty('当前筛选条件下没有匹配的任务。') : null,
          rootElements.length ? h('ul', { className: 'atw-tree-list atw-tree-roots' }, ...rootElements) : null,
          cycleElements.length ? h('div', null, h('h4', { className: 'atw-topology-heading' }, '循环依赖任务'), h('ul', { className: 'atw-tree-list atw-tree-roots' }, ...cycleElements)) : null)
      }
      const compactDecision = !acceptanceError && capabilities?.includes('task-acceptance') && userDecisionTasks.length === 0
      const boardDone = tasks.filter(t => t.status === 'done' || t.status === 'completed').length
      const boardInProgress = tasks.filter(t => t.status === 'in_progress').length
      const boardReview = tasks.filter(t => t.status === 'review').length
      const boardBlocked = tasks.filter(t => t.status === 'blocked').length
      const boardPending = tasks.filter(t => t.status === 'pending').length
      const boardPct = tasks.length ? Math.round((boardDone / tasks.length) * 100) : 0
      return h(React.Fragment, null,
        tasks.length ? h('div', { className: 'atw-board-progress', 'aria-label': '项目任务总体进度' },
          h('strong', null, `总体进度：${boardDone}/${tasks.length}（${boardPct}%）`),
          h('div', { className: 'atw-progress-track', role: 'progressbar', 'aria-valuenow': boardPct, 'aria-valuemin': 0, 'aria-valuemax': 100 },
            h('div', { className: 'atw-progress-fill', style: { width: `${boardPct}%` } })),
          boardInProgress ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, `进行中 ${boardInProgress}`) : null,
          boardReview ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown' }, `待审核 ${boardReview}`) : null,
          boardBlocked ? h('span', { className: 'atw-mini-badge atw-danger' }, `阻塞 ${boardBlocked}`) : null,
          boardPending ? h('span', { className: 'atw-mini-badge' }, `待开始 ${boardPending}`) : null) : null,
        compactDecision
          ? h('div', { className: 'atw-banner atw-decision-strip' },
              h('div', { className: 'atw-row' },
                h('strong', null, '待你决定：0 项'),
                h('span', { className: 'atw-muted' }, '当前没有待决定任务。')),
              button('查看交付并验收', () => { const first = orderedDecisionTasks[0] || tasks[0]; if (first) open('task', { taskId: first.id }) }, !tasks.length, 'atw-primary'))
          : h('div',{className:'atw-banner'},acceptanceError?h('strong',null,'待决定项：无法统计（验收记录不可读取）'):h('strong',null,`待你决定：${userDecisionTasks.length} 项`),h('p',{className:'atw-muted'},acceptanceError?'本项目的验收状态未知，因此不列出待决定项——列出也无法判断哪一项真的需要你决定。':shownDecisionTasks.map(task=>`${task.id} ${task.title}${decisionLabel(task)}`).join(' · ') || '当前没有待决定任务。'),!acceptanceError&&hiddenDecisionCount>0?h('p',{className:'atw-muted'},`另有 ${hiddenDecisionCount} 项待决定未列出，可在任务看板中查找。`):null,!capabilities?.includes('task-acceptance')?h('p',{role:'alert'},'当前后端不支持验收记录；请安装对应候选版本后再操作。此页不会伪装已保存。'):null,acceptanceError?h('p',{role:'status',className:'atw-muted'},`本项目的验收记录不可读取（已停用，未伪造记录）：${acceptanceError}`):null,button('查看交付并验收',()=>{const first=orderedDecisionTasks[0]||tasks[0];if(first)open('task',{taskId:first.id})},!tasks.length,'atw-primary')),
        h('div', { className: 'atw-filters' }, renderWorkViewSwitcher(taskView), h('input', { 'aria-label': '搜索任务', placeholder: '搜索编号、标题、角色、摘要…', value: search, onChange: e => setSearch(e.target.value) }), h('select', { 'aria-label': '团队筛选', value: team, onChange: e => setTeam(e.target.value) }, h('option', { value: '' }, '全部团队'), ...[...new Set(tasks.map(task => task.team))].sort().map(value => h('option', { key: value, value }, value))), button('+ 新增任务', () => open('task-form'), !project || !workspace?.tracker, 'atw-primary')),
        !tasks.length ? empty('还没有任务。新增任务后，由你明确发送执行指令给 Commander。') : taskView === 'tree' ? renderTaskTree() :
        h('div', { className: 'atw-board' }, ...STATES.map(([status, label]) => {
          const rows = selectedTasks.filter(task => task.status === status)
          return h('section', { key: status, className: 'atw-column', 'aria-label': label }, h('div', { className: 'atw-column-title' }, h('i', { className: `atw-dot ${status}` }), label, h('span', { className: 'atw-muted' }, rows.length)), ...rows.map(task => {
            const stageTag = [task.stage, Number.isInteger(task.progress_percent) ? `${task.progress_percent}%` : ''].filter(Boolean).join(' · ')
            const cardNote = task.progress_note || task.block_reason || task.summary || ''
            return h('button', { key: task.id, className: 'atw-card', type: 'button', onClick: () => open('task', { taskId: task.id }) },
              h('div', { className: 'atw-row', style: { justifyContent: 'space-between', marginBottom: 4 } },
                h('span', { className: 'atw-id atw-muted' }, task.id),
                stageTag ? h('span', { className: 'atw-stage-pill' }, stageTag) : null),
              h('h3', null, task.title),
              h('div', { className: 'atw-row' },
                h('span', { className: 'atw-pill' }, task.team),
                h('span', { className: 'atw-muted' }, task.assignee ? `${task.role} · ${task.assignee}` : task.role),
                array(task.artifacts).length ? h('span', { className: 'atw-mini-badge' }, `产物 ${task.artifacts.length}`) : null),
              cardNote ? h('p', { className: 'atw-card-progress', title: cardNote }, cardNote) : null,
              array(task.depends_on).length ? h('p', { className: 'atw-muted', style: { marginTop: 6, fontSize: 11.5 } }, `依赖 ${task.depends_on.join(', ')}`) : null)
          }), !rows.length ? h('p', { className: 'atw-muted', style: { textAlign: 'center', padding: 14 } }, '暂无任务') : null)
        })))
    }
    // Only the member's OWN route, exactly as getAgents reports it
    // (src/index.js:73-99). A missing route stays "未观测": the parent's or a
    // sibling's model is never substituted and no default model is invented.
    function memberRoute(member) {
      const route = member?.route
      const provider = route && typeof route === 'object' && typeof route.provider === 'string' ? route.provider.trim() : ''
      const model = route && typeof route === 'object' && typeof route.model === 'string' ? route.model.trim() : ''
      if (!provider || !model) return h('span', null, '未观测')
      const effort = typeof route.reasoningEffort === 'string' && route.reasoningEffort.trim() ? route.reasoningEffort.trim() : null
      const label = `${provider} / ${model}${effort ? ` / effort=${effort}` : ''}`
      return h('code', { title: label }, label)
    }
    const [topologyOrganization, setTopologyOrganization] = useState(null)
    useEffect(() => {
      if (tab !== 'agents' || mode !== 'project' || active === false || !workspaceId || !rootId) return
      const controller = new AbortController()
      api({workspaceId, action: 'org'}, controller.signal).then(result => {
        if (controller.signal.aborted) return
        setTopologyOrganization(result.workspaceId === workspaceId && !result.error ? {workspaceId, project: result.org?.project} : null)
      }).catch(() => {
        if (!controller.signal.aborted) setTopologyOrganization(null)
      })
      return () => controller.abort()
    }, [workspaceId, rootId, tab, mode, active, catalogVersion])

    function renderMemberTopology(members) {
      const organization = topologyOrganization?.workspaceId === workspaceId ? topologyOrganization.project : null
      const topology = buildMemberTopology({rootId, members, projects, organization})
      const boundRoot = array(rootBindings).find(row => row.sessionId === rootId) || null
      const rootRow = roots.find(r => r.id === rootId)
      const identifiedTree = buildIdentifiedOrgTree({
        workspaces: [workspace || { id: workspaceId || 'workspace', title: workspace?.title || workspaceId || '当前工作区', path: workspace?.path || '' }],
        collabRows: [{
          workspaceId: workspaceId || 'workspace',
          enabled: true,
          station: boundRoot?.slot === 'overall-commander',
          commanderKnown: true,
          overallState: boundRoot?.slot === 'overall-commander' ? 'ready' : 'unbound',
          overallCommander: boundRoot?.slot === 'overall-commander' ? { sessionId: rootId, bindingId: boundRoot.bindingId, modelState: boundRoot.modelState } : null,
          projectCommander: { sessionId: rootId, bindingId: boundRoot?.bindingId || null, modelState: boundRoot?.modelState || null },
          roleBindings: array(rootBindings)
            .filter(row => typeof row?.slot === 'string' && row.slot.startsWith('role:') && row.workspaceId === workspaceId && row.sessionId)
            .map(row => ({ ...row, role: row.slot.slice(5) })),
        }],
        overviewProjects: [{ id: workspaceId || 'workspace', sessions: array(observeData?.sessions), ledger: { projects } }],
        agentsByWorkspace: {
          [workspaceId || 'workspace']: {
            root: agentData?.root?.id === rootId ? agentData.root : { id: rootId, title: rootRow ? rootLabel(rootRow) : 'Commander', activity: 'unknown' },
            members,
            organization,
          },
        },
        scopeWorkspaceId: workspaceId || 'workspace',
      })
      const flatNodes = []
      const walkTopo = node => { flatNodes.push(node); for (const c of node.children || []) walkTopo(c) }
      identifiedTree.roots.forEach(walkTopo)
      const selectedNode = flatNodes.find(n => n.id === agentTopoSelectedId) || null
      const selectedMember = selectedNode?.kind === 'member' ? members.find(m => m.id === selectedNode.sessionId) || null : null
      const taskLink = (task, index) => h('li', { key: index }, `${task.title || task.id} · ${task.id} · ${task.project || '任务分组未核实'}`)
      function renderMember({member, tasks, teams}) {
        return h('li', {key: member.id},
          h('article', {className: 'atw-member'},
            h('div', {className: 'atw-row'}, h('strong', null, sessionTitle({id:member.id,title:member.label}) || '团队成员'), h('span', {className: 'atw-pill'}, activityLabel(member.activity))),
            tasks.length ? h('div', null, '当前任务', h('ul', null, ...tasks.map(taskLink))) : h('p', null, '当前任务：未关联'),
            h('details', null, h('summary', null, '会话详情'), h('p', null, '模型路线：', memberRoute(member)), h('p', {className: 'atw-muted'}, `模式：${member.mode || '未知'} · ${date(member.lastEventTime)}`), member.lastText ? h('pre', null, member.lastText) : null),
            h('div', {className: 'atw-row'}, button('发消息…', () => open('message', {member}), !workspace?.tracker), button('中断…', () => open('interrupt', {member}), !workspace?.tracker, 'atw-danger'))),
          teams.length ? renderTeams(teams) : null)
      }
      function renderTeams(teams) {
        return h('ul', {className: 'atw-topology-list'}, ...teams.map(({team, groups}) =>
          h('li', {key: team === null ? 'unknown' : 'team:' + team},
            h('h4', {className: 'atw-topology-heading'}, team || '团队未核实'),
            h('ul', {className: 'atw-topology-list'}, ...groups.map(({key, roleLabel, idle, entries}) =>
              h('li', {key}, h('details', {open: entries.length === 1},
                h('summary', null, `${roleLabel || '身份未核实'} · 空闲 ${idle}/${entries.length}`),
                h('ul', {className: 'atw-topology-list'}, ...entries.map(renderMember)))))))))
      }
      return h('section', {className: 'atw-topology', 'aria-label': '成员拓扑图'},
        h('div', { className: 'atw-row', style: { justifyContent: 'space-between', marginBottom: 8 } },
          h('div', { className: 'atw-row' },
            h('h3', null, '成员拓扑图'),
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': identifiedTree.stats.members ? 'ready' : 'inactive' }, `有身份成员 ${identifiedTree.stats.members}`),
            identifiedTree.stats.filteredAnonymous > 0 ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown' }, `已过滤 ${identifiedTree.stats.filteredAnonymous} 个无身份会话`) : null),
          h('div', { className: 'atw-row' },
            h('button', { type: 'button', className: 'atw-link', onClick: () => setAgentTopoCollapsed({}) }, '全部展开'),
            h('button', { type: 'button', className: 'atw-link', onClick: () => { setProjectModal(false); setMode('topology') } }, '切到全局成员拓扑 ↗'))),
        h('div', { className: 'atw-xmind-canvas atw-xmind-inline' },
          identifiedTree.roots.length
            ? h('div', { className: 'atw-xmind-stage' },
                h(XMindBranchTree, {
                  roots: identifiedTree.roots,
                  collapsedMap: agentTopoCollapsed,
                  selectedId: agentTopoSelectedId,
                  onToggle: id => setAgentTopoCollapsed(old => ({ ...old, [id]: !old[id] })),
                  onSelect: node => setAgentTopoSelectedId(old => old === node.id ? '' : node.id),
                }))
            : empty('尚未选择已绑定的指挥根会话。')),
        identifiedTree.stats.members === 0 && members.length > 0 ? h('p', { role: 'status', className: 'atw-muted', style: { marginTop: 8 } }, `当前观测到 ${members.length} 个子会话，但均未绑定组织角色或任务账本身份；XMind 架构图仅展示有身份节点。`) : null,
        selectedNode?.kind === 'member' ? h('div', { className: 'atw-xmind-inspector', style: { marginTop: 10 }, 'aria-label': '选中成员操作' },
          h('div', { className: 'atw-row' },
            h('span', { className: 'atw-xmind-identity', 'data-accent': selectedNode.accent || 'member' }, selectedNode.identity),
            h('strong', null, selectedNode.title),
            h('span', { className: 'atw-muted' }, activityLabel(selectedMember ? selectedMember.activity : selectedNode.activity)),
            selectedNode.sessionId ? h('span', { className: 'atw-id atw-muted' }, selectedNode.sessionId) : null,
            h('span', { className: 'atw-spacer' }),
            selectedMember ? button('发消息…', () => open('message', { member: selectedMember }), !workspace?.tracker) : null,
            selectedMember ? button('中断…', () => open('interrupt', { member: selectedMember }), !workspace?.tracker, 'atw-danger') : null,
            !selectedMember && selectedNode.sessionId && openHostSession ? button('↗ 去聊天窗口', () => openHostSession(selectedNode.sessionId)) : null,
            h('button', { type: 'button', className: 'atw-link', onClick: () => setAgentTopoSelectedId('') }, '收起'))) : null,
        h('details', { className: 'atw-disclosure', style: { marginTop: 10 } },
          h('summary', null, `全部观测成员与模型路线明细（${members.length}）`),
          h('p', {className: 'atw-muted'}, '身份优先采用组织绑定。团队和账本角色按会话 ID 核对；此明细包含所有真实观测到的子会话及其模型路线。'),
          topology.teams.length ? renderTeams(topology.teams) : null,
          topology.unattached.length ? h('p', {role: 'status'}, `${topology.unattached.length} 位成员的上级关系未核实。列表未将其归入当前组织。`) : null))
    }

    function renderAgents() {
      const agentSnapshot = agentData?.root?.id === rootId ? agentData : null
      const members = array(agentSnapshot?.agents)
      const workspaceRoleBindings = array(rootBindings).filter(row => typeof row?.slot === 'string' && row.slot.startsWith('role:') && row.workspaceId === workspaceId && row.sessionId && row.sessionId !== rootId)
      const hasTopologyMembers = members.length > 0 || workspaceRoleBindings.length > 0
      return h(React.Fragment, null,
        h('div', { className: 'atw-agents-switch-bar' },
          h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '任务与拓扑视图切换' },
            h('button', { type: 'button', 'aria-pressed': false, onClick: () => { setTaskView('kanban'); setTab('tasks') } }, '状态看板'),
            h('button', { type: 'button', 'aria-pressed': false, onClick: () => { setTaskView('tree'); setTab('tasks') } }, '依赖树'),
            h('button', { type: 'button', 'aria-pressed': true, onClick: () => {} }, '成员拓扑图')),
          h('span', { className: 'atw-muted' }, '在状态看板、任务依赖树与真实成员拓扑图之间切换')),
        h('div', { className: 'atw-row' }, h('strong', null, 'Commander 根会话'), h('select', { value: rootId, 'aria-label': '选择 Commander 根会话', disabled: busy, onChange: e => { current.current.rootId = e.target.value; setRootId(e.target.value) }, style: { flex: 1, minWidth: 180 } }, h('option', { value: '' }, '选择此工作区的根会话'), ...roots.map(row => h('option', { key: row.id, value: row.id }, `${rootLabel(row)}${owned(row.id) ? ' · 本工作台' : ''}`))), button('新建普通会话并绑定角色…', () => openRoleBinding('new'), !workspaceId)),
        h('p', { className: 'atw-muted atw-toolbar-note' }, '仅显示 cwd 匹配当前工作区的根会话。既有会话保持原生 owner；创建不会自动执行项目。inactive 仅表示当前不运行，不等于任务完成。'),
        !workspace?.tracker ? h('p', { className: 'atw-banner atw-muted' }, '此项目未启用任务账本。可新建普通会话并绑定角色；任务账本操作需先启用账本。') : null,
        rootId ? h('div', { className: 'atw-banner' }, h('div', { className: 'atw-row' }, h('strong', null, agentSnapshot?.root?.title || 'Commander'), h('span', { className: 'atw-pill' }, activityLabel(agentSnapshot?.root?.activity))), h('div', { className: 'atw-row', style: { marginTop: 10 } }, button('发送任务分组执行指令', () => prepareSend(), !project || !workspace?.tracker, 'atw-primary'), ownCurrent?.id === rootId && conversation ? button(showConversation ? '收起当前会话' : '显示当前会话', () => setShowConversation(old => !old)) : owned(rootId) ? button('恢复本工作台会话', restoreCommander, !workspace?.tracker) : null)) : empty('尚无 Commander。你仍可以查看项目和任务；按需创建会话，或选择现有根会话。'),
        h('div', { className: 'atw-banner', 'aria-label': '指挥身份' },
          h('div', { className: 'atw-row' },
            h('strong', null, '指挥身份'),
            h('span', null, rootId ? (array(rootBindings).find(row => row.sessionId === rootId) ? `${slotName(array(rootBindings).find(row => row.sessionId === rootId).slot)} · 模型状态 ${array(rootBindings).find(row => row.sessionId === rootId).modelState || '未知'}` : '未绑定：会话已存在，但尚未担任指挥角色') : '尚未选择根会话'),
            h('span', { className: 'atw-spacer' }),
            rootId && !array(rootBindings).some(row => row.sessionId === rootId) ? button('绑定指挥角色…', () => openRoleBinding('existing', rootId)) : null,
            button('选模创建普通会话…', () => openRoleBinding('new'))),
          h('p', { className: 'atw-muted' }, '创建会话 ≠ 担任指挥：绑定后该会话才能以指挥身份使用会话协作与模型分派工具。普通会话落在当前工作区（项目分组账本按 slug 管理，会话层只有工作区）。')),
        agentError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, agentError) : null,
        ...array(agentSnapshot?.diagnostics).map((item, index) => h('div', { className: 'atw-banner atw-muted', key: index }, asText(item))),
        rootId && hasTopologyMembers ? renderMemberTopology(members) : null,
        rootId && !hasTopologyMembers && !agentError ? empty(loading ? '正在读取真实成员状态…' : '未发现成员。这里不会把任务角色虚构为 Agent。') : null,
        showConversation && ownCurrent?.id === rootId && conversation ? h('div', { className: 'atw-conversation' }, conversation) : null)
    }
    function renderEvents() {
      return !allEvents.length ? empty('当前项目还没有事件。') : h('div', { className: 'atw-events' }, ...allEvents.map((event, index) => h('article', { className: 'atw-event', key: `${event.at || event.time || ''}-${index}` }, h('div', { className: 'atw-row' }, h('strong', null, event.type || event.event || '事件'), h('span', { className: 'atw-pill' }, event.task_id || event.task || '项目'), h('span', { className: 'atw-spacer' }), h('time', { className: 'atw-muted' }, date(event.at || event.time || event.timestamp))), h('details', null, h('summary', { className: 'atw-muted' }, '事件详情'), h('pre', null, asText(event))))))
    }
    async function saveTaskAcceptance(task, decision) {
      // Guard with the same conditions as the disabled button, not only the
      // confirmation checkbox: the control is disabled for several reasons and
      // a submission must not slip through when the state it would write is
      // untrustworthy (e.g. the project projection failed). A task whose
      // acceptance view is missing entirely is blocked for the same reason.
      if (mutation.current || !workspace?.tracker || !form.acceptanceConfirm || acceptanceError || !task.userAcceptance) return
      mutation.current = true; setBusy(true); setFormError('')
      const ticket = generation.current
      try {
        await api({action:'task-acceptance',workspaceId,slug,taskId:task.id,submissionKey:task.userAcceptance?.submissionKey,decision,note:form.acceptanceNote || '',confirmed:true,requestId:requestId()})
        if (mounted.current && ticket === generation.current) {
          setForm(old=>({...old,acceptanceConfirm:false}))
          setNotice('用户验收已保存；技术审核、账本状态及执行链均未改变。')
          await refresh()
        }
      } catch(err) { if (mounted.current && ticket === generation.current) setFormError(err.message) }
      finally { mutation.current = false; if (mounted.current) setBusy(false) }
    }
    function renderTaskAcceptance(task) {
      const view=task.userAcceptance, latest=view?.latest
      const capable=!!capabilities?.includes('task-acceptance')
      // One disabled reason set for every control, so no button can look enabled
      // while the backend cannot record the decision. A failed project
      // projection makes every task view untrustworthy, so it blocks too.
      const blocked=busy || !form.acceptanceConfirm || !view || !capable || !workspace?.tracker || !!acceptanceError
      const unsupported=!capable
      return section('用户验收（独立于技术审核）', h(React.Fragment,null,
        // The project-level failure reason must be visible here even when the
        // task still carries a (now untrustworthy) view: a task-level view
        // cannot vouch for itself once the project projection failed.
        acceptanceError ? h('p',{role:'alert',className:'atw-banner atw-error'},`用户验收记录不可读取（已停用，未伪造记录）：${acceptanceError}`) : null,
        h('p',{role:'status'},!view ? (acceptanceError ? `用户验收记录不可用：${acceptanceError}` : '用户验收记录不可用') : view.stale ? '交付已变化，原验收已过期，请重新核对' : !latest ? '尚未验收' : latest.decision==='accepted' ? '已接受调查结论' : '已要求修改'),
        unsupported ? h('p',{role:'alert',className:'atw-banner atw-error'},'当前后端不支持验收记录；请安装对应候选版本后再操作。此页不会伪装已保存。') : null,
        latest ? h('p',null,`${date(latest.at)} · ${latest.note || '无备注'}`) : null,
        h('p',{className:'atw-muted'},'仅记录显式提交的用户验收意向；未认证操作人身份，不把聊天接受当作 GUI 操作，不改变技术审核/账本状态，不发送命令或证明执行链。'),
        h('p',{className:'atw-muted'},'证据强度限定：本次验收只核对已声明产物能否读取；若该任务没有独立技术审核、或没有声明任何产物，界面不会替你判断结论是否成立，请自行确认后再记录。'),
        h('label',{className:'atw-field'},h('span',null,'验收 / 修改意见'),h('textarea',{value:form.acceptanceNote || '',maxLength:4000,disabled:busy,onChange:e=>setForm(old=>({...old,acceptanceNote:e.target.value}))})),
        h('label',null,h('input',{type:'checkbox',checked:!!form.acceptanceConfirm,disabled:busy,onChange:e=>setForm(old=>({...old,acceptanceConfirm:e.target.checked}))}),' 我已核对交付原文与独立审核，确认记录本次选择'),
        // Say why the control is unavailable. A disabled button with no
        // explanation is indistinguishable from a broken one, and a failed
        // project projection must not look like an ordinary disabled control.
        // `busy` comes first: while a submission is in flight it is the
        // actual reason, and it would otherwise be masked by the other
        // conditions (which are all true at that moment too).
        blocked ? h('p',{className:'atw-muted'},busy ? '正在提交，请稍候。' : acceptanceError ? '当前不可记录：本项目的验收记录不可读取，请刷新后重试。' : !capable ? '当前不可记录：后端不支持验收记录。' : !workspace?.tracker ? '当前不可记录：该工作区未启用任务账本。' : !view ? '当前不可记录：未能取得该任务的验收状态。' : '当前不可记录：请先勾选上方确认框。') : null,
        h('div',{className:'atw-row'},button('接受调查结论',()=>saveTaskAcceptance(task,'accepted'),blocked,'atw-primary'),button('要求修改',()=>saveTaskAcceptance(task,'changes_requested'),blocked)),
        view?.history?.length ? h('details',null,h('summary',null,`验收历史 · ${view.history.length}`),...view.history.map(row=>h('p',{key:row.id},`${date(row.at)} · ${row.decision==='accepted'?'接受调查结论':'要求修改'} · ${row.note || '无备注'}`))) : null))
    }
    function renderDrawer() {
      if (!drawer) return null
      let title = '', content
      if (drawer.type === 'ai-draft') {
        title='AI草稿'
        content=h(DraftPage,{key:JSON.stringify([workspaceId,slug]),workspaceId,active:active!==false,missionScope:draftScope,contextKey:slug})
      } else if (drawer.type === 'project') {
        title = '创建任务分组'
        content = h('form', { onSubmit: submitProject }, field('slug', '任务分组标识', { required: true, placeholder: '例如 dashboard-v2', maxLength: 100 }), field('goal', '任务分组目标', { required: true, multiline: true, placeholder: '说明目标、交付物和约束…' }), h('p', { className: 'atw-muted atw-toolbar-note' }, '创建只维护任务分组账本，不自动创建会话或执行任务。'), submit('创建任务分组'))
      } else if (drawer.type === 'task-form') {
        title = '新增任务'
        content = h('form', { onSubmit: submitTask }, h(DraftAssistant,{workspaceId,kind:'task',contextKey:JSON.stringify(['new-task',slug]),active:active!==false&&!busy,missionScope:draftScope,value:JSON.stringify(form),onAdoption:(metadata,value)=>{taskAdoption.current=metadata?{metadata,value}:null},onApply:(text,proposal)=>{
          const next=proposal?{...form,title:proposal.title||'',goal:proposal.goal||'',scope:proposal.scope||'',team:proposal.team||form.team||'',role:proposal.role||form.role||'',acceptance:array(proposal.acceptanceCriteria).join(' | '),depends:array(proposal.dependsOnCandidates).map(row=>row.taskRef?.taskId).filter(id=>tasks.some(task=>task.id===id)).join(','),confirm:false}:{...JSON.parse(text),confirm:false}
          setForm(next);try{globalThis.localStorage?.setItem('dsh-agent-team.task-form.v1:'+JSON.stringify([workspaceId,slug,draftScope]),JSON.stringify(next))}catch{}return JSON.stringify(next)
        }}), field('id', '任务编号', { required: true, placeholder: 'ENG-001' }), field('title', '标题', { required: true }), field('goal','任务目标',{multiline:true}), field('scope','任务范围',{multiline:true}), field('team', '团队', { required: true, placeholder: 'engineering' }), field('role', '角色', { required: true, placeholder: 'worker' }), field('acceptance', '验收标准（用 | 分隔）', { required: true, multiline: true, placeholder: '实现接口 | 测试通过 | 提交证据' }), field('depends', '依赖编号（逗号分隔，依赖须已存在）', { placeholder: 'PLAN-001,ENG-001' }), submit('保存任务'))
      } else if (drawer.type === 'task') {
        const task = tasks.find(item => item.id === drawer.taskId)
        title = task ? `${task.id} · 任务详情` : '任务已不可用'
        const canBlockDrawerTask = Boolean(task && workspace?.tracker && ['in_progress', 'pending', 'review'].includes(task.status))
        const canProgressDrawerTask = Boolean(task && workspace?.tracker && ['in_progress', 'blocked', 'review'].includes(task.status))
        const canLedgerReview = Boolean(task && workspace?.tracker && task.status === 'review')
        const sameReviewerAsAssignee = Boolean(task?.assignee && (drawerReview.reviewer || '').trim() === task.assignee)
        const switchSessionId = task?.assignee && array(rootBindings).some(b => b.sessionId === task.assignee) ? task.assignee : boundRootSessionId
        const progressHistory = array(task?.progress_history).slice().reverse()
        const submitDrawerProgress = () => {
          if (!canProgressDrawerTask) return
          const note = (drawerProgress.note || '').trim()
          if (!note) { setFormError('请填写当前阶段进展说明。'); return }
          const argv = ['progress-task', project.slug, task.id, '--note', note, '--by', 'owner']
          const stage = (drawerProgress.stage || '').trim()
          if (stage) argv.push('--stage', stage)
          const pctRaw = String(drawerProgress.percent ?? '').trim()
          if (pctRaw !== '') {
            const pct = Number(pctRaw)
            if (!Number.isInteger(pct) || pct < 0 || pct > 100) { setFormError('进度百分比必须是 0 到 100 的整数。'); return }
            argv.push('--percent', String(pct))
          }
          run(() => command(argv), () => {
            setDrawerProgress({ stage: '', percent: '', note: '' })
            setDrawerProgressOpen(false)
            setNotice(`已记录 ${task.id} 阶段进展。`)
          })
        }
        const submitDrawerReview = approve => {
          if (!canLedgerReview) return
          const reviewer = (drawerReview.reviewer || '').trim() || 'owner'
          const fb = (drawerReview.feedback || '').trim()
          if (!fb) { setFormError('请填写审核意见（通过依据或退回修改要求）。'); return }
          if (!drawerReview.confirm) { setFormError('请先勾选确认已核对交付产物与验收标准。'); return }
          if (task.assignee && task.assignee === reviewer) { setFormError(`审核人不能与执行者（${task.assignee}）相同。`); return }
          run(() => command(['review-task', project.slug, task.id, '--reviewer', reviewer, approve ? '--approve' : '--reject', '--feedback', fb]), () => {
            setDrawerReview(old => ({ ...old, feedback: '', confirm: false }))
            setNotice(approve ? `已审核通过 ${task.id}，账本状态已更新为 completed。` : `已退回 ${task.id}，账本状态已更新为 blocked。`)
          })
        }
        content = task ? h(React.Fragment, null, h('h2', null, task.title), h('p', { className: 'atw-muted atw-toolbar-note' }, `${STATES.find(item => item[0] === task.status)?.[1] || task.status} · ${task.team} / ${task.role} · 执行者：${task.assignee || '未分派'}`), section('任务目标', h('p', null, task.description || task.title || '暂无')), section('当前阶段与进展（共享任务板）', h(React.Fragment, null,
          h('div', { className: 'atw-row', style: { marginBottom: 6 } },
            h('span', { className: 'atw-stage-pill' }, `阶段：${task.stage || '未标记'}`),
            Number.isInteger(task.progress_percent) ? h('span', { className: 'atw-mini-badge' }, `完成度 ${task.progress_percent}%`) : null,
            task.progress_by ? h('span', { className: 'atw-muted', style: { fontSize: 12 } }, `上报人：${task.progress_by}`) : null,
            task.progress_updated_at ? h('span', { className: 'atw-muted', style: { fontSize: 12 } }, `更新于 ${date(task.progress_updated_at)}`) : null),
          h('p', { style: { whiteSpace: 'pre-wrap' } }, task.progress_note || '尚未上报中间阶段进展（角色可通过 task_progress_update 或 progress-task 实时更新）。'),
          progressHistory.length ? h('details', null,
            h('summary', null, `阶段进展时间线 · ${progressHistory.length}`),
            h('div', { className: 'atw-progress-timeline' }, ...progressHistory.map((item, index) => h('div', { key: `${item.at || index}-${index}`, className: 'atw-progress-entry' },
              h('div', { className: 'atw-muted', style: { fontSize: 11.5 } }, [date(item.at), item.stage ? `阶段:${item.stage}` : '', Number.isInteger(item.percent) ? `${item.percent}%` : '', item.by || ''].filter(Boolean).join(' · ')),
              h('div', { style: { whiteSpace: 'pre-wrap' } }, item.note || ''),
              array(item.artifacts).length ? h('div', { className: 'atw-muted', style: { fontSize: 11.5 } }, `附产物：${item.artifacts.join(', ')}`) : null)))) : null,
          canProgressDrawerTask && !drawerProgressOpen ? h('div', { style: { marginTop: 8 } }, button('补充阶段进展', () => { setDrawerProgress({ stage: task.stage || '', percent: Number.isInteger(task.progress_percent) ? String(task.progress_percent) : '', note: '' }); setDrawerProgressOpen(true) }, false)) : null,
          canProgressDrawerTask && drawerProgressOpen ? h('div', { className: 'atw-banner', style: { marginTop: 8 } },
            h('div', { className: 'atw-row' },
              h('label', { className: 'atw-field', style: { flex: 1 } }, h('span', null, '当前阶段（可选）'), h('input', { type: 'text', value: drawerProgress.stage, disabled: busy, maxLength: 40, placeholder: '如：调研 / 设计 / 实现 / 自测', onChange: e => setDrawerProgress(old => ({ ...old, stage: e.target.value })) })),
              h('label', { className: 'atw-field', style: { width: 110 } }, h('span', null, '进度 %（0-100）'), h('input', { type: 'number', min: 0, max: 100, value: drawerProgress.percent, disabled: busy, placeholder: '0-100', onChange: e => setDrawerProgress(old => ({ ...old, percent: e.target.value })) }))),
            h('label', { className: 'atw-field' }, h('span', null, '进展说明（必填）'), h('textarea', { value: drawerProgress.note, disabled: busy, maxLength: 500, placeholder: '一句话写明当前处理到哪一步、产出了什么、下一步做什么…', onChange: e => setDrawerProgress(old => ({ ...old, note: e.target.value })) })),
            h('div', { className: 'atw-row' },
              button('保存进展', submitDrawerProgress, !drawerProgress.note.trim(), 'atw-primary'),
              button('取消', () => setDrawerProgressOpen(false)))) : null)), section('验收标准', h('ul', null, ...array(task.acceptance_criteria).map((text, i) => h('li', { key: i }, text)))), section('依赖', h('p', null, array(task.depends_on).join(', ') || '无依赖')), section('提交摘要', h('p', null, task.summary || '尚未提交')), task.block_reason ? section('阻塞原因', h('p', null, task.block_reason)) : null, section('独立技术审核结论（账本记录）', h(React.Fragment,null,h('p',null,task.review ? `${task.review.approved ? '通过' : '要求修改'} · 审核者：${task.review.reviewer || '未提供'} · ${date(task.review.at)}` : '尚未审核'),h('p',{style:{whiteSpace:'pre-wrap'}},task.review?.feedback || '暂无审核意见'),h('details',null,h('summary',null,'审核原始记录与历史'),h('pre', null, asText({ review: task.review || '尚未审核', history: task.review_history || [] }))),
          canLedgerReview ? h('div', { className: 'atw-chain-action', style: { marginTop: 10 } },
            h('h4', null, '写入账本审核结论（review-task）'),
            h('p', { className: 'atw-muted', style: { marginBottom: 8 } }, '审核通过会将账本状态置为 completed 并移出首页「待你决定」；退回返工会置为 blocked。'),
            h('label', { className: 'atw-field' }, h('span', null, '审核人标识（不得与执行者同名）'), h('input', { type: 'text', value: drawerReview.reviewer, disabled: busy, maxLength: 120, onChange: e => setDrawerReview(old => ({ ...old, reviewer: e.target.value })) })),
            sameReviewerAsAssignee ? h('p', { role: 'alert', className: 'atw-danger', style: { fontSize: 12 } }, `审核人不能与执行者（${task.assignee}）相同。`) : null,
            h('label', { className: 'atw-field' }, h('span', null, '审核意见（必填）'), h('textarea', { value: drawerReview.feedback, disabled: busy, maxLength: 4000, placeholder: '写明通过依据或退回修改要求…', onChange: e => setDrawerReview(old => ({ ...old, feedback: e.target.value })) })),
            h('label', { className: 'atw-row', style: { marginBottom: 10 } }, h('input', { type: 'checkbox', checked: drawerReview.confirm, disabled: busy, onChange: e => setDrawerReview(old => ({ ...old, confirm: e.target.checked })) }), '我已核对下方交付原文与验收标准，确认写入任务账本'),
            h('div', { className: 'atw-row' },
              button('审核通过（结单）', () => submitDrawerReview(true), !drawerReview.confirm || !drawerReview.feedback.trim() || sameReviewerAsAssignee, 'atw-primary'),
              button('退回返工', () => submitDrawerReview(false), !drawerReview.confirm || !drawerReview.feedback.trim() || sameReviewerAsAssignee, 'atw-danger'))) : null)), section('交付物 / 可读原文', array(task.artifacts).length ? h('div', { className: 'atw-row' }, ...array(task.artifacts).map(path => button(`阅读原文：${path}`, () => viewArtifact(path), false, '', { key: path }))) : h('p', null, '暂无产物')), h('details',null,h('summary',null,'提交 / 审核原始账本'),button('读取任务账本原文',()=>viewArtifact('tasks.json'))), renderTaskAcceptance(task),
          drawerBlockOpen && canBlockDrawerTask ? h('div', { className: 'atw-banner', style: { marginTop: 12 } },
            h('label', { className: 'atw-field' }, h('span', null, '阻塞 / 转交原因'), h('input', { type: 'text', value: drawerBlockReason, disabled: busy, onChange: e => setDrawerBlockReason(e.target.value) })),
            h('div', { className: 'atw-row' },
              button('确认标记阻塞', () => run(() => command(['block-task', project.slug, task.id, '--reason', drawerBlockReason.trim() || '原会话中断或停滞，标为阻塞以便重新派发续跑']), () => setDrawerBlockOpen(false)), false, 'atw-danger'),
              button('取消', () => setDrawerBlockOpen(false)))) : null,
          h('div', { className: 'atw-row', style: { marginTop: 12 } },
            button('将此任务发送给 Commander…', () => prepareSend(task), !workspace?.tracker, 'atw-primary'),
            canBlockDrawerTask && !drawerBlockOpen ? button('标为阻塞（转交/重开）', () => setDrawerBlockOpen(true), false) : null,
            switchSessionId ? button('快捷换模型', () => openModelSwitch({ workspaceId, sessionId: switchSessionId, label: `${task.id} · ${task.title}`, resumeContext: { workspaceId, slug: project.slug, task, text: instruction(task) } }), false) : null)) : empty('任务已从当前快照移除，请刷新。')
      } else if (drawer.type === 'artifact') {
        title = '文本产物'
        content = h(React.Fragment, null, h('div', { className: 'atw-id atw-muted' }, `${drawer.slug}/${drawer.path}`), artifact ? h('pre', null, artifact.content) : h('p', { className: 'atw-loading' }, busy ? '正在读取…' : '内容未载入；仅支持项目内 UTF-8 文本产物。'))
      } else {
        const interrupt = drawer.type === 'interrupt'
        title = interrupt ? '确认中断成员' : '给成员发送消息'
        content = h('form', { onSubmit: memberAction }, h('h3', null, sessionTitle({id:drawer.member.id,title:drawer.member.label}) || '团队成员'), interrupt ? h('p', null, '将请求停止该成员当前工作。中断不会自动更新任务账本、撤回产物或标记任务完成。') : field('text', '消息内容（入队投递）', { multiline: true, required: true }), confirmation(interrupt ? '我确认中断此成员。' : '我确认向此真实成员发送上述消息。'), submit(interrupt ? '确认中断' : '确认发送消息'))
      }
      return h('div', { className: 'atw-overlay', onClick: e => { if (e.target === e.currentTarget && !busy) setDrawer(null) } }, h('aside', { className: 'atw-drawer', role: 'dialog', 'aria-modal': true, 'aria-label': title, tabIndex:-1, ...drawerFocus }, h('div', { className: 'atw-drawer-head' }, h('h2', null, title), closeControl(() => setDrawer(null),busy)), h('div', { className: 'atw-drawer-body' }, formError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, formError) : null, content)))
    }
    const stats = [['任务总数', tasks.length], ['执行中', tasks.filter(t => t.status === 'in_progress').length], ['待审核', tasks.filter(t => t.status === 'review').length], ['阻塞', tasks.filter(t => t.status === 'blocked').length], ['已完成', `${tasks.filter(t => t.status === 'completed').length}/${tasks.length}`]]

    const closeProject=()=>{setProjectModal(false);setMode('cockpit')}
    const projectDialog=useNativeDialog(active&&mode==='project'&&projectModal,closeProject,busy)
    const projectModalFocus=useModalFocus(active&&mode==='project'&&projectModal,closeProject,busy)
    const projectModalRef=useCallback(node=>{projectDialog.ref(node);projectModalFocus.ref(node)},[projectDialog.ref,projectModalFocus.ref])
    const toolsModalFocus=useModalFocus(toolsOpen,()=>setToolsOpen(false),busy)
    const toolsOverlayRef=useRef(null)
    const toolSessionOpening=useRef(false)
    const toolHandoffContext=useRef({active:active!==false,workspaceId,mode})
    toolHandoffContext.current={active:active!==false,workspaceId,mode}
    const openToolConversation=async sessionId=>{
      if(!sessionId||toolSessionOpening.current)return
      toolSessionOpening.current=true
      const restore=active!==false&&toolsOpen
      const origin={workspaceId,mode}
      const overlay=toolsOverlayRef.current
      if(restore){
        toolsModalFocus.yieldFocus()
        if(overlay?.style)overlay.style.display='none'
        setToolsOpen(false)
      }
      try{await hostWorkspace.openSession(sessionId)}
      catch(error){
        const currentOrigin=toolHandoffContext.current
        if(restore&&currentOrigin.active&&currentOrigin.workspaceId===origin.workspaceId&&currentOrigin.mode===origin.mode){
          if(overlay?.style)overlay.style.display=''
          toolsModalFocus.resumeFocus()
          setToolsOpen(true)
        }
        throw error
      }finally{toolSessionOpening.current=false}
    }
    const drawerFocus=useModalFocus(!!drawer,()=>setDrawer(null),busy)
    const toolTabs = [['p0', 'P0 项目准备'], ['model', '模型分派'], ['collaboration', '会话协作']]
    const collabStatusById = new Map(array(knownCollabRows).map(row => [row.workspaceId, row]))
    const hasKnownCollabStatus = Array.isArray(knownCollabRows) && knownCollabRows.length > 0
    const commanderWorkspaceRows = hasKnownCollabStatus
      ? workspaces.filter(row => collabStatusById.get(row.id)?.enabled === true || row.id === workspaceId)
      : workspaces
    const hiddenUnenabledWorkspaceCount = hasKnownCollabStatus
      ? workspaces.filter(row => collabStatusById.get(row.id)?.enabled === false && row.id !== workspaceId).length
      : 0
    const commanderWorkspaceOptions = commanderWorkspaceRows.map(row => {
      const statusRow = collabStatusById.get(row.id)
      const tags = [
        statusRow?.station === true ? '指挥站' : null,
        statusRow?.projectCommander ? '已有项目指挥' : null,
        statusRow?.enabled === false ? '未启用协作' : null,
      ].filter(Boolean)
      const base = row.title || row.path || row.id
      return { value: row.id, label: tags.length ? `${base}（${tags.join(' · ')}）` : base }
    })
    const selectedWorkspaceDisabledNotice = hasKnownCollabStatus && collabStatusById.get(workspaceId)?.enabled === false
      ? '当前工作区尚未启用协作，创建或绑定指挥前需先在「批量设置」或「工作区状态」中启用，或直接切换至上方已启用协作的工作区。'
      : ''
    const managerProps = { guideRequest, active: active !== false&&mode!=='project', enabled: capabilities?.includes('overview'), writable: capabilities?.includes('overview') && capabilities?.includes('attention'), mismatch: capabilities !== null && !capabilities.includes('overview'), catalogError, retryCatalog: () => setCatalogVersion(x => x + 1), capabilities,catalogMeta,onBind:()=>openRoleBinding(roots.length?'existing':'new',rootId),onOverallBind:sessionId=>openRoleBinding(sessionId||roots.length?'existing':'new',sessionId,'overall-commander'),onBindWorkspace:(id,sid)=>openRoleBindingForWorkspace(id,sid,'project-commander'),bindingOpen:toolsOpen&&toolsPurpose==='binding',onCollabRows:setKnownCollabRows,onCollaboration:openCollaboration,missionSlug:slug,onMission:setSlug,onMissions:setProjects, workspaces, onProject: enterProject, workspaceId, onWorkspace: switchWorkspace }
    const [directoryEntries, setDirectoryEntries] = useState({})
    const directoryRequests = useRef(null)
    const directoryScope = JSON.stringify(workspaces.map(row => row.id).sort())
    const bindingRevision = JSON.stringify(array(rootBindings)
      .map(row => JSON.stringify([row.workspaceId, row.bindingId, row.revision, row.sessionId]))
      .sort())
    useEffect(() => {
      if (active === false || mode !== 'project' || !projectModal) return
      const controller = new AbortController()
      const ids = JSON.parse(directoryScope)
      const pending = new Set()
      const load = async id => {
        if (controller.signal.aborted || pending.has(id) || !ids.includes(id)) return
        pending.add(id)
        const update = value => {
          if (!controller.signal.aborted) setDirectoryEntries(previous => ({
            ...previous, [id]: value(previous[id])
          }))
        }
        update(previous => ({ ...previous, loading: true, error: '' }))
        try {
          const result = await api({ action: 'workspace-status', workspaceId: id }, controller.signal)
          const state = result.workspace
          if (state?.workspaceId !== id) throw Error('工作区状态范围不符')
          if (state.authorized !== true || (!state.markerError && state.initialized !== true)) {
            update(() => ({ visible: false }))
            return
          }
          if (state.markerError) throw Error('协作状态暂不可用')
          update(previous => ({ ...previous, visible: true, loading: true }))
          const listed = await collaborationApi({ action: 'session-root-list', workspaceId: id }, controller.signal)
          if (listed.workspaceId !== id || !Array.isArray(listed.sessions)) throw Error('会话范围不符')
          const sessions = listed.sessions.filter(session => session?.sessionId && session.binding?.bindingId && session.binding.slot)
          update(() => ({ visible: true, sessions }))
        } catch {
          update(() => ({ error: '读取协作状态或身份会话失败' }))
        } finally {
          pending.delete(id)
        }
      }
      directoryRequests.current = load
      setDirectoryEntries(previous => Object.fromEntries(ids.map(id => [id, previous[id]])))
      ids.forEach(load)
      return () => { controller.abort(); directoryRequests.current = null }
    }, [active, mode, projectModal, directoryScope, catalogVersion, bindingRevision])

    const collaborationDirectory = workspaces.map(workspace => ({ ...workspace, ...directoryEntries[workspace.id] }))
      .filter(row => row.visible || row.error || row.loading)
    const renderCollaborationDirectory = () => h('section', { className: 'atw-sb-section', 'aria-label': '协作工作区' },
      h('div', { className: 'atw-sb-head' },
        h('span', { className: 'atw-sb-head-title' }, '协作工作区', h('span', { className: 'atw-mini-badge' }, collaborationDirectory.length))),
      !collaborationDirectory.length ? h('p', { className: 'atw-muted', style: { padding: '4px 2px', fontSize: 12 } }, '暂无已核实的协作工作区') : null,
      ...collaborationDirectory.map(row => h('div', { key: row.id, className: 'atw-sb-ws-group', 'data-active': row.id === workspaceId ? 'true' : undefined },
        h('button', { type: 'button', className: 'atw-sb-ws-btn', title: row.path || row.title || row.id, disabled: !row.visible || row.loading, 'aria-current': row.id === workspaceId, onClick: () => switchWorkspace(row.id) },
          h('strong', null, row.title || row.id),
          row.id === workspaceId ? h('span', { className: 'atw-mini-badge' }, '当前') : null),
        row.loading ? h('p', { role: 'status', className: 'atw-muted', style: { fontSize: 11.5, padding: '0 7px' } }, '正在读取…') : null,
        row.error ? h('div', { className: 'atw-row', style: { padding: '2px 7px' } }, h('span', { role: 'alert', style: { fontSize: 11.5 } }, row.error),
          button('重试', () => directoryRequests.current?.(row.id))) : null,
        array(row.sessions).length ? h('div', { className: 'atw-sb-sessions' },
          ...array(row.sessions).map(session => {
            const roleText = slotName(session.binding.slot)
            const labelText = sessionTitle(session)
            const focused = row.id === workspaceId && (rootId === session.sessionId || expandedSession === session.sessionId)
            return h('div', { key: session.sessionId, className: 'atw-sb-sess-row' },
              h('button', {
                type: 'button', className: 'atw-sb-sess-btn',
                title: `在工作台内查看 ${roleText} · ${labelText}（不跳出工作台）`,
                disabled: row.loading, 'aria-current': focused || currentSession === session.sessionId,
                onClick: () => focusWorkbenchSession(row.id, session.sessionId, 'agents')
              }, h('strong', { className: 'atw-sb-role' }, roleText), h('span', { className: 'atw-sb-sess-title' }, labelText)),
              canOpenHostSession ? h('button', {
                type: 'button', className: 'atw-sb-jump-btn',
                'aria-label': `在宿主聊天窗口打开 ${roleText} · ${labelText}`,
                title: '在 DSH 原生聊天窗口打开此对话',
                disabled: row.loading,
                onClick: () => openHostSession(session.sessionId),
              }, '↗') : null)
          })) : null)))

    const directorySessionIds = new Set(array(collaborationDirectory.find(row => row.id === workspaceId)?.sessions).map(session => session.sessionId))
    const extraWorkspaceSessions = workspaceSessionRows
      ? workspaceSessionRows.filter(row => !directorySessionIds.has(row.sessionId) && !(row.binding?.bindingId && row.binding?.slot))
      : null
    const projectBody = h(React.Fragment, null,
      sidebarOpen ? h('nav', { className: 'atw-sidebar atw-project-sidebar', 'aria-label': '项目与会话导航' },
        renderCollaborationDirectory(),
        h('section', { className: 'atw-sb-section', 'aria-label': '任务分组列表' },
          h('div', { className: 'atw-sb-head' },
            h('span', { className: 'atw-sb-head-title' }, '任务分组', h('span', { className: 'atw-mini-badge' }, projects.length)),
            button('+ 新建', () => open('project'), !workspace?.tracker)),
          ...projects.map(item => h('button', { type: 'button', key: item.slug, className: 'atw-sb-mission-btn', disabled: busy, 'aria-current': item.slug === slug, onClick: () => { setSlug(item.slug); setDrawer(null); setTeam(''); setSearch('') } },
            h('strong', null, item.slug),
            h('span', { className: 'atw-sb-mission-meta' }, `${array(item.tasks).length} 个任务 · ${item.metadata?.status === 'completed' ? '已完成' : item.metadata?.status || 'active'}`))),
          !projects.length ? h('p', { className: 'atw-muted', style: { padding: '4px 2px', fontSize: 12 } }, workspace?.tracker ? loading ? '读取任务分组中…' : '暂无任务分组' : '此工作区未启用任务账本；可在项目概览中只读观察会话。') : null),
        h('section', { className: 'atw-sb-section' },
          h('details', { className: 'atw-sb-disclosure', open: Boolean(extraWorkspaceSessions && extraWorkspaceSessions.length > 0 && extraWorkspaceSessions.length <= 3) },
            h('summary', { title: '属于当前工作区、但尚未绑定到任何协作角色槽位的普通根会话' }, `本工作区未绑定会话 · ${extraWorkspaceSessions?.length ?? '…'}`),
            h('div', { className: 'atw-sb-disclosure-body' },
              h('div', { className: 'atw-row', style: { justifyContent: 'flex-end' } }, button('刷新', () => setCatalogVersion(value => value + 1), busy)),
              workspaceSessionError ? h('p', { role: 'alert', className: 'atw-muted' }, `会话列表不可用：${workspaceSessionError}`) : null,
              !canOpenHostSession ? h('p', { className: 'atw-muted', style: { fontSize: 12 } }, '宿主未提供 openSession；会话可在工作台内查看，暂不能跳到对话窗口。') : null,
              extraWorkspaceSessions === null ? h('p', { className: 'atw-muted', style: { fontSize: 12 } }, '正在读取宿主会话…') : extraWorkspaceSessions.map(row => h('div', { key: row.sessionId, className: 'atw-sb-sess-row' },
                h('button', { type: 'button', className: 'atw-sb-mission-btn', style: { flex: 1 }, title: '属于当前工作区，但未绑定到任何协作角色槽位（若曾绑定过，可能已被替换或解绑）', 'aria-current': expandedSession === row.sessionId || currentSession === row.sessionId, onClick: () => focusWorkbenchSession(workspaceId, row.sessionId, 'observe') }, h('strong', null, sessionIdentity(row)), h('span', { className: 'atw-sb-mission-meta' }, `${[currentSession === row.sessionId ? '当前会话' : null, sessionTitle(row)].filter(Boolean).join(' · ')}`)),
                canOpenHostSession ? h('button', { type: 'button', className: 'atw-sb-jump-btn', 'aria-label': `在宿主聊天窗口打开 ${sessionTitle(row)}`, title: '在 DSH 原生聊天窗口打开此对话', onClick: () => openHostSession(row.sessionId) }, '↗') : null)),
              extraWorkspaceSessions?.length === 0 && !workspaceSessionError ? h('p', { className: 'atw-muted', style: { fontSize: 12 } }, '当前工作区暂无未绑定的普通会话。') : null)))) : null,
      h('main', { className: 'atw-main', 'aria-busy': loading || busy }, !drawer && formError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, formError) : null, error ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, error) : null, notice ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null, ...snapshotErrors.map((item, index) => h('div', { key: index, className: 'atw-banner atw-error' }, `${item.slug || '任务分组'}：${asText(item.error || item)}`)),
        h('div', { className: 'atw-project-hero' },
          h('div', { className: 'atw-project-hero-id' },
            h('h2', null, workspace?.title || workspace?.path || '选择工作区'),
            h('p', { className: 'atw-muted atw-project-path', title: workspace?.path || '观察该工作区会话；账本按任务分组管理。' }, workspace?.path || '观察该工作区会话；账本按任务分组管理。')),
          !['observe', 'context', 'batches'].includes(tab) && project ? h('section', { className: 'atw-stats atw-stats-inline', 'aria-label': '任务分组统计' }, ...stats.map(([label, value]) => h('div', { className: 'atw-stat', key: label }, h('b', null, value), h('span', null, label)))) : null),
        h('div', { className: 'atw-tabs', role: 'tablist', 'aria-label': '内容视图' }, ...[[ 'observe', '项目概览' ], ['context', '项目背景'], ['tasks', '任务看板'], ['agents', 'Agent 团队'], ['batches', '批次看板'], ['events', `最近事件 · ${allEvents.length}`]].map(([key, label]) => h('button', { type: 'button', role: 'tab', id: `atw-tab-${key}`, 'aria-controls': `atw-panel-${key}`, 'aria-selected': tab === key, tabIndex: tab === key ? 0 : -1, key, className: 'atw-tab', onClick: () => setTab(key), onKeyDown: e => { const keys = ['observe', 'context', 'tasks', 'agents', 'batches', 'events']; if (e.key === 'ArrowRight' || e.key === 'ArrowLeft') { e.preventDefault(); const next = keys[(keys.indexOf(key) + (e.key === 'ArrowRight' ? 1 : keys.length - 1)) % keys.length]; setTab(next); e.currentTarget.parentElement.querySelector(`#atw-tab-${next}`)?.focus() } } }, label))),
        h('div', { role: 'tabpanel', className:tab==='tasks'?'atw-task-panel':undefined, id: `atw-panel-${tab}`, 'aria-labelledby': `atw-tab-${tab}` }, tab === 'context' ? h(ProjectContext, { key: workspaceId, workspaceId, writable: !!workspace?.tracker, enabled: !!workspaceId && capabilities?.includes('project-context') }) : tab === 'observe' ? renderObserve() : tab === 'agents' ? renderAgents() : tab === 'batches' ? (workspaceId ? h(SafePane, { onRetry: () => setTab('tasks') }, h(BatchBoard, { workspaceId, active: active !== false, projects, onOpenTask: taskId => open('task', { taskId }), onOpenProject: targetSlug => { setSlug(targetSlug); setTab('tasks') }, onViewArtifact: path => viewArtifact(path) })) : empty('选择工作区后可查看批次看板。')) : !project ? empty(loading ? '正在加载任务分组快照…' : !workspace?.tracker ? '此项目未启用任务账本，可在项目概览中只读观察所有会话。' : workspaces.length ? '选择或创建一个任务分组开始。' : '未配置工作区，请刷新工作区列表。') : tab === 'events' ? renderEvents() : renderBoard())))
    const modalViewSwitch = () => h('div', { className: 'atw-top-mode-switch', role: 'group', 'aria-label': '工作台主视图切换' },
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'cockpit', onClick: () => { setToolsOpen(false); setProjectModal(false); setMode('cockpit') } }, '首页'),
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'project', onClick: () => { setToolsOpen(false); setProjectModal(true); setMode('project'); setTab('tasks') } }, '任务看板'),
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'topology', onClick: () => { setToolsOpen(false); setProjectModal(false); setMode('topology') } }, '成员拓扑'),
      h('button', { type: 'button', 'aria-selected': !toolsOpen && mode === 'archive', onClick: () => { setToolsOpen(false); setProjectModal(false); setMode('archive') } }, '档案'))
    const inProjectDialog = mode === 'project' && projectModal
    const dispatchModalNode = dispatchOpen
      ? h(DispatchModal, { title: '下发任务', onClose: () => setDispatchOpen(false) }, h(TaskDispatch, { key: workspaceId, workspaceId, workspaces, active: active !== false, prefill: dispatchPrefill }))
      : null
    const batchModelModalNode = modelSwitchModal
      ? h(SafePane, { onRetry: () => setModelSwitchModal(null) }, h(BatchModelSwitchModal, {
          open: true,
          workspaceId,
          workspaces,
          bindings: array(rootBindings),
          initialTarget: modelSwitchModal.initialTarget,
          onClose: () => setModelSwitchModal(null),
          onCompleted: () => { setCatalogVersion(v => v + 1); refresh() },
          onResumeAfterSwitch: payload => handleResumeTask(payload),
        }))
      : null
    return h('div', { className: 'atw dsh-agt', 'aria-label': '团队指挥台' }, h('style', null, CSS), h('style', null, SHELL_CSS), h('style', null, COCKPIT_CSS),
      h('div',{style:{display:mode==='project'?'none':'contents'}},h(Manager, { ...managerProps, hostSyncWorkspace, onSyncHostWorkspace: () => { if (hostSyncWorkspace) { switchWorkspace(hostSyncWorkspace.id); setDismissedHostWsId('') } }, onDismissHostSync: () => { if (hostSyncWorkspace) setDismissedHostWsId(hostSyncWorkspace.id) }, onOpenHostChat: canOpenHostSession ? openHostChatDirect : null, onDraft:()=>open('ai-draft'), page: mode === 'archive' ? 'archive' : mode === 'topology' ? 'topology' : 'cockpit', onBack: () => setMode('cockpit'), onTopology: () => setMode('topology'), onArchive: () => setMode('archive'), onTasks: () => { setProjectModal(true); setMode('project'); setTab('tasks') }, onDispatch: () => prepareSend(), onDispatchOverseer: () => prepareSend(undefined, {preferOverseer:true}), onTools: () => {setToolsPurpose('tools');setToolsOpen(true)}, onResumeTask: handleResumeTask, onQuickModelSwitch: target => openModelSwitch(target), onOpenBatchModelSwitch: () => openModelSwitch(null) })),
      !inProjectDialog ? dispatchModalNode : null,
      !inProjectDialog ? batchModelModalNode : null,
      inProjectDialog ? h('dialog', { className: 'atw-project-dialog dsh-agt', role:'dialog', 'aria-modal':true, 'aria-label': '任务看板与工作区钻取', tabIndex: -1, ref: projectModalRef, onKeyDown:projectModalFocus.onKeyDown }, h('section', { className: 'atw-modal w1440 atw-modal-workspace dsh-agt' },
        h('div',{className:'atw-modal-head'},h('div',{className:'atw-modal-heading'},h('h3',null,'任务看板'),h('p',null,'当前工作区 · '+(workspace?.title||workspace?.path||'未选择'))),h('div',{className:'atw-modal-actions'},button(sidebarOpen?'收起侧栏':'展开侧栏',()=>setSidebarOpen(v=>!v),false,'',{'aria-pressed':sidebarOpen,'aria-label':'切换任务看板侧栏'}),modalViewSwitch(),button('⚡ 批量换模型',()=>openModelSwitch(null),!workspaceId),button('AI草稿',()=>open('ai-draft'),!workspaceId),button('下发任务',()=>prepareSend(),!workspaceId,'atw-primary'),h('label',{className:'atw-row atw-muted'},h('input',{type:'checkbox',checked:projectAuto,onChange:e=>setProjectAuto(e.target.checked)}),'自动刷新'),button(loading?'刷新中…':'刷新',()=>{if(workspaceId&&workspaces.length)refresh();else setCatalogVersion(x=>x+1)},loading)),closeControl(closeProject,busy)),
        h('div', { className: 'atw-modal-body atw-project-body' }, projectBody)), renderDrawer(), dispatchModalNode, batchModelModalNode) : null,
      h('div', { className: 'atw-modal-overlay', ref:toolsOverlayRef, style: toolsOpen ? undefined : { display: 'none' } }, h('section', { className: 'atw-modal w1080 atw-modal-workspace dsh-agt', role: 'dialog', 'aria-modal': true, 'aria-label': toolsPurpose==='tools'?'工具':toolsPurpose==='binding'?'创建/绑定指挥':'会话协作', tabIndex: -1, ...toolsModalFocus },
        h('div',{className:'atw-modal-head'},h('div',{className:'atw-modal-heading'},h('h3',null,toolsPurpose==='tools'?'工具':toolsPurpose==='binding'?'创建/绑定指挥':'会话协作'),h('p',null,'当前工作区 · '+(workspace?.title||workspace?.path||'未选择'))),modalViewSwitch(),button('操作指引',()=>{setToolsOpen(false);setProjectModal(false);setMode('cockpit');setGuideRequest(x=>x+1)}),closeControl(()=>setToolsOpen(false),busy)),
        h('div',{className:'atw-modal-tools-tabs'},h('div',{className:'atw-tabs'},...toolTabs.map(([key,label])=>h('button',{type:'button',key,className:'atw-tab','aria-selected':toolsTab===key,onClick:()=>setToolsTab(key)},label)))),
        h('div', { className: 'atw-modal-body atw-tools-body', style: { display: 'flex', flexDirection: 'column' } },
          h('div', { className: 'atw-body', style: toolsTab === 'p0' ? undefined : { display: 'none' } }, h(P0Workbench, { key: workspaceId, workspaceId, enabled: !!workspaceId && capabilities?.includes('p0-contract-v1'), active: active !== false && toolsOpen && toolsTab === 'p0' })),
          h('div', { className: 'atw-body', style: toolsTab === 'model' ? undefined : { display: 'none' } }, h(ModelDispatch, { workspaceId, rootSessionId: rootId, roots, boundRootSessionId, onPickRoot: pickRoot, ledgerTasks: tasks, enabled: !!workspaceId, active: active !== false && toolsOpen && toolsTab === 'model' })),
          h('div', { className: 'atw-body', style: toolsTab === 'collaboration' ? undefined : { display: 'none' } }, h(SessionCollaboration, { key: workspaceId, ctx, workspaceId, workspaces, workspaceOptions: commanderWorkspaceOptions, hiddenWorkspaceCount: hiddenUnenabledWorkspaceCount, workspaceDisabledNotice: selectedWorkspaceDisabledNotice, onSelectWorkspace: switchBindingWorkspace, roots, roleEntry, onBindingsChange:setRootBindings, missionScope:draftScope, active: active !== false && toolsOpen && toolsTab === 'collaboration', onOpenConversation:openToolConversation }))))),
      h('p', { className: 'atw-foot' }, `${workspace?.path || '未选择工作区'} · 任务完成以账本及审核证据为准；此面板不是后台调度器。`), !inProjectDialog ? renderDrawer() : null)
  }
  return {
    inject: ['desktopWorkbenches', 'sessions', 'workspaces', 'remote', 'remote.session', 'uiWorkspace'],
    apply(ctx) {
      ensureStyles()
      ctx.effect(() => ctx.desktopWorkbenches.register({ title: '团队指挥台', panelTitle: '团队指挥台', description: '统一管理团队项目、任务看板、真实 Agent 成员与审核产物，显式下发指令并追踪协作进展。', repository: 'https://github.com/local-dev/dsh-agent-team', customFrame: true }, props => h(Panel, { ...props, ctx })))
    },
  }
}

return buildClient(require('react'))
}})
