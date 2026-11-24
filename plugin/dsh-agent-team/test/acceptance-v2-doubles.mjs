// P2-005 阶段二验收的「接口层测试替身」（T2-07 / T2-12）。
//
// ⚠️ 本文件是 **测试替身（test double）**，不是宿主实现。
//    它复刻工作台路由层在阶段二应有的行为，用来在无真实宿主的情况下验证
//    「接口层返回 4xx + 原因码」与「重启后 ID 集合相等」这两条契约。
//    因此 T2-07 与 T2-12 的结论一律标注 **「未在真实宿主验收」**：
//    它们证明的是接口层契约在替身上成立，不证明真实 DSH 宿主可达。
//
// 替身复刻的真实实现依据（只读引用，不修改）：
//   * src/core.js:14-19  resolveWorkspace —— 任务账本写入只允许已授权的当前工作区，
//                    否则 fail('本版仅管理已授权的当前工作区；请切换回团队项目目录。', 403)
//   * src/core.js:24-27  resolveAnyWorkspace —— 控制面（投递）只允许宿主已注册的工作区，
//                    否则 fail('未知工作区；请先在 DSH 中打开该工作区。', 403)
//   * src/legacy-adapters.js  只读适配器提供 workspaceId -> projectId 的权威解析
//   * src/relation-store.js  新关联对象的唯一写入口
//
// 替身与真实实现共用同一套错误形状：{ status, code, message }。

import { statSync } from 'node:fs'
import { join } from 'node:path'

/** 替身统一使用的错误形状。 */
export function doubleFault(code, status, message, extra = {}) {
  return Object.assign(new Error(message), { code, status, ...extra })
}

/**
 * 阶段二路由层替身。
 *
 * @param {{
 *   trackerRoot: string,             // 宿主已授权的 tracker 工作区根
 *   authorizedWorkspaceIds: string[],// 宿主注册的工作区 id 集合
 *   ledgerWorkspaceId: string,       // 账本主工作区 id
 *   store: object,                   // relation-store 实例
 *   adapters: object,                // legacy-adapters 实例（只读）
 *   sessions?: Map<string, object>,  // sessionId -> { alive: boolean }
 * }} opts
 */
export function createRouteDouble({
  trackerRoot,
  authorizedWorkspaceIds,
  ledgerWorkspaceId,
  store,
  adapters,
  sessions = new Map(),
}) {
  const authorized = new Set(authorizedWorkspaceIds)

  /**
   * 复刻 core.js resolveWorkspace：任务账本写入必须落在已授权的 tracker 工作区。
   * @returns {{ok: true, workspace: object} | {ok: false, response: object}}
   */
  function guardTrackerWorkspace(workspaceId) {
    if (!authorized.has(workspaceId)) {
      return {
        ok: false,
        response: {
          status: 403,
          code: 'WORKSPACE_NOT_AUTHORIZED',
          message: '本版仅管理已授权的当前工作区；请切换回团队项目目录。',
        },
      }
    }
    if (workspaceId !== ledgerWorkspaceId) {
      return {
        ok: false,
        response: {
          status: 403,
          code: 'WORKSPACE_NOT_TRACKER_ROOT',
          message: '该工作区不是 tracker 账本主工作区；账本写入被拒绝。',
        },
      }
    }
    return { ok: true, workspace: { id: workspaceId, path: trackerRoot } }
  }

  /**
   * 复刻 core.js resolveAnyWorkspace：投递只允许宿主已注册的工作区。
   */
  function guardAnyWorkspace(workspaceId) {
    if (!authorized.has(workspaceId)) {
      return {
        ok: false,
        response: {
          status: 403,
          code: 'WORKSPACE_UNKNOWN',
          message: '未知工作区；请先在 DSH 中打开该工作区。',
        },
      }
    }
    return { ok: true, workspace: { id: workspaceId } }
  }

  /**
   * add-task / finish-project 路由替身。
   * 非 tracker 工作区 -> 403 + 原因码，且不触碰任何账本文件。
   */
  function handleLedgerCommand(body) {
    const guard = guardTrackerWorkspace(body?.workspaceId)
    if (!guard.ok) return guard.response
    // 真实实现会写 tasks.json / events.jsonl；替身不做任何写入，
    // 改为把写操作转交给 relation-store 的新对象（阶段二新增对象的唯一写入口）。
    try {
      const created = store.create('assignment', {
        missionId: body.missionId,
        taskId: body.taskId,
        roleId: body.roleId ?? 'developer',
        executorRef: body.executorRef ?? { kind: 'session', sessionId: body.sessionId ?? 'unknown' },
        requestId: body.requestId,
      })
      return { status: 200, ok: true, created: created.created, record: created.record }
    } catch (err) {
      return { status: err.status ?? 500, code: err.code ?? 'STORE_ERROR', message: err.message }
    }
  }

  /**
   * 投递路由替身：会话已删除/不可用 -> 4xx + 原因码。
   */
  function handleDeliver(body) {
    const guard = guardAnyWorkspace(body?.workspaceId)
    if (!guard.ok) return guard.response
    const session = sessions.get(body?.sessionId)
    if (!session || session.alive !== true) {
      return {
        status: 409,
        code: 'SESSION_UNAVAILABLE',
        message: '会话已删除或不可用；保留历史引用，但不允许投递。',
      }
    }
    return { status: 202, ok: true, delivered: true, sessionId: body.sessionId }
  }

  /**
   * 查询路由替身：重启后重新查询四类记录。
   */
  function handleQuery(kind, filter) {
    try {
      const rows = store.list(kind, filter)
      return { status: 200, ok: true, ids: rows.map((r) => r.id), rows }
    } catch (err) {
      return { status: err.status ?? 500, code: err.code ?? 'STORE_ERROR', message: err.message }
    }
  }

  /**
   * 只读适配器侧的 workspaceId -> projectId 查询（非映射工作区 -> unknown + 原因码）。
   */
  function handleProjectIdQuery(workspaceId) {
    const result = adapters.projectIdForWorkspace(workspaceId)
    if (result.status === 'unknown') {
      return { status: 404, code: result.reasonCode, detail: result.detail ?? null, result }
    }
    return { status: 200, code: null, result }
  }

  /** 目标目录 mtime（用于证明 403 之后账本目录未被触碰）。 */
  function ledgerDirMtime(dir) {
    try {
      return statSync(dir).mtimeMs
    } catch {
      return null
    }
  }

  return Object.freeze({
    trackerRoot,
    authorizedWorkspaceIds: [...authorized],
    ledgerWorkspaceId,
    handleLedgerCommand,
    handleDeliver,
    handleQuery,
    handleProjectIdQuery,
    ledgerDirMtime,
    ledgerDir: join(trackerRoot, 'projects'),
  })
}
