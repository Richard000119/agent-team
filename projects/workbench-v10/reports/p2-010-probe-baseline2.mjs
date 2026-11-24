import { readFileSync } from 'node:fs'

const t = readFileSync('projects/workbench-v10/reports/baseline-hashes.txt', 'utf8')
const last = t.lastIndexOf('<<<SNAPSHOT-JSON>>>')
const j = t.slice(last + '<<<SNAPSHOT-JSON>>>'.length)
const end = j.indexOf('<<<')
const doc = JSON.parse(j.slice(0, end > 0 ? end : j.length))

console.log('entries isArray =', Array.isArray(doc.entries), 'len =', doc.entries?.length)
console.log('first entry:', JSON.stringify(doc.entries[0], null, 2))
console.log('last entry :', JSON.stringify(doc.entries[doc.entries.length - 1], null, 2))

// Cross-check: does the `== FILES ==` text section agree with `entries`?
const fi = t.indexOf('== FILES ==')
const lines = t.slice(fi + '== FILES =='.length).split(/\r?\n/)
const textRows = []
for (const line of lines) {
  const s = line.trim()
  if (!s) break
  const parts = s.split(' | ')
  if (parts.length !== 5) break
  textRows.push({ sha256: parts[0].trim(), bytes: Number(parts[1]), path: parts[4].trim() })
}
console.log('text rows =', textRows.length, ' entries =', doc.entries.length)

const byPathText = new Map(textRows.map((r) => [r.path, r.sha256]))
let mismatch = 0
for (const e of doc.entries) {
  const p = e.path ?? e.rel ?? e.file
  const h = byPathText.get(p)
  if (h !== e.sha256) {
    mismatch += 1
    if (mismatch <= 3) console.log('MISMATCH', p, 'text=', h, 'json=', e.sha256)
  }
}
console.log('mismatches =', mismatch)

const paths = doc.entries.map((e) => e.path ?? e.rel ?? e.file)
console.log('unique paths =', new Set(paths).size)
console.log('all under projects/ =', paths.every((p) => p.startsWith('projects/')))
const slugs = new Set(paths.map((p) => p.split('/')[1]))
console.log('project slugs (' + slugs.size + '):', [...slugs].sort().join(', '))
