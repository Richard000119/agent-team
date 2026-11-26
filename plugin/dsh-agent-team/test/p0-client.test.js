import {readClientSource} from '../scripts/client-bundle.mjs'
import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
import { randomUUID } from 'node:crypto'

// React element/hook substitute only. No layout, browser, a11y or real host claims.
const source = readClientSource()
const copy = x => JSON.parse(JSON.stringify(x))
const identity = { missionId: randomUUID(), generation: randomUUID() }
const workspaceKey = randomUUID()
const task = i => ({ rowId: `row-${i}`, title: `标题${i}\n|`, description: `描述${i}`, teamRefId: `team-${i}`, roleKey: `角色${i}`, candidate: { kind: 'human', id: `作者${i}`, evidenceRef: `证据${i}` }, expectedModel: { provider: `provider${i}`, model: `model${i}`, note: `期望${i}` }, acceptance: [`验收${i}`], requiredDeliverables: [{ rowId: `out-${i}`, title: `交付${i}`, type: 'document', expectedLocation: `artifacts/${i}.md` }], dependencyRowIds: i > 1 ? ['row-1'] : [], baselineBackgroundRefIds: [`背景${i}`], reviewer: { teamRefId: `审核团队${i}`, roleKey: `审核${i}`, candidate: { kind: 'human', id: `审者${i}`, evidenceRef: `审证${i}` } } })
const payload = { mission: { slug: 'fixture', goal: '目标\r\n|😀', scope: '范围', exclusions: '暂无排除', priority: 'P1', knowledgeVersionIds: [], teamVersionIds: [], expectedDeliverables: ['成果'], acceptance: ['组验收'], constraints: ['约束'] }, background: { goal: '背景目标', authorizedSources: [{ locator: 'draft:fixture/background', scope: 'inline', sha256: null, collectedAt: null, content: '原文', missingReason: '待核实' }], content: '背景\n原文|', gaps: ['缺口'] }, backgroundRefIds: [], teamCompatibilityRefIds: [], goalResolution: null, tasks: [1, 2, 3, 4].map(task), progressPolicy: { denominator: 'all_legacy_tasks', emptyPercentage: null } }
const envelope = (p = payload, revision = 1) => ({ schemaVersion: 1, contractVersion: 1, draftId: randomUUID(), workspaceKey, missionIdentity: identity, revision, planRevision: revision, payload: copy(p), confirmationHistory: [], effectiveConfirmation: null, validationErrors: [] })
async function harness({ available = false, shared = null, sharedSnapshot = null } = {}) {
  const slots = [], deps = [], refs = [], effects = []; let cursor = 0, refCursor = 0, tree, registered, Panel, P0, server = envelope(), mode = 'ok', calls = [], controls = 0
  const storage = new Map(); let lastPreview, active = true, heldRead = null
  const cleanups = []
  const snapshot = { binding: { workspaceKey, revision: 1 }, missions: [{ slug: 'fixture', missionIdentity: identity, identityStatus: 'registered', legacy: { metadata: { slug: 'fixture', goal: '已有目标' }, tasks: [], manualContext: { goal: ' 人工原文\n| ' } } }], source: { system: 'legacy-cli' }, observedAt: '2026-11-20T12:00:00+08:00', coverage: { events: { mode: 'tail', limit: 100 } }, overview: { completed: 0, total: 0, percentage: null }, capabilities: { confirmCapability: { available, reason: 'ACTOR_AUTHORITY_UNCONNECTED' } }, errors: [] }
  if (shared) server = { ...envelope(shared.payload, 3), draftId: shared.draftId, workspaceKey: shared.scope.workspaceKey, missionIdentity: shared.scope.missionIdentity }
  if (sharedSnapshot) { Object.assign(snapshot, copy(sharedSnapshot)); snapshot.capabilities.confirmCapability = { available, reason: 'ACTOR_AUTHORITY_UNCONNECTED' } }
  const React = { Fragment: 'fragment', createElement: (type, props, ...children) => ({ type, props: props || {}, children }), useState(initial) { const i = cursor++; if (!(i in slots)) slots[i] = typeof initial === 'function' ? initial() : initial; return [slots[i], value => { slots[i] = typeof value === 'function' ? value(slots[i]) : value }] }, useRef(value) { const i = refCursor++; return refs[i] ||= { current: value } }, useCallback: x => x, useEffect(fn, next) { const i = cursor++; if (!deps[i] || next.some((v, n) => v !== deps[i][n])) { deps[i] = next; effects.push(() => { cleanups[i]?.(); cleanups[i] = fn() }) } } }
  const context = { window: { __ModuleLoader__: { load(value) { registered = value } } }, console, setTimeout, clearTimeout, AbortController, Intl, Date, URL, crypto: { randomUUID }, localStorage: { getItem: k => storage.get(k) || null, setItem: (k, v) => storage.set(k, v) }, async fetch(url, options) {
    const body = JSON.parse(options.body); calls.push(copy(body)); assert.equal(url, '/api/agent-team'); assert.match(body.action, /^p0-/); assert.equal(body.contractVersion, 1)
    if (mode === 'network' && body.action === 'p0-draft-save') throw new Error('网络断开')
    if (mode === 'conflict' && body.action === 'p0-draft-save') return { ok: false, status: 409, json: async () => ({ ok: false, error: { code: 'REVISION_CONFLICT', message: '另一编辑者已保存', currentRevision: 9, fields: [{ path: '/mission/goal', code: 'CONFLICT', message: '比较后重试' }] } }) }
    let data
    switch (body.action) {
      case 'p0-read': if (mode === 'hold-read') { const captured = copy(snapshot); await new Promise(resolve => { heldRead = resolve }); data = captured } else data = snapshot; break
      case 'p0-draft-get': data = server; break
      case 'p0-draft-save': server = { ...server, draftId: body.draftId, revision: body.expectedRevision + 1, planRevision: body.expectedRevision + 1, payload: copy(body.payload) }; data = server; break
      case 'p0-plan-validate': lastPreview = shared ? copy(shared.previewPayload) : { contractVersion: 1, workspaceKey, missionIdentity: identity, payload: copy(server.payload), resolvedReferences: [{ content: '冻结引用完整内容' }], sourceGuards: { metadataHash: '来源hash' } }; data = { valid: mode !== 'invalid', validationErrors: mode === 'invalid' ? [{ path: '/tasks/1/dependencyRowIds', code: 'DEPENDENCY_CYCLE', message: '循环', cyclePath: ['row-1', 'row-2', 'row-1'] }] : [], previewPayload: lastPreview, canonicalJson: JSON.stringify(lastPreview), payloadHash: 'fixture-hash', planRevision: server.planRevision }; break
      case 'p0-export': data = { filename: 'p0-plan.json', content: JSON.stringify(server), sha256: 'export-hash' }; break
      case 'p0-reference-preview': data = { candidate: { kind: body.kind, content: '候选原文' }, candidateHash: 'candidate-hash' }; break
      case 'p0-reference-freeze': data = { draft: { ...server, revision: server.revision + 1 }, reference: { localReferenceId: 'ref-fixture' } }; server = data.draft; break
      case 'p0-plan-confirm': data = { draft: { ...server, revision: server.revision + 1, effectiveConfirmation: { id: 'confirmation-fixture' } } }; server = data.draft; break
      case 'p0-plan-cancel': data = { draft: { ...server, revision: server.revision + 1, effectiveConfirmation: null } }; server = data.draft; break
      case 'p0-request-get': data = { result: server, currentRevision: server.revision }; break
      default: throw new Error(`unexpected ${body.action}`)
    }
    return { ok: true, status: 200, json: async () => ({ ok: true, contractVersion: 1, data: copy(data), replayed: false }) }
  } }
  vm.runInNewContext(`window.__ModuleLoader__.load({factory:()=>{${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(React)}})`, { ...context, React })
  const client = registered.factory(); const trap = new Proxy({}, { get() { return () => { controls++; throw new Error('host control forbidden') } } })
  client.apply({ desktopWorkbenches: { register(entry, fn) { Panel = fn } }, effect: fn => fn(), sessions: trap, remote: trap })
  // Discover the isolated component through the registered panel without running its legacy effects.
  storage.set('dsh-agent-team.manager.v1', JSON.stringify({ mode: 'p0', workspaceId: 'fixture-root' }))
  const panel = Panel({ active: true, service: trap, entry: {} }); cursor = 0; refCursor = 0; const root = panel.type(panel.props)
  const flatten = node => !node || typeof node !== 'object' ? [] : [node, ...node.children.flat(Infinity).flatMap(flatten)]
  P0 = flatten(root).find(n => typeof n.type === 'function' && n.type.name === 'P0Workbench').type
  slots.length = 0; deps.length = 0; refs.length = 0; effects.length = 0
  function render() { cursor = 0; refCursor = 0; tree = P0({ workspaceId: 'fixture-root', enabled: true, active }); return tree }
  async function flush() { render(); for (let n = 0; n < 4; n++) { const work = effects.splice(0); work.forEach(fn => fn()); await new Promise(resolve => setImmediate(resolve)); render() } }
  const text = node => typeof node === 'string' || typeof node === 'number' ? String(node) : node && typeof node === 'object' ? node.children.flat(Infinity).map(text).join(' ') : ''
  const nodes = () => flatten(tree)
  async function click(label) { const node = nodes().find(n => n.type === 'button' && text(n) === label); assert.ok(node, label); assert.equal(node.props.disabled, false, `${label} disabled`); await node.props.onClick(); await flush() }
  async function input(label, value) { const node = nodes().find(n => n.props['aria-label'] === label); assert.ok(node, label); assert.ok(!node.props.disabled); node.props.onChange({ target: { value, checked: value } }); await flush() }
  await flush()
  return { setSnapshot: value => Object.assign(snapshot, copy(value)), activate: async value => { active = value; await flush() }, releaseRead: async () => { heldRead?.(); await flush() }, startRefresh: async () => { const node = nodes().find(n => n.children?.[0] === '刷新来源'); node.props.onClick(); await flush() }, click, input, text: () => text(tree), nodes, calls, mode: value => { mode = value }, server: () => server, setServer: value => { server = value }, controls: () => controls, preview: () => lastPreview }
}

test('React substitute: restore all fields, edit arbitrary Task rows, full server preview, export and zero control', async () => {
  const ui = await harness()
  await ui.input('恢复草稿UUID', randomUUID()); await ui.click('读取持久草稿'); await ui.click('③任务与验收')
  for (const task of payload.tasks) {
    function values(value) { return value && typeof value === 'object' ? Object.values(value).flatMap(values) : value === null ? [] : [value] }
    for (const value of values(task)) assert.ok(ui.nodes().some(n => n.props.value === value), `restored Task field ${value}`)
  }
  await ui.input('描述 · /tasks/1/description', ' 第二任务描述\r\n|😀 ')
  await ui.input('角色 · /tasks/1/roleKey', '独立角色')
  await ui.input('标题 · /tasks/1/title', '第二任务新标题')
  await ui.input('预期位置 · /tasks/1/requiredDeliverables/0/expectedLocation', 'artifacts/新结果.md')
  await ui.input('model · /tasks/1/expectedModel/model', '期望新模型')
  await ui.input('id · /tasks/1/reviewer/candidate/id', '独立审者')
  await ui.input('验收标准 · /tasks/1/acceptance/0', ' 新任务验收\n| ')
  await ui.click('添加任务'); assert.ok(ui.text().includes('5. 待填写任务'))
  const last = ui.nodes().find(n => n.type === 'button' && n.children[0]?.startsWith?.('删除任务 row-') && !['删除任务 row-1', '删除任务 row-2', '删除任务 row-3', '删除任务 row-4'].includes(n.children[0])); await ui.click(last.children[0])
  await ui.click('保存草稿（不执行）'); const saved = copy(ui.server().payload)
  await ui.click('④完整预览与人工确认'); await ui.click('服务端完整预览 / DAG校验')
  function leaves(value) { return value && typeof value === 'object' ? Object.values(value).flatMap(leaves) : [JSON.stringify(value)] }
  for (const value of leaves(ui.preview())) assert.ok(ui.text().includes(value), `full preview missing ${value}`)
  assert.ok(ui.nodes().find(n => n.children?.[0] === '确认此本地计划版本（未执行）').props.disabled)
  assert.ok(ui.text().includes('ACTOR_AUTHORITY_UNCONNECTED'))
  assert.ok(ui.nodes().find(n => n.children?.[0] === '检查并执行（永久禁用）').props.disabled)
  await ui.click('服务端导出当前持久版本'); assert.ok(ui.nodes().some(n => n.type === 'a' && n.props.href.startsWith('data:application/json')))
  await ui.click('③任务与验收'); await ui.input('描述 · /tasks/1/description', '又一次修改'); await ui.click('读取持久草稿'); assert.ok(ui.text().includes('服务端版本 / 请求结果（本地输入未覆盖）'))
  await ui.click('明确采用服务端版本（替换本地输入）'); assert.deepEqual(ui.server().payload, saved)
  await ui.click('③任务与验收'); assert.ok(ui.nodes().some(n => n.props.value === saved.tasks[1].description))
  assert.equal(ui.controls(), 0); assert.ok(ui.calls.every(row => row.action.startsWith('p0-')))
})

test('React substitute: 409 and network ambiguity preserve input, exact retry and server DAG errors', async () => {
  const ui = await harness(); await ui.click('建立既有Mission本地草稿'); await ui.input('目标 · /mission/goal', '本地保留\n|')
  ui.mode('conflict'); await ui.click('保存草稿（不执行）'); assert.ok(ui.text().includes('REVISION_CONFLICT')); assert.ok(ui.nodes().some(n => n.props.value === '本地保留\n|'))
  ui.mode('network'); await ui.click('保存草稿（不执行）'); assert.ok(ui.text().includes('请求结果未知'))
  const original = copy(ui.calls.at(-1)); ui.mode('ok'); await ui.click('查询原请求'); await ui.click('同ID原载荷重试'); assert.deepEqual(ui.calls.at(-1), original)
  await ui.click('④完整预览与人工确认'); ui.mode('invalid'); await ui.click('服务端完整预览 / DAG校验'); assert.ok(ui.text().includes('DEPENDENCY_CYCLE')); assert.ok(ui.text().includes('/tasks/1/dependencyRowIds'))
  assert.equal(ui.controls(), 0)
})

test('React substitute: fixture-only authority confirmation/freezing and edit invalidation, never host execution', async () => {
  const ui = await harness({ available: true }); await ui.input('恢复草稿UUID', randomUUID()); await ui.click('读取持久草稿'); await ui.click('②背景与团队'); await ui.click('服务端预览引用'); await ui.click('确认本地资料版本（非知识发布）')
  await ui.click('④完整预览与人工确认'); await ui.click('服务端完整预览 / DAG校验')
  const ack = ui.nodes().find(n => n.type === 'input' && n.props.type === 'checkbox'); ack.props.onChange({ target: { checked: true } }); await ui.click('④完整预览与人工确认')
  await ui.click('确认此本地计划版本（未执行）'); await ui.click('撤销本地确认（未执行）')
  await ui.click('①目标与范围'); await ui.input('范围 · /mission/scope', '修改范围'); await ui.click('④完整预览与人工确认'); assert.ok(ui.nodes().find(n => n.children?.[0] === '确认此本地计划版本（未执行）').props.disabled)
  assert.equal(ui.controls(), 0)
})

test('BACK shared fixture: real isolated store snapshot/4-task frozen preview consumed without local synthesis', async () => {
  const shared = JSON.parse(await readFile(new URL('./fixtures/p0-contract/valid-plan.json', import.meta.url), 'utf8'))
  const sharedSnapshot = JSON.parse(await readFile(new URL('./fixtures/p0-contract/snapshot.json', import.meta.url), 'utf8'))
  assert.equal(shared.fixtureOnly, true); assert.equal(shared.payload.tasks.length, 4)
  const ui = await harness({ shared, sharedSnapshot }); await ui.input('恢复草稿UUID', shared.draftId); await ui.click('读取持久草稿'); await ui.click('④完整预览与人工确认'); await ui.click('服务端完整预览 / DAG校验')
  assert.deepEqual(ui.preview(), shared.previewPayload)
  function leaves(value) { return value && typeof value === 'object' ? Object.values(value).flatMap(leaves) : [JSON.stringify(value)] }
  for (const value of leaves(shared.previewPayload)) assert.ok(ui.text().includes(value), `shared preview missing ${value}`)
  const request = ui.calls.find(row => row.action === 'p0-plan-validate'); assert.equal(request.workspaceKey, shared.scope.workspaceKey); assert.deepEqual(request.missionIdentity, shared.scope.missionIdentity)
  await ui.click('①目标与范围'); assert.ok(ui.nodes().some(n => n.props.value === shared.payload.mission.goal)); await ui.click('③任务与验收')
  for (const task of shared.payload.tasks) assert.ok(ui.nodes().some(n => n.props.value === task.description))
  assert.equal(ui.controls(), 0)
})

test('F1 dirty draft survives missing mission, activation and late snapshot; original envelope remains', async () => {
  const ui = await harness(); await ui.input('恢复草稿UUID', randomUUID()); await ui.click('读取持久草稿'); await ui.click('①目标与范围'); await ui.input('目标 · /mission/goal', 'F1-DIRTY-SENTINEL')
  const original = copy(ui.server()); ui.setSnapshot({ missions: [] }); await ui.click('刷新来源')
  assert.ok(ui.nodes().some(n => n.props.value === 'F1-DIRTY-SENTINEL'), 'missing mission must preserve dirty input')
  assert.ok(ui.text().includes(original.draftId)); assert.ok(ui.text().includes('EDITING_SCOPE_UNAVAILABLE'))
  await ui.activate(false); await ui.activate(true); assert.ok(ui.nodes().some(n => n.props.value === 'F1-DIRTY-SENTINEL'))
  ui.mode('hold-read'); await ui.startRefresh(); await ui.activate(false); await ui.activate(true); await ui.releaseRead(); assert.ok(ui.nodes().some(n => n.props.value === 'F1-DIRTY-SENTINEL')); assert.equal(ui.controls(), 0)
})

test('F1 unknown request retains original identity/body through empty, replacement generation and reactivation', async () => {
  const ui = await harness(); await ui.click('建立既有Mission本地草稿'); await ui.input('目标 · /mission/goal', 'F1-UNKNOWN-SENTINEL'); ui.mode('network'); await ui.click('保存草稿（不执行）'); const original = copy(ui.calls.at(-1))
  const check = () => { assert.ok(ui.nodes().some(n => n.props.value === 'F1-UNKNOWN-SENTINEL')); assert.ok(ui.text().includes(original.requestId)); assert.ok(ui.text().includes(original.draftId)) }
  ui.mode('ok'); ui.setSnapshot({ missions: [], binding: { workspaceKey: randomUUID() } }); await ui.click('刷新来源'); check()
  ui.setSnapshot({ missions: [{ slug: 'fixture', missionIdentity: { missionId: original.missionIdentity.missionId, generation: randomUUID() }, identityStatus: 'registered' }] }); await ui.activate(false); await ui.activate(true); check()
  await ui.click('查询原请求'); const query = ui.calls.at(-1); assert.equal(query.requestId, original.requestId); assert.equal(query.workspaceKey, original.workspaceKey); assert.deepEqual(query.missionIdentity, original.missionIdentity)
  ui.mode('conflict'); await ui.click('同ID原载荷重试'); check(); assert.deepEqual(ui.calls.at(-1), original)
  ui.mode('ok'); await ui.click('同ID原载荷重试'); assert.deepEqual(ui.calls.at(-1), original); assert.equal(ui.controls(), 0)
})

test('delivered bundle is exactly generated from workspace source', async () => {
  const bundle = await readFile(new URL('../lib/client.js', import.meta.url), 'utf8')
  assert.equal(bundle, `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${source.replace('export function buildClient', 'function buildClient')}\nreturn buildClient(require('react'))\n}})\n`)
})
