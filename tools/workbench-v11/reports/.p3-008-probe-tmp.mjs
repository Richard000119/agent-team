import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const rs = await import('../../../plugin/dsh-agent-team/src/relation-store.js')
const pi = await import('../../../plugin/dsh-agent-team/src/project-identity.js')
const NAMESPACE = pi.ID_NAMESPACE
const { uuidv5 } = pi
const now = () => '2026-11-24T10:00:00.000Z'
const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/probe8')
const missionId = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
const mapping = { mappingId:'ff00aa11-2222-4333-8444-555566667777', schemaVersion:1, createdAt:now(), updatedAt:now(),
  workspaceEnvironment:{workspaceId:null,workspaceIdUnknownReason:'WORKSPACE_ID_NOT_HOST_PROVIDED'}, derivation:{namespace:NAMESPACE},
  projects:[{projectId,name:null,status:'active'}], missions:[{missionId,projectId,legacySlug:'workbench-v09',status:'active'}] }
const root = mkdtempSync(join(tmpdir(),'p3-008-'))
mkdirSync(join(root,'projects/workbench-v10/data'),{recursive:true})
const resolver = rs.createMappingResolver(mapping)
const store = rs.createRelationStore({root,resolver,now})
store.registerPlanReference({planVersionId:'plan-v1',missionId,revision:1,contentHash:'h1',confirmationStatus:'confirmed',confirmationEvidenceRef:'e',confirmationUnknownReason:'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',source:'manual'})
const asgA = store.create('assignment',{missionId,taskId:'T-A',roleId:'dev',executorRef:{kind:'session',sessionId:'S1'},requestId:'r1'}).record
const atA = store.create('attempt',{missionId,taskId:'T-A',assignmentId:asgA.id,planVersionId:'plan-v1',sessionRef:{kind:'session',sessionId:'S1'},requestId:'r2'}).record
const subA = store.create('submission',{missionId,attemptId:atA.id,artifactRefs:['a.md'],verificationEvidence:['node --test'],summary:'第一次',submittedBy:{kind:'session',sessionId:'S1'},requestId:'r3'}).record
const asgB = store.create('assignment',{missionId,taskId:'T-B',roleId:'dev',executorRef:{kind:'session',sessionId:'S1'},requestId:'r4'}).record
const atB = store.create('attempt',{missionId,taskId:'T-B',assignmentId:asgB.id,planVersionId:'plan-v1',sessionRef:{kind:'session',sessionId:'S1'},requestId:'r5'}).record
console.log('BEFORE attempts =', store.list('attempt',{missionId}).length)
// 单独造一个 T-B 的 attempt（合法），然后单独造一个 supersedes T-A 提交的新 submission —— 验证 attempt 是否已提交
const newAt = store.create('attempt',{missionId, taskId:'T-B', assignmentId:asgB.id, planVersionId:'plan-v1', sessionRef:{kind:'session',sessionId:'S1'}, requestId:'r7', previousAttemptId: atB.id}).record
console.log('新 attempt 已创建 =', newAt.id)
try {
  store.create('submission',{missionId, attemptId:newAt.id, supersedesId:subA.id, artifactRefs:['b.md'],verificationEvidence:['e'],summary:'x',submittedBy:{kind:'session',sessionId:'S1'},requestId:'r8'})
  console.log('submission 成功（不该发生）')
} catch(e){ console.log('submission 被拒 =', e.code) }
console.log('AFTER attempts =', store.list('attempt',{missionId}).length)
console.log('>>> attempt 已提交但 submission 失败 ⇒ 脏 attempt 留在库里')
