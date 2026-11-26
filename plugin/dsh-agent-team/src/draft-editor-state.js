// Pure editing state only: no model, persistence, task or delivery operations.
// Request IDs are unique for the lifetime of this editor, including cancellation
// and context changes. Reusing an ID is a no-op, not a new generation request.
export function createDraftEditor({contextKey,text=''}={}){
  if(!validId(contextKey))throw new TypeError('contextKey must be a nonempty string')
  if(typeof text!=='string')throw new TypeError('text must be a string')
  return {contextKey,text,revision:0,pending:null,proposal:null,history:[],error:null,usedRequestIds:[]}
}

export function reduceDraftEditor(state,event){
  if(!event||typeof event!=='object')return state
  switch(event.type){
    case 'EDIT':
      if(typeof event.text!=='string')return state
      return {...state,text:event.text,revision:state.revision+1,pending:null,proposal:null,history:[],error:null}
    case 'CONTEXT':
      if(!validId(event.contextKey)||typeof event.text!=='string')return state
      // Keep the revision and ID ledger monotonic even when returning to an
      // earlier context. Old responses must never become current again.
      return {...state,contextKey:event.contextKey,text:event.text,revision:state.revision+1,pending:null,proposal:null,history:[],error:null}
    case 'REQUEST':
      if(!validId(event.requestId)||state.usedRequestIds.includes(event.requestId))return state
      return {...state,pending:{requestId:event.requestId,contextKey:state.contextKey,revision:state.revision},proposal:null,error:null,usedRequestIds:[...state.usedRequestIds,event.requestId]}
    case 'RESOLVE': {
      if(!matches(state,event))return state
      const proposal=copyProposal(event.proposal)
      if(!proposal)return {...state,pending:null,proposal:null,error:{code:'INVALID_PROPOSAL',message:'Draft response must contain text and string-list metadata'}}
      return {...state,pending:null,proposal:{...proposal,requestId:event.requestId,contextKey:event.contextKey,revision:event.revision},error:null}
    }
    case 'REJECT':
      if(!matches(state,event))return state
      return {...state,pending:null,proposal:null,error:copyError(event.error)}
    case 'CANCEL':
      return {...state,pending:null,proposal:null,error:null}
    case 'APPLY':
      if(!state.proposal||state.proposal.contextKey!==state.contextKey||state.proposal.revision!==state.revision)return state
      return {...state,text:state.proposal.text,revision:state.revision+1,pending:null,proposal:null,history:[...state.history,state.text],error:null}
    case 'DISCARD':
      return {...state,proposal:null,error:null}
    case 'UNDO':
      if(!state.history.length)return state
      return {...state,text:state.history[state.history.length-1],revision:state.revision+1,pending:null,proposal:null,history:state.history.slice(0,-1),error:null}
    default:
      return state
  }
}

function validId(value){return typeof value==='string'&&value.trim().length>0}

function matches(state,event){
  return !!state.pending&&event.requestId===state.pending.requestId&&event.contextKey===state.contextKey&&event.contextKey===state.pending.contextKey&&event.revision===state.revision&&event.revision===state.pending.revision
}

function copyProposal(proposal){
  if(!proposal||typeof proposal!=='object'||typeof proposal.text!=='string')return null
  const missingInformation=proposal.missingInformation??[]
  const contextRefs=proposal.contextRefs??[]
  if(!Array.isArray(missingInformation)||!missingInformation.every(value=>typeof value==='string'))return null
  if(!Array.isArray(contextRefs)||!contextRefs.every(value=>typeof value==='string'))return null
  return {text:proposal.text,missingInformation:[...missingInformation],contextRefs:[...contextRefs]}
}

function copyError(error){
  return {
    code:typeof error?.code==='string'?error.code:'DRAFT_FAILED',
    message:typeof error==='string'?error:typeof error?.message==='string'?error.message:'Draft generation failed',
  }
}
