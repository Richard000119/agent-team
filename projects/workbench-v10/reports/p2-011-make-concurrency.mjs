import { readFileSync, writeFileSync } from 'node:fs'

const src = 'projects/workbench-v10/reports/p2-010-concurrency-proof.mjs'
const dst = 'projects/workbench-v10/reports/p2-011-concurrency-proof.mjs'
let s = readFileSync(src, 'utf8')
s = s.split('p2010-stress-').join('p2011-stress-')
s = s.split('p2-010-concurrency-proof').join('p2-011-concurrency-proof')
s = s.split('P2-010 并发稳定性证明').join('P2-011 并发稳定性证明')
writeFileSync(dst, s, 'utf8')
console.log('created', dst)

// 报告脚本里对测试数的期望值
const L = s.split(/\r?\n/)
L.forEach((l, i) => {
  if (/66|68|expected|EXPECT/.test(l)) console.log(`  ${i + 1}: ${l}`)
})
