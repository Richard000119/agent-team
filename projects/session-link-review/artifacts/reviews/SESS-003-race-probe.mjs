import {mkdtempSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createRootSessionService} from '../../../../plugin/dsh-agent-team/src/session-root-service.js'
import {createSessionRootStore} from '../../../../plugin/dsh-agent-team/src/session-root-store.js'

const root=mkdtempSync(join(tmpdir(),'roots-independent-review-'))
const store=createSessionRootStore({root})
let startCreate,releaseCreate,startReplay,releaseReplay,id,delayReplay=false
const created=new Promise(r=>{startCreate=r}), replayStarted=new Promise(r=>{startReplay=r})
const createGate=new Promise(r=>{releaseCreate=r}), replayGate=new Promise(r=>{releaseReplay=r})
const workspace={id:'w',path:root,sessionIds:[]}
const session={meta:{},events:[]}
const host={
  async create(input){id=input.sessionId;session.meta={id,cwd:root};workspace.sessionIds.push(id);startCreate();await createGate;return {sessionId:id}},
  async inspect(){const captured=structuredClone(session);if(delayReplay){delayReplay=false;startReplay();await replayGate}return captured},
  async selectModel({sessionId,...selected}){session.events.push({type:'model/selection',data:selected});return {selected}},
}
const roots=createRootSessionService({lookup:()=>host,registry:{get:()=>workspace,archivedSessionIds:[]},store})
const input={operationId:'op',workspaceId:'w',mode:'new',modelPolicy:'explicit',selection:{provider:'p',model:'m'}}
try {
  const first=roots.ensureRoot({kind:'owner'},input)
  await created
  delayReplay=true
  const replay=roots.ensureRoot({kind:'owner'},input)
  await replayStarted
  releaseCreate()
  const positive=await first
  console.log('positive receipt:',positive.operation.state,positive.operation.modelState)
  releaseReplay()
  const stale=await replay
  console.log('delayed replay:',stale.operation.state,stale.operation.modelState)
  console.log('durable result:',store.getOperation('owner','op').modelState)
} finally {store.close();rmSync(root,{recursive:true,force:true})}
