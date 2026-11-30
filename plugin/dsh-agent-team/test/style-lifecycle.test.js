import test from 'node:test'
import assert from 'node:assert/strict'
import vm from 'node:vm'
import {readFileSync} from 'node:fs'
import {clientBundle,readClientSource} from '../scripts/client-bundle.mjs'

test('apply injects all six exact styles with real newline boundaries and reuses its head node',()=>{
  const source=readClientSource()
  const css=['CSS','SHELL_CSS','COCKPIT_CSS','MODEL_CSS','MANAGER_CSS','CHAIN_CSS'].map(name=>{
    const literal=source.match(new RegExp('const '+name+' = (`[\\s\\S]*?`)\\r?\\n'))
    assert.ok(literal,name)
    return vm.runInNewContext(literal[1])
  })
  let registration
  const children=[]
  const document={head:{appendChild:node=>children.push(node)},getElementById:id=>children.find(n=>n.id===id),createElement:tag=>({tag})}
  const bundle=clientBundle()
  assert.equal(readFileSync(new URL('../lib/client.js',import.meta.url),'utf8'),bundle)
  vm.runInNewContext(bundle,{document,window:{__ModuleLoader__:{load:value=>registration=value}}})
  const client=registration.factory(()=>({createElement:()=>null}))
  const order=[]
  const ctx={effect:fn=>{order.push('effect');return fn()},desktopWorkbenches:{register:()=>{assert.equal(children.length,1);order.push('register');return ()=>{}}}}
  client.apply(ctx)
  assert.deepEqual(order,['effect','register'])
  assert.equal(children.length,1)
  assert.equal(children[0].textContent,css.join('\n'))
  client.apply(ctx)
  assert.equal(children.length,1)
  children[0].textContent='stale styles'
  client.apply(ctx)
  assert.equal(children[0].textContent,css.join('\n'))
})
