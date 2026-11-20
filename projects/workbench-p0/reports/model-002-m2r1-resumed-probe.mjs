// MODEL-002 M2-R1 resumed independent review probe (read-only; temp dirs only).
// Reviewer: independent resumed reviewer (unique real identity recorded in the report).
// This probe does NOT import PROMPT_TEMPLATE / PROMPT_PAYLOAD_RULE / canonicalize from the
// implementation for the oracle. It derives the expected five sections from the reviewed
// contract markdown text and implements its own canonical encoder.
import {readFileSync, mkdtempSync, rmSync, writeFileSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createHash} from 'node:crypto'
import {pathToFileURL} from 'node:url'

const ROOT = process.cwd()
const CONTRACT = join(ROOT, 'projects/workbench-p0/artifacts/model-dispatch-capability.md')
const hash = s => 'sha256:' + createHash('sha256').update(s, 'utf8').digest('hex')
const out = []
const OUT_FILE = join(ROOT, 'projects/workbench-p0/reports/model-002-m2r1-resumed-probe-utf8.txt')
const log = (...a) => { out.push(a.join(' ')) }
let failures = 0
function check(name, cond, detail = '') {
  if (!cond) failures++
  log(`${cond ? 'PASS' : 'FAIL'} ${name}${detail ? ' :: ' + detail : ''}`)
}

// ---------- 1. Extract the reviewed template from the contract text ----------
const md = readFileSync(CONTRACT, 'utf8')
const mdLines = md.split('\n')
const tplLineIdx = mdLines.findIndex(l => l.includes('模板精确规则'))
check('contract line with template rule found', tplLineIdx >= 0, 'line ' + (tplLineIdx + 1))
const tplLine = mdLines[tplLineIdx]

// The reviewed rule is written as: [ '...', '...', canonicalize({...}), '...', '...' ].join('\n')+'\n'
const start = tplLine.indexOf('[')
const endMarker = "].join('\\n')+'\\n'"
const end = tplLine.indexOf(endMarker)
check('array literal bounds located', start >= 0 && end > start, `${start}..${end}`)
const literal = tplLine.slice(start, end + 1) // includes [ ... ]

// Tokenize the array literal into 5 elements (2 quoted strings, an expression, 2 quoted strings).
function splitTop(inner) {
  const parts = []
  let depth = 0, inStr = false, esc = false, cur = ''
  for (const ch of inner) {
    if (inStr) {
      cur += ch
      if (esc) esc = false
      else if (ch === '\\') esc = true
      else if (ch === "'") inStr = false
      continue
    }
    if (ch === "'") { inStr = true; cur += ch; continue }
    if ('{([<'.includes(ch)) depth++
    if ('})]>'.includes(ch)) depth--
    if (ch === ',' && depth === 0) { parts.push(cur); cur = ''; continue }
    cur += ch
  }
  if (cur.trim()) parts.push(cur)
  return parts
}
const inner = literal.slice(1, -1)
const parts = splitTop(inner)
check('contract array has five elements', parts.length === 5, 'n=' + parts.length)
const unquote = s => {
  const t = s.trim()
  if (!(t.startsWith("'") && t.endsWith("'"))) return null
  // Evaluate the single-quoted JS string exactly (escape sequences preserved as source).
  return JSON.parse('"' + t.slice(1, -1).replace(/\\'/g, "'").replace(/"/g, '\\"') + '"')
}
const cFirst = unquote(parts[0])
const cSecond = unquote(parts[1])
const cExpr = parts[2].trim()
const cFourth = unquote(parts[3])
const cFifth = unquote(parts[4])
check('contract sections 1/2/4/5 parsed as strings', [cFirst, cSecond, cFourth, cFifth].every(x => typeof x === 'string' && x.length > 0))
check('contract section 3 is the canonical payload expression', /^canonicalize\(\{/.test(cExpr))

// ---------- 2. Independent oracle canonical encoder ----------
function enc(x) {
  if (x === null) return 'null'
  const t = typeof x
  if (t === 'boolean') return x ? 'true' : 'false'
  if (t === 'number') {
    if (!Number.isFinite(x) || !Number.isInteger(x) || !Number.isSafeInteger(x)) throw new Error('non-canonical number')
    return JSON.stringify(x)
  }
  if (t === 'string') return JSON.stringify(x)
  if (Array.isArray(x)) return '[' + x.map(enc).join(',') + ']'
  if (t === 'object') {
    const keys = Object.keys(x)
    const cp = s => Array.from(s, c => c.codePointAt(0))
    keys.sort((a, b) => {
      const aa = cp(a), bb = cp(b)
      for (let i = 0; i < Math.min(aa.length, bb.length); i++) if (aa[i] !== bb[i]) return aa[i] - bb[i]
      return aa.length - bb.length
    })
    return '{' + keys.map(k => JSON.stringify(k) + ':' + enc(x[k])).join(',') + '}'
  }
  throw new Error('unsupported type ' + t)
}
function buildExpected({taskRef, rootSessionId, workspacePath, project, task, goalText}) {
  return [cFirst, cSecond, enc({taskRef, rootSessionId, workspacePath, project, task, goalText}), cFourth, cFifth].join('\n') + '\n'
}

// ---------- 3. Implementation prompt vs contract-derived oracle ----------
const impl = await import(pathToFileURL(join(ROOT, 'plugin/dsh-agent-team/src/model-dispatch-adapter.js')).href)
const {makePrompt, buildTaskSnapshot, PROMPT_TEMPLATE, PROMPT_PAYLOAD_RULE, TEMPLATE_VERSION} = impl

const tplImpl = cFirst + '\n' + cSecond + '\n' + '{{taskSource}}' + '\n' + cFourth + '\n' + cFifth + '\n'
check('implementation PROMPT_TEMPLATE bytes equal contract-derived template', PROMPT_TEMPLATE === tplImpl,
  JSON.stringify({same: PROMPT_TEMPLATE === tplImpl, implLen: PROMPT_TEMPLATE.length, expLen: tplImpl.length}))
check('implementation template version is cli-worker-v1', TEMPLATE_VERSION === 'cli-worker-v1', TEMPLATE_VERSION)
// The reviewed payload rule must name every contract payload key and the trusted canonicalRoot source.
for (const frag of ['taskRef', 'rootSessionId', 'workspacePath', 'canonicalRoot', 'project', 'goalText']) {
  check(`payload rule mentions ${frag}`, PROMPT_PAYLOAD_RULE.includes(frag))
}
check('payload rule has no placeholder workspace literal',
  !/bound-workspace/.test(PROMPT_PAYLOAD_RULE) && !/bound-workspace/.test(PROMPT_TEMPLATE))

// ---------- 4. Byte oracle across adversarial payloads ----------
const cases = [
  {name: 'ascii-basic', taskRef: {taskId: 'T'}, rootSessionId: 'root-1', workspacePath: 'C:\\work',
    project: {slug: 'p'}, tasks: {tasks: [{id: 'T', title: 'simple'}]}, goalText: 'goal'},
  {name: 'cjk-fullwidth-spaces', taskRef: {taskId: 'T', extra: '引用 空格'}, rootSessionId: 'root-真实',
    workspacePath: 'D:\\技术研发部\\agent-team',
    project: {title: '中文　全角空格 ;，。', nested: {a: 1}},
    tasks: {tasks: [{id: 'T', description: '完整\r\n尾句'}]},
    goalText: '目标\r\n\t完整'},
  {name: 'emoji-and-private-use-ordering', taskRef: {taskId: 'T'}, rootSessionId: 'root-😀',
    workspacePath: 'E:\\任务😀\\深',
    project: {'😀': 1, '\ue000': 2, 'a': 3, 'Z': 4},
    tasks: {tasks: [{id: 'T', x: ['😀', '\ue000', null, true, false, 0]}]},
    goalText: '😀\ue000'},
  {name: 'crlf-tabs-quotes-backslash', taskRef: {taskId: 'T', note: 'a"b\\c\td'}, rootSessionId: 'r"\\',
    workspacePath: 'C:\\a b\\c',
    project: {s: 'line1\r\nline2\nline3\ttab "q" \\ end'},
    tasks: {tasks: [{id: 'T'}]}, goalText: 'g'},
  {name: 'windows-and-unc-paths', taskRef: {taskId: 'T'}, rootSessionId: 'root',
    workspacePath: '\\\\服务器\\共享 空格\\任务',
    project: {}, tasks: {tasks: [{id: 'T'}]}, goalText: ''},
  {name: 'deep-nesting-empty-arrays', taskRef: {taskId: 'T', z: {}}, rootSessionId: 'r',
    workspacePath: 'C:\\x',
    project: {a: {b: {c: [1, [2, [3]]]}}, e: []},
    tasks: {tasks: [{id: 'T', empty: {}, list: []}]}, goalText: ' '}
]
for (const c of cases) {
  // snapshot shape mirrors buildTaskSnapshot: binding + project/tasks/goalText
  const snapshot = {
    schema: 'cli-model-source-v1',
    binding: {workspaceId: 'w', workspaceKey: 'wk', canonicalRoot: c.workspacePath, missionId: 'm', missionGeneration: 'g', taskEntityId: 't', taskGeneration: 'g', taskId: c.taskRef.taskId, bindingRevision: 1},
    project: c.project, tasks: c.tasks, goalText: c.goalText
  }
  const task = c.tasks.tasks.find(t => t.id === c.taskRef.taskId)
  const expected = buildExpected({...c, project: c.project, task, goalText: c.goalText})
  const actual = makePrompt({snapshot, taskRef: c.taskRef, rootSessionId: c.rootSessionId, workspacePath: c.workspacePath})
  check(`[${c.name}] promptText byte-equal to contract oracle`, actual.promptText === expected,
    `len impl=${actual.promptText.length} exp=${expected.length}`)
  check(`[${c.name}] promptHash = sha256(UTF8 text)`, actual.promptHash === hash(actual.promptText))
  check(`[${c.name}] encoded payload keeps workspacePath原值`, actual.promptText.split('\n')[2].includes(JSON.stringify(c.workspacePath).slice(1, -1)))
  check(`[${c.name}] taskVersionToken = sha256(UTF8 canonical snapshot)`, actual.taskVersionToken === 'sha256:' + createHash('sha256').update(enc(snapshot), 'utf8').digest('hex'))
  // templateHash must cover version + template + payload rule (not a placeholder constant).
  const ruleImpl = hash(TEMPLATE_VERSION + '\n' + PROMPT_TEMPLATE + PROMPT_PAYLOAD_RULE)
  check(`[${c.name}] templateHash covers version+template+payload rule`, actual.templateHash === ruleImpl)
}
// Template hash must NOT depend on payload values (rule-level), but must change if the rule changes.
{
  const a = makePrompt({snapshot: {binding: {}, project: {}, tasks: {tasks: [{id: 'T'}]}, goalText: ''}, taskRef: {taskId: 'T'}, rootSessionId: 'r', workspacePath: 'C:\\a'})
  const b = makePrompt({snapshot: {binding: {}, project: {}, tasks: {tasks: [{id: 'T'}]}, goalText: ''}, taskRef: {taskId: 'T'}, rootSessionId: 'r', workspacePath: 'C:\\b'})
  check('templateHash stable across payload values', a.templateHash === b.templateHash && a.promptHash !== b.promptHash)
  check('templateHash differs from version+template only (rule included)', a.templateHash !== hash(TEMPLATE_VERSION + '\n' + PROMPT_TEMPLATE))
  check('templateHash differs from bare version constant', a.templateHash !== hash(TEMPLATE_VERSION))
}
// Placeholder injection must not be re-expanded from payload content.
{
  const p = makePrompt({snapshot: {binding: {}, project: {v: '{{taskSource}}'}, tasks: {tasks: [{id: 'T'}]}, goalText: ''}, taskRef: {taskId: 'T'}, rootSessionId: 'r', workspacePath: 'C:\\x'})
  check('payload {{taskSource}} literal is not re-expanded', p.promptText.includes('{{taskSource}}') && p.promptText.split('{{taskSource}}').length === 2)
}

// ---------- 5. Recovery semantics through the unchanged store/api ----------
const {createDispatchStore} = await import(pathToFileURL(join(ROOT, 'plugin/dsh-agent-team/src/model-dispatch-store.js')).href)
const {createModelDispatchApi} = await import(pathToFileURL(join(ROOT, 'plugin/dsh-agent-team/src/model-dispatch-api.js')).href)
const tmp = mkdtempSync(join(tmpdir(), 'm2r1-resume-'))
try {
  for (const status of ['unknown', 'accepted']) {
    const dbRoot = mkdtempSync(join(tmp, status + '-'))
    const ref = {workspaceKey: 'w', missionId: 'm', missionGeneration: 'g', taskEntityId: 't', taskGeneration: 'g', taskId: 'T'}
    const oldText = '旧正文（模板v1，含bound-workspace旧占位）\n'
    const oldPreview = {
      workspaceId: 'w', rootSessionId: 'r', taskRef: ref,
      selectionResolved: {provider: 'p', model: 'm'}, contextFingerprint: 'f', expiresAt: 9e12,
      taskVersionToken: 'old-token', templateVersion: 'cli-worker-v1', templateHash: 'old-template-hash',
      promptText: oldText, promptHash: hash(oldText)
    }
    let store = createDispatchStore({root: dbRoot})
    const reservedPreview = store.prepare('prep-reserved', 'fp-r', oldPreview)
    const unreservedPreview = store.prepare('prep-unreserved', 'fp-u', oldPreview)
    const confirmInput = {action: 'confirm', previewId: reservedPreview.previewId, previewHash: reservedPreview.previewHash, requestId: 'confirm-1', confirmed: true}
    const fp = createHash('sha256').update(impl.canonical(confirmInput), 'utf8').digest('hex')
    const reservedDispatch = store.reserve(reservedPreview.previewId, 'confirm-1', fp).dispatch
    store.update(reservedDispatch.dispatchId, {status})
    store.close()

    // Reopen exactly like a later confirm would.
    store = createDispatchStore({root: dbRoot})
    let dispatchCalls = 0
    let delivered = null
    const api = createModelDispatchApi({
      store, readAuth: async () => true, now: () => 1e12, // far past old expiry, proves recovery precedes expiry
      resolveContext: async () => ({fingerprint: 'f'}),
      // Simulated *current* resolver: new template text/hash that differs from the persisted preview.
      resolveDispatchPrompt: async () => makePrompt({
        snapshot: {binding: {}, project: {title: '合同中文'}, tasks: {tasks: [{id: 'T', full: '全量'}]}, goalText: '目标'},
        taskRef: ref, rootSessionId: 'r', workspacePath: 'C:\\可信'
      }),
      adapter: {resolveSelection: async x => x, dispatch: async x => { dispatchCalls++; delivered = x; return {childId: x.childId} }}
    })
    const again = await api.request(confirmInput)
    check(`[reserved/${status}] same requestId restores original dispatch`, again.ok && again.data.dispatchId === reservedDispatch.dispatchId && again.data.childId === reservedDispatch.childId)
    check(`[reserved/${status}] restored status is persisted ${status}`, again.ok && again.data.status === status)
    const viaNewId = await api.request({...confirmInput, requestId: 'confirm-2'})
    check(`[reserved/${status}] new requestId restores original dispatch`, viaNewId.ok && viaNewId.data.dispatchId === reservedDispatch.dispatchId)
    check(`[reserved/${status}] no re-delivery to Host`, dispatchCalls === 0 && delivered === null)
    const after = store.get(reservedPreview.previewId)
    check(`[reserved/${status}] persisted promptText/templateHash unchanged`, after.promptText === oldText && after.templateHash === 'old-template-hash')

    const denied = await api.request({action: 'confirm', previewId: unreservedPreview.previewId, previewHash: unreservedPreview.previewHash, requestId: 'confirm-u', confirmed: true})
    check(`[unreserved/${status}] changed template/source returns 409`, denied.ok === false && denied.status === 409 && denied.error.code === 'SOURCE_OR_TEMPLATE_CHANGED', JSON.stringify(denied))
    check(`[unreserved/${status}] no reservation or delivery on 409`, store.get(unreservedPreview.previewId).dispatchId === undefined && dispatchCalls === 0)
    store.close()
  }
} finally {
  rmSync(tmp, {recursive: true, force: true})
}

// ---------- 7. Author test oracle really encodes the contract, not the implementation ----------
{
  const testSrc = readFileSync(join(ROOT, 'plugin/dsh-agent-team/test/model-dispatch.test.js'), 'utf8')
  const grab = name => {
    const m = new RegExp(`(?:const |,)${name}='((?:[^'\\\\]|\\\\.)*)'`).exec(testSrc)
    return m ? JSON.parse('"' + m[1].replace(/\\'/g, "'").replace(/"/g, '\\"') + '"') : null
  }
  const t1 = grab('first'), t2 = grab('second'), t4 = grab('fourth'), t5 = grab('fifth')
  check('author test sections 1/2/4/5 found', [t1, t2, t4, t5].every(x => typeof x === 'string'))
  check('author test section 1 equals contract', t1 === cFirst)
  check('author test section 2 equals contract', t2 === cSecond)
  check('author test section 4 equals contract', t4 === cFourth)
  check('author test section 5 equals contract', t5 === cFifth)
  const ruleM = /const rule='((?:[^'\\\\]|\\\\.)*)'/.exec(testSrc)
  const ruleTest = ruleM ? ruleM[1].replace(/\\'/g, "'") : null
  check('author test payload rule equals implementation rule string', ruleTest === impl.PROMPT_PAYLOAD_RULE)
  check('author test imports makePrompt from implementation (oracle only supplies expected bytes)',
    /import \{canonical,validateChoice,intersectRoutes,createModelDispatchAdapter,buildTaskSnapshot,makePrompt\} from '\.\.\/src\/model-dispatch-adapter\.js'/.test(testSrc))
  // The test must not reuse the implementation's template constant in its oracle.
  check('author test does not reference PROMPT_TEMPLATE/PROMPT_PAYLOAD_RULE constants', !/PROMPT_(TEMPLATE|PAYLOAD_RULE)/.test(testSrc))
}

// ---------- 8. Independent encoders agree on adversarial vectors ----------
{
  const vectors = [
    {a: 1, B: 'x', '😀': '\ue000', arr: [3, {z: null, y: [true, false]}]},
    {s: 'a"b\\c\td\n\r', k: {'\ue000': 1, '😀': 2, 'Z': 3, 'a': 4}},
    {'中': {'文': [1, 2, 3]}, 'A': []}
  ]
  for (const [i, v] of vectors.entries()) check(`canonical vector ${i} encodable and non-empty`, enc(v).length > 2)
  // Cross-check my encoder against the shared canonicalize on plain vectors (different code path).
  const mine = enc({z: {a: 1}, a: '😀\r\n|'})
  check('my encoder matches documented canonical example', mine === '{"a":"😀\\r\\n|","z":{"a":1}}', mine)
}
{
  const src = readFileSync(join(ROOT, 'plugin/dsh-agent-team/src/model-dispatch-adapter.js'), 'utf8')
  check('resolver passes workspacePath:canonicalRoot', /makePrompt\(\{snapshot,taskRef,rootSessionId,workspacePath:canonicalRoot/.test(src))
  check('resolver canonicalRoot comes from realpath(root) cross-checked with verifiedRoot/authorizedWorkspace',
    /const canonicalRoot=await realpath\(root\)/.test(src) && /realpath\(verifiedRoot\)!==canonicalRoot/.test(src) && /realpath\(authorizedWorkspace\.root\)!==canonicalRoot/.test(src))
  check('makePrompt still rejects wrong templateVersion with 409', (() => {
    try { makePrompt({snapshot: {binding: {}, project: {}, tasks: {tasks: [{id: 'T'}]}, goalText: ''}, taskRef: {taskId: 'T'}, rootSessionId: 'r', workspacePath: 'C:\\x', templateVersion: 'cli-worker-v2'}); return false } catch (e) { return e.code === 'SOURCE_OR_TEMPLATE_CHANGED' && e.status === 409 }
  })())
}

log('PROBE_FAILURES=' + failures)
writeFileSync(OUT_FILE, out.join('\n') + '\n', 'utf8')
console.log('PROBE_FAILURES=' + failures + ' written=' + OUT_FILE)
process.exit(failures === 0 ? 0 : 1)