# P4-011 L-12 真机验收 —— 重启后复验报告

- 文档类型：验收报告（只读复验）
- 复验时间：2026-11-25 11:50–12:12 (+08:00)
- 宿主：DSH Desktop，端口 43129，**PID 47568，启动于 2026-11-25 11:47:44**（用户手动重启）
- 相关提交：L-12 修复 `34219f7`；BLK-2 迁移 `5904653`
- 复验脚本：
  - `tools/workbench-v11/reports/P4-011-l12-live-verify.mjs`（23 项，退出码 0）
  - `tools/workbench-v11/reports/P4-011-post-write-verify.mjs`（13 项，退出码 0）
  - `tools/workbench-v11/reports/P4-011-l12-shape-probe.mjs`（响应形状取证）
  - `tools/workbench-v11/reports/P4-011-l12-item8-isolation.mjs`（隔离实验 A/B/C/D）
  - `tools/workbench-v11/reports/P4-011-l12-selfcreate-proof.mjs`（读路径自证伪实验）
  - `tools/workbench-v11/reports/P4-011-l12-who-creates.mjs`（创建者归因）
  - `tools/workbench-v11/reports/P4-011-l12-artifact-causal.mjs`（artifact 动作实测）
  - `tools/workbench-v11/reports/P4-011-l12-allcmd-attr.mjs`（全部允许命令实测）
  - `tools/workbench-v11/reports/P4-011-l12-leftover-proof.mjs`（遗留目录致因闭环复现）

---

## 1. 裁定

| 项 | 裁定 |
|---|---|
| **L-12（`evidenceLevel` 取值合法）** | ✅ **通过** —— 运行时实测 `evidenceLevel === "T"`，合法枚举 T\|C\|D\|U，`evidenceLevelBasis` 齐备，无 `module-level` 取值 |
| **L-2（p0 真实写入）** | ✅ **通过且已复验** —— 13 项复验全过，含重启后复验 |
| **重启后复验（item 13）** | ✅ **通过** —— 由 PENDING 转为 PASS，不再是"待定" |
| **新增缺陷 D-13** | ⚠️ **已定位、未修复** —— `projects/workbench-v11/` 遗留目录使 `p0-read` 报 `SOURCE_INVALID`；p0 数据本身完好 |

**L-12 至此结项。** 它此前唯一未闭合的条件就是"宿主重启后运行时验证"，该条件已由本次复验满足。

---

## 2. L-12 运行时实测结果

宿主实际返回（`relation-read`，`http=200`，`ok=true`）：

```json
{
  "ok": true,
  "workspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",
  "readOnly": true,
  "wiring": "P4-02-host-wiring",
  "evidenceLevel": "T",
  "evidenceLevelBasis": "host-dispatch: this scope is emitted by a live in-host request dispatch of relation-read / loop-read",
  "view": "mission",
  "missions": [ …12 项… ]
}
```

关键事实：

- `evidenceLevel` = **`"T"`**（合法枚举 T\|C\|D\|U 的第一档），不再是历史遗留的非法值 `module-level`。
- `evidenceLevelBasis` 已填入，说明该取值有据可依，不是硬编码常量。
- `missions` 共 **12** 条，每条 `projectId` 均为 `55ead5e5-eccb-4f87-bae9-c2acbba63684`，无第二个 projectId。
- `loop-read` 同样返回 `evidenceLevel: "T"`，`loop.exists === false`、`relation.exists === true`（118 784 B），并给出 `counts.note` 明确解释"循环数据库尚不存在；只读路径不会创建它"。
- **只读零落盘**：`projects/workbench-v10/data/` 在读取前后的文件清单、字节数、mtime 完全一致（`relations.sqlite3:118784:1795524305239.142`），只读路径没有在版本库内落地任何文件。

`P4-011-l12-live-verify.mjs`：**23 项全过，0 失败，退出码 0。**

---

## 3. 两次"量具自身有缺陷"的纠正（方法学留档）

本次复验中，本报告的检查脚本**自身**错了两次，两次都是"检查器缺陷"而非"被测物缺陷"，两次都由独立探针推翻后改正：

### 3.1 响应层级假设错误（首次运行 6 项失败）

首版检查脚本假定 `scope` 字段嵌套在 `data.scope` 下，实际宿主把 `readOnly` / `wiring` / `evidenceLevel` / `missions` **平铺在响应顶层**，于是打印出 `payload = {}` 并把每一项都判失败。

- 探针：`P4-011-l12-shape-probe.mjs` 打印原始响应体与顶层键名。
- 判定：**检查器缺陷**。宿主响应一直正确。
- 改正后重跑：23 项全过。

### 3.2 把注释里的历史值当成活跃字面量

首版脚本断言"已安装文件中不得出现 `module-level` 字面量"。实测该字符串确实存在于**已安装文件 L66 的注释里**——那段注释正是在说明"旧值 `module-level` 只在宿主加载插件之前为真"。而真正生效的代码在 L71：

```js
const scopeEvidence={evidenceLevel:'T',evidenceLevelBasis:'host-dispatch: …'}
```

- 判定：**检查器缺陷**（把注释当代码）。
- 改正：只对**非注释行**断言。

> 两条记录同时说明：报告里的每一个 FAIL，都必须先被当作"量具坏了"来审问，而不是直接归因于产品。

---

## 4. 新缺陷 D-13：`projects/workbench-v11/` 遗留目录污染 p0 扫描范围

### 4.1 现象

`P4-011-post-write-verify.mjs` 第 8 项在重启前是 PASS，重启后变为 FAIL：

```json
{"errors":[{"scope":"projects/workbench-v11","code":"SOURCE_INVALID",
  "message":"[WinError 2] 系统找不到指定的文件。: '…\\projects\\workbench-v11\\project.json'"}],
 "partial":true,"registered":12,"unregistered":[],"task_identities":48}
```

### 4.2 隔离实验：写入与 p0 库都不是原因

`P4-011-l12-item8-isolation.mjs` 用四组对照把变量拆开（全部在 %TEMP% 副本中做，真实仓库零写入）：

| 试验 | `projects/workbench-v11/` | p0 库 | 结果 |
|---|---|---|---|
| A 真实仓库 | 有 | 写入后 | ❌ 1 error，partial=true |
| B TEMP 副本 | **无** | 写入后 | ✅ **0 error，partial=false** |
| C TEMP 副本 | 有 | **无 p0 库** | ❌ 1 error |
| D TEMP 副本 | **无** | **写入前备份** | ✅ **0 error，partial=false** |

- **B vs D**：D 用的是**写入前**的 p0 备份，同样干净 ⇒ **写入与该报错无关**。
- **C**：完全没有 p0 库仍然报错 ⇒ **p0 库与该报错无关**。
- 唯一相关变量：`projects/workbench-v11/` 这个目录本身在不在。

### 4.3 p0 数据本身完好

`P4-011-l12-item8-forensics.mjs` 直接读 `p0.sqlite3`：

- `bindings` 恰好 1 行：`registry_id=24730db3-…`、`workspace_key=9fb74ca6-…`、`project_id=55ead5e5-…`、`canonical_path=D:\技术研发部\agent-team`、`revision=2`。
- `identities` 恰好 **60** 行；其中 `kind='mission'` 的 locator 恰好 **12** 个：`projects/team-smoke` … `projects/workbench-v10`。
- `workbench-v11` **不在**已登记 locator 集合中。
- 12 个已登记目录在磁盘上**全部**有 `project.json`；只有 `workbench-v11` 没有。

**结论：p0 注册表是干净的、12 个 mission 完整、未损坏。** 报错来自扫描范围，不是数据。

### 4.4 根因：`git mv` 留下的空目录 + 一次加锁

1. 提交 `5904653`（2026-11-25 10:11:05）执行 `git mv projects/workbench-v11/ → tools/workbench-v11/`（92 个 rename），
   目的是修 BLK-2 —— **正是同一个 `SOURCE_INVALID` 报错**。迁移方向正确。
2. **git 不跟踪空目录**，因此 `projects/workbench-v11/artifacts/` 作为空目录残留了下来。
3. `agent_team.py:59` 的 `project_lock()` 会 `mkdir(parents=True, exist_ok=True)` 并以 `"a+b"` 打开锁文件 ⇒ **在已存在的目录上写入 1 字节的 `.agent-team.lock`**。
4. `agent_team.py:387` 的守卫是 `if not project.is_dir()` —— 对残留的空目录，**这个守卫通过**，随后加锁 ⇒ 目录里只剩 `.agent-team.lock`。
5. `p0-read.py:68` 遍历 `projects/` 下**每个目录**，`p0-read.py:74` 要求每个目录具备 6 个旧版账本文件 ⇒ 报 `SOURCE_INVALID`。

时间线自洽：

| 时刻 | 事件 |
|---|---|
| 10:11:05 | `5904653`：`git mv` 迁移；`projects/workbench-v11/artifacts/` 作为空目录残留 |
| 10:14:45 | L-12 部署到已安装插件（sha `44532bd466f237f1`） |
| 10:28:34 | p0 真实写入（`p0.sqlite3` mtime） |
| 11:02:47 | `projects/workbench-v11/artifacts/` mtime（本会话产出物搬移时刻） |
| **11:47:44** | 宿主重启，PID 47568 |
| **11:48:44** | `projects/workbench-v11/.agent-team.lock` 创建（1 字节，内容 `"0"`） |
| 11:50+ | `p0-read` 开始报 `SOURCE_INVALID` |

### 4.5 闭环复现（决定性证据）

`P4-011-l12-leftover-proof.mjs` 在 TEMP 副本上完整复现了这条链：

1. 复制出与真实仓库同构的残留目录（`projects/workbench-v11/` 含 `artifacts/`、无 6 个账本文件）。
2. 删除其 `.agent-team.lock`（确认 `present = false`）。
3. 对该 slug 执行一次 CLI 命令 → 退出码 2（因缺 `project.json`），但 **`project_lock()` 已经执行**。
4. 结果：**`.agent-team.lock` 重新出现，1 字节，内容 `"0"`，目录内容 = `.agent-team.lock, artifacts`** —— 与真实仓库观测到的**完全一致**。
5. 随后的 `p0-read` 报出**逐字节相同**的错误：`SOURCE_INVALID` + `partial=true`。

至此因果闭环成立。

### 4.6 被逐一排除的其他可能

以下每一条都做了实测，**全部排除**：

| 假设 | 实测 | 结论 |
|---|---|---|
| p0 读路径自己创建了目录 | `P4-011-l12-selfcreate-proof.mjs`：连续两次读，目录始终不存在，0 error | ❌ 排除 |
| 插件 `artifact` 动作创建了目录 | `P4-011-l12-artifact-causal.mjs`：`exit=2 "Project does not exist"`，目录未创建 | ❌ 排除 |
| 某条允许的 CLI 命令会创建半初始化目录 | `P4-011-l12-allcmd-attr.mjs`：`add-task` 报 "Project does not exist"；`create-project` 完整创建 6+2 个文件 | ❌ 排除 |
| 插件其它 `mkdir` 点（`attention.js` / `org-model.js` / `command-outcome.js` / `project-identity.js` / `evidence-index.js`） | 逐一查证写入目标目录：均为 `.agent-team-manager/`、outcomes 目录、`projects/workbench-v10/` 等，**不写 `projects/<slug>/`** | ❌ 排除 |
| DSH 安装包自带 tracker 副本 | `app.asar` 内无 `agent_team.py`、无 `team.cmd` | ❌ 排除 |

> 说明：`projects/workbench-v11/` 的**具体调用方**（宿主重启后第 60 秒内是哪一个进程发起了那次加锁）**尚未定位到单一函数**。已确定的、与调用方无关的**充分条件**是：*对任何已存在但非项目的目录执行一次加锁，就会留下半初始化的 `.agent-team.lock`*，并由此使 `p0-read` 报 `SOURCE_INVALID`。本报告不把未定位的部分写成已定位。

---

## 5. D-13 的影响边界（明确划线）

- **不影响**：p0 绑定（revision=2）、60 条 identity、12 个已登记 mission、48 条 task identity、`bindingCandidateHash`、只读零落盘不变量。
- **影响**：`p0-read` 的 `errors` 数组非空 ⇒ `partial=true`。下游若以 `partial===false` 为门，会被这条与数据无关的扫描错误挡住（`p0-store.py:364` 的 `or s['errors']` 即因此曾把 BLK-2 升级为所有 bind 模式失败）。
- **风险**：若不处理，后续任何一次对该 slug 的加锁操作都会持续把它"钉"在扫描范围里；`projects/` 目录数量会与已登记 mission 数持续背离。

---

## 6. 修复（**已实施并复验**）

授权来源：用户指令「修复内容」。修复分三层落地，每层都有**变异测试**证明其承重。

### 6.1 实施的三处代码改动

| 文件 | 改动 | 作用 |
|---|---|---|
| `agent_team.py` | `project_lock()` 新增 `create=False` 默认参数；`create=False` 时目录不存在即 `raise ValueError`，**不再 `mkdir`**；`cmd_create_project` 显式传 `create=True`；`main()` 守卫由 `if not project.is_dir()` 改为 `if not (project / "project.json").is_file()` | 根因侧：不再在"存在但不是项目"的目录里生成 `.agent-team.lock` |
| `plugin/dsh-agent-team/src/p0-read.py` | `projects/` 扫描循环在六文件校验**之前**加 `if not (project / 'project.json').is_file(): continue` | 扫描侧：非项目目录被静默跳过，不再产出 `SOURCE_INVALID` |
| `plugin/dsh-agent-team/src/bridge.py` | 新增 `is_project_directory()`；`snapshot()` 跳过非项目目录；`artifact` 动作在加锁前拒绝非项目 | 插件桥接侧：快照与产物读取不再把非项目当项目 |

`bridge.py` 中 `check_internal_paths`（含越界/符号链接检查）**保持在清单校验之前**执行 —— 否则一个逃逸到工作区之外的符号链接目录会因"没有 project.json"而被静默跳过，安全检查反而失效。`tests/test_plugin_bridge.py::test_project_symlink_escape` 覆盖该顺序。

### 6.2 回归测试与变异测试

- `tests/test_d13_half_initialised_projects.py`（新增，10 个测试）：覆盖锁不建目录、CLI 拒绝非项目、p0 读忽略非项目、桥接拒绝非项目、快照跳过非项目，以及**反证控制项**（真项目仍被读取、真项目缺账本文件**仍须**被报告）。
- `tests/mutation_d13_check.py`（新增）：逐个回退 5 处守卫，要求每次回退后测试套件**必须失败**。
  - 结果：**5/5 变异体全部被杀死**（M1 锁建目录 / M2 CLI 弱守卫 / M3 p0 全量扫描 / M4 桥接接受任意目录 / M5 桥接快照不校验清单）。
  - 过程记录：首轮 M2/M4 **存活** —— 当时测试断言过弱（只断言退出码，且旧错误信息里同样含有 `project.json` 子串）。补强断言（改为断言"缺少 project.json"且断言**不**出现 `No such file or directory`）后，M2/M4 被杀死。这正是变异测试的价值：**测试通过不等于守卫承重**。
- 全量套件：`Ran 37 tests ... OK`（退出码 0），既有 26 个测试无回归。

### 6.3 真实仓库复验（未删目录时即已生效）

`tools/workbench-v11/reports/P4-011-d13-fix-live-verify.mjs` → **7/7 PASS**：
`errors=0`、`partial=false`、12 missions、12 registered、0 unregistered、48 task identities、`workbench-v11` 不再是 mission，且读取前后目录内容逐字节不变。

### 6.4 部署与宿主复验（无需重启）

Python 为解释执行，已安装插件中的 `p0-read.py` / `bridge.py` 替换后**下一次调用即生效**，无需重启宿主。

`tools/workbench-v11/reports/P4-011-d13-fix-host-verify.mjs` → 经认证宿主路由 `/api/agent-team` 实测：**HTTP 200，`errors=0`，`partial=false`，12/12 registered，48 task identities**，仓库 HEAD 未变、目录未变。

**反事实验证（因果证明）**：把已安装文件临时换回修复前版本（`p0-read.py` sha `46B6D75030E4967A`），同一宿主读立刻回到 `errors=1 / partial=true`；换回修复版（sha `C2F751B402D7BDBC`）即恢复 `errors=0 / partial=false`。**结论由对比得出，非由代码阅读得出。**

### 6.5 残留目录的处置

`projects/workbench-v11/` 经清点：仅含 `.agent-team.lock`（1 字节，内容 `"0"`）与**空**的 `artifacts/`；git 未跟踪任何文件；D-3 产出物实际位于 `tools/workbench-v11/artifacts/`。删除前已解析绝对路径并核验其位于 `D:\技术研发部\agent-team\projects\` 之下，再执行删除。删除后 `projects/` 恰为 12 个已登记项目。

### 6.6 一处必须记录的整改

编辑工具把三个被改文件由 **LF 改写为 CRLF**。本仓库 `.gitattributes` 为 `* -text` 且 `core.autocrlf=false`，并明确注明"证据文件里的字节/hash 是审计锚点：禁止任何 EOL 归一化与检出转换" —— 整文件改行尾等于静默改写全部字节与哈希。已用 `tests/restore_lf_endings.py` 还原为 LF，使差异从"整文件重写"收敛为 **70 insertions / 6 deletions**。

---

## 7. 与既有记录的一致性

- `P4-010-l1-live-acceptance.md`：L-12 行应从"需重启"改为"重启后运行时复验通过（`evidenceLevel="T"`）"；D-13 行由"待授权"改为"**已修复并复验**"。
- `P4-011-l2-write-authorisation.md`：L-24 / L-36 / L433 三处关于 D-3 额度用尽的记录保持不变（1/1，未再消耗）。
- `P4-011-d3-real-dispatch.md`：D-3 裁定不变 —— **投递路径已验证、模型侧未完成**，本次修复未消耗任何额度，也未改变该结论。
- `P4-000-wiring-contract.md` §7：宿主重启已由**用户**执行并记录；本次修复为解释执行的 Python 改动，**未再发起任何重启**。

---

## 8. 本次复验的纪律声明

- 本次修复**有写入**（授权范围内）：改动仓库 3 个源文件、部署 2 个插件文件、删除 1 个残留目录。所有实验性写入仍在 `%TEMP%` 副本中进行。
- **未消耗任何模型调用额度**；D-3 仍为 1/1。
- **未重启宿主**。
- 所有中文证据均经**文件**读写与 sha256/码位比对，未依赖 PowerShell 控制台的 CJK 渲染。
- 报告中的每一项 FAIL 都先被当作检查器缺陷审问过；本次新增两次这样的纠正 —— 变异体 M2/M4 存活、以及首版宿主复验探针因 `missionIdentity.generation=null` 被 HTTP 400 拒绝。
- **不把"accepted"当"completed"**：本次全部结论均来自退出码与实测数值，无一项依赖"看起来正常"。
