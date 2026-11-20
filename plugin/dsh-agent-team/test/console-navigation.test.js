import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
test('management console provides five working navigation pages without hidden polling',async()=>{
 const source=await readFile(new URL('../lib/client.js',import.meta.url),'utf8')
 let module;let slots=[];let cursor=0;let effects=[]
 const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children}),useState:init=>{const i=cursor++;if(!(i in slots))slots[i]=typeof init==='function'?init():init;return[slots[i],v=>{slots[i]=typeof v==='function'?v(slots[i]):v}]},useEffect:fn=>effects.push(fn),useRef:v=>({current:v}),useCallback:fn=>fn}
 vm.runInNewContext(source,{window:{__ModuleLoader__:{load:m=>module=m}},console,setTimeout,clearTimeout,AbortController,Intl,Date,URL})
 let Panel;module.factory(()=>React).apply({desktopWorkbenches:{register:(_entry,component)=>Panel=component},effect:fn=>fn()})
 const element=Panel({active:false,service:{},entry:{id:'console'}})
 let root=element.type(element.props);let manager
 const all=[]
 function walk(node,visitor){if(!node||typeof node!=='object')return;visitor(node);for(const child of node.children||[])Array.isArray(child)?child.forEach(n=>walk(n,visitor)):walk(child,visitor)}
 walk(root,node=>{if(node.type?.name==='Manager')manager=node})
 assert.ok(manager);slots=[];cursor=0;effects=[]
 const render=()=>{cursor=0;return manager.type({...manager.props,active:false,enabled:false})}
 root=render()
 for(const label of ['管理总览','决策中心','项目组合','执行观察','处理记录']){
  let button
  walk(root,node=>{if(node.type==='button'&&node.children.some(c=>typeof c==='string'&&c.startsWith(label)))button=node})
  assert.ok(button,`navigation ${label}`);button.props.onClick();root=render()
  const headings=[];walk(root,node=>{if(node.type==='h2')headings.push(...node.children)})
  assert.ok(headings.includes(label),`page heading ${label}`)
 }
 for(const effect of effects){const cleanup=effect();if(typeof cleanup==='function')cleanup()}
})
