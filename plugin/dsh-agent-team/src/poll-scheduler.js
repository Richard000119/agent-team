// Background poll helper:
// - Never overlaps ticks (a slow in-flight tick causes subsequent ticks to be skipped).
// - Never fails silently: logs via `logger.warn` once per error code until the poll recovers.
// - Returns a disposer function that clears the interval timer.
export function pollEvery(name, ms, task, { logger = null, setIntervalFn = setInterval, clearIntervalFn = clearInterval } = {}) {
  let inFlight = false
  let lastFailure = null
  const tick = () => {
    if (inFlight) return
    inFlight = true
    Promise.resolve().then(task).then(
      () => { lastFailure = null },
      error => {
        const code = String(error?.code ?? error?.name ?? 'ERROR')
        if (code === lastFailure) return
        lastFailure = code
        try {
          logger?.warn?.('dsh-agent-team: %s poll failed: %s %s', name, code, error?.message ?? '')
        } catch { /* logging must not fail a poll */ }
      },
    ).finally(() => { inFlight = false })
  }
  const timer = setIntervalFn(tick, ms)
  return () => clearIntervalFn(timer)
}
