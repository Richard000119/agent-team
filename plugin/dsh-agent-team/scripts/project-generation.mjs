// 把已建好的新 generation 投影进 web profile（等价的“安装”动作）：
//   - .generations/desired.json：用新 id 替换旧 id（保持顺序与位置）
//   - profile/package.json：dependencies、pnpm.overrides、generationProjection
//   - profile/node_modules/<pkg>：指向新 generation 的 junction
// 只写这些位置，旧 generation 目录原样保留以便回退。
//   node scripts/project-generation.mjs <profileDir> <newId> <oldId> <version>
import { copyFileSync, existsSync, lstatSync, readFileSync, rmdirSync, symlinkSync, unlinkSync, writeFileSync } from 'node:fs'
import { join, resolve } from 'node:path'

const [profileArg, newId, oldId, version] = process.argv.slice(2)
if (!profileArg || !newId || !oldId || !version) {
  console.error('usage: node scripts/project-generation.mjs <profileDir> <newId> <oldId> <version>')
  process.exit(2)
}
const profile = resolve(profileArg)
const generations = join(profile, '..', '.generations')
const desiredPath = join(generations, 'desired.json')
const pkgPath = join(profile, 'package.json')

// 1. desired.json —— 顺序是投影顺序，新 id 必须落在旧 id 原来的位置。
//    可重复执行：旧 id 已被替换时不再报错（第一次跑完后重跑只为修其它字段）。
const desired = JSON.parse(readFileSync(desiredPath, 'utf8'))
const index = desired.indexOf(oldId)
if (index < 0 && !desired.includes(newId)) throw new Error('neither old nor new generation id in desired.json')
if (index >= 0 && !desired.includes(newId)) desired[index] = newId
writeFileSync(desiredPath, JSON.stringify(desired, null, 2) + '\n', 'utf8')

// 2. profile manifest —— 三处必须同时指向新 generation，否则启动维护会把它改回旧的
const manifest = JSON.parse(readFileSync(pkgPath, 'utf8'))
copyFileSync(pkgPath, pkgPath + '.bak-' + new Date().toISOString().replace(/[:.]/g, '-'))
manifest.dependencies['dsh-agent-team'] = version
manifest.pnpm.overrides['dsh-agent-team'] = 'link:../.generations/live/' + newId + '/node_modules/dsh-agent-team'
const projection = manifest.dsh.desktop.generationProjection
// 形状必须与其它插件一致：previousOverride 只用于记录“被本地安装顶掉的旧 override”。
// 这里我们是把 override 本身改指向新 generation，所以没有需要记的旧 override；
// 旧 generation 目录保留在 live/ 下作为回退物，不需要写进这份簿记。
projection.plugins['dsh-agent-team'] = {
  generationId: newId,
  visibleVersion: version,
  previousOverride: { present: false },
}
writeFileSync(pkgPath, JSON.stringify(manifest, null, 2) + '\n', 'utf8')

// 3. 投影到 node_modules —— pnpm add 留下的实体目录改为 junction。
//    删除链接必须用 rmdir（Windows junction 只删链接本身）：rmSync(recursive) 会
//    顺着 junction 把**目标目录里的真文件**一起删掉（本脚本第一版就误删过一次
//    generation 里的包内容，靠 pnpm install 重装恢复）。
const target = join(generations, 'live', newId, 'node_modules', 'dsh-agent-team')
if (!existsSync(target)) throw new Error('new generation package missing: ' + target)
const link = join(profile, 'node_modules', 'dsh-agent-team')
try {
  if (lstatSync(link).isDirectory()) rmdirSync(link)   // junction / 空目录：只删链接
  else unlinkSync(link)                                 // 符号链接或文件
} catch (error) {
  if (error.code !== 'ENOENT') throw error
}
if (existsSync(link)) throw new Error('previous install still present at ' + link + '; refusing to overwrite')
symlinkSync(target, link, 'junction')

console.log('desired.json index :', index, '->', newId)
console.log('manifest dep       :', manifest.dependencies['dsh-agent-team'])
console.log('manifest override  :', manifest.pnpm.overrides['dsh-agent-team'])
console.log('junction           :', link, '->', target)
