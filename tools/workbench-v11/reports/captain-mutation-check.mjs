// Captain 独立验证：新增判别力测试是否真具判别力。
// 方法：在 TEMP 副本中移除守门，重跑测试 —— 测试必须转红。
// 不触碰被测文件本体。
import { cpSync, readFileSync, writeFileSync, mkdtempSync, rmSync } from 'node:fs'
import { tmpdir } from 'node:os'
import { join, dirname, resolve } from 'node:path'
import { execFileSync } from 'node:child_process'

const REPO = resolve(process.cwd())
const PLUGIN = join(REPO, 'plugin', 'dsh-agent-team')

function copyPlugin() {
  const dest = mkdtempSync(join(tmpdir(), 'captain-mut-'))
  const target = join(dest, 'dsh-agent-team')
  cpSync(PLUGIN, target, {
    recursive: true,
    filter: (src) => !src.includes('node_modules') && !src.includes('.git'),
  })
  return target
}

function runTests(pluginDir, files) {
  try {
    const out = execFileSync('node', ['--test', ...files], {
      cwd: pluginDir, encoding: 'utf8', stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { code: 0, out }
  } catch (e) {
    return { code: e.status ?? 1, out: (e.stdout || '') + (e.stderr || '') }
  }
}

function summary(out) {
  const t = /tests\s+(\d+)/.exec(out)?.[1] ?? '?'
  const p = /pass\s+(\d+)/.exec(out)?.[1] ?? '?'
  const f = /fail\s+(\d+)/.exec(out)?.[1] ?? '?'
  return `tests=${t} pass=${p} fail=${f}`
}

/** node --test 的失败用例名：不同版本格式不同，逐个模式尝试。 */
function failedNames(out) {
  const names = []
  for (const re of [
    /not ok \d+ - (.+)/g,
    /^\s*[✖x] (.+)/gm,
    /^\s*✖\s+(.+)$/gm,
    /not ok \d+ - (.+?)\s*$/gm,
  ]) {
    for (const m of out.matchAll(re)) names.push(m[1].trim())
  }
  // 兜底：抓 failureType / error 摘要行
  if (!names.length) {
    for (const m of out.matchAll(/failureType: '(\w+)'/g)) names.push(`failureType=${m[1]}`)
  }
  return [...new Set(names)]
}

// ---- 变异体 1：移除 relation-store 的 hostVerified 拒绝 ----
console.log('=== 变异体 1：移除 hostVerified 通道拒绝 ===')
{
  const dir = copyPlugin()
  const file = join(dir, 'src', 'relation-store.js')
  let src = readFileSync(file, 'utf8')
  const anchor = "if (src.hostVerified !== undefined && src.hostVerified !== null) {"
  if (!src.includes(anchor)) {
    console.log('  !! 未找到锚点，变异体未生效 —— 判据失效')
  } else {
    // 把整段拒绝替换为「直接忽略 hostVerified」——必须保持语法有效，
    // 否则测试会因 SyntaxError 假红（阶段二 t12 的教训：假红同样不合格）。
    const start = src.indexOf(anchor)
    const end = src.indexOf('if (confirmationStatus === \'confirmed\') {', start)
    const block = src.slice(start, end)
    // 去掉 throw 调用，保留一个合法的空分支
    const mutated = block.replace(/throw storeFault\([\s\S]*?\n    \)\n/, 'void 0\n')
    if (mutated === block) {
      console.log('  !! 变异替换未生效（throw 块未匹配）')
    }
    src = src.slice(0, start) + mutated + src.slice(end)
    writeFileSync(file, src, 'utf8')
    // 自检：变异后必须仍能解析
    try {
      execFileSync('node', ['--check', join(dir, 'src', 'relation-store.js')], { encoding: 'utf8' })
      console.log('  语法自检：✓ 变异后仍可解析')
    } catch (e) {
      console.log('  语法自检：✗ 变异破坏了语法 —— 本变异体无效')
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
      process.exit(0)
    }
    const r = runTests(dir, ['test/relation-store.test.js'])
    console.log(`  结果：exit=${r.code}  ${summary(r.out)}`)
    const notOk = failedNames(r.out)
    console.log('  转红用例：', notOk.length ? notOk.join(' | ') : '(无 —— 测试未转红，判据无效)')
    console.log('  >>> 判定：', (r.code !== 0 && notOk.length > 0) ? '✓ 判别力有效' : '✗ 判别力不足')
    if (process.env.CAPTAIN_DUMP) {
      console.log('  ---- 失败相关输出 ----')
      console.log(r.out.split('\n')
        .filter((l) => /fail|Error|✖|not ok|AssertionError|expected|actual|code:/i.test(l))
        .slice(0, 40).map((l) => '    ' + l.trim()).join('\n'))
    }
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}

// ---- 变异体 2：移除 loop-store 的 rework taskId 校验 ----
console.log('')
console.log('=== 变异体 2：移除 rework 的 taskId 校验 ===')
{
  const dir = copyPlugin()
  const file = join(dir, 'src', 'loop-store.js')
  let src = readFileSync(file, 'utf8')
  const anchor = 'if (previousTaskId !== taskId) {'
  if (!src.includes(anchor)) {
    console.log('  !! 未找到锚点，变异体未生效 —— 判据失效')
  } else {
    const start = src.indexOf(anchor)
    const end = src.indexOf('\n    }', start)
    const block = src.slice(start, end)
    // 只改条件、不动 throw 块 —— 保证语法有效且语义确实是「校验被移除」
    const mutated = block.replace(
      'if (previousTaskId !== taskId) {',
      'if (previousTaskId !== previousTaskId) { /* MUTATED: taskId check neutralised */',
    )
    if (mutated === block) {
      console.log('  !! 条件替换未生效')
    }
    src = src.slice(0, start) + mutated + src.slice(end)
    writeFileSync(file, src, 'utf8')
    try {
      execFileSync('node', ['--check', join(dir, 'src', 'loop-store.js')], { encoding: 'utf8' })
      console.log('  语法自检：✓ 变异后仍可解析')
    } catch {
      console.log('  语法自检：✗ 变异破坏了语法 —— 本变异体无效')
      rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
      process.exit(0)
    }
    const r = runTests(dir, ['test/loop-store.test.js'])
    console.log(`  结果：exit=${r.code}  ${summary(r.out)}`)
    const notOk = failedNames(r.out)
    console.log('  转红用例：', notOk.length ? notOk.join(' | ') : '(无 —— 测试未转红，判据无效)')
    console.log('  >>> 判定：', (r.code !== 0 && notOk.length > 0) ? '✓ 判别力有效' : '✗ 判别力不足')
  }
  rmSync(dir, { recursive: true, force: true, maxRetries: 5 })
}
