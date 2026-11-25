// P4-02 MUTATION test — proves the route-level guards really discriminate.
//
// Discipline (contract §6.5): a mutant must be caught by an ASSERTION, not by a
// SyntaxError. Every mutant below is a SEMANTIC change to the installed
// src/index.js copy in a TEMP directory; the real route harness is then run
// against the mutant and MUST fail an assertion.
//
// Nothing here touches the real installed package: the mutant is a TEMP copy.
const path = require('path')
const fs = require('fs')
const os = require('os')
const { execFileSync } = require('child_process')

const INSTALLED = process.env.P4_INSTALLED
const WORKSPACE = process.env.P4_WORKSPACE
const HARNESS = path.resolve(__dirname, 'p4-verify-route.cjs')
const NOWRITE_HARNESS = path.resolve(__dirname, 'p4-verify-readonly-nowrite.cjs')

function log(...a) { console.log(...a) }

// Each mutant: a name, the file it mutates, and the (search, replace) pair.
const MUTANTS = [
  {
    name: 'M1-flatten-error-code-to-200',
    // A route that swallows the store fault and returns 200 — the exact
    // failure mode the contract forbids ("不得统一包成 200").
    file: 'index.js',
    from: 'let code = typeof error?.code === \'string\' && error.code ? error.code : null',
    to: 'let code = \'SWALLOWED\'',
  },
  {
    name: 'M2-drop-the-new-actions',
    // The route that was never registered — the whole point of the batch.
    file: 'index.js',
    from: "if (body.action === 'relation-read' || body.action === 'loop-read') {",
    to: "if (false) {",
  },
  {
    name: 'M3-drop-the-readonly-marker',
    // The mutant's INTENT is "the response no longer says readOnly:true".
    // It therefore rewrites ONLY the readOnly property, leaving the rest of
    // the scope object untouched.
    //
    // It used to replace the whole scope literal. That made the mutant
    // brittle: the scope literal changed when L-12 replaced the stale
    // `evidenceLevel:'module-level'` with a runtime-derived
    // `{...scopeEvidence}`, and the mutation test then failed with
    // MUTANT_SETUP_FAIL ("search text not found") even though the plugin was
    // fine. A mutant must fail because the ASSERTION catches it, never
    // because the harness could not find its search text. Narrowing the
    // search to the property under test keeps the intent and removes that
    // coupling.
    file: 'index.js',
    from: 'readOnly: true, wiring:',
    to: 'readOnly: false, wiring:',
  },
  {
    name: 'M4-ignore-the-mission-filter',
    // A route that lists every record regardless of the requested mission —
    // a scope leak.
    file: 'index.js',
    from: 'if (body.missionId !== undefined && body.missionId !== null) filter.missionId = text(body.missionId, \'missionId\', 200)',
    to: 'if (body.missionId !== undefined && body.missionId !== null) filter.missionId = text(body.missionId, \'missionId\', 200); filter.all = true',
  },
  {
    name: 'M5-break-the-wiring-marker',
    file: 'index.js',
    from: "wiring: 'P4-02-host-wiring',",
    to: "wiring: 'unknown',",
  },
  {
    name: 'M6-regress-to-the-write-store',
    // The regression this batch exists to prevent: going back to
    // `createRelationStore`, which CREATES the database inside the workspace
    // on a purely read request. The no-write guard must catch it.
    file: 'index.js',
    from: 'const store = createReadOnlyStore({ root })',
    to: 'const store = createRelationStore({ root, resolver })',
  },
]

function runHarness(installedDir) {
  try {
    const out = execFileSync(process.execPath, [HARNESS], {
      env: { ...process.env, P4_INSTALLED: installedDir, P4_WORKSPACE: WORKSPACE },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || ''), status: e.status }
  }
}

function runGuard(installedDir) {
  try {
    const out = execFileSync(process.execPath, [NOWRITE_HARNESS], {
      env: { ...process.env, P4_INSTALLED: installedDir, P4_WORKSPACE: WORKSPACE },
      encoding: 'utf8',
      stdio: ['ignore', 'pipe', 'pipe'],
    })
    return { ok: true, out }
  } catch (e) {
    return { ok: false, out: (e.stdout || '') + (e.stderr || ''), status: e.status }
  }
}

function main() {
  // ---- baseline: the REAL installed package must PASS ---------------------
  const base = runHarness(INSTALLED)
  if (!base.ok) {
    log('BASELINE_FAIL the unmutated installed package did not pass the harness')
    log(base.out)
    process.exit(1)
  }
  log('BASELINE_PASS unmutated installed package passes the route harness')
  const baseGuard = runGuard(INSTALLED)
  if (!baseGuard.ok) {
    log('BASELINE_FAIL the unmutated installed package did not pass the no-write guard')
    log(baseGuard.out)
    process.exit(1)
  }
  log('BASELINE_PASS unmutated installed package passes the no-write guard')

  let caught = 0
  for (const m of MUTANTS) {
    // Build a TEMP mutant package. The mutant directory is created INSIDE the
    // installed package's own parent (the profile's node_modules) so Node can
    // still resolve the plugin's real dependencies (`@deepseek-ai/schemastery`)
    // by walking up to node_modules — otherwise the mutant would fail to LOAD,
    // and a load crash is not a discriminating assertion.
    const nmDir = path.dirname(INSTALLED)
    const tmp = fs.mkdtempSync(path.join(nmDir, '.p4-mutant-'))
    fs.mkdirSync(path.join(tmp, 'src'), { recursive: true })
    const srcDir = path.join(INSTALLED, 'src')
    for (const f of fs.readdirSync(srcDir)) {
      const s = path.join(srcDir, f)
      if (fs.statSync(s).isDirectory()) continue
      fs.copyFileSync(s, path.join(tmp, 'src', f))
    }
    // The package.json declares "type": "module" — without it the mutant
    // would fail to LOAD (a crash), and a crash is not a discriminating
    // assertion. Copy it so the mutant fails for the intended reason.
    const pkg = path.join(INSTALLED, 'package.json')
    if (fs.existsSync(pkg)) fs.copyFileSync(pkg, path.join(tmp, 'package.json'))
    const target = path.join(tmp, 'src', m.file)
    const text0 = fs.readFileSync(target, 'utf8')
    if (!text0.includes(m.from)) {
      log('MUTANT_SETUP_FAIL', m.name, 'search text not found in', m.file)
      process.exit(1)
    }
    let mutated = text0.replace(m.from, m.to)
    // M6 replaces the read-only accessor with the write store, so the mutant
    // must import it. Without the import the mutant would fail with a
    // ReferenceError — a crash, not an assertion — and would not prove
    // anything.
    if (m.name === 'M6-regress-to-the-write-store' && !mutated.includes('createRelationStore,')) {
      mutated = mutated.replace(
        "import { createMappingResolver, KINDS } from './relation-store.js'",
        "import { createRelationStore, createMappingResolver, KINDS } from './relation-store.js'",
      )
    }
    fs.writeFileSync(target, mutated, 'utf8')

    // The no-write guard is the assertion that catches the write-store
    // regression; the route harness is the assertion for the others. Run BOTH
    // against every mutant and require that at least one fails by assertion.
    const routeRes = runHarness(tmp)
    const guardRes = runGuard(tmp)
    if (routeRes.ok && guardRes.ok) {
      log('MUTANT_SURVIVED', m.name, '— the guard did NOT discriminate')
      process.exit(1)
    }
    const combined = routeRes.out + '\n' + guardRes.out
    const byAssertion = combined.includes('ASSERT_FAIL')
    const byNamed = combined.includes('NAMED_FAIL') || combined.includes('BASELINE_FAIL')
    const kind = byAssertion ? 'ASSERTION' : (byNamed ? 'NAMED_ASSERTION' : 'UNKNOWN')
    if (!byAssertion && !byNamed) {
      log('MUTANT_FAIL_MODE', m.name, 'failed for a non-assertion reason — the guard may not discriminate')
      log(combined.split('\n').slice(-12).join('\n'))
      process.exit(1)
    }
    caught++
    log('MUTANT_CAUGHT', m.name, 'by', kind, '(route=' + (routeRes.ok ? 'pass' : 'fail') + ', nowrite=' + (guardRes.ok ? 'pass' : 'fail') + ')')
    fs.rmSync(tmp, { recursive: true, force: true })
  }
  log('ALL_MUTANTS_CAUGHT', caught, '/', MUTANTS.length)
}

main()
