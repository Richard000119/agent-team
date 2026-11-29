import {readFile,writeFile,mkdir,mkdtemp} from 'node:fs/promises'
import {resolve,join} from 'node:path'
import {tmpdir} from 'node:os'
import {pathToFileURL} from 'node:url'
import {chromium} from 'playwright-core'
const plugin=resolve(import.meta.dirname,'..'),out=resolve(import.meta.dirname,'../../../output/ui-002-preview'),dir=await mkdtemp(join(tmpdir(),'ui002-fixture-'))
await mkdir(out,{recursive:true})
const bundle=await readFile(join(plugin,'lib/client.js'),'utf8')
const exposed=bundle.replace(/  return \{\r?\n    inject:/,'  window.__qa={ModelDispatch,SessionCollaboration};\n  return {\n    inject:')
if(exposed===bundle)throw Error('Cannot expose real components')
await writeFile(join(dir,'bundle.js'),exposed)
await writeFile(join(dir,'fixture.html'),`<!doctype html><html><head><meta charset="utf-8"><style>body{margin:0;background:#f7f7f8}#root{padding:24px;box-sizing:border-box}.fixture-label{font:14px sans-serif;padding:12px;color:#596579}</style><script src="${pathToFileURL(join(plugin,'node_modules/react/umd/react.development.js'))}"></script><script src="${pathToFileURL(join(plugin,'node_modules/react-dom/umd/react-dom.development.js'))}"></script><script>window.__ModuleLoader__={load:m=>window.__mod=m}</script><script src="${pathToFileURL(join(dir,'bundle.js'))}"></script></head><body><div class="fixture-label">UI-002 浏览器测试夹具 · 非生产数据</div><div id="root" class="atw dsh-agt"></div></body></html>`)
const browser=await chromium.launch({executablePath:join(process.env.LOCALAPPDATA,'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),args:['--allow-file-access-from-files']})
const page=await browser.newPage({viewport:{width:1440,height:900}}),errors=[]
page.on('pageerror',e=>errors.push(e.message))
try{
await page.goto(pathToFileURL(join(dir,'fixture.html')).href)
await page.evaluate(()=>{
const id='11111111-1111-4111-8111-111111111111',gen='22222222-2222-4222-8222-222222222222';const snapshot={binding:{workspaceKey:id,revision:1},missions:[{slug:'ui-test-fixture',missionIdentity:{missionId:id,generation:gen},identityStatus:'registered',taskIdentities:[{rawTaskId:'UI-FIXTURE-1',entityId:id,generation:gen,identityStatus:'registered'}],legacy:{metadata:{slug:'ui-test-fixture',goal:'验证完整模型预览的内容层级'},tasks:[]}}],source:{system:'legacy-cli'},observedAt:new Date().toISOString(),errors:[]}
window.fetch=async(url,options)=>{const b=JSON.parse(options?.body||'{}');let data;if(b.action==='p0-read')return {ok:true,json:async()=>({ok:true,contractVersion:1,data:snapshot})};if(b.action==='catalog')data={status:'ready',groups:[{id:'test-provider',name:'测试提供商',models:[{id:'test-model',name:'测试模型'}]}],allowedRoutes:[{provider:'test-provider',model:'test-model'}],binding:{workspaceId:'fixture',rootSessionId:'fixture-root'},price:'unknown',supplierExecution:'unknown',failures:[]};else if(b.action==='task-source')data={taskVersionToken:'sha256:'+ 'a'.repeat(64),templateVersion:'cli-worker-v1',sourceEvidence:{bindingRevision:1}};else if(b.action==='prepare')data={previewId:'fixture-preview',revision:1,previewHash:'b'.repeat(64),selectionResolved:b.choice.selection,selectionSource:'explicit',taskVersionToken:'sha256:'+'a'.repeat(64),templateVersion:'cli-worker-v1',templateHash:'sha256:'+'c'.repeat(64),promptText:'测试夹具：请核对完整任务正文。\n此处为浏览器验收样本，不会创建或下发任何成员。',promptHash:'sha256:'+'d'.repeat(64),catalogHash:'e'.repeat(64),expiresAt:Date.now()+3600000,targetBinding:{workspaceId:'fixture',rootSessionId:'fixture-root',taskRef:b.taskRef},sourceEvidence:{bindingRevision:1}};else return {ok:false,status:403,json:async()=>({ok:false,error:{code:'TEST_BLOCKED',message:'测试禁止业务写入'}})};return {ok:true,status:200,json:async()=>({ok:true,data})}}
const client=window.__mod.factory(()=>React);client.apply({desktopWorkbenches:{register:()=>{}},effect:f=>f()});ReactDOM.createRoot(document.getElementById('root')).render(React.createElement(window.__qa.ModelDispatch,{workspaceId:'fixture',rootSessionId:'fixture-root',roots:[{id:'fixture-root',title:'测试指挥'}],boundRootSessionId:'fixture-root',enabled:true,active:true}))
})
await page.waitForTimeout(800)
await page.getByRole('button',{name:'读取模型目录',exact:true}).click();await page.waitForTimeout(400);await page.getByRole('button',{name:'读取任务来源',exact:true}).click();await page.waitForTimeout(400);console.log('SELECTS',await page.locator('select').evaluateAll(ns=>ns.map(n=>({label:n.getAttribute('aria-label'),options:[...n.options].map(o=>({value:o.value,text:o.text}))}))));console.log('BUTTONS',await page.getByRole('button').allTextContents())
const model=page.getByRole('button',{name:'选择模型 test-provider/test-model',exact:true});if(await model.count())await model.click()
await page.waitForTimeout(500)
console.log('TEXT',await page.locator('body').innerText());await page.getByRole('button',{name:'准备冻结预览',exact:true}).click({timeout:1500});await page.waitForTimeout(700)
await page.screenshot({path:join(out,'10-model-frozen-fixture.png'),fullPage:true})
const result=await page.evaluate(()=>({text:document.body.innerText,details:[...document.querySelectorAll('details')].map(d=>({summary:d.querySelector('summary')?.innerText,open:d.open})),errors:[]}))
if(!result.text.includes('冻结预览已准备'))throw Error('Fixture preview was not created')
result.styles=await page.evaluate(()=>{const b=document.querySelector('button');const sample=()=>{const s=getComputedStyle(b);return {background:s.backgroundColor,font:s.font,padding:s.padding}};document.querySelector('#root').classList.add('atw-modal');const intact=sample();document.querySelector('#root').classList.remove('atw');return {intact,independent:sample()}});result.responsive=[];for(const width of [1024,700]){await page.setViewportSize({width,height:900});result.responsive.push(await page.evaluate(()=>({width:innerWidth,documentWidth:document.documentElement.scrollWidth})));await page.screenshot({path:join(out,'model-fixture-'+width+'.png'),fullPage:true})}const detail=page.locator('summary').filter({hasText:'展开完整投递正文'});await detail.focus();await page.keyboard.press('Enter');result.keyboardOpened=await detail.evaluate(n=>n.parentElement.open);await writeFile(join(out,'fixture-result.json'),JSON.stringify({...result,errors},null,2));console.log('FIXTURE_OK',JSON.stringify({details:result.details,errors}))
}finally{await browser.close()}





