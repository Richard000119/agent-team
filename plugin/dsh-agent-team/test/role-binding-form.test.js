import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync,mkdirSync,copyFileSync,writeFileSync,appendFileSync,rmSync,readFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {pathToFileURL} from 'node:url'
import vm from 'node:vm'
import {roleBindingPreview,rootOperationUncertain,roleCandidatePending,renderRoleBindingForm} from '../src/role-binding-form.js'
import {clientBundle} from '../scripts/client-bundle.mjs'

test('role preview uses the exact slot key without guessing from candidate or incumbent revision',()=>{
  const bindings=[{slot:'overall-commander',workspaceId:'a',sessionId:'old',revision:99}]
  const preview=roleBindingPreview({workspaceId:'b',slot:'overall-commander',bindings,slotRevisions:{'overall-commander:*':4,'project-commander:b':0}})
  assert.equal(preview.key,'overall-commander:*');assert.equal(preview.revision,4);assert.equal(preview.current.sessionId,'old')
  assert.equal(roleBindingPreview({workspaceId:'b',slot:'overall-commander',bindings}).revision,null)
  assert.equal(roleBindingPreview({workspaceId:'b',slot:'project-commander',slotRevisions:{'project-commander:b':0}}).revision,0)
  for(const revision of [-1,1.5,'0',undefined]) assert.equal(roleBindingPreview({workspaceId:'b',slot:'project-commander',slotRevisions:{'project-commander:b':revision}}).revision,null)
})

test('unknown operations remain blocked while created model-required permits binding',()=>{
  assert.equal(rootOperationUncertain(null),false)
  assert.equal(rootOperationUncertain({operationId:'original'}),true)
  for(const state of ['reserved','dispatching','unknown']) assert.equal(rootOperationUncertain({operation:{state}}),true)
  assert.equal(rootOperationUncertain({operation:{state:'created',modelState:'model-required'}}),false)
})

test('created new candidates remain protected through failed/unknown binding and same-session repair',()=>{
  const rootWork={input:{mode:'new'},operationId:'ensure-original',operation:{state:'created',sessionId:'kept',modelState:'model-required'}}
  for(const bindWork of [null,{operation:{state:'rejected'}},{operationId:'unknown'}]) assert.equal(roleCandidatePending({rootWork,bindWork}),true)
  const repaired={input:{mode:'existing'},operation:{state:'created',sessionId:'kept'},creationReceipt:rootWork}
  assert.equal(roleCandidatePending({rootWork:repaired}),true)
  assert.equal(roleCandidatePending({rootWork:repaired,bindWork:{operation:{state:'created',binding:{sessionId:'kept'}}}}),false)
  assert.equal(roleCandidatePending({rootWork,bindings:[{sessionId:'kept'}]}),false)
  assert.equal(roleCandidatePending({rootWork:{input:{mode:'existing'},operation:{state:'created',sessionId:'native'}}}),false)
  assert.equal(typeof renderRoleBindingForm,'function')
})

test('fixed client bundle loads the role helper with no unresolved imports',()=>{
  assert.equal(readFileSync(new URL('../lib/client.js',import.meta.url),'utf8'),clientBundle())
  let registration
  vm.runInNewContext(clientBundle(),{window:{__ModuleLoader__:{load:value=>{registration=value}}}})
  const client=registration.factory(()=>({}))
  assert.equal(registration.id,'dsh-agent-team');assert.equal(typeof client.apply,'function')
  assert.doesNotMatch(clientBundle(),/^\s*import\s/m)
})

test('bundle helper rejects extra exports and imports outside its explicit allowlist',async t=>{
  const directory=mkdtempSync(join(tmpdir(),'role-bundle-'))
  t.after(()=>rmSync(directory,{recursive:true,force:true}))
  for(const folder of ['src','scripts']) mkdirSync(join(directory,folder))
  writeFileSync(join(directory,'package.json'),JSON.stringify({type:'module'}))
  for(const file of ['src/client.js','src/role-binding-form.js','src/draft-editor-state.js','src/session-picker.js','src/dispatch-form.js','src/org-binding-form.js','src/draft-editor.js','scripts/client-bundle.mjs']) copyFileSync(new URL('../'+file,import.meta.url),join(directory,file))
  const bundle=await import(pathToFileURL(join(directory,'scripts/client-bundle.mjs')).href)
  assert.ok(bundle.readClientSource().includes('function roleBindingPreview'))
  appendFileSync(join(directory,'src/role-binding-form.js'),'\nexport const unexpected = true\n')
  assert.throws(()=>bundle.readClientSource(),/Unsupported role binding dependency/)
  copyFileSync(new URL('../src/role-binding-form.js',import.meta.url),join(directory,'src/role-binding-form.js'))
  appendFileSync(join(directory,'src/client.js'),"\nimport extra from './not-allowed.js'\n")
  assert.throws(()=>bundle.readClientSource(),/Unsupported client dependency/)
})
