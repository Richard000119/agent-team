export function buildMemberTopology({rootId, members, projects, organization}) {
  const byId = new Map()
  for (const member of members) {
    if (member?.id && member.id !== rootId && !byId.has(member.id)) byId.set(member.id, member)
  }

  const children = new Map()
  for (const member of byId.values()) {
    const siblings = children.get(member.parentId) || []
    siblings.push(member)
    children.set(member.parentId, siblings)
  }

  const assignments = new Map()
  for (const project of projects) {
    for (const task of project.tasks || []) {
      if (!byId.has(task.assignee)) continue
      const assigned = assignments.get(task.assignee) || []
      assigned.push({...task, project: project.slug})
      assignments.set(task.assignee, assigned)
    }
  }

  const registeredRoles = new Map()
  const roleLabels = new Map()
  if (organization?.commander?.sessionId === rootId) {
    for (const role of organization.profile?.roles || []) {
      if (role.label) roleLabels.set(role.key, role.label)
      const sessionId = organization.roles?.[role.key]?.sessionId
      if (byId.get(sessionId)?.parentId === rootId) registeredRoles.set(sessionId, role.key)
    }
  }

  function agreedValue(tasks, field) {
    const value = tasks[0]?.[field]
    return typeof value === 'string' && value && tasks.every(task => task[field] === value) ? value : null
  }

  const visited = new Set()
  function groupsFor(parentId) {
    const teams = new Map()
    for (const member of children.get(parentId) || []) {
      if (visited.has(member.id)) continue
      visited.add(member.id)
      const history = assignments.get(member.id) || []
      const tasks = history.filter(task => task.status === 'in_progress')
      const assignmentEvidence = tasks.length ? tasks : history
      const team = agreedValue(assignmentEvidence, 'team')
      const roleKey = registeredRoles.get(member.id) || agreedValue(assignmentEvidence, 'role')
      const roleLabel = roleLabels.get(roleKey) || roleKey
      if (!teams.has(team)) teams.set(team, new Map())
      const roles = teams.get(team)
      const groupKey = team && roleKey ? 'role:' + roleKey : 'member:' + member.id
      if (!roles.has(groupKey)) roles.set(groupKey, {key: groupKey, roleLabel, entries: [], idle: 0})
      const group = roles.get(groupKey)
      group.entries.push({member, tasks, teams: groupsFor(member.id)})
      if (member.activity === 'idle') group.idle++
    }
    return [...teams].map(([team, roles]) => ({team, groups: [...roles.values()]}))
  }

  const teams = groupsFor(rootId)
  return {teams, unattached: [...byId.values()].filter(member => !visited.has(member.id))}
}

const ROLE_ACCENTS = ['role-0', 'role-1', 'role-2', 'role-3', 'role-4', 'role-5']

/**
 * 构建「强身份约束」的 XMind 分支架构树（总指挥 → 项目指挥 → 角色/有身份成员）。
 *
 * 规则（不伪造、不推断）：
 * 1. 只展示已启用协作且已绑定指挥身份的指挥站 / 工作区；未启用或未绑定的目录计数至 `stats.hiddenWorkspaces`。
 * 2. 下属成员必须具备已核实角色身份（组织角色绑定或账本任务角色）；无身份匿名会话不进入架构树，计数至 `stats.filteredAnonymous`。
 */
export function buildIdentifiedOrgTree({
  workspaces = [],
  collabRows = [],
  overviewProjects = [],
  agentsByWorkspace = {},
  scopeWorkspaceId = null,
} = {}) {
  const wsList = Array.isArray(workspaces) ? workspaces : []
  const collabById = new Map((Array.isArray(collabRows) ? collabRows : []).map(row => [row.workspaceId, row]))
  const overviewById = new Map((Array.isArray(overviewProjects) ? overviewProjects : []).map(row => [row.id, row]))

  const stats = {
    stations: 0,
    commanders: 0,
    members: 0,
    running: 0,
    hiddenWorkspaces: 0,
    filteredAnonymous: 0,
  }

  function findSession(wsId, sessionId) {
    if (!sessionId) return null
    const ov = overviewById.get(wsId)
    const ovMatch = (ov?.sessions || []).find(s => s?.id === sessionId)
    const agentSnap = agentsByWorkspace?.[wsId]
    const rootMatch = agentSnap?.root?.id === sessionId ? agentSnap.root : null
    const memberMatch = (agentSnap?.members || []).find(m => m?.id === sessionId)
    return {
      title: rootMatch?.title || ovMatch?.title || memberMatch?.label || '',
      activity: rootMatch?.activity || ovMatch?.activity || memberMatch?.activity || 'unknown',
      lastEventTime: rootMatch?.lastEventTime || ovMatch?.lastEventTime || memberMatch?.lastEventTime || null,
      lastText: ovMatch?.lastText || memberMatch?.lastText || '',
      route: memberMatch?.route || null,
      raw: ovMatch || memberMatch || rootMatch || null,
    }
  }

  function buildIdentifiedSubtree(wsId, rootSessionId, accentSeed = 0) {
    const agentSnap = agentsByWorkspace?.[wsId]
    const ov = overviewById.get(wsId)
    const ledgerProjects = Array.isArray(ov?.ledger?.projects) ? ov.ledger.projects : []
    const organization = agentSnap?.organization || null

    // 优先采用 agents 接口返回的真实子成员列表；若尚未拉取则回退至 overview 中挂在 rootSessionId 下的真实子会话。
    let rawMembers = Array.isArray(agentSnap?.members) ? agentSnap.members : null
    if (!rawMembers && Array.isArray(ov?.sessions)) {
      rawMembers = ov.sessions
        .filter(s => s?.id && s.id !== rootSessionId && s.parentId)
        .map(s => ({
          id: s.id,
          parentId: s.parentId,
          label: s.title || '',
          activity: s.activity || 'unknown',
          lastEventTime: s.lastEventTime || null,
          lastText: s.lastText || '',
          mode: s.mode || null,
          route: s.route || null,
        }))
    }
    if (!rawMembers || !rawMembers.length) return []

    const registeredIds = new Set()
    if (organization?.commander?.sessionId === rootSessionId) {
      for (const role of organization.profile?.roles || []) {
        const sid = organization.roles?.[role.key]?.sessionId
        if (sid) registeredIds.add(sid)
      }
    }

    const topology = buildMemberTopology({
      rootId: rootSessionId,
      members: rawMembers,
      projects: ledgerProjects,
      organization,
    })

    // 未挂到当前指挥官的散落子会话按未核实统计，不混入架构树。
    stats.filteredAnonymous += topology.unattached.length

    let roleIndex = accentSeed

    function convertTeams(teams, parentPath) {
      const result = []
      for (const teamBlock of teams) {
        for (const group of teamBlock.groups) {
          // 强身份约束：没有组织角色绑定且没有账本角色身份的成员，不绘制到成员拓扑树上。
          if (!group.roleLabel) {
            stats.filteredAnonymous += countEntries(group.entries)
            continue
          }
          const accent = ROLE_ACCENTS[roleIndex++ % ROLE_ACCENTS.length]
          if (group.entries.length === 1) {
            const entry = group.entries[0]
            result.push(convertMember(entry, group.roleLabel, teamBlock.team, accent, `${parentPath}/${group.key}`))
          } else {
            const groupPath = `${parentPath}/${group.key}`
            const children = group.entries.map(entry =>
              convertMember(entry, group.roleLabel, teamBlock.team, accent, groupPath))
            result.push({
              id: `role:${wsId}:${groupPath}`,
              kind: 'role-group',
              identity: group.roleLabel,
              identitySource: group.entries.some(e => registeredIds.has(e.member.id)) ? 'org' : 'ledger',
              title: `${group.roleLabel} · ${group.entries.length} 人`,
              subtitle: [teamBlock.team ? `团队 ${teamBlock.team}` : null, `空闲 ${group.idle}/${group.entries.length}`].filter(Boolean).join(' · '),
              workspaceId: wsId,
              sessionId: null,
              activity: group.entries.some(e => e.member.activity === 'running') ? 'running' : group.idle > 0 ? 'idle' : 'inactive',
              modelState: null,
              route: null,
              tasks: [],
              accent,
              children,
            })
          }
        }
      }
      return result
    }

    function countEntries(entries) {
      let total = 0
      for (const entry of entries) {
        total += 1
        for (const t of entry.teams || []) {
          for (const g of t.groups || []) total += countEntries(g.entries || [])
        }
      }
      return total
    }

    function convertMember(entry, roleLabel, teamName, accent, parentPath) {
      const m = entry.member
      stats.members += 1
      if (m.activity === 'running') stats.running += 1
      const idSource = registeredIds.has(m.id) ? 'org' : 'ledger'
      return {
        id: `member:${wsId}:${m.id}`,
        kind: 'member',
        identity: roleLabel,
        identitySource: idSource,
        title: m.label && m.label !== m.id ? m.label : roleLabel,
        subtitle: [teamName ? `团队 ${teamName}` : null, idSource === 'org' ? '组织角色绑定' : '账本任务身份'].filter(Boolean).join(' · '),
        workspaceId: wsId,
        sessionId: m.id,
        activity: m.activity || 'unknown',
        modelState: null,
        route: m.route || null,
        tasks: Array.isArray(entry.tasks) ? entry.tasks : [],
        lastEventTime: m.lastEventTime || null,
        lastText: m.lastText || '',
        raw: m,
        accent,
        children: convertTeams(entry.teams || [], `${parentPath}/${m.id}`),
      }
    }

    return convertTeams(topology.teams, wsId)
  }

  const targetWorkspaces = scopeWorkspaceId
    ? wsList.filter(ws => ws.id === scopeWorkspaceId)
    : wsList

  const overallRow = (Array.isArray(collabRows) ? collabRows : []).find(row => row?.overallCommander?.sessionId) || null
  const overallState = (Array.isArray(collabRows) ? collabRows : []).find(row => row?.overallState)?.overallState || (overallRow ? 'ready' : 'unbound')
  const overallBound = Boolean(overallRow?.overallCommander?.sessionId && overallState !== 'session-missing')
  const stationWsId = (Array.isArray(collabRows) ? collabRows : []).find(row => row?.station === true)?.workspaceId || overallRow?.overallStation || overallRow?.workspaceId || null

  function cleanSessionSubtitle(rawTitle, sessionId, fallback) {
    const text = typeof rawTitle === 'string' ? rawTitle.trim() : ''
    if (!text || text === sessionId || text.startsWith('[[DSH-AGENT-TEAM-IDENTITY]]')) {
      return fallback
    }
    return text
  }

  const commanderNodes = []
  for (const ws of targetWorkspaces) {
    const row = collabById.get(ws.id) || null
    const isEnabled = row?.enabled === true
    const projectCmd = row?.projectCommander?.sessionId ? row.projectCommander : null
    const isStation = Boolean(overallBound && ws.id === stationWsId)
    const fallbackStationCmd = isStation && overallBound ? overallRow.overallCommander : null
    const effectiveCmd = projectCmd || fallbackStationCmd

    if (!isEnabled || !effectiveCmd) {
      stats.hiddenWorkspaces += 1
      continue
    }

    const sessionInfo = findSession(ws.id, effectiveCmd.sessionId)
    const sharedWithOverall = Boolean(overallBound && projectCmd && projectCmd.sessionId === overallRow.overallCommander.sessionId)
    const stationOnly = Boolean(!projectCmd && fallbackStationCmd)
    stats.commanders += 1
    if (sessionInfo.activity === 'running') stats.running += 1

    const children = buildIdentifiedSubtree(ws.id, effectiveCmd.sessionId, commanderNodes.length)
    commanderNodes.push({
      id: `commander:${ws.id}:${effectiveCmd.sessionId}`,
      kind: 'commander',
      identity: stationOnly ? '指挥站 · 总指挥' : sharedWithOverall ? '项目指挥（兼总指挥）' : '项目指挥',
      identitySource: 'roots',
      title: ws.title || ws.id,
      subtitle: cleanSessionSubtitle(sessionInfo.title, effectiveCmd.sessionId, ws.path || ws.id),
      workspaceId: ws.id,
      workspacePath: ws.path || row?.path || '',
      isStation,
      sessionId: effectiveCmd.sessionId,
      bindingId: effectiveCmd.bindingId || null,
      activity: sessionInfo.activity,
      modelState: effectiveCmd.modelState || null,
      route: sessionInfo.route,
      tasks: [],
      lastEventTime: sessionInfo.lastEventTime,
      lastText: sessionInfo.lastText,
      raw: sessionInfo.raw,
      accent: 'commander',
      children,
    })
  }

  // 全局视角且已绑定总指挥时，以「全局总指挥（指挥站）」作为 XMind 中央根节点展开各工作区指挥分支。
  if (!scopeWorkspaceId && overallBound) {
    stats.stations = 1
    const stationWs = wsList.find(ws => ws.id === stationWsId)
    const stationSession = findSession(stationWsId, overallRow.overallCommander.sessionId)
    if (stationSession.activity === 'running' && !commanderNodes.some(n => n.sessionId === overallRow.overallCommander.sessionId)) {
      stats.running += 1
    }
    const stationNode = {
      id: `station:${stationWsId || 'global'}:${overallRow.overallCommander.sessionId}`,
      kind: 'station',
      identity: '全局总指挥',
      identitySource: 'roots',
      title: stationWs?.title || stationWsId || '指挥站',
      subtitle: cleanSessionSubtitle(stationSession.title, overallRow.overallCommander.sessionId, '全局统筹指挥站'),
      workspaceId: stationWsId,
      workspacePath: stationWs?.path || '',
      isStation: true,
      sessionId: overallRow.overallCommander.sessionId,
      bindingId: overallRow.overallCommander.bindingId || null,
      activity: stationSession.activity,
      modelState: overallRow.overallCommander.modelState || null,
      route: stationSession.route,
      tasks: [],
      lastEventTime: stationSession.lastEventTime,
      lastText: stationSession.lastText,
      raw: stationSession.raw,
      accent: 'station',
      children: commanderNodes,
    }
    return {
      roots: [stationNode],
      stats,
      overallBound: true,
      overallMissingNote: null,
    }
  }

  return {
    roots: commanderNodes,
    stats,
    overallBound,
    overallMissingNote: overallState === 'session-missing'
      ? '全局总指挥绑定的会话在本机不存在，当前仅展示已绑定项目指挥的工作区分支。'
      : !overallBound
        ? '尚未绑定全局总指挥；当前直接以各已绑定项目指挥的工作区作为顶层分支。'
        : null,
  }
}
