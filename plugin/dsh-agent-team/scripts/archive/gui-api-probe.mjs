// Drive the running DSH Web host the way the workbench page does.
//
// The Web GUI is cookie-gated: every path except the tokenized launch URL answers
// 401 until the browser holds a signed cookie for the exact authority. The signing
// secret lives in the harness credential store, so this probe mints the same cookie
// the host would have minted and then speaks HTTP to the real routes. That makes a
// button test reproducible without a browser, and it exercises the real host
// services (workspaceRegistry, sessionController) rather than a fixture.
import { createHash, createHmac } from 'node:crypto'
import { readFileSync, realpathSync } from 'node:fs'
import { homedir } from 'node:os'
import { join } from 'node:path'
import { pathToFileURL } from 'node:url'

const COOKIE_PREFIX = 'dsh-auth-'

function credentialsPath() {
  const appData = process.env.APPDATA ?? join(homedir(), 'AppData', 'Roaming')
  return join(appData, 'dsh-desktop', 'harness', '.credentials.yaml')
}

// Minimal read of the one record we need. The store is YAML, but the secret is a
// single base64url scalar under a fixed key, so we do not pull in a YAML parser.
function browserSecret() {
  const text = readFileSync(credentialsPath(), 'utf8')
  const lines = text.split(/\r?\n/)
  const at = lines.findIndex(line => /^\s{2}client-connection\/browser-session:\s*$/.test(line))
  if (at === -1) throw new Error('credential record client-connection/browser-session is missing')
  for (let i = at + 1; i < lines.length; i += 1) {
    if (/^\s{0,2}\S/.test(lines[i])) break
    const m = /^\s+secret:\s*(\S+)\s*$/.exec(lines[i])
    if (m) return Buffer.from(m[1], 'base64url')
  }
  throw new Error('credential record client-connection/browser-session has no secret')
}

const b64url = value => Buffer.from(value).toString('base64url')

export function cookieFor(authority) {
  const secret = browserSecret()
  const name = COOKIE_PREFIX + createHash('sha256').update(authority).digest('base64url')
  const now = Date.now()
  const payload = { version: 1, authority, issuedAt: now, expiresAt: now + 30 * 86400000 }
  const body = b64url(Buffer.from(JSON.stringify(payload), 'utf8'))
  const signature = b64url(createHmac('sha256', secret).update(body).digest())
  return `${name}=v1.${body}.${signature}`
}

export function hostClient(base) {
  const url = new URL(base)
  const cookie = cookieFor(url.host)
  const call = async (path, options = {}) => {
    const response = await fetch(new URL(path, url), {
      ...options,
      headers: { cookie, ...(options.body === undefined ? {} : { 'content-type': 'application/json' }), ...options.headers },
      redirect: 'manual',
    })
    const text = await response.text()
    let json
    try { json = JSON.parse(text) } catch { json = undefined }
    return { status: response.status, text, json, headers: Object.fromEntries(response.headers) }
  }
  return { authority: url.host, call }
}

// Windows gives `C:\...` for argv[1] and `file:///C:/...` for import.meta.url, so
// compare normalized paths instead of string-building a URL.
const invokedDirectly = process.argv[1] !== undefined
  && pathToFileURL(realpathSync(process.argv[1])).href === import.meta.url

if (invokedDirectly) {
  const base = process.argv[2] ?? 'http://127.0.0.1:49897'
  const client = hostClient(base)
  for (const path of ['/', '/api/agent-team']) {
    const out = await client.call(path)
    console.log(`${path} -> ${out.status} ${out.headers['content-type'] ?? ''}`)
    console.log('  ' + out.text.slice(0, 400).replaceAll('\n', '\n  '))
  }
}
