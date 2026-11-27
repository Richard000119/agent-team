import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'

const source=readFileSync(new URL('../lib/client.js',import.meta.url),'utf8')
const nodes=tree=>!tree||typeof tree!=='object'?[]:[tree,...(tree.children||[]).flat(Infinity).flatMap(nodes)]
const text=tree=>Array.isArray(tree)?tree.map(text).join(''):tree&&typeof tree==='object'?text(tree.children||[]):String(tree??'')
test('operation guide has five steps, navigation only and a natural dialog with accessible close',()=>{
  let module,Panel,cursor=0,slots=[]
  const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children}),useState(initial){const i=cursor++;if(!(i in slots))slots[i]=typeof initial==='function'?initial():initial;return[slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]},useRef:v=>({current:v}),useCallback:f=>f,useEffect(){}}
  vm.runInNewContext(source,{window:{__ModuleLoader__:{load:m=>module=m}},console,AbortController,Intl,Date,URL})
  module.factory(()=>React).apply({desktopWorkbenches:{register:(_e,r)=>Panel=r},effect:f=>f()})
  const element=Panel({active:false,service:{},entry:{}})
  let tree=element.type(element.props)
  nodes(tree).find(n=>n.type==='button'&&text(n)==='操作指引').props.onClick()
  cursor=0;tree=element.type(element.props)
  const manager=nodes(tree).find(n=>n.type?.name==='Manager')
  assert.equal(manager.props.guideRequest,1,'tools opens the same Manager guide and capability gates')
  slots=[];cursor=0
  const render=()=>{cursor=0;return manager.type({...manager.props,workspaceId:'ws',active:false,enabled:false})}
  let view=render()
  nodes(view).find(n=>n.type==='button'&&text(n)==='操作指引').props.onClick()
  view=render()
  const guide=nodes(view).find(n=>n.type?.name==='OperationGuide')
  assert.ok(guide)
  let closed=0,navigated=0
  const content=guide.type({...guide.props,onClose:()=>closed++,onWorkspace:()=>navigated++,canBind:false,canDispatch:false})
  assert.equal(nodes(content).filter(n=>n.type==='li').length,5)
  assert.match(text(content),/accepted 仅代表已接收/)
  const open=nodes(content).find(n=>n.type==='button'&&text(n)==='查看工作区状态')
  open.props.onClick();assert.equal(closed,1);assert.equal(navigated,1)
  assert.equal(nodes(content).find(n=>n.type==='button'&&text(n)==='下发任务').props.disabled,true)
  const dialog=content.type(content.props={...content.props,children:content.children})
  const section=nodes(dialog).find(n=>n.props.role==='dialog')
  assert.ok(!section.props.className.includes('atw-modal-workspace'))
  const close=nodes(dialog).find(n=>n.type==='button'&&n.props['aria-label']==='关闭')
  assert.equal(close.props.title,'关闭');assert.equal(nodes(close).filter(n=>n.type==='svg').length,1)
  // Fake-hook state for the actual Manager's observed workspace snapshot.
  slots[8]={workspaceId:'ws',bindings:[{bindingId:'member',workspaceId:'ws',sessionId:'s1',slot:'role:coder',modelState:'ready'},{bindingId:'project',workspaceId:'ws',sessionId:'s2',slot:'project-commander'},{bindingId:'overall',workspaceId:'other',sessionId:'s3',slot:'overall-commander'}]}
  view=render()
  nodes(view).find(n=>n.type==='button'&&text(n)==='查看指挥身份').props.onClick()
  view=render()
  const identity=nodes(view).find(n=>n.type?.name==='Modal'&&n.props.title==='指挥身份与来源')
  const roles=nodes(identity).filter(n=>n.props.className==='atw-pill').map(text)
  assert.deepEqual(roles,['工作区 · 角色：coder','工作区 · 项目指挥','全局 · 总指挥'])
})

test('task prefill remains role neutral and preserves task context for member recipients',()=>{
  const original=readFileSync(new URL('../src/client.js',import.meta.url),'utf8')
  const code=original.match(/function instruction\(task\) \{[\s\S]*?\n    \}/)?.[0]
  assert.ok(code)
  const instruction=vm.runInNewContext('('+code+')',{workspace:{path:'D:/fixture'},project:{slug:'work',metadata:{goal:'用户目标'}},array:v=>Array.isArray(v)?v:[]})
  const result=instruction({id:'T-1',title:'界面修复',description:'保留这一行\n以及第二行',team:'ui',role:'coder',acceptance_criteria:['键盘可达','正文完整'],depends_on:['T-0']})
  for(const value of ['D:/fixture','work','用户目标','T-1','界面修复','保留这一行\n以及第二行','coder','键盘可达；正文完整','T-0'])assert.ok(result.includes(value),value)
  assert.doesNotMatch(result,/你是此项目的 Commander|分派可执行任务并协调团队|只有所有任务审核通过才 finish-project/)
  assert.match(result,/不授予或更改任何指挥角色/)
})
