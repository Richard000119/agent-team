import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import { readFile } from 'node:fs/promises'

// Exercise the actual delivered ModuleLoader bundle, including its factory.
test('delivered client registers a workbench and renders its initial empty state', async () => {
 const text = await readFile(new URL('../lib/client.js',import.meta.url),'utf8')
 let module, registered, Panel, rendered
 const effects=[]
 const React={
  Fragment:'fragment',
  createElement:(type,props,...children)=>({type,props:props||{},children}),
  useState:initial=>[typeof initial==='function'?initial():initial,()=>{}],
  useEffect:effect=>{effects.push(effect)},
  useRef:value=>({current:value}),
  useCallback:fn=>fn,
 }
 vm.runInNewContext(text,{window:{__ModuleLoader__:{load:value=>{module=value}}},console,setTimeout,clearTimeout,AbortController,Intl,Date,URL})
 assert.equal(module.id,'dsh-agent-team')
 const client=module.factory(name=>{assert.equal(name,'react');return React})
 assert.ok(client.inject.includes('desktopWorkbenches'))
  assert.ok(client.inject.includes('remote.session'), 'prompt namespace must be explicitly injected by Cordis')
 const ctx={desktopWorkbenches:{register:(entry,component)=>{registered=entry;Panel=component;return ()=>{}}},effect:fn=>fn()}
 client.apply(ctx)
 assert.equal(registered.title,'团队指挥台')
 assert.equal(registered.customFrame,true)
 const element=Panel({active:false,service:{},entry:{id:'team'}})
 assert.equal(element.props.ctx,ctx)
 rendered=element.type(element.props)
 let manager
 function find(node){if(!node||typeof node!=='object')return;if(typeof node.type==='function'&&node.type.name==='Manager')manager=node;for(const child of node.children||[])Array.isArray(child)?child.forEach(find):find(child)}
 find(rendered)
 assert.ok(manager)
 rendered=manager.type(manager.props)
 const strings=[]
 function visit(node){if(typeof node==='string'){strings.push(node);return}if(!node||typeof node!=='object')return;for(const child of node.children||[])if(Array.isArray(child))child.forEach(visit);else visit(child)}
 visit(rendered)
 assert.ok(strings.includes('待你决定'))
 assert.ok(strings.includes('团队实时板'))
 assert.ok(strings.includes('档案'))
 // Hidden panels may register cleanup, but must not fetch or poll.
 for(const effect of effects){const cleanup=effect();if(typeof cleanup==='function')cleanup()}
})
