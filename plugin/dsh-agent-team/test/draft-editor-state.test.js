import test from 'node:test'
import assert from 'node:assert/strict'
import { createDraftEditor,reduceDraftEditor } from '../src/draft-editor-state.js'

const editor=()=>createDraftEditor({contextKey:'workspace-A/task-1/message',text:'My original message'})
const request=(state,requestId)=>reduceDraftEditor(state,{type:'REQUEST',requestId})
const response=(pending,proposal={text:'Suggested message'})=>({type:'RESOLVE',...pending,proposal})
const apply=state=>reduceDraftEditor(state,{type:'APPLY'})

test('a generated draft stays a preview until adopted, and adoption can be undone',()=>{
  const original=editor()
  const waiting=request(original,'request-1')
  const preview=reduceDraftEditor(waiting,response(waiting.pending))
  assert.equal(preview.text,original.text)
  assert.equal(preview.proposal.text,'Suggested message')
  const adopted=apply(preview)
  assert.equal(adopted.text,'Suggested message')
  assert.equal(adopted.proposal,null)
  const undone=reduceDraftEditor(adopted,{type:'UNDO'})
  assert.equal(undone.text,original.text)
  assert.equal(undone.revision,2)
  assert.equal(apply(undone),undone)
})

test('manual editing during generation protects the new message against every old callback',()=>{
  const waiting=request(editor(),'request-1')
  const edited=reduceDraftEditor(waiting,{type:'EDIT',text:'My updated message'})
  for(const event of [response(waiting.pending),{type:'REJECT',...waiting.pending,error:'late failure'}]){
    assert.equal(reduceDraftEditor(edited,event),edited)
  }
  assert.equal(apply(edited).text,'My updated message')
})

test('manual editing after adoption cannot be overwritten by adoption undo',()=>{
  const waiting=request(editor(),'request-1')
  const adopted=apply(reduceDraftEditor(waiting,response(waiting.pending)))
  const edited=reduceDraftEditor(adopted,{type:'EDIT',text:'My final edited message'})
  assert.equal(reduceDraftEditor(edited,{type:'UNDO'}),edited)
})

test('only the newest request can provide a preview when results arrive out of order',()=>{
  const first=request(editor(),'request-1')
  const second=request(first,'request-2')
  assert.equal(reduceDraftEditor(second,response(first.pending)),second)
  const preview=reduceDraftEditor(second,response(second.pending,{text:'Newest suggestion'}))
  assert.equal(preview.proposal.text,'Newest suggestion')
  assert.equal(reduceDraftEditor(preview,response(second.pending)),preview)
  assert.equal(reduceDraftEditor(preview,response(first.pending)),preview)
})

test('a response must match request, context and revision independently',()=>{
  const waiting=request(editor(),'request-1')
  for(const change of [{requestId:'other'},{contextKey:'workspace-B/task-1/message'},{revision:1},{revision:'0'}]){
    assert.equal(reduceDraftEditor(waiting,{...response(waiting.pending),...change}),waiting)
  }
})

test('cancelled request IDs cannot be reused to revive an old response',()=>{
  const waiting=request(editor(),'request-1')
  const cancelled=reduceDraftEditor(waiting,{type:'CANCEL'})
  assert.equal(request(cancelled,'request-1'),cancelled)
  assert.equal(reduceDraftEditor(cancelled,response(waiting.pending)),cancelled)
  const retry=request(cancelled,'request-2')
  assert.equal(reduceDraftEditor(retry,response(waiting.pending)),retry)
  assert.equal(reduceDraftEditor(retry,response(retry.pending)).proposal.text,'Suggested message')
})

test('leaving and returning to a context never admits responses from its previous visit',()=>{
  const waiting=request(editor(),'request-1')
  const away=reduceDraftEditor(waiting,{type:'CONTEXT',contextKey:'workspace-B/task-1/message',text:'B message'})
  const back=reduceDraftEditor(away,{type:'CONTEXT',contextKey:waiting.contextKey,text:waiting.text})
  assert.equal(back.revision,2)
  assert.deepEqual(back.history,[])
  assert.equal(request(back,'request-1'),back)
  assert.equal(reduceDraftEditor(back,response(waiting.pending)),back)
  const fresh=request(back,'request-2')
  assert.equal(reduceDraftEditor(fresh,response(waiting.pending)),fresh)
})

test('discard and generation failure preserve manual content and allow a fresh request',()=>{
  let waiting=request(editor(),'request-1')
  const discarded=reduceDraftEditor(reduceDraftEditor(waiting,response(waiting.pending)),{type:'DISCARD'})
  assert.equal(discarded.text,editor().text)
  assert.equal(discarded.proposal,null)
  waiting=request(discarded,'request-2')
  const failed=reduceDraftEditor(waiting,{type:'REJECT',...waiting.pending,error:{code:'OFFLINE',message:'Try again'}})
  assert.equal(failed.text,editor().text)
  assert.deepEqual(failed.error,{code:'OFFLINE',message:'Try again'})
  assert.equal(failed.pending,null)
  assert.ok(request(failed,'request-3').pending)
})

test('each adoption can be undone, but changing context clears all adoption history',()=>{
  const base=editor()
  let state=base
  for(const [id,text] of [['one','Draft one'],['two','Draft two']]){
    state=request(state,id)
    state=apply(reduceDraftEditor(state,response(state.pending,{text})))
  }
  state=reduceDraftEditor(state,{type:'UNDO'})
  assert.equal(state.text,'Draft one')
  state=reduceDraftEditor(state,{type:'UNDO'})
  assert.equal(state.text,base.text)
  const switched=reduceDraftEditor(state,{type:'CONTEXT',contextKey:'B/task/role',text:'B content'})
  assert.equal(reduceDraftEditor(switched,{type:'UNDO'}),switched)
})

test('preview and failure metadata are copied rather than retained by reference',()=>{
  const waiting=request(editor(),'request-1')
  const proposal={text:'Suggestion',missingInformation:['Deadline'],contextRefs:['task-1']}
  const preview=reduceDraftEditor(waiting,response(waiting.pending,proposal))
  proposal.text='Changed externally'
  proposal.missingInformation.push('Changed')
  proposal.contextRefs[0]='other task'
  assert.deepEqual(preview.proposal.missingInformation,['Deadline'])
  assert.deepEqual(preview.proposal.contextRefs,['task-1'])
  assert.equal(preview.proposal.text,'Suggestion')
  const error={code:'FAILED',message:'Original failure'}
  const failed=reduceDraftEditor(waiting,{type:'REJECT',...waiting.pending,error})
  error.message='Changed externally'
  assert.equal(failed.error.message,'Original failure')
})

test('malformed drafts cannot corrupt the editable text or be adopted',()=>{
  for(const proposal of [null,{}, {text:7}, {text:'Suggestion',contextRefs:[{}]}, {text:'Suggestion',missingInformation:'missing'}]){
    const waiting=request(editor(),'request-1')
    const failed=reduceDraftEditor(waiting,response(waiting.pending,proposal))
    assert.equal(failed.text,waiting.text)
    assert.equal(failed.error.code,'INVALID_PROPOSAL')
    assert.equal(apply(failed),failed)
  }
})

test('duplicate or empty request IDs are no-ops and do not clear an active request or preview',()=>{
  const waiting=request(editor(),'request-1')
  for(const requestId of ['request-1','',null,7,'  '])assert.equal(request(waiting,requestId),waiting)
  const preview=reduceDraftEditor(waiting,response(waiting.pending))
  assert.equal(request(preview,'request-1'),preview)
})

test('reducers accept frozen state and do not mutate prior snapshots',()=>{
  const freeze=value=>{
    if(value&&typeof value==='object'){
      Object.values(value).forEach(freeze)
      Object.freeze(value)
    }
    return value
  }
  const base=freeze(editor())
  const waiting=freeze(request(base,'request-1'))
  const preview=freeze(reduceDraftEditor(waiting,response(waiting.pending)))
  const adopted=freeze(apply(preview))
  assert.equal(base.pending,null)
  assert.equal(waiting.proposal,null)
  assert.equal(preview.text,base.text)
  assert.equal(reduceDraftEditor(adopted,{type:'UNDO'}).text,base.text)
  assert.equal(reduceDraftEditor(base,{type:'EDIT',text:5}),base)
  assert.equal(reduceDraftEditor(base,{type:'CONTEXT',contextKey:'B'}),base)
  assert.equal(reduceDraftEditor(base,{type:'UNKNOWN'}),base)
})

test('construction rejects missing context and non-string text instead of silently losing user content',()=>{
  assert.throws(()=>createDraftEditor(),TypeError)
  assert.throws(()=>createDraftEditor({contextKey:' '}),TypeError)
  assert.throws(()=>createDraftEditor({contextKey:'A',text:1}),TypeError)
  assert.equal(createDraftEditor({contextKey:'A'}).text,'')
})
