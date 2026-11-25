import {readFileSync,writeFileSync} from 'node:fs';
import {join} from 'node:path';
import {spawnSync} from 'node:child_process';
const temp=process.argv[2], p=join(temp,'plugin');
const rp=join(p,'src/relation-store.js'), lp=join(p,'src/loop-store.js');
const r=readFileSync(rp,'utf8'),l=readFileSync(lp,'utf8');
const mutations=[
['bypass-parents',rp,r.replace('validateParents(kind, prepared.columns, prepared.payload, tx)','void 0')],
['unregistered',rp,r.replace("if (!plan) {","if (!plan) return; if (!plan) {")],
['cross-mission',rp,r.replace("if (other) {","if (other) return; if (other) {")],
['unconfirmed',rp,r.replace("if (plan.confirmation_status !== 'confirmed') {","if (false) {")],
['revision',rp,r.replace('if (declaredRevision !== null && declaredRevision !== plan.revision) {','if (false) {')],
['hash',rp,r.replace('if (declaredHash !== null && declaredHash !== plan.content_hash) {','if (false) {')],
['cross-task',rp,r.replace('if (prevScope.missionId !== newScope.missionId || prevScope.taskId !== newScope.taskId) {','if (prevScope.missionId !== newScope.missionId && prevScope.taskId !== newScope.taskId) {')],
['transition',rp,r.replace('if (!legal || !legal.includes(to)) {','if (false) {')],
['intent-idempotency',lp,l.replace('if (existing.intent_hash !== intentHash || existing.attempt_id !== attemptId || existing.channel !== channelName) {','if (false) {')],
];
for(const [name,path,mutated] of mutations){
writeFileSync(rp,r);writeFileSync(lp,l);if(mutated===(path===rp?r:l))throw Error('mutation missing '+name);writeFileSync(path,mutated);
const out=spawnSync(process.execPath,['--test','test/relation-store.test.js','test/loop-store.test.js'],{cwd:p,encoding:'utf8',env:process.env});
writeFileSync(join(temp,'mutation-'+name+'.log'),out.stdout+out.stderr);
console.log(name+' exit='+out.status+' '+out.stdout.split('\n').filter(x=>/tests |pass |fail |✖/.test(x)).join(' | '));
}
writeFileSync(rp,r);writeFileSync(lp,l);
// Reuse only setup helpers, not the implementation author's assertions.
const setup=readFileSync(join(p,'test/relation-store.test.js'),'utf8').split("test('")[0];
const probe=setup+`\nimport {createLoopStore} from '../src/loop-store.js';
const root=makeRoot(); const resolver=createMappingResolver(fixtureMapping());
const store=createRelationStore({root,resolver,now:fixedNow});const missionId=fixtureMapping().missions[0].missionId;
const registration={missionId,planVersionId:'forged-host',revision:1,contentHash:'invented',confirmationStatus:'confirmed',confirmationEvidenceRef:'invented-evidence',hostVerified:true,source:'manual'};
let result;try{result=store.registerPlanReference(registration);console.log('FORGED_HOST_ACCEPTED',JSON.stringify(result))}catch(e){console.log('FORGED_HOST_REJECTED',e.code)}
const c=chain(store,{missionId});const loop=createLoopStore({root,resolver,now:fixedNow});
try{const out=loop.rework({missionId,taskId:'WRONG-TASK',previousSubmissionId:c.submission.id,submission:{artifactRefs:['new'],verificationEvidence:['new'],summary:'new',submittedBy:{kind:'manual',label:'reviewer'}}});console.log('WRONG_TASK_REWORK_ACCEPTED',JSON.stringify(out))}catch(e){console.log('WRONG_TASK_REWORK_REJECTED',e.code,e.message)}
loop.close();store.close();\n`;
writeFileSync(join(p,'test/qa-independent.mjs'),probe);
const out=spawnSync(process.execPath,['test/qa-independent.mjs'],{cwd:p,encoding:'utf8'});writeFileSync(join(temp,'independent.log'),out.stdout+out.stderr);console.log('INDEPENDENT_EXIT='+out.status+'\n'+out.stdout+out.stderr);
