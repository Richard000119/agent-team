import {DatabaseSync} from 'node:sqlite'
import {randomUUID,canonical,sha256,fail} from './model-dispatch-adapter.js'
import {mkdirSync,realpathSync,lstatSync,existsSync} from 'node:fs'
import {join} from 'node:path'
export function taskOccupancyKey(ref) {
 const keys=['workspaceKey','missionId','missionGeneration','taskEntityId','taskGeneration']
 if(!ref||keys.some(k=>typeof ref[k]!=='string'||!ref[k]))fail('TASK_BINDING_UNAVAILABLE',409)
 return sha256(canonical(Object.fromEntries(keys.map(k=>[k,ref[k]]))))
}
// WB-NEXT-005 (c1 §2.6): `readOnly:true` opens the EXISTING database through a
// read-only URI and never mkdirs/creates/WALs. Missing file -> empty view +
// reason; write entry points refuse. Only the writable open creates storage.
export function createDispatchStore({root,readOnly=false}) {
 root=realpathSync(root)
 const directory=join(root,'.agent-team-model-dispatch')
 const file=join(directory,'dispatch.sqlite3')
 if(readOnly){
  const refused=()=>fail('STORAGE_UNAVAILABLE',503)
  if(existsSync(directory)&&lstatSync(directory).isSymbolicLink())fail('PATH_FORBIDDEN',403)
  if(existsSync(file)&&lstatSync(file).isSymbolicLink())fail('PATH_FORBIDDEN',403)
  if(!existsSync(file))return {readOnly:true,absent:true,reason:'STORE_ABSENT',close(){},get:()=>null,recover:refused,prepare:refused,reserve:refused,update:refused}
  const roDb=new DatabaseSync(`file:${file.replace(/\\/g,'/')}?mode=ro&immutable=1`)
  try{
   roDb.exec('PRAGMA query_only=ON;')
   const v=roDb.prepare('PRAGMA user_version').get().user_version
   if(v!==2)fail('SCHEMA_UNSUPPORTED',503)
   return {readOnly:true,absent:false,close(){roDb.close()},
    get(id){const row=roDb.prepare('SELECT value FROM records WHERE id=?').get(id);return row?JSON.parse(row.value):null},
    listKind(kind){const rows=roDb.prepare('SELECT value FROM records WHERE kind=?').all(kind);return rows.map(row=>JSON.parse(row.value))},
    recover:refused,prepare:refused,reserve:refused,update:refused}
  }catch(error){try{roDb.close()}catch{};throw error}
 }
 mkdirSync(directory,{recursive:true})
 if(lstatSync(directory).isSymbolicLink())fail('PATH_FORBIDDEN',403)
 if(existsSync(file)&&lstatSync(file).isSymbolicLink())fail('PATH_FORBIDDEN',403)
 if(existsSync(file)){
  const probe=new DatabaseSync(file,{readOnly:true})
  try{const v=probe.prepare('PRAGMA user_version').get().user_version;if(v!==2)fail('SCHEMA_UNSUPPORTED',503)}finally{probe.close()}
 }
 const db=new DatabaseSync(file)
 db.exec('PRAGMA busy_timeout=5000; PRAGMA synchronous=FULL; PRAGMA journal_mode=DELETE;')
 const version=db.prepare('PRAGMA user_version').get().user_version
 // v1 lacks task-wide occupancy; do not silently upgrade unknown reservations.
 if(version!==0&&version!==2)fail('SCHEMA_UNSUPPORTED',503)
 if(version===0&&db.prepare("SELECT name FROM sqlite_master WHERE type='table'").get())fail('SCHEMA_UNSUPPORTED',503)
 db.exec(`CREATE TABLE IF NOT EXISTS records(id TEXT PRIMARY KEY,kind TEXT NOT NULL,value TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS requests(id TEXT PRIMARY KEY,fingerprint TEXT NOT NULL,result TEXT NOT NULL);
 CREATE TABLE IF NOT EXISTS occupancy(task_key TEXT PRIMARY KEY,dispatch_id TEXT NOT NULL UNIQUE);
 PRAGMA user_version=2;`)
 const get=id=>{const row=db.prepare('SELECT value FROM records WHERE id=?').get(id);return row?JSON.parse(row.value):null}
 function transaction(fn){db.exec('BEGIN IMMEDIATE');try{const r=fn();db.exec('COMMIT');return r}catch(e){db.exec('ROLLBACK');throw e}}
 function put(id,kind,value){db.prepare('INSERT INTO records VALUES(?,?,?)').run(id,kind,canonical(value));return value}
 function requestRecord(id,fingerprint){const old=db.prepare('SELECT * FROM requests WHERE id=?').get(id);if(!old)return null;if(old.fingerprint!==fingerprint)fail('REQUEST_ID_CONFLICT',409);return JSON.parse(old.result)}
 function recover(previewId,requestId,fingerprint){
  const p=get(previewId);if(!p||!p.previewId)fail('PREVIEW_NOT_FOUND',404)
  const old=requestRecord(requestId,fingerprint)
  if(old){if(old.previewId!==previewId||!old.dispatchId)fail('REQUEST_ID_CONFLICT',409);return get(old.dispatchId)}
  if(p.dispatchId){const prior=get(p.dispatchId);db.prepare('INSERT INTO requests VALUES(?,?,?)').run(requestId,fingerprint,canonical(prior));return prior}
  return null
 }
 return {
  close(){db.close()},get,recover(...args){return transaction(()=>recover(...args))},
  prepare(requestId,fingerprint,preview){return transaction(()=>{const old=requestRecord(requestId,fingerprint);if(old)return old;taskOccupancyKey(preview.taskRef);const id=randomUUID(),value={...preview,previewId:id,revision:1};value.previewHash=sha256(canonical(value));put(id,'preview',value);db.prepare('INSERT INTO requests VALUES(?,?,?)').run(requestId,fingerprint,canonical(value));return value})},
  reserve(previewId,requestId,fingerprint){return transaction(()=>{
   const prior=recover(previewId,requestId,fingerprint)
   if(prior)return {dispatch:prior,created:false}
   const preview=get(previewId),key=taskOccupancyKey(preview.taskRef)
   const occupied=db.prepare('SELECT dispatch_id FROM occupancy WHERE task_key=?').get(key)
   if(occupied){const error=new Error('PENDING_DISPATCH_EXISTS');Object.assign(error,{code:'PENDING_DISPATCH_EXISTS',status:409,dispatchId:occupied.dispatch_id});throw error}
   const dispatch={dispatchId:randomUUID(),childId:randomUUID(),previewId,taskKey:key,status:'unknown',expected:preview.selectionResolved,createdAt:Date.now(),hostRequestModel:null,verificationStatus:'unavailable'}
   put(dispatch.dispatchId,'dispatch',dispatch)
   db.prepare('INSERT INTO occupancy VALUES(?,?)').run(key,dispatch.dispatchId)
   db.prepare('UPDATE records SET value=? WHERE id=?').run(canonical({...preview,dispatchId:dispatch.dispatchId}),previewId)
   db.prepare('INSERT INTO requests VALUES(?,?,?)').run(requestId,fingerprint,canonical(dispatch))
   return {dispatch,created:true}
  })},
  update(id,patch){return transaction(()=>{const old=get(id);if(!old)fail('DISPATCH_NOT_FOUND',404);const value={...old,...patch};db.prepare('UPDATE records SET value=? WHERE id=?').run(canonical(value),id);return value})},
  // A dispatch that never produced a child must not keep occupying the task: release
  // deletes the occupancy row so a fresh prepare/confirm can run again.
  listKind(kind){const rows=db.prepare('SELECT value FROM records WHERE kind=?').all(kind);return rows.map(row=>JSON.parse(row.value))},
  release(id,{errorCode='OPERATOR_ABANDONED'}={}){return transaction(()=>{const old=get(id);if(!old)fail('DISPATCH_NOT_FOUND',404);db.prepare('DELETE FROM occupancy WHERE dispatch_id=?').run(id);const value=old.status==='accepted'?{...old}:{...old,status:'failed',errorCode:old.errorCode??errorCode,releasedAt:Date.now()};db.prepare('UPDATE records SET value=? WHERE id=?').run(canonical(value),id);return value})}
 }
}
