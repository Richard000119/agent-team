// V07-PKG-002 窄幅独立复审探针（只读审计）
// 复审员: V07-PKG-002-reviewer-lane3r
// 用法: 在仓库根目录执行 `node projects/workbench-v07/artifacts/v07-pkg-002-review-probe.mjs`
// 约束: 不运行仓库 scripts/build.mjs、不 pack、不 install；解包只写 %TEMP%；仓库内只读。
// 范围: 只核 ①新包身份 ②解包 25/25 ③与 r3-v052 / r2 的差集 ④README 事实 ⑤清单 §7 订正
//       ⑥证据是否 append-only ⑦测试 ⑧边界。tar 解析为自实现，与 GNU tar 独立。

import { readFileSync, writeFileSync, mkdirSync, readdirSync, rmSync, existsSync, statSync } from 'node:fs'
import { createHash } from 'node:crypto'
import { spawnSync } from 'node:child_process'
import { join, dirname, resolve, sep } from 'node:path'
import { gunzipSync } from 'node:zlib'
import os from 'node:os'

const ROOT = process.cwd()
const NEW_REL = 'projects/workbench-v07/artifacts/release/r3-v052b/dsh-agent-team-0.5.2.tgz'
const OLD_REL = 'projects/workbench-v07/artifacts/release/r3-v052/dsh-agent-team-0.5.2.tgz'
const R2_REL = 'projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz'
const SRC_REL = 'plugin/dsh-agent-team'
const NEW = resolve(ROOT, NEW_REL)
const OLD = resolve(ROOT, OLD_REL)
const R2 = resolve(ROOT, R2_REL)
const SRC = resolve(ROOT, SRC_REL)
const TMPROOT = join(os.tmpdir(), 'v07-pkg-002-review-lane3r')
const UNPACK = join(TMPROOT, 'unpack')
const PROF = 'C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\harness\\profiles\\web'

const FAILS = []
const NOTES = []
const say = (...a) => console.log(...a)
function ok(label, cond, detail = '') {
  if (!cond) FAILS.push(label + (detail ? ' | ' + detail : ''))
  say(`  ${cond ? 'PASS' : 'FAIL'}  ${label}${detail ? '  [' + detail + ']' : ''}`)
}
const sha256 = (b) => createHash('sha256').update(b).digest('hex').toUpperCase()
const sha256f = (p) => sha256(readFileSync(p))
const b64 = (a, b) => createHash(a).update(b).digest('base64')

function cstr(buf, off, len) { let e = off; while (e < off + len && buf[e] !== 0) e++; return buf.toString('latin1', off, e) }
function parseNum(buf, off, len) {
  if (buf[off] & 0x80) { let v = 0; for (let i = off + 1; i < off + len; i++) v = v * 256 + buf[i]; return v }
  const s = cstr(buf, off, len).trim(); return s ? parseInt(s, 8) : 0
}
function parsePax(body) {
  const out = {}; let i = 0
  while (i < body.length) {
    const sp = body.indexOf(0x20, i); if (sp < 0) break
    const len = parseInt(body.toString('latin1', i, sp), 10); if (!Number.isFinite(len) || len <= 0) break
    const rec = body.toString('utf8', sp + 1, i + len - 1); const eq = rec.indexOf('=')
    if (eq > 0) out[rec.slice(0, eq)] = rec.slice(eq + 1)
    i += len
  }
  return out
}
function readTar(buf) {
  const entries = []; const headers = []
  let pos = 0, longName = null, pax = {}, paxG = {}
  while (pos + 512 <= buf.length) {
    const h = buf.subarray(pos, pos + 512)
    if (h.every((b) => b === 0)) { headers.push({ zero: true }); break }
    const stored = parseNum(h, 148, 8)
    let sum = 0
    for (let i = 0; i < 512; i++) sum += i >= 148 && i < 156 ? 0x20 : h[i]
    let name = cstr(h, 0, 100); const prefix = cstr(h, 345, 155); if (prefix) name = prefix + '/' + name
    const size = parseNum(h, 124, 12); const type = String.fromCharCode(h[156] || 0x30)
    headers.push({ zero: false, name, size, type, chkOk: stored === sum })
    const ds = pos + 512; const body = buf.subarray(ds, ds + size)
    if (type === 'L') longName = cstr(body, 0, body.length)
    else if (type === 'x') pax = parsePax(body)
    else if (type === 'g') paxG = parsePax(body)
    else if (type === '0' || type === '\u0000' || type === '7') {
      const finalName = longName || paxG.path || pax.path || name
      const finalSize = pax.size ? parseInt(pax.size, 10) : size
      entries.push({ name: finalName, size: finalSize, data: (longName || pax.path) ? buf.subarray(ds, ds + finalSize) : body, type })
      longName = null; pax = {}
    } else { NOTES.push('非普通文件: ' + type); longName = null; pax = {} }
    pos = ds + Math.ceil(size / 512) * 512
  }
  return { entries, headers }
}
const mapOf = (tar) => new Map(tar.entries.map((e) => [e.name.slice('package/'.length), sha256(e.data)]))
const walk = (dir, base = '') => readdirSync(dir, { withFileTypes: true }).flatMap((d) =>
  d.isDirectory() ? walk(join(dir, d.name), base + d.name + '/') : [base + d.name])

// ---------- 0 ----------
say('V07-PKG-002 窄幅独立复审探针（只读）')
say('reviewer : V07-PKG-002-reviewer-lane3r')
say('node     : ' + process.version)
say('cwd      : ' + ROOT)
say('tmp root : ' + TMPROOT)
say('time     : ' + new Date().toISOString())
say('')
if (!TMPROOT.startsWith(os.tmpdir() + sep)) throw new Error('TMPROOT 越界: ' + TMPROOT)
if (existsSync(TMPROOT)) rmSync(TMPROOT, { recursive: true, force: true })
mkdirSync(UNPACK, { recursive: true })

// ---------- 1 新包身份 ----------
say('=== S1 新包身份（自算 vs 作者清单） ===')
const newBuf = readFileSync(NEW); const nst = statSync(NEW)
const id = {
  size: nst.size, sha256: sha256(newBuf),
  sha1: createHash('sha1').update(newBuf).digest('hex').toUpperCase(),
  shasum: b64('sha1', newBuf),
  integrity: 'sha512-' + b64('sha512', newBuf),
  mtime: nst.mtime.toISOString(),
}
const CLAIM = {
  size: 174805,
  sha256: 'D01237BF972A932E1E153FF14F273E5D4A8488E714734295AB226AD053254934',
  sha1: '65DB81311F64667E6A62B3BEE37E6EEBD9F74D3A',
  shasum: 'ZduBMR9kZn5qYrO+435u69n3TTo=',
  integrity: 'sha512-zCr530ClyM5BR4Q6HJ7pC1ttHrnNR5FmgM2BIyqO7cb6cz/idI+ByNSTCtCQAVzkzX91nbwyutrrn5zrwiq7fw==',
}
say(`  path      : ${NEW_REL}`)
say(`  size      : ${id.size}  (作者 ${CLAIM.size})`)
say(`  sha256    : ${id.sha256}`)
say(`  sha1      : ${id.sha1}`)
say(`  shasum    : ${id.shasum}`)
say(`  integrity : ${id.integrity}`)
say(`  mtime     : ${id.mtime}`)
ok('size = 174805', id.size === CLAIM.size, String(id.size))
ok('sha256 一致', id.sha256 === CLAIM.sha256)
ok('sha1 一致', id.sha1 === CLAIM.sha1)
ok('shasum 一致', id.shasum === CLAIM.shasum)
ok('integrity 一致', id.integrity === CLAIM.integrity)
say('')

// ---------- 2 条目结构 ----------
say('=== S2 条目结构 ===')
const newTar = readTar(gunzipSync(newBuf))
const names = newTar.entries.map((e) => e.name)
const dups = names.filter((n, i) => names.indexOf(n) !== i)
say(`  条目数 = ${names.length}`)
ok('条目数 = 25', names.length === 25, String(names.length))
ok('全部 package/ 开头', names.every((n) => n.startsWith('package/')))
ok('无重复', dups.length === 0, dups.join(','))
ok('无绝对路径/盘符', names.every((n) => !n.startsWith('/') && !/^[A-Za-z]:/.test(n)))
ok('无反斜杠', names.every((n) => !n.includes('\\')))
ok("无 '..'/'.' 段", names.every((n) => n.split('/').every((s) => s !== '..' && s !== '.')))
ok('全为普通文件', newTar.entries.every((e) => e.type === '0' || e.type === '\u0000'))
ok('tar 头校验和全有效', newTar.headers.every((h) => h.zero || h.chkOk))
say(`  GNU tar 条目数 = ${spawnSync('tar', ['-tzf', NEW], { encoding: 'utf8' }).stdout.trim().split(/\r?\n/).length}`)
say('')

// ---------- 3 解包 + 25/25 ----------
say('=== S3 %TEMP% 解包 + 逐文件 sha256 vs 源树 ===')
for (const e of newTar.entries) {
  const target = resolve(UNPACK, ...e.name.split('/'))
  if (!target.startsWith(UNPACK + sep)) throw new Error('越界: ' + target)
  mkdirSync(dirname(target), { recursive: true })
  writeFileSync(target, e.data)
}
const PKG = join(UNPACK, 'package')
const files = walk(PKG).sort()
say(`  解出文件数 = ${files.length}`)
let same = 0; const bad = []
const rows = files.map((rel) => {
  const hp = sha256f(join(PKG, ...rel.split('/')))
  const sp = join(SRC, ...rel.split('/'))
  const hs = existsSync(sp) ? sha256f(sp) : '(缺失)'
  const eq = existsSync(sp) && hp === hs && statSync(join(PKG, ...rel.split('/'))).size === statSync(sp).size
  if (eq) same++; else bad.push(rel)
  return { rel, hp, hs, eq, size: statSync(join(PKG, ...rel.split('/'))).size }
}).sort((a, b) => a.rel.localeCompare(b.rel))
for (const r of rows) {
  say(`  ${r.eq ? 'OK  ' : 'DIFF'}  ${r.rel.padEnd(34)} ${String(r.size).padStart(7)}  ${r.hp}`)
  if (!r.eq) say(`        src=${r.hs}`)
}
say(`  合计: ${files.length} 个；一致 ${same}；不一致/缺失 ${bad.length} -> ${same}/${files.length}`)
ok('25/25 逐文件 sha256 一致', same === 25 && files.length === 25, `${same}/${files.length}`)
const must = {
  'src/command-outcome.js': 'A9CDC6714441CD81A2F7220FD5E54C501F3580BE93AC5A8663B36EDB9BCFFA7B',
  'src/evidence-index.js': 'F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A',
  'lib/client.js': '93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C',
  'README.md': 'C2DA4D5A67FBDA12A375F96728570BF5B2420F2B01AFDAA695B017CC10E91AE2',
}
for (const [f, h] of Object.entries(must)) {
  const r = rows.find((x) => x.rel === f)
  ok(`包内 ${f} = 期望 sha256`, !!r && r.hp === h && r.eq, r ? r.hp.slice(0, 16) + '…' : 'missing')
}
say('')

// ---------- 4 与 r3-v052 差集 ----------
say('=== S4 r3-v052 vs r3-v052b 差集（自己解两包比清单+sha256） ===')
const oldBuf = readFileSync(OLD)
say(`  r3-v052  size=${statSync(OLD).size}  sha256=${sha256(oldBuf)}  mtime=${statSync(OLD).mtime.toISOString()}`)
ok('r3-v052 仍是 174724 B / D7016C06…71F8（未被覆盖）',
  statSync(OLD).size === 174724 && sha256(oldBuf) === 'D7016C067F7EF0BE0F54510E4DBECE52CB2F3D24417134F8D4A5923939A371F8')
const oldMap = mapOf(readTar(gunzipSync(oldBuf)))
const newMap = mapOf(newTar)
const added = [...newMap.keys()].filter((k) => !oldMap.has(k))
const removed = [...oldMap.keys()].filter((k) => !newMap.has(k))
const modified = [...newMap.keys()].filter((k) => oldMap.has(k) && oldMap.get(k) !== newMap.get(k))
const unchanged = [...newMap.keys()].filter((k) => oldMap.has(k) && oldMap.get(k) === newMap.get(k))
say(`  条目: r3-v052=${oldMap.size}  r3-v052b=${newMap.size}`)
say(`  [新增] ${added.length}: ${added.join(', ') || '-'}`)
say(`  [删除] ${removed.length}: ${removed.join(', ') || '-'}`)
say(`  [修改] ${modified.length}:`)
for (const k of modified) say(`    ~ ${k}  old=${oldMap.get(k)}  new=${newMap.get(k)}`)
say(`  [未变] ${unchanged.length}`)
ok('差集 = 新增0 / 删除0 / 修改1 / 未变24', added.length === 0 && removed.length === 0 && modified.length === 1 && unchanged.length === 24,
  `${added.length}/${removed.length}/${modified.length}/${unchanged.length}`)
ok('唯一不同文件 = README.md', modified.length === 1 && modified[0] === 'README.md')
say('')

// ---------- 5 与 r2 差集 ----------
say('=== S5 r2 vs r3-v052b 差集（复核清单 §5 的 2/0/7/16） ===')
const r2Buf = readFileSync(R2)
say(`  r2 size=${statSync(R2).size}  sha256=${sha256(r2Buf)}`)
ok('r2 仍 150043 B / 7BA63D57…7BC4', statSync(R2).size === 150043 &&
  sha256(r2Buf) === '7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4')
const r2Map = mapOf(readTar(gunzipSync(r2Buf)))
const r2Add = [...newMap.keys()].filter((k) => !r2Map.has(k))
const r2Del = [...r2Map.keys()].filter((k) => !newMap.has(k))
const r2Mod = [...newMap.keys()].filter((k) => r2Map.has(k) && r2Map.get(k) !== newMap.get(k))
const r2Same = [...newMap.keys()].filter((k) => r2Map.has(k) && r2Map.get(k) === newMap.get(k))
say(`  [新增] ${r2Add.length}: ${r2Add.join(', ')}`)
say(`  [删除] ${r2Del.length}`)
say(`  [修改] ${r2Mod.length}: ${r2Mod.join(', ')}`)
say(`  [未变] ${r2Same.length}`)
ok('r2 差集 = 2/0/7/16', r2Add.length === 2 && r2Del.length === 0 && r2Mod.length === 7 && r2Same.length === 16,
  `${r2Add.length}/${r2Del.length}/${r2Mod.length}/${r2Same.length}`)
ok('r2 无 command-outcome.js / evidence-index.js',
  !r2Map.has('src/command-outcome.js') && !r2Map.has('src/evidence-index.js'))
say('')

// ---------- 6 README 事实 ----------
say('=== S6 包内 README 事实性 ===')
const readmePkg = readFileSync(join(PKG, 'README.md'), 'utf8')
const readmeSrc = readFileSync(join(SRC, 'README.md'), 'utf8')
const pkgJson = JSON.parse(readFileSync(join(PKG, 'package.json'), 'utf8'))
const idx = readFileSync(join(PKG, 'src', 'index.js'), 'utf8')
const mVer = idx.match(/const version\s*=\s*'([^']+)'/)
const mApply = /export function apply\(ctx, config\) \{[\s\S]*?const version\s*=\s*'([^']+)'/.test(idx)
const c051 = (readmePkg.match(/0\.5\.1/g) || []).length
const c052 = (readmePkg.match(/0\.5\.2/g) || []).length
const srcJsInPkg = files.filter((f) => /^src\/[^/]+\.js$/.test(f)).length
const srcJsOnDisk = readdirSync(join(SRC, 'src')).filter((f) => f.endsWith('.js') && statSync(join(SRC, 'src', f)).isFile()).length
const readmeCountMatch = readmePkg.match(/`src\/\*\.js`（(\d+) 个）/)
say(`  包内 README 0.5.1 出现 ${c051} 处；0.5.2 出现 ${c052} 处`)
say(`  包内 src/*.js 实际 = ${srcJsInPkg} 个；源树 = ${srcJsOnDisk} 个；README 声明 = ${readmeCountMatch ? readmeCountMatch[1] : '(未匹配)'} 个`)
say(`  package.json version = ${pkgJson.version}；src/index.js version = ${mVer ? mVer[1] : '(未找到)'}；version 常量位于 apply() 内 = ${mApply}`)
say(`  包内 README sha256 = ${sha256f(join(PKG, 'README.md'))}`)
say(`  包内 README 与源树逐字节一致 = ${readmePkg === readmeSrc}`)
ok('包内 README 中 0.5.1 = 0 处', c051 === 0, String(c051))
ok('README 声明 src/*.js 数 = 包内实际数 = 17', !!readmeCountMatch && Number(readmeCountMatch[1]) === srcJsInPkg && srcJsInPkg === 17,
  `decl=${readmeCountMatch ? readmeCountMatch[1] : '-'} actual=${srcJsInPkg} disk=${srcJsOnDisk}`)
ok('版本说法成立：package.json 与 src/index.js 均 0.5.2 且常量在 apply() 内',
  pkgJson.version === '0.5.2' && mVer && mVer[1] === '0.5.2' && mApply)
ok('包内 README 与源树逐字节一致（C2DA4D5A…91AE2）',
  sha256f(join(PKG, 'README.md')) === 'C2DA4D5A67FBDA12A375F96728570BF5B2420F2B01AFDAA695B017CC10E91AE2')
say('')

// ---------- 7 lib/client.js 与构建 ----------
say('=== S7 lib/client.js 与构建可重建（不运行仓库 build） ===')
const clientSrc = readFileSync(join(SRC, 'src', 'client.js'), 'utf8')
const expected = Buffer.from(`window.__ModuleLoader__.load({id:'dsh-agent-team',factory:(require)=>{\n` +
  clientSrc.replace('export function buildClient', 'function buildClient') +
  `\nreturn buildClient(require('react'))\n}})\n`, 'utf8')
const diskLib = readFileSync(join(SRC, 'lib', 'client.js'))
const pkgLib = readFileSync(join(PKG, 'lib', 'client.js'))
say(`  disk lib/client.js    sha256=${sha256(diskLib)} bytes=${diskLib.length} mtime=${statSync(join(SRC, 'lib', 'client.js')).mtime.toISOString()}`)
say(`  package lib/client.js sha256=${sha256(pkgLib)} bytes=${pkgLib.length}`)
say(`  recomputed expected   sha256=${sha256(expected)} bytes=${expected.length}`)
ok('lib/client.js 仍 93764DFF…5622C', sha256(diskLib) === '93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C')
ok('内存重算 == 工作树 lib/client.js', expected.equals(diskLib))
ok('内存重算 == 包内 lib/client.js', expected.equals(pkgLib))
say('')

// ---------- 8 排除项 ----------
say('=== S8 排除项（新包） ===')
const EXCL = [['test/', /(^|\/)test\//], ['node_modules/', /(^|\/)node_modules\//], ['projects/', /(^|\/)projects\//],
  ['reports/', /(^|\/)reports\//], ['artifacts/', /(^|\/)artifacts\//], ['*.mjs', /\.mjs$/],
  ['__pycache__/', /__pycache__/], ['*.pyc', /\.pyc$/], ['*.tgz', /\.tgz$/]]
let viol = 0
for (const [l, re] of EXCL) {
  const hit = names.filter((n) => re.test(n)); viol += hit.length
  say(`  ${l.padEnd(16)} 命中 ${hit.length}`)
}
say(`  合计违规 = ${viol}`)
ok('排除项违规合计 = 0', viol === 0, String(viol))
say('')

// ---------- 9 node --check ----------
say('=== S9 node --check（%TEMP% 副本） ===')
const js = files.filter((f) => f.endsWith('.js'))
let pass = 0; const jf = []
for (const rel of js) {
  const r = spawnSync(process.execPath, ['--check', rel], { cwd: PKG, encoding: 'utf8' })
  if (r.status === 0 && !r.stderr.trim()) pass++; else jf.push(rel)
}
say(`  pass=${pass} fail=${jf.length} total=${js.length}`)
ok('18 个 .js 全部通过', js.length === 18 && jf.length === 0, `total=${js.length}`)
say('')

// ---------- 10 证据诚信 ----------
say('=== S10 证据诚信：历史是否 append-only ===')
const evPath = join(ROOT, 'projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt')
const evNow = readFileSync(evPath)
const gitShow = spawnSync('git', ['show', '480bdbb:projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt'], { maxBuffer: 64 * 1024 * 1024 })
ok('git show 旧证据成功', gitShow.status === 0)
const evOld = gitShow.stdout
say(`  HEAD(480bdbb) 证据 = ${evOld.length} B；当前 = ${evNow.length} B；净增 = ${evNow.length - evOld.length} B`)
const prefix = evNow.subarray(0, evOld.length).equals(evOld)
say(`  当前内容以 HEAD 旧字节为前缀（append-only，历史未被改写）= ${prefix}`)
ok('证据历史 append-only（旧 28144 B 逐字节未改）', prefix && evOld.length === 28144)
const tail = evNow.subarray(evOld.length).toString('utf8') // 必须按字节切，不能按字符串下标
for (const marker of ['V2-0 作废公告', '[作废-1]', '[作废-2]', '[作废-3]', 'V2-1', 'V2-2-PACK', 'V2-5', 'V2-7', 'V2-9', 'V2-10', 'V2-11', 'V2-12', 'V2-15']) {
  ok(`追加段含标记 ${marker}`, tail.includes(marker))
}
say(`  追加段字节 = ${Buffer.byteLength(tail, 'utf8')}；是否含『一行未改』声明 = ${/未修改任何历史输出行|不手改/.test(tail)}`)
say('')

// ---------- 11 清单 §7 订正落实 ----------
say('=== S11 清单 §7 订正是否真落实 ===')
const ck = readFileSync(join(ROOT, 'projects/workbench-v07/artifacts/V07-PKG-001-release-checklist.md'), 'utf8')
function has(label, test, detail = '') {
  const cond = test instanceof RegExp ? test.test(ck) : (typeof test === 'boolean' ? test : !!test)
  ok(label, cond, detail)
}
has('§7.1 判据 = 逐文件 sha256 25/25', /25 个文件.*逐个算 sha256.*必须 \*\*25\/25 一致\*\*/s)
has('§7.1 禁 version / 宿主 application 状态', /不得用 `version` 字段、也不得用宿主 application\/界面状态/)
has('§7.1 写明 r2 与 r3-v052 都不能沿用', /r2 的核验结论不得沿用到 0\.5\.2/ && /`r3-v052`（174724 B）的结论也不能直接沿用/)
has('§7.2 指明危险路径 = plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz', /plugin\/dsh-agent-team\/dsh-agent-team-0\.5\.1\.tgz/)
has('§7.2 给出 lockfile integrity 串', /sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==/)
has('§7.2 写 r2 路径 0 命中', /r2-readme-repack`? 路径在 .*各 0 处命中/)
has('§7.2 明确 r2 不在任何 lockfile', /r2 不在任何 lockfile/)
const b6 = ['node_modules/dsh-agent-team', 'profiles/web/package.json', 'pnpm-lock.yaml', 'cordis.patch.yml', 'desktop-storage.json', 'dsh-agent-team-0.5.1.tgz']
for (const k of b6) has(`§7.3 备份项含 ${k}`, ck.includes(k))
has('§7.3 六项（表格 6 行）', /\|\s*6\s*\|/.test(ck))
has('§7.3 写明只还原 node_modules 不算回退', /只还原 `node_modules` 而去掉其他 4 项|不算回退/)
has('§7.4 落地 25/25 复核', /已落地[\s\S]{0,80}25 条清单做逐文件 sha256 比对，必须 \*\*25\/25 一致\*\*/)
has('§7.4 复核同样禁 version/application', /不得\*\*用 `version` 字段或 application 状态代替/)
has('§7.5 写重启中断全部会话', /重启会中断当前全部会话/)
has('§7.5 写重启后必须再做 25/25', /重启后必须再做一次 25\/25 逐文件 sha256 落地复核/)
has('§7.6 保留订阅可达性 unknown', /订阅是否可达在本次核验中为 unknown/)
say('')

// ---------- 12 宿主只读事实 ----------
say('=== S12 §7.2/§7.3 的宿主事实源（只读） ===')
const profPkg = readFileSync(join(PROF, 'package.json'), 'utf8')
const profLock = readFileSync(join(PROF, 'pnpm-lock.yaml'), 'utf8')
const profStorage = readFileSync(join(PROF, 'desktop-storage.json'), 'utf8')
const profCordis = readFileSync(join(PROF, 'cordis.patch.yml'), 'utf8')
const profPkgTxt = profPkg.split(/\r?\n/)
const lockLines = profLock.split(/\r?\n/)
say(`  profile package.json 第5行: ${profPkgTxt[4].trim()}`)
say(`  pnpm-lock L12: ${lockLines[11].trim()}`)
say(`  pnpm-lock L13: ${lockLines[12].trim()}`)
say(`  pnpm-lock L35: ${lockLines[34].trim()}`)
say(`  pnpm-lock L36: ${lockLines[35].trim()}`)
ok('package.json 第5行指向 plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz',
  profPkgTxt[4].includes('plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz'))
ok('lock L12/L13 specifier+version = 旧 tgz 路径', lockLines[11].includes('dsh-agent-team-0.5.1.tgz') && lockLines[12].includes('dsh-agent-team-0.5.1.tgz'))
ok('lock L36 integrity = Q6dKF7…', lockLines[35].includes('sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw=='))
const oldTgz = readFileSync(join(SRC, 'dsh-agent-team-0.5.1.tgz'))
const oldTgzSha512 = 'sha512-' + b64('sha512', oldTgz)
say(`  旧 tgz  sha256=${sha256(oldTgz)}  sha512=${oldTgzSha512}  size=${oldTgz.length}`)
ok('lock integrity 恰等于 68195 B 旧包的 sha512',
  oldTgz.length === 68195 && oldTgzSha512 === 'sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==')
const hits = (s) => (s.match(/r2-readme-repack/g) || []).length
say(`  r2-readme-repack 命中: lock=${hits(profLock)} package=${hits(profPkg)} storage=${hits(profStorage)} cordis=${hits(profCordis)}`)
ok('r2-readme-repack 在 4 处均 0 命中', hits(profLock) + hits(profPkg) + hits(profStorage) + hits(profCordis) === 0)
const storageKeys = ['dsh-desktop-workbenches.known-providers.v1', 'dsh-desktop-workbenches.native-location.v1',
  'dsh-desktop-workbenches.introduced-local.v1', 'dsh.plugin-manager.install-registry', 'dsh-agent-team.manager.v1']
for (const k of storageKeys) say(`  desktop-storage 键 ${k}: ${profStorage.includes(k) ? '存在' : '缺失'}`)
ok('desktop-storage 五个键均存在', storageKeys.every((k) => profStorage.includes(k)))
const sizes = {
  'node_modules/dsh-agent-team 文件数': walk(join(PROF, 'node_modules/dsh-agent-team')).length,
  'profiles/web/package.json': statSync(join(PROF, 'package.json')).size,
  'profiles/web/pnpm-lock.yaml': statSync(join(PROF, 'pnpm-lock.yaml')).size,
  'profiles/web/cordis.patch.yml': statSync(join(PROF, 'cordis.patch.yml')).size,
  'profiles/web/desktop-storage.json': statSync(join(PROF, 'desktop-storage.json')).size,
  '旧 tgz': oldTgz.length,
}
for (const [k, v] of Object.entries(sizes)) say(`  ${k} = ${v}`)
ok('§7.3 六项现状数字与实读一致',
  sizes['node_modules/dsh-agent-team 文件数'] === 14 && sizes['profiles/web/package.json'] === 2447 &&
  sizes['profiles/web/pnpm-lock.yaml'] === 3960 && sizes['profiles/web/cordis.patch.yml'] === 55534 &&
  sizes['profiles/web/desktop-storage.json'] === 99109 && sizes['旧 tgz'] === 68195)
say('')

// ---------- 13 边界 ----------
say('=== S13 边界（git status / 候选包未被覆盖 / 包与 lib mtime） ===')
const gs = spawnSync('git', ['status', '--porcelain'], { encoding: 'utf8' }).stdout.split(/\r?\n/).filter((l) => l.length > 0)
say('  git status:')
for (const l of gs) say('    ' + l)
const authorAllowed = [
  ' M plugin/dsh-agent-team/README.md',
  ' M projects/workbench-v07/artifacts/V07-PKG-001-release-checklist.md',
  ' M projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt',
  ' M projects/workbench-v07/events.jsonl',
  ' M projects/workbench-v07/tasks.json',
  '?? projects/workbench-v07/artifacts/release/r3-v052b/',
]
const unexpected = gs.filter((l) => !authorAllowed.includes(l) && !/v07-pkg-002-review/.test(l))
say(`  允许集合外条目（排除本次复审产物）= ${unexpected.length}`)
for (const u of unexpected) say('    ! ' + u)
ok('git status 仅允许集合（含本次复审产物）', unexpected.length === 0)
say(`  lib/client.js mtime = ${statSync(join(SRC, 'lib', 'client.js')).mtime.toISOString()}`)
say(`  新包 mtime = ${nst.mtime.toISOString()}`)
ok('lib/client.js mtime 仍为 PKG-001 的 00:15:40（本次未跑 build）',
  statSync(join(SRC, 'lib', 'client.js')).mtime.toISOString().startsWith('2026-11-20T16:15:40'))
say('')

// ---------- 汇总 ----------
say('=== 汇总 ===')
say(`  检查项失败数 = ${FAILS.length}`)
for (const f of FAILS) say(`  FAIL: ${f}`)
for (const n of NOTES) say(`  NOTE: ${n}`)
say(`  VERDICT: ${FAILS.length === 0 ? 'ALL-PASS' : 'HAS-FAILURES'}`)
process.exitCode = FAILS.length === 0 ? 0 : 1
