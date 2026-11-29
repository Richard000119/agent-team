// Replay the operator's real on-disk state through the current service stack.
//
// The live host refuses WORKSPACE_FORBIDDEN on every bind because the workspace
// registry record it hands out does not publish `sessionIds`; the strict test in
// validateRoot read that silence as a denial. This script replays the exact
// operations stored in .agent-team-session-roots/roots.sqlite3 against a fake
// host built from the real registry row and the real session header, so the
// before/after difference is measurable instead of argued.
//
//   node scripts/replay-user-state.mjs            # current source tree
//   node scripts/replay-user-state.mjs --old      # the previously installed generation
//
// It copies the ledger into a temp root and never writes to the real one.

import {copyFileSync, mkdtempSync, mkdirSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {DatabaseSync} from 'node:sqlite'

const REAL_ROOT = 'D:\\06_personal\\agent-team'
const WORKSPACE_ID = '92ab26c6-5281-4d56-9cb8-3247acdde1db'
const SESSION_ID = 'session-d742c7c1-bb5d-4c10-a93d-356159bfab99'
const PYTHON = 'C:\\Users\\Administrator\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const OLD_GENERATION = 'C:\\Users\\Administrator\\AppData\\Roaming\\dsh-desktop\\harness\\profiles\\.generations\\live\\dsh-agent-team+0.7.0-rc.3+47575a15095f\\node_modules\\dsh-agent-team'

const useOld = process.argv.includes('--old')
const srcRoot = useOld ? OLD_GENERATION : new URL('..', import.meta.url).pathname.replace(/^\//, '')

const importFrom = (base, file) => import(new URL(`file:///${base.replace(/\\/g, '/')}/src/${file}`).href)

const {createRootSessionService} = await importFrom(srcRoot, 'session-root-service.js')
const {createSessionRootStore} = await importFrom(srcRoot, 'session-root-store.js')
const {createWorkspaceContextFactory} = await importFrom(srcRoot, 'workspace-context.js')

console.log(`code under test: ${useOld ? 'OLD generation 47575a15095f' : 'current source tree'}`)
console.log(`source         : ${srcRoot}`)

// --- fake host ---------------------------------------------------------------
// The registry record deliberately mirrors the live shape: id + path only. The
// real host rows carry sessionIds in storage, but the record handed to plugins
// does not always include it, which is exactly the condition under test.
const workspaceRow = (withSessionIds) => withSessionIds
  ? {id: WORKSPACE_ID, path: REAL_ROOT, title: 'agent-team', sessionIds: [SESSION_ID]}
  : {id: WORKSPACE_ID, path: REAL_ROOT, title: 'agent-team'}

const calls = {inspect: 0, create: 0, select: 0}
const host = {
  async inspect(id) {
    calls.inspect += 1
    if (id !== SESSION_ID) throw Object.assign(new Error('not found'), {code: 'session/not-found'})
    return {
      meta: {id, cwd: REAL_ROOT},
      inheritedEventCount: 0,
      events: [{type: 'model/selection', data: {provider: 'docode', model: 'gpt-6.1-sol'}}],
    }
  },
  async list() {
    return {items: [{sessionId: SESSION_ID, cwd: REAL_ROOT, agentAvailable: true, running: false, blank: false, updatedAt: Date.now()}]}
  },
  async events() { return {records: [], hasMore: false} },
  async create(input) { calls.create += 1; return {sessionId: input.sessionId} },
  async selectModel(input) { calls.select += 1; return {selected: input} },
}

function serviceWith({withSessionIds, cwdForSession = REAL_ROOT, root}) {
  const registry = {get: id => (id === WORKSPACE_ID ? workspaceRow(withSessionIds) : undefined), list: () => [workspaceRow(withSessionIds)], archivedSessionIds: []}
  const sessions = {
    async inspect(id) {
      calls.inspect += 1
      const value = await host.inspect(id)
      return {...value, meta: {...value.meta, cwd: cwdForSession}}
    },
  }
  const lookup = name => ({sessionController: {...host, inspect: sessions.inspect}, llm: {resolveCallConfig: async v => v}})[name]
  const contexts = createWorkspaceContextFactory({registry, controlRoot: root, python: PYTHON, lookup})
  const store = createSessionRootStore({root})
  const service = createRootSessionService({lookup, registry, store, authorizeWorkspace: (id, op) => contexts.resolveContext(id, op)})
  return {service, store, close: () => store.close()}
}

// --- replay the operator's real ledger --------------------------------------
function copyLedger() {
  const root = mkdtempSync(join(tmpdir(), 'replay-user-state-'))
  mkdirSync(join(root, '.agent-team-session-roots'), {recursive: true})
  copyFileSync(join(REAL_ROOT, '.agent-team-session-roots', 'roots.sqlite3'), join(root, '.agent-team-session-roots', 'roots.sqlite3'))
  return root
}

function storedOperations(root) {
  const db = new DatabaseSync(join(root, '.agent-team-session-roots', 'roots.sqlite3'))
  try {
    return db.prepare('SELECT operation_id, value FROM operations ORDER BY rowid').all().map(row => ({
      operationId: row.operation_id,
      state: JSON.parse(row.value).state,
      sessionId: JSON.parse(row.value).sessionId ?? null,
    }))
  } finally { db.close() }
}

const root = copyLedger()
const operations = storedOperations(root)
console.log(`\nledger: ${operations.length} stored operations (copied to ${root})`)
for (const op of operations) console.log(`  ${op.operationId.slice(0, 8)}  ${op.state.padEnd(9)}  ${op.sessionId ?? '—'}`)

const owner = {kind: 'owner'}
const results = []
const record = (label, ok, detail) => {
  results.push({label, ok})
  console.log(`${ok ? 'PASS' : 'FAIL'}  ${label}${detail ? `  — ${detail}` : ''}`)
}

// Case 1: the abandoned operation is still inspectable (the "查证会话操作" button).
{
  const h = serviceWith({withSessionIds: false, root})
  const op = operations.find(o => o.state === 'rejected' && o.sessionId)
  try {
    const out = await h.service.inspect(owner, {operationId: op.operationId})
    record('inspect(rejected op) survives a registry without sessionIds', out.operation.state === 'rejected', `state=${out.operation.state}`)
  } catch (error) {
    record('inspect(rejected op) survives a registry without sessionIds', false, `${error.code}`)
  } finally { h.close() }
}

// Case 2: "核对并复用" — the exact flow that returned WORKSPACE_FORBIDDEN 4 times.
{
  const h = serviceWith({withSessionIds: false, root})
  try {
    const out = await h.service.ensureRoot(owner, {operationId: 'replay-existing', workspaceId: WORKSPACE_ID, mode: 'existing', modelPolicy: 'preserve', sessionId: SESSION_ID})
    record('ensureRoot(existing) reuses the real session', out.operation.state === 'created' && out.sessionId === SESSION_ID, `state=${out.operation.state} modelState=${out.operation.modelState ?? '—'}`)
  } catch (error) {
    record('ensureRoot(existing) reuses the real session', false, `${error.code}${error.message && error.message !== error.code ? `: ${error.message}` : ''}`)
  } finally { h.close() }
}

// Case 3: binding the reused session.
{
  const h = serviceWith({withSessionIds: false, root})
  try {
    const out = await h.service.bindRoot(owner, {operationId: 'replay-bind', workspaceId: WORKSPACE_ID, slot: 'overall-commander', sessionId: SESSION_ID, expectedRevision: 0})
    record('bindRoot(overall-commander) accepts the real session', out.binding?.sessionId === SESSION_ID, `revision=${out.binding?.revision} modelState=${out.binding?.modelState}`)
  } catch (error) {
    record('bindRoot(overall-commander) accepts the real session', false, `${error.code}${error.message && error.message !== error.code ? `: ${error.message}` : ''}`)
  } finally { h.close() }
}

// Case 4: a published list that omits the session is a real contradiction.
{
  const caseRoot = copyLedger()
  const registry = {get: () => ({id: WORKSPACE_ID, path: REAL_ROOT, title: 'agent-team', sessionIds: []}), list: () => [], archivedSessionIds: []}
  const lookup = name => ({sessionController: host, llm: {resolveCallConfig: async v => v}})[name]
  const contexts = createWorkspaceContextFactory({registry, controlRoot: caseRoot, python: PYTHON, lookup})
  const store = createSessionRootStore({root: caseRoot})
  const service = createRootSessionService({lookup, registry, store, authorizeWorkspace: (id, op) => contexts.resolveContext(id, op)})
  try {
    const out = await service.ensureRoot(owner, {operationId: 'replay-forbidden', workspaceId: WORKSPACE_ID, mode: 'existing', modelPolicy: 'preserve', sessionId: SESSION_ID})
    // ensureRoot records a refusal on the operation instead of throwing, so the
    // assertion is on the recorded outcome, not on an exception.
    const refused = out.operation.state !== 'created' && out.operation.error?.code === 'WORKSPACE_FORBIDDEN'
    record('an empty published session list is still refused', refused, `state=${out.operation.state} error=${out.operation.error?.code ?? '—'} ${out.operation.error?.message ?? ''}`.trim())
  } catch (error) {
    record('an empty published session list is still refused', error.code === 'WORKSPACE_FORBIDDEN', `${error.code}${error.message && error.message !== error.code ? `: ${error.message}` : ''}`)
  } finally { store.close(); rmSync(caseRoot, {recursive: true, force: true}) }
}

// Case 5: a session whose published cwd contradicts the workspace is refused.
{
  const caseRoot = copyLedger()
  const h = serviceWith({withSessionIds: false, cwdForSession: 'D:\\06_personal\\projects', root: caseRoot})
  try {
    const out = await h.service.ensureRoot(owner, {operationId: 'replay-cwd', workspaceId: WORKSPACE_ID, mode: 'existing', modelPolicy: 'preserve', sessionId: SESSION_ID})
    const refused = out.operation.state !== 'created' && out.operation.error?.code === 'WORKSPACE_FORBIDDEN'
    record('a contradicting session cwd is still refused', refused, `state=${out.operation.state} error=${out.operation.error?.code ?? '—'} ${out.operation.error?.message ?? ''}`.trim())
  } catch (error) {
    record('a contradicting session cwd is still refused', error.code === 'WORKSPACE_FORBIDDEN', `${error.code}${error.message && error.message !== error.code ? `: ${error.message}` : ''}`)
  } finally { h.close(); rmSync(caseRoot, {recursive: true, force: true}) }
}

const failed = results.filter(r => !r.ok).length
console.log(`\n${results.length - failed}/${results.length} replay cases passed`)
rmSync(root, {recursive: true, force: true})
process.exitCode = failed === 0 ? 0 : 1
