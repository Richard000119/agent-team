import { spawnSync } from 'node:child_process'
import { existsSync } from 'node:fs'
import { posix, win32 } from 'node:path'

const SEPARATORS = /[\\/]/

function looksLikePath(value) {
  return SEPARATORS.test(value)
}

function localAppDataOf(env, join) {
  if (env.LOCALAPPDATA) return env.LOCALAPPDATA
  if (env.USERPROFILE) return join(env.USERPROFILE, 'AppData', 'Local')
  return ''
}

/**
 * Absolute interpreter locations worth probing before falling back to PATH.
 * @returns {string[]} candidate paths, most preferred first
 */
export function pythonCandidates(options = {}) {
  // Explicit override: lets a host (and the tests) supply the exact list, so
  // every branch of the resolver stays reachable instead of becoming dead code.
  if (Array.isArray(options.candidates)) {
    return options.candidates.filter(value => typeof value === 'string' && value.length > 0)
  }
  const env = options.env ?? process.env
  const platform = options.platform ?? process.platform
  const join = platform === 'win32' ? win32.join : posix.join
  const list = []
  const fromEnv = typeof env.DSH_PYTHON === 'string' ? env.DSH_PYTHON.trim() : ''
  if (fromEnv) list.push(fromEnv)
  const localAppData = localAppDataOf(env, join)
  if (platform === 'win32' && localAppData) {
    list.push(join(localAppData, 'Programs', 'DSH Desktop', 'resources', 'office-runtime', 'primary-runtime', 'dependencies', 'python', 'python.exe'))
  }
  if (platform === 'win32') {
    if (localAppData) list.push(join(localAppData, 'Programs', 'Python', 'Python312', 'python.exe'))
    list.push('py', 'python3', 'python')
  } else {
    list.push('/usr/bin/python3', '/usr/local/bin/python3', 'python3', 'python')
  }
  return list.filter(value => value && value.length > 0)
}

// Check the actual interpreter and bridge prerequisites. A PATH match alone
// can be a Windows Store alias or a launcher without an installed Python.
function canRunPython(command) {
  return spawnSync(command, [
    '-I', '-c', 'import sys, sqlite3; sys.exit(sys.version_info < (3, 10))',
  ], { stdio: 'ignore', windowsHide: true, timeout: 2000 }).status === 0
}

export function describePythonResolution(configured, options = {}) {
  const exists = options.exists ?? existsSync
  const probe = options.probe ?? canRunPython
  const env = options.env ?? process.env
  const value = typeof configured === 'string' ? configured.trim() : ''
  const override = typeof env.DSH_PYTHON === 'string' ? env.DSH_PYTHON.trim() : ''
  const candidates = new Set([value, ...pythonCandidates(options)])
  for (const candidate of candidates) {
    const path = looksLikePath(candidate)
    if (!candidate || (path && !exists(candidate)) || !probe(candidate)) continue
    const source = candidate === value ? (path ? 'config-path' : 'config')
      : candidate === override ? 'dsh-python' : path ? 'bundled' : 'path'
    return { python: candidate, source, configured: value }
  }
  return { python: '', source: 'unresolved', configured: value }
}

export function resolvePython(configured, options = {}) {
  return describePythonResolution(configured, options).python
}
