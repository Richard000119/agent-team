// Renders the REAL client bundle against the REAL backend service booted on
// this repository's ledger, using real React 18 in headless Chromium.
// Evidence for the v0.6 cockpit implementation; no DSH install is touched.
//   node scripts/cockpit-preview.mjs [outDir]
import http from 'node:http'
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = resolve(import.meta.dirname, '../../..')
const PLUGIN = resolve(import.meta.dirname, '..')
const OUT = resolve(process.argv[2] || join(ROOT, 'output/ui-002-host-theme-preview'))
const PYTHON = join(process.env.LOCALAPPDATA, 'Programs/DSH Desktop/resources/office-runtime/primary-runtime/dependencies/python/python.exe')

const host = await import(pathToFileURL(join(PLUGIN, 'src/index.js')))
const row = { id: 'agent-team', title: 'agent-team', path: ROOT, sessionIds: [] }
let route
const ctx = {
  connection: { fetch: { register: r => { route = r } } },
  workspaceRegistry: { get: id => (id === row.id ? row : undefined), list: () => [row] },
  sessions: { get: () => undefined },
  sessionPersistence: { stat: async () => ({ header: { cwd: ROOT } }) },
  subagents: { listDescendants: async () => [], prompt: async () => ({ messageId: 'x' }), interruptByParent: () => {} },
  logger: { warn: () => {} },
}
host.apply(ctx, { workspaceRoot: ROOT, python: PYTHON })
const server = http.createServer(async (req, res) => {
  if (req.method === 'OPTIONS') {
    res.writeHead(204, { 'access-control-allow-origin': '*', 'access-control-allow-methods': 'GET,POST,OPTIONS', 'access-control-allow-headers': '*' })
    res.end()
    return
  }
  const body = req.method === 'POST' ? await new Promise(r => { let b = ''; req.on('data', c => { b += c }); req.on('end', () => r(b)) }) : undefined
  const response = await route.fetch(new Request(`http://127.0.0.1${req.url}`, { method: req.method, body }))
  const text = await response.text()
  res.writeHead(response.status, { 'content-type': 'application/json', 'access-control-allow-origin': '*', 'access-control-allow-headers': '*' })
  res.end(text)
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port

const dir = await mkdtemp(join(tmpdir(), 'cockpit-preview-'))
const html = `<!doctype html><html><head><meta charset="utf-8"><style id="qa-real-host-base">:root{--dsw-alias-label-primary:#0f1115;--dsw-alias-label-secondary:#5e636e;--dsw-alias-bg-layer-1:#fff;--dsw-alias-bg-layer-2:#fff;--dsw-alias-button-primary-fill:#0f1115;--dsw-alias-label-primary-foreground:#fff}html,body{margin:0;height:100%;font:13px/20px "Segoe UI","Microsoft YaHei",sans-serif}#root{height:100vh;display:flex}</style>
<script src="${pathToFileURL(join(PLUGIN, 'node_modules/react/umd/react.development.js'))}"></script>
<script src="${pathToFileURL(join(PLUGIN, 'node_modules/react-dom/umd/react-dom.development.js'))}"></script>
<script>window.__ModuleLoader__ = { load: m => { window.__mod = m } };</script>
<script src="${pathToFileURL(join(PLUGIN, 'lib/client.js'))}"></script>
</head><body><div id="root"></div>
<script>
window.__api = 'http://127.0.0.1:${port}/api/agent-team';
const origFetch = window.fetch.bind(window);
window.fetch = (input, init) => origFetch(typeof input === 'string' && input.startsWith('/') ? 'http://127.0.0.1:${port}' + input : input, init);
const client = window.__mod.factory(() => React);
let Panel;
const empty = { getSnapshot: () => ({ byId: {}, items: [] }), subscribe: () => () => {} };
const sessionsStore = { getSnapshot: () => ({ byId: { 'root-preview': { id: 'root-preview', parentId: null, cwd: ${JSON.stringify(ROOT)}, title: 'Commander 预览' } } }), subscribe: () => () => {} };
const ctx = { sessions: { list: sessionsStore }, workspaces: { list: empty }, remote: { session: {} } };
client.apply({ ...ctx, desktopWorkbenches: { register: (e, c) => { Panel = c } }, effect: f => f() });
const service = { defaultWorkspace: () => ({ workspaceId: 'agent-team', path: ${JSON.stringify(ROOT)} }), currentSession: () => null };
ReactDOM.createRoot(document.getElementById('root')).render(
  React.createElement(Panel, { active: true, service, entry: { id: 'preview' }, ctx }));
</script></body></html>`
await writeFile(join(dir, 'preview.html'), html)
await mkdir(OUT, { recursive: true })


const browser = await chromium.launch({ executablePath: process.env.UI_PREVIEW_CHROMIUM || join(process.env.LOCALAPPDATA,'ms-playwright/chromium-1255/chrome-win64/chrome.exe'), args:['--allow-file-access-from-files'] })
const page = await browser.newPage({viewport:{width:1440,height:900}})
const results=[], errors=[]
page.on('pageerror',e=>errors.push(e.message))
const visibleModal=()=>page.locator('.atw-modal:visible').last()
async function click(name,scope=page){const b=scope.getByRole('button',{name,exact:true}).filter({visible:true}).first();if(!await b.count())throw Error('Missing button '+name);await b.click();await page.waitForTimeout(600)}

async function materialSnapshot(name){await page.waitForTimeout(250);
 const data=await page.evaluate(()=>{
  const nodes=['.atw','.atw-mission','.atw-modal','.atw-modal-head','.atw-main.atw-collaboration','.atw-collaboration button','.atw-collaboration input','.atw-collaboration textarea','.atw-tabs','.atw-tab[aria-selected=true]'];
  const lum=hex=>{if(!/^rgb\(/.test(hex))return null;const m=hex.match(/[0-9.]+/g);if(!m||m.length<3)return null;const a=m.slice(0,3).map(v=>{v=Number(v)/255;return v<=.04045?v/12.92:((v+.055)/1.055)**2.4});return .2126*a[0]+.7152*a[1]+.0722*a[2]};return nodes.map(selector=>{const e=[...document.querySelectorAll(selector)].find(n=>n.getClientRects().length);if(!e)return {selector,missing:true};const s=getComputedStyle(e),r=e.getBoundingClientRect();return {selector,background:s.backgroundColor,color:s.color,font:s.font,fontSize:s.fontSize,lineHeight:s.lineHeight,padding:s.padding,height:r.height,radius:s.borderRadius,shadow:s.boxShadow,blur:s.backdropFilter,transition:s.transitionDuration,animation:s.animationName,outline:s.outline,contrast:(()=>{const a=lum(s.color),b=lum(s.backgroundColor);return a===null||b===null?null:(Math.max(a,b)+.05)/(Math.min(a,b)+.05)})()}})
 });results.push({name:'material-'+name,styles:data,media:await page.evaluate(()=>({motion:matchMedia('(prefers-reduced-motion:reduce)').matches,forced:matchMedia('(forced-colors:active)').matches,transparency:matchMedia('(prefers-reduced-transparency:reduce)').matches,contrast:matchMedia('(prefers-contrast:more)').matches}))});await page.screenshot({path:join(OUT,'material-'+name+'.png')});
}
async function materialMatrix(){
 await materialSnapshot('light');
 await page.evaluate(()=>{window.__qaStyleOriginal=[...document.querySelectorAll('style')].map(n=>[n,n.textContent]);const styles=document.createElement('style');styles.id='qa-host-tokens';styles.textContent=':root{--dsw-alias-label-primary:#f2f3f5;--dsw-alias-label-secondary:#b5b8c0;--dsw-alias-bg-layer-1:#202124;--dsw-alias-bg-layer-2:#2b2d31;--dsw-alias-border-l2:rgba(255,255,255,.16);--dsw-alias-button-primary-fill:#f2f3f5;--dsw-alias-label-primary-foreground:#0f1115}';document.head.appendChild(styles)});
 await page.emulateMedia({colorScheme:'light'});await materialSnapshot('dark-host-light-os');
 await page.emulateMedia({forcedColors:'active'});await materialSnapshot('forced-colors');
 await page.emulateMedia({forcedColors:'none',reducedMotion:'reduce'});await materialSnapshot('reduced-motion');
 await page.emulateMedia({reducedMotion:'no-preference'});
 const cdp=await page.context().newCDPSession(page);
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-reduced-transparency',value:'reduce'}]});await materialSnapshot('reduced-transparency');
 await cdp.send('Emulation.setEmulatedMedia',{features:[{name:'prefers-contrast',value:'more'}]});await materialSnapshot('more-contrast');
 await cdp.send('Emulation.setEmulatedMedia',{features:[]});
 const removed=await page.evaluate(()=>{let count=0;for(const sheet of [...document.styleSheets]){let rules;try{rules=sheet.cssRules}catch{continue}for(let i=rules.length-1;i>=0;i--){const r=rules[i];if(r.type===CSSRule.SUPPORTS_RULE&&/backdrop-filter|color-mix/.test(r.conditionText)){sheet.deleteRule(i);count++}}}return count});results.push({name:'no-supports-simulation',removed});await materialSnapshot('without-supports-enhancement');
 await page.evaluate(()=>{for(const[n,text]of window.__qaStyleOriginal)n.textContent=text;document.querySelector('#qa-host-tokens').remove()});
 await page.emulateMedia({colorScheme:'dark'});await materialSnapshot('dark-os-fallback');
 await page.evaluate(()=>{const s=document.createElement('style');s.id='qa-light-tokens';s.textContent=':root{--dsw-alias-label-primary:#202124;--dsw-alias-label-secondary:#565b66;--dsw-alias-bg-layer-1:#fff;--dsw-alias-bg-layer-2:#fff;--dsw-alias-border-l2:rgba(25,30,40,.13);--dsw-alias-button-primary-fill:#0f1115;--dsw-alias-label-primary-foreground:#fff}';document.head.appendChild(s)});await materialSnapshot('light-host-dark-os');
 await page.evaluate(()=>document.querySelector('#qa-light-tokens').remove());await page.emulateMedia({colorScheme:'light'});
}

async function shot(name){
 await page.screenshot({path:join(OUT,name+'.png')});
 const metrics=await page.evaluate(()=>{
  const selectors=['#root','.atw','.atw-cockpit-root','.atw-cockpit-wrap','.atw-cockpit','.atw-zone-queue','.atw-zone-team','.atw-zone-out','.atw-queue','.atw-qscroll','.atw-qlist','.atw-teamlist','.atw-task-panel','.atw-cockpit-notices','.atw-outcomes','.atw-team-list','.atw-team-scroll','.atw-modal','.atw-modal-head','.atw-modal-body','.atw-tools-body','.atw-project-body','.atw-sidebar','.atw-main','.atw-board','.atw-column'];
  const geometry=selectors.flatMap(selector=>[...document.querySelectorAll(selector)].filter(e=>e.getClientRects().length&&e.getBoundingClientRect().height>0).map(e=>{const r=e.getBoundingClientRect(),s=getComputedStyle(e);const before=e.scrollTop;e.scrollTop=before+40;const canScroll=e.scrollTop!==before;e.scrollTop=before;return {selector,top:r.top,bottom:r.bottom,width:r.width,height:r.height,clientHeight:e.clientHeight,scrollHeight:e.scrollHeight,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,overflowY:s.overflowY,canScroll,font:s.font}}));
  const check=document.querySelector('input[type=checkbox]');const button=document.querySelector('button.atw-primary');
  const mh=document.querySelector('.atw-modal:has(.atw-tools-body) .atw-modal-head');const ms=[...document.querySelectorAll('.atw-tools-body .atw-main')].find(e=>e.getClientRects().length);let headerScroll=null;if(mh&&ms){const before=mh.getBoundingClientRect().top;const old=ms.scrollTop;ms.scrollTop=200;headerScroll={before,after:mh.getBoundingClientRect().top,scrollTop:ms.scrollTop,scrollHeight:ms.scrollHeight,clientHeight:ms.clientHeight};ms.scrollTop=old}const layout={regions:[...document.querySelectorAll('.atw-cockpit,.atw-zone-queue,.atw-zone-team,.atw-zone-out,.atw-mission,.atw-mission-actions,.atw-mission-secondary,.p0-workbench,.p0-sidebar,.p0-nav,.p0-content,.p0-card')].filter(e=>e.getClientRects().length).map(e=>{const s=getComputedStyle(e),r=e.getBoundingClientRect();return {selector:e.className,top:r.top,bottom:r.bottom,left:r.left,right:r.right,width:r.width,height:r.height,clientHeight:e.clientHeight,scrollHeight:e.scrollHeight,overflowY:s.overflowY,background:s.backgroundColor,color:s.color}}),entries:[...document.querySelectorAll('.atw-mission button')].filter(e=>e.getClientRects().length).map(e=>({text:e.textContent,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom})),p0Controls:[...document.querySelectorAll('.p0-workbench button')].filter(e=>e.getClientRects().length).map(e=>({text:e.textContent,top:e.getBoundingClientRect().top,bottom:e.getBoundingClientRect().bottom}))};return {layout,headerScroll,width:innerWidth,height:innerHeight,documentWidth:document.documentElement.scrollWidth,documentHeight:document.documentElement.scrollHeight,geometry,checkbox:check?{width:check.getBoundingClientRect().width,height:check.getBoundingClientRect().height}:null,button:button?{font:getComputedStyle(button).font,padding:getComputedStyle(button).padding,height:button.getBoundingClientRect().height}:null};
 });results.push({name,...metrics});
}async function step(name,fn){try{await fn()}catch(e){results.push({name,error:e.message});console.log('STEP_FAIL',name,e.message)}}
async function close(){const drawer=page.locator('.atw-overlay:visible').last();if(await drawer.count()){await page.keyboard.press('Escape');await page.waitForTimeout(200)}const m=visibleModal();if(await m.count())await click('关闭',m)}

try{
 const requests=[];page.on('request',req=>{if(req.method()==='POST'){try{requests.push(req.postDataJSON())}catch{}}});
 let fixtureSlot='project-commander',fixtureLong=false,fixtureBound=false;
 await page.route('**/session-link',async route=>{let b;try{b=route.request().postDataJSON()}catch{}if(b?.action==='session-root-inspect')await route.fulfill({json:{ok:true,data:{bindings:[{workspaceId:'agent-team',slot:fixtureSlot,role:fixtureSlot==='role:test'?'test':'commander',sessionId:'root-preview',bindingId:fixtureBound?'ui003-bound':'ui003-'+fixtureSlot,revision:fixtureBound?2:1,modelState:'ready',...(fixtureLong?{longEvidence:'长绑定技术资料\n'.repeat(500)}:{})}],slotRevisions:{'overall-commander:*':fixtureBound?2:1,'project-commander:agent-team':fixtureBound?2:1}}}});else if(b?.action==='session-root-ensure')await route.fulfill({json:{ok:true,data:{operation:{state:'created',sessionId:'root-preview',modelState:'ready'},sessionId:'root-preview'}}});else if(b?.action==='session-root-bind'){fixtureBound=true;await route.fulfill({json:{ok:true,data:{binding:{workspaceId:b.workspaceId,slot:b.slot,sessionId:b.sessionId,bindingId:'ui003-bound',revision:b.expectedRevision+1,modelState:'ready'}}}})}else if(!b)await route.fulfill({json:{ok:true,data:{capabilities:{roots:{available:true,inspect:true,create:true,bind:true},messages:{available:true,send:true,reply:true,inspect:true,reconcile:true},tools:{available:false},model:{catalog:false,explicitSelection:false,changesHostDefault:false}}}}});else await route.continue()});
 await page.goto(pathToFileURL(join(dir,'preview.html')).href);await page.waitForSelector('.atw-cockpit');await page.waitForFunction(()=>document.querySelectorAll('.atw-qcard').length>0,{},{timeout:60000});
 const metrics=async name=>{await page.waitForTimeout(100);const data=await visibleModal().evaluate(e=>{const r=e.getBoundingClientRect(),body=e.querySelector('.atw-modal-body'),close=e.querySelector('button[aria-label="关闭"]');return {className:e.className,top:r.top,bottom:r.bottom,height:r.height,text:e.innerText,scope:e.querySelector('.atw-modal-heading p')?.textContent,body:body?{height:body.clientHeight,scrollHeight:body.scrollHeight,overflow:getComputedStyle(body).overflowY}:null,close:{svg:!!close?.querySelector('svg'),label:close?.getAttribute('aria-label'),height:close?.getBoundingClientRect().height}}});results.push({name,...data});await page.screenshot({path:join(OUT,name+'.png')});return data};
 const identity=async()=>{await page.getByRole('button',{name:/查看指挥身份|身份未知|未绑定指挥|指挥身份/}).filter({visible:true}).first().click();await click('重新检测指挥身份',visibleModal());await page.waitForTimeout(150)};
 for(const slot of ['overall-commander','project-commander','role:test']){fixtureSlot=slot;await identity();const expected=slot==='overall-commander'?'总指挥':slot==='project-commander'?'项目指挥':'角色：test';await visibleModal().locator('.atw-pill').filter({hasText:expected}).first().waitFor({state:'visible',timeout:5000});const m=await metrics('identity-'+slot.replace(':','-'));if(slot==='role:test'&&m.text.includes('工作区 · 项目指挥'))throw Error('ordinary role mislabeled project');await close()}
 fixtureLong=true;fixtureSlot='role:test';await identity();await visibleModal().getByText('完整绑定信息',{exact:true}).click();await metrics('identity-long');await page.setViewportSize({width:700,height:600});await metrics('identity-long700');await page.keyboard.press('Tab');const c=visibleModal().getByRole('button',{name:'关闭',exact:true});await c.focus();results.push({name:'close-focus',value:await c.evaluate(e=>({focusVisible:e.matches(':focus-visible'),outline:getComputedStyle(e).outline,svg:!!e.querySelector('svg')}))});await page.keyboard.press('Enter');if(await visibleModal().count())throw Error('Enter close failed');await page.setViewportSize({width:1440,height:900});
 const requestCount=requests.length;await click('操作指引');const guide=await metrics('guide');const steps=await visibleModal().locator('.atw-guide>li').count();results.push({name:'guide-check',steps,requests:requests.slice(requestCount)});if(steps!==5)throw Error('guide must have five steps');await visibleModal().getByRole('button',{name:'关闭',exact:true}).focus();await page.keyboard.press('Enter');
 results.push({name:'links',styles:await page.locator('.atw-mission .atw-link').evaluateAll(ns=>ns.map(e=>({text:e.textContent,decoration:getComputedStyle(e).textDecorationLine,height:e.getBoundingClientRect().height})))});
 await click('工具');await metrics('tools');await click('会话协作',visibleModal());
 const collaboration=page.locator('.atw-collaboration');await collaboration.waitFor({state:'visible'});
 const collaborationMetrics=async name=>{const data=await collaboration.evaluate(e=>{const layout=e.querySelector('.atw-collab-layout'),current=e.querySelector('.atw-collab-current'),summary=e.querySelector('.atw-collab-summary-desktop'),fold=e.querySelector('.atw-collab-summary-mobile'),r=e.getBoundingClientRect();return {viewport:{width:innerWidth,height:innerHeight},panel:{left:r.left,right:r.right,width:r.width,clientWidth:e.clientWidth,scrollWidth:e.scrollWidth,height:r.height},layoutColumns:layout&&getComputedStyle(layout).gridTemplateColumns,mainStep:current?.innerText,summaryDisplay:summary&&getComputedStyle(summary).display,foldDisplay:fold&&getComputedStyle(fold).display,foldOpen:fold?.open,emptyRecoveryVisible:[...e.querySelectorAll('.atw-manager-pane h3')].some(h=>h.textContent==='待处理操作与查证'),activeStep:e.querySelector('.atw-collab-step[aria-current="step"]')?.innerText,stepButtons:[...e.querySelectorAll('.atw-collab-step')].map(b=>({text:b.innerText,visible:!!b.getClientRects().length,disabled:b.disabled})),hiddenInputs:[...e.querySelectorAll('input,select,textarea')].filter(n=>!n.getClientRects().length).map(n=>n.getAttribute('aria-label')||n.type||n.tagName)}});results.push({name:'collaboration-'+name,...data});await page.screenshot({path:join(OUT,'collaboration-'+name+'.png')});return data};
 let collaborationSnapshot=await collaborationMetrics('wide');if(collaborationSnapshot.panel.scrollWidth>collaborationSnapshot.panel.clientWidth)throw Error('Wide collaboration panel overflows horizontally');
 await click('核对已有会话',visibleModal());await visibleModal().getByLabel('已有普通会话 ID').fill('root-preview');await page.waitForFunction(()=>{const b=[...document.querySelectorAll('.atw-collaboration button[type=submit]')].find(x=>x.textContent.includes('核对并复用'));return b&&!b.disabled},{},{timeout:5000});await click('核对并复用（不创建）',visibleModal());await visibleModal().getByRole('button',{name:/核对并确认绑定/}).waitFor({state:'visible'});
 if(!(await collaboration.innerText()).includes('候选根会话：root-preview'))throw Error('Binding confirmation did not show the inspected candidate');
 await page.setViewportSize({width:700,height:600});collaborationSnapshot=await collaborationMetrics('narrow-confirm');if(collaborationSnapshot.panel.scrollWidth>collaborationSnapshot.panel.clientWidth)throw Error('Narrow collaboration panel overflows horizontally');if(collaborationSnapshot.summaryDisplay!=='none'||collaborationSnapshot.foldDisplay==='none')throw Error('Narrow collaboration summary is not folded');if(collaborationSnapshot.emptyRecoveryVisible)throw Error('Default session binding view shows an empty recovery card');if(!collaborationSnapshot.activeStep.includes('核对并确认绑定'))throw Error('Confirmation step is not the active step');
 if(requests.filter(row=>row?.action==='session-root-bind').length!==0)throw Error('Binding was posted before explicit confirmation');
 await collaboration.locator('input[type="checkbox"]').check();await click('保存角色绑定',visibleModal());
  await page.waitForFunction(()=>document.querySelector('.atw-collab-step[aria-current="step"]')?.innerText.includes('查看完成回执'),{},{timeout:5000});
 const bindingPosts=requests.filter(row=>row?.action==='session-root-bind');if(bindingPosts.length!==1)throw Error('Expected exactly one explicit binding request');
 collaborationSnapshot=await collaborationMetrics('narrow-complete');if(!collaborationSnapshot.mainStep.includes('绑定已核对'))throw Error('Verified completion receipt is not displayed');
 await page.keyboard.press('Escape');await page.waitForTimeout(200);if(await page.locator('.atw-project-dialog:modal').count())throw Error('Escape did not close tools modal');await page.setViewportSize({width:1440,height:900});
 await click('工具');await click('关闭',visibleModal());
 await page.evaluate(()=>{const host=document.createElement('div');host.id='qa-host-workbench-toggle';host.style.cssText='position:fixed;z-index:2147483000;top:8px;right:8px';host.innerHTML='<button type="button">Host workbench switch</button>';document.body.appendChild(host)});
 await click('任务看板');await visibleModal().locator('.atw-column .atw-card').first().waitFor({state:'visible',timeout:60000});
 const layer=await page.evaluate(()=>{const d=document.querySelector('.atw-project-dialog'),host=document.querySelector('#qa-host-workbench-toggle button'),r=host.getBoundingClientRect(),top=document.elementFromPoint(r.x+r.width/2,r.y+r.height/2);return {isModal:d?.matches(':modal'),open:d?.open,hostCovered:!!d&&top!==host,topElement:top?.tagName,topClass:top?.className,backdrop:getComputedStyle(d,'::backdrop').backgroundColor,rect:(()=>{const x=d?.getBoundingClientRect();return x&&{top:x.top,left:x.left,right:x.right,bottom:x.bottom}})()}});
 results.push({name:'project-top-layer',...layer});if(!layer.isModal||!layer.hostCovered)throw Error('Project modal did not cover the high-z-index host workbench control');
 await metrics('project');await close();await page.waitForTimeout(100);const focusRestored=await page.evaluate(()=>document.activeElement?.textContent?.includes('任务看板')||document.activeElement?.getAttribute('aria-label')?.includes('任务看板'));results.push({name:'project-focus-restored',focusRestored});
 if(!focusRestored)throw Error('Closing the project dialog did not restore focus to the opener');
 const openBoard=async()=>{await click('任务看板');await visibleModal().locator('.atw-column .atw-card').first().waitFor({state:'visible',timeout:60000});};
 await openBoard();await click('AI草稿',visibleModal());await page.locator('.atw-drawer:visible').waitFor({state:'visible'});if(await page.locator('.atw-project-dialog:modal').count())throw Error('Opening AI draft left the project dialog active');results.push({name:'project-ai-draft-open',visible:true});await page.keyboard.press('Escape');await page.waitForTimeout(150);if(await page.locator('.atw-drawer:visible').count())throw Error('AI draft drawer did not close');
 await openBoard();await visibleModal().locator('.atw-column .atw-card').first().click();await page.locator('.atw-drawer:visible').waitFor({state:'visible'});if(await page.locator('.atw-project-dialog:modal').count())throw Error('Opening task details left the project dialog active');results.push({name:'project-task-details-open',visible:true});await page.keyboard.press('Escape');await page.waitForTimeout(150);
 await openBoard();await click('+ 新增任务',visibleModal());await page.locator('.atw-drawer:visible').waitFor({state:'visible'});if(await page.locator('.atw-project-dialog:modal').count())throw Error('Opening the add-task drawer left the project dialog active');results.push({name:'project-add-task-open',visible:true});await page.keyboard.press('Escape');await page.waitForTimeout(150);
 await openBoard();await click('下发任务',visibleModal());await visibleModal().getByRole('heading',{name:'下发任务'}).waitFor({state:'visible'});if(await page.locator('.atw-project-dialog:modal').count())throw Error('Opening dispatch left the project dialog active');results.push({name:'project-dispatch-open',visible:true});await page.keyboard.press('Escape');await page.waitForTimeout(150);if(await visibleModal().count())throw Error('Dispatch modal did not close');
 await openBoard();await page.keyboard.press('Escape');await page.waitForTimeout(200);if(await page.locator('.atw-project-dialog:modal').count())throw Error('Escape did not close the project dialog');
 if(await page.locator('.atw-project-dialog:modal').count())throw Error('Project dialog remained in top layer after close');
 await page.evaluate(()=>document.querySelector('#qa-host-workbench-toggle')?.remove());
 const errorsOrOverflow=results.filter(r=>r.bottom>900||r.height>900);await writeFile(join(OUT,'coverage.json'),JSON.stringify({results,errors,requests,errorsOrOverflow},null,2));console.log(JSON.stringify({errors,results:results.map(x=>({name:x.name,height:x.height,scope:x.scope,steps:x.steps})),errorsOrOverflow},null,2));if(errors.length)process.exitCode=1;
}finally{await browser.close();server.close()}
// This fixture exposes the real component for deterministic non-mutating states.
// It never changes product files or contacts a host inference service.











