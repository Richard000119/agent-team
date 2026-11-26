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

export function roleCandidatePending({rootWork,bindWork,bindings = []}) {
  const receipt = rootWork?.creationReceipt || rootWork
  if (receipt?.input?.mode !== 'new' || receipt.operation?.state !== 'created') return false
  const sessionId = receipt?.operation?.sessionId || receipt?.sessionId
  if (!sessionId) return false
  return !bindings.some(row => row.sessionId === sessionId)
    && bindWork?.operation?.binding?.sessionId !== sessionId
}

export function renderRoleBindingForm({
  h,React,busy,workspaceId,workspaceLabel,capability,slot,setSlot,previous,expectedRevision,
  mode,setMode,uncertain,rootWork,rootRows,sessionId,setSessionId,title,setTitle,catalogError,
  providerOptions,provider,chooseProvider,modelOptions,model,chooseModel,effortOptions,effort,
  setEffort,catalog,catalogGroups,selectionAck,setSelectionAck,canEnsure,onEnsure,bindWork,
  candidate,bindAck,setBindAck,bindingsFresh,onBind,canOpenConversation,openConversation,button,
  pendingCandidate,onInspectEnsure,onInspectBind,onAbandonEnsure,onAbandonBind,ensureBlocked='',bindBlocked='',label,
  candidateModelState,repairEligible,repairWork,canRepair,onCheckModel,onRepairModel,modelObservation,
}) {
  const card = (heading,...children) => h('section',{className:'atw-manager-pane',style:{marginBottom:14}},h('h3',null,heading),...children)
  const field = (label,value,onChange,options={}) => h('label',{className:'atw-field'},h('span',null,label),h('input',{value,'aria-label':label,disabled:busy,onChange:event=>onChange(event.target.value),...options}))
  const selectField = (label,value,onChange,options,placeholder) => h('label',{className:'atw-field'},h('span',null,label),
    h('select',{'aria-label':label,value,disabled:busy||!options.length,onChange:event=>onChange(event.target.value)},
      placeholder?h('option',{value:''},placeholder):null,...options.map(option=>h('option',{key:option.value,value:option.value},option.label))))
  const rootReceipt = rootWork?.operation
  const recoverableSessionId = rootReceipt?.sessionId || rootWork?.sessionId || rootReceipt?.requestedSessionId
  const canReuseReceipt = rootReceipt?.error?.code === 'ABANDONED_BY_OPERATOR' && recoverableSessionId
  const previousDescription = previous
    ? `现任：${label(previous)} · 工作区 ${workspaceLabel(previous.workspaceId)} · 版本 ${expectedRevision ?? '待刷新'}`
    : expectedRevision === 0 ? '该角色当前没有绑定。' : '角色版本尚未确认，请刷新持久绑定。'
  const modelOptionsCount = catalogGroups.reduce((total,group)=>total+(group.models || []).length,0)
  const modelFields = () => h(React.Fragment,null,catalogError?h('p',{role:'alert',className:'atw-error'},catalogError):null,
    selectField('提供商',provider,chooseProvider,providerOptions,catalog?'请选择提供商':'目录不可用'),
    selectField('模型',model,chooseModel,modelOptions,!provider?'请先选择提供商':'请选择模型'),
    effortOptions.length?selectField('推理强度（可选）',effort,setEffort,effortOptions,'使用默认强度'):null,
    catalog?h('p',{className:'atw-muted'},`目录 ${catalogGroups.length} 个提供商 · ${modelOptionsCount} 个模型`):null,
    h('label',null,h('input',{type:'checkbox',checked:selectionAck,disabled:busy,onChange:event=>setSelectionAck(event.target.checked)}),' 我明确选择此模型，并知悉宿主 selectModel 会在后台修改全局默认模型。'))
  return [
    card('选择指挥角色',
      h('label',{className:'atw-field'},h('span',null,'绑定角色'),h('select',{'aria-label':'绑定角色',value:slot,disabled:busy||!!uncertain(bindWork),onChange:event=>setSlot(event.target.value)},
        h('option',{value:'project-commander'},'项目指挥'),h('option',{value:'overall-commander'},'总指挥（可选，全局唯一）'))),
      h('p',null,slot==='overall-commander'?'总指挥是跨工作区的唯一角色。接任会替换现任，旧会话将失去该指挥身份；已投递指令不能原子撤销。':'项目指挥只绑定当前工作区，不替换其他工作区的项目指挥。'),
      h('p',null,previousDescription)),
    card('① 新建或核对已有普通会话',
      busy?h('p',{role:'status',className:'atw-muted'},'上一个请求仍在进行，按钮暂时禁用；若长时间无响应请重新检测服务。'):null,
      h('div',{className:'atw-row'},button('核对已有会话',()=>{setMode('existing');setSelectionAck(false)},!!uncertain(rootWork)),
        button('新建普通会话',()=>{setMode('new');setSelectionAck(false)},!!uncertain(rootWork)||!canEnsure('new'))),
      ensureBlocked?h('p',{role:'alert',className:'atw-error'},`新建/核对暂不可用：${ensureBlocked}`):null,
      h('form',{onSubmit:onEnsure},h('p',null,`工作区：${workspaceLabel(workspaceId)||'请先选择已登记工作区'}`),
        mode==='existing'?h(React.Fragment,null,h('p',null,'只验证并复用所填根会话，不存在时不会创建。保留原模型，无需重新选择；模型无法确认仍可绑定，但暂不可下发。'),
          rootRows.length?selectField('从本工作区选择根会话',sessionId,setSessionId,rootRows.map(row=>({value:row.id,label:row.label})),'请选择会话'):null,
          field('已有普通会话 ID',sessionId,setSessionId,{required:true}),sessionId.trim()?null:h('p',{className:'atw-muted'},'填好已有普通会话 ID 前「核对并复用」不可点；作废记录后仍可用同一 ID 复用原会话。')):
          h(React.Fragment,null,catalogError?h('p',{role:'alert',className:'atw-error'},catalogError):null,
            selectField('提供商',provider,chooseProvider,providerOptions,catalog?'请选择提供商':'目录不可用'),
            selectField('模型',model,chooseModel,modelOptions,!provider?'请先选择提供商':'请选择模型'),
            effortOptions.length?selectField('推理强度（可选）',effort,setEffort,effortOptions,'使用默认强度'):null,
            catalog?h('p',{className:'atw-muted'},`目录 ${catalogGroups.length} 个提供商 · ${modelOptionsCount} 个模型`):null,
            h('label',null,h('input',{type:'checkbox',checked:selectionAck,disabled:busy,onChange:event=>setSelectionAck(event.target.checked)}),' 我明确选择此模型，并知悉宿主 selectModel 会在后台修改全局默认模型。')),
        field('显示标题（可选）',title,setTitle),
        h('button',{type:'submit',disabled:busy||!canEnsure(mode)||!workspaceId||!capability?.roots?.inspect||
          (mode==='new'? !capability?.roots?.create||!selectionAck||!provider.trim()||!model.trim():!sessionId.trim())},
          mode==='new'?'创建并选择明确模型':'核对并复用（不创建）')),
      rootWork?h('div',null,h('p',null,`会话操作：${rootReceipt?.state||'结果未知'} · ${recoverableSessionId||'尚未确认会话 ID'} · 模型：${rootReceipt?.modelState||'未确认'}`),
        canReuseReceipt?button('填入原会话 ID',()=>{
          setMode('existing')
          setSessionId(recoverableSessionId)
          setSelectionAck(false)
        },busy||!capability?.roots?.inspect):null,
        button('查证会话操作',onInspectEnsure,!rootWork.operationId||!capability?.roots?.inspect),
        uncertain(rootWork)?h(React.Fragment,null,
          rootReceipt?.state==='unknown'
            ? h('p',{className:'atw-muted'},'作废只结束原请求记录，宿主会话可能仍存在。作废后可填入原会话 ID 并核对。')
            : h('p',{className:'atw-muted'},'请先查证原请求。服务端返回结果未知后才可作废。'),
          button('放弃未完成操作',onAbandonEnsure,!rootWork.operationId||rootReceipt?.state!=='unknown'||busy)):null):null,
      candidate?h('div',{'aria-label':'候选模型核对与修复'},
        h('p',null,`候选模型：${candidateModelState || '未确认'}；模型重核只读，不改变宿主默认。`),
        button('模型重核（不选模）',onCheckModel,!capability?.roots?.inspect),
        repairEligible?h(React.Fragment,null,
          h('p',null,'仅修复原创建成功的会话，不重建。请先模型重核，再明确选择模型修复；修复会修改宿主全局默认模型。'),
          mode==='existing'?modelFields():null,
          button('选择模型修复原会话',onRepairModel,!canRepair||!capability?.roots?.create||!selectionAck||!provider.trim()||!model.trim()))
          :h('p',null,'已有普通会话保留原模型；本入口不为它自动选模。'),
        repairWork?h('div',null,h('p',{className:'atw-id'},`模型修复原请求：${repairWork.operationId} · ${repairWork.input?.sessionId} · ${repairWork.operation?.state || 'unknown'}`),
          repairWork.operation?.error?h('p',{role:'alert'},repairWork.operation.error.code || '模型修复待核对'):null,
          uncertain(repairWork)?h('p',null,'修复结果未知；只查证原号和模型重核，禁止重复提交，绝不重建。'):null):null,
        modelObservation?h('p',null,`模型重核：${modelObservation.modelState} · ${modelObservation.selection?.provider || '未确认'} / ${modelObservation.selection?.model || '未确认'}`):null):null,
      h('p',{className:'atw-muted'},pendingCandidate
        ?'已有创建成功的会话待绑定。请重试绑定或核对此会话；完成前不能新建另一会话。'
        :'新建后模型选择失败会保留会话 ID；请使用模型重核/选择修复入口，不重复创建。')),
    card('② 明确绑定角色',h('form',{onSubmit:onBind},h('p',{className:'atw-id'},`候选根会话：${candidate||'先完成上一步核对'}`),
      h('p',null,`角色：${slot==='overall-commander'?'总指挥（全局唯一）':'项目指挥'} · 工作区 ${workspaceLabel(workspaceId)} · 模型 ${candidateModelState==='ready'?'就绪':'待设置（仍可绑定，暂不可发送）'}`),
      h('p',null,previous?`将替换：${label(previous)}`:'该角色当前没有绑定。'),
      h('label',null,h('input',{type:'checkbox',checked:bindAck,disabled:busy,onChange:event=>setBindAck(event.target.checked)}),' 我已核对候选会话与上述角色绑定。'),
      h('button',{type:'submit',disabled:busy||!candidate||!bindAck||!bindingsFresh||expectedRevision===null||!!uncertain(rootWork)||!!uncertain(bindWork)||!capability?.roots?.bind},'保存角色绑定')),
      bindBlocked?h('p',{role:'alert',className:'atw-error'},`暂不能保存绑定：${bindBlocked}`):null,
      h('div',{className:'atw-row',style:{marginTop:8}},button('打开此会话对话',()=>openConversation(candidate),!candidate||!canOpenConversation),
        h('span',{className:'atw-muted'},canOpenConversation?'在本面板之外打开真实会话；聊天、发送消息与工具调用都在那里进行。':'宿主未提供 openSession，此版本无法从面板跳转对话。')),
      bindWork?h('div',{'aria-label':'绑定操作回执'},
        h('p',null,`绑定操作：${bindWork.operation?.binding?'已绑定':bindWork.operation?.state==='rejected'?'失败':'结果未知'} · 原请求 ${bindWork.operationId}`),
        bindWork.operation?.binding?h('p',null,`会话 ${bindWork.operation.binding.sessionId} · 版本 ${bindWork.operation.binding.revision}`):null,
        bindWork.operation?.error?h('p',{role:'alert'},bindWork.operation.error.code||'绑定失败，请查证原操作'):null,
        button('查证绑定操作',onInspectBind,!capability?.roots?.inspect),
        uncertain(bindWork)?button('放弃未完成绑定',onAbandonBind,!bindWork.operationId||bindWork.operation?.state!=='reserved'||busy):null):null),
  ]
}
