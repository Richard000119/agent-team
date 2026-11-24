import { readFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
const L = readFileSync(f, 'utf8').split(/\r?\n/)

// 逐行扫描，找可能过期的断言。分三类打印：
//  A) 仍写着 66 / 16 节点 / 210 条 且**不在** P2-010 新增章节里的行
//  B) 仍写着「400」或「破坏…内容变化」的断言行（排除已声明「旧版写的是…为假」的引用行）
//  C) 夹具旧名

const NEW_SECTIONS = []
let inNew = false
L.forEach((l, i) => {
  if (/^### 1\.5 |^### 2\.1 |^### T2-01-B /.test(l)) inNew = true
  if (/^## 2\.|^### D-1 的复现/.test(l)) inNew = false
  if (inNew) NEW_SECTIONS.push(i + 1)
})

console.log('=== A) 仍含 66 / 16 节点 / 210 条 的行（排除新增章节）===')
L.forEach((l, i) => {
  const n = i + 1
  if (NEW_SECTIONS.includes(n)) return
  if (/\b66\b|16 个节点|\b210\b/.test(l)) console.log(n, '|', l.trim().slice(0, 170))
})

console.log('\n=== B) 仍含 400 / 「破坏…内容变化」的行 ===')
L.forEach((l, i) => {
  const n = i + 1
  if (/400\+/.test(l)) console.log(n, '| 400+ =>', l.trim().slice(0, 150))
  if (/破坏[^。]{0,40}内容变化|内容变化[^。]{0,40}破坏/.test(l)) console.log(n, '| 破坏/内容变化 =>', l.trim().slice(0, 150))
})

console.log('\n=== C) 夹具旧名残留 ===')
L.forEach((l, i) => {
  if (/proj-alpha|proj-beta|proj-gamma/.test(l)) console.log(i + 1, '|', l.trim().slice(0, 150))
})

console.log('\n=== D) 「66/66」出现处 ===')
L.forEach((l, i) => {
  if (/66\/66/.test(l)) console.log(i + 1, '|', l.trim().slice(0, 150))
})
