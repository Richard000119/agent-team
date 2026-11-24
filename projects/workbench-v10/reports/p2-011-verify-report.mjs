import { readFileSync } from 'node:fs'

const f = 'projects/workbench-v10/artifacts/P2-005-acceptance.md'
const raw = readFileSync(f, 'utf8')

console.log('字节数:', Buffer.byteLength(raw, 'utf8'))
console.log('行数:', raw.split(/\r?\n/).length)
console.log('有 BOM:', raw.charCodeAt(0) === 0xfeff)

console.log('\n=== 标题结构 ===')
raw.split(/\r?\n/).forEach((l, i) => {
  if (/^#{1,3} /.test(l)) console.log(`  ${i + 1}: ${l}`)
})

console.log('\n=== 陈旧计数扫描（应为空或仅历史标注行） ===')
const lines = raw.split(/\r?\n/)
const stale = []
lines.forEach((l, i) => {
  if (/68 \/ 68|tests=68|17 个测试节点|68 tests/.test(l)) {
    // 排除明确标注为历史/P2-010 轮的
    if (!/P2-010|t11 轮|历史|上一版/.test(l)) stale.push(`${i + 1}: ${l.slice(0, 120)}`)
  }
})
stale.forEach((s) => console.log('  ' + s))
if (stale.length === 0) console.log('  （无陈旧计数）')

console.log('\n=== 关键断言存在性 ===')
const checks = {
  'F1 没有关闭的如实登记': /P2-010 轮声称「F1 已关闭」是\*\*不成立\*\*的/,
  'Captain 复现登记': /tests=68 pass=68 fail=0 exit=0.*依旧绿灯|依旧绿灯/,
  'baselineMissing 判据': /classifyMissingFromSnapshot/,
  '共用同一份判据代码': /共用同一份判据代码/,
  'T2-01-C 节点': /T2-01-C 变异体/,
  '端到端红灯': /tests=69 pass=68 fail=1 exit=1/,
  '(a) 判负': /快照时\*\*即缺失（删/,
  '(c) 不假红': /非基线文件并发消失 \*\*16\*\* 个（= 上限）/,
  '9 轮全绿': /连续 9 轮全绿/,
  '本轮自己的失败已登记': /P2-011 轮\*\*：T2-01-C 的「对照」子场景/,
  '硬边界 sha256 MATCH': /94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a/,
  '插件全量 322/307/14': /322.*307.*14/,
  'banner 顺序相关对照': /banner 的顺序相关性对照实验/,
}
for (const [name, re] of Object.entries(checks)) {
  console.log(`  ${re.test(raw) ? 'OK  ' : 'MISS'} ${name}`)
}
