// BU-02 regression (real browser, delivered bundle): the execution-detail pane
// stays idempotent across refreshes, the call chain is folded by default with a
// stable, paired entry count, and long tool output is bounded instead of
// overflowing the pane or the dialog body.
import test from 'node:test'
import assert from 'node:assert/strict'
import http from 'node:http'
import { existsSync, readFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'
import { chromium } from 'playwright-core'
import { summarizeSession } from '../src/observe.js'

const PLUGIN = resolve(fileURLToPath(new URL('..', import.meta.url)))
const LIM1 = '只观察已载入会话的自身事件，不加载冷会话'
const LIM2 = '没有任务/Run 绑定，不从文本推断规划、测试或审核阶段'
const LONG_ARGS = JSON.stringify({ cmd: 'Get-Content', path: 'D:/logs/' + 'nested/'.repeat(40) + 'app.log', filters: Array.from({ length: 20 }, (_, i) => ({ key: `k${i}`, value: 'v'.repeat(30) })) })
const LONG_OUTPUT = Array.from({ length: 60 }, (_, i) => `第 ${i + 1} 行：${'z'.repeat(60)}`).join('\n')
const CLIPPED_TEXT = '长输出：' + '业务日志。'.repeat(280)

const t = i => new Date(Date.parse('2026-11-29T22:00:00Z') + i * 1000).toISOString()
const result = (callId, text) => ({ message: { content: [{ type: 'text', text }], source: { callId } } })
const events = [
  { seq: 1, time: t(1), type: 'turn/start', data: {} },
  { seq: 2, time: t(2), type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '开始排查看板渲染' }, { type: 'tool-call', id: 'call-1', name: 'pwsh' }] } } },
  { seq: 3, time: t(3), type: 'tool/call', data: { callId: 'call-1', name: 'pwsh', args: LONG_ARGS } },
  { seq: 4, time: t(4), type: 'tool/result', data: result('call-1', LONG_OUTPUT) },
  { seq: 5, time: t(5), type: 'tool/call', data: { callId: 'call-2', name: 'read', args: { file: 'client.js' } } },
  { seq: 6, time: t(6), type: 'tool/result', data: result('call-2', 'read ok') },
  { seq: 7, time: t(7), type: 'tool/call', data: { callId: 'call-3', name: 'read', args: { file: 'observe.js' } } },
  { seq: 8, time: t(8), type: 'tool/result', data: result('call-3', 'read ok 2') },
  { seq: 9, time: t(9), type: 'tool/call', data: { callId: 'call-4', name: 'grep', args: { pattern: 'atw-event' } } },
  { seq: 10, time: t(10), type: 'tool/result', data: result('call-4', CLIPPED_TEXT) },
  { seq: 11, time: t(11), type: 'assistant/message', data: { message: { content: [{ type: 'text', text: '继续复核长参数' }] } } },
  { seq: 12, time: t(12), type: 'turn/end', data: {} },
]
const row = () => ({ id: 'sess-1', title: '成员会话 1', workspaceId: 'ws-alpha', ...summarizeSession({ snapshotEvents: () => events, isOwnSeq: () => true }, 'running') })
const capabilities = ['task-acceptance', 'observe', 'overview', 'attention', 'management-actions', 'project-context', 'execution-details', 'p0-contract-v1', 'command-outcome', 'org-model', 'org-dispatch', 'batch-create', 'batch-get']

function findBrowserExecutable() {
  const candidates = [
    process.env.PLAYWRIGHT_CHROMIUM_EXECUTABLE_PATH,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'ms-playwright', 'chromium-1255', 'chrome-win64', 'chrome.exe') : null,
    process.env['ProgramFiles(x86)'] ? join(process.env['ProgramFiles(x86)'], 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
    process.env.ProgramFiles ? join(process.env.ProgramFiles, 'Microsoft', 'Edge', 'Application', 'msedge.exe') : null,
    process.env.ProgramFiles ? join(process.env.ProgramFiles, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    process.env.LOCALAPPDATA ? join(process.env.LOCALAPPDATA, 'Google', 'Chrome', 'Application', 'chrome.exe') : null,
    '/usr/bin/chromium', '/usr/bin/google-chrome',
  ].filter(Boolean)
  return candidates.find(path => existsSync(path)) ?? null
}

function createServer() {
  const reactJs = readFileSync(join(PLUGIN, 'node_modules', 'react', 'umd', 'react.development.js'), 'utf8')
  const reactDomJs = readFileSync(join(PLUGIN, 'node_modules', 'react-dom', 'umd', 'react-dom.development.js'), 'utf8')
  const bundle = readFileSync(join(PLUGIN, 'lib', 'client.js'), 'utf8')
  const version = JSON.parse(readFileSync(join(PLUGIN, 'package.json'), 'utf8')).version
  const workspaces = [{ id: 'ws-alpha', title: 'Alpha 项目', path: 'D:/mock/alpha', tracker: true, initialized: true }]
  const html = `<!doctype html><html lang="zh-CN"><head><meta charset="utf-8"><title>BU-02 callchain</title>
<style>html,body,#root{margin:0;height:100%;font-family:system-ui,sans-serif;background:#fff;color:#111}</style>
<script src="/vendor/react.js"></script><script src="/vendor/react-dom.js"></script>
<script>window.__loadedModule=null;window.__ModuleLoader__={load:mod=>{window.__loadedModule=mod}}</script>
<script src="/lib/client.js"></script></head><body><div id="root"></div>
<script>
const mod=window.__loadedModule
if(!mod||typeof mod.factory!=='function')throw new Error('client bundle failed to register')
const plugin=mod.factory(name=>{if(name==='react')return window.React;throw new Error('Unexpected require: '+name)})
let Panel=null
plugin.apply({desktopWorkbenches:{register:(_e,c)=>{Panel=c;return()=>{}}},effect:fn=>fn()})
window.ReactDOM.createRoot(document.getElementById('root')).render(window.React.createElement(Panel,{active:true,service:{},entry:{id:'team'}}))
</script></body></html>`
  function post(urlPath, body) {
    const action = body?.action
    if (urlPath === '/api/agent-team/session-link') {
      if (action === 'model-catalog') return { ok: true, data: { groups: [] } }
      if (action === 'session-root-inspect') return { ok: true, data: { bindings: [{ bindingId: 'b-1', slot: 'project-commander', workspaceId: 'ws-alpha', sessionId: 'sess-1', revision: 1, modelState: 'ready' }], slotRevisions: {} } }
      if (action === 'session-root-list') return { ok: true, data: { workspaceId: body.workspaceId, sessions: [] } }
      return { ok: true, data: {} }
    }
    switch (action) {
      case 'overview': return { ok: true, version, observedAt: new Date().toISOString(), projects: [{ id: 'ws-alpha', title: 'Alpha 项目', path: 'D:/mock/alpha', tracker: true, observedAt: new Date().toISOString(), sessions: [row()], attention: [], ledger: { projects: [{ slug: 'board-ui-20261129', tasks: [] }] } }], attention: [], commands: [], errors: [] }
      case 'collab-status': return { ok: true, workspaceId: body.workspaceId, rows: [{ workspaceId: 'ws-alpha', title: 'Alpha 项目', path: 'D:/mock/alpha', enabled: true, commanderKnown: true, projectCommander: { sessionId: 'sess-1', bindingId: 'b-1', revision: 1, modelState: 'ready' }, overallCommander: null, overallState: 'unbound', station: false }] }
      case 'workspace-status': return { ok: true, workspace: { workspaceId: body.workspaceId, registered: true, authorized: true, writable: true, initialized: true }, capabilities: { sessionCreate: true, roleBind: true, ledgerRead: true, ledgerWrite: true, taskDispatch: true, aiDraft: false }, reasons: {} }
      case 'snapshot': return { ok: true, initialized: true, projects: [{ slug: 'board-ui-20261129', metadata: { slug: 'board-ui-20261129' }, goal: 'BU-02', tasks: [], events: [] }], errors: [] }
      case 'observe': return { ok: true, workspaceId: body.workspaceId, observedAt: new Date().toISOString(), summary: { sessions: 1, loaded: 1, running: 1, idle: 0, inactive: 0, messages: 6, toolCalls: 4, toolResults: 4 }, sessions: [row()], errors: [] }
      case 'agents': return { ok: true, root: { id: body.rootSessionId, title: '成员会话 1', activity: 'running' }, agents: [] }
      case 'org': return { ok: true, workspaceId: body.workspaceId, org: { project: { commander: { sessionId: 'sess-1' }, roles: {} }, bindings: [{ sessionId: 'sess-1', slot: 'project-commander', workspaceId: 'ws-alpha' }], missions: [], childIds: [] } }
      case 'batch-list': return { ok: true, batches: [] }
      case 'context': return { ok: true, context: { goal: 'probe', decisions: [] } }
      case 'command-outcome': return { ok: true, commands: [], records: [], subscription: { available: true }, errors: [] }
      default: return { ok: true }
    }
  }
  const server = http.createServer(async (req, res) => {
    const urlPath = (req.url || '/').split('?')[0]
    const send = (type, body) => { res.writeHead(200, { 'content-type': type }); res.end(body) }
    if (req.method === 'GET') {
      if (urlPath === '/') return send('text/html; charset=utf-8', html)
      if (urlPath === '/vendor/react.js') return send('application/javascript; charset=utf-8', reactJs)
      if (urlPath === '/vendor/react-dom.js') return send('application/javascript; charset=utf-8', reactDomJs)
      if (urlPath === '/lib/client.js') return send('application/javascript; charset=utf-8', bundle)
      if (urlPath === '/api/agent-team') return send('application/json', JSON.stringify({ ok: true, version, capabilities, features: { multiWorkspaceLedger: true, unifiedCommandEntry: true, unifiedDispatch: false, aiDraft: false }, taskDispatch: { enabled: false, status: true, reconcile: true, reason: 'DISPATCH_DISABLED' }, batch: { actions: ['batch-list'], objectLevelAuthorization: true, recoveryByOperationId: true }, sessionLink: { contractVersion: 1, roots: { available: true, inspect: true, create: true, bind: true }, messages: { available: true }, model: { catalog: true } }, p0: { contractVersion: 1, actions: [] }, aiDraft: { enabled: false, available: false, reason: 'AI_DRAFT_DISABLED' }, workspaces, defaultWorkspaceId: 'ws-alpha' }))
      if (urlPath === '/api/agent-team/session-link') return send('application/json', JSON.stringify({ ok: true, data: { capabilities: { roots: { available: true }, messages: { available: true }, model: { catalog: true } } } }))
    }
    if (req.method === 'POST' && (urlPath === '/api/agent-team' || urlPath === '/api/agent-team/session-link')) {
      let raw = ''; for await (const chunk of req) raw += chunk
      return send('application/json', JSON.stringify(post(urlPath, raw ? JSON.parse(raw) : {})))
    }
    res.writeHead(404); res.end('not found')
  })
  return { server }
}

const executablePath = findBrowserExecutable()

test('execution detail and call chain stay idempotent, folded and bounded in a real browser', { skip: executablePath ? false : 'no chromium/edge executable' }, async () => {
  const { server } = createServer()
  await new Promise(done => server.listen(0, '127.0.0.1', done))
  const { port } = server.address()
  const browser = await chromium.launch({ executablePath, headless: true })
  const page = await browser.newPage({ viewport: { width: 1280, height: 900 } })
  page.setDefaultTimeout(12000)
  const duplicateKeys = []; const pageErrors = []
  page.on('pageerror', error => pageErrors.push(error.message))
  page.on('console', message => {
    if (message.type() === 'warning' && message.text().includes('same key')) duplicateKeys.push(message.text())
  })
  try {
    await page.goto(`http://127.0.0.1:${port}/`, { waitUntil: 'domcontentloaded' })
    await page.waitForFunction(() => document.body.innerText.includes('Alpha 项目'), { timeout: 20000 })
    await page.locator('.atw-mission-nav button', { hasText: '任务看板' }).click()
    await page.waitForTimeout(900)
    await page.locator('.atw-tabs button', { hasText: '项目概览' }).first().click()
    await page.waitForSelector('.atw-member', { timeout: 12000 })
    // Inline chain (member card) first: it shares expandedSession with the detail
    // pane, so it must be measured before the pane is opened.
    await page.locator('button', { hasText: '展开最近事件（最多 12 条）' }).first().click()
    await page.waitForSelector('.atw-events .atw-chain', { timeout: 10000 })
    const inline = await page.evaluate(() => {
      const chain = document.querySelector('.atw-events .atw-chain')
      return {
        entries: Number(chain.getAttribute('data-chain-entries')),
        children: chain.children.length,
        openDetails: document.querySelectorAll('.atw-events details[open]').length,
        summaries: [...chain.querySelectorAll(':scope>details>summary')].map(el => (el.textContent || '').replace(/\s+/g, ' ').trim()),
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    })
    assert.equal(inline.entries, 7)
    assert.equal(inline.children, 7)
    assert.equal(inline.openDetails, 0, 'the inline chain is folded by default too')
    assert.ok(inline.summaries.some(text => text.includes('read ×2')))
    assert.equal(inline.docOverflow, 0)
    for (const width of [900, 720]) {
      await page.setViewportSize({ width, height: 900 })
      await page.waitForTimeout(350)
      const overflow = await page.evaluate(() => document.documentElement.scrollWidth - document.documentElement.clientWidth)
      assert.equal(overflow, 0, `no horizontal overflow at ${width}px`)
    }
    await page.setViewportSize({ width: 1280, height: 900 })
    await page.waitForTimeout(300)

    await page.locator('button', { hasText: '收起最近事件' }).first().click()
    await page.locator('button', { hasText: '查看执行详情' }).first().click()
    await page.waitForSelector('[aria-label="执行详情"]', { timeout: 10000 })

    const measure = () => page.evaluate(({ lim1, lim2 }) => {
      const pane = document.querySelector('[aria-label="执行详情"]')
      const texts = pane ? [...pane.querySelectorAll('li')].map(el => (el.textContent || '').trim()) : []
      const chain = pane ? pane.querySelector('.atw-recent-events .atw-chain') : null
      const groups = chain ? [...chain.children] : []
      return {
        lim1: texts.filter(text => text === lim1).length,
        lim2: texts.filter(text => text === lim2).length,
        limitationItems: pane ? pane.querySelectorAll('.atw-limitations li').length : 0,
        entries: chain ? Number(chain.getAttribute('data-chain-entries')) : null,
        children: groups.length,
        openDetails: pane ? pane.querySelectorAll('.atw-recent-events details[open]').length : 0,
        summaries: pane ? [...pane.querySelectorAll('.atw-recent-events .atw-chain>details>summary')].map(el => (el.textContent || '').replace(/\s+/g, ' ').trim()) : [],
        paneChildren: pane ? pane.children.length : 0,
        docOverflow: document.documentElement.scrollWidth - document.documentElement.clientWidth,
      }
    }, { lim1: LIM1, lim2: LIM2 })

    const first = await measure()
    assert.equal(first.lim1, 1, 'one limitation is rendered once')
    assert.equal(first.lim2, 1)
    assert.equal(first.limitationItems, 2)
    assert.equal(first.entries, 7, '12 raw events pair to 8 and merge the adjacent read run into 7 entries')
    assert.equal(first.children, 7)
    assert.equal(first.openDetails, 0, 'the chain is folded by default')
    assert.ok(first.summaries.length === 7 && first.summaries.every(text => text.length > 0), 'every entry keeps a one-line summary')
    assert.ok(first.summaries.some(text => text.includes('read ×2')), 'adjacent same-name calls are merged')
    assert.equal(first.docOverflow, 0, 'no horizontal overflow')

    const rounds = [first]
    for (let i = 1; i <= 5; i += 1) {
      await page.evaluate(() => document.dispatchEvent(new Event('visibilitychange')))
      await page.waitForTimeout(900)
      rounds.push(await measure())
    }
    for (const round of rounds) {
      assert.equal(round.lim1, 1, 'repeated observation must not append the limitation text')
      assert.equal(round.lim2, 1)
      assert.equal(round.entries, 7)
      assert.equal(round.paneChildren, first.paneChildren, 'the pane keeps a stable child count')
    }
    assert.deepEqual(duplicateKeys, [], 'no React duplicate-key warnings')

    // Open the long-output entry: its <pre> must stay bounded and offer the
    // expand control instead of an unbounded 800px block. The toggle is driven
    // through the native <summary> click so the folded affordance is exercised.
    const toggled = await page.evaluate(() => {
      const entry = document.querySelector('.atw-recent-events .atw-chain>details[data-kind="tool"]')
      entry.querySelector(':scope>summary').click()
      const args = entry.querySelector('.atw-chain-args')
      if (args) args.querySelector(':scope>summary').click()
      return { entryOpen: entry.open, argsOpen: args ? args.open : null }
    })
    assert.equal(toggled.entryOpen, true, 'the entry summary toggles its own body')
    assert.equal(toggled.argsOpen, true, 'the arguments block folds independently')
    const longMetrics = await page.evaluate(() => {
      const chain = document.querySelector('.atw-recent-events .atw-chain')
      const entries = [...chain.querySelectorAll(':scope>details')]
      const entry = entries.find(el => el.getAttribute('data-kind') === 'tool')
      const pres = [...entry.querySelectorAll('pre')]
      const grep = entries.find(el => (el.querySelector('summary')?.textContent || '').includes('grep'))
      return {
        pres: pres.map(pre => ({ clientHeight: pre.clientHeight, scrollHeight: pre.scrollHeight, maxHeight: getComputedStyle(pre).maxHeight, overflowY: getComputedStyle(pre).overflowY, overflowWrap: getComputedStyle(pre).overflowWrap, minWidth: getComputedStyle(pre).minWidth })),
        expandLabels: [...entry.querySelectorAll('details>summary')].map(el => (el.textContent || '').trim()),
        truncatedNotice: [...entry.querySelectorAll('p')].some(el => (el.textContent || '').includes('数据层仅保留最近 2000 字')),
        clippedLabels: grep ? [...grep.querySelectorAll('details>summary')].map(el => (el.textContent || '').trim()) : [],
        entryWidth: entry.clientWidth, entryScrollWidth: entry.scrollWidth,
      }
    })
    assert.ok(longMetrics.pres.length >= 2, 'arguments and output are separate blocks')
    for (const pre of longMetrics.pres) {
      assert.ok(pre.clientHeight <= 240, `bounded pre: ${pre.clientHeight}`)
      assert.equal(pre.maxHeight, '240px')
      assert.equal(pre.overflowY, 'auto')
      assert.equal(pre.overflowWrap, 'anywhere')
    }
    assert.ok(longMetrics.expandLabels.some(label => label.includes('工具参数')), 'long arguments fold on their own')
    assert.ok(longMetrics.clippedLabels.some(label => label.includes('展开全部')), 'long output offers an inline expand')
    assert.ok(longMetrics.truncatedNotice, 'the data-layer truncation is announced')
    assert.equal(longMetrics.entryScrollWidth, longMetrics.entryWidth, 'the entry does not overflow horizontally')

    assert.deepEqual(pageErrors, [])
  } finally {
    await browser.close()
    await new Promise(done => server.close(done))
  }
})
