// WB-NEXT-006 — workspace enable + legacy-data compatible migration.
//
// Frozen contract: projects/workbench-next/artifacts/WB-NEXT-003/c3-enable-migration.md
// (with c1 revision-r1 special probe, c2 §1.2D route ownership, c6 error codes,
// c3 §3.5 / D12 CTX-03 path-policy obligations).
//
// Routes served here (main /api/agent-team router delegates `workspace-*`):
//   workspace-status             [R] read  — four states + capabilities + reasons, ZERO write
//   workspace-enable             [R] write — 8 frozen steps, requestId idempotent, R1 special probe
//   workspace-migration-preview  [R] read  — dry-run ownership + conflict list, target root ZERO write
//   workspace-migration-export   [R] read  — schemaVersion/counts/sha256 manifest (+ rollback backup copies)
//   workspace-migration-apply    [R] write — checkpointed adopt-only import, R1 special probe
//
// Invariants kept (c7):
//   * old identities / acceptances / messages are adopted, never regenerated or re-keyed;
//   * roots.sqlite3 stays the single GLOBAL authority (overall scope='*'); this module
//     never opens a per-root roots store and never writes bindings;
//   * no bulk data move: stores stay in place; only the mapping / marker / global index
//     are written, plus per-root checkpoints and the control-root migration log;
//   * the global workspaces index is rebuildable from the registry + local markers/mappings;
//   * rollback never overwrites a store that received new writes (assessRestore below).
//
// Tracker runtime dependencies are copied from the PLUGIN-BUNDLED template
// (templates/tracker/, design-review S-6 suggestion), never from the control root.

import { mkdirSync, existsSync, readFileSync, writeFileSync, renameSync, readdirSync, lstatSync, unlinkSync, rmdirSync } from 'node:fs'
import { mkdir, realpath, copyFile } from 'node:fs/promises'
import { join, dirname, relative } from 'node:path'
import { randomUUID, createHash } from 'node:crypto'
import { DatabaseSync } from 'node:sqlite'
import { fileURLToPath } from 'node:url'
import { text, samePath } from './core.js'
import { withIdentityCommitLock, IDENTITY_COMMIT_LOCK_DIRECTORY } from './identity-commit-lock.js'
import {
  buildImportPlan, commitImportPlanSafe, loadMappingDocument, findProjectByWorkspaceId,
  DEFAULT_MAPPING_PATH, LEDGER_FILES, sha256Hex, listProjectDirs, observeProjectDir, observationFingerprint,
} from './project-identity.js'

export const WORKSPACE_ACTIONS = Object.freeze([
  'workspace-status', 'workspace-enable', 'workspace-disable', 'workspace-migration-preview', 'workspace-migration-export', 'workspace-migration-apply',
  'workspace-reset-plugin-state',
])

const DEFAULT_TEMPLATE_DIR = fileURLToPath(new URL('../templates/tracker/', import.meta.url))
const MARKER_REL = '.agent-team-manager/workspace.json'
const INDEX_REL = '.agent-team-manager/workspaces.json'
const ID_PATTERN = /^[A-Za-z0-9][A-Za-z0-9._-]{0,199}$/

const fail = (code, status, message, extra = {}) => { throw Object.assign(new Error(message), { code, status }, extra) }
const iso = () => new Date().toISOString()
const pathKey = value => {
  const clean = String(value).replace(/[\\/]+$/, '')
  return process.platform === 'win32' ? clean.toLowerCase() : clean
}
const fileSha256 = file => createHash('sha256').update(readFileSync(file)).digest('hex')

function readJsonFile(path) {
  let raw
  try { raw = readFileSync(path, 'utf8') } catch (error) {
    if (error?.code === 'ENOENT') return { exists: false, data: null, corrupt: null }
    return { exists: true, data: null, corrupt: String(error?.message ?? error) }
  }
  try {
    const data = JSON.parse(raw)
    if (!data || typeof data !== 'object' || Array.isArray(data)) return { exists: true, data: null, corrupt: '根节点不是对象' }
    return { exists: true, data, corrupt: null }
  } catch (error) { return { exists: true, data: null, corrupt: String(error?.message ?? error) } }
}

function atomicWriteJsonSync(path, value) {
  mkdirSync(dirname(path), { recursive: true })
  const tmp = `${path}.tmp-${process.pid}-${Date.now()}`
  writeFileSync(tmp, `${JSON.stringify(value, null, 2)}\n`, 'utf8')
  renameSync(tmp, path)
}

// ---------------------------------------------------------------------------
// "A 方案" reset scope (workspace-reset-plugin-state).
//
// Only PLUGIN STATE is relocated into a read-only backup directory; every
// projects/<slug> business file (tasks.json / project.json / goal.md /
// events.jsonl / decisions.json and anything else) stays byte-identical in
// place. The backup root itself (reset-backups/) and the receipt directory are
// never move targets, so an interrupted reset is always locatable.
// ---------------------------------------------------------------------------
const RESET_BACKUP_ROOT = '.agent-team-manager/reset-backups'
const RESET_RECEIPT_ROOT = '.agent-team-manager/reset-receipts'
// Frozen order (also the order the receipt records). Missing entries are skipped.
const RESET_FILE_TARGETS = Object.freeze([
  DEFAULT_MAPPING_PATH,
  '.agent-team-manager/workspace.json',
  '.agent-team-manager/management.json',
  '.agent-team-manager/workspaces.json',
  '.agent-team-manager/org.json',
])
const RESET_DIR_TARGETS = Object.freeze([
  '.agent-team-workbench-p0',
  '.agent-team-manager/migrations',
  '.agent-team-session-roots',
  '.agent-team-command-messages',
  '.agent-team-model-dispatch',
])
// Business files that MUST stay byte-identical across a reset (the invariant
// asserted by the route tests). `decisions.json` belongs to the project content.
const RESET_LEDGER_FILES = Object.freeze(['project.json', 'tasks.json', 'goal.md', 'events.jsonl', 'decisions.json'])

const toPosix = value => String(value).replace(/\\/g, '/')
const relativePosix = (root, absolute) => toPosix(relative(root, absolute))
const sha256Bytes = bytes => createHash('sha256').update(bytes).digest('hex')

/**
 * Digest one reset target BEFORE it is moved. A file contributes its own bytes;
 * a directory contributes a deterministic manifest digest (sorted relative path,
 * byte size, content sha256 per regular file) plus the summed byte count. Any
 * symlink (file, directory or junction) is refused: moving one would either
 * escape the workspace or make the recorded digest a lie.
 */
function resetTargetDigest(absolute, label) {
  const stat = lstatSync(absolute)
  if (stat.isSymbolicLink()) fail('PATH_FORBIDDEN', 403, `重置目标不允许符号链接或联接：${label}`)
  if (stat.isFile()) {
    const bytes = readFileSync(absolute)
    return { kind: 'file', bytes: bytes.length, sha256: sha256Bytes(bytes), files: 1 }
  }
  if (!stat.isDirectory()) fail('PATH_FORBIDDEN', 403, `重置目标类型不受支持：${label}`)
  const manifest = []
  let total = 0
  const pending = [{ absolute, rel: '' }]
  while (pending.length > 0) {
    const current = pending.pop()
    for (const dirent of readdirSync(current.absolute, { withFileTypes: true })) {
      const childRel = current.rel ? `${current.rel}/${dirent.name}` : dirent.name
      const childAbsolute = join(current.absolute, dirent.name)
      if (dirent.isSymbolicLink()) fail('PATH_FORBIDDEN', 403, `重置目录内不允许符号链接或联接：${label}/${childRel}`)
      if (dirent.isDirectory()) { pending.push({ absolute: childAbsolute, rel: childRel }); continue }
      if (!dirent.isFile()) fail('PATH_FORBIDDEN', 403, `重置目录内存在不受支持的文件类型：${label}/${childRel}`)
      const bytes = readFileSync(childAbsolute)
      total += bytes.length
      manifest.push([childRel, bytes.length, sha256Bytes(bytes)])
    }
  }
  manifest.sort((a, b) => (a[0] < b[0] ? -1 : a[0] > b[0] ? 1 : 0))
  return { kind: 'dir', bytes: total, sha256: sha256Bytes(JSON.stringify(manifest)), files: manifest.length }
}

/** Read-only inventory of plugin-state targets that exist on this root. */
function resetTargets(root) {
  const targets = []
  for (const rel of RESET_FILE_TARGETS) {
    if (existsSync(join(root, rel))) targets.push({ rel, kind: 'file' })
  }
  for (const rel of RESET_DIR_TARGETS) {
    if (existsSync(join(root, rel))) targets.push({ rel, kind: 'dir' })
  }
  // Per-project tracker locks are plugin state, not task content.
  const projectsDir = join(root, 'projects')
  if (existsSync(projectsDir) && lstatSync(projectsDir).isDirectory()) {
    const names = readdirSync(projectsDir, { withFileTypes: true })
      .filter(dirent => dirent.isDirectory())
      .map(dirent => dirent.name)
    for (const name of names.sort()) {
      for (const lockName of ['.agent-team.lock', '.agent-team.lock.excl']) {
        const rel = `projects/${name}/${lockName}`
        if (existsSync(join(root, rel))) targets.push({ rel, kind: 'file' })
      }
    }
  }
  return targets
}

/** Read-only snapshot of the business content a reset promises to keep. */
function ledgerSnapshot(root) {
  const kept = { projects: [], ledgerFiles: [] }
  const projectsDir = join(root, 'projects')
  if (!existsSync(projectsDir)) return kept
  for (const dirent of readdirSync(projectsDir, { withFileTypes: true })) {
    if (!dirent.isDirectory()) continue
    kept.projects.push(dirent.name)
    for (const name of RESET_LEDGER_FILES) {
      const absolute = join(projectsDir, dirent.name, name)
      if (!existsSync(absolute)) continue
      const stat = lstatSync(absolute)
      if (stat.isSymbolicLink() || !stat.isFile()) continue
      const bytes = readFileSync(absolute)
      kept.ledgerFiles.push({ rel: `projects/${dirent.name}/${name}`, bytes: bytes.length, sha256: sha256Bytes(bytes) })
    }
  }
  kept.projects.sort()
  kept.ledgerFiles.sort((a, b) => (a.rel < b.rel ? -1 : a.rel > b.rel ? 1 : 0))
  return kept
}

/**
 * Root-scope writer lock for the reset, using the SAME lock directory as
 * `withIdentityCommitLock` so a concurrent enable / migration-apply is refused
 * with IDENTITY_COMMIT_LOCKED (and vice versa).
 *
 * Why not call withIdentityCommitLock itself: that helper reserves the EXISTING
 * p0 SQLite writer slot (mode=rw + BEGIN IMMEDIATE), and on Windows a directory
 * containing a file with an open handle cannot be renamed (EPERM). The reset
 * contract requires `.agent-team-workbench-p0/` to be MOVED, so holding a live
 * p0 handle for the whole operation makes the required move impossible. This
 * lock keeps the identical protocol (exclusive mkdir + owner token, ownership
 * checked cleanup) and the identical error codes.
 */
async function withResetRootLock(root, callback) {
  let rootStat
  try { rootStat = lstatSync(root) } catch (error) {
    fail('IDENTITY_COMMIT_PATH_INVALID', 409, `无法检查工作区根目录：${error?.message ?? error}`)
  }
  if (rootStat.isSymbolicLink() || !rootStat.isDirectory()) fail('IDENTITY_COMMIT_PATH_INVALID', 409, '工作区根目录必须是真实目录')
  const lockPath = join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)
  let lockStat
  try {
    mkdirSync(lockPath)
    lockStat = lstatSync(lockPath)
  } catch (error) {
    if (error?.code === 'EEXIST') fail('IDENTITY_COMMIT_LOCKED', 409, '该工作区已有身份提交或重置正在进行；请等待完成后重试')
    fail('IDENTITY_COMMIT_LOCK_FAILED', 409, `无法获取工作区重置锁：${error?.message ?? error}`)
  }
  const ownerPath = join(lockPath, 'owner')
  const token = randomUUID()
  let ownerWritten = false
  let failure = null
  try {
    writeFileSync(ownerPath, token, { flag: 'wx', mode: 0o600 })
    ownerWritten = true
    return await callback()
  } catch (error) {
    failure = error
    throw error
  } finally {
    let cleanupError = null
    try {
      const current = lstatSync(lockPath)
      if (current.dev !== lockStat.dev || current.ino !== lockStat.ino) fail('IDENTITY_COMMIT_LOCK_OWNERSHIP_LOST', 409, '重置锁已被替换；拒绝清理')
      if (ownerWritten) {
        if (readFileSync(ownerPath, 'utf8') !== token) fail('IDENTITY_COMMIT_LOCK_OWNERSHIP_LOST', 409, '重置锁所有者已变化；拒绝清理')
        unlinkSync(ownerPath)
      }
      rmdirSync(lockPath)
    } catch (error) { cleanupError = error }
    if (cleanupError && !failure) fail('IDENTITY_COMMIT_RELEASE_FAILED', 409, `重置锁释放失败：${cleanupError?.message ?? cleanupError}`)
  }
}

// Never open the authority with SQLite: even mode=ro can create a missing shm,
// while immutable=1 silently ignores committed WAL. Only SQLite's disposable
// private copy may create/recover sidecars. No credentials or other files copy.
function withReadOnlyDb(file, fn) {
  const fs = process.getBuiltinModule('node:fs')
  const path = process.getBuiltinModule('node:path')
  const os = process.getBuiltinModule('node:os')
  const source = path.resolve(file)
  const changed = () => fail('OBSERVATION_CHANGED', 409, 'SQLite authority changed during read-only observation')
  const capture = () => ['', '-wal', '-journal'].map(suffix => {
    const name = `${source}${suffix}`
    let stat
    try { stat = fs.lstatSync(name, { bigint: true }) } catch (error) {
      if (suffix && error.code === 'ENOENT') return { suffix, signature: null }
      throw error
    }
    if (!stat.isFile() || stat.isSymbolicLink()) fail('PATH_FORBIDDEN', 403, 'SQLite observation requires regular DB/WAL/journal files')
    const bytes = fs.readFileSync(name)
    const signature = [stat.dev, stat.ino, stat.size, stat.mtimeNs, stat.ctimeNs,
      createHash('sha256').update(bytes).digest('hex')].join(':')
    return { suffix, signature, bytes }
  })
  const before = capture()
  const signatures = rows => JSON.stringify(rows.map(row => [row.suffix, row.signature]))
  const baseline = signatures(before)
  const assertUnchanged = () => { if (signatures(capture()) !== baseline) changed() }
  // Scratch location for disposable copies. Defaults to the OS temp directory; an
  // override exists so a test can isolate its own snapshots from concurrent readers
  // in other test files (asserting cleanup against a shared tmpdir is inherently racy).
  const base = fs.realpathSync(process.env.DSH_SQLITE_PREVIEW_ROOT || os.tmpdir())
  const temp = fs.mkdtempSync(path.join(base, 'dsh-sqlite-preview-'))
  const owner = fs.lstatSync(temp)
  let db
  try {
    fs.chmodSync(temp, 0o700)
    const copy = path.join(temp, 'snapshot.sqlite3')
    for (const row of before) if (row.bytes) fs.writeFileSync(`${copy}${row.suffix}`, row.bytes, { flag: 'wx', mode: 0o600 })
    assertUnchanged()
    // No immutable URI: SQLite must replay committed frames from the copied WAL.
    db = new DatabaseSync(copy)
    db.exec('PRAGMA query_only=ON; BEGIN;')
    const result = fn(db, assertUnchanged)
    if (result && typeof result.then === 'function') throw new TypeError('SQLite snapshot callback must be synchronous')
    assertUnchanged()
    return result
  } finally {
    try { if (db) db.close() } finally {
      // Verify the exact owned absolute directory before recursive removal. Never
      // follow a replaced path or remove any source/control-root directory.
      const current = fs.lstatSync(temp)
      if (path.dirname(temp) !== base || !path.basename(temp).startsWith('dsh-sqlite-preview-') ||
          current.isSymbolicLink() || !current.isDirectory() || current.dev !== owner.dev || current.ino !== owner.ino || fs.realpathSync(temp) !== temp) {
        fail('PATH_FORBIDDEN', 403, 'SQLite temporary snapshot ownership lost; refusing cleanup')
      }
      fs.rmSync(temp, { recursive: true })
    }
  }
}

const SQLITE_OBJECTS = Object.freeze([
  { kind: 'roots', rel: '.agent-team-session-roots/roots.sqlite3', versions: [0, 1, 2], tables: ['bindings', 'operations'], versionTables: { 2: ['slot_revisions'] } },
  { kind: 'messages', rel: '.agent-team-command-messages/messages.sqlite3', versions: [1, 2], tables: ['messages', 'delivery_attempts', 'message_events'] },
  { kind: 'dispatch', rel: '.agent-team-model-dispatch/dispatch.sqlite3', versions: [2], tables: ['records', 'requests', 'occupancy'] },
  { kind: 'p0', rel: '.agent-team-workbench-p0/p0.sqlite3', versions: [0, 1], tables: ['bindings', 'identities', 'drafts', 'confirmations'] },
])

const JSON_OBJECTS = Object.freeze([
  { kind: 'mapping', rel: DEFAULT_MAPPING_PATH, versions: [1], counts: m => ({ projects: m.projects?.length ?? 0, missions: m.missions?.length ?? 0 }), schema: m => m.schemaVersion },
  { kind: 'manager', rel: '.agent-team-manager/management.json', versions: [1], counts: m => ({ commands: m.commands?.length ?? 0, taskAcceptances: m.taskAcceptances?.length ?? 0, contexts: Object.keys(m.contexts ?? {}).length }), schema: m => m.version ?? 1 },
  { kind: 'attention', rel: '.agent-team-manager/attention.json', versions: [1], counts: m => ({ items: m.items?.length ?? 0 }), schema: m => m.version ?? 1 },
  { kind: 'outcomes', rel: '.agent-team-manager/outcomes.json', versions: [1], counts: m => ({ records: Object.keys(m.records ?? {}).length }), schema: m => m.version ?? 1 },
  { kind: 'org', rel: '.agent-team-manager/org.json', versions: [1, 2], counts: m => ({ projects: Object.keys(m.projects ?? {}).length, requests: Object.keys(m.requests ?? {}).length, dispatches: Object.keys(m.dispatches ?? {}).length }), schema: m => m.version ?? 1 },
])

/**
 * Read-only inventory of the c3 §3.2 export objects for one root.
 * `strict:true` throws SCHEMA_UNSUPPORTED / *_UNREADABLE; otherwise the fault is
 * recorded on the entry so a dry-run can list it as a conflict.
 */
export function collectObjects(root, { strict = false } = {}) {
  const objects = []
  for (const spec of SQLITE_OBJECTS) {
    const file = join(root, spec.rel)
    const entry = { kind: spec.kind, rel: spec.rel, exists: existsSync(file), schemaVersion: null, counts: null, sha256: null, bytes: null }
    if (entry.exists) {
      if (lstatSync(file).isSymbolicLink()) {
        entry.error = { code: 'PATH_FORBIDDEN', message: '存储文件不允许符号链接' }
        if (strict) fail('PATH_FORBIDDEN', 403, `存储文件不允许符号链接：${spec.rel}`)
      } else {
        try {
          const { version, counts } = withReadOnlyDb(file, db => {
            const version = db.prepare('PRAGMA user_version').get().user_version
            const present = new Set(db.prepare("SELECT name FROM sqlite_master WHERE type='table'").all().map(r => r.name))
            const counts = {}
            // v2 roots retains slot revisions after unbinding. Inventory that
            // tombstone table too; v0/v1 reads must not create or migrate it.
            for (const table of [...spec.tables, ...(spec.versionTables?.[version] ?? [])]) counts[table] = present.has(table) ? db.prepare(`SELECT COUNT(*) AS n FROM ${table}`).get().n : 0
            return { version, counts }
          })
          entry.schemaVersion = version
          entry.counts = counts
          if (!spec.versions.includes(version)) {
            entry.error = { code: 'SCHEMA_UNSUPPORTED', message: `${spec.kind} user_version=${version} 不受支持` }
            if (strict) fail('SCHEMA_UNSUPPORTED', 503, entry.error.message)
          }
          const bytes = readFileSync(file)
          entry.bytes = bytes.length
          entry.sha256 = createHash('sha256').update(bytes).digest('hex')
        } catch (error) {
          if (strict) throw error
          entry.error = { code: error?.code ?? 'STORAGE_UNAVAILABLE', message: String(error?.message ?? error) }
        }
      }
    }
    objects.push(entry)
  }
  for (const spec of JSON_OBJECTS) {
    const file = join(root, spec.rel)
    const loaded = readJsonFile(file)
    const entry = { kind: spec.kind, rel: spec.rel, exists: loaded.exists, schemaVersion: null, counts: null, sha256: null, bytes: null }
    if (loaded.exists) {
      if (loaded.corrupt) {
        entry.error = { code: spec.kind === 'mapping' ? 'MAPPING_UNREADABLE' : 'STORAGE_UNAVAILABLE', message: `${spec.kind} 记录损坏：${loaded.corrupt}` }
        if (strict) fail(entry.error.code, 503, entry.error.message)
      } else {
        entry.schemaVersion = spec.schema(loaded.data)
        entry.counts = spec.counts(loaded.data)
        if (!spec.versions.includes(entry.schemaVersion)) {
          entry.error = { code: 'SCHEMA_UNSUPPORTED', message: `${spec.kind} schemaVersion=${entry.schemaVersion} 不受支持` }
          if (strict) fail('SCHEMA_UNSUPPORTED', 503, entry.error.message)
        }
        const bytes = readFileSync(file)
        entry.bytes = bytes.length
        entry.sha256 = createHash('sha256').update(bytes).digest('hex')
      }
    }
    objects.push(entry)
  }
  // Per-project ledgers: hash only, never rewritten (c3 §3.2 last row).
  const projectsDir = join(root, 'projects')
  if (existsSync(projectsDir)) {
    for (const dirent of readdirSync(projectsDir, { withFileTypes: true })) {
      if (dirent.isSymbolicLink()) {
        objects.push({ kind: 'ledger', rel: `projects/${dirent.name}`, exists: true, schemaVersion: null, counts: null, sha256: null, error: { code: 'PATH_FORBIDDEN', message: '项目目录不允许符号链接' } })
        if (strict) fail('PATH_FORBIDDEN', 403, `项目目录不允许符号链接：projects/${dirent.name}`)
        continue
      }
      if (!dirent.isDirectory()) continue
      const projectDir = join(projectsDir, dirent.name)
      if (!existsSync(join(projectDir, 'project.json'))) continue
      const files = []
      for (const name of LEDGER_FILES) {
        const file = join(projectDir, name)
        if (existsSync(file)) files.push({ rel: `projects/${dirent.name}/${name}`, sha256: fileSha256(file), bytes: readFileSync(file).length })
      }
      let tasks = null, events = null
      const tasksLoaded = readJsonFile(join(projectDir, 'tasks.json'))
      if (tasksLoaded.exists && !tasksLoaded.corrupt) tasks = tasksLoaded.data.tasks?.length ?? 0
      try { events = readFileSync(join(projectDir, 'events.jsonl'), 'utf8').split('\n').filter(line => line.trim()).length } catch { events = null }
      objects.push({
        kind: 'ledger', slug: dirent.name, rel: `projects/${dirent.name}`, exists: true, schemaVersion: null,
        counts: { tasks, events }, files,
        sha256: sha256Hex(JSON.stringify(files.map(f => [f.rel, f.sha256]))),
      })
    }
  }
  return objects
}

/**
 * Rollback assessment (c3 §3.4, MIG-02; library helper for the 018 rollback package —
 * NOT a new HTTP route). Compares the current target files against an export baseline:
 * a store that received new writes must NEVER be overwritten by the old snapshot.
 */
export function assessRestore({ exportDir, targetRoot }) {
  const manifestLoaded = readJsonFile(join(exportDir, 'manifest.json'))
  if (!manifestLoaded.exists || manifestLoaded.corrupt) fail('STORAGE_UNAVAILABLE', 503, `导出清单不可读：${exportDir}`)
  const manifest = manifestLoaded.data
  const entries = []
  const compare = (rel, baselineSha256) => {
    const file = join(targetRoot, rel)
    const currentSha256 = existsSync(file) ? fileSha256(file) : null
    const status = currentSha256 === null ? 'absent' : currentSha256 === baselineSha256 ? 'unchanged' : 'changed'
    entries.push({ rel, baselineSha256, currentSha256, status, directRestoreAllowed: status === 'unchanged' })
  }
  for (const object of manifest.objects ?? []) {
    if (!object.exists) continue
    if (object.kind === 'ledger') for (const file of object.files ?? []) compare(file.rel, file.sha256)
    else if (object.sha256) compare(object.rel, object.sha256)
  }
  const canDirectRestore = entries.length > 0 && entries.every(entry => entry.status === 'unchanged')
  return {
    ok: true, exportDir, targetRoot, migrationId: manifest.migrationId ?? null, entries, canDirectRestore,
    notice: canDirectRestore
      ? '目标与导出基线一致：可按检查点定位恢复（代码回退与数据回退须分别演练）。'
      : '检测到迁移后新写入或缺失对象：禁止用旧快照直接覆盖当前库；请先暂停写入并导出增量，验证反向兼容/补偿后再恢复（c3 §3.4）。',
  }
}

export function createWorkspaceLifecycle(deps = {}) {
  const { registry, contexts, controlRoot, version, logger } = deps
  const flags = { ...(deps.flags ?? {}) }
  const templateDir = deps.templateDir ?? DEFAULT_TEMPLATE_DIR
  const flights = new Map()   // pathKey(root) -> migrationId (in-flight apply)
  const previews = new Map() // read-only previews are ephemeral; no filesystem writes

  const markerPath = root => join(root, MARKER_REL)
  const indexPath = () => join(controlRoot, INDEX_REL)
  const rootExportDirName = canonicalRoot => `root-${sha256Hex(pathKey(canonicalRoot)).slice(0, 16)}`
  const migrationDir = migrationId => join(controlRoot, '.agent-team-manager', 'migrations', migrationId)

  function assertRouteBody(body) {
    // c6 G2: a lifecycle request never carries a directory target.
    for (const key of ['root', 'cwd', 'workspacePath', 'workspaceRoot', 'canonicalRoot', 'path']) {
      if (key in body) fail('UNKNOWN_FIELD', 400, '请求不得携带目录写入目标字段；工作区由注册表解析。')
    }
  }
  function safeId(value, name) {
    const id = text(value, name, 200)
    if (!ID_PATTERN.test(id)) fail('INVALID_FIELD', 400, `${name} 仅允许字母、数字、点、下划线和连字符`)
    return id
  }

  function readMarker(root) {
    const loaded = readJsonFile(markerPath(root))
    if (loaded.exists && loaded.corrupt) fail('STORAGE_UNAVAILABLE', 503, `启用标记损坏：${loaded.corrupt}`)
    return loaded.exists ? loaded.data : null
  }

  // ---- global workspaces index (control root; rebuildable, never task content) ----

  function readIndex() {
    const loaded = readJsonFile(indexPath())
    if (!loaded.exists || loaded.corrupt) return null
    if (!Array.isArray(loaded.data.workspaces)) return null
    return loaded.data
  }

  function indexEntryFor(context, marker, mappingLoaded) {
    const mapping = mappingLoaded?.exists && !mappingLoaded.corrupt ? mappingLoaded.mapping : null
    const project = mapping ? findProjectByWorkspaceId(mapping, context.workspaceId) : null
    return {
      workspaceId: context.workspaceId,
      workspaceIds: [context.workspaceId],
      canonicalRoot: context.canonicalRoot,
      projectId: project?.projectId ?? null,
      mappingVersion: mapping?.schemaVersion ?? 0,
      // `initialized` must describe the state AFTER this write, not the pre-enable
      // probe. `context` is resolved before workspace-enable runs, so a fresh enable
      // used to be recorded as initialized:false in the global index while the
      // marker on disk said otherwise — the index then contradicted
      // workspace-status forever (only a manual rebuild repaired it). The marker
      // handed to this function is the one just written (or the replayed one), and
      // the tracker probe is the same predicate rebuildIndex uses.
      initialized: Boolean(marker) && existsSync(join(context.canonicalRoot, 'agent_team.py')),
      enabledAt: marker?.enabledAt ?? null,
      schemaVersion: marker?.schemaVersion ?? null,
      trackerVersion: marker?.trackerVersion ?? null,
      flags: marker?.flags ?? { ...flags },
      capabilities: context.capabilities,
      updatedAt: iso(),
    }
  }

  /** Rebuild the index from the registry + local markers/mappings (c3 §3.4 rule 5). */
  async function rebuildIndex() {
    const workspaces = []
    for (const row of registry?.list?.() ?? []) {
      let canonicalRoot
      try { canonicalRoot = await realpath(row.path) } catch { continue }
      const key = pathKey(canonicalRoot)
      const existing = workspaces.find(w => pathKey(w.canonicalRoot) === key)
      if (existing) { if (!existing.workspaceIds.includes(row.id)) existing.workspaceIds.push(row.id); continue }
      let marker = null
      try { marker = readMarker(canonicalRoot) } catch { marker = null }
      const mappingLoaded = loadMappingDocument(join(canonicalRoot, DEFAULT_MAPPING_PATH))
      const mapping = mappingLoaded.exists && !mappingLoaded.corrupt ? mappingLoaded.mapping : null
      const project = mapping ? findProjectByWorkspaceId(mapping, row.id) : null
      workspaces.push({
        workspaceId: row.id, workspaceIds: [row.id], canonicalRoot,
        projectId: project?.projectId ?? null, mappingVersion: mapping?.schemaVersion ?? 0,
        initialized: Boolean(marker) && existsSync(join(canonicalRoot, 'agent_team.py')),
        enabledAt: marker?.enabledAt ?? null, schemaVersion: marker?.schemaVersion ?? null,
        trackerVersion: marker?.trackerVersion ?? null, flags: marker?.flags ?? { ...flags },
        capabilities: null, updatedAt: iso(), rebuilt: true,
      })
    }
    const index = { schemaVersion: 1, updatedAt: iso(), workspaces }
    atomicWriteJsonSync(indexPath(), index)
    return index
  }

  async function upsertIndex(context, marker) {
    let index = readIndex()
    if (!index) index = await rebuildIndex()
    const key = pathKey(context.canonicalRoot)
    let entry = index.workspaces.find(w => pathKey(w.canonicalRoot) === key)
    const mappingLoaded = loadMappingDocument(join(context.canonicalRoot, DEFAULT_MAPPING_PATH))
    const fresh = indexEntryFor(context, marker, mappingLoaded)
    if (!entry) { entry = fresh; index.workspaces.push(entry) }
    else {
      const ids = new Set([...(entry.workspaceIds ?? []), entry.workspaceId, context.workspaceId].filter(Boolean))
      Object.assign(entry, fresh, { workspaceId: entry.workspaceId, workspaceIds: [...ids] })
    }
    // Equivalent roots (case / 8.3) are merged, never double-registered (c3 §3.5).
    index.workspaces = index.workspaces.filter((w, i, all) => all.findIndex(x => pathKey(x.canonicalRoot) === pathKey(w.canonicalRoot)) === i)
    index.updatedAt = iso()
    atomicWriteJsonSync(indexPath(), index)
    return entry
  }

  // ---- per-root checkpoint + control-root migration log (c3 §3.3) ----

  function checkpointFor(root, migrationId, kind, extra = {}) {
    const path = join(root, '.agent-team-manager', 'migrations', migrationId, 'checkpoint.json')
    const previous = readJsonFile(path)
    const record = { migrationId, kind, canonicalRoot: root, stage: 'in-progress', steps: previous.data?.steps ?? [], startedAt: previous.data?.startedAt ?? iso(), ...extra }
    const write = () => atomicWriteJsonSync(path, record)
    write()
    return {
      path,
      step(name, detail) { record.steps.push({ step: name, at: iso(), status: 'ok', ...(detail === undefined ? {} : { detail }) }); write() },
      fail(error) { record.stage = 'failed'; record.failedAt = iso(); record.error = { code: error?.code ?? null, message: String(error?.message ?? error) }; try { write() } catch { /* best effort */ } },
      complete(verification) { record.stage = 'completed'; record.completedAt = iso(); if (verification) record.verification = verification; write() },
    }
  }

  function readLog(migrationId) {
    const loaded = readJsonFile(join(migrationDir(migrationId), 'log.json'))
    return loaded.exists && !loaded.corrupt ? loaded.data : null
  }
  function writeLog(migrationId, patch) {
    const path = join(migrationDir(migrationId), 'log.json')
    const previous = readLog(migrationId) ?? { migrationId, createdAt: iso(), events: [] }
    const next = { ...previous, ...patch, updatedAt: iso() }
    next.events = [...(previous.events ?? []), { at: iso(), stage: patch.stage ?? previous.stage }]
    atomicWriteJsonSync(path, next)
    return path
  }

  // ---- shared enable/apply steps ----

  async function ensureTracker(root) {
    // Step 3 (c3 §1.2): copy from the PLUGIN-BUNDLED template, never from the
    // control root. Existing files are kept verbatim (old data stays in place).
    const trackerSource = join(templateDir, 'agent_team.py')
    const teamsSource = join(templateDir, 'teams', 'teams.yaml')
    if (!existsSync(trackerSource) || !existsSync(teamsSource)) {
      fail('STORAGE_UNAVAILABLE', 503, `插件内置 tracker 模板缺失：${templateDir}`)
    }
    if (!existsSync(join(root, 'agent_team.py'))) await copyFile(trackerSource, join(root, 'agent_team.py'))
    if (!existsSync(join(root, 'teams', 'teams.yaml'))) {
      await mkdir(join(root, 'teams'), { recursive: true })
      await copyFile(teamsSource, join(root, 'teams', 'teams.yaml'))
    }
  }

  function projectSymlinkViolations(root) {
    const projectsDir = join(root, 'projects')
    if (!existsSync(projectsDir)) return []
    return readdirSync(projectsDir, { withFileTypes: true })
      .filter(d => d.isSymbolicLink())
      .map(d => `projects/${d.name}`)
  }

  function p0ReadSql(root) {
    const file = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
    if (!existsSync(file)) return null
    // buildImportPlan awaits these SELECTs separately. Materialize both on one
    // connection/transaction, then release ALL temporary resources synchronously.
    // Reusing this reader is allowed only while the captured authority is intact.
    const identityQueries = [
      'SELECT workspace_key, project_id, registry_id, canonical_path, revision FROM bindings',
      "SELECT workspace_key, locator, entity_id, generation, active, parent_mission_id, source_origin_json FROM identities WHERE kind='mission'",
    ]
    let cache = null
    let assertUnchanged = null
    return async (sql, params = []) => {
      if (typeof sql !== 'string' || !/^\s*(SELECT|WITH)\b/i.test(sql)) fail('P0_AUTHORITY_READ_ONLY', 409, 'Preview reader accepts SELECT queries only')
      assertUnchanged?.()
      const key = JSON.stringify([sql, params])
      if (!cache) {
        cache = withReadOnlyDb(file, (db, verify) => {
          const rows = new Map()
          for (const query of new Set([...identityQueries, sql])) rows.set(JSON.stringify([query, query === sql ? params : []]), db.prepare(query).all(...(query === sql ? params : [])))
          assertUnchanged = verify
          return rows
        })
      }
      if (!cache.has(key)) cache.set(key, withReadOnlyDb(file, db => {
        assertUnchanged()
        return db.prepare(sql).all(...params)
      }))
      assertUnchanged()
      return cache.get(key).map(row => ({ ...row }))
    }
  }

  function enablePayload(workspaceId, requestId, profileId, identityDecision) {
    return { action: 'workspace-enable', workspaceId, requestId, confirmed: true, ...(profileId === null ? {} : { profileId }), ...(identityDecision ? { identityDecision } : {}) }
  }

  function ledgerObservationFingerprint(root) {
    // Exclude only the module's mapping-storage-only directory. Its creation by
    // mapping commit is not an external ledger change; all real directories,
    // including malformed/empty ones, remain in the fingerprint.
    return observationFingerprint(listProjectDirs(root).map(dir => observeProjectDir(root, dir)).filter(row => !(row.isStorageDir && !row.hasLedger)))
  }

  function identityProof(plan) {
    // Recovery outlives the commit lock: closing its last SQLite connection may
    // checkpoint/remove WAL without changing authority. Persist the logical p0
    // snapshot (bindings, entity/generation/active, etc.); commitImportPlanSafe
    // separately retains its DB/WAL byte CAS while the lock is held.
    return { mappingSha256: plan.loaded.sha256, observationFingerprint: plan.fingerprint, ledgerFingerprint: ledgerObservationFingerprint(plan.root), p0Fingerprint: sha256Hex(JSON.stringify(plan.p0)) }
  }

  function committedProofMatches(record, plan) {
    const saved = record?.steps?.filter(step => step.step === 'identity').at(-1)?.detail
    const prepared = record?.steps?.filter(step => step.step === 'identity-prepared').at(-1)?.detail
    const current = identityProof(plan)
    // A prepared record is written BEFORE commit. Only the exact planned mapping
    // plus unchanged ledger and p0 authority can establish that commit succeeded.
    const proof = saved?.recoveryProof ?? (prepared && { ...prepared, mappingSha256: prepared.plannedMappingSha256 })
    return Boolean(!plan.rows.some(row => row.reasonCode === 'P0_IDENTITY_CONFLICT') &&
      proof && proof.mappingSha256 === current.mappingSha256 &&
      (proof.observationFingerprint === current.observationFingerprint || proof.ledgerFingerprint && proof.ledgerFingerprint === current.ledgerFingerprint) && proof.p0Fingerprint === current.p0Fingerprint)
  }

  function emptyP0Authority(root, plan) {
    if (plan.p0?.available || plan.p0?.unknownReason !== 'P0_STORE_MISSING_BINDING') return false
    const file = join(root, '.agent-team-workbench-p0', 'p0.sqlite3')
    try {
      return withReadOnlyDb(file, db => {
        if (db.prepare('PRAGMA quick_check').all().some(row => row.quick_check !== 'ok')) return false
        const names = db.prepare("SELECT name FROM sqlite_schema WHERE type='table' AND name NOT GLOB 'sqlite_*'").all().map(row => row.name)
        if (!['bindings', 'identities', 'drafts', 'confirmations'].every(name => names.includes(name))) return false
        return names.every(name => db.prepare(`SELECT 1 FROM "${name.replace(/"/g, '""')}" LIMIT 1`).get() === undefined)
      })
    } catch { return false }
  }

  async function enableRecovery(root, workspaceId, requestId, plan) {
    const loaded = readJsonFile(join(root, '.agent-team-manager', 'migrations', `enable-${requestId}`, 'checkpoint.json'))
    const record = loaded.data
    const base = { readOnly: true, workspaceId, requestId, found: loaded.exists, stage: record?.stage ?? null, safeReplay: false, canEndLegacyIntent: false }
    // A browser can have saved the intent before the request ever reached the
    // server. Only a completely untouched identity authority proves this case.
    // Return no invented payload: the client must still match its local intent.
    if (!loaded.exists) {
      const absenceVerified = !readMarker(root) && !plan.loaded.exists &&
        (plan.p0?.unknownReason === 'P0_STORE_ABSENT' && !plan.p0?.available || emptyP0Authority(root, plan))
      return { ...base, absenceVerified, canEndLegacyIntent: absenceVerified }
    }
    if (loaded.corrupt || !record || record.kind !== 'enable' || record.workspaceId !== workspaceId || record.requestId !== requestId || !samePath(record.canonicalRoot, root)) return base
    const payload = enablePayload(workspaceId, requestId, record.profileId ?? null, record.identityDecision)
    const fingerprint = sha256Hex(JSON.stringify({ workspaceId, profileId: record.profileId ?? null, ...(record.identityDecision ? { identityDecision: record.identityDecision } : {}) }))
    if (record.fingerprint !== fingerprint) return base
    const identityCommitted = committedProofMatches(record, plan)
    const marker = readMarker(root)
    const legacyMarkerReplay = !record.identityDecision && marker?.requestId === requestId && marker.fingerprint === fingerprint
    // A failed attempt that carried an identityDecision is still abandonable when the
    // commit provably never happened: stage=failed, no identity/marker/index step, no
    // marker, no mapping and no committed proof. Requiring the absence of
    // identityDecision made both recovery paths unreachable (safeReplay needs a commit,
    // abandonment was refused), so the panel had no way forward once the preview drifted.
    const canEndLegacyIntent = record.stage === 'failed' && !marker && !plan.loaded.exists && !identityCommitted &&
      !record.steps?.some(step => ['identity', 'marker', 'index'].includes(step.step))
    return { ...base, payload, payloadHash: sha256Hex(JSON.stringify(payload)), fingerprint, identityCommitted,
      safeReplay: Boolean(record.identityDecision ? identityCommitted : legacyMarkerReplay), canEndLegacyIntent,
      proof: identityCommitted ? identityProof(plan) : null }
  }

  async function importIdentities(root, workspaceId, { expectedFingerprint, identityDecision = null, recovery = null, onPrepare = null, authority } = {}) {
    const input = {
      root,
      readSql: authority.readSql,
      p0DbPath: authority.p0DbPath,
      env: { workspaceId, source: 'host:registry' },
    }
    let plan = await buildImportPlan(input)
    if (identityDecision) {
      if (committedProofMatches(recovery, plan) &&
        JSON.stringify(recovery.identityDecision) === JSON.stringify(identityDecision)) {
        // The original commit already succeeded; do not re-authorize an existing slug.
      } else plan = await buildImportPlan({ ...input, identityDecision })
    }
    // The mapping document lives in projects/workbench-v10/ (DEFAULT_MAPPING_PATH).
    // On a root where that directory is module-owned storage ONLY (no legacy ledger,
    // `isStorageDir` flag), the frozen analyser emits a stop row "not a project
    // directory". Skipping exactly that case via the module's own allowPartial option
    // is not a half-covered identity backfill: every real identity-loss directory
    // still refuses. Any other stop row keeps the default refusal.
    const stopped = plan.rows.filter(r => r.action === 'stop')
    const storageOnlyStops = stopped.length > 0 && stopped.every(r => r.observed?.isStorageDir === true && r.observed?.hasLedger === false)
    const preparedProof = { ...identityProof(plan), plannedMappingSha256: sha256Hex(`${JSON.stringify(plan.mapping, null, 2)}\n`) }
    onPrepare?.(preparedProof)
    const committed = await commitImportPlanSafe(plan, {
      readSql: authority.readSql,
      ...(expectedFingerprint ? { expectedFingerprint } : {}),
      ...(storageOnlyStops ? { allowPartial: true } : {}),
    })
    const added = plan.rows.filter(r => r.action === 'new').length
    const adopted = plan.rows.filter(r => r.action === 'adopt').length
    const existing = plan.rows.filter(r => r.action === 'existing').length
    const post = await buildImportPlan(input)
    const recoveryProof = identityProof(post)
    if (recoveryProof.mappingSha256 !== committed.saved.sha256 ||
        recoveryProof.ledgerFingerprint !== preparedProof.ledgerFingerprint ||
        recoveryProof.p0Fingerprint !== preparedProof.p0Fingerprint ||
        post.rows.some(row => row.reasonCode === 'P0_IDENTITY_CONFLICT')) {
      fail('OBSERVATION_CHANGED', 409, '提交后身份权威或账本已漂移；拒绝记录恢复证明')
    }
    return { plan, committed, added, adopted, existing, input, registrationFingerprint: post.identityRegistration.fingerprint, recoveryProof }
  }

  function identityPreserved(before, after) {
    if (!before) return { ok: true, projectsBefore: 0, missionsBefore: 0 }
    const afterProjects = new Map((after?.projects ?? []).map(p => [p.projectId, JSON.stringify(p)]))
    const afterMissions = new Map((after?.missions ?? []).map(m => [m.missionId, JSON.stringify(m)]))
    const changed = []
    for (const project of before.projects ?? []) if (afterProjects.get(project.projectId) !== JSON.stringify(project)) changed.push(`project:${project.projectId}`)
    for (const mission of before.missions ?? []) if (afterMissions.get(mission.missionId) !== JSON.stringify(mission)) changed.push(`mission:${mission.missionId}`)
    return { ok: changed.length === 0, changed, projectsBefore: (before.projects ?? []).length, missionsBefore: (before.missions ?? []).length }
  }

  function writeMarkerIfAbsent(root, { requestId, fingerprint, mappingVersion, source }) {
    const existing = readMarker(root)
    if (existing) return existing
    const marker = {
      schemaVersion: 1, enabledAt: iso(), requestId, fingerprint,
      trackerVersion: version ?? null, mappingVersion: mappingVersion ?? 1,
      flags: { ...flags }, source,
    }
    atomicWriteJsonSync(markerPath(root), marker)
    return marker
  }

  // ---- workspace-status (pure read, zero write) ----

  async function status(body) {
    const context = await contexts.resolveContext(body.workspaceId, 'workspace-status')
    const markerLoaded = readJsonFile(markerPath(context.canonicalRoot))
    const marker = markerLoaded.exists && !markerLoaded.corrupt ? markerLoaded.data : null
    const index = readIndex()   // read-only: a missing/corrupt index is reported, never rebuilt here
    const entry = index?.workspaces?.find(w => samePath(w.canonicalRoot, context.canonicalRoot)) ?? null
    return {
      ok: true, readOnly: true,
      workspace: {
        workspaceId: context.workspaceId, canonicalRoot: context.canonicalRoot,
        registered: true, authorized: true, writable: context.writable, initialized: context.initialized,
        schemaVersion: marker?.schemaVersion ?? null, enabledAt: marker?.enabledAt ?? null,
        requestId: marker?.requestId ?? null, trackerVersion: marker?.trackerVersion ?? null,
        mappingVersion: marker?.mappingVersion ?? null,
        markerError: markerLoaded.corrupt ?? null,
      },
      identity: context.identity, capabilities: context.capabilities, reasons: context.reasons,
      index: entry, indexAvailable: index !== null,
    }
  }

  // ---- workspace-enable (c3 §1.2, eight frozen steps) ----

  async function enable(body) {
    if (body.confirmed !== true) fail('CONFIRM_REQUIRED', 400, '请显式确认启用团队协作')
    const requestId = safeId(body.requestId, 'requestId')
    const profileId = body.profileId === undefined || body.profileId === null ? null : text(body.profileId, 'profileId', 200)
    const identityDecision = body.identityDecision ?? null
    const fingerprint = sha256Hex(JSON.stringify({ workspaceId: text(body.workspaceId, 'workspaceId', 200), profileId, ...(identityDecision ? { identityDecision } : {}) }))
    // Step 1 — R1 special probe: registered+authorized+writable+python; skips
    // TRACKER_ABSENT and initialized (empty root can be enabled).
    const context = await contexts.resolveContext(body.workspaceId, 'workspace-enable')
    const root = context.canonicalRoot
    return withIdentityCommitLock(root, async authority => {
    const marker = readMarker(root)
    if (context.initialized && marker) {
      // Idempotent replay: never create a second structure. Same requestId with a
      // different payload is a conflict; any other requestId is a no-op receipt.
      if (marker.requestId === requestId && marker.fingerprint && marker.fingerprint !== fingerprint) {
        fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 不能用于不同的启用请求')
      }
      if (identityDecision && marker.requestId !== requestId) fail('IDENTITY_DECISION_INVALID', 400, '已启用工作区的登记请使用 migration-apply')
      if (identityDecision) {
        const recovery = readJsonFile(join(root, '.agent-team-manager', 'migrations', `enable-${requestId}`, 'checkpoint.json')).data
        const current = await buildImportPlan({ root, readSql: authority.readSql, p0DbPath: authority.p0DbPath, env: { workspaceId: context.workspaceId, source: 'host:registry' } })
        if (!committedProofMatches(recovery, current)) fail('OBSERVATION_CHANGED', 409, '登记回放前身份已漂移；请重新预检')
      }
      const entry = await upsertIndex(context, marker)   // replay also repairs a failed index step
      return {
        ok: true, replayed: true,
        workspace: { workspaceId: context.workspaceId, canonicalRoot: root, initialized: true, schemaVersion: marker.schemaVersion, enabledAt: marker.enabledAt, requestId: marker.requestId, trackerVersion: marker.trackerVersion ?? null, mappingVersion: marker.mappingVersion ?? null },
        index: entry, notice: '该工作区已启用团队协作；幂等回放，不重复创建。',
      }
    }
    const migrationId = `enable-${requestId}`
    // Step 2 — idempotent reserve by requestId: read any PRIOR checkpoint before
    // the writer refreshes it; same fingerprint resumes, different one conflicts.
    const checkpointPath = join(root, '.agent-team-manager', 'migrations', migrationId, 'checkpoint.json')
    const prior = readJsonFile(checkpointPath)
    if (prior.exists && !prior.corrupt && prior.data.fingerprint && prior.data.fingerprint !== fingerprint) {
      fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 不能用于不同的启用请求')
    }
    const checkpoint = checkpointFor(root, migrationId, 'enable', { workspaceId: context.workspaceId, requestId, fingerprint, profileId, identityDecision })
    try {
      checkpoint.step('reserve', { requestId, fingerprint, resumed: prior.exists })
      // Step 3 — tracker runtime deps from the bundled template.
      await ensureTracker(root)
      checkpoint.step('tracker', { templateDir })
      // Step 4 — projects/ directory (only now mkdir).
      await mkdir(join(root, 'projects'), { recursive: true })
      checkpoint.step('projects')
      // CTX-03 (c3 §3.5): a symlinked project directory is a path violation, never
      // an identity success.
      const violations = projectSymlinkViolations(root)
      if (violations.length > 0) fail('PATH_FORBIDDEN', 403, `项目目录不允许符号链接：${violations.join('、')}`)
      // Step 5 — identity import: adopt only, never regenerate (c1 §1.4).
      const { plan, committed, added, adopted, existing, registrationFingerprint, recoveryProof } = await importIdentities(root, context.workspaceId, { identityDecision, recovery: prior.data, authority, onPrepare: detail => checkpoint.step('identity-prepared', detail) })
      checkpoint.step('identity', { added, adopted, existing, mappingSha256: committed.saved.sha256, registrationFingerprint, recoveryProof })
      // Step 6 — enable marker.
      const written = writeMarkerIfAbsent(root, { requestId, fingerprint, mappingVersion: plan.mapping.schemaVersion, source: 'enable' })
      checkpoint.step('marker', { enabledAt: written.enabledAt })
      // Step 7 — global index (control root). Failure is retryable: the replay
      // path above re-upserts, and the index is rebuildable from registry+markers.
      const entry = await upsertIndex(context, written)
      checkpoint.step('index', { indexPath: indexPath() })
      // Step 8 — invalidate the context cache.
      contexts.invalidate(context.workspaceId)
      checkpoint.complete()
      return {
        ok: true, replayed: false,
        workspace: { workspaceId: context.workspaceId, canonicalRoot: root, initialized: true, schemaVersion: written.schemaVersion, enabledAt: written.enabledAt, requestId, trackerVersion: written.trackerVersion, mappingVersion: written.mappingVersion },
        identity: { projectId: findProjectByWorkspaceId(plan.mapping, context.workspaceId)?.projectId ?? null, mappingVersion: plan.mapping.schemaVersion },
        import: { added, adopted, existing }, index: entry, checkpointPath: checkpoint.path,
        notice: '已启用团队协作；账本存储仍懒打开，写操作首次触发。',
      }
    } catch (error) {
      checkpoint.fail(error)
      // A failed enable may already have changed the disk (tracker copied,
      // projects/ created): refresh the capability probes so a retry or a write
      // gate never reads a stale pre-copy probe (c1 §2.5).
      contexts.invalidate(context.workspaceId)
      throw error
    }
    })
  }

  // ---- workspace-disable (reversible: removes enable marker only; ledgers & history kept) ----

  async function disable(body) {
    if (body.confirmed !== true) fail('CONFIRM_REQUIRED', 400, '请显式确认关闭团队协作')
    const workspaceId = text(body.workspaceId, 'workspaceId', 200)
    const context = await contexts.resolveContext(workspaceId, 'workspace-status')
    const root = context.canonicalRoot
    return withResetRootLock(root, async () => {
      const markerFile = markerPath(root)
      if (!existsSync(markerFile)) {
        const entry = await upsertIndex(context, null)
        contexts.invalidate(context.workspaceId)
        return {
          ok: true, replayed: true,
          workspace: { workspaceId: context.workspaceId, canonicalRoot: root, initialized: false, enabledAt: null },
          index: entry,
          notice: '该工作区当前未启用团队协作；幂等回放，无变更。',
        }
      }
      const stat = lstatSync(markerFile)
      if (stat.isSymbolicLink() || !stat.isFile()) fail('PATH_FORBIDDEN', 403, '启用标记文件不允许符号链接')
      unlinkSync(markerFile)
      const entry = await upsertIndex(context, null)
      for (const key of [...previews.keys()]) if (key === workspaceId || key.startsWith(`${workspaceId}/`)) previews.delete(key)
      contexts.invalidate(context.workspaceId)
      return {
        ok: true, replayed: false,
        workspace: { workspaceId: context.workspaceId, canonicalRoot: root, initialized: false, enabledAt: null, disabledAt: iso() },
        index: entry,
        notice: '已关闭该工作区的团队协作；项目账本与历史数据原位保留，可随时重新启用。',
      }
    })
  }

  // ---- workspace-migration-preview (dry-run; target root zero write) ----

  async function preview(body) {
    const migrationId = body.migrationId === undefined || body.migrationId === null ? randomUUID() : safeId(body.migrationId, 'migrationId')
    const recoveryRequestId = body.enableRequestId ?? body.requestId
    if (recoveryRequestId !== undefined && recoveryRequestId !== null) safeId(recoveryRequestId, 'enableRequestId')
    const context = await contexts.resolveContext(body.workspaceId, 'workspace-migration-preview')
    const root = context.canonicalRoot
    const objects = collectObjects(root, { strict: false })
    const mappingLoaded = loadMappingDocument(join(root, DEFAULT_MAPPING_PATH))
    const mapping = mappingLoaded.exists && !mappingLoaded.corrupt ? mappingLoaded.mapping : null
    const conflicts = []
    const aliases = []
    // Path violations on the target root (CTX-03 obligation, c3 §3.5).
    for (const rel of projectSymlinkViolations(root)) conflicts.push({ kind: 'PATH_FORBIDDEN', workspaceId: context.workspaceId, rel, message: '项目目录不允许符号链接' })
    for (const object of objects) if (object.error) conflicts.push({ kind: object.error.code, workspaceId: context.workspaceId, rel: object.rel, message: object.error.message })
    // Import plan (read-only) gives the observation fingerprint apply commits against.
    let importPreview = null, fingerprint = null, identityRegistration = null, recovery = null
    try {
      const plan = await buildImportPlan({ root, readSql: p0ReadSql(root), p0DbPath: join(root, '.agent-team-workbench-p0', 'p0.sqlite3'), env: { workspaceId: context.workspaceId, source: 'host:registry' } })
      fingerprint = plan.fingerprint
      identityRegistration = plan.identityRegistration
      if (recoveryRequestId) recovery = await enableRecovery(root, context.workspaceId, recoveryRequestId, plan)
      importPreview = {
        rows: plan.rows.length,
        added: plan.rows.filter(r => r.action === 'new').length,
        adopted: plan.rows.filter(r => r.action === 'adopt').length,
        existing: plan.rows.filter(r => r.action === 'existing').length,
        stopped: plan.rows.filter(r => r.action === 'stop').map(r => ({ legacySlug: r.legacySlug, issues: r.issues })),
      }
      // Identity-missing conflicts: ledger directories the mapping does not cover.
      const mappedSlugs = new Set((mapping?.missions ?? []).map(m => m.legacySlug.toLowerCase()))
      for (const object of objects) {
        if (object.kind === 'ledger' && object.slug && !mappedSlugs.has(object.slug.toLowerCase())) {
          conflicts.push({ kind: 'IDENTITY_MISSING', workspaceId: context.workspaceId, slug: object.slug, message: '账本目录尚无映射身份；apply 将按冻结规则 adopt/派生，不重生既有身份' })
        }
      }
    } catch (error) {
      conflicts.push({ kind: error?.code ?? 'MAPPING_UNREADABLE', workspaceId: context.workspaceId, message: String(error?.message ?? error) })
    }
    // Cross-root ownership: equivalent roots are aliases; shared slug/taskId is listed.
    const targetSlugs = new Map(objects.filter(o => o.kind === 'ledger' && o.slug).map(o => [o.slug.toLowerCase(), o]))
    for (const row of registry?.list?.() ?? []) {
      if (row.id === context.workspaceId) continue
      let otherRoot
      try { otherRoot = await realpath(row.path) } catch (error) {
        conflicts.push({ kind: 'PATH_UNAVAILABLE', workspaceId: row.id, code: error?.code ?? null, message: `注册根不可达：${error?.message ?? error}` })
        continue
      }
      if (samePath(otherRoot, root)) { aliases.push({ workspaceId: row.id, path: row.path, canonicalRoot: root }); continue }
      const otherObjects = collectObjects(otherRoot, { strict: false })
      for (const object of otherObjects) {
        if (object.kind !== 'ledger' || !object.slug) continue
        const mine = targetSlugs.get(object.slug.toLowerCase())
        if (!mine) continue
        const sharedTaskIds = []
        try {
          const a = readJsonFile(join(root, 'projects', mine.slug, 'tasks.json')).data?.tasks ?? []
          const b = readJsonFile(join(otherRoot, 'projects', object.slug, 'tasks.json')).data?.tasks ?? []
          const ids = new Set(b.map(t => t.id))
          for (const task of a) if (ids.has(task.id)) sharedTaskIds.push(task.id)
        } catch { /* listed as slug sharing even when task ids unreadable */ }
        conflicts.push({ kind: 'SLUG_SHARED', slug: object.slug, workspaceIds: [context.workspaceId, row.id], taskIds: sharedTaskIds, message: '同 slug/taskId 跨根存在；按根隔离保留，不静默覆盖' })
      }
    }
    // p0 path aliases are recorded, never a new identity (c3 §3.5).
    const p0Aliases = []
    try {
      const readSql = p0ReadSql(root)
      if (readSql) for (const row of await readSql('SELECT workspace_key, canonical_path, aliases_json FROM bindings')) {
        let list = []
        try { list = JSON.parse(row.aliases_json) } catch { list = [] }
        for (const alias of Array.isArray(list) ? list : []) p0Aliases.push({ workspaceKey: row.workspace_key, alias, canonicalPath: row.canonical_path })
      }
    } catch { /* p0 absent/unreadable is already an ownership fact */ }
    const ownership = objects.map(o => ({
      kind: o.kind, rel: o.rel, exists: o.exists, ownerRoot: root, workspaceId: context.workspaceId,
      schemaVersion: o.schemaVersion, counts: o.counts, sha256: o.sha256,
      ...(o.slug ? { slug: o.slug, missionId: (mapping?.missions ?? []).find(m => m.legacySlug === o.slug)?.missionId ?? null } : {}),
      ...(o.error ? { error: o.error } : {}),
    }))
    previews.set(`${context.workspaceId}/${migrationId}`, { fingerprint, canonicalRoot: root })
    return {
      ok: true, dryRun: true, readOnly: true, migrationId,
      workspace: { workspaceId: context.workspaceId, canonicalRoot: root, initialized: context.initialized },
      ownership, conflicts, aliases, p0Aliases, importPreview, fingerprint, identityRegistration, recovery, logPath: null,
      notice: 'dry-run 只读：目标根零落盘；冲突列明，不静默覆盖。',
    }
  }

  // ---- workspace-migration-export (manifest + rollback backup copies) ----

  async function exportManifest(body) {
    const migrationId = body.migrationId === undefined || body.migrationId === null ? randomUUID() : safeId(body.migrationId, 'migrationId')
    const context = await contexts.resolveContext(body.workspaceId, 'workspace-migration-export')
    const root = context.canonicalRoot
    const objects = collectObjects(root, { strict: true })
    const exportDir = join(migrationDir(migrationId), 'export', rootExportDirName(root))
    await mkdir(exportDir, { recursive: true })
    for (const object of objects) {
      if (!object.exists) continue
      const files = object.kind === 'ledger' ? (object.files ?? []).map(f => f.rel) : [object.rel]
      for (const rel of files) {
        const target = join(exportDir, rel)
        await mkdir(dirname(target), { recursive: true })
        await copyFile(join(root, rel), target)
      }
    }
    const fingerprint = sha256Hex(JSON.stringify(objects.map(o => [o.kind, o.rel, o.sha256])))
    const manifest = { migrationId, workspaceId: context.workspaceId, canonicalRoot: root, exportedAt: iso(), objects, fingerprint }
    const manifestPath = join(exportDir, 'manifest.json')
    atomicWriteJsonSync(manifestPath, manifest)
    const logPath = writeLog(migrationId, { stage: 'exported', workspaceId: context.workspaceId, canonicalRoot: root, exportDir, exportFingerprint: fingerprint })
    return { ok: true, migrationId, workspaceId: context.workspaceId, canonicalRoot: root, objects, exportDir, manifestPath, fingerprint, logPath }
  }

  // ---- workspace-migration-apply (checkpointed, adopt-only) ----

  async function apply(body) {
    if (body.confirmed !== true) fail('CONFIRM_REQUIRED', 400, '请显式确认应用迁移')
    const migrationId = safeId(body.migrationId, 'migrationId')
    const context = await contexts.resolveContext(body.workspaceId, 'workspace-migration-apply')
    const root = context.canonicalRoot
    return withIdentityCommitLock(root, async authority => {
    const key = pathKey(root)
    if (flights.has(key)) fail('MIGRATION_IN_PROGRESS', 409, '该工作区已有迁移正在进行；请等待完成或按检查点重试')
    const identityDecision = body.identityDecision ?? null
    const operationFingerprint = sha256Hex(JSON.stringify({ workspaceId: context.workspaceId, identityDecision, expectedFingerprint: body.expectedFingerprint ?? null }))
    const checkpointPath = join(root, '.agent-team-manager', 'migrations', migrationId, 'checkpoint.json')
    const prior = readJsonFile(checkpointPath)
    if (prior.data?.operationFingerprint && prior.data.operationFingerprint !== operationFingerprint) fail('REQUEST_ID_CONFLICT', 409, '同一 migrationId 不能用于不同的迁移请求')
    flights.set(key, migrationId)
    const checkpoint = checkpointFor(root, migrationId, 'migration', { workspaceId: context.workspaceId, identityDecision, operationFingerprint })
    try {
      const log = readLog(migrationId)
      checkpoint.step('resolved', { previewFingerprint: log?.fingerprint ?? null })
      // Live path policy: a violating root is never written as an authorized identity.
      const violations = projectSymlinkViolations(root)
      if (violations.length > 0) fail('PATH_FORBIDDEN', 403, `项目目录不允许符号链接：${violations.join('、')}`)
      const expectedFingerprint = prior.data?.steps?.some(step => step.step === 'identity') ? log?.fingerprint : body.expectedFingerprint ?? log?.fingerprint ?? previews.get(`${context.workspaceId}/${migrationId}`)?.fingerprint
      const { plan, committed, added, adopted, existing, input, registrationFingerprint, recoveryProof } = await importIdentities(root, context.workspaceId, { expectedFingerprint, identityDecision, recovery: prior.data, authority, onPrepare: detail => checkpoint.step('identity-prepared', detail) })
      checkpoint.step('identity', { added, adopted, existing, mappingSha256: committed.saved.sha256, registrationFingerprint, recoveryProof })
      writeLog(migrationId, { fingerprint: plan.fingerprint })
      const preserved = identityPreserved(plan.loaded.mapping, committed.mapping)
      if (!preserved.ok) fail('MAPPING_INVALID', 409, `迁移改变了既有身份，拒绝应用：${preserved.changed.join('、')}`)
      checkpoint.step('verify-identity', preserved)
      // Tracker deps + projects dir + marker (marker only when absent; an existing
      // enable marker keeps its original requestId/enabledAt verbatim).
      await ensureTracker(root)
      await mkdir(join(root, 'projects'), { recursive: true })
      const marker = writeMarkerIfAbsent(root, { requestId: migrationId, fingerprint: sha256Hex(JSON.stringify({ workspaceId: context.workspaceId, migrationId })), mappingVersion: plan.mapping.schemaVersion, source: 'migration' })
      checkpoint.step('marker', { enabledAt: marker.enabledAt, requestId: marker.requestId })
      // Verification against the export baseline: apply never writes these objects,
      // so any hash drift is an external new write — recorded, never overwritten.
      let objectsUnchanged = null, objectsChanged = null
      const manifestLoaded = readJsonFile(join(migrationDir(migrationId), 'export', rootExportDirName(root), 'manifest.json'))
      if (manifestLoaded.exists && !manifestLoaded.corrupt) {
        const current = collectObjects(root, { strict: false })
        const currentByRel = new Map(current.map(o => [o.rel, o]))
        objectsUnchanged = []; objectsChanged = []
        for (const object of manifestLoaded.data.objects ?? []) {
          if (!object.exists || object.kind === 'mapping') continue
          const now = currentByRel.get(object.rel)
          if (now?.sha256 === object.sha256) objectsUnchanged.push(object.rel)
          else objectsChanged.push({ rel: object.rel, baselineSha256: object.sha256, currentSha256: now?.sha256 ?? null })
        }
        checkpoint.step('verify-objects', { objectsUnchanged, objectsChanged })
      }
      // Global index + log; failure leaves a failed checkpoint and is retryable.
      const entry = await upsertIndex(context, marker)
      checkpoint.step('index')
      const verification = {
        identityPreserved: true,
        countsBefore: { projects: preserved.projectsBefore, missions: preserved.missionsBefore },
        countsAfter: { projects: committed.mapping.projects.length, missions: committed.mapping.missions.length },
        added, adopted, existing, objectsUnchanged, objectsChanged,
      }
      checkpoint.complete(verification)
      // Apply itself may create the module-owned storage directory; record the
      // POST-apply observation as this migration's new baseline so an idempotent
      // re-apply commits against the disk it actually produced (the preview→apply
      // fingerprint guard still refuses any EXTERNAL change).
      const post = await buildImportPlan(input)
      writeLog(migrationId, { stage: 'applied', workspaceId: context.workspaceId, canonicalRoot: root, verification, checkpointPath: checkpoint.path, fingerprint: post.fingerprint, previewFingerprint: log?.fingerprint ?? null })
      contexts.invalidate(context.workspaceId)
      return {
        ok: true, migrationId, replayed: added + adopted === 0,
        workspace: { workspaceId: context.workspaceId, canonicalRoot: root, initialized: true, schemaVersion: marker.schemaVersion, enabledAt: marker.enabledAt, requestId: marker.requestId },
        verification, index: entry, checkpointPath: checkpoint.path,
        notice: '迁移按检查点应用；旧身份/审核/消息原位保留，未搬库。',
      }
    } catch (error) {
      checkpoint.fail(error)
      try { writeLog(migrationId, { stage: 'failed', workspaceId: context.workspaceId, canonicalRoot: root, error: { code: error?.code ?? null, message: String(error?.message ?? error) }, checkpointPath: checkpoint.path }) } catch { /* best effort */ }
      contexts.invalidate(context.workspaceId)
      throw error
    } finally {
      flights.delete(key)
    }
    })
  }

  // ---- workspace-reset-plugin-state (A 方案: plugin state only, ledgers kept) ----

  function workspaceTitle(workspaceId) {
    try {
      const row = registry?.get?.(workspaceId)
      return typeof row?.title === 'string' ? row.title : null
    } catch { return null }
  }

  async function resetPluginState(body) {
    const workspaceId = text(body.workspaceId, 'workspaceId', 200)
    const requestId = safeId(body.requestId, 'requestId')
    const confirmName = text(body.confirmName, 'confirmName', 400)
    // The reset is a destructive-adjacent control: the caller must prove it knows
    // WHICH workspace. `workspace-status` is the only operation this module may
    // resolve without a capability gate (workspace-context has no reset entry and
    // must not be edited for this), so the context is resolved through status.
    const context = await contexts.resolveContext(workspaceId, 'workspace-status')
    const root = context.canonicalRoot
    const title = workspaceTitle(workspaceId)
    const accepted = [workspaceId, typeof title === 'string' ? title.trim() : null].filter(value => typeof value === 'string' && value)
    if (!accepted.includes(confirmName)) {
      fail('CONFIRM_NAME_MISMATCH', 400, '确认名称必须与工作区标题或工作区 ID 完全一致')
    }
    return withResetRootLock(root, async () => {
      const receiptPath = join(root, RESET_RECEIPT_ROOT, `${requestId}.json`)
      const prior = readJsonFile(receiptPath)
      if (prior.exists && !prior.corrupt) {
        const record = prior.data
        if (record?.requestId !== undefined && record.requestId !== requestId) fail('REQUEST_ID_CONFLICT', 409, '重置回执的 requestId 不符')
        if (record?.workspaceId !== undefined && record.workspaceId !== workspaceId) fail('REQUEST_ID_CONFLICT', 409, '同一 requestId 已用于其它工作区的重置')
        if (record?.ok !== true) {
          // Never report a failed/partial run as success, and never move twice.
          fail('RESET_PARTIAL', 500, `上一次重置未完成（${record?.error?.code ?? record?.code ?? 'RESET_PARTIAL'}）；不重复移动；回执：${relativePosix(root, receiptPath)}，备份：${record?.backupDir ?? '无'}；核查后请使用新的 requestId 重试`, {
            replayed: true, receiptPath: relativePosix(root, receiptPath),
            backupDir: record?.backupDir ?? null, backupPath: record?.backupPath ?? null,
            checkpointPath: record?.checkpointPath ?? null, moved: Array.isArray(record?.moved) ? record.moved : [],
          })
        }
        contexts.invalidate(workspaceId)
        return {
          ok: true, replayed: true, workspaceId,
          backupDir: record.backupDir ?? null, backupPath: record.backupPath ?? null,
          moved: Array.isArray(record.moved) ? record.moved : [], kept: record.kept ?? ledgerSnapshot(root),
          checkpointPath: record.checkpointPath ?? null, receiptPath: relativePosix(root, receiptPath),
          notice: '同一 requestId 的重置已完成：幂等回放，不重复移动。',
        }
      }
      // Read-only precheck: never create a directory before this point decides
      // that something actually has to move.
      const targets = resetTargets(root)
      const before = ledgerSnapshot(root)
      if (targets.length === 0) {
        contexts.invalidate(workspaceId)
        return {
          ok: true, replayed: false, workspaceId, backupDir: null, backupPath: null, moved: [], kept: before,
          checkpointPath: null, receiptPath: null,
          notice: '没有需要移入备份的插件状态；未创建任何目录，任务内容保持原样。',
        }
      }
      const stamp = new Date().toISOString().replace(/[:.]/g, '-')
      const baseName = `${stamp}-${requestId.slice(0, 8)}`
      let backupRel = `${RESET_BACKUP_ROOT}/${baseName}`
      for (let attempt = 2; existsSync(join(root, backupRel)); attempt += 1) backupRel = `${RESET_BACKUP_ROOT}/${baseName}-${attempt}`
      const backupPath = join(root, backupRel)
      const checkpointPath = join(backupPath, 'checkpoint.json')
      const record = {
        schemaVersion: 1, requestId, workspaceId, confirmName, canonicalRoot: root,
        backupDir: backupRel, backupPath, checkpointPath: relativePosix(root, checkpointPath),
        createdAt: iso(), stage: 'in-progress', steps: [], moved: [], kept: null, error: null,
      }
      const persist = () => {
        atomicWriteJsonSync(checkpointPath, {
          requestId, workspaceId, stage: record.stage, steps: record.steps, moved: record.moved,
          backupDir: record.backupDir, kept: record.kept, error: record.error, updatedAt: iso(),
        })
        atomicWriteJsonSync(receiptPath, {
          ...record, ok: record.stage === 'completed',
          code: record.stage === 'completed' ? null : 'RESET_PARTIAL',
          receiptPath: relativePosix(root, receiptPath), updatedAt: iso(),
        })
      }
      const moved = record.moved
      try {
        mkdirSync(backupPath, { recursive: true })
        record.steps.push({ step: 'reserve', at: iso(), detail: { targets: targets.length, backupDir: backupRel } })
        persist()
        // Release every cached store handle for this root BEFORE renaming: an open
        // dispatch/roots handle makes the directory rename fail on Windows. The
        // post-reset invalidate below refreshes the four-state probes again.
        contexts.invalidate(workspaceId)
        for (const target of targets) {
          const fromAbsolute = join(root, target.rel)
          const digest = resetTargetDigest(fromAbsolute, target.rel)
          const toAbsolute = join(backupPath, target.rel)
          mkdirSync(dirname(toAbsolute), { recursive: true })
          renameSync(fromAbsolute, toAbsolute)
          moved.push({
            from: target.rel, to: `${backupRel}/${target.rel}`,
            bytes: digest.bytes, sha256: digest.sha256, kind: digest.kind, files: digest.files,
          })
          record.steps.push({ step: 'move', at: iso(), detail: { from: target.rel, bytes: digest.bytes } })
          persist()
        }
        // Verify: moved bytes reproduce their recorded digest, and the ledger did
        // not drift while the plugin state was relocated.
        for (const item of moved) {
          const verified = resetTargetDigest(join(root, item.to), item.from)
          if (verified.bytes !== item.bytes || verified.sha256 !== item.sha256) {
            fail('RESET_VERIFY_FAILED', 409, `备份内容与记录摘要不一致：${item.from}`)
          }
        }
        const after = ledgerSnapshot(root)
        const beforeByRel = new Map(before.ledgerFiles.map(file => [file.rel, file.sha256]))
        const drift = after.ledgerFiles
          .filter(file => beforeByRel.get(file.rel) !== file.sha256)
          .map(file => file.rel)
          .concat([...beforeByRel.keys()].filter(rel => !after.ledgerFiles.some(file => file.rel === rel)))
        if (drift.length > 0) fail('RESET_LEDGER_DRIFT', 409, `重置期间任务文件发生变化：${drift.join('、')}`)
        record.stage = 'completed'
        record.kept = after
        record.steps.push({ step: 'verify', at: iso(), detail: { moved: moved.length, ledgerFiles: after.ledgerFiles.length, drift: [] } })
        persist()
        for (const key of [...previews.keys()]) if (key === workspaceId || key.startsWith(`${workspaceId}/`)) previews.delete(key)
        contexts.invalidate(workspaceId)
        return {
          ok: true, replayed: false, workspaceId,
          backupDir: backupRel, backupPath, moved, kept: after,
          checkpointPath: relativePosix(root, checkpointPath), receiptPath: relativePosix(root, receiptPath),
          notice: `已将 ${moved.length} 项插件状态移入备份；projects/* 任务内容保持原样，可随时按备份回滚。`,
        }
      } catch (error) {
        record.stage = 'failed'
        record.error = { code: error?.code ?? 'RESET_PARTIAL', message: String(error?.message ?? error), at: iso() }
        record.steps.push({ step: 'failed', at: iso(), detail: record.error })
        try { persist() } catch { /* best effort: the error path must not mask the original failure */ }
        contexts.invalidate(workspaceId)
        throw Object.assign(new Error(`重置未完成（RESET_PARTIAL，原始错误 ${error?.code ?? '未知'}）：${error?.message ?? error}；回执：${relativePosix(root, receiptPath)}，备份：${backupRel}；已移动 ${moved.length} 项，可据此回滚`), {
          code: 'RESET_PARTIAL', status: 500, cause: error,
          detail: {
            originalCode: error?.code ?? null, receiptPath: relativePosix(root, receiptPath),
            backupDir: backupRel, checkpointPath: relativePosix(root, checkpointPath), moved,
          },
        })
      }
    })
  }

  async function request(body) {
    if (!body || typeof body !== 'object') fail('INVALID_FIELD', 400, '请求必须为 JSON 对象')
    const action = body.action
    if (!WORKSPACE_ACTIONS.includes(action)) fail('INVALID_ACTION', 400, `不支持的操作：${String(action)}`)
    assertRouteBody(body)
    if (action === 'workspace-status') return status(body)
    if (action === 'workspace-enable') return enable(body)
    if (action === 'workspace-disable') return disable(body)
    if (action === 'workspace-migration-preview') return preview(body)
    if (action === 'workspace-migration-export') return exportManifest(body)
    if (action === 'workspace-reset-plugin-state') return resetPluginState(body)
    return apply(body)
  }

  return { request, rebuildIndex, assessRestore: options => assessRestore(options) }
}
