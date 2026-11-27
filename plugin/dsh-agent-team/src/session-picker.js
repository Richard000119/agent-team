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

export function sessionPickerErrorText(code) { return PICKER_REASONS[code] || ''; }

export function sessionPickerReason({row,source,bindings,kind='target',bindingsFresh=true}) {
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

export function sessionPickerData({kind,bindings,source,chosen,query='',roots=[],workspaces=[],bindingsFresh=true}) {
  const short=id=>{const text=String(id||'未知');return text.length>18?text.slice(0,10)+'…'+text.slice(-6):text;};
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
  const label=row=>role(row)+' · '+name(row)+' · '+short(row.sessionId);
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
    if(!groups.has(key))groups.set(key,{key,label:role(row)+' · '+workspace(row.workspaceId)+' · '+short(row.workspaceId),items:[]});
    const code=reason(row),stale=code==='BINDING_STALE';
    groups.get(key).items.push({row,code,value:stale?`stale:${row.bindingId}:${row.revision}:${row.sessionId}`:row.bindingId,
      label:name(row)+' · '+short(row.sessionId)+' · '+model(row)+(code?' · '+(sessionPickerErrorText(code)||row.error?.message||code):'')
        +(hiddenChoice&&row===chosen?'（保留当前选择）':'')});
  }
  return {groups:[...groups.values()],hiddenChoice,matchCount:bindings.filter(matches).length,
    chosenValid:!!chosen&&!reason(chosen),label,workspace,model};
}

export function renderSessionPicker({h,kind,bindings,source,chosen,query,roots,workspaces,bindingsFresh,busy,onQuery,onChoose,onCopy,candidates,selectedKey='',name:customName}) {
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
