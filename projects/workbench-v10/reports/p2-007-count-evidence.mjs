// P2-005-R1 报告用：从实测证据清单程序化统计条数与每用例分布。
// 目的：报告里的「证据条数」必须由程序算出并可复算，不得手写常量。
import { readFileSync } from 'node:fs'

const path = process.argv[2]
// 去掉 BOM（PowerShell Out-File 会写 BOM，导致首行 startsWith 判断失效）
const text = readFileSync(path, 'utf8').replace(/^﻿/, '')
const lines = text.split(/\r?\n/)
const perCase = {}
let items = 0
let current = null
for (const line of lines) {
  if (line.startsWith('## ')) { current = line.slice(3).trim(); perCase[current] = 0; continue }
  if (current !== null && line.startsWith('  ')) { perCase[current] += 1; items += 1 }
}
console.log(JSON.stringify({
  file: path,
  totalEvidenceItems: items,
  caseNodes: Object.keys(perCase).length,
  perCase,
}, null, 2))
