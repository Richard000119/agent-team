// Probe: does node:sqlite support a read-only / immutable open, and does
// `mode=ro` refuse to create a missing file? This determines which fix B
// variant is implementable.
const { DatabaseSync } = require('node:sqlite')
const fs = require('fs')
const os = require('os')
const path = require('path')

const tmp = fs.mkdtempSync(path.join(os.tmpdir(), 'p4-roprobe-'))
const missing = path.join(tmp, 'missing.sqlite3')
const existing = path.join(tmp, 'existing.sqlite3')

function attempt(label, fn) {
  try { const r = fn(); console.log(label, '=> OK', r) }
  catch (e) { console.log(label, '=> ERR', e.code || e.name, e.message.slice(0, 160)) }
}

// 1) readOnly option
attempt('new DatabaseSync(missing, {readOnly:true})', () => {
  const db = new DatabaseSync(missing, { readOnly: true })
  const r = 'opened, fileExists=' + fs.existsSync(missing)
  db.close()
  return r
})

// 2) file: URI with mode=ro
attempt("new DatabaseSync('file:...?mode=ro') on missing", () => {
  const uri = 'file:' + missing.replace(/\\/g, '/') + '?mode=ro'
  const db = new DatabaseSync(uri)
  const r = 'opened, fileExists=' + fs.existsSync(missing)
  db.close()
  return r
})

// 3) file: URI with mode=ro&immutable=1 on missing
attempt("new DatabaseSync('file:...?mode=ro&immutable=1') on missing", () => {
  const uri = 'file:' + missing.replace(/\\/g, '/') + '?mode=ro&immutable=1'
  const db = new DatabaseSync(uri)
  const r = 'opened, fileExists=' + fs.existsSync(missing)
  db.close()
  return r
})

// 4) create an existing db, then open it read-only and try to write
fs.writeFileSync(existing, '')
{
  const w = new DatabaseSync(existing)
  w.exec('CREATE TABLE IF NOT EXISTS t(a)')
  w.close()
}
attempt('existing: open mode=ro then INSERT', () => {
  const uri = 'file:' + existing.replace(/\\/g, '/') + '?mode=ro'
  const db = new DatabaseSync(uri)
  try {
    db.exec('INSERT INTO t(a) VALUES (1)')
    return 'WRITE SUCCEEDED (not read-only!)'
  } catch (e) {
    const msg = 'write refused: ' + (e.code || e.name) + ' ' + e.message.slice(0, 120)
    db.close()
    return msg
  }
})

console.log('tmp =', tmp)
console.log('files =', JSON.stringify(fs.readdirSync(tmp)))
