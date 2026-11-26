import {createSessionRootStore} from '../../src/session-root-store.js'

// Real global authority fixture; never substitutes a boolean authorization stub.
export function seedRootBinding(root,workspaceId,sessionId='r') {
  const store=createSessionRootStore({root})
  try{
    const operationId=`fixture-bind:${workspaceId}:${sessionId}`
    store.reserve({actor:'owner',operationId,fingerprint:operationId,action:'bind',input:{workspaceId,sessionId}})
    return store.bind('owner',operationId,{workspaceId,sessionId,slot:'project-commander',expectedRevision:0,modelState:'ready'}).binding
  }finally{store.close()}
}
