// V08-ORG-001 v2 (组织模型 + 角色模板) — 独立复审探针
// 只读审计：不修改 src/test/账本；只在系统临时目录写入 .agent-team-manager/org.json，
// 并把原始输出写到本目录下的 v08-org-001-review-utf8.txt。
//
// 运行：
//   node projects/workbench-v08/artifacts/v08-org-001-review-probe.mjs
// 环境：
//   TEAM_TEST_PYTHON 指向随包 Python（仅路由段需要）
//   DSH_PROFILE_DIR  指向 web profile（本探针用 test-only Schema stub，不读取 profile 副本）
//
// 探针不 import 作者的 test/org-model.test.js；它直接 import 被测源文件并自建上下文。

import { fileURLToPath, pathToFileURL } from 'node:url'
import { mkdtemp, mkdir, writeFile, readFile, stat, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { createHash } from 'node:crypto'
import { registerHooks } from 'node:module'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const OUT = process.argv[2] || join(HERE, 'v08-org-001-review-utf8.txt')
const ORG_SRC = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'org-model.js')).href
const IDX_SRC = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'index.js')).href
const SCHEMA_STUB = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'test', 'p0-support', 'schema-stub.js')).href
const PYTHON = process.env.TEAM_TEST_PYTHON
  || join(process.env.LOCALAPPDATA || '', 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe')

const lines = []
let pass = 0
let fail = 0
let total = 0
function log(line = '') { lines.push(line); console.log(line) }
function dump(tag, label, value) {
  const text = typeof value === 'string' ? value : JSON.stringify(value)
  log(`      ${tag} ${label}: ${text}`)
}
function expect(id, desc, ok, detail = '') {
  total += 1
  if (ok) pass += 1
  else fail += 1
  log(`${ok ? 'PASS' : 'FAIL'}  [${id}] ${desc}${detail ? `  || ${detail}` : ''}`)
}
function section(title) { log(''); log(`================ ${title} ================`) }

const startedAt = new Date().toISOString()
log(`V08-ORG-001 v2 independent review probe`)
log(`started_at: ${startedAt}`)
log(`cwd: ${process.cwd()}`)
log(`root: ${ROOT}`)
log(`node: ${process.version}`)
log(`TEAM_TEST_PYTHON: ${PYTHON}`)

const orgModule = await import(ORG_SRC)
const { createOrgModel, ORG_TEMPLATES, ORG_PROFILE_IDS, ORG_ROLES, ORG_ROLE_LABELS } = orgModule
dump('A0', 'org-model exports', Object.keys(orgModule).sort())

// ---------------------------------------------------------------------------
// 与生产相同的 inject 守卫：未在 inject 声明的服务，属性访问必须抛错。
// ---------------------------------------------------------------------------
const INJECT = ['connection', 'workspaceRegistry', 'sessions', 'sessionPersistence', 'subagents']
function guardedContext(services) {
  const base = {
    get: name => services[name],
    logger: { warn() {}, info() {}, error() {} },
    ...services,
  }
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

async function makeHost({ workspaceId = 'ws-probe', title = '探针工作区' } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'v08-org-probe-'))
  const workspace = { id: workspaceId, title, path: root, sessionIds: [] }
  const headers = new Map()
  const live = new Set()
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
  }
  const ctx = guardedContext(services)
  const model = createOrgModel({ root, service: name => ctx.get(name) })
  const orgPath = join(root, '.agent-team-manager', 'org.json')
  let seq = 0
  const nextId = (prefix = 'req') => `${prefix}-${++seq}`
  function addSession({ id, parentSession = null, origin = 'user', title = id, liveSession = true, withHeader = true }) {
    workspace.sessionIds.push(id)
    if (withHeader) headers.set(id, { title, cwd: root, parentSession, origin })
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
  async function cleanup() { await rm(root, { recursive: true, force: true }) }
  return { root, workspace, headers, live, services, ctx, model, orgPath, addSession, call, nextId, readText, readOrg, mtime, cleanup }
}

async function outcome(promise) {
  try { return { ok: true, value: await promise } } catch (error) {
    return { ok: false, status: error?.status, message: error?.message, raw: error }
  }
}
function brief(result) {
  if (result.ok) return `ok changed=${result.value?.changed}`
  return `error status=${result.status} message=${result.message}`
}
async function expectReject(id, desc, promise, status, pattern) {
  const result = await outcome(promise)
  const statusOk = result.ok === false && result.status === status
  const patternOk = !pattern || (typeof result.message === 'string' && pattern.test(result.message))
  expect(id, desc, statusOk && patternOk, brief(result))
  return result
}
const sameJson = (a, b) => JSON.stringify(a) === JSON.stringify(b)
const keys = rows => rows.map(row => row.key)
const hash = text => createHash('sha256').update(text).digest('hex')

// ===========================================================================
section('A. 模板与 profile 语义')
// ===========================================================================
dump('A1', 'ORG_TEMPLATES keys', Object.keys(ORG_TEMPLATES))
expect('A1', '角色表只有 3 个内置模板 dev/marketing/business-analysis（custom 无固定角色表）',
  sameJson(Object.keys(ORG_TEMPLATES), ['dev', 'marketing', 'business-analysis']))
dump('A1b', 'ORG_PROFILE_IDS', ORG_PROFILE_IDS)
expect('A1b', '可选择 profile 共 4 个且含 custom',
  ORG_PROFILE_IDS.length === 4 && ORG_PROFILE_IDS.includes('custom'))
for (const id of ['dev', 'marketing', 'business-analysis']) {
  const template = ORG_TEMPLATES[id]
  dump('A1c', `${id}.label`, template.label)
  dump('A1c', `${id}.roles`, template.roles.map(row => `${row.order}:${row.key}/${row.label}`))
  expect(`A1c-${id}`, `${id} 角色 order 从 1 连续递增且 key/label 非空`,
    template.roles.every((row, index) => row.order === index + 1 && typeof row.key === 'string' && row.key && typeof row.label === 'string' && row.label))
}
expect('A1d', 'dev 六键与作者描述一致',
  sameJson(keys(ORG_TEMPLATES.dev.roles), ['analyst', 'architect', 'frontend', 'backend', 'test', 'audit']))
expect('A1e', 'marketing 六键与作者描述一致',
  sameJson(keys(ORG_TEMPLATES.marketing.roles), ['market-research', 'audience', 'content', 'channel', 'analytics', 'conversion']))
expect('A1f', 'business-analysis 五键与作者描述一致',
  sameJson(keys(ORG_TEMPLATES['business-analysis'].roles), ['requirements', 'process', 'data', 'stakeholders', 'report']))
dump('A1g', 'ORG_ROLES 兼容别名', ORG_ROLES)
expect('A1g', 'ORG_ROLES 等于 dev 六键（仅为兼容别名，不再是全局词表）', sameJson(ORG_ROLES, keys(ORG_TEMPLATES.dev.roles)))
dump('A1h', 'ORG_ROLE_LABELS', ORG_ROLE_LABELS)

// ---- A2：默认 profile 是 default，不冒充 template/manual ----
{
  const host = await makeHost()
  try {
    const before = await host.readText()
    const view = await host.call({ action: 'org' })
    dump('A2', '首次读取 profile', view.org.project.profile)
    expect('A2', '未选择时读取 profile.id=dev 且 source=default（不冒充 template）',
      view.org.project.profile.id === 'dev' && view.org.project.profile.source === 'default' && view.org.project.profile.label === '开发项目')
    expect('A2b', '空项目读取不落盘', before === null && (await host.readText()) === null, `before=${before === null ? 'null' : 'exists'}`)
    expect('A2c', '读取 version=2、migratedFromV1=false、errors=[]',
      view.org.version === 2 && view.org.migratedFromV1 === false && sameJson(view.errors, []))
    expect('A2d', '未绑定：总指挥/指挥官为 null，六槽位全 null（不自动补位）',
      view.org.overallCommander === null && view.org.project.commander === null
      && sameJson(Object.keys(view.org.project.roles), keys(ORG_TEMPLATES.dev.roles))
      && Object.values(view.org.project.roles).every(row => row === null))
  } finally { await host.cleanup() }
}

// ---- A3：dev 六角色绑定、读写、落盘、来源与时点 ----
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'root-1', title: '总指挥' })
    host.addSession({ id: 'cmd-1', title: '项目指挥官' })
    const roleSessions = {
      analyst: 'a-1', architect: 'ar-1', frontend: 'fe-1', backend: 'be-1', test: 't-1', audit: 'au-1',
    }
    for (const role of ORG_ROLES) {
      host.addSession({ id: roleSessions[role], parentSession: 'cmd-1', origin: 'subagent', title: role })
    }
    const overall = await host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    expect('A3', '总指挥绑定 200 且 changed=true', overall.ok === true && overall.changed === true, brief({ ok: true, value: overall }))
    const commander = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    expect('A3b', '项目指挥官绑定 200', commander.ok === true && commander.org.project.commander.sessionId === 'cmd-1')
    for (const role of ORG_ROLES) {
      const bound = await host.call({ action: 'org-bind', kind: 'role', role, sessionId: roleSessions[role], confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
      if (!bound.ok) expect(`A3c-${role}`, `${role} 绑定失败`, false, brief({ ok: false, status: bound.status, message: bound.message }))
    }
    const view = await host.call({ action: 'org' })
    const slot = view.org.project.roles.analyst
    dump('A3d', 'analyst 槽位', slot)
    expect('A3d', '六角色绑定读回，槽位含 sessionId/declaredAt/declaredBy/source=manual',
      ORG_ROLES.every(role => view.org.project.roles[role]?.sessionId === roleSessions[role])
      && typeof slot.declaredAt === 'string' && slot.declaredBy === 'operator' && slot.source === 'manual')
    expect('A3e', '只读视图带宿主实时状态 live=true / activity / header',
      slot.live === true && slot.activity === 'idle' && slot.header.parentId === 'cmd-1' && slot.header.title === 'analyst')
    expect('A3f', '读取仍是 source=default，未因绑定而冒充 template', view.org.project.profile.source === 'default')
    const disk = await host.readOrg()
    dump('A3g', 'disk.projects[ws].profile', disk.projects[host.workspace.id].profile)
    expect('A3g', '落盘 version=2、profile.source=default、六键绑定齐全',
      disk.version === 2 && disk.projects[host.workspace.id].profile.source === 'default'
      && ORG_ROLES.every(role => disk.projects[host.workspace.id].roles[role]?.sessionId === roleSessions[role]))
    dump('A3h', 'disk project history actions', disk.projects[host.workspace.id].history.map(row => `${row.action}/${row.kind}/${row.role ?? '-'}`))
    expect('A3h', 'history 记录每次绑定（项目 7 条 = 指挥官 1 + 角色 6；顶层 1 条 = 总指挥）',
      disk.projects[host.workspace.id].history.length === 7 && disk.history.length === 1)
    expect('A3i', 'org 读接口同时返回 profile.roles 定义与 roles 绑定值',
      sameJson(keys(view.org.project.profile.roles), keys(ORG_TEMPLATES.dev.roles))
      && sameJson(Object.keys(view.org.project.roles), keys(ORG_TEMPLATES.dev.roles)))
    // inject 守卫确实生效
    let guardThrew = false
    try { void host.ctx.agents } catch { guardThrew = true }
    expect('A3j', 'inject 守卫生效（直接 ctx.agents 抛错），org 仍可通过 ctx.get 取服务', guardThrew)
    expect('A3k', '总指挥读回带 live/activity/header', view.org.overallCommander.live === true
      && view.org.overallCommander.header.title === '总指挥')
    // 冷会话：宿主实时集合里没有，但持久化 header 仍在（会话关闭/掉线后的真实场景）
    host.live.delete('a-1')
    const cold = await host.call({ action: 'org' })
    dump('A3l', '冷会话槽位', cold.org.project.roles.analyst)
    expect('A3l', '会话不在实时集合、仅持久化 header 时可读：live=false、activity=inactive、header 来自持久化',
      cold.org.project.roles.analyst?.sessionId === 'a-1'
      && cold.org.project.roles.analyst?.live === false
      && cold.org.project.roles.analyst?.activity === 'inactive'
      && cold.org.project.roles.analyst?.header?.title === 'analyst'
      && cold.org.project.roles.analyst?.header?.parentId === 'cmd-1')
  } finally { await host.cleanup() }
}

// ---- A4：切到 marketing ----
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'a-1', parentSession: 'cmd-1', origin: 'subagent' })
    host.addSession({ id: 'ar-1', parentSession: 'cmd-1', origin: 'subagent' })
    host.addSession({ id: 'mr-1', parentSession: 'cmd-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'a-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    await host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'ar-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    const beforeText = await host.readText()
    const switched = await host.call({ action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    dump('A4', 'switch 后 profile', switched.org.project.profile)
    expect('A4', 'profile 变为 marketing（id/label/source=template）',
      switched.org.project.profile.id === 'marketing' && switched.org.project.profile.label === '市场营销项目' && switched.org.project.profile.source === 'template')
    expect('A4b', 'profile.roles 变为 marketing 六键', sameJson(keys(switched.org.project.profile.roles), keys(ORG_TEMPLATES.marketing.roles)))
    expect('A4c', 'roles 槽位随模板变为 marketing 六键，旧 key 消失',
      sameJson(Object.keys(switched.org.project.roles), keys(ORG_TEMPLATES.marketing.roles))
      && !('analyst' in switched.org.project.roles) && !('architect' in switched.org.project.roles))
    dump('A4d', 'unbound', switched.unbound)
    expect('A4d', '旧 analyst/architect 绑定被解绑并列入 unbound（带 sessionId）',
      sameJson(switched.unbound.map(row => row.key).sort(), ['analyst', 'architect'])
      && switched.unbound.every(row => typeof row.sessionId === 'string' && row.sessionId))
    const unbindRows = switched.org.project.history.filter(row => row.action === 'unbind' && row.reason === 'profile-changed')
    dump('A4e', 'profile-changed history', unbindRows)
    expect('A4e', '写 reason=profile-changed 的 unbind history（2 条，role/sessionId 正确）',
      unbindRows.length === 2
      && unbindRows.some(row => row.role === 'analyst' && row.sessionId === 'a-1' && row.kind === 'role')
      && unbindRows.some(row => row.role === 'architect' && row.sessionId === 'ar-1' && row.kind === 'role'))
    const profileRows = switched.org.project.history.filter(row => row.action === 'profile')
    dump('A4f', 'profile history', profileRows)
    expect('A4f', '写 1 条 profile history（profileId=marketing，fromProfileId=dev）',
      profileRows.length === 1 && profileRows[0].profileId === 'marketing' && profileRows[0].fromProfileId === 'dev')
    expect('A4g', 'notice 说明已解绑', typeof switched.notice === 'string' && /已解绑/.test(switched.notice), switched.notice)
    const market = await host.call({ action: 'org-bind', kind: 'role', role: 'market-research', sessionId: 'mr-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    expect('A4h', 'marketing 角色 market-research 可绑定',
      market.ok === true && market.org.project.roles['market-research']?.sessionId === 'mr-1')
    const disk = await host.readOrg()
    expect('A4i', '落盘 profile 为 marketing/template 且不含 analyst 槽位',
      disk.projects[host.workspace.id].profile.id === 'marketing'
      && disk.projects[host.workspace.id].profile.source === 'template'
      && !('analyst' in disk.projects[host.workspace.id].roles))
    dump('A4j', '切换前文件 sha256/长度', { sha: hash(beforeText), bytes: beforeText.length })

    // ---- A5：同名 key 保留（marketing -> custom，保留 market-research 绑定）----
    const custom = await host.call({
      action: 'org-profile', profileId: 'custom',
      roles: [{ key: 'market-research', label: '市场调研' }, { key: 'extra', label: '额外角色' }],
      confirmed: true, requestId: host.nextId(), declaredBy: 'operator',
    })
    dump('A5', 'custom unbound', custom.unbound)
    expect('A5', '切到 custom 后同名 key market-research 绑定保留（sessionId 不变）',
      custom.org.project.roles['market-research']?.sessionId === 'mr-1')
    expect('A5b', '新 key extra 为 null，且没有产生多余 unbind',
      custom.org.project.roles.extra === null && sameJson(custom.unbound, [])
      && custom.org.project.history.filter(row => row.action === 'unbind' && row.reason === 'profile-changed').length === 2)
    expect('A5c', '自定义 profile source=custom、label=自定义项目',
      custom.org.project.profile.source === 'custom' && custom.org.project.profile.label === '自定义项目')

    // ---- A6：重复选择同一模板 no-op ----
    const repeatMarket = await host.call({ action: 'org-profile', profileId: 'custom', roles: [{ key: 'market-research', label: '市场调研' }, { key: 'extra', label: '额外角色' }], confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    dump('A6', 'repeat custom changed/notice', { changed: repeatMarket.changed, notice: repeatMarket.notice })
    expect('A6', '重复选择同一 custom 为 no-op（changed=false、无新 history）',
      repeatMarket.changed === false && repeatMarket.entry === null
      && repeatMarket.org.project.historyCount === custom.org.project.historyCount)
  } finally { await host.cleanup() }
}

// ---- A7：source default -> template 记一次 changed ----
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'cmd-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    const before = await host.call({ action: 'org' })
    const selected = await host.call({ action: 'org-profile', profileId: 'dev', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    const again = await host.call({ action: 'org-profile', profileId: 'dev', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    dump('A7', 'default -> template', { before: before.org.project.profile.source, selectedChanged: selected.changed, after: selected.org.project.profile.source, againChanged: again.changed })
    expect('A7', 'default→template 记为一次 changed（source 变 template）',
      before.org.project.profile.source === 'default' && selected.changed === true && selected.org.project.profile.source === 'template')
    expect('A7b', '再次选择 dev 为 no-op（changed=false，history 不增加）',
      again.changed === false && again.org.project.historyCount === selected.org.project.historyCount)
    const profileRows = again.org.project.history.filter(row => row.action === 'profile')
    expect('A7c', 'profile history 只有 1 条', profileRows.length === 1)
  } finally { await host.cleanup() }
}

// ===========================================================================
section('B. custom 校验（逐条独立构造非法输入）')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'child-1', parentSession: 'cmd-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    const before = await host.readText()
    const beforeMtime = await host.mtime()
    const invalid = [
      ['B1', '缺 roles 数组', { profileId: 'custom' }],
      ['B2', 'roles 是对象不是数组', { profileId: 'custom', roles: {} }],
      ['B3', 'roles 是字符串', { profileId: 'custom', roles: 'abc' }],
      ['B4', 'roles 空数组', { profileId: 'custom', roles: [] }],
      ['B5', 'roles 13 个（超上限 12）', { profileId: 'custom', roles: Array.from({ length: 13 }, (_, i) => ({ key: `role-${i}`, label: `角色${i}` })) }],
      ['B6', 'key 大写+下划线 Bad_Key', { profileId: 'custom', roles: [{ key: 'Bad_Key', label: '非法' }] }],
      ['B7', 'key 只有 1 位（下限 2）', { profileId: 'custom', roles: [{ key: 'a', label: '短' }] }],
      ['B8', 'key 25 位（上限 24）', { profileId: 'custom', roles: [{ key: 'a'.repeat(25), label: '长' }] }],
      ['B9', 'key 数字开头', { profileId: 'custom', roles: [{ key: '9lead', label: '数字' }] }],
      ['B10', 'key 含空格', { profileId: 'custom', roles: [{ key: 'ab cd', label: '空格' }] }],
      ['B11', 'key 非字符串', { profileId: 'custom', roles: [{ key: 123, label: '数字' }] }],
      ['B12', 'label 空串', { profileId: 'custom', roles: [{ key: 'valid', label: '' }] }],
      ['B13', 'label 全空格（trim 后为空）', { profileId: 'custom', roles: [{ key: 'valid', label: '   ' }] }],
      ['B14', 'label 25 字符（超上限 24）', { profileId: 'custom', roles: [{ key: 'valid', label: 'x'.repeat(25) }] }],
      ['B15', 'label 非字符串', { profileId: 'custom', roles: [{ key: 'valid', label: 42 }] }],
      ['B16', 'key 重复', { profileId: 'custom', roles: [{ key: 'dup', label: '甲' }, { key: 'dup', label: '乙' }] }],
      ['B17', '角色项为 null', { profileId: 'custom', roles: [null] }],
      ['B18', '角色项为数组', { profileId: 'custom', roles: [['a', 'b']] }],
      ['B19', '未知模板 marketing-plus', { profileId: 'marketing-plus' }],
      ['B20', '空 profileId', { profileId: '' }],
      ['B21', '未知模板 custom-plus', { profileId: 'custom-plus', roles: [{ key: 'ab', label: '甲' }] }],
    ]
    for (const [id, desc, payload] of invalid) {
      await expectReject(id, `custom 校验：${desc} → 400`,
        host.call({ action: 'org-profile', ...payload, confirmed: true, requestId: host.nextId() }), 400)
    }
    expect('B22', '全部非法输入都没有写盘（文件内容与 mtime 不变）',
      (await host.readText()) === before && (await host.mtime()) === beforeMtime)
    const still = await host.call({ action: 'org' })
    expect('B23', '非法输入后项目 profile 仍为默认 dev/default，未被污染',
      still.org.project.profile.id === 'dev' && still.org.project.profile.source === 'default')

    // 边界：合法 label 长度按 Unicode 码点计（24 个中文 / 24 个 emoji 应通过，25 个应失败）
    const boundary = await host.call({
      action: 'org-profile', profileId: 'custom',
      roles: [
        { key: 'ab', label: '中'.repeat(24) },
        { key: 'emoji-role', label: '😀'.repeat(24) },
        { key: 'a'.repeat(24), label: 'x' },
      ],
      confirmed: true, requestId: host.nextId(), declaredBy: 'operator',
    })
    dump('B24', 'boundary custom profile roles', boundary.org ? boundary.org.project.profile.roles : boundary)
    expect('B24', '24 个中文/24 个 emoji/24 位 key 的 custom 合法（label 按码点计）',
      boundary.ok === true
      && boundary.org.project.profile.roles[0].label === '中'.repeat(24)
      && boundary.org.project.profile.roles[1].label === '😀'.repeat(24)
      && boundary.org.project.profile.roles[2].key === 'a'.repeat(24))
    const over = await expectReject('B24b', '25 个中文 label → 400',
      host.call({ action: 'org-profile', profileId: 'custom', roles: [{ key: 'ab', label: '中'.repeat(25) }], confirmed: true, requestId: host.nextId() }), 400)
    dump('B24b', 'error text', over.message)

    // 12 个角色（上限）
    const twelve = await host.call({
      action: 'org-profile', profileId: 'custom',
      roles: Array.from({ length: 12 }, (_, i) => ({ key: `role-${i}`, label: `角色${i}` })),
      confirmed: true, requestId: host.nextId(),
    })
    expect('B25', 'custom 12 个角色（上限）合法', twelve.ok === true && twelve.org.project.profile.roles.length === 12)

    // 内置模板忽略传入 roles（设计取舍，记录行为）
    const stray = await host.call({
      action: 'org-profile', profileId: 'dev',
      roles: [{ key: 'garbage', label: '忽略我' }], confirmed: true, requestId: host.nextId(),
    })
    dump('B26', 'dev + 传入垃圾 roles', stray.org.project.profile)
    expect('B26', '内置模板忽略传入 roles，以模板定义为准（已文档化的取舍）',
      stray.ok === true && sameJson(keys(stray.org.project.profile.roles), keys(ORG_TEMPLATES.dev.roles))
      && !('garbage' in stray.org.project.roles))

    // 合法 custom 可绑定与读取
    const legal = await host.call({
      action: 'org-profile', profileId: 'custom',
      roles: [{ key: 'research', label: '调研' }, { key: 'reporting', label: '报告输出' }],
      confirmed: true, requestId: host.nextId(), declaredBy: 'operator',
    })
    expect('B27', '合法 custom 选择成功且 role order 为 1..n',
      legal.ok === true && sameJson(keys(legal.org.project.profile.roles), ['research', 'reporting'])
      && sameJson(legal.org.project.profile.roles.map(row => row.order), [1, 2]))
    const bound = await host.call({ action: 'org-bind', kind: 'role', role: 'research', sessionId: 'child-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    expect('B28', '合法 custom 角色可绑定', bound.ok === true && bound.org.project.roles.research?.sessionId === 'child-1')
    const read = await host.call({ action: 'org' })
    const disk = await host.readOrg()
    expect('B29', '合法 custom 可读回且落盘（profile.source=custom、roles 两键）',
      read.org.project.profile.id === 'custom' && read.org.project.roles.research?.sessionId === 'child-1'
      && disk.projects[host.workspace.id].profile.source === 'custom'
      && sameJson(Object.keys(disk.projects[host.workspace.id].roles), ['research', 'reporting']))
    // 数量下限：1 个角色合法
    const single = await host.call({
      action: 'org-profile', profileId: 'custom', roles: [{ key: 'solo', label: '单角色' }],
      confirmed: true, requestId: host.nextId(),
    })
    expect('B30', 'custom 1 个角色（下限）合法且旧槽位被解绑',
      single.ok === true && sameJson(keys(single.org.project.profile.roles), ['solo'])
      && single.unbound.some(row => row.key === 'research'))
  } finally { await host.cleanup() }
}

// ===========================================================================
section('C. 角色 key 必须属于当前 profile（409 + 可用角色列表）')
// ===========================================================================
{
  const host = await makeHost()
  try {
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'child-1', parentSession: 'cmd-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    await host.call({ action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    const bindBad = await expectReject('C1', 'org-bind 传入不属于 marketing 的 architect → 409',
      host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 409, /当前可用角色/)
    dump('C1', 'error text', bindBad.message)
    const listed = keys(ORG_TEMPLATES.marketing.roles).every(key => bindBad.message.includes(key))
    expect('C1b', '错误信息列全 marketing 六个可用角色', listed)
    const unbindBad = await expectReject('C2', 'org-unbind 传入不属于 marketing 的 architect → 409',
      host.call({ action: 'org-unbind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 409, /当前可用角色/)
    dump('C2', 'error text', unbindBad.message)
    const view = await host.call({ action: 'org' })
    expect('C2b', '被拒后 roles 只有 marketing 槽位且无 architect', !('architect' in view.org.project.roles) && 'market-research' in view.org.project.roles)
    const valid = await host.call({ action: 'org-bind', kind: 'role', role: 'market-research', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    expect('C3', '属于 marketing 的角色可绑定', valid.ok === true && valid.org.project.roles['market-research']?.sessionId === 'child-1')

    // 空项目（项目从未落盘）上的非法角色 unbind：记录实际行为
    const empty = await makeHost({ workspaceId: 'ws-empty' })
    try {
      empty.addSession({ id: 'c-1' })
      const emptyUnbind = await outcome(empty.call({ action: 'org-unbind', kind: 'role', role: 'no-such-role', sessionId: 'c-1', confirmed: true, requestId: empty.nextId() }))
      dump('C4', '空项目 unbind 未知角色', emptyUnbind.ok ? { changed: emptyUnbind.value.changed, notice: emptyUnbind.value.notice } : { status: emptyUnbind.status, message: emptyUnbind.message })
      log('      C4 备注：项目尚未落盘时 unbind 走“空槽位 no-op”分支，不触发 profile 校验（见报告非阻断项）')
    } finally { await empty.cleanup() }
  } finally { await host.cleanup() }
}

// ===========================================================================
section('D. v1 → v2 迁移')
// ===========================================================================
const LEGACY_TIME = '2026-01-01T00:00:00.000Z'
function legacyBinding(sessionId, declaredBy = 'legacy') {
  return { sessionId, declaredAt: LEGACY_TIME, declaredBy, source: 'manual' }
}
{
  const host = await makeHost({ workspaceId: 'ws-legacy' })
  try {
    host.addSession({ id: 'root-1' })
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'a-1', parentSession: 'cmd-1', origin: 'subagent' })
    host.addSession({ id: 'be-1', parentSession: 'cmd-1', origin: 'subagent' })
    host.addSession({ id: 'ar-1', parentSession: 'cmd-1', origin: 'subagent' })
    await mkdir(join(host.root, '.agent-team-manager'), { recursive: true })
    const legacy = {
      version: 1,
      overallCommander: legacyBinding('root-1'),
      projects: {
        [host.workspace.id]: {
          commander: legacyBinding('cmd-1'),
          roles: {
            analyst: legacyBinding('a-1'),
            architect: null,
            frontend: null,
            backend: legacyBinding('be-1'),
            test: null,
            audit: null,
          },
          history: [{ at: LEGACY_TIME, action: 'bind', kind: 'role', role: 'analyst', sessionId: 'a-1', declaredBy: 'legacy' }],
        },
      },
      history: [{ at: LEGACY_TIME, action: 'bind', kind: 'overall-commander', role: null, sessionId: 'root-1', declaredBy: 'legacy' }],
      requests: {},
    }
    const legacyText = JSON.stringify(legacy, null, 2)
    await writeFile(host.orgPath, legacyText, 'utf8')
    const before = await host.readText()

    const view = await host.call({ action: 'org' })
    dump('D1', 'v1 读取 profile', view.org.project.profile)
    dump('D1', 'v1 读取 roles 绑定', { analyst: view.org.project.roles.analyst?.sessionId, backend: view.org.project.roles.backend?.sessionId })
    expect('D1', 'v1 读入：version=2、migratedFromV1=true、profile=dev/default',
      view.org.version === 2 && view.org.migratedFromV1 === true
      && view.org.project.profile.id === 'dev' && view.org.project.profile.source === 'default')
    expect('D1b', '原六键绑定按 key 保留（analyst/backend 仍在）',
      view.org.project.roles.analyst?.sessionId === 'a-1' && view.org.project.roles.backend?.sessionId === 'be-1')
    const migrateRows = view.org.project.history.filter(row => row.action === 'migrate')
    dump('D1c', 'migrate history', migrateRows)
    expect('D1c', '读取时恰好 1 条 migrate 记录', migrateRows.length === 1)
    expect('D1d', '读取不写盘（文件字节完全不变）', (await host.readText()) === before)
    const secondRead = await host.call({ action: 'org' })
    expect('D1e', '再读一次仍不写盘，migrate 记录仍为 1',
      (await host.readText()) === before && secondRead.org.project.history.filter(row => row.action === 'migrate').length === 1)

    const write = await host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'ar-1', confirmed: true, requestId: host.nextId(), declaredBy: 'operator' })
    dump('D2', '首次写操作', brief({ ok: true, value: write }))
    const disk = await host.readOrg()
    dump('D2', 'disk version/migrate 条数', { version: disk.version, migrate: disk.projects[host.workspace.id].history.filter(row => row.action === 'migrate').length })
    expect('D2', '首次写操作落成 version=2',
      disk.version === 2 && disk.projects[host.workspace.id].profile.id === 'dev'
      && disk.projects[host.workspace.id].profile.source === 'default')
    expect('D2b', '落盘后原六键绑定仍按 key 保留 + 新 architect 绑定',
      disk.projects[host.workspace.id].roles.analyst?.sessionId === 'a-1'
      && disk.projects[host.workspace.id].roles.backend?.sessionId === 'be-1'
      && disk.projects[host.workspace.id].roles.architect?.sessionId === 'ar-1')
    expect('D2c', '落盘 migrate 记录恰好 1 条', disk.projects[host.workspace.id].history.filter(row => row.action === 'migrate').length === 1)
    const afterWrite = await host.call({ action: 'org' })
    expect('D2d', '再次读取 migratedFromV1=false，migrate 记录仍为 1（只迁移一次）',
      afterWrite.org.migratedFromV1 === false
      && afterWrite.org.project.history.filter(row => row.action === 'migrate').length === 1)
    await host.call({ action: 'org-profile', profileId: 'dev', confirmed: true, requestId: host.nextId() })
    const disk2 = await host.readOrg()
    expect('D2e', '第二次写操作不会重复追加 migrate', disk2.projects[host.workspace.id].history.filter(row => row.action === 'migrate').length === 1)
  } finally { await host.cleanup() }
}

// ---- D3：v1 遗留回执的重放行为（作者提示的旧结构风险）----
{
  const host = await makeHost({ workspaceId: 'ws-legacy-receipt' })
  try {
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'a-1', parentSession: 'cmd-1', origin: 'subagent' })
    await mkdir(join(host.root, '.agent-team-manager'), { recursive: true })
    // 复刻实现的指纹计算，构造"v1 时代已存在的回执"
    const legacyPayload = {
      action: 'org-bind', workspaceId: host.workspace.id, kind: 'role',
      role: 'analyst', sessionId: 'a-1', declaredBy: 'legacy',
    }
    const legacyFingerprint = createHash('sha256').update(JSON.stringify(legacyPayload)).digest('hex')
    const mismatched = 'f'.repeat(64)
    const legacy = {
      version: 1,
      overallCommander: null,
      projects: {
        [host.workspace.id]: {
          commander: legacyBinding('cmd-1'),
          roles: Object.fromEntries(ORG_ROLES.map(role => [role, null])),
          history: [],
        },
      },
      history: [],
      requests: {
        'legacy-req-mismatch': { fingerprint: mismatched, at: LEGACY_TIME, response: { ok: true, legacyShape: true, org: { version: 1 } } },
        'legacy-req-match': { fingerprint: legacyFingerprint, at: LEGACY_TIME, response: { ok: true, legacyShape: true, org: { version: 1, oldFieldsOnly: true } } },
      },
    }
    await writeFile(host.orgPath, JSON.stringify(legacy, null, 2), 'utf8')
    const mismatchedReplay = await outcome(host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'a-1', confirmed: true, requestId: 'legacy-req-mismatch', declaredBy: 'legacy' }))
    dump('D3', '旧回执（指纹不同）重放', brief(mismatchedReplay))
    expect('D3', '旧回执指纹与当前算法不同 → 409 冲突（fail-closed，不会返回错数据）',
      mismatchedReplay.ok === false && mismatchedReplay.status === 409)
    const matchedReplay = await outcome(host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'a-1', confirmed: true, requestId: 'legacy-req-match', declaredBy: 'legacy' }))
    dump('D3b', '旧回执（指纹相同）重放', matchedReplay.ok ? matchedReplay.value : brief(matchedReplay))
    expect('D3b', '指纹相同时按幂等返回首次回执原文（可能是旧结构，且不重新校验/不改变状态）',
      matchedReplay.ok === true && matchedReplay.value.legacyShape === true)
    const view = await host.call({ action: 'org' })
    expect('D3c', '重放不回写绑定：analyst 仍为空槽',
      view.org.project.roles.analyst === null)
  } finally { await host.cleanup() }
}

// ---- D4：v2 形状但缺 version 字段（手工编辑）被当成 v1 的行为 ----
{
  const host = await makeHost({ workspaceId: 'ws-noversion' })
  try {
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'x-1', parentSession: 'cmd-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-profile', profileId: 'custom', roles: [{ key: 'alpha', label: '甲' }, { key: 'beta', label: '乙' }], confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'alpha', sessionId: 'x-1', confirmed: true, requestId: host.nextId() })
    const disk = await host.readOrg()
    delete disk.version
    await writeFile(host.orgPath, JSON.stringify(disk, null, 2), 'utf8')
    const view = await host.call({ action: 'org' })
    dump('D4', '缺 version 的文件读取结果', { migratedFromV1: view.org.migratedFromV1, profile: view.org.project.profile.id, source: view.org.project.profile.source, roles: Object.keys(view.org.project.roles) })
    expect('D4', '缺 version 的 v2 形状文件被当作 v1：profile 重置为 dev/default',
      view.org.migratedFromV1 === true && view.org.project.profile.id === 'dev' && view.org.project.profile.source === 'default')
    const writeAfter = await outcome(host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'x-1', confirmed: true, requestId: host.nextId() }))
    const diskAfter = await host.readOrg()
    dump('D4b', '重置后一次写操作落盘', {
      writeOk: writeAfter.ok, version: diskAfter.version,
      profile: diskAfter.projects[host.workspace.id].profile.id,
      slotKeys: Object.keys(diskAfter.projects[host.workspace.id].roles),
    })
    expect('D4b', '重置后的写操作把 dev/default 固化，原 custom 绑定（alpha）永久丢失',
      writeAfter.ok === true && diskAfter.version === 2
      && diskAfter.projects[host.workspace.id].profile.id === 'dev'
      && !('alpha' in diskAfter.projects[host.workspace.id].roles)
      && sameJson(Object.keys(diskAfter.projects[host.workspace.id].roles), keys(ORG_TEMPLATES.dev.roles)))
    log('      D4 备注：仅在文件被手工改坏/缺 version 时发生；正常写入始终带 version=2（见报告非阻断项）')
  } finally { await host.cleanup() }
}

// ---- D6：用作者 v1 冒烟遗留的真实 v1 org.json 复算迁移与旧回执 ----
// 样本来源：作者 15:57 的 v1 路由冒烟在 %TEMP%\v08-org-route-rZS4k5 遗留的 org.json（version 1，
// 六键 roles + 3 个 v1 回执）。副本保存在 artifacts/v08-org-001-review-v1-real.json，原文件未改动。
{
  const fixturePath = join(HERE, 'v08-org-001-review-v1-real.json')
  let v1Text = null
  try { v1Text = await readFile(fixturePath, 'utf8') } catch { v1Text = null }
  if (v1Text === null) {
    log('      D6 SKIP：缺少真实 v1 样本 artifacts/v08-org-001-review-v1-real.json')
  } else {
    const host = await makeHost({ workspaceId: 'ws-smoke', title: 'Smoke' })
    try {
      host.addSession({ id: 'root-1', title: '总指挥' })
      host.addSession({ id: 'commander-1', title: '项目指挥官' })
      host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent', title: '项目架构' })
      await mkdir(join(host.root, '.agent-team-manager'), { recursive: true })
      await writeFile(host.orgPath, v1Text, 'utf8')
      const before = await host.readText()
      const view = await host.call({ action: 'org' })
      dump('D6', '真实 v1 读取', {
        version: view.org.version, migratedFromV1: view.org.migratedFromV1,
        profile: view.org.project.profile.id, source: view.org.project.profile.source,
        commander: view.org.project.commander?.sessionId, architect: view.org.project.roles.architect?.sessionId,
      })
      expect('D6', '真实 v1 文件读取：version=2、migratedFromV1=true、dev/default、指挥官与 architect 绑定保留',
        view.org.version === 2 && view.org.migratedFromV1 === true
        && view.org.project.profile.id === 'dev' && view.org.project.profile.source === 'default'
        && view.org.project.commander?.sessionId === 'commander-1'
        && view.org.project.roles.architect?.sessionId === 'child-1')
      expect('D6b', '真实 v1 读取不写盘（文件字节不变）', (await host.readText()) === before)
      dump('D6c', '真实 v1 历史 actions', view.org.project.history.map(row => `${row.action}/${row.kind}`))
      expect('D6c', '真实 v1 的 2 条 bind 历史保留 + 恰好 1 条 migrate',
        view.org.project.history.filter(row => row.action === 'migrate').length === 1
        && view.org.project.history.filter(row => row.action === 'bind').length === 2)

      const replay = await outcome(host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: 'o-1' }))
      dump('D6d', '真实 v1 回执 o-1 重放', replay.ok
        ? { responseKeys: Object.keys(replay.value), orgVersion: replay.value.org?.version, hasProfile: replay.value.org?.project?.profile !== undefined, hasMigratedFromV1: 'migratedFromV1' in (replay.value.org ?? {}) }
        : brief(replay))
      expect('D6d', '真实 v1 回执重放返回 v1 旧结构（org.version=1、project 无 profile），不是 409',
        replay.ok === true && replay.value.org?.version === 1 && replay.value.org?.project?.profile === undefined)
      const afterReplay = await host.readOrg()
      dump('D6e', '重放后落盘', {
        version: afterReplay.version,
        migrate: afterReplay.projects['ws-smoke'].history.filter(row => row.action === 'migrate').length,
        architect: afterReplay.projects['ws-smoke'].roles.architect?.sessionId,
      })
      expect('D6e', '重放（写动作）把真实 v1 落成 v2：migrate 一次、architect 绑定不丢',
        afterReplay.version === 2
        && afterReplay.projects['ws-smoke'].history.filter(row => row.action === 'migrate').length === 1
        && afterReplay.projects['ws-smoke'].roles.architect?.sessionId === 'child-1')
      const current = await host.call({ action: 'org' })
      expect('D6f', '重放不改变当前视图（仍 dev/default、architect 在 child-1、migratedFromV1=false）',
        current.org.project.profile.id === 'dev' && current.org.project.roles.architect?.sessionId === 'child-1'
        && current.org.migratedFromV1 === false)
      const again = await host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: 'o-1' })
      expect('D6g', '第二次重放仍返回同一 v1 旧结构（回执未升级）', again.org?.version === 1)
    } finally { await host.cleanup() }
  }
}

// ===========================================================================
section('E. 既有校验未回退（独立造输入）')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-e' })
  try {
    await expectReject('E1', '未知工作区 org → 403', host.model.request({ action: 'org', workspaceId: 'missing' }), 403)
    await expectReject('E1b', '未知工作区 org-bind → 403', host.model.request({ action: 'org-bind', workspaceId: 'missing', kind: 'overall-commander', sessionId: 's', confirmed: true, requestId: 'x1' }), 403)
    await expectReject('E1c', '未知工作区 org-profile（合法模板）→ 403', host.model.request({ action: 'org-profile', workspaceId: 'missing', profileId: 'dev', confirmed: true, requestId: 'x2' }), 403)
    host.addSession({ id: 'root-1' })
    host.headers.set('foreign-1', { title: 'foreign', cwd: host.root, parentSession: null, origin: 'user' })
    host.live.add('foreign-1')
    await expectReject('E2', '会话不属于工作区 → 403', host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'foreign-1', confirmed: true, requestId: host.nextId() }), 403)
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'child-1', parentSession: 'cmd-1', origin: 'subagent' })
    host.addSession({ id: 'sub-noparent', origin: 'subagent' })
    await expectReject('E3', '子会话绑项目指挥官 → 403', host.call({ action: 'org-bind', kind: 'commander', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 403)
    await expectReject('E3b', 'origin=subagent 的主会话绑指挥官 → 403', host.call({ action: 'org-bind', kind: 'commander', sessionId: 'sub-noparent', confirmed: true, requestId: host.nextId() }), 403)
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    await expectReject('E4', '非直系子会话绑角色 → 403', host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'root-1', confirmed: true, requestId: host.nextId() }), 403)
    host.addSession({ id: 'no-header', withHeader: false, liveSession: false })
    await expectReject('E4b', '宿主查不到 header 的会话绑角色 → 403', host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'no-header', confirmed: true, requestId: host.nextId() }), 403)
    await expectReject('E5', '同会话双角色 → 409', (async () => {
      await host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
      return host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    })(), 409)
    const dual = await host.call({ action: 'org' })
    expect('E5b', '双角色被拒后 analyst 保留、architect 未写入',
      dual.org.project.roles.analyst?.sessionId === 'child-1' && dual.org.project.roles.architect === null)
    const rebind = await outcome((async () => {
      host.addSession({ id: 'child-2', parentSession: 'cmd-1', origin: 'subagent' })
      return host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-2', confirmed: true, requestId: host.nextId() })
    })())
    dump('E6', '同槽位换会话 rebind', rebind.ok ? { changed: rebind.value.changed, entry: rebind.value.entry?.action } : brief(rebind))
    expect('E6', '同槽位换会话 = rebind 允许（200、changed=true、entry.action=rebind）',
      rebind.ok === true && rebind.value.changed === true && rebind.value.entry?.action === 'rebind')
  } finally { await host.cleanup() }
}

// ---- E7：写操作前置守卫 ----
{
  const host = await makeHost({ workspaceId: 'ws-guard' })
  try {
    host.addSession({ id: 'root-1' })
    host.addSession({ id: 'cmd-1' })
    await expectReject('E7', '缺 confirmed → 400', host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', requestId: 'r1' }), 400)
    await expectReject('E7b', 'confirmed=false → 400', host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: false, requestId: 'r1' }), 400)
    await expectReject('E7c', '缺 requestId → 400', host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true }), 400)
    await expectReject('E7d', 'requestId 超 200 字符 → 400', host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: 'x'.repeat(201) }), 400)
    await expectReject('E7e', 'kind 非法 → 400', host.call({ action: 'org-bind', kind: 'owner', sessionId: 'root-1', confirmed: true, requestId: 'r1' }), 400)
    await expectReject('E7f', 'kind=role 但 role 为空 → 400', host.call({ action: 'org-bind', kind: 'role', role: '', sessionId: 'root-1', confirmed: true, requestId: 'r1' }), 400)
    await expectReject('E7g', 'org-profile 缺 requestId → 400', host.call({ action: 'org-profile', profileId: 'dev', confirmed: true }), 400)
    await expectReject('E7h', 'org-profile 缺 confirmed → 400', host.call({ action: 'org-profile', profileId: 'dev', requestId: 'r1' }), 400)
    await expectReject('E7i', '未知组织 action → 400', host.model.request({ action: 'org-nope', workspaceId: 'ws-guard' }), 400)
    await expectReject('E7j', '请求体非对象 → 400', host.model.request(null), 400)
    // 角色在未绑指挥官时 409
    host.addSession({ id: 'child-1', parentSession: 'cmd-1', origin: 'subagent' })
    await expectReject('E8', '未绑项目指挥官时绑角色 → 409', host.call({ action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 409)
    // 损坏降级
    await mkdir(join(host.root, '.agent-team-manager'), { recursive: true })
    await writeFile(host.orgPath, '{ this is not json', 'utf8')
    const damaged = await host.call({ action: 'org' })
    dump('E9', '损坏文件 org', { ok: damaged.ok, error: damaged.error, errors: damaged.errors, profile: damaged.org.project.profile.id })
    expect('E9', '损坏 org.json → 200 + error 字符串 + 空模型，不抛穿',
      damaged.ok === true && typeof damaged.error === 'string' && /降级/.test(damaged.error)
      && damaged.org.project.profile.id === 'dev' && damaged.org.project.profile.source === 'default')
    expect('E9b', '损坏读取不修复不写盘（文件仍损坏）', (await host.readText()) === '{ this is not json')
    await writeFile(host.orgPath, JSON.stringify({ version: 2 }), 'utf8')
    const shape = await host.call({ action: 'org' })
    expect('E9c', '缺 projects 的形状 → 200 + error，空模型', shape.ok === true && typeof shape.error === 'string' && shape.org.project.profile.id === 'dev')
    // 降级之后的写操作：以空模型覆盖原损坏内容（确认这一已知取舍的实际行为）
    await writeFile(host.orgPath, '{ this is not json', 'utf8')
    const repaired = await outcome(host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() }))
    const diskAfterWrite = await host.readOrg()
    dump('E9d', '降级后写操作落盘', { writeOk: repaired.ok, version: diskAfterWrite.version, commander: diskAfterWrite.projects[host.workspace.id]?.commander?.sessionId })
    expect('E9d', '损坏/形状缺失文件下的写操作会以空模型覆盖原内容（已知取舍，见报告非阻断项）',
      repaired.ok === true && diskAfterWrite.version === 2
      && diskAfterWrite.projects[host.workspace.id]?.commander?.sessionId === 'cmd-1')
  } finally { await host.cleanup() }
}

// ---- E10：只读不写盘（内容 + mtime）----
{
  const host = await makeHost({ workspaceId: 'ws-nowrite' })
  try {
    host.addSession({ id: 'cmd-1' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    const before = { text: await host.readText(), mtime: await host.mtime() }
    await host.call({ action: 'org' })
    await host.call({ action: 'org' })
    await host.call({ action: 'org' })
    const after = { text: await host.readText(), mtime: await host.mtime() }
    expect('E10', '连续三次 org 读取：文件内容与 mtime 完全不变',
      after.text === before.text && after.mtime === before.mtime,
      `mtime ${before.mtime} -> ${after.mtime}`)
  } finally { await host.cleanup() }
}

// ===========================================================================
section('F. 幂等与并发')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-idem' })
  try {
    host.addSession({ id: 'root-1' })
    host.addSession({ id: 'root-2' })
    host.addSession({ id: 'cmd-1' })
    for (const id of ['c-analyst', 'c-architect', 'c-frontend', 'c-backend', 'c-test', 'c-audit', 'c-extra']) {
      host.addSession({ id, parentSession: 'cmd-1', origin: 'subagent' })
    }
    const payload = { action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: 'fixed-1', declaredBy: 'operator' }
    const first = await host.call(payload)
    const second = await host.call(payload)
    expect('F1', '同 requestId 同载荷重放返回首次响应（深度相等）', sameJson(first, second))
    const countAfterReplay = (await host.readOrg()).history.length
    expect('F1b', '重放不重复写 history（总指挥 history 仍 1 条）', countAfterReplay === 1, `history=${countAfterReplay}`)
    await expectReject('F2', '同 requestId 不同载荷 → 409', host.call({ ...payload, sessionId: 'root-2' }), 409)
    const view = await host.call({ action: 'org' })
    expect('F2b', '冲突后绑定仍是首次的 root-1', view.org.overallCommander.sessionId === 'root-1')

    const profilePayload = { action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: 'profile-fixed', declaredBy: 'operator' }
    const p1 = await host.call(profilePayload)
    const p2 = await host.call(profilePayload)
    expect('F3', 'org-profile 重放返回首次响应', sameJson(p1, p2))
    await expectReject('F3b', 'org-profile 同 requestId 不同 profileId → 409', host.call({ ...profilePayload, profileId: 'business-analysis' }), 409)

    // 并发同一 requestId ×5
    const concurrentPayload = { action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: 'concurrent-1', declaredBy: 'operator' }
    const concurrent = await Promise.all(Array.from({ length: 5 }, () => host.call(concurrentPayload)))
    const allEqual = concurrent.every(row => row.ok && sameJson(row, concurrent[0]))
    dump('F4', '并发 5 次 same-requestId 的 changed', concurrent.map(row => row.changed))
    expect('F4', '并发同 requestId ×5 全部返回同一响应（只写一次）', allEqual)
    const diskAfterConcurrent = await host.readOrg()
    const commanderHistory = diskAfterConcurrent.projects[host.workspace.id].history.filter(row => row.kind === 'commander')
    expect('F4b', '并发下 commander history 恰好 1 条', commanderHistory.length === 1, `count=${commanderHistory.length}`)

    // 并发 6 个不同角色
    const roleKeys = keys(ORG_TEMPLATES.marketing.roles)
    const roleSessions = { 'market-research': 'c-analyst', audience: 'c-architect', content: 'c-frontend', channel: 'c-backend', analytics: 'c-test', conversion: 'c-audit' }
    const roleResults = await Promise.all(roleKeys.map((role, index) => host.call({
      action: 'org-bind', kind: 'role', role, sessionId: roleSessions[role], confirmed: true, requestId: host.nextId(`role${index}`),
    })))
    expect('F5', '并发绑定 6 个不同角色全部成功', roleResults.every(row => row.ok === true && row.changed === true))
    const finalView = await host.call({ action: 'org' })
    expect('F5b', '并发后 6 个槽位无丢失更新',
      roleKeys.every(role => finalView.org.project.roles[role]?.sessionId === roleSessions[role]))
    const diskFinal = await host.readOrg()
    expect('F5c', '落盘 6 个角色齐全（原子写 + 串行链）',
      roleKeys.every(role => diskFinal.projects[host.workspace.id].roles[role]?.sessionId === roleSessions[role]))

    // profile 切换后旧 requestId 重放（在 marketing 下把 market-research 换绑到 c-extra）
    const stale = { action: 'org-bind', kind: 'role', role: 'market-research', sessionId: 'c-extra', confirmed: true, requestId: 'stale-1', declaredBy: 'operator' }
    const staleFirst = await host.call(stale)
    dump('F6', '旧回执首次响应 profile/slot', { profile: staleFirst.org.project.profile.id, slot: staleFirst.org.project.roles['market-research']?.sessionId })
    await host.call({ action: 'org-profile', profileId: 'business-analysis', confirmed: true, requestId: host.nextId() })
    const staleReplay = await host.call(stale)
    dump('F6', 'profile 切换后旧回执重放的 profile', staleReplay.org.project.profile.id)
    expect('F6', '切换 profile 后旧 requestId 重放返回首次快照（profile=marketing，非当前 business-analysis）',
      staleReplay.org.project.profile.id === 'marketing' && staleFirst.org.project.profile.id === 'marketing')
    expect('F6b', '该重放不改变当前状态（当前 profile 仍是 business-analysis，且无 market-research 槽）',
      (await host.call({ action: 'org' })).org.project.profile.id === 'business-analysis')
  } finally { await host.cleanup() }
}

// ===========================================================================
section('G. HTTP 路由（workspace src/index.js + test-only Schema stub）')
// ===========================================================================
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return { url: SCHEMA_STUB, shortCircuit: true }
    return next(specifier, context)
  },
})
{
  const root = await mkdtemp(join(tmpdir(), 'v08-org-route-'))
  try {
    const workspace = { id: 'ws-route', title: '路由探针', path: root, sessionIds: ['root-r', 'cmd-r', 'child-r'] }
    const headers = new Map([
      ['root-r', { title: '总指挥', cwd: root, parentSession: null, origin: 'user' }],
      ['cmd-r', { title: '指挥官', cwd: root, parentSession: null, origin: 'user' }],
      ['child-r', { title: '角色', cwd: root, parentSession: 'cmd-r', origin: 'subagent' }],
    ])
    const live = new Set(['root-r', 'cmd-r', 'child-r'])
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
      subagents: { listDescendants: async () => [], prompt: async () => ({ messageId: 'm' }), interruptByParent() {} },
      logger: { warn() {} },
    }
    const indexModule = await import(IDX_SRC)
    indexModule.apply(ctx, { workspaceRoot: root, python: PYTHON })
    expect('G0', 'index.js 注册了 /api/agent-team 路由', !!route && route.path === '/api/agent-team')
    const post = async body => {
      const response = await route.fetch(new Request('http://probe/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
      return { status: response.status, body: await response.json() }
    }
    const get = await (await route.fetch(new Request('http://probe/api/agent-team'))).json()
    dump('G1', 'GET capabilities', get.capabilities)
    expect('G1', 'GET capabilities 含 org-model（仅新增一项）',
      Array.isArray(get.capabilities) && get.capabilities.includes('org-model'))
    const empty = await post({ action: 'org', workspaceId: workspace.id })
    expect('G2', 'POST org → 200 且 source=default', empty.status === 200 && empty.body.org.project.profile.source === 'default')
    const unknown = await post({ action: 'org', workspaceId: 'nope' })
    expect('G2b', 'POST org 未知工作区 → 403（路由层拦截）', unknown.status === 403)
    const guard = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'overall-commander', sessionId: 'root-r', requestId: 'g-1' })
    expect('G2c', 'POST org-bind 缺 confirmed → 400', guard.status === 400, JSON.stringify(guard.body))
    const overall = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'overall-commander', sessionId: 'root-r', confirmed: true, requestId: 'g-2' })
    expect('G3', 'POST org-bind 总指挥 → 200', overall.status === 200 && overall.body.org.overallCommander.sessionId === 'root-r')
    const childCommander = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'commander', sessionId: 'child-r', confirmed: true, requestId: 'g-3' })
    expect('G3b', 'POST 子会话绑指挥官 → 403（错误状态经路由透出）', childCommander.status === 403, JSON.stringify(childCommander.body))
    const commander = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'commander', sessionId: 'cmd-r', confirmed: true, requestId: 'g-4' })
    expect('G3c', 'POST 指挥官 → 200', commander.status === 200 && commander.body.changed === true)
    const architect = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'role', role: 'architect', sessionId: 'child-r', confirmed: true, requestId: 'g-5' })
    expect('G3d', 'POST dev 角色 architect → 200', architect.status === 200 && architect.body.org.project.roles.architect.sessionId === 'child-r')
    const dual = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'role', role: 'analyst', sessionId: 'child-r', confirmed: true, requestId: 'g-6' })
    expect('G4', 'POST 同会话双角色 → 409', dual.status === 409, JSON.stringify(dual.body))
    const switched = await post({ action: 'org-profile', workspaceId: workspace.id, profileId: 'marketing', confirmed: true, requestId: 'g-7' })
    expect('G5', 'POST org-profile marketing → 200，architect 被解绑',
      switched.status === 200 && switched.body.changed === true
      && switched.body.org.project.profile.id === 'marketing'
      && switched.body.unbound.some(row => row.key === 'architect'))
    const notInProfile = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'role', role: 'analyst', sessionId: 'child-r', confirmed: true, requestId: 'g-8' })
    expect('G6', 'POST 绑定不属于 marketing 的 analyst → 409 且列出可用角色',
      notInProfile.status === 409 && /当前可用角色/.test(notInProfile.body.error ?? ''), JSON.stringify(notInProfile.body))
    const badCustom = await post({ action: 'org-profile', workspaceId: workspace.id, profileId: 'custom', roles: [{ key: 'Bad_Key', label: '非法' }], confirmed: true, requestId: 'g-9' })
    expect('G6b', 'POST 非法 custom key → 400', badCustom.status === 400, JSON.stringify(badCustom.body))
    const replay = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'role', role: 'architect', sessionId: 'child-r', confirmed: true, requestId: 'g-5' })
    expect('G6c', 'POST 重放旧 requestId → 200 且返回首次响应（dev 快照）',
      replay.status === 200 && replay.body.org.project.profile.id === 'dev')
    const disk = JSON.parse(await readFile(join(root, '.agent-team-manager', 'org.json'), 'utf8'))
    expect('G7', '路由写入落盘 version=2、profile marketing/template',
      disk.version === 2 && disk.projects[workspace.id].profile.id === 'marketing')
    dump('G7', 'disk profile/version', { version: disk.version, profile: disk.projects[workspace.id].profile })
  } finally {
    await rm(root, { recursive: true, force: true })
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
