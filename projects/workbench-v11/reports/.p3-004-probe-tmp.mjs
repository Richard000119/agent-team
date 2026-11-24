import { mkdtempSync, rmSync, mkdirSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join } from 'node:path'
const rs = await import('../../../plugin/dsh-agent-team/src/relation-store.js')
const loop = await import('../../../plugin/dsh-agent-team/src/loop-store.js')
const pi = await import('../../../plugin/dsh-agent-team/src/project-identity.js')
const NAMESPACE = pi.ID_NAMESPACE
const { uuidv5 } = pi
const now = () => '2026-11-24T10:00:00.000Z'
const projectId = uuidv5(NAMESPACE, 'project:<workspace>/unverified-slug/probe4')
const missionId = pi.deriveMissionIdForUnregisteredMission({ projectId, legacySlug: 'workbench-v09' })
const mapping = { mappingId:'ff00aa11-2222-4333-8444-555566667777', schemaVersion:1, createdAt:now(), updatedAt:now(),
  workspaceEnvironment:{workspaceId:null,workspaceIdUnknownReason:'WORKSPACE_ID_NOT_HOST_PROVIDED'}, derivation:{namespace:NAMESPACE},
  projects:[{projectId,name:null,status:'active'}], missions:[{missionId,projectId,legacySlug:'workbench-v09',status:'active'}] }
const root = mkdtempSync(join(tmpdir(),'p3-004-'))
mkdirSync(join(root,'projects/workbench-v10/data'),{recursive:true})
const resolver = rs.createMappingResolver(mapping)
const store = rs.createRelationStore({root,resolver,now})
store.registerPlanReference({planVersionId:'plan-v1',missionId,revision:1,contentHash:'h1',confirmationStatus:'confirmed',confirmationEvidenceRef:'e',confirmationUnknownReason:'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',source:'manual'})
const asg = store.create('assignment',{missionId,taskId:'T-A',roleId:'dev',executorRef:{kind:'session',sessionId:'S1'},requestId:'r1'}).record
const at = store.create('attempt',{missionId,taskId:'T-A',assignmentId:asg.id,planVersionId:'plan-v1',sessionRef:{kind:'session',sessionId:'S1'},requestId:'r2'}).record
const sub = store.create('submission',{missionId,attemptId:at.id,artifactRefs:['a.md'],verificationEvidence:['node --test'],summary:'第一次',submittedBy:{kind:'session',sessionId:'S1'},requestId:'r3'}).record
const ls = loop.createLoopStore({root,resolver,now})
console.log('relationDbPath =', ls.relationDbPath)
console.log('loop   dbPath  =', ls.dbPath)
console.log('BEFORE attempts =', store.list('attempt',{missionId}).length)
// 直接问 loop store 内部的 relations 能不能造一个 taskId=T-B 的 attempt
try {
  const bad = ls.createAttempt({missionId, taskId:'T-B', assignmentId:asg.id, planVersionId:'plan-v1', sessionRef:{kind:'session',sessionId:'S1'}, requestId:'r4'})
  console.log('直接建 T-B attempt = 成功, id=', bad.record.id)
} catch(e) { console.log('直接建 T-B attempt = 被拒', e.code, e.message) }
console.log('AFTER  attempts =', store.list('attempt',{missionId}).length)
console.log('任务列表 =', store.list('attempt',{missionId}).map(a=>a.payload.taskId))
