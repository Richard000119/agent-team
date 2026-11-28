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
