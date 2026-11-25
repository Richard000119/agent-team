import { readFile,writeFile,rename,mkdir } from 'node:fs/promises'
import { join } from 'node:path'
import { randomUUID } from 'node:crypto'
import { fail,text } from './core.js'

export function attentionStore(root) {
 const dir=join(root,'.agent-team-manager');const path=join(dir,'attention.json');let chain=Promise.resolve()
 async function read(){try {const data=JSON.parse(await readFile(path,'utf8'));if(!Array.isArray(data?.items) || data.items.some(item=>!item || typeof item.id!=='string' || typeof item.workspaceId!=='string' || !['decision','review','blocked'].includes(item.kind) || !['open','resolved'].includes(item.status)))throw Error('事项记录格式损坏');return data} catch(e){if(e.code==='ENOENT')return {items:[]};throw e}}
 return {
  async list(){await chain;return (await read()).items},
  mutate(workspaceId,body){
   const operation=async()=>{
    const data=await read();let item
    if(body.operation==='create'){
     if(!['decision','review','blocked'].includes(body.kind))throw fail('请选择明确的事项类型')
     if(body.priority!==undefined&&!['P0','P1','P2','P3'].includes(body.priority))throw fail('优先级必须为P0-P3')
      item={id:randomUUID(),...(body.priority?{priority:body.priority}:{}),workspaceId,kind:body.kind,title:text(body.title,'事项标题',200),detail:text(body.detail,'事项说明',12000),source:'explicit',status:'open',createdAt:new Date().toISOString()};data.items.push(item)
    }else if(body.operation==='resolve'){
     item=data.items.find(row=>row.id===body.id && row.workspaceId===workspaceId)
     if(!item)throw fail('事项不存在',404)
     if(item.status!=='open')throw fail('事项已处理，请刷新查看记录',409)
     item.response=text(body.response,'处理意见',12000);item.status='resolved';item.resolvedAt=new Date().toISOString()
    }else throw fail('不支持的事项操作')
    await mkdir(dir,{recursive:true});const temp=join(dir,`attention-${randomUUID()}.tmp`)
    await writeFile(temp,JSON.stringify(data,null,2),'utf8');await rename(temp,path)
    return {ok:true,item}
   }
   const result=chain.then(operation);chain=result.then(()=>{},()=>{});return result
  }
 }
}
