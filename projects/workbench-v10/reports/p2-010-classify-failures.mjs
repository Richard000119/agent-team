import { readFileSync } from 'node:fs'

const t = readFileSync(process.env.TEMP + '/p2-008-scratch/p2-010-regress.txt', 'utf8').replace(/^\uFEFF/, '')
const L = t.split(/\r?\n/)
const i = L.findIndex((l) => /^failing tests:/.test(l))
if (i < 0) { console.log('no failing section'); process.exit(0) }
// 打印每个失败的 test at 行
const rest = L.slice(i)
const outs = []
for (let k = 0; k < rest.length; k += 1) {
  const m = /^test at (.+)$/.exec(rest[k])
  if (m) outs.push(m[1])
}
console.log('=== 失败用例所属文件 ===')
const byFile = {}
for (const o of outs) {
  const f = o.split(':')[0]
  byFile[f] = (byFile[f] || 0) + 1
}
for (const [f, n] of Object.entries(byFile)) console.log(`  ${n}  ${f}`)
console.log('\n=== 每个失败的详细信息（前 8 行）===')
for (let k = 0; k < rest.length; k += 1) {
  if (/^test at /.test(rest[k])) {
    console.log('---')
    for (let j = k; j < Math.min(k + 9, rest.length); j += 1) console.log('  ' + rest[j].slice(0, 200))
  }
}
