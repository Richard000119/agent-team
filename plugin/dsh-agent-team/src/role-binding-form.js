// Pure preview shared by the role form and every entry into it. A missing
// snapshot stays unavailable: the client must never infer an empty slot.
export function roleBindingPreview({workspaceId,slot,bindings = [],slotRevisions}) {
  const key = `${slot}:${slot === 'overall-commander' ? '*' : workspaceId}`
  const revision = slotRevisions?.[key]
  return {
    key,
    revision: Number.isSafeInteger(revision) && revision >= 0 ? revision : null,
    current: bindings.find(row => row.slot === slot && (slot === 'overall-commander' || row.workspaceId === workspaceId)) ?? null,
  }
}

export function rootOperationUncertain(work) {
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
export function missingOperationRecord(work, { at = new Date().toISOString() } = {}) {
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

export function roleCandidatePending({rootWork,bindWork,bindings = []}) {
  const receipt = rootWork?.creationReceipt || rootWork
  if (receipt?.input?.mode !== 'new' || receipt.operation?.state !== 'created') return false
  const sessionId = receipt?.operation?.sessionId || receipt?.sessionId
  if (!sessionId) return false
  return !bindings.some(row => row.sessionId === sessionId)
    && bindWork?.operation?.binding?.sessionId !== sessionId
}

export function bindingReceiptMatches({receipt,input,workspaceId,slot,candidate,bindings=[],bindingsFresh=false}) {
  if(!bindingsFresh||!receipt||!input||!candidate)return false
  if(input.workspaceId!==workspaceId||input.slot!==slot||input.sessionId!==candidate||!Number.isSafeInteger(input.expectedRevision))return false
  if(receipt.workspaceId!==workspaceId||receipt.slot!==slot||receipt.sessionId!==candidate||!receipt.bindingId||!Number.isSafeInteger(receipt.revision)||receipt.revision<=input.expectedRevision)return false
  return bindings.some(row=>row.bindingId===receipt.bindingId&&row.workspaceId===workspaceId&&row.slot===slot&&row.sessionId===candidate&&row.revision===receipt.revision)
}

export function renderRoleBindingForm({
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
