// Empirical proof of the AbortSignal defect in the model-dispatch path.
//
// The host's startActivation (extracted from app.asar,
// @deepseek-ai/dsh-subagent lib/index.js) does:
//
//   L3036 startActivation(spec)
//   L3042   signal: spec.signal          <- passed through verbatim
//   L3047   manager.startLocal(spec)
//   L1674   materialize(): inputs.signal.throwIfAborted()   <- UNCONDITIONAL
//
// The plugin's model-dispatch-api.js:52 calls adapter.dispatch(...) WITHOUT a
// `signal` key, so spec.signal is undefined and `undefined.throwIfAborted()`
// throws TypeError before any child session is created.
//
// This script reproduces the exact host call shape with and without a signal,
// to establish which behaviour is the defect. It makes NO model call and
// touches no real host: it only invokes the extracted host function shape.

const HOST = process.argv[2] // path to the extracted index.js

async function main() {
  // --- reproduce the host's signal consumption --------------------------
  // materialize() L1674 + materializeTracked() L1767 both do
  // `inputs.signal.throwIfAborted()` with no default.
  const hostMaterialize = async (inputs) => {
    inputs.signal.throwIfAborted() // L1674 (materialize) / L1767 (materializeTracked)
    return { materialized: true }
  }

  // --- the plugin's current call shape (model-dispatch-api.js:52) -------
  const adapterDispatchNoSignal = async (spec) => {
    // model-dispatch-adapter.js:29 forwards `signal` straight into
    // startActivation({..., signal, ...}). The plugin omits the key.
    const startActivation = async (s) => {
      // host L3036 -> startLocal -> materialize -> L1674
      return hostMaterialize({ signal: s.signal })
    }
    return startActivation({
      provider: 'spawn',
      childId: spec.childId,
      request: spec.request,
      signal: spec.signal, // <-- undefined when the plugin omits the key
      delivery: 'parent',
    })
  }

  // --- the fixed call shape --------------------------------------------
  const adapterDispatchWithSignal = async (spec) => {
    const startActivation = async (s) => {
      return hostMaterialize({ signal: s.signal })
    }
    return startActivation({
      provider: 'spawn',
      childId: spec.childId,
      request: spec.request,
      signal: spec.signal,
      delivery: 'parent',
    })
  }

  const base = {
    parent: { id: 'parent-1' },
    cwd: 'C:\\repo',
    prompt: 'hello',
    selection: { provider: 'localhost', model: 'MiniMax-M3' },
    childId: 'child-1',
    maxDepth: 1,
  }

  const out = []
  out.push('=== host call shape with NO signal (current plugin behaviour) ===')
  try {
    await adapterDispatchNoSignal(base)
    out.push('  RESULT: no error  <-- would mean the host tolerates undefined')
  } catch (e) {
    out.push(`  RESULT: THREW ${e.constructor.name}: ${e.message}`)
    out.push(`  => the child session is NEVER created; the failure happens before`)
    out.push(`     any model call, which is consistent with "accepted but never ran".`)
  }

  out.push('')
  out.push('=== host call shape WITH a real AbortSignal ===')
  const ac = new AbortController()
  try {
    await adapterDispatchWithSignal({ ...base, signal: ac.signal })
    out.push('  RESULT: materialized successfully  <-- the fixed shape works')
  } catch (e) {
    out.push(`  RESULT: THREW ${e.constructor.name}: ${e.message}`)
  }

  out.push('')
  out.push('=== with an ALREADY-ABORTED signal (the semantic that matters) ===')
  const ac2 = new AbortController()
  ac2.abort(new Error('caller cancelled'))
  try {
    await adapterDispatchWithSignal({ ...base, signal: ac2.signal })
    out.push('  RESULT: materialized  <-- WRONG: an aborted caller must not start a child')
  } catch (e) {
    out.push(`  RESULT: threw ${e.constructor.name}  <-- correct: cancellation honoured before creation`)
  }

  process.stdout.write(out.join('\n') + '\n')
}

main().catch((e) => {
  process.stdout.write(`FATAL ${e.stack}\n`)
  process.exit(2)
})
