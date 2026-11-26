import {appendFile} from 'node:fs/promises'
import {join} from 'node:path'
import {dispatchFixture} from './task-dispatch-fixtures.mjs'

const [root,operationId,mode]=process.argv.slice(2)
const host=await dispatchFixture(null,{rootPath:root})
host.behavior(async request=>{
  await appendFile(join(root,'host-calls.jsonl'),JSON.stringify({operationId:request.requestId,pid:process.pid})+'\n')
  if(mode==='crash')process.exit(23)
  return {accepted:true}
})
process.send({ready:true})
process.once('message',async()=>{
  try{
    const result=await host.send({operationId})
    await host.close();process.send({result});process.disconnect()
  }catch(error){process.send({error:error.message});process.exitCode=1;process.disconnect()}
})
