import {fixture,python} from '../../../plugin/dsh-agent-team/test/helpers/p0-fixture.js';
import {createP0Api} from '../../../plugin/dsh-agent-team/src/p0-api.js';
import {randomUUID} from 'node:crypto';
import {writeFile,rename,mkdir} from 'node:fs/promises';
import {tmpdir} from 'node:os';
import {join} from 'node:path';
const f=await fixture({authority:false});
const api=createP0Api({store:f.store,resolveAuthorizedWorkspace:async()=>{},readSources:async()=> (await f.store.request('p0-read',f.bootstrap)).data});
const call=(action,x={})=>api.handle({...f.scope,action,...x});
const rid=randomUUID();let save=await call('p0-draft-save',{draftId:f.draftId,requestId:rid,expectedRevision:0,payload:f.payload});
console.log('save',save.status);
for(const kind of ['mission','generation','workspace']){const scope=structuredClone(f.scope);if(kind==='workspace')scope.workspaceKey=randomUUID();else scope.missionIdentity[kind==='mission'?'missionId':'generation']=randomUUID();const r=await api.handle({...scope,action:'p0-request-get',requestId:rid});console.log('cross-scope',kind,r.status,r.body.error?.currentRevision,!!r.body.data);}
// Inject an OS-generated ENOENT diagnostic without losing current mission identity.
const original=join(f.root,'teams','teams.yaml'),missing=join(f.root,'teams','teams-hidden.yaml');
if(!original.startsWith(tmpdir())||!missing.startsWith(tmpdir()))throw Error('not isolated temp');
await rename(original,missing);await mkdir(original);await mkdir(join(f.root,'projects','broken-group'));
for(const action of ['p0-read','p0-draft-get','p0-export']){const r=await api.handle({...f.scope,action,...(action==='p0-read'?{}:{draftId:f.draftId}),...(action==='p0-export'?{expectedRevision:1}:{})});const raw=JSON.stringify(r);console.log('diagnostic',action,r.status,'rootLeak',raw.includes(f.root)||raw.includes(f.root.replaceAll('\\','\\\\')));if(action==='p0-export'&&r.body.data?.content){const content=JSON.parse(r.body.data.content);console.log('exportErrors',JSON.stringify(content.draft.errors));console.log('parsedExportAbsoluteDiagnostic',content.draft.errors.some(e=>/[A-Za-z]:\\/.test(e.message)));}}
const mock=createP0Api({resolveAuthorizedWorkspace:async()=>{},store:{request:async()=>({ok:false,status:409,error:{code:'REVISION_CONFLICT',currentRevision:987,message:'private'}})}});
console.log('wrong-scope-currentRevision',JSON.stringify(await mock.handle({...f.scope,missionIdentity:{missionId:randomUUID(),generation:randomUUID()},action:'p0-draft-save',draftId:randomUUID(),requestId:randomUUID(),expectedRevision:0,payload:f.payload})));
