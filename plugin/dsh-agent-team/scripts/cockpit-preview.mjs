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
const OUT = resolve(process.argv[2] || join(ROOT, 'output/cockpit-impl'))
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
const html = `<!doctype html><html><head><meta charset="utf-8"><style>html,body{margin:0;height:100%}#root{height:100vh;display:flex}</style>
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

const browser = await chromium.launch({
  executablePath: join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),
  args: ['--allow-file-access-from-files'],
})
const page = await browser.newPage({ viewport: { width: 1687, height: 1050 } })
page.on('pageerror', e => console.log('PAGEERROR', e.message))
page.on('console', m => console.log('CONSOLE', m.type(), m.text().slice(0, 300)))
await page.goto(pathToFileURL(join(dir, 'preview.html')).href)
try {
  await page.waitForSelector('.atw-cockpit', { timeout: 15000 })
} catch (e) {
  console.log('ROOT_HTML', (await page.evaluate(() => document.getElementById('root').innerHTML)).slice(0, 800))
  throw e
}
await page.waitForTimeout(1200)
const shot = async name => { await page.screenshot({ path: join(OUT, `${name}.png`) }); console.log('OK', name) }
await shot('01-指挥舱-真实数据')
const queue = await page.$('.atw-qcard .atw-primary')
if (queue) {
  await queue.click(); await page.waitForTimeout(400); await shot('02-决策链弹窗-真实数据')
  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
  const open = await page.evaluate(() => [...document.querySelectorAll('.atw-modal-overlay')].filter(o => getComputedStyle(o).display !== 'none').length)
  console.log('ESCAPE_CLOSES', open === 0)
  await page.click('text=＋ 正式提交'); await page.waitForTimeout(300)
  await page.click('.atw-modal textarea'); await page.keyboard.type('稳定性探针')
  const before = await page.evaluate(() => document.activeElement.tagName)
  await page.waitForTimeout(6000)
  const after = await page.evaluate(() => ({ tag: document.activeElement.tagName, val: (document.querySelector('.atw-modal textarea') || {}).value }))
  console.log('FOCUS_PROBE', before, JSON.stringify(after))
  if (after.tag !== before || !String(after.val).includes('稳定性探针')) { console.log('FOCUS_REGRESSION'); process.exitCode = 1 }
  await page.keyboard.press('Escape'); await page.waitForTimeout(300)
}
await page.click('.atw-mission >> text=任务看板'); await page.waitForTimeout(900); await shot('03-任务看板弹窗-真实数据')
await page.click('.atw-tabs >> text=Agent 团队'); await page.waitForTimeout(700); await shot('06-Agent身份条-真实数据')
const bindEntry = await page.$('text=绑定为总指挥…')
if (bindEntry) { await bindEntry.click(); await page.waitForTimeout(400); await shot('07-绑定确认抽屉-真实数据'); await page.keyboard.press('Escape'); await page.waitForTimeout(300) }
await page.click('.atw-modal-head >> text=关闭'); await page.waitForTimeout(300)
await page.click('.atw-mission >> text=工具'); await page.waitForTimeout(600); await shot('04-工具弹窗-真实数据')
await page.click('.atw-modal-head >> text=关闭'); await page.waitForTimeout(300)
await page.click('.atw-mission >> text=档案'); await page.waitForTimeout(600); await shot('05-档案-真实数据')
const probe = await page.evaluate(() => ({
  rail: document.querySelectorAll('.atw-rail, .atw-rail-item').length,
  tablesOutsideModal: [...document.querySelectorAll('table')].filter(t => !t.closest('.atw-modal')).length,
  mission: !!document.querySelector('.atw-mission'),
}))
console.log('PROBE', JSON.stringify(probe))
await browser.close()
server.close()