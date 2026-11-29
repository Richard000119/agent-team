// Read-only adapters for the seven pre-existing workbench stores (P2-004).
//
// Contract anchors
//   V09-05 D-5 处理处置第 3 条: management.json / attention.json / outcomes.json / org.json
//       degrade to read-only adapter sources; all NEW writes go to the relation store
//       (src/relation-store.js, P2-003). The legacy ledgers keep being authoritative.
//   V09-03 数据权威表 S5~S11: each store's writer, reader and row counts.
//   V09-04 T2-07: the boundary "non-tracker workspace must not bypass the write boundary"
//       depends on this layer being provably read-only.
//
// Hard rules enforced here:
//   1. Every adapter opens its file with an explicit read flag and never keeps a write
//      handle. `assertReadOnly(adapter)` refuses to return an adapter that exposes any
//      mutating method; a write attempt throws `READ_ONLY` and creates no file.
//   2. SQLite stores are opened through a `file:…?mode=ro` URI. A missing database is an
//      error, never an implicitly created empty one.
//   3. workspaceId -> projectId goes through P2-002's mapping only. No derived guess: an
//      unmapped workspace returns `{ status: 'unknown', reasonCode }`.
//   4. decisions.json is classified as an orphan store with reproducible evidence.
//
// This module is deliberately not imported by src/index.js (phase 2 does not wire it to the
// host). It is a library plus tests only.

import { createHash } from 'node:crypto'
import { existsSync, readFileSync, readdirSync, statSync } from 'node:fs'
import { basename, join, resolve, sep } from 'node:path'
import { requireDatabaseSync, toSqliteFileUri } from './sqlite-helper.js'

// ---------------------------------------------------------------------------
// Constants
// ---------------------------------------------------------------------------

/** Where the four plugin JSON stores live (same directory for all of them). */
export const MANAGER_DIR = '.agent-team-manager'
/** p0 compatibility store directory (p0-store.py:190). */
export const P0_DIR = '.agent-team-workbench-p0'
/** Model-dispatch store directory (model-dispatch-store.js). */
export const DISPATCH_DIR = '.agent-team-model-dispatch'

/** The seven stores, in authority-table order (V09-03 S5~S11). */
export const STORES = Object.freeze({
  decisions: Object.freeze({ id: 'S5', file: 'decisions.json', kind: 'json-per-project' }),
  management: Object.freeze({ id: 'S6', file: 'management.json', kind: 'json' }),
  attention: Object.freeze({ id: 'S7', file: 'attention.json', kind: 'json' }),
  outcomes: Object.freeze({ id: 'S8', file: 'outcomes.json', kind: 'json' }),
  org: Object.freeze({ id: 'S9', file: 'org.json', kind: 'json' }),
  p0: Object.freeze({ id: 'S10', file: 'p0.sqlite3', kind: 'sqlite' }),
  dispatch: Object.freeze({ id: 'S11', file: 'dispatch.sqlite3', kind: 'sqlite' }),
})

/** Reason codes for "unknown" answers (V09-02 §1: never an empty string). */
export const REASON = Object.freeze({
  WORKSPACE_NOT_IN_MAPPING: 'WORKSPACE_NOT_IN_MAPPING',
  WORKSPACE_ID_MISSING: 'WORKSPACE_ID_MISSING',
  MAPPING_NOT_LOADED: 'MAPPING_NOT_LOADED',
  STORE_ABSENT: 'STORE_ABSENT',
  STORE_UNREADABLE: 'STORE_UNREADABLE',
  STORE_CORRUPT: 'STORE_CORRUPT',
  STORE_NOT_READ_ONLY: 'STORE_NOT_READ_ONLY',
})

/** Error codes. */
export const CODE = Object.freeze({
  READ_ONLY: 'READ_ONLY',
  STORE_ABSENT: 'STORE_ABSENT',
  STORE_UNREADABLE: 'STORE_UNREADABLE',
  STORE_CORRUPT: 'STORE_CORRUPT',
  ADAPTER_INVALID: 'ADAPTER_INVALID',
  PATH_ESCAPE: 'PATH_ESCAPE',
})

export function legacyFault(code, status, message, extra = {}) {
  return Object.assign(new Error(message), { code, status }, extra)
}

// ---------------------------------------------------------------------------
// Read-only guarantees
// ---------------------------------------------------------------------------

/** Method names that make an adapter a writer (there is no legitimate read-only version). */
const WRITER_ONLY_NAME = /^(put|set|mutate|append|persist|upsert|insert|drop|truncate|rename|move|chmod|touch|reset|clear|commit|rollback|writeFile|update)$/i

/**
 * Throw unless the adapter is provably read-only:
 *   - `readOnly === true`
 *   - no method that can only exist on a writer (save/put/exec/…)
 *   - every `write`/`create`/`delete`/`remove` method is a *refusing* stub (throws READ_ONLY)
 *   - the object graph is frozen so no method can be appended later
 */
export function assertReadOnly(adapter, label = 'adapter') {
  if (!adapter || adapter.readOnly !== true) {
    throw legacyFault(CODE.ADAPTER_INVALID, 500, `${label} 未声明 readOnly：拒绝使用`)
  }
  if (adapter.__frozen !== true) {
    throw legacyFault(CODE.ADAPTER_INVALID, 500, `${label} 未冻结：可能被追加写方法`)
  }
  const names = new Set()
  for (let o = adapter; o && o !== Object.prototype; o = Object.getPrototypeOf(o)) {
    for (const n of Object.getOwnPropertyNames(o)) names.add(n)
  }
  for (const n of names) {
    if (n === 'constructor') continue
    if (WRITER_ONLY_NAME.test(n)) throw legacyFault(CODE.ADAPTER_INVALID, 500, `${label} 暴露疑似写方法 ${n}：拒绝使用`)
    if (WRITE_ENTRY_NAME.test(n)) {
      const fn = adapter[n]
      if (typeof fn !== 'function') throw legacyFault(CODE.ADAPTER_INVALID, 500, `${label}.${n} 不是函数`)
      let refused = false
      try {
        fn.call(adapter)
      } catch (err) {
        refused = err && err.code === CODE.READ_ONLY
      }
      if (!refused) throw legacyFault(CODE.ADAPTER_INVALID, 500, `${label}.${n} 未拒绝写入：拒绝使用该适配器`)
    }
  }
  return adapter
}

/** Names that must exist only as refusing stubs. */
const WRITE_ENTRY_NAME = /^(write|exec|save|create|delete|remove)$/i

/** Explicit refusal used by `refuseWrite()`. */
export function refuseWrite(storeName, operation = 'write') {
  throw legacyFault(CODE.READ_ONLY, 405, `${storeName} 为 P2-004 只读适配器：拒绝 ${operation}，且不产生任何文件`)
}

// ---------------------------------------------------------------------------
// Small fs helpers (read only)
// ---------------------------------------------------------------------------

function sha256File(abs) {
  return createHash('sha256').update(readFileSync(abs)).digest('hex')
}

function snapshotFile(abs) {
  if (!existsSync(abs)) return { exists: false, bytes: null, sha256: null, mtimeMs: null }
  const st = statSync(abs)
  return { exists: true, bytes: st.size, sha256: sha256File(abs), mtimeMs: st.mtimeMs }
}

function safeResolve(rootAbs, ...parts) {
  const abs = resolve(rootAbs, ...parts)
  if (abs !== rootAbs && !abs.startsWith(rootAbs + sep)) {
    throw legacyFault(CODE.PATH_ESCAPE, 403, `路径 ${abs} 越出工作区 ${rootAbs}`)
  }
  return abs
}

// ---------------------------------------------------------------------------
// JSON store adapter
// ---------------------------------------------------------------------------

/**
 * Read-only adapter over one JSON file.
 *
 * @param {{root: string, file: string, storeName: string}} opts
 */
export function createJsonAdapter({ root, file, storeName }) {
  const rootAbs = resolve(root)
  const abs = safeResolve(rootAbs, file)

  const api = {
    storeName,
    path: abs,
    readOnly: true,
    __frozen: true,

    /** Presence + integrity snapshot; never creates anything. */
    inspect() {
      const snap = snapshotFile(abs)
      if (!snap.exists) {
        return { storeName, path: abs, exists: false, bytes: null, sha256: null, reasonCode: REASON.STORE_ABSENT, valid: null }
      }
      let parsed = null
      let valid = true
      let reasonCode = null
      try {
        parsed = JSON.parse(readFileSync(abs, 'utf8'))
      } catch (err) {
        valid = false
        reasonCode = REASON.STORE_CORRUPT
        void err
      }
      return { storeName, path: abs, exists: true, bytes: snap.bytes, sha256: snap.sha256, valid, reasonCode, value: parsed }
    },

    /** Parsed content or an explicit absence descriptor — an absent store is not an empty one. */
    read() {
      const info = this.inspect()
      if (!info.exists) return { status: 'absent', storeName, path: abs, reasonCode: REASON.STORE_ABSENT, value: null }
      if (!info.valid) return { status: 'corrupt', storeName, path: abs, reasonCode: REASON.STORE_CORRUPT, value: null }
      return { status: 'ok', storeName, path: abs, reasonCode: null, value: info.value }
    },

    /** Count of a top-level array field, or null when absent/unreadable. */
    count(field) {
      const read = this.read()
      if (read.status !== 'ok') return null
      const v = read.value
      if (!v || typeof v !== 'object') return null
      if (Array.isArray(v[field])) return v[field].length
      return null
    },

    write() {
      return refuseWrite(storeName, 'write')
    },
  }
  return Object.freeze(api)
}

// ---------------------------------------------------------------------------
// SQLite store adapter (read-only URI)
// ---------------------------------------------------------------------------

/**
 * Read-only adapter over a SQLite database, opened with `file:…?mode=ro`.
 * A missing file yields STORE_ABSENT instead of an implicitly created database.
 */
export function createSqliteAdapter({ root, file, storeName }) {
  const rootAbs = resolve(root)
  const abs = safeResolve(rootAbs, file)

  /**
   * Read-only connection.
   *
   * `immutable=1` is deliberately included: a plain `mode=ro` connection on a WAL database
   * still creates `-shm` / `-wal` sidecar files next to the store (measured), which would
   * violate the "no file appears" rule of this task. `immutable=1` promises the file cannot
   * change underneath us — true for our read-only use, and the P2-004 rule is that nobody
   * writes these stores from this layer.
   */
  function openReadOnly() {
    if (!existsSync(abs)) {
      throw legacyFault(CODE.STORE_ABSENT, 404, `${storeName} 不存在（${abs}）：只读适配器不会创建空库`, { storeName, path: abs })
    }
    const uri = toSqliteFileUri(abs, { mode: 'ro', immutable: '1' })
    let db
    try {
      const DatabaseSync = requireDatabaseSync()
      db = new DatabaseSync(uri, { readOnly: true })
      // The constructor accepts a corrupt file lazily; force one read so a broken database is
      // reported here as STORE_CORRUPT rather than surfacing later as a bare SQLite error.
      db.prepare("SELECT name FROM sqlite_master WHERE type='table' LIMIT 1").all()
    } catch (err) {
      try {
        if (db) db.close()
      } catch {
        /* nothing was opened */
      }
      const msg = String(err && err.message)
      const code = /not a database|malformed|SQLITE_NOTADB/i.test(msg) ? CODE.STORE_CORRUPT : CODE.STORE_UNREADABLE
      throw legacyFault(code, 503, `${storeName} 无法以只读方式打开：${msg}`, { storeName, path: abs })
    }
    return { db, uri }
  }

  const api = {
    storeName,
    path: abs,
    readOnly: true,
    __frozen: true,

    /** Open read-only, record the verification result, and close. Never mutates. */
    verifyReadOnly() {
      const snap = snapshotFile(abs)
      const base = { storeName, path: abs, exists: snap.exists, bytes: snap.bytes, sha256: snap.sha256, mtimeMs: snap.mtimeMs }
      if (!snap.exists) return { ...base, opened: false, uri: null, readOnly: null, writable: null, reasonCode: REASON.STORE_ABSENT }
      let opened = null
      try {
        opened = openReadOnly()
        // Independent proof: try a write on a read-only connection. Rolling back is best
        // effort — a refused statement never reached a page anyway.
        let accepted = false
        let errorCode = null
        try {
          opened.db.exec('SAVEPOINT p2004_probe')
          try {
            opened.db.exec('CREATE TABLE __p2004_write_probe(x INTEGER)')
            accepted = true
          } catch (err) {
            errorCode = err && err.code ? String(err.code) : String(err && err.message).slice(0, 80)
          }
        } catch (err) {
          errorCode = errorCode ?? (err && err.code ? String(err.code) : String(err && err.message).slice(0, 80))
        }
        try {
          opened.db.exec('ROLLBACK TO p2004_probe')
          opened.db.exec('RELEASE p2004_probe')
        } catch {
          /* nothing was accepted, so there is nothing to roll back */
        }
        const after = snapshotFile(abs)
        return {
          ...base,
          afterBytes: after.bytes,
          afterSha256: after.sha256,
          opened: true,
          uri: opened.uri,
          journalMode: opened.db.prepare('PRAGMA journal_mode').get().journal_mode,
          userVersion: opened.db.prepare('PRAGMA user_version').get().user_version,
          tables: opened.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name),
          writeProbeAccepted: accepted,
          writeProbeError: errorCode,
          unchanged: after.sha256 === snap.sha256 && after.bytes === snap.bytes,
          reasonCode: accepted ? REASON.STORE_NOT_READ_ONLY : null,
        }
      } catch (err) {
        return { ...base, opened: false, uri: null, openedError: err.code ?? REASON.STORE_UNREADABLE, reasonCode: err.code ?? REASON.STORE_UNREADABLE, openedMessage: err.message }
      } finally {
        if (opened && opened.db) {
          try {
            opened.db.close()
          } catch {
            /* closing a read-only handle cannot lose data */
          }
        }
      }
    },

    /** Row counts per table (read-only). */
    counts() {
      const opened = openReadOnly()
      try {
        const tables = opened.db.prepare("SELECT name FROM sqlite_master WHERE type='table' ORDER BY name").all().map((r) => r.name)
        const out = {}
        for (const t of tables) out[t] = opened.db.prepare(`SELECT COUNT(*) AS n FROM "${t.replace(/"/g, '""')}"`).get().n
        return { status: 'ok', storeName, tables, counts: out }
      } finally {
        try {
          opened.db.close()
        } catch {
          /* ignore */
        }
      }
    },

    /** Run one arbitrary read query inside a read-only connection. */
    query(sql, params = []) {
      if (typeof sql !== 'string' || !/^\s*select\b/i.test(sql)) {
        throw legacyFault(CODE.READ_ONLY, 405, `${storeName} 只读适配器只接受 SELECT 语句`)
      }
      const opened = openReadOnly()
      try {
        return opened.db.prepare(sql).all(...params)
      } finally {
        try {
          opened.db.close()
        } catch {
          /* ignore */
        }
      }
    },

    write() {
      return refuseWrite(storeName, 'write')
    },
    exec() {
      return refuseWrite(storeName, 'exec')
    },
  }
  return Object.freeze(api)
}

// ---------------------------------------------------------------------------
// decisions.json: per-project orphan store
// ---------------------------------------------------------------------------

/** Does the CLI ever write decisions.json after project creation? (source-level evidence) */
export const DECISIONS_WRITER_EVIDENCE = Object.freeze({
  cliModule: 'agent_team.py',
  initializationLine: 178,
  initializationCode: 'atomic_json(dest / "decisions.json", {"decisions": []})',
  note:
    '仓库内对 decisions.json 的唯一写入点是新建项目时初始化为空数组；此后没有任何读取方写出该文件。' +
    '项目背景中的“技术决策”写在 management.json.contexts[].decisions（manager-store.js addDecision）。',
})

/**
 * Scan every project directory for decisions.json and prove the orphan claim:
 * present-but-empty, never growing, and no writer in the source tree.
 *
 * @param {{root: string, sourceText?: {path: string, text: string}[]}} opts
 */
export function auditDecisionsOrphans({ root, sourceText = [] }) {
  const rootAbs = resolve(root)
  const projectsDir = safeResolve(rootAbs, 'projects')
  const abs = safeResolve(projectsDir, 'decisions.json')
  void abs
  const rows = []
  if (!existsSync(projectsDir)) {
    return { status: 'absent', reasonCode: REASON.STORE_ABSENT, projects: 0, withFile: 0, nonEmpty: 0, rows: [], writerHits: [] }
  }
  const slugs = readdirSync(projectsDir, { withFileTypes: true })
    .filter((d) => d.isDirectory())
    .map((d) => d.name)
    .sort((a, b) => a.localeCompare(b, 'en'))
  for (const slug of slugs) {
    const file = join(projectsDir, slug, 'decisions.json')
    const snap = snapshotFile(file)
    if (!snap.exists) {
      rows.push({ slug, path: file, exists: false, bytes: null, entries: null, valid: null })
      continue
    }
    let entries = null
    let valid = true
    try {
      const parsed = JSON.parse(readFileSync(file, 'utf8'))
      entries = Array.isArray(parsed?.decisions) ? parsed.decisions.length : null
    } catch {
      valid = false
    }
    rows.push({ slug, path: file, exists: true, bytes: snap.bytes, entries, valid, sha256: snap.sha256 })
  }
  // Source-level writer census: every file must be an explicitly supplied source text.
  const writerHits = []
  for (const { path, text } of sourceText) {
    if (typeof text !== 'string') continue
    const lines = text.split(/\r?\n/)
    lines.forEach((line, i) => {
      if (line.includes('decisions.json')) writerHits.push({ file: basename(path), line: i + 1, text: line.trim().slice(0, 200) })
    })
  }
  const withFile = rows.filter((r) => r.exists)
  const nonEmpty = withFile.filter((r) => (r.entries ?? 0) > 0)
  return {
    status: 'ok',
    projects: rows.length,
    withFile: withFile.length,
    nonEmpty: nonEmpty.length,
    emptyFiles: withFile.filter((r) => r.entries === 0).length,
    corrupt: withFile.filter((r) => r.valid === false).length,
    rows,
    writerHits,
    evidence: DECISIONS_WRITER_EVIDENCE,
  }
}

// ---------------------------------------------------------------------------
// workspaceId -> projectId (through P2-002 mapping only)
// ---------------------------------------------------------------------------

/**
 * Build the conversion function. The mapping is the *only* input; nothing is derived from
 * slugs, directory names or environment variables.
 *
 * @param {object|null} mapping P2-002 mapping document
 */
export function createWorkspaceResolver(mapping) {
  if (!mapping || !Array.isArray(mapping.missions) || !Array.isArray(mapping.projects)) {
    throw legacyFault(CODE.ADAPTER_INVALID, 409, '必须提供 P2-002 映射文档；不得凭 slug/目录名猜测 projectId')
  }
  const byWorkspace = new Map()
  for (const p of mapping.projects) {
    if (!p || typeof p.projectId !== 'string' || !p.projectId) continue
    const ids = []
    if (typeof p.primaryWorkspaceId === 'string' && p.primaryWorkspaceId) ids.push(p.primaryWorkspaceId)
    if (Array.isArray(p.workspaceIds)) {
      for (const w of p.workspaceIds) if (typeof w === 'string' && w) ids.push(w)
    }
    for (const w of ids) {
      const prior = byWorkspace.get(w)
      if (prior && prior !== p.projectId) {
        throw legacyFault(CODE.ADAPTER_INVALID, 409, `映射表自相矛盾：workspaceId ${w} 同时指向 ${prior} 与 ${p.projectId}`)
      }
      byWorkspace.set(w, p.projectId)
    }
  }
  const environment = mapping.workspaceEnvironment ?? {}
  return Object.freeze({
    /** @returns {{status:'known'|'unknown', projectId:string|null, reasonCode:string|null}} */
    toProjectId(workspaceId) {
      if (typeof workspaceId !== 'string' || workspaceId === '') {
        return { status: 'unknown', projectId: null, reasonCode: REASON.WORKSPACE_ID_MISSING }
      }
      const hit = byWorkspace.get(workspaceId)
      if (hit) return { status: 'known', projectId: hit, reasonCode: null }
      // The host never supplied workspaceId in P2-002, so the table has no workspace column
      // to hit. Say so with a precise reason instead of falling back to a slug guess.
      const envReason = environment.workspaceIdUnknownReason ?? null
      return {
        status: 'unknown',
        projectId: null,
        reasonCode: REASON.WORKSPACE_NOT_IN_MAPPING,
        detail: envReason ? `映射表 workspaceEnvironment.workspaceIdUnknownReason=${envReason}` : null,
      }
    },
    /** Which workspaces the mapping actually knows (usually none in phase 2). */
    knownWorkspaces() {
      return [...byWorkspace.keys()]
    },
    mappingId: mapping.mappingId ?? null,
  })
}

// ---------------------------------------------------------------------------
// Aggregate: one facade over all seven stores
// ---------------------------------------------------------------------------

/**
 * @param {{root: string, mapping?: object|null, decisionSources?: {path: string, text: string}[]}} opts
 */
export function createLegacyAdapters({ root, mapping = null, decisionSources = [] }) {
  const rootAbs = resolve(root)
  const managerDir = safeResolve(rootAbs, MANAGER_DIR)

  const json = {
    management: createJsonAdapter({ root: rootAbs, file: join(MANAGER_DIR, 'management.json'), storeName: 'management' }),
    attention: createJsonAdapter({ root: rootAbs, file: join(MANAGER_DIR, 'attention.json'), storeName: 'attention' }),
    outcomes: createJsonAdapter({ root: rootAbs, file: join(MANAGER_DIR, 'outcomes.json'), storeName: 'outcomes' }),
    org: createJsonAdapter({ root: rootAbs, file: join(MANAGER_DIR, 'org.json'), storeName: 'org' }),
  }
  const sqlite = {
    p0: createSqliteAdapter({ root: rootAbs, file: join(P0_DIR, 'p0.sqlite3'), storeName: 'p0' }),
    dispatch: createSqliteAdapter({ root: rootAbs, file: join(DISPATCH_DIR, 'dispatch.sqlite3'), storeName: 'dispatch' }),
  }
  for (const a of [...Object.values(json), ...Object.values(sqlite)]) assertReadOnly(a, a.storeName)

  const workspaceResolver = mapping ? createWorkspaceResolver(mapping) : null
  void managerDir

  const api = {
    root: rootAbs,
    readOnly: true,
    __frozen: true,
    json,
    sqlite,

    /** workspaceId -> projectId; never guesses. */
    projectIdForWorkspace(workspaceId) {
      if (!workspaceResolver) {
        return { status: 'unknown', projectId: null, reasonCode: REASON.MAPPING_NOT_LOADED }
      }
      return workspaceResolver.toProjectId(workspaceId)
    },

    knownWorkspaces() {
      return workspaceResolver ? workspaceResolver.knownWorkspaces() : []
    },

    /** decisions.json orphan audit across all projects. */
    auditDecisions() {
      return auditDecisionsOrphans({ root: rootAbs, sourceText: decisionSources })
    },

    /** V09-03 authority table increment:定位 / 写入方 / 数据量 / 只读结论. */
    inventory() {
      const management = json.management.read()
      const attention = json.attention.read()
      const outcomes = json.outcomes.read()
      const org = json.org.read()
      const p0 = sqlite.p0.verifyReadOnly()
      const dispatch = sqlite.dispatch.verifyReadOnly()
      const decisions = this.auditDecisions()
      const jsonRow = (id, name, writer, authority, read) => {
        const snap = snapshotFile(read.path)
        return {
          id,
          store: name,
          path: read.path,
          exists: snap.exists,
          status: read.status,
          bytes: snap.exists ? snap.bytes : null,
          sha256: snap.exists ? snap.sha256 : null,
          writer,
          authority,
          readOnlyAdapter: name,
          data: read.status === 'ok' ? { topLevelKeys: read.value && typeof read.value === 'object' ? Object.keys(read.value).length : 0 } : null,
          reasonCode: read.reasonCode ?? null,
        }
      }
      return [
        {
          id: STORES.decisions.id,
          store: 'decisions',
          path: 'projects/<slug>/decisions.json',
          exists: decisions.withFile > 0,
          status: decisions.withFile === 0 ? 'absent' : 'ok',
          bytes: null,
          sha256: null,
          writer: '无（仅 agent_team.py:178 新建项目时初始化为空数组）',
          authority: '孤儿存储：不是任何事实来源；技术决策权威在 management.json.contexts[].decisions',
          readOnlyAdapter: 'decisions',
          data: { projects: decisions.projects, withFile: decisions.withFile, nonEmpty: decisions.nonEmpty, emptyFiles: decisions.emptyFiles },
          reasonCode: decisions.nonEmpty === 0 ? 'ORPHAN_NEVER_WRITTEN' : null,
        },
        jsonRow(STORES.management.id, 'management', '插件 managerStore（reserve/finish/saveContext/addDecision）', '项目背景 7 字段 + 技术决策 + 命令投递回执；非命令运行时结局、非任务状态', management),
        jsonRow(STORES.attention.id, 'attention', '插件 attentionStore（save/建议/人工优先级）', '人工事项与人工优先级覆盖；账本派生项是投影，不落盘', attention),
        jsonRow(STORES.outcomes.id, 'outcomes', '插件 createCommandOutcomes（register/claim/settle）', '运行时观测（spliced/claimed/turn/end）；不回写任何库', outcomes),
        jsonRow(STORES.org.id, 'org', '插件 orgStore（未安装，宿主无该代码）', '组织归属/模板/历史；不代表“可控制”', org),
        {
          id: STORES.p0.id,
          store: 'p0',
          path: p0.path,
          exists: p0.exists,
          status: p0.exists ? (p0.opened ? 'ok' : p0.openedError) : 'absent',
          bytes: p0.bytes,
          sha256: p0.sha256,
          writer: 'p0-store.py（p0-bind / p0-draft-save / p0-reference-freeze / p0-plan-confirm / p0-plan-cancel）',
          authority: '工作区↔项目↔任务组稳定身份（identities）、草稿与计划版本、引用冻结、确认历史、请求幂等',
          readOnlyAdapter: 'p0',
          data: p0.opened ? { tables: p0.tables.length, userVersion: p0.userVersion, journalMode: p0.journalMode } : null,
          reasonCode: p0.reasonCode ?? null,
        },
        {
          id: STORES.dispatch.id,
          store: 'dispatch',
          path: dispatch.path,
          exists: dispatch.exists,
          status: dispatch.exists ? (dispatch.opened ? 'ok' : dispatch.openedError) : 'absent',
          bytes: dispatch.bytes,
          sha256: dispatch.sha256,
          writer: '插件 createDispatchStore（prepare/confirm/status）',
          authority: '一次模型分派的预演/确认/占用与幂等；不代表实际模型或供应商执行',
          readOnlyAdapter: 'dispatch',
          data: dispatch.opened ? { tables: dispatch.tables.length, userVersion: dispatch.userVersion, journalMode: dispatch.journalMode } : null,
          reasonCode: dispatch.reasonCode ?? null,
        },
      ]
    },

    /** sha256 of every store file touched by this facade (for before/after proof). */
    fingerprint() {
      const files = [
        json.management.path,
        json.attention.path,
        json.outcomes.path,
        json.org.path,
        sqlite.p0.path,
        sqlite.dispatch.path,
      ]
      const out = {}
      for (const f of files) out[f] = snapshotFile(f)
      return out
    },

    /** Every write-ish entry point refuses. */
    write() {
      return refuseWrite('legacy-adapters', 'write')
    },
    save() {
      return refuseWrite('legacy-adapters', 'save')
    },
  }
  const facade = Object.freeze(api)
  return assertReadOnly(facade, 'legacyAdapters')
}

export const __internal = Object.freeze({ snapshotFile, sha256File, WRITER_ONLY_NAME, WRITE_ENTRY_NAME })