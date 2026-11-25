// P4-006 (t6): WHY did the two moved blocks grow, and does the growth ADD
// protection or merely restate? Compare baseline vs current, classifying
// every added/removed line so nothing is glossed over.
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const CUR = join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js')
const BASE = join(tmpdir(), 'p3-002-baseline', 'acceptance-v2.test.js')
const GUARD = join(REPO, 'plugin', 'dsh-agent-team', 'test', 'zzz-acceptance-v2-guard-final.test.js')

const cur = readFileSync(CUR, 'utf8')
const base = readFileSync(BASE, 'utf8')
const guard = readFileSync(GUARD, 'utf8')

function blockOf(src, titleNeedle) {
  const re = /test\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
  let m
  while ((m = re.exec(src)) !== null) {
    if (!m[2].includes(titleNeedle)) continue
    let i = re.lastIndex, depth = 1
    while (i < src.length && depth > 0) {
      const c = src[i]
      if (c === '(') depth++
      else if (c === ')') depth--
      i++
    }
    return src.slice(m.index, i)
  }
  return null
}

function classify(body) {
  const lines = body.split('\n')
  const code = [], comments = []
  for (const l of lines) {
    const t = l.trim()
    if (t.startsWith('//') || t.startsWith('*') || t.startsWith('/*')) comments.push(t)
    else if (t.length) code.push(t)
  }
  return { code, comments }
}

for (const needle of ['__r5_guard__', '__evidence__']) {
  const b = blockOf(base, needle)
  const c = blockOf(guard, needle)
  if (!b || !c) { console.log(`${needle}: MISSING (base=${!!b} cur=${!!c})`); continue }
  const bc = classify(b), cc = classify(c)
  console.log(`\n======== ${needle} ========`)
  console.log(`  baseline: total=${b.length}  code=${bc.code.length}  comment=${bc.comments.length}`)
  console.log(`  current : total=${c.length}  code=${cc.code.length}  comment=${cc.comments.length}`)
  console.log(`  baseline asserts = ${(b.match(/assert\./g)||[]).length}   current asserts = ${(c.match(/assert\./g)||[]).length}`)
  console.log(`  baseline ok()    = ${(b.match(/\bok\(/g)||[]).length}   current ok()    = ${(c.match(/\bok\(/g)||[]).length}`)

  const bset = new Set(bc.code)
  const added = cc.code.filter(l => !bset.has(l))
  const cset = new Set(cc.code)
  const removed = bc.code.filter(l => !cset.has(l))
  console.log(`  --- ADDED code lines (${added.length}) ---`)
  added.forEach(l => console.log(`    + ${l.slice(0, 130)}`))
  console.log(`  --- REMOVED code lines (${removed.length}) ---`)
  removed.forEach(l => console.log(`    - ${l.slice(0, 130)}`))
}
