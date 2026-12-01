import { createRequire } from 'node:module'
import { pathToFileURL } from 'node:url'

// Shared SQLite connection helper for dsh-agent-team stores:
// - Lazily resolves `node:sqlite` once, reporting STORAGE_UNAVAILABLE (503) if the host
//   runs on a Node runtime without built-in SQLite.
// - Encodes read-only / rw file URIs with `pathToFileURL` so paths containing `#`, `?`,
//   `%`, or spaces never corrupt SQLite URI parsing.
// - Enforces a consistent PRAGMA template: `busy_timeout` first (so a subsequent journal
//   mode switch also waits instead of failing with SQLITE_BUSY), `synchronous=FULL`,
//   optional `foreign_keys=ON`, and the store's explicit `journal_mode`.

let cachedDatabaseSync
let loaded = false

export function loadDatabaseSync() {
  if (!loaded) {
    loaded = true
    try {
      ({ DatabaseSync: cachedDatabaseSync } = createRequire(import.meta.url)('node:sqlite'))
    } catch {
      cachedDatabaseSync = null
    }
  }
  return cachedDatabaseSync
}

export function requireDatabaseSync(message = '存储不可用：当前运行时缺少 node:sqlite') {
  const DatabaseSync = loadDatabaseSync()
  if (!DatabaseSync) {
    throw Object.assign(new Error(message), { code: 'STORAGE_UNAVAILABLE', status: 503 })
  }
  return DatabaseSync
}

export function isWindowsUncPath(absPath) {
  return /^(?:\\\\|\/\/)[^\\/]+[\\/][^\\/]+/.test(String(absPath ?? ''))
}

export function isWslUncPath(absPath) {
  return /^(?:\\\\|\/\/)(?:wsl\.localhost|wsl\$)[\\/]/i.test(String(absPath ?? ''))
}

export function toSqliteFileUri(absPath, params = {}) {
  const search = new URLSearchParams()
  for (const [key, value] of Object.entries(params)) {
    if (value !== undefined && value !== null) search.set(key, String(value))
  }
  const query = search.toString()
  if (isWindowsUncPath(absPath)) {
    // SQLite URI parser rejects non-empty authorities other than `localhost`
    // (e.g. `file://wsl.localhost/...` -> "invalid uri authority: wsl.localhost").
    // Emit `file://localhost//<server>/<share>/<path>` with per-segment encoding.
    const segments = String(absPath)
      .replace(/^[\\/]{2}/, '')
      .split(/[\\/]+/)
      .filter(Boolean)
      .map(encodeURIComponent)
    return `file://localhost//${segments.join('/')}${query ? `?${query}` : ''}`
  }
  const url = pathToFileURL(absPath)
  for (const [key, value] of search.entries()) url.searchParams.set(key, value)
  return url.href
}

export function closeSqliteQuietly(db) {
  if (!db) return
  try { db.close() } catch { /* already closed */ }
}

/**
 * Open an existing SQLite database strictly read-only.
 * Default `immutable: true` prevents SQLite from creating `-wal`/`-shm` shadow files on pure reads.
 */
export function openSqliteReadOnly(absPath, { immutable = true, unavailableMessage } = {}) {
  const DatabaseSync = requireDatabaseSync(unavailableMessage)
  const params = immutable
    ? { mode: 'ro', immutable: '1' }
    : isWslUncPath(absPath)
      ? { mode: 'ro', nolock: '1' }
      : { mode: 'ro' }
  const uri = toSqliteFileUri(absPath, params)
  const db = new DatabaseSync(uri)
  try {
    db.exec('PRAGMA query_only=ON;')
    return db
  } catch (error) {
    closeSqliteQuietly(db)
    throw error
  }
}

/**
 * Open a writable SQLite database with the project's standard concurrency & durability PRAGMAs.
 * Note: `journalMode` is explicit per store (`DELETE` for stores read via `immutable=1`,
 * `WAL` for stores that rely on WAL concurrency).
 */
export function openSqliteWritable(absPath, {
  busyTimeout = 5000,
  synchronous = 'FULL',
  journalMode = null,
  foreignKeys = false,
  unavailableMessage,
} = {}) {
  const DatabaseSync = requireDatabaseSync(unavailableMessage)
  const wslUnc = isWslUncPath(absPath)
  // WSL2 9P UNC paths (`\\wsl.localhost\...` / `\\wsl$\...`) do not support Windows
  // byte-range LockFileEx or WAL shared-memory mmap, which otherwise fail with
  // SQLITE_BUSY ("database is locked") and leave 0-byte files. Open via URI with
  // `nolock=1` and downgrade WAL to DELETE on WSL UNC.
  const target = wslUnc ? toSqliteFileUri(absPath, { mode: 'rwc', nolock: '1' }) : absPath
  const effectiveJournalMode = wslUnc && typeof journalMode === 'string' && journalMode.toUpperCase() === 'WAL'
    ? 'DELETE'
    : journalMode
  const db = new DatabaseSync(target)
  try {
    const pragmas = [
      `PRAGMA busy_timeout=${Math.max(0, Math.trunc(busyTimeout))};`,
      `PRAGMA synchronous=${synchronous};`,
    ]
    if (effectiveJournalMode) pragmas.push(`PRAGMA journal_mode=${effectiveJournalMode};`)
    if (foreignKeys) pragmas.push('PRAGMA foreign_keys=ON;')
    db.exec(pragmas.join(' '))
    return db
  } catch (error) {
    closeSqliteQuietly(db)
    throw error
  }
}
