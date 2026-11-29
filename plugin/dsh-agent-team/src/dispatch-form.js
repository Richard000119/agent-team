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

export async function dispatchTextHash(text){
  if(!globalThis.crypto?.subtle||typeof TextEncoder!=='function')throw new Error('正文 SHA256 能力不可用，不能确认下发');
  const bytes=await globalThis.crypto.subtle.digest('SHA-256',new TextEncoder().encode(text));
  return [...new Uint8Array(bytes)].map(value=>value.toString(16).padStart(2,'0')).join('');
}

export function dispatchTaskOptions(snapshot,workspaceId){
  if(!snapshot?.binding?.workspaceKey||snapshot.binding.registryWorkspaceId&&snapshot.binding.registryWorkspaceId!==workspaceId||snapshot.stale||snapshot.partial||dispatchArray(snapshot.errors).length)return [];
  return dispatchArray(snapshot.missions).filter(m=>m.identityStatus==='registered'&&m.missionIdentity?.missionId&&m.missionIdentity?.generation).flatMap(m=>
    dispatchArray(m.taskIdentities).filter(t=>t.identityStatus==='registered'&&t.entityId&&t.generation&&t.rawTaskId).map(t=>{
      const ref={workspaceId,workspaceKey:snapshot.binding.workspaceKey,missionId:m.missionIdentity.missionId,missionGeneration:m.missionIdentity.generation,taskEntityId:t.entityId,taskGeneration:t.generation,taskId:t.rawTaskId};
      return {key:JSON.stringify(ref),label:(m.slug||m.missionIdentity.missionId)+' / '+t.rawTaskId,missionSlug:m.slug,ref};
    }));
}

export function dispatchBusinessReview(command,identitySnapshot,ledgerSnapshot){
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

export function dispatchDimensions(record){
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

export function createDispatchWorkbench(React,{api,collaborationApi,renderSessionPicker,DraftAssistant,recordDraftOperation}){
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
