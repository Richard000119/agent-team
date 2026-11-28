import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,appendFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import {sessionPickerReason,sessionPickerData,renderSessionPicker} from '../src/session-picker.js'
import {clientBundle} from '../scripts/client-bundle.mjs'

const overall={bindingId:'a',sessionId:'sa',workspaceId:'wa',slot:'overall-commander',revision:1,modelState:'ready'}
const project={bindingId:'b',sessionId:'sb',workspaceId:'wb',slot:'project-commander',revision:2,modelState:'ready'}
test('direction and model reasons follow service codes with binding > direction > model priority',()=>{
  const cases=[
    [overall,overall,'SELF_DELIVERY_DENIED'],
    [overall,{...overall,bindingId:'other',sessionId:'other',modelState:'model-required'},'COMMAND_MESSAGE_DIRECTION_DENIED'],
    [project,{...project,bindingId:'other',sessionId:'other',workspaceId:'wc',modelState:'model-required'},'COMMAND_MESSAGE_CROSS_PROJECT_DENIED'],
    [overall,{...project,modelState:'model-required'},'MODEL_REQUIRED'],
    [overall,project,''],[project,overall,''],[null,project,'IDENTITY_REQUIRED'],
  ]
  for(const [source,row,expected] of cases)assert.equal(sessionPickerReason({source,row,bindings:[row]}),expected)
  assert.equal(sessionPickerReason({source:overall,row:{...project,revision:1},bindings:[project]}),'BINDING_STALE')
  assert.equal(sessionPickerReason({source:overall,row:project,bindings:[project],bindingsFresh:false}),'STORAGE_UNAVAILABLE')
  assert.equal(sessionPickerReason({source:overall,row:{...project,slot:'fake'},bindings:[project]}),'BINDING_INVALID')
})
test('known service failures remain explanatory and cannot authorize a row',()=>{
  for(const code of ['SESSION_ARCHIVED','SESSION_NOT_FOUND','DISPOSED','HOST_UNAVAILABLE','DELIVERY_UNAVAILABLE','MANAGEMENT_FORBIDDEN']){
    const row={...project,error:{code}}
    assert.equal(sessionPickerReason({row,source:overall,bindings:[row]}),code)
  }
})

test('unfamiliar service failure remains disabled with the returned reason instead of granting eligibility',()=>{
  const row={...project,error:{code:'READ_FORBIDDEN',message:'当前工作区不允许读取'}}
  const data=sessionPickerData({kind:'target',bindings:[overall,row],source:overall,chosen:row,query:'READ_FORBIDDEN'})
  assert.equal(sessionPickerReason({row,source:overall,bindings:[row]}),'READ_FORBIDDEN')
  assert.equal(data.chosenValid,false)
  const item=data.groups.flatMap(group=>group.items).find(item=>item.row.bindingId===row.bindingId)
  assert.equal(item.code,'READ_FORBIDDEN')
  assert.match(item.label,/当前工作区不允许读取/)
})
test('stale choice coexists with refreshed endpoint without selecting the new revision implicitly',()=>{
  const old={...project,revision:1}
  const data=sessionPickerData({kind:'target',bindings:[overall,project],source:overall,chosen:old})
  const items=data.groups.flatMap(g=>g.items)
  assert.equal(data.chosenValid,false)
  assert.ok(items.some(item=>item.value==='b'&&!item.code))
  assert.ok(items.some(item=>item.value.startsWith('stale:')&&item.code==='BINDING_STALE'))
  assert.equal(new Set(items.map(item=>item.value)).size,items.length)
})
test('search by role/name/workspace/model preserves selected endpoint while all forbidden rows stay disabled',()=>{
  const rows=[overall,project,...Array.from({length:26},(_,i)=>({...project,bindingId:`b${i}`,sessionId:`session-${i}`}))]
  const roots=rows.map(row=>({sessionId:row.sessionId,title:'同名会话'}))
  const props={kind:'target',bindings:rows,source:overall,chosen:project,roots,workspaces:[{id:'wb',title:'业务工作区'}]}
  assert.equal(sessionPickerData({...props,query:'同名会话'}).matchCount,28)
  assert.equal(sessionPickerData({...props,query:'业务工作区'}).matchCount,27)
  assert.equal(sessionPickerData({...props,query:'模型就绪'}).matchCount,28)
  const filtered=sessionPickerData({...props,query:'no match'})
  assert.equal(filtered.hiddenChoice,true);assert.equal(filtered.groups.flatMap(g=>g.items)[0].value,'b')
  const self=sessionPickerData({...props,query:'sa'}).groups.flatMap(g=>g.items).find(item=>item.row.sessionId==='sa')
  assert.equal(self.code,'SELF_DELIVERY_DENIED')
})
test('renderer owns native search/select, blocks forged option selection and exposes full ID copy callbacks',()=>{
  const nodes=[];const copied=[],chosen=[]
  const h=(type,props,...children)=>{const node={type,props:props||{},children};nodes.push(node);return node}
  renderSessionPicker({h,kind:'target',bindings:[overall,project],source:overall,chosen:project,query:'',roots:[],workspaces:[],bindingsFresh:true,busy:false,onQuery(){},onChoose:r=>chosen.push(r),onCopy:value=>copied.push(value)})
  const select=nodes.find(n=>n.type==='select')
  assert.equal(nodes.find(n=>n.type==='option'&&n.props.value==='b').children.join(''),'模型就绪')
  assert.equal(nodes.find(n=>n.type==='strong').children.join(''),'项目指挥')
  select.props.onChange({target:{value:'a'}});assert.equal(chosen.length,0)
  select.props.onChange({target:{value:'b'}});assert.equal(chosen[0].sessionId,'sb')
  const copies=nodes.filter(n=>n.type==='button'&&n.props['aria-label']?.startsWith('复制'))
  assert.equal(copies.length,3);copies.forEach(n=>{assert.equal(n.props.type,'button');n.props.onClick()})
  assert.deepEqual(copied,['sb','b','wb'])
})
test('actual built artifact is byte identical and loads the extracted picker without unresolved ESM',()=>{
  const bundle=clientBundle();assert.equal(bundle,readFileSync(new URL('../lib/client.js',import.meta.url),'utf8'))
  let registration;vm.runInNewContext(bundle,{window:{__ModuleLoader__:{load:r=>registration=r}}})
  assert.equal(typeof registration.factory(()=>({})).apply,'function')
  assert.doesNotMatch(bundle,/^\s*(?:import|export)\s/m)
})
test('bundle denies unknown exports and imports in the picker module',async t=>{
  const dir=mkdtempSync(join(tmpdir(),'picker-bundle-'));t.after(()=>rmSync(dir,{recursive:true,force:true}))
  for(const folder of ['src','scripts'])mkdirSync(join(dir,folder))
  writeFileSync(join(dir,'package.json'),'{"type":"module"}')
  for(const file of ['src/client.js','src/role-binding-form.js','src/draft-editor-state.js','src/session-picker.js','src/dispatch-form.js','src/org-binding-form.js','src/draft-editor.js','src/member-topology.js','src/batch-draft.js','scripts/client-bundle.mjs'])copyFileSync(new URL('../'+file,import.meta.url),join(dir,file))
  const module=await import(pathToFileURL(join(dir,'scripts/client-bundle.mjs')))
  for(const added of ['\nexport const surprise = true\n',"\nimport extra from './external.js'\n"]){
    copyFileSync(new URL('../src/session-picker.js',import.meta.url),join(dir,'src/session-picker.js'))
    appendFileSync(join(dir,'src/session-picker.js'),added)
    assert.throws(()=>module.readClientSource(),/Unsupported session picker dependency/)
  }
})
