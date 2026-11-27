#!/usr/bin/env node
// Commander-facing CLI. It only appends to the dispatch queue; the running plugin does the
// authorized work (identity resolution, freezing, session creation, receipts).
import { dirname, join } from 'node:path'
import { existsSync, readFileSync, writeFileSync } from 'node:fs'
import { fileURLToPath } from 'node:url'
import { appendCommand } from './plugin/dsh-agent-team/src/worker-queue.js'

const root = dirname(fileURLToPath(import.meta.url))
const [command, ...rest] = process.argv.slice(2)

function parseArgs(args) {
  const positional = []
  const flags = {}
  for (let index = 0; index < args.length; index += 1) {
    const item = args[index]
    if (item.startsWith('--')) {
      const key = item.slice(2)
      const next = args[index + 1]
      if (next === undefined || next.startsWith('--')) flags[key] = true
      else { flags[key] = next; index += 1 }
    } else positional.push(item)
  }
  return { positional, flags }
}

function receipts(flags) {
  const dir = join(root, '.agent-team-model-dispatch')
  const file = join(dir, 'receipts.jsonl')
  const cursor = join(dir, 'receipts.cursor.json')
  if (!existsSync(file)) { console.log('尚无回执。'); return }
  const text = readFileSync(file, 'utf8')
  let offset = 0
  try { offset = JSON.parse(readFileSync(cursor, 'utf8')).offset ?? 0 } catch { /* first read */ }
  if (!Number.isInteger(offset) || offset < 0 || offset > text.length) offset = 0
  const lines = text.slice(offset).split('\n').filter(Boolean)
  if (!lines.length) { console.log('没有新回执。'); return }
  for (const line of lines) {
    try { console.log(JSON.parse(line).receipt) } catch { /* skip malformed */ }
  }
  if (flags.clear) writeFileSync(cursor, JSON.stringify({ offset: text.length }), 'utf8')
}

function usage() {
  console.log(`用法:
  node workbench.mjs dispatch-worker <slug> <taskId> [--role <角色>] [--prompt-extra "<补充提示>"] [--model <provider/model>]
  node workbench.mjs assign-project <slug> "<目标与验收>"          # Phase 3（尚未启用）
  node workbench.mjs receipts [--clear]                            # 读取工作回执（默认不打扰指挥）
例子:
  node workbench.mjs dispatch-worker session-link-review AUDIT-001 --role 后端开发工程师 --prompt-extra "只跑相关用例，预算 10 分钟"`)
}

const { positional, flags } = parseArgs(rest)

if (command === 'dispatch-worker') {
  const [slug, taskId] = positional
  if (!slug || !taskId) { usage(); process.exit(2) }
  let model
  if (typeof flags.model === 'string' && flags.model.includes('/')) {
    const [provider, ...name] = flags.model.split('/')
    model = { provider, model: name.join('/') }
  }
  appendCommand(root, {
    op: 'dispatch-worker',
    slug,
    taskId,
    role: typeof flags.role === 'string' ? flags.role : '',
    promptExtra: typeof flags['prompt-extra'] === 'string' ? flags['prompt-extra'] : '',
    ...(model ? { model } : {}),
  })
  console.log(`已入队：dispatch-worker ${slug} ${taskId}${flags.role ? ` role=${flags.role}` : ''}；插件将在 10 秒内处理，结果见 .agent-team-model-dispatch/queue.results.jsonl`)
} else if (command === 'receipts') {
  receipts(flags)
} else if (command === 'assign-project') {
  const [slug, text] = positional
  if (!slug || !text) { usage(); process.exit(2) }
  appendCommand(root, { op: 'assign-project', slug, text })
  console.log(`已入队：assign-project ${slug}（Phase 3 处理）`)
} else {
  usage()
  process.exit(command ? 2 : 0)
}
