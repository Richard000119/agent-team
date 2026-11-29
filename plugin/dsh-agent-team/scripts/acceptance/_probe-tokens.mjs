// 只读探针：读宿主主题里几个色值 token 的真实计算值，供 .atw-mission-nav 选色。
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
await new Promise(resolve => setTimeout(resolve, 4000))

const probe = await evaluate(`(() => {
  const host = document.querySelector('.atw-shell') ?? document.body
  const names = ['--atw-text','--atw-muted','--atw-accent','--atw-accent-text','--atw-line','--atw-card','--atw-link']
  const out = {}
  for (const name of names) out[name] = getComputedStyle(host).getPropertyValue(name).trim()
  const sample = document.createElement('span')
  sample.textContent = 'x'
  sample.style.cssText = 'position:absolute;left:-9999px;color:var(--atw-accent-text)'
  document.body.appendChild(sample)
  out['resolved accent-text'] = getComputedStyle(sample).color
  sample.style.color = 'var(--atw-accent)'
  out['resolved accent'] = getComputedStyle(sample).color
  sample.style.color = 'var(--atw-text)'
  out['resolved text'] = getComputedStyle(sample).color
  sample.style.color = 'var(--atw-muted)'
  out['resolved muted'] = getComputedStyle(sample).color
  sample.remove()
  const nav = document.querySelector('.atw-mission-nav button')
  out['nav now'] = nav ? getComputedStyle(nav).color : null
  const link = [...document.querySelectorAll('button.atw-link')].find(node => !node.closest('.atw-mission-nav'))
  out['other atw-link'] = link ? { text: (link.textContent || '').trim().slice(0, 20), color: getComputedStyle(link).color } : null
  return out
})()`)
console.log(JSON.stringify(probe, null, 2))
ws.close()
