// P2-004 legacy read-only adapter tests.
//
// Run: node --test test/legacy-adapters.test.js
// Every case builds its stores inside a fresh temp root; no repository file is opened for
// writing and no real workspace store is touched.
import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, statSync, writeFileSync } from 'node:fs'
import { join, sep } from 'node:path'
import { tmpdir } from 'node:os'

import {
  CODE,
  DISPATCH_DIR,
  DECISIONS_WRITER_EVIDENCE,
  MANAGER_DIR,
  P0_DIR,
  REASON,
  STORES,
  assertReadOnly,
  auditDecisionsOrphans,
  createJsonAdapter,
  createLegacyAdapters,
  createSqliteAdapter,
  createWorkspaceResolver,
} from '../src/legacy-adapters.js'
import { uuidv5, ID_NAMESPACE } from '../src/project-identity.js'

// ---------------------------------------------------------------------------
// Fixtures
// ---------------------------------------------------------------------------

function sha(abs) {
  return createHash('sha256').update(readFileSync(abs)).digest('hex')
}

function dirListing(dir) {
  return existsSync(dir) ? readdirSync(dir).sort() : []
}

/** Build a temp workspace with all seven legacy stores. */
function makeWorkspace({ withManager = true, withP0 = true, withDispatch = true, withProjects = true } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'p2004-adapters-'))
  if (withManager) {
    const dir = join(root, MANAGER_DIR)
    mkdirSync(dir, { recursive: true })
    writeFileSync(join(dir, 'management.json'), JSON.stringify({ contexts: {}, commands: [] }, null, 2), 'utf8')
    writeFileSync(join(dir, 'attention.json'), JSON.stringify({ items: [] }, null, 2), 'utf8')
    writeFileSync(join(dir, 'outcomes.json'), JSON.stringify({ records: [] }, null, 2), 'utf8')
    writeFileSync(join(dir, 'org.json'), JSON.stringify({ projects: {} }, null, 2), 'utf8')
  }
  if (withP0) {
    mkdirSync(join(root, P0_DIR), { recursive: true })
    const db = new DatabaseSync(join(root, P0_DIR, 'p0.sqlite3'))
    db.exec('PRAGMA journal_mode=WAL')
    db.exec('CREATE TABLE identities(entity_id TEXT PRIMARY KEY, generation INTEGER)')
    db.exec('CREATE TABLE bindings(k TEXT PRIMARY KEY)')
    db.prepare('INSERT INTO identities VALUES (?,?)').run('e1', 1)
    db.prepare('INSERT INTO bindings VALUES (?)').run('b1')
    db.close()
  }
  if (withDispatch) {
    mkdirSync(join(root, DISPATCH_DIR), { recursive: true })
    const db = new DatabaseSync(join(root, DISPATCH_DIR, 'dispatch.sqlite3'))
    db.exec('CREATE TABLE records(id TEXT PRIMARY KEY); CREATE TABLE requests(id TEXT PRIMARY KEY); CREATE TABLE occupancy(k TEXT PRIMARY KEY)')
    db.close()
  }
  if (withProjects) {
    for (const slug of ['alpha', 'beta']) {
      mkdirSync(join(root, 'projects', slug), { recursive: true })
      writeFileSync(join(root, 'projects', slug, 'decisions.json'), '{\n  "decisions": []\n}\n', 'utf8')
    }
  }
  return root
}

/** P2-002-shaped mapping: one project, one mapped workspace, two missions. */
function makeMapping({ workspaceId = 'ws-1' } = {}) {
  const projectId = uuidv5(ID_NAMESPACE, 'project:' + workspaceId + '/unverified-slug/alpha')
  const missionA = uuidv5(ID_NAMESPACE, 'mission-unregistered:' + projectId + '/alpha')
  const missionB = uuidv5(ID_NAMESPACE, 'mission-unregistered:' + projectId + '/beta')
  return {
    mappingId: 'aaaaaaaa-1111-4222-8333-444455556666',
    schemaVersion: 1,
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: 'WORKSPACE_ID_NOT_HOST_PROVIDED' },
    projects: [{ projectId, primaryWorkspaceId: workspaceId, workspaceIds: [] }],
    missions: [
      { missionId: missionA, projectId, legacySlug: 'alpha' },
      { missionId: missionB, projectId, legacySlug: 'beta' },
    ],
  }
}

function fullFingerprint(root) {
  const out = {}
  for (const rel of [
    join(MANAGER_DIR, 'management.json'),
    join(MANAGER_DIR, 'attention.json'),
    join(MANAGER_DIR, 'outcomes.json'),
    join(MANAGER_DIR, 'org.json'),
    join(P0_DIR, 'p0.sqlite3'),
    join(DISPATCH_DIR, 'dispatch.sqlite3'),
    join('projects', 'alpha', 'decisions.json'),
    join('projects', 'beta', 'decisions.json'),
  ]) {
    const abs = join(root, rel)
    out[rel] = existsSync(abs) ? { sha256: sha(abs), bytes: statSync(abs).size } : { sha256: null, bytes: null }
  }
  return out
}

// ---------------------------------------------------------------------------
// 1. Read-only surface
// ---------------------------------------------------------------------------

test('适配器表层只读：readOnly=true、深度冻结、暴露任何写方法即被 assertReadOnly 拒绝', () => {
  const root = makeWorkspace()
  const adapters = createLegacyAdapters({ root, mapping: makeMapping() })
  assert.equal(adapters.readOnly, true)
  assert.equal(Object.isFrozen(adapters), true)
  for (const [name, a] of Object.entries({ ...adapters.json, ...adapters.sqlite })) {
    assert.equal(a.readOnly, true, `${name}.readOnly`)
    assert.equal(Object.isFrozen(a), true, `${name} 未冻结`)
    assert.equal(assertReadOnly(a, name), a, `${name} 应通过只读断言`)
  }
  // 伪装的写方法会被识别
  const sneaky = Object.freeze({ readOnly: true, __frozen: true, save() {} })
  assert.throws(() => assertReadOnly(sneaky, 'sneaky'), (e) => e.code === CODE.ADAPTER_INVALID)
  const lying = Object.freeze({ readOnly: false, __frozen: true })
  assert.throws(() => assertReadOnly(lying, 'lying'), (e) => e.code === CODE.ADAPTER_INVALID)
  const unfrozen = { readOnly: true }  // 缺 __frozen 标记：未冻结，可能被追加写方法
  assert.throws(() => assertReadOnly(unfrozen, 'unfrozen'), (e) => e.code === CODE.ADAPTER_INVALID)
  // 名字像写方法但实际不拒绝写入 → 同样拒绝整个适配器
  const fakeWriter = Object.freeze({ readOnly: true, __frozen: true, write() { return 'ok' } })
  assert.throws(() => assertReadOnly(fakeWriter, 'fakeWriter'), (e) => e.code === CODE.ADAPTER_INVALID)
  rmSync(root, { recursive: true, force: true })
})

test('任何写入入口一律抛 READ_ONLY(405) 且不产生文件', () => {
  const root = makeWorkspace()
  const adapters = createLegacyAdapters({ root, mapping: makeMapping() })
  const before = dirListing(join(root, MANAGER_DIR))
  const files = ['management', 'attention', 'outcomes', 'org'].map((n) => adapters.json[n]).concat([adapters.sqlite.p0, adapters.sqlite.dispatch])
  for (const a of files) {
    assert.throws(() => a.write(), (e) => e.code === CODE.READ_ONLY && e.status === 405, `${a.storeName}.write`)
  }
  assert.throws(() => adapters.sqlite.p0.exec('DELETE FROM identities'), (e) => e.code === CODE.READ_ONLY)
  assert.throws(() => adapters.write(), (e) => e.code === CODE.READ_ONLY)
  assert.throws(() => adapters.save(), (e) => e.code === CODE.READ_ONLY)
  assert.deepEqual(dirListing(join(root, MANAGER_DIR)), before, '写拒绝后不得产生新文件')
  rmSync(root, { recursive: true, force: true })
})

test('SQLite 适配器只接受 SELECT：DDL/DML 语句被拒绝', () => {
  const root = makeWorkspace()
  const adapters = createLegacyAdapters({ root, mapping: makeMapping() })
  assert.deepEqual(JSON.parse(JSON.stringify(adapters.sqlite.p0.query('SELECT entity_id FROM identities'))), [{ entity_id: 'e1' }])
  for (const sql of ['DELETE FROM identities', 'DROP TABLE identities', 'UPDATE identities SET generation=2', 'CREATE TABLE x(a)']) {
    assert.throws(() => adapters.sqlite.p0.query(sql), (e) => e.code === CODE.READ_ONLY, sql)
  }
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 2. No write to disk (sha256 before/after)
// ---------------------------------------------------------------------------

test('只读路径不写盘：完整扫描前后每个存储文件 sha256 与字节数逐字节不变', () => {
  const root = makeWorkspace()
  const before = fullFingerprint(root)
  const beforeDirs = {
    manager: dirListing(join(root, MANAGER_DIR)),
    p0: dirListing(join(root, P0_DIR)),
    dispatch: dirListing(join(root, DISPATCH_DIR)),
    projects: dirListing(join(root, 'projects')),
  }

  const adapters = createLegacyAdapters({
    root,
    mapping: makeMapping(),
    decisionSources: [{ path: join(root, 'agent_team.py'), text: 'atomic_json(dest / "decisions.json", {"decisions": []})' }],
  })
  // 尽量多地触发读路径
  for (const name of ['management', 'attention', 'outcomes', 'org']) {
    adapters.json[name].inspect()
    adapters.json[name].read()
    adapters.json[name].count('items')
  }
  adapters.sqlite.p0.verifyReadOnly()
  adapters.sqlite.p0.counts()
  adapters.sqlite.p0.query('SELECT COUNT(*) AS n FROM identities')
  adapters.sqlite.dispatch.verifyReadOnly()
  adapters.sqlite.dispatch.counts()
  adapters.auditDecisions()
  adapters.inventory()
  adapters.fingerprint()
  adapters.projectIdForWorkspace('ws-1')

  const after = fullFingerprint(root)
  assert.deepEqual(after, before, '只读路径必须字节级零变化')
  // WAL 库在只读打开时不得留下 -shm / -wal 影子文件
  assert.deepEqual(dirListing(join(root, P0_DIR)), beforeDirs.p0, 'p0 目录不得新增 -wal/-shm')
  assert.deepEqual(dirListing(join(root, DISPATCH_DIR)), beforeDirs.dispatch, 'dispatch 目录不得新增文件')
  assert.deepEqual(dirListing(join(root, MANAGER_DIR)), beforeDirs.manager)
  assert.deepEqual(dirListing(join(root, 'projects')), beforeDirs.projects)
  rmSync(root, { recursive: true, force: true })
})

test('store 缺位不创建空库/空文件：只读适配器对不存在的路径返回 STORE_ABSENT', () => {
  const root = makeWorkspace({ withManager: false, withP0: false, withDispatch: false })
  const adapters = createLegacyAdapters({ root, mapping: makeMapping() })
  for (const name of ['management', 'attention', 'outcomes', 'org']) {
    const info = adapters.json[name].inspect()
    assert.equal(info.exists, false)
    assert.equal(info.reasonCode, REASON.STORE_ABSENT)
    assert.deepEqual(adapters.json[name].read(), {
      status: 'absent',
      storeName: name,
      path: join(root, MANAGER_DIR, `${name}.json`),
      reasonCode: REASON.STORE_ABSENT,
      value: null,
    })
    assert.equal(adapters.json[name].count('items'), null)
  }
  const p0 = adapters.sqlite.p0.verifyReadOnly()
  assert.equal(p0.opened, false)
  assert.equal(p0.reasonCode, REASON.STORE_ABSENT)
  assert.throws(() => adapters.sqlite.p0.counts(), (e) => e.code === CODE.STORE_ABSENT)
  assert.throws(() => adapters.sqlite.dispatch.query('SELECT 1'), (e) => e.code === CODE.STORE_ABSENT)
  // 关键：没有凭空造出目录或文件
  assert.equal(existsSync(join(root, MANAGER_DIR)), false, '不得创建 .agent-team-manager')
  assert.equal(existsSync(join(root, P0_DIR)), false, '不得创建 p0 目录')
  assert.equal(existsSync(join(root, DISPATCH_DIR)), false, '不得创建 dispatch 目录')
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 3. SQLite read-only verification (p0 / dispatch)
// ---------------------------------------------------------------------------

test('p0.sqlite3 与 dispatch.sqlite3 以只读 URI 打开、写入被拒、库文件 sha256 不变', () => {
  const root = makeWorkspace()
  for (const [name, rel] of [
    ['p0', join(root, P0_DIR, 'p0.sqlite3')],
    ['dispatch', join(root, DISPATCH_DIR, 'dispatch.sqlite3')],
  ]) {
    const beforeSha = sha(rel)
    const adapter = name === 'p0' ? createSqliteAdapter({ root, file: join(P0_DIR, 'p0.sqlite3'), storeName: 'p0' }) : createSqliteAdapter({ root, file: join(DISPATCH_DIR, 'dispatch.sqlite3'), storeName: 'dispatch' })
    const v = adapter.verifyReadOnly()
    assert.equal(v.opened, true, `${name} 应能只读打开`)
    assert.match(v.uri, /\?mode=ro/, `${name} 必须使用 mode=ro URI`)
    assert.equal(v.writeProbeAccepted, false, `${name} 写探针必须被拒绝`)
    assert.ok(v.writeProbeError, `${name} 应记录拒绝错误码`)
    assert.equal(v.unchanged, true, `${name} verify 前后自身指纹一致`)
    assert.equal(sha(rel), beforeSha, `${name} 文件 sha256 不得变化`)
    if (name === 'p0') {
      assert.deepEqual(v.tables, ['bindings', 'identities'])
      assert.deepEqual(adapter.counts().counts, { bindings: 1, identities: 1 })
    } else {
      assert.deepEqual(v.tables, ['occupancy', 'records', 'requests'])
      assert.deepEqual(adapter.counts().counts, { occupancy: 0, records: 0, requests: 0 })
    }
  }
  rmSync(root, { recursive: true, force: true })
})

test('SQLite 损坏文件被识别为 STORE_CORRUPT，且不被覆盖', () => {
  const root = makeWorkspace({ withP0: false })
  mkdirSync(join(root, P0_DIR), { recursive: true })
  const corrupt = join(root, P0_DIR, 'p0.sqlite3')
  writeFileSync(corrupt, 'this is not a sqlite database at all, just text'.repeat(3), 'utf8')
  const beforeBytes = readFileSync(corrupt)
  const adapter = createSqliteAdapter({ root, file: join(P0_DIR, 'p0.sqlite3'), storeName: 'p0' })
  const v = adapter.verifyReadOnly()
  assert.equal(v.opened, false)
  assert.ok([CODE.STORE_CORRUPT, CODE.STORE_UNREADABLE].includes(v.reasonCode), `实际 ${v.reasonCode}`)
  assert.deepEqual(readFileSync(corrupt), beforeBytes, '损坏文件不得被改写')
  assert.throws(() => adapter.counts(), (e) => [CODE.STORE_CORRUPT, CODE.STORE_UNREADABLE].includes(e.code))
  rmSync(root, { recursive: true, force: true })
})

test('路径越界被拒绝（不读取工作区之外的文件）', () => {
  const root = makeWorkspace()
  assert.throws(
    () => createJsonAdapter({ root, file: join('..', 'outside.json'), storeName: 'x' }),
    (e) => e.code === CODE.PATH_ESCAPE && e.status === 403,
  )
  assert.throws(() => createSqliteAdapter({ root, file: '..' + sep + 'elsewhere.sqlite3', storeName: 'y' }), (e) => e.code === CODE.PATH_ESCAPE)
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 4. workspaceId -> projectId (mapping only, never a guess)
// ---------------------------------------------------------------------------

test('workspaceId -> projectId 走映射表；无映射返回 unknown + 原因码，绝不按 slug 猜测', () => {
  const mapping = makeMapping({ workspaceId: 'ws-1' })
  const resolver = createWorkspaceResolver(mapping)
  assert.deepEqual(resolver.toProjectId('ws-1'), { status: 'known', projectId: mapping.projects[0].projectId, reasonCode: null })
  const miss = resolver.toProjectId('ws-unknown')
  assert.equal(miss.status, 'unknown')
  assert.equal(miss.projectId, null)
  assert.equal(miss.reasonCode, REASON.WORKSPACE_NOT_IN_MAPPING)
  assert.equal(miss.detail.includes('WORKSPACE_ID_NOT_HOST_PROVIDED'), true)
  assert.equal(resolver.toProjectId('').reasonCode, REASON.WORKSPACE_ID_MISSING)
  assert.equal(resolver.toProjectId(undefined).reasonCode, REASON.WORKSPACE_ID_MISSING)
  // 不按 slug 猜测：即使传入 legacy slug 也不命中
  assert.equal(resolver.toProjectId('alpha').status, 'unknown')
  // 映射缺失时整条链路返回 MAPPING_NOT_LOADED，而不是空实现
  const root = makeWorkspace()
  const noMap = createLegacyAdapters({ root })
  assert.deepEqual(noMap.projectIdForWorkspace('ws-1'), { status: 'unknown', projectId: null, reasonCode: REASON.MAPPING_NOT_LOADED })
  assert.deepEqual(noMap.knownWorkspaces(), [])
  assert.throws(() => createWorkspaceResolver(null), (e) => e.code === CODE.ADAPTER_INVALID)
  rmSync(root, { recursive: true, force: true })
})

test('真实 mappings.json 形状：workspaceId 为 null 时不冒充任何 projectId', () => {
  // 与 P2-002 实际产物同形：workspaceId=null + WORKSPACE_ID_NOT_HOST_PROVIDED
  const real = {
    mappingId: 'f079dc92-4892-4f5f-86d3-d3b6c47c7438',
    schemaVersion: 1,
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: 'WORKSPACE_ID_NOT_HOST_PROVIDED' },
    projects: [{ projectId: uuidv5(ID_NAMESPACE, 'project:x/y'), primaryWorkspaceId: null, workspaceIds: [] }],
    missions: [{ missionId: uuidv5(ID_NAMESPACE, 'mission-unregistered:z/beta'), projectId: uuidv5(ID_NAMESPACE, 'project:x/y'), legacySlug: 'beta' }],
  }
  const resolver = createWorkspaceResolver(real)
  assert.deepEqual(resolver.knownWorkspaces(), [], '映射表不认识任何 workspaceId')
  const r = resolver.toProjectId('2d1c6e40-0000-4000-8000-000000000000')
  assert.equal(r.status, 'unknown')
  assert.equal(r.reasonCode, REASON.WORKSPACE_NOT_IN_MAPPING)
  // 目录名/slug 一律不当作 workspaceId
  assert.equal(resolver.toProjectId('workbench-v10').status, 'unknown')
})

// ---------------------------------------------------------------------------
// 5. decisions.json orphan verdict with reproducible evidence
// ---------------------------------------------------------------------------

test('decisions.json 孤儿判定：全量空、无写入方，证据可复核', () => {
  const root = makeWorkspace()
  const audit = auditDecisionsOrphans({
    root,
    sourceText: [
      { path: 'agent_team.py', text: 'def cmd_create():\n    atomic_json(dest / "decisions.json", {"decisions": []})\n' },
      { path: 'plugin/src/manager-store.js', text: 'addDecision(id,value){ ... data.contexts[id].decisions ... }' },
    ],
  })
  assert.equal(audit.status, 'ok')
  assert.equal(audit.projects, 2)
  assert.equal(audit.withFile, 2)
  assert.equal(audit.emptyFiles, 2)
  assert.equal(audit.nonEmpty, 0, '没有任何项目含决策条目')
  assert.equal(audit.corrupt, 0)
  // 证据：源码里对 decisions.json 的引用只有初始化那一行
  const refs = audit.writerHits.filter((h) => h.file === 'agent_team.py')
  assert.equal(refs.length, 1)
  assert.match(refs[0].text, /decisions\.json/)
  assert.equal(DECISIONS_WRITER_EVIDENCE.initializationLine, 178)
  // management.json 才是决策权威（上下文里的 decisions 数组）
  assert.match(DECISIONS_WRITER_EVIDENCE.note, /management\.json/)
  rmSync(root, { recursive: true, force: true })
})

test('decisions.json 反向用例：有项目真的有条目时 nonEmpty 必须如实统计（不得永远报 0）', () => {
  const root = makeWorkspace()
  writeFileSync(join(root, 'projects', 'beta', 'decisions.json'), JSON.stringify({ decisions: [{ id: 'd1', text: 'x' }] }), 'utf8')
  const audit = auditDecisionsOrphans({ root })
  assert.equal(audit.withFile, 2)
  assert.equal(audit.nonEmpty, 1)
  assert.equal(audit.emptyFiles, 1)
  rmSync(root, { recursive: true, force: true })
})

// ---------------------------------------------------------------------------
// 6. Inventory (data authority table increment)
// ---------------------------------------------------------------------------

test('inventory 覆盖 7 份旧存储，逐份给出定位/写入方/权威/数据量，缺位者带原因码', () => {
  const root = makeWorkspace()
  const adapters = createLegacyAdapters({ root, mapping: makeMapping() })
  const rows = adapters.inventory()
  assert.equal(rows.length, 7)
  assert.deepEqual(rows.map((r) => r.id), ['S5', 'S6', 'S7', 'S8', 'S9', 'S10', 'S11'])
  for (const r of rows) {
    assert.equal(typeof r.store, 'string')
    assert.equal(typeof r.writer, 'string')
    assert.equal(typeof r.authority, 'string')
    assert.equal(typeof r.readOnlyAdapter, 'string')
    assert.ok('data' in r)
  }
  const decisions = rows[0]
  assert.equal(decisions.reasonCode, 'ORPHAN_NEVER_WRITTEN')
  assert.deepEqual(decisions.data, { projects: 2, withFile: 2, nonEmpty: 0, emptyFiles: 2 })
  const p0 = rows.find((r) => r.store === 'p0')
  assert.equal(p0.status, 'ok')
  assert.equal(p0.data.tables, 2)
  const dispatch = rows.find((r) => r.store === 'dispatch')
  assert.equal(dispatch.status, 'ok')
  for (const r of rows.filter((x) => ['management', 'attention', 'outcomes', 'org'].includes(x.store))) {
    assert.equal(r.status, 'ok')
    assert.match(r.sha256, /^[0-9a-f]{64}$/)
  }
  // 缺位 store 的 inventory 行必须带原因码而不是空值
  const emptyRoot = makeWorkspace({ withManager: false })
  const rows2 = createLegacyAdapters({ root: emptyRoot, mapping: makeMapping() }).inventory()
  const mgmt = rows2.find((r) => r.store === 'management')
  assert.equal(mgmt.exists, false)
  assert.equal(mgmt.reasonCode, REASON.STORE_ABSENT)
  rmSync(root, { recursive: true, force: true })
  rmSync(emptyRoot, { recursive: true, force: true })
})

test('契约常量与 V09-03 编号一致', () => {
  assert.equal(STORES.decisions.id, 'S5')
  assert.equal(STORES.management.id, 'S6')
  assert.equal(STORES.attention.id, 'S7')
  assert.equal(STORES.outcomes.id, 'S8')
  assert.equal(STORES.org.id, 'S9')
  assert.equal(STORES.p0.id, 'S10')
  assert.equal(STORES.dispatch.id, 'S11')
})

// ---------------------------------------------------------------------------
// 7. Repeatability
// ---------------------------------------------------------------------------

test('可重复运行：同一临时根目录连续三轮只读扫描，结果与指纹完全一致', () => {
  const root = makeWorkspace()
  const fingerprint0 = fullFingerprint(root)
  const runs = []
  for (let i = 0; i < 3; i += 1) {
    const adapters = createLegacyAdapters({ root, mapping: makeMapping() })
    runs.push(JSON.stringify(adapters.inventory().map((r) => [r.store, r.status, r.bytes])))
    adapters.sqlite.p0.counts()
    adapters.sqlite.dispatch.counts()
  }
  assert.equal(new Set(runs).size, 1, '三轮 inventory 必须一致')
  assert.deepEqual(fullFingerprint(root), fingerprint0)
  rmSync(root, { recursive: true, force: true })
  assert.equal(existsSync(root), false)
})