const fs = require('fs')
const target = process.argv[2]
const blockPath = process.argv[3]
const block = fs.readFileSync(blockPath, 'utf8')
let t = fs.readFileSync(target, 'utf8')
const anchor = '  // The official Connection exact-route registry enforces owner before this handler.'
const idx = t.indexOf(anchor)
if (idx < 0) { console.error('ANCHOR_NOT_FOUND'); process.exit(1) }
if (t.includes('async function relationRead')) { console.error('BLOCK_ALREADY_PRESENT'); process.exit(1) }
t = t.slice(0, idx) + block + t.slice(idx)
fs.writeFileSync(target, t, 'utf8')
console.log('INSERTED new length', t.length)
