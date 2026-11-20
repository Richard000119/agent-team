import { spawn } from 'node:child_process'
import { fileURLToPath } from 'node:url'
import { validatePayloadShape } from './p0-contract.js'

export function runP0Python({root,python,script,input,timeout=30000}) {
  const raw=JSON.stringify(input)
  if(Buffer.byteLength(raw)>1000000) return Promise.resolve({ok:false,status:413,error:{code:'BODY_TOO_LARGE',message:'请求超过大小限制',fields:[],currentRevision:null,retryable:false}})
  return new Promise(resolve=>{
    let settled=false,size=0,errSize=0;const out=[];const unknown=()=>finish({ok:false,status:503,error:{code:'STORAGE_RESULT_UNKNOWN',message:'存储结果未知；保留输入并用原requestId查询',fields:[],currentRevision:null,retryable:true}})
    const child=spawn(python,['-X','utf8',fileURLToPath(new URL(script,import.meta.url)),'--root',root],{shell:false,windowsHide:true,stdio:['pipe','pipe','pipe'],env:{...process.env,PYTHONDONTWRITEBYTECODE:'1',PYTHONUTF8:'1'}})
    const timer=setTimeout(()=>{child.kill();unknown()},timeout)
    function finish(value){if(settled)return;settled=true;clearTimeout(timer);resolve(value)}
    child.on('error',()=>finish({ok:false,status:503,error:{code:'STORAGE_UNAVAILABLE',message:'Python存储进程无法启动',fields:[],currentRevision:null,retryable:true}}))
    child.stdin.on('error',unknown)
    child.stderr.on('data',chunk=>{errSize+=chunk.length;if(errSize>50000){child.kill();unknown()}})
    child.stdout.on('data',chunk=>{size+=chunk.length;if(size>12000000){child.kill();unknown()}else out.push(chunk)})
    child.on('close',()=>{try{finish(JSON.parse(Buffer.concat(out).toString('utf8')))}catch{unknown()}})
    child.stdin.end(raw)
  })
}
export function p0Store({root,python,confirmAuthority=null}) {
  const observedMissing=new Set(); let knownSlugs=new Set()
  return {async request(action,input={}) {
    if(action==='p0-draft-save') {const fields=validatePayloadShape(input.payload);if(fields.length)return {ok:false,status:400,error:{code:fields[0].code,message:'计划字段不合法',fields,currentRevision:null,retryable:false}}}
    const trusted={...input}; delete trusted._authority;delete trusted._observedMissing
    trusted._observedMissing=[...observedMissing]
    if(['p0-reference-freeze','p0-plan-confirm'].includes(action) && confirmAuthority) trusted._authority=await confirmAuthority({action,workspaceId:input.workspaceId})
    const result=await runP0Python({root,python,script:'./p0-store.py',input:{...trusted,action}})
    if(action==='p0-read'&&result.ok){const slugs=new Set(result.data.missions.map(m=>m.slug));for(const slug of knownSlugs)if(!slugs.has(slug))observedMissing.add(slug);knownSlugs=slugs;for(const m of result.data.missions)if(observedMissing.has(m.slug))m.identityStatus='identity_conflict'}
    if(action==='p0-bind'&&result.ok&&input.mode==='new-generation')observedMissing.delete(input.targetSlug)
    return result
  }}
}
