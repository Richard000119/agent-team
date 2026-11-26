import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtemp,mkdir,writeFile,readdir,rm} from 'node:fs/promises'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {randomUUID} from 'node:crypto'
import {createAiDraftService} from '../src/ai-draft-service.js'

const request = patch => ({
  requestId:randomUUID(),workspaceId:'registered-b',kind:'task',editorRevision:0,
  input:'Draft from selected context',taskRefs:[],allowedContextRefs:['projects/beta/goal.md'],
  ...patch,
})

test('mainline: registered workspace B sends only its explicitly selected context',async()=>{
  const control=await mkdtemp(join(tmpdir(),'ai-mainline-control-'))
  const workspaceB=await mkdtemp(join(tmpdir(),'ai-mainline-b-'))
  const selected=join(workspaceB,'projects','beta')
  await mkdir(selected,{recursive:true})
  await writeFile(join(selected,'goal.md'),'B_ONLY_SELECTED_CONTEXT')
  await writeFile(join(workspaceB,'private.txt'),'B_UNSELECTED_SECRET_SENTINEL')
  await writeFile(join(control,'control.txt'),'CONTROL_ROOT_SENTINEL')
  let modelInput='',calls=0
  const host={available:()=>true,resolveModel:async()=>({modelRoute:'configured/model'}),runModel:async(_model,messages)=>{
    calls++;modelInput=messages.input
    return JSON.stringify({proposal:{title:'Draft',goal:'Goal',scope:'Scope',acceptanceCriteria:[],dependsOnCandidates:[]},missingInformation:[]})
  }}
  const service=createAiDraftService({
    host,flags:{aiDraft:true},auditRoot:control,
    resolveContext:async workspaceId=>({workspaceId,canonicalRoot:workspaceId==='registered-b'?workspaceB:control,identity:{projectId:'beta-id'},roles:[],stores:{mapping:{missions:[{projectId:'beta-id',missionId:'beta-mission',legacySlug:'beta'}]}}}),
  })
  try{
    const result=await service.generate(request({missionScope:{projectId:'beta-id',missionId:'beta-mission'}}))
    assert.equal(result.status,'ok')
    assert.match(modelInput,/B_ONLY_SELECTED_CONTEXT/)
    assert.doesNotMatch(modelInput,/B_UNSELECTED_SECRET_SENTINEL|CONTROL_ROOT_SENTINEL/)
    assert.deepEqual(result.contextRefs,['projects/beta/goal.md'])
    assert.deepEqual(await readdir(workspaceB),['private.txt','projects'])
    assert.deepEqual(await readdir(control),['.agent-team-manager','control.txt'])
    assert.equal(calls,1)
  }finally{await service.close();await rm(control,{recursive:true,force:true});await rm(workspaceB,{recursive:true,force:true})}
})

test('mainline: mission scope must match the registered project and mission',async()=>{
  const root=await mkdtemp(join(tmpdir(),'ai-mainline-scope-'))
  let calls=0
  const service=createAiDraftService({
    host:{available:()=>true,resolveModel:async()=>({modelRoute:'configured/model'}),runModel:async()=>{calls++;throw Error('must not call model')}},
    flags:{aiDraft:true},auditRoot:root,
    resolveContext:async workspaceId=>({workspaceId,canonicalRoot:root,identity:{projectId:'real-project'},stores:{mapping:{missions:[{projectId:'real-project',missionId:'real-mission'}]}}}),
  })
  try{
    for(const missionScope of [{projectId:'other-project'},{projectId:'real-project',missionId:'other-mission'}]){
      await assert.rejects(service.generate(request({missionScope})),error=>error.code==='CONTEXT_REF_FORBIDDEN'&&error.status===403)
    }
    assert.equal(calls,0)
    assert.deepEqual(await readdir(root),[])
  }finally{await service.close();await rm(root,{recursive:true,force:true})}
})
