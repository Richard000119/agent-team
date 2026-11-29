import test from 'node:test'
import assert from 'node:assert/strict'
import { readFileSync } from 'node:fs'

// 回归护栏：工作台导航（任务看板 / AI 草稿 / 档案 / 指挥官 / 工具 / 操作指南）
// 曾经用 `--atw-muted`（#61666b）当文字色，浅色界面上看着就是一片深灰黑，
// 和旁边的主按钮完全分不开。导航是可点的入口，要用链接色，而不是正文字色的灰。
const bundle = readFileSync(new URL('../lib/client.js', import.meta.url), 'utf8')
const source = readFileSync(new URL('../src/client.js', import.meta.url), 'utf8')

const navRule = /\.atw-mission-nav button\.atw-link\{[^}]*\}/

test('工作台导航：文字用链接色，不用正文字灰', () => {
  for (const [name, text] of [['源码', source], ['构建产物', bundle]]) {
    const rule = text.match(navRule)?.[0] ?? ''
    assert.ok(rule, `${name}缺少工作台导航样式`)
    assert.match(rule, /color:var\(--atw-accent-text\)!important/, `${name}导航文字应使用链接色`)
    assert.doesNotMatch(rule, /color:var\(--atw-muted\)/, `${name}导航文字不应使用正文字灰`)
    assert.match(rule, /text-decoration:none!important/, `${name}导航不应带下划线`)
  }
})

test('工作台导航：hover 用主强调色，键盘焦点有可见轮廓', () => {
  for (const [name, text] of [['源码', source], ['构建产物', bundle]]) {
    assert.match(text, /\.atw-mission-nav button\.atw-link:hover\{[^}]*color:var\(--atw-accent\)!important/, `${name}缺少 hover 强调色`)
    assert.match(text, /\.atw-mission-nav button\.atw-link:focus-visible\{[^}]*outline:2px solid/, `${name}缺少键盘焦点轮廓`)
  }
})

test('工作台导航：六个入口都在，且禁用态按工作区控制', () => {
  for (const label of ['任务看板', 'AI 草稿', '档案', '指挥官', '工具', '操作指南']) {
    assert.ok(source.includes(`'${label}'`), `导航缺少入口 ${label}`)
  }
  assert.match(source, /className:'atw-link',onClick:onDraft,disabled:!workspaceId\},'AI 草稿'/, 'AI 草稿应随工作区禁用')
})
