import { readFile,writeFile,mkdir,rename,rm,open } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fail,text } from './core.js'
import { withStoreFileLock, writeAtomicFile } from './store-file-lock.js'
const fields=['goal','stack','architecture','development','execution','plan','knownIssues']
// One plugin instance owns a serialized management metadata log. Observed Runtime data is never written here.
export function managerStore(root,options={}){
 const dir=join(root,'.agent-team-manager'),path=join(dir,'management.json'),lockPath=join(dir,'management.lock');let chain=Promise.resolve()
 // A TEST-ONLY seam. `onMutate` runs INSIDE the critical window — after
 // the read and before the write — which is the only place where a delay
 // makes two processes' read-modify-write windows genuinely overlap.
 //
 // The product never passes it. It exists so the concurrency test can
 // make the collision deterministic instead of probable: a test that
 // fails 1 time in 25 is a flaky test, and a flaky test is a defect.
 const onMutate=typeof options.onMutate==='function'?options.onMutate:null
 function current(data,id){return Object.hasOwn(data.contexts,id)?data.contexts[id]:undefined}

 async function read(){try{const data=JSON.parse(await readFile(path,'utf8'));if(!data||!Array.isArray(data.commands)||!data.contexts||typeof data.contexts!=='object'||Array.isArray(data.contexts))throw Error('管理数据格式损坏');return data}catch(e){if(e.code==='ENOENT')return {contexts:{},commands:[]};throw e}}
 function mutate(fn){const result=chain.then(async()=>{
  await mkdir(dir,{recursive:true})
  const fsBindings={open,readFile,writeFile,rename,rm}
  const sleep=ms=>new Promise(r=>setTimeout(r,ms))
  return withStoreFileLock(lockPath,async()=>{
    // Read INSIDE the lock: the snapshot we act on is now the only one.
    const before=await read()
    if(onMutate)await onMutate(before)
    const value=await fn(before)
    await writeAtomicFile(path,JSON.stringify(before,null,2),{tempPrefix:'management',fs:fsBindings,sleep})
    return value
  },{busyMessage:'管理数据存储被其他进程占用，请稍后重试',fs:fsBindings,now:()=>Date.now(),sleep})
 });chain=result.then(()=>{},()=>{});return result}
 return {
   async taskAcceptances(workspaceId,slug){await chain;return ((await read()).taskAcceptances||[]).filter(row=>row.workspaceId===workspaceId&&row.slug===slug)},
   recordTaskAcceptance(input){return mutate(data=>{
    if(input.confirmed!==true)throw fail('请显式确认用户验收操作',400,'CONFIRM_REQUIRED')
    if(!['accepted','changes_requested'].includes(input.decision))throw fail('不支持的用户验收结论')
    const record={workspaceId:text(input.workspaceId,'workspaceId',200),slug:text(input.slug,'slug',200),taskId:text(input.taskId,'taskId',200),submissionKey:text(input.submissionKey,'submissionKey',200),decision:input.decision,note:typeof input.note==='string'?input.note.trim():'',requestId:text(input.requestId,'requestId',200)}
    if(record.note.length>4000)throw fail('验收备注不能超过4000字符')
    data.taskAcceptances=data.taskAcceptances||[]
    const previous=data.taskAcceptances.find(row=>row.workspaceId===record.workspaceId&&row.slug===record.slug&&row.taskId===record.taskId&&row.requestId===record.requestId)
    if(previous){if(Object.keys(record).some(key=>previous[key]!==record[key]))throw fail('同一请求ID不能用于不同验收操作',409);return previous}
    const result={...record,id:randomUUID(),at:new Date().toISOString(),source:'workbench-explicit-request',identityVerified:false}
    data.taskAcceptances.push(result);return result
   })},
  async commands(){await chain;return (await read()).commands},
  async context(id){await chain;return current(await read(),id)||{decisions:[],source:'manual',updatedAt:null}},
  saveContext(id,input){return mutate(data=>{if(!input||typeof input!=='object'||Array.isArray(input))throw fail('项目背景必须为对象');const result={...current(data,id),source:'manual',updatedAt:new Date().toISOString()};for(const key of fields){if(input[key]!==undefined){if(typeof input[key]!=='string'||input[key].length>12000)throw fail(`${key}不能超过12000字符`);result[key]=input[key].trim()}}result.decisions=result.decisions||[];Object.defineProperty(data.contexts,id,{value:result,enumerable:true,writable:true,configurable:true});return result})},
  addDecision(id,value){const content=text(value,'技术决策',12000);return mutate(data=>{const context=current(data,id)||{source:'manual',decisions:[]};context.decisions=[...(context.decisions||[]),{id:randomUUID(),text:content,time:new Date().toISOString()}];context.updatedAt=new Date().toISOString();Object.defineProperty(data.contexts,id,{value:context,enumerable:true,writable:true,configurable:true});return context})},
  reserve(command){return mutate(data=>{const existing=data.commands.find(row=>row.workspaceId===command.workspaceId&&row.requestId===command.requestId);if(existing){if(existing.fingerprint!==command.fingerprint)throw fail('同一请求ID不能用于不同命令',409,'REQUEST_ID_CONFLICT');return {existing:true,command:existing}}const record={...command,id:randomUUID(),createdAt:new Date().toISOString(),status:'submitted',outcome:{status:'unverified',note:'尚无关联执行结果证据；接收命令不代表完成'}};data.commands.push(record);return {existing:false,command:record}})},
  async findCommand(workspaceId,operationId){await chain;return (await read()).commands.find(row=>row.workspaceId===workspaceId&&(row.operationId??row.requestId)===operationId)??null},
  finishDelivery(id,patch){return mutate(data=>{const command=data.commands.find(row=>row.id===id);if(!command)throw fail('命令记录不存在',404,'OPERATION_NOT_FOUND');if(command.status==='accepted'&&patch.status!=='accepted')return command;Object.assign(command,patch,{updatedAt:new Date().toISOString()});return command})},
  finish(id,patch){return mutate(data=>{const command=data.commands.find(row=>row.id===id);if(!command)throw fail('命令记录不存在',404);Object.assign(command,patch,{updatedAt:new Date().toISOString()});return command})}
 }
}
