  // ---------------------------------------------------------------------------
  // P4-02 host wiring — READ-ONLY views over the phase-3 stores.
  //
  // These are the FIRST host-side entry points into relation-store.js /
  // loop-store.js / project-identity.js. The phase-2 header of relation-store.js
  // says the module is "deliberately NOT imported by src/index.js"; this batch is
  // the batch that changes that, and it changes it in ONE direction only:
  //
  //   * READ-ONLY. Only `get` / `list` / `listPlanReferences` / `inspect` /
  //     `journalMode` / `counts` / `fourStateSnapshot` / `commandProjection` /
  //     `commandLinks` are reachable. No `create` / `update` / `linkTask` /
  //     `registerPlanReference` / `deliver` / `rework` call is made from the
  //     host path, so the route can never mutate the ledger, P0 or the stores.
  //   * ZERO MODEL CALLS. No model route is resolved and no dispatch happens.
  //   * REAL ENTRY POINTS. The route calls the phase-3 modules' own functions;
  //     it does not re-implement their logic.
  //   * REAL ERROR CODES. A store fault (PLAN_REFERENCE_NOT_FOUND,
  //     PLAN_HOST_VERIFICATION_UNSUPPORTED, PLAN_CONFIRMATION_EVIDENCE_REQUIRED,
  //     REFERENCE_SCOPE_MISMATCH, MISSION_NOT_IN_MAPPING, ...) is surfaced with
  //     its own `code` and `status` — it is never flattened into a 200.
  // ---------------------------------------------------------------------------
  let hostStores = null
  function openHostStores() {
    if (hostStores) return hostStores
    const root = config.workspaceRoot
    // The mapping document is the identity authority. If it is missing or
    // corrupt the route reports that fact; it never fabricates identities.
    const mappingPath = join(root, DEFAULT_MAPPING_PATH)
    const loaded = loadMappingDocument(mappingPath)
    if (!loaded.exists) throw Object.assign(new Error(`映射文档不存在：${DEFAULT_MAPPING_PATH}`), { code: 'MAPPING_NOT_FOUND', status: 503 })
    if (loaded.corrupt) throw Object.assign(new Error(`映射文档不可读：${loaded.corrupt.message}`), { code: 'MAPPING_UNREADABLE', status: 503 })
    const resolver = createMappingResolver(loaded.mapping)
    const relations = createRelationStore({ root, resolver })
    const loop = createLoopStore({ root, resolver })
    hostStores = { root, mappingPath, mapping: loaded.mapping, relations, loop }
    return hostStores
  }
  ctx.effect?.(() => () => {
    try { hostStores?.relations?.close?.() } catch { /* ignore */ }
    try { hostStores?.loop?.close?.() } catch { /* ignore */ }
    hostStores = null
  })
  // Translate a store fault into the HTTP response, preserving the real code and
  // status. A fault without a numeric status is a 503 (the store is not usable),
  // never a silent 200.
  function storeFaultResponse(error) {
    const code = typeof error?.code === 'string' && error.code ? error.code : 'STORE_UNAVAILABLE'
    const status = Number.isSafeInteger(error?.status) ? error.status : 503
    const payload = { code, message: error?.message || '关系存储不可用' }
    for (const key of ['missionId', 'planVersionId', 'field', 'kind', 'id', 'currentRevision', 'taskId', 'submissionId', 'attemptId']) {
      if (error?.[key] !== undefined && error?.[key] !== null) payload[key] = error[key]
    }
    return Response.json({ ok: false, readOnly: true, error: payload }, { status, headers })
  }
  // `relation-read`: a read-only view over the four relation objects plus the
  // plan references. The scope is the tracker workspace — the relation store
  // lives under the tracker's own projects/workbench-v10/data/ directory.
  async function relationRead(body, workspace) {
    const stores = openHostStores()
    const kind = body.kind === undefined || body.kind === null ? null : text(body.kind, 'kind', 40)
    if (kind !== null && !KINDS.includes(kind)) throw Object.assign(new Error(`未知对象类型 ${kind}`), { code: 'KIND_UNKNOWN', status: 400 })
    const scope = { workspaceId: workspace.id, readOnly: true, wiring: 'P4-02-host-wiring', evidenceLevel: 'module-level' }
    // `plan-reference` reads a plan version reference. The mission scope is
    // mandatory: the same planVersionId may exist under two missions.
    if (body.view === 'plan-reference') {
      const missionId = text(body.missionId, 'missionId', 200)
      if (body.planVersionId === undefined || body.planVersionId === null) {
        const all = stores.relations.listPlanReferences({ missionId })
        return Response.json({ ok: true, ...scope, view: 'plan-reference', missionId, planReferences: all }, { headers })
      }
      const planVersionId = text(body.planVersionId, 'planVersionId', 200)
      const planReference = stores.relations.getPlanReference(planVersionId, missionId)
      return Response.json({ ok: true, ...scope, view: 'plan-reference', missionId, planVersionId, planReference }, { headers })
    }
    // `mission` reads the identity scope: which missions the mapping registers.
    if (body.view === 'mission') {
      const missionId = body.missionId === undefined || body.missionId === null ? null : text(body.missionId, 'missionId', 200)
      const missions = missionId === null
        ? stores.relations.resolver.missions()
        : [stores.relations.resolver.requireMission(missionId)]
      return Response.json({ ok: true, ...scope, view: 'mission', missionId, missions }, { headers })
    }
    // The default view: the four relation objects. `all:true` is an explicit
    // opt-out of the mission filter — the store itself refuses an unfiltered
    // `list` with FILTER_REQUIRED.
    const filter = { all: body.all === true }
    if (body.missionId !== undefined && body.missionId !== null) filter.missionId = text(body.missionId, 'missionId', 200)
    if (body.taskId !== undefined && body.taskId !== null) filter.taskId = text(body.taskId, 'taskId', 200)
    if (body.status !== undefined && body.status !== null) filter.status = text(body.status, 'status', 40)
    if (body.attemptId !== undefined && body.attemptId !== null) filter.attemptId = text(body.attemptId, 'attemptId', 200)
    if (body.submissionId !== undefined && body.submissionId !== null) filter.submissionId = text(body.submissionId, 'submissionId', 200)
    if (body.assignmentId !== undefined && body.assignmentId !== null) filter.assignmentId = text(body.assignmentId, 'assignmentId', 200)
    if (body.planVersionId !== undefined && body.planVersionId !== null) filter.planVersionId = text(body.planVersionId, 'planVersionId', 200)
    if (kind !== null) {
      const records = stores.relations.list(kind, filter)
      return Response.json({ ok: true, ...scope, kind, filter, records }, { headers })
    }
    // No kind requested: all four object kinds, each through the same real
    // `list` entry point.
    const records = {}
    for (const k of KINDS) records[k] = stores.relations.list(k, filter)
    return Response.json({ ok: true, ...scope, kind: null, filter, records, counts: stores.relations.counts() }, { headers })
  }
  // `loop-read`: the read-only view over the loop store — the four-state
  // snapshot, the command projection and the per-table counts.
  async function loopRead(body, workspace) {
    const stores = openHostStores()
    const scope = { workspaceId: workspace.id, readOnly: true, wiring: 'P4-02-host-wiring', evidenceLevel: 'module-level' }
    if (body.view === 'four-state') {
      const missionId = text(body.missionId, 'missionId', 200)
      const taskId = text(body.taskId, 'taskId', 200)
      const snapshot = stores.loop.fourStateSnapshot({
        missionId,
        taskId,
        attemptId: body.attemptId === undefined || body.attemptId === null ? undefined : text(body.attemptId, 'attemptId', 200),
        submissionId: body.submissionId === undefined || body.submissionId === null ? undefined : text(body.submissionId, 'submissionId', 200),
      })
      return Response.json({ ok: true, ...scope, view: 'four-state', missionId, taskId, snapshot }, { headers })
    }
    if (body.view === 'command-projection') {
      const requestId = text(body.requestId, 'requestId', 200)
      const projection = stores.loop.commandProjection(requestId)
      return Response.json({ ok: true, ...scope, view: 'command-projection', requestId, projection }, { headers })
    }
    if (body.view === 'command-links') {
      const attemptId = text(body.attemptId, 'attemptId', 200)
      const links = stores.loop.commandLinks(attemptId)
      return Response.json({ ok: true, ...scope, view: 'command-links', attemptId, links }, { headers })
    }
    if (body.view === 'inspect') {
      return Response.json({
        ok: true,
        ...scope,
        view: 'inspect',
        loop: stores.loop.inspect(),
        relation: stores.relations.inspect(),
        journalMode: stores.relations.journalMode(),
        counts: stores.loop.counts(),
        mappingPath: stores.mappingPath,
      }, { headers })
    }
    // The default view: the counts plus the relation objects behind the loop.
    return Response.json({ ok: true, ...scope, view: 'summary', counts: stores.loop.counts(), inspect: stores.loop.inspect() }, { headers })
  }
