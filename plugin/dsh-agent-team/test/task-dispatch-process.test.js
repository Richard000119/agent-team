import test from 'node:test'
import assert from 'node:assert/strict'
import {fork} from 'node:child_process'
import {readFile} from 'node:fs/promises'
import {fileURLToPath} from 'node:url'
import {join} from 'node:path'
import {dispatchFixture} from './task-dispatch-fixtures.mjs'

function worker(t,root,op,mode='send'){
  const child=fork(fileURLToPath(new URL('./task-dispatch-process.mjs',import.meta.url)),[root,op,mode],{silent:true})
  t.after(()=>{if(child.exitCode===null)child.kill()})
  let errors='';child.stderr.on('data',chunk=>{errors+=chunk})
  const messages=[]
  const ready=new Promise((resolve,reject)=>{
    child.on('message',message=>{messages.push(message);if(message.ready)resolve()})
    child.on('error',reject)
    child.on('exit',code=>{if(!messages.some(m=>m.ready))reject(Error(`startup ${code}: ${errors}`))})
  })
  const done=new Promise((resolve,reject)=>{
    child.on('exit',code=>resolve({code,messages,errors}));child.on('error',reject)
  })
  return {ready,done,start:()=>child.send({go:true})}
}

test('actual apply in two processes shares durable idempotency and does not lose independent outcomes',{timeout:20000},async t=>{
  const h=await dispatchFixture(t);await h.close()
  const a=worker(t,h.base,'shared'),b=worker(t,h.base,'shared')
  await Promise.all([a.ready,b.ready]);a.start();b.start()
  const results=await Promise.all([a.done,b.done])
  for(const result of results){assert.equal(result.code,0,result.errors);assert.equal(result.messages.at(-1).result.status,200)}
  let calls=(await readFile(join(h.base,'host-calls.jsonl'),'utf8')).trim().split('\n')
  assert.equal(calls.length,1)
  const c=worker(t,h.base,'independent-c'),d=worker(t,h.base,'independent-d')
  await Promise.all([c.ready,d.ready]);c.start();d.start()
  for(const result of await Promise.all([c.done,d.done]))assert.equal(result.code,0,result.errors)
  const outcomes=JSON.parse(await readFile(join(h.a.path,'.agent-team-manager','outcomes.json'),'utf8'))
  assert.equal(Object.keys(outcomes.records).length,3)
  const reopened=await dispatchFixture(t,{rootPath:h.base})
  assert.equal((await reopened.send({operationId:'shared'})).body.replayed,true)
  assert.equal(reopened.prompts.length,0)
  await reopened.close()
})

test('process death after host admission leaves an unknown reservation that is never redelivered',{timeout:15000},async t=>{
  const h=await dispatchFixture(t);await h.close()
  const crashed=worker(t,h.base,'crashed','crash');await crashed.ready;crashed.start()
  assert.equal((await crashed.done).code,23)
  const reopened=await dispatchFixture(t,{rootPath:h.base})
  assert.equal((await reopened.status('crashed')).body.command.status,'unknown')
  assert.equal((await reopened.send({operationId:'crashed'})).body.replayed,true)
  assert.equal((await reopened.post({action:'task-dispatch-reconcile',workspaceId:'a',operationId:'crashed'})).body.command.status,'unknown')
  assert.equal(reopened.prompts.length,0)
  assert.equal((await readFile(join(h.base,'host-calls.jsonl'),'utf8')).trim().split('\n').length,1)
  await reopened.close()
})
