import {DatabaseSync} from 'node:sqlite'
import {randomUUID, createHash} from 'node:crypto'
import {realpathSync, mkdirSync, lstatSync, existsSync} from 'node:fs'
import {join} from 'node:path'
import {canonicalize} from './p0-contract.js'
import {rootError} from './session-root-adapter.js'

export const rootFingerprint = value => createHash('sha256').update(canonicalize(value)).digest('hex')
const fail = (code, status = 409) => { throw rootError(code, status) }
const parse = row => row ? JSON.parse(row.value) : null

export function createSessionRootStore({root} = {}) {
  const directory = join(realpathSync(root), '.agent-team-session-roots')
  mkdirSync(directory, {recursive:true})
  if (lstatSync(directory).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
  const file = join(directory, 'roots.sqlite3')
  if (existsSync(file) && lstatSync(file).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
  const db = new DatabaseSync(file)
  try {
    db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE;')
    db.exec('BEGIN IMMEDIATE')
    const version = db.prepare('PRAGMA user_version').get().user_version
    if (![0,1].includes(version)) fail('SCHEMA_UNSUPPORTED', 503)
    if (!version && db.prepare("SELECT name FROM sqlite_master WHERE type='table'").get()) fail('SCHEMA_UNSUPPORTED', 503)
    db.exec(`CREATE TABLE IF NOT EXISTS operations (
      actor TEXT NOT NULL, operation_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
      state TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(actor,operation_id));
      CREATE TABLE IF NOT EXISTS bindings (
      binding_id TEXT PRIMARY KEY, slot TEXT NOT NULL, scope TEXT NOT NULL,
      session_id TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, value TEXT NOT NULL,
      UNIQUE(slot,scope)); PRAGMA user_version=1;`)
    db.exec('COMMIT')
  } catch (error) { try { db.exec('ROLLBACK') } catch {} db.close(); throw error }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try { const value = fn(); db.exec('COMMIT'); return value }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }
  const getOperation = (actor, id) => parse(db.prepare('SELECT value FROM operations WHERE actor=? AND operation_id=?').get(actor,id))
  const getBinding = id => parse(db.prepare('SELECT value FROM bindings WHERE binding_id=?').get(id))
  const bySession = id => parse(db.prepare('SELECT value FROM bindings WHERE session_id=?').get(id))
  function saveOperation(op) {
    // JSON version also supports pre-version records (version 0), without a schema migration.
    const value = {...op,version:(getOperation(op.actor,op.operationId)?.version ?? 0)+1}
    db.prepare('UPDATE operations SET state=?,value=? WHERE actor=? AND operation_id=?')
      .run(value.state, JSON.stringify(value), value.actor, value.operationId)
    return structuredClone(value)
  }
  function reserve({actor,operationId,fingerprint,...input}) {
    return transaction(() => {
      const previous = getOperation(actor, operationId)
      if (previous) {
        if (previous.fingerprint !== fingerprint) fail('IDEMPOTENCY_CONFLICT')
        return {operation:previous, created:false}
      }
      const operation = {...input,actor,operationId,fingerprint,state:'reserved',version:0,
        createdAt:new Date().toISOString(), updatedAt:new Date().toISOString()}
      db.prepare('INSERT INTO operations VALUES(?,?,?,?,?)').run(actor,operationId,fingerprint,'reserved',JSON.stringify(operation))
      return {operation,created:true}
    })
  }
  function checkAuthority(authority) {
    if (!authority) return
    const current = getBinding(authority.bindingId)
    if (!current || current.sessionId !== authority.sessionId || current.revision !== authority.revision
      || current.slot !== 'overall-commander') fail('MANAGEMENT_FORBIDDEN',403)
  }
  function claim(actor, id, authority = null) {
    return transaction(() => {
      const op = getOperation(actor,id)
      if (!op || op.state !== 'reserved') return false
      checkAuthority(authority)
      saveOperation({...op,state:'dispatching',updatedAt:new Date().toISOString()})
      return true
    })
  }
  function update(actor,id,patch,{expectedVersion} = {}) {
    return transaction(() => {
      const op = getOperation(actor,id)
      if (!op) fail('OPERATION_NOT_FOUND',404)
      // A read-only host observation is valid only for the version it inspected.
      if (expectedVersion !== undefined && (op.version ?? 0) !== expectedVersion) return op
      // A concurrent cold read cannot overwrite a committed positive receipt.
      if (op.state === 'created' && patch.state === 'unknown') return op
      return saveOperation({...op,...patch,actor,operationId:id,updatedAt:new Date().toISOString()})
    })
  }
  function bind(actor, id, input, authority = null) {
    return transaction(() => {
      const op = getOperation(actor,id)
      if (!op) fail('OPERATION_NOT_FOUND',404)
      if (op.binding) return {binding:op.binding,replayed:true}
      checkAuthority(authority)
      const scope = input.slot === 'overall-commander' ? '*' : input.workspaceId
      const previous = parse(db.prepare('SELECT value FROM bindings WHERE slot=? AND scope=?').get(input.slot,scope))
      if ((previous?.revision ?? 0) !== input.expectedRevision) fail('BINDING_STALE')
      const occupied = bySession(input.sessionId)
      if (occupied && occupied.bindingId !== previous?.bindingId) fail('SESSION_ALREADY_BOUND')
      const binding = {bindingId:previous?.bindingId ?? randomUUID(),workspaceId:input.workspaceId,
        slot:input.slot,role:input.slot,scope,sessionId:input.sessionId,
        revision:(previous?.revision ?? 0)+1,modelState:input.modelState,
        updatedAt:new Date().toISOString()}
      db.prepare(`INSERT INTO bindings VALUES(?,?,?,?,?,?) ON CONFLICT(binding_id)
        DO UPDATE SET session_id=excluded.session_id,revision=excluded.revision,value=excluded.value`)
        .run(binding.bindingId,binding.slot,scope,binding.sessionId,binding.revision,JSON.stringify(binding))
      saveOperation({...op,state:'created',sessionId:binding.sessionId,binding,updatedAt:new Date().toISOString()})
      return {binding,replayed:false}
    })
  }
  function modelStateFor(sessionId) {
    const rows = db.prepare("SELECT value FROM operations WHERE state!='rejected' ORDER BY rowid DESC").all()
    const op = rows.map(parse).find(op => op.action === 'ensure'
      && (op.input.mode === 'new' || op.state === 'created')
      && (op.sessionId === sessionId || op.requestedSessionId === sessionId))
    return op ? op.modelState ?? 'model-required' : 'ready'
  }
  const listBindings = () => db.prepare('SELECT value FROM bindings ORDER BY slot,scope').all().map(parse)
  return {file, reserve, claim, update, bind, getOperation, getBinding, bySession, modelStateFor, listBindings,
    close() { db.close() }}
}
