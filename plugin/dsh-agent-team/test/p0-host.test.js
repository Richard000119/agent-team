import test from 'node:test'
import assert from 'node:assert/strict'
import {registerHooks} from 'node:module'
import {readFile} from 'node:fs/promises'
import {createHash,randomUUID} from 'node:crypto'
import {fixture,python} from './helpers/p0-fixture.js'
registerHooks({resolve(specifier,context,next){if(specifier==='@deepseek-ai/schemastery')return {url:new URL('./p0-support/schema-stub.js',import.meta.url).href,shortCircuit:true};return next(specifier,context)}})
const entry=new URL('../src/index.js',import.meta.url);const {apply}=await import('../src/index.js')
test('workspace index + test-only Schema stub: authorized routing, production authority gate, zero control, legacy context',async()=>{
 const f=await fixture();let handler;const calls=[];const spy=name=>(...args)=>{calls.push({name,args});throw Error('P0 CONTROL '+name)}
 const ctx={connection:{fetch:{register:r=>handler=r.fetch}},workspaceRegistry:{get:id=>id==='fixture-root'?{id,path:f.root,title:'测试'}:id==='other'?{id,path:process.cwd(),title:'外部'}:null,list:()=>[{id:'fixture-root',path:f.root,title:'测试'}]},sessions:{get:spy('sessions.get'),ensureSession:spy('ensureSession'),selectModel:spy('selectModel')},sessionPersistence:{stat:spy('stat')},subagents:{prompt:spy('prompt'),startActivation:spy('startActivation'),send:spy('send'),interrupt:spy('interrupt'),listDescendants:spy('descendants')},logger:{warn:()=>{}}}
 apply(ctx,{workspaceRoot:f.root,python})
 const request=async(body)=>{const res=await handler(new Request('http://local/api/agent-team',{method:'POST',body:typeof body==='string'?body:JSON.stringify(body)}));return {status:res.status,body:await res.json()}}
 let r=await handler(new Request('http://local/api/agent-team'));let data=await r.json();assert.ok(data.capabilities.includes('p0-contract-v1'));assert.equal(data.p0.confirm,false);assert.equal(data.p0.execute,false);assert.equal(data.p0.modelActual,'unknown')
 let result=await request({...f.bootstrap,action:'p0-read'});assert.equal(result.status,200);assert.equal(result.body.data.binding.canonicalPath,null)
 result=await request({...f.bootstrap,workspaceId:'other',action:'p0-read'});assert.equal(result.status,403)
 result=await request({...f.scope,action:'p0-draft-save',draftId:f.draftId,requestId:randomUUID(),expectedRevision:0,payload:f.payload});assert.equal(result.status,200)
 for(const action of ['p0-plan-confirm','p0-reference-freeze']){const extra=action==='p0-plan-confirm'?{planRevision:1,payloadHash:'a'.repeat(64),acknowledgement:'local-plan-only-not-executed'}:{candidate:{},candidateHash:'a'.repeat(64),acknowledgement:'local-reference-only'};result=await request({...f.scope,action,draftId:f.draftId,requestId:randomUUID(),expectedRevision:1,...extra});assert.equal(result.status,503)}
 result=await request({...f.bootstrap,action:'p0-command',argv:['start-task']});assert.equal(result.status,400)
 result=await request({...f.bootstrap,action:'p0-read',actor:{kind:'human'}});assert.equal(result.status,400)
 result=await request('{broken');assert.equal(result.status,400);assert.equal(result.body.error.code,'INVALID_JSON')
 result=await request({action:'context',workspaceId:'fixture-root'});assert.equal(result.status,200);assert.equal(result.body.ok,true)
 assert.deepEqual(calls,[]);assert.ok(entry.pathname.endsWith('/src/index.js'));console.log(JSON.stringify({entry:entry.href,sha256:createHash('sha256').update(await readFile(entry)).digest('hex'),dependency:'test-only Schema stub',controlCalls:calls.length}))
})
