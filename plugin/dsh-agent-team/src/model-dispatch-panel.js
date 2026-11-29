// MODEL-003: an isolated top-level model dispatch surface. It owns its own exact
// route client, never touches the P0 pages, and never calls host control services.
// Contract: explicit-only. `inherit` and any silent fallback are not implemented.
export function createModelDispatchPanel(React, {
  api,
  modelApi,
  array,
  MODEL_CSS,
  MODEL_ERROR_CODES,
  MODEL_ERROR_TEXT,
}) {
  const { createElement: h, useState, useEffect, useRef } = React
  const MODEL_OPERATION_STORE = new Map()
  const MODEL_OPERATION_STORAGE_PREFIX = 'dsh-agent-team.model-dispatch.op.'
  const MODEL_PERSISTED_KEYS = ['action', 'requestId', 'previewId', 'previewHash', 'dispatchId', 'taskId', 'workspaceId', 'rootSessionId', 'createdAt', 'body']

  function modelSubjectKey({ workspaceId, rootSessionId, taskId }) {
    return [workspaceId || '', rootSessionId || '', taskId || ''].join('|')
  }
  function readStoredOperation(subjectKey) {
    try {
      const raw = globalThis.localStorage?.getItem(MODEL_OPERATION_STORAGE_PREFIX + subjectKey)
      if (!raw) return null
      const parsed = JSON.parse(raw)
      if (!parsed || typeof parsed !== 'object') return null
      const kept = {}
      for (const key of MODEL_PERSISTED_KEYS) if (key in parsed) kept[key] = parsed[key]
      kept.subjectKey = subjectKey
      return kept
    } catch { return null }
  }
  function writeStoredOperation(subjectKey, operation) {
    try {
      if (!operation) { globalThis.localStorage?.removeItem(MODEL_OPERATION_STORAGE_PREFIX + subjectKey); return }
      const kept = {}
      for (const key of MODEL_PERSISTED_KEYS) if (key in operation) kept[key] = operation[key]
      globalThis.localStorage?.setItem(MODEL_OPERATION_STORAGE_PREFIX + subjectKey, JSON.stringify(kept))
    } catch { /* storage unavailable: the in-memory store still holds the handle */ }
  }
  function storeOperation(subjectKey, operation) {
    if (operation) MODEL_OPERATION_STORE.set(subjectKey, operation)
    else MODEL_OPERATION_STORE.delete(subjectKey)
    writeStoredOperation(subjectKey, operation)
  }
  function loadOperation(subjectKey) {
    const live = MODEL_OPERATION_STORE.get(subjectKey)
    if (live) return live
    const stored = readStoredOperation(subjectKey)
    if (stored) MODEL_OPERATION_STORE.set(subjectKey, stored)
    return stored
  }

  return function ModelDispatch({ workspaceId, rootSessionId, enabled, active, roots, boundRootSessionId = null, onPickRoot = null, ledgerTasks = [] }) {
    const [snapshot, setSnapshot] = useState(null)
    const [readFailed, setReadFailed] = useState(false)
    const [readError, setReadError] = useState(null)
    const [catalog, setCatalog] = useState(null)
    const [catalogError, setCatalogError] = useState(null)
    const [selection, setSelection] = useState(null)
    const [role, setRole] = useState('')
    const [promptExtra, setPromptExtra] = useState('')
    const [effort, setEffort] = useState('')
    const [source, setSource] = useState(null)
    const [sourceError, setSourceError] = useState(null)
    const [preview, setPreview] = useState(null)
    const [previewStale, setPreviewStale] = useState(false)
    const [ack, setAck] = useState(false)
    const [dispatch, setDispatch] = useState(null)
    const [pending, setPending] = useState(null)
    const [operation, setOperation] = useState(null)
    const [busy, setBusy] = useState(false)
    const [notice, setNotice] = useState('')
    const alive = useRef(true)
    const pendingRef = useRef(null)
    const preparedTaskRefRef = useRef(null)
    const staleFromServer = useRef(false)
    const generation = useRef(0)
    const inflight = useRef({})
    pendingRef.current = pending
    const clone = value => JSON.parse(JSON.stringify(value))
    const uuid = () => { if (!globalThis.crypto?.randomUUID) throw new Error('安全UUID能力不可用；不能准备预览'); return globalThis.crypto.randomUUID() }
    const deriveFrom = (snap, wantedTaskId) => {
      const rows = array(snap?.missions)
      const wanted = rows.find(row => row.slug === missionSlug)
      const group = wanted || rows.find(row => row.identityStatus === 'registered') || rows[0] || null
      const groupIdentity = group?.missionIdentity || null
      const groupBound = !!snap?.binding?.workspaceKey && !!groupIdentity?.missionId && !!groupIdentity?.generation && group?.identityStatus === 'registered'
      const groupTasks = array(group?.taskIdentities).filter(row => row.identityStatus === 'registered' && row.entityId)
      const picked = groupTasks.find(row => row.rawTaskId === wantedTaskId) || groupTasks[0] || null
      const ref = groupBound && picked && picked.entityId && picked.generation
        ? { workspaceId, workspaceKey: snap.binding.workspaceKey, missionId: groupIdentity.missionId, missionGeneration: groupIdentity.generation, taskEntityId: picked.entityId, taskGeneration: picked.generation, taskId: picked.rawTaskId }
        : null
      return { group, groupIdentity, groupBound, groupTasks, picked, ref }
    }
    const missions = array(snapshot?.missions)
    const [missionSlug, setMissionSlug] = useState('')
    const mission = missions.find(row => row.slug === missionSlug)
      || missions.find(row => row.identityStatus === 'registered')
      || missions[0]
      || null
    const identity = mission?.missionIdentity || null
    const taskIdentities = array(mission?.taskIdentities)
    const bound = !!snapshot?.binding?.workspaceKey && !!identity?.missionId && !!identity?.generation && mission?.identityStatus === 'registered'
    const registeredTasks = taskIdentities.filter(row => row.identityStatus === 'registered' && row.entityId)
    const [taskId, setTaskId] = useState('')
    const task = registeredTasks.find(row => row.rawTaskId === taskId) || registeredTasks[0] || null
    const taskRef = bound && task && task.entityId && task.generation
      ? { workspaceId, workspaceKey: snapshot.binding.workspaceKey, missionId: identity.missionId, missionGeneration: identity.generation, taskEntityId: task.entityId, taskGeneration: task.generation, taskId: task.rawTaskId }
      : null
    const bindingReason = !snapshot ? '尚未读取绑定来源。' : !snapshot.binding?.workspaceKey ? 'TASK_BINDING_UNAVAILABLE：当前工作区没有已登记绑定。' : !identity?.missionId ? 'TASK_BINDING_UNAVAILABLE：既有任务组没有登记身份。' : mission?.identityStatus !== 'registered' ? `TASK_BINDING_UNAVAILABLE：任务组身份状态为 ${mission?.identityStatus || '未知'}。` : !registeredTasks.length ? 'TASK_BINDING_UNAVAILABLE：该任务组没有已登记的任务身份。' : ''
    const routes = array(catalog?.allowedRoutes)
    const route = selection ? routes.find(row => row.provider === selection.provider && row.model === selection.model) : null
    const efforts = array(route?.reasoning?.efforts)
    const selectedRoute = selection ? { provider: selection.provider, model: selection.model, ...(effort ? { reasoningEffort: effort } : {}) } : null
    const hasSelection = !!(selectedRoute?.provider && selectedRoute?.model)
    const catalogReady = catalog?.status === 'ready'
    const subjectKey = modelSubjectKey({ workspaceId, rootSessionId, taskId: task?.rawTaskId || taskId })
    const ledgerRole = (() => {
      const ledger = array(ledgerTasks).find(row => row && (row.id === (task?.rawTaskId || taskId)))
      return ledger && typeof ledger.role === 'string' ? ledger.role : ''
    })()
    const defaultRole = ledgerRole || (typeof task?.role === 'string' ? task.role : '')
    useEffect(() => { setRole(defaultRole) }, [subjectKey, defaultRole])
    const blockedByOperation = !!operation
    const roleReady = role.trim().length > 0
    const canPrepare = !!(enabled && active && workspaceId && rootSessionId && taskRef && source?.taskVersionToken && hasSelection && !blockedByOperation)
    useEffect(() => { alive.current = true; return () => { alive.current = false } }, [])
    useEffect(() => {
      if (!enabled || !active || !workspaceId) return
      let cancelled = false
      setReadFailed(false); setReadError(null)
      api({ action: 'p0-read', contractVersion: 1, workspaceId, workspaceKey: null, missionIdentity: null }).then(result => {
        if (cancelled || !alive.current) return
        setSnapshot(result.data); setReadFailed(!result.data)
      }).catch(err => { if (!cancelled && alive.current) { setReadFailed(true); setReadError({ code: err?.code ?? null, message: err?.message ?? String(err) }) } })
      return () => { cancelled = true }
    }, [enabled, active, workspaceId])
    useEffect(() => {
      if (!enabled || !active) return
      const stored = loadOperation(subjectKey)
      if (!stored) { setOperation(null); setPending(null); return }
      setOperation(stored)
      const sameSubject = stored.workspaceId === workspaceId
        && stored.rootSessionId === rootSessionId
        && (stored.taskId ?? '') === (task?.rawTaskId || taskId || '')
      if (!sameSubject) { setOperation(null); setPending(null); return }
      if (stored.body) setPending({ action: stored.action, requestId: stored.requestId, body: stored.body })
      else setPending(null)
      if (stored.dispatchId) setDispatch({ dispatchId: stored.dispatchId, status: 'unknown', restored: true })
      setNotice(stored.body
        ? '存在未决请求：必须先同 ID 重试或查询分派状态，不会静默丢弃。'
        : '存在未决请求，但原载荷已不可得：只能查询分派状态，不能重建请求冒充原意图。')
    }, [subjectKey, enabled, active, workspaceId, rootSessionId, task?.rawTaskId, taskId])
    useEffect(() => {
      if (!preview) return
      const boundTaskRef = preview.targetBinding?.taskRef || null
      const boundRoot = preview.targetBinding?.rootSessionId || null
      const sentTaskRef = preparedTaskRefRef.current
      const echoKeys = boundTaskRef && typeof boundTaskRef === 'object' ? Object.keys(boundTaskRef) : []
      const echoIsEmpty = !boundTaskRef || echoKeys.length === 0
      const currentMatchesSent = !!sentTaskRef && !!taskRef
        && Object.keys(sentTaskRef).every(key => sentTaskRef[key] === taskRef[key])
        && Object.keys(taskRef).every(key => taskRef[key] === sentTaskRef[key])
      const echoMatches = echoIsEmpty
        ? true
        : (!!sentTaskRef
          && Object.keys(sentTaskRef).every(key => sentTaskRef[key] === boundTaskRef[key])
          && echoKeys.every(key => boundTaskRef[key] === sentTaskRef[key]))
      const sameRoot = !boundRoot || boundRoot === rootSessionId
      if (!currentMatchesSent || !echoMatches || !sameRoot) {
        setPreviewStale(true); setAck(false)
        setNotice('绑定已变化（任务或根会话），请重新 prepare；旧预览已失效。')
      } else if (previewStale && !staleFromServer.current) {
        setPreviewStale(false); setAck(false)
        setNotice('')
      }
    }, [preview, taskRef, rootSessionId])
    const fail = (err, scope) => {
      const code = typeof err?.code === 'string' && MODEL_ERROR_CODES.includes(err.code) ? err.code : 'DISPATCH_UNAVAILABLE'
      const payload = { code, message: MODEL_ERROR_TEXT[code] || '请求被拒绝，详情以服务端为准。', scope, dispatchId: err?.dispatchId || null, unknown: !err?.status }
      if (scope === 'catalog') setCatalogError(payload)
      else if (scope === 'source') setSourceError(payload)
      else setNotice('')
      return payload
    }
    async function loadCatalog() {
      if (!enabled || !active || !workspaceId || !rootSessionId) return
      setBusy(true); setCatalogError(null)
      try {
        const data = await modelApi({ action: 'catalog', workspaceId, rootSessionId })
        if (!alive.current) return
        setCatalog(data); setNotice('')
      } catch (err) { if (alive.current) fail(err, 'catalog') }
      finally { if (alive.current) setBusy(false) }
    }
    async function loadSource() {
      if (!taskRef) { setSourceError({ code: 'TASK_BINDING_UNAVAILABLE', message: MODEL_ERROR_TEXT.TASK_BINDING_UNAVAILABLE, scope: 'source', dispatchId: null }); return }
      setBusy(true); setSourceError(null)
      try {
        const fresh = await api({ action: 'p0-read', contractVersion: 1, workspaceId, workspaceKey: null, missionIdentity: null })
        if (!alive.current) return
        if (fresh?.data) setSnapshot(fresh.data)
        const data = await modelApi({ action: 'task-source', workspaceId, rootSessionId, taskRef })
        if (!alive.current) return
        setSource(data); setNotice('')
      } catch (err) { if (alive.current) fail(err, 'source') }
      finally { if (alive.current) setBusy(false) }
    }
    async function readFreshSource() {
      const fresh = await api({ action: 'p0-read', contractVersion: 1, workspaceId, workspaceKey: null, missionIdentity: null })
      const snap = fresh?.data || null
      if (!snap) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：无法读取绑定与身份来源'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      const derived = deriveFrom(snap, task?.rawTaskId || taskId)
      if (!derived.ref) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：刷新后该任务身份已不存在或未登记，请重新选择任务。'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      const sameSubject = taskRef
        && Object.keys(taskRef).every(key => taskRef[key] === derived.ref[key])
        && Object.keys(derived.ref).every(key => derived.ref[key] === taskRef[key])
      if (!sameSubject) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：刷新后任务身份已改变，请重新选择任务后再准备。'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      const data = await modelApi({ action: 'task-source', workspaceId, rootSessionId, taskRef: derived.ref })
      if (!data?.taskVersionToken) throw Object.assign(new Error('TASK_BINDING_UNAVAILABLE：刷新未取得任务来源版本标识。'), { code: 'TASK_BINDING_UNAVAILABLE', status: 409 })
      return { snapshot: snap, taskRef: derived.ref, taskVersionToken: data.taskVersionToken, source: data }
    }
    async function prepare(retry = false) {
      if (inflight.current.prepare) return
      if (!retry && pendingRef.current) return
      if (!retry && !canPrepare) return
      let body = retry && pendingRef.current?.body
        ? clone(pendingRef.current.body)
        : { action: 'prepare', workspaceId, rootSessionId, taskRef, role: role.trim(), promptExtra: promptExtra.trim(), expectedTaskVersionToken: source.taskVersionToken, choice: { mode: 'explicit', selection: selectedRoute }, requestId: uuid() }
      if (!retry && previewStale) {
        const myGeneration = ++generation.current
        inflight.current.prepare = true
        setBusy(true); setNotice(''); setSourceError(null)
        let fresh = null
        try {
          fresh = await readFreshSource()
        } catch (err) {
          if (alive.current && myGeneration === generation.current) {
            const info = fail(err, 'source')
            setNotice(`${info.code}：${info.message} 未发送准备请求。`)
          }
          inflight.current.prepare = false
          if (alive.current) setBusy(false)
          return
        }
        if (!alive.current || myGeneration !== generation.current) { inflight.current.prepare = false; return }
        setSnapshot(fresh.snapshot); setSource(fresh.source)
        body = { action: 'prepare', workspaceId, rootSessionId, taskRef: fresh.taskRef, role: role.trim(), promptExtra: promptExtra.trim(), expectedTaskVersionToken: fresh.taskVersionToken, choice: { mode: 'explicit', selection: selectedRoute }, requestId: uuid() }
        generation.current = myGeneration
      }
      const myGeneration = ++generation.current
      inflight.current.prepare = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi(body)
        if (!alive.current || myGeneration !== generation.current) return
        setPending(null); setOperation(null); storeOperation(subjectKey, null)
        preparedTaskRefRef.current = clone(body.taskRef)
        staleFromServer.current = false
        setPreview({ ...data, requestId: body.requestId }); setPreviewStale(false); setAck(false); setDispatch(null)
        setNotice('已冻结预览；尚未创建任何成员。')
      } catch (err) {
        if (!alive.current || myGeneration !== generation.current) return
        const info = fail(err, 'prepare')
        if (err?.code === 'SOURCE_OR_TEMPLATE_CHANGED') { staleFromServer.current = true; setPreviewStale(true); setPreview(null); setAck(false) }
        if (err?.status && err.status < 500) { setPending(null); setOperation(null); storeOperation(subjectKey, null) }
        else {
          setPending({ action: 'prepare', requestId: body.requestId, body })
          const record = { action: 'prepare', requestId: body.requestId, body, taskId: task?.rawTaskId || taskId, workspaceId, rootSessionId, createdAt: Date.now() }
          setOperation(record); storeOperation(subjectKey, record)
        }
        setNotice(err?.status ? `${info.code}：${info.message}` : `请求结果未知：${info.message} 原请求标识 ${body.requestId} 与原载荷已保留。`)
      } finally { inflight.current.prepare = false; if (alive.current) setBusy(false) }
    }
    async function confirm(retry = false) {
      if (inflight.current.confirm) return
      if (!retry && pendingRef.current) return
      if (!retry && !(preview && ack && !previewStale)) return
      const body = retry && pendingRef.current?.body
        ? clone(pendingRef.current.body)
        : { action: 'confirm', previewId: preview.previewId, previewHash: preview.previewHash, requestId: uuid(), confirmed: true }
      const myGeneration = ++generation.current
      inflight.current.confirm = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi(body)
        if (!alive.current || myGeneration !== generation.current) return
        setPending(null); setOperation(null); storeOperation(subjectKey, null)
        setDispatch(data)
        const handle = { action: 'confirm', requestId: body.requestId, dispatchId: data?.dispatchId || null, previewId: body.previewId, taskId: task?.rawTaskId || taskId, workspaceId, rootSessionId, createdAt: Date.now() }
        if (data?.status === 'accepted') {
          setOperation(handle); storeOperation(subjectKey, handle)
          setNotice('已接收，尚无本次请求模型证据。')
        } else {
          setPending({ action: 'confirm', requestId: body.requestId, body })
          setOperation({ ...handle, body }); storeOperation(subjectKey, { ...handle, body })
          setNotice('请求结果未知，保留原分派句柄供查询。')
        }
      } catch (err) {
        if (!alive.current || myGeneration !== generation.current) return
        const info = fail(err, 'confirm')
        if (['SOURCE_OR_TEMPLATE_CHANGED', 'BINDING_STALE', 'ROLE_NOT_BOUND', 'WORKSPACE_FORBIDDEN', 'MANAGEMENT_FORBIDDEN'].includes(err?.code)) { staleFromServer.current = true; setPreviewStale(true); setAck(false) }
        if (err?.code === 'PENDING_DISPATCH_EXISTS') { setDispatch({ dispatchId: err.dispatchId, status: 'unknown', existing: true }) }
        if (err?.status && err.status < 500) { setPending(null); setOperation(null); storeOperation(subjectKey, null) }
        else {
          setPending({ action: 'confirm', requestId: body.requestId, body })
          const record = { action: 'confirm', requestId: body.requestId, body, previewId: body.previewId, dispatchId: err?.dispatchId || null, taskId: task?.rawTaskId || taskId, workspaceId, rootSessionId, createdAt: Date.now() }
          setOperation(record); storeOperation(subjectKey, record)
        }
        setNotice(err?.status ? `${info.code}：${info.message}` : `请求结果未知：${info.message} 原请求标识 ${body.requestId} 与原载荷已保留，不会再次创建。`)
      } finally { inflight.current.confirm = false; if (alive.current) setBusy(false) }
    }
    async function queryStatus() {
      const dispatchId = dispatch?.dispatchId || operation?.dispatchId
      if (!dispatchId) { setNotice('没有可查询的分派：尚未产生 dispatchId。'); return }
      if (inflight.current.status) return
      const myGeneration = ++generation.current
      inflight.current.status = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi({ action: 'status', dispatchId })
        if (!alive.current || myGeneration !== generation.current) return
        setDispatch(old => ({ ...(old || {}), ...data }))
        if (data?.status === 'accepted' || data?.status === 'failed') {
          setPending(null); setOperation(null); storeOperation(subjectKey, null)
        }
        setNotice(`已查询：${data?.status || 'unknown'}${data?.hostChild ? ` · 宿主子会话=${data.hostChild}` : ''}${data?.errorCode ? ` · ${data.errorCode}` : ''}${data?.errorMessage ? ` · ${data.errorMessage}` : ''}`)
      } catch (err) {
        if (!alive.current || myGeneration !== generation.current) return
        const info = fail(err, 'status')
        setNotice(`${info.code}：${info.message}`)
      } finally { inflight.current.status = false; if (alive.current) setBusy(false) }
    }
    async function cancelDispatch() {
      const dispatchId = dispatch?.dispatchId || operation?.dispatchId
      if (!dispatchId) { setNotice('没有可放弃的分派。'); return }
      if (inflight.current.status) return
      inflight.current.status = true
      setBusy(true); setNotice('')
      try {
        const data = await modelApi({ action: 'cancel', dispatchId })
        if (!alive.current) return
        setDispatch(old => ({ ...(old || {}), ...data }))
        setPending(null); setOperation(null); storeOperation(subjectKey, null)
        setNotice(`已放弃分派 ${dispatchId} 并释放任务占用，可以重新准备。`)
      } catch (err) {
        if (!alive.current) return
        const info = fail(err, 'status')
        setNotice(`${info.code}：${info.message}`)
      } finally { inflight.current.status = false; if (alive.current) setBusy(false) }
    }
    function pickRoute(provider, model) {
      if (blockedByOperation) { setNotice('存在未决请求，必须先同 ID 重试或查询分派状态；不能静默更换模型。'); return }
      const next = { provider, model }
      setSelection(next)
      setEffort('')
      setPreview(null); setPreviewStale(false); setAck(false); setPending(null)
      preparedTaskRefRef.current = null
      staleFromServer.current = false
      setDispatch(null)
    }
    const providerIds = [...new Set(routes.map(row => row.provider))]
    const kv = (label, value) => h('div', { className: 'atw-model-kv' }, h('b', null, label), h('span', null, value == null || value === '' ? '未提供' : String(value)))
    const card = (title, child) => h('section', { className: 'atw-model-card' }, h('h3', null, title), child)
    const hostModelText = dispatch?.hostRequestModel == null ? '尚无本次请求模型证据（hostRequestModel=null）' : `宿主请求模型：${dispatch.hostRequestModel}`
    const supplierText = dispatch?.supplierExecution === 'unknown' || !dispatch ? '供应商实际执行：未知' : `供应商实际执行：${dispatch.supplierExecution}`
    const selectedText = dispatch?.expected?.provider
      ? `${dispatch.expected.provider} / ${dispatch.expected.model}${dispatch.expected.reasoningEffort ? ` / effort=${dispatch.expected.reasoningEffort}` : ''}`
      : preview?.selectionResolved?.provider
        ? `${preview.selectionResolved.provider} / ${preview.selectionResolved.model}${preview.selectionResolved.reasoningEffort ? ` / effort=${preview.selectionResolved.reasoningEffort}` : ''}`
        : hasSelection ? `${selectedRoute.provider} / ${selectedRoute.model}${selectedRoute.reasoningEffort ? ` / effort=${selectedRoute.reasoningEffort}` : ''}` : '尚未选择模型'
    const dispatchState = !dispatch ? (pending?.action === 'confirm' ? 'unknown' : null) : dispatch.status === 'accepted' ? 'accepted' : dispatch.status === 'unknown' ? 'unknown' : 'failed'
    const stateLabel = { accepted: '已接收（accepted）', unknown: '结果未知（unknown）', failed: '失败（failed）' }
    return h('div', { className: 'atw-model', 'aria-label': '模型分派', 'aria-busy': busy },
      h('style', null, MODEL_CSS),
      h('div', { className: 'atw-model-scroll' }, h('div', { className: 'atw-model-inner' },
        h('h2', null, '模型分派'),
        h('p', { className: 'atw-muted' }, '为单个已绑定 CLI 任务显式选择一个模型并真实创建一个成员。'),
        h('div', { className: 'atw-row', style: { marginBottom: 12 } },
          h('button', { type: 'button', className: 'atw-primary', disabled: busy || !enabled || !active || !workspaceId || !rootSessionId, onClick: loadCatalog }, '读取模型目录'),
          h('button', { type: 'button', disabled: busy || !enabled || !active || !taskRef, onClick: loadSource }, '读取任务来源'),
          h('button', { type: 'button', disabled: busy || !canPrepare, onClick: () => prepare(false), 'aria-describedby': 'atw-model-prepare-reason' }, previewStale ? '刷新来源并重新准备' : '准备冻结预览'),
          h('span', { id: 'atw-model-prepare-reason', className: 'atw-model-reasons' }, !enabled ? '模型分派能力未启用。' : !rootSessionId ? '未选定根会话。' : !taskRef ? bindingReason : !source?.taskVersionToken ? '尚未读取任务来源。' : !hasSelection ? '尚未选择模型。' : previewStale ? '预览已过期，必须重新准备；点击「刷新来源并重新准备」将先只读刷新任务来源与版本标识，再以新的请求标识发送一次新的准备请求（不会重放被拒绝的那次）。' : '将读取服务端正文并冻结预览，不创建成员。')),
        !enabled ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, '请先选择工作区。模型分派必须绑定到当前工作区的真实根会话。') : null,
        readFailed ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `${readError?.code || 'TASK_BINDING_UNAVAILABLE'}：${readError?.message || '无法读取绑定与身份来源'}（模型分派已安全禁用；不会凭猜测构造任务引用）`) : null,
        catalogError ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `${catalogError.code}：${catalogError.message}`, catalogError.code === 'DISPATCH_DISABLED' ? h('p', { className: 'atw-muted' }, '模型分派未启用；候选不可用，且不会自动启用。') : null) : null,
        operation ? h('div', { role: 'alert', className: 'atw-banner atw-error' },
          `存在未决请求（${operation.action}），必须先同 ID 重试或查询分派状态；不会静默丢弃，也不允许更换模型/任务/根会话/工作区。`,
          h('div', { className: 'atw-model-kv' },
            kv('动作', operation.action),
            kv('requestId', operation.requestId),
            kv('dispatchId', operation.dispatchId || '未产生'),
            kv('previewId', operation.previewId || '未产生')),
          h('div', { className: 'atw-row' },
            operation.body ? h('button', { type: 'button', disabled: busy, onClick: () => operation.action === 'confirm' ? confirm(true) : prepare(true) }, '同 ID 原载荷重试') : null,
            operation.dispatchId ? h('button', { type: 'button', disabled: busy, onClick: queryStatus }, '查询分派状态') : null,
            h('button', { type: 'button', disabled: busy, onClick: async () => { if (operation.action === 'confirm' && operation.dispatchId) { try { await modelApi({ action: 'cancel', dispatchId: operation.dispatchId }) } catch { /* local abandon still proceeds; occupancy may be released later */ } } setOperation(null); setPending(null); setDispatch(null); storeOperation(subjectKey, null); setNotice('已显式放弃未决请求，并释放该分派的任务占用。') } }, '显式放弃未决请求'))) : null,
        notice && !(operation && notice.startsWith('存在未决请求')) ? h('div', { role: 'status', className: 'atw-banner' }, notice) : null,
        card('① 绑定与父会话', h(React.Fragment, null,
          h('details', { className: 'atw-disclosure' }, h('summary', null, '绑定身份与追踪详情'), h('div', { className: 'atw-model-grid' },
            kv('工作区', workspaceId || '未选择'),
            kv('rootSessionId', rootSessionId || '未选定'),
            kv('绑定状态', snapshot?.binding ? '已登记（项目绑定）' : '未登记（项目绑定缺失：需要 workspaceKey + missionIdentity）'),
            kv('指挥绑定', boundRootSessionId ? `已绑定 ${boundRootSessionId}` : '未绑定指挥'),
            kv('任务组身份', identity?.missionId ? `${identity.missionId} · generation=${identity.generation}` : '未登记'),
            kv('任务组身份状态', mission?.identityStatus || '未登记'),
            kv('任务身份', task ? `${task.rawTaskId} · entityId=${task.entityId} · generation=${task.generation} · ${task.identityStatus}` : '未登记'))),
          h('p', { className: 'atw-muted' }, '任务引用完全来自服务端读取的绑定与身份，前端不编造路径、slug 或会话。'),
          !missions.length ? h('p', { className: 'atw-muted' }, '该工作区账本里还没有任务组与任务身份（missions 为空），因此「任务组身份」「任务身份」只能显示未登记；这不影响指挥绑定，但下发前必须先在项目里创建任务。') : null,
          !bound || !task ? h('p', { role: 'alert', className: 'atw-model-reasons' }, bindingReason) : null,
          missions.length > 1 ? h('label', { className: 'atw-field' }, h('span', null, '选择任务组'), h('select', { 'aria-label': '选择任务组', value: mission?.slug || '', disabled: busy || blockedByOperation, onChange: e => { setMissionSlug(e.target.value); setTaskId(''); setSource(null); setPreview(null); setPreviewStale(false); setAck(false); preparedTaskRefRef.current = null; staleFromServer.current = false } }, ...missions.map(row => h('option', { key: row.slug, value: row.slug }, `${row.slug} · ${row.identityStatus}`)))) : null,
          missions.length === 1 ? h('p', { className: 'atw-muted' }, `当前仅使用任务组：${mission?.slug || '未登记'}；其余任务组未使用。`) : null,
          h('label', { className: 'atw-field' }, h('span', null, '执行角色（顶级会话身份）'), h('input', { 'aria-label': '执行角色', value: role, disabled: busy || blockedByOperation, placeholder: '例如：后端开发工程师', onChange: e => setRole(e.target.value) })),
          h('p', { className: 'atw-muted' }, '角色会以 role:<名称> 绑定到新建的顶级会话，并写进会话标题；它只代表身份，不授予指挥权限。'),
          !roleReady ? h('p', { role: 'alert', className: 'atw-model-reasons' }, '请填写执行角色：顶级会话必须有身份，未填写时不会绑定身份、标题也不含角色。') : null,
          h('label', { className: 'atw-field' }, h('span', null, '补充提示（可选，会追加到冻结正文）'), h('textarea', { rows: 3, 'aria-label': '补充提示', value: promptExtra, disabled: busy || blockedByOperation, placeholder: '例如：只跑与本任务相关的 3 个用例；不要重跑全量回归；预算 10 分钟', onChange: e => setPromptExtra(e.target.value) })),
          h('p', { className: 'atw-muted' }, '补充提示与正文一起冻结、一起哈希；可在准备后展开「完整投递正文」核对。'),
          roots?.length ? h('details', { className: 'atw-disclosure' }, h('summary', null, `根会话（${roots.length}）与切换说明`), h('p', { className: 'atw-muted' }, `可选根会话 ${roots.length} 个。请在「Agent 团队」按身份选择根会话。`)) : null,
          boundRootSessionId && rootSessionId !== boundRootSessionId
            ? h('div', { role: 'alert', className: 'atw-model-reasons' },
                h('p', null, '请选择本工作区已绑定的项目指挥，再进行模型分派。'),
                onPickRoot ? h('button', { type: 'button', className: 'atw-primary', disabled: busy, onClick: () => onPickRoot(boundRootSessionId) }, '改用已绑定的指挥会话') : null)
            : null,
          registeredTasks.length > 1 ? h('label', { className: 'atw-field' }, h('span', null, '选择已登记任务'), h('select', { 'aria-label': '选择已登记任务', value: task?.rawTaskId || '', disabled: busy || blockedByOperation, onChange: e => { setTaskId(e.target.value); setSource(null); setPreview(null); setPreviewStale(false); setAck(false); preparedTaskRefRef.current = null; staleFromServer.current = false } }, ...registeredTasks.map(row => h('option', { key: row.rawTaskId, value: row.rawTaskId }, `${row.rawTaskId} · ${row.identityStatus}`)))) : null,
          taskRef ? h('details', null, h('summary', null, '任务引用原文（只读）'), h('pre', { className: 'atw-model-prompt' }, JSON.stringify(taskRef, null, 2))) : null)),
        card('② 模型选择（仅 explicit）', h(React.Fragment, null,
          h('p', { className: 'atw-muted' }, '继承父/主模型：本期不可用（explicit-only，服务端 400 CHOICE_REQUIRED）。本页不发送 inherit，不回落父会话模型，也不静默换模。'),
          catalogError ? h('p', { className: 'atw-model-reasons' }, `目录不可用（${catalogError.code}），无可选模型。`) : null,
          catalogReady && !routes.length ? h('p', { role: 'alert', className: 'atw-model-reasons' }, '允许清单与运行目录的交集为空，没有可选模型；请勿手填模型 ID。') : null,
          h('div', null, ...providerIds.map(provider => h('div', { key: provider, style: { marginBottom: 10 } },
            h('h4', null, provider),
            h('div', { className: 'atw-row' }, ...routes.filter(row => row.provider === provider).map(row => h('button', {
              key: `${row.provider}/${row.model}`,
              type: 'button',
              'aria-label': `选择模型 ${row.provider}/${row.model}`,
              'aria-pressed': selection?.provider === row.provider && selection?.model === row.model,
              disabled: busy || blockedByOperation,
              onClick: () => pickRoute(row.provider, row.model),
            }, `${row.model}${selection?.provider === row.provider && selection?.model === row.model ? ' ✓' : ''}`)))))),
          efforts.length ? h('label', { className: 'atw-field' }, h('span', null, '推理强度（reasoningEffort）'), h('select', { 'aria-label': '推理强度', value: effort, disabled: busy || !route || blockedByOperation, onChange: e => setEffort(e.target.value) }, h('option', { value: '' }, '不指定'), ...efforts.map(item => h('option', { key: item.id, value: item.id }, item.name || item.id)))) : null,
          !efforts.length ? h('p', { className: 'atw-model-reasons' }, '该路由未提供 reasoningEffort；不携带该字段。') : null,
          catalog?.price ? h('p', { className: 'atw-model-reasons' }, `价格：${catalog.price === 'unknown' ? '未知' : catalog.price}（不按模型 ID 推断成本或质量）`) : null,
          h('p', { className: 'atw-model-reasons' }, `目录状态：${catalog?.status || '未读取'} · 供应商执行：${catalog?.supplierExecution || 'unknown'}`))),
        card('③ 准备与冻结预览', h(React.Fragment, null,
          source ? h('details', { className: 'atw-disclosure' }, h('summary', null, '任务来源技术详情'), h('div', { className: 'atw-model-grid atw-technical' }, kv('taskVersionToken', source.taskVersionToken), kv('templateVersion', source.templateVersion))) : null,
          sourceError ? h('div', { role: 'alert', className: 'atw-model-reasons' }, `${sourceError.code}：${sourceError.message}`) : null,
          previewStale ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, '预览已过期（SOURCE_OR_TEMPLATE_CHANGED）：必须重新准备预览后才能确认；请在上方点击「刷新来源并重新准备」，该操作会先只读刷新来源与版本标识再发送一次新的准备请求，确认按钮在重新准备成功前保持禁用。') : null,
          pending ? h('div', { role: 'alert', className: 'atw-banner atw-error' }, `请求结果未知：${pending.action} 的请求标识 ${pending.requestId} 已保留；原载荷逐字节保留，可同 ID 重试，不会换模型或重建。`) : null,
          pending ? h('button', { type: 'button', disabled: busy, onClick: () => (pending.action === 'confirm' ? confirm(true) : prepare(true)) }, '同 ID 原载荷重试') : null,
          preview ? h(React.Fragment, null,
            h('details', { className: 'atw-disclosure' }, h('summary', null, '预览技术详情'), h('div', { className: 'atw-model-grid atw-technical' },
              kv('previewId', preview.previewId), kv('previewHash', preview.previewHash), kv('revision', preview.revision),
              kv('taskVersionToken', preview.taskVersionToken), kv('templateVersion', preview.templateVersion), kv('templateHash', preview.templateHash),
              kv('promptHash', preview.promptHash), kv('catalogHash', preview.catalogHash), kv('expiresAt', preview.expiresAt),
              kv('selectionSource', preview.selectionSource), kv('选择已解析', preview.selectionResolved ? `${preview.selectionResolved.provider} / ${preview.selectionResolved.model}${preview.selectionResolved.reasoningEffort ? ` / effort=${preview.selectionResolved.reasoningEffort}` : ''}` : '未提供'))),
            h('p', { className: 'atw-status-note' }, '冻结预览已准备 · 请核对完整正文后确认'),
            h('h4', null, '完整冻结正文（逐字可读）'),
            h('details', { className: 'atw-disclosure' }, h('summary', null, '展开完整投递正文'), h('pre', { className: 'atw-model-prompt' }, preview.promptText)),
            h('details', { className: 'atw-disclosure' }, h('summary', null, '来源证据'), h('div', { className: 'atw-model-grid atw-technical' }, kv('bindingRevision', preview.sourceEvidence?.bindingRevision), kv('schema', preview.sourceEvidence?.schema)), ...Object.entries(preview.sourceEvidence?.sources || {}).map(([name, hash]) => kv(name, hash))),
            preview.targetBinding ? h('details', null, h('summary', null, '目标绑定（只读）'), h('pre', { className: 'atw-model-prompt' }, JSON.stringify(preview.targetBinding, null, 2))) : null) : null,
          !preview && !pending ? h('p', { className: 'atw-muted' }, '尚未准备预览。正文由服务端按固定模板构造并冻结；前端不接受客户端正文或正文哈希。') : null)),
        card('④ 确认', h(React.Fragment, null,
          h('p', null, '确认将真实创建一个成员并下发此冻结正文。'),
          h('label', { className: 'atw-row' }, h('input', { type: 'checkbox', checked: ack, disabled: busy || !preview || previewStale || !!pending, onChange: e => setAck(e.target.checked) }), '我已逐字核对冻结正文，确认真实创建一个成员并下发'),
          h('button', { type: 'button', className: 'atw-primary', disabled: busy || !preview || previewStale || !ack || !!pending, onClick: () => confirm(false) }, '确认创建并下发'),
          pending && pending.action === 'confirm' ? h('button', { type: 'button', disabled: busy, onClick: () => confirm(true) }, '同 ID 原载荷重试') : null,
          h('p', { className: 'atw-model-reasons' }, '确认仅对当前 previewId/previewHash 与本次 confirm 自己的新 requestId 生效（不复用 prepare 的 requestId）；服务端会重新核验来源、模板、目录与权限，变化时返回 409。'))),
        card('⑤ 结果', h(React.Fragment, null,
          h('div', { className: 'atw-model-state' },
            h('div', null, h('b', null, '所选模型（explicit）'), h('span', null, selectedText)),
            h('div', null, h('b', null, '宿主请求模型'), h('span', null, hostModelText)),
            h('div', null, h('b', null, '供应商执行'), h('span', null, supplierText))),
          h('p', { style: { marginTop: 10 } }, `分派状态：${dispatchState ? stateLabel[dispatchState] : '尚未发起分派'}`),
          dispatch?.workerKind === 'root-session' ? h('p', { className: 'atw-muted' }, '该 Worker 是顶级会话：可在左侧边栏直接打开，子会话由它自己派生。') : null,
          dispatch?.dispatchId ? kv('dispatchId', dispatch.dispatchId) : null,
          dispatch?.childId ? kv('childId', dispatch.childId) : null,
          dispatch?.verificationStatus ? kv('verificationStatus', dispatch.verificationStatus) : null,
          dispatch?.hostChild ? kv('宿主子会话', dispatch.hostChild) : null,
          dispatch?.role ? kv('执行角色', dispatch.role) : null,
          dispatch?.role ? kv('角色绑定', dispatch.roleBound ? `已绑定（role:${dispatch.role}）` : `未绑定：${dispatch.roleError || '未知原因'}`) : null,
          dispatch?.errorCode ? kv('失败代码', `${dispatch.errorCode}${dispatch.errorMessage ? ` · ${dispatch.errorMessage}` : ''}`) : null,
          dispatch?.dispatchId ? h('button', { type: 'button', disabled: busy, onClick: queryStatus }, '查询分派状态') : null,
          dispatch?.dispatchId && dispatch.status !== 'accepted' ? h('button', { type: 'button', disabled: busy, onClick: cancelDispatch, style: { marginLeft: 8 } }, '放弃该分派并释放占用') : null,
          h('p', { className: 'atw-model-reasons' }, 'accepted 只表示已接收创建与投递，不代表已推理、更不代表供应商内部使用了该模型。unknown 状态只允许用同一 dispatchId 查询，不会再次创建。'))),
        h('section', { className: 'atw-model-card atw-model-foot' },
          h('h3', null, '四个能力门（分别展示，不互相推导）'),
          h('ul', null,
            h('li', null, '① 候选实现独审：本页为候选前端实现，尚未获得独立审核结论。'),
            h('li', null, '② 真实运行创建接收：尚未验收；真实 owner、真实目录、真实 child 请求均未验证。'),
            h('li', null, '③ 本次请求模型证据：尚无（hostRequestModel=null，verificationStatus=unavailable）。'),
            h('li', null, '④ 供应商实际执行证明：未知（supplierExecution=unknown）。')),
          h('p', { className: 'atw-muted' }, '本页不继承父/主模型，不静默换模；价格与可用性未知。候选实现独审 ≠ 真实运行创建 ≠ 本次请求模型证据 ≠ 供应商证明。')))))
  }
}
