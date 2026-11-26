import {readBody} from './core.js'
import {draftError} from './ai-draft-host.js'
import {safeDraftFields} from './ai-draft-service.js'

export function createAiDraftRoute({service,headers={'cache-control':'no-store'}}){
  return {path:'/api/agent-team/ai-draft',methods:['POST'],requestBody:'buffered',async handle(request){
    try{
      const body=await readBody(request)
      if(body.contractVersion!==1)throw draftError('CONTRACT_VERSION_REQUIRED',400)
      const {contractVersion,action,...input}=body;let data
      if(action==='ai-draft-generate')data=await service.generate(input,{signal:request.signal})
      else if(['ai-draft-status','ai-draft-cancel'].includes(action)){
        if(Object.keys(input).some(k=>!['workspaceId','requestId'].includes(k))||typeof input.workspaceId!=='string'||!input.workspaceId||typeof input.requestId!=='string'||!input.requestId)throw draftError('INVALID_FIELD',400)
        data=await service[action==='ai-draft-status'?'status':'cancel'](input.requestId,input.workspaceId)
      }else throw draftError('INVALID_FIELD',400)
      return Response.json({ok:true,data},{headers})
    }catch(error){const status=error?.status>=400&&error.status<=599?error.status:503;const code=status===413?'BODY_TOO_LARGE':/^[A-Z][A-Z0-9_]+$/.test(error?.code??'')?error.code:status===400?'INVALID_FIELD':status===403?'WORKSPACE_FORBIDDEN':'STORAGE_UNAVAILABLE';const fields=safeDraftFields(error?.fields);return Response.json({ok:false,error:{code,message:code,...(fields.length?{fields}:{})},status},{status,headers})}
  }}
}
