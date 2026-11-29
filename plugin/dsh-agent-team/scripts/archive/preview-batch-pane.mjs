// 只读预览：把「批量设置」面板（真实的 ProjectCommanders 组件 + 真实面板 CSS）渲染到
// 无头 Chromium，用于核对布局并留证据。不触达宿主、不写任何配置。
//   node scripts/preview-batch-pane.mjs [outDir]
import http from 'node:http'
import { mkdtemp, mkdir, writeFile, readFile } from 'node:fs/promises'
import { tmpdir } from 'node:os'
import { join, resolve } from 'node:path'
import { pathToFileURL } from 'node:url'
import { chromium } from 'playwright-core'

const PLUGIN = resolve(import.meta.dirname, '..')
const OUT = resolve(process.argv[2] || join(PLUGIN, 'output/batch-pane'))

// The panel stylesheet is the source of truth; it lives in client.js as a template literal.
const clientSource = await readFile(join(PLUGIN, 'src/client.js'), 'utf8')
const grab = name => {
  const start = clientSource.indexOf('const ' + name + ' = `')
  if (start < 0) throw new Error('missing css block ' + name)
  const from = start + ('const ' + name + ' = `').length
  const to = clientSource.indexOf('\n`', from)
  return clientSource.slice(from, to)
}
const css = [grab('MANAGER_CSS'), grab('COCKPIT_CSS')].join('\n')

const catalog = {
  groups: [
    { id: 'localhost', name: 'localhost', models: [{ id: 'MiniMax-M3', name: 'MiniMax-M3', defaultEffort: 'high', efforts: [{ id: 'high', name: 'High' }, { id: 'low', name: 'Low' }] }] },
    { id: 'qwen-token-plan-cn', name: 'qwen-token-plan-cn', models: [{ id: 'deepseek-v4.1-flash', name: 'deepseek-v4.1-flash' }] },
  ],
}
const workspaces = [
  { id: 'aaaaaaaa-0000-0000-0000-000000000001', title: 'agent-team-uat', path: 'D:/技术研发部/agent-team-uat' },
  { id: 'bbbbbbbb-0000-0000-0000-000000000002', title: 'agent-team', path: 'D:/技术研发部/agent-team' },
  { id: 'cccccccc-0000-0000-0000-000000000003', title: 'aidvertaiser', path: 'D:/company-project/aidvertaiser' },
  { id: 'dddddddd-0000-0000-0000-000000000004', title: 'ai-mail', path: 'D:/WP_LOCAL_WEBSITE/app/public/wp-content/plugins/ai-mail' },
  { id: 'eeeeeeee-0000-0000-0000-000000000005', title: 'helix-desk（WSL 远端路径示例，用来压测换行）', path: '\\\\wsl.localhost\\Ubuntu\\home\\administrator\\projects\\helix-desk' },
]
const statusRows = [
  { workspaceId: workspaces[0].id, enabled: true, commanderKnown: true, overallCommander: { sessionId: 'session-11f22f91', modelState: 'ready' }, projectCommander: null },
  { workspaceId: workspaces[1].id, enabled: true, commanderKnown: true, projectCommander: { sessionId: 'session-5bf669ad', modelState: 'ready' } },
  { workspaceId: workspaces[2].id, enabled: false, commanderKnown: true, projectCommander: null },
  { workspaceId: workspaces[3].id, enabled: null, commanderKnown: false, projectCommander: null },
  { workspaceId: workspaces[4].id, enabled: false, commanderKnown: true, projectCommander: null },
]

const server = http.createServer(async (req, res) => {
  let body = ''
  await new Promise(r => { req.on('data', c => { body += c }); req.on('end', r) })
  let parsed = {}
  try { parsed = JSON.parse(body || '{}') } catch { /* ignore */ }
  res.writeHead(200, { 'content-type': 'application/json' })
  res.end(JSON.stringify(parsed.action === 'model-catalog' ? catalog : { ok: true, rows: [] }))
})
await new Promise(r => server.listen(0, '127.0.0.1', r))
const port = server.address().port

const dir = await mkdtemp(join(tmpdir(), 'batch-pane-'))
const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><style>html,body{margin:0;height:100%;background:#fff}${css}
#root{padding:24px;max-width:920px}</style>
<script src="${pathToFileURL(join(PLUGIN, 'node_modules/react/umd/react.development.js'))}"></script>
<script src="${pathToFileURL(join(PLUGIN, 'node_modules/react-dom/umd/react-dom.development.js'))}"></script>
</head><body><div id="root"></div>
<script type="module">
const api = async body => { const r = await fetch('/api', {method:'POST', body: JSON.stringify(body||{})}); return r.json() }
const collaborationApi = body => api(body)
const mod = await import(${JSON.stringify(pathToFileURL(join(PLUGIN, 'src/org-binding-form.js')).href)})
const { ProjectCommanders } = mod.createOrgBindingWorkbench(React, { api, collaborationApi })
const props = { workspaceId: ${JSON.stringify(workspaces[0].id)}, standalone: true, workspaceList: ${JSON.stringify(workspaces)}, statusRows: ${JSON.stringify(statusRows)}, onChanged: () => {} }
ReactDOM.createRoot(document.getElementById('root')).render(React.createElement('div', {className:'atw dsh-agt'}, React.createElement(ProjectCommanders, props)))
</script></body></html>`
await writeFile(join(dir, 'preview.html'), html)
await mkdir(OUT, { recursive: true })

const browser = await chromium.launch({
  executablePath: join(process.env.LOCALAPPDATA, 'ms-playwright/chromium-1255/chrome-win64/chrome.exe'),
  args: ['--allow-file-access-from-files'],
})
const page = await browser.newPage({ viewport: { width: 1000, height: 900 } })
page.on('pageerror', error => console.log('PAGEERROR', error.message))
await page.route('**/api', async route => {
  const body = route.request().postData() || '{}'
  const parsed = JSON.parse(body || '{}')
  await route.fulfill({ status: 200, contentType: 'application/json', body: JSON.stringify(parsed.action === 'model-catalog' ? catalog : { ok: true, rows: [] }) })
})
await page.goto(pathToFileURL(join(dir, 'preview.html')).href)
await page.waitForSelector('section[aria-label="批量项目指挥官"]', { timeout: 15000 })
await page.waitForTimeout(600)
// 勾选「未启用协作」的目录，验证创建按钮被禁用 + 提示出现
await page.evaluate(() => {
  const labels = [...document.querySelectorAll('section[aria-label="批量项目指挥官"] label')]
  const target = labels.find(label => label.textContent.includes('aidvertaiser'))
  target?.querySelector('input')?.click()
})
await page.waitForTimeout(300)
const shot = async name => { await page.screenshot({ path: join(OUT, name + '.png'), fullPage: true }); console.log('OK', name) }
await shot('01-batch-pane-未启用目录')

const probe = await page.evaluate(() => {
  const section = document.querySelector('section[aria-label="批量项目指挥官"]')
  const buttons = [...section.querySelectorAll('button')].map(b => ({ text: b.textContent.trim(), disabled: b.disabled }))
  const grid = [...section.querySelectorAll('div')].find(d => getComputedStyle(d).display === 'grid' && d.style.gridTemplateColumns)
  const overflow = [...section.querySelectorAll('label')].filter(label => label.scrollWidth > label.clientWidth + 1).length
  return { buttons, gridColumns: grid ? getComputedStyle(grid).gridTemplateColumns : null, overflowLabels: overflow, width: section.getBoundingClientRect().width }
})
console.log('PROBE', JSON.stringify(probe, null, 2))

// 清空后只勾选「已启用协作」的两个目录 → 创建按钮应恢复可用
await page.evaluate(() => {
  const section = document.querySelector('section[aria-label="批量项目指挥官"]')
  const clear = [...section.querySelectorAll('button')].find(b => b.textContent.trim() === '清空')
  clear?.click()
})
await page.waitForTimeout(200)
await page.evaluate(() => {
  const section = document.querySelector('section[aria-label="批量项目指挥官"]')
  ;[...section.querySelectorAll('label')].forEach(label => {
    const text = label.textContent
    const enabled = text.includes('协作 已启用')
    if (enabled && (text.includes('agent-team-uat') || text.includes('agent-team'))) label.querySelector('input')?.click()
  })
})
await page.waitForTimeout(300)
await shot('02-batch-pane-已启用目录可创建')
const probe2 = await page.evaluate(() => {
  const section = document.querySelector('section[aria-label="批量项目指挥官"]')
  return [...section.querySelectorAll('button')].map(b => ({ text: b.textContent.trim(), disabled: b.disabled }))
})
console.log('PROBE2', JSON.stringify(probe2))

// 窄屏回归：容器只有 420px 时，行内不允许出现横向溢出。
await page.setViewportSize({ width: 420, height: 900 })
await page.waitForTimeout(300)
const narrow = await page.evaluate(() => {
  const section = document.querySelector('section[aria-label="批量项目指挥官"]')
  const overflowLabels = [...section.querySelectorAll('label')].filter(label => label.scrollWidth > label.clientWidth + 1).length
  const doc = document.documentElement
  return { overflowLabels, pageOverflow: doc.scrollWidth > doc.clientWidth + 1 }
})
console.log('PROBE_NARROW', JSON.stringify(narrow))
await shot('03-batch-pane-窄屏420')
await browser.close()
server.close()
