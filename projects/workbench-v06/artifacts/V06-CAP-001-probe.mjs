#!/usr/bin/env node
/**
 * V06-CAP-001 read-only probe (rev.3).
 *
 * Purpose: independently confirm, from the installed host archive, which fields
 * the Agent/subagent/session/preset APIs actually expose, and measure the
 * literal key set the plugin's `/api/agent-team {action:'agents'}` route returns.
 *
 * Guarantees:
 *  - read-only: app.asar is opened with 'r', host modules are never imported from
 *    the running process, no live session is contacted, nothing is written.
 *  - repeatable: fabricated ids are constant, so key sets and match lines are stable.
 *
 * Run with a PLAIN Node (the session sets ELECTRON_RUN_AS_NODE=1, so the PATH
 * `node` is Electron's runtime whose fs redirects app.asar and fails with ENOENT):
 *   C:\nvm4w\nodejs\node.exe artifacts\V06-CAP-001-probe.mjs > artifacts\V06-CAP-001-utf8.txt
 */
import { createHash } from 'node:crypto'
import { open, readFile } from 'node:fs/promises'
import path from 'node:path'
import { fileURLToPath, pathToFileURL } from 'node:url'

const ARCHIVE = process.env.V06_ASAR
  ?? 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\app.asar'
const UNPACKED = ARCHIVE + '.unpacked'

const NS = 'node_modules/@deepseek-ai/'
const TARGETS = [
  { path: NS + 'dsh-subagent/lib/types/list-children.js',
    patterns: [/export async function listDescendants/, /kind: 'diagnostic'/, /kind: 'child'/, /activity: sessions\.get/, /hasChildren/, /entry\.mode === 'unknown'/, /const \{ createdAt: _createdAt/],
    crossCheck: ['plugin-research/node_modules/@deepseek-ai/dsh-subagent/lib/types/list-children.js',
                 'projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/types/list-children.js'] },
  { path: NS + 'dsh-subagent/lib/types/catalog.js',
    patterns: [/const oneShotCatalogSchema/, /const continuableCatalogSchema/, /const externalCatalogSchema/, /mode: z\.literal/],
    crossCheck: ['projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/types/catalog.js'] },
  { path: NS + 'dsh-subagent/lib/typert.host.js',
    patterns: [/"name": "SubagentCatalogRow"/, /"name": "SubagentListEntry"/, /"name": "SubagentDescendantListEntry"/, /"name": "SubagentCatalogEntry"/, /"name": "AgentStatus"/, /"name": "Agent"/, /"name": "AgentOptions"/, /"name": "Inbox"/, /listDescendants/],
    crossCheck: ['projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/typert.host.js'] },
  { path: NS + 'dsh-subagent/lib/types/index.js',
    patterns: [/maxActiveSubagents/, /listDescendants\(/],
    crossCheck: [] },
  { path: NS + 'dsh-subagent/lib/types/child-agent.js',
    patterns: [/export function childSessionMeta/, /agentPreset/, /export function resolveChildAgentOptions/],
    crossCheck: ['plugin-research/node_modules/@deepseek-ai/dsh-subagent/lib/types/child-agent.js',
                 'projects/workbench-p0/artifacts/model-evidence/dsh-subagent/lib/types/child-agent.js'] },
  { path: NS + 'dsh-subagent/lib/types/lifecycle.js',
    patterns: [/subagent\/start/, /subagent\/end/, /runId/, /stopReason/, /provider/],
    crossCheck: [] },
  { path: NS + 'dsh-tool-cordis/lib/types/api-catalog.js',
    patterns: [/"name": "SubagentRunInfo"/, /"name": "SubagentRunEndInfo"/, /SubagentStopReasonMap/, /export interface SubagentRun/, /stopReason/, /lastAssistantMessage/],
    crossCheck: [] },
  { path: NS + 'dsh-agent-preset-registry/lib/typert.host.js',
    patterns: [/"key": "agentPresets"/, /"name": "list"/, /"name": "readDocument"/, /"name": "listDocuments"/, /composedPreset/, /serviceFor/, /isDefault/, /broken/, /AgentPresetCompositionRow/, /"name": "AgentPreset"/, /"name": "AgentPresetRow"/, /"name": "AgentPresetRoster"/, /export interface AgentPresetRoster/, /"name": "AgentPresetInspection"/, /"name": "AgentPresetComposition"/, /leakedServices/, /remoteExportList/],
    crossCheck: [] },
  { path: NS + 'dsh-agent/lib/types/index.js',
    patterns: [/AgentRegistry/, /isOwnedBy/, /^    list\(\)/, /^    roots\(\)/, /^    get\(/],
    lineWindow: { pattern: /^    list\(\)/, before: 9, after: 4 },
    crossCheck: [] },
  { path: NS + 'dsh-agent-preset/lib/index.js',
    patterns: [/agentPresets/, /inject/, /register\(/],
    crossCheck: [] },
  { path: NS + 'dsh-web-app/cordis.patch.yml',
    patterns: [/agent-preset-registry/, /agentPresets/, /agent-preset/],
    lineWindow: { pattern: /- id: agent-preset-registry/, before: 2, after: 12 },
    crossCheck: [] },
  { path: NS + 'dsh-api-session-controller/lib/types/list.js',
    patterns: [/agentAvailable:/, /running: this\.ctx\.agents\.get/, /sessionListMetadataSchema = z\.object/, /function listFields/, /formatStatus/],
    crossCheck: [] },
  { path: NS + 'dsh-session/lib/types/index.js',
    patterns: [/^    get\(id\) \{/, /^    list\(\) \{/, /snapshotEvents\(fromSeq/, /isOwnSeq\(seq\)/, /inheritedEventCount/],
    crossCheck: [] },
]

// Files scanned for absence of any per-agent capability / load / success-rate field.
const SCAN_ROOTS = [
  NS + 'dsh-subagent/lib/types/',
  NS + 'dsh-subagent/lib/typert.host.js',
  NS + 'dsh-api-session-controller/lib/types/',
  NS + 'dsh-client-ui-subagent/lib/',
  NS + 'dsh-agent-preset-registry/lib/',
  NS + 'dsh-agent-preset/lib/',
  NS + 'dsh-tool-cordis/lib/types/api-catalog.js',
]
const ABSENCE = [/successRate/i, /success_rate/, /成功率/, /capabilit(y|ies)\s*[:=]/i, /workload/i, /\.load\b/, /utilization/i]
const SCAN_MAX_BYTES = 2 * 1024 * 1024

const sha256 = buffer => createHash('sha256').update(buffer).digest('hex')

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

function entries(tree, prefix = '') {
  const out = new Map()
  for (const [name, entry] of Object.entries(tree.files ?? {})) {
    const filePath = prefix ? `${prefix}/${name}` : name
    if (entry.files) { for (const [k, v] of entries(entry, filePath)) out.set(k, v); continue }
    out.set(filePath, entry)
  }
  return out
}

async function readEntry(handles, entry, archive, filePath) {
  if (entry.unpacked) return readFile(path.join(UNPACKED, ...filePath.split('/')))
  const buffer = Buffer.alloc(entry.size)
  await handles.read(buffer, 0, entry.size, archive.dataStart + Number(entry.offset))
  return buffer
}

/** Unescape a JSON-ish string body (signatures/declarations are stored escaped). */
const unescape = value => value.replace(/\\n/g, ' ').replace(/\\"/g, '"').replace(/\\\\/g, '\\').replace(/\s+/g, ' ').trim()

/**
 * Enumerate the members of one host service block in a generated typert.host.js.
 * The file is a JSON-ish declaration export; a service starts at `"key": "<key>"`
 * and its members end at the next `"types":` section.
 */
function serviceMembers(text, key) {
  const start = text.indexOf(`"key": "${key}"`)
  if (start < 0) return { key, found: false, members: [] }
  const tail = text.slice(start)
  const end = tail.indexOf('"types":')
  const block = end < 0 ? tail : tail.slice(0, end)
  const blockStart = start + tail.indexOf(block)
  const members = []
  const pattern = /"kind":\s*"(\w+)"[\s\S]{0,80}?"name":\s*"([^"]+)"(?:[\s\S]{0,120}?"signature":\s*"((?:[^"\\]|\\.)*)")?/g
  let match
  while ((match = pattern.exec(block)) !== null) {
    // Report the `"name"` line (not the `"kind"` line): add the offset of `"name"`
    // inside the match, which is what readers cite in reviews.
    const nameOffset = match[0].indexOf('"name"')
    const kindLine = text.slice(0, blockStart + match.index).split('\n').length
    const line = text.slice(0, blockStart + match.index + Math.max(0, nameOffset)).split('\n').length
    members.push({
      kind: match[1],
      name: match[2],
      name_line: line,
      kind_line: kindLine,
      signature: match[3] === undefined ? null : unescape(match[3]),
    })
  }
  const unique = [...new Set(members.map(m => m.name))]
  return { key, found: true, memberCount: members.length, uniqueCount: unique.length, uniqueNames: unique, members }
}

const archive = await openArchive(ARCHIVE)
const index = entries(archive.header)
const repoRoot = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..', '..')

const files = []
for (const target of TARGETS) {
  const entry = index.get(target.path)
  if (!entry) { files.push({ path: target.path.replace(NS, '@deepseek-ai/'), present: false }); continue }
  const buffer = await readEntry(archive.handle, entry, archive, target.path)
  const text = buffer.toString('utf8')
  const lines = text.split('\n')
  const matches = []
  for (const pattern of target.patterns) {
    let count = 0
    for (let i = 0; i < lines.length; i++) {
      if (!pattern.test(lines[i])) continue
      count++
      if (matches.filter(m => m.pattern === String(pattern) && m.line !== null).length < 6) {
        matches.push({ pattern: String(pattern), line: i + 1, text: lines[i].trim().slice(0, 460) })
      }
    }
    matches.push({ pattern: String(pattern), occurrences: count, line: null, text: null })
  }
  const crossChecks = []
  for (const relative of target.crossCheck) {
    const absolute = path.join(repoRoot, ...relative.split('/'))
    let value
    try { value = sha256(await readFile(absolute)) } catch (error) { value = `MISSING:${error.code}` }
    crossChecks.push({ path: relative, sha256: value, equal: value === sha256(buffer) })
  }
  let window = null
  if (target.lineWindow) {
    const at = lines.findIndex(line => target.lineWindow.pattern.test(line))
    if (at >= 0) {
      const from = Math.max(0, at - target.lineWindow.before)
      const to = Math.min(lines.length, at + target.lineWindow.after + 1)
      window = lines.slice(from, to).map((line, offset) => ({ line: from + offset + 1, text: line.slice(0, 300) }))
    }
  }
  files.push({ path: target.path.replace(NS, '@deepseek-ai/'), present: true, size: entry.size, sha256: sha256(buffer), matches, lineWindow: window, crossChecks })
}

// Service surfaces from the generated declarations: full member lists, measured.
const subagentHostPath = NS + 'dsh-subagent/lib/typert.host.js'
const subagentHostText = (await readEntry(archive.handle, index.get(subagentHostPath), archive, subagentHostPath)).toString('utf8')
const presetHostPath = NS + 'dsh-agent-preset-registry/lib/typert.host.js'
const presetHostText = (await readEntry(archive.handle, index.get(presetHostPath), archive, presetHostPath)).toString('utf8')
const services = {
  serviceKeysSeen: [...new Set([...subagentHostText.matchAll(/"key": "([^"]+)"/g)].map(m => m[1]))],
  subagents: serviceMembers(subagentHostText, 'subagents'),
  agentPresets: serviceMembers(presetHostText, 'agentPresets'),
}

// Absence scan over the audited surface: report every hit with file and line.
const scan = { filesScanned: 0, skippedTooLarge: 0, hits: [] }
const inScope = [...index.keys()].filter(key => SCAN_ROOTS.some(root => key.startsWith(root)) && key.endsWith('.js'))
for (const key of inScope) {
  const entry = index.get(key)
  if (entry.size > SCAN_MAX_BYTES) { scan.skippedTooLarge++; continue }
  const buffer = await readEntry(archive.handle, entry, archive, key)
  scan.filesScanned++
  const lines = buffer.toString('utf8').split('\n')
  for (let i = 0; i < lines.length; i++) {
    for (const pattern of ABSENCE) {
      if (!pattern.test(lines[i])) continue
      scan.hits.push({ path: key.replace(NS, '@deepseek-ai/'), line: i + 1, pattern: String(pattern), text: lines[i].trim().slice(0, 200) })
    }
  }
}
await archive.handle.close()

/**
 * Independent runtime check: drive the installed plugin's own route handler with a
 * fabricated host context (the pattern test/host.test.js uses) and record the
 * literal response keys. No live session is contacted and no instruction is sent.
 */
async function apiShape() {
  const installed = process.env.V06_INSTALLED
    ?? 'C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\harness\\profiles\\web\\node_modules\\dsh-agent-team'
  const entry = path.join(installed, 'src', 'index.js')
  try { await readFile(entry, { encoding: 'utf8', flag: 'r' }) } catch (error) { return { available: false, path: entry, reason: error.code } }

  const { apply } = await import(pathToFileURL(entry).href)
  const root = process.cwd()
  const workspace = { id: 'ws-probe', title: 'probe workspace', path: root }
  const at = (type, extra = {}) => ({ type, seq: 1, time: 1, data: {}, ...extra })
  const liveChild = {
    header: { id: 'session-child-live', cwd: root },
    seq: 2,
    snapshotEvents: () => [
      at('turn/start'),
      { type: 'assistant/message', seq: 2, time: 2, data: { message: { content: [{ type: 'text', text: 'probe text' }] } } },
    ],
  }
  const quietChild = {
    header: { id: 'session-child-quiet', cwd: root },
    seq: 2,
    snapshotEvents: () => [at('turn/start'), at('turn/end')],
  }
  const rootSession = {
    header: { id: 'session-root', cwd: root, title: 'Commander' },
    seq: 1,
    snapshotEvents: () => [at('turn/end')],
  }
  let route
  const ctx = {
    connection: { fetch: { register: r => { if (r.path === '/api/agent-team') route = r } } },
    workspaceRegistry: { get: id => (id === workspace.id ? workspace : undefined), list: () => [workspace] },
    sessions: { get: id => (id === rootSession.header.id ? rootSession : id === 'session-child-live' ? liveChild : id === 'session-child-quiet' ? quietChild : undefined) },
    sessionPersistence: { stat: async () => undefined },
    subagents: {
      listDescendants: async () => [
        { kind: 'child', id: 'session-child-live', parentId: 'session-root', depth: 1, mode: 'continuable', label: 'Worker A', activity: 'running', hasChildren: true },
        { kind: 'child', id: 'session-child-quiet', parentId: 'session-root', depth: 1, mode: 'one-shot', activity: 'inactive', hasChildren: false },
        { kind: 'child', id: 'external-run-1', parentId: 'session-root', depth: 1, mode: 'external', label: 'external run', activity: 'inactive', hasChildren: false },
        { kind: 'diagnostic', id: 'session-broken', parentId: 'session-root', depth: 1, reason: 'unavailable' },
      ],
    },
    logger: { warn: () => {} },
  }
  apply(ctx, { workspaceRoot: root, python: process.env.V06_PYTHON ?? 'python' })
  if (!route) return { available: false, path: entry, reason: 'route-not-registered' }
  const response = await route.fetch(new Request('http://probe/api/agent-team', {
    method: 'POST',
    body: JSON.stringify({ workspaceId: workspace.id, action: 'agents', rootSessionId: 'session-root' }),
  }))
  const body = await response.json()
  const keys = value => (value && typeof value === 'object' ? Object.keys(value).sort() : [])
  return {
    available: true,
    path: entry,
    pluginSha256: sha256(await readFile(entry)),
    note: 'installed plugin, fabricated ctx (same pattern as test/host.test.js); no real session contacted',
    httpStatus: response.status,
    responseKeys: keys(body),
    agentRowKeys: (body.agents ?? []).map(row => ({ id: row.id, mode: row.mode, activity: row.activity, keys: keys(row) })),
    diagnosticRowKeys: (body.diagnostics ?? []).map(row => ({ id: row.id, keys: keys(row) })),
    rootKeys: keys(body.root),
    sample: body,
  }
}

const shape = await apiShape().catch(error => ({ available: false, reason: String(error && error.message) }))

console.log(JSON.stringify({
  meta: {
    revision: 'rev.3',
    at: new Date().toISOString(),
    archive: ARCHIVE,
    archiveBytes: (await readFile(ARCHIVE).then(b => b.length).catch(() => null)),
    node: process.version,
    mode: 'read-only: app.asar opened with r, no host import, no real session contacted',
    auditedPaths: TARGETS.map(t => t.path.replace(NS, '@deepseek-ai/')),
  },
  asarAudit: {
    files,
    services,
    absenceScan: {
      roots: SCAN_ROOTS.map(r => r.replace(NS, '@deepseek-ai/')),
      patterns: ABSENCE.map(String),
      filesScanned: scan.filesScanned,
      skippedTooLarge: scan.skippedTooLarge,
      hits: scan.hits,
    },
  },
  apiShape: shape,
}, null, 2))
