import test from 'node:test'
import assert from 'node:assert/strict'
import { readFile } from 'node:fs/promises'
import { spawnSync } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { canonicalize,sha256Preview,validatePlan,validatePayloadShape,makePreview } from '../src/p0-contract.js'
import { python } from './helpers/p0-fixture.js'
const load=name=>readFile(new URL('./fixtures/p0-contract/'+name,import.meta.url),'utf8').then(JSON.parse)
test('canonical-v1 golden bytes match Python including codepoint ordering and JSON escaping',async()=>{
 const g=await load('canonical-golden.json');assert.equal(canonicalize(g.value),g.canonicalJson);assert.equal(sha256Preview(g.value),g.sha256)
 const script=`import importlib.util,sys,json\ns=importlib.util.spec_from_file_location('store',sys.argv[1]);m=importlib.util.module_from_spec(s);s.loader.exec_module(m);v=m.loads(sys.stdin.read());print(m.canonical(v));print(m.digest(v))`
 const result=spawnSync(python,['-X','utf8','-c',script,fileURLToPath(new URL('../src/p0-store.py',import.meta.url))],{input:JSON.stringify(g.value),encoding:'utf8'});assert.equal(result.status,0,result.stderr);assert.equal(result.stdout.trimEnd().replaceAll('\r\n','\n'),g.canonicalJson+'\n'+g.sha256)
 for(const v of [1.5,NaN,Infinity,undefined,{x:undefined},[undefined]])assert.throws(()=>canonicalize(v))
})
test('complete four-task fixture validates; every field participates in preview hash',async()=>{
 const v=await load('valid-plan.json');assert.deepEqual(validatePlan(v.payload,v.resolvedReferences),[]);assert.equal(sha256Preview(v.previewPayload),v.payloadHash)
 const preview=makePreview(v.scope,v.payload,v.resolvedReferences,v.previewPayload.sourceGuards);assert.equal(sha256Preview(preview),v.payloadHash)
 function leaves(obj,path=[]){return Object.entries(obj).flatMap(([k,x])=>x&&typeof x==='object'?leaves(x,[...path,k]):[[[...path,k],x]])}
 let changed=0;for(const [path,value]of leaves(v.payload)){if(typeof value!=='string')continue;const p=structuredClone(preview);let o=p.payload;for(const k of path.slice(0,-1))o=o[k];o[path.at(-1)]=value+'变';assert.notEqual(sha256Preview(p),v.payloadHash);changed++}assert.ok(changed>70)
 const p=structuredClone(v.payload);p.tasks[0].dependencyRowIds=['row-3'];assert.ok(validatePlan(p,v.resolvedReferences).some(e=>e.cyclePath?.length>=3))
 p.tasks[0].dependencyRowIds=['absent'];assert.ok(validatePlan(p,v.resolvedReferences).some(e=>e.code==='DEPENDENCY_INVALID'))
 p.tasks[0].dependencyRowIds=['row-0'];assert.ok(validatePlan(p,v.resolvedReferences).some(e=>e.code==='DEPENDENCY_INVALID'))
 const incomplete=await load('incomplete.json');assert.deepEqual(validatePayloadShape(incomplete),[]);assert.ok(validatePlan(incomplete).length)
 incomplete.mission.teamVersionIds=['fake'];assert.ok(validatePayloadShape(incomplete).length)
})
