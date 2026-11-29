// 只读探针：从导航按钮往上找定义 atw 主题变量的容器，并读真实计算值。
import { cookieFor } from '../gui-api-probe.mjs'

const [base] = process.argv.slice(2)
const target = new URL(base)
const cdp = async (path, method = 'GET') => (await fetch(`http://127.0.0.1:9222${path}`, { method })).json()
const page = await cdp('/json/new?about:blank', 'PUT')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let nextId = 0
const pending = new Map()
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data)
  if (message.id === undefined) return
  const settle = pending.get(message.id)
  pending.delete(message.id)
  if (message.error) settle?.reject(new Error(JSON.stringify(message.error)))
  else settle?.resolve(message.result)
})
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
const send = (method, params = {}) => {
  const id = ++nextId
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}
const evaluate = async expression => {
  const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.text ?? 'evaluation failed')
  return out.result?.value
}
await send('Network.enable')
await send('Page.enable')
await send('Runtime.enable')
const [cookieName, cookieValue] = cookieFor(target.host).split('=')
await send('Network.setCookie', { name: cookieName, value: cookieValue, domain: target.hostname, path: '/', httpOnly: true })
await send('Page.navigate', { url: base })
await new Promise(resolve => setTimeout(resolve, 4500))

const probe = await evaluate(`(() => {
  const nav = document.querySelector('.atw-mission-nav')
  if (!nav) return { nav: false }
  const out = { nav: true, chain: [] }
  let node = nav
  while (node && node !== document.documentElement) {
    const style = getComputedStyle(node)
    const muted = style.getPropertyValue('--atw-muted').trim()
    const text = style.getPropertyValue('--atw-text').trim()
    const accent = style.getPropertyValue('--atw-accent-text').trim()
    if (muted || text || accent) out.chain.push({ tag: node.tagName, cls: String(node.className || '').slice(0, 60), muted, text, accent })
    node = node.parentElement
  }
  const scope = document.querySelector('.atw-mission-nav button')
  const vars = getComputedStyle(scope)
  out.resolved = {
    muted: vars.getPropertyValue('--atw-muted').trim(),
    text: vars.getPropertyValue('--atw-text').trim(),
    accentText: vars.getPropertyValue('--atw-accent-text').trim(),
    accent: vars.getPropertyValue('--atw-accent').trim()
  }
  const sample = document.createElement('span')
  sample.style.cssText = 'position:absolute;left:-9999px'
  document.body.appendChild(sample)
  out.colors = {}
  for (const name of ['--atw-muted', '--atw-text', '--atw-accent-text', '--atw-accent']) {
    sample.style.color = 'var(' + name + ')'
    const parent = nav.parentElement
    parent.appendChild(sample)
    out.colors[name] = getComputedStyle(sample).color
    parent.removeChild(sample)
  }
  sample.remove()
  out.navButtonColor = getComputedStyle(scope).color
  return out
})()`)
console.log(JSON.stringify(probe, null, 2))
ws.close()
