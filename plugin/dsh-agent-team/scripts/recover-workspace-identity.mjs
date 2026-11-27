// Explicit, journalled recovery for the approved historical P0 identity conflict.
import { createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { copyFileSync, existsSync, lstatSync, mkdirSync, mkdtempSync, readFileSync, realpathSync, renameSync, rmdirSync, rmSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve, relative } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { execFileSync } from 'node:child_process'
import {
  buildImportPlan, canonicalizeHistoricalMissions, HISTORICAL_P0_MISSION_IDS,
  listProjectDirs, loadMappingDocument, readP0MissionIdentities,
} from '../src/project-identity.js'

const hash = bytes => createHash('sha256').update(bytes).digest('hex')
const fail = message => { throw new Error(message) }
const WORKSPACE_ID = '24730db3-5382-4239-b570-8ab946ad1bd5'
const OLD_REQUEST_ID = 'b1888f9c-9592-441e-80e2-50c99207f664'
function argsOf(argv) {
  const args = { mode: 'dry-run' }
  for (let i = 0; i < argv.length; i++) {
    const key = argv[i]
    if (key === '--apply') { args.mode = 'apply'; continue }
    if (key === '--rollback') { args.mode = 'rollback'; args.receipt = argv[++i]; continue }
    if (key === '--status') { args.mode = 'status'; args.receipt = argv[++i]; continue }
    if (key === '--dry-run') continue
    if (!['--root', '--backup', '--decision', '--expect-receipt', '--pending-cleared'].includes(key) || !argv[i + 1]) fail(`未知或缺值参数：${key}`)
    args[key.slice(2)] = argv[++i]
  }
  if (!args.root || (['status', 'rollback'].includes(args.mode) ? !args.receipt : !args.backup || !args.decision)) {
    fail('用法: --root <工作区根> --backup <备份目录> --decision <授权文件> [--apply --expect-receipt <id> --pending-cleared <原请求号>]；或 --status/--rollback <id>')
  }
  return args
}
function checkedPath(root, path, { file = true } = {}) {
  const rootReal = realpathSync(root), target = resolve(rootReal, path)
  const rel = relative(rootReal, target)
  if (rel.startsWith('..') || rel === '..' || rel === '' && file || /^[A-Za-z]:/.test(rel)) fail(`路径越出工作区: ${target}`)
  let cursor = rootReal
  for (const segment of rel.split(/[\\/]/).filter(Boolean)) {
    cursor = join(cursor, segment)
    if (lstatSync(cursor).isSymbolicLink()) fail(`拒绝符号链接: ${cursor}`)
  }
  const stat = lstatSync(target)
  if (file && !stat.isFile() || !file && !stat.isDirectory()) fail(`路径类型不符: ${target}`)
  return target
}
function parseJson(path) { return JSON.parse(readFileSync(path, 'utf8')) }

export async function dryRun({ root, backup, decisionPath, includeCandidate = false }) {
  const rootReal = realpathSync(root)
  const backupPath = checkedPath(rootReal, backup, { file: false })
  const decisionFile = checkedPath(rootReal, decisionPath)
  const decision = parseJson(decisionFile)
  const workspaceId = WORKSPACE_ID
  if (decision.workspaceId !== workspaceId || decision.canonical !== 'p0') fail('授权文件范围或身份选择不符')
  const mappingPath = checkedPath(rootReal, join(backupPath, 'projects__workbench-v10__mappings.json'))
  const p0Path = checkedPath(rootReal, join(backupPath, '.agent-team-workbench-p0', 'p0.sqlite3'))
  for (const suffix of ['-wal', '-shm', '-journal']) if (existsSync(p0Path + suffix)) fail(`备份 P0 存在活动日志 ${suffix}`)
  const currentMapping = join(rootReal, 'projects', 'workbench-v10', 'mappings.json')
  const marker = join(rootReal, '.agent-team-manager', 'workspace.json')
  if (existsSync(currentMapping) || existsSync(marker)) fail('现场已存在映射或启用标记；拒绝按空状态预演')
  const currentP0 = join(rootReal, '.agent-team-workbench-p0', 'p0.sqlite3')
  let currentP0Hash = null
  if (existsSync(currentP0)) {
    checkedPath(rootReal, currentP0)
    for (const suffix of ['-wal', '-shm', '-journal']) if (existsSync(currentP0 + suffix)) fail(`当前 P0 存在活动日志 ${suffix}`)
    currentP0Hash = hash(readFileSync(currentP0))
    const currentDb = new DatabaseSync(currentP0, { readOnly: true })
    try {
      if (currentDb.prepare('PRAGMA quick_check').get()?.quick_check !== 'ok') fail('当前 P0 完整性检查失败')
      const names = currentDb.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name NOT LIKE 'sqlite_%'").all().map(row => row.name)
      if (['bindings', 'identities', 'drafts', 'confirmations'].some(name => !names.includes(name))) fail('当前 P0 缺少核心表')
      for (const name of names) if (currentDb.prepare(`SELECT count(*) AS n FROM "${name.replaceAll('"', '""')}"`).get().n !== 0) fail(`当前 P0 表 ${name} 非空`)
    } finally { currentDb.close() }
  }
  if (decision.currentEmptyP0Sha256 !== currentP0Hash) fail('当前空 P0 哈希与用户授权清单不符')
  const oldBytes = readFileSync(mappingPath), p0Bytes = readFileSync(p0Path)
  if (decision.backupMappingSha256 !== hash(oldBytes) || decision.backupP0Sha256 !== hash(p0Bytes)) fail('备份完整哈希与用户授权清单不符')
  const loaded = loadMappingDocument(mappingPath)
  if (loaded.corrupt || !loaded.mapping) fail('备份映射无效')
  if (loaded.mapping.workspaceEnvironment?.workspaceId !== workspaceId) fail('备份映射工作区身份不符')
  const db = new DatabaseSync(p0Path, { readOnly: true })
  const tmp = mkdtempSync(join(tmpdir(), 'identity-rehearsal-'))
  try {
    const readSql = async (sql, params = []) => db.prepare(sql).all(...params)
    const p0 = await readP0MissionIdentities(p0Path, readSql)
    if (!p0.available) fail('备份 P0 不可读或缺少绑定')
    const evidence = Object.keys(HISTORICAL_P0_MISSION_IDS).map(legacySlug => {
      const path = checkedPath(rootReal, join(rootReal, 'projects', legacySlug, 'project.json'))
      const bytes = readFileSync(path)
      return { legacySlug, projectSha256: hash(bytes), createdAt: parseJson(path).created_at }
    })
    const receiptId = hash(Buffer.concat([oldBytes, p0Bytes, readFileSync(decisionFile)])).slice(0, 24)
    const converted = canonicalizeHistoricalMissions({ mapping: loaded.mapping, p0, projectEvidence: evidence, decision, receiptId })
    const candidateBytes = Buffer.from(JSON.stringify(converted.mapping, null, 2) + '\n')
    const candidatePath = join(tmp, 'mappings.json')
    writeFileSync(candidatePath, candidateBytes)
    const before = listProjectDirs(rootReal).map(slug => {
      const path = join(rootReal, 'projects', slug, 'project.json')
      return [slug, existsSync(path) ? hash(readFileSync(checkedPath(rootReal, path))) : null]
    })
    const plan = await buildImportPlan({ root: rootReal, mappingPath: candidatePath, p0DbPath: p0Path, readSql,
      env: { workspaceId, source: 'host:registry' } })
    const after = listProjectDirs(rootReal).map(slug => {
      const path = join(rootReal, 'projects', slug, 'project.json')
      return [slug, existsSync(path) ? hash(readFileSync(checkedPath(rootReal, path))) : null]
    })
    if (JSON.stringify(before) !== JSON.stringify(after) || hash(readFileSync(mappingPath)) !== hash(oldBytes) ||
        (currentP0Hash && hash(readFileSync(currentP0)) !== currentP0Hash) ||
        hash(readFileSync(p0Path)) !== hash(p0Bytes)) fail('预演期间来源物发生变化')
    const counts = Object.fromEntries(['existing', 'new', 'adopt', 'stop'].map(action => [action, plan.rows.filter(row => row.action === action).length]))
    const result = { mode: 'dry-run', workspaceId, backup: backupPath, receiptId,
      sha256: { backupMapping: hash(oldBytes), backupP0: hash(p0Bytes), currentP0: currentP0Hash, candidateMapping: hash(candidateBytes) },
      audit: converted.audit, counts, candidates: plan.identityRegistration?.candidates?.map(row => row.legacySlug) ?? [],
      stopped: plan.rows.filter(row => row.action === 'stop').map(row => ({ slug: row.legacySlug, reason: row.reasonCode, issues: row.issues })) }
    const expectedNew = ['session-link-review', 'workbench-next'].sort()
    if (plan.rows.length !== 14 || counts.existing !== 12 || counts.new !== 0 || counts.adopt !== 0 || counts.stop !== 2 ||
        JSON.stringify([...result.candidates].sort()) !== JSON.stringify(expectedNew) ||
        JSON.stringify(result.stopped.map(row => row.slug).sort()) !== JSON.stringify(expectedNew) ||
        result.stopped.some(row => row.reason !== 'IDENTITY_AMBIGUOUS') ||
        plan.rows.some(row => !expectedNew.includes(row.legacySlug) && row.action !== 'existing')) {
      fail(`预演结果不符合 12 复用/2 指定候选: ${JSON.stringify(result)}`)
    }
    return includeCandidate ? { ...result, candidateBytes } : result
  } finally { db.close(); rmSync(tmp, { recursive: true, force: true }) }
}

function assertStopped() {
  let listing
  try {
    if (process.platform === 'win32') listing = execFileSync('tasklist', ['/FO', 'CSV', '/NH'], { encoding: 'utf8', timeout: 10000 })
    else if (process.platform === 'linux' || process.platform === 'darwin') listing = execFileSync('ps', ['-A', '-o', 'comm='], { encoding: 'utf8', timeout: 10000 })
    else fail('未知平台，无法核实 DSH 已停机')
  } catch (error) { fail(`无法核实 DSH 已停机: ${error.message}`) }
  if (/dsh desktop|deepseek harness/i.test(listing)) fail('DSH 进程仍在运行；停止后再执行迁移')
}
function journalPaths(root, receipt) {
  if (!/^[a-f0-9]{24}$/.test(receipt)) fail('收据号格式无效')
  const rootReal = realpathSync(root)
  const base = join(rootReal, '.agent-team-manager', 'migrations', `identity-recovery-${receipt}`)
  return { root: rootReal, base, journal: join(base, 'journal.json'), rollbackP0: join(base, 'rollback-p0.sqlite3'),
    targetP0: join(rootReal, '.agent-team-workbench-p0', 'p0.sqlite3'), targetMapping: join(rootReal, 'projects', 'workbench-v10', 'mappings.json') }
}
function writeJournal(path, record) {
  const temp = path + '.tmp'
  writeFileSync(temp, JSON.stringify(record, null, 2) + '\n', { flag: 'w', flush: true })
  renameSync(temp, path)
}
async function withMigrationLock(root, fn) {
  const lock = join(root, '.agent-team-manager', '.identity-recovery-lock')
  if (!existsSync(join(root, '.agent-team-manager'))) fail('插件状态目录不存在')
  try { mkdirSync(lock) } catch { fail('已有身份迁移正在进行或锁状态不明') }
  try { return await fn() } finally { rmdirSync(lock) }
}
function fileHash(path) { return existsSync(path) ? hash(readFileSync(path)) : null }
function assertNoSqliteSidecars(path) {
  for (const suffix of ['-wal', '-shm', '-journal']) if (existsSync(path + suffix)) fail(`SQLite 活动日志存在: ${path + suffix}`)
}

/** Read-only status; it never resolves an ambiguous interrupted stage by itself. */
export function migrationStatus({ root, receipt }) {
  const paths = journalPaths(root, receipt)
  const journal = parseJson(checkedPath(paths.root, paths.journal))
  if (journal.receiptId !== receipt || journal.workspaceId !== WORKSPACE_ID ||
      journal.targets?.p0 !== paths.targetP0 || journal.targets?.mapping !== paths.targetMapping) fail('迁移收据范围不符')
  for (const path of [paths.targetP0, paths.targetMapping, paths.rollbackP0]) if (existsSync(path)) checkedPath(paths.root, path)
  return { journal, observed: { currentP0: fileHash(paths.targetP0), mapping: fileHash(paths.targetMapping), rollbackP0: fileHash(paths.rollbackP0) } }
}

/** Write only after an explicit dry-run receipt and stopped-process check. */
export async function applyMigration({ root, backup, decisionPath, expectedReceipt, pendingCleared, stopCheck = assertStopped }) {
  if (pendingCleared !== OLD_REQUEST_ID) fail('必须先在界面结束原 pending，并明确提供其请求号')
  if (!/^[a-f0-9]{24}$/.test(expectedReceipt ?? '')) fail('必须提供只读预演的收据号')
  stopCheck()
  const prepared = await dryRun({ root, backup, decisionPath, includeCandidate: true })
  if (prepared.receiptId !== expectedReceipt) fail('来源/授权与预演收据不一致')
  const paths = journalPaths(root, expectedReceipt)
  if (existsSync(paths.base)) fail('同一迁移收据已有日志；请先只读查看状态')
  return withMigrationLock(paths.root, async () => {
    stopCheck()
    const fresh = await dryRun({ root, backup, decisionPath, includeCandidate: true })
    if (fresh.receiptId !== expectedReceipt || fresh.sha256.currentP0 !== prepared.sha256.currentP0 ||
        fresh.sha256.candidateMapping !== prepared.sha256.candidateMapping) fail('锁定后预演漂移')
    checkedPath(paths.root, paths.targetP0)
    assertNoSqliteSidecars(paths.targetP0)
    if (fileHash(paths.targetP0) !== fresh.sha256.currentP0 || existsSync(paths.targetMapping)) fail('目标状态漂移')
    mkdirSync(dirname(paths.base), { recursive: true })
    mkdirSync(paths.base)
    const p0Stage = paths.targetP0 + `.identity-${expectedReceipt}.tmp`
    const mappingStage = paths.targetMapping + `.identity-${expectedReceipt}.tmp`
    const record = { receiptId: expectedReceipt, workspaceId: WORKSPACE_ID, stage: 'preparing',
      createdAt: new Date().toISOString(), backup: fresh.backup, sha256: fresh.sha256, audit: fresh.audit,
      targets: { p0: paths.targetP0, mapping: paths.targetMapping }, pendingCleared: OLD_REQUEST_ID }
    writeJournal(paths.journal, record)
    try {
      copyFileSync(paths.targetP0, paths.rollbackP0)
      if (fileHash(paths.rollbackP0) !== fresh.sha256.currentP0) fail('回滚 P0 副本哈希不符')
      copyFileSync(join(fresh.backup, '.agent-team-workbench-p0', 'p0.sqlite3'), p0Stage)
      writeFileSync(mappingStage, fresh.candidateBytes, { flag: 'wx', flush: true })
      if (fileHash(p0Stage) !== fresh.sha256.backupP0 || fileHash(mappingStage) !== fresh.sha256.candidateMapping) fail('暂存文件哈希不符')
      record.stage = 'prepared'; writeJournal(paths.journal, record)
      stopCheck(); assertNoSqliteSidecars(paths.targetP0)
      if (fileHash(paths.targetP0) !== fresh.sha256.currentP0) fail('安装前 P0 漂移')
      renameSync(p0Stage, paths.targetP0)
      if (fileHash(paths.targetP0) !== fresh.sha256.backupP0) fail('P0 安装后哈希不符')
      record.stage = 'p0-installed'; writeJournal(paths.journal, record)
      stopCheck()
      if (existsSync(paths.targetMapping)) fail('安装前 mapping 已出现')
      renameSync(mappingStage, paths.targetMapping)
      if (fileHash(paths.targetMapping) !== fresh.sha256.candidateMapping) fail('mapping 安装后哈希不符')
      record.stage = 'completed'; record.completedAt = new Date().toISOString(); writeJournal(paths.journal, record)
      return migrationStatus({ root, receipt: expectedReceipt })
    } catch (error) {
      // Preserve journal and all staged/installed bytes for explicit status/rollback.
      throw new Error(`${error.message}；迁移收据 ${paths.journal} 已保留，请只读查状态后显式回滚`)
    }
  })
}

/** Explicit rollback; refuses any target that drifted since the recorded attempt. */
export async function rollbackMigration({ root, receipt, stopCheck = assertStopped }) {
  stopCheck()
  const paths = journalPaths(root, receipt)
  return withMigrationLock(paths.root, () => {
    stopCheck()
    const { journal, observed } = migrationStatus({ root, receipt })
    if (journal.stage === 'rolled-back') return { journal, observed }
    if (observed.rollbackP0 !== journal.sha256.currentP0 ||
        ![journal.sha256.currentP0, journal.sha256.backupP0].includes(observed.currentP0) ||
        ![null, journal.sha256.candidateMapping].includes(observed.mapping) ||
        existsSync(join(paths.root, '.agent-team-manager', 'workspace.json'))) fail('现场与收据不符，拒绝回滚')
    assertNoSqliteSidecars(paths.targetP0)
    if (observed.mapping === journal.sha256.candidateMapping) rmSync(paths.targetMapping)
    if (observed.currentP0 === journal.sha256.backupP0) {
      const stage = paths.targetP0 + `.rollback-${receipt}.tmp`
      if (existsSync(stage)) fail('回滚暂存文件已存在')
      copyFileSync(paths.rollbackP0, stage)
      if (fileHash(stage) !== journal.sha256.currentP0) fail('回滚暂存哈希不符')
      stopCheck(); renameSync(stage, paths.targetP0)
    }
    if (fileHash(paths.targetP0) !== journal.sha256.currentP0 || existsSync(paths.targetMapping)) fail('回滚后状态不符')
    journal.stage = 'rolled-back'; journal.rolledBackAt = new Date().toISOString(); writeJournal(paths.journal, journal)
    return migrationStatus({ root, receipt })
  })
}

if (process.argv[1] && resolve(process.argv[1]) === fileURLToPath(import.meta.url)) {
  try {
    const a = argsOf(process.argv.slice(2))
    const common = { root: a.root, backup: a.backup, decisionPath: a.decision }
    const result = a.mode === 'apply' ? await applyMigration({ ...common, expectedReceipt: a['expect-receipt'], pendingCleared: a['pending-cleared'] })
      : a.mode === 'status' ? migrationStatus({ root: a.root, receipt: a.receipt })
      : a.mode === 'rollback' ? await rollbackMigration({ root: a.root, receipt: a.receipt })
      : await dryRun(common)
    console.log(JSON.stringify(result, null, 2))
  }
  catch (error) { console.error(error.message); process.exitCode = 1 }
}
