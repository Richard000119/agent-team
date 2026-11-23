# 变更记录：控制面开放到所有工作区（0.5.6）

- 时间：2026-11-23T13:40+08:00
- 需求：① 模型在"给子 Agent 分配"时才选，不预置；② 除 agent-team 外，其他工作区也要能发布任务。

## 1. 之前为什么只能在 agent-team 发布

`resolveWorkspace()` 强制 `workspace.path === config.workspaceRoot`（即 `D:\技术研发部\agent-team`）。
所有控制动作（`agent-message` / `agent-interrupt` / `command-outcome`）与模型分派都走它，
因此其他工作区一律 403「本版仅管理已授权的当前工作区」。

## 2. 改造（0.5.6）

| 位置 | 改动 |
|---|---|
| `src/core.js` | 新增 `resolveAnyWorkspace(registry,id)`：任意已注册工作区（未知 id 仍 403），返回真实路径 |
| `src/index.js` | `agent-message` / `agent-interrupt` / `command-outcome` 改用 `resolveAnyWorkspace`；**任务账本类动作（snapshot/command/attention/context/p0/evidence）仍用严格 `resolveWorkspace`** |
| `src/index.js` | 模型分派的 `resolveAuthorizedWorkspace` 改 `resolveAnyWorkspace` |
| `src/model-dispatch-adapter.js` | 新增 `scopeAllowed()`：**空允许清单 = 不额外限制**（任意已注册工作区、任意真实主会话）；非空时仍按清单拒绝 |
| `cordis.patch.yml`（profile） | `allowedRootSessionIds: []`、`allowedWorkspaceIds: []` → 动态开放，"以后新增的工作区"自动可用 |

安全边界不变：宿主仍校验会话属于该工作区（`registered.sessionIds`）、会话真实存活、`header.cwd` 等于工作区路径、且必须显式确认（`confirmed:true`）。

## 3. 发布任务的操作路径（重启后）

1. 顶部选择目标工作区（任意已注册工作区）；
2. 打开「Agent 团队」→ 选择该工作区的**主会话**（root session）；
3. 填写指令 → 勾选确认 → 下发。下发落到该工作区，与账本无关；
4. 需要指定模型时：选择模型 → 准备冻结预览 → 确认。**模型按"本次下发"绑定**，不会粘到后续任务。

账本相关（项目、任务、产物、审核、交付健康）仍只属于 agent-team——其他工作区没有账本，显示只读。

## 4. 自测（针对已安装 0.5.6）

`node --test test/host-route-guard.test.js`（导入已安装源码，含 cordis inject 守卫）：

```
✔ inject 守卫复现
✔ catalog 通过守卫返回 200（两条路线）
✔ 显式 owner 闸门仍生效
✔ p0-read 读到真实存储并返回已登记绑定
✔ 空允许清单开放到任意已注册工作区
5/5 通过
```

全量：`node --test test/*.test.js` → **151 pass / 0 fail / 0 skip**。
其中两条既有测试按新策略更新（均为断言"旧限制"的用例）：
- `command-outcome` 对非账本工作区：403 → 200（未知工作区仍 403）；
- 模型分派拒绝用例：把空清单（旧语义=全拒）改为清单 `['someone-else']`（新语义下仍 403）。

## 5. 包与安装

| 项 | 值 |
|---|---|
| 包 | `projects/workbench-v07/artifacts/release/r3-v056/dsh-agent-team-0.5.6.tgz` |
| size / sha256 | 176074 B / `79807F836285B2981097948FEDEA19DCE74C58FBB51D1EA0ADAD9506D6BCCC3E` |
| 条目 | 25 |
| 安装 | `dsh plugin --profile web add` exit 0；落地 25 文件、version 0.5.6、含 `resolveAnyWorkspace` |

## 6. 未完成 / 待验证

- **重启后才会生效**；真实 GUI 的跨工作区下发未由我实测。
- 需求①的**界面整合**（把模型选择并进"下发任务"对话框）尚未做——当前语义已是"每次下发单独选"，但入口仍是独立面板。
- 其他工作区没有任务账本，因此在那些工作区里「任务看板/项目背景/产物」保持只读或空。
