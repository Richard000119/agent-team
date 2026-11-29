import {randomUUID, createHash} from 'node:crypto'
import {realpathSync, mkdirSync, lstatSync, existsSync} from 'node:fs'
import {join} from 'node:path'
import {canonicalize} from './p0-contract.js'
import {rootError} from './session-root-adapter.js'
import {openSqliteReadOnly, openSqliteWritable} from './sqlite-helper.js'

export const rootFingerprint = value => createHash('sha256').update(canonicalize(value)).digest('hex')
const fail = (code, status = 409) => { throw rootError(code, status) }
const parse = row => row ? JSON.parse(row.value) : null
const readOnlyRefused = () => fail('STORAGE_UNAVAILABLE', 503)

// WB-NEXT-005 (c1 §2.6): `readOnly:true` opens the EXISTING database through a
// read-only URI (mode=ro&immutable=1, no WAL shadow files) and NEVER mkdirs or
// creates the file. A missing file returns an empty view + reason instead of
// materialising storage on a pure read. Write entry points refuse on a
// read-only handle; the writable open stays the only path that creates files.
export function createSessionRootStore({root, readOnly = false} = {}) {
  const directory = join(realpathSync(root), '.agent-team-session-roots')
  const file = join(directory, 'roots.sqlite3')
  if (readOnly) {
    if (existsSync(directory) && lstatSync(directory).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
    if (!existsSync(file)) return {
      file, readOnly: true, absent: true, reason: 'STORE_ABSENT',
      reserve: readOnlyRefused, claim: readOnlyRefused, update: readOnlyRefused, bind: readOnlyRefused, unbind: readOnlyRefused,
      getOperation: () => null, getBinding: () => null, bySession: () => null,
      modelStateFor: () => 'model-required', slotRevisions: workspaceId => ({'overall-commander:*':0,...(workspaceId ? {[`project-commander:${workspaceId}`]:0} : {})}), listBindings: () => [], close() {},
    }
  } else {
    mkdirSync(directory, {recursive:true})
    if (lstatSync(directory).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
    if (existsSync(file) && lstatSync(file).isSymbolicLink()) fail('PATH_FORBIDDEN', 403)
  }
  const db = readOnly ? openSqliteReadOnly(file) : openSqliteWritable(file, {journalMode: 'DELETE'})
  try {
    if (readOnly) {
      const version = db.prepare('PRAGMA user_version').get().user_version
      if (![0,1,2].includes(version)) fail('SCHEMA_UNSUPPORTED', 503)
      if (!version && db.prepare("SELECT name FROM sqlite_master WHERE type='table'").get()) fail('SCHEMA_UNSUPPORTED', 503)
    } else {
    db.exec('BEGIN IMMEDIATE')
    const version = db.prepare('PRAGMA user_version').get().user_version
    if (![0,1,2].includes(version)) fail('SCHEMA_UNSUPPORTED', 503)
    if (!version && db.prepare("SELECT name FROM sqlite_master WHERE type='table'").get()) fail('SCHEMA_UNSUPPORTED', 503)
    db.exec(`CREATE TABLE IF NOT EXISTS operations (
      actor TEXT NOT NULL, operation_id TEXT NOT NULL, fingerprint TEXT NOT NULL,
      state TEXT NOT NULL, value TEXT NOT NULL, PRIMARY KEY(actor,operation_id));
      CREATE TABLE IF NOT EXISTS bindings (
      binding_id TEXT PRIMARY KEY, slot TEXT NOT NULL, scope TEXT NOT NULL,
      session_id TEXT NOT NULL UNIQUE, revision INTEGER NOT NULL, value TEXT NOT NULL,
      UNIQUE(slot,scope));
      CREATE TABLE IF NOT EXISTS slot_revisions (
      slot TEXT NOT NULL, scope TEXT NOT NULL, revision INTEGER NOT NULL,
      PRIMARY KEY(slot,scope));
      INSERT INTO slot_revisions SELECT slot,scope,revision FROM bindings WHERE 1
      ON CONFLICT(slot,scope) DO UPDATE SET revision=MAX(slot_revisions.revision,excluded.revision);
      PRAGMA user_version=2;`)
    db.exec('COMMIT')
    }
  } catch (error) { try { db.exec('ROLLBACK') } catch {} db.close(); throw error }
  function transaction(fn) {
    db.exec('BEGIN IMMEDIATE')
    try { const value = fn(); db.exec('COMMIT'); return value }
    catch (error) { db.exec('ROLLBACK'); throw error }
  }
  const getOperation = (actor, id) => parse(db.prepare('SELECT value FROM operations WHERE actor=? AND operation_id=?').get(actor,id))
  // The operator console has to settle operations another actor reserved (org-* belongs to
  // `org-owner`), so it needs a lookup that is not scoped to one actor. Session identities
  // keep using getOperation and never reach across actors.
  const findOperation = id => parse(db.prepare('SELECT value FROM operations WHERE operation_id=? ORDER BY rowid DESC LIMIT 1').get(id))
  const getBinding = id => parse(db.prepare('SELECT value FROM bindings WHERE binding_id=?').get(id))
  const bySession = id => parse(db.prepare('SELECT value FROM bindings WHERE session_id=?').get(id))
  const hasRevisions = !!db.prepare("SELECT name FROM sqlite_master WHERE type='table' AND name='slot_revisions'").get()
  const slotRevision = (slot,scope) => (hasRevisions
    ? db.prepare('SELECT revision FROM slot_revisions WHERE slot=? AND scope=?').get(slot,scope)?.revision
    : db.prepare('SELECT revision FROM bindings WHERE slot=? AND scope=?').get(slot,scope)?.revision) ?? 0
  const saveRevision = (slot,scope,revision) => db.prepare('INSERT INTO slot_revisions VALUES(?,?,?) ON CONFLICT(slot,scope) DO UPDATE SET revision=excluded.revision').run(slot,scope,revision)
  function saveOperation(op) {
    // JSON version also supports pre-version records (version 0), without a schema migration.
    const value = {...op,version:(getOperation(op.actor,op.operationId)?.version ?? 0)+1}
    db.prepare('UPDATE operations SET state=?,value=? WHERE actor=? AND operation_id=?')
      .run(value.state, JSON.stringify(value), value.actor, value.operationId)
    return structuredClone(value)
  }
  function reserve({actor,operationId,fingerprint,...input}) {
    if (readOnly) readOnlyRefused()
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
  const ROLE_SLOT = /^role:[\p{L}\p{N}][\p{L}\p{N}_-]{0,39}$/u
  // The store is the last line of defence: the service already decided who may write, and
  // the store re-checks the SAME rule against the committed binding. A project commander
  // may write role identity inside its own workspace only; commander slots stay global.
  function checkAuthority(authority, input) {
    if (!authority) return
    const current = getBinding(authority.bindingId)
    if (!current || current.sessionId !== authority.sessionId || current.revision !== authority.revision) fail('MANAGEMENT_FORBIDDEN',403)
    if (current.slot === 'overall-commander') return
    if (current.slot === 'project-commander') {
      const workspaceId = input?.workspaceId ?? input?.input?.workspaceId
      const slot = input?.slot ?? input?.input?.slot
      if (workspaceId === current.workspaceId && (slot === undefined || ROLE_SLOT.test(String(slot)))) return
    }
    fail('MANAGEMENT_FORBIDDEN',403)
  }
  function claim(actor, id, authority = null) {
    if (readOnly) readOnlyRefused()
    return transaction(() => {
      const op = getOperation(actor,id)
      if (!op || op.state !== 'reserved') return false
      checkAuthority(authority,op.input)
      saveOperation({...op,state:'dispatching',updatedAt:new Date().toISOString()})
      return true
    })
  }
  function update(actor,id,patch,{expectedVersion,rejectVersionConflict = false} = {}) {
    if (readOnly) readOnlyRefused()
    return transaction(() => {
      const op = getOperation(actor,id)
      if (!op) fail('OPERATION_NOT_FOUND',404)
      // A read-only host observation is valid only for the version it inspected.
      if (expectedVersion !== undefined && (op.version ?? 0) !== expectedVersion) {
        if (rejectVersionConflict) fail('OPERATION_CHANGED')
        return op
      }
      // A concurrent cold read cannot overwrite a committed positive receipt.
      if (op.state === 'created' && patch.state === 'unknown') return op
      return saveOperation({...op,...patch,actor,operationId:id,updatedAt:new Date().toISOString()})
    })
  }
  function bind(actor, id, input, authority = null) {
    if (readOnly) readOnlyRefused()
    return transaction(() => {
      const op = getOperation(actor,id)
      if (!op) fail('OPERATION_NOT_FOUND',404)
      if (op.binding) return {binding:op.binding,replayed:true}
      if (op.state === 'rejected') fail('OPERATION_REJECTED')
      checkAuthority(authority,input)
      const scope = input.slot === 'overall-commander' ? '*' : input.workspaceId
      const previous = parse(db.prepare('SELECT value FROM bindings WHERE slot=? AND scope=?').get(input.slot,scope))
      // WB-NEXT-007 (c4 §1.2 / c6): a concurrent takeover refusal carries the
      // current slot revision so the caller can refresh and re-check rather than
      // guess. The revision is read by slot+scope (overall uses the global '*'
      // scope), never by sessionId.
      const revision=slotRevision(input.slot,scope)
      if (revision !== input.expectedRevision) throw Object.assign(rootError('BINDING_STALE',409),{currentRevision:revision})
      const occupied = bySession(input.sessionId)
      if (occupied && occupied.bindingId !== previous?.bindingId) fail('SESSION_ALREADY_BOUND')
      const binding = {bindingId:previous?.bindingId ?? randomUUID(),workspaceId:input.workspaceId,
        slot:input.slot,role:input.slot,scope,sessionId:input.sessionId,
        revision:revision+1,modelState:input.modelState,
        updatedAt:new Date().toISOString()}
      db.prepare(`INSERT INTO bindings VALUES(?,?,?,?,?,?) ON CONFLICT(binding_id)
        DO UPDATE SET session_id=excluded.session_id,revision=excluded.revision,value=excluded.value`)
        .run(binding.bindingId,binding.slot,scope,binding.sessionId,binding.revision,JSON.stringify(binding))
      saveRevision(binding.slot,scope,binding.revision)
      saveOperation({...op,state:'created',sessionId:binding.sessionId,binding,updatedAt:new Date().toISOString()})
      return {binding,replayed:false}
    })
  }
  function unbind(actor,id,input,authority=null) {
    if(readOnly)readOnlyRefused()
    return transaction(()=>{
      const op=getOperation(actor,id)
      if(!op)fail('OPERATION_NOT_FOUND',404)
      if(op.revoked)return {revoked:op.revoked,replayed:true}
      checkAuthority(authority)
      const scope=input.slot==='overall-commander'?'*':input.workspaceId
      const revision=slotRevision(input.slot,scope)
      if(revision!==input.expectedRevision)throw Object.assign(rootError('BINDING_STALE',409),{currentRevision:revision})
      const binding=getBinding(input.bindingId)
      if(!binding || binding.slot!==input.slot || binding.scope!==scope || binding.sessionId!==input.sessionId || binding.workspaceId!==input.workspaceId)fail('BINDING_STALE')
      db.prepare('DELETE FROM bindings WHERE binding_id=?').run(binding.bindingId)
      saveRevision(input.slot,scope,revision+1)
      const revoked={...binding,revision:revision+1,revoked:true,updatedAt:new Date().toISOString()}
      saveOperation({...op,state:'created',sessionId:binding.sessionId,revoked,updatedAt:revoked.updatedAt})
      return {revoked,replayed:false}
    })
  }
  function modelStateFor(sessionId) {
    const rows = db.prepare("SELECT value FROM operations WHERE state!='rejected' ORDER BY rowid DESC").all()
    const op = rows.map(parse).find(op => op.action === 'ensure'
      && (op.input.mode === 'new' || op.state === 'created')
      && (op.sessionId === sessionId || op.requestedSessionId === sessionId))
    return op ? op.modelState ?? 'model-required' : 'model-required'
  }
  function slotRevisions(workspaceId) {
    const revisions = {'overall-commander:*': slotRevision('overall-commander','*')}
    if (workspaceId) revisions[`project-commander:${workspaceId}`] = slotRevision('project-commander',workspaceId)
    return revisions
  }
  const listBindings = () => db.prepare('SELECT value FROM bindings ORDER BY slot,scope').all().map(parse)
  // Newest first, so a recovery panel shows the attempt the operator just made.
  const listOperations = (actor = null) => (actor
    ? db.prepare('SELECT value FROM operations WHERE actor=? ORDER BY rowid DESC').all(actor)
    : db.prepare('SELECT value FROM operations ORDER BY rowid DESC').all()).map(parse)
  return {file, readOnly, absent: false, reserve, claim, update, bind, unbind, getOperation, findOperation, getBinding, bySession, modelStateFor, slotRevisions, listBindings, listOperations,
    close() { db.close() }}
}

// A runtime may keep the service alive while another entry point changes roots.
// Fresh read-only handles see those commits and never run a schema migration.
export function createLazySessionRootStore({root}) {
  let writable,closed=false
  const writeMethods=['reserve','claim','update','bind','unbind']
  const readMethods=['getOperation','findOperation','getBinding','bySession','modelStateFor','slotRevisions','listBindings','listOperations']
  const access={close(){closed=true;writable?.close();writable=undefined}}
  for(const method of writeMethods)access[method]=(...args)=>{
    if(closed)readOnlyRefused()
    writable??=createSessionRootStore({root})
    return writable[method](...args)
  }
  for(const method of readMethods)access[method]=(...args)=>{
    if(closed)readOnlyRefused()
    if(writable)return writable[method](...args)
    const store=createSessionRootStore({root,readOnly:true})
    try{return store[method](...args)}finally{store.close()}
  }
  return access
}
