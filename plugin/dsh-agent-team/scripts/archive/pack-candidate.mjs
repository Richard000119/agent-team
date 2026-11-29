import { execFileSync } from 'node:child_process'
import { copyFileSync, existsSync, mkdirSync, readdirSync, readFileSync, renameSync, rmSync, statSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'
import { createHash } from 'node:crypto'
import { tmpdir } from 'node:os'

// Build the candidate package.
//
// Rules that matter here:
//   - The concurrent executor's unreviewed files are EXCLUDED. They are
//     another agent's unreviewed work; shipping them inside a package the
//     user might install would be shipping someone else's unverified code.
//   - Any backup file left in the source tree is EXCLUDED. In round 8 an
//     interrupted battery run left a 207 KB copy of client.js in src/ and
//     `npm pack` happily included it — inflating the package by 57 KB.
//   - The package must be built from the CURRENT source, and the packaged
//     files are hashed and compared against the working tree afterwards.
//
// The recipe that works on this machine:
//   1. move the excluded files aside
//   2. cmd /c "npm pack --silent"   (npm.ps1 is blocked by PowerShell)
//   3. move them back
//   4. extract the tarball to a directory and hash the real files

const ROOT = resolve(process.cwd())
const STASH = join(tmpdir(), 'phase2-stash')

// Files that belong to the concurrent executor and are not yet reviewed.
const EXCLUDE = [
  'src/project-identity.js',
  'src/relation-store.js',
  'src/legacy-adapters.js',
  'src/loop-store.js',
  'test/acceptance-v2.test.js',
  'test/acceptance-v2-doubles.mjs',
  'test/acceptance-v2-fixtures.mjs',
  'test/project-identity.test.js',
  'test/relation-store.test.js',
  'test/legacy-adapters.test.js',
]

// Any leftover backup from an interrupted battery run.
const BACKUP_PATTERNS = ['.mut-backup.js', '.mut-backup']

function sha256(path) {
  return createHash('sha256').update(readFileSync(path)).digest('hex').toUpperCase()
}

function findBackups(dir, found = []) {
  for (const entry of readdirSync(dir)) {
    if (entry === 'node_modules' || entry === '.git') continue
    const full = join(dir, entry)
    const st = statSync(full)
    if (st.isDirectory()) findBackups(full, found)
    else if (BACKUP_PATTERNS.some(p => entry.includes(p))) found.push(full)
  }
  return found
}

// --- 0. the source must be clean of leftovers ------------------------------
const backups = findBackups(ROOT)
if (backups.length) {
  console.log('LEFTOVER BACKUP FILES FOUND — removing them before packing:')
  for (const b of backups) console.log('  ' + b)
  for (const b of backups) execFileSync('powershell', ['-NoProfile', '-Command', `Remove-Item -LiteralPath '${b}' -Force`])
} else {
  console.log('no leftover backup files in the source tree')
}

// --- 1. move the excluded files aside -------------------------------------
//
// The stash lives on a different drive from the source, so a rename would
// fail with EXDEV. Copy the file aside and delete the original; the restore
// copies it back.
//
// A file that is copied aside and NOT deleted would be packed anyway, and a
// file that is deleted and NOT restored would destroy the other executor's
// work. Both steps are therefore checked.
mkdirSync(STASH, { recursive: true })
const moved = []
for (const rel of EXCLUDE) {
  const from = join(ROOT, rel)
  if (!existsSync(from)) { console.log('skip (not present): ' + rel); continue }
  const to = join(STASH, rel.replace(/[\/\\]/g, '__'))
  copyFileSync(from, to)
  if (!existsSync(to)) { console.log('copy aside FAILED: ' + rel); process.exit(1) }
  unlinkSync(from)
  if (existsSync(from)) { console.log('could not remove from the tree: ' + rel); process.exit(1) }
  moved.push({ from, to, rel })
}
console.log(`\nmoved ${moved.length} excluded file(s) aside`)

let packed = null
try {
  // --- 2. pack -------------------------------------------------------------
  // npm.ps1 is blocked by PowerShell's execution policy, so go through cmd.
  const out = execFileSync('cmd', ['/c', 'npm', 'pack', '--silent'], { cwd: ROOT, encoding: 'utf8' })
  const name = out.split('\n').map(s => s.trim()).filter(Boolean).pop()
  packed = join(ROOT, name)
  console.log('packed: ' + name)
} finally {
  // --- 3. put them back ---------------------------------------------------
  for (const m of moved) {
    copyFileSync(m.to, m.from)
    if (!existsSync(m.from)) { console.log('RESTORE FAILED: ' + m.rel); process.exit(1) }
  }
  console.log(`restored ${moved.length} excluded file(s)`)
}

if (!packed || !existsSync(packed)) { console.log('PACK FAILED'); process.exit(1) }

// --- 4. verify the package contents against the working tree ---------------
const EXTRACT = join(tmpdir(), 'pkg-verify-' + Date.now())
mkdirSync(EXTRACT, { recursive: true })
execFileSync('tar', ['-xzf', packed, '-C', EXTRACT], { encoding: 'utf8' })

const VERIFY = [
  'src/client.js',
  'src/index.js',
  'src/core.js',
  'src/manager-store.js',
  'lib/client.js',
]
let mismatch = 0
for (const rel of VERIFY) {
  const inPkg = join(EXTRACT, 'package', rel)
  const inTree = join(ROOT, rel)
  if (!existsSync(inPkg)) { console.log('MISSING FROM PACKAGE: ' + rel); mismatch++; continue }
  const a = sha256(inPkg)
  const b = sha256(inTree)
  const ok = a === b
  if (!ok) mismatch++
  console.log(`${ok ? 'MATCH  ' : 'DIFFER '} ${rel}\n         pkg  ${a}\n         tree ${b}`)
}

// The package must not contain the excluded files, nor any backup.
console.log('')
const pkgFiles = []
function walk(dir, base = '') {
  for (const entry of readdirSync(dir)) {
    const full = join(dir, entry)
    const rel = base ? base + '/' + entry : entry
    if (statSync(full).isDirectory()) walk(full, rel)
    else pkgFiles.push(rel)
  }
}
walk(join(EXTRACT, 'package'))
const leaked = pkgFiles.filter(f => EXCLUDE.some(e => f.endsWith(e.replace(/[\/\\]/g, '/'))) || BACKUP_PATTERNS.some(p => f.includes(p)))
if (leaked.length) {
  console.log('LEAKED INTO THE PACKAGE:')
  for (const l of leaked) console.log('  ' + l)
  mismatch++
} else {
  console.log(`package contains ${pkgFiles.length} files, none excluded, no backups`)
}

console.log('')
console.log('package : ' + packed)
console.log('size    : ' + statSync(packed).size + ' B')
console.log('sha256  : ' + sha256(packed))
console.log(mismatch ? 'VERIFY FAILED: ' + mismatch + ' problem(s)' : 'VERIFY OK')
process.exit(mismatch ? 1 : 0)
