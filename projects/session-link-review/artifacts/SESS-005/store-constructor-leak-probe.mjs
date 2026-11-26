import {mkdtempSync,mkdirSync,writeFileSync,rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {spawnSync} from 'node:child_process'
for(const [file,factory,directory,database] of [
  ['command-message-store.js','createCommandMessageStore','.agent-team-command-messages','messages.sqlite3'],
  ['session-root-store.js','createSessionRootStore','.agent-team-session-roots','roots.sqlite3'],
]){
 const root=mkdtempSync(join(tmpdir(),'store-constructor-leak-'))
 try{
  mkdirSync(join(root,directory));writeFileSync(join(root,directory,database),'invalid SQLite bytes')
  const source=new URL(`../../../../plugin/dsh-agent-team/src/${file}`,import.meta.url).href
  const program=`import {${factory}} from ${JSON.stringify(source)};import {unlinkSync} from 'node:fs';
    try{${factory}({root:process.argv[1]})}catch(e){console.log('constructor:',e.code)}
    try{unlinkSync(process.argv[2]);console.log('handle released')}catch(e){console.log('handle retained:',e.code)}`
  const result=spawnSync(process.execPath,['--input-type=module','-e',program,root,join(root,directory,database)],{windowsHide:true,encoding:'utf8'})
  console.log(file);console.log(result.stdout.trim());if(result.status!==0)throw Error(result.stderr)
 }finally{rmSync(root,{recursive:true,force:true})}
}
