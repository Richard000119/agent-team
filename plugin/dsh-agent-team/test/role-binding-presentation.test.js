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
    button:(label,onClick,disabled)=>h('button',{onClick,disabled},label),pendingCandidate:false,
    onInspectEnsure:noop,onInspectBind:noop,onAbandonEnsure:noop,onAbandonBind:noop,
    label:x=>String(x),candidateModelState:'ready',repairEligible:false,canRepair:false,
    onCheckModel:noop,onRepairModel:noop,...extra})
}
test('operation errors belong only to their action section and remain live alerts',()=>{
  const sections=form({ensureError:'ENSURE_FAILED',bindError:'BIND_FAILED'})
  for (const [index,own,other] of [[1,'ENSURE_FAILED','BIND_FAILED'],[2,'BIND_FAILED','ENSURE_FAILED']]) {
    assert.equal(nodes([sections[index]]).filter(n=>n.props.role==='alert' && text(n)===own).length,1)
    assert.equal(text(sections[index]).includes(other),false)
  }
  const binding=form({bindBlocked:'请核对候选会话'})[2]
  assert.equal(nodes([binding]).some(n=>n.props.role==='alert'),false)
  assert.ok(nodes([binding]).some(n=>n.props.role==='status' && text(n).includes('下一步')))
})
test('settled diagnostics collapse while uncertain recovery and model repair stay expanded',()=>{
  const receipt=state=>({operationId:'original-id',operation:{state,sessionId:'original-session',modelState:'ready'}})
  for(const state of ['created','unknown','reserved']) {
    const tree=nodes(form({rootWork:receipt(state)}))
    const recovery=tree.find(n=>n.type==='details' && text(n.children[0])==='会话操作与查证')
    assert.equal(recovery.props.open,state!=='created')
    assert.ok(text(recovery).includes('original-session'))
    assert.ok(nodes([recovery]).some(n=>n.type==='button' && text(n)==='查证会话操作'))
  }
  for(const state of ['ready','model-required',null]) {
    const repair=nodes(form({candidateModelState:state})).find(n=>n.props['aria-label']==='候选模型核对与修复')
    assert.equal(repair.props.open,state!=='ready')
  }
  const optional=nodes(form()).filter(n=>n.type==='details' && ['当前绑定详情','复用会话说明','显示标题（可选）'].includes(text(n.children[0])))
  assert.equal(optional.length,3)
  assert.ok(optional.every(n=>!n.props.open))
})
test('primary verification stays outside disclosures and confirmations still gate binding',()=>{
  const findSubmit=tree=>nodes(tree).find(n=>n.type==='button' && n.props.type==='submit')
  const tree=form()
  const verification=findSubmit(tree)
  assert.equal(verification.props.className,'atw-primary')
  assert.equal(verification.props.disabled,false)
  assert.ok(nodes(tree).filter(n=>n.type==='details').every(n=>!nodes([n]).includes(verification)))
  for(const override of [{bindAck:false},{bindingsFresh:false},{expectedRevision:null},{rootWork:{operation:{state:'unknown'}}}]) {
    assert.equal(nodes(form(override)).find(n=>n.type==='button' && text(n)==='保存角色绑定').props.disabled,true)
  }
})
