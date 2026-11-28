import test from 'node:test'
import assert from 'node:assert/strict'
import {renderRoleBindingForm, rootOperationUncertain} from '../src/role-binding-form.js'

const h = (type, props, ...children) => ({type, props:props || {}, children:children.flat(Infinity).filter(x=>x!=null)})
const noop = () => {}
const text = node => Array.isArray(node) ? node.map(text).join('') : typeof node==='object' && node ? text(node.children) : String(node ?? '')
const nodes = tree => tree.flatMap(node => typeof node==='object' && node ? [node,...nodes(node.children || [])] : [])
function form(extra={}) {
  return renderRoleBindingForm({h,React:{Fragment:'fragment'},busy:false,workspaceId:'w',workspaceLabel:x=>x,
    capability:{roots:{inspect:true,create:true,bind:true}},slot:'project-commander',setSlot:noop,
    previous:null,expectedRevision:0,mode:'existing',setMode:noop,uncertain:rootOperationUncertain,
    rootWork:null,rootRows:[],sessionId:'session-existing',setSessionId:noop,title:'',setTitle:noop,
    providerOptions:[],provider:'provider',chooseProvider:noop,modelOptions:[],model:'model',chooseModel:noop,
    effortOptions:[],effort:'',setEffort:noop,catalogGroups:[],selectionAck:true,setSelectionAck:noop,
    canEnsure:()=>true,onEnsure:noop,bindWork:null,candidate:'session-existing',bindAck:true,setBindAck:noop,
    bindingsFresh:true,onBind:noop,canOpenConversation:true,openConversation:noop,
    section:'binding',flowStep:'choose',setFlowStep:noop,completionValid:false,onOpenMessages:noop,
    button:(label,onClick,disabled)=>h('button',{onClick,disabled},label),pendingCandidate:false,
    onInspectEnsure:noop,onInspectBind:noop,onAbandonEnsure:noop,onAbandonBind:noop,
    label:x=>String(x),candidateModelState:'ready',repairEligible:false,canRepair:false,
    onCheckModel:noop,onRepairModel:noop,...extra})
}
test('operation errors belong only to their action section and remain live alerts',()=>{
  // renderRoleBindingForm returns [recovery, flow]; the flow renders one step at a time, so
  // each error has to be checked inside the step it belongs to.
  const choose=form({ensureError:'ENSURE_FAILED',bindError:'BIND_FAILED',flowStep:'choose'})[1]
  assert.equal(nodes([choose]).filter(n=>n.props.role==='alert' && text(n)==='ENSURE_FAILED').length,1)
  assert.equal(text(choose).includes('BIND_FAILED'),false)
  const confirm=form({ensureError:'ENSURE_FAILED',bindError:'BIND_FAILED',flowStep:'confirm'})[1]
  assert.equal(nodes([confirm]).filter(n=>n.props.role==='alert' && text(n)==='BIND_FAILED').length,1)
  assert.equal(text(confirm).includes('ENSURE_FAILED'),false)
  // A blocked bind is an instruction, not an alert.
  const blocked=form({bindBlocked:'请核对候选会话',flowStep:'confirm'})[1]
  assert.equal(nodes([blocked]).some(n=>n.props.role==='alert'),false)
  assert.ok(nodes([blocked]).some(n=>n.props.role==='status' && text(n).includes('绑定暂不可用')))
})
test('settled diagnostics collapse while uncertain recovery and model repair stay expanded',()=>{
  const receipt=(state,extra={})=>({operationId:'original-id',operation:{state,sessionId:'original-session',modelState:'ready',...extra}})
  const findRecovery=tree=>tree.find(n=>n.type==='details' && n.props['aria-label']==='会话核对与恢复')
  // A settled operation with nothing left to reuse does not mount the recovery panel at all:
  // ordinary "choose a session first" gates are step instructions, not recovery work.
  assert.equal(findRecovery(nodes(form({rootWork:receipt('created')}))),undefined)
  for(const state of ['unknown','reserved']) {
    const recovery=findRecovery(nodes(form({rootWork:receipt(state)})))
    assert.ok(recovery,`recovery disclosure missing for ${state}`)
    assert.equal(recovery.props.open,true,`${state} uncertainty stays expanded`)
    assert.ok(text(recovery).includes('original-id'))
    assert.ok(nodes([recovery]).some(n=>n.type==='button' && text(n)==='查证会话操作'))
  }
  // An abandoned-but-reusable receipt keeps the panel reachable yet collapsed.
  const reusable=findRecovery(nodes(form({rootWork:receipt('created',{error:{code:'ABANDONED_BY_OPERATOR'}})})))
  assert.ok(reusable,'a reusable receipt must stay reachable')
  assert.equal(reusable.props.open,false)
  assert.ok(nodes([reusable]).some(n=>n.type==='button' && text(n)==='填入原会话 ID'))
  // A ready model needs no repair surface at all; anything else keeps it expanded.
  assert.equal(nodes(form({candidateModelState:'ready'})).find(n=>n.props['aria-label']==='候选模型核对与修复'),undefined)
  for(const state of ['model-required',null]) {
    const repair=nodes(form({candidateModelState:state})).find(n=>n.props['aria-label']==='候选模型核对与修复')
    assert.ok(repair,`model repair disclosure missing for ${state}`)
    assert.equal(repair.props.open,true)
  }
  const optional=nodes(form()).filter(n=>n.type==='details' && ['复用会话说明','显示标题（可选）'].includes(text(n.children[0])))
  assert.equal(optional.length,2)
  assert.ok(optional.every(n=>!n.props.open))
})
test('primary verification stays outside disclosures and confirmations still gate binding',()=>{
  const flow=form({flowStep:'choose'})[1]
  const verification=nodes([flow]).find(n=>n.type==='button' && n.props.type==='submit')
  assert.equal(verification.props.className,'atw-primary')
  assert.equal(verification.props.disabled,false)
  assert.ok(nodes([flow]).filter(n=>n.type==='details').every(n=>!nodes([n]).includes(verification)))
  for(const override of [{bindAck:false},{bindingsFresh:false},{expectedRevision:null},{rootWork:{operation:{state:'unknown'}}}]) {
    const save=nodes([form({flowStep:'confirm',...override})[1]]).find(n=>n.type==='button' && text(n)==='保存角色绑定')
    assert.equal(save.props.disabled,true)
  }
})
