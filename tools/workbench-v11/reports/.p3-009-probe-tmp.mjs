import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const rs = await import('../../../plugin/dsh-agent-team/src/relation-store.js')
const pi = await import('../../../plugin/dsh-agent-team/src/project-identity.js')
const NAMESPACE = pi.ID_NAMESPACE
const { uuidv5 } = pi
const now = () => '2026-11-24T10:00:00.000Z'
const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/probe9')
const missionId = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
const mapping = { mappingId:'ff00aa11-2222-4333-8444-555566667777', schemaVersion:1, createdAt:now(), updatedAt:now(),
  workspaceEnvironment:{workspaceId:null,workspaceIdUnknownReason:'WORKSPACE_ID_NOT_HOST_PROVIDED'}, derivation:{namespace:NAMESPACE},
  projects:[{projectId,name:null,status:'active'}], missions:[{missionId,projectId,legacySlug:'workbench-v09',status:'active'}] }
const root = mkdtempSync(join(tmpdir(),'p3-009-'))
mkdirSync(join(root,'projects/workbench-v10/data'),{recursive:true})
const resolver = rs.createMappingResolver(mapping)
const store = rs.createRelationStore({root,resolver,now})
store.registerPlanReference({planVersionId:'plan-v1',missionId,revision:1,contentHash:'h1',confirmationStatus:'confirmed',confirmationEvidenceRef:'e',confirmationUnknownReason:'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',source:'manual'})
const asgA = store.create('assignment',{missionId,taskId:'T-A',roleId:'dev',executorRef:{kind:'session',sessionId:'S1'},requestId:'r1'}).record
const atA = store.create('attempt',{missionId,taskId:'T-A',assignmentId:asgA.id,planVersionId:'plan-v1',sessionRef:{kind:'session',sessionId:'S1'},requestId:'r2'}).record
const asgB = store.create('assignment',{missionId,taskId:'T-B',roleId:'dev',executorRef:{kind:'session',sessionId:'S1'},requestId:'r4'}).record
const atB = store.create('attempt',{missionId,taskId:'T-B',assignmentId:asgB.id,planVersionId:'plan-v1',sessionRef:{kind:'session',sessionId:'S1'},requestId:'r5'}).record
// 复现 probe7 的参数：taskId=T-B, assignmentId=asgB, previousAttemptId=atB
console.log('--- attempt 参数：missionId + taskId=T-B + assignmentId=asgB + previousAttemptId=atB ---')
try {
  const r = store.create('attempt',{missionId, taskId:'T-B', assignmentId:asgB.id, planVersionId:'plan-v1', sessionRef:{kind:'session',sessionId:'S1'}, requestId:'r7', previousAttemptId: atB.id})
  console.log('成功 =', r.created)
} catch(e){ console.log('被拒 =', e.code, '|', e.message) }
