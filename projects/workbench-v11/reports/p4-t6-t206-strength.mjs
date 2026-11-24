// P4-006 (t6) independent check: does the rewritten T2-06 A-part actually
// assert the STRENGTHENED bidirectional properties (A-1..A-4), and is the
// "unknown workspace still refused" original intent preserved?
import { readFileSync } from 'node:fs'
import { resolve, dirname, join } from 'node:path'
import { fileURLToPath } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const f = join(REPO, 'plugin', 'dsh-agent-team', 'test', 'acceptance-v2.test.js')
const src = readFileSync(f, 'utf8')

// locate the T2-06 test block
const start = src.indexOf("test('T2-06")
const end = src.indexOf("\ntest(", start + 10)
const block = src.slice(start, end === -1 ? src.length : end)

console.log(`T2-06 block length = ${block.length} chars`)

const checks = [
  ['A-1 workspaceId === host tracker id', /24730db3-5382-4239-b570-8ab946ad1bd5/],
  ['A-1 workspaceIdUnknownReason === null', /workspaceIdUnknownReason\s*,\s*null/],
  ['A-2 projectId === authoritative NEW id', /55ead5e5-eccb-4f87-bae9-c2acbba63684/],
  ['A-2 primaryWorkspaceId present', /primaryWorkspaceId/],
  ['A-3 host workspace resolves to a projectId', /projectId/],
  ['A-4 unknown workspace refused', /WORKSPACE_NOT_IN_MAPPING/],
  ['A-4 unknown workspace projectId === null', /projectId[,\s\S]{0,80}null/],
]
let allOk = true
for (const [label, re] of checks) {
  const ok = re.test(block)
  if (!ok) allOk = false
  console.log(`  ${ok ? 'OK  ' : 'FAIL'} ${label}`)
}
console.log(`\nT2-06 strengthened assertions present = ${allOk}`)

// The title must no longer claim "0 known workspaces" as the expected state
const title = (src.match(/test\('T2-06[^']*'/) || [''])[0]
console.log(`\nT2-06 title = ${title}`)
console.log(`title still claims '0 个已知工作区' = ${title.includes('0 个已知工作区')}`)
console.log(`title mentions rebind = ${title.includes('rebind')}`)
console.log(`title still marks 未在真实宿主验收 = ${title.includes('未在真实宿主验收')}`)

// The ORIGINAL intent must survive: unknown workspace must NOT be guessed
const unknownGuarded = /WORKSPACE_NOT_IN_MAPPING/.test(block) &&
  !/status\s*,\s*200/.test(block.slice(block.indexOf('未知'), block.length))
console.log(`original intent (unknown ws refused, not guessed) preserved = ${unknownGuarded}`)
