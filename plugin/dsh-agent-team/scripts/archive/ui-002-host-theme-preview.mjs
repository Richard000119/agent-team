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


const browser = await chromium.launch({ executablePath: join(process.env.LOCALAPPDATA,'ms-playwright/chromium-1255/chrome-win64/chrome.exe'), args:['--allow-file-access-from-files'] })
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
 await page.goto(pathToFileURL(join(dir,'preview.html')).href);await page.waitForSelector('.atw-cockpit');await page.waitForFunction(()=>document.querySelectorAll('.atw-qcard').length>0,{},{timeout:60000})
 await shot('01-cockpit');await page.setViewportSize({width:700,height:600});await shot('cockpit-700x600');await page.setViewportSize({width:1440,height:900});for(const width of [1024,700]){await page.setViewportSize({width,height:width===1024?768:900});await shot('cockpit-'+width)}await page.setViewportSize({width:1440,height:900});await page.locator('#root').evaluate(n=>n.style.width='700px');await shot('cockpit-container700');await page.locator('#root').evaluate(n=>n.style.width='')
 await page.route('**/session-link',async route=>{let b;try{b=route.request().postDataJSON()}catch{}if(b?.action==='session-root-inspect'){await route.fulfill({json:{ok:true,data:{bindings:[{workspaceId:'agent-team',slot:'project-commander',role:'commander',sessionId:'root-preview',bindingId:'ui-002-browser-fixture',revision:1,modelState:'ready'}]}}})}else await route.continue()});await step('identity',async()=>{const b=page.getByRole('button',{name:/查看指挥身份|身份未知|未绑定指挥/}).first();await b.click();await page.waitForTimeout(500);await click('重新检测指挥身份',visibleModal());await page.waitForTimeout(500);await shot('02-identity');await close();await page.unroute('**/session-link')})
 await step('workspace',async()=>{await page.getByRole('button',{name:/工作区状态.*能力详情|状态可能过期/}).first().click();await page.waitForTimeout(600);await shot('03-workspace');await close()})
 await step('tools',async()=>{await click('工具');await shot('04-p0');await page.evaluate(()=>{const s=document.createElement('style');s.id='qa-p0-dark';s.textContent=':root{--dsw-alias-label-primary:#f2f3f5;--dsw-alias-label-secondary:#b5b8c0;--dsw-alias-bg-layer-1:#202124;--dsw-alias-bg-layer-2:#2b2d31;--dsw-alias-border-l2:rgba(255,255,255,.16)}';document.head.appendChild(s)});await page.waitForTimeout(250);await shot('p0-dark-host');await page.emulateMedia({forcedColors:'active'});await page.waitForTimeout(250);await shot('p0-forced-colors');await page.emulateMedia({forcedColors:'none'});await page.evaluate(()=>document.querySelector('#qa-p0-dark').remove());await page.waitForTimeout(250);await click('模型分派',visibleModal());await shot('05-model');await click('会话协作',visibleModal());await shot('06-collaboration');await materialMatrix();await page.setViewportSize({width:700,height:600});await shot('collaboration-700x600');results.push({name:'collaboration-controls-reach',checks:await page.evaluate(()=>[...document.querySelectorAll('.atw-collaboration button')].filter(e=>e.getClientRects().length).map(e=>{let n=e.parentElement;while(n){if(/auto|scroll/.test(getComputedStyle(n).overflowY)){n.scrollTop=Math.max(0,e.getBoundingClientRect().bottom-n.getBoundingClientRect().bottom+n.scrollTop+8)}n=n.parentElement}const r=e.getBoundingClientRect();let clipped=[];n=e.parentElement;while(n){const s=getComputedStyle(n),p=n.getBoundingClientRect();if(/auto|scroll|hidden|clip/.test(s.overflowY)&&(r.bottom>p.bottom+1||r.top<p.top-1))clipped.push(n.className);n=n.parentElement}return {label:e.textContent,top:r.top,bottom:r.bottom,clipped,reachable:!clipped.length&&r.top>=0&&r.bottom<=innerHeight}}))});await page.setViewportSize({width:1440,height:900});for(const width of [1024,700]){await page.setViewportSize({width,height:width===1024?768:900});await shot('collaboration-'+width)}await page.setViewportSize({width:1440,height:900});await close()})
 await step('project',async()=>{await click('任务看板');await visibleModal().locator('.atw-column .atw-card').first().waitFor({state:'visible',timeout:60000});await shot('07-board');await page.setViewportSize({width:700,height:600});await shot('board-700x600');results.push({name:'short-board-reach',check:await page.locator('.atw-project-body .atw-main:visible').evaluate(main=>{const board=main.querySelector('.atw-board'),card=main.querySelector('.atw-column .atw-card');if(!board||!card)return {missing:true};const initial=card.getBoundingClientRect(),m=main.getBoundingClientRect();main.scrollTop=card.getBoundingClientRect().bottom-m.bottom+main.scrollTop+8;const after=card.getBoundingClientRect();const state={mainOverflow:getComputedStyle(main).overflowY,initialTop:initial.top,initialBottom:initial.bottom,mainTop:m.top,mainBottom:m.bottom,afterTop:after.top,afterBottom:after.bottom,scrollTop:main.scrollTop,reachable:after.top>=m.top&&after.bottom<=m.bottom};main.scrollTop=0;return state})});await page.setViewportSize({width:1440,height:900});for(const width of [1024,700]){await page.setViewportSize({width,height:width===1024?768:900});await shot('board-'+width)}await page.setViewportSize({width:1440,height:900});results.push({name:'board-columns',columns:await page.locator('.atw-column:visible').evaluateAll(nodes=>nodes.map(n=>({width:n.getBoundingClientRect().width,scrollHeight:n.scrollHeight,clientHeight:n.clientHeight}))) });for(const label of ['项目概览','项目背景','Agent 团队']){await visibleModal().getByRole('tab',{name:label,exact:true}).click();await page.waitForTimeout(500);await shot('project-'+label)}await visibleModal().getByRole('tab',{name:/最近事件/}).click();await page.waitForTimeout(500);await shot('project-events');await close()})
 await step('ai',async()=>{await click('AI草稿');await shot('08-ai');await close()})
 await step('archive',async()=>{await click('档案');await shot('09-archive')})
 for(const [width,height]of[[1024,768],[700,900]]){await page.setViewportSize({width,height});await page.waitForTimeout(300);await shot('responsive-'+width)}
 const violations=results.flatMap(r=>(r.geometry||[]).flatMap(g=>{if(['#root','.atw','.atw-modal'].includes(g.selector)&&g.bottom>r.height+1)return [r.name+': '+g.selector+' exceeds viewport'];if(g.selector==='.atw-board'&&g.height<100)return [r.name+': board height '+g.height];return []}));if(violations.length){console.log('GEOMETRY_VIOLATIONS',violations);process.exitCode=1}await writeFile(join(OUT,'coverage.json'),JSON.stringify({results,errors,violations},null,2));console.log(JSON.stringify({results,errors},null,2))
 if(errors.length||results.some(r=>r.error||r.documentWidth>r.width+1))process.exitCode=1
}finally{await browser.close();server.close()}
// This fixture exposes the real component for deterministic non-mutating states.
// It never changes product files or contacts a host inference service.











