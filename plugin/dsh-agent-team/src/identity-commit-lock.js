import { DatabaseSync } from 'node:sqlite'
import { randomUUID } from 'node:crypto'
import { lstatSync, mkdirSync, readFileSync, realpathSync, rmdirSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, parse, resolve, relative, sep } from 'node:path'
import { isWslUncPath, toSqliteFileUri } from './sqlite-helper.js'

export const IDENTITY_COMMIT_LOCK_DIRECTORY = '.agent-team-identity-commit.lock'
const fault = (code, message, cause) => Object.assign(new Error(message, { cause }), { code, status: 409 })
const sameFile = (a, b) => a.dev === b.dev && a.ino === b.ino

// Check each component, including ancestors of root. Never follow a junction or
// symlink into another authority. Permission/IO errors are never "absent".
function inspectPath(path, { optional = false, directory = false } = {}) {
  const absolute = resolve(path)
  const base = parse(absolute).root
  let current = base
  let result
  for (const part of [null, ...relative(base, absolute).split(sep).filter(Boolean)]) {
    if (part !== null) current = join(current, part)
    try { result = lstatSync(current) } catch (error) {
      if (optional && error.code === 'ENOENT') return null
      throw fault('IDENTITY_COMMIT_PATH_INVALID', `Cannot inspect identity commit path: ${current}`, error)
    }
    if (result.isSymbolicLink() || (current !== absolute && !result.isDirectory())) {
      throw fault('IDENTITY_COMMIT_PATH_INVALID', `Identity commit path contains a link or invalid parent: ${current}`)
    }
  }
  if (directory ? !result.isDirectory() : !result.isFile()) {
    throw fault('IDENTITY_COMMIT_PATH_INVALID', `Unexpected identity commit path type: ${absolute}`)
  }
  return result
}

/**
 * Write actions only: serializes module writers to one root, then reserves the
 * EXISTING p0 database's SQLite writer slot. Await callback({readSql,p0DbPath})
 * while both locks are held. readSql sees WAL through the reserved connection;
 * it never uses immutable=1. Do not nest this function for the same root.
 *
 * This is coordination, not a hostile-filesystem security boundary. A process
 * replacing paths concurrently can still race native SQLite pathname opening.
 * Unknown/stale root locks require operator investigation, never auto-removal.
 */
export async function withIdentityCommitLock(root, callback) {
  if (typeof root !== 'string' || !root.trim() || typeof callback !== 'function') {
    throw fault('IDENTITY_COMMIT_INPUT_INVALID', 'A root directory and callback are required')
  }
  const rootPath = resolve(root)
  inspectPath(rootPath, { directory: true })
  if (realpathSync(rootPath).toLowerCase() !== rootPath.toLowerCase()) {
    throw fault('IDENTITY_COMMIT_PATH_INVALID', 'Identity root must be canonical')
  }
  const lockPath = join(rootPath, IDENTITY_COMMIT_LOCK_DIRECTORY)
  let lockStat
  try { mkdirSync(lockPath); lockStat = lstatSync(lockPath) } catch (error) {
    throw fault(error.code === 'EEXIST' ? 'IDENTITY_COMMIT_LOCKED' : 'IDENTITY_COMMIT_LOCK_FAILED', 'Identity root commit lock unavailable', error)
  }
  const ownerPath = join(lockPath, 'owner')
  const token = randomUUID()
  let ownerWritten = false
  let db = null
  let transaction = false
  let active = false
  let failure = null
  try {
    writeFileSync(ownerPath, token, { flag: 'wx', mode: 0o600 })
    ownerWritten = true
    const p0DbPath = join(rootPath, '.agent-team-workbench-p0', 'p0.sqlite3')
    const before = inspectPath(p0DbPath, { optional: true })
    let readSql
    if (before) {
      if (before.nlink > 1) throw fault('IDENTITY_COMMIT_PATH_INVALID', 'p0 authority must not be hard-linked')
      for (const suffix of ['-wal', '-shm', '-journal']) inspectPath(`${p0DbPath}${suffix}`, { optional: true })
      // URI mode=rw is essential: DatabaseSync(path) would CREATE on a race.
      const uri = toSqliteFileUri(p0DbPath, isWslUncPath(p0DbPath) ? { mode: 'rw', nolock: '1' } : { mode: 'rw' })
      try {
        db = new DatabaseSync(uri)
        db.exec('PRAGMA busy_timeout=0; BEGIN IMMEDIATE;')
        transaction = true
        db.exec('PRAGMA query_only=ON;')
      } catch (error) {
        throw fault('P0_AUTHORITY_LOCK_UNAVAILABLE', 'Cannot reserve existing p0 SQLite authority', error)
      }
      const after = inspectPath(p0DbPath)
      if (!sameFile(before, after)) throw fault('P0_AUTHORITY_CHANGED', 'p0 file changed while obtaining SQLite lock')
      active = true
      readSql = (sql, params = []) => {
        if (!active) throw fault('P0_AUTHORITY_LOCK_RELEASED', 'p0 reader used outside commit lock')
        if (typeof sql !== 'string' || !/^\s*(SELECT|WITH)\b/i.test(sql)) {
          throw fault('P0_AUTHORITY_READ_ONLY', 'Commit reader accepts SELECT queries only')
        }
        return db.prepare(sql).all(...params).map(row => ({ ...row }))
      }
    } else {
      readSql = () => { throw fault('P0_AUTHORITY_ABSENT', 'p0 did not exist when commit lock was acquired') }
    }
    return await callback({ readSql, p0DbPath })
  } catch (error) {
    failure = error
    throw error
  } finally {
    active = false
    let cleanupError
    try { if (transaction) db.exec('ROLLBACK') } catch (error) { cleanupError = error }
    try { if (db) db.close() } catch (error) { cleanupError ??= error }
    try {
      const current = inspectPath(lockPath, { directory: true })
      if (!sameFile(lockStat, current)) throw fault('IDENTITY_COMMIT_LOCK_OWNERSHIP_LOST', 'Commit lock was replaced; refusing cleanup')
      if (ownerWritten) {
        inspectPath(ownerPath)
        if (readFileSync(ownerPath, 'utf8') !== token) throw fault('IDENTITY_COMMIT_LOCK_OWNERSHIP_LOST', 'Commit lock owner changed; refusing cleanup')
        unlinkSync(ownerPath)
      }
      rmdirSync(lockPath)
    } catch (error) { cleanupError ??= error }
    if (cleanupError && !failure) throw fault('IDENTITY_COMMIT_RELEASE_FAILED', 'Failed to release owned identity commit lock', cleanupError)
  }
}
