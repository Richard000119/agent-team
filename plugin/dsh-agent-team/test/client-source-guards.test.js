// Static guards for client source defects found in the 0.7.3 review:
// a stray UTF-8 BOM mid-file, duplicate keys in the error text table (the first text
// is silently overwritten), and the project page polling while the page is hidden.
import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync, readdirSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { join } from 'node:path'

const SRC = fileURLToPath(new URL('../src/', import.meta.url))
const client = readFileSync(join(SRC, 'client.js'), 'utf8')

test('no source file under src/ contains a UTF-8 BOM', () => {
  const offenders = readdirSync(SRC).filter(name => name.endsWith('.js'))
    .filter(name => readFileSync(join(SRC, name), 'utf8').includes('\uFEFF'))
  assert.deepEqual(offenders, [])
})

test('MODEL_ERROR_TEXT has no duplicate keys', () => {
  const start = client.indexOf('const MODEL_ERROR_TEXT = {')
  assert.ok(start >= 0)
  const end = client.indexOf('\n}', start)
  const keys = [...client.slice(start, end).matchAll(/^\s+([A-Z][A-Z0-9_]+):/gm)].map(m => m[1])
  const dup = keys.filter((key, i) => keys.indexOf(key) !== i)
  assert.deepEqual(dup, [])
  assert.ok(keys.includes('ROLE_NOT_BOUND'))
})

test('project auto refresh pauses while the document is hidden', () => {
  const anchor = client.indexOf("[active, mode, projectAuto, refresh]")
  assert.ok(anchor > 0)
  const effect = client.slice(client.lastIndexOf('useEffect(', anchor), anchor)
  assert.match(effect, /document\?\.hidden/)
  assert.match(effect, /visibilitychange/)
})
