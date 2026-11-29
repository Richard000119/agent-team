// Render the running Web GUI in a real browser and save a screenshot.
//
// The page is cookie-gated, and the cookie lives in a locked browser profile, so
// this drives headless Edge through CDP instead: mint the same signed cookie the
// host would have minted, hand it to the browser, then navigate. What lands in
// the PNG is the actual client bundle the host serves, not a copy.
//
//   node scripts/gui-browser-shot.mjs <base> <out.png> [route]
import { writeFileSync } from 'node:fs'
import { cookieFor } from './gui-api-probe.mjs'

const [base, outFile, route = '/'] = process.argv.slice(2)
if (!base || !outFile) {
  console.error('usage: node scripts/gui-browser-shot.mjs <base> <out.png> [route]')
  process.exit(2)
}
const target = new URL(base)

async function cdpHttp (path, method = 'GET') {
  const response = await fetch(`http://127.0.0.1:9222${path}`, { method })
  return response.json()
}

const page = await cdpHttp('/json/new?about:blank', 'PUT')
const ws = new WebSocket(page.webSocketDebuggerUrl)
let nextId = 0
const pending = new Map()
const events = []
ws.addEventListener('message', event => {
  const message = JSON.parse(event.data)
  if (message.id !== undefined) {
    const settle = pending.get(message.id)
    pending.delete(message.id)
    if (message.error) settle?.reject(new Error(JSON.stringify(message.error)))
    else settle?.resolve(message.result)
  } else events.push(message)
})
await new Promise((resolve, reject) => {
  ws.addEventListener('open', resolve, { once: true })
  ws.addEventListener('error', reject, { once: true })
})
function send (method, params = {}) {
  const id = ++nextId
  ws.send(JSON.stringify({ id, method, params }))
  return new Promise((resolve, reject) => pending.set(id, { resolve, reject }))
}

const [cookieName, cookieValue] = cookieFor(target.host).split('=')
await send('Network.enable')
await send('Page.enable')
await send('Runtime.enable')
await send('Network.setCookie', {
  name: cookieName,
  value: cookieValue,
  url: `${target.origin}/`,
  path: '/',
  httpOnly: true,
})
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: new URL(route, target).href })
await new Promise(resolve => setTimeout(resolve, 6000))

const title = await send('Runtime.evaluate', { expression: 'document.title', returnByValue: true })
const seen = await send('Runtime.evaluate', {
  expression: `(() => { const b = document.body; return b ? { text: b.innerText.slice(0, 600), nodes: b.querySelectorAll('*').length } : null })()`,
  returnByValue: true,
})
const shot = await send('Page.captureScreenshot', { format: 'png', captureBeyondViewport: false })
writeFileSync(outFile, Buffer.from(shot.data, 'base64'))
console.log('title:', title.result?.value)
console.log('nodes:', seen.result?.value?.nodes)
console.log('text :', String(seen.result?.value?.text ?? '').replaceAll('\n', ' | ').slice(0, 500))
console.log('saved:', outFile)
ws.close()
await cdpHttp(`/json/close/${page.id}`)
