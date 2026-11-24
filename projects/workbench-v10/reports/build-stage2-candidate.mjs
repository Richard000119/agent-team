// Isolated, explicit-allowlist candidate builder. Does not install or mutate plugin source.
import { mkdtempSync, mkdirSync, readFileSync, writeFileSync, copyFileSync, readdirSync, statSync, lstatSync, existsSync, openSync, closeSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath } from 'node:url'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import assert from 'node:assert/strict'
const repo = resolve(fileURLToPath(new URL('../../..', import.meta.url)))
const plugin = join(repo, 'plugin/dsh-agent-team')
const temp = mkdtempSync(join(tmpdir(), 'stage2-candidate-'))
const stage = join(temp, 'package'), unpack = join(temp, 'unpacked'), verify = join(temp, 'verify')
const id = new Date().toISOString().replace(/[:.]/g, '-')
const output = join(repo, 'projects/workbench-v10/artifacts', `stage2-candidate-${id}`)
mkdirSync(output, {recursive:true}); mkdirSync(stage); mkdirSync(unpack)
const sha = p => createHash('sha256').update(readFileSync(p)).digest('hex')
const files = [
 'src/attention.js','src/observe.js','src/p0-contract.js','src/p0-read.py','src/p0-adapter.js','src/p0-store.js','src/p0-store.py','src/p0-api.js',
 'src/model-dispatch-api.js','src/model-dispatch-store.js','src/evidence-index.js','src/overview.js','src/command-outcome.js','src/model-dispatch-adapter.js',
 'src/org-model.js','src/project-identity.js','src/legacy-adapters.js','src/management.js','src/relation-store.js','src/core.js','src/client.js','src/index.js','src/manager-store.js','src/bridge.py',
 'cordis.patch.yml','README.md','LICENSE','package.json','scripts/build.mjs'
]
const copy = (a,b) => {assert.equal(lstatSync(a).isSymbolicLink(),false);mkdirSync(dirname(b),{recursive:true});copyFileSync(a,b)}
const before = files.map(p => ({path:p,sha256:sha(join(plugin,p)),mtime:statSync(join(plugin,p)).mtimeMs}))
for (const p of files) copy(join(plugin,p),join(stage,p))
const packageJson = JSON.parse(readFileSync(join(stage,'package.json'),'utf8'))
assert.equal(packageJson.version,'0.5.7')
// Staged metadata only: no dangling lifecycle scripts and no wildcard source selection.
packageJson.files = files.filter(p=>p!=='scripts/build.mjs' && p!=='package.json').concat('lib/client.js')
delete packageJson.scripts
writeFileSync(join(stage,'package.json'),JSON.stringify(packageJson,null,2)+'\n')
function run(command,args,cwd,logName,env={}) {
 const log = join(output,logName), fd=openSync(log,'w')
 let r
 try {r=spawnSync(command,args,{cwd,env:{...process.env,...env},stdio:['ignore',fd,fd]})} finally {closeSync(fd)}
 assert.ifError(r.error); assert.equal(r.status,0,`${command} exit=${r.status}; see ${log}`)
 return {command:[command,...args],exit:r.status,log}
}
const commands=[]
commands.push(run(process.execPath,['scripts/build.mjs'],stage,'build.txt'))
const expectedWrapper=`window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n${readFileSync(join(stage,'src/client.js'),'utf8').replace('export function buildClient','function buildClient')}\nreturn buildClient(require('react'))\n}})\n`
assert.equal(readFileSync(join(stage,'lib/client.js'),'utf8'),expectedWrapper)
// No package-manager hooks/network are required: create a standard npm-format package/ tarball.
const archive=join(temp,'candidate-unverified.tgz')
commands.push(run('tar',['-czf',archive,'-C',temp,'--exclude=package/scripts','package'],stage,'pack.txt'))
const artifact=join(output,'dsh-agent-team-0.5.7-stage2-storage-candidate.tgz')
commands.push(run('tar',['-xzf',archive,'-C',unpack],stage,'extract.txt'))
function walk(root,base='') {return readdirSync(join(root,base)).sort().flatMap(n=>{const p=base?base+'/'+n:n;assert.equal(lstatSync(join(root,p)).isSymbolicLink(),false);return statSync(join(root,p)).isDirectory()?walk(root,p):[p]})}
const packedRoot=join(unpack,'package'), actual=walk(packedRoot)
const expected=files.filter(p=>p!=='scripts/build.mjs').concat('lib/client.js').sort()
assert.deepEqual(actual,expected)
assert.ok(!actual.some(p=>/loop-store|\.tgz$|__pycache__|\.pyc$|^test\/|^scripts\//.test(p)))
for(const p of actual) assert.equal(sha(join(stage,p)),sha(join(packedRoot,p)),p)
const closure=[]
for(const p of actual.filter(p=>p.endsWith('.js'))) {
 const text=readFileSync(join(packedRoot,p),'utf8')
 for(const m of text.matchAll(/(?:from\s*|import\s*\(|new URL\(\s*)['"](\.\.?\/[^'"]+)['"]/g)) {
  const target=resolve(dirname(join(packedRoot,p)),m[1]);assert.ok(target.startsWith(packedRoot+'\\')||target.startsWith(packedRoot+'/'));assert.ok(existsSync(target),`${p}: missing ${m[1]}`);closure.push({from:p,target:m[1]})
 }
 commands.push(run(process.execPath,['--check',join(packedRoot,p)],stage,'syntax-'+p.replaceAll('/','-')+'.txt'))
}
// Exercise the actual extracted src in an isolated repository-shaped root.
const vp=join(verify,'plugin/dsh-agent-team');mkdirSync(vp,{recursive:true})
for(const p of actual) copy(join(packedRoot,p),join(vp,p))
function copyTree(a,b) {for(const p of walk(a))copy(join(a,p),join(b,p))}
copyTree(join(plugin,'test'),join(vp,'test'))
for(const slug of readdirSync(join(repo,'projects'))) {
 const dir=join(repo,'projects',slug);if(!statSync(dir).isDirectory())continue
 for(const f of ['project.json','tasks.json','goal.md','events.jsonl'])if(existsSync(join(dir,f)))copy(join(dir,f),join(verify,'projects',slug,f))
}
for(const p of ['projects/workbench-v10/mappings.json','projects/workbench-v10/reports/baseline-hashes.txt'])copy(join(repo,p),join(verify,p))
const extractedBefore=actual.map(p=>[p,sha(join(vp,p))])
for(let i=1;i<=3;i++) commands.push(run(process.execPath,['test/run-suite.mjs'],vp,`package-tests-${i}.txt`,{SUITE_RUN_ID:`candidate-${id}-${i}`}))
assert.deepEqual(actual.map(p=>[p,sha(join(vp,p))]),extractedBefore)
for(const f of before){assert.equal(sha(join(plugin,f.path)),f.sha256,'source drift '+f.path);assert.equal(statSync(join(plugin,f.path)).mtimeMs,f.mtime,'mtime drift '+f.path)}
// Publish the tarball only after all validation succeeds. Success manifest remains mandatory.
copy(archive,artifact)
const manifest={status:'VERIFIED_CANDIDATE_NOT_INSTALLED',created:new Date().toISOString(),node:process.version,temp,output,packageVersion:packageJson.version,artifact,artifactSha256:sha(artifact),artifactBytes:statSync(artifact).size,sourceBefore:before,files:actual.map(p=>({path:p,sha256:sha(join(packedRoot,p)),bytes:statSync(join(packedRoot,p)).size})),closure,commands,scope:{included:['project-identity','relation-store','legacy-adapters'],excluded:['loop-store','tests','scripts','data','credentials'],hostWiring:false,notes:['Current stage2 modules contain later fixes; this is not a reconstruction of historical phase2 bytes.','Existing host modules are included unchanged. Phase2 library is not wired to HTTP or GUI.','Only staged package metadata strips scripts and uses exact file allowlist. Version remains 0.5.7; filename/hash identifies candidate.','Three 91-case runs target extracted code in isolated root. No host integration/GUI verification or Python execution claimed.','Local cordis patch contains machine-specific paths. Dependencies are not bundled or installed.']}}
writeFileSync(join(output,'manifest.json'),JSON.stringify(manifest,null,2)+'\n')
console.log(JSON.stringify({status:manifest.status,artifact,sha256:manifest.artifactSha256,files:actual.length,manifest:join(output,'manifest.json')}))
