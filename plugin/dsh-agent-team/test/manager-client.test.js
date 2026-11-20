import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'
test('manager refuses incompatible backend and does not poll a hidden page',async()=>{
 const source=await readFile(new URL('../lib/client.js',import.meta.url),'utf8')
 const effects=[];let module;let requests=0
 const React={Fragment:'fragment',createElement:(type,props,...children)=>({type,props:props||{},children}),useState:v=>[typeof v==='function'?v():v,()=>{}],useEffect:f=>effects.push(f),useRef:v=>({current:v}),useCallback:f=>f}
 vm.runInNewContext(source,{window:{__ModuleLoader__:{load:m=>{module=m}}},console,setTimeout,clearTimeout,AbortController,Intl,Date,URL,fetch:()=>{requests++;throw Error('unexpected request')}})
 let Panel;module.factory(()=>React).apply({desktopWorkbenches:{register:(_entry,component)=>{Panel=component}},effect:f=>f()})
 const element=Panel({active:false,service:{},entry:{id:'manager'}})
 const root=element.type(element.props)
 let manager
 const visit=node=>{if(!node||typeof node!=='object')return;if(typeof node.type==='function'&&node.type.name==='Manager')manager=node;for(const child of node.children||[])Array.isArray(child)?child.forEach(visit):visit(child)}
 visit(root);assert.ok(manager)
 const rendered=manager.type({...manager.props,enabled:false,mismatch:true,active:false})
 const strings=[]
 const texts=node=>{if(typeof node==='string')strings.push(node);else if(node&&typeof node==='object')for(const child of node.children||[])Array.isArray(child)?child.forEach(texts):texts(child)}
 texts(rendered);assert.ok(strings.some(s=>s.includes('前后端版本不一致')))
 for(const effect of effects){const cleanup=effect();if(typeof cleanup==='function')cleanup()}
 assert.equal(requests,0)
})
