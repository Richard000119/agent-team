// INTEGRATE-001: evidence runner.
// Executes one command, captures stdout+stderr and the exit code, appends a
// UTF-8 record to the evidence log. Does NOT swallow failures: a non-zero exit
// is recorded verbatim and the raw output is preserved.
//
// Usage: node integration-run.mjs <logFile> <label> <cwd> <exe> [args...]
import { spawnSync } from 'node:child_process'
import { appendFileSync, writeFileSync, existsSync } from 'node:fs'

const [logFile, label, cwd, exe, ...args] = process.argv.slice(2)
if (!logFile || !label || !cwd || !exe) {
  process.stderr.write('usage: integration-run.mjs <logFile> <label> <cwd> <exe> [args...]\n')
  process.exit(2)
}

const started = new Date().toISOString()
// Windows: a .cmd/.bat shim cannot be spawned directly with shell:false (EINVAL),
// so route it through cmd.exe /d /s /c with the full command line quoted.
const isShim = /\.(cmd|bat)$/i.test(exe)
let file = exe
let cmdArgs = args
let viaCmd = false
if (isShim) {
  file = process.env.ComSpec || 'C:\\Windows\\System32\\cmd.exe'
  // cmd /c takes ONE command string. Do NOT wrap the whole string in quotes:
  // cmd strips a leading and trailing quote pair, which corrupts the path.
  const inner = [exe, ...args].map((a) => (/\s/.test(a) ? `"${a}"` : a)).join(' ')
  cmdArgs = ['/d', '/c', inner]
  viaCmd = true
}
const res = spawnSync(file, cmdArgs, {
  cwd,
  encoding: 'buffer',
  shell: false,
  windowsHide: true,
  maxBuffer: 64 * 1024 * 1024,
})
const exitCode = res.status
// Windows console output from a .cmd shim is OEM/ANSI (cp936 on a zh-CN host),
// not UTF-8. Decode leniently: try UTF-8 strict, fall back to the ANSI codepage.
function decode(buf) {
  if (!buf || buf.length === 0) return ''
  const strict = new TextDecoder('utf-8', { fatal: true })
  try {
    return strict.decode(buf).replace(/\r\n/g, '\n')
  } catch {
    try {
      return new TextDecoder('gbk').decode(buf).replace(/\r\n/g, '\n')
    } catch {
      return buf.toString('latin1').replace(/\r\n/g, '\n')
    }
  }
}
const stdout = decode(res.stdout)
const stderr = decode(res.stderr)
const ended = new Date().toISOString()

const q = (s) => JSON.stringify(s)
const rec = [
  '',
  '='.repeat(78),
  `## STEP ${label}`,
  '='.repeat(78),
  `cwd          : ${cwd}`,
  `command      : ${q([exe, ...args].join(' '))}`,
  `argv         : ${JSON.stringify([exe, ...args])}`,
  `spawned_via  : ${viaCmd ? `cmd.exe /d /s /c (shim: ${exe})` : 'direct spawn'}`,
  `spawn_argv   : ${JSON.stringify([file, ...cmdArgs])}`,
  `started_at   : ${started}`,
  `ended_at     : ${ended}`,
  `exit_code    : ${exitCode}`,
  `signal       : ${res.signal ?? 'none'}`,
  `error        : ${res.error ? String(res.error && res.error.message) : 'none'}`,
  `stdout_bytes : ${Buffer.byteLength(stdout, 'utf8')}`,
  `stderr_bytes : ${Buffer.byteLength(stderr, 'utf8')}`,
  '--- stdout (verbatim) ---',
  stdout.replace(/\r\n/g, '\n'),
  '--- stderr (verbatim) ---',
  stderr.replace(/\r\n/g, '\n'),
  `--- end ${label} (exit=${exitCode}) ---`,
  '',
].join('\n')

if (!existsSync(logFile)) {
  writeFileSync(logFile, '', { encoding: 'utf8' })
}
appendFileSync(logFile, rec, { encoding: 'utf8' })

process.stdout.write(rec)
process.exit(exitCode ?? 1)
