import assert from 'node:assert/strict'
import test from 'node:test'
import {buildMemberTopology} from '../src/member-topology.js'

const rootId = 'commander'
const member = (id, activity, parentId = rootId) => ({id, parentId, activity, label: 'Same title'})
const task = (id, assignee, {team = 'engineering', role = 'dev', status = 'in_progress'} = {}) =>
  ({id, title: id, assignee, team, role, status})

test('groups siblings by verified team and role and counts only observed idle', () => {
  const members = [
    member('a', 'running'), member('b', 'idle'), member('c', 'inactive'),
    member('d', 'unknown'), member('qa', 'idle'), member('support', 'idle'),
    member('junior', 'idle', 'a'),
  ]
  const projects = [{slug: 'project-a', tasks: [
    task('ongoing', 'a'), task('previous', 'b', {status: 'completed'}), task('inactive', 'c'),
    task('unknown', 'd'), task('qa', 'qa', {role: 'qa'}), task('support', 'support', {team: 'support'}),
    task('junior', 'junior'),
  ]}]
  const {teams, unattached} = buildMemberTopology({rootId, members, projects})
  assert.deepEqual(unattached, [])
  assert.deepEqual(teams.map(team => team.team), ['engineering', 'support'])
  const [dev, qa] = teams[0].groups
  assert.equal(dev.roleLabel, 'dev')
  assert.equal(dev.idle, 1)
  assert.equal(qa.roleLabel, 'qa')
  assert.deepEqual(dev.entries.map(entry => entry.member.id), ['a', 'b', 'c', 'd'])
  assert.deepEqual(dev.entries[0].tasks.map(({id, project}) => [id, project]), [['ongoing', 'project-a']])
  assert.deepEqual(dev.entries[1].tasks, [], 'historical membership does not imply a current task')
  assert.equal(dev.entries[0].teams[0].groups[0].entries[0].member.id, 'junior')
})

test('uses scoped organization bindings and leaves conflicted or unsupported membership unverified', () => {
  const members = [member('bound', 'idle'), member('unknown-1', 'idle'), member('unknown-2', 'idle'),
    member('conflict', 'running'), member('orphan', 'idle', 'outside'), member('loop', 'idle', 'loop')]
  const organization = {
    commander: {sessionId: rootId},
    profile: {roles: [{key: 'architect', label: 'Architecture'}]},
    roles: {architect: {sessionId: 'bound'}},
  }
  const projects = [{slug: 'p', tasks: [
    task('bound-task', 'bound'), task('one', 'conflict'), task('two', 'conflict', {team: 'other'}),
    task('false-title-match', 'Same title'), task('false-prefix-match', 'unknown-10'),
  ]}]
  const {teams, unattached} = buildMemberTopology({rootId, members, projects, organization})
  assert.equal(teams[0].groups[0].roleLabel, 'Architecture')
  assert.equal(teams[1].team, null)
  assert.deepEqual(teams[1].groups.map(group => group.entries.length), [1, 1, 1])
  assert.deepEqual(teams[1].groups.slice(0, 2).map(group => group.entries[0].tasks), [[], []])
  assert.deepEqual(unattached.map(row => row.id), ['orphan', 'loop'])
  assert.equal(buildMemberTopology({rootId, members, projects, organization: {
    ...organization, commander: {sessionId: 'other-root'},
  }}).teams[0].groups[0].roleLabel, 'dev')
})
