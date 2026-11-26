import test from 'node:test'
import assert from 'node:assert/strict'
import { pythonCandidates, describePythonResolution, resolvePython } from '../src/python-resolver.js'

// These tests are pure: every filesystem probe is injected, so they run on any
// machine and never touch the real interpreter.

const WIN = 'win32'
const STALE = 'D:\\old-machine\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const BUNDLED = 'C:\\Users\\someone\\AppData\\Local\\Programs\\DSH Desktop\\resources\\office-runtime\\primary-runtime\\dependencies\\python\\python.exe'
const available = () => true
const existsOnly = (...paths) => path => paths.includes(path)

test('a configured path that exists is used verbatim', () => {
  const r = describePythonResolution(BUNDLED, { platform: WIN, exists: existsOnly(BUNDLED), probe: available })
  assert.equal(r.python, BUNDLED)
  assert.equal(r.source, 'config-path')
})

test('a stale configured path falls back to the bundled runtime', () => {
  // Regression: the shipped patch named a program directory that did not exist
  // on this machine. That must not become PYTHON_UNAVAILABLE.
  const r = describePythonResolution(STALE, {
    platform: WIN,
    env: { LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local' },
    exists: existsOnly(BUNDLED), probe: available,
  })
  assert.equal(r.python, BUNDLED)
  assert.equal(r.source, 'bundled')
  assert.equal(r.configured, STALE, 'the unusable value must stay visible for the warning log')
})

test('an empty configured value resolves from the environment', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local', DSH_PYTHON: BUNDLED }
  const r = describePythonResolution('', { platform: WIN, env, exists: existsOnly(BUNDLED), probe: available })
  assert.equal(r.python, BUNDLED)
  assert.equal(r.source, 'dsh-python')
})

test('a usable DSH_PYTHON command takes precedence over the bundled runtime', () => {
  const env = { LOCALAPPDATA: 'C:\\Users\\someone\\AppData\\Local', DSH_PYTHON: 'py' }
  const r = describePythonResolution('', { platform: WIN, env, exists: existsOnly(BUNDLED), probe: available })
  assert.equal(r.python, 'py')
  assert.equal(r.source, 'dsh-python')
})

test('unusable configured and PATH commands are skipped', () => {
  const attempts = []
  const r = describePythonResolution('old-python', {
    platform: WIN, env: {}, exists: () => false,
    probe: command => { attempts.push(command); return command === 'python' },
  })
  assert.deepEqual(attempts, ['old-python', 'py', 'python3', 'python'])
  assert.equal(r.python, 'python')
  assert.equal(r.source, 'path')
})

test('resolvePython keeps the empty string when no candidate exists at all', () => {
  // Guard the 503 path: never invent a command that was not configured. Reached
  // through an explicit candidate list so the branch is exercised, not dead.
  const options = { candidates: [], exists: () => false }
  const r = describePythonResolution('/nope/python', options)
  assert.equal(r.source, 'unresolved')
  assert.equal(r.python, '')
  assert.equal(resolvePython('/nope/python', options), '')
})

test('missing Python returns unresolved after exhausting PATH', () => {
  const r = describePythonResolution('', { platform: WIN, env: {}, exists: () => false, probe: () => false })
  assert.equal(r.source, 'unresolved')
  assert.equal(r.python, '')
})

test('candidates put DSH_PYTHON first and the bundled runtime second', () => {
  const list = pythonCandidates({ platform: WIN, env: { LOCALAPPDATA: 'C:\\LA', DSH_PYTHON: 'C:\\custom\\python.exe' } })
  assert.equal(list[0], 'C:\\custom\\python.exe')
  assert.ok(list[1].endsWith('python.exe'))
  assert.ok(list[1].startsWith('C:\\LA'))
})

test('candidates do not emit empty path fragments', () => {
  const list = pythonCandidates({ platform: 'linux', env: {} })
  assert.ok(list.every(entry => typeof entry === 'string' && entry.length > 0))
})
