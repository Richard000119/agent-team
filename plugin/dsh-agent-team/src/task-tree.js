/**
 * 纯函数：基于任务账本 `depends_on` 构造任务依赖树（兼容菱形 DAG、缺失依赖与循环依赖）。
 *
 * 所有状态均严格来自账本字段（`status` / `depends_on`），不推断、不改写任何业务状态。
 * - 菱形多父节点：首次出现处展开完整子树，其余上游下渲染轻量引用节点（`ref: true`），避免指数级重复。
 * - 循环依赖或自环：检测并隔离到 `cycles`，不陷入死循环，也不静默丢弃任务。
 */
export function buildTaskDependencyTree(tasks, { match } = {}) {
  const list = Array.isArray(tasks) ? tasks.filter(task => task && typeof task.id === 'string' && task.id) : []
  const byId = new Map()
  for (const task of list) {
    if (!byId.has(task.id)) byId.set(task.id, task)
  }

  const dependents = new Map()
  const metaById = new Map()
  for (const task of byId.values()) dependents.set(task.id, [])

  for (const task of byId.values()) {
    const rawDeps = Array.isArray(task.depends_on) ? task.depends_on : []
    const seen = new Set()
    const knownDeps = []
    const missingDeps = []
    let selfDep = false
    for (const dep of rawDeps) {
      if (typeof dep !== 'string' || !dep || seen.has(dep)) continue
      seen.add(dep)
      if (dep === task.id) {
        selfDep = true
        continue
      }
      if (byId.has(dep)) {
        knownDeps.push(dep)
        dependents.get(dep).push(task.id)
      } else {
        missingDeps.push(dep)
      }
    }
    const waitingDeps = knownDeps.filter(depId => byId.get(depId).status !== 'completed')
    const blockedByFailed = knownDeps.some(depId => ['blocked', 'cancelled'].includes(byId.get(depId).status))
    const blockedByUpstream = waitingDeps.length > 0 || missingDeps.length > 0 || selfDep
    const ready = task.status === 'pending' && !blockedByUpstream
    const matched = typeof match === 'function' ? Boolean(match(task)) : true
    metaById.set(task.id, {
      task,
      id: task.id,
      knownDeps,
      missingDeps,
      waitingDeps,
      blockedByUpstream,
      blockedByFailed,
      selfDep,
      ready,
      matched,
      downstreamCount: 0,
    })
  }

  for (const [id, childrenIds] of dependents.entries()) {
    metaById.get(id).downstreamCount = childrenIds.length
  }

  const expanded = new Map() // id -> primaryParentId (null for roots)
  const expandedNodes = new Map() // id -> full node (for ref subtreeMatched lookup)
  let maxDepth = 0

  function buildNode(id, depth, parentId, ancestors) {
    if (depth > maxDepth) maxDepth = depth
    const meta = metaById.get(id)
    if (expanded.has(id)) {
      const target = expandedNodes.get(id)
      return {
        ...meta,
        depth,
        ref: true,
        cycleRef: ancestors.has(id),
        primaryParentId: expanded.get(id),
        subtreeMatched: target ? target.subtreeMatched : meta.matched,
        children: [],
      }
    }
    expanded.set(id, parentId)
    const nextAncestors = new Set(ancestors)
    nextAncestors.add(id)
    const node = {
      ...meta,
      depth,
      ref: false,
      cycleRef: false,
      primaryParentId: parentId,
      subtreeMatched: meta.matched,
      children: [],
    }
    expandedNodes.set(id, node)
    const childIds = dependents.get(id) || []
    for (const childId of childIds) {
      const childNode = buildNode(childId, depth + 1, id, nextAncestors)
      node.children.push(childNode)
      if (childNode.subtreeMatched) node.subtreeMatched = true
    }
    return node
  }

  const rootIds = [...byId.values()]
    .filter(task => metaById.get(task.id).knownDeps.length === 0)
    .map(task => task.id)

  const roots = rootIds.map(id => buildNode(id, 0, null, new Set()))

  // Any node not reached from roots belongs to (or depends on) a cycle.
  const cycles = []
  const cycleIds = []
  for (const id of byId.keys()) {
    if (expanded.has(id)) continue
    cycleIds.push(id)
    cycles.push(buildNode(id, 0, null, new Set()))
  }

  // Re-propagate subtreeMatched for reference nodes created before their target finished.
  function syncRefMatches(node) {
    if (node.ref) {
      const target = expandedNodes.get(node.id)
      if (target) node.subtreeMatched = target.subtreeMatched
      return node.subtreeMatched
    }
    let any = node.matched
    for (const child of node.children) {
      if (syncRefMatches(child)) any = true
    }
    node.subtreeMatched = any
    return any
  }
  roots.forEach(syncRefMatches)
  cycles.forEach(syncRefMatches)

  const allMetas = [...metaById.values()]
  const summary = {
    total: allMetas.length,
    roots: roots.length,
    ready: allMetas.filter(m => m.ready).length,
    blocked: allMetas.filter(m => m.task.status === 'blocked' || m.blockedByFailed || m.missingDeps.length > 0).length,
    completed: allMetas.filter(m => m.task.status === 'completed').length,
    inProgress: allMetas.filter(m => m.task.status === 'in_progress').length,
    review: allMetas.filter(m => m.task.status === 'review').length,
    cycleCount: new Set([...cycleIds, ...allMetas.filter(m => m.selfDep).map(m => m.id)]).size,
    cycleIds: [...new Set([...cycleIds, ...allMetas.filter(m => m.selfDep).map(m => m.id)])],
    maxDepth: allMetas.length ? maxDepth + 1 : 0,
  }

  return { roots, cycles, summary }
}
