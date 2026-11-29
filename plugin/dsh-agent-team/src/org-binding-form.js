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
