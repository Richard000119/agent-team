#!/usr/bin/env node
/**
 * V06-CAP-001 independent review probe (read-only).
 *
 * Reviewer lane: V06-CAP-001-reviewer-lane2r
 *
 * Purpose: independently re-check the author's field claims against the
 * installed host archive. It opens app.asar in 'r' mode, extracts bytes into
 * memory, and prints line-numbered excerpts. It never imports the running host,
 * never contacts a session, and never writes a file.
 *
 * Run with plain Node (not the Electron-hijacked PATH node):
 *   C:\nvm4w\nodejs\node.exe projects\workbench-v06\artifacts\v06-cap-001-review-probe.mjs
 */
import { createHash } from 'node:crypto'
import { open, readFile } from 'node:fs/promises'
import path from 'node:path'

const ARCHIVE = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\app.asar'
const UNPACKED = ARCHIVE + '.unpacked'
const NS = 'node_modules/@deepseek-ai/'
const ROOT = 'D:\\技术研发部\\agent-team'

const sha256 = b => createHash('sha256').update(b).digest('hex')

async function openArchive(file) {
  const handle = await open(file, 'r')
  const head = Buffer.alloc(16)
  await handle.read(head, 0, 16, 0)
  const headerSize = head.readUInt32LE(12)
  const headerBuffer = Buffer.alloc(headerSize)
  await handle.read(headerBuffer, 0, headerSize, 16)
  const header = JSON.parse(headerBuffer.toString('utf8'))
  return { handle, header, dataStart: 8 + head.readUInt32LE(4) }
}

function flatten(tree, prefix = '') {
  const out = new Map()
  for (const [name, entry] of Object.entries(tree.files ?? {})) {
    const p = prefix ? `${prefix}/${name}` : name
    if (entry.files) { for (const [k, v] of flatten(entry, p)) out.set(k, v); continue }
    out.set(p, entry)
  }
  return out
}

const archive = await openArchive(ARCHIVE)
const index = flatten(archive.header)

async function readAsar(key) {
  const entry = index.get(key)
  if (!entry) return null
  if (entry.unpacked) return readFile(path.join(UNPACKED, ...key.split('/')))
  const buffer = Buffer.alloc(entry.size)
  await archive.handle.read(buffer, 0, entry.size, archive.dataStart + Number(entry.offset))
  return buffer
}

const text = async key => {
  const b = await readAsar(key)
  return b === null ? null : b.toString('utf8')
}

function excerpt(lines, from, to) {
  const out = []
  for (let i = Math.max(1, from); i <= Math.min(lines.length, to); i++) out.push(`${i}: ${lines[i - 1]}`)
  return out
}

function findBlock(lines, needle, from = 1) {
  for (let i = from - 1; i < lines.length; i++) if (lines[i].includes(needle)) return i + 1
  return -1
}

// ---------------------------------------------------------------- host contracts
const host = await text(NS + 'dsh-subagent/lib/typert.host.js')
const hostLines = host.split('\n')
const hostSha = sha256(Buffer.from(host))

const anchors = {}
for (const needle of ['"name": "SubagentCatalogEntry"', '"name": "SubagentCatalogRow"', '"name": "SubagentListEntry"',
  '"name": "SubagentDescendantListEntry"', '"name": "Agent"', '"name": "AgentStatus"', '"name": "AgentOptions"',
  '"name": "SubagentRuntime"', '"name": "Inbox"', '"name": "SubagentCapabilities"', '"name": "AgentService"',
  '"name": "SubagentRunInfo"', '"name": "SubagentRunEndInfo"', '"name": "AgentPreset"', '"name": "AgentPresets"']) {
  anchors[needle] = findBlock(hostLines, needle)
}

const blocks = {}
blocks.SubagentCatalogEntry = excerpt(hostLines, 820, 862)
blocks.Agent = excerpt(hostLines, anchors['"name": "Agent"'], anchors['"name": "Agent"'] + 60)
blocks.Inbox = excerpt(hostLines, anchors['"name": "Inbox"'], anchors['"name": "Inbox"'] + 30)
blocks.Events = excerpt(hostLines, 1055, 1135)

// The service is declared as `"key": "subagents", "exportName": "SubagentRuntime"`.
const exportAnchor = findBlock(hostLines, '"exportName": "SubagentRuntime"')
blocks.SubagentRuntime = excerpt(hostLines, exportAnchor - 8, exportAnchor + 118)
const runtimeMembers = []
if (exportAnchor > 0) {
  for (let i = exportAnchor; i < Math.min(hostLines.length, exportAnchor + 130); i++) {
    const m = hostLines[i].match(/^\s+"name": "([A-Za-z0-9_]+)",?$/)
    if (m) runtimeMembers.push({ line: i + 1, name: m[1] })
    if (hostLines[i].includes('"types": [')) break
  }
}

// Counter-evidence extracts the author's four-root scan did not reach.
const apiCatalog = (await text(NS + 'dsh-tool-cordis/lib/types/api-catalog.js')).split('\n')
const lifecycle = (await text(NS + 'dsh-subagent/lib/types/lifecycle.js')).split('\n')
const presetTypes = (await text(NS + 'dsh-agent-preset-registry/lib/typert.host.js')).split('\n')
const webPatch = (await text(NS + 'dsh-web-app/cordis.patch.yml')).split('\n')
const presetIndex = (await text(NS + 'dsh-agent-preset/lib/index.js')).split('\n')
const counterEvidence = {
  runOutcomeTypes: {
    path: '@deepseek-ai/dsh-tool-cordis/lib/types/api-catalog.js',
    lines: excerpt(apiCatalog, 7806, 7846),
  },
  runOutcomeEmitter: {
    path: '@deepseek-ai/dsh-subagent/lib/types/lifecycle.js',
    lines: excerpt(lifecycle, 40, 62),
  },
  presetRegistryTypes: {
    path: '@deepseek-ai/dsh-agent-preset-registry/lib/typert.host.js',
    lines: excerpt(presetTypes, 6, 90).concat(['...'], excerpt(presetTypes, 160, 240)),
  },
  presetRegistryMount: {
    path: '@deepseek-ai/dsh-web-app/cordis.patch.yml',
    lines: excerpt(webPatch, 580, 592),
  },
  presetPluginInject: {
    path: '@deepseek-ai/dsh-agent-preset/lib/index.js',
    lines: excerpt(presetIndex, 1, 30),
  },
}

// ---------------------------------------------------------------- catalog / list-children
const catalog = (await text(NS + 'dsh-subagent/lib/types/catalog.js')).split('\n')
const listChildren = (await text(NS + 'dsh-subagent/lib/types/list-children.js')).split('\n')
const listChildrenSha = sha256(Buffer.from(listChildren.join('\n')))

// ---------------------------------------------------------------- absence scan across all host packages
const absencePatterns = [
  [/successRate/, 'successRate'],
  [/success_rate/, 'success_rate'],
  [/workload/i, 'workload'],
  [/utilization/i, 'utilization'],
  [/"capabilities"|capabilities\s*:/, 'capabilities field'],
  [/taskRef\s*:/, 'taskRef'],
  [/\brunId\s*:/, 'runId'],
  [/\boccupiedSlots|activeCount|queuedCount/, 'slot counters'],
]
const scan = { filesScanned: 0, hits: [] }
const scanKeys = [...index.keys()].filter(k => k.startsWith(NS) && k.endsWith('.js') && !k.includes('/locale/'))
for (const key of scanKeys) {
  const buf = await readAsar(key)
  if (!buf) continue
  scan.filesScanned++
  const lines = buf.toString('utf8').split('\n')
  for (let i = 0; i < lines.length; i++) {
    for (const [rx, label] of absencePatterns) {
      if (!rx.test(lines[i])) continue
      scan.hits.push({ path: key.replace(NS, '@deepseek-ai/'), line: i + 1, pattern: label, text: lines[i].trim().slice(0, 300) })
    }
  }
}

// Where does the subagents service surface actually live, and under what name?
const surfaceHits = []
for (const key of scanKeys) {
  const buf = await readAsar(key)
  if (!buf) continue
  const lines = buf.toString('utf8').split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (/listChildren|interruptByParent|registerProvider|getProvider/.test(lines[i])) {
      surfaceHits.push({ path: key.replace(NS, '@deepseek-ai/'), line: i + 1, text: lines[i].trim().slice(0, 260) })
    }
  }
}

// ---------------------------------------------------------------- agentPresets surface existence
const presetFiles = [...index.keys()].filter(k => /agent-?presets?/i.test(k) && k.startsWith(NS))
const presetHits = []
for (const key of presetFiles) {
  if (!key.endsWith('.js')) continue
  const buf = await readAsar(key)
  const lines = buf.toString('utf8').split('\n')
  for (let i = 0; i < lines.length; i++) {
    if (/composedPreset|composeFrom|describe|list\(|tools|skills/.test(lines[i])) {
      presetHits.push({ path: key.replace(NS, '@deepseek-ai/'), line: i + 1, text: lines[i].trim().slice(0, 240) })
      if (presetHits.length > 40) break
    }
  }
}

await archive.handle.close()

// ---------------------------------------------------------------- plugin read-only check
const installed = 'C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\harness\\profiles\\web\\node_modules\\dsh-agent-team'
const writeRx = /(writeFile|appendFile|mkdir|rename|unlink|rmSync|rm\(|copyFile|createWriteStream|net\.connect|fetch\()/
const pluginScan = { files: [], writeApiHits: [] }
for (const rel of ['src/index.js', 'src/core.js', 'src/observe.js', 'src/client.js', 'lib/client.js']) {
  const abs = path.join(installed, ...rel.split('/'))
  let buf
  try { buf = await readFile(abs) } catch (e) { pluginScan.files.push({ rel, missing: e.code }); continue }
  const lines = buf.toString('utf8').split('\n')
  pluginScan.files.push({ rel, bytes: buf.length, sha256: sha256(buf) })
  lines.forEach((l, i) => {
    if (writeRx.test(l)) pluginScan.writeApiHits.push({ rel, line: i + 1, text: l.trim().slice(0, 220) })
  })
}

// ---------------------------------------------------------------- working vs installed getAgents
const installedIndex = (await readFile(path.join(installed, 'src', 'index.js'), 'utf8')).split('\n')
const workingIndex = (await readFile(path.join(ROOT, 'plugin', 'dsh-agent-team', 'src', 'index.js'), 'utf8')).split('\n')
const findGetAgents = lines => {
  const start = lines.findIndex(l => /function getAgents\s*\(/.test(l))
  if (start === -1) return null
  let depth = 0, started = false
  for (let i = start; i < lines.length; i++) {
    for (const ch of lines[i]) {
      if (ch === '{') { depth++; started = true } else if (ch === '}') depth--
    }
    if (started && depth <= 0) return { start: start + 1, end: i + 1, lines: lines.slice(start, i + 1) }
  }
  return null
}
const gaInstalled = findGetAgents(installedIndex)
const gaWorking = findGetAgents(workingIndex)

console.log(JSON.stringify({
  meta: {
    at: new Date().toISOString(),
    reviewer: 'V06-CAP-001-reviewer-lane2r',
    archive: ARCHIVE,
    archiveBytes: (await readFile(ARCHIVE).then(b => b.length).catch(() => null)),
    node: process.version,
    mode: 'read-only: app.asar opened with r; no writes; no host import; no session contacted',
  },
  host: {
    typertHostSha256: hostSha,
    anchors,
    SubagentCatalogEntryBlock: blocks.SubagentCatalogEntry,
    AgentBlock: blocks.Agent,
    SubagentRuntimeBlock: blocks.SubagentRuntime,
    SubagentRuntimeMembers: runtimeMembers,
    InboxBlock: blocks.Inbox,
    eventBlock: blocks.Events,
  },
  catalog: excerpt(catalog, 1, 70),
  listChildren: excerpt(listChildren, 95, 160),
  listChildrenSha256: listChildrenSha,
  counterEvidence,
  absenceScanAllHostPackages: { packages: '@deepseek-ai/* (excluding locale)', filesScanned: scan.filesScanned, hitCount: scan.hits.length, hitsByPattern: Object.fromEntries([...new Set(scan.hits.map(h => h.pattern))].map(p => [p, scan.hits.filter(h => h.pattern === p).length])), hits: scan.hits.slice(0, 300) },
  subagentSurfaceHits: surfaceHits.slice(0, 80),
  agentPresets: { candidateFiles: presetFiles.slice(0, 20), hits: presetHits.slice(0, 40) },
  pluginReadOnlyCheck: pluginScan,
  getAgents: {
    installed: gaInstalled && { start: gaInstalled.start, end: gaInstalled.end, sha256: sha256(gaInstalled.lines.join('\n')) },
    working: gaWorking && { start: gaWorking.start, end: gaWorking.end, sha256: sha256(gaWorking.lines.join('\n')) },
    identical: !!(gaInstalled && gaWorking && sha256(gaInstalled.lines.join('\n')) === sha256(gaWorking.lines.join('\n'))),
    installedText: gaInstalled && gaInstalled.lines.map((l, i) => `${gaInstalled.start + i}: ${l}`),
  },
}, null, 2))
