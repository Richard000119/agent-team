import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const rs = await import('../../../plugin/dsh-agent-team/src/relation-store.js')
const loop = await import('../../../plugin/dsh-agent-team/src/loop-store.js')
const pi = await import('../../../plugin/dsh-agent-team/src/project-identity.js')
const NAMESPACE = pi.ID_NAMESPACE
const { uuidv5 } = pi
const now = () => '2026-11-24T10:00:00.000Z'
const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/probe3')
const missionId = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
const mapping = { mappingId:'ff00aa11-2222-4333-8444-555566667777', schemaVersion:1, createdAt:now(), updatedAt:now(),
  workspaceEnvironment:{workspaceId:null,workspaceIdUnknownReason:'WORKSPACE_ID_NOT_HOST_PROVIDED'}, derivation:{namespace:NAMESPACE},
  projects:[{projectId,name:null,status:'active'}], missions:[{missionId,projectId,legacySlug:'workbench-v09',status:'active'}] }
const root = mkdtempSync(join(tmpdir(),'p3-003-'))
mkdirSync(join(root,'projects/workbench-v10/data'),{recursive:true})
const resolver = rs.createMappingResolver(mapping)
const store = rs.createRelationStore({root,resolver,now})
store.registerPlanReference({planVersionId:'plan-v1',missionId,revision:1,contentHash:'h1',confirmationStatus:'confirmed',confirmationEvidenceRef:'e',confirmationUnknownReason:'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',source:'manual'})
const asg = store.create('assignment',{missionId,taskId:'T-A',roleId:'dev',executorRef:{kind:'session',sessionId:'S1'},requestId:'r1'}).record
const at = store.create('attempt',{missionId,taskId:'T-A',assignmentId:asg.id,planVersionId:'plan-v1',sessionRef:{kind:'session',sessionId:'S1'},requestId:'r2'}).record
const sub = store.create('submission',{missionId,attemptId:at.id,artifactRefs:['a.md'],verificationEvidence:['node --test'],summary:'第一次',submittedBy:{kind:'session',sessionId:'S1'},requestId:'r3'}).record
const ls = loop.createLoopStore({root,resolver,now})
console.log('BEFORE attempts =', store.list('attempt',{missionId}).length)
try {
  ls.rework({missionId, taskId:'WRONG-TASK', previousSubmissionId:sub.id, rerun:true, attempt:{requestId:'r4'}, submission:{artifactRefs:['b.md'],verificationEvidence:['e'],summary:'x',submittedBy:{kind:'session',sessionId:'S1'},requestId:'r5'}})
  console.log('rework 未抛错（不应发生）')
} catch (e) {
  console.log('rework 被拒 =', e.code)
}
console.log('AFTER  attempts =', store.list('attempt',{missionId}).length)
console.log('AFTER  submissions =', store.list('submission',{missionId}).length)
console.log('>>> 脏 attempt 是否落库 =', store.list('attempt',{missionId}).length > 1 ? 'YES（顺序违规未被测出）' : 'NO')

