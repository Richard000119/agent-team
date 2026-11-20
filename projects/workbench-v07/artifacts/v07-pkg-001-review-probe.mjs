// V07-PKG-001 独立复审探针（只读审计）
// 复审员: V07-PKG-001-reviewer-lane3r
// 用法: 在仓库根目录执行 `node projects/workbench-v07/artifacts/v07-pkg-001-review-probe.mjs`
// 约束: 不运行仓库 scripts/build.mjs、不 pack、不 install；解包只写入 %TEMP%；仓库内只读。
// 说明: tar 解析为本探针自实现（不依赖 GNU tar），以便与作者用 `tar -tzf/-xzf` 的结果互相独立。

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { join, dirname, resolve, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import os from 'node:os'

const ROOT = process.cwd()
const TGZ_REL = 'projects/workbench-v07/artifacts/release/r3-v052/dsh-agent-team-0.5.2.tgz'
const R2_REL = 'projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz'
const SRC_REL = 'plugin/dsh-agent-team'
const TGZ = resolve(ROOT, TGZ_REL)
const R2 = resolve(ROOT, R2_REL)
const SRC = resolve(ROOT, SRC_REL)
const TMPROOT = join(os.tmpdir(), 'v07-pkg-001-review-lane3r')
const UNPACK = join(TMPROOT, 'unpack')

const FAILS = []
const NOTES = []
function say(...a) { console.log(...a) }
function ok(label, cond, detail = '') {
  if (!cond) FAILS.push(label + (detail ? ' | ' + detail : ''))
  say(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  [' + detail + ']' : ''}`)
}
function sha256(buf) { return createHash('sha256').update(buf).digest('hex').toUpperCase() }
function sha256f(p) { return sha256(readFileSync(p)) }
function b64(hashName, buf) { return createHash(hashName).update(buf).digest('base64') }

// ---------- 自实现 tar 读取 ----------
function cstr(buf, off, len) {
  let end = off
  while (end < off + len && buf[end] !== 0) end++
  return buf.toString('latin1', off, end)
}
function parseNum(buf, off, len) {
  // GNU base-256（首字节最高位为 1）或八进制
  if (buf[off] & 0x80) {
    let v = 0
    for (let i = off + 1; i < off + len; i++) v = v * 256 + buf[i]
    return v
  }
  const s = cstr(buf, off, len).trim()
  return s ? parseInt(s, 8) : 0
}
function parsePax(body) {
  const out = {}
  let i = 0
  while (i < body.length) {
    let sp = body.indexOf(0x20, i)
    if (sp < 0) break
    const len = parseInt(body.toString('latin1', i, sp), 10)
    if (!Number.isFinite(len) || len <= 0) break
    const rec = body.toString('utf8', sp + 1, i + len - 1) // 去掉尾部 \n
    const eq = rec.indexOf('=')
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1)
    i += len
  }
  return out
}
function readTar(buf) {
  const entries = []
  const headers = []
  let pos = 0
  let longName = null
  let pax = {}
  let paxGlobal = {}
  while (pos + 512 <= buf.length) {
    const h = buf.subarray(pos, pos + 512)
    if (h.every((b) => b === 0)) { headers.push({ pos, zero: true }); break }
    // 头校验和
    const stored = parseNum(h, 148, 8)
    let sum = 0
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : h[i]
    const chkOk = stored === sum
    let name = cstr(h, 0, 100)
    const prefix = cstr(h, 345, 155)
    if (prefix) name = prefix + '/' + name
    const size = parseNum(h, 124, 12)
    const type = String.fromCharCode(h[156] || 0x30)
    const mtime = parseNum(h, 136, 12)
    headers.push({ pos, zero: false, name, size, type, chkOk, stored, computed: sum })
    const dataStart = pos + 512
    const body = buf.subarray(dataStart, dataStart + size)
    if (type === 'L') { longName = cstr(body, 0, body.length) }
    else if (type === 'x') { pax = parsePax(body) }
    else if (type === 'g') { paxGlobal = parsePax(body) }
    else if (type === '0' || type === '\u0000' || type === '7') {
      const finalName = longName || paxGlobal.path || pax.path || name
      const finalSize = pax.size ? parseInt(pax.size, 10) : size
      const data = longName || pax.path ? buf.subarray(dataStart, dataStart + finalSize) : body
      entries.push({ name: finalName, size: finalSize, data, type, mtime })
      longName = null; pax = {}
    } else {
      NOTES.push(`非普通文件条目 type=${JSON.stringify(type)} name=${name}`)
      longName = null; pax = {}
    }
    pos = dataStart + Math.ceil(size / 512) * 512
  }
  return { entries, headers }
}

// ---------- 0. 环境 ----------
say('V07-PKG-001 独立复审探针（只读）')
say('reviewer : V07-PKG-001-reviewer-lane3r')
say('node     : ' + process.version)
say('cwd      : ' + ROOT)
say('tmp root : ' + TMPROOT)
say('time     : ' + new Date().toISOString())
say('')

// 清理并重建 %TEMP% 解包目录（只允许在 os.tmpdir() 下）
if (!TMPROOT.startsWith(os.tmpdir() + sep)) throw new Error('TMPROOT 不在临时目录内，拒绝操作: ' + TMPROOT)
if (existsSync(TMPROOT)) rmSync(TMPROOT, { recursive: true, force: true })
mkdirSync(UNPACK, { recursive: true })

// ---------- 1. 候选包身份 ----------
say('=== S1 候选包身份（自算，与作者清单逐项比对） ===')
const tgzBuf = readFileSync(TGZ)
const st = statSync(TGZ)
const ident = {
  size: st.size,
  sha256: sha256(tgzBuf),
  sha1: b64('sha1', tgzBuf).length ? createHash('sha1').update(tgzBuf).digest('hex').toUpperCase() : '',
  shasum: b64('sha1', tgzBuf),
  integrity: 'sha512-' + b64('sha512', tgzBuf),
  mtime: st.mtime.toISOString(),
}
const CLAIM = {
  size: 174724,
  sha256: 'D7016C067F7EF0BE0F54510E4DBECE52CB2F3D24417134F8D4A5923939A371F8',
  sha1: '07145AC95DAA908A4A0DC6A12DCA14B5473513ED',
  shasum: 'BxRayV2qkIpKDcahLcoUtUc1E+0=',
  integrity: 'sha512-frRgsDjAb50AmxcNg6pb6opMWxBmR3gjLQSSN+tc35P6KWOg4C2M3PhN5QEbJGQkiFqGFSWS5vlALU8ZR7e08A==',
}
say(`  path      : ${TGZ_REL}`)
say(`  size      : ${ident.size}   (作者 ${CLAIM.size})  ${ident.size === CLAIM.size ? 'MATCH' : 'MISMATCH'}`)
say(`  sha256    : ${ident.sha256}`)
say(`              (作者 ${CLAIM.sha256})`)
say(`  sha1      : ${ident.sha1}   ${ident.sha1 === CLAIM.sha1 ? 'MATCH' : 'MISMATCH'}`)
say(`  shasum    : ${ident.shasum}   ${ident.shasum === CLAIM.shasum ? 'MATCH' : 'MISMATCH'}`)
say(`  integrity : ${ident.integrity}   ${ident.integrity === CLAIM.integrity ? 'MATCH' : 'MISMATCH'}`)
say(`  mtime     : ${ident.mtime}`)
ok('size = 174724 B', ident.size === CLAIM.size)
ok('sha256 一致', ident.sha256 === CLAIM.sha256)
ok('sha1 一致', ident.sha1 === CLAIM.sha1)
ok('shasum(npm sha1-b64) 一致', ident.shasum === CLAIM.shasum)
ok('integrity(sha512-b64) 一致', ident.integrity === CLAIM.integrity)
say('')

// ---------- 2. 条目结构与唯一性 ----------
say('=== S2 条目结构：数量 / 前缀 / 唯一性 / 路径安全 ===')
const tar = readTar(gunzipSync(tgzBuf))
const names = tar.entries.map((e) => e.name)
const dups = names.filter((n, i) => names.indexOf(n) !== i)
say(`  条目数 = ${names.length}`)
ok('条目数 = 25', names.length === 25, String(names.length))
ok('全部以 package/ 开头', names.every((n) => n.startsWith('package/')),
  `${names.filter((n) => !n.startsWith('package/')).length} 个违规`)
ok('无重复条目', dups.length === 0, dups.join(','))
ok('无绝对路径/盘符', names.every((n) => !n.startsWith('/') && !/^[A-Za-z]:/.test(n)))
ok('无反斜杠', names.every((n) => !n.includes('\\')))
ok("无 '..' 或 '.' 段", names.every((n) => n.split('/').every((seg) => seg !== '..' && seg !== '.')))
ok("无空段 / 不以 '/' 结尾", names.every((n) => !n.includes('//') && !n.endsWith('/')))
ok('全部为普通文件（无 symlink/dir 条目）', tar.entries.every((e) => e.type === '0' || e.type === '\u0000'))
const badHdr = tar.headers.filter((h) => !h.zero && !h.chkOk)
ok('tar 头校验和全部有效', badHdr.length === 0, `${badHdr.length} 个坏头`)
const zeroBlocks = tar.headers.filter((h) => h.zero).length
say(`  结尾零块数 = ${zeroBlocks}`)
say('  条目清单（本探针自解析）:')
for (const e of tar.entries) say(`    ${String(e.size).padStart(7)}  ${e.name}`)
say('')

// ---------- 3. 解包到 %TEMP% ----------
say('=== S3 解包到独立临时目录（不写仓库） ===')
for (const e of tar.entries) {
  const target = resolve(UNPACK, ...e.name.split('/'))
  if (!target.startsWith(UNPACK + sep)) throw new Error('解包路径越界: ' + target)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, e.data)
}
const PKG = join(UNPACK, 'package')
say(`  解包目录 = ${PKG}`)
say(`  解出文件数 = ${tar.entries.length}`)
const walk = (dir, base = '') => readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(join(dir, d.name), base + d.name + '/') : [base + d.name])
const unpackedFiles = walk(PKG).sort()
say(`  磁盘递归文件数 = ${unpackedFiles.length}`)
ok('解包后磁盘文件数 = 25', unpackedFiles.length === 25, String(unpackedFiles.length))
ok('解包后相对路径与条目一致', JSON.stringify(unpackedFiles) === JSON.stringify(names.map((n) => n.slice(8)).sort()))
say('')

// ---------- 4. 逐文件 sha256 与源树比对 ----------
say('=== S4 包内 vs 源树 逐文件 sha256 ===')
let same = 0
const mismatch = []
const rows = []
for (const rel of unpackedFiles) {
  const p = join(PKG, ...rel.split('/'))
  const s = join(SRC, ...rel.split('/'))
  const hp = sha256f(p)
  const exists = existsSync(s)
  const hs = exists ? sha256f(s) : '(缺失)'
  const eq = exists && hp === hs
  if (eq) same++
  else mismatch.push(rel)
  const sizeOk = exists && statSync(p).size === statSync(s).size
  rows.push({ rel, hp, hs, eq, sizeOk, size: statSync(p).size })
}
rows.sort((a, b) => a.rel.localeCompare(b.rel))
for (const r of rows) {
  say(`  ${r.eq && r.sizeOk ? 'OK  ' : 'DIFF'}  ${r.rel.padEnd(34)} ${r.size.toString().padStart(7)}  ${r.hp}`)
  if (!r.eq || !r.sizeOk) say(`        src=${r.hs} sizeOk=${r.sizeOk}`)
}
say(`  合计: 包内文件 ${rows.length} 个；一致 ${same} 个；不一致/缺失 ${mismatch.length} 个 -> ${same}/${rows.length}`)
ok('25/25 逐文件 sha256 与源树一致', same === rows.length && rows.length === 25)
for (const must of ['src/command-outcome.js', 'src/evidence-index.js', 'lib/client.js', 'src/index.js', 'package.json']) {
  ok(`包内存在且一致: ${must}`, rows.some((r) => r.rel === must && r.eq && r.sizeOk))
}
say('')

// ---------- 5. 排除项 ----------
say('=== S5 排除项逐项计数（违规必须 0） ===')
const EXCL = [
  ['test/', /(^|\/)test\//],
  ['node_modules/', /(^|\/)node_modules\//],
  ['projects/', /(^|\/)projects\//],
  ['reports/', /(^|\/)reports\//],
  ['artifacts/', /(^|\/)artifacts\//],
  ['*.mjs', /\.mjs$/],
  ['__pycache__/', /__pycache__/],
  ['*.pyc', /\.pyc$/],
  ['*.tgz', /\.tgz$/],
]
// 源树中这些类别确实存在多少（证明该检查不是空转）
const srcAll = walk(SRC)
const srcCount = (re) => srcAll.filter((f) => re.test(f)).length
let totalViol = 0
for (const [label, re] of EXCL) {
  const hit = names.filter((n) => re.test(n))
  totalViol += hit.length
  say(`  ${label.padEnd(16)} 命中 ${hit.length} 个   （源树同类 ${srcCount(re)} 个）${hit.length ? '  <= 违规 ' + hit.join(',') : ''}`)
}
say(`  排除项违规合计 = ${totalViol}`)
ok('排除项违规合计 = 0', totalViol === 0, String(totalViol))
ok('源树确实含 test/ 与 *.mjs（检查非空转）', srcCount(/(^|\/)test\//) > 0 && srcCount(/\.mjs$/) > 0,
  `test=${srcCount(/(^|\/)test\//)} mjs=${srcCount(/\.mjs$/)} pyc=${srcCount(/\.pyc$/)} tgz=${srcCount(/\.tgz$/)}`)
say('')

// ---------- 6. 版本号一致性 ----------
say('=== S6 版本号字面量（包内 + 源树 + 全仓版本提及扫描） ===')
const pkgJsonPkg = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'))
const pkgJsonSrc = JSON.parse(readFileSync(join(SRC, 'package.json'), 'utf8'))
const idxPkg = readFileSync(join(PKG, 'src', 'index.js'), 'utf8')
const idxSrc = readFileSync(join(SRC, 'src', 'index.js'), 'utf8')
const mPkg = idxPkg.match(/const version\s*=\s*'([^']+)'/)
const mSrc = idxSrc.match(/const version\s*=\s*'([^']+)'/)
say(`  包内 package.json version = ${pkgJsonPkg.version}`)
say(`  包内 src/index.js version  = ${mPkg ? mPkg[1] : '(未找到)'}`)
say(`  源树 package.json version = ${pkgJsonSrc.version}`)
say(`  源树 src/index.js version  = ${mSrc ? mSrc[1] : '(未找到)'}`)
ok('包内 package.json = 0.5.2', pkgJsonPkg.version === '0.5.2', pkgJsonPkg.version)
ok('包内 src/index.js = 0.5.2', !!mPkg && mPkg[1] === '0.5.2')
ok('源树 package.json = 0.5.2', pkgJsonSrc.version === '0.5.2', pkgJsonSrc.version)
ok('源树 src/index.js = 0.5.2', !!mSrc && mSrc[1] === '0.5.2')
ok('包内与源树 src/index.js 逐字节一致', sha256f(join(PKG, 'src', 'index.js')) === sha256f(join(SRC, 'src', 'index.js')))
// 包内其它文本文件里残留的 0.5.x 提及（信息项）
const TEXT_EXT = /\.(js|py|json|yml|md)$/i
say('  包内文本文件中出现 0.5.x 的行（含 README 等，供判断文案一致性）:')
let versionMentions = 0
for (const rel of unpackedFiles) {
  if (!TEXT_EXT.test(rel) && !/^LICENSE$/.test(rel)) continue
  const lines = readFileSync(join(PKG, ...rel.split('/')), 'utf8').split(/\r?\n/)
  lines.forEach((line, i) => {
    if (/0\.5\.[0-9]/.test(line)) { versionMentions++; say(`    ${rel}:${i + 1}: ${line.trim()}`) }
  })
}
say(`  合计 0.5.x 提及行数 = ${versionMentions}`)
say('')

// ---------- 7. 构建可重建（内存重算，不运行 build.mjs） ----------
say('=== S7 lib/client.js 逐字节可重建（按 scripts/build.mjs 的同一变换，内存重算） ===')
const clientSrc = readFileSync(join(SRC, 'src', 'client.js'), 'utf8')
const expected = `window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n` +
  clientSrc.replace('export function buildClient', 'function buildClient') +
  `\nreturn buildClient(require('react'))\n}})\n`
const expectedBuf = Buffer.from(expected, 'utf8')
const diskLibBuf = readFileSync(join(SRC, 'lib', 'client.js'))
const pkgLibBuf = readFileSync(join(PKG, 'lib', 'client.js'))
say(`  src/client.js             sha256=${sha256f(join(SRC, 'src', 'client.js'))} bytes=${statSync(join(SRC, 'src', 'client.js')).size}`)
say(`  recomputed expected       sha256=${sha256(expectedBuf)} bytes=${expectedBuf.length}`)
say(`  disk lib/client.js        sha256=${sha256(diskLibBuf)} bytes=${diskLibBuf.length}`)
say(`  package lib/client.js     sha256=${sha256(pkgLibBuf)} bytes=${pkgLibBuf.length}`)
say(`  byte-identical(expected, disk lib/client.js)   = ${expectedBuf.equals(diskLibBuf)}`)
say(`  byte-identical(expected, package lib/client.js)= ${expectedBuf.equals(pkgLibBuf)}`)
ok('内存重算 == 工作树 lib/client.js（逐字节）', expectedBuf.equals(diskLibBuf))
ok('内存重算 == 包内 lib/client.js（逐字节）', expectedBuf.equals(pkgLibBuf))
ok('lib/client.js sha256 = 93764DFF…5622C（CMD-002 确认值）',
  sha256(diskLibBuf) === '93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C', sha256(diskLibBuf))
say('')

// ---------- 8. 与 r2 候选的差集 ----------
say('=== S8 与 r2 候选（150043 B）的清单差集 ===')
const r2Buf = readFileSync(R2)
const r2st = statSync(R2)
say(`  r2 path    : ${R2_REL}`)
say(`  r2 size    : ${r2st.size}   sha256=${sha256(r2Buf)}   mtime=${r2st.mtime.toISOString()}`)
ok('r2 size 仍为 150043 B（未被覆盖）', r2st.size === 150043, String(r2st.size))
ok('r2 sha256 仍为 7BA63D57…7BC4（未被覆盖）', sha256(r2Buf) === '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4')
const r2tar = readTar(gunzipSync(r2Buf))
const r2map = new Map(r2tar.entries.map((e) => [e.name.slice(8), sha256(e.data)]))
const newmap = new Map(tar.entries.map((e) => [e.name.slice(8), sha256(e.data)]))
say(`  条目数: r2=${r2map.size}  0.5.2=${newmap.size}`)
const added = [...newmap.keys()].filter((k) => !r2map.has(k))
const removed = [...r2map.keys()].filter((k) => !newmap.has(k))
const modified = [...newmap.keys()].filter((k) => r2map.has(k) && r2map.get(k) !== newmap.get(k))
const sameNames = [...newmap.keys()].filter((k) => r2map.has(k) && r2map.get(k) === newmap.get(k))
say(`  [新增] ${added.length}: ${added.join(', ') || '-'}`)
say(`  [删除] ${removed.length}: ${removed.join(', ') || '-'}`)
say(`  [修改] ${modified.length}:`)
for (const k of modified) say(`    ~ ${k}  old=${r2map.get(k)}  new=${newmap.get(k)}`)
say(`  [未变] ${sameNames.length}`)
say(`  校验: added+removed+modified+unchanged = ${added.length + removed.length + modified.length + sameNames.length} (新版 ${newmap.size})`)
const r2Names = new Set([...r2map.keys()])
ok('r2 不含 src/command-outcome.js', !r2Names.has('src/command-outcome.js'))
ok('r2 不含 src/evidence-index.js', !r2Names.has('src/evidence-index.js'))
ok('0.5.2 含这两个文件', newmap.has('src/command-outcome.js') && newmap.has('src/evidence-index.js'))
ok('差集计数 = 新增2/删除0/修改6/未变17',
  added.length === 2 && removed.length === 0 && modified.length === 6 && sameNames.length === 17,
  `added=${added.length} removed=${removed.length} modified=${modified.length} same=${sameNames.length}`)
saveLists() // 供报告引用
function saveLists() {
  writeFileSync(join(TMPROOT, 'diff-lists.txt'),
    `added=${JSON.stringify(added)}\nremoved=${JSON.stringify(removed)}\nmodified=${JSON.stringify(modified)}\nsame=${JSON.stringify(sameNames)}\n`)
}
say('')

// ---------- 9. 语法自检（node --check，对 %TEMP% 副本） ----------
say('=== S9 node --check（对 %TEMP% 解包副本，不动工作树） ===')
const jsFiles = unpackedFiles.filter((f) => f.endsWith('.js'))
let pass = 0
const fails = []
for (const rel of jsFiles) {
  const r = spawnSync(process.execPath, ['--check', rel], { cwd: PKG, encoding: 'utf8' })
  if (r.status === 0 && !r.stderr.trim()) { pass++; say(`  PASS  ${rel}`) }
  else { fails.push(rel); say(`  FAIL  ${rel}\n        ${r.stderr.trim().split('\n')[0]}`) }
}
say(`  node --check 统计: pass=${pass} fail=${fails.length} total=${jsFiles.length}`)
ok('18 个 .js 全部 --check 通过', jsFiles.length === 18 && fails.length === 0, `total=${jsFiles.length}`)
say('')

// ---------- 10. files 白名单 vs 实际入包集合 ----------
say('=== S10 package.json files 白名单 vs 实际入包集合 ===')
function expand(pattern) {
  const dir = pattern.includes('/') ? pattern.slice(0, pattern.lastIndexOf('/')) : ''
  const base = pattern.slice(pattern.lastIndexOf('/') + 1)
  const abs = join(SRC, ...dir.split('/').filter(Boolean))
  if (!base.includes('*')) return existsSync(abs) ? [join(abs, base)] : []
  const re = new RegExp('^' + base.replace(/[.+^${}()|[\]\\]/g, '\\$&').replace(/\*/g, '[^/]*') + '$')
  return existsSync(abs) ? readdirSync(abs).filter((f) => re.test(f) && statSync(join(abs, f)).isFile()).map((f) => join(abs, f)) : []
}
const whitelist = new Set()
for (const pattern of pkgJsonSrc.files) for (const p of expand(pattern)) whitelist.add(p.slice(SRC.length + 1).split(sep).join('/'))
whitelist.add('package.json')
const wl = [...whitelist].sort()
const actual = unpackedFiles.slice().sort()
say(`  files 白名单展开后 = ${wl.length} 个`)
say(`  实际入包          = ${actual.length} 个`)
say(`  白名单有而包内无  = ${JSON.stringify(wl.filter((x) => !actual.includes(x)))}`)
say(`  包内有而白名单无  = ${JSON.stringify(actual.filter((x) => !wl.includes(x)))}`)
ok('白名单展开集合 == 实际入包集合', JSON.stringify(wl) === JSON.stringify(actual))
ok('scripts/build.mjs 未入包（files 白名单不含 scripts/）', !actual.includes('scripts/build.mjs'))
say('')

// ---------- 11. 源树关键事实（供安装前条件判断） ----------
say('=== S11 安装前条件所依赖的事实核对 ===')
const clientJsSrc = readFileSync(join(SRC, 'src', 'client.js'), 'utf8')
void clientJsSrc
const lockNames = ['package-lock.json', 'pnpm-lock.yaml', 'yarn.lock', 'npm-shrinkwrap.json']
const lockPresent = lockNames.filter((n) => existsSync(join(SRC, n)))
say(`  plugin/dsh-agent-team 下的 lock 文件: ${lockPresent.length ? lockPresent.join(',') : '(无)'}`)
const npmignore = existsSync(join(SRC, '.npmignore'))
const gitignoreLocal = existsSync(join(SRC, '.gitignore'))
say(`  .npmignore: ${npmignore}   .gitignore(插件目录内): ${gitignoreLocal}`)
const oldPkg = 'plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz'
say(`  插件目录旧包 ${oldPkg}: exists=${existsSync(join(ROOT, oldPkg))} size=${existsSync(join(ROOT, oldPkg)) ? statSync(join(ROOT, oldPkg)).size : '-'}`)
say(`  r3 目录内是否发现包外内容: ${readdirSync(join(ROOT, 'projects/workbench-v07/artifacts/release/r3-v052')).join(' | ')}`)
say('')

// ---------- 汇总 ----------
say('=== 汇总 ===')
say(`  检查项失败数 = ${FAILS.length}`)
for (const f of FAILS) say(`  FAIL: ${f}`)
for (const n of NOTES) say(`  NOTE: ${n}`)
say(`  VERDICT: ${FAILS.length === 0 ? 'ALL-PASS' : 'HAS-FAILURES'}`)
process.exitCode = FAILS.length === 0 ? 0 : 1
