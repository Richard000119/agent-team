// P4-006 (t6) independent re-audit per Captain's 5 review points.
// Point 4: 18 -> 16 test() block "move" — is it lossless?
// Compares against the stage-2 FROZEN baseline byte copy, block by block.
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const CUR = join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js')
const BASE = join(tmpdir(), 'p3-002-baseline', 'acceptance-v2.test.js')
const CURGUARD = join(REPO, 'plugin', 'dsh-agent-team', 'test', 'zzz-acceptance-v2-guard-final.test.js')

const cur = readFileSync(CUR, 'utf8')
const base = readFileSync(BASE, 'utf8')

// --- enumerate test() blocks by their title (first quoted arg) ---
function blocks(src) {
  const out = []
  const re = /test\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
  let m
  while ((m = re.exec(src)) !== null) {
    // find end of this test( ... ) call by bracket matching
    let i = re.lastIndex, depth = 1
    while (i < src.length && depth > 0) {
      const c = src[i]
      if (c === '(') depth++
      else if (c === ')') depth--
      i++
    }
    out.push({ title: m[2], body: src.slice(m.index, i), start: m.index })
  }
  return out
}
const cb = blocks(cur)
const bb = blocks(base)
console.log(`baseline test() blocks = ${bb.length}`)
console.log(`current  test() blocks = ${cb.length}`)

const baseTitles = bb.map(b => b.title)
const curTitles = cb.map(b => b.title)
console.log('\n=== titles present in BASELINE but NOT in current ===')
const missing = baseTitles.filter(t => !curTitles.includes(t))
for (const t of missing) console.log(`  - ${t}`)
console.log('\n=== titles present in CURRENT but NOT in baseline ===')
const added = curTitles.filter(t => !baseTitles.includes(t))
for (const t of added) console.log(`  + ${t}`)
console.log(`\nmissing=${missing.length}  added=${added.length}`)

// --- where did the missing blocks go? search current tree ---
console.log('\n=== where did the missing blocks go? (search all current test files) ===')
const { readdirSync, statSync } = await import('node:fs')
const testDir = join(REPO, 'plugin', 'dsh-agent-team', 'test')
const files = readdirSync(testDir).filter(f => f.endsWith('.js'))
for (const t of missing) {
  const hits = []
  for (const f of files) {
    const s = readFileSync(join(testDir, f), 'utf8')
    if (s.includes(t)) hits.push(f)
  }
  console.log(`  "${t.slice(0, 60)}" -> ${hits.length ? hits.join(', ') : 'NOT FOUND ANYWHERE'}`)
}

// --- baseline-only blocks: compare against their destination (byte-identical?) ---
console.log('\n=== byte-identity of moved blocks (baseline body vs current destination body) ===')
function norm(s) { return s.replace(/\r\n/g, '\n').trim() }
for (const t of missing) {
  const bblk = bb.find(b => b.title === t)
  for (const f of files) {
    const s = readFileSync(join(testDir, f), 'utf8')
    if (!s.includes(t)) continue
    const cblk = blocks(s).find(b => b.title === t)
    if (!cblk) continue
    console.log(`  "${t.slice(0, 44)}"`)
    console.log(`     baseline body = ${bblk.body.length} chars`)
    console.log(`     current  body = ${cblk.body.length} chars  (in ${f})`)
    console.log(`     byte-identical = ${norm(bblk.body) === norm(cblk.body)}`)
    console.log(`     current contains extra assert count = ${(cblk.body.match(/assert\./g) || []).length - (bblk.body.match(/assert\./g) || []).length}`)
  }
}

// --- surviving substantive cases ---
console.log('\n=== surviving T2-* case titles in current ===')
const t2 = curTitles.filter(t => /^T2-/.test(t))
console.log(`  count = ${t2.length}`)
for (const t of t2) console.log(`    ${t.slice(0, 70)}`)
const baseT2 = baseTitles.filter(t => /^T2-/.test(t))
console.log(`  baseline T2-* count = ${baseT2.length}`)
console.log(`  all baseline T2 titles still present = ${baseT2.every(t => curTitles.includes(t))}`)
