/**
 * XMind 风格自上而下组织架构图（强身份约束的成员拓扑面板）。
 *
 * 复用于顶层「成员拓扑」主视图与项目内「Agent 团队」视图：
 * - 自上而下三层展开：第 1 行全局总指挥（指挥站）→ 第 2 行各工作区项目指挥 → 第 3 行各项目下的执行角色 / 有身份成员
 * - 每个节点必须带已核实身份徽章（roots / 组织绑定 / 账本任务角色），匿名会话已在上游过滤并如实计数
 * - 支持节点折叠/展开、缩放、全局/当前工作区切换与节点详情钻取
 */
export function createTopologyPanel(React, { buildIdentifiedOrgTree, activityLabel, date }) {
  const h = React.createElement
  const { useState } = React

  const SOURCE_LABEL = {
    roots: 'roots 权威绑定',
    org: '组织角色绑定',
    ledger: '账本任务身份',
  }

  function countDescendants(node) {
    let total = 0
    for (const child of node.children || []) {
      total += 1 + countDescendants(child)
    }
    return total
  }

  function routeText(route) {
    if (!route || typeof route !== 'object') return ''
    const provider = typeof route.provider === 'string' ? route.provider.trim() : ''
    const model = typeof route.model === 'string' ? route.model.trim() : ''
    if (!provider || !model) return ''
    const effort = typeof route.reasoningEffort === 'string' && route.reasoningEffort.trim() ? ` · ${route.reasoningEffort.trim()}` : ''
    return `${provider}/${model}${effort}`
  }

  function XMindBranchTree({
    roots,
    collapsedMap = {},
    selectedId = '',
    onToggle,
    onSelect,
  }) {
    function renderNode(node, isRoot = false) {
      const children = Array.isArray(node.children) ? node.children : []
      const hasChildren = children.length > 0
      const collapsed = Boolean(collapsedMap[node.id])
      const expanded = hasChildren && !collapsed
      const descCount = hasChildren ? countDescendants(node) : 0
      const route = routeText(node.route)
      const isSelected = selectedId && selectedId === node.id
      const sourceText = SOURCE_LABEL[node.identitySource] || '已核实身份'

      return h('div', {
        key: node.id,
        className: `atw-xmind-node${isRoot ? ' is-root' : ''}${expanded ? ' is-expanded' : ''}`,
      },
        h('div', { className: 'atw-xmind-card-wrap' },
          h('button', {
            type: 'button',
            className: 'atw-xmind-card',
            'data-kind': node.kind,
            'data-accent': node.accent || node.kind,
            'data-selected': isSelected ? 'true' : undefined,
            'aria-pressed': isSelected,
            title: `${node.identity} · ${sourceText}`,
            onClick: () => onSelect?.(node),
          },
            h('div', { className: 'atw-xmind-card-top' },
              h('span', { className: 'atw-xmind-identity', 'data-accent': node.accent || node.kind }, node.identity),
              node.isStation && node.kind === 'commander' ? h('span', { className: 'atw-mini-badge' }, '指挥站') : null,
              h('span', { className: 'atw-xmind-activity' },
                h('i', { className: `atw-dot ${node.activity || 'unknown'}` }),
                activityLabel(node.activity))),
            h('div', { className: 'atw-xmind-title' }, node.title || node.identity),
            node.subtitle ? h('div', { className: 'atw-xmind-sub', title: node.subtitle }, node.subtitle) : null,
            (node.modelState || route || (node.tasks && node.tasks.length > 0)) ? h('div', { className: 'atw-xmind-meta' },
              node.modelState ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': node.modelState === 'ready' ? 'ready' : 'unknown' }, node.modelState === 'ready' ? '模型就绪' : `模型 ${node.modelState}`) : null,
              route ? h('span', { className: 'atw-mini-badge atw-xmind-route', title: route }, route) : null,
              ...(node.tasks || []).slice(0, 2).map((task, idx) =>
                h('span', { key: `${task.id || idx}`, className: 'atw-pill atw-xmind-task' }, `${task.id} · ${task.title || task.id}`)),
              (node.tasks || []).length > 2 ? h('span', { className: 'atw-mini-badge' }, `+${node.tasks.length - 2} 项任务`) : null) : null),
          hasChildren ? h('button', {
            type: 'button',
            className: 'atw-xmind-toggle',
            'aria-label': collapsed ? `展开 ${node.title} 下级分支（${descCount} 个节点）` : `折叠 ${node.title} 下级分支`,
            'aria-expanded': !collapsed,
            onClick: event => { event.stopPropagation(); onToggle?.(node.id) },
          }, collapsed ? `+${descCount}` : '−') : null),
        expanded ? h('ul', { className: 'atw-xmind-children' },
          ...children.map(child => h('li', { key: child.id, className: 'atw-xmind-branch' }, renderNode(child, false)))) : null)
    }

    return h('div', { className: 'atw-xmind-forest', role: 'tree', 'aria-label': 'XMind 成员分支架构图' },
      ...roots.map(root => renderNode(root, true)))
  }

  function TopologyPage({
    workspaceId,
    workspaces = [],
    collabRows = null,
    collabLoading = false,
    collabError = '',
    overviewProjects = [],
    agentsByWorkspace = {},
    topologyLoading = false,
    onRefresh,
    onSelectWorkspace,
    onEnterProject,
    onOpenExec,
    onOpenChat,
    onOpenCommanders,
    onOpenBatch,
    onBind,
    onQuickModelSwitch,
    onBatchModelSwitch,
  }) {
    const [scopeMode, setScopeMode] = useState('global') // 'global' | 'workspace'
    const [scale, setScale] = useState(1)
    const [collapsedMap, setCollapsedMap] = useState({})
    const [selectedNodeId, setSelectedNodeId] = useState('')

    const scopeWsId = scopeMode === 'workspace' ? workspaceId : null
    const tree = buildIdentifiedOrgTree({
      workspaces,
      collabRows: Array.isArray(collabRows) ? collabRows : [],
      overviewProjects,
      agentsByWorkspace,
      scopeWorkspaceId: scopeWsId,
    })

    const allNodes = []
    const walk = node => {
      allNodes.push(node)
      for (const child of node.children || []) walk(child)
    }
    tree.roots.forEach(walk)
    const selectedNode = allNodes.find(n => n.id === selectedNodeId) || null

    const toggleNode = id => setCollapsedMap(old => ({ ...old, [id]: !old[id] }))
    const expandAll = () => setCollapsedMap({})
    const collapseToCommanders = () => {
      const next = {}
      for (const node of allNodes) {
        if (node.kind === 'commander' && node.children.length) next[node.id] = true
      }
      setCollapsedMap(next)
    }
    const zoomIn = () => setScale(v => Math.min(1.4, Math.round((v + 0.1) * 10) / 10))
    const zoomOut = () => setScale(v => Math.max(0.65, Math.round((v - 0.1) * 10) / 10))
    const resetZoom = () => setScale(1)

    const ready = Array.isArray(collabRows)

    return h('div', { className: 'atw-topology-page', 'aria-label': '成员拓扑视图' },
      h('div', { className: 'atw-xmind-bar' },
        h('div', { className: 'atw-xmind-bar-left' },
          h('div', { className: 'atw-view-switch', role: 'group', 'aria-label': '拓扑范围' },
            h('button', { type: 'button', 'aria-pressed': scopeMode === 'global', onClick: () => setScopeMode('global') }, '全局架构'),
            h('button', { type: 'button', 'aria-pressed': scopeMode === 'workspace', disabled: !workspaceId, onClick: () => setScopeMode('workspace') }, '仅当前工作区')),
          h('div', { className: 'atw-xmind-stats' },
            tree.stats.stations ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'ready' }, `总指挥 ${tree.stats.stations}`) : null,
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.stats.commanders ? 'ready' : 'inactive' }, `项目指挥 ${tree.stats.commanders}`),
            h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': tree.stats.members ? 'ready' : 'inactive' }, `有身份成员 ${tree.stats.members}`),
            h('span', { className: 'atw-mini-badge' }, `运行中 ${tree.stats.running}`),
            tree.stats.filteredAnonymous > 0 ? h('span', { className: 'atw-mini-badge atw-status-chip', 'data-state': 'unknown', title: '成员拓扑仅展示已绑定角色或有账本身份的真实成员，匿名/未核实会话已自动过滤' }, `已过滤 ${tree.stats.filteredAnonymous} 个无身份会话`) : null,
            tree.stats.hiddenWorkspaces > 0 ? h('button', { type: 'button', className: 'atw-link', style: { fontSize: 12 }, onClick: onOpenBatch }, `另有 ${tree.stats.hiddenWorkspaces} 个未启用/未绑定目录`) : null)),
        h('div', { className: 'atw-xmind-bar-right' },
          h('div', { className: 'atw-xmind-zoom', role: 'group', 'aria-label': '画布缩放' },
            h('button', { type: 'button', 'aria-label': '缩小画布', onClick: zoomOut }, '−'),
            h('span', { className: 'atw-muted' }, `${Math.round(scale * 100)}%`),
            h('button', { type: 'button', 'aria-label': '放大画布', onClick: zoomIn }, '+'),
            scale !== 1 ? h('button', { type: 'button', className: 'atw-link', onClick: resetZoom }, '重置') : null),
          h('button', { type: 'button', onClick: expandAll }, '全部展开'),
          h('button', { type: 'button', onClick: collapseToCommanders }, '仅看指挥层'),
          onBatchModelSwitch ? h('button', { type: 'button', className: 'atw-primary', onClick: onBatchModelSwitch }, '⚡ 批量换模型') : null,
          h('button', { type: 'button', disabled: collabLoading || topologyLoading, onClick: onRefresh }, (collabLoading || topologyLoading) ? '读取中…' : '刷新拓扑'))),
      collabError ? h('div', { role: 'alert', className: 'atw-banner atw-error', style: { margin: '0 0 8px' } }, `拓扑状态读取失败：${collabError}`) : null,
      ready && tree.overallMissingNote && tree.roots.length > 0 ? h('p', { role: 'status', className: 'atw-muted', style: { margin: '0 0 6px' } },
        tree.overallMissingNote, ' ',
        h('button', { type: 'button', className: 'atw-link', onClick: onOpenCommanders }, '去设置全局总指挥')) : null,
      h('div', { className: 'atw-xmind-canvas' },
        !ready && collabLoading ? h('div', { className: 'atw-empty' }, '正在读取各指挥站与工作区的已核实身份拓扑…') :
        !tree.roots.length ? h('div', { className: 'atw-empty atw-xmind-empty' },
          h('h3', null, scopeMode === 'workspace' ? '当前工作区尚未绑定指挥身份' : '暂无已绑定身份的指挥站或工作区'),
          h('p', { className: 'atw-muted' }, '成员拓扑只展示已启用协作并完成指挥/角色身份绑定的真实节点，不会虚构无身份成员。'),
          h('div', { className: 'atw-row', style: { justifyContent: 'center', marginTop: 12 } },
            h('button', { type: 'button', className: 'atw-primary', onClick: onBind }, '创建/绑定指挥'),
            h('button', { type: 'button', onClick: onOpenCommanders }, '管理指挥官'),
            h('button', { type: 'button', onClick: onOpenBatch }, '批量设置'))) :
        h('div', { className: 'atw-xmind-stage', style: { zoom: scale } },
          h(XMindBranchTree, {
            roots: tree.roots,
            collapsedMap,
            selectedId: selectedNodeId,
            onToggle: toggleNode,
            onSelect: node => setSelectedNodeId(old => old === node.id ? '' : node.id),
          }))),
      selectedNode ? h('section', { className: 'atw-xmind-inspector', 'aria-label': '选中成员详情' },
        h('div', { className: 'atw-row' },
          h('span', { className: 'atw-xmind-identity', 'data-accent': selectedNode.accent || selectedNode.kind }, selectedNode.identity),
          h('strong', null, selectedNode.title),
          h('span', { className: 'atw-mini-badge' }, SOURCE_LABEL[selectedNode.identitySource] || '已核实身份'),
          h('span', { className: 'atw-muted' }, `${activityLabel(selectedNode.activity)}${selectedNode.lastEventTime ? ` · 最近事件 ${date(selectedNode.lastEventTime)}` : ''}`),
          h('span', { className: 'atw-spacer' }),
          selectedNode.workspaceId && selectedNode.workspaceId !== workspaceId ? h('button', { type: 'button', onClick: () => onSelectWorkspace?.(selectedNode.workspaceId) }, '切到此工作区') : null,
          selectedNode.workspaceId ? h('button', { type: 'button', className: 'atw-primary', onClick: () => onEnterProject?.(selectedNode.workspaceId, selectedNode.sessionId ? { sessionId: selectedNode.sessionId } : undefined) }, '进入任务看板') : null,
          onQuickModelSwitch && selectedNode.workspaceId && selectedNode.sessionId ? h('button', { type: 'button', onClick: () => onQuickModelSwitch({ workspaceId: selectedNode.workspaceId, sessionId: selectedNode.sessionId, label: `${selectedNode.identity} · ${selectedNode.title}` }) }, '快捷换模型') : null,
          selectedNode.raw && selectedNode.sessionId ? h('button', { type: 'button', onClick: () => onOpenExec?.(selectedNode) }, '执行详情') : null,
          onOpenChat && selectedNode.sessionId ? h('button', { type: 'button', onClick: () => onOpenChat(selectedNode.sessionId) }, '↗ 去聊天窗口') : null,
          h('button', { type: 'button', className: 'atw-link', onClick: () => setSelectedNodeId('') }, '收起')),
        selectedNode.tasks?.length ? h('div', { className: 'atw-row', style: { marginTop: 6 } },
          h('span', { className: 'atw-muted' }, '当前任务：'),
          ...selectedNode.tasks.map((task, idx) => h('span', { key: `${task.id || idx}`, className: 'atw-pill' }, `${task.id} · ${task.title || task.id} (${task.project || '账本'})`))) : null) : null)
  }

  return { XMindBranchTree, TopologyPage }
}
