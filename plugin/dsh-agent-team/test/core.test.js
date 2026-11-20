import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
import { resolveWorkspace, readBody, text, sessionView } from '../src/core.js'

test('only registered configured workspace is authorized',async()=>{
 const root=await mkdtemp(join(tmpdir(),'team-workspace-'))
 const other=join(root,'other'); await mkdir(other)
 try {
   const registry={get:id=>({current:{id:'current',title:'Team',path:root},other:{id:'other',path:other}}[id])}
   assert.equal((await resolveWorkspace(registry,'current',root)).path,await realpath(root))
   await assert.rejects(resolveWorkspace(registry,'other',root),/已授权/)
   await assert.rejects(resolveWorkspace(registry,'unknown',root),/已授权/)
 } finally { await rm(root,{recursive:true,force:true}) }
})
test('body validation bounds and rejects malformed or nonobject requests',async()=>{
 assert.deepEqual(await readBody(new Request('http://test',{method:'POST',body:'{"action":"snapshot"}'})),{action:'snapshot'})
 for(const body of ['oops','[]','null']) await assert.rejects(readBody(new Request('http://test',{method:'POST',body})))
 await assert.rejects(readBody(new Request('http://test',{method:'POST',body:'x'.repeat(1000001)})),/大小限制/)
 assert.throws(()=>text(' ','id'))
})
test('activity uses session evidence and distinguishes idle from inactive',()=>{
 assert.equal(sessionView(undefined).activity,'inactive')
 const session={snapshotEvents:()=>[{type:'turn/start'},{type:'assistant/message',data:{message:{content:[{type:'text',text:'working'}]}}}]}
 assert.equal(sessionView(session).activity,'running')
 assert.equal(sessionView(session).lastText,'working')
 assert.equal(sessionView({snapshotEvents:()=>[...session.snapshotEvents(),{type:'assistant/message',data:{message:{content:[]}}},{type:'assistant/message',data:{message:{content:[{type:'tool-call',id:'call'}]}}},{type:'turn/end'}]}).lastText,'working')
 assert.equal(sessionView({snapshotEvents:()=>[...session.snapshotEvents(),{type:'turn/end'}]}).activity,'idle')
})
