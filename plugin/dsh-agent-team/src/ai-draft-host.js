import {randomUUID} from 'node:crypto'

export function draftError(code,status=503){return Object.assign(new Error(code),{code,status})}
const check=signal=>signal?.throwIfAborted()
// Only documented text chunks are consumed; tools and reasoning never execute.
export async function collectDraftText(stream,signal){
  const blocks=new Map();let finish=null,size=0
  for await(const chunk of stream){
    check(signal)
    if(!chunk||typeof chunk!=='object')continue
    if(chunk.type==='finish'){if(finish!==null)throw draftError('MODEL_GENERATION_FAILED');finish=chunk.reason?.kind??'error';continue}
    if(finish!==null)continue
    if(!['block-start','text-delta','block-end'].includes(chunk.type)||!Number.isInteger(chunk.index))continue
    if(chunk.index<0)continue
    if(!blocks.has(chunk.index)){if(blocks.size>=256)throw draftError('DRAFT_SCHEMA_INVALID',422);blocks.set(chunk.index,{text:'',type:null,closed:false})}
    const block=blocks.get(chunk.index);if(block.closed)continue
    if(chunk.type==='block-start')block.type=chunk.blockType
    if(chunk.type==='text-delta'&&(block.type===null||block.type==='text')){block.type='text';block.text+=typeof chunk.text==='string'?chunk.text:''}
    if(chunk.type==='block-end'){block.type=chunk.block?.type;block.text=block.type==='text'&&typeof chunk.block.text==='string'?chunk.block.text:'';block.closed=true}
    size=[...blocks.values()].reduce((n,b)=>n+b.text.length,0)
    if(size>100000)throw draftError('DRAFT_SCHEMA_INVALID',422)
  }
  check(signal)
  if(finish!=='stop')throw draftError(finish==='aborted'?'DRAFT_CANCELLED':'MODEL_GENERATION_FAILED',finish==='aborted'?409:503)
  return [...blocks.values()].filter(b=>b.type==='text').map(b=>b.text).join('')
}

export function createAiDraftHost({lookup=()=>undefined,catalog,resolveCallConfig,runModel}){
  let route=null
  function services(){const llm=lookup('llm'),controller=lookup('sessionController');return {llm,controller,defaults:lookup('agentDefaultModel'),catalog:catalog??(typeof controller?.modelCatalog==='function'?()=>controller.modelCatalog():undefined),resolve:resolveCallConfig??(typeof llm?.resolveCallConfig==='function'?(selection,signal)=>llm.resolveCallConfig(selection,signal):undefined)}}
  function available(){try{const {llm,defaults,catalog,resolve}=services();return [runModel??llm?.prepareCall,resolve,catalog,defaults?.currentSelection].every(x=>typeof x==='function')}catch{return false}}
  async function resolveModel(signal){
    check(signal);if(!available())throw draftError('MODEL_SERVICES_UNAVAILABLE')
    const {defaults,catalog,resolve}=services()
    try{
      const selection=await defaults.currentSelection()
      if(!selection||typeof selection.provider!=='string'||typeof selection.model!=='string')throw draftError('MODEL_REQUIRED',409)
      const raw=await catalog();check(signal)
      const groups=Array.isArray(raw)?raw:raw?.groups??[]
      const listed=groups.find(g=>g?.id===selection.provider)?.models?.find(m=>m?.id===selection.model)
      if(!listed)throw draftError('MODEL_CATALOG_UNAVAILABLE')
      if(selection.reasoningEffort&&!listed.reasoning?.efforts?.some(e=>e.id===selection.reasoningEffort))throw draftError('MODEL_CATALOG_UNAVAILABLE')
      const chosen={provider:selection.provider,model:selection.model,...(typeof selection.reasoningEffort==='string'?{reasoningEffort:selection.reasoningEffort}:{})}
      const resolved=await resolve(chosen,signal);check(signal)
      if(resolved?.provider!==chosen.provider||resolved?.model!==chosen.model)throw draftError('MODEL_CATALOG_UNAVAILABLE')
      route=`${chosen.provider}/${chosen.model}`
      return {selection:chosen,modelRoute:route}
    }catch(error){if(signal?.aborted)throw error;if(['MODEL_REQUIRED','MODEL_CATALOG_UNAVAILABLE'].includes(error.code))throw error;throw draftError('MODEL_CATALOG_UNAVAILABLE')}
  }
  return {
    available,resolveModel,modelRoute:()=>route,
    async runModel(model,messages,signal){
      try{
        check(signal)
        if(typeof runModel==='function')return await runModel(model.selection,messages,signal)
        const {llm}=services()
        const call=await llm.prepareCall({...model.selection,maxTokens:4096},signal)
        check(signal)
        return await collectDraftText(call.stream({...call.config,system:messages.system,messages:[{id:randomUUID(),role:'user',content:[{type:'text',text:messages.input}],source:{kind:'dsh-agent-team-draft'}}],signal}),signal)
      }catch(error){if(signal?.aborted)throw error;if(['DRAFT_SCHEMA_INVALID','DRAFT_CANCELLED','MODEL_GENERATION_FAILED'].includes(error.code))throw error;throw draftError('MODEL_GENERATION_FAILED')}
    },
  }
}
