import { readFileSync, writeFileSync } from 'node:fs'

const f = 'projects/workbench-v10/reports/p2-010-hardbound-check.mjs'
let s = readFileSync(f, 'utf8')
if (!s.includes('p2011-stress-')) {
  // 把探针前缀清单扩到包含 P2-011 轮用的新前缀
  s = s.replace(/'p2010-stress-\*'/g, "'p2010-stress-*', 'p2011-stress-*'")
  s = s.replace(/"p2010-stress-\*"/g, '"p2010-stress-*", "p2011-stress-*"')
  writeFileSync(f, s, 'utf8')
  console.log('extended hardbound check with p2011-stress-*')
} else {
  console.log('already extended')
}
// 打印改动附近的片段供核对
const L = s.split(/\r?\n/)
L.forEach((l, i) => {
  if (/p2011-stress/.test(l)) console.log(`  ${i + 1}: ${l}`)
})
