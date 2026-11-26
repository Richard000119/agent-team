import test from 'node:test'
import assert from 'node:assert/strict'
import { DatabaseSync } from 'node:sqlite'
import { spawnSync } from 'node:child_process'
import { existsSync, mkdtempSync, mkdirSync, readFileSync, rmSync, symlinkSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { withIdentityCommitLock, IDENTITY_COMMIT_LOCK_DIRECTORY } from '../src/identity-commit-lock.js'

function fixture(t, { wal = false } = {}) {
  const root = mkdtempSync(join(tmpdir(), 'identity-lock-'))
  const folder = join(root, '.agent-team-workbench-p0')
  mkdirSync(folder)
  const file = join(folder, 'p0.sqlite3')
  const db = new DatabaseSync(file)
  if (wal) db.exec('PRAGMA journal_mode=WAL; PRAGMA wal_autocheckpoint=0;')
  db.exec('CREATE TABLE sample(value TEXT); INSERT INTO sample VALUES (\'initial\')')
  t.after(() => {
    if (db.isOpen) db.close()
    assert.ok(resolve(root).startsWith(resolve(tmpdir()) + (process.platform === 'win32' ? '\\' : '/')))
    rmSync(root, { recursive: true, force: true })
  })
  return { root, file, db }
}

function writer(file) {
  const result = spawnSync(process.execPath, ['--input-type=module', '-e', `
    import {DatabaseSync} from 'node:sqlite';
    const db = new DatabaseSync(process.argv[1]);
    try { db.exec("PRAGMA busy_timeout=0; BEGIN IMMEDIATE; INSERT INTO sample VALUES ('writer'); COMMIT"); process.stdout.write('written') }
    catch (error) { process.stdout.write(error.message); process.exitCode=19 }
    finally { db.close() }
  `, file], { encoding: 'utf8', timeout: 10000 })
  assert.ifError(result.error)
  return result
}

test('real SQLite BEGIN IMMEDIATE rejects a subprocess writer until callback completes', async t => {
  const { root, file } = fixture(t)
  await withIdentityCommitLock(root, async ({ readSql, p0DbPath }) => {
    assert.equal(p0DbPath, file)
    assert.deepEqual(readSql('SELECT value FROM sample'), [{ value: 'initial' }])
    const attempted = writer(file)
    assert.equal(attempted.status, 19, attempted.stderr)
    assert.match(attempted.stdout, /locked|busy/i)
    await Promise.resolve()
  })
  assert.equal(writer(file).status, 0)
  assert.equal(existsSync(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)), false)
})

test('reader sees committed WAL, not immutable main-file snapshot; reader cannot mutate', async t => {
  const { root, db } = fixture(t, { wal: true })
  db.exec("INSERT INTO sample VALUES ('wal-commit')")
  let retained
  await withIdentityCommitLock(root, ({ readSql }) => {
    retained = readSql
    assert.deepEqual(readSql('SELECT value FROM sample WHERE value = ?', ['wal-commit']), [{ value: 'wal-commit' }])
    assert.throws(() => readSql("DELETE FROM sample"), { code: 'P0_AUTHORITY_READ_ONLY' })
    assert.throws(() => readSql("WITH x AS (SELECT 1) DELETE FROM sample"), /readonly/i)
  })
  assert.throws(() => retained('SELECT 1'), { code: 'P0_AUTHORITY_LOCK_RELEASED' })
})

test('callback rejection releases both owned locks and permits retry', async t => {
  const { root, file } = fixture(t)
  const sentinel = new Error('cancelled')
  await assert.rejects(withIdentityCommitLock(root, async () => { throw sentinel }), error => error === sentinel)
  assert.equal(writer(file).status, 0)
  await withIdentityCommitLock(root, () => {})
})

test('same-root instances exclude each other; unknown stale lock is never cleaned', async t => {
  const { root } = fixture(t)
  await withIdentityCommitLock(root, async () => {
    const independent = await import(`../src/identity-commit-lock.js?instance=${Date.now()}`)
    await assert.rejects(independent.withIdentityCommitLock(root, () => assert.fail('overlap')), { code: 'IDENTITY_COMMIT_LOCKED' })
  })
  const lockPath = join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)
  mkdirSync(lockPath)
  writeFileSync(join(lockPath, 'owner'), 'unknown owner')
  await assert.rejects(withIdentityCommitLock(root, () => assert.fail('stale acquired')), { code: 'IDENTITY_COMMIT_LOCKED' })
  assert.equal(readFileSync(join(lockPath, 'owner'), 'utf8'), 'unknown owner')
})

test('absent p0 is never created, including absent storage directory', async t => {
  const root = mkdtempSync(join(tmpdir(), 'identity-lock-absent-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  await withIdentityCommitLock(root, ({ p0DbPath, readSql }) => {
    assert.equal(existsSync(p0DbPath), false)
    assert.throws(() => readSql('SELECT 1'), { code: 'P0_AUTHORITY_ABSENT' })
  })
  assert.deepEqual((await import('node:fs')).readdirSync(root), [])
})

test('invalid database and invalid path fail closed without callback and release file lock', async t => {
  const { root, file, db } = fixture(t)
  db.close()
  // Fixture cleanup checks isOpen before closing an already-closed handle.
  writeFileSync(file, 'not sqlite')
  await assert.rejects(withIdentityCommitLock(root, () => assert.fail('invalid database')), { code: 'P0_AUTHORITY_LOCK_UNAVAILABLE' })
  assert.equal(existsSync(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)), false)
  await assert.rejects(withIdentityCommitLock(file, () => assert.fail('invalid root')), { code: 'IDENTITY_COMMIT_PATH_INVALID' })
})

test('symlink root and symlink p0 path fail closed', async t => {
  const { root, file } = fixture(t)
  const alias = `${root}-alias`
  try { symlinkSync(root, alias, process.platform === 'win32' ? 'junction' : 'dir') } catch (error) {
    if (error.code === 'EPERM') { t.skip('symlink privilege unavailable'); return }
    throw error
  }
  t.after(() => rmSync(alias, { recursive: true, force: true }))
  await assert.rejects(withIdentityCommitLock(alias, () => assert.fail('linked root')), { code: 'IDENTITY_COMMIT_PATH_INVALID' })
  const other = mkdtempSync(join(tmpdir(), 'identity-lock-linked-'))
  t.after(() => rmSync(other, { recursive: true, force: true }))
  symlinkSync(resolve(root, '.agent-team-workbench-p0'), join(other, '.agent-team-workbench-p0'), process.platform === 'win32' ? 'junction' : 'dir')
  assert.ok(existsSync(file))
  await assert.rejects(withIdentityCommitLock(other, () => assert.fail('linked storage')), { code: 'IDENTITY_COMMIT_PATH_INVALID' })
})

test('an existing SQLite writer makes acquisition fail closed, without running callback', async t => {
  const { root, db } = fixture(t)
  db.exec('BEGIN IMMEDIATE')
  try {
    await assert.rejects(withIdentityCommitLock(root, () => assert.fail('busy acquired')), { code: 'P0_AUTHORITY_LOCK_UNAVAILABLE' })
    assert.equal(existsSync(join(root, IDENTITY_COMMIT_LOCK_DIRECTORY)), false)
  } finally { db.exec('ROLLBACK') }
})
