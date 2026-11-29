import test from 'node:test'
import assert from 'node:assert/strict'
import * as fs from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'

// Execute the actual source with only filesystem.open and clock/timer bindings
// injected. No lock branch, deadline or business assertion is rewritten.
async function harness(errors,{liveHolder=false,persistent=false}={}) {
  const root=await fs.mkdtemp(join(tmpdir(),'manager-windows-error-'))
  const key=Symbol.for('manager-windows-test')
  const RealDate=Date;let now=RealDate.now(),opens=0,lockRemoves=0,acquired=false
  const start=now
  class Clock extends RealDate {static now(){return now}}
  const lock=join(root,'.agent-team-manager','management.lock')
  if(liveHolder){await fs.mkdir(join(root,'.agent-team-manager'));await fs.writeFile(lock,JSON.stringify({pid:process.pid,at:now}))}
  const original=await fs.readFile(new URL('../src/manager-store.js',import.meta.url),'utf8')
  const source=original.replace("import { readFile,writeFile,mkdir,rename,rm,open } from 'node:fs/promises'",`const {readFile,writeFile,mkdir,rename,rm,open,Date,setTimeout}=globalThis[Symbol.for('manager-windows-test')]`)
    .replace("from './core.js'",`from '${new URL('../src/core.js',import.meta.url).href}'`)
    .replace("from './store-file-lock.js'",`from '${new URL('../src/store-file-lock.js',import.meta.url).href}'`)
  assert.notEqual(source,original)
  const error=code=>Object.assign(new Error('injected '+code),{code,syscall:'open',path:lock})
  globalThis[key]={...fs,Date:Clock,setTimeout:(fn,ms)=>{now+=ms;queueMicrotask(fn)},open:async(path,flags)=>{
    if(path===lock&&flags==='wx'){
      opens++
      if(persistent||opens<=errors.length)throw error(errors[Math.min(opens-1,errors.length-1)])
      const fd=await fs.open(path,flags);acquired=true;return fd
    }
    return fs.open(path,flags)
  },rm:async(path,options)=>{if(path===lock){lockRemoves++;assert.ok(acquired,'cannot remove a lock before acquiring it')}return fs.rm(path,options)}}
  const {managerStore}=await import('data:text/javascript;base64,'+Buffer.from(source+'\n// '+Math.random()).toString('base64'))
  return {root,lock,store:managerStore(root),stats:()=>({opens,lockRemoves,elapsed:now-start}),close:async()=>{delete globalThis[key];await fs.rm(root,{recursive:true,force:true})}}
}

for(const code of ['EPERM','EBUSY','EACCES']){
 test(`Windows lock transient ${code} waits then commits exactly once`,{skip:process.platform!=='win32'},async()=>{
  const h=await harness([code,code])
  try{await h.store.saveContext('ws',{goal:'kept'});assert.equal((await h.store.context('ws')).goal,'kept');assert.equal(h.stats().opens,3);assert.equal(h.stats().lockRemoves,1);assert.ok(h.stats().elapsed>0)}finally{await h.close()}
 })
 test(`Windows persistent ${code} is bounded and preserves original error`,{skip:process.platform!=='win32'},async()=>{
  const h=await harness([code],{persistent:true})
  try{await assert.rejects(h.store.saveContext('ws',{goal:'never'}),e=>e.code===code&&e.syscall==='open');assert.ok(h.stats().elapsed>=20000&&h.stats().elapsed<20030);assert.equal(h.stats().lockRemoves,0);assert.deepEqual((await h.store.context('ws')).decisions,[])}finally{await h.close()}
 })
 test(`Windows ${code} followed by EEXIST never steals live holder`,{skip:process.platform!=='win32'},async()=>{
  const h=await harness([code],{liveHolder:true})
  try{const before=await fs.readFile(h.lock,'utf8');await assert.rejects(h.store.saveContext('ws',{goal:'never'}),/被其他进程占用/);assert.equal(await fs.readFile(h.lock,'utf8'),before);assert.equal(h.stats().lockRemoves,0)}finally{await h.close()}
 })
}
