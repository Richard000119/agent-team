#!/usr/bin/env node
/**
 * project-identity-migrate.mjs — 工作台阶段二（P2-002）Project/Mission 稳定身份反填工具
 *
 * 契约：V09-02 §1.1/§1.3/§5.2、V09-05 D-2、方案 §五.2。
 * 实现：plugin/dsh-agent-team/src/project-identity.js（纯函数 + 受控写入），本文件只做 I/O 编排：
 *   - projectId <-> (workspaceId, legacySlug) <-> missionId 唯一映射
 *   - 反填 = 逐目录枚举 projects/（不硬编码名单），预览行数 = 实测项目目录数
 *   - 幂等：重复执行不生成新身份（确定性派生 + 已存在行逐字不动）
 *   - 旧账本零变化：只读 project.json/tasks.json/goal.md/events.jsonl，写入仅限映射文件与 checkpoint
 *
 * 用法（在仓库根执行）：
 *   node projects/workbench-v10/tools/project-identity-migrate.mjs preview [--out <preview.txt>] [--workspace-id <id>]
 *   node projects/workbench-v10/tools/project-identity-migrate.mjs apply   [--preview <preview.txt>] [--workspace-id <id>] [--allow-partial]
 *   node projects/workbench-v10/tools/project-identity-migrate.mjs render  [--out <mappings.md>]
 *   node projects/workbench-v10/tools/project-identity-migrate.mjs check
 *
 * 退出码：0 成功 / 1 校验失败（不变量或幂等被破坏）/ 2 用法或拒绝写入 / 3 预览与磁盘不一致
 *
 * 说明：`--workspace-id` 只在「宿主/CLI 明确给出 workspaceId」时使用。本工具不会从目录名、
 * 路径或 p0 registry 去推 workspaceId（V09-02 §1.2：只有宿主是权威），缺省写 unknown + 原因码。
 */

import fs from 'node:fs'
import path from 'node:path'
import url from 'node:url'
import { createHash } from 'node:crypto'
import {
  ACTION,
  DEFAULT_CHECKPOINT_PATH,
  DEFAULT_MAPPING_PATH,
  MAPPING_SCHEMA_VERSION,
  PROJECT_STATUS,
  REASON,
  buildImportPlan,
  commitImportPlan,
  computeStats,
  isOpaqueId,
  listProjectDirs,
  loadMappingDocument,
  validateMapping,
} from '../../../plugin/dsh-agent-team/src/project-identity.js'

const TOOL_FILE = url.fileURLToPath(import.meta.url)
const P0_DB = path.join('.agent-team-workbench-p0', 'p0.sqlite3')

// ---------------------------------------------------------------------------
// 只读 SQLite 读取器（仅 SELECT；损坏时报错而不是重建）
// ---------------------------------------------------------------------------

const SQLITE_MAGIC = 'SQLite format 3\u0000'

function isInside(root, abs) {
  const rel = path.relative(root, abs)
  return rel === '' || (!rel.startsWith('..') && !path.isAbsolute(rel))
}

/** A read-only SQL executor, or null when no usable p0 store exists. */
async function openP0Store(root) {
  const abs = path.join(root, P0_DB)
  if (!fs.existsSync(abs)) return { abs, readSql: null, close: null, reason: 'absent' }
  const fd = fs.openSync(abs, 'r') // 只读句柄；本工具不存在写该文件的代码路径
  const close = () => fs.closeSync(fd)
  try {
    const head = Buffer.alloc(100)
    if (fs.readSync(fd, head, 0, 100, 0) < 100 || head.subarray(0, 16).toString('latin1') !== SQLITE_MAGIC) {
      throw new Error('不是 SQLite 3 数据库文件（magic 不符）')
    }
    const probe = Buffer.alloc(1)
    fs.readSync(fd, probe, 0, 1, 4096 * 10)
    return { abs, readSql: async () => [], close, reason: null }
  } catch (err) {
    close()
    return { abs, readSql: null, close: null, reason: err.message }
  }
}

/**
 * p0 identity source.
 *
 * The bundled Node runtime has no built-in SQLite reader and installing one is
 * forbidden in this phase, so the p0 `identities` export is supplied as a
 * **read-only cross-reference file** produced out-of-band through
 * `sqlite3 ...?mode=ro` (see artifacts/P2-002-mapping.md §4 for the exact query and the
 * before/after sha256 of p0.sqlite3). The contract rule is unchanged: missionId is
 * derived from the p0 (workspaceKey, entity_id) triple and never invented. If the
 * cross-reference is missing, the reader returns no rows, which the identity module
 * treats as "p0 unavailable" and refuses to mint from.
 */
const P0_CROSSREF = path.join('projects', 'workbench-v10', 'reports', 'p2-002-p0-crossref.json')

async function p0ReadSql(root) {
  const dbAbs = path.join(root, P0_DB)
  const crossrefAbs = path.join(root, P0_CROSSREF)
  if (!fs.existsSync(crossrefAbs)) {
    return { abs: dbAbs, readSql: async () => [], close: async () => {}, crossrefPath: null }
  }
  const crossref = JSON.parse(fs.readFileSync(crossrefAbs, 'utf8'))
  const readSql = async (sql) => {
    if (/FROM\s+bindings/i.test(sql)) return crossref.tables.bindings
    if (/FROM\s+identities/i.test(sql)) {
      const m = /workspace_key\s*=\s*'([^']*)'/i.exec(sql)
      return m ? crossref.tables.identities.filter((r) => r.workspace_key === m[1]) : crossref.tables.identities
    }
    throw new Error(`crossref 只支持 bindings / identities 查询：${sql}`)
  }
  return { abs: dbAbs, readSql, close: async () => {}, crossrefPath: crossrefAbs }
}
// ---------------------------------------------------------------------------
// CLI helpers
// ---------------------------------------------------------------------------

function findWorkspaceRoot(startDir) {
  let dir = path.resolve(startDir)
  for (;;) {
    if (fs.existsSync(path.join(dir, 'agent_team.py')) && fs.existsSync(path.join(dir, 'projects'))) return dir
    const parent = path.dirname(dir)
    if (parent === dir) break
    dir = parent
  }
  throw new Error(`找不到工作区根目录（需同时包含 agent_team.py 与 projects/），起点: ${startDir}`)
}

function parseArgs(argv) {
  const out = { _: [] }
  for (let i = 0; i < argv.length; i += 1) {
    const a = argv[i]
    if (a.startsWith('--')) {
      const key = a.slice(2)
      const next = argv[i + 1]
      if (next !== undefined && !next.startsWith('--')) {
        out[key] = next
        i += 1
      } else {
        out[key] = true
      }
    } else {
      out._.push(a)
    }
  }
  return out
}

function toPosix(p) {
  return p.split(path.sep).join('/')
}

function relHome(root, abs) {
  return toPosix(path.relative(root, abs))
}

function writeFileAtomic(abs, text) {
  fs.mkdirSync(path.dirname(abs), { recursive: true })
  const tmp = `${abs}.tmp-${process.pid}`
  fs.writeFileSync(tmp, text, 'utf8')
  fs.renameSync(tmp, abs)
}

/** Report artefacts may only go to <project>/reports/ (same whitelist as P2-001). */
function assertReportPath(root, abs) {
  const rel = relHome(root, abs)
  if (!/^projects\/[^/]+\/reports\/[^/]+$/.test(rel)) {
    throw Object.assign(new Error(`报告输出必须位于 projects/<project>/reports/ 下: ${rel}`), { usage: true })
  }
}

function workspaceEnvFrom(args) {
  if (typeof args['workspace-id'] === 'string' && args['workspace-id'].trim() !== '') {
    const id = args['workspace-id'].trim()
    return { workspaceId: id, source: 'cli:--workspace-id（由调用方明确提供）' }
  }
  return {
    workspaceId: null,
    unknownReason: REASON.WORKSPACE_ID_NOT_HOST_PROVIDED,
    source: 'host:not-supplied（本工具不推测：目录名/路径/p0 registry 均不作为 workspaceId）',
  }
}

async function mapLimit(items, limit, fn) {
  const out = new Array(items.length)
  let cursor = 0
  const workers = Array.from({ length: Math.min(limit, items.length) }, async () => {
    for (;;) {
      const index = cursor
      cursor += 1
      if (index >= items.length) return
      out[index] = await fn(items[index], index)
    }
  })
  await Promise.all(workers)
  return out
}

const LEDGER = ['project.json', 'tasks.json', 'goal.md', 'events.jsonl']

function ledgerHashesOf(root, slugs) {
  const out = []
  for (const slug of slugs) {
    for (const name of LEDGER) {
      const abs = path.join(root, 'projects', slug, name)
      if (!fs.existsSync(abs)) continue
      out.push({ slug, name, sha256: sha256OfFile(abs), bytes: fs.statSync(abs).size })
    }
  }
  return out
}

function sha256OfFile(abs) {
  const hash = createHash('sha256')
  const fd = fs.openSync(abs, 'r') // 只读句柄
  try {
    const buf = Buffer.allocUnsafe(1 << 20)
    let n
    while ((n = fs.readSync(fd, buf, 0, buf.length, null)) > 0) hash.update(buf.subarray(0, n))
  } finally {
    fs.closeSync(fd)
  }
  return hash.digest('hex')
}

// ---------------------------------------------------------------------------
// Commands
// ---------------------------------------------------------------------------

async function cmdPreview(args) {
  const root = findWorkspaceRoot(path.dirname(TOOL_FILE))
  const env = workspaceEnvFrom(args)
  const p0 = await p0ReadSql(root)
  try {
    const plan = await buildImportPlan({ root, readSql: p0.readSql, p0DbPath: p0.abs, env })
    const outAbs = path.resolve(root, args.out ?? path.join('projects/workbench-v10/reports/p2-002-preview.txt'))
    assertReportPath(root, outAbs)
    writeFileAtomic(outAbs, plan.preview.text)
    writeFileAtomic(path.resolve(root, DEFAULT_CHECKPOINT_PATH), `${JSON.stringify({ fingerprint: plan.fingerprint, createdAt: new Date().toISOString(), rows: plan.rows.length, mappingPath: relHome(root, plan.mappingPath) }, null, 2)}\n`)
    process.stdout.write(plan.preview.text)
    console.log(`[migrate] wrote ${relHome(root, outAbs)}`)
    console.log(`[migrate] 预览行数=${plan.preview.counts.rows} 新增=${plan.preview.counts.added} 采用p0身份=${plan.preview.counts.adopted} 已存在=${plan.preview.counts.existing} 停止=${plan.preview.counts.stopped}`)
    return plan.preview.validation.ok ? 0 : 1
  } finally {
    if (p0.close) await p0.close()
  }
}

async function cmdApply(args) {
  const root = findWorkspaceRoot(path.dirname(TOOL_FILE))
  const env = workspaceEnvFrom(args)
  const checkpointAbs = path.resolve(root, DEFAULT_CHECKPOINT_PATH)
  let expected = null
  if (fs.existsSync(checkpointAbs)) {
    try {
      expected = JSON.parse(fs.readFileSync(checkpointAbs, 'utf8')).fingerprint ?? null
    } catch {
      expected = null
    }
  }
  if (typeof args.preview === 'string') {
    const text = fs.readFileSync(path.resolve(root, args.preview), 'utf8')
    const m = /^# 观测指纹: ([0-9a-f]{64})$/m.exec(text)
    if (!m) throw new Error(`--preview 文件缺少观测指纹行: ${args.preview}`)
    expected = m[1]
  }
  const p0 = await p0ReadSql(root)
  try {
    const plan = await buildImportPlan({ root, readSql: p0.readSql, p0DbPath: p0.abs, env })
    // Ledger hashes are taken immediately around the commit; the authoritative proof is
    // ledger-hash.mjs before/after (see the report), this is a same-process cross-check.
    const slugs = listProjectDirs(root)
    const before = ledgerHashesOf(root, slugs)
    const result = commitImportPlan(plan, { expectedFingerprint: expected, allowPartial: Boolean(args['allow-partial']) })
    const after = ledgerHashesOf(root, slugs)
    const changed = before.filter((b, i) => after[i] && after[i].sha256 !== b.sha256).map((b) => `${b.slug}/${b.name}`)
    const recheck = loadMappingDocument(plan.mappingPath)
    const validation = validateMapping(recheck.mapping)
    console.log(`[migrate] 写入映射: ${relHome(root, result.saved.path)} bytes=${result.saved.bytes} sha256=${result.saved.sha256}`)
    console.log(`[migrate] project 行=${result.stats.projects}（唯一 ${result.stats.uniqueProjectIds}） mission 行=${result.stats.missions}（唯一 ${result.stats.uniqueMissionIds}）`)
    console.log(`[migrate] 本轮新增=${plan.preview.counts.added} 采用p0身份=${plan.preview.counts.adopted} 已存在=${plan.preview.counts.existing} 停止=${plan.preview.counts.stopped}`)
    console.log(`[migrate] 同进程账本复核: 文件 ${before.length} 个 / 变化 ${changed.length} 个${changed.length ? `：${changed.join(', ')}` : ''}`)
    console.log(`[migrate] 落盘后不变量自检: ${validation.ok ? 'PASS' : `FAIL ${JSON.stringify(validation.violations)}`}`)
    return changed.length === 0 && validation.ok ? 0 : 1
  } finally {
    if (p0.close) await p0.close()
  }
}

function cmdRender(args) {
  const root = findWorkspaceRoot(path.dirname(TOOL_FILE))
  const mappingAbs = path.resolve(root, DEFAULT_MAPPING_PATH)
  const loaded = loadMappingDocument(mappingAbs)
  if (!loaded.exists) {
    console.error(`[migrate] 映射文件不存在: ${relHome(root, mappingAbs)}`)
    return 2
  }
  if (loaded.corrupt) {
    console.error(`[migrate] 映射文件损坏（不会被静默覆盖）: ${loaded.corrupt.message}`)
    return 1
  }
  const mapping = loaded.mapping
  const validation = validateMapping(mapping)
  const stats = computeStats(mapping)
  const byId = new Map(mapping.projects.map((p) => [p.projectId, p]))
  const L = []
  L.push('# P2-002 映射清单（由 mappings.json 生成，勿手改）')
  L.push(`- 生成时间：${new Date().toISOString()}`)
  L.push(`- 源文件：${relHome(root, mappingAbs)}（sha256=${loaded.sha256}，${loaded.bytes} 字节）`)
  L.push(`- workspaceId：${mapping.workspaceEnvironment.workspaceId ?? `unknown（${mapping.workspaceEnvironment.workspaceIdUnknownReason}）`}`)
  L.push(`- 计数：project ${stats.projects}（唯一 projectId ${stats.uniqueProjectIds}）；mission ${stats.missions}（唯一 missionId ${stats.uniqueMissionIds}；唯一 (projectId,legacySlug) ${stats.uniqueProjectIdLegacySlug}）`)
  L.push('')
  L.push('| # | legacySlug | projectId | missionId | status | missionId 来源 | p0 entity_id |')
  L.push('|---|---|---|---|---|---|---|')
  mapping.missions
    .slice()
    .sort((a, b) => (a.legacySlug < b.legacySlug ? -1 : a.legacySlug > b.legacySlug ? 1 : 0))
    .forEach((m, i) => {
      L.push(
        `| ${i + 1} | ${m.legacySlug} | ${m.projectId} | ${m.missionId} | ${m.status ?? 'unknown'} | ${m.missionIdSource} | ${m.p0?.entityId ?? '—'} |`,
      )
    })
  L.push('')
  L.push(`不变量自检：${validation.ok ? 'PASS' : 'FAIL'}`)
  for (const v of validation.violations) L.push(`- ! ${v.code}: ${v.detail}`)
  const text = `${L.join('\n')}\n`
  if (typeof args.out === 'string') {
    const outAbs = path.resolve(root, args.out)
    assertReportPath(root, outAbs)
    writeFileAtomic(outAbs, text)
    console.log(`[migrate] wrote ${relHome(root, outAbs)}`)
  } else {
    process.stdout.write(text)
  }
  void byId
  return validation.ok ? 0 : 1
}

async function cmdCheck() {
  const root = findWorkspaceRoot(path.dirname(TOOL_FILE))
  const mappingAbs = path.resolve(root, DEFAULT_MAPPING_PATH)
  const loaded = loadMappingDocument(mappingAbs)
  if (!loaded.exists) {
    console.error('[migrate] 尚未反填（映射文件不存在）')
    return 2
  }
  if (loaded.corrupt) {
    console.error(`[migrate] 映射文件损坏: ${loaded.corrupt.message}`)
    return 1
  }
  const validation = validateMapping(loaded.mapping)
  const slugs = listProjectDirs(root)
  const mapped = new Set(loaded.mapping.missions.map((m) => m.legacySlug))
  const missing = slugs.filter((s) => !mapped.has(s) && fs.existsSync(path.join(root, 'projects', s, 'project.json')))
  const stats = computeStats(loaded.mapping)
  console.log(`[migrate] 磁盘项目目录=${slugs.length}；其中带 project.json 的=${slugs.length - (slugs.length - mapped.size)}`)
  console.log(`[migrate] 映射 mission 行=${stats.missions}；未映射（有 project.json）=${missing.length}${missing.length ? `：${missing.join(', ')}` : ''}`)
  console.log(`[migrate] 不变量自检=${validation.ok ? 'PASS' : 'FAIL'}`)
  for (const v of validation.violations) console.log(`  ! ${v.code}: ${v.detail}`)
  const opaque = loaded.mapping.projects.every((p) => isOpaqueId(p.projectId)) && loaded.mapping.missions.every((m) => isOpaqueId(m.missionId))
  console.log(`[migrate] 不透明标识检查=${opaque ? 'PASS' : 'FAIL'}`)
  const statusOk = loaded.mapping.missions.every((m) => m.status === null || PROJECT_STATUS.includes(m.status))
  console.log(`[migrate] 状态词表检查=${statusOk ? 'PASS' : 'FAIL'}（${PROJECT_STATUS.join('/')}）`)
  const actions = loaded.mapping.missions.filter((m) => m.missionIdSource === 'mint-unregistered').length
  console.log(`[migrate] missionId 来源：p0 身份派生=${stats.missions - actions}，首次反填生成=${actions}`)
  return validation.ok && opaque && statusOk && missing.length === 0 ? 0 : 1
}

async function main(argv) {
  const args = parseArgs(argv)
  const cmd = args._[0] ?? 'help'
  try {
    switch (cmd) {
      case 'preview':
        return await cmdPreview(args)
      case 'apply':
        return await cmdApply(args)
      case 'render':
        return cmdRender(args)
      case 'check':
        return await cmdCheck()
      default:
        console.log('用法：')
        console.log('  node projects/workbench-v10/tools/project-identity-migrate.mjs preview [--out <txt>] [--workspace-id <id>]')
        console.log('  node projects/workbench-v10/tools/project-identity-migrate.mjs apply   [--preview <txt>] [--workspace-id <id>] [--allow-partial]')
        console.log('  node projects/workbench-v10/tools/project-identity-migrate.mjs render  [--out <md>]')
        console.log('  node projects/workbench-v10/tools/project-identity-migrate.mjs check')
        return cmd === 'help' ? 0 : 2
    }
  } catch (err) {
    if (err.usage) {
      console.error(`[migrate] 用法错误: ${err.message}`)
      return 2
    }
    if (err.code === 'OBSERVATION_CHANGED') {
      console.error(`[migrate] 预览与磁盘不一致（拒绝半覆盖）: ${err.message}`)
      return 3
    }
    console.error(`[migrate] 失败 ${err.code ?? ''}: ${err.message}`)
    if (err.stopped) console.error(`  停止的目录: ${JSON.stringify(err.stopped)}`)
    return err.code && /REFUSED|FORBIDDEN|CORRUPT|INCOMPLETE|INVALID/.test(err.code) ? 2 : 1
  }
}

if (process.argv[1] && path.resolve(process.argv[1]) === path.resolve(TOOL_FILE)) {
  process.exitCode = await main(process.argv.slice(2))
}
