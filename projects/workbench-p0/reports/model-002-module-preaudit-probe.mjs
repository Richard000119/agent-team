import {mkdtempSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {createDispatchStore} from '../../../plugin/dsh-agent-team/src/model-dispatch-store.js'
import {createModelDispatchApi} from '../../../plugin/dsh-agent-team/src/model-dispatch-api.js'
const store=createDispatchStore({root:mkdtempSync(join(tmpdir(),'model-preaudit-'))})
let calls=0,observation=null
const prompt='isolated fake only'
const source={taskVersionToken:'v',templateVersion:'cli-worker-v1',templateHash:'t',promptText:prompt,promptHash:'sha256:'+createHash('sha256').update(prompt).digest('hex')}
const api=createModelDispatchApi({store,authorize:async()=>true,resolveContext:async()=>({fingerprint:'f',binding:{},parent:{id:'r'},cwd:'fake-temp',maxDepth:1}),resolveDispatchPrompt:async()=>source,dispatchTimeoutMs:5,adapter:{resolveSelection:async x=>x,dispatch:async()=>{calls++;return new Promise(()=>{})}},observeChild:async d=>observation&&({...observation,childSessionId:d.childId,route:d.expected})})
const input={action:'prepare',workspaceId:'w',rootSessionId:'r',taskRef:{taskId:'t'},expectedTaskVersionToken:'v',choice:{mode:'explicit',selection:{provider:'p',model:'m'}},requestId:'p1'}
async function confirm(p,id){return api.request({action:'confirm',previewId:p.previewId,previewHash:p.previewHash,requestId:id,confirmed:true})}
const p1=(await api.request(input)).data,d1=await confirm(p1,'c1')
const same=await confirm(p1,'c2')
console.log('SAME_PREVIEW_DIFFERENT_REQUEST calls='+calls+' sameChild='+(same.data.childId===d1.data.childId))
const p2=(await api.request({...input,requestId:'p2'})).data,d2=await confirm(p2,'c3')
console.log('NEW_PREPARE_SAME_TASK_WHILE_UNKNOWN calls='+calls+' distinctChild='+(d1.data.childId!==d2.data.childId)+' statuses='+d1.data.status+','+d2.data.status)
for(const seq of [{requestSeq:-1,headerSeq:0},{requestSeq:0,headerSeq:0},{requestSeq:1,headerSeq:2}]){observation=seq;console.log('OBSERVATION '+JSON.stringify(seq)+' RESULT '+JSON.stringify(await api.request({action:'status',dispatchId:d1.data.dispatchId})))}
store.close()
