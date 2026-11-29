// batch-store must use the same SQLite template as the other stores:
// busy_timeout (wait for a competing writer instead of SQLITE_BUSY) + synchronous=FULL.
import { test } from 'node:test'
import assert from 'node:assert/strict'
import { mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { createBatchStore } from '../src/batch-store.js'

test('batch store connection carries busy_timeout, synchronous=FULL, WAL and foreign keys', t => {
  const dir = mkdtempSync(join(tmpdir(), 'batch-pragma-'))
  const store = createBatchStore({ file: join(dir, 'batch.sqlite3') })
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  const db = store.open()
  assert.ok(Object.values(db.prepare('PRAGMA busy_timeout').get())[0] >= 5000)
  assert.equal(Object.values(db.prepare('PRAGMA synchronous').get())[0], 2, 'synchronous=FULL')
  assert.equal(String(Object.values(db.prepare('PRAGMA journal_mode').get())[0]).toLowerCase(), 'wal')
  assert.equal(Object.values(db.prepare('PRAGMA foreign_keys').get())[0], 1)
})

test('a write waits for another process holding the write lock instead of SQLITE_BUSY', async t => {
  const dir = mkdtempSync(join(tmpdir(), 'batch-busy-'))
  const file = join(dir, 'batch.sqlite3')
  const store = createBatchStore({ file })
  t.after(() => { store.close(); rmSync(dir, { recursive: true, force: true }) })
  store.open()
  const holder = `
    const { DatabaseSync } = require('node:sqlite')
    const db = new DatabaseSync(${JSON.stringify(file)})
    db.exec('BEGIN IMMEDIATE')
    process.stdout.write('locked\\n')
    Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 400)
    db.exec('COMMIT'); db.close()
  `
  const child = spawn(process.execPath, ['-e', holder], { stdio: ['ignore', 'pipe', 'inherit'] })
  await new Promise((resolve, reject) => {
    child.stdout.on('data', chunk => { if (String(chunk).includes('locked')) resolve() })
    child.on('exit', code => reject(new Error('holder exited early: ' + code)))
  })
  const exited = new Promise(resolve => child.on('exit', resolve))
  // Without busy_timeout this throws "database is locked" immediately.
  store.tx(handle => handle.prepare('INSERT OR REPLACE INTO meta(key,value) VALUES(?,?)').run('busyProbe', '1'))
  assert.equal(store.open().prepare('SELECT value FROM meta WHERE key=?').get('busyProbe').value, '1')
  await exited
})
