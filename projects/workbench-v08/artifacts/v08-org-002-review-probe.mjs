// V08-ORG-002 (数据完整性加固) — 独立复审探针
// 窄幅复审：只验证 §5.1–§5.6 六条是否真正落实、是否引入新问题；不重审组织模型主体。
// 只读审计：不修改 src/test/账本；只在系统临时目录写入 .agent-team-manager/org.json，
// 并把原始输出写到本目录下的 v08-org-002-review-utf8.txt。
//
// 运行：
//   node projects/workbench-v08/artifacts/v08-org-002-review-probe.mjs
// 环境：
//   TEAM_TEST_PYTHON 指向随包 Python（仅路由段使用）

import { fileURLToPath, pathToFileURL } from 'node:url'
import { mkdtemp, mkdir, readFile, writeFile, stat, rm, readdir, copyFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { registerHooks } from 'node:module'
import { createHash } from 'node:crypto'

const HERE = fileURLToPath(new URL('.', import.meta.url))
const ROOT = fileURLToPath(new URL('../../../', import.meta.url))
const OUT = process.argv[2] || join(HERE, 'v08-org-002-review-utf8.txt')
const ORG_SRC = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'org-model.js')).href
const IDX_SRC = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'index.js')).href
const SCHEMA_STUB = pathToFileURL(join(ROOT, 'plugin', 'dsh-agent-team', 'test', 'p0-support', 'schema-stub.js')).href
const V1_FIXTURE = join(HERE, 'v08-org-001-review-v1-real.json')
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

log('V08-ORG-002 v2-hardening independent review probe')
log(`started_at: ${new Date().toISOString()}`)
log(`cwd: ${process.cwd()}`)
log(`root: ${ROOT}`)
log(`node: ${process.version}`)
log(`TEAM_TEST_PYTHON: ${PYTHON}`)
log(`v1 fixture: ${V1_FIXTURE}`)

const orgModule = await import(ORG_SRC)
const { createOrgModel, ORG_TEMPLATES, ORG_ROLES, templateCatalog } = orgModule
dump('S0', 'org-model exports', Object.keys(orgModule).sort())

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

async function makeHost({ workspaceId = 'ws-probe', title = '002 探针工作区' } = {}) {
  const root = await mkdtemp(join(tmpdir(), 'v08-org-002-probe-'))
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
  const dir = join(root, '.agent-team-manager')
  const orgPath = join(dir, 'org.json')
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
  async function cleanup() { await rm(root, { recursive: true, force: true }) }
  return { root, dir, orgPath, workspace, headers, live, services, ctx, model, addSession, call, nextId, readText, readOrg, mtime, cleanup }
}

async function outcome(promise) {
  try { return { ok: true, value: await promise } } catch (error) {
    return { ok: false, status: error?.status, message: error?.message }
  }
}
function brief(result) {
  return result.ok ? `ok changed=${result.value?.changed}` : `error status=${result.status} message=${result.message}`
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
const sha = text => createHash('sha256').update(text).digest('hex')

// 深拷贝比较用的模板目录
function catalogSnapshot() {
  return Object.values(ORG_TEMPLATES).map(t => ({ id: t.id, label: t.label, roles: t.roles.map(r => ({ ...r })) }))
}
async function dirNames(host) {
  try { return (await readdir(host.dir)).sort() } catch (error) {
    if (error.code === 'ENOENT') return []
    throw error
  }
}
const backupNames = names => names.filter(name => name.startsWith('org.json.corrupt-'))

// ===========================================================================
section('S1. §5.1 回执版本化：迁移后旧回执 409、新 requestId 正常、旧响应不可达')
// ===========================================================================
{
  // (1) 用真实 v1 文件（作者 15:57 冒烟遗留，含 o-1/c-1/r-1 三条真实 v1 回执）
  const host = await makeHost({ workspaceId: 'ws-smoke', title: 'Smoke' })
  try {
    host.addSession({ id: 'root-1', title: '总指挥' })
    host.addSession({ id: 'commander-1', title: '项目指挥官' })
    host.addSession({ id: 'child-1', parentSession: 'commander-1', origin: 'subagent', title: '项目架构' })
    host.addSession({ id: 'child-2', parentSession: 'commander-1', origin: 'subagent', title: '审计' })
    const v1Text = await readFile(V1_FIXTURE, 'utf8')
    await mkdir(host.dir, { recursive: true })
    await writeFile(host.orgPath, v1Text, 'utf8')
    dump('S1', '真实 v1 fixture sha256', sha(v1Text))

    const view = await host.call({ action: 'org' })
    expect('S1', '迁移读取仍正常（version=2、migratedFromV1=true、dev/default）',
      view.org.version === 2 && view.org.migratedFromV1 === true
      && view.org.project.profile.id === 'dev' && view.org.project.profile.source === 'default')

    const replayOverall = { action: 'org-bind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: 'o-1' }
    const rejected = await expectReject('S1a', '真实 v1 回执 o-1 重放 → 409 且文案含「迁移后旧回执已失效」',
      host.call(replayOverall), 409, /迁移后旧回执已失效/)
    dump('S1a', '409 error', rejected.message)
    expect('S1a2', '拒绝响应里没有任何 org 视图（不可能出现 org.version:1）',
      rejected.ok === false && typeof rejected.value === 'undefined')

    // 同一旧 requestId 换动作/载荷也必须先被回执版本挡下
    const rejectedUnbind = await expectReject('S1b', '同一旧 requestId 换 org-unbind 仍 409 旧回执（拒绝优先于业务校验）',
      host.call({ action: 'org-unbind', kind: 'overall-commander', sessionId: 'root-1', confirmed: true, requestId: 'o-1' }), 409, /迁移后旧回执已失效/)
    dump('S1b', '409 error', rejectedUnbind.message)
    const rejectedProfile = await expectReject('S1c', '旧 requestId 换 org-profile 仍 409 旧回执',
      host.call({ action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: 'c-1' }), 409, /迁移后旧回执已失效/)
    dump('S1c', '409 error', rejectedProfile.message)
    const rejectedOther = await expectReject('S1d', '旧 requestId r-1（原为角色绑定）重放仍 409',
      host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: 'r-1' }), 409, /迁移后旧回执已失效/)
    dump('S1d', '409 error', rejectedOther.message)

    const afterRefusals = await host.call({ action: 'org' })
    const v1BytesStill = await host.readText()
    expect('S1e', '被拒的旧回执没有改变任何绑定/状态，也没有写盘',
      afterRefusals.org.project.commander.sessionId === 'commander-1'
      && afterRefusals.org.project.roles.architect?.sessionId === 'child-1'
      && v1BytesStill === v1Text)

    // 新 requestId 正常：返回 v2 形状
    const fresh = await host.call({ ...replayOverall, requestId: host.nextId('fresh') })
    const freshJson = JSON.stringify(fresh)
    dump('S1f', '新 requestId 写响应', { orgVersion: fresh.org.version, profile: fresh.org.project.profile.id, hasTemplates: 'templates' in fresh })
    expect('S1f', '新 requestId 正常执行返回 v2 形状（org.version=2、project.profile=dev）',
      fresh.ok === true && fresh.changed === false && fresh.org.version === 2
      && fresh.org.project.profile?.id === 'dev')
    expect('S1f2', '新响应 JSON 里不含 "version":1 的旧形状',
      !freshJson.includes('"version":1') && !freshJson.includes('"version": 1'))

    const disk = await host.readOrg()
    dump('S1g', '落盘 requests 摘要', Object.fromEntries(Object.entries(disk.requests).map(([key, value]) => [key, {
      receiptVersion: value.receiptVersion, hasResponse: 'response' in value,
    }])))
    expect('S1g', '落盘后旧回执（o-1/c-1/r-1）只保留 fingerprint/at/receiptVersion:1，response 被丢弃',
      ['o-1', 'c-1', 'r-1'].every(key => disk.requests[key]
        && disk.requests[key].receiptVersion === 1
        && !('response' in disk.requests[key])
        && typeof disk.requests[key].fingerprint === 'string'))
    const freshKeys = Object.keys(disk.requests).filter(key => disk.requests[key].receiptVersion === 2)
    expect('S1g2', '新回执带 receiptVersion:2 且保留 response', freshKeys.length === 1
      && disk.requests[freshKeys[0]].response?.org?.version === 2)

    // 从磁盘重新建模型：旧 requestId 仍不可达（旧 response 不在文件里）
    const model2 = createOrgModel({ root: host.root, service: name => host.services[name] })
    const replaysFromDisk = await outcome(model2.request({ workspaceId: 'ws-smoke', ...replayOverall }))
    expect('S1h', '从磁盘重建模型后旧 requestId 仍 409（旧 response 确实不可达）',
      replaysFromDisk.ok === false && replaysFromDisk.status === 409 && /旧回执已失效/.test(replaysFromDisk.message))

    // 新回执的幂等语义未回退
    const idemFirst = await host.call({ action: 'org-bind', kind: 'role', role: 'audit', sessionId: 'child-2', confirmed: true, requestId: 'idem-new-1' })
    const idemSecond = await host.call({ action: 'org-bind', kind: 'role', role: 'audit', sessionId: 'child-2', confirmed: true, requestId: 'idem-new-1' })
    expect('S1i', '新回执同 requestId 同载荷重放返回首次响应（幂等未回退）', sameJson(idemFirst, idemSecond))
    await expectReject('S1j', '新回执同 requestId 不同载荷 → 409', host.call({ action: 'org-bind', kind: 'role', role: 'audit', sessionId: 'root-1', confirmed: true, requestId: 'idem-new-1' }), 409)
    const disk2 = await host.readOrg()
    expect('S1k', '新回执落盘 receiptVersion=2 且有 response', disk2.requests['idem-new-1']?.receiptVersion === 2
      && disk2.requests['idem-new-1']?.response?.ok === true)
  } finally { await host.cleanup() }
}

{
  // (2) 合成 v2 文件里"无 receiptVersion 的旧回执"同样被拒；且拒绝不写盘
  const host = await makeHost({ workspaceId: 'ws-r2' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(host.dir, { recursive: true })
    const v2Shape = {
      version: 2,
      overallCommander: null,
      projects: {
        [host.workspace.id]: {
          profile: { id: 'dev', label: '开发项目', source: 'default', roles: ORG_TEMPLATES.dev.roles },
          commander: null, roles: {}, history: [],
        },
      },
      history: [],
      requests: {
        'v2-unversioned': { fingerprint: sha('x'), at: '2026-01-01T00:00:00.000Z', response: { ok: true, org: { version: 2, note: 'unversioned' } } },
        'v2-versioned': { fingerprint: sha('y'), at: '2026-01-01T00:00:00.000Z', receiptVersion: 2, response: { ok: true, org: { version: 2, note: 'versioned' } } },
        'v2-incomplete': { fingerprint: sha('z'), at: '2026-01-01T00:00:00.000Z', receiptVersion: 2 },
      },
    }
    const text = JSON.stringify(v2Shape, null, 2)
    await writeFile(host.orgPath, text, 'utf8')
    await expectReject('S1l', 'v2 文件里无 receiptVersion 的回执 → 409 旧回执',
      host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: 'v2-unversioned' }), 409, /旧回执已失效/)
    await expectReject('S1m', 'receiptVersion:2 但缺 response 的回执 → 409 回执不完整',
      host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: 'v2-incomplete' }), 409, /回执不完整/)
    expect('S1n', '两次拒绝都没有写盘（文件字节不变）', (await host.readText()) === text)
    const versioned = await outcome(host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: 'v2-versioned' }))
    dump('S1n', 'receiptVersion:2 回执重放', versioned.ok ? { note: versioned.value.org?.note, ok: versioned.value.ok } : brief(versioned))
    expect('S1o', 'receiptVersion:2 的旧条目仍按指纹比较：不同载荷 → 409',
      versioned.ok === false && versioned.status === 409 && /不同的组织请求/.test(versioned.message))
  } finally { await host.cleanup() }
}

// ===========================================================================
section('S2. §5.3 v2 判定形状优先：缺 version 的 custom 文件不丢 profile/绑定')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-shape' })
  try {
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'a-1', parentSession: 'cmd-1', origin: 'subagent' })
    host.addSession({ id: 'b-1', parentSession: 'cmd-1', origin: 'subagent' })
    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-profile', profileId: 'custom', roles: [{ key: 'alpha', label: '甲' }, { key: 'beta', label: '乙' }], confirmed: true, requestId: host.nextId() })
    await host.call({ action: 'org-bind', kind: 'role', role: 'alpha', sessionId: 'a-1', confirmed: true, requestId: host.nextId() })
    const original = await host.readOrg()
    delete original.version
    const text = JSON.stringify(original, null, 2)
    await writeFile(host.orgPath, text, 'utf8')

    const view = await host.call({ action: 'org' })
    dump('S2', '缺 version + profile 读取', {
      migratedFromV1: view.org.migratedFromV1, profile: view.org.project.profile.id,
      source: view.org.project.profile.source, roles: Object.keys(view.org.project.roles),
      alpha: view.org.project.roles.alpha?.sessionId,
      migrate: view.org.project.history.filter(row => row.action === 'migrate').length,
    })
    expect('S2', '缺 version 但含 profile → migratedFromV1=false、custom/custom、alpha 绑定保留、无 migrate',
      view.org.migratedFromV1 === false
      && view.org.project.profile.id === 'custom' && view.org.project.profile.source === 'custom'
      && sameJson(keys(view.org.project.profile.roles), ['alpha', 'beta'])
      && view.org.project.roles.alpha?.sessionId === 'a-1'
      && view.org.project.history.filter(row => row.action === 'migrate').length === 0)
    expect('S2b', '读取不写盘（字节不变）', (await host.readText()) === text)

    const bound = await host.call({ action: 'org-bind', kind: 'role', role: 'beta', sessionId: 'b-1', confirmed: true, requestId: host.nextId() })
    expect('S2c', '写 beta 成功且 alpha 仍在视图', bound.ok === true && bound.changed === true
      && bound.org.project.profile.id === 'custom'
      && bound.org.project.roles.alpha?.sessionId === 'a-1'
      && bound.org.project.roles.beta?.sessionId === 'b-1')
    const disk = await host.readOrg()
    dump('S2d', '写后落盘', { version: disk.version, profile: disk.projects[host.workspace.id].profile.id, roles: Object.keys(disk.projects[host.workspace.id].roles), alpha: disk.projects[host.workspace.id].roles.alpha?.sessionId })
    expect('S2d', '写后落盘 version=2、profile custom、alpha 与原绑定都在',
      disk.version === 2
      && disk.projects[host.workspace.id].profile.id === 'custom'
      && disk.projects[host.workspace.id].roles.alpha?.sessionId === 'a-1'
      && disk.projects[host.workspace.id].roles.beta?.sessionId === 'b-1')
  } finally { await host.cleanup() }
}

{
  // 真 v1（无 profile）仍迁移；version:1 + profile 的混合形状按 v2 读
  const host = await makeHost({ workspaceId: 'ws-v1still' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(host.dir, { recursive: true })
    const legacy = {
      version: 1,
      overallCommander: null,
      projects: {
        [host.workspace.id]: {
          commander: { sessionId: 'cmd-1', declaredAt: '2026-01-01T00:00:00.000Z', declaredBy: 'legacy', source: 'manual' },
          roles: Object.fromEntries(ORG_ROLES.map(role => [role, role === 'analyst' ? { sessionId: 'a-1', declaredAt: null, declaredBy: 'legacy', source: 'manual' } : null])),
          history: [],
        },
      },
      history: [], requests: {},
    }
    await writeFile(host.orgPath, JSON.stringify(legacy, null, 2), 'utf8')
    const view = await host.call({ action: 'org' })
    expect('S2e', '真 v1（无任何 profile）仍迁移：migratedFromV1=true、dev/default、analyst 保留、migrate 一次',
      view.org.migratedFromV1 === true && view.org.project.profile.id === 'dev'
      && view.org.project.profile.source === 'default'
      && view.org.project.roles.analyst?.sessionId === 'a-1'
      && view.org.project.history.filter(row => row.action === 'migrate').length === 1)

    const mixed = {
      version: 1,
      overallCommander: null,
      projects: {
        [host.workspace.id]: {
          profile: { id: 'custom', label: '自定义项目', source: 'custom', roles: [{ key: 'alpha', label: '甲', order: 1 }] },
          commander: null, roles: { alpha: null }, history: [],
        },
      },
      history: [], requests: {},
    }
    await writeFile(host.orgPath, JSON.stringify(mixed, null, 2), 'utf8')
    const mixedView = await host.call({ action: 'org' })
    dump('S2f', 'version:1 + profile 混合形状', { migratedFromV1: mixedView.org.migratedFromV1, profile: mixedView.org.project.profile.id })
    expect('S2f', 'version:1 但含 profile → 按 v2 处理（不重置 profile、无 migrate）',
      mixedView.org.migratedFromV1 === false && mixedView.org.project.profile.id === 'custom'
      && mixedView.org.project.history.filter(row => row.action === 'migrate').length === 0)
  } finally { await host.cleanup() }
}

// ===========================================================================
section('S3. §5.4 损坏文件写前备份 / 备份失败 409 / 原文件不变')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-corrupt' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(host.dir, { recursive: true })
    const corrupt = '{ "version": 2, "projects": { this is not json'
    await writeFile(host.orgPath, corrupt, 'utf8')

    // 读：不备份、不写盘
    const readView = await host.call({ action: 'org' })
    expect('S3a', '损坏文件读取仍 200 + error + 空模型（既有行为不变）',
      readView.ok === true && typeof readView.error === 'string' && /降级/.test(readView.error)
      && readView.org.project.profile.id === 'dev')
    expect('S3a2', '读响应不冒充已备份（errors[0] 无 backupPath）',
      readView.errors.length === 1 && !('backupPath' in readView.errors[0]))
    expect('S3b', '读路径不备份、不写盘', (await host.readText()) === corrupt
      && backupNames(await dirNames(host)).length === 0)

    const bound = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: 'corrupt-write-1' })
    dump('S3c', '损坏文件写入响应', { ok: bound.ok, changed: bound.changed, errors: bound.errors })
    const names = await dirNames(host)
    const backups = backupNames(names)
    expect('S3c', '损坏文件写 → 200、成功恢复 v2、errors 含备份路径',
      bound.ok === true && bound.changed === true && bound.org.version === 2
      && bound.org.project.commander.sessionId === 'cmd-1'
      && bound.errors.length === 1 && typeof bound.errors[0].backupPath === 'string'
      && /已备份/.test(bound.errors[0].error) && /降级/.test(bound.errors[0].error))
    expect('S3d', '同目录恰好 1 个 org.json.corrupt-<UTC> 备份，命名合规',
      backups.length === 1 && /^org\.json\.corrupt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/.test(backups[0]))
    const backupText = await readFile(join(host.dir, backups[0]), 'utf8')
    expect('S3e', '备份字节与原损坏文件完全一致（可恢复）',
      backupText === corrupt && sha(backupText) === sha(corrupt),
      `backup_sha=${sha(backupText).slice(0, 12)} original_sha=${sha(corrupt).slice(0, 12)}`)
    expect('S3f', 'backupPath 指向真实备份文件', bound.errors[0].backupPath === join(host.dir, backups[0])
      && (await stat(bound.errors[0].backupPath)).isFile())
    const repaired = await host.readOrg()
    expect('S3g', '恢复后的 org.json 是正常 v2 文档（含新绑定）',
      repaired.version === 2 && repaired.projects[host.workspace.id].commander.sessionId === 'cmd-1')

    // 第二次写：不再备份、无 errors；且重放该回执仍返回首次响应
    const second = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    expect('S3h', '恢复正常后的第二次写：errors=[]、不新增备份、无残留 .tmp',
      second.ok === true && sameJson(second.errors, [])
      && backupNames(await dirNames(host)).length === 1
      && (await dirNames(host)).filter(name => name.endsWith('.tmp')).length === 0)
    const replayCorruptWrite = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: 'corrupt-write-1' })
    expect('S3i', '损坏恢复那次写的回执可按幂等重放（receiptVersion=2 正常路径）',
      sameJson(replayCorruptWrite, bound))

    // 另一次损坏（不同字节）→ 生成第二份备份，不覆盖第一份
    const corrupt2 = '{"version":2,"projects":"nope"}'
    await writeFile(host.orgPath, corrupt2, 'utf8')
    const bound2 = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    const backups2 = backupNames(await dirNames(host))
    dump('S3j', '第二次损坏后的备份', backups2)
    expect('S3j', '再次损坏写 → 新增一份备份（共 2 份）且旧备份内容不变',
      backups2.length === 2
      && (await readFile(join(host.dir, backups[0]), 'utf8')) === corrupt)
    const contents = await Promise.all(backups2.map(name => readFile(join(host.dir, name), 'utf8')))
    expect('S3j2', '两份备份内容分别是两次损坏的原始字节（互不覆盖）',
      contents.includes(corrupt) && contents.includes(corrupt2))
  } finally { await host.cleanup() }
}

{
  // 备份失败：org.json 是目录（真实不可复制源）
  const host = await makeHost({ workspaceId: 'ws-backupfail' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(join(host.dir, 'org.json'), { recursive: true })
    await writeFile(join(host.dir, 'org.json', 'keep.txt'), 'original-content', 'utf8')
    const before = await dirNames(host)
    const rejected = await expectReject('S3k', '备份失败（org.json 是目录）→ 409 且文案含「备份」「本次写入已拒绝」',
      host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() }),
      409, /备份/)
    dump('S3k', '409 error', rejected.message)
    expect('S3k2', '文案同时含「本次写入已拒绝」', /本次写入已拒绝/.test(rejected.message))
    const after = await dirNames(host)
    expect('S3l', '原目录结构不变：只有 org.json，没有备份/临时文件',
      sameJson(after, before) && sameJson(after, ['org.json']))
    expect('S3m', 'org.json 仍是目录，keep.txt 内容不变',
      (await stat(host.orgPath)).isDirectory()
      && (await readFile(join(host.orgPath, 'keep.txt'), 'utf8')) === 'original-content')
  } finally { await host.cleanup() }
}

{
  // 损坏 + 业务校验失败：备份已生成，但原文件未被覆盖
  const host = await makeHost({ workspaceId: 'ws-corrupt-reject' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(host.dir, { recursive: true })
    const corrupt = 'not json at all'
    await writeFile(host.orgPath, corrupt, 'utf8')
    const rejected = await expectReject('S3n', '损坏文件上非法角色绑定 → 409（业务拒绝）',
      host.call({ action: 'org-bind', kind: 'role', role: 'not-a-role', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() }), 409)
    dump('S3n', 'error', rejected.message)
    expect('S3o', '业务拒绝时备份已生成但原文件字节不变（备份先于业务校验）',
      backupNames(await dirNames(host)).length === 1 && (await host.readText()) === corrupt)
  } finally { await host.cleanup() }
}

{
  // 固定时钟：同毫秒内两次损坏写入必须落到 -1 后缀，绝不覆盖已有备份（COPYFILE_EXCL 语义）
  const host = await makeHost({ workspaceId: 'ws-excl' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(host.dir, { recursive: true })
    const RealDate = globalThis.Date
    const FIXED = '2026-11-23T08:30:40.758Z'
    globalThis.Date = class extends RealDate {
      constructor(...args) { if (args.length === 0) return new RealDate(FIXED); super(...args) }
      static now() { return new RealDate(FIXED).getTime() }
    }
    let first
    let second
    try {
      const a = 'AAAA-corrupt'
      await writeFile(host.orgPath, a, 'utf8')
      first = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
      const b = 'BBBB-corrupt'
      await writeFile(host.orgPath, b, 'utf8')
      second = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    } finally { globalThis.Date = RealDate }
    const names = await dirNames(host)
    const backups = backupNames(names)
    dump('S3p', '同毫秒两次备份的文件名', backups)
    expect('S3p', '固定同毫秒的两次损坏写 → 两份备份（base 与 base-1），不覆盖',
      backups.length === 2
      && backups.includes('org.json.corrupt-2026-11-23T08-30-40-758Z')
      && backups.includes('org.json.corrupt-2026-11-23T08-30-40-758Z-1'))
    const baseText = await readFile(join(host.dir, 'org.json.corrupt-2026-11-23T08-30-40-758Z'), 'utf8')
    const suffixText = await readFile(join(host.dir, 'org.json.corrupt-2026-11-23T08-30-40-758Z-1'), 'utf8')
    expect('S3p2', '两份备份内容分别为两次损坏的原始字节', baseText === 'AAAA-corrupt' && suffixText === 'BBBB-corrupt')
    expect('S3p3', '两次写都成功恢复为 v2 文档', first.ok === true && second.ok === true
      && typeof first.errors?.[0]?.backupPath === 'string' && typeof second.errors?.[0]?.backupPath === 'string')
  } finally { await host.cleanup() }
}

{
  // 20 个候选名都被占用时必须拒绝写（而不是覆盖），且原文件不变
  const host = await makeHost({ workspaceId: 'ws-exhaust' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(host.dir, { recursive: true })
    const RealDate = globalThis.Date
    const FIXED = '2026-11-23T09:00:00.000Z'
    const stamp = FIXED.replace(/[:.]/g, '-')
    globalThis.Date = class extends RealDate {
      constructor(...args) { if (args.length === 0) return new RealDate(FIXED); super(...args) }
      static now() { return new RealDate(FIXED).getTime() }
    }
    let rejected
    try {
      const candidates = [join(host.dir, `org.json.corrupt-${stamp}`)]
      for (let index = 1; index < 20; index += 1) candidates.push(join(host.dir, `org.json.corrupt-${stamp}-${index}`))
      for (const candidate of candidates) await writeFile(candidate, `occupied:${candidate}`, 'utf8')
      const corrupt = 'exhaust-original'
      await writeFile(host.orgPath, corrupt, 'utf8')
      rejected = await expectReject('S3q', '20 个候选备份名全被占用 → 409 拒绝写（不覆盖、不丢弃）',
        host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() }),
        409, /无法创建备份文件名/)
      const names = await dirNames(host)
      expect('S3q2', '原文件字节不变，且没有新增备份/临时文件',
        (await host.readText()) === corrupt
        && backupNames(names).length === 20
        && names.filter(name => name.endsWith('.tmp')).length === 0)
    } finally { globalThis.Date = RealDate }
    dump('S3q', '409 error', rejected.message)
  } finally { await host.cleanup() }
}

{
  // 并发写碰到损坏文件：串行链下只应产生一份备份
  const host = await makeHost({ workspaceId: 'ws-corrupt-concurrent' })
  try {
    host.addSession({ id: 'cmd-1' })
    await mkdir(host.dir, { recursive: true })
    await writeFile(host.orgPath, 'concurrent-corrupt', 'utf8')
    const results = await Promise.all([
      host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: 'cc-1' }),
      host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'cmd-1', confirmed: true, requestId: 'cc-2' }),
    ])
    const names = await dirNames(host)
    dump('S3r', '并发下备份数量', backupNames(names))
    expect('S3r', '并发两次写损坏文件：两次都成功、只产生 1 份备份（串行链）',
      results.every(row => row.ok === true) && backupNames(names).length === 1)
    const disk = await host.readOrg()
    expect('S3r2', '两份绑定都落盘（无丢失更新）',
      disk.version === 2
      && disk.projects[host.workspace.id].commander?.sessionId === 'cmd-1'
      && disk.overallCommander?.sessionId === 'cmd-1')
  } finally { await host.cleanup() }
}

// ===========================================================================
section('S4. §5.2 unbind 与 bind 对称')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-unbind' })
  try {
    host.addSession({ id: 'cmd-1' })
    host.addSession({ id: 'child-1', parentSession: 'cmd-1', origin: 'subagent' })
    host.addSession({ id: 'child-2', parentSession: 'cmd-1', origin: 'subagent' })

    await expectReject('S4a', '未落盘项目 unbind 合法 role → 409 且文案含「尚未落盘」',
      host.call({ action: 'org-unbind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 409, /尚未落盘/)
    await expectReject('S4b', '未落盘项目 unbind 未知 role → 409',
      host.call({ action: 'org-unbind', kind: 'role', role: 'no-such-role', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 409)
    expect('S4c', '被拒的 unbind 不创建 org.json', (await host.readText()) === null)

    await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    const noop = await host.call({ action: 'org-unbind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    dump('S4', '空槽位 unbind', { changed: noop.changed, notice: noop.notice })
    expect('S4d', '已落盘 + 合法 role 的空槽位仍是 no-op 200（幂等保留）',
      noop.ok === true && noop.changed === false && /无需解绑/.test(noop.notice))

    const bound = await host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    expect('S4e', '绑定 architect 成功（前置条件）', bound.ok === true)
    await expectReject('S4f', 'unbind 合法 role 但 sessionId 不匹配 → 409（既有行为）',
      host.call({ action: 'org-unbind', kind: 'role', role: 'architect', sessionId: 'child-2', confirmed: true, requestId: host.nextId() }), 409)
    const unbound = await host.call({ action: 'org-unbind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId() })
    expect('S4g', 'unbind 匹配的绑定 → 200 changed=true（既有行为）',
      unbound.ok === true && unbound.changed === true && unbound.org.project.roles.architect === null)

    await host.call({ action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId() })
    await expectReject('S4h', '已落盘项目中不属当前 profile 的 role unbind → 409 + 可用角色清单',
      host.call({ action: 'org-unbind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 409, /不属于当前项目模板/)
    // 对照：同一 role 在 bind 上也是 409
    await expectReject('S4i', '对照：同一 role 的 bind 也是 409（bind/unbind 对称）',
      host.call({ action: 'org-bind', kind: 'role', role: 'architect', sessionId: 'child-1', confirmed: true, requestId: host.nextId() }), 409, /不属于当前项目模板/)
    // commander / overall 解绑语义未被牵连
    const commanderNoop = await host.call({ action: 'org-unbind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    expect('S4j', 'kind=commander 解绑已绑定的指挥官正常（未被本轮改动影响）',
      commanderNoop.ok === true && commanderNoop.changed === true && commanderNoop.org.project.commander === null)
  } finally { await host.cleanup() }
}

// ===========================================================================
section('S5. §5.6 index.js 注释（代码零改动由 shell 审计；此处仅记录运行时无变化）')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-comment' })
  try {
    const view = await host.call({ action: 'org' })
    expect('S5', 'org 读接口行为不受注释改动影响（200 + 原有字段）',
      view.ok === true && view.org.version === 2 && typeof view.org.project.profile.id === 'string')
    const bindNoConfirm = await outcome(host.call({ action: 'org-bind', kind: 'overall-commander', sessionId: 'x' }))
    expect('S5b', '写操作前置校验未变（缺 confirmed → 400）', bindNoConfirm.ok === false && bindNoConfirm.status === 400)
  } finally { await host.cleanup() }
}

// ===========================================================================
section('S6. §5.6 templates 目录：只读深拷贝、仅读响应、不落库')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-templates' })
  try {
    host.addSession({ id: 'cmd-1' })
    const view = await host.call({ action: 'org' })
    const expected = catalogSnapshot()
    dump('S6', 'templates ids', view.templates.map(t => t.id))
    expect('S6', 'templates 含 dev/marketing/business-analysis，内容与内置模板深等',
      Array.isArray(view.templates) && sameJson(view.templates, expected)
      && sameJson(view.templates.map(t => t.id), ['dev', 'marketing', 'business-analysis'])
      && sameJson(view.templates.map(t => t.label), ['开发项目', '市场营销项目', '业务分析项目']))
    expect('S6b', 'templates 与模块级 ORG_TEMPLATES 不是同一引用',
      view.templates[0].roles !== ORG_TEMPLATES.dev.roles
      && view.templates[0] !== ORG_TEMPLATES.dev)

    // 就地篡改返回对象 → 服务端与后续响应不受影响
    view.templates[0].label = '被改坏'
    view.templates[0].roles[0].label = '被改坏的角色'
    view.templates[0].roles.push({ key: 'evil', label: '注入', order: 99 })
    view.templates.length = 1
    const again = await host.call({ action: 'org' })
    expect('S6c', '篡改响应后再次请求：templates 仍与原始目录深等，ORG_TEMPLATES 未被污染',
      sameJson(again.templates, catalogSnapshot())
      && ORG_TEMPLATES.dev.label === '开发项目'
      && sameJson(keys(ORG_TEMPLATES.dev.roles), ['analyst', 'architect', 'frontend', 'backend', 'test', 'audit']))
    expect('S6d', '每次请求都是新对象（无共享引用）',
      again.templates !== view.templates && again.templates[0].roles !== view.templates[0].roles)

    const bindRequestId = host.nextId('bind-tpl')
    const bound = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: bindRequestId })
    const unbind = await host.call({ action: 'org-unbind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    const profile = await host.call({ action: 'org-profile', profileId: 'dev', confirmed: true, requestId: host.nextId() })
    expect('S6e', '写响应（bind/unbind/profile）都不含 templates',
      !('templates' in bound) && !('templates' in unbind) && !('templates' in profile))
    const replayBind = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: bindRequestId })
    expect('S6f', '回执重放返回同一写响应且不含 templates（幂等回执不嵌入静态元数据）',
      sameJson(replayBind, bound) && !('templates' in replayBind))
    const disk = await host.readOrg()
    expect('S6g', 'org.json 顶层与项目层都没有 templates（不落库）',
      !('templates' in disk) && !('templates' in disk.projects[host.workspace.id]))
    expect('S6h', 'templateCatalog() 导出存在且每次返回新副本', typeof templateCatalog === 'function'
      && sameJson(templateCatalog(), catalogSnapshot())
      && templateCatalog() !== templateCatalog())
    // 纯读响应仍不写盘
    const before = { text: await host.readText(), mtime: await host.mtime() }
    await host.call({ action: 'org' })
    expect('S6i', '带 templates 的读响应仍不写盘（内容与 mtime 不变）',
      (await host.readText()) === before.text && (await host.mtime()) === before.mtime)
  } finally { await host.cleanup() }
}

// ===========================================================================
section('REG. 回归抽查（只查本轮改动可能影响的既有语义）')
// ===========================================================================
{
  const host = await makeHost({ workspaceId: 'ws-reg' })
  try {
    host.addSession({ id: 'cmd-1', title: '指挥官' })
    host.addSession({ id: 'child-1', parentSession: 'cmd-1', origin: 'subagent' })
    // 迁移写入仍只记录一次 migrate
    await mkdir(host.dir, { recursive: true })
    const v1 = {
      version: 1, overallCommander: null,
      projects: { [host.workspace.id]: { commander: null, roles: Object.fromEntries(ORG_ROLES.map(role => [role, null])), history: [] } },
      history: [], requests: {},
    }
    await writeFile(host.orgPath, JSON.stringify(v1, null, 2), 'utf8')
    const beforeRead = await host.readText()
    const migrated = await host.call({ action: 'org' })
    expect('REG1', 'v1 读迁移不变：migrate 1 条、读不写盘',
      migrated.org.migratedFromV1 === true
      && migrated.org.project.history.filter(row => row.action === 'migrate').length === 1
      && (await host.readText()) === beforeRead)
    const w1 = await host.call({ action: 'org-bind', kind: 'commander', sessionId: 'cmd-1', confirmed: true, requestId: host.nextId() })
    const disk1 = await host.readOrg()
    expect('REG2', '首次写落 v2 且 migrate 只出现一次',
      w1.ok === true && disk1.version === 2
      && disk1.projects[host.workspace.id].history.filter(row => row.action === 'migrate').length === 1)
    // 并发同 requestId 仍只写一次
    const payload = { action: 'org-bind', kind: 'role', role: 'analyst', sessionId: 'child-1', confirmed: true, requestId: 'reg-concurrent' }
    const results = await Promise.all(Array.from({ length: 5 }, () => host.call(payload)))
    expect('REG3', '并发 5 次同 requestId 返回同一响应',
      results.every(row => row.ok && sameJson(row, results[0])))
    const disk2 = await host.readOrg()
    expect('REG4', '并发下角色 history 只写一次（receiptVersion=2 回执被复用）',
      disk2.projects[host.workspace.id].history.filter(row => row.action === 'bind' && row.role === 'analyst').length === 1
      && disk2.requests['reg-concurrent']?.receiptVersion === 2)
    // 切换 profile 的既有语义
    const switched = await host.call({ action: 'org-profile', profileId: 'marketing', confirmed: true, requestId: host.nextId() })
    expect('REG5', '切 marketing 仍解绑被移除角色并写 profile-changed',
      switched.ok === true
      && switched.unbound.some(row => row.key === 'analyst')
      && switched.org.project.history.some(row => row.action === 'unbind' && row.reason === 'profile-changed'))
    const disk3 = await host.readOrg()
    const receipts = Object.entries(disk3.requests)
    dump('REG6', '全部回执版本', Object.fromEntries(receipts.map(([key, value]) => [key, value.receiptVersion])))
    expect('REG6', 'bind/unbind/profile 三类写的新回执都带 receiptVersion:2 且保留 response',
      receipts.length >= 3 && receipts.every(([, value]) =>
        value.receiptVersion === 2 && value.response && typeof value.response === 'object'))
  } finally { await host.cleanup() }
}

// ===========================================================================
section('RT. 路由层（workspace src/index.js + test-only Schema stub）关键状态码')
// ===========================================================================
registerHooks({
  resolve(specifier, context, next) {
    if (specifier === '@deepseek-ai/schemastery') return { url: SCHEMA_STUB, shortCircuit: true }
    return next(specifier, context)
  },
})
{
  const root = await mkdtemp(join(tmpdir(), 'v08-org-002-route-'))
  try {
    const dir = join(root, '.agent-team-manager')
    const orgPath = join(dir, 'org.json')
    const workspace = { id: 'ws-rt', title: '路由探针', path: root, sessionIds: ['root-r', 'cmd-r', 'child-r'] }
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
    const post = async body => {
      const response = await route.fetch(new Request('http://probe/api/agent-team', { method: 'POST', body: JSON.stringify(body) }))
      return { status: response.status, body: await response.json() }
    }
    expect('RT0', 'index.js 仍注册 /api/agent-team', !!route && route.path === '/api/agent-team')

    const read = await post({ action: 'org', workspaceId: workspace.id })
    expect('RT1', 'POST org → 200 且含 templates 三模板',
      read.status === 200 && Array.isArray(read.body.templates) && read.body.templates.length === 3)
    const unbind = await post({ action: 'org-unbind', workspaceId: workspace.id, kind: 'role', role: 'analyst', sessionId: 'child-r', confirmed: true, requestId: 'rt-1' })
    expect('RT2', '未落盘项目 unbind → 409（状态码经路由透出）', unbind.status === 409
      && /尚未落盘/.test(unbind.body.error ?? ''))

    // 损坏文件写：200 + backupPath，备份字节一致
    await mkdir(dir, { recursive: true })
    const corrupt = '{"version":2,"projects":{ broken'
    await writeFile(orgPath, corrupt, 'utf8')
    const written = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'commander', sessionId: 'cmd-r', confirmed: true, requestId: 'rt-2' })
    const backups = (await readdir(dir)).filter(name => name.startsWith('org.json.corrupt-'))
    expect('RT3', '路由层损坏写 → 200 + errors[0].backupPath，备份字节一致',
      written.status === 200 && typeof written.body.errors?.[0]?.backupPath === 'string'
      && backups.length === 1 && (await readFile(join(dir, backups[0]), 'utf8')) === corrupt)

    // v1 文件 + 旧回执：409
    await writeFile(orgPath, JSON.stringify({
      version: 1, overallCommander: null,
      projects: { [workspace.id]: { commander: null, roles: Object.fromEntries(['analyst', 'architect', 'frontend', 'backend', 'test', 'audit'].map(role => [role, null])), history: [] } },
      history: [], requests: { 'rt-legacy': { fingerprint: 'deadbeef', at: null, response: { ok: true, org: { version: 1 } } } },
    }, null, 2), 'utf8')
    const legacy = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'overall-commander', sessionId: 'root-r', confirmed: true, requestId: 'rt-legacy' })
    expect('RT4', '路由层旧回执重放 → 409，错误文案含旧回执失效，响应无 org 视图',
      legacy.status === 409 && /旧回执已失效/.test(legacy.body.error ?? '') && !('org' in legacy.body))
    const fresh = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'overall-commander', sessionId: 'root-r', confirmed: true, requestId: 'rt-fresh' })
    expect('RT5', '路由层新 requestId 正常 → 200 且 org.version=2', fresh.status === 200 && fresh.body.org.version === 2)

    // 备份失败：org.json 是目录 → 409
    await rm(orgPath, { force: true })
    await mkdir(orgPath, { recursive: true })
    await writeFile(join(orgPath, 'keep.txt'), 'keep', 'utf8')
    const refused = await post({ action: 'org-bind', workspaceId: workspace.id, kind: 'commander', sessionId: 'cmd-r', confirmed: true, requestId: 'rt-3' })
    expect('RT6', '路由层备份失败 → 409 且原目录未被改动',
      refused.status === 409 && /备份/.test(refused.body.error ?? '')
      && (await stat(orgPath)).isDirectory()
      && (await readFile(join(orgPath, 'keep.txt'), 'utf8')) === 'keep')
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
