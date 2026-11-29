import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,appendFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import vm from 'node:vm'
import {roleBindingPreview,rootOperationUncertain,roleCandidatePending,bindingReceiptMatches,renderRoleBindingForm} from '../src/role-binding-form.js'
import {clientBundle,CLIENT_MODULE_FILES} from '../scripts/client-bundle.mjs'

test('role preview uses the exact slot key without guessing from candidate or incumbent revision',()=>{
  const bindings=[{slot:'overall-commander',workspaceId:'a',sessionId:'old',revision:99}]
  const preview=roleBindingPreview({workspaceId:'b',slot:'overall-commander',bindings,slotRevisions:{'overall-commander:*':4,'project-commander:b':0}})
  assert.equal(preview.key,'overall-commander:*');assert.equal(preview.revision,4);assert.equal(preview.current.sessionId,'old')
  assert.equal(roleBindingPreview({workspaceId:'b',slot:'overall-commander',bindings}).revision,null)
  assert.equal(roleBindingPreview({workspaceId:'b',slot:'project-commander',slotRevisions:{'project-commander:b':0}}).revision,0)
  for(const revision of [-1,1.5,'0',undefined]) assert.equal(roleBindingPreview({workspaceId:'b',slot:'project-commander',slotRevisions:{'project-commander:b':revision}}).revision,null)
})

test('unknown operations remain blocked while created model-required permits binding',()=>{
  assert.equal(rootOperationUncertain(null),false)
  assert.equal(rootOperationUncertain({operationId:'original'}),true)
  for(const state of ['reserved','dispatching','unknown']) assert.equal(rootOperationUncertain({operation:{state}}),true)
  assert.equal(rootOperationUncertain({operation:{state:'created',modelState:'model-required'}}),false)
})

test('created new candidates remain protected through failed/unknown binding and same-session repair',()=>{
  const rootWork={input:{mode:'new'},operationId:'ensure-original',operation:{state:'created',sessionId:'kept',modelState:'model-required'}}
  for(const bindWork of [null,{operation:{state:'rejected'}},{operationId:'unknown'}]) assert.equal(roleCandidatePending({rootWork,bindWork}),true)
  const repaired={input:{mode:'existing'},operation:{state:'created',sessionId:'kept'},creationReceipt:rootWork}
  assert.equal(roleCandidatePending({rootWork:repaired}),true)
  assert.equal(roleCandidatePending({rootWork:repaired,bindWork:{operation:{state:'created',binding:{sessionId:'kept'}}}}),false)
  assert.equal(roleCandidatePending({rootWork,bindings:[{sessionId:'kept'}]}),false)
  assert.equal(roleCandidatePending({rootWork:{input:{mode:'existing'},operation:{state:'created',sessionId:'native'}}}),false)
  assert.equal(typeof renderRoleBindingForm,'function')
})

test('completion receipt requires a fresh matching binding snapshot',()=>{
  const input={workspaceId:'w',slot:'project-commander',sessionId:'candidate',expectedRevision:2}
  const receipt={workspaceId:'w',slot:'project-commander',sessionId:'candidate',bindingId:'binding-3',revision:3}
  const row={...receipt}
  const args={receipt,input,workspaceId:'w',slot:input.slot,candidate:input.sessionId,bindings:[row],bindingsFresh:true}
  assert.equal(bindingReceiptMatches(args),true)
  assert.equal(bindingReceiptMatches({...args,bindingsFresh:false}),false)
  assert.equal(bindingReceiptMatches({...args,receipt:{...receipt,sessionId:'other'}}),false)
  assert.equal(bindingReceiptMatches({...args,workspaceId:'other'}),false)
  assert.equal(bindingReceiptMatches({...args,bindings:[{...row,revision:4}]}),false)
})

test('fixed client bundle loads the role helper with no unresolved imports',()=>{
  assert.equal(readFileSync(new URL('../lib/client.js',import.meta.url),'utf8'),clientBundle())
  let registration
  vm.runInNewContext(clientBundle(),{window:{__ModuleLoader__:{load:value=>{registration=value}}}})
  const client=registration.factory(()=>({}))
  assert.equal(registration.id,'dsh-agent-team');assert.equal(typeof client.apply,'function')
  assert.doesNotMatch(clientBundle(),/^\s*import\s/m)
})

test('bundle helper rejects extra exports and imports outside its explicit allowlist',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'role-bundle-'))
  t.after(()=>rmSync(directory,{recursive:true,force:true}))
  for(const folder of ['src','scripts']) mkdirSync(join(directory,folder))
  writeFileSync(join(directory,'package.json'),JSON.stringify({type:'module'}))
  for(const file of CLIENT_MODULE_FILES) copyFileSync(new URL('../'+file,import.meta.url),join(directory,file))
  const bundle=await import(pathToFileURL(join(directory,'scripts/client-bundle.mjs')).href)
  assert.ok(bundle.readClientSource().includes('function roleBindingPreview'))
  appendFileSync(join(directory,'src/role-binding-form.js'),'\nexport const unexpected = true\n')
  assert.throws(()=>bundle.readClientSource(),/Unsupported role binding dependency/)
  copyFileSync(new URL('../src/role-binding-form.js',import.meta.url),join(directory,'src/role-binding-form.js'))
  appendFileSync(join(directory,'src/client.js'),"\nimport extra from './not-allowed.js'\n")
  assert.throws(()=>bundle.readClientSource(),/Unsupported client dependency/)
})

function formNodes(overrides = {}) {
  const h = (type, props, ...children) => ({ type, props: props || {}, children: children.flat(Infinity).filter(child => child != null) })
  const base = {
    h, React: { createElement: h, Fragment: 'Fragment' }, busy: false,
    workspaceId: 'w', workspaceLabel: id => String(id), capability: { roots: { inspect: true, create: true, bind: true } },
    slot: 'project-commander', setSlot() {}, previous: null, expectedRevision: 0, label: value => String(value),
    mode: 'new', setMode() {}, uncertain: rootOperationUncertain, rootWork: null, rootRows: [],
    sessionId: 'session-d742c7c1', setSessionId() {}, title: '', setTitle() {}, catalogError: null,
    providerOptions: [], provider: 'docode', chooseProvider() {}, modelOptions: [], model: 'gpt-6.1-sol', chooseModel() {},
    effortOptions: [], effort: '', setEffort() {}, catalog: null, catalogGroups: [], selectionAck: true, setSelectionAck() {},
    canEnsure: () => false, onEnsure() {}, bindWork: null, candidate: 'session-d742c7c1', bindAck: true, setBindAck() {},
    bindingsFresh: true, onBind() {}, canOpenConversation: true, openConversation() {},
    flowStep:'choose',setFlowStep(){},section:'binding',completionValid:false,
    button: (label, onClick, disabled) => ({ label, disabled: !!disabled, onClick }),
    pendingCandidate: false, onInspectEnsure() {}, onInspectBind() {}, onAbandonEnsure() {}, onAbandonBind() {},
    candidateModelState: 'ready', repairEligible: false, repairWork: null, canRepair: false, onCheckModel() {}, onRepairModel() {}, modelObservation: null,
  }
  return renderRoleBindingForm({ ...base, ...overrides })
}

function buttonsNamed(nodes, label) {
  const found = []
  const walk = value => {
    if (value == null || typeof value !== 'object') return
    if (Array.isArray(value)) { value.forEach(walk); return }
    if (typeof value.label === 'string' && value.label === label) found.push(value)
    if (value.children) walk(value.children)
  }
  walk(nodes)
  return found
}

test('rc3 an unknown ensure offers an operator abandon that unblocks the new-session button',()=>{
  const unknown = { operationId: 'ensure-1', operation: { state: 'unknown', sessionId: 'session-d742c7c1' } }
  const blocked = formNodes({ rootWork: unknown, canEnsure: () => false })
  assert.equal(buttonsNamed(blocked, '新建普通会话')[0].disabled, true)
  const abandon = buttonsNamed(blocked, '放弃未完成操作')
  assert.equal(abandon.length, 1)
  assert.equal(abandon[0].disabled, false)
  const freed = formNodes({ rootWork: { operationId: 'ensure-1', operation: { state: 'rejected', error: { code: 'ABANDONED_BY_OPERATOR' }, sessionId: 'session-d742c7c1', mayHaveHostSession: true } }, canEnsure: () => true })
  assert.equal(buttonsNamed(freed, '新建普通会话')[0].disabled, false)
  assert.equal(buttonsNamed(freed, '放弃未完成操作').length, 0)
})

test('rc3 abandon is absent once the creation is committed and disabled without an operation id',()=>{
  const created = formNodes({ rootWork: { operationId: 'ensure-1', operation: { state: 'created', sessionId: 'kept', modelState: 'model-required' } } })
  assert.equal(buttonsNamed(created, '放弃未完成操作').length, 0)
  assert.equal(buttonsNamed(created, '新建普通会话')[0].disabled, true)
  const anonymous = formNodes({ rootWork: { operationId: '', operation: { state: 'unknown' } } })
  const abandon = buttonsNamed(anonymous, '放弃未完成操作')
  assert.equal(abandon.length, 1)
  assert.equal(abandon[0].disabled, true)
})

test('rc3 an uncertain bind offers its own abandon and a settled one does not',()=>{
  const uncertainBind = formNodes({ bindWork: { operationId: 'bind-1', operation: { state: 'reserved' } } })
  assert.equal(buttonsNamed(uncertainBind, '放弃未完成绑定').length, 1)
  assert.equal(buttonsNamed(uncertainBind, '放弃未完成绑定')[0].disabled, false)
  const settled = formNodes({ bindWork: { operationId: 'bind-1', operation: { state: 'rejected', error: { code: 'SLOT_REVISION_CONFLICT' } } } })
  assert.equal(buttonsNamed(settled, '放弃未完成绑定').length, 0)
})
function allText(nodes) {
  const out = []
  const walk = value => {
    if (value == null) return
    if (typeof value === 'string') { out.push(value); return }
    if (Array.isArray(value)) { value.forEach(walk); return }
    if (typeof value === 'object') { if (typeof value.label === 'string') out.push(value.label); if (value.children) walk(value.children) }
  }
  walk(nodes)
  return out.join('\n')
}

test('rc3 blocked actions explain themselves instead of only greying out',()=>{
  const blocked = formNodes({
    candidate:null,
    rootWork: { operationId: 'e1', operation: { state: 'unknown' } },
    ensureBlocked: '上一步会话操作结果未知，请先「查证会话操作」或「放弃未完成操作」。',
    bindBlocked: '请先在①完成会话核对或创建；没有候选会话时不能绑定。',
  })
  const text = allText(blocked)
  assert.match(text, /新建\/核对暂不可用：上一步会话操作结果未知/)
  assert.match(text, /绑定暂不可用：请先在①完成会话核对或创建/)
  assert.match(allText(formNodes({flowStep:'confirm',bindBlocked:'请核对当前会话与工作区。'})),/绑定暂不可用：请核对当前会话与工作区/)
})

test('ordinary capability gates stay beside their step action and do not create a recovery card',()=>{
  const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(Boolean)})
  const walk=(v,out=[])=>{if(!v||typeof v!=='object')return out;if(Array.isArray(v)){v.forEach(x=>walk(x,out));return out}out.push(v);walk(v.children,out);return out}
  const titles=nodes=>walk(nodes).filter(n=>n.type==='section').map(n=>n.children.find(c=>c?.type==='h3')?.children?.[0]).filter(Boolean)
  const nodes=formNodes({h,React:{Fragment:'Fragment'},candidate:null,capability:{roots:{inspect:true,create:false,bind:false}},ensureBlocked:'工作区能力不足：sessionRootCreate。',bindBlocked:'请先完成会话核对或创建。'})
  assert.ok(!titles(nodes).includes('待处理操作与查证'))
  const text=allText(nodes)
  assert.match(text,/新建\/核对暂不可用：工作区能力不足：sessionRootCreate/)
  assert.match(text,/绑定暂不可用：请先完成会话核对或创建/)
})

test('rc3 existing mode asks for the session id and a busy request says so',()=>{
  const text = allText(formNodes({ mode: 'existing', sessionId: '' }))
  assert.match(text, /填入现有普通会话 ID 后再核对/)
  assert.equal(allText(formNodes({ mode: 'existing', sessionId: 'session-x' })).includes('填好已有普通会话 ID'), false)
  assert.match(allText(formNodes({ busy: true })), /上一个请求仍在进行，操作按钮已暂时禁用/)
})

test('rc3 a rejected record shows the requested id so the session stays reachable',()=>{
  const text = allText(formNodes({ rootWork: { operationId: 'e1', operation: { state: 'rejected', requestedSessionId: 'session-d742c7c1-bb5d-4c10-a93d-356159bfab99', error: { code: 'ABANDONED_BY_OPERATOR' }, mayHaveHostSession: true } } }))
  assert.match(text, /原请求 e1 · session-d742c7c1-bb5d-4c10-a93d-356159bfab99/)
})
test('abandoned creation offers the original id for explicit verification',()=>{
  const calls = []
  const nodes = formNodes({
    rootWork: { operationId: 'e1', operation: { state: 'rejected', requestedSessionId: 'original-session', error: { code: 'ABANDONED_BY_OPERATOR' } } },
    setMode: mode => calls.push(mode),
    setSessionId: id => calls.push(id),
    setSelectionAck: ack => calls.push(ack),
  })
  const reuse = buttonsNamed(nodes, '填入原会话 ID')[0]
  assert.equal(reuse.disabled, false)
  reuse.onClick()
  assert.deepEqual(calls, ['existing', 'original-session', false])
})

test('binding flow renders one actual step and keeps recovery outside it',()=>{
  const h=(type,props,...children)=>({type,props:props||{},children:children.flat(Infinity).filter(Boolean)})
  const nodes=formNodes({h,React:{Fragment:'Fragment'},flowStep:'choose',section:'binding',rootWork:{operationId:'original',operation:{state:'unknown'}}})
  const walk=(v,out=[])=>{if(!v||typeof v!=='object')return out;if(Array.isArray(v)){v.forEach(x=>walk(x,out));return out}out.push(v);walk(v.children,out);return out}
  const all=walk(nodes),titles=all.filter(n=>n.type==='section').map(n=>n.children.find(c=>c?.type==='h3')?.children?.[0]).filter(Boolean)
  assert.ok(titles.includes('选择角色与会话'));assert.ok(!titles.includes('核对并确认绑定'));assert.ok(!titles.includes('绑定已核对'))
  const rendered=allText(nodes)
  assert.match(rendered,/查证会话操作/)
  assert.match(rendered,/原请求 original/)
})

test('completion page appears only for a fresh receipt matching the candidate',()=>{
  const walk=(v,out=[])=>{if(!v||typeof v!=='object')return out;if(Array.isArray(v)){v.forEach(x=>walk(x,out));return out}out.push(v);walk(v.children,out);return out}
  const titles=tree=>walk(tree).filter(n=>n.type==='section').map(n=>n.children.find(c=>c?.type==='h3')?.children?.[0]).filter(Boolean)
  const clean=formNodes()
  assert.ok(!titles(clean).includes('待处理操作与查证'))
  assert.ok(titles(clean).includes('选择角色与会话'))
  const input={workspaceId:'w',slot:'project-commander',sessionId:'candidate',expectedRevision:1}
  const receipt={workspaceId:'w',slot:'project-commander',sessionId:'candidate',bindingId:'binding-2',revision:2}
  const args={receipt,input,workspaceId:'w',slot:'project-commander',candidate:'candidate',bindings:[receipt],bindingsFresh:true}
  const matching=bindingReceiptMatches(args)
  const complete=formNodes({candidate:'candidate',flowStep:'complete',completionValid:matching})
  assert.ok(titles(complete).includes('绑定已核对'))
  assert.ok(!titles(complete).includes('选择角色与会话'))
  for(const mismatched of [
    {...args,candidate:'other'},
    {...args,receipt:{...receipt,sessionId:'other'}},
    {...args,bindingsFresh:false},
  ]) {
    const completionValid=bindingReceiptMatches(mismatched)
    const blocked=formNodes({candidate:'candidate',flowStep:'complete',completionValid})
    assert.ok(!titles(blocked).includes('绑定已核对'))
    assert.ok(titles(blocked).includes('选择角色与会话'))
  }
})

test('workspace selector in role binding step switches target workspace and surfaces hints',()=>{
  const walk=(v,out=[])=>{if(!v||typeof v!=='object')return out;if(Array.isArray(v)){v.forEach(x=>walk(x,out));return out}out.push(v);walk(v.children,out);return out}
  const picked=[]
  const tree=formNodes({
    workspaceId:'ws-a',
    workspaceLabel:id=>id==='ws-a'?'Alpha':'Beta',
    workspaceOptions:[{value:'ws-a',label:'Alpha'},{value:'ws-b',label:'Beta'}],
    hiddenWorkspaceCount:2,
    onSelectWorkspace:id=>picked.push(id),
  })
  const select=walk(tree).find(n=>n.type==='select'&&n.props['aria-label']==='目标工作区')
  assert.ok(select,'target workspace select must render')
  assert.equal(select.props.value,'ws-a')
  assert.equal(select.props.disabled,false)
  select.props.onChange({target:{value:'ws-a'}})
  assert.deepEqual(picked,[])
  select.props.onChange({target:{value:'ws-b'}})
  assert.deepEqual(picked,['ws-b'])
  assert.match(allText(tree),/已隐藏 2 个未启用协作目录/)

  const singleTree=formNodes({
    workspaceId:'ws-a',
    workspaceOptions:[{value:'ws-a',label:'Alpha（未启用协作）'}],
    hiddenWorkspaceCount:1,
    workspaceDisabledNotice:'当前工作区尚未启用协作，需先启用。',
    onSelectWorkspace:()=>{},
  })
  const singleSelect=walk(singleTree).find(n=>n.type==='select'&&n.props['aria-label']==='目标工作区')
  assert.equal(singleSelect.props.disabled,true)
  assert.match(allText(singleTree),/当前工作区尚未启用协作，需先启用。/)
  assert.match(allText(singleTree),/另有 1 个未启用目录/)
})
