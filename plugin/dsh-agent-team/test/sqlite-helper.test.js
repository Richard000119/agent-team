import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, mkdirSync, rmSync, existsSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import {
  closeSqliteQuietly,
  isWindowsUncPath,
  isWslUncPath,
  openSqliteReadOnly,
  openSqliteWritable,
  toSqliteFileUri,
} from '../src/sqlite-helper.js'

test('toSqliteFileUri percent-encodes #, ?, % and spaces so SQLite URI parsing never breaks', () => {
  const dir = join(tmpdir(), 'team #1 %20 dir')
  const uri = toSqliteFileUri(join(dir, 'store.sqlite3'), { mode: 'ro', immutable: '1' })
  assert.match(uri, /^file:/)
  assert.ok(uri.includes('%231'), 'hash must be percent-encoded')
  assert.ok(uri.includes('%2520'), 'percent must be percent-encoded')
  assert.ok(uri.includes('mode=ro'))
  assert.ok(uri.includes('immutable=1'))
})

test('openSqliteWritable enforces PRAGMA template and openSqliteReadOnly opens paths with # and % without creating WAL shadows', t => {
  const root = mkdtempSync(join(tmpdir(), 'sqlite-helper-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const weirdDir = join(root, 'proj #1 %demo')
  mkdirSync(weirdDir, { recursive: true })
  const file = join(weirdDir, 'state.sqlite3')

  const rw = openSqliteWritable(file, { journalMode: 'DELETE', foreignKeys: true })
  try {
    assert.ok(Object.values(rw.prepare('PRAGMA busy_timeout').get())[0] >= 5000)
    assert.equal(Object.values(rw.prepare('PRAGMA synchronous').get())[0], 2)
    assert.equal(String(Object.values(rw.prepare('PRAGMA journal_mode').get())[0]).toLowerCase(), 'delete')
    assert.equal(Object.values(rw.prepare('PRAGMA foreign_keys').get())[0], 1)
    rw.exec("CREATE TABLE items(k TEXT PRIMARY KEY, v TEXT); INSERT INTO items VALUES('a', '1')")
  } finally {
    closeSqliteQuietly(rw)
  }

  const ro = openSqliteReadOnly(file)
  try {
    assert.equal(Object.values(ro.prepare('PRAGMA query_only').get())[0], 1)
    assert.equal(ro.prepare("SELECT v FROM items WHERE k='a'").get().v, '1')
    assert.throws(() => ro.exec("INSERT INTO items VALUES('b', '2')"))
  } finally {
    closeSqliteQuietly(ro)
  }
  assert.equal(existsSync(`${file}-wal`), false)
  assert.equal(existsSync(`${file}-shm`), false)
})

test('closeSqliteQuietly is idempotent and safe on null or already-closed handles', t => {
  const root = mkdtempSync(join(tmpdir(), 'sqlite-close-'))
  t.after(() => rmSync(root, { recursive: true, force: true }))
  const db = openSqliteWritable(join(root, 'c.sqlite3'))
  closeSqliteQuietly(null)
  closeSqliteQuietly(db)
  closeSqliteQuietly(db)
})

test('toSqliteFileUri formats Windows/WSL UNC paths with localhost authority so SQLite never rejects wsl.localhost', () => {
  const unc = '\\\\wsl.localhost\\Ubuntu\\home\\administrator\\projects\\Qwork #1\\dispatch.sqlite3'
  assert.equal(isWindowsUncPath(unc), true)
  assert.equal(isWslUncPath(unc), true)
  assert.equal(isWindowsUncPath('\\\\fileserver\\share\\db.sqlite3'), true)
  assert.equal(isWslUncPath('\\\\fileserver\\share\\db.sqlite3'), false)
  assert.equal(isWindowsUncPath('C:\\Users\\demo\\db.sqlite3'), false)

  const uri = toSqliteFileUri(unc, { mode: 'ro', immutable: '1' })
  assert.equal(
    uri,
    'file://localhost//wsl.localhost/Ubuntu/home/administrator/projects/Qwork%20%231/dispatch.sqlite3?mode=ro&immutable=1',
  )
})
