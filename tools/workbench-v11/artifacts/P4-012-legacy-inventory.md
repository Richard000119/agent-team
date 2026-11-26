# 遗留清单盘点报告（只读核实）

> 盘点时间：2026-11-25 12:05–12:30 (+08:00)
> 盘点范围：P4-005 §6 / P4-007 §6 / P4-010 §6 / P4-011 三份报告 / P3-009 阶段三收口
> 方法：**全程只读**（真实仓库零写入、零删除）；所有实验性操作在 `%TEMP%` 副本中进行并已清理
> 仓库状态：HEAD = `3fed483`（与远端 `origin/main` 逐位一致）

---

## 0. 结论速览

| # | 遗留项 | 台账记录的状态 | **实测状态** |
|---|---|---|---|
| **L-1** | 宿主 HTTP 层新路由验收 | ✅ 已完成并通过 | ✅ **确认已解除** |
| **L-2** | p0 守卫语义修正 | ✅ 已解除 | ✅ **确认已解除**（实测 12/12 registered） |
| **L-3** | D-3 的 1 次真实模型调用 | ✅ 已用尽 1/1 | ✅ **确认已用尽**；投递已证，模型侧未成，闭环未成立 |
| **L-4** | `relations.sqlite3` 本地产物 | 不删除，由用户决定 | ⏸ **仍在**，118 784 B，mtime 停在 2026-11-24 20:45:05，无 `-wal`/`-shm` |
| **L-5** | 关联库落位需新增宿主配置项 | 未动 | ⏸ **可注入参数已就位**（`relationDbPath`/`loopDbPath`），仅缺上层接线 |
| **L-6** | `DF820CB0…` 不可复现 | 不阻断 | ✅ **确认**：`git grep` 仅命中文档正文，无任何代码文件命中 |
| **L-7** | `manager-store.js` 归属 | 已结 | ✅ 已结，本批零改动 |
| **L-8** | 「量具坏了 ≠ 被测物坏了」 | 长期纪律 | ✅ 本次盘点**再次印证**（见 §3） |
| **L-9/L-10** | `realQuery` 残留 / 常量注释 | 未动 | ✅ **当前源码中已不存在**（`realQuery` 0 命中；`HOST_WORKSPACE_ID` 0 命中） |
| **L-11** | 时效标注升级为文档级 | 未动 | ⏸ 仍未实施（文档规范类） |
| **L-12** | `evidenceLevel:'module-level'` 字面量 | ✅ 已结项 | ✅ **确认已结项** |
| **T2-07/T2-12** | 真实宿主行为未验收 | 未验收 | ⏸ **仍未验收**（阶段三遗留，不阻塞） |
| **D-13** | 遗留目录污染 p0 扫描范围 | ⚠️ 已定位、未修复 | 🔴 **仍未修复（当前宿主仍受影响），但修复代码已写好且未部署** |

> **本次盘点最重要的发现**：D-13 的三处防回归修复**已经写完并通过验证**，只是**尚未提交、尚未部署到实装插件**。
> 这是「已完成 90% 但宿主仍报错」的状态，不是「待开发」。

---

## 1. D-13 —— 当前唯一实际影响项

### 1.1 现状：宿主仍在报错

真实仓库路径上走完整 `p0-store.execute` 路径实测：

```
partial   = true
errors    = 1  →  [scope=projects/workbench-v11, code=SOURCE_INVALID]
             msg = [WinError 2] 系统找不到指定的文件。: '…\projects\workbench-v11\project.json'
missions  = 12   missionIdentityStatus = {registered: 12}
taskIds   = 48   taskIdentityStatus    = {registered: 48}
bindingCandidateHash = 0ba3fdf3ba2c9803…
```

**p0 数据本身完好**（12/12 mission registered、48/48 task identity registered、binding revision=2）。
唯一问题就是 `partial=true`，下游若以 `partial===false` 为门会被挡住。

### 1.2 根因链（已被 P4-011 闭环复现，本次复核确认）

```
提交 5904653: git mv projects/workbench-v11/ → tools/workbench-v11/
  └─ git 不跟踪空目录 ⇒ projects/workbench-v11/artifacts/ 残留
       └─ agent_team.py:project_lock() 曾 mkdir(parents=True) ⇒ 落下 .agent-team.lock（1 字节）
            └─ p0-read.py:68/74 把它当项目扫描 ⇒ SOURCE_INVALID
```

本次实测确认残留目录内容：`artifacts/`（空）+ `.agent-team.lock`（1 B，`"0"`），**无 project.json**。

### 1.3 修复已在工作区写好（三层，全部未提交）

| 层 | 文件 | 改动 |
|---|---|---|
| 读路径扫描范围 | `plugin/dsh-agent-team/src/p0-read.py` | `if not (project / 'project.json').is_file(): continue` |
| 锁语义 | `agent_team.py` `project_lock()` | 新增 `create=False` 默认，**不再 mkdir**；仅 `cmd_create_project` 传 `create=True` |
| 项目判定 | `agent_team.py:413` | CLI 入口改为要求 `project.json` 存在，否则**在取锁前**拒绝 |
| 插件桥接 | `plugin/dsh-agent-team/src/bridge.py` | `project_path()` 与 `snapshot()` 均要求 manifest |

### 1.4 修复实效（真实仓库路径，只读 A/B 对照）

| 指标 | 实装 `p0-read.py`（当前宿主） | 工作区 `p0-read.py`（修复后） |
|---|---|---|
| `partial` | **true** | **false** ✅ |
| `errors` | 1（SOURCE_INVALID） | **0** ✅ |
| missions | 12 registered | 12 registered（无回归） |
| task identities | 48 registered | 48 registered（无回归） |
| `bindingCandidateHash` | `0ba3fdf3ba2c9803…` | `0ba3fdf3ba2c9803…`（**未漂移**） |

⇒ 修复**完全消除** D-13，且对 p0 身份与绑定**零副作用**。

### 1.5 验证覆盖（本次新增执行）

- **回归测试** `tests/test_d13_half_initialised_projects.py`：**9 项，连跑 3 轮全绿**（exit 0）
- **变异体测试** `tests/mutation_d13_check.py`：**4/4 变异体全部被杀死** ⇒ 四个守门均**承重**

变异体结果：

```
[KILLED] M1 project_lock() 又会创建目录
[KILLED] M2 CLI 又接受任何已存在目录
[KILLED] M3 p0 读路径又扫描 projects/ 下每个目录
[KILLED] M4 插件桥接又接受任何已存在目录
RESULT: all 4 mutants killed — the fix is load-bearing.
```

> ⚠️ **本次踩到的坑（值得留档）**：首次运行变异体测试时 **baseline 失败**，两次分别命中 M2 / M4。
> 根因是 **Python `__pycache__` 缓存复用**：变异体脚本写回源文件时字节内容与原文件相同、
> mtime 未变，Python 判定 `.pyc` 仍新鲜而复用**陈旧字节码**，于是「改回去了但实际跑的还是变异体」。
> 清除 `__pycache__` 并以 `-B` 运行后 baseline 通过、4/4 变异体全部被杀。
> **教训：变异体测试必须显式禁用字节码缓存，否则「回退守门」这一步本身不可信。**

### 1.6 未完成的一步

| 项 | 状态 |
|---|---|
| 修复代码 | ✅ 已写好（`git status` 显示 3 个文件为 ` M` 未提交） |
| 回归测试 + 变异体测试 | ✅ 已写好（2 个新文件未跟踪） |
| **提交到 git** | ❌ **未做** |
| **部署到实装插件** | ❌ **未做**（实装 `p0-read.py` sha `46b6d750…` ≠ 工作区 `cba71932…`；其余 7 个关键文件 7/7 一致） |
| **部署后需重启宿主** | ❌ 未做（宿主静态 ESM 加载，无热重载） |
| 删除残留目录 | ⏸ 未做（不可逆操作，需单独授权） |

---

## 2. 实装包 vs 工作区源码一致性

| 文件 | 工作区 sha256（前 8） | 实装 sha256（前 8） | 一致 |
|---|---|---|---|
| `src/index.js` | `44532bd4` | `44532bd4` | ✅ |
| `src/p0-read.py` | `cba71932` | `46b6d750` | ❌ **差 11 行（正是 D-13 修复）** |
| `src/p0-store.py` | `0b9c45e1` | `0b9c45e1` | ✅ |
| `src/host-readonly-store.js` | `a76de560` | `a76de560` | ✅ |
| `src/model-dispatch-api.js` | `097d3a24` | `097d3a24` | ✅ |
| `src/model-dispatch-store.js` | `e6b53d16` | `e6b53d16` | ✅ |
| `cordis.patch.yml` | `4935a63f` | `4935a63f` | ✅ |
| `package.json` | `87967b37` | `87967b37` | ✅ |

⇒ **7/8 一致**；唯一差异就是 D-13 的读路径修复尚未部署。版本号两边均为 `0.5.7`。

---

## 3. 宿主与环境现状

| 项 | 实测值 |
|---|---|
| 宿主 PID | **47568**，启动于 **2026-11-25 11:47:44**（用户手动重启） |
| 监听端口 | 43129 ✅ |
| 实装插件路径 | `%APPDATA%\dsh-desktop\harness\profiles\web\node_modules\dsh-agent-team` |
| 工作区源码路径 | `D:\技术研发部\agent-team\plugin\dsh-agent-team` |
| git HEAD | `3fed483`（= 远端 `origin/main`，**已同步**） |
| 宿主重启前置 | 部署 D-13 修复后**必须重启**（静态 ESM，无热重载） |

---

## 4. 未提交工作区改动全貌

```
 M agent_team.py                                  （实质 31 行：锁语义 + 项目判定；其余为换行符差异）
 M plugin/dsh-agent-team/src/bridge.py            （+12 行：项目判定 + 快照范围）
 M plugin/dsh-agent-team/src/p0-read.py           （+11 行：扫描范围）
 M plugin-research/index.json                     （2136 行，与 D-13 无关）
?? .agent-team-manager/                           （运行时目录）
?? .agent-teams/                                  （运行时目录）
?? tests/test_d13_half_initialised_projects.py    （D-13 回归测试，9 项）
?? tests/mutation_d13_check.py                    （D-13 变异体测试，4 变异体）
?? build_weekly_report.py                         （与 D-13 无关）
?? weekly_content_w3_nov.json                     （与 D-13 无关）
```

> ⚠️ `agent_team.py` 的 `git diff --stat` 显示 818 行，但 `git diff -w --stat` 仅 **31 行**
> ⇒ 其余为**换行符（CRLF/LF）差异**，属噪音，提交前应确认是否要一并规范化。

---

## 5. 遗留项与授权状态

| 授权项 | 状态 | 备注 |
|---|---|---|
| 宿主重启 | 用户已于 11:47:44 执行过一次 | 部署 D-13 后**还需再重启一次** |
| p0 真实写入（L-2） | ✅ 已于 10:28:34 执行 | 不可再写 |
| D-3 模型调用额度 | ✅ 已用尽 1/1 | **不得**发起第二次 |
| **删除残留目录** | ❌ **未授权** | 不可逆操作 |
| **提交 + 部署 D-13 修复** | ❌ **未授权** | 需用户拍板 |
| **重启宿主（第二次）** | ❌ **未授权** | 会中断当前 DSH 会话 |

---

## 6. 建议的下一步（按依赖顺序）

| 序 | 动作 | 风险 | 说明 |
|---|---|---|---|
| 1 | 提交 D-13 三处修复 + 2 个测试文件 | 低 | 补 commit；顺带确认 `agent_team.py` 换行符是否规范化 |
| 2 | 部署到实装插件 | 低 | 覆盖实装 `p0-read.py`，部署后 sha 应为 `cba71932…` |
| 3 | **删除残留目录** `projects/workbench-v11/` | **中（不可逆）** | 需单独授权；D-3 产出物已在 `tools/workbench-v11/artifacts/`（25 个文件） |
| 4 | 重启宿主 | 中（中断会话） | 静态 ESM 无热重载，必须重启 |
| 5 | 复验 `p0-read` | 低 | 期望 `partial=false` / `errors=[]` / 12 registered / 48 task identity / hash 不漂移 |
| 6 | 推进 L-11（时效标注）/ T2-07 / T2-12 | 低 | 文档与验收类，不阻塞主线 |

> 第 3 步之前，第 1–2 步做完也不会让 `partial` 变 false —— 因为实装 `p0-read.py` 才是宿主真正加载的文件。
> 反之，第 1 步（提交）纯属仓库卫生，不影响宿主行为。
