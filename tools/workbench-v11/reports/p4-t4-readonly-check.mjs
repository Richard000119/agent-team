// P4-004 independent check of the P4-02 host wiring:
//   1. host-readonly-store.js really opens READ-ONLY (no DB materialisation)
//   2. the route path is wired (route registration present in index.js)
//   3. the route's error taxonomy is real (dedicated codes, not a generic 200)
//   4. zero model calls / zero writes on the route path
import { readFileSync, existsSync, statSync, mkdtempSync, rmSync, mkdirSync, writeFileSync, readdirSync } from 'node:fs'
import { join, resolve, dirname } from 'node:path'
import { tmpdir } from 'node:os'
import { fileURLToPath, pathToFileURL } from 'node:url'

const REPO = resolve(dirname(fileURLToPath(import.meta.url)), '../../..')
const SRC = join(REPO, 'plugin', 'dsh-agent-team', 'src')
const IDENTITY_MOD = join(SRC, 'project-identity.js')
const RELATION_MOD = join(SRC, 'relation-store.js')
const HOST_RO_MOD = join(SRC, 'host-readonly-store.js')
const INDEX = join(SRC, 'index.js')

// ---- 1. read-only store opens a TEMP root with NO databases present --------
const tmp = mkdtempSync(join(tmpdir(), 'p4-t4-ro-'))
let created = []
try {
  mkdirSync(join(tmp, 'projects', 'workbench-v10', 'data'), { recursive: true })
  // Copy the real mapping so the resolver has something to resolve.
  mkdirSync(join(tmp, 'projects', 'workbench-v10'), { recursive: true })
  writeFileSync(join(tmp, 'projects', 'workbench-v10', 'mappings.json'),
    readFileSync(join(REPO, 'projects', 'workbench-v10', 'mappings.json')), 'utf8')

  const hostro = await import(pathToFileURL(HOST_RO_MOD).href)
  console.log(`host-readonly-store exports: ${Object.keys(hostro).join(', ')}`)

  const store = hostro.createReadOnlyStore({ root: tmp })
  const dataDir = join(tmp, 'projects', 'workbench-v10', 'data')
  created = existsSync(dataDir) ? readdirSync(dataDir) : []
  console.log(`[1] TEMP root with NO db -> files created in data dir: ${JSON.stringify(created)}`)

  // Does it report absence explicitly rather than an empty store?
  const absence = {}
  for (const fn of ['relationPresent', 'listOrAbsent', 'planReferencesOrAbsent', 'fourStateOrAbsent', 'commandProjectionOrAbsent', 'commandLinksOrAbsent', 'loopCountsOrAbsent']) {
    if (typeof store[fn] !== 'function') { absence[fn] = 'MISSING'; continue }
    try {
      const arg = fn === 'listOrAbsent' ? 'assignment' : (fn === 'planReferencesOrAbsent' || fn === 'fourStateOrAbsent') ? { missionId: '00000000-0000-4000-8000-000000000000' } : (fn === 'commandProjectionOrAbsent' ? { requestId: 'nope' } : (fn === 'commandLinksOrAbsent' ? { attemptId: 'nope' } : undefined))
      const r = store[fn](arg)
      absence[fn] = r === null || r === undefined ? 'null' : JSON.stringify(r).slice(0, 150)
    } catch (e) {
      absence[fn] = `THREW ${e.code ?? e.name}: ${String(e.message).slice(0, 90)}`
    }
  }
  for (const [k, v] of Object.entries(absence)) console.log(`    ${k} -> ${v}`)

  // And a real attempt to write must be refused.
  try {
    store.relations?.create?.({ kind: 'assignment' })
    console.log('[2] write attempt: NOT refused (unexpected)')
  } catch (e) {
    console.log(`[2] write attempt refused: ${e.code ?? e.name}: ${String(e.message).slice(0, 120)}`)
  }
  const after = existsSync(dataDir) ? readdirSync(dataDir) : []
  console.log(`[2] files in data dir after write attempt: ${JSON.stringify(after)} (unchanged=${JSON.stringify(after) === JSON.stringify(created)})`)
} finally {
  rmSync(tmp, { recursive: true, force: true })
}

// ---- 2. route registration in index.js -------------------------------------
const idx = readFileSync(INDEX, 'utf8')
const hasRoute = /relation-read/.test(idx) && /loop-read/.test(idx)
const hasReadOnlyImport = /host-readonly-store\.js/.test(idx)
const hasWriteCall = /\b(relations|loop)\.(create|update|linkTask|registerPlanReference|deliver|rework)\s*\(/.test(idx)
const hasModelOnRoute = /model-dispatch/.test(idx.slice(idx.indexOf('relationRead'), idx.indexOf('loopRead') + 200))
console.log(`[3] index.js: route present=${hasRoute} read-only import=${hasReadOnlyImport} write-call on route path=${hasWriteCall} model-dispatch near route=${hasModelOnRoute}`)

// ---- 3. error taxonomy -----------------------------------------------------
const codes = [...idx.matchAll(/code:\s*'([A-Z_]+)'/g)].map(m => m[1])
console.log(`[4] dedicated fault codes in index.js: ${[...new Set(codes)].sort().join(', ')}`)
const genericFallback = /'不支持的操作'/.test(idx)
console.log(`[4] generic fallback '不支持的操作' still present (expected, for OTHER actions): ${genericFallback}`)
const faultResp = /function storeFaultResponse/.test(idx)
const noFlatten = /never flattened into a 200/.test(idx)
console.log(`[4] storeFaultResponse present=${faultResp}  no-flatten-to-200 documented=${noFlatten}`)
