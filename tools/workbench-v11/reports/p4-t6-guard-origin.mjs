// P4-006 (t6): is the __r5_guard__ "R-12 sibling exception" a P4-batch
// relaxation, or does it already exist in git HEAD (i.e. pre-existing)?
// Also: verify the guard's real protection is intact.
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'
import { tmpdir } from 'node:os'
import { execFileSync } from 'node:child_process'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const git = (...args) => execFileSync('git', args, { cwd: REPO, maxBuffer: 64 * 1024 * 1024 }).toString()

const headZzz = git('cat-file', 'blob', 'HEAD:plugin/dsh-agent-team/test/zzz-acceptance-v2-guard-final.test.js')
const curZzz = readFileSync(join(REPO, 'plugin', 'dsh-agent-team', 'test', 'zzz-acceptance-v2-guard-final.test.js'), 'utf8')

function grab(src, needle) {
  const re = /test\(\s*(['"`])((?:\\.|(?!\1).)*)\1/g
  let m
  while ((m = re.exec(src)) !== null) {
    if (!m[2].includes(needle)) continue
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

const hb = grab(headZzz, '__r5_guard__')
const cb = grab(curZzz, '__r5_guard__')
console.log('=== __r5_guard__ : HEAD vs CURRENT ===')
console.log(`  HEAD  length = ${hb ? hb.length : 'n/a'}`)
console.log(`  CUR   length = ${cb ? cb.length : 'n/a'}`)
console.log(`  identical    = ${hb && cb ? hb.trim() === cb.trim() : 'n/a'}`)

for (const [label, src] of [['HEAD', hb], ['CUR ', cb]]) {
  if (!src) continue
  const hasR12 = /R-12/.test(src)
  const hasSiblingExc = /R-12 兄弟目录探针除外/.test(src)
  const hasCrossProcess = /readWriteAudit\(\)/.test(src)
  const strictEqual = /assert\.equal\(tempRootWrites\.length,\s*acceptedWrites\.length/.test(src)
  const notInRepo = /insideRepo/.test(src)
  console.log(`\n  [${label}]`)
  console.log(`     mentions R-12                       = ${hasR12}`)
  console.log(`     has 'R-12 兄弟目录探针除外' exception = ${hasSiblingExc}`)
  console.log(`     uses cross-process readWriteAudit()   = ${hasCrossProcess}`)
  console.log(`     asserts strict tempRoot==accepted     = ${strictEqual}`)
  console.log(`     tracks insideRepo writes              = ${notInRepo}`)
}

console.log('\n=== FULL current __r5_guard__ assertion lines ===')
if (cb) {
  cb.split('\n').forEach((l, i) => {
    if (/assert\./.test(l)) console.log(`   ${l.trim().slice(0, 170)}`)
  })
}
