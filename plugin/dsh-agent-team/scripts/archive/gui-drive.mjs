// Drive the running Web GUI from a small step list, so a button test is a script
// rather than a click session. Same CDP channel as gui-browser-shot.mjs.
//
//   node scripts/gui-drive.mjs <base> <steps.json>
//
// steps.json is an array of: {click:"text"} {nav:"route"} {wait:ms} {eval:"js"}
// {shot:"out.png"} {text:"needle"} (assert the page contains it)
import { readFileSync, writeFileSync } from 'node:fs'
import { cookieFor } from './gui-api-probe.mjs'

const [base, stepsFile] = process.argv.slice(2)
if (!base || !stepsFile) {
  console.error('usage: node scripts/gui-drive.mjs <base> <steps.json>')
  process.exit(2)
}
const target = new URL(base)
const steps = JSON.parse(readFileSync(stepsFile, 'utf8'))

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
const clickText = needle => evaluate(`(() => {
  const wanted = ${JSON.stringify(needle)}
  const nodes = [...document.querySelectorAll('button, a, [role="button"], [role="tab"], [role="menuitem"], div, span')]
  const hit = nodes.reverse().find(node => (node.innerText || '').trim().startsWith(wanted) && node.offsetParent !== null)
  if (!hit) return { clicked: false }
  hit.scrollIntoView({ block: 'center' })
  hit.click()
  return { clicked: true, tag: hit.tagName, label: (hit.innerText || '').trim().slice(0, 60) }
})()`)

await send('Network.enable')
await send('Page.enable')
await send('Runtime.enable')
const [cookieName, cookieValue] = cookieFor(target.host).split('=')
await send('Network.setCookie', { name: cookieName, value: cookieValue, url: `${target.origin}/`, path: '/', httpOnly: true })
await send('Emulation.setDeviceMetricsOverride', { width: 1440, height: 900, deviceScaleFactor: 1, mobile: false })
await send('Page.navigate', { url: `${target.origin}/` })
await sleep(6000)

for (const step of steps) {
  if (step.nav !== undefined) { await send('Page.navigate', { url: new URL(step.nav, target).href }); await sleep(6000); console.log('nav', step.nav) }
  if (step.wait !== undefined) { await sleep(step.wait) }
  if (step.click !== undefined) { console.log('click', JSON.stringify(step.click), '->', JSON.stringify(await clickText(step.click))); await sleep(1200) }
  if (step.text !== undefined) {
    const found = await evaluate(`document.body.innerText.includes(${JSON.stringify(step.text)})`)
    console.log('assert text', JSON.stringify(step.text), '->', found ? 'FOUND' : 'MISSING')
  }
  if (step.eval !== undefined) { console.log('eval', step.eval, '->', JSON.stringify(await evaluate(step.eval)).slice(0, 600)) }
  if (step.shot !== undefined) {
    const shot = await send('Page.captureScreenshot', { format: 'png' })
    writeFileSync(step.shot, Buffer.from(shot.data, 'base64'))
    console.log('shot', step.shot)
  }
}
ws.close()
await fetch(`http://127.0.0.1:9222/json/close/${page.id}`).catch(() => {})
