import test from 'node:test'
import assert from 'node:assert/strict'
import {DatabaseSync} from 'node:sqlite'
import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
import {createCommandMessageStore} from '../src/command-message-store.js'

test('corrupt SQLite constructor preserves bytes and releases its handle before process exit', () => {
  const root = mkdtempSync(join(tmpdir(), 'message-corrupt-constructor-'))
  try {
    const code = `
      import assert from 'node:assert/strict';
      import {mkdirSync,writeFileSync,readFileSync,unlinkSync} from 'node:fs';
      import {join} from 'node:path';
      import {createCommandMessageStore} from ${JSON.stringify(new URL('../src/command-message-store.js', import.meta.url).href)};
      const directory=join(process.argv[1],'.agent-team-command-messages');mkdirSync(directory);
      const file=join(directory,'messages.sqlite3');const original=Buffer.from('invalid sqlite bytes\\x00keep me unchanged');writeFileSync(file,original);
      let caught;try{createCommandMessageStore({root:process.argv[1]})}catch(error){caught=error}
      assert.equal(caught?.code,'ERR_SQLITE_ERROR');
      assert.deepEqual(readFileSync(file),original,'constructor must preserve corrupt DB bytes');
      // Deleting this disposable fixture while the child is still alive detects
      // the Windows EBUSY leak. Production never deletes/recreates a user DB.
      unlinkSync(file);console.log('original ERR_SQLITE_ERROR; bytes preserved; handle released before child exit');
    `
    const result = spawnSync(process.execPath, ['--input-type=module', '-e', code, root], {encoding: 'utf8', timeout: 10000})
    assert.equal(result.error, undefined)
    assert.equal(result.status, 0, result.stdout + result.stderr)
    assert.match(result.stdout, /handle released before child exit/)
  } finally { rmSync(root, {recursive: true, force: true}) }
})

for (const [stage, operation, pattern] of [
  ['early PRAGMA', 'exec', 'PRAGMA busy_timeout'],
  ['BEGIN before transaction', 'exec', 'BEGIN IMMEDIATE'],
  ['schema version read', 'prepare', 'PRAGMA user_version'],
  ['schema write', 'exec', 'CREATE TABLE IF NOT EXISTS messages('],
  ['legacy audit prepare', 'prepare', "SELECT * FROM messages WHERE delivery_status='failed'"],
  ['post-commit message statement prepare', 'prepare', 'SELECT * FROM messages WHERE message_id=?'],
]) test(`${stage} failure closes exactly once and rethrows the original exception`, () => {
  const root = mkdtempSync(join(tmpdir(), 'message-constructor-fault-'))
  const original = new Error(`fault: ${stage}`)
  const exec = DatabaseSync.prototype.exec, prepare = DatabaseSync.prototype.prepare, close = DatabaseSync.prototype.close
  let closeCount = 0
  try {
    DatabaseSync.prototype[operation] = function(sql, ...args) {
      if (sql.startsWith(pattern)) throw original
      return (operation === 'exec' ? exec : prepare).call(this, sql, ...args)
    }
    DatabaseSync.prototype.close = function(...args) { closeCount++; return close.apply(this, args) }
    assert.throws(() => createCommandMessageStore({root}), error => error === original)
    assert.equal(closeCount, 1)
  } finally {
    DatabaseSync.prototype.exec = exec; DatabaseSync.prototype.prepare = prepare; DatabaseSync.prototype.close = close
    rmSync(root, {recursive: true, force: true})
  }
})

test('rollback error does not mask construction failure or prevent close', () => {
  const root = mkdtempSync(join(tmpdir(), 'message-constructor-rollback-'))
  const original = new Error('primary failure'), rollback = new Error('rollback also failed')
  const exec = DatabaseSync.prototype.exec, close = DatabaseSync.prototype.close
  let closeCount = 0
  try {
    DatabaseSync.prototype.exec = function(sql, ...args) {
      if (sql.startsWith('CREATE TABLE')) throw original
      if (sql === 'ROLLBACK') throw rollback
      return exec.call(this, sql, ...args)
    }
    DatabaseSync.prototype.close = function(...args) { closeCount++; return close.apply(this, args) }
    assert.throws(() => createCommandMessageStore({root}), error => error === original)
    assert.equal(closeCount, 1)
  } finally { DatabaseSync.prototype.exec = exec; DatabaseSync.prototype.close = close; rmSync(root, {recursive: true, force: true}) }
})
