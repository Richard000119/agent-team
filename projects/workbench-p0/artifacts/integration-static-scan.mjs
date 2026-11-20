// INTEGRATE-001: static runtime-reference scan of plugin/dsh-agent-team/src/*.
// READ-ONLY. Produces the "runtime-necessary file table" used to decide the
// package.json `files` whitelist. Does NOT import or execute the modules.
import { readdirSync, readFileSync, existsSync, statSync, writeFileSync } from 'node:fs'
import { join, dirname, resolve, relative, sep } from 'node:path'

const PLUGIN = 'D:\\技术研发部\\agent-team\\plugin\\dsh-agent-team'
const SRC = join(PLUGIN, 'src')

const files = readdirSync(SRC).filter((f) => statSync(join(SRC, f)).isFile())
const jsFiles = files.filter((f) => f.endsWith('.js'))
const pyFiles = files.filter((f) => f.endsWith('.py'))

const findings = []
const needed = new Set()
const externalDeps = new Set()
const notes = []

// --- 1. JS: relative import specifiers + import.meta.url relative resources ---
for (const f of jsFiles) {
  const abs = join(SRC, f)
  const text = readFileSync(abs, 'utf8')
  const relRefs = new Set()
  const extRefs = new Set()

  // static + dynamic import of a relative path
  const importRe = /(?:^|[\s;{(])import\s+(?:[\s\S]*?\sfrom\s+)?['"]([^'"]+)['"]|import\s*\(\s*['"]([^'"]+)['"]\s*\)/g
  let m
  while ((m = importRe.exec(text)) !== null) {
    const spec = m[1] || m[2]
    if (spec.startsWith('.')) relRefs.add(spec)
    else if (!spec.startsWith('node:')) extRefs.add(spec)
  }
  // bare side-effect import
  const sideEffectRe = /(?:^|[\s;])import\s+['"]([^'"]+)['"]/g
  while ((m = sideEffectRe.exec(text)) !== null) {
    const spec = m[1]
    if (spec.startsWith('.')) relRefs.add(spec)
    else if (!spec.startsWith('node:')) extRefs.add(spec)
  }
  // new URL('./x', import.meta.url) and fileURLToPath(new URL(...))
  const urlRe = /new\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g
  const urlRefs = []
  while ((m = urlRe.exec(text)) !== null) {
    urlRefs.push(m[1])
    if (m[1].startsWith('.')) relRefs.add(m[1])
  }
  // __dirname-style relative file loads via new URL without import.meta.url
  const urlNoMetaRe = /new\s+URL\(\s*['"]([^'"]+)['"]\s*,\s*import\.meta\.url\s*\)/g

  for (const spec of relRefs) {
    const target = resolve(SRC, spec)
    const rel = relative(PLUGIN, target).split(sep).join('/')
    if (!existsSync(target)) {
      findings.push({ file: `src/${f}`, kind: 'MISSING_RELATIVE_REF', spec, resolved: rel })
      continue
    }
    needed.add(rel)
    findings.push({ file: `src/${f}`, kind: 'relative_ref', spec, resolved: rel })
  }
  for (const spec of extRefs) {
    externalDeps.add(spec)
    findings.push({ file: `src/${f}`, kind: 'external_ref', spec })
  }
  if (urlRefs.length) findings.push({ file: `src/${f}`, kind: 'import_meta_url_targets', targets: urlRefs })
}

// --- 2. Python: relative sibling loads inside the .py sources ---
for (const f of pyFiles) {
  const abs = join(SRC, f)
  const text = readFileSync(abs, 'utf8')
  const withNameRe = /with_name\(\s*['"]([^'"]+)['"]\s*\)/g
  const specRe = /spec_from_file_location\(\s*['"][^'"]*['"]\s*,\s*([^)]+)\)/g
  let m
  const siblings = []
  while ((m = withNameRe.exec(text)) !== null) siblings.push(m[1])
  while ((m = specRe.exec(text)) !== null) {
    const arg = m[1].trim()
    if (/Path\(__file__\)/.test(arg)) {
      // sibling of __file__ -> same package directory, same name
      siblings.push(`__SELF__${f}`)
    }
  }
  for (const s of siblings) {
    if (s.startsWith('__SELF__')) {
      const target = join(SRC, s.replace('__SELF__', ''))
      const rel = relative(PLUGIN, target).split(sep).join('/')
      needed.add(rel)
      findings.push({ file: `src/${f}`, kind: 'py_sibling_self', resolved: rel })
    } else {
      const target = join(SRC, s)
      const rel = relative(PLUGIN, target).split(sep).join('/')
      if (!existsSync(target)) {
        findings.push({ file: `src/${f}`, kind: 'PY_MISSING_SIBLING', spec: s, resolved: rel })
        continue
      }
      needed.add(rel)
      findings.push({ file: `src/${f}`, kind: 'py_sibling_ref', spec: s, resolved: rel })
    }
  }
}

// --- 3. package.json declared entry points / exports ---
const pkg = JSON.parse(readFileSync(join(PLUGIN, 'package.json'), 'utf8'))
const entryRefs = []
const collect = (v) => {
  if (typeof v === 'string' && v.startsWith('.')) entryRefs.push(v)
  else if (v && typeof v === 'object') for (const x of Object.values(v)) collect(x)
}
collect(pkg.main)
collect(pkg.exports)
collect(pkg.dsh)
for (const r of entryRefs) {
  const target = resolve(PLUGIN, r)
  const rel = relative(PLUGIN, target).split(sep).join('/')
  if (!existsSync(target)) {
    findings.push({ file: 'package.json', kind: 'MISSING_ENTRY', spec: r, resolved: rel })
    continue
  }
  needed.add(rel)
  findings.push({ file: 'package.json', kind: 'entry_or_export', spec: r, resolved: rel })
}

// --- 4. cordis.patch.yml content references (bundle patch) ---
const patchRel = 'cordis.patch.yml'
if (existsSync(join(PLUGIN, patchRel))) {
  needed.add(patchRel)
  const patchText = readFileSync(join(PLUGIN, patchRel), 'utf8')
  findings.push({ file: patchRel, kind: 'bundle_patch_present', bytes: Buffer.byteLength(patchText) })
}

// --- 5. README + LICENSE are documentation/licence shipped by convention ---
needed.add('README.md')
needed.add('LICENSE')

// --- 6. lib/client.js: the pre-built client bundle shipped via package exports ---
if (existsSync(join(PLUGIN, 'lib/client.js'))) {
  needed.add('lib/client.js')
  findings.push({ file: 'lib/client.js', kind: 'prebuilt_client_bundle', bytes: statSync(join(PLUGIN, 'lib/client.js')).size })
}

// --- 7. explicit exclusion probes (must NOT be in the whitelist) ---
const EXCLUSION_PROBES = [
  'test', 'node_modules', 'projects', 'reports', 'artifacts', '__pycache__',
]
const srcListing = readdirSync(SRC)
const pycacheEntries = srcListing.filter((f) => f === '__pycache__')

const out = {
  generated_at: new Date().toISOString(),
  task: 'INTEGRATE-001',
  plugin_root: PLUGIN,
  method: 'static scan of import specifiers / new URL(...,import.meta.url) / Path(__file__).with_name(...) / package.json main+exports+dsh',
  js_files_scanned: jsFiles,
  py_files_scanned: pyFiles,
  runtime_necessary_files: [...needed].sort(),
  external_package_refs: [...externalDeps].sort(),
  findings,
  exclusion_probes: {
    src_pycache_present: pycacheEntries,
    note: 'src/__pycache__ exists in the WORKING TREE (pre-existing) but is NOT matched by a src/*.py or src/*.js glob; must be proven absent from the tarball.',
  },
  missing: findings.filter((f) => String(f.kind).startsWith('MISSING') || String(f.kind).startsWith('PY_MISSING')),
}

const outText = JSON.stringify(out, null, 2) + '\n'
if (process.argv[2]) {
  writeFileSync(process.argv[2], outText, { encoding: 'utf8' })
  process.stdout.write(`WROTE ${process.argv[2]}\n`)
} else {
  process.stdout.write(outText)
}
