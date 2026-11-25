import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFile} from 'node:fs/promises'
test('cockpit is the default surface and archive is the only secondary page',async()=>{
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
 const headings=[];walk(root,node=>{if(node.type==='h2')headings.push(...node.children)})
 for(const label of ['待你决定','团队实时板','最近结局'])assert.ok(headings.includes(label),`cockpit zone ${label}`)
 const buttons=[];walk(root,node=>{if(node.type==='button')buttons.push(...node.children.filter(c=>typeof c==='string'))})
 for(const label of ['任务看板','下发任务分组','工具','档案','＋ 正式提交'])assert.ok(buttons.includes(label),`mission control ${label}`)
 let rail=0;walk(root,node=>{if(node.props?.className==='atw-rail-item')rail++})
 assert.equal(rail,0,'no peer functional nav')
 slots=[];cursor=0;effects=[]
 root=manager.type({...manager.props,active:false,enabled:false,page:'archive'})
 const arch=[];walk(root,node=>{if(node.type==='h2'||node.type==='h3')arch.push(...node.children)})
 for(const label of ['档案','处理记录 · Command','决策记录 · Decision'])assert.ok(arch.includes(label),`archive section ${label}`)
 for(const effect of effects){const cleanup=effect();if(typeof cleanup==='function')cleanup()}
})
