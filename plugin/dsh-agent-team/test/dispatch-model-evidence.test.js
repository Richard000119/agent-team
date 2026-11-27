// The dispatch gate used to read model evidence from `sessionController.inspect` alone.
// Live inspection answers with control-plane events, so a session that really chose a model
// still looked unconfigured and every dispatch of a healthy commander was refused with
// MODEL_REQUIRED. The gate now also reads the durable log; these two cases pin that.
import test from 'node:test'
import assert from 'node:assert/strict'
import {mkdtempSync, mkdirSync} from 'node:fs'
import {tmpdir} from 'node:os'
import {join} from 'node:path'
import {createTaskDispatchAuthorization} from '../src/task-dispatch-auth.js'

const SELECTION = {type: 'model/selection', data: {provider: 'deepseek-official', model: 'deepseek-flash'}}

function fixture({durableEvents}) {
  const root = mkdtempSync(join(tmpdir(), 'dispatch-evidence-'))
  const projectPath = join(root, 'project')
  mkdirSync(projectPath)
  const registry = {get: id => (id === 'project' ? {id: 'project', path: projectPath, sessionIds: ['s1']} : undefined), archivedSessionIds: []}
  const lookup = name => {
    if (name === 'sessionController') {
      return {inspect: async id => ({meta: {id, cwd: projectPath, origin: 'ui'}, events: [{type: 'session/event', data: {}}]})}
    }
    if (name === 'sessionPersistence') {
      return {
        stat: async id => ({header: {id, cwd: projectPath, origin: 'ui'}}),
        open: async () => ({read: async () => ({events: durableEvents}), close: async () => {}}),
      }
    }
    return undefined
  }
  const controlRoot = join(root, 'control')
  mkdirSync(controlRoot)
  return createTaskDispatchAuthorization({registry, lookup, controlRoot, authorizeWorkspace: async () => {}})
}

test('a durable model selection satisfies the dispatch model gate', async () => {
  const auth = fixture({durableEvents: [SELECTION]})
  // The gate runs before the binding lookup, so reaching ROLE_NOT_BOUND means the model
  // evidence was accepted; MODEL_REQUIRED here would be the old, broken behaviour.
  await assert.rejects(() => auth.rootSession('project', 's1', {requireModel: true}), error => error.code === 'ROLE_NOT_BOUND')
})

test('silence in both sources still refuses the dispatch', async () => {
  const auth = fixture({durableEvents: []})
  await assert.rejects(() => auth.rootSession('project', 's1', {requireModel: true}), error => error.code === 'MODEL_REQUIRED')
})
