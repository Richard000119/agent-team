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
  // Provisioning every workspace from one gesture: the operator picks ONE model, and each
  // workspace gets its own project commander pinned to it. Existing commanders are kept
  // unless the operator explicitly asks to replace them.
  function ProjectCommanders({workspaceId,disabled,standalone=false,workspaceList=null,statusRows=null,onChanged}) {
    const [opened,setOpen]=useState(standalone),[catalog,setCatalog]=useState(null),[provider,setProvider]=useState(''),[model,setModel]=useState(''),[effort,setEffort]=useState(''),[busy,setBusy]=useState(false),[rows,setRows]=useState([]),[error,setError]=useState(''),[sendIdentity,setSendIdentity]=useState(true);
    // Scope selection. The server treats an empty workspaceIds list as "all", so the UI
    // always sends an explicit list and refuses to write when nothing is selected.
    const status=(Array.isArray(statusRows)?statusRows:[]);
    const scope=(Array.isArray(workspaceList)?workspaceList:[]).map(row=>{
      const live=status.find(item=>item.workspaceId===row.id)||null;
      return {id:row.id,label:row.title||row.path||row.id,
        initialized:live?.enabled,
        // 指挥站 = 全局总指挥绑定落在的那个注册目录（术语见 client.js 的说明）。
        station:live?.overallCommander?true:live?.commanderKnown===true?false:null,
        commander:live?.projectCommander?true:live?.commanderKnown===true?false:null,
        modelState:live?.projectCommander?.modelState??null}
    });
    const [scopePick,setScopePick]=useState(null);
    const chosen=(scopePick??[]).filter(id=>scope.some(row=>row.id===id));
    const none=Array.isArray(workspaceList)&&chosen.length===0;
    const toggleScope=id=>setScopePick(chosen.includes(id)?chosen.filter(item=>item!==id):[...chosen,id]);
    const setAll=on=>setScopePick(on?scope.map(row=>row.id):[]);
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
      if(busy||disabled||none)return;setBusy(true);setError('');
      try{const result=await api({action:'project-commanders-ensure',workspaceId,...(scope.length?{workspaceIds:chosen}:{}),selection:{provider,model,...(effort?{reasoningEffort:effort}:{})},...(sendIdentity?{deliverIdentity:true}:{})});setRows(Array.isArray(result?.rows)?result.rows:[]);}
      catch(error){setError(failure(error))}
      finally{setBusy(false);onChanged?.()}
    }
    const [enableRows,setEnableRows]=useState([]);
    // Batch enable is a separate write path from provisioning: it never touches a
    // workspace whose preview reports a path violation, and it can chain straight into
    // commander provisioning for the workspaces that actually came up.
    async function runWorkspaces(withCommanders){
      if(busy||disabled||none)return;setBusy(true);setError('');
      try{
        const result=await api({action:'workspaces-ensure',workspaceId,...(scope.length?{workspaceIds:chosen}:{}),...(withCommanders&&provider&&model?{selection:{provider,model,...(effort?{reasoningEffort:effort}:{})},withCommanders:true,...(sendIdentity?{deliverIdentity:true}:{})}:{})});
        setEnableRows(Array.isArray(result?.rows)?result.rows:[]);
        if(Array.isArray(result?.commanders)&&result.commanders.length)setRows(result.commanders);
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
    const lines=rows.map(row=>`${row.workspaceId} · ${row.status==='bound'?'已创建并绑定':row.status==='kept'?'已存在（保留）':'失败 '+(row.code||'')} · ${row.sessionId||row.message||''}${row.status==='failed'?'':identityLine(row)}`);
    const enableLines=enableRows.map(row=>`${row.workspaceId} · ${row.status==='enabled'?(row.kept?'已启用（保留）':'已启用'):row.status==='blocked'?'阻断 '+(row.code||''):'失败 '+(row.code||'')} · ${row.enabledAt||row.message||''}`);
    const body=h('section',{className:'atw-form-section','aria-label':'批量项目指挥官'},
      h('p',{className:'atw-muted'},'选中指挥站或工作区 → 启用协作 / 创建项目指挥。总指挥所在的那个目录是指挥站，其余是工作区；单行失败不影响其它行。'),
      scope.length?h('div',{className:'atw-field',style:{display:'block'}},null,
        h('div',{className:'atw-row atw-muted'},`启用范围 · 已选 ${chosen.length}/${scope.length} 个目录（指挥站 + 工作区）`,h('button',{type:'button',className:'atw-link',disabled:busy,onClick:()=>setAll(true)},'全选'),h('button',{type:'button',className:'atw-link',disabled:busy,onClick:()=>setAll(false)},'清空')),
        h('div',{style:{display:'grid',gridTemplateColumns:'repeat(auto-fill,minmax(240px,1fr))',gap:'4px 12px',marginTop:'4px'}},...scope.map(row=>h('label',{key:row.id,style:{display:'flex',alignItems:'center',gap:'6px'},title:row.label},
          h('input',{type:'checkbox',checked:chosen.includes(row.id),disabled:busy,onChange:()=>toggleScope(row.id)}),
          h('span',null,row.label),
          h('span',{className:'atw-mini-badge'},row.station?'指挥站':row.initialized===true?'工作区':'工作区（未启用）'),
          h('span',{className:'atw-mini-badge'},row.initialized===true?'协作 已启用':row.initialized===false?'协作 未启用':'协作 未知'),
          h('span',{className:'atw-mini-badge'},row.commander===true?(row.modelState==='ready'?'项目指挥 已绑定':'项目指挥 已绑定（模型未确认）'):row.commander===false?'项目指挥 无':'项目指挥 未知'))))) : null,
      none?h('p',{className:'atw-muted'},'勾选要操作的指挥站或工作区后继续。'):null,
      catalog===null?h('p',{role:'status'},error?'模型列表读取失败：'+error:'正在读取模型列表…'):
      h('div',null,
        h('label',{className:'atw-field'},'模型提供方',h('select',{'aria-label':'批量模型提供方',value:provider,disabled:busy,onChange:event=>{const next=groups.find(row=>row.id===event.target.value),first=next?.models?.[0];setProvider(event.target.value);setModel(first?.id||'');setEffort(first?.defaultEffort||'')}},...groups.map(row=>h('option',{key:row.id,value:row.id},row.name||row.id)))),
        h('label',{className:'atw-field'},'模型',h('select',{'aria-label':'批量模型',value:model,disabled:busy,onChange:event=>{setModel(event.target.value);setEffort((models.find(row=>row.id===event.target.value)?.defaultEffort)||'')}},...models.map(row=>h('option',{key:row.id,value:row.id},row.name||row.id)))),
        efforts.length?h('label',{className:'atw-field'},'推理力度',h('select',{'aria-label':'批量推理力度',value:effort,disabled:busy,onChange:event=>setEffort(event.target.value)},h('option',{value:''},'默认'),...efforts.map(item=>h('option',{key:item.id,value:item.id},item.name||item.id)))):null,
        h('label',{className:'atw-field',style:{display:'flex',alignItems:'center',gap:'6px'},title:'把项目指挥官身份描述词作为该会话的第一条消息发过去；不发则绑定只授予权限，会话里没有任何身份说明。'},
          h('input',{type:'checkbox',checked:sendIdentity,disabled:busy,onChange:()=>setSendIdentity(current=>!current)}),
          h('span',null,'创建后发送身份说明（第一条消息）'))),
      h('div',{className:'atw-row atw-actions'},
        h('button',{type:'button',className:'atw-primary',disabled:busy||disabled||none||!provider||!model,onClick:run},busy?'正在创建…':`为选中的 ${chosen.length} 个目录创建并绑定项目指挥官`),
        h('button',{type:'button',disabled:busy||disabled||none,onClick:()=>runWorkspaces(false)},busy?'正在启用…':`启用选中的 ${chosen.length} 个目录协作`),
        h('button',{type:'button',disabled:busy||disabled||none||!provider||!model,onClick:()=>runWorkspaces(true)},busy?'正在启用…':'启用协作并创建项目指挥官')),
      enableLines.length?h('pre',{className:'atw-technical'},enableLines.join('\n')):null,
      lines.length?h('pre',{className:'atw-technical'},lines.join('\n')):null,
      error?h('p',{role:'alert'},error):null);
    if(standalone)return body;
    return h('details',{className:'atw-disclosure',onToggle:event=>setOpen(event.currentTarget.open)},
      h('summary',null,'批量创建项目指挥官（一次覆盖所有工作区）'),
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
    const current=preview.current,currentText=current?`${current.sessionId} · bindingId ${current.bindingId} · revision ${current.revision}`:'roots 当前无此角色绑定';
    // The selector below is a draft, not the truth: print both real slots so an
    // existing overall-commander binding can never read as 项目指挥.
    const allBindings=Array.isArray(snapshot?.roots?.bindings)?snapshot.roots.bindings:[];
    const actualSlot=slot=>allBindings.find(row=>row.slot===slot&&(slot==='overall-commander'||row.workspaceId===workspaceId))||null;
    const actualText=`实际绑定 · 总指挥 ${actualSlot('overall-commander')?actualSlot('overall-commander').sessionId+'（版本 '+actualSlot('overall-commander').revision+'）':'未绑定'} · 项目指挥 ${actualSlot('project-commander')?actualSlot('project-commander').sessionId+'（版本 '+actualSlot('project-commander').revision+'）':'未绑定'}`;
    return h('details',{className:'atw-disclosure',onToggle:event=>setOpen(event.currentTarget.open)},h('summary',null,'组织权限与遗留历史'),open?h('section',{className:'atw-form-section','aria-label':'组织绑定与历史'},
      h('p',null,'当前指挥身份只来自 roots。遗留信息仅供核对；组织角色映射不授予指挥权限。'),h('button',{type:'button',disabled:busy,onClick:refresh},'重新检测组织与 roots'),
      h('p',{className:'atw-id'},currentText),h('p',null,'槽位版本：'+(preview.revision??'未知，不能猜测 0')),h('p',{className:'atw-id'},actualText),
      h('form',{className:'atw-form-section',onSubmit:submit},h('label',{className:'atw-field'},'组织指挥角色',h('select',{'aria-label':'组织指挥角色',value:draft.kind,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({kind:e.target.value,sessionId:''})},h('option',{value:'commander'},'项目指挥'),h('option',{value:'overall-commander'},'总指挥'))),
        h('label',{className:'atw-field'},'组织操作',h('select',{'aria-label':'组织操作',value:draft.mode,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({mode:e.target.value})},h('option',{value:'bind'},'绑定 / 接任当前指挥'),h('option',{value:'unbind'},'撤销当前 roots 绑定'),h('option',{value:'legacy'},'仅清除遗留历史提示'))),
        draft.mode==='bind'?h('label',{className:'atw-field'},'组织候选根会话',h('select',{'aria-label':'组织候选根会话',value:draft.sessionId,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({sessionId:e.target.value})},h('option',{value:''},'请选择授权根会话'),...(snapshot?.sessions||[]).map(row=>h('option',{key:row.sessionId,value:row.sessionId,disabled:row.archived===true},(row.title||'未命名会话')+' · '+row.sessionId)))):null,
        h('label',{className:'atw-field'},'组织操作说明人（仅声明）',h('input',{'aria-label':'组织操作说明人',value:draft.declaredBy,maxLength:200,disabled:busy||!!journal&&!journal.completed,onChange:e=>edit({declaredBy:e.target.value})})),
        draft.mode==='legacy'?h('p',null,legacy?'遗留信息待确认：'+legacy.sessionId+'；仅清提示，不撤销 roots':'没有此角色的遗留提示'):null,
        h('label',null,h('input',{type:'checkbox','aria-label':'确认组织权限变更',checked:ack,disabled:busy||!fresh||!!journal&&!journal.completed,onChange:e=>setAck(e.target.checked)}),'我已核对真实目标、版本与操作范围'),
        draft.mode==='bind'?h('label',{title:'勾选后绑定成功即向该会话发一条身份说明；取消勾选则绑定只授予权限，会话里没有任何身份说明。'},h('input',{type:'checkbox','aria-label':'绑定后发送身份说明',checked:identityChecked,disabled:busy||!!journal&&!journal.completed,onChange:e=>setIdentityChecked(e.target.checked)}),'绑定后发送身份说明（总指挥 / 项目指挥的角色定义）'):null,
        identityResult?h('p',{role:'status'},'身份说明：'+(identityResult.status==='accepted'?'已发送':identityResult.status==='failed'||identityResult.status==='rejected'?'失败 '+(identityResult.code||''):identityResult.status)):null,
        h('button',{className:'atw-primary',type:'submit',disabled:busy||!ack||!fresh||!!journal&&!journal.completed||!!journalError||draft.mode==='bind'&&(!draft.sessionId||preview.revision===null)||draft.mode==='unbind'&&(!current||preview.revision===null)||draft.mode==='legacy'&&!legacy},'提交组织变更')),
      h('h3',null,'遗留信息待确认'),h('details',{className:'atw-disclosure'},h('summary',null,'查看遗留绑定原文'),h('pre',{className:'atw-technical'},encode(snapshot?.org?.legacyBindings||{}))),h('details',{className:'atw-disclosure'},h('summary',null,'组织投影和历史原文（只读）'),h('pre',{className:'atw-technical'},encode(snapshot?.org||{}))),
      journal?h('div',null,h('p',{className:'atw-id'},'原组织请求：'+journal.payload.requestId),journal.operationId?h('p',{className:'atw-id'},'原 operationId：'+journal.operationId):null,h('details',{className:'atw-disclosure'},h('summary',null,'原组织请求详情'),h('pre',{className:'atw-technical'},encode(journal.payload))),!journal.completed?h('button',{type:'button',disabled:busy||!!journal.rejected,onClick:recover},journal.operationId?'查证并补记原组织请求':'按原请求幂等重试'):null,journal.completed||journal.rejected?h('button',{type:'button',disabled:busy,onClick:correct},'重新核对并返回编辑'):null):null,
      !fresh?h('p',{role:'status'},'组织快照尚未重新核实；停止新写入。'):null,error?h('p',{role:'alert'},error):null,journalError?h('p',{role:'alert'},journalError):null,notice?h('p',{role:'status'},notice):null):null);
  }
  return {OrgBindings,ProjectCommanders};
}
