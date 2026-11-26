import test from 'node:test'
import assert from 'node:assert/strict'
import { createHash } from 'node:crypto'
import { existsSync, mkdirSync, mkdtempSync, readFileSync, readdirSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, relative } from 'node:path'
import {
  ACTION,
  DEFAULT_MAPPING_PATH,
  ID_NAMESPACE,
  IMPORT_STATUS,
  MAPPING_SCHEMA_VERSION,
  REASON,
  analyseProjects,
  assertMappingPath,
  buildImportPlan,
  commitImportPlan,
  commitImportPlanSafe,
  computeStats,
  deriveMissionIdForUnregisteredMission,
  deriveMissionIdFromEntity,
  deriveProjectIdForWorkspace,
  findProjectBySlug,
  isOpaqueId,
  listProjectDirs,
  loadMappingDocument,
  mintMigrationKey,
  normaliseWorkspaceEnvironment,
  observeProjectDir,
  renderPreview,
  saveMappingDocument,
  sha256Hex,
  uuidv5,
  validateMapping,
} from '../src/project-identity.js'

const LEDGER = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']

function tempWorkspace(t) {
  const ws = mkdtempSync(join(tmpdir(), 'dsh-project-identity-'))
  t.after(() => rmSync(ws, { recursive: true, force: true }))
  mkdirSync(join(ws, 'projects'), { recursive: true })
  return ws
}

/** Creates projects/workbench-v10/reports/ (needed by DEFAULT_MAPPING_PATH/checkpoint). */
function ensureV10Dir(ws) {
  mkdirSync(join(ws, 'projects', 'workbench-v10', 'reports'), { recursive: true })
}

/** A path that exists (so the p0 read is attempted) inside the temp workspace. */
function stubP0File(ws) {
  const abs = join(ws, 'p0-stub.sqlite3')
  writeFileSync(abs, '')
  return abs
}

function writeLedger(ws, slug, { createdAt = '2026-01-01T00:00:00+08:00', status = 'active', goal = `goal ${slug}` } = {}) {
  const dir = join(ws, 'projects', slug)
  mkdirSync(dir, { recursive: true })
  writeFileSync(join(dir, 'project.json'), `${JSON.stringify({ slug, goal, status, created_at: createdAt }, null, 2)}\n`)
  writeFileSync(join(dir, 'tasks.json'), `${JSON.stringify({ updated_at: createdAt, tasks: [] }, null, 2)}\n`)
  writeFileSync(join(dir, 'goal.md'), `# ${slug}\n`)
  writeFileSync(join(dir, 'events.jsonl'), `${JSON.stringify({ at: createdAt, type: 'project.created', task_id: null, detail: {} })}\n`)
  return dir
}

/** sha256 of every ledger file under projects/<slug>/, used as the zero-change witness. */
function ledgerHashes(ws) {
  const out = new Map()
  for (const slug of listProjectDirs(ws)) {
    for (const name of LEDGER) {
      const abs = join(ws, 'projects', slug, name)
      if (!existsSync(abs)) continue
      out.set(relative(ws, abs).split('\\').join('/'), createHash('sha256').update(readFileSync(abs)).digest('hex'))
    }
  }
  return out
}

function fakeP0({ workspaceKey = 'WSKEY-0001', missions = [] } = {}) {
  return {
    bindings: [{ workspace_key: workspaceKey, project_id: 'proj-1', registry_id: 'reg-1', canonical_path: 'C:/ws', revision: 1 }],
    missions: missions.map((m) => ({
      workspace_key: workspaceKey,
      locator: `projects/${m.slug}`,
      entity_id: m.entityId,
      generation: m.generation ?? '00000000-0000-4000-8000-0000000000aa',
      active: m.active ?? true,
      parentMissionId: null,
      sourceOrigin: { originCreatedAt: m.createdAt },
    })),
  }
}

function makeReadSql(p0) {
  return async (sql) => {
    assert.match(sql.trim(), /^SELECT /i, `只允许 SELECT：${sql}`)
    if (/FROM bindings/i.test(sql)) return p0.bindings
    return p0.missions
  }
}

const UUID_A = '11111111-1111-4111-8111-111111111111'
const UUID_B = '22222222-2222-4222-8222-222222222222'
const UUID_C = '33333333-3333-4333-8333-333333333333'

// ---------------------------------------------------------------------------

test('uuidv5 确定性与不透明性', () => {
  const a = uuidv5(ID_NAMESPACE, 'mission:ws/entity')
  const b = uuidv5(ID_NAMESPACE, 'mission:ws/entity')
  assert.equal(a, b)
  assert.notEqual(a, uuidv5(ID_NAMESPACE, 'mission:ws/entity '))
  assert.ok(isOpaqueId(a))
  // version/variant bits follow RFC 4122
  assert.equal(a[14], '5')
  assert.ok('89ab'.includes(a[19]))
  assert.equal(isOpaqueId('projects/demo'), false)
  assert.equal(isOpaqueId('demo'), false)
})

test('身份派生与路径、slug、workspaceId 脱钩（V09-02 §1.1/§1.3、方案 §五.2）', () => {
  const missionId = deriveMissionIdFromEntity({ workspaceKey: 'WSKEY-0001', entityId: UUID_A })
  const projectId = deriveProjectIdForWorkspace({ workspaceId: UUID_B, migrationKey: mintMigrationKey('demo-slug') })
  const unregistered = deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'demo-slug' })
  for (const id of [missionId, projectId, unregistered]) {
    assert.ok(isOpaqueId(id), `${id} 必须是 UUID 形态的不透明标识`)
    assert.ok(!id.includes('demo-slug'))
    assert.ok(!id.includes(UUID_A) && !id.includes(UUID_B))
    assert.ok(!id.includes('/') && !id.includes('\\') && !id.includes(':'))
  }
  // Same project, different slug => different mission id, but the projectId is stable.
  const other = deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'demo-slug-2' })
  assert.notEqual(unregistered, other)
  // Same workspace always yields the same projectId regardless of the directory.
  assert.equal(
    deriveProjectIdForWorkspace({ workspaceId: UUID_B, migrationKey: mintMigrationKey('demo-slug') }),
    deriveProjectIdForWorkspace({ workspaceId: UUID_B, migrationKey: mintMigrationKey('demo-slug') }),
  )
})

test('workspaceId 缺失时写 unknown + 原因码，不用目录名冒充（V09-02 §1.2）', () => {
  const unknown = normaliseWorkspaceEnvironment()
  assert.equal(unknown.workspaceId, null)
  assert.equal(unknown.unknownReason, REASON.WORKSPACE_ID_NOT_HOST_PROVIDED)
  const provided = normaliseWorkspaceEnvironment({ workspaceId: UUID_C })
  assert.equal(provided.workspaceId, UUID_C)
  assert.equal(provided.unknownReason, null)
  const emptyish = normaliseWorkspaceEnvironment({ workspaceId: '   ' })
  assert.equal(emptyish.workspaceId, null, '空白串不得冒充 workspaceId')
  assert.ok(emptyish.unknownReason)
})

test('逐目录枚举：项目清单来自磁盘而不是硬编码名单', (t) => {
  const ws = tempWorkspace(t)
  for (const slug of ['zeta', 'alpha', 'm-B', 'a']) writeLedger(ws, slug)
  assert.deepEqual(listProjectDirs(ws), ['a', 'alpha', 'm-B', 'zeta'])
})

test('反填：预览行数=实测项目数，ID 集合去重后数量不变，且使用 p0 已登记的身份', async (t) => {
  const ws = tempWorkspace(t)
  ensureV10Dir(ws)
  const slugs = ['team-smoke', 'todo-api', 'workbench-p0', 'workbench-v01']
  for (const slug of slugs) writeLedger(ws, slug)
  const p0 = fakeP0({
    missions: [
      { slug: 'team-smoke', entityId: UUID_A, createdAt: '2026-01-01T00:00:00+08:00' },
      { slug: 'todo-api', entityId: UUID_B, createdAt: '2026-01-01T00:00:00+08:00' },
    ],
  })
  const plan = await buildImportPlan({
    root: ws,
    readSql: makeReadSql(p0),
    p0DbPath: stubP0File(ws),
    now: () => '2026-02-01T00:00:00.000Z',
  })
  assert.equal(plan.p0.available, true, JSON.stringify(plan.p0))
  // 实观测目录 = 4 个项目 + 存放映射文件自身的 workbench-v10 目录（本阶段复用该 tracker 项目，
  // 不新建物理位置），后者没有账本故不生成身份，但预览必须逐行给出。
  assert.equal(plan.preview.counts.rows, slugs.length + 1, '预览行数必须等于实测项目目录数')
  assert.equal(plan.preview.counts.stopped, 1, '无来源物的 workbench-v10 目录必须停止并说明原因')
  assert.equal(plan.preview.stats.missions, slugs.length)
  assert.equal(plan.preview.stats.uniqueMissionIds, plan.preview.stats.missions, 'missionId 去重后数量必须不变')
  assert.equal(plan.preview.stats.uniqueProjectIds, plan.preview.stats.projects, 'projectId 去重后数量必须不变')
  assert.equal(plan.preview.validation.ok, true, JSON.stringify(plan.preview.validation.violations))

  const adopted = plan.rows.find((r) => r.legacySlug === 'team-smoke')
  assert.equal(adopted.action, ACTION.ADOPT)
  assert.equal(adopted.missionId, deriveMissionIdFromEntity({ workspaceKey: 'WSKEY-0001', entityId: UUID_A }))
  assert.ok(adopted.mission.p0 && adopted.mission.p0.entityId === UUID_A)

  // p0 未登记 + 空映射（首轮反填）=> 允许生成；同一工作区只产生一个 projectId。
  const minted = plan.rows.find((r) => r.legacySlug === 'workbench-v01')
  assert.equal(minted.action, ACTION.NEW, JSON.stringify(minted.issues))
  assert.equal(minted.missionIdSource, 'mint-unregistered')
  const projectIds = new Set(plan.rows.map((r) => r.projectId ?? r.mission?.projectId).filter(Boolean))
  assert.equal(projectIds.size, 1, '同一工作区只能产生一个 projectId（V09-02 §5.2 C3）')
})

test('幂等：二次执行不新增行，既有身份逐字不变', async (t) => {
  const ws = tempWorkspace(t)
  // 复刻真实盘布局：workbench-v10 既是 tracker 项目（有账本），也是映射文件所在目录。
  for (const slug of ['alpha', 'beta', 'gamma', 'workbench-v10']) writeLedger(ws, slug)
  const binding = { workspace_key: 'WSKEY-0001', project_id: 'p', registry_id: 'r', canonical_path: 'C:/ws', revision: 1 }
  const readSql = async (sql) => {
    assert.match(sql.trim(), /^SELECT /i)
    return /FROM bindings/i.test(sql) ? [binding] : []
  }
  const opts = {
    root: ws,
    readSql,
    p0DbPath: stubP0File(ws),
    // 显式给出宿主 workspaceId（不模拟宿主猜测），用于验证「一个工作区 = 一个项目」。
    env: { workspaceId: 'HOST-WS-0001', source: 'test:host' },
  }
  const plan1 = await buildImportPlan({ ...opts, now: () => '2026-02-01T00:00:00.000Z' })
  assert.equal(plan1.preview.counts.added, 4, JSON.stringify(plan1.rows.map((r) => [r.legacySlug, r.action, r.issues])))
  const committed1 = await commitImportPlanSafe(plan1, { now: () => '2026-02-01T00:00:01.000Z' })
  const doc1 = JSON.parse(readFileSync(plan1.mappingPath, 'utf8'))
  const ledgerAfter1 = ledgerHashes(ws)
  assert.equal(committed1.stats.missions, 4)
  assert.equal(committed1.stats.projects, 1, '一个工作区 = 一个项目（V09-02 §5.2 C3）')
  assert.equal(doc1.projects[0].primaryWorkspaceId, 'HOST-WS-0001')
  assert.equal(doc1.projects[0].primaryWorkspaceIdUnknownReason, null)
  assert.deepEqual(doc1.projects[0].workspaceIds, ['HOST-WS-0001'])

  const plan2 = await buildImportPlan({ ...opts, now: () => '2026-02-02T00:00:00.000Z' })
  assert.equal(plan2.preview.counts.added, 0, '二次运行不得新增身份')
  assert.equal(plan2.preview.counts.adopted, 0)
  assert.equal(plan2.preview.counts.existing, 4)
  const committed2 = await commitImportPlanSafe(plan2, { now: () => '2026-02-02T00:00:01.000Z' })
  const doc2 = JSON.parse(readFileSync(plan2.mappingPath, 'utf8'))
  assert.equal(committed2.stats.missions, 4)
  assert.deepEqual(doc2.missions, doc1.missions, '既有 mission 行必须逐字不变')
  assert.deepEqual(doc2.projects, doc1.projects, '既有 project 行必须逐字不变')
  assert.equal(doc2.mappingId, doc1.mappingId)
  assert.deepEqual(ledgerHashes(ws), ledgerAfter1, '二次运行同样不得触碰账本')

  // 最强形式的幂等：无新增时映射文件逐字节相同（createdAt/updatedAt 都不抖）。
  const run2Bytes = readFileSync(plan2.mappingPath, 'utf8')
  const plan3 = await buildImportPlan({ ...opts, now: () => '2026-02-03T00:00:00.000Z' })
  assert.equal(plan3.preview.counts.added, 0)
  await commitImportPlanSafe(plan3, { now: () => '2026-02-03T00:00:01.000Z' })
  assert.equal(readFileSync(plan3.mappingPath, 'utf8'), run2Bytes, '空转运行必须不改变映射文件任何字节')

  assert.equal(plan3.mapping.missions.length, 4)
  assert.equal(new Set(plan3.mapping.missions.map((m) => m.missionId)).size, 4)
})

test('迁移不写任何旧账本文件（T2-01 的模块级证据）', async (t) => {
  const ws = tempWorkspace(t)
  for (const slug of ['alpha', 'beta', 'workbench-v10']) writeLedger(ws, slug)
  const before = ledgerHashes(ws)
  const p0Row = { workspace_key: 'WSKEY-0001', project_id: 'p', registry_id: 'r', canonical_path: 'C:/ws', revision: 1 }
  const plan = await buildImportPlan({
    root: ws,
    readSql: async (sql) => (/FROM bindings/i.test(sql) ? [p0Row] : []),
    p0DbPath: stubP0File(ws),
    now: () => '2026-02-01T00:00:00.000Z',
  })
  const saved = await commitImportPlanSafe(plan, { now: () => '2026-02-01T00:00:01.000Z' })
  assert.deepEqual(ledgerHashes(ws), before, '旧账本 sha256 必须零变化')
  assert.ok(existsSync(plan.mappingPath))
  assert.equal(plan.mappingPath, join(ws, DEFAULT_MAPPING_PATH))
  assert.equal(saved.saved.path, join(ws, DEFAULT_MAPPING_PATH))
})

test('拒绝写旧账本与工作区外路径', (t) => {
  const ws = tempWorkspace(t)
  for (const name of LEDGER) {
    assert.throws(() => assertMappingPath(join(ws, 'projects', 'demo', name), ws), (err) => err.code === 'LEDGER_WRITE_REFUSED', name)
  }
  assert.throws(() => assertMappingPath(join(ws, 'tasks.json.bak'), ws), (err) => err.code === 'LEDGER_WRITE_REFUSED')
  assert.throws(() => assertMappingPath(join(ws, '.agent-teams', 'x.json'), ws), (err) => err.code === 'MAPPING_PATH_FORBIDDEN')
  assert.throws(() => assertMappingPath(join(ws, 'projects', 'other-project', 'x.json'), ws), (err) => err.code === 'MAPPING_PATH_FORBIDDEN')
  assert.equal(assertMappingPath(join(ws, DEFAULT_MAPPING_PATH), ws), join(ws, DEFAULT_MAPPING_PATH))
})

test('损坏的映射文件不被静默覆盖：报错、备份后再写（T2-13 语义）', async (t) => {
  const ws = tempWorkspace(t)
  writeLedger(ws, 'alpha')
  ensureV10Dir(ws)
  const mappingPath = join(ws, DEFAULT_MAPPING_PATH)
  writeFileSync(mappingPath, '{ this is not json')
  const loaded = loadMappingDocument(mappingPath)
  assert.equal(loaded.corrupt !== null, true)
  const corruptedSha = loaded.sha256
  await assert.rejects(
    buildImportPlan({ root: ws, readSql: async () => [], p0DbPath: null, now: () => '2026-02-01T00:00:00.000Z' }),
    (err) => err.code === 'MAPPING_CORRUPT' && err.status === 409,
  )
  // Bytes on disk are untouched by the failed plan.
  assert.equal(sha256Hex(readFileSync(mappingPath, 'utf8')), corruptedSha)

  const saved = saveMappingDocument(
    mappingPath,
    { mappingId: UUID_A, schemaVersion: MAPPING_SCHEMA_VERSION, projects: [], missions: [] },
    { allowedRoot: ws, corrupt: loaded, now: () => '2026-02-01T00:00:00.000Z' },
  )
  assert.ok(saved.backupPath && existsSync(saved.backupPath), '必须先产生 *.corrupt-<stamp> 备份')
  assert.equal(sha256Hex(readFileSync(saved.backupPath, 'utf8')), corruptedSha, '备份必须是原始损坏内容')
})

test('不变量校验能发现重复/悬空/越界状态与缺失原因码', () => {
  const base = {
    schemaVersion: MAPPING_SCHEMA_VERSION,
    workspaceEnvironment: { workspaceId: UUID_C, workspaceIdUnknownReason: null },
    projects: [
      {
        projectId: UUID_A,
        primaryWorkspaceId: null,
        primaryWorkspaceIdUnknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED,
        workspaceIds: [],
        status: 'active',
      },
    ],
    missions: [
      { missionId: UUID_B, projectId: UUID_A, legacySlug: 'alpha', status: 'active', createdAt: 'x', p0: null },
    ],
  }
  assert.equal(validateMapping(base).ok, true, JSON.stringify(validateMapping(base).violations))

  const noWorkspaceReason = structuredClone(base)
  noWorkspaceReason.workspaceEnvironment = { workspaceId: 'HOST-WS-9', workspaceIdUnknownReason: null }
  noWorkspaceReason.projects[0] = { ...noWorkspaceReason.projects[0], primaryWorkspaceId: null, primaryWorkspaceIdUnknownReason: null }
  assert.equal(
    validateMapping(noWorkspaceReason).violations.some((v) => v.code === 'MISSING_UNKNOWN_REASON'),
    true,
    'workspaceId 缺失且无原因码必须被发现（V09-02 §1）',
  )
  assert.equal(
    validateMapping({ ...base, workspaceEnvironment: { workspaceId: null } }).violations.some((v) => v.code === 'MISSING_UNKNOWN_REASON'),
    true,
    'workspaceEnvironment 缺原因码必须被发现',
  )

  const duplicateMission = structuredClone(base)
  // 两条 missionId 相同但 (projectId, legacySlug) 不同的行：结构校验（唯一约束）必须先抓到。
  duplicateMission.missions.push({ ...base.missions[0], legacySlug: 'beta' })
  const duplicateCodes = validateMapping(duplicateMission).violations.map((v) => v.code)
  assert.ok(
    duplicateCodes.includes('MAPPING_DUPLICATE_MISSION') || duplicateCodes.includes('DUPLICATE_MISSION_ID'),
    `missionId 重复必须被拒绝: ${JSON.stringify(duplicateCodes)}`,
  )

  const orphan = structuredClone(base)
  orphan.missions[0].projectId = UUID_C
  assert.equal(validateMapping(orphan).violations.some((v) => v.code === 'MAPPING_ORPHAN_MISSION'), true)

  const badStatus = structuredClone(base)
  badStatus.projects[0].status = 'review'
  assert.equal(validateMapping(badStatus).violations.some((v) => v.code === 'STATUS_OUT_OF_VOCABULARY'), true)

  const noReason = structuredClone(base)
  noReason.missions[0].createdAt = null
  assert.equal(validateMapping(noReason).violations.some((v) => v.code === 'MISSING_UNKNOWN_REASON'), true)

  const leaky = structuredClone(base)
  leaky.missions[0].missionId = 'mission-alpha'
  assert.equal(validateMapping(leaky).ok, false)

  const dupSlug = structuredClone(base)
  // 同一个 (projectId, legacySlug) 出现两次（missionId 不同）：唯一约束必须拒绝。
  dupSlug.missions.push({ ...base.missions[0], missionId: UUID_C })
  const dupSlugCodes = validateMapping(dupSlug).violations.map((v) => v.code)
  assert.ok(
    dupSlugCodes.includes('MAPPING_DUPLICATE_SLUG') || dupSlugCodes.includes('DUPLICATE_PROJECT_LEGACY_SLUG'),
    `(projectId, legacySlug) 重复必须被拒绝: ${JSON.stringify(dupSlugCodes)}`,
  )
})

test('停止规则：身份丢失/不可读来源/失活身份一律不自动生成（V09-02 §7-10）', () => {
  const workspace = { workspaceId: null, unknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED, source: 'host:not-supplied' }
  const observed = [
    { legacySlug: 'alpha', hasMetadata: true, metadata: { slug: 'alpha' }, issues: [], trackerStatus: 'active', mappedStatus: 'active', createdAt: '2026-01-01T00:00:00+08:00', createdAtUnknownReason: null, goal: 'g', missingLedgerFiles: [] },
    { legacySlug: 'lost-identity', hasMetadata: true, metadata: { slug: 'lost-identity' }, issues: [], trackerStatus: 'active', mappedStatus: 'active', createdAt: '2026-01-01T00:00:00+08:00', createdAtUnknownReason: null, goal: 'g', missingLedgerFiles: [] },
    { legacySlug: 'broken-json', hasMetadata: false, metadata: null, issues: ['project.json 不是合法 JSON'], trackerStatus: null, mappedStatus: null, createdAt: null, createdAtUnknownReason: REASON.CREATED_AT_NOT_ISO, goal: null, missingLedgerFiles: ['project.json'] },
  ]
  const mapping = {
    schemaVersion: MAPPING_SCHEMA_VERSION,
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED },
    projects: [
      {
        projectId: UUID_A,
        primaryWorkspaceId: null,
        primaryWorkspaceIdUnknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED,
        workspaceIds: [],
        status: 'active',
      },
    ],
    missions: [{ missionId: UUID_B, projectId: UUID_A, legacySlug: 'already', status: 'active', createdAt: '2026-01-01T00:00:00+08:00', p0: null }],
  }
  const p0 = { available: true, unknownReason: null, path: 'p', detail: null, bindings: [{ workspace_key: 'WSKEY-0001' }], missions: [] }
  const rows = analyseProjects({ observed, mapping, p0, workspace, now: () => '2026-02-01T00:00:00.000Z' })
  assert.equal(rows[1].action, ACTION.STOP, '映射非空且 p0 未登记 => 不补造')
  assert.match(rows[1].issues.join(' '), /身份丢失/)
  assert.equal(rows[2].action, ACTION.STOP)
  assert.equal(rows[0].action, ACTION.STOP, 'workspaceId 缺失且映射已有项目 => 拒绝猜测')

  // With a host workspaceId, unrelated-but-new directories under the same workspace
  // cannot be auto-imported either (same ambiguity rule).
  const withWorkspace = { workspaceId: UUID_C, unknownReason: null, source: 'host:cli-argument' }
  const rows2 = analyseProjects({ observed, mapping, p0, workspace: withWorkspace, now: () => '2026-02-01T00:00:00.000Z' })
  assert.equal(rows2[0].action, ACTION.STOP)

  // A first backfill (empty mapping) may mint.
  const emptyMapping = { ...mapping, projects: [], missions: [] }
  const rows3 = analyseProjects({ observed, mapping: emptyMapping, p0, workspace, now: () => '2026-02-01T00:00:00.000Z' })
  assert.equal(rows3[0].action, ACTION.NEW)
  assert.equal(rows3[0].missionIdSource, 'mint-unregistered')
  assert.equal(rows3[2].action, ACTION.STOP, '无来源物时即使首轮也不生成')
})

test('p0 不可读/失活/时间戳冲突时停止（不静默改号）', () => {
  const workspace = { workspaceId: null, unknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED, source: 'host:not-supplied' }
  const observed = [
    { legacySlug: 'alpha', hasMetadata: true, metadata: {}, issues: [], trackerStatus: 'active', mappedStatus: 'active', createdAt: '2026-01-01T00:00:00+08:00', createdAtUnknownReason: null, goal: null, missingLedgerFiles: [] },
  ]
  const emptyMapping = {
    schemaVersion: MAPPING_SCHEMA_VERSION,
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED },
    projects: [],
    missions: [],
  }
  const unreadable = analyseProjects({
    observed,
    mapping: emptyMapping,
    p0: { available: false, unknownReason: REASON.P0_STORE_UNREADABLE, detail: 'locked', missions: [] },
    workspace,
    now: () => '2026-02-01T00:00:00.000Z',
  })
  assert.equal(unreadable[0].action, ACTION.STOP)
  assert.match(unreadable[0].issues.join(' '), /P0_STORE_UNREADABLE/)

  const inactive = analyseProjects({
    observed,
    mapping: emptyMapping,
    p0: fakeP0({ missions: [{ slug: 'alpha', entityId: UUID_A, active: false, createdAt: '2026-01-01T00:00:00+08:00' }] }) && {
      available: true,
      unknownReason: null,
      detail: null,
      bindings: [{ workspace_key: 'WSKEY-0001' }],
      missions: [{ workspaceKey: 'WSKEY-0001', locator: 'projects/alpha', entityId: UUID_A, generation: 'g', active: false, parentMissionId: null, sourceOrigin: { originCreatedAt: '2026-01-01T00:00:00+08:00' } }],
    },
    workspace,
    now: () => '2026-02-01T00:00:00.000Z',
  })
  assert.equal(inactive[0].action, ACTION.STOP)
  assert.match(inactive[0].issues.join(' '), /失活/)

  const conflict = analyseProjects({
    observed,
    mapping: emptyMapping,
    p0: {
      available: true,
      unknownReason: null,
      detail: null,
      bindings: [{ workspace_key: 'WSKEY-0001' }],
      missions: [{ workspaceKey: 'WSKEY-0001', locator: 'projects/alpha', entityId: UUID_A, generation: 'g', active: true, parentMissionId: null, sourceOrigin: { originCreatedAt: '2025-12-31T00:00:00+08:00' } }],
    },
    workspace,
    now: () => '2026-02-01T00:00:00.000Z',
  })
  assert.equal(conflict[0].action, ACTION.STOP)
  assert.match(conflict[0].issues.join(' '), /GENERATION_CONFLICT/)
})

test('采纳 p0 身份：大小写不敏感匹配 locator，legacySlug 保留目录名原文', () => {
  const workspace = { workspaceId: null, unknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED, source: 'host:not-supplied' }
  const observed = [
    { legacySlug: 'Workbench-P0', hasMetadata: true, metadata: { slug: 'workbench-p0' }, issues: [], trackerStatus: 'completed', mappedStatus: 'completed', createdAt: '2026-01-01T00:00:00+08:00', createdAtUnknownReason: null, goal: null, missingLedgerFiles: [] },
  ]
  const emptyMapping = {
    schemaVersion: MAPPING_SCHEMA_VERSION,
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED },
    projects: [],
    missions: [],
  }
  const rows = analyseProjects({
    observed,
    mapping: emptyMapping,
    p0: {
      available: true,
      unknownReason: null,
      detail: null,
      bindings: [{ workspace_key: 'WSKEY-0001' }],
      missions: [{ workspaceKey: 'WSKEY-0001', locator: 'projects/workbench-p0', entityId: UUID_A, generation: 'g', active: true, parentMissionId: null, sourceOrigin: { originCreatedAt: '2026-01-01T00:00:00+08:00' } }],
    },
    workspace,
    now: () => '2026-02-01T00:00:00.000Z',
  })
  assert.equal(rows[0].action, ACTION.ADOPT)
  assert.equal(rows[0].mission.legacySlug, 'Workbench-P0', 'legacySlug 必须是目录名原文')
  assert.equal(rows[0].mission.p0.locator, 'projects/workbench-p0')
})

test('预览行数等于项目目录数，含需人工处理项也逐行给出', () => {
  const workspace = { workspaceId: null, unknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED, source: 'host:not-supplied' }
  const rows = ['a', 'b', 'c'].map((slug) => ({
    legacySlug: slug,
    action: ACTION.STOP,
    status: IMPORT_STATUS.NEEDS_ATTENTION,
    issues: ['x'],
    projectId: null,
    missionId: null,
    missionIdSource: null,
    observed: { trackerStatus: 'active' },
  }))
  const merged = {
    schemaVersion: MAPPING_SCHEMA_VERSION,
    workspaceEnvironment: { workspaceId: null, workspaceIdUnknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED },
    projects: [],
    missions: [],
  }
  const preview = renderPreview({
    root: 'R',
    mappingPath: 'M',
    mappingBefore: { exists: false, sha256: null },
    rows,
    merged,
    p0: { available: false, unknownReason: REASON.P0_STORE_ABSENT, bindings: [], missions: [] },
    workspace,
    now: 'now',
    fingerprint: 'fp',
  })
  assert.match(preview.text, /预览行数 = 已观测项目目录数 = 3/)
  assert.equal(preview.counts.rows, 3)
  const rowLines = preview.text.split('\n').filter((line) => /^\s*\d+\s+\|/.test(line))
  assert.equal(rowLines.length, 3, `每个项目一行，实际行:\n${rowLines.join('\n')}`)
  assert.match(rowLines[0], /^\s*1\s+\|\s+a\s+\|/)
})

test('computeStats 与 findProjectBySlug 供下游适配器使用', () => {
  const mapping = {
    projects: [{ projectId: UUID_A, primaryWorkspaceId: UUID_C, workspaceIds: [UUID_C] }],
    missions: [{ missionId: UUID_B, projectId: UUID_A, legacySlug: 'alpha', p0: { workspaceKey: 'k', entityId: UUID_C } }],
  }
  assert.deepEqual(computeStats(mapping), {
    projects: 1,
    missions: 1,
    uniqueProjectIds: 1,
    uniqueMissionIds: 1,
    uniqueProjectIdLegacySlug: 1,
    uniqueWorkspaceKeyEntityId: 1,
  })
  assert.equal(findProjectBySlug(mapping, 'alpha').project.projectId, UUID_A)
  assert.deepEqual(findProjectBySlug(mapping, 'missing'), { mission: null, project: null })
})

test('observeProjectDir 只读，且 slug 漂移与非法 status 会被记录', (t) => {
  const ws = tempWorkspace(t)
  const dir = writeLedger(ws, 'dir-name', { status: 'review' })
  writeFileSync(join(dir, 'project.json'), JSON.stringify({ slug: 'other', goal: 'g', status: 'review', created_at: 'not-a-date' }))
  const observed = observeProjectDir(ws, 'dir-name')
  assert.equal(observed.legacySlug, 'dir-name')
  assert.equal(observed.createdAt, null)
  assert.equal(observed.createdAtUnknownReason, REASON.CREATED_AT_NOT_ISO)
  assert.equal(observed.mappedStatus, null)
  assert.ok(observed.issues.some((i) => i.includes('不是合法 JSON') === false && i.includes('不一致')))
  assert.ok(observed.issues.some((i) => i.includes('不在 V09-02 §6 词表')))
  assert.equal(readdirSync(dir).includes('project.json'), true)
})

// Real planner/committer over isolated temp roots; injected SQL is deliberately
// mutable to exercise authority changes that byte-only hashing cannot observe.
async function authorityFixture(t) {
  const ws = tempWorkspace(t)
  writeLedger(ws, 'alpha')
  writeLedger(ws, 'workbench-v10')
  const p0 = fakeP0({ missions: [{ slug: 'alpha', entityId: UUID_A }] })
  const opts = { root: ws, p0DbPath: stubP0File(ws), readSql: makeReadSql(p0), env: { workspaceId: 'HOST-IDENTITY' } }
  const plan = await buildImportPlan(opts)
  await commitImportPlanSafe(plan)
  return { ws, p0, opts, mappingPath: plan.mappingPath }
}

for (const [name, mutate] of [
  ['inactive', p0 => { p0.missions[0].active = false }],
  ['duplicate locator active + inactive', p0 => { p0.missions.push({ ...p0.missions[0], entity_id: UUID_B, active: false }) }],
  ['generation', p0 => { p0.missions[0].generation = 'replacement-generation' }],
  ['entity reference', p0 => { p0.missions[0].entity_id = UUID_B }],
  ['moved locator', p0 => { p0.missions[0].locator = 'projects/moved' }],
]) {
  test(`existing mapping rejects p0 ${name} without deleting/rekeying`, async t => {
    const f = await authorityFixture(t)
    const before = readFileSync(f.mappingPath, 'utf8')
    mutate(f.p0)
    const plan = await buildImportPlan(f.opts)
    const row = plan.rows.find(row => row.legacySlug === 'alpha')
    assert.equal(row.action, ACTION.STOP)
    assert.equal(row.reasonCode, REASON.P0_IDENTITY_CONFLICT)
    assert.ok(row.issues.length)
    assert.deepEqual(plan.mapping.missions, plan.base.missions)
    assert.deepEqual(plan.identityRegistration.candidates, [])
    await assert.rejects(commitImportPlanSafe(plan, { allowPartial: true }), err => err.code === 'IMPORT_INCOMPLETE')
    assert.equal(readFileSync(f.mappingPath, 'utf8'), before)
  })
}

for (const [name, mutate] of [
  ['logical injection', f => { f.p0.missions[0].generation = 'changed-without-file-write' }],
  ['DB bytes', f => writeFileSync(f.opts.p0DbPath, 'changed')],
  ['WAL creation', f => writeFileSync(`${f.opts.p0DbPath}-wal`, 'new WAL generation')],
  ['rollback journal creation', f => writeFileSync(`${f.opts.p0DbPath}-journal`, 'pending change')],
]) {
  test(`plan-to-commit p0 ${name} refuses stale write`, async t => {
    const f = await authorityFixture(t)
    const before = readFileSync(f.mappingPath, 'utf8')
    const plan = await buildImportPlan(f.opts)
    mutate(f)
    await assert.rejects(commitImportPlanSafe(plan), err => err.code === 'OBSERVATION_CHANGED')
    assert.equal(readFileSync(f.mappingPath, 'utf8'), before)
  })
}

test('WAL already present and changed after plan is rejected by synchronous commit too', async t => {
  const f = await authorityFixture(t)
  writeFileSync(`${f.opts.p0DbPath}-wal`, 'wal-before')
  const plan = await buildImportPlan(f.opts)
  writeFileSync(`${f.opts.p0DbPath}-wal`, 'wal-after')
  assert.throws(() => commitImportPlan(plan), err => err.code === 'OBSERVATION_CHANGED')
})

test('sync commit fails closed without logical revalidation and async lock encloses re-read/write', async t => {
  const f = await authorityFixture(t)
  const plan = await buildImportPlan(f.opts)
  assert.throws(() => commitImportPlan(plan), err => err.code === 'P0_AUTHORITY_REVALIDATION_REQUIRED')
  let locked = false
  let reads = 0
  const result = await commitImportPlanSafe(plan, {
    withP0AuthorityLock: async callback => {
      locked = true
      try { return await callback() } finally { locked = false }
    },
    readSql: async sql => { assert.equal(locked, true); reads++; return f.opts.readSql(sql) },
  })
  assert.ok(result.saved)
  assert.equal(reads, 2)
  assert.equal(locked, false)
})

test('authority file drift during planning rejects mixed snapshot', async t => {
  const ws = tempWorkspace(t)
  writeLedger(ws, 'alpha')
  const p0DbPath = stubP0File(ws)
  const p0 = fakeP0()
  const reader = makeReadSql(p0)
  await assert.rejects(buildImportPlan({ root: ws, p0DbPath, readSql: async sql => {
    if (/FROM bindings/.test(sql)) writeFileSync(`${p0DbPath}-wal`, 'writer raced snapshot')
    return reader(sql)
  } }), err => err.code === 'OBSERVATION_CHANGED')
})

test('fresh root without projects previews read-only without mkdir', async t => {
  const ws = mkdtempSync(join(tmpdir(), 'dsh-empty-identity-'))
  t.after(() => rmSync(ws, { recursive: true, force: true }))
  const before = readdirSync(ws)
  const plan = await buildImportPlan({ root: ws })
  assert.equal(plan.preview.counts.rows, 0)
  assert.equal(plan.preview.validation.ok, true)
  assert.deepEqual(readdirSync(ws), before)
  assert.equal(existsSync(join(ws, 'projects')), false)
})

test('registration candidates are only identity ambiguity, never a p0 conflict STOP', async t => {
  const f = await authorityFixture(t)
  writeLedger(f.ws, 'new-project')
  writeLedger(f.ws, 'broken-project')
  writeFileSync(join(f.ws, 'projects', 'broken-project', 'project.json'), '{}')
  f.p0.missions.push({ ...f.p0.missions[0], entity_id: UUID_B, active: false })
  const plan = await buildImportPlan(f.opts)
  assert.deepEqual(plan.identityRegistration.candidates.map(row => row.legacySlug), ['new-project'])
  assert.equal(plan.rows.find(row => row.legacySlug === 'new-project').reasonCode, REASON.IDENTITY_AMBIGUOUS)
})
