import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,writeFileSync,readFileSync,renameSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'
import {createSessionRootStore} from '../src/session-root-store.js'

for(const kind of ['invalid-bytes','unsupported-schema']){
  test(`root constructor ${kind} preserves bytes and releases the database handle`,t=>{
    const root=mkdtempSync(join(tmpdir(),'root-constructor-close-'))
    t.after(()=>rmSync(root,{recursive:true,force:true}))
    const directory=join(root,'.agent-team-session-roots');mkdirSync(directory)
    const file=join(directory,'roots.sqlite3')
    if(kind==='invalid-bytes')writeFileSync(file,Buffer.from('invalid SQLite bytes\0do not replace'))
    else {const db=new DatabaseSync(file);db.exec('PRAGMA user_version=999');db.close()}
    const original=readFileSync(file)
    assert.throws(()=>createSessionRootStore({root}),error=>kind==='invalid-bytes'?error.code==='ERR_SQLITE_ERROR':error.code==='SCHEMA_UNSUPPORTED')
    assert.deepEqual(readFileSync(file),original)
    // Fails with EBUSY on Windows if the throwing constructor retained its handle.
    const renamed=join(directory,'unchanged.sqlite3');renameSync(file,renamed)
    assert.deepEqual(readFileSync(renamed),original)
  })
}
