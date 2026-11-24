import {readFileSync,writeFileSync,mkdirSync,copyFileSync,statSync} from 'node:fs';
import {join} from 'node:path';
import assert from 'node:assert/strict';
const dir='projects/workbench-v11/reports',r=JSON.parse(readFileSync(join(dir,'P3-011-independent-acceptance-results.json'),'utf8'));
const probe=JSON.parse(readFileSync(join(r.root,'probe-amended.log'),'utf8'));
const expected={true:'PLAN_HOST_VERIFICATION_UNSUPPORTED',false:'PLAN_HOST_VERIFICATION_UNSUPPORTED',missingReason:'PLAN_CONFIRMATION_NOT_HOST_VERIFIED',missingEvidence:'PLAN_CONFIRMATION_EVIDENCE_REQUIRED',wrongReason:'PLAN_CONFIRMATION_UNKNOWN_REASON_INVALID'};
for(const x of probe.filter(x=>x.kind==='host')){if(x.name==='control'){assert.equal(x.result.accepted,true);assert.equal(x.after.planReference,1);assert.equal(x.result.record.planReference.confirmationUnknownReason,'PLAN_CONFIRMATION_NOT_HOST_VERIFIED');}else{assert.equal(x.result.code,expected[x.name]);assert.equal(x.result.status,400);assert.deepEqual(x.before,x.after);}}
const wrong=probe.filter(x=>x.kind==='wrong-task');assert.equal(wrong.length,10);for(const x of wrong){assert.equal(x.error.status,409);assert.equal(x.error.code,'REFERENCE_SCOPE_MISMATCH');assert.equal(x.zeroRows,true);assert.equal(x.oldUnchanged,true);}
const right=probe.filter(x=>x.kind==='correct-task');assert.equal(right.length,2);assert.ok(right.every(x=>x.accepted));
for(let i=1;i<=3;i++){const s=readFileSync(join(r.root,'regression-'+i+'.log'),'utf8');assert.match(s,/tests 120/);assert.match(s,/pass 120/);assert.match(s,/fail 0/);}
const out=join(dir,'P3-011-evidence');mkdirSync(out,{recursive:true});
for(const name of ['runner-original.log','runner-temp-maxbuffer.log','review-reexecution.log','amended-reexecution.log','regression-1.log','regression-2.log','regression-3.log','M1-syntax.log','M1.log','M2-syntax.log','M2.log','probe-amended.log','ledgers.json'])copyFileSync(join(r.root,name),join(out,name));
console.log(JSON.stringify({verified:true,hostCases:6,wrongTaskCases:wrong.length,correctTaskCases:right.length,regressionRounds:3,evidenceDirectory:out,installedPackageMtime:statSync(join(process.env.APPDATA,'dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team/package.json')).mtime.toISOString()}));
