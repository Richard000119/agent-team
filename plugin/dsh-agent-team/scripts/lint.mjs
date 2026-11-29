#!/usr/bin/env node
// Zero-dependency static linter for dsh-agent-team.
// Keeps package-lock.json / node_modules clean while catching real JS and architecture defects:
//   1. Syntax validation (`node --check`) on src/*.js and active scripts/*.mjs
//   2. No UTF-8 BOM or leftover mutation backup files
//   3. Relative import target existence + duplicate named imports + unused imported bindings
//   4. Duplicate literal keys inside object literals (lexer-aware, skips comments/strings/regex)
//   5. Project invariants:
//      - No raw `setInterval(` in src/index.js (must use pollEvery from poll-scheduler.js)
//      - No raw `file:${...}?mode=ro` SQLite URI concatenation in src/*.js (use sqlite-helper.js)
//      - Portable cordis.patch.yml defaults (no hardcoded workspaceRoot/python)
//      - Monorepo tracker template SHA256 parity (agent_team.py, teams/teams.yaml)
import { spawnSync } from 'node:child_process'
import { createHash } from 'node:crypto'
import { existsSync, readdirSync, readFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { fileURLToPath } from 'node:url'

const PLUGIN = resolve(fileURLToPath(new URL('..', import.meta.url)))
const SRC = join(PLUGIN, 'src')
const SCRIPTS = join(PLUGIN, 'scripts')

const issues = []
const report = (file, rule, message) => issues.push({ file, rule, message })

function lineOf(source, index) {
  let line = 1
  for (let i = 0; i < index; i += 1) if (source.charCodeAt(i) === 10) line += 1
  return line
}

// Lightweight JS tokenizer sufficient to strip comments/strings/templates and inspect
// object literals & identifier usage accurately (including nested template expressions).
function tokenize(source) {
  const tokens = []
  const n = source.length
  let i = 0
  let prevType = 'punct'
  let prevVal = ''
  const templateBraceDepths = []
  let braceDepth = 0
  const regexAllowedAfter = new Set([
    '', '(', '[', '{', ',', ';', ':', '=', '!', '?', '&', '|', '^', '~', '+', '-', '*', '%', '<', '>',
    'return', 'throw', 'case', 'in', 'of', 'typeof', 'void', 'delete', 'new', 'yield', 'await', '=>',
  ])
  const readTemplateChunk = start => {
    while (i < n) {
      if (source[i] === '\\') { i += 2; continue }
      if (source[i] === '`') {
        i += 1
        tokens.push({ type: 'template', value: '`...`', index: start })
        prevType = 'template'; prevVal = '`...`'
        return
      }
      if (source[i] === '$' && source[i + 1] === '{') {
        tokens.push({ type: 'template', value: '`...${', index: start })
        i += 2
        braceDepth += 1
        templateBraceDepths.push(braceDepth)
        prevType = 'punct'; prevVal = '{'
        return
      }
      i += 1
    }
  }
  while (i < n) {
    const ch = source[i]
    if (ch === ' ' || ch === '\t' || ch === '\r' || ch === '\n') { i += 1; continue }
    // Line comment
    if (ch === '/' && source[i + 1] === '/') {
      i += 2
      while (i < n && source[i] !== '\n') i += 1
      continue
    }
    // Block comment
    if (ch === '/' && source[i + 1] === '*') {
      i += 2
      while (i < n && !(source[i] === '*' && source[i + 1] === '/')) i += 1
      i += 2
      continue
    }
    // Template continuation after closing `}` of `${...}`
    if (ch === '}' && templateBraceDepths.length > 0 && templateBraceDepths[templateBraceDepths.length - 1] === braceDepth) {
      templateBraceDepths.pop()
      braceDepth -= 1
      const start = i
      i += 1
      readTemplateChunk(start)
      continue
    }
    // String literal
    if (ch === "'" || ch === '"') {
      const start = i
      const quote = ch
      i += 1
      while (i < n && source[i] !== quote) {
        if (source[i] === '\\') i += 2
        else i += 1
      }
      i += 1
      const val = source.slice(start, i)
      tokens.push({ type: 'string', value: val, index: start })
      prevType = 'string'; prevVal = val
      continue
    }
    // Template literal start
    if (ch === '`') {
      const start = i
      i += 1
      readTemplateChunk(start)
      continue
    }
    // Regex literal
    if (ch === '/' && regexAllowedAfter.has(prevVal)) {
      const start = i
      i += 1
      let inClass = false
      while (i < n) {
        if (source[i] === '\\') { i += 2; continue }
        if (source[i] === '[') { inClass = true; i += 1; continue }
        if (source[i] === ']') { inClass = false; i += 1; continue }
        if (!inClass && source[i] === '/') { i += 1; break }
        if (source[i] === '\n') break
        i += 1
      }
      while (i < n && /[a-z]/i.test(source[i])) i += 1
      tokens.push({ type: 'regex', value: source.slice(start, i), index: start })
      prevType = 'regex'; prevVal = ''
      continue
    }
    // Identifier / keyword
    if (/[A-Za-z_$]/.test(ch)) {
      const start = i
      i += 1
      while (i < n && /[A-Za-z0-9_$]/.test(source[i])) i += 1
      const val = source.slice(start, i)
      tokens.push({ type: 'ident', value: val, index: start })
      prevType = 'ident'; prevVal = val
      continue
    }
    // Number
    if (/[0-9]/.test(ch)) {
      const start = i
      i += 1
      while (i < n && /[0-9A-Fa-fxobn._eE]/.test(source[i])) i += 1
      const val = source.slice(start, i)
      tokens.push({ type: 'number', value: val, index: start })
      prevType = 'number'; prevVal = val
      continue
    }
    // Multi-char operators we care about
    if (ch === '=' && source[i + 1] === '>') {
      tokens.push({ type: 'punct', value: '=>', index: i })
      prevType = 'punct'; prevVal = '=>'; i += 2; continue
    }
    if (ch === '.' && source[i + 1] === '.' && source[i + 2] === '.') {
      tokens.push({ type: 'punct', value: '...', index: i })
      prevType = 'punct'; prevVal = '...'; i += 3; continue
    }
    if (ch === '{') braceDepth += 1
    else if (ch === '}') braceDepth = Math.max(0, braceDepth - 1)
    tokens.push({ type: 'punct', value: ch, index: i })
    prevType = 'punct'; prevVal = ch
    i += 1
  }
  return tokens
}

// Detect duplicate literal property keys in object expressions (ignoring destructuring/blocks/classes).
function checkDuplicateObjectKeys(relFile, source, tokens) {
  const objExprPreceders = new Set(['=', '(', ',', '[', ':', 'return', '=>', '?', '&&', '||', '??'])
  const stack = []
  for (let i = 0; i < tokens.length; i += 1) {
    const t = tokens[i]
    const prev = tokens[i - 1]
    if (t.type === 'punct' && t.value === '{') {
      const prev2 = tokens[i - 2]
      const isDestructure = prev && prev.type === 'ident' && ['const', 'let', 'var', 'import', 'export'].includes(prev.value)
      const isControlBlock = prev && (prev.value === ')' || prev.value === 'else' || prev.value === 'try' || prev.value === 'finally' || prev.value === 'do')
      const isClassOrFn = prev && prev.type === 'ident' && prev2 && ['class', 'function'].includes(prev2.value)
      const isObj = !isDestructure && !isControlBlock && !isClassOrFn && prev && objExprPreceders.has(prev.value)
      stack.push({ isObj, keys: isObj ? new Map() : null, expectKey: isObj, parenDepth: 0, bracketDepth: 0 })
      continue
    }
    const top = stack[stack.length - 1]
    if (t.type === 'punct' && t.value === '}') {
      stack.pop()
      continue
    }
    if (!top) continue
    if (t.type === 'punct' && t.value === '(') { top.parenDepth += 1; continue }
    if (t.type === 'punct' && t.value === ')') { top.parenDepth = Math.max(0, top.parenDepth - 1); continue }
    if (t.type === 'punct' && t.value === '[') { top.bracketDepth += 1; continue }
    if (t.type === 'punct' && t.value === ']') { top.bracketDepth = Math.max(0, top.bracketDepth - 1); continue }
    if (!top.isObj || top.parenDepth > 0 || top.bracketDepth > 0) continue

    if (t.type === 'punct' && t.value === ',') {
      top.expectKey = true
      continue
    }
    if (!top.expectKey) continue

    const next = tokens[i + 1]
    if (t.type === 'punct' && t.value === '...') { top.expectKey = false; continue }
    if (t.type === 'ident' && (t.value === 'get' || t.value === 'set' || t.value === 'async') && next && (next.type === 'ident' || next.type === 'string')) {
      // getter/setter/async method: skip modifier and let next iteration read key
      continue
    }
    if ((t.type === 'ident' || t.type === 'string') && next && (next.value === ':' || next.value === '(')) {
      const key = t.type === 'string' ? t.value.slice(1, -1) : t.value
      const kind = prev && (prev.value === 'get' || prev.value === 'set') ? `${prev.value}:${key}` : key
      if (top.keys.has(kind)) {
        report(relFile, 'no-dupe-keys', `line ${lineOf(source, t.index)}: duplicate object key "${key}" (first at line ${top.keys.get(kind)})`)
      } else {
        top.keys.set(kind, lineOf(source, t.index))
      }
      top.expectKey = false
    } else if (t.type === 'ident' && next && (next.value === ',' || next.value === '}')) {
      // shorthand property `{ foo, bar }`
      if (top.keys.has(t.value)) {
        report(relFile, 'no-dupe-keys', `line ${lineOf(source, t.index)}: duplicate shorthand property "${t.value}" (first at line ${top.keys.get(t.value)})`)
      } else {
        top.keys.set(t.value, lineOf(source, t.index))
      }
      top.expectKey = false
    } else {
      top.expectKey = false
    }
  }
}

function checkImports(relFile, absPath, source, tokens) {
  const importRegex = /^\s*import\s+([\s\S]*?)\s+from\s+['"]([^'"]+)['"]/gm
  for (const match of source.matchAll(importRegex)) {
    const spec = match[1].trim()
    const target = match[2]
    const line = lineOf(source, match.index)
    if (target.startsWith('.')) {
      const resolved = resolve(dirname(absPath), target)
      if (!existsSync(resolved)) {
        report(relFile, 'import-exists', `line ${line}: broken relative import "${target}"`)
      }
    }
    // Check unused named/default bindings (skip re-exports and side-effect imports).
    const bindings = []
    const braceMatch = spec.match(/\{([\s\S]*?)\}/)
    if (braceMatch) {
      for (const raw of braceMatch[1].split(',')) {
        const part = raw.trim()
        if (!part) continue
        const asMatch = part.match(/\bas\s+([A-Za-z_$][A-Za-z0-9_$]*)$/)
        bindings.push(asMatch ? asMatch[1] : part)
      }
    }
    const beforeBrace = spec.replace(/\{[\s\S]*?\}/, '').replace(/,\s*$/, '').trim()
    if (beforeBrace && !beforeBrace.startsWith('*')) {
      bindings.push(beforeBrace)
    } else if (beforeBrace.startsWith('*')) {
      const ns = beforeBrace.match(/\*\s+as\s+([A-Za-z_$][A-Za-z0-9_$]*)$/)
      if (ns) bindings.push(ns[1])
    }
    const endOfImport = match.index + match[0].length
    const bodyTokens = tokens.filter(t => t.index >= endOfImport && t.type === 'ident')
    const usedIdents = new Set(bodyTokens.map(t => t.value))
    for (const name of bindings) {
      if (!usedIdents.has(name)) {
        report(relFile, 'no-unused-imports', `line ${line}: imported "${name}" from "${target}" is never used`)
      }
    }
  }
}

function checkFile(absPath, relFile) {
  const source = readFileSync(absPath, 'utf8')
  if (source.includes('\uFEFF')) {
    report(relFile, 'no-bom', 'contains UTF-8 BOM (\\uFEFF)')
  }
  const syntax = spawnSync(process.execPath, ['--check', absPath], { encoding: 'utf8' })
  if (syntax.status !== 0) {
    report(relFile, 'syntax', (syntax.stderr || syntax.stdout || 'syntax error').trim().split('\n')[0])
    return
  }
  const tokens = tokenize(source)
  checkDuplicateObjectKeys(relFile, source, tokens)
  checkImports(relFile, absPath, source, tokens)

  if (relFile === 'src/index.js') {
    for (const m of source.matchAll(/\bsetInterval\s*\(/g)) {
      report(relFile, 'no-raw-setinterval', `line ${lineOf(source, m.index)}: use pollEvery() from ./poll-scheduler.js instead of raw setInterval()`)
    }
  }
  if (relFile.startsWith('src/') && relFile !== 'src/sqlite-helper.js') {
    for (const m of source.matchAll(/`file:\$\{[^`]+\}\?mode=ro/g)) {
      report(relFile, 'use-sqlite-helper', `line ${lineOf(source, m.index)}: use openSqliteReadOnly / toSqliteFileUri from ./sqlite-helper.js instead of string-concatenated file: URI`)
    }
  }
}

// 1. Scan src/*.js
for (const entry of readdirSync(SRC, { withFileTypes: true })) {
  if (!entry.isFile()) continue
  if (entry.name.includes('.mut-backup')) {
    report(`src/${entry.name}`, 'no-backup-files', 'leftover mutation backup file in src/')
    continue
  }
  if (entry.name.endsWith('.js')) {
    checkFile(join(SRC, entry.name), `src/${entry.name}`)
  }
}

// 2. Scan active top-level scripts/*.mjs (skip gitignored local _*.mjs probes)
for (const entry of readdirSync(SCRIPTS, { withFileTypes: true })) {
  if (!entry.isFile() || !entry.name.endsWith('.mjs') || entry.name.startsWith('_')) continue
  checkFile(join(SCRIPTS, entry.name), `scripts/${entry.name}`)
}

// 3. Check cordis.patch.yml portability
const patchPath = join(PLUGIN, 'cordis.patch.yml')
if (existsSync(patchPath)) {
  const patch = readFileSync(patchPath, 'utf8')
  if (/^\s*(?:workspaceRoot|python)\s*:/m.test(patch)) {
    report('cordis.patch.yml', 'portable-patch', 'must not hardcode workspaceRoot or python')
  }
}

// 4. Check monorepo tracker template parity when running inside monorepo
const sha = file => createHash('sha256').update(readFileSync(file)).digest('hex')
for (const [rootRel, tplRel, label] of [
  ['../../agent_team.py', 'templates/tracker/agent_team.py', 'agent_team.py'],
  ['../../teams/teams.yaml', 'templates/tracker/teams/teams.yaml', 'teams/teams.yaml'],
]) {
  const rootPath = resolve(PLUGIN, rootRel)
  const tplPath = resolve(PLUGIN, tplRel)
  if (existsSync(rootPath)) {
    if (!existsSync(tplPath) || sha(rootPath) !== sha(tplPath)) {
      report(tplRel, 'template-parity', `${label} differs from monorepo root copy`)
    }
  }
}

if (issues.length) {
  console.error(`Lint failed with ${issues.length} issue(s):`)
  for (const item of issues) {
    console.error(`  [${item.rule}] ${item.file}: ${item.message}`)
  }
  process.exit(1)
}
console.log('Lint passed: 0 issues')
