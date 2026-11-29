import assert from 'node:assert/strict'
import test from 'node:test'
import {buildMemberTopology, buildIdentifiedOrgTree} from '../src/member-topology.js'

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

test('buildIdentifiedOrgTree builds station -> commanders -> identified members and filters out anonymous/unenabled entries', () => {
  const workspaces = [
    {id: 'ws-station', title: '总控指挥站', path: 'D:/station'},
    {id: 'ws-app', title: '业务项目', path: 'D:/app'},
    {id: 'ws-cold', title: '未启用目录', path: 'D:/cold'},
  ]
  const collabRows = [
    {workspaceId: 'ws-station', enabled: true, station: true, commanderKnown: true, overallState: 'ready', overallCommander: {sessionId: 's-over', modelState: 'ready'}, projectCommander: {sessionId: 's-over', modelState: 'ready'}},
    {workspaceId: 'ws-app', enabled: true, station: false, commanderKnown: true, overallState: 'ready', overallCommander: {sessionId: 's-over', modelState: 'ready'}, projectCommander: {sessionId: 's-app-cmd', modelState: 'ready'}},
    {workspaceId: 'ws-cold', enabled: false, station: false, commanderKnown: true, projectCommander: null},
  ]
  const overviewProjects = [
    {id: 'ws-station', sessions: [{id: 's-over', title: '总指挥会话', activity: 'running'}], ledger: {projects: []}},
    {id: 'ws-app', sessions: [{id: 's-app-cmd', title: '业务项目指挥', activity: 'idle'}], ledger: {projects: [{slug: 'm1', tasks: [
      {id: 'T-1', title: '接口实现', assignee: 'm-be-1', team: 'eng', role: 'backend', status: 'in_progress'},
      {id: 'T-2', title: '联调测试', assignee: 'm-be-2', team: 'eng', role: 'backend', status: 'in_progress'},
    ]}]}},
  ]
  const agentsByWorkspace = {
    'ws-app': {
      root: {id: 's-app-cmd', title: '业务项目指挥', activity: 'idle'},
      organization: {
        commander: {sessionId: 's-app-cmd'},
        profile: {roles: [{key: 'architect', label: '项目架构'}]},
        roles: {architect: {sessionId: 'm-arch'}},
      },
      members: [
        {id: 'm-arch', parentId: 's-app-cmd', label: '架构师会话', activity: 'idle'},
        {id: 'm-be-1', parentId: 's-app-cmd', label: '后端一', activity: 'running'},
        {id: 'm-be-2', parentId: 's-app-cmd', label: '后端二', activity: 'idle'},
        {id: 'm-anon', parentId: 's-app-cmd', label: '无身份匿名会话', activity: 'idle'},
      ],
    },
  }

  const tree = buildIdentifiedOrgTree({workspaces, collabRows, overviewProjects, agentsByWorkspace})
  assert.equal(tree.overallBound, true)
  assert.equal(tree.roots.length, 1)
  assert.equal(tree.roots[0].kind, 'station')
  assert.equal(tree.roots[0].identity, '全局总指挥（兼项目指挥）')
  // Overall commander session must NOT be duplicated into Level 2 when shared with station workspace
  assert.equal(tree.roots[0].children.length, 1)
  assert.equal(tree.roots[0].children.some(n => n.sessionId === 's-over'), false)
  assert.equal(tree.stats.hiddenWorkspaces, 1, 'unenabled workspace must be hidden and counted')
  assert.equal(tree.stats.filteredAnonymous, 1, 'anonymous child session must be filtered and counted')
  assert.equal(tree.stats.members, 3, 'only the 3 identified members enter the tree')

  const appBranch = tree.roots[0].children.find(n => n.workspaceId === 'ws-app')
  assert.ok(appBranch)
  // 1 direct member (项目架构) + 1 role-group (backend · 2人)
  assert.equal(appBranch.children.length, 2)
  const archNode = appBranch.children.find(n => n.identity === '项目架构')
  assert.equal(archNode.kind, 'member')
  assert.equal(archNode.identitySource, 'org')
  const beGroup = appBranch.children.find(n => n.kind === 'role-group')
  assert.equal(beGroup.identity, 'backend')
  assert.equal(beGroup.children.length, 2)
  assert.ok(!JSON.stringify(tree.roots).includes('m-anon'), 'anonymous session must never appear in tree nodes')
})

test('buildIdentifiedOrgTree hides raw identity-descriptor marker from card subtitles', () => {
  const tree = buildIdentifiedOrgTree({
    workspaces: [{id: 'ws-station', title: 'agent-team', path: 'D:/agent-team'}],
    collabRows: [{
      workspaceId: 'ws-station',
      enabled: true,
      station: true,
      commanderKnown: true,
      overallState: 'ready',
      overallCommander: {sessionId: 's-global', bindingId: 'b-g', modelState: 'ready'},
      projectCommander: {sessionId: 's-proj', bindingId: 'b-p', modelState: 'ready'},
    }],
    overviewProjects: [{
      id: 'ws-station',
      sessions: [
        {id: 's-global', title: '[[DSH-AGENT-TEAM-IDENTITY]] slot=overall-commander', activity: 'idle'},
        {id: 's-proj', title: '[[DSH-AGENT-TEAM-IDENTITY]] slot=project-commander', activity: 'idle'},
      ],
      ledger: {projects: []},
    }],
  })
  assert.equal(tree.roots[0].subtitle, '全局统筹指挥站')
  assert.equal(tree.roots[0].children[0].subtitle, 'D:/agent-team')
})

test('buildIdentifiedOrgTree displays top-level bound role sessions (parentId=null) and avoids duplicating station-only overall commander', () => {
  const tree = buildIdentifiedOrgTree({
    workspaces: [
      {id: 'ws-station', title: '总控台', path: 'D:/station'},
      {id: 'ws-agent-team', title: 'agent-team', path: 'D:/agent-team'},
    ],
    collabRows: [
      {
        workspaceId: 'ws-station',
        enabled: true,
        station: true,
        commanderKnown: true,
        overallState: 'ready',
        overallCommander: {sessionId: 's-over', bindingId: 'b-over', modelState: 'ready'},
        projectCommander: null,
        roleBindings: [],
      },
      {
        workspaceId: 'ws-agent-team',
        enabled: true,
        station: false,
        commanderKnown: true,
        overallState: 'ready',
        overallCommander: {sessionId: 's-over', bindingId: 'b-over', modelState: 'ready'},
        projectCommander: {sessionId: 's-proj', bindingId: 'b-proj', modelState: 'ready'},
        roleBindings: [
          {slot: 'role:analyst', role: 'analyst', sessionId: 's-analyst', bindingId: 'b-analyst', modelState: 'ready'},
        ],
      },
    ],
    overviewProjects: [
      {id: 'ws-station', sessions: [{id: 's-over', title: '总指挥', activity: 'idle', parentId: null}], ledger: {projects: []}},
      {
        id: 'ws-agent-team',
        sessions: [
          {id: 's-proj', title: '项目指挥', activity: 'idle', parentId: null},
          {id: 's-analyst', title: '分析员顶级会话', activity: 'running', parentId: null},
        ],
        ledger: {
          projects: [{
            slug: 'board-ui-20261129',
            tasks: [{id: 'BU-01', title: '根因定位', assignee: 's-analyst', team: 'engineering', role: 'developer', status: 'in_progress'}],
          }],
        },
      },
    ],
    agentsByWorkspace: {
      'ws-agent-team': {root: {id: 's-proj', title: '项目指挥', activity: 'idle'}, members: [], organization: null},
    },
  })

  assert.equal(tree.roots.length, 1)
  assert.equal(tree.roots[0].kind, 'station')
  assert.equal(tree.roots[0].identity, '全局总指挥')
  assert.equal(tree.roots[0].children.length, 1, 'station-only overall commander must not appear again at Level 2')
  const projNode = tree.roots[0].children[0]
  assert.equal(projNode.sessionId, 's-proj')
  assert.equal(projNode.children.length, 1, 'top-level role:analyst session must appear under project commander')
  const analystNode = projNode.children[0]
  assert.equal(analystNode.sessionId, 's-analyst')
  assert.equal(analystNode.identity, '项目分析')
  assert.equal(analystNode.identitySource, 'roots')
  assert.equal(analystNode.activity, 'running')
  assert.equal(analystNode.tasks.length, 1)
  assert.equal(analystNode.tasks[0].id, 'BU-01')
  assert.equal(tree.stats.members, 1)
  assert.equal(tree.stats.running, 1)
})
