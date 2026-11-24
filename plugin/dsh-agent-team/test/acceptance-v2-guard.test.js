import test from 'node:test'
import assert from 'node:assert/strict'
import { join, sep } from 'node:path'
import { mkdtempSync, rmSync, writeFileSync, readFileSync } from 'node:fs'
import { tmpdir } from 'node:os'

import { REPO_ROOT, auditWrite, writeAudit } from './acceptance-v2-fixtures.mjs'

// Regression tests for the Windows repo-subpath defect in auditWrite.
//
// THE DEFECT (measured in round 12):
//
//   const insideRepo = resolved === REPO_ROOT || resolved.startsWith(REPO_ROOT + '/')
//
// REPO_ROOT comes from resolve(), so on Windows it is a BACKSLASH path.
// REPO_ROOT + '/' therefore has a different separator than any child
// path, so startsWith was FALSE for every child path and the guard did
// not fire:
//
//   child      startsWith(REPO_ROOT + '/') = false   <-- the guard
//              startsWith(REPO_ROOT + sep) = true    <-- what it should be
//
// The consequence: a write into the real workspace's SUBTREE was
// accepted by the guard. Only the repository root itself was rejected.
//
// These tests pin the corrected behaviour. They must FAIL against the
// pre-fix expression and PASS against the fixed one — that asymmetry is
// what makes them load-bearing rather than decorative.

test('R-12: auditWrite rejects a write into a repository SUBPATH', () => {
  // A child path of the real repository. This is the exact case the
  // broken expression let through.
  const child = join(REPO_ROOT, 'projects', 'workbench-v10', 'tasks.json')
  assert.throws(
    () => auditWrite(child, 'R-12 probe: repository subpath'),
    /R-5|拒绝写入真实工作区/,
    'a write into a repository subpath MUST be refused',
  )
})

test('R-12: auditWrite rejects a deeply nested repository subpath', () => {
  const deep = join(REPO_ROOT, 'plugin', 'dsh-agent-team', 'src', 'index.js')
  assert.throws(
    () => auditWrite(deep, 'R-12 probe: deep repository subpath'),
    /R-5|拒绝写入真实工作区/,
    'a write into a nested repository subpath MUST be refused',
  )
})

test('R-12: auditWrite rejects the repository root itself', () => {
  assert.throws(
    () => auditWrite(REPO_ROOT, 'R-12 probe: repository root'),
    /R-5|拒绝写入真实工作区/,
    'the repository root MUST be refused',
  )
})

test('R-12: auditWrite ALLOWS a write outside the repository', () => {
  // The guard must not become so eager that it blocks legitimate writes
  // into the temporary root. That is the whole point of the temporary
  // root convention.
  const root = mkdtempSync(join(tmpdir(), 'team-r12-'))
  try {
    const target = join(root, 'ok.txt')
    const resolved = auditWrite(target, 'R-12 probe: outside the repository')
    assert.equal(typeof resolved, 'string')
    assert.ok(!resolved.startsWith(REPO_ROOT + sep), 'a temp-root write must not be flagged as inside the repo')
  } finally {
    rmSync(root, { recursive: true, force: true })
  }
})

test('R-12: a sibling directory sharing the repository prefix is NOT inside the repository', () => {
  // '.../agent-team-evil' shares the character prefix but is a different
  // directory. Dropping the separator (instead of appending it) would
  // wrongly treat it as inside.
  const sibling = REPO_ROOT + '-r12-sibling'
  const resolved = auditWrite(sibling, 'R-12 probe: sibling with shared prefix')
  assert.ok(
    !resolved.startsWith(REPO_ROOT + sep),
    'a sibling directory with a shared prefix must not be treated as inside the repository',
  )
})

test('R-12: the guard expression uses the platform separator', () => {
  // Pin the SOURCE, so the defect cannot come back by re-introducing a
  // hard-coded '/'. Reading the source is what the defect is about: it
  // is a string-level bug, invisible to any behavioural test that only
  // exercises paths the current platform produces.
  const source = readFileSync(new URL('./acceptance-v2-fixtures.mjs', import.meta.url), 'utf8')
  assert.ok(
    source.includes('resolved.startsWith(REPO_ROOT + sep)'),
    'the guard must compare against REPO_ROOT + sep, not a hard-coded slash',
  )
  assert.ok(
    !source.includes("resolved.startsWith(REPO_ROOT + '/')"),
    "a hard-coded '/' separator must not come back",
  )
})
