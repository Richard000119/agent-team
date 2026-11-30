// Real headless browser E2E smoke test for the delivered `lib/client.js` bundle.
// Mounts `lib/client.js` inside a minimal host HTML shell via playwright-core + local HTTP
// mock API (zero host mutation, zero workspace writes) and verifies real DOM rendering,
// computed CSS styles, navigation, BatchBoard rendering, and keyboard modal dismissal.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'

const PLUGIN = resolve(fileURLToPath(new URL('..', import.meta.url)))

function findBrowserExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe') : null,
    process.env['ProgramFiles(x86)'] ? join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
    process.env.ProgramFiles ? join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
    process.env.ProgramFiles ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    '/usr/bin/chromium',
    '/usr/bin/chromium-browser',
    '/usr/bin/google-chrome',
  ].filter(Boolean)
  return candidates.find(path => existsSync(path)) ?? null
}

function createMockWorkbenchServer() {
  const reactJs = readFileSync(join(PLUGIN, 'node_modules', 'react', 'umd', 'react.development.js'), 'utf8')
  const reactDomJs = readFileSync(join(PLUGIN, 'node_modules', 'react-dom', 'umd', 'react-dom.development.js'), 'utf8')
  const clientBundleJs = readFileSync(join(PLUGIN, 'lib', 'client.js'), 'utf8')
  const version = JSON.parse(readFileSync(join(PLUGIN, 'package.json'), 'utf8')).version

  const workspaces = [
    { id: 'ws-alpha', title: 'Alpha 项目', path: 'D:/mock/alpha', tracker: true, initialized: true },
    { id: 'ws-beta', title: 'Beta 项目', path: 'D:/mock/beta', tracker: false, initialized: false },
  ]
  const batchId = 'batch-smoke-001'
  const apiCalls = []
  let autoDecisionEnabled = false

  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>DSH Agent Team Smoke</title>
<style>html,body,#root{margin:0;height:100%;font-family:system-ui,sans-serif;background:#fff;color:#111}</style>
<script src="/vendor/react.js"></script>
<script src="/vendor/react-dom.js"></script>
<script>
window.__loadedModule = null
window.__ModuleLoader__ = { load: mod => { window.__loadedModule = mod } }
</script>
<script src="/lib/client.js"></script>
</head><body><div id="root"></div>
<script>
const mod = window.__loadedModule
if (!mod || typeof mod.factory !== 'function') throw new Error('client bundle failed to register')
const plugin = mod.factory(name => {
  if (name === 'react') return window.React
  throw new Error('Unexpected require: ' + name)
})
let Panel = null
const ctx = {
  desktopWorkbenches: { register: (_entry, comp) => { Panel = comp; return () => {} } },
  effect: fn => fn(),
}
plugin.apply(ctx)
if (!Panel) throw new Error('workbench panel was not registered')
const root = window.ReactDOM.createRoot(document.getElementById('root'))
root.render(window.React.createElement(Panel, { active: true, service: {}, entry: { id: 'team' } }))
</script></body></html>`

  function handleApiPost(urlPath, body) {
    const action = body?.action
    apiCalls.push({ urlPath, action, workspaceId: body?.workspaceId ?? null })

    if (urlPath === '/api/agent-team/session-link') {
      if (action === 'model-catalog') {
        return {
          ok: true,
          data: {
            groups: [{
              id: 'mock',
              name: 'Mock',
              models: [{
                id: 'm1',
                name: 'Model 1',
                defaultEffort: 'medium',
                efforts: [{ id: 'low', name: '低' }, { id: 'medium', name: '中' }, { id: 'high', name: '高' }],
              }],
            }],
          },
        }
      }
      if (action === 'session-root-inspect') {
        return {
          ok: true,
          data: {
            bindings: [
              { bindingId: 'b-1', slot: 'project-commander', scope: 'ws-alpha', workspaceId: 'ws-alpha', sessionId: 'sess-alpha-cmd', revision: 1, modelState: 'ready' },
            ],
            slotRevisions: { 'overall-commander:*': 0, 'project-commander:ws-alpha': 1 },
          },
        }
      }
      if (action === 'session-root-list') {
        return {
          ok: true,
          data: {
            workspaceId: body.workspaceId,
            sessions: body.workspaceId === 'ws-alpha'
              ? [{ sessionId: 'sess-alpha-cmd', title: 'Alpha 指挥', modelState: 'ready', binding: { bindingId: 'b-1', slot: 'project-commander' } }]
              : [],
          },
        }
      }
      if (action === 'session-root-model-repair') {
        return { ok: true, data: { sessionId: body.sessionId, selection: body.selection, modelState: 'ready' } }
      }
      return { ok: true, data: {} }
    }

    switch (action) {
      case 'overview':
        return {
          ok: true,
          version,
          observedAt: new Date().toISOString(),
          projects: [
            {
              id: 'ws-alpha',
              title: 'Alpha 项目',
              path: 'D:/mock/alpha',
              tracker: true,
              observedAt: new Date().toISOString(),
              sessions: [{ id: 'sess-alpha-cmd', title: 'Alpha 指挥', activity: 'idle', lastEventTime: new Date().toISOString() }],
              attention: [],
              ledger: {
                projects: [{
                  slug: 'demo-mission',
                  tasks: [
                    { id: 'T-1', title: '首个测试任务', team: 'engineering', role: 'developer', status: 'in_progress' },
                    { id: 'T-REV', title: '待审核交付任务', team: 'engineering', role: 'developer', status: 'review', assignee: 'worker-1', artifacts: ['artifacts/report.md'] },
                  ],
                }],
              },
            },
            {
              id: 'ws-beta',
              title: 'Beta 项目',
              path: 'D:/mock/beta',
              tracker: false,
              observedAt: new Date().toISOString(),
              sessions: [],
              attention: [],
              ledger: { projects: [] },
            },
          ],
          attention: [
            { id: 'att-1', workspaceId: 'ws-alpha', source: 'manual', kind: 'decision', status: 'open', title: '确认发布窗口', detail: '请确认 0.7.3 发布时间' },
          ],
          commands: [],
          errors: [],
        }
      case 'collab-status':
        return {
          ok: true,
          workspaceId: body.workspaceId,
          rows: [
            { workspaceId: 'ws-alpha', title: 'Alpha 项目', path: 'D:/mock/alpha', enabled: true, commanderKnown: true, projectCommander: { sessionId: 'sess-alpha-cmd', bindingId: 'b-1', revision: 1, modelState: 'ready' }, overallCommander: null, overallStation: null, overallState: 'unbound', station: false },
            { workspaceId: 'ws-beta', title: 'Beta 项目', path: 'D:/mock/beta', enabled: false, commanderKnown: true, projectCommander: null, overallCommander: null, overallStation: null, overallState: 'unbound', station: false },
          ],
        }
      case 'workspace-status':
        return {
          ok: true,
          workspace: {
            workspaceId: body.workspaceId,
            registered: true,
            authorized: true,
            writable: true,
            initialized: body.workspaceId === 'ws-alpha',
          },
          capabilities: { sessionCreate: true, roleBind: true, ledgerRead: body.workspaceId === 'ws-alpha', ledgerWrite: body.workspaceId === 'ws-alpha', taskDispatch: true, aiDraft: false },
          reasons: {},
        }
      case 'snapshot':
        return {
          ok: true,
          initialized: body.workspaceId === 'ws-alpha',
          projects: body.workspaceId === 'ws-alpha'
            ? [{
                slug: 'demo-mission',
                metadata: { slug: 'demo-mission', goal: '完成浏览器冒烟验证' },
                goal: '完成浏览器冒烟验证',
                tasks: [
                  { id: 'T-1', title: '首个测试任务', team: 'engineering', role: 'developer', status: 'completed', acceptance: ['测试通过'], depends_on: [] },
                  { id: 'T-2', title: '下游就绪任务', team: 'engineering', role: 'developer', status: 'pending', acceptance: ['依赖完成'], depends_on: ['T-1'] },
                ],
                events: [],
              }]
            : [],
          errors: [],
        }
      case 'observe':
        return { ok: true, workspaceId: body.workspaceId, observedAt: new Date().toISOString(), sessions: [{ id: 'sess-alpha-cmd', title: 'Alpha 指挥', activity: 'idle', lastEventTime: new Date().toISOString() }] }
      case 'agents':
        return {
          ok: true,
          root: { id: body.rootSessionId, title: 'Alpha 指挥', activity: 'idle' },
          agents: body.workspaceId === 'ws-alpha'
            ? [
                { id: 'sess-be-1', parentId: body.rootSessionId, label: '后端开发成员', activity: 'running', route: { provider: 'mock', model: 'm1' } },
                { id: 'sess-anon-1', parentId: body.rootSessionId, label: '无身份匿名会话', activity: 'idle' },
              ]
            : [],
        }
      case 'org':
        return {
          ok: true,
          workspaceId: body.workspaceId,
          org: {
            project: {
              commander: { sessionId: 'sess-alpha-cmd' },
              profile: { id: 'dev', label: '开发项目', roles: [{ key: 'backend', label: '后端开发', order: 1 }] },
              roles: { backend: { sessionId: 'sess-be-1' } },
            },
          },
        }
      case 'batch-list':
        return {
          ok: true,
          batches: [{ batchId, title: '冒烟测试批次', state: 'open', revision: 1, targetCount: 1, createdAt: new Date().toISOString() }],
        }
      case 'batch-board':
        return {
          ok: true,
          batch: { batchId, title: '冒烟测试批次', state: 'open', revision: 1, createdAt: new Date().toISOString() },
          rows: [{
            targetId: 't-alpha',
            workspaceId: 'ws-alpha',
            displayName: 'Alpha 项目',
            state: 'dispatched',
            commander: { bound: true, sessionId: 'sess-alpha-cmd', bindingId: 'b-1', revision: 1 },
            latestAttempt: { attemptNo: 1, status: 'dispatched', operationId: 'op-1' },
            task: { taskId: 'T-1', status: 'in_progress' },
            unreportedReason: 'AWAITING_SUBMISSION',
            guideFor: { projectCommander: '请等待执行成员提交交付物' },
          }],
        }
      case 'batch-artifacts':
        return { ok: true, submissions: [] }
      case 'context':
        return { ok: true, context: { goal: 'Smoke goal', decisions: [] } }
      case 'command-outcome':
        return { ok: true, commands: [], records: [], subscription: { available: true }, errors: [] }
      case 'command':
        return { ok: true, output: 'ok' }
      case 'auto-decision-status':
        return {
          ok: true,
          workspaceId: body.workspaceId,
          policy: { enabled: autoDecisionEnabled, autoApproveOnAuditPass: true, autoRejectAndRework: true, autoWakeDownstream: true, maxAutoRework: 2, reviewerName: 'auto-decision-agent', auditRoleKey: 'audit' },
          decisionTarget: { sessionId: 'sess-alpha-cmd', source: 'project-commander', label: '项目指挥（代审）' },
          commanderTarget: { sessionId: 'sess-alpha-cmd', source: 'project-commander', label: '项目指挥' },
          reviewTasks: [{ slug: 'demo-mission', taskId: 'T-REV', title: '待审核交付任务', preflight: { verdict: 'ready_approve', label: '🟢 可通过', tone: 'ok', reason: '产物齐备且审核报告已确认通过' } }],
          lastSweepAt: new Date().toISOString(),
          lastSummary: { approved: 1, rejected: 0, dispatched: 0, escalated: 0, skipped: 0 },
          history: [{ at: new Date().toISOString(), action: 'auto-approve', slug: 'demo-mission', taskId: 'T-REV', reason: '预检通过' }],
        }
      case 'auto-decision-config':
        autoDecisionEnabled = body.policy?.enabled === true
        return { ok: true, workspaceId: body.workspaceId, policy: { enabled: autoDecisionEnabled, autoApproveOnAuditPass: true, autoRejectAndRework: true, autoWakeDownstream: true, maxAutoRework: 2 } }
      case 'auto-decision-run':
        return { ok: true, workspaceId: body.workspaceId, skipped: false, summary: { approved: 1, rejected: 0, dispatched: 0, escalated: 0, skipped: 0, reworked: 0, woken: 1 }, actions: [] }
      default:
        return { ok: true }
    }
  }

  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0]
    if (req.method === 'GET' && urlPath === '/') {
      res.writeHead(200, { 'content-type': 'text/html; charset=utf-8' })
      return res.end(html)
    }
    if (req.method === 'GET' && urlPath === '/vendor/react.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' })
      return res.end(reactJs)
    }
    if (req.method === 'GET' && urlPath === '/vendor/react-dom.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' })
      return res.end(reactDomJs)
    }
    if (req.method === 'GET' && urlPath === '/lib/client.js') {
      res.writeHead(200, { 'content-type': 'application/javascript; charset=utf-8' })
      return res.end(clientBundleJs)
    }
    if (req.method === 'GET' && urlPath === '/api/agent-team') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({
        ok: true,
        version,
        capabilities: ['task-acceptance', 'observe', 'overview', 'attention', 'management-actions', 'project-context', 'execution-details', 'p0-contract-v1', 'command-outcome', 'org-model', 'org-dispatch', 'task-dispatch-status', 'task-dispatch-reconcile', 'batch-create', 'batch-dispatch-target', 'batch-get', 'batch-reconcile', 'batch-attach-dispatch'],
        features: { multiWorkspaceLedger: true, unifiedCommandEntry: true, unifiedDispatch: false, aiDraft: false },
        taskDispatch: { enabled: false, status: true, reconcile: true, reason: 'DISPATCH_DISABLED' },
        batch: { actions: ['batch-list', 'batch-board', 'batch-artifacts', 'batch-get', 'batch-create'], objectLevelAuthorization: true, recoveryByOperationId: true },
        sessionLink: { contractVersion: 1, roots: { available: true, inspect: true, create: true, bind: true }, messages: { available: true, send: true, reply: true, inspect: true, reconcile: true }, model: { catalog: true } },
        p0: { contractVersion: 1, actions: [] },
        aiDraft: { enabled: false, available: false, reason: 'AI_DRAFT_DISABLED' },
        workspaces,
        defaultWorkspaceId: 'ws-alpha',
      }))
    }
    if (req.method === 'GET' && urlPath === '/api/agent-team/session-link') {
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify({
        ok: true,
        data: {
          capabilities: {
            roots: { available: true, inspect: true, create: true, bind: true },
            messages: { available: true, send: true, reply: true, inspect: true, reconcile: true },
            model: { catalog: true },
          },
        },
      }))
    }
    if (req.method === 'POST' && (urlPath === '/api/agent-team' || urlPath === '/api/agent-team/session-link')) {
      let raw = ''
      for await (const chunk of req) raw += chunk
      const parsed = raw ? JSON.parse(raw) : {}
      const payload = handleApiPost(urlPath, parsed)
      res.writeHead(200, { 'content-type': 'application/json' })
      return res.end(JSON.stringify(payload))
    }
    res.writeHead(404)
    res.end('not found')
  })

  return { server, apiCalls }
}

const executablePath = findBrowserExecutable()

test('delivered lib/client.js mounts in headless Chromium/Edge with zero page errors and working navigation', {
  skip: !executablePath ? 'No local Chromium/Edge binary available for Playwright smoke test' : false,
  timeout: 30000,
}, async t => {
  const { server, apiCalls } = createMockWorkbenchServer()
  await new Promise(resolveListen => server.listen(0, '127.0.0.1', resolveListen))
  t.after(() => new Promise(resolveClose => server.close(() => resolveClose())))
  const { port } = server.address()

  const browser = await chromium.launch({ executablePath, headless: true })
  t.after(() => browser.close())
  const page = await browser.newPage({ viewport: { width: 1280, height: 860 } })
  page.setDefaultTimeout(4000)
  const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))

  await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
  await page.waitForFunction(() => document.body.innerText.includes('待你决定') && document.body.innerText.includes('Alpha 项目'), { timeout: 10000 })
  assert.equal(pageErrors.length, 0, `unexpected browser page errors: ${pageErrors.join(' | ')}`)

  // 1. Verify cockpit navigation links render with accent link color (0.7.2 regression guard in real DOM).
  const navCheck = await page.evaluate(() => {
    const links = [...document.querySelectorAll('.atw-mission-nav button')]
    return {
      count: links.length,
      labels: links.map(el => el.textContent?.trim()),
      colors: links.map(el => getComputedStyle(el).color),
    }
  })
  assert.ok(navCheck.count >= 5, `expected mission nav items, got ${navCheck.count}`)
  assert.ok(navCheck.labels.some(l => l?.includes('档案')))
  for (const color of navCheck.colors) {
    assert.notEqual(color, 'rgb(97, 102, 107)', 'mission nav must not regress to body muted gray #61666b')
  }

  // 2. Open Commanders modal and verify inactive status chip has styled muted color (0.7.1 regression guard in real DOM).
  await page.locator('.atw-mission-nav button', { hasText: '指挥官' }).click()
  await page.waitForSelector('.atw-status-chip[data-state="inactive"]', { timeout: 5000 })
  const inactiveChip = await page.evaluate(() => {
    const chip = document.querySelector('.atw-status-chip[data-state="inactive"]')
    if (!chip) return null
    const st = getComputedStyle(chip)
    return { text: chip.textContent?.trim(), color: st.color, bg: st.backgroundColor }
  })
  assert.ok(inactiveChip, 'expected at least one inactive status chip on Commanders modal (e.g. unbound overall commander)')
  assert.notEqual(inactiveChip.color, 'rgb(17, 17, 17)', 'inactive chip must not inherit solid black text')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('dialog[open]'), { timeout: 5000 })

  // 2b. Open Workspace Switcher ("切换指挥站 / 工作区"): only enabled directories appear; unenabled appear in "批量设置".
  await page.locator('button[aria-label="切换工作区"]').click()
  await page.waitForSelector('.atw-pcell', { timeout: 5000 })
  const switcherCheck = await page.evaluate(() => ({
    cells: [...document.querySelectorAll('.atw-pcell')].map(el => el.textContent?.trim() || ''),
    foot: document.querySelector('.atw-modal-foot')?.textContent?.trim() || '',
  }))
  assert.ok(switcherCheck.cells.some(t => t.includes('Alpha 项目')), 'enabled workspace must appear in switcher')
  assert.ok(!switcherCheck.cells.some(t => t.includes('Beta 项目')), 'unenabled workspace must be hidden in switcher')
  assert.match(switcherCheck.foot, /已隐藏 1 个未启用目录/, 'switcher footer should report hidden unenabled count')

  // Open "批量设置" from switcher: both enabled and unenabled directories appear with new card grid & filters.
  await page.locator('.atw-portfolio-toolbar button', { hasText: '批量设置' }).click()
  await page.waitForSelector('.atw-bulk-grid .atw-bulk-item', { timeout: 5000 })
  const bulkAll = await page.evaluate(() => [...document.querySelectorAll('.atw-bulk-item')].map(el => el.textContent?.trim() || ''))
  assert.ok(bulkAll.some(t => t.includes('Alpha 项目')) && bulkAll.some(t => t.includes('Beta 项目')), 'batch setup must list both enabled and unenabled workspaces')
  await page.locator('.atw-bulk-filters button', { hasText: '未启用' }).click()
  await page.waitForFunction(() => document.querySelectorAll('.atw-bulk-item').length === 1, { timeout: 5000 })
  const bulkDisabled = await page.evaluate(() => [...document.querySelectorAll('.atw-bulk-item')].map(el => el.textContent?.trim() || ''))
  assert.ok(bulkDisabled.length === 1 && bulkDisabled[0].includes('Beta 项目'), '未启用 filter should isolate unenabled workspace')
  await page.keyboard.press('Escape')
  await page.waitForSelector('.atw-pcell', { timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('[aria-label="切换指挥站 / 工作区"]'), { timeout: 5000 })

  // 3. Navigate to Archive view and return via `← 指挥舱`.
  await page.locator('.atw-mission-nav button', { hasText: '档案' }).click()
  await page.waitForSelector('button:has-text("← 指挥舱")', { timeout: 5000 })
  await page.locator('button', { hasText: '← 指挥舱' }).click()
  await page.waitForSelector('.atw-mission-nav button', { timeout: 5000 })

  // 4. Open Operation Guide modal and dismiss with Escape key.
  await page.locator('.atw-mission-nav button', { hasText: '操作指南' }).click()
  await page.waitForSelector('[aria-label="操作指引"]', { timeout: 5000 })
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => !document.querySelector('[aria-label="操作指引"]'), { timeout: 5000 })

  // 4a. Open 创建/绑定指挥 and verify target workspace selector renders with enabled workspace options.
  await page.locator('.atw-mission-actions button', { hasText: '创建/绑定指挥' }).click()
  await page.waitForSelector('select[aria-label="目标工作区"]', { timeout: 5000 })
  const bindWsOptions = await page.evaluate(() => [...document.querySelectorAll('select[aria-label="目标工作区"] option')].map(o => ({ value: o.value, text: o.textContent?.trim() || '' })))
  assert.ok(bindWsOptions.some(o => o.value === 'ws-alpha' && o.text.includes('Alpha 项目')), 'target workspace selector must include enabled workspace')
  assert.ok(!bindWsOptions.some(o => o.value === 'ws-beta'), 'target workspace selector must hide unenabled workspace when collab-status is known')
  await page.keyboard.press('Escape')
  await page.waitForFunction(() => {
    const el = document.querySelector('[aria-label="创建/绑定指挥"]')
    return !el || getComputedStyle(el.parentElement).display === 'none'
  }, { timeout: 5000 })

  // 4b. Verify QuickActionCenter and Batch Model Switch modal work directly from Cockpit.
  await page.waitForSelector('[aria-label="快捷处置与任务拉起中心"]', { timeout: 5000 })
  await page.locator('[aria-label="快捷处置与任务拉起中心"] button', { hasText: '批量换模型' }).click()
  await page.waitForSelector('[aria-label="批量切换模型"]', { timeout: 5000 })
  await page.locator('[aria-label="批量切换模型"] input[type="checkbox"]').last().check()
  await page.locator('[aria-label="批量切换模型"] button[type="submit"]').click()
  await page.waitForFunction(() => document.body.innerText.includes('执行结果：成功 1 / 1'), { timeout: 5000 })
  await page.locator('[aria-label="批量切换模型"] button[aria-label="关闭"]').click()
  await page.waitForFunction(() => !document.querySelector('[aria-label="批量切换模型"]'), { timeout: 5000 })

  // 4b2. Verify inline ledger review-task approve flow inside QuickActionCenter + full autonomous decision toggle/run.
  await page.locator('[aria-label="全自动决策闭环控制"] button', { hasText: '开启全自动决策' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('已开启全自动决策闭环'), { timeout: 5000 })
  assert.ok(apiCalls.some(c => c.action === 'auto-decision-config' && c.workspaceId === 'ws-alpha'), 'toggle must call auto-decision-config')
  await page.locator('[aria-label="全自动决策闭环控制"] button', { hasText: '⚡ 立即巡检并结单' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('自动决策巡检完成：自动通过 1'), { timeout: 5000 })
  assert.ok(apiCalls.some(c => c.action === 'auto-decision-run' && c.workspaceId === 'ws-alpha'), 'run button must call auto-decision-run')

  await page.locator('[aria-label="快捷处置分类"] button', { hasText: '待审核' }).click()
  await page.locator('[aria-label="快捷处置与任务拉起中心"] button', { hasText: '账本审核结单' }).click()
  await page.locator('[aria-label="快捷处置与任务拉起中心"] input[aria-label="审核意见"]').fill('核验产物完整，通过结单')
  await page.locator('[aria-label="快捷处置与任务拉起中心"] input[type="checkbox"]').check()
  await page.locator('[aria-label="快捷处置与任务拉起中心"] button', { hasText: '审核通过（结单）' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('已审核通过 T-REV，账本状态已更新为 completed'), { timeout: 5000 })
  assert.ok(apiCalls.some(c => c.action === 'command' && c.workspaceId === 'ws-alpha'), 'review-task approve must call command API')

  // 4c. Top-level 4-view [首页 | 任务看板 | 成员拓扑 | 档案] switch: XMind branch diagram shows only identified members & hides unenabled workspaces.
  await page.locator('.atw-mission .atw-top-mode-switch button', { hasText: '成员拓扑' }).click()
  await page.waitForSelector('[aria-label="XMind 成员分支架构图"] .atw-xmind-card', { timeout: 5000 })
  const topoCheck = await page.evaluate(() => {
    const cmdEl = document.querySelector('.atw-xmind-card[data-kind="commander"]')
    const memEl = document.querySelector('.atw-xmind-card[data-kind="member"]')
    const cmdRect = cmdEl ? cmdEl.getBoundingClientRect() : null
    const memRect = memEl ? memEl.getBoundingClientRect() : null
    return {
      cards: [...document.querySelectorAll('.atw-xmind-card')].map(el => el.textContent?.trim() || ''),
      pageText: document.querySelector('[aria-label="成员拓扑视图"]')?.textContent || '',
      cmdBottom: cmdRect ? cmdRect.bottom : null,
      memTop: memRect ? memRect.top : null,
    }
  })
  assert.ok(topoCheck.cards.some(t => t.includes('项目指挥') && t.includes('Alpha 项目')), 'bound commander must appear in XMind tree')
  assert.ok(topoCheck.cards.some(t => t.includes('后端开发') && t.includes('后端开发成员')), 'identified member must appear in XMind tree')
  assert.ok(topoCheck.cmdBottom !== null && topoCheck.memTop !== null && topoCheck.cmdBottom < topoCheck.memTop,
    `top-down org chart must place execution role strictly below project commander (cmdBottom=${topoCheck.cmdBottom}, memTop=${topoCheck.memTop})`)
  assert.ok(!topoCheck.cards.some(t => t.includes('无身份匿名会话')), 'anonymous session must be excluded from XMind member tree')
  assert.ok(!topoCheck.cards.some(t => t.includes('Beta 项目')), 'unenabled workspace must be excluded from XMind member tree')
  assert.ok(topoCheck.pageText.includes('已过滤 1 个无身份会话'), 'filtered anonymous count must be shown honestly')
  // Collapse & expand branch via XMind toggle pill, and inspect a selected node.
  const toggleBtn = page.locator('.atw-xmind-toggle').first()
  await toggleBtn.click()
  await page.waitForFunction(() => document.querySelectorAll('.atw-xmind-card').length === 1, { timeout: 5000 })
  await toggleBtn.click()
  await page.waitForFunction(() => document.querySelectorAll('.atw-xmind-card').length === 2, { timeout: 5000 })
  await page.locator('.atw-xmind-card').first().click()
  await page.waitForSelector('[aria-label="选中成员详情"]', { timeout: 5000 })
  // Switch back to 首页 via top-level switcher.
  await page.locator('.atw-mission .atw-top-mode-switch button', { hasText: '首页' }).click()
  await page.waitForSelector('.atw-cockpit', { timeout: 5000 })

  // 5. Open Task Board / Project view: verify refactored sidebar & hero, toggle 状态看板 / 依赖树 / XMind 成员拓扑图, then verify BatchBoard tab.
  await page.locator('.atw-mission-nav button', { hasText: '任务看板' }).click()
  await page.waitForSelector('.atw-board', { timeout: 8000 })
  await page.waitForSelector('.atw-project-sidebar .atw-sb-ws-group', { timeout: 5000 })
  const sidebarText = await page.locator('.atw-project-sidebar [aria-label="协作工作区"]').innerText()
  assert.ok(sidebarText.includes('Alpha 项目'), 'enabled workspace must appear in left 协作工作区 card')
  assert.ok(!sidebarText.includes('Beta 项目'), 'unenabled workspace must not appear in left 协作工作区')
  // Collapse & restore Task Board sidebar to avoid double-sidebar crowding.
  await page.locator('button[aria-label="切换任务看板侧栏"]').click()
  await page.waitForFunction(() => !document.querySelector('.atw-project-sidebar'), { timeout: 5000 })
  await page.locator('button[aria-label="切换任务看板侧栏"]').click()
  await page.waitForSelector('.atw-project-sidebar', { timeout: 5000 })
  assert.ok(await page.locator('.atw-project-hero .atw-stats-inline').count() >= 1, 'compact hero KPI strip must render')
  await page.locator('.atw-view-switch button', { hasText: '依赖树' }).click()
  await page.waitForSelector('[aria-label="任务依赖树"] .atw-tree-card', { timeout: 5000 })
  const treeText = await page.locator('[aria-label="任务依赖树"]').innerText()
  assert.ok(treeText.includes('T-1') && treeText.includes('T-2') && treeText.includes('可开工'), 'dependency tree must render parent/child tasks and ready badge')

  // Switch directly from 依赖树 → 成员拓扑图 (XMind inside Task Board) → 状态看板.
  await page.locator('.atw-view-switch button', { hasText: '成员拓扑图' }).click()
  await page.waitForFunction(() => document.body.innerText.includes('Commander 根会话'), { timeout: 5000 })
  await page.locator('.atw-agents-switch-bar .atw-view-switch button', { hasText: '状态看板' }).click()
  await page.waitForSelector('.atw-board', { timeout: 5000 })

  const batchTab = page.locator('button', { hasText: '批次看板' }).first()
  if (await batchTab.count()) {
    await batchTab.click()
    await page.waitForFunction(() => document.body.innerText.includes('冒烟测试批次'), { timeout: 8000 })
  }

  assert.equal(pageErrors.length, 0, `unexpected browser page errors: ${pageErrors.join(' | ')}`)
  assert.ok(apiCalls.some(c => c.action === 'overview'), 'cockpit must call overview API')
  assert.ok(apiCalls.some(c => c.action === 'collab-status'), 'commanders view must call collab-status API')
})
