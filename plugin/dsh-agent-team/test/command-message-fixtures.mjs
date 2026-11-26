import {mkdtempSync, rmSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createCommandMessageStore} from '../src/command-message-store.js'
import {createCommandMessageService} from '../src/command-message-service.js'
import {createSessionDelivery} from '../src/session-delivery.js'

export const auth = id => ({kind: 'session', sessionId: id, cwd: '/trusted', originalCwd: '/trusted'})
export function fakeRoots() {
  const bindings = {
    a: {bindingId: 'a', sessionId: 'sa', workspaceId: 'wa', slot: 'overall-commander', revision: 1, modelState: 'ready'},
    b: {bindingId: 'b', sessionId: 'sb', workspaceId: 'wb', slot: 'project-commander', revision: 1, modelState: 'ready'},
    c: {bindingId: 'c', sessionId: 'sc', workspaceId: 'wc', slot: 'project-commander', revision: 1, modelState: 'ready'},
  }
  const error = code => { throw Object.assign(new Error(code), {code, status: 403}) }
  return {
    bindings,
    async resolveSource(ctx) {
      const found = ctx.kind === 'owner' ? bindings[ctx.sourceBindingId]
        : Object.values(bindings).find(b => b.sessionId === ctx.sessionId)
      if (!found) error('ROOT_REQUIRED')
      if (found.invalid) error(found.invalid)
      return {...found}
    },
    async resolveBinding(id, revision) {
      const found = bindings[id]
      if (!found) error('SESSION_NOT_FOUND')
      if (found.invalid) error(found.invalid)
      if (revision !== undefined && found.revision !== revision) error('BINDING_STALE')
      return {...found}
    },
    // The production service requires this synchronous last gate; a fixture that
    // omitted it would silently exercise a rejected-before-host path instead.
    recheckBinding(id, revision, endpoint) {
      const found = bindings[id]
      if (!found) error('BINDING_NOT_FOUND')
      if (found.invalid) error(found.invalid)
      if (found.modelState !== 'ready') error('MODEL_REQUIRED')
      if (found.revision !== revision || !endpoint
        || ['bindingId','revision','sessionId','workspaceId','slot'].some(key => found[key] !== endpoint[key])) error('BINDING_STALE')
      return {...found}
    },
  }
}
export const request = (key = 'k1', extra = {}) => ({requestId: key, targetBindingId: 'b', expectedRevision: 1, body: 'report blockers', ...extra})
export function harness(t, {hostPrompt = async () => ({accepted: true}), timeoutMs = 1000, storeOptions, readEvidence, root} = {}) {
  root ??= mkdtempSync(join(tmpdir(), 'cmd-msg-v1-'))
  const store = createCommandMessageStore({root, ...storeOptions})
  t.after(() => { store.close(); rmSync(root, {recursive: true, force: true}) })
  const roots = fakeRoots()
  const calls = []
  const delivery = createSessionDelivery({timeoutMs, lookup: () => ({prompt: async (req, signal) => {
    calls.push({request: req, signal}); return hostPrompt(req, signal)
  }})})
  const service = createCommandMessageService({store, roots, delivery, readEvidence})
  return {root, store, roots, calls, delivery, service}
}
