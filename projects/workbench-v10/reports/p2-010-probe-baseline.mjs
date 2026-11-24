import { readFileSync } from 'node:fs'

const t = readFileSync('projects/workbench-v10/reports/baseline-hashes.txt', 'utf8')
const last = t.lastIndexOf('<<<SNAPSHOT-JSON>>>')
const j = t.slice(last + '<<<SNAPSHOT-JSON>>>'.length)
const end = j.indexOf('<<<')
const doc = JSON.parse(j.slice(0, end > 0 ? end : j.length))
console.log('format =', doc.format)
console.log('label  =', doc.label)
console.log('createdAt =', doc.createdAt)
console.log('totals =', JSON.stringify(doc.totals))
console.log('top-level keys =', Object.keys(doc).join(', '))
if (Array.isArray(doc.files)) {
  console.log('files: array len', doc.files.length)
  console.log('first:', JSON.stringify(doc.files[0], null, 2))
  console.log('last :', JSON.stringify(doc.files[doc.files.length - 1], null, 2))
} else if (doc.files && typeof doc.files === 'object') {
  const keys = Object.keys(doc.files)
  console.log('files: object with', keys.length, 'keys')
  console.log('first key:', keys[0], '->', JSON.stringify(doc.files[keys[0]], null, 2))
}
