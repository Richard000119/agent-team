import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 回归护栏：状态胶囊有四种 data-state，样式必须每一种都有规则。
// 0.7.0 之前 `inactive` 一条规则都没有，于是「项目指挥 · 未绑定」继承了正文字色，
// 在浅色界面上看起来就是黑色实心字，像是被改坏了。
const bundle = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')

const ruleOf = state => new RegExp(`\\.atw-status-chip\\[data-state=${state}\\]\\{`)

test('状态胶囊：ready / inactive / unknown 都有样式规则', () => {
  for (const state of ['ready', 'inactive', 'unknown']) {
    assert.match(source, ruleOf(state), `缺少 ${state} 的样式规则`)
    assert.match(bundle, ruleOf(state), `构建产物缺少 ${state} 的样式规则`)
  }
})

test('状态胶囊：基础样式给出中性文字色，不继承正文字色', () => {
  assert.match(source, /\.atw-status-chip\{color:var\(--atw-muted\)\}/, '基础规则应给出中性色')
  assert.match(bundle, /\.atw-status-chip\{color:var\(--atw-muted\)\}/, '构建产物缺少基础中性色')
})

test('状态胶囊：未绑定渲染为 inactive，未设置文案只在宿主给出状态时出现', () => {
  // commanderChip(label,binding,known,pending,note)：没有绑定但有确定结论时是 inactive。
  assert.match(source, /const commanderChip = \(label,binding,known,pending=false,note=''\)/)
  assert.match(source, /'data-state':binding\?'ready':known\?'inactive':'unknown'/)
  // 老宿主/夹具没有 overallState 时必须保持「未知」，不能替宿主断言「未设置」。
  assert.match(source, /overallState === 'unbound' && collabRows\?\.some\(row => row\.overallState\) \? '未设置' : ''/)
})
