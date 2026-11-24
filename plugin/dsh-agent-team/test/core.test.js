import test from 'node:test'
import assert from 'node:assert/strict'
import { mkdtemp, mkdir, realpath, rm } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, sep } from 'node:path'
import { resolveWorkspace, readBody, text, sessionView, samePath, sameRealPath } from '../src/core.js'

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
test('body validation bounds and rejects malformed or nonobject requests',async()=>{ assert.deepEqual(await readBody(new Request('http://test',{method:'POST',body:'{"action":"snapshot"}'})),{action:'snapshot'})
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

// Windows can spell one directory two ways: the long form
// ("C:\\Users\\Administrator\\AppData\\Local\\Temp") and the 8.3 short form
// ("C:\\Users\\ADMINI~1\\AppData\\Local\\Temp"). `resolve()` does not expand
// the short form, so a plain string comparison treats the two as different
// directories.
//
// That was a real defect, not a theoretical one. The tracker-workspace check
// compared the path the host registered (which may be the short form) against
// the realpath of the configured root (always the long form). When the
// spellings differed the snapshot answered `{projects: [], tracker: false}` —
// the workbench silently showed an EMPTY task list, and every acceptance
// decision was refused with "task does not exist".

// Ask Windows for the 8.3 (short) spelling of a path. Returns null when the
// filesystem does not expose one.
async function shortNameSpelling(target){
  if (process.platform !== 'win32') return null
  const { execFileSync } = await import('node:child_process')
  try{
    const out = execFileSync('cmd', ['/c', 'for %I in ("' + target + '") do @echo %~sI'], { encoding: 'utf8' }).trim()
    if (!out || out === target) return null
    // The short spelling must still point at the same directory.
    const { realpath } = await import('node:fs/promises')
    return (await realpath(out)) === (await realpath(target)) ? out : null
  }catch{ return null }
}

test('a path spelled the Windows 8.3 way is still the same directory',async()=>{
  const root=await mkdtemp(join(tmpdir(),'team-8dot3-'))
  try{
    const canonical=await realpath(root)
    const short=await shortNameSpelling(canonical)
    if(!short){
      // This machine does not expose an 8.3 alias for the temp directory.
      // The comparison itself is still asserted; only the spelling case
      // cannot be reproduced here.
      assert.equal(await sameRealPath(canonical,canonical),true)
      return
    }
    // The defect: string comparison says "different", canonical comparison
    // says "same".
    assert.equal(samePath(short,canonical),false,'this fixture must actually differ in spelling')
    assert.equal(await sameRealPath(short,canonical),true,'an 8.3 spelling is the same directory')
    // And the workspace authorization must accept it.
    const registry={get:id=>({current:{id:'current',title:'Team',path:short}}[id])}
    const resolved=await resolveWorkspace(registry,'current',canonical)
    assert.equal(resolved.path,canonical)
  }finally{ await rm(root,{recursive:true,force:true}) }
})

test('POSIX-shaped paths are compared by their canonical form',async()=>{
  const root=await mkdtemp(join(tmpdir(),'team-posix-'))
  try{
    const canonical=await realpath(root)
    // A path that differs only by a trailing separator names the same
    // directory. The comparison must not treat them as different.
    const trailing=canonical.endsWith(sep)?canonical:canonical+sep
    assert.equal(await sameRealPath(canonical,trailing),true)
    // And the identity still holds.
    assert.equal(await sameRealPath(canonical,canonical),true)
  }finally{ await rm(root,{recursive:true,force:true}) }
})

test('a path that is not a string is refused rather than coerced',async()=>{
  // The workspace path comes from the host registry. A non-string must be
  // refused outright, not coerced into a path that might match.
  assert.equal(await sameRealPath(null,'/tmp'),false)
  assert.equal(await sameRealPath('/tmp',null),false)
  assert.equal(await sameRealPath(undefined,undefined),false)
  assert.equal(await sameRealPath(42,42),false)
})
