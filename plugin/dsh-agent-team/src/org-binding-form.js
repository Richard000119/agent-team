// Main API keeps legacy string errors at the top level; session-link uses an
// object envelope. Normalize both without losing recovery/CAS evidence.
export function workbenchApiError(payload,status) {
  const detail=payload?.error&&typeof payload.error==='object'?{...payload.error}:{message:typeof payload?.error==='string'?payload.error:payload?.message};
  for(const key of ['code','currentRevision','operationId','rootResult','reasons'])if(payload?.[key]!==undefined&&detail[key]===undefined)detail[key]=payload[key];
  const error=new Error(detail.message||`HTTP ${status}`);
  return Object.assign(error,{...detail,message:detail.message||`HTTP ${status}`,detail,status,envelope:payload});
}

export function orgBindingPreview(snapshot,workspaceId,kind) {
  const slot=kind==='overall-commander'?'overall-commander':'project-commander',key=slot+':'+(slot==='overall-commander'?'*':workspaceId),revision=snapshot?.roots?.slotRevisions?.[key];
  const current=snapshot?.roots?.bindings?.find(row=>row.slot===slot&&(slot==='overall-commander'||row.workspaceId===workspaceId))||null;
  return {slot,current,revision:Number.isSafeInteger(revision)&&revision>=0?revision:null};
}

export function createOrgBindingWorkbench(React,{api,collaborationApi}) {
  const h=React.createElement,{useState,useRef,useEffect}=React;
  const journalKey=id=>'dsh-agent-team.org-binding.v1:'+id,draftKey=id=>'dsh-agent-team.org-binding-draft.v1:'+id;
  const encode=value=>JSON.stringify(value,null,2),failure=error=>[error.code,error.status?'HTTP '+error.status:null,error.message,Number.isSafeInteger(error.currentRevision)?'当前版本 '+error.currentRevision:null].filter(Boolean).join(' · ');
  const rejected=new Set(['BINDING_STALE','INVALID_REVISION','ROOT_REQUIRED','SESSION_NOT_FOUND','SESSION_ARCHIVED','SESSION_ALREADY_BOUND','CONFIRM_REQUIRED','INVALID_FIELD','MANAGEMENT_FORBIDDEN','WORKSPACE_FORBIDDEN']);
  const write=(key,value)=>{if(!globalThis.localStorage?.setItem)throw Error('本地存储不可用，停止新写入');const text=JSON.stringify(value);globalThis.localStorage.setItem(key,text);if(globalThis.localStorage.getItem(key)!==text)throw Error('原请求无法持久保存，停止新写入');};
  const restore=id=>{const raw=globalThis.localStorage?.getItem(journalKey(id)),value=raw?JSON.parse(raw):null,p=value?.payload;if(value&&(!p||p.workspaceId!==id||!['org-bind','org-unbind'].includes(p.action)||!p.requestId||!p.sessionId||!['commander','overall-commander'].includes(p.kind)||p.confirmed!==true))throw Error('组织原请求记录损坏，停止新写入并保留原记录');return value;};
  function OrgBindings({workspaceId,active=true,onBindingsChange}) {
    const [open,setOpen]=useState(false),[snapshot,setSnapshot]=useState(null),[busy,setBusy]=useState(false),[error,setError]=useState(''),[notice,setNotice]=useState(''),[fresh,setFresh]=useState(false),[ack,setAck]=useState(false),[journal,setJournal]=useState(null),[journalError,setJournalError]=useState('');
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
    async function send(work,ticket){
      try{
        const result=await api(work.payload);
        if(!valid(ticket))return;
        // A success receipt does not replace a fresh authority read.
        const isLegacy=work.payload.legacyOnly===true;
        const binding=work.payload.action==='org-bind'?result.binding:result.revoked,slot=work.payload.kind==='commander'?'project-commander':'overall-commander';
        if(result.workspaceId!==workspaceId||isLegacy&&(result.legacyOnly!==true||result.rootsUnchanged!==true)||!isLegacy&&(!binding?.bindingId||binding.sessionId!==work.payload.sessionId||binding.workspaceId!==workspaceId||binding.slot!==slot||binding.revision!==work.payload.expectedRevision+1||work.payload.bindingId&&binding.bindingId!==work.payload.bindingId))throw Error('组织回执范围或身份不符；保留原请求查证');
        persist({...work,completed:true,receipt:result});setNotice(result.replayed?'已回放原组织请求，没有重复变更':'组织操作已返回；以重新检测的 roots 为准');setAck(false);await inspect(ticket);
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
        const payload={action:draft.mode==='bind'?'org-bind':'org-unbind',workspaceId,requestId:globalThis.crypto?.randomUUID?.()||`org-${Date.now()}-${Math.random().toString(36).slice(2)}`,kind:draft.kind,sessionId,confirmed:true,declaredBy:draft.declaredBy||undefined,...(draft.mode==='legacy'?{legacyOnly:true}:{expectedRevision:latest.revision,...(draft.mode==='unbind'?{bindingId:latest.current.bindingId}:{})})};
        const work={version:1,payload};persist(work);await send(work,ticket);
      }catch(error){if(valid(ticket)){setError(failure(error));setAck(false);if(error.code==='BINDING_STALE')edit({sessionId:''})}}finally{flight.current=false;if(alive.current)setBusy(false)}
    }
    async function recover(){if(flight.current||!journal||journal.completed)return;flight.current=true;setBusy(true);setError('');const ticket=epoch.current;try{
      if(journal.operationId){const inspected=await collaborationApi({action:'session-root-inspect',workspaceId,operationId:journal.operationId});if(!valid(ticket))return;const operation=inspected.operation,payload=journal.payload;if(operation?.operationId!==journal.operationId||operation.input?.workspaceId!==workspaceId||operation.input?.sessionId!==payload.sessionId||operation.input?.slot!==(payload.kind==='commander'?'project-commander':'overall-commander')||operation.input?.expectedRevision!==payload.expectedRevision)throw Error('原 operationId 查证不匹配，停止补记');persist({...journal,inspection:inspected});setNotice('已查证原 operationId；仅补记原请求，不创建新请求。');}
      await send(journal,ticket);
    }catch(error){if(valid(ticket))setError(failure(error))}finally{flight.current=false;if(alive.current)setBusy(false)}}
    async function correct(){if(!journal?.completed&&!journal?.rejected)return;try{if(!await refresh())return;persist(null);edit({sessionId:''});setAck(false);setNotice('已保留草稿；请重新选择会话并人工确认。')}catch(error){setError(failure(error))}}
    const current=preview.current,currentText=current?`${current.sessionId} · bindingId ${current.bindingId} · revision ${current.revision}`:'roots 当前无此角色绑定';
    return h('details',{className:'atw-disclosure',onToggle:event=>setOpen(event.currentTarget.open)},h('summary',null,'组织权限与遗留历史'),open?h('section',{className:'atw-form-section','aria-label':'组织绑定与历史'},
      h('p',null,'当前指挥身份只来自 roots。遗留信息仅供核对；组织角色映射不授予指挥权限。'),h('button',{type:'button',disabled:busy,onClick:refresh},'重新检测组织与 roots'),
      h('p',{className:'atw-id'},currentText),h('p',null,'槽位版本：'+(preview.revision??'未知，不能猜测 0')),
      h('form',{className:'atw-form-section',onSubmit:submit},h('label',{className:'atw-field'},'组织指挥角色',h('select',{'aria-label':'组织指挥角色',value:draft.kind,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({kind:e.target.value,sessionId:''})},h('option',{value:'commander'},'项目指挥'),h('option',{value:'overall-commander'},'总指挥'))),
        h('label',{className:'atw-field'},'组织操作',h('select',{'aria-label':'组织操作',value:draft.mode,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({mode:e.target.value})},h('option',{value:'bind'},'绑定 / 接任当前指挥'),h('option',{value:'unbind'},'撤销当前 roots 绑定'),h('option',{value:'legacy'},'仅清除遗留历史提示'))),
        draft.mode==='bind'?h('label',{className:'atw-field'},'组织候选根会话',h('select',{'aria-label':'组织候选根会话',value:draft.sessionId,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({sessionId:e.target.value})},h('option',{value:''},'请选择授权根会话'),...(snapshot?.sessions||[]).map(row=>h('option',{key:row.sessionId,value:row.sessionId,disabled:row.archived===true},(row.title||'未命名会话')+' · '+row.sessionId)))):null,
        h('label',{className:'atw-field'},'组织操作说明人（仅声明）',h('input',{'aria-label':'组织操作说明人',value:draft.declaredBy,maxLength:200,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({declaredBy:e.target.value})})),
        draft.mode==='legacy'?h('p',null,legacy?'遗留信息待确认：'+legacy.sessionId+'；仅清提示，不撤销 roots':'没有此角色的遗留提示'):null,
        h('label',null,h('input',{type:'checkbox','aria-label':'确认组织权限变更',checked:ack,disabled:busy||!fresh||!!journal&&!journal.completed,onChange:e=>setAck(e.target.checked)}),'我已核对真实目标、版本与操作范围'),
        h('button',{className:'atw-primary',type:'submit',disabled:busy||!ack||!fresh||!!journal&&!journal.completed||!!journalError||draft.mode==='bind'&&(!draft.sessionId||preview.revision===null)||draft.mode==='unbind'&&(!current||preview.revision===null)||draft.mode==='legacy'&&!legacy},'提交组织变更')),
      h('h3',null,'遗留信息待确认'),h('details',{className:'atw-disclosure'},h('summary',null,'查看遗留绑定原文'),h('pre',{className:'atw-technical'},encode(snapshot?.org?.legacyBindings||{}))),h('details',{className:'atw-disclosure'},h('summary',null,'组织投影和历史原文（只读）'),h('pre',{className:'atw-technical'},encode(snapshot?.org||{}))),
      journal?h('div',null,h('p',{className:'atw-id'},'原组织请求：'+journal.payload.requestId),journal.operationId?h('p',{className:'atw-id'},'原 operationId：'+journal.operationId):null,h('details',{className:'atw-disclosure'},h('summary',null,'原组织请求详情'),h('pre',{className:'atw-technical'},encode(journal.payload))),!journal.completed?h('button',{type:'button',disabled:busy||!!journal.rejected,onClick:recover},journal.operationId?'查证并补记原组织请求':'按原请求幂等重试'):null,journal.completed||journal.rejected?h('button',{type:'button',disabled:busy,onClick:correct},'重新核对并返回编辑'):null):null,
      !fresh?h('p',{role:'status'},'组织快照尚未重新核实；停止新写入。'):null,error?h('p',{role:'alert'},error):null,journalError?h('p',{role:'alert'},journalError):null,notice?h('p',{role:'status'},notice):null):null);
  }
  return {OrgBindings};
}
