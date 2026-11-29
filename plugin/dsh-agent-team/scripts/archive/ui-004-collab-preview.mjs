// Focused UI-004 evidence: drives ONLY 工具 → 会话协作 against the real built
// client bundle, real React 18 and a real browser, and records layout, step and
// request evidence for the three-step binding flow.
//   node scripts/ui-004-collab-preview.mjs [outDir]
// Browser: process.env.UI_PREVIEW_CHROMIUM (local Microsoft Edge), otherwise the
// bundled chromium-1255 path. No DSH install is touched and nothing is submitted
// to a host inference service.
import http from 'node:http'
import { mkdtemp, writeFile, mkdir } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const ROOT = resolve(import.meta.dirname, '../../..')
const PLUGIN = resolve(import.meta.dirname, '..')
const OUT = resolve(process.argv[2] || join(ROOT, 'projects/ui-004/artifacts/UI-004-IMPL/preview'))
const EXECUTABLE = process.env.UI_PREVIEW_CHROMIUM || join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe')
const PYTHON = join(process.env.LOCALAPPDATA, 'Programs/DSH Desktop/resources/office-runtime/primary-runtime/dependencies/python/python.exe')

const assertions = []
const metrics = []
const failures = []
const check = (name, ok, detail) => {
  assertions.push({ name, pass: !!ok, detail })
  if (!ok) failures.push(`${name} :: ${JSON.stringify(detail)}`)
}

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

const dir = await mkdtemp(join(tmpdir(), 'ui-004-collab-preview-'))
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

const browser = await chromium.launch({ executablePath: EXECUTABLE, args: ['--allow-file-access-from-files'] })
const browserVersion = browser.version()
const page = await browser.newPage({ viewport: { width: 1440, height: 900 } })
const pageErrors = [], consoleErrors = [], posts = [], failedResponses = []
let domExcerpt = null
page.on('pageerror', e => pageErrors.push(e.message))
page.on('console', m => { if (m.type() === 'error') consoleErrors.push(m.text()) })
page.on('response', res => { if (res.status() >= 400) failedResponses.push({ url: res.url(), status: res.status() }) })
page.on('request', req => {
  if (req.method() !== 'POST') return
  let action = null
  try { action = req.postDataJSON()?.action ?? null } catch {}
  posts.push({ url: req.url(), action })
})
const modal = () => page.locator('.atw-modal:visible').last()
async function click(name, scope = page) {
  const b = scope.getByRole('button', { name, exact: true }).filter({ visible: true }).first()
  if (!await b.count()) throw Error('missing button: ' + name)
  await b.click()
  await page.waitForTimeout(500)
}
const collaboration = () => page.locator('.atw-collaboration')
async function snapshot(name) {
  await page.waitForTimeout(250)
  const data = await collaboration().evaluate(e => {
    const box = n => { if (!n) return null; const r = n.getBoundingClientRect(); return { left: r.left, right: r.right, top: r.top, bottom: r.bottom, width: r.width, height: r.height } }
    const layout = e.querySelector('.atw-collab-layout'), current = e.querySelector('.atw-collab-current'),
      summary = e.querySelector('.atw-collab-summary-desktop'), fold = e.querySelector('.atw-collab-summary-mobile')
    const r = e.getBoundingClientRect(), de = document.documentElement
    return {
      viewport: { width: innerWidth, height: innerHeight },
      panel: { left: r.left, right: r.right, width: r.width, clientWidth: e.clientWidth, scrollWidth: e.scrollWidth, overflowX: getComputedStyle(e).overflowX },
      document: { scrollWidth: de.scrollWidth, clientWidth: de.clientWidth },
      layout: { columns: layout && getComputedStyle(layout).gridTemplateColumns, box: box(layout), current: box(current), summary: box(summary) },
      summaryDisplay: summary && getComputedStyle(summary).display,
      summaryVisible: !!summary && summary.getClientRects().length > 0,
      foldDisplay: fold && getComputedStyle(fold).display,
      foldVisible: !!fold && fold.getClientRects().length > 0,
      foldOpen: fold?.open ?? null,
      recoveryCardCount: [...e.querySelectorAll('h3')].filter(h => h.textContent === '待处理操作与查证').length,
      emptyRecoveryVisible: [...e.querySelectorAll('h3')].some(h => h.textContent === '待处理操作与查证' && h.getClientRects().length > 0),
      activeStep: e.querySelector('.atw-collab-step[aria-current="step"]')?.innerText ?? null,
      currentStepText: current?.innerText?.slice(0, 600) ?? null,
      stepButtons: [...e.querySelectorAll('.atw-collab-step')].map(b => ({ text: b.innerText, visible: !!b.getClientRects().length, disabled: b.disabled })),
      hiddenFocusable: [...e.querySelectorAll('input,select,textarea,button')].filter(n => !n.getClientRects().length && !n.disabled).map(n => n.getAttribute('aria-label') || (n.textContent || '').trim().slice(0, 24)),
      hasCompleteCard: [...e.querySelectorAll('h3')].some(h => h.textContent === '绑定已核对'),
      hasCandidateLine: (e.innerText || '').includes('候选根会话：root-preview'),
    }
  })
  metrics.push({ name, ...data })
  await page.screenshot({ path: join(OUT, 'collab-' + name + '.png') })
  return data
}

try {
  let fixtureBound = false
  await page.route('**/session-link', async route => {
    let b
    try { b = route.request().postDataJSON() } catch {}
    if (b?.action === 'session-root-inspect') {
      await route.fulfill({ json: { ok: true, data: { bindings: [{ workspaceId: 'agent-team', slot: 'project-commander', role: 'commander', sessionId: 'root-preview', bindingId: fixtureBound ? 'ui004-bound' : 'ui004-preview', revision: fixtureBound ? 2 : 1, modelState: 'ready' }], slotRevisions: { 'overall-commander:*': fixtureBound ? 2 : 1, 'project-commander:agent-team': fixtureBound ? 2 : 1 } } } })
    } else if (b?.action === 'session-root-ensure') {
      await route.fulfill({ json: { ok: true, data: { operation: { state: 'created', sessionId: 'root-preview', modelState: 'ready' }, sessionId: 'root-preview' } } })
    } else if (b?.action === 'session-root-bind') {
      fixtureBound = true
      await route.fulfill({ json: { ok: true, data: { binding: { workspaceId: b.workspaceId, slot: b.slot, sessionId: b.sessionId, bindingId: 'ui004-bound', revision: Number(b.expectedRevision) + 1, modelState: 'ready' } } } })
    } else if (b?.action === 'session-root-list') {
      await route.fulfill({ json: { ok: true, data: { roots: [] } } })
    } else if (!b) {
      await route.fulfill({ json: { ok: true, data: { capabilities: { roots: { available: true, inspect: true, create: true, bind: true }, messages: { available: true, send: true, reply: true, inspect: true, reconcile: true }, tools: { available: false }, model: { catalog: false, explicitSelection: false, changesHostDefault: false } } } } })
    } else {
      await route.continue()
    }
  })
  await page.goto(pathToFileURL(join(dir, 'preview.html')).href)
  await page.waitForSelector('.atw-cockpit', { timeout: 60000 })
  await click('工具')
  await modal().waitFor({ state: 'visible', timeout: 15000 })
  await click('会话协作', modal())
  await collaboration().waitFor({ state: 'visible', timeout: 15000 })

  // 1) default wide state
  const wide = await snapshot('wide')
  check('wide: collaboration panel has no horizontal overflow', wide.panel.scrollWidth <= wide.panel.clientWidth, { scrollWidth: wide.panel.scrollWidth, clientWidth: wide.panel.clientWidth })
  check('wide: document has no horizontal overflow', wide.document.scrollWidth <= wide.document.clientWidth, wide.document)
  const columnCount = (wide.layout.columns || '').split(' ').filter(Boolean).length
  check('wide: layout is a two-column grid', columnCount === 2, { columns: wide.layout.columns })
  check('wide: desktop summary aside is visible', wide.summaryVisible === true, { display: wide.summaryDisplay })
  check('wide: default state renders no empty recovery card', wide.emptyRecoveryVisible === false && wide.recoveryCardCount === 0, { emptyRecoveryVisible: wide.emptyRecoveryVisible, recoveryCardCount: wide.recoveryCardCount })
  check('wide: first step is active', /选择角色与会话/.test(wide.activeStep || ''), { activeStep: wide.activeStep })

  // 2) choose -> explicit verify of the existing session
  await click('核对已有会话', modal())
  await modal().getByLabel('已有普通会话 ID').fill('root-preview')
  await page.waitForFunction(() => { const b = [...document.querySelectorAll('.atw-collaboration button[type=submit]')].find(x => x.textContent.includes('核对并复用')); return b && !b.disabled }, {}, { timeout: 15000 })
  await click('核对并复用（不创建）', modal())
  await page.waitForFunction(() => (document.querySelector('.atw-collaboration')?.innerText || '').includes('候选根会话：root-preview'), {}, { timeout: 15000 })
  const bindPostsBeforeConfirm = posts.filter(p => p.action === 'session-root-bind').length
  check('confirmation step: no bind POST before explicit confirmation', bindPostsBeforeConfirm === 0, { bindPosts: bindPostsBeforeConfirm })

  // 3) narrow confirmation state
  await page.setViewportSize({ width: 700, height: 600 })
  const narrow = await snapshot('confirm')
  check('narrow: collaboration panel has no horizontal overflow', narrow.panel.scrollWidth <= narrow.panel.clientWidth, { width: narrow.panel.width, scrollWidth: narrow.panel.scrollWidth, clientWidth: narrow.panel.clientWidth })
  check('narrow: document has no horizontal overflow', narrow.document.scrollWidth <= narrow.document.clientWidth, narrow.document)
  check('narrow: desktop summary aside is folded away', narrow.summaryDisplay === 'none', { display: narrow.summaryDisplay })
  check('narrow: native details summary is available', narrow.foldDisplay !== 'none' && narrow.foldVisible === true, { display: narrow.foldDisplay, visible: narrow.foldVisible })
  check('narrow: confirmation step is active', /核对并确认绑定/.test(narrow.activeStep || ''), { activeStep: narrow.activeStep })
  check('narrow: candidate line shows the inspected session', narrow.hasCandidateLine === true, { candidate: narrow.hasCandidateLine })
  check('narrow: no empty recovery card', narrow.emptyRecoveryVisible === false, { recoveryCardCount: narrow.recoveryCardCount })

  // 4) explicit bind
  await collaboration().locator('input[type="checkbox"]').first().check()
  await click('保存角色绑定', modal())
  await page.waitForFunction(() => (document.querySelector('.atw-collab-step[aria-current="step"]')?.innerText || '').includes('查看完成回执'), {}, { timeout: 15000 })
  const bindPostsAfterConfirm = posts.filter(p => p.action === 'session-root-bind').length
  check('after confirmation: exactly one bind POST', bindPostsAfterConfirm === 1, { bindPosts: bindPostsAfterConfirm, actions: posts.map(p => p.action) })
  const complete = await snapshot('narrow-complete')
  check('completion: verified receipt card is shown', complete.hasCompleteCard === true, { hasCompleteCard: complete.hasCompleteCard })
  check('completion: step 3 is the active step', /查看完成回执/.test(complete.activeStep || ''), { activeStep: complete.activeStep })
  check('completion: no horizontal overflow', complete.panel.scrollWidth <= complete.panel.clientWidth, { scrollWidth: complete.panel.scrollWidth, clientWidth: complete.panel.clientWidth })

  // 5) wide completion re-check for layout parity
  await page.setViewportSize({ width: 1440, height: 900 })
  const wideComplete = await snapshot('wide-complete')
  check('wide completion: still a two-column grid without overflow', (wideComplete.layout.columns || '').split(' ').filter(Boolean).length === 2 && wideComplete.panel.scrollWidth <= wideComplete.panel.clientWidth, { columns: wideComplete.layout.columns, scrollWidth: wideComplete.panel.scrollWidth, clientWidth: wideComplete.panel.clientWidth })
} catch (error) {
  failures.push('RUN_ERROR :: ' + error.message)
  try { domExcerpt = (await collaboration().evaluate(e => e.outerHTML)).slice(0, 4000) } catch {}
}

const collabFailedResponses = failedResponses.filter(r => r.url.includes('/session-link'))
const nonResourceConsoleErrors = consoleErrors.filter(text => !text.startsWith('Failed to load resource'))
check('browser: no page errors', pageErrors.length === 0, pageErrors)
check('collaboration: no failed session-link responses', collabFailedResponses.length === 0, collabFailedResponses)
check('collaboration: no console errors from the panel itself', nonResourceConsoleErrors.length === 0, nonResourceConsoleErrors)

await writeFile(join(OUT, 'collab-metrics.json'), JSON.stringify({
  generatedAt: new Date().toISOString(),
  browser: { name: process.env.UI_PREVIEW_CHROMIUM ? 'local Microsoft Edge (playwright-core)' : 'chromium-1255', executablePath: EXECUTABLE, version: browserVersion },
  assertions, metrics, posts, pageErrors, consoleErrors, failedResponses, failures, domExcerpt,
}, null, 2))
await browser.close()
server.close()
console.log(JSON.stringify({ browser: browserVersion, assertions: assertions.map(a => ({ name: a.name, pass: a.pass })), failures, posts: posts.map(p => p.action), pageErrors, consoleErrors, failedResponses }, null, 2))
if (failures.length) process.exitCode = 1
