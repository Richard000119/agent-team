import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, readFile, writeFile, rm, symlink } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { createLedgerSyncWake } from '../src/ledger-sync-wake.js'
import { createBackgroundSweeps } from '../src/background-sweeps.js'
import { createSessionRootStore } from '../src/session-root-store.js'

async function fixture(t) {
  const root = await mkdtemp(join(tmpdir(),'sync-recovery-'))
  t.after(() => rm(root,{recursive:true,force:true}))
  await mkdir(join(root,'.Codex/tasks'),{recursive:true})
  await mkdir(join(root,'projects/session-link-review'),{recursive:true})
  const boardPath = join(root,'.Codex/tasks/board.json')
  const ledgerPath = join(root,'projects/session-link-review/tasks.json')
  await writeFile(boardPath, JSON.stringify({keep:'untouched',tasks:[{id:'A',state:'Backlog',execution_ledger:'projects/session-link-review/tasks.json',comments:[]},{id:'other',state:'Designing',notes:'preserve'}]}))
  const put = (status,time) => writeFile(ledgerPath,JSON.stringify({tasks:[{id:'A',status,updated_at:time,review:{approved:true}}]}))
  await put('pending','1')
  const statePath=join(root,'.agent-team-manager/ledger-sync-wake.json')
  return {root,boardPath,put,statePath}
}

test('missing binding automatically recovers; stale target requires exact explicit confirmation',async t=>{
  const f=await fixture(t)
  let target=null
  const calls=[]
  let available=true
  const service=createLedgerSyncWake({enabled:true,wake:true,scopes:async()=>[{root:f.root,workspaceId:'w'}],binding:async()=>target,delivery:{available:()=>available,deliver:async input=>{calls.push(input);return {status:'accepted'}}}})
  await service.sweep()
  await f.put('review','2');await service.sweep()
  let state=JSON.parse(await readFile(f.statePath,'utf8'))
  assert.equal(state.outbox[0].reason,'COMMANDER_NOT_BOUND')
  target={sessionId:'one',revision:1}
  await service.sweep();assert.equal(calls.length,1)
  available=false
  await f.put('blocked','3');await service.sweep()
  target={sessionId:'two',revision:2}
  await service.sweep()
  state=JSON.parse(await readFile(f.statePath,'utf8'))
  const requestId=state.outbox[1].requestId
  await assert.rejects(service.recover({workspaceId:'w',requestId,expectedTarget:{sessionId:'one',revision:1}}),/BINDING_STALE/)
  // Key order in expectedTarget must not cause false BINDING_STALE.
  await service.recover({workspaceId:'w',requestId,expectedTarget:{revision:target.revision,sessionId:target.sessionId}})
  available=true;await service.sweep()
  assert.equal(calls.length,2);assert.equal(calls[1].sessionId,'two')
  for(const status of ['accepted','unknown','dispatching']) {
    state=JSON.parse(await readFile(f.statePath,'utf8'));state.outbox[1].status=status
    await writeFile(f.statePath,JSON.stringify(state))
    await assert.rejects(service.recover({workspaceId:'w',requestId,expectedTarget:target}),/WAKE_RECOVERY_FORBIDDEN/)
  }
})

test('background entry resolves authorized context, root binding and host queue delivery',async t=>{
  const f=await fixture(t)
  const store=createSessionRootStore({root:f.root})
  store.reserve({actor:'owner',operationId:'bind',fingerprint:'bind',action:'bind',input:{workspaceId:'w'},requestedSessionId:'cmd'})
  store.bind('owner','bind',{workspaceId:'w',slot:'project-commander',sessionId:'cmd',expectedRevision:0,modelState:'ready'})
  store.close()
  const calls=[]
  const sweeps=createBackgroundSweeps({ctx:{workspaceRegistry:{list:()=>[{id:'w'}]}},config:{ledgerSync:{enabled:true,wake:true}},workspaceRoot:f.root,
    contexts:{resolveContext:async id=>{assert.equal(id,'w');return {canonicalRoot:f.root,initialized:true,writable:true,capabilities:{ledgerWrite:true}}}},
    serviceOf:(_ctx,name)=>name==='sessionController'?{prompt:async input=>{calls.push(input);return {accepted:true}}}:null})
  await sweeps.ledgerSyncWake.sweep()
  await f.put('review','2');await sweeps.ledgerSyncWake.sweep()
  assert.equal(calls.length,1);assert.equal(calls[0].mode,'queue');assert.equal(calls[0].sessionId,'cmd')

  // Disabled ledgerSync must report running:false even after start().
  const disabledSweeps = createBackgroundSweeps({
    ctx: { workspaceRegistry: { list: () => [] } },
    config: { ledgerSync: { enabled: false, wake: false } },
    workspaceRoot: f.root,
    contexts: { resolveContext: async () => null },
    serviceOf: () => null,
  })
  const stop = disabledSweeps.start()
  try {
    assert.equal(disabledSweeps.ledgerSyncWake.capabilities().running, false)
    assert.equal(disabledSweeps.ledgerSyncWake.capabilities().reason, 'SYNC_DISABLED')
  } finally { stop() }
})

function child(args, executable = process.execPath) {
  return new Promise((resolve,reject)=>{
    const processChild=spawn(executable,args,{windowsHide:true,stdio:['ignore','pipe','pipe']})
    let error='';processChild.stderr.on('data',chunk=>error+=chunk)
    processChild.on('error',reject);processChild.on('close',code=>code===0?resolve():reject(new Error(error)))
  })
}

test('legacy PowerShell writer and another process preserve concurrent board updates',async t=>{
  const f=await fixture(t)
  await f.put('review','2')
  const writer=fileURLToPath(new URL('../../../tools/session-link-sync-board.mjs',import.meta.url))
  const lockModule=new URL('../src/store-file-lock.js',import.meta.url).href
  const program=`import {readFile} from 'node:fs/promises';import {withStoreFileLock,writeAtomicFile} from ${JSON.stringify(lockModule)};const p=process.argv[1];await withStoreFileLock(p+'.lock',async()=>{const b=JSON.parse(await readFile(p,'utf8'));await new Promise(r=>setTimeout(r,100));b.concurrent='retained';await writeAtomicFile(p,JSON.stringify(b))})`
  const legacy = process.platform === 'win32'
    ? child(['-NoProfile','-ExecutionPolicy','Bypass','-File',writer.replace(/\.mjs$/,'.ps1'),'-Root',f.root], 'powershell.exe')
    : child([writer,'--root',f.root])
  await Promise.all([legacy,child(['--input-type=module','-e',program,f.boardPath])])
  const board=JSON.parse(await readFile(f.boardPath,'utf8'))
  assert.equal(board.concurrent,'retained');assert.equal(board.keep,'untouched');assert.equal(board.tasks[0].state,'Reviewing');assert.equal(board.tasks[1].notes,'preserve')
  assert.equal(board.tasks[0].next_agent,'code-reviewer')
  await f.put('completed','3')
  await child([writer,'--root',f.root])
  const completed=JSON.parse(await readFile(f.boardPath,'utf8')).tasks[0]
  assert.equal(completed.state,'Reviewing');assert.equal(completed.next_agent,null);assert.equal(completed.auto_trigger,false)
})

test('state file symlink outside workspace is refused by scan and recovery',async t=>{
  const f=await fixture(t)
  await mkdir(join(f.root,'.agent-team-manager'))
  const outside=await mkdtemp(join(tmpdir(),'outside-sync-'))
  t.after(()=>rm(outside,{recursive:true,force:true}))
  const file=join(outside,'state.json');await writeFile(file,'{}')
  try { await symlink(file,f.statePath) } catch(error) { if(error.code==='EPERM') { t.skip('symlink privilege unavailable');return } throw error }
  const service=createLedgerSyncWake({enabled:true,wake:true,scopes:async()=>[{root:f.root,workspaceId:'w'}],binding:async()=>null,delivery:{available:()=>false}})
  await service.sweep()
  assert.equal(service.capabilities().workspaces[0].reason,'PATH_FORBIDDEN')
  await assert.rejects(service.recover({workspaceId:'w',requestId:'x',expectedTarget:null}),/PATH_FORBIDDEN/)
  assert.equal(await readFile(file,'utf8'),'{}')
})
