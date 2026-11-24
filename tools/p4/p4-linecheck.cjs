const fs=require('fs');
const f=process.env.APPDATA+'/dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team/src/index.js';
const L=fs.readFileSync(f,'utf8').split(/\r?\n/);
console.log('L461 => ' + JSON.stringify(L[460].trim()));
console.log('L543 => ' + JSON.stringify(L[542].trim()));
console.log('registered before gate: ' + (460 < 542 ? 'YES' : 'NO'));
