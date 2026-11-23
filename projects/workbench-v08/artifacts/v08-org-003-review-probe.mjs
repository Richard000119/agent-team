// V08-ORG-003 (层级命令寻址 / org-dispatch) — 独立复审探针
// 窄幅复审：验证宿主投递通道证据、目标不可被调用方劫持、时序（register 先于投递）、
// 幂等（含重启）、失败不写成功回执、"可投递"口径与 live 的区别、HTTP 接线。
// 只读审计：不修改 src/test/账本；只在系统临时目录写入 .agent-team-manager/*，
// 原始输出写到本目录下的 v08-org-003-review-utf8.txt。
//
// 运行：node projects/workbench-v08/artifacts/v08-org-003-review-probe.mjs
// 环境：TEAM_TEST_PYTHON 指向随包 Python（仅路由段 apply 用）

import { fileURLToPath, pathToFileURL } from 'node:url'
import { mkdtemp, mkdir, readFile, writeFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHooks } from 'node:module'
import { createHash, randomUUID } from 'node:crypto'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const OUT = process.argv[2] || join(HERE, 'v08-org-003-review-utf8.txt')
const ORG_SRC = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'org-model.js')).href
const IDX_SRC = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'index.js')).href
const OUTCOME_SRC = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'command-outcome.js')).href
const SCHEMA_STUB = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'test', 'p0-support', 'schema-stub.js')).href
const PYTHON = process.env.TEAM_TEST_PYTHON
  || join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')

const lines = []
let pass = 0
let fail = 0
let total = 0
function log(line = '') { lines.push(line); console.log(line) }
function dump(tag, label, value) {
  log(`      ${tag} ${label}: ${typeof value === 'string' ? value : JSON.stringify(value)}`)
}
function expect(id, desc, ok, detail = '') {
  total += 1
  if (ok) pass += 1
  else fail += 1
  log(`${ok ? 'PASS' : 'FAIL'}  [${id}] ${desc}${detail ? `  || ${detail}` : ''}`)
}
function section(title) { log(''); log(`================ ${title} ================`) }

log('V08-ORG-003 org-dispatch independent review probe')
log(`started_at: ${new Date().toISOString()}`)
log(`cwd: ${process.cwd()}`)
log(`node: ${process.version}`)

const { createOrgModel, ORG_ROLES } = await import(ORG_SRC)
const { createCommandOutcomes } = await import(OUTCOME_SRC)

const INJECT = ['connection', 'workspaceRegistry', 'sessions', 'sessionPersistence', 'subagents']
function guardedContext(services) {
  const base = { get: name => services[name], logger: { warn() {}, info() {}, error() {} }, ...services }
  return new Proxy(base, {
    get(target, prop) {
      if (typeof prop === 'symbol') return target[prop]
      const value = target[prop]
      if (services[prop] !== undefined && !INJECT.includes(prop)) {
        throw new Error(`cannot get property "${String(prop)}" without inject`)
      }
      return value
    },
  })
}

async function makeHost({ workspaceId = 'ws-1', withController = true, withOutcomes = true } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'v08-org-003-probe-'))
  const workspace = { id: workspaceId, title: '003 探针工作区', path: root, sessionIds: [] }
  const headers = new Map()
  const live = new Set()
  const calls = []
  const modes = { controller: 'ok', subagents: 'ok', register: 'ok' }
  const recorded = createCommandOutcomes({ root })
  let outcomeSeenAtPrompt = null
  const services = {
    workspaceRegistry: { get: id => (id === workspaceId ? workspace : undefined), list: () => [workspace] },
    agents: {
      get: id => {
        if (!live.has(id)) return undefined
        const header = headers.get(id)
        return { id, header, session: { header, snapshotEvents: () => [{ type: 'turn/end' }] } }
      },
    },
    sessions: { get: () => undefined },
    sessionPersistence: { stat: async id => (headers.has(id) ? { header: headers.get(id) } : undefined) },
    subagents: {
      prompt: async request => {
        calls.push({ channel: 'subagents.prompt', request })
        if (modes.subagents === 'throw') throw Object.assign(new Error('subagent/parent-unavailable: parent is not live'), { code: 'subagent/parent-unavailable' })
        return { messageId: 'msg-child' }
      },
    },
  }
  if (withController) {
    services.sessionController = {
      prompt: async request => {
        calls.push({ channel: 'sessionController.prompt', request })
        outcomeSeenAtPrompt = recorded.get({ workspaceId: workspace.id, requestId: request.requestId })
        if (modes.controller === 'throw') throw Object.assign(new Error('session/not-found: resume failed'), { code: 'session/not-found' })
        return { accepted: true }
      },
    }
  }
  const ctx = guardedContext(services)
  const outcomes = {
    register(input) {
      calls.push({ channel: 'outcomes.register', input })
      if (modes.register === 'throw') throw new Error('outcome store unavailable')
      return recorded.register(input)
    },
    describe(args) { return recorded.describe(args) },
  }
  const makeModel = ({ withOut = withOutcomes } = {}) => createOrgModel({
    root, service: name => ctx.get(name), ...(withOut ? { outcomes } : {}),
  })
  let model = makeModel()
  const orgPath = join(root, '.agent-team-manager', 'org.json')
  let seq = 0
  const nextId = (prefix = 'req') => `${prefix}-${++seq}`
  function addSession({ id, parentSession = null, origin = 'user', title = id, liveSession = true }) {
    workspace.sessionIds.push(id)
    headers.set(id, { title, cwd: root, parentSession, origin })
    if (liveSession) live.add(id)
    return id
  }
  const call = body => model.request({ workspaceId, ...body })
  async function readText() {
    try { return await readFile(orgPath, 'utf8') } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }
  async function readOrg() {
    const text = await readText()
    if (text === null) throw new Error('org.json 不存在')
    return JSON.parse(text)
  }
  async function mtime() {
    try { return (await stat(orgPath)).mtimeMs } catch (error) {
      if (error.code === 'ENOENT') return null
      throw error
    }
  }
  async function writeRaw(value) {
    await mkdir(join(root, '.agent-team-manager'), { recursive: true })
    await writeFile(orgPath, JSON.stringify(value, null, 2), 'utf8')
  }
  async function cleanup() { await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 }) }
  return {
    root, orgPath, workspace, headers, live, services, ctx, calls, modes, recorded, outcomes,
    addSession, call, nextId, readText, readOrg, mtime, writeRaw, makeModel, cleanup,
    request: body => model.request(body),
    get outcomeSeenAtPrompt() { return outcomeSeenAtPrompt },
    setModel(value) { model = value },
  }
}

async function outcome(promise) {
  try { return { ok: true, value: await promise } } catch (error) {
    return { ok: false, status: error?.status, message: error?.message }
  }
}
function brief(result) {
  return result.ok ? `ok accepted=${result.value?.accepted}` : `error status=${result.status} message=${result.message}`
}
async function expectReject(id, desc, promise, status, pattern) {
  const result = await outcome(promise)
  const statusOk = result.ok === false && result.status === status
  const patternOk = !pattern || (typeof result.message === 'string' && pattern.test(result.message))
  expect(id, desc, statusOk && patternOk, brief(result))
  return result
}
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const sha = text => createHash('sha256').update(text).digest('hex')
const binding = id => ({ sessionId: id, declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'probe', source: 'manual' })
function rawModel(workspaceId, { commander = null, roles = {}, profile = null } = {}) {
  return {
    version: 2,
    overallCommander: null,
    projects: {
      [workspaceId]: {
        profile: profile ?? { id: 'dev', label: '开发项目', source: 'template', roles: [] },
        commander,
        roles: Object.fromEntries(ORG_ROLES.map(key => [key, roles[key] ?? null])),
        history: [],
      },
    },
    history: [], requests: {}, dispatches: {},
  }
}

// ===========================================================================
section('A. 目标只来自组织绑定（不可被调用方劫持）+ 必填校验')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'root-1' })
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'evil-1' })
    await host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })

    const evilBody = {
      action: 'org-dispatch', text: '只给指挥官', requestId: 'd-evil', confirmed: true,
      // 无契约字段：调用方塞入的所有会话标识都必须被忽略
      sessionId: 'evil-1', targetSessionId: 'evil-1', childSessionId: 'evil-1', parentSessionId: 'evil-1', targetSession: 'evil-1',
    }
    const dispatched = await host.call(evilBody)
    const sent = host.calls.find(row => row.channel === 'sessionController.prompt')?.request
    dump('A1', '宿主实际收件人', sent)
    dump('A1', '响应 command', dispatched.command)
    expect('A1', '调用方塞入的 sessionId/targetSessionId/childSessionId 全部被忽略，只投递给绑定的指挥官主会话',
      dispatched.ok === true && sent?.sessionId === 'commander-1'
      && dispatched.command.targetSessionId === 'commander-1'
      && !JSON.stringify(sent).includes('evil-1'))
    expect('A2', '响应 delivery 标明 session-controller-prompt / parentSessionId=null',
      sameJson(dispatched.delivery, { mechanism: 'session-controller-prompt', parentSessionId: null, childSessionId: 'commander-1', available: true, reason: null }))
    expect('A3', 'command 字段完整（commandId/requestId/workspaceId/target/textHash/acceptedAt）',
      typeof dispatched.command.commandId === 'string' && dispatched.command.requestId === 'd-evil'
      && dispatched.command.workspaceId === host.workspace.id && dispatched.command.target === 'commander'
      && dispatched.command.textHash === sha('只给指挥官') && typeof dispatched.command.acceptedAt === 'string')
    expect('A4', '宿主调用参数：requestId/sessionId/mode=queue/content=[text]',
      sent.requestId === 'd-evil' && sent.mode === 'queue'
      && sameJson(sent.content, [{ type: 'text', text: '只给指挥官' }]))

    // target 只能是指定枚举
    const callsBefore = host.calls.length
    await expectReject('A5', 'target=会话 id（commander-1）→ 400，不投递',
      host.call({ action: 'org-dispatch', text: 'x', requestId: 'd-t1', confirmed: true, target: 'commander-1' }), 400, /不是当前项目模板里的角色/)
    await expectReject('A5b', 'target=overall-commander → 400', host.call({ action: 'org-dispatch', text: 'x', requestId: 'd-t2', confirmed: true, target: 'overall-commander' }), 400)
    await expectReject('A5c', 'target=evil-1 → 400', host.call({ action: 'org-dispatch', text: 'x', requestId: 'd-t3', confirmed: true, target: 'evil-1' }), 400)
    expect('A5d', '被拒的 target 没有产生任何宿主调用', host.calls.length === callsBefore)

    // 必填参数
    await expectReject('A6', '缺 confirmed → 400', host.call({ action: 'org-dispatch', text: 'x', requestId: 'd-v1' }), 400, /明确确认/)
    await expectReject('A6b', 'confirmed=false → 400', host.call({ action: 'org-dispatch', text: 'x', requestId: 'd-v2', confirmed: false }), 400)
    await expectReject('A6c', '缺 requestId → 400', host.call({ action: 'org-dispatch', text: 'x', confirmed: true }), 400, /requestId/)
    await expectReject('A6d', 'requestId 超 200 → 400', host.call({ action: 'org-dispatch', text: 'x', requestId: 'r'.repeat(201), confirmed: true }), 400)
    await expectReject('A6e', '缺 text → 400', host.call({ action: 'org-dispatch', requestId: 'd-v3', confirmed: true }), 400)
    await expectReject('A6f', 'text 全空白 → 400', host.call({ action: 'org-dispatch', text: '   ', requestId: 'd-v4', confirmed: true }), 400)
    await expectReject('A6g', 'text 超 30000 → 400', host.call({ action: 'org-dispatch', text: 'x'.repeat(30001), requestId: 'd-v5', confirmed: true }), 400)
    await expectReject('A6h', 'body 非对象 → 400', host.request(null), 400)
    await expectReject('A6i', 'target 非字符串 → 400', host.call({ action: 'org-dispatch', text: 'x', requestId: 'd-v6', confirmed: true, target: 42 }), 400)

    // workspace / 落盘
    await expectReject('A7', '未注册工作区 → 403', host.request({ action: 'org-dispatch', workspaceId: 'nope', text: 'x', requestId: 'd-w1', confirmed: true }), 403)
    const empty = await makeHost({ workspaceId: 'ws-empty' })
    try {
      empty.addSession({ id: 'cmd-e' })
      await expectReject('A7b', '项目尚未落盘 → 409「尚未落盘组织模型」',
        empty.call({ action: 'org-dispatch', text: 'x', requestId: 'd-w2', confirmed: true }), 409, /尚未落盘组织模型/)
      expect('A7c', '被拒时不写 org.json，也无宿主调用', (await empty.readText()) === null && empty.calls.length === 0)
    } finally { await empty.cleanup() }
  } finally { await host.cleanup() }
}

// ===========================================================================
section('B. 未绑定 / 不可投递 → 409；角色目标校验')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    host.addSession({ id: 'other-root' })
    host.addSession({ id: 'child-y', parentSession: 'other-root', origin: 'subagent' })
    // 指挥官未绑定（但项目已落盘）
    await host.call({ action: 'org-profile', profileId: 'dev', confirmed: true, requestId: host.nextId() })
    await expectReject('B1', '指挥官未绑定 → 409', host.call({ action: 'org-dispatch', text: 'x', requestId: 'b-1', confirmed: true }), 409, /尚未绑定项目指挥官/)
    expect('B1b', '被拒时零宿主调用', host.calls.length === 0)

    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const before = host.calls.length
    await expectReject('B2', '角色未绑定 → 409', host.call({ action: 'org-dispatch', target: 'analyst', text: 'x', requestId: 'b-2', confirmed: true }), 409, /尚未绑定会话/)
    // 手工文件：角色绑到别的父会话的子会话 → 409 且不投递
    await host.writeRaw(rawModel(host.workspace.id, { commander: binding('commander-1'), roles: { analyst: binding('child-y') } }))
    const view = await host.call({ action: 'org' })
    expect('B2b', '角色非指挥官直系子会话：delivery.available=false 且 reason 说明',
      view.org.project.roles.analyst?.delivery?.available === false
      && /直接子会话/.test(view.org.project.roles.analyst.delivery.reason))
    await expectReject('B2c', '角色非指挥官直系子会话 → 409', host.call({ action: 'org-dispatch', target: 'analyst', text: 'x', requestId: 'b-3', confirmed: true }), 409, /直接子会话/)
    expect('B2d', 'B2/B2c 都没有宿主调用', host.calls.length === before)

    // 指挥官被写成子会话（手工/迁移文件）→ 不可投递 + 方案 B 提示
    await host.writeRaw(rawModel(host.workspace.id, { commander: binding('child-1') }))
    const childView = await host.call({ action: 'org' })
    expect('B3', '指挥官绑成子会话：delivery.available=false、reason 含方案 B',
      childView.org.project.commander.delivery.available === false
      && /方案 B/.test(childView.org.project.commander.delivery.reason))
    await expectReject('B3b', '指挥官非主会话 → 409 且不投递', host.call({ action: 'org-dispatch', text: 'x', requestId: 'b-4', confirmed: true }), 409, /方案 B/)
    expect('B3c', '仍未产生宿主调用', host.calls.length === before)

    // 指挥官绑定但宿主查不到 header
    await host.writeRaw(rawModel(host.workspace.id, { commander: binding('ghost-1') }))
    const ghostView = await host.call({ action: 'org' })
    expect('B4', '无 header：delivery.available=false、reason 含 header',
      ghostView.org.project.commander.delivery.available === false
      && /header/.test(ghostView.org.project.commander.delivery.reason))
    await expectReject('B4b', '无 header → 409', host.call({ action: 'org-dispatch', text: 'x', requestId: 'b-5', confirmed: true }), 409, /不可投递/)

    // 恢复正式绑定后：角色正例走 subagents.prompt
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    host.calls.length = 0
    const roleDispatch = await host.call({ action: 'org-dispatch', target: 'analyst', text: '拆解需求', requestId: 'b-6', confirmed: true })
    const roleSent = host.calls.find(row => row.channel === 'subagents.prompt')?.request
    dump('B5', '角色投递宿主参数', roleSent)
    expect('B5', '角色目标：subagents.prompt，parent/child/mode/delivery 正确',
      roleDispatch.ok === true
      && roleSent.parentSessionId === 'commander-1' && roleSent.childSessionId === 'child-1'
      && roleSent.mode === 'continuable' && roleSent.delivery === 'queue'
      && sameJson(roleSent.content, [{ type: 'text', text: '拆解需求' }]))
    expect('B5b', '角色响应 delivery=subagent-prompt 且 parentSessionId=指挥官',
      sameJson(roleDispatch.delivery, { mechanism: 'subagent-prompt', parentSessionId: 'commander-1', childSessionId: 'child-1', available: true, reason: null }))

    // 宿主没有 sessionController
    const noCtrl = await makeHost({ workspaceId: 'ws-noctrl', withController: false })
    try {
      noCtrl.addSession({ id: 'cmd-nc' })
      await noCtrl.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-nc', confirmed: true, requestId: noCtrl.nextId() })
      const ncView = await noCtrl.call({ action: 'org' })
      expect('B6', '宿主无 sessionController.prompt：delivery.available=false、reason 指明缺服务',
        ncView.org.project.commander.delivery.available === false
        && /sessionController\.prompt/.test(ncView.org.project.commander.delivery.reason))
      await expectReject('B6b', '宿主缺服务 → 409 且不投递',
        noCtrl.call({ action: 'org-dispatch', text: 'x', requestId: 'b-7', confirmed: true }), 409, /sessionController\.prompt/)
      expect('B6c', '无宿主调用', noCtrl.calls.length === 0)
    } finally { await noCtrl.cleanup() }
  } finally { await host.cleanup() }
}

// ===========================================================================
section('C. 时序：outcomes.register 严格早于投递（且已落盘）')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    host.calls.length = 0
    const dispatched = await host.call({ action: 'org-dispatch', text: '时序验证', requestId: 'c-1', confirmed: true, declaredBy: 'probe' })
    dump('C1', '调用顺序', host.calls.map(row => row.channel))
    expect('C1', '调用顺序 = outcomes.register → sessionController.prompt',
      sameJson(host.calls.map(row => row.channel), ['outcomes.register', 'sessionController.prompt']))
    dump('C1b', '投递瞬间 outcome 状态', host.outcomeSeenAtPrompt?.state)
    expect('C1b', '宿主 prompt 执行时 outcome 记录已经落库（state=registered）',
      host.outcomeSeenAtPrompt?.state === 'registered')
    expect('C2', 'register 入参：requestId/commandId/workspaceId/parentSessionId(null)/childSessionId/textHash',
      (() => {
        const reg = host.calls.find(row => row.channel === 'outcomes.register')?.input
        return reg.requestId === 'c-1' && reg.workspaceId === host.workspace.id
          && reg.parentSessionId === null && reg.childSessionId === 'commander-1'
          && reg.textHash === sha('时序验证') && typeof reg.commandId === 'string'
      })())
    expect('C3', '响应 outcome 是注册后快照（state=registered、childSessionId 正确）',
      dispatched.outcome?.state === 'registered' && dispatched.outcome?.childSessionId === 'commander-1')

    // register 抛错：不投递、不写回执
    const failHost = await makeHost({ workspaceId: 'ws-regfail' })
    try {
      failHost.addSession({ id: 'cmd-r' })
      await failHost.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-r', confirmed: true, requestId: failHost.nextId() })
      const beforeText = await failHost.readText()
      failHost.modes.register = 'throw'
      failHost.calls.length = 0
      const rejected = await expectReject('C4', 'outcomes.register 抛错 → 503「结局归因注册失败」',
        failHost.call({ action: 'org-dispatch', text: 'x', requestId: 'c-reg', confirmed: true }), 503, /结局归因注册失败/)
      dump('C4', 'error', rejected.message)
      expect('C4b', 'register 失败后没有调用宿主投递（只有 register 一条）',
        sameJson(failHost.calls.map(row => row.channel), ['outcomes.register']))
      expect('C4c', 'register 失败不写成功回执（org.json 字节不变、dispatches 为空）',
        (await failHost.readText()) === beforeText
        && sameJson((await failHost.readOrg()).dispatches ?? {}, {}))
    } finally { await failHost.cleanup() }
  } finally { await host.cleanup() }
}

// ===========================================================================
section('D. 宿主拒绝 → 503、不写成功回执、可安全重试')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const before = await host.readText()
    host.modes.controller = 'throw'
    host.calls.length = 0
    const body = { action: 'org-dispatch', text: '会被宿主拒绝', requestId: 'd-hostfail', confirmed: true }
    const rejected = await expectReject('D1', '宿主拒绝（resume/投递失败）→ 503「宿主拒绝投递」',
      host.call(body), 503, /宿主拒绝投递/)
    dump('D1', 'error', rejected.message)
    const afterFail = await host.readOrg()
    expect('D2', '失败不写成功回执：dispatches 为空、org.json 字节不变',
      sameJson(afterFail.dispatches ?? {}, {}) && (await host.readText()) === before)
    expect('D3', '失败前 register 已发生、投递只尝试一次',
      sameJson(host.calls.map(row => row.channel), ['outcomes.register', 'sessionController.prompt']))
    expect('D4', 'outcome 仍停在 registered（不伪造完成）',
      host.recorded.describe({ workspaceId: host.workspace.id, requestId: 'd-hostfail' })?.state === 'registered')

    // 宿主恢复后同 requestId 可再次投递（失败未占用 requestId）
    host.modes.controller = 'ok'
    host.calls.length = 0
    const retried = await host.call(body)
    expect('D5', '宿主恢复后同 requestId 重试 → 200，且只投递一次',
      retried.ok === true && retried.accepted === true
      && host.calls.filter(row => row.channel === 'sessionController.prompt').length === 1)
    const afterRetry = await host.readOrg()
    expect('D6', '重试成功后才写 dispatches 回执', typeof afterRetry.dispatches?.['d-hostfail']?.fingerprint === 'string'
      && afterRetry.dispatches['d-hostfail'].response?.accepted === true)
    // 失败后重试：register 会返回首次登记（duplicate），但 dispatch 每次都生成新 commandId
    dump('D8', '重试后 commandId 对比', {
      responseCommandId: retried.command?.commandId,
      outcomeCommandId: retried.outcome?.commandId,
    })
    expect('D8', '发现：失败后重试成功时，response.command.commandId 与 outcome.commandId 不一致（register 返回首发记录被忽略）',
      retried.command?.commandId !== retried.outcome?.commandId)

    // 角色投递宿主拒绝（父 Agent 不活）
    await host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    host.modes.subagents = 'throw'
    host.calls.length = 0
    const roleFail = await expectReject('D7', '角色投递宿主拒绝（父会话不活）→ 503，不写回执',
      host.call({ action: 'org-dispatch', target: 'analyst', text: 'x', requestId: 'd-rolefail', confirmed: true }), 503, /宿主拒绝投递/)
    dump('D7', 'error', roleFail.message)
    const afterRoleFail = await host.readOrg()
    expect('D7b', '角色失败同样不写回执', !('d-rolefail' in (afterRoleFail.dispatches ?? {})))
  } finally { await host.cleanup() }
}

// ===========================================================================
section('E. 幂等：同载荷重放（含重启）、异载荷 409、并发')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    const body = { action: 'org-dispatch', text: '只下发一次', requestId: 'e-1', confirmed: true, declaredBy: 'probe' }
    const first = await host.call(body)
    host.calls.length = 0
    const second = await host.call(body)
    dump('E1', '重放响应与首次深等', sameJson(second, first))
    expect('E1', '同 requestId 同载荷重放 = 首次结果（深等），不再投递/不再注册',
      sameJson(second, first) && host.calls.length === 0)
    expect('E1b', '首次响应与 JSON 往返后深等（回执归一化）',
      sameJson(first, JSON.parse(JSON.stringify(first))))

    await expectReject('E2', '同 requestId 不同文本 → 409', host.call({ ...body, text: '不同文本' }), 409, /不同的组织指令/)
    await expectReject('E2b', '同 requestId 不同 target → 409', host.call({ ...body, target: 'analyst' }), 409, /不同的组织指令/)
    await expectReject('E2c', '同 requestId 不同 declaredBy → 409', host.call({ ...body, declaredBy: '别人' }), 409, /不同的组织指令/)
    expect('E2d', '冲突不产生投递', host.calls.length === 0)

    // 重启（新模型实例）仍能重放
    host.setModel(host.makeModel())
    host.calls.length = 0
    const restarted = await host.call(body)
    expect('E3', '新建模型实例（模拟重启）从 org.json.dispatches 重放首次结果',
      sameJson(restarted, first) && host.calls.length === 0)

    // 其它写操作后回执仍在
    await host.call({ action: 'org-bind', kind: 'role', role: 'audit', sessionId: (host.addSession({ id: 'child-audit', parentSession: 'commander-1', origin: 'subagent' })), confirmed: true, requestId: host.nextId() })
    host.setModel(host.makeModel())
    const afterOtherWrite = await host.call(body)
    expect('E3b', '其它 org 写操作之后回执仍可重放', sameJson(afterOtherWrite, first))

    // 并发同 requestId ×5
    const concurrentBody = { action: 'org-dispatch', text: '并发一次', requestId: 'e-conc', confirmed: true }
    const results = await Promise.all(Array.from({ length: 5 }, () => host.call(concurrentBody)))
    expect('E4', '并发 5 次同 requestId：全部成功且响应深等',
      results.every(row => row.ok && sameJson(row, results[0])))
    expect('E4b', '并发下只投递一次、只注册一次',
      host.calls.filter(row => row.channel === 'sessionController.prompt').length === 1
      && host.calls.filter(row => row.channel === 'outcomes.register').length === 1)

    // 并发不同 requestId：各投递一次、各写回执
    host.calls.length = 0
    const two = await Promise.all([
      host.call({ action: 'org-dispatch', text: '并发 A', requestId: 'e-a', confirmed: true }),
      host.call({ action: 'org-dispatch', text: '并发 B', requestId: 'e-b', confirmed: true }),
    ])
    const disk = await host.readOrg()
    expect('E5', '并发不同 requestId：两次投递、两条回执',
      two.every(row => row.ok === true)
      && host.calls.filter(row => row.channel === 'sessionController.prompt').length === 2
      && 'e-a' in disk.dispatches && 'e-b' in disk.dispatches)

    // 与 requests 分表：同一 id 可分别用于 bind 与 dispatch
    const shared = await host.call({ action: 'org-dispatch', text: '分表验证', requestId: 'shared-1', confirmed: true })
    const shared2 = await host.call({ action: 'org-dispatch', text: '分表验证', requestId: 'shared-1', confirmed: true })
    const sharedDisk = await host.readOrg()
    expect('E6', 'dispatches 与 requests 分表（dispatch 回执不写 requests）',
      shared.ok === true && sameJson(shared2, shared)
      && typeof sharedDisk.dispatches['shared-1']?.fingerprint === 'string'
      && !('shared-1' in (sharedDisk.requests ?? {})))
  } finally { await host.cleanup() }
}

// ===========================================================================
section('F. "可投递"口径：可寻址但未活 ≠ 必然成功（失败为 503）')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'commander-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    // 冷会话：从实时集合移除，header 仍在持久化层
    host.live.delete('commander-1')
    const coldView = await host.call({ action: 'org' })
    dump('F1', '冷指挥官绑定视图', {
      live: coldView.org.project.commander.live,
      delivery: coldView.org.project.commander.delivery,
    })
    expect('F1', '冷指挥官：live=false，但 delivery.available=true（可寻址，宿主可 resume）',
      coldView.org.project.commander.live === false
      && coldView.org.project.commander.delivery.available === true)
    const coldDispatch = await host.call({ action: 'org-dispatch', text: '冷会话投递', requestId: 'f-1', confirmed: true })
    expect('F1b', '冷指挥官投递：宿主接受时返回 200（不是凭 live 拒绝）',
      coldDispatch.ok === true && coldDispatch.accepted === true)

    // 宿主 resume 失败 → 503（可区分，不是假成功）
    const cold2 = await makeHost({ workspaceId: 'ws-cold2' })
    try {
      cold2.addSession({ id: 'cmd-c', liveSession: true })
      await cold2.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-c', confirmed: true, requestId: cold2.nextId() })
      cold2.live.delete('cmd-c')
      cold2.modes.controller = 'throw'
      const rejected = await expectReject('F2', '冷指挥官 resume 失败 → 503，且不写成功回执',
        cold2.call({ action: 'org-dispatch', text: 'x', requestId: 'f-2', confirmed: true }), 503, /宿主拒绝投递/)
      dump('F2', 'error', rejected.message)
      expect('F2b', '失败无回执', !('f-2' in ((await cold2.readOrg()).dispatches ?? {})))
    } finally { await cold2.cleanup() }

    // 角色：指挥官不活时 delivery.available 仍为 true（可寻址），但宿主会拒绝 → 503
    await host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    const roleView = await host.call({ action: 'org' })
    dump('F3', '冷指挥官下的角色 delivery', roleView.org.project.roles.analyst.delivery)
    expect('F3', '角色可寻址（父会话已绑定）→ delivery.available=true',
      roleView.org.project.roles.analyst.delivery.available === true)
    host.modes.subagents = 'throw'
    const roleRejected = await expectReject('F3b', '角色投递在指挥官 Agent 不活时由宿主拒绝 → 503（不会伪造成功）',
      host.call({ action: 'org-dispatch', target: 'analyst', text: 'x', requestId: 'f-3', confirmed: true }), 503)
    dump('F3b', 'error', roleRejected.message)
    expect('F3c', '角色失败不写回执', !('f-3' in ((await host.readOrg()).dispatches ?? {})))
    host.modes.subagents = 'ok'

    // 文件层绑定一个不在 workspace.sessionIds 的会话（既有语义：dispatch 不重复校验成员）
    const outside = await makeHost({ workspaceId: 'ws-outside' })
    try {
      outside.addSession({ id: 'cmd-o' })
      outside.headers.set('child-outside', { title: '外部子会话', cwd: outside.root, parentSession: 'cmd-o', origin: 'subagent' })
      outside.live.add('child-outside') // 有 header、有 live，但不在 sessionIds
      await outside.writeRaw(rawModel(outside.workspace.id, { commander: binding('cmd-o'), roles: { analyst: binding('child-outside') } }))
      const outView = await outside.call({ action: 'org' })
      expect('F4', '文件层绑定的会话不在 workspace.sessionIds 时仍报告可寻址（dispatch 不重复成员校验，doc §未覆盖7）',
        outView.org.project.roles.analyst.delivery.available === true)
      const outDispatch = await outside.call({ action: 'org-dispatch', target: 'analyst', text: 'x', requestId: 'f-4', confirmed: true })
      expect('F4b', '该绑定可投递（由宿主 lineage 与 header 判定，不依赖 sessionIds）', outDispatch.ok === true)
    } finally { await outside.cleanup() }
  } finally { await host.cleanup() }
}

// ===========================================================================
section('G. org 读接口 delivery 字段 + 只读不写盘')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'root-1' })
    host.addSession({ id: 'commander-1' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    const before = { text: await host.readText(), mtime: await host.mtime() }
    const view = await host.call({ action: 'org' })
    expect('G1', '总指挥/指挥官/角色绑定都带 delivery；空槽位仍为 null',
      view.org.overallCommander.delivery.available === true
      && view.org.project.commander.delivery.available === true
      && view.org.project.roles.analyst.delivery.available === true
      && view.org.project.roles.audit === null)
    expect('G2', 'delivery 结构字段完整',
      ['available', 'mechanism', 'parentSessionId', 'childSessionId', 'reason'].every(key => key in view.org.project.commander.delivery))
    await host.call({ action: 'org' })
    await host.call({ action: 'org' })
    await host.call({ action: 'org' })
    const after = { text: await host.readText(), mtime: await host.mtime() }
    expect('G3', '读三次后仍字节/mtime 不变（delivery 是只读派生）', after.text === before.text && after.mtime === before.mtime)
    expect('G4', 'org 既有字段未被破坏（version/profile/roles/templates）',
      view.org.version === 2 && view.org.project.profile.id === 'dev'
      && sameJson(view.templates.map(t => t.id), ['dev', 'marketing', 'business-analysis']))
  } finally { await host.cleanup() }
}

// ===========================================================================
section('H. HTTP 接线（workspace src/index.js + Schema stub）')
// ===========================================================================
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return { url: SCHEMA_STUB, shortCircuit: true }
    return next(specifier, context)
  },
})
{
  const root = await mkdtemp(join(tmpdir(), 'v08-org-003-route-'))
  try {
    const workspace = { id: 'ws-rt', title: '路由探针', path: root, sessionIds: ['commander-1', 'child-1', 'evil-1'] }
    const headers = new Map([
      ['commander-1', { title: '指挥官', cwd: root, parentSession: null, origin: 'user' }],
      ['child-1', { title: '角色', cwd: root, parentSession: 'commander-1', origin: 'subagent' }],
      ['evil-1', { title: 'evil', cwd: root, parentSession: null, origin: 'user' }],
    ])
    const live = new Set(['commander-1', 'child-1', 'evil-1'])
    const calls = []
    let modes = { controller: 'ok', subagents: 'ok' }
    let route
    const ctx = {
      connection: { fetch: { register: value => { route = value } } },
      workspaceRegistry: { get: id => (id === workspace.id ? workspace : undefined), list: () => [workspace] },
      agents: {
        get: id => {
          if (!live.has(id)) return undefined
          const header = headers.get(id)
          return { id, header, session: { header, snapshotEvents: () => [{ type: 'turn/end' }] } }
        },
      },
      sessions: { get: () => undefined },
      sessionPersistence: { stat: async id => (headers.has(id) ? { header: headers.get(id) } : undefined) },
      subagents: {
        prompt: async request => {
          calls.push({ channel: 'subagents.prompt', request })
          if (modes.subagents === 'throw') throw new Error('subagent/parent-unavailable')
          return { messageId: 'm' }
        },
      },
      sessionController: {
        prompt: async request => {
          calls.push({ channel: 'sessionController.prompt', request })
          if (modes.controller === 'throw') throw new Error('session/not-found')
          return { accepted: true }
        },
      },
      logger: { warn() {} },
    }
    const indexModule = await import(IDX_SRC)
    indexModule.apply(ctx, { workspaceRoot: root, python: PYTHON })
    const post = async body => {
      const response = await route.fetch(new Request('http://probe/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
      return { status: response.status, body: await response.json() }
    }
    const get = await (await route.fetch(new Request('http://probe/api/agent-team'))).json()
    dump('H1', 'capabilities', get.capabilities)
    expect('H1', 'GET capabilities 含 org-dispatch', get.capabilities.includes('org-dispatch'))
    const bind = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'commander', sessionId: 'commander-1', confirmed: true, requestId: 'h-bind' })
    expect('H2', 'POST org-bind 指挥官 → 200', bind.status === 200)
    calls.length = 0
    const dispatched = await post({ action: 'org-dispatch', workspaceId: workspace.id, text: 'HTTP 下发', requestId: 'h-dispatch', confirmed: true, sessionId: 'evil-1', targetSessionId: 'evil-1' })
    expect('H3', 'POST org-dispatch → 200，塞入的 sessionId 不改变收件人',
      dispatched.status === 200 && dispatched.body.ok === true
      && calls[0]?.request?.sessionId === 'commander-1')
    const replayHttp = await post({ action: 'org-dispatch', workspaceId: workspace.id, text: 'HTTP 下发', requestId: 'h-dispatch', confirmed: true })
    expect('H3b', 'HTTP 重放同 requestId → 200 且深等、不重复投递',
      replayHttp.status === 200 && sameJson(replayHttp.body, dispatched.body)
      && calls.filter(row => row.channel === 'sessionController.prompt').length === 1)
    const badTarget = await post({ action: 'org-dispatch', workspaceId: workspace.id, text: 'x', requestId: 'h-t', confirmed: true, target: 'evil-1' })
    expect('H4', 'POST 未知 target → 400', badTarget.status === 400)
    const noConfirm = await post({ action: 'org-dispatch', workspaceId: workspace.id, text: 'x', requestId: 'h-nc' })
    expect('H4b', 'POST 缺 confirmed → 400', noConfirm.status === 400)
    modes.controller = 'throw'
    const hostFail = await post({ action: 'org-dispatch', workspaceId: workspace.id, text: 'x', requestId: 'h-fail', confirmed: true })
    expect('H5', 'POST 宿主拒绝 → 503 且错误文案透出',
      hostFail.status === 503 && /宿主拒绝投递/.test(hostFail.body.error ?? ''))
    modes.controller = 'ok'
    const bindRole = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: 'h-bind-role' })
    expect('H6', 'POST org-bind 角色 → 200', bindRole.status === 200)
    const rolePost = await post({ action: 'org-dispatch', workspaceId: workspace.id, target: 'analyst', text: '角色 HTTP', requestId: 'h-role', confirmed: true })
    expect('H6b', 'POST 角色目标 → 200 且走 subagents.prompt',
      rolePost.status === 200 && calls.some(row => row.channel === 'subagents.prompt' && row.request.childSessionId === 'child-1'))
    const unknown = await post({ action: 'org-dispatch', workspaceId: 'nope', text: 'x', requestId: 'h-u', confirmed: true })
    expect('H7', 'POST 未知工作区 → 403', unknown.status === 403)
    const disk = JSON.parse(await readFile(join(root, '.agent-team-manager', 'org.json'), 'utf8'))
    expect('H8', 'HTTP 成功投递写入 dispatches 回执',
      disk.dispatches?.['h-dispatch']?.response?.accepted === true
      && disk.dispatches?.['h-role']?.response?.target === 'analyst')
  } finally {
    await rm(root, { recursive: true, force: true, maxRetries: 10, retryDelay: 50 })
  }
}

// ===========================================================================
section('SUMMARY')
// ===========================================================================
log(`finished_at: ${new Date().toISOString()}`)
log(`cases=${total} pass=${pass} fail=${fail}`)
await writeFile(OUT, `${lines.join('\n')}\n`, 'utf8')
console.log(`\nwrote ${OUT}`)
if (fail > 0) process.exitCode = 1


