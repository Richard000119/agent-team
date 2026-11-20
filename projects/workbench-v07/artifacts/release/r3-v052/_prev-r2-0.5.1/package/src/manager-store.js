import { readFile,writeFile,mkdir,rename } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fail,text } from './core.js'
const fields=['goal','stack','architecture','development','execution','plan','knownIssues']
// One plugin instance owns a serialized management metadata log. Observed Runtime data is never written here.
export function managerStore(root){
 const dir=join(root,'.agent-team-manager'),path=join(dir,'management.json');let chain=Promise.resolve()
 function current(data,id){return Object.hasOwn(data.contexts,id)?data.contexts[id]:undefined}
 async function read(){try{const data=JSON.parse(await readFile(path,'utf8'));if(!data||!Array.isArray(data.commands)||!data.contexts||typeof data.contexts!=='object'||Array.isArray(data.contexts))throw Error('管理数据格式损坏');return data}catch(e){if(e.code==='ENOENT')return {contexts:{},commands:[]};throw e}}
 function mutate(fn){const result=chain.then(async()=>{const data=await read();const value=await fn(data);await mkdir(dir,{recursive:true});const temp=join(dir,`management-${randomUUID()}.tmp`);await writeFile(temp,JSON.stringify(data,null,2),'utf8');await rename(temp,path);return value});chain=result.then(()=>{},()=>{});return result}
 return {
  async commands(){await chain;return (await read()).commands},
  async context(id){await chain;return current(await read(),id)||{decisions:[],source:'manual',updatedAt:null}},
  saveContext(id,input){return mutate(data=>{if(!input||typeof input!=='object'||Array.isArray(input))throw fail('项目背景必须为对象');const result={...current(data,id),source:'manual',updatedAt:new Date().toISOString()};for(const key of fields){if(input[key]!==undefined){if(typeof input[key]!=='string'||input[key].length>12000)throw fail(`${key}不能超过12000字符`);result[key]=input[key].trim()}}result.decisions=result.decisions||[];Object.defineProperty(data.contexts,id,{value:result,enumerable:true,writable:true,configurable:true});return result})},
  addDecision(id,value){const content=text(value,'技术决策',12000);return mutate(data=>{const context=current(data,id)||{source:'manual',decisions:[]};context.decisions=[...(context.decisions||[]),{id:randomUUID(),text:content,time:new Date().toISOString()}];context.updatedAt=new Date().toISOString();Object.defineProperty(data.contexts,id,{value:context,enumerable:true,writable:true,configurable:true});return context})},
  reserve(command){return mutate(data=>{const existing=data.commands.find(row=>row.workspaceId===command.workspaceId&&row.requestId===command.requestId);if(existing){if(existing.fingerprint!==command.fingerprint)throw fail('同一请求ID不能用于不同命令',409);return {existing:true,command:existing}}const record={...command,id:randomUUID(),createdAt:new Date().toISOString(),status:'submitted',outcome:{status:'unverified',note:'尚无关联执行结果证据；接收命令不代表完成'}};data.commands.push(record);return {existing:false,command:record}})},
  finish(id,patch){return mutate(data=>{const command=data.commands.find(row=>row.id===id);if(!command)throw fail('命令记录不存在',404);Object.assign(command,patch,{updatedAt:new Date().toISOString()});return command})}
 }
}
