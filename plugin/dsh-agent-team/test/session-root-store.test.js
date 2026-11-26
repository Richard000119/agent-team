import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,rmSync,mkdirSync,readFileSync,symlinkSync,unlinkSync,existsSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawn} from 'node:child_process'
import {DatabaseSync} from 'node:sqlite'
import {createSessionRootStore} from '../src/session-root-store.js'

function temp(t) {
  const root=mkdtempSync(join(tmpdir(),'roots-store-'))
  t.after(()=>rmSync(root,{recursive:true,force:true}))
  return root
}
const operation={actor:'owner',operationId:'op',fingerprint:'fixed',action:'ensure',input:{mode:'new',workspaceId:'w'},requestedSessionId:'session-preallocated'}
function child(program,args) {
  return new Promise((resolve,reject)=>{
    const processChild=spawn(process.execPath,['--input-type=module','-e',program,...args],{windowsHide:true,stdio:['ignore','pipe','pipe']})
    let stdout='',stderr=''
    processChild.stdout.on('data',b=>stdout+=b);processChild.stderr.on('data',b=>stderr+=b)
    processChild.on('error',reject);processChild.on('close',code=>{try { if(code!==0)throw Error(stderr);resolve(JSON.parse(stdout)) }catch(error){reject(error)}})
  })
}
const moduleUrl=new URL('../src/session-root-store.js',import.meta.url).href

test('ROLE-03 absent read-only store reports explicit empty slots without creating storage',t=>{
  const root=temp(t),store=createSessionRootStore({root,readOnly:true})
  assert.deepEqual(store.slotRevisions('workspace-b'),{'overall-commander:*':0,'project-commander:workspace-b':0})
  assert.equal(existsSync(join(root,'.agent-team-session-roots')),false)
  store.close()
})

test('durable reservation, actor namespace, conflict and dispatch compare-and-swap',t=>{
  const root=temp(t);let s=createSessionRootStore({root})
  assert.equal(s.reserve(operation).created,true)
  assert.equal(s.reserve(operation).created,false)
  assert.throws(()=>s.reserve({...operation,fingerprint:'changed'}),e=>e.code==='IDEMPOTENCY_CONFLICT')
  assert.equal(s.reserve({...operation,actor:'session:caller'}).created,true)
  assert.equal(s.claim('owner','op'),true);assert.equal(s.claim('owner','op'),false)
  s.close();s=createSessionRootStore({root})
  assert.equal(s.getOperation('owner','op').requestedSessionId,'session-preallocated')
  assert.equal(s.getOperation('owner','op').state,'dispatching')
  assert.equal(s.claim('owner','op'),false);s.close()
})

test('independent processes initialize and reserve once; only one dispatch claimant',async t=>{
  const root=temp(t)
  const program=`import {createSessionRootStore} from ${JSON.stringify(moduleUrl)};
    const s=createSessionRootStore({root:process.argv[1]});
    const r=s.reserve(JSON.parse(process.argv[2]));
    console.log(JSON.stringify({created:r.created,claimed:s.claim('owner','op'),id:r.operation.requestedSessionId}));s.close();`
  const results=await Promise.all([child(program,[root,JSON.stringify(operation)]),child(program,[root,JSON.stringify({...operation,requestedSessionId:'session-loser'})])])
  assert.equal(results.filter(r=>r.created).length,1);assert.equal(results.filter(r=>r.claimed).length,1)
  assert.equal(results[0].id,results[1].id)
})

test('separate processes race binding CAS; failed transaction leaves no binding snapshot',async t=>{
  const root=temp(t);let s=createSessionRootStore({root})
  for(const id of ['a','b']) s.reserve({...operation,operationId:id,fingerprint:id,action:'bind'})
  s.close()
  const program=`import {createSessionRootStore} from ${JSON.stringify(moduleUrl)};
    const s=createSessionRootStore({root:process.argv[1]});try{
    console.log(JSON.stringify(s.bind('owner',process.argv[2],{workspaceId:'w',slot:'project-commander',sessionId:process.argv[2],expectedRevision:0,modelState:'ready'})));
    }catch(e){console.log(JSON.stringify({error:e.code}))}s.close();`
  const results=await Promise.all(['a','b'].map(id=>child(program,[root,id])))
  assert.equal(results.filter(r=>r.binding).length,1);assert.equal(results.find(r=>r.error).error,'BINDING_STALE')
  s=createSessionRootStore({root});const loser=results[0].error?'a':'b'
  assert.equal(s.getOperation('owner',loser).binding,undefined);assert.equal(s.bySession(loser),null);s.close()
})

test('killed dispatch claimant leaves durable ID and cannot be reclaimed',async t=>{
  const root=temp(t)
  const program=`import {createSessionRootStore} from ${JSON.stringify(moduleUrl)};
    const s=createSessionRootStore({root:process.argv[1]});s.reserve(JSON.parse(process.argv[2]));s.claim('owner','op');
    console.log('ready');setInterval(()=>{},1000);`
  await new Promise((resolve,reject)=>{
    const p=spawn(process.execPath,['--input-type=module','-e',program,root,JSON.stringify(operation)],{windowsHide:true,stdio:['ignore','pipe','pipe']})
    p.stderr.resume();p.on('error',reject);p.stdout.once('data',()=>p.kill());p.on('close',resolve)
  })
  const s=createSessionRootStore({root})
  assert.equal(s.getOperation('owner','op').state,'dispatching');assert.equal(s.claim('owner','op'),false)
  assert.equal(s.reserve(operation).operation.requestedSessionId,'session-preallocated');s.close()
})

test('unsupported schema fails without changing persistent bytes',t=>{
  const root=temp(t),directory=join(root,'.agent-team-session-roots');mkdirSync(directory)
  const file=join(directory,'roots.sqlite3'),db=new DatabaseSync(file)
  db.exec('CREATE TABLE foreign_records(id TEXT);PRAGMA user_version=77;');db.close()
  const bytes=readFileSync(file)
  assert.throws(()=>createSessionRootStore({root}),e=>e.code==='SCHEMA_UNSUPPORTED')
  assert.deepEqual(readFileSync(file),bytes)
})

test('store rejects redirected directory junction before opening a database',t=>{
  const root=temp(t),destination=join(root,'external');mkdirSync(destination)
  const link=join(root,'.agent-team-session-roots');symlinkSync(destination,link,process.platform==='win32'?'junction':'dir')
  try { assert.throws(()=>createSessionRootStore({root}),e=>e.code==='PATH_FORBIDDEN') }
  finally { unlinkSync(link) }
})

test('operation version CAS rejects stale observations while unknown can still converge',t=>{
  const root=temp(t),s=createSessionRootStore({root})
  try {
    s.reserve(operation);s.claim('owner','op')
    const observed=s.getOperation('owner','op')
    const unknown=s.update('owner','op',{state:'unknown'},{expectedVersion:observed.version})
    assert.equal(unknown.state,'unknown');assert.ok(unknown.version>observed.version)
    const selected={provider:'p',model:'m'}
    const ready=s.update('owner','op',{state:'created',modelState:'ready',selection:selected},
      {expectedVersion:unknown.version})
    assert.equal(ready.state,'created');assert.equal(ready.modelState,'ready')
    const stale=s.update('owner','op',{state:'created',modelState:'model-required',selection:null},
      {expectedVersion:observed.version})
    assert.deepEqual(stale,ready)
    assert.deepEqual(s.getOperation('owner','op').selection,selected)
    // Original host receipts are not conditional on a prior read-only observation.
    s.reserve({...operation,operationId:'original'});s.claim('owner','original')
    s.update('owner','original',{state:'unknown'})
    assert.equal(s.update('owner','original',{state:'created',modelState:'ready',selection:selected}).modelState,'ready')
  } finally {s.close()}
})
