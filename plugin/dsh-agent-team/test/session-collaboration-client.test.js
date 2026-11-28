import {readClientSource} from '../scripts/client-bundle.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {setImmediate as tick} from 'node:timers/promises'
import {randomUUID} from 'node:crypto'

const source = readClientSource()
// Stylesheets are read from the bundle text itself. Parsing the real template
// literals also proves they are well-formed: a stray backtick inside one would
// terminate it early and break every render.
const cssLiteral = name => {
  // The checkout is CRLF, so the closing fence is followed by \r?\n.
  const match = source.match(new RegExp('const ' + name + ' = `([\\s\\S]*?)`\\r?\\n'))
  assert.ok(match, `${name} should be a single template literal`)
  return match[1]
}
const CSS_SOURCE = cssLiteral('CSS')
const SHELL_CSS_SOURCE = cssLiteral('SHELL_CSS')
const COCKPIT_CSS_SOURCE = cssLiteral('COCKPIT_CSS')
const copy = value => JSON.parse(JSON.stringify(value))
const caps = {roots: {available: true, inspect: true, create: true, bind: true}, messages: {available: true, send: true, reply: true, inspect: true, reconcile: true}, tools: {available: false, reason: 'tool service missing'}, model: {explicitSelection: true, changesHostDefault: true, catalog: true}}
function nodes(tree) {
  const result = []
  function visit(node) { if (!node || typeof node !== 'object') return; result.push(node); for (const child of node.children || []) Array.isArray(child) ? child.forEach(visit) : visit(child) }
  visit(tree); return result
}
function text(tree) { if (Array.isArray(tree)) return tree.map(text).join(''); return tree && typeof tree === 'object' ? text(tree.children || []) : String(tree ?? '') }
function deferred() { let resolve; const promise = new Promise(r => { resolve = r }); return {promise, resolve} }

function harness(t, options = {}) {
  let cursor = 0, slots = [], effects = [], deps = [], cleanups = [], pendingEffects = [], component, tree
  let props = {workspaceId: 'wa', workspaces: [{id: 'wa', title: 'A', tracker: false}, {id: 'wb', title: 'B', tracker: false}], active: true}
  // `uiWorkspace` mirrors the host seam the chat UI itself injects (openSession).
  // Defined here because the component under test receives it through props.ctx.
  const hostServices = {uiWorkspace: options.uiWorkspace === undefined ? {openSession: () => {}} : options.uiWorkspace, ...(options.hostServices || {})}
  props.ctx = {get: name => hostServices[name], ...hostServices}
  const calls = [], storage = options.storage || new Map(), operations = options.operations || new Map(), messages = options.messages || [], createdRoots = options.createdRoots || []
  let bindings = [
    {bindingId: 'a', workspaceId: 'wa', slot: 'overall-commander', sessionId: 'sa', revision: 1, modelState: 'ready'},
    {bindingId: 'b', workspaceId: 'wb', slot: 'project-commander', sessionId: 'sb', revision: 4, modelState: 'ready'},
  ]
  const React = {
    Fragment: 'fragment', createElement: (type, props, ...children) => ({type, props: props || {}, children}),
    useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }] },
    useRef(initial) { const i = cursor++; return slots[i] ||= {current: initial} },
    useCallback: fn => fn,
    useEffect(fn, next = []) { const i = cursor++; if (!deps[i] || next.some((value, n) => value !== deps[i][n])) { deps[i] = next; pendingEffects.push(() => { cleanups[i]?.(); cleanups[i] = fn() }) } },
  }
  async function response(data, status = 200) { return {ok: status < 400, status, json: async () => status < 400 ? {ok: true, data: copy(data)} : {ok: false, error: data}} }
  async function fetch(url, init) {
    assert.equal(url, '/api/agent-team/session-link', 'ordinary session UI must use dedicated owner route')
    const input = init.body ? JSON.parse(init.body) : null
    calls.push({url, input})
    if (input) { assert.equal(input.contractVersion, 1); assert.equal(input.actor, undefined); assert.equal(input.senderSessionId, undefined); assert.equal(input.callerSessionId, undefined) }
    const override = await options.intercept?.(input, {messages, bindings, operations, response})
    if (override) return override
    if (!input) return response({capabilities: options.caps || caps})
    switch (input.action) {
      case 'session-root-list': return response({workspaceId:input.workspaceId,sessions:bindings.filter(row=>row.workspaceId===input.workspaceId).map(row=>({sessionId:row.sessionId,modelState:row.modelState}))})
      case 'model-catalog': return response(options.catalog || {
        contractVersion: 1, changesHostDefault: true,
        groups: [
          {id: 'provider-a', name: 'Provider A', models: [
            {id: 'model-a', name: 'Model A', efforts: [{id: 'low', name: 'Low'}, {id: 'high', name: 'High'}], defaultEffort: 'low'},
            {id: 'model-a2', name: 'Model A2', efforts: [], defaultEffort: null}
          ]},
          {id: 'provider-b', name: 'Provider B', models: [{id: 'model-b', name: 'Model B', efforts: [], defaultEffort: null}]}
        ]
      })
      case 'session-root-inspect': return response(input.operationId ? {operation: operations.get(input.operationId)} : {bindings, slotRevisions: {
        'overall-commander:*': bindings.find(row => row.slot === 'overall-commander')?.revision ?? 0,
        [`project-commander:${input.workspaceId}`]: bindings.find(row => row.slot === 'project-commander' && row.workspaceId === input.workspaceId)?.revision ?? 0,
      }})
      case 'session-root-ensure': {
        if (operations.has(input.operationId)) return response({operation: operations.get(input.operationId), sessionId: operations.get(input.operationId).sessionId, replayed: true})
        const id = input.mode === 'existing' ? input.sessionId : `created-session-${createdRoots.length + 1}`
        if (input.mode === 'new') createdRoots.push(id)
        const operation = {state: 'created', sessionId: id, modelState: 'ready'}
        operations.set(input.operationId, operation)
        if (options.loseRootReceiptAfterCommit?.(input, operation)) throw Error('root receipt lost after backend commit')
        return response({operation, sessionId: operation.sessionId, replayed: false})
      }
      case 'session-root-model-check': return response({workspaceId:input.workspaceId,sessionId:input.sessionId,modelState:'model-required',selection:null,changesHostDefault:false})
      case 'session-root-model-repair': {
        const operation = {state:'created',sessionId:input.sessionId,modelState:'ready',selection:input.selection}
        operations.set(input.operationId,operation)
        return response({operation,sessionId:input.sessionId,replayed:false})
      }
      case 'session-root-bind': {
        const binding = {bindingId: 'new-binding', workspaceId: input.workspaceId, slot: input.slot, sessionId: input.sessionId, revision: input.expectedRevision + 1, modelState: 'ready'}
        bindings = [...bindings.filter(row => row.slot !== input.slot || (input.slot !== 'overall-commander' && row.workspaceId !== input.workspaceId)), binding]
        operations.set(input.operationId, {state: 'created', binding})
        return response({binding})
      }
      case 'command-message-send':
      case 'command-message-reply': {
        assert.ok(input.sourceBindingId, 'owner must explicitly choose on-behalf source')
        const replay = messages.find(row => row.source.bindingId === input.sourceBindingId && row.requestId === input.requestId)
        if (replay) return response({message: replay, replayed: true})
        const sender = bindings.find(row => row.bindingId === input.sourceBindingId)
        const original = messages.find(row => row.messageId === input.replyToMessageId)
        const target = original ? original.source : bindings.find(row => row.bindingId === input.targetBindingId)
        const message = {messageId: `message-${messages.length + 1}`, requestId: input.requestId, body: input.body,
          senderSessionId: sender.sessionId, recipientSessionId: target.sessionId, source: sender, target,
          actor: {kind: 'owner-on-behalf'}, replyToMessageId: input.replyToMessageId,
          deliveryState: options.deliveryState || 'accepted', executionState: 'unknown', responseState: 'pending'}
        messages.push(message)
        if (options.loseReceiptAfterCommit?.(input, message)) throw Error('receipt lost after backend commit')
        return response({message})
      }
      case 'command-message-inspect': return response({items: messages.filter(row => [row.source.bindingId, row.target.bindingId].includes(input.sourceBindingId))})
      case 'command-message-reconcile': { const message = messages.find(row => row.messageId === input.messageId); message.deliveryState = 'accepted'; return response({message}) }
      default: throw Error(`unexpected action: ${input.action}`)
    }
  }
  const build = vm.runInNewContext(source.replace('export function buildClient', 'function buildClient') + '\nbuildClient', {
    console, setTimeout, clearTimeout, AbortController, Intl, Date, URL, crypto: {randomUUID}, fetch,
    // A stub document lets a test assert what the panel injects into head.
    document: options.document || undefined,
    navigator: options.navigator || undefined,
    localStorage: {getItem: key => storage.get(key) || null, setItem: (key, value) => {
      if (options.failStorageWrite?.(key, value)) throw Error('storage quota / access failure')
      storage.set(key, value)
    }},
  })
  let panel
  build(React).apply({...props.ctx, desktopWorkbenches: {register: (_entry, value) => { panel = value }}, effect: fn => fn()})
  const element = panel({active: false, service: {}, entry: {}})
  const panelTree = element.type(element.props)
  const collaboration = nodes(panelTree).find(node => node.type?.name === 'SessionCollaboration')
  assert.ok(collaboration)
  component = collaboration.type
  const componentProps = {...collaboration.props, ...props}
  slots = []; deps = []; cleanups = []; pendingEffects = []; cursor = 0
  function render() { Object.assign(componentProps, props); cursor = 0; tree = component(componentProps); const effects = pendingEffects; pendingEffects = []; for (const effect of effects) effect(); return tree }
  async function settle() { for (let i = 0; i < 8; i++) { render(); await tick() }; return tree }
  function navigate(section){const name={binding:'角色绑定',messages:'消息协作',organization:'组织权限',prompts:'角色提示词'}[section];const nav=nodes(tree).find(row=>row.type==='button'&&text(row)===name);if(nav){nav.props.onClick();render()}}
  function flowStep(step){navigate('binding');const title={choose:'选择角色与会话',confirm:'核对并确认绑定',complete:'查看完成回执'}[step];const button=nodes(tree).find(row=>row.type==='button'&&row.props?.className==='atw-collab-step'&&text(row).includes(title));if(button&&!button.props.disabled&&button.props['aria-current']!=='step'){button.props.onClick();render()}if(step==='confirm'&&nodes(tree).some(row=>row.type==='button'&&text(row)==='继续到绑定核对')){const next=nodes(tree).find(row=>row.type==='button'&&text(row)==='继续到绑定核对');next.props.onClick();render()}}
  function ensureMode(mode){const label=mode==='new'?'新建普通会话':'核对已有会话';const current=nodes(tree).find(row=>row.type==='button'&&text(row)===label);if(current&&!current.props.disabled){current.props.onClick();render()}}
  function control(label) { let node = nodes(tree).find(row => row.props?.['aria-label'] === label);if(!node){const binding=['绑定角色','已有普通会话 ID','提供商','模型','推理强度（可选）','我明确选择此模型','显示标题（可选）'].includes(label);if(binding){flowStep('choose');if(label==='已有普通会话 ID')ensureMode('existing')}else navigate('messages');node=nodes(tree).find(row=>row.props?.['aria-label']===label)}assert.ok(node, `control: ${label}`); return node }
  function button(label) { let node=nodes(tree).find(row=>row.type==='button'&&text(row)===label);if(!node){const choose=['新建普通会话','核对已有会话','核对并复用（不创建）','创建并选择明确模型'].includes(label);const confirm=['继续到绑定核对','保存角色绑定','返回上一步'].includes(label);const complete=label==='查看完成回执';if(choose){flowStep('choose');if(label==='创建并选择明确模型')ensureMode('new');if(label==='核对并复用（不创建）')ensureMode('existing')}else if(confirm)flowStep('confirm');else if(complete)flowStep('complete');else navigate('messages');node=nodes(tree).find(row=>row.type==='button'&&text(row)===label)}assert.ok(node,`button: ${label}`);return node }
  const api = {calls, storage, messages, createdRoots, render, settle, panelTree, props,
    get tree() { return tree },navigate,
    text: () => text(tree),
    action: name => calls.filter(call => call.input?.action === name),
    input(label, value) { const node = control(label); assert.ok(!node.props.disabled); node.props.onChange({target: {value}}); render() },
    // provider/model/effort are <select> controls driven by the host catalog now.
    // Selecting asserts the option is genuinely offered, so a test can never
    // "type" a route the catalog does not contain.
    select(label, value) {
      const node = control(label)
      assert.equal(node.type, 'select', `control ${label} should be a select`)
      assert.ok(!node.props.disabled, `disabled select: ${label}`)
      const options = nodes(node).filter(row => row.type === 'option').map(row => row.props.value)
      assert.ok(options.includes(value), `option ${value} not offered by ${label} (have: ${options.join(', ')})`)
      node.props.onChange({target: {value}}); render()
    },
    // Model the browser's implicit form submission after a non-composing Enter.
    // Call the real component handler first, then perform the default only if
    // it was not cancelled; this catches accidental sends from search inputs.
    pressKey(label, key, extra = {}) {
      const node = control(label)
      assert.ok(!node.props.disabled)
      const event = {key, defaultPrevented: false, ...extra, preventDefault() { this.defaultPrevented = true }}
      node.props.onKeyDown?.(event)
      if (key === 'Enter' && !event.defaultPrevented && !event.isComposing && !event.nativeEvent?.isComposing && event.keyCode !== 229) {
        const form = nodes(tree).find(row => row.type === 'form' && nodes(row).includes(node))
        form?.props.onSubmit({preventDefault() {}})
      }
      render()
      return event.defaultPrevented
    },
    options(label) { return nodes(control(label)).filter(row => row.type === 'option').map(row => row.props.value) },
    optionLabels(label) { return nodes(control(label)).filter(row => row.type === 'option').map(row => text(row.children)) },
    check(label, checked) { let holder = nodes(tree).find(row => row.type === 'label' && text(row).includes(label));if(!holder){if(label.includes('候选会话'))flowStep('confirm');else if(label.includes('模型')||label.includes('默认模型'))flowStep('choose');holder=nodes(tree).find(row=>row.type==='label'&&text(row).includes(label))} assert.ok(holder, label); const node = nodes(holder).find(row => row.type === 'input' && row.props.type === 'checkbox'); assert.ok(!node.props.disabled); node.props.onChange({target: {checked}}); render() },
    click(label) { const node = button(label); assert.ok(!node.props.disabled, `disabled: ${label}`); node.props.onClick(); render() },
    submit(label, twice = false) { const node = button(label); assert.ok(!node.props.disabled, `disabled submit: ${label}`); const form = nodes(tree).find(row => row.type === 'form' && nodes(row).includes(node)); const event = {preventDefault() {}}; form.props.onSubmit(event); if (twice) form.props.onSubmit(event); render() },
    button, control,
    setBindings(value) { bindings = value },
    getBindings: () => copy(bindings),
    unmount() { cleanups.forEach(fn => fn?.()); cleanups = [] },
    async switchWorkspace(id) { cleanups.forEach(fn => fn?.()); slots = []; deps = []; cleanups = []; pendingEffects = []; props = {...props, workspaceId: id}; Object.assign(componentProps, props); render(); await settle() },
  }
  t.after(() => cleanups.forEach(fn => fn?.()))
  render()
  return api
}

test('entry discovers durable bindings with no ledger and leaves source explicitly unselected', async t => {
  const h = harness(t); await h.settle()
  // Tools live in one wide modal opened from the mission bar, not a rail.
  assert.ok(nodes(h.panelTree).some(row => row.type === 'section' && row.props?.['aria-label'] === '工具'))
  assert.equal(h.action('session-root-inspect').length, 1)
  assert.equal(h.control('发送身份').props.value, '')
  assert.equal(h.action('command-message-inspect').length, 0)
  assert.match(h.text(), /owner 人工代发/)
  assert.match(h.text(), /无需先创建任务分组/)
  assert.match(h.text(), /会话工具：不可用/)
})

test('rc2 explicit rejection is not presented as unknown creation', async t => {
  const h = harness(t, {intercept(input, {response}) {
    if (input?.action === 'session-root-ensure') return response({operation: {state:'rejected',error:{code:'SESSION_NOT_IN_WORKSPACE'}}})
  }})
  await h.settle()
  h.input('已有普通会话 ID','wrong-root'); h.submit('核对并复用（不创建）'); await h.settle()
  assert.match(h.text(), /会话操作已明确拒绝/)
  assert.doesNotMatch(h.text(), /创建结果未知/)
  assert.equal(h.createdRoots.length,0)
})

test('rc2 created session with unresolved model explains bind-only state', async t => {
  const h = harness(t, {intercept(input, {response}) {
    if (input?.action === 'session-root-ensure') return response({operation: {state:'created',sessionId:'existing-root',modelState:'model-required'}})
  }})
  await h.settle()
  h.input('已有普通会话 ID','existing-root'); h.submit('核对并复用（不创建）'); await h.settle()
  assert.match(h.text(), /可绑定角色，但模型待确认/)
  assert.doesNotMatch(h.text(), /创建结果未知/)
})

test('ROLE-01/03 another workspace defaults to project commander and global takeover uses the inspected slot',async t=>{
  const h=harness(t);await h.settle();await h.switchWorkspace('wb')
  assert.equal(h.control('绑定角色').props.value,'project-commander')
  h.input('已有普通会话 ID','replacement-root');h.submit('核对并复用（不创建）');await h.settle()
  h.select('绑定角色','overall-commander')
  h.click('继续到绑定核对')
  assert.match(h.text(),/当前已绑定：总指挥/);assert.match(h.text(),/保存会替换它/)
  h.check('已核对候选会话',true);h.submit('保存角色绑定');await h.settle()
  const bound=h.action('session-root-bind')[0].input
  assert.equal(bound.workspaceId,'wb');assert.equal(bound.expectedRevision,1)
  assert.notEqual(bound.operationId,h.action('session-root-ensure')[0].input.operationId)
  assert.equal(h.getBindings().filter(row=>row.slot==='overall-commander').length,1)
})

test('ROLE-03 missing slot snapshot cannot be guessed as revision zero from empty bindings',async t=>{
  const h=harness(t,{intercept:async(input,{response})=>input?.action==='session-root-inspect'&&!input.operationId?response({bindings:[]}):null})
  await h.settle();h.input('已有普通会话 ID','ordinary-root');h.submit('核对并复用（不创建）');await h.settle()
  h.check('已核对候选会话',true)
  assert.equal(h.button('保存角色绑定').props.disabled,true)
  assert.match(h.text(),/角色版本.*未确认/);assert.equal(h.action('session-root-bind').length,0)
})

test('ROLE-02/04 created model-required receipt survives bind failure and retry never recreates',async t=>{
  let reject=true
  const h=harness(t,{intercept:async(input,{operations,response})=>{
    if(input?.action==='session-root-ensure'){
      const operation={state:'created',sessionId:'kept-created-root',modelState:'model-required'}
      operations.set(input.operationId,operation);return response({operation,sessionId:operation.sessionId})
    }
    if(input?.action==='session-root-bind'&&reject){reject=false;return response({code:'BINDING_STALE',message:'changed',currentRevision:1},409)}
  }})
  await h.settle();h.click('新建普通会话');h.select('提供商','provider-a');h.select('模型','model-a')
  h.check('我明确选择此模型',true);h.submit('创建并选择明确模型');await h.settle()
  h.check('已核对候选会话',true);h.submit('保存角色绑定');await h.settle()
  assert.match(h.text(),/kept-created-root/);assert.match(h.text(),/待设置（仍可绑定，暂不可发送）/)
  h.check('已核对候选会话',true);h.submit('保存角色绑定');await h.settle()
  assert.equal(h.action('session-root-ensure').length,1);assert.equal(h.action('session-root-bind').length,2)
  assert.ok(h.action('session-root-bind').every(row=>row.input.sessionId==='kept-created-root'))
})

test('existing only validates preserve; new requires explicit provider/model and side-effect acknowledgement', async t => {
  const h = harness(t); await h.settle()
  h.input('已有普通会话 ID', 'existing-root')
  h.submit('核对并复用（不创建）', true); await h.settle()
  const existing = h.action('session-root-ensure')[0].input
  assert.equal(h.action('session-root-ensure').length, 1)
  assert.equal(existing.mode, 'existing'); assert.equal(existing.modelPolicy, 'preserve'); assert.equal(existing.selection, undefined)
  assert.equal(h.action('session-root-bind').length, 0)
  h.click('新建普通会话')
  assert.ok(h.button('创建并选择明确模型').props.disabled)
  h.select('提供商', 'provider-a'); h.select('模型', 'model-a')
  assert.ok(h.button('创建并选择明确模型').props.disabled)
  h.check('后台修改全局默认模型', true)
  h.click('新建普通会话');h.select('提供商','provider-a');h.select('模型','model-a');h.check('后台修改全局默认模型',true)
  h.submit('创建并选择明确模型', true); await h.settle()
  const created = h.action('session-root-ensure')[1].input
  assert.equal(h.action('session-root-ensure').length, 2)
  assert.equal(created.mode, 'new'); assert.equal(created.modelPolicy, 'explicit')
  // Selecting a catalog model applies that model's declared default effort, so the
  // route sent is the one the host advertises rather than a bare pair.
  assert.deepEqual(created.selection, {provider: 'provider-a', model: 'model-a', reasoningEffort: 'low'})
  assert.notEqual(created.operationId, existing.operationId)
  assert.equal(created.sourceBindingId, undefined)
})

test('explicit bind is separate, carries CAS revision and its own stable operation ID', async t => {
  const h = harness(t); await h.settle()
  h.input('已有普通会话 ID', 'verified-root'); h.submit('核对并复用（不创建）'); await h.settle()
  h.input('绑定角色', 'overall-commander'); h.check('已核对候选会话', true)
  h.submit('保存角色绑定', true); await h.settle()
  const binding = h.action('session-root-bind')
  assert.equal(binding.length, 1); assert.equal(binding[0].input.expectedRevision, 1)
  assert.equal(binding[0].input.sessionId, 'verified-root')
  assert.notEqual(binding[0].input.operationId, h.action('session-root-ensure')[0].input.operationId)
})

test('owner send pins target revision, blocks double click and renders independent states', async t => {
  const h = harness(t); await h.settle()
  assert.ok(h.button('发送消息').props.disabled)
  h.input('发送身份', 'a'); await h.settle()
  h.input('接收对象', 'b'); h.input('消息正文', '请汇报阻塞项')
  h.submit('发送消息', true); await h.settle()
  const sent = h.action('command-message-send')
  assert.equal(sent.length, 1)
  assert.equal(sent[0].input.sourceBindingId, 'a'); assert.equal(sent[0].input.expectedRevision, 4)
  assert.equal(sent[0].input.targetBindingId, 'b'); assert.ok(sent[0].input.requestId)
  assert.match(h.text(), /宿主已接收（不代表执行完成）/)
  assert.match(h.text(), /执行：未观测/); assert.match(h.text(), /回复：尚无关联回复/)
  assert.match(h.text(), /sa → 目标：sb/)
})

test('unknown offers reconciliation only; it never auto resends and reply is explicitly associated', async t => {
  const h = harness(t, {deliveryState: 'unknown'}); await h.settle()
  h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'hello')
  h.submit('发送消息'); await h.settle()
  assert.match(h.text(), /投递：结果未知/)
  h.click('查证投递'); await h.settle()
  assert.equal(h.action('command-message-send').length, 1)
  assert.equal(h.action('command-message-reconcile')[0].input.messageId, 'message-1')
  h.input('发送身份', 'b'); await h.settle()
  h.click('关联回复'); h.input('消息正文', '收到')
  h.submit('发送关联回复'); await h.settle()
  const reply = h.action('command-message-reply')[0].input
  assert.equal(reply.replyToMessageId, 'message-1'); assert.equal(reply.sourceBindingId, 'b')
  assert.equal(reply.targetBindingId, undefined)
  assert.match(h.text(), /关联原消息：message-1/)
  assert.match(h.text(), /默认无需再回复/)
})

test('pending message journal stays visible across sections and section changes never send',async t=>{
  const storage=new Map(),h=harness(t,{storage,loseReceiptAfterCommit:()=>true});await h.settle()
  h.input('发送身份','a');await h.settle();h.input('接收对象','b');h.input('消息正文','keep original request')
  h.submit('发送消息');await h.settle()
  const send=h.action('command-message-send')[0].input,record=journal(storage).a
  assert.ok(record);assert.equal(record.requestId,send.requestId)
  for(const section of ['organization','prompts','binding']){
    h.navigate(section)
    assert.match(h.text(),new RegExp(send.requestId))
    assert.match(h.text(),/本次发送结果未知/)
    assert.ok(h.button('查看消息工作区'))
    assert.equal(h.action('command-message-send').length,1)
  }
  h.navigate('messages');assert.equal(h.action('command-message-send').length,1)
  assert.ok(h.button('读取消息记录'))
  h.click('读取消息记录');await h.settle()
  assert.equal(h.action('command-message-send').length,1)
  assert.ok(h.action('command-message-inspect').length>0)
})

test('unknown transport retains root operation across reload and query never repeats ensure', async t => {
  const storage = new Map()
  const h = harness(t, {storage, intercept: async input => { if (input?.action === 'session-root-ensure') throw Error('connection lost') }})
  await h.settle(); h.input('已有普通会话 ID', 'root-unknown'); h.submit('核对并复用（不创建）'); await h.settle()
  assert.ok(h.button('核对并复用（不创建）').props.disabled)
  const operationId = h.action('session-root-ensure')[0].input.operationId
  const other = harness(t, {storage, intercept: async (input, {response}) => input?.operationId ? response({operation: {state: 'unknown'}}) : undefined})
  await other.settle(); other.click('查证会话操作'); await other.settle()
  assert.equal(other.action('session-root-ensure').length, 0)
  assert.ok(other.action('session-root-inspect').some(call => call.input.operationId === operationId))
})

test('late message response cannot populate another explicitly selected source', async t => {
  const pending = deferred()
  const h = harness(t, {intercept: async (input, {response}) => input?.action === 'command-message-send' ? pending.promise.then(() => response({message: {messageId: 'old-source-message', body: 'old', deliveryState: 'unknown'}})) : undefined})
  await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'old')
  h.submit('发送消息'); h.input('发送身份', 'b'); await h.settle()
  pending.resolve(); await h.settle()
  assert.doesNotMatch(h.text(), /old-source-message/)
  assert.equal(h.control('发送身份').props.value, 'b')
})

test('late root result cannot overwrite the newly selected workspace', async t => {
  const pending = deferred()
  const h = harness(t, {intercept: async (input, {response}) => input?.action === 'session-root-ensure' ? pending.promise.then(() => response({operation: {state: 'created', sessionId: 'old-workspace-root'}})) : undefined})
  await h.settle(); h.input('已有普通会话 ID', 'old-root'); h.submit('核对并复用（不创建）')
  await h.switchWorkspace('wb'); pending.resolve(); await h.settle()
  assert.doesNotMatch(h.text(), /old-workspace-root/)
  assert.match(h.text(), /工作区：B/)
})

test('binding refresh invalidates changed source and stale target cannot send', async t => {
  const h = harness(t); await h.settle()
  h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'draft')
  const changedTarget = h.getBindings(); changedTarget[1].revision++
  h.setBindings(changedTarget); h.click('刷新持久绑定'); await h.settle()
  assert.ok(h.button('发送消息').props.disabled)
  assert.match(h.text(), /目标绑定已变化/)
  const changedSource = h.getBindings(); changedSource[0].sessionId = 'new-source'
  h.setBindings(changedSource); h.click('刷新持久绑定'); await h.settle()
  assert.equal(h.control('发送身份').props.value, '')
  assert.equal(h.control('消息正文').props.value, '')
  assert.equal(h.action('command-message-send').length, 0)
})

test('missing create/tools does not block existing roots or independently available message reads', async t => {
  const h = harness(t, {caps: {...caps, roots: {...caps.roots, create: false}}}); await h.settle()
  h.click('新建普通会话'); h.select('提供商', 'provider-a'); h.select('模型', 'model-a'); h.check('后台修改全局默认模型', true)
  assert.ok(h.button('创建并选择明确模型').props.disabled)
  h.click('核对已有会话'); h.input('已有普通会话 ID', 'r')
  assert.equal(h.button('核对并复用（不创建）').props.disabled, false)
  h.input('发送身份', 'a'); await h.settle()
  assert.equal(h.action('command-message-inspect').length, 1)
})

test('failed message read after unknown send keeps the uncertain draft blocked', async t => {
  let failRead = false
  const h = harness(t, {intercept: async (input, {response}) => {
    if (input?.action === 'command-message-send') { failRead = true; throw Error('network lost') }
    if (failRead && input?.action === 'command-message-inspect') return response({code: 'HOST_UNAVAILABLE', message: 'read unavailable'}, 503)
  }})
  await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'uncertain')
  h.submit('发送消息'); await h.settle(); h.click('读取消息记录'); await h.settle()
  assert.ok(h.button('发送消息').props.disabled)
  assert.match(h.text(), /本次发送结果未知/)
  assert.equal(h.action('command-message-send').length, 1)
})

test('explicit message rejection preserves editable draft and reports the typed error', async t => {
  const h = harness(t, {intercept: async (input, {response}) => input?.action === 'command-message-send' ? response({code: 'BINDING_STALE', message: 'target changed'}, 409) : undefined})
  await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'draft')
  h.submit('发送消息'); await h.settle()
  assert.match(h.text(), /BINDING_STALE/)
  assert.equal(h.control('消息正文').props.disabled, false)
  assert.equal(h.control('消息正文').props.value, 'draft')
  assert.doesNotMatch(h.text(), /本次发送结果未知/)
  assert.equal(h.action('command-message-send').length, 1)
})

test('model selection failure retains the created ID and displays model-required and original error', async t => {
  const h = harness(t, {intercept: async (input, {response}) => input?.action === 'session-root-ensure' ? response({operation: {state: 'created', sessionId: 'retained-id', modelState: 'model-required', error: {code: 'MODEL_SELECTION_FAILED'}}}) : undefined})
  await h.settle(); h.click('新建普通会话'); h.select('提供商', 'provider-a'); h.select('模型', 'model-a'); h.check('后台修改全局默认模型', true)
  h.submit('创建并选择明确模型'); await h.settle()
  assert.match(h.text(), /retained-id/); assert.match(h.text(), /model-required/); assert.match(h.text(), /MODEL_SELECTION_FAILED/)
  h.click('核对已有会话')
  assert.equal(h.control('已有普通会话 ID').props.value, 'retained-id')
  assert.equal(h.action('session-root-ensure').length, 1)
})

test('changing explicit model invalidates prior side-effect acknowledgement', async t => {
  const h = harness(t); await h.settle(); h.click('新建普通会话'); h.select('提供商', 'provider-a'); h.select('模型', 'model-a')
  h.check('后台修改全局默认模型', true)
  assert.equal(h.button('创建并选择明确模型').props.disabled, false)
  h.input('模型', 'different')
  assert.equal(h.button('创建并选择明确模型').props.disabled, true)
})

test('CAS rejection refreshes binding revision and needs a new explicit bind acknowledgement', async t => {
  let first = true
  const h = harness(t, {intercept: async (input, {bindings, response}) => {
    if (input?.action === 'session-root-bind' && first) { first = false; bindings[0].revision = 2; return response({code: 'BINDING_STALE', message: 'binding changed'}, 409) }
  }})
  await h.settle(); h.input('已有普通会话 ID', 'new-overall'); h.submit('核对并复用（不创建）'); await h.settle()
  h.input('绑定角色', 'overall-commander'); h.check('已核对候选会话', true); h.submit('保存角色绑定'); await h.settle()
  assert.match(h.text(), /BINDING_STALE/)
  assert.ok(h.button('保存角色绑定').props.disabled)
  h.check('已核对候选会话', true); h.submit('保存角色绑定'); await h.settle()
  const calls = h.action('session-root-bind')
  assert.equal(calls[0].input.expectedRevision, 1); assert.equal(calls[1].input.expectedRevision, 2)
  assert.notEqual(calls[0].input.operationId, calls[1].input.operationId)
})

test('late message read from old source cannot overwrite the new source inbox', async t => {
  const pending = deferred()
  const h = harness(t, {intercept: async (input, {response}) => {
    if (input?.action === 'command-message-inspect' && input.sourceBindingId === 'a') return pending.promise.then(() => response({items: [{messageId: 'private-old-source', body: 'old private text'}]}))
  }})
  await h.settle(); h.input('发送身份', 'a'); await h.settle()
  h.input('发送身份', 'b'); await h.settle(); pending.resolve(); await h.settle()
  assert.doesNotMatch(h.text(), /private-old-source|old private text/)
})

test('capability detection errors have a working read-only retry', async t => {
  let fail = true
  const h = harness(t, {intercept: async input => { if (!input && fail) throw Error('offline') }})
  await h.settle(); assert.match(h.text(), /offline/)
  fail = false; h.click('重新检测服务'); await h.settle()
  assert.equal(h.action('session-root-inspect').length, 1)
  assert.equal(h.action('session-root-ensure').length, 0)
  assert.equal(h.action('command-message-send').length, 0)
})

test('legacy message without actor is labelled unknown rather than authenticated tool identity', async t => {
  const h = harness(t, {intercept: async (input, {response}) => input?.action === 'command-message-inspect' ? response({items: [{messageId: 'legacy', senderSessionId: 'sa', recipientSessionId: 'sb', body: 'old', deliveryState: 'unknown', executionState: 'unknown', responseState: 'pending'}]}) : undefined})
  await h.settle(); h.input('发送身份', 'a'); await h.settle()
  assert.match(h.text(), /来源类型：未知（历史来源未标注）/)
  assert.doesNotMatch(h.text(), /来源类型：会话工具/)
})

const messageJournalKey = 'dsh-agent-team.collaboration.messages.v1'
const journal = storage => JSON.parse(storage.get(messageJournalKey) || '{"version":1,"records":{}}').records

test('two deliberate identical successful submissions have distinct IDs and two deliveries; in-flight double clicks stay one', async t => {
  const h = harness(t); await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b')
  h.input('消息正文', '请汇报进展'); h.submit('发送消息', true); await h.settle()
  assert.equal(h.action('command-message-send').length, 1)
  assert.equal(Object.keys(journal(h.storage)).length, 0)
  h.input('消息正文', '请汇报进展'); h.submit('发送消息', true); await h.settle()
  const sent = h.action('command-message-send')
  assert.equal(sent.length, 2)
  assert.notEqual(sent[0].input.requestId, sent[1].input.requestId)
  assert.equal(h.messages.length, 2, 'idempotent fake backend must actually deliver two independent submissions')
})

test('two deliberate identical successful replies have distinct IDs and preserve the same reply association', async t => {
  const h = harness(t); await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'report')
  h.submit('发送消息'); await h.settle(); h.input('发送身份', 'b'); await h.settle()
  for (let i = 0; i < 2; i++) { h.click('关联回复'); h.input('消息正文', 'same reply'); h.submit('发送关联回复', true); await h.settle() }
  const replies = h.action('command-message-reply')
  assert.equal(replies.length, 2); assert.notEqual(replies[0].input.requestId, replies[1].input.requestId)
  assert.equal(replies[0].input.replyToMessageId, replies[1].input.replyToMessageId)
  assert.equal(h.messages.length, 3)
})

test('receipt lost after commit persists full identity before POST, remount only reads the original request and retires after proof', async t => {
  const storage = new Map(), messages = []
  const h = harness(t, {storage, messages, loseReceiptAfterCommit: () => true, intercept: async input => {
    if (input?.action === 'command-message-send') {
      const handle = journal(storage).a
      assert.equal(handle.requestId, input.requestId, 'handle must be durable before POST')
      assert.equal(handle.payload.body, input.body); assert.equal(handle.target.revision, input.expectedRevision)
      assert.equal(handle.source.sessionId, 'sa'); assert.equal(handle.target.sessionId, 'sb')
    }
  }})
  await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'uncertain')
  h.submit('发送消息'); await h.settle()
  const original = h.action('command-message-send')[0].input.requestId
  assert.equal(messages.length, 1); assert.equal(journal(storage).a.requestId, original)
  h.unmount()
  const gate = deferred()
  const next = harness(t, {storage, messages, intercept: async (input, {response}) => input?.action === 'command-message-inspect' ? gate.promise.then(() => response({items: messages})) : undefined})
  await next.settle(); next.input('发送身份', 'a'); await next.settle()
  assert.equal(next.control('消息正文').props.value, 'uncertain')
  assert.ok(next.button('发送消息').props.disabled)
  assert.match(next.text(), new RegExp(original))
  assert.equal(next.action('command-message-send').length, 0)
  assert.equal(journal(storage).a.requestId, original)
  gate.resolve(); await next.settle()
  assert.equal(Object.keys(journal(storage)).length, 0, 'matching accepted evidence may retire the handle')
  assert.equal(next.action('command-message-send').length, 0, 'read recovery must not post')
  next.input('消息正文', 'uncertain'); next.submit('发送消息'); await next.settle()
  assert.notEqual(next.action('command-message-send')[0].input.requestId, original)
  assert.equal(messages.length, 2)
})

test('unknown receipt remains durable across source and workspace changes, including selecting the same source elsewhere', async t => {
  const h = harness(t, {deliveryState: 'unknown'}); await h.settle(); h.input('发送身份', 'a'); await h.settle()
  h.input('接收对象', 'b'); h.input('消息正文', 'still uncertain'); h.submit('发送消息'); await h.settle()
  const original = h.action('command-message-send')[0].input.requestId
  h.input('发送身份', 'b'); await h.settle(); h.input('发送身份', 'a'); await h.settle()
  assert.ok(h.button('发送消息').props.disabled); assert.equal(journal(h.storage).a.requestId, original)
  await h.switchWorkspace('wb'); h.input('发送身份', 'a'); await h.settle()
  assert.ok(h.button('发送消息').props.disabled); assert.match(h.text(), new RegExp(original))
  await h.switchWorkspace('wa'); h.input('发送身份', 'a'); await h.settle()
  assert.ok(h.button('发送消息').props.disabled); assert.equal(h.action('command-message-send').length, 1)
  h.click('查证原请求投递'); await h.settle()
  assert.equal(Object.keys(journal(h.storage)).length, 0)
  assert.equal(h.action('command-message-send').length, 1)
})

test('missing receipt beyond inspect window remains unresolved on remount with no fresh-ID dispatch', async t => {
  const storage = new Map()
  const h = harness(t, {storage, intercept: async input => { if (input?.action === 'command-message-send') throw Error('no receipt') }})
  await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'uncertain'); h.submit('发送消息'); await h.settle()
  const original = journal(storage).a.requestId
  h.unmount()
  const next = harness(t, {storage}); await next.settle(); next.input('发送身份', 'a'); await next.settle(); next.click('读取消息记录'); await next.settle()
  assert.equal(journal(storage).a.requestId, original)
  assert.ok(next.button('发送消息').props.disabled)
  assert.match(next.text(), /查不到记录时仍保持未知/)
  assert.equal(next.action('command-message-send').length, 0)
})

test('persistent journal write failure stops before POST and reports recovery action', async t => {
  let fail = true
  const h = harness(t, {failStorageWrite: key => fail && key === messageJournalKey})
  await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'no unjournaled dispatch')
  h.submit('发送消息'); await h.settle()
  assert.equal(h.action('command-message-send').length, 0)
  assert.ok(h.button('发送消息').props.disabled)
  assert.match(h.text(), /持久发送记录不可用/)
  fail = false; h.click('重新检测服务'); await h.settle(); h.submit('发送消息'); await h.settle()
  assert.equal(h.action('command-message-send').length, 1)
})

test('accepted receipt with failed local retirement stays blocked until read proof can safely clear the handle', async t => {
  let failRetire = true
  const h = harness(t, {failStorageWrite: (key, value) => failRetire && key === messageJournalKey && Object.keys(JSON.parse(value).records).length === 0})
  await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'accepted remotely')
  h.submit('发送消息'); await h.settle()
  assert.equal(h.messages[0].deliveryState, 'accepted')
  assert.ok(journal(h.storage).a); assert.ok(h.button('发送消息').props.disabled)
  failRetire = false; h.click('读取消息记录'); await h.settle()
  assert.equal(Object.keys(journal(h.storage)).length, 0)
  assert.equal(h.action('command-message-send').length, 1)
})

test('corrupt persisted message handles are retained and disable new sends rather than guessing no request exists', async t => {
  const storage = new Map([[messageJournalKey, '{broken']])
  const h = harness(t, {storage}); await h.settle(); h.input('发送身份', 'a'); await h.settle(); h.input('接收对象', 'b'); h.input('消息正文', 'blocked')
  assert.ok(h.button('发送消息').props.disabled)
  assert.equal(storage.get(messageJournalKey), '{broken')
  assert.equal(h.action('command-message-send').length, 0)
})

test('a second deliberate identical root creation follows successful binding; double click stays one', async t => {
  const h = harness(t); await h.settle(); h.click('新建普通会话'); h.select('提供商', 'provider-a'); h.select('模型', 'model-a'); h.check('后台修改全局默认模型', true)
  h.submit('创建并选择明确模型', true); await h.settle()
  assert.equal(h.action('session-root-ensure').length, 1); assert.equal(h.createdRoots.length, 1)
  assert.equal(h.button('创建并选择明确模型').props.disabled,true)
  h.check('已核对候选会话',true);h.submit('保存角色绑定');await h.settle()
  h.click('新建普通会话');h.select('提供商','provider-a');h.select('模型','model-a');h.check('后台修改全局默认模型',true)
  h.submit('创建并选择明确模型', true); await h.settle()
  const calls = h.action('session-root-ensure')
  assert.equal(calls.length, 2); assert.notEqual(calls[0].input.operationId, calls[1].input.operationId)
  assert.deepEqual(h.createdRoots, ['created-session-1', 'created-session-2'])
})

test('unknown root creation restores its persistent ID and only queries before another deliberate new creation', async t => {
  const storage = new Map(), operations = new Map(), createdRoots = []
  const h = harness(t, {storage, operations, createdRoots, loseRootReceiptAfterCommit: () => true})
  await h.settle(); h.click('新建普通会话'); h.select('提供商', 'provider-a'); h.select('模型', 'model-a'); h.check('后台修改全局默认模型', true)
  h.submit('创建并选择明确模型'); await h.settle()
  const original = h.action('session-root-ensure')[0].input.operationId
  assert.ok(h.button('创建并选择明确模型').props.disabled); h.unmount()
  const next = harness(t, {storage, operations, createdRoots}); await next.settle()
  assert.equal(next.action('session-root-ensure').length, 0)
  next.click('查证会话操作'); await next.settle()
  assert.ok(next.action('session-root-inspect').some(call => call.input.operationId === original))
  assert.equal(createdRoots.length, 1)
  assert.equal(next.button('新建普通会话').props.disabled,true)
  next.check('已核对候选会话',true);next.submit('保存角色绑定');await next.settle()
  next.click('新建普通会话'); next.select('提供商', 'provider-a'); next.select('模型', 'model-a'); next.check('后台修改全局默认模型', true)
  next.submit('创建并选择明确模型'); await next.settle()
  assert.notEqual(next.action('session-root-ensure')[0].input.operationId, original)
  assert.equal(createdRoots.length, 2)
})

test('root operation journal write failure prevents untracked creation before POST', async t => {
  const h = harness(t, {failStorageWrite: key => key.startsWith('dsh-agent-team.collaboration.v1:')})
  await h.settle(); h.click('新建普通会话'); h.select('提供商', 'provider-a'); h.select('模型', 'model-a'); h.check('后台修改全局默认模型', true)
  h.submit('创建并选择明确模型'); await h.settle()
  assert.equal(h.action('session-root-ensure').length, 0); assert.equal(h.createdRoots.length, 0)
  assert.match(h.text(), /操作恢复记录无法安全保存/)
})

test('created candidate and original receipt survive failed bind, forced resubmission and refresh',async t=>{
  const storage=new Map(),operations=new Map(),createdRoots=[]
  const h=harness(t,{storage,operations,createdRoots,intercept:async(input,{response})=>input?.action==='session-root-bind'?response({code:'BINDING_STALE',message:'changed',currentRevision:1},409):null})
  await h.settle();h.click('新建普通会话');h.select('提供商','provider-a');h.select('模型','model-a');h.check('后台修改全局默认模型',true)
  h.submit('创建并选择明确模型',true);await h.settle()
  const original=JSON.parse(storage.get('dsh-agent-team.collaboration.v1:wa')).ensure
  h.check('已核对候选会话',true);h.submit('保存角色绑定');await h.settle()
  assert.equal(h.button('创建并选择明确模型').props.disabled,true);assert.equal(h.button('新建普通会话').props.disabled,true)
  const form=nodes(h.tree).find(row=>row.type==='form'&&nodes(row).includes(h.button('创建并选择明确模型')))
  form.props.onSubmit({preventDefault(){}});await h.settle()
  assert.equal(h.action('session-root-ensure').length,1);assert.deepEqual(JSON.parse(storage.get('dsh-agent-team.collaboration.v1:wa')).ensure,original)
  assert.match(h.text(),/已有创建成功的会话待绑定/)
  h.unmount();const restored=harness(t,{storage,operations,createdRoots});await restored.settle()
  assert.equal(restored.button('新建普通会话').props.disabled,true)
  assert.match(restored.text(),new RegExp(original.operation.sessionId));assert.equal(createdRoots.length,1)
})

test('unknown binding survives remount and only original-ID inspection unlocks a second creation',async t=>{
  const storage=new Map(),operations=new Map(),createdRoots=[]
  const h=harness(t,{storage,operations,createdRoots,intercept:async(input,{operations})=>{
    if(input?.action==='session-root-bind'){
      operations.set(input.operationId,{state:'created',binding:{bindingId:'committed',sessionId:input.sessionId,workspaceId:input.workspaceId,slot:input.slot,revision:1}})
      throw Error('bind receipt lost after commit')
    }
  }})
  await h.settle();h.click('新建普通会话');h.select('提供商','provider-a');h.select('模型','model-a');h.check('后台修改全局默认模型',true)
  h.submit('创建并选择明确模型');await h.settle();h.check('已核对候选会话',true);h.submit('保存角色绑定');await h.settle()
  const originalBind=h.action('session-root-bind')[0].input.operationId
  const saved=JSON.parse(storage.get('dsh-agent-team.collaboration.v1:wa')).ensure
  assert.equal(h.button('新建普通会话').props.disabled,true)
  h.unmount();const restored=harness(t,{storage,operations,createdRoots});await restored.settle()
  assert.equal(restored.button('新建普通会话').props.disabled,true);assert.equal(restored.action('session-root-ensure').length,0)
  restored.click('查证绑定操作');await restored.settle()
  assert.ok(restored.action('session-root-inspect').some(call=>call.input.operationId===originalBind))
  assert.deepEqual(JSON.parse(storage.get('dsh-agent-team.collaboration.v1:wa')).ensure,saved)
  assert.equal(restored.button('新建普通会话').props.disabled,false);assert.equal(createdRoots.length,1)
})

test('model repair can verify only the retained candidate and preserves the original creation receipt',async t=>{
  const h=harness(t);await h.settle();h.click('新建普通会话');h.select('提供商','provider-a');h.select('模型','model-a');h.check('后台修改全局默认模型',true)
  h.submit('创建并选择明确模型');await h.settle()
  const original=JSON.parse(h.storage.get('dsh-agent-team.collaboration.v1:wa')).ensure
  h.click('核对已有会话');h.input('已有普通会话 ID','different-root')
  assert.equal(h.button('核对并复用（不创建）').props.disabled,true)
  const form=nodes(h.tree).find(row=>row.type==='form'&&nodes(row).includes(h.button('核对并复用（不创建）')))
  form.props.onSubmit({preventDefault(){}});await h.settle();assert.equal(h.action('session-root-ensure').length,1)
  h.input('已有普通会话 ID',original.operation.sessionId);h.submit('核对并复用（不创建）');await h.settle()
  const repaired=JSON.parse(h.storage.get('dsh-agent-team.collaboration.v1:wa')).ensure
  assert.deepEqual(repaired.creationReceipt,original);assert.equal(h.createdRoots.length,1);assert.equal(h.button('新建普通会话').props.disabled,true)
})

test('model UI unknown existing model can bind while messaging remains unavailable', async t => {
  const h=harness(t,{intercept:async(input,{response})=>input?.action==='session-root-ensure'
    ?response({operation:{state:'created',sessionId:input.sessionId,modelState:'model-required'}}):null})
  await h.settle();h.input('已有普通会话 ID','existing-unknown');h.submit('核对并复用（不创建）');await h.settle()
  h.check('已核对候选会话',true)
  assert.equal(h.button('保存角色绑定').props.disabled,false)
  assert.match(h.text(),/仍可绑定，暂不可发送/)
  assert.equal(h.button('发送消息').props.disabled,true)
  assert.throws(()=>h.button('选择模型修复原会话'))
  h.click('模型重核（不选模）');await h.settle()
  assert.equal(h.action('session-root-model-check').length,1)
  assert.equal(h.action('session-root-model-repair').length,0)
  assert.equal(h.action('session-root-ensure').length,1)
})

async function failedModelCandidate(t,options={}) {
  const h=harness(t,{...options,intercept:async(input,context)=>{
    if(input?.action==='session-root-ensure') {
      const operation={state:'created',sessionId:'original-created',modelState:'model-required',error:{code:'MODEL_SELECTION_FAILED'}}
      context.operations.set(input.operationId,operation)
      return context.response({operation,sessionId:operation.sessionId})
    }
    return options.intercept?.(input,context)
  }})
  await h.settle();h.click('新建普通会话');h.select('提供商','provider-a');h.select('模型','model-a');h.check('我明确选择此模型',true)
  h.submit('创建并选择明确模型');await h.settle()
  return h
}

test('model UI recheck has no selection side effect and explicit repair never ensures or creates again',async t=>{
  const h=await failedModelCandidate(t)
  assert.equal(h.button('选择模型修复原会话').props.disabled,true,'check is mandatory before repair')
  const original=JSON.parse(h.storage.get('dsh-agent-team.collaboration.v1:wa')).ensure
  h.click('模型重核（不选模）');await h.settle()
  assert.deepEqual(h.action('session-root-model-check')[0].input,{contractVersion:1,action:'session-root-model-check',workspaceId:'wa',sessionId:'original-created'})
  assert.equal(h.action('session-root-model-repair').length,0)
  assert.equal(h.action('session-root-ensure').length,1)
  h.check('我明确选择此模型',true);h.click('选择模型修复原会话');await h.settle()
  const repaired=h.action('session-root-model-repair')
  assert.equal(repaired.length,1);assert.equal(repaired[0].input.sessionId,'original-created')
  assert.deepEqual(repaired[0].input.selection,{provider:'provider-a',model:'model-a',reasoningEffort:'low'})
  assert.equal(h.action('session-root-ensure').length,1)
  assert.match(h.text(),/原会话模型修复成功/)
  assert.equal(h.button('新建普通会话').props.disabled,true)
  const persisted=JSON.parse(h.storage.get('dsh-agent-team.collaboration.v1:wa'))
  assert.deepEqual(persisted.ensure,original);assert.equal(persisted.repair.operationId,repaired[0].input.operationId)
})

test('model UI unknown repair persists original request and repeated click or remount never replays selection',async t=>{
  const storage=new Map(),operations=new Map()
  const h=await failedModelCandidate(t,{storage,operations,intercept:async(input,{response})=>{
    if(input?.action==='session-root-model-repair') return response({operation:{state:'unknown',sessionId:input.sessionId,modelState:'model-required'},sessionId:input.sessionId,replayed:false})
  }})
  h.click('模型重核（不选模）');await h.settle();h.check('我明确选择此模型',true)
  const staleClick=h.button('选择模型修复原会话').props.onClick
  staleClick();staleClick();h.render();await h.settle()
  const original=h.action('session-root-model-repair')[0].input.operationId
  operations.set(original,{state:'unknown',sessionId:'original-created',modelState:'model-required'})
  staleClick();await h.settle()
  assert.equal(h.action('session-root-model-repair').length,1)
  assert.equal(h.button('选择模型修复原会话').props.disabled,true)
  assert.match(h.text(),new RegExp(original))
  h.unmount();const next=harness(t,{storage,operations});await next.settle()
  assert.equal(next.action('session-root-model-repair').length,0)
  assert.equal(next.button('新建普通会话').props.disabled,true)
  next.click('模型重核（不选模）');await next.settle()
  assert.ok(next.action('session-root-inspect').some(row=>row.input.operationId===original))
  assert.equal(next.action('session-root-model-repair').length,0)
  assert.equal(JSON.parse(storage.get('dsh-agent-team.collaboration.v1:wa')).repair.operationId,original)
})

test('model UI repair journal is durable before POST and storage failure prevents untracked repair',async t=>{
  let deny=false
  const h=await failedModelCandidate(t,{failStorageWrite:(key,value)=>deny&&key==='dsh-agent-team.collaboration.v1:wa'&&!!JSON.parse(value).repair})
  h.click('模型重核（不选模）');await h.settle();h.check('我明确选择此模型',true);deny=true
  h.click('选择模型修复原会话');await h.settle()
  assert.equal(h.action('session-root-model-repair').length,0)
  assert.match(h.text(),/操作恢复记录无法安全保存/)
})

test('model UI lost repair receipt retains durable payload and only original-ID checks recover',async t=>{
  const h=await failedModelCandidate(t,{intercept:async(input,{operations})=>{
    if(input?.action==='session-root-model-repair') {
      const stored=JSON.parse(h.storage.get('dsh-agent-team.collaboration.v1:wa')).repair
      assert.equal(stored.operationId,input.operationId)
      assert.deepEqual(stored.input.selection,input.selection)
      operations.set(input.operationId,{state:'created',sessionId:input.sessionId,modelState:'ready'})
      throw Error('repair receipt lost')
    }
  }})
  h.click('模型重核（不选模）');await h.settle();h.check('我明确选择此模型',true);h.click('选择模型修复原会话');await h.settle()
  const original=h.action('session-root-model-repair')[0].input.operationId
  assert.equal(h.button('选择模型修复原会话').props.disabled,true)
  h.click('模型重核（不选模）');await h.settle()
  assert.ok(h.action('session-root-inspect').some(row=>row.input.operationId===original))
  assert.equal(h.action('session-root-model-repair').length,1)
  assert.equal(h.action('session-root-ensure').length,1)
})

test('model UI catalog works in an authorized workspace with no bound sessions',async t=>{
  const h=harness(t,{intercept:async(input,{response})=>input?.action==='session-root-inspect'&&!input.operationId
    ?response({bindings:[],slotRevisions:{'overall-commander:*':0,'project-commander:wa':0}}):null})
  await h.settle();h.click('新建普通会话')
  assert.equal(h.action('model-catalog')[0].input.workspaceId,'wa')
  assert.deepEqual(h.options('提供商'),['','provider-a','provider-b'])
})

test('model UI late check and repair responses cannot overwrite a switched workspace',async t=>{
  for(const action of ['session-root-model-check','session-root-model-repair']) {
    const gate=deferred();let hold=false
    const h=await failedModelCandidate(t,{intercept:async(input,{response})=>{
      if(hold&&input?.action===action)return gate.promise.then(()=>response(action==='session-root-model-check'
        ?{workspaceId:'wa',sessionId:'original-created',modelState:'ready',selection:{provider:'old-provider',model:'old-model'},changesHostDefault:false}
        :{operation:{state:'created',sessionId:'old-repaired-session',modelState:'ready'},sessionId:'old-repaired-session'}))
    }})
    if(action==='session-root-model-repair'){h.click('模型重核（不选模）');await h.settle();h.check('我明确选择此模型',true)}
    hold=true;h.click(action==='session-root-model-check'?'模型重核（不选模）':'选择模型修复原会话')
    await h.switchWorkspace('wb');gate.resolve();await h.settle()
    assert.doesNotMatch(h.text(),/old-provider|old-repaired-session|模型重核就绪|原会话模型修复成功/)
    assert.match(h.text(),/工作区：B/)
    assert.equal(storageRepair(h.storage,'wb'),undefined)
  }
})
const storageRepair=(storage,id)=>JSON.parse(storage.get(`dsh-agent-team.collaboration.v1:${id}`)||'{}').repair

// --- A2 shell, election and catalog-driven selects ---------------------------
test('tools live in one wide modal with three tabs and the cockpit is the default surface', async t => {
  const h = harness(t); await h.settle()
  assert.ok(!nodes(h.panelTree).some(row => row.props?.className === 'atw-rail-item'))
  const tools = nodes(h.panelTree).find(row => row.type === 'section' && row.props?.['aria-label'] === '工具')
  assert.ok(tools, 'tools modal section')
  const tabs = nodes(tools).filter(row => row.type === 'button' && row.props?.className === 'atw-tab')
  assert.deepEqual(tabs.map(row => row.props.key), ['p0', 'model', 'collaboration'])
  assert.equal(tabs.filter(row => row.props['aria-selected']).length, 1)
  assert.match(text(h.panelTree), /会话协作/)
  const mgr = nodes(h.panelTree).find(row => row.type?.name === 'Manager')
  assert.ok(mgr, 'cockpit manager mounted by default')
  const mgrTree = mgr.type(mgr.props)
  for (const label of ['待你决定', '团队实时板', '最近结局']) assert.match(text(mgrTree), new RegExp(label))
})

test('provider select offers only catalog groups and resets the model below it', async t => {
  const h = harness(t); await h.settle()
  h.click('新建普通会话')
  assert.deepEqual(h.options('提供商'), ['', 'provider-a', 'provider-b'])
  // No model is offered until a provider narrows the catalog.
  assert.deepEqual(h.options('模型'), [''])
  assert.deepEqual(h.optionLabels('模型'), ['请先选择提供商'])
  h.select('提供商', 'provider-a')
  assert.deepEqual(h.options('模型'), ['', 'model-a', 'model-a2'])
  assert.deepEqual(h.optionLabels('模型'), ['请选择模型', 'Model A', 'Model A2'])
  h.select('模型', 'model-a2')
  h.select('提供商', 'provider-b')
  // Switching provider must drop the model chosen under the previous provider.
  assert.equal(h.control('模型').props.value, '')
  assert.deepEqual(h.options('模型'), ['', 'model-b'])
})

test('model carries its declared default effort and a model without efforts hides the effort select', async t => {
  const h = harness(t); await h.settle()
  h.click('新建普通会话'); h.select('提供商', 'provider-a')
  h.select('模型', 'model-a')
  assert.equal(h.control('推理强度（可选）').props.value, 'low')
  assert.deepEqual(h.options('推理强度（可选）'), ['', 'low', 'high'])
  h.select('模型', 'model-a2')
  // model-a2 declares no efforts, so the control disappears entirely.
  assert.throws(() => h.control('推理强度（可选）'), /control: 推理强度/)
})

test('catalog failure blocks creation instead of silently falling back to typing', async t => {
  const h = harness(t, {caps: {...caps, model: {...caps.model, catalog: false}}}); await h.settle()
  h.click('新建普通会话')
  assert.match(h.text(), /宿主未提供模型目录/)
  assert.ok(h.select ? true : true)
  assert.deepEqual(h.optionLabels('提供商'), ['目录不可用'])
  assert.ok(h.button('创建并选择明确模型').props.disabled)
})

test('cockpit container adapts only the content grid without changing the host shell', async t => {
  const h = harness(t); await h.settle()
  // Read the stylesheet straight from the source the panel renders, so the test
  // cannot pass on a stale or partial tree.
  const css = [CSS_SOURCE, SHELL_CSS_SOURCE, COCKPIT_CSS_SOURCE].filter(Boolean).join('\n')
  assert.ok(css.length > 0, 'stylesheet should be readable from the bundle source')
  // Container sizing is restricted to a named inner layout boundary.
  // The host shell must never acquire layout/display/height overrides.
  const queries=[...css.matchAll(/@container ([^{]+)\{([\s\S]*?)(?=\n|$)/g)]
  assert.ok(queries.length>0)
  assert.ok(queries.every(([,condition])=>/^(?:cockpit-layout|collaboration)\s/.test(condition.trim())))
  for(const [, ,rules] of queries)assert.doesNotMatch(rules, /(?:^|})\s*\.(?:atw|atw-cockpit-root|atw-cockpit-wrap)\s*\{/)
  assert.match(css,/container:cockpit-layout \/ inline-size/)
  assert.match(css, /@media \(max-width:1100px\)/)
  // Drill-downs are centered wide modals, not a rail or a narrow drawer.
  assert.match(css, /\.atw-modal-overlay\{/)
  assert.doesNotMatch(css, /\.atw-rail\{/)
  // A stray backtick inside the stylesheet would terminate the template literal
  // early and break the whole panel, so assert the sheets are well-formed text.
  assert.ok(!css.includes('`'), 'stylesheet must not contain a backtick')
})

// --- opening a real conversation from the control plane ----------------------
test('a bound session hands off to the panel conversation opener through uiWorkspace',async t=>{
  const opened=[]
  const h=harness(t,{uiWorkspace:{openSession:id=>opened.push(id)}})
  await h.settle()
  // Bindings render an explicit door to the real chat: without it a row is a dead end.
  const row=nodes(h.tree).find(node=>node.type==='button'&&text(node)==='打开对话')
  assert.ok(row,'bound rows should offer 打开对话')
  assert.ok(!row.props.disabled)
  await row.props.onClick(); h.render()
  // openSession takes the real SESSION id, not the binding id.
  assert.deepEqual(opened,['sa'])
})

test('the role-binding completion action also uses the panel conversation handoff',async t=>{
  const opened=[]
  const h=harness(t,{uiWorkspace:{openSession:id=>opened.push(id)}})
  await h.settle()
  h.input('已有普通会话 ID','new-root')
  h.submit('核对并复用（不创建）');await h.settle()
  h.check('已核对候选会话',true)
  h.submit('保存角色绑定');await h.settle()
  const button=nodes(h.tree).find(node=>node.type==='button'&&text(node)==='打开此会话对话')
  assert.ok(button,'a valid binding completion should offer the same session handoff')
  await button.props.onClick();h.render()
  assert.deepEqual(opened,['new-root'])
})

test('opening is blocked with a clear reason when the host has no openSession',async t=>{
  const h=harness(t,{uiWorkspace:null})
  await h.settle()
  const row=nodes(h.tree).find(node=>node.type==='button'&&text(node)==='打开对话')
  assert.ok(row)
  // The control stays visible but disabled, and the panel explains why rather
  // than silently doing nothing when clicked.
  assert.ok(row.props.disabled)
  assert.match(h.text(),/宿主未提供 openSession/)
})

test('a failing openSession surfaces an error instead of swallowing it',async t=>{
  const h=harness(t,{uiWorkspace:{openSession:()=>{throw new Error('shell busy')}}})
  await h.settle()
  const row=nodes(h.tree).find(node=>node.type==='button'&&text(node)==='打开对话')
  await row.props.onClick(); h.render()
  assert.match(h.text(),/打开对话失败/)
  assert.match(h.text(),/shell busy/)
})

test('an async host refusal is surfaced by the conversation handoff',async t=>{
  const h=harness(t,{uiWorkspace:{openSession:async()=>{await Promise.resolve();throw new Error('navigation refused')}}})
  await h.settle()
  const row=nodes(h.tree).find(node=>node.type==='button'&&text(node)==='打开对话')
  await row.props.onClick();h.render()
  assert.match(h.text(),/打开对话失败：navigation refused/)
})

// --- stylesheet must not depend on our root element surviving ----------------
test('styles are injected into document head so a dropped root cannot erase them', async t => {
  // The host mounts this subtree inside its own frame and has been observed to
  // discard our root <div>. When the <style> tags lived inside that div the whole
  // stylesheet vanished with it, which is why the panel rendered unstyled.
  const created = []
  const doc = {
    head: {
      appendChild: node => { created.push(node); node.isConnected = true },
    },
    getElementById: id => created.find(node => node.id === id && node.isConnected) || null,
    createElement: tag => ({ tag, id: '', textContent: '' }),
  }
  const h = harness(t, {document: doc})
  await h.settle()
  const injected = created.filter(node => node.tag === 'style')
  assert.ok(injected.length >= 1, 'a style element should be appended to head')
  const combined = injected.map(node => node.textContent).join('\n')
  assert.match(combined, /\.atw-modal-overlay\{/)
  // The modal rule must be flat: a descendant selector would depend on the root.
  assert.doesNotMatch(combined, /\.atw \.atw-modal-overlay\{/)
})


test('message selectors group a large roster and search known names without losing explicit selection', async t => {
  const h = harness(t); await h.settle()
  h.props.roots = [{id: 'sa', title: '同名指挥'}, {id: 'sb', title: '同名指挥'}]
  h.setBindings([...h.getBindings(), ...Array.from({length: 26}, (_, i) => ({bindingId: 'extra-' + i, workspaceId: 'wb', slot: 'project-commander', sessionId: 'extra-session-' + i, revision: 1, modelState: 'ready'}))])
  h.click('刷新持久绑定'); await h.settle()
  assert.equal(h.options('发送身份').length, 29)
  assert.ok(nodes(h.control('发送身份')).some(node => node.type === 'optgroup' && node.props.label.includes('总指挥')))
  h.select('发送身份', 'a'); await h.settle()
  h.input('搜索发送身份', '同名指挥')
  assert.deepEqual(h.options('发送身份'), ['', 'a', 'b'])
  h.input('搜索发送身份', 'nothing matches')
  assert.equal(h.control('发送身份').props.value, 'a')
  assert.deepEqual(h.options('发送身份'), ['', 'a'])
  assert.match(h.text(), /当前选择不匹配搜索，仍保留原对象/)
  assert.match(h.text(), /没有匹配项/)
  assert.notEqual(h.optionLabels('发送身份')[1], h.optionLabels('发送身份')[0])
})

test('recipient search filters presentation only and preserves the chosen endpoint and draft on refresh', async t => {
  const h = harness(t); await h.settle()
  h.select('发送身份', 'a'); await h.settle(); h.select('接收对象', 'b')
  h.input('消息正文', 'manual draft')
  h.input('搜索接收对象', 'unmatched')
  assert.equal(h.control('接收对象').props.value, 'b')
  assert.deepEqual(h.options('接收对象'), ['', 'b'])
  h.click('刷新持久绑定'); await h.settle()
  assert.equal(h.control('搜索接收对象').props.value, 'unmatched')
  assert.equal(h.control('消息正文').props.value, 'manual draft')
  h.submit('发送消息'); await h.settle()
  assert.equal(h.action('command-message-send')[0].input.targetBindingId, 'b')
})

test('search displays forbidden recipients disabled and source changes reset recipient selection', async t => {
  const h = harness(t); await h.settle()
  h.setBindings([...h.getBindings(), {bindingId: 'same-role', sessionId: 'sc', slot: 'overall-commander', workspaceId: 'wb', revision: 1, modelState: 'ready'}, {bindingId: 'no-model', sessionId: 'sd', slot: 'project-commander', workspaceId: 'wb', revision: 1, modelState: 'model-required'}])
  h.click('刷新持久绑定'); await h.settle(); h.select('发送身份', 'a'); await h.settle()
  assert.deepEqual(h.options('接收对象'), ['', 'a', 'b', 'no-model', 'same-role'])
  for (const id of ['a','no-model','same-role']) assert.ok(nodes(h.control('接收对象')).find(row=>row.props.value===id).props.disabled)
  h.input('搜索接收对象', 'same-role')
  assert.deepEqual(h.options('接收对象'), ['', 'same-role'])
  const forbidden=nodes(h.control('接收对象')).find(row=>row.props.value==='same-role')
  assert.ok(forbidden.props.disabled)
  assert.match(text(forbidden),/该方向不允许发送/)
  // Even a forged DOM change cannot select a forbidden row.
  h.control('接收对象').props.onChange({target:{value:'same-role'}});h.render()
  assert.equal(h.control('接收对象').props.value,'')
  h.input('搜索接收对象', '')
  h.select('接收对象', 'b'); h.input('消息正文', 'draft')
  h.input('搜索接收对象', 'B'); h.select('发送身份', 'b'); await h.settle()
  assert.equal(h.control('接收对象').props.value, '')
  assert.equal(h.control('搜索接收对象').props.value, '')
  assert.ok(h.button('发送消息').props.disabled)
  assert.equal(h.action('command-message-send').length, 0)
  assert.ok(nodes(h.control('发送身份')).find(node => node.props.value === 'no-model').props.disabled)
})

test('a refreshed recipient revision requires explicit reselection and uses the new revision', async t => {
  const h = harness(t); await h.settle(); h.select('发送身份', 'a'); await h.settle(); h.select('接收对象', 'b'); h.input('消息正文', 'draft')
  const rows = h.getBindings(); rows[1].revision++
  h.setBindings(rows); h.click('刷新持久绑定'); await h.settle()
  assert.equal(h.control('接收对象').props.value, '')
  assert.ok(h.button('发送消息').props.disabled)
  h.select('接收对象', 'b'); h.input('消息正文', 'new revision draft')
  h.submit('发送消息'); await h.settle()
  assert.equal(h.action('command-message-send')[0].input.expectedRevision, 5)
})


test('search Enter cancels implicit form submission without sending a prepared message', async t => {
  const h = harness(t); await h.settle()
  h.select('发送身份', 'a'); await h.settle(); h.select('接收对象', 'b')
  h.input('消息正文', 'ready but not submitted')
  assert.equal(h.button('发送消息').props.disabled, false)
  h.input('搜索接收对象', 'B')
  assert.equal(h.pressKey('搜索接收对象', 'Enter'), true)
  await h.settle()
  assert.equal(h.action('command-message-send').length, 0)
  assert.equal(h.control('消息正文').props.value, 'ready but not submitted')
  assert.equal(h.control('接收对象').props.value, 'b')
  assert.equal(h.pressKey('搜索发送身份', 'Enter'), true)
  await h.settle()
  assert.equal(h.action('command-message-send').length, 0)
  // Explicit submission still works after searching.
  h.submit('发送消息'); await h.settle()
  assert.equal(h.action('command-message-send').length, 1)
})

test('search preserves composition and navigation keys and leaves select keyboard handling native', async t => {
  const h = harness(t); await h.settle(); h.select('发送身份', 'a'); await h.settle()
  h.select('接收对象', 'b'); h.input('消息正文', 'manual draft')
  for (const label of ['搜索发送身份', '搜索接收对象']) {
    assert.equal(h.pressKey(label, 'Enter', {isComposing: true}), false)
    assert.equal(h.pressKey(label, 'Enter', {nativeEvent: {isComposing: true}}), false)
    assert.equal(h.pressKey(label, 'Enter', {keyCode: 229}), false)
    assert.equal(h.pressKey(label, 'ArrowDown'), false)
    assert.equal(h.pressKey(label, 'Tab'), false)
  }
  assert.equal(h.control('接收对象').props.onKeyDown, undefined)
  assert.equal(h.control('发送身份').props.onKeyDown, undefined)
  await h.settle()
  assert.equal(h.action('command-message-send').length, 0)
  assert.equal(h.control('消息正文').props.value, 'manual draft')
})

test('workspace return clears target but restores only the explicitly selected source draft',async t=>{
  const h=harness(t);await h.settle();h.select('发送身份','a');await h.settle();h.select('接收对象','b');h.input('消息正文','workspace A original')
  await h.switchWorkspace('wb');assert.equal(h.control('接收对象').props.value,'');assert.equal(h.control('消息正文').props.value,'')
  h.select('发送身份','b');await h.settle();h.input('消息正文','workspace B original')
  await h.switchWorkspace('wa');assert.equal(h.control('接收对象').props.value,'');h.select('发送身份','a');await h.settle()
  assert.equal(h.control('消息正文').props.value,'workspace A original');assert.equal(h.control('接收对象').props.value,'')
  h.select('接收对象','b');assert.equal(h.control('消息正文').props.value,'workspace A original')
  await h.switchWorkspace('wb');h.select('发送身份','b');await h.settle();assert.equal(h.control('消息正文').props.value,'workspace B original')
  assert.equal(h.action('command-message-send').length,0)
})

test('target changes preserve manual text while source revision changes cannot restore the old draft',async t=>{
  const h=harness(t);await h.settle();h.setBindings([...h.getBindings(),{bindingId:'c',sessionId:'sc',workspaceId:'wb',slot:'project-commander',revision:1,modelState:'ready'}]);h.click('刷新持久绑定');await h.settle()
  h.select('发送身份','a');await h.settle();h.select('接收对象','b');h.input('消息正文','keep manual');h.select('接收对象','c')
  assert.equal(h.control('消息正文').props.value,'keep manual')
  const rows=h.getBindings();rows[0].revision++;h.setBindings(rows);h.click('刷新持久绑定');await h.settle()
  h.select('发送身份','a');await h.settle();assert.equal(h.control('消息正文').props.value,'');assert.equal(h.control('接收对象').props.value,'')
})

test('reply drafts restore by original message without replacing the source ordinary message draft',async t=>{
  const h=harness(t);await h.settle();h.select('发送身份','a');await h.settle();h.select('接收对象','b')
  h.input('消息正文','original message');h.submit('发送消息');await h.settle()
  h.select('发送身份','b');await h.settle();h.input('消息正文','ordinary manual body')
  h.click('关联回复');assert.equal(h.control('消息正文').props.value,'')
  h.input('消息正文','reply manual body');h.click('取消关联回复')
  assert.equal(h.control('消息正文').props.value,'ordinary manual body')
  h.click('关联回复');assert.equal(h.control('消息正文').props.value,'reply manual body')
  await h.switchWorkspace('wb');h.select('发送身份','b');await h.settle()
  assert.equal(h.control('消息正文').props.value,'')
  await h.switchWorkspace('wa');h.select('发送身份','b');await h.settle()
  assert.equal(h.control('消息正文').props.value,'ordinary manual body')
  h.click('关联回复');assert.equal(h.control('消息正文').props.value,'reply manual body')
  assert.equal(h.action('command-message-reply').length,0)
})

test('root-list names enrich cross-workspace picker without extending returned binding authority',async t=>{
  const h=harness(t,{intercept:async(input,{response})=>input?.action==='session-root-list'?response({workspaceId:input.workspaceId,sessions:[{sessionId:input.workspaceId==='wa'?'sa':'sb',title:'服务端已核实名称'},{sessionId:'unbound-secret',title:'未绑定对象'}]}):undefined})
  await h.settle();h.select('发送身份','a');await h.settle();h.input('搜索接收对象','服务端已核实名称')
  assert.ok(h.optionLabels('接收对象').some(label=>label.includes('服务端已核实名称')))
  assert.ok(!h.options('接收对象').includes('unbound-secret'))
  assert.deepEqual(h.action('session-root-list').map(call=>call.input.workspaceId),['wa','wb'])
})

test('known unavailable root listing disables candidates and failed inspect cannot send using old snapshot',async t=>{
  let failInspect=false
  const h=harness(t,{intercept:async(input,{response})=>{
    if(input?.action==='session-root-list'&&input.workspaceId==='wb')return response({code:'HOST_UNAVAILABLE',message:'offline'},503)
    if(input?.action==='session-root-inspect'&&failInspect)return response({code:'STORAGE_UNAVAILABLE',message:'no snapshot'},503)
  }})
  await h.settle();h.select('发送身份','a');await h.settle()
  const target=nodes(h.control('接收对象')).find(n=>n.props.value==='b');assert.ok(target.props.disabled);assert.match(text(target),/宿主服务不可用/)
  failInspect=true;h.click('刷新持久绑定');await h.settle();assert.ok(h.button('发送消息').props.disabled)
  assert.equal(h.action('command-message-send').length,0)
})

test('ID copy writes only the full selected ID and announces success; clipboard failure is actionable',async t=>{
  const values=[];const h=harness(t,{navigator:{clipboard:{writeText:async value=>values.push(value)}}});await h.settle();h.select('发送身份','a');await h.settle();h.select('接收对象','b')
  h.click('复制会话 ID');await h.settle();assert.deepEqual(values,['sa']);assert.match(h.text(),/已复制/)
  const noClipboard=harness(t);await noClipboard.settle();noClipboard.select('发送身份','a');await noClipboard.settle();noClipboard.click('复制会话 ID');await noClipboard.settle();assert.match(noClipboard.text(),/剪贴板不可用.*手动复制/)
})
for (const stage of ['ensure','bind']) {
  test(`service redetection after ${stage} owns its failure region`, async t => {
    let fail = false
    const h = harness(t,{intercept:async(input,{response}) => !input && fail ? response({code:'HOST_OFFLINE',message:'redetection failed'},503):null})
    await h.settle()
    h.input('已有普通会话 ID','existing-ready');h.submit('核对并复用（不创建）');await h.settle()
    if(stage==='bind'){h.check('已核对候选会话',true);h.submit('保存角色绑定');await h.settle()}
    fail=true;h.click('重新检测服务');await h.settle()
    const service=nodes(h.tree).find(row=>row.type==='section' && nodes(row).some(n=>n.type==='h3' && text(n)==='服务能力'))
    assert.match(text(service),/HOST_OFFLINE：redetection failed/)
    for(const heading of ['① 新建或核对已有普通会话','② 明确绑定角色']){
      const section=nodes(h.tree).find(row=>row.type==='section' && nodes(row).some(n=>n.type==='h3' && text(n)===heading))
      assert.ok(!text(section).includes('redetection failed'))
    }
  })
}

test('late ensure failure cannot replace service redetection error',async t=>{
  const wait=deferred();let fail=false
  const h=harness(t,{intercept:async(input,{response})=>{
    if(input?.action==='session-root-ensure') return wait.promise
    if(!input && fail) return response({code:'HOST_OFFLINE',message:'current detection'},503)
  }})
  await h.settle();h.input('已有普通会话 ID','old-root');h.submit('核对并复用（不创建）')
  // Redetection is a lifecycle change; invoke the actual handler even while controls are disabled.
  fail=true;h.button('重新检测服务').props.onClick();await h.settle()
  wait.resolve({ok:false,status:503,json:async()=>({ok:false,error:{code:'OLD_ERROR',message:'old ensure'}})})
  await h.settle()
  assert.match(h.text(),/HOST_OFFLINE：current detection/);assert.ok(!h.text().includes('OLD_ERROR'))
})
