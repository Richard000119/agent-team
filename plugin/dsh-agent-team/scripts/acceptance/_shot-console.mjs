// 现场目视核对：打开真实界面，用真实鼠标事件关掉首启须知，截取指挥台顶部（状态胶囊 + 导航行）。
// 只读：不改宿主状态。
import { writeFileSync } from 'node:fs'
import { cookieFor } from '../gui-api-probe.mjs'

const [base, outFile] = process.argv.slice(2)
if (!base || !outFile) {
  console.error('usage: node _shot-console.mjs <base> <out.png>')
  process.exit(2)
}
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
const sleep = ms => new Promise(resolve => setTimeout(resolve, ms))
const evaluate = async expression => {
  const out = await send('Runtime.evaluate', { expression, returnByValue: true, awaitPromise: true })
  if (out.exceptionDetails) throw new Error(out.exceptionDetails.text ?? 'evaluation failed')
  return out.result?.value
}
const clickAt = async (x, y) => {
  for (const type of ['mousePressed', 'mouseReleased']) {
    await send('Input.dispatchMouseEvent', { type, x, y, button: 'left', clickCount: 1 })
  }
}
const clickSelector = async selector => {
  const box = await evaluate(`(() => { const node = document.querySelector(${JSON.stringify(selector)}); if (!node) return null; node.scrollIntoView({ block: 'center' }); const rect = node.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } })()`)
  if (!box) return false
  await clickAt(box.x, box.y)
  return true
}
const shot = async file => {
  const result = await send('Page.captureScreenshot', { format: 'png' })
  writeFileSync(file, Buffer.from(result.data, 'base64'))
}

await send('Network.enable')
await send('Page.enable')
await send('Runtime.enable')
const [cookieName, cookieValue] = cookieFor(target.host).split('=')
await send('Network.setCookie', { name: cookieName, value: cookieValue, domain: target.hostname, path: '/', httpOnly: true })
await send('Page.navigate', { url: base })
await sleep(4000)

// 首启须知：勾选 + 点「继续」，都用真实鼠标事件，React 才会认。
const checkbox = await evaluate(`(() => { const node = document.querySelector('input[type=checkbox]'); if (!node) return null; const rect = node.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2 } })()`)
if (checkbox) {
  await clickAt(checkbox.x, checkbox.y)
  await sleep(400)
  const button = await evaluate(`(() => { const hit = [...document.querySelectorAll('button')].find(node => (node.innerText || '').includes('继续')); if (!hit) return null; const rect = hit.getBoundingClientRect(); return { x: rect.x + rect.width / 2, y: rect.y + rect.height / 2, disabled: hit.disabled } })()`)
  if (button) {
    await clickAt(button.x, button.y)
    await sleep(1200)
  }
}
const state = await evaluate(`(() => { const nav = document.querySelector('.atw-mission-nav'); const navButton = nav ? nav.querySelector('button') : null; const chip = document.querySelector('.atw-status-chip'); return { modalGone: !document.querySelector('input[type=checkbox]'), nav: navButton ? { text: (navButton.textContent || '').trim(), color: getComputedStyle(navButton).color } : null, chip: chip ? { text: (chip.textContent || '').trim(), state: chip.getAttribute('data-state'), color: getComputedStyle(chip).color } : null } })()`)
console.log(JSON.stringify(state))
await shot(outFile)
ws.close()
