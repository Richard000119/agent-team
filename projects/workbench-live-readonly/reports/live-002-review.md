# LIVE-002 独立审查报告

- **审查人**：`LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`（真实 DSH_SESSION_ID 实读）
- **被审任务**：LIVE-002（作者 `594369d5-bb8d-4ea6-9fb8-84a6fbac7a88`，与本审查人不同）
- **cwd**：`D:\技术研发部\agent-team`
- **时间**：2026-11-20T18:08:56–18:16 +08:00（Asia/Shanghai）
- **性质**：只读复核。未安装/卸载、未写宿主配置、未改 DSH 安装目录、未打开/解包 `app.asar`、未读凭证值、未启动/重启任何进程或 server；只对既有 `127.0.0.1:43129` 发单次匿名 GET。
- **本轮写入**：本文件、`artifacts/live-002-review-verify.py`、`artifacts/live-002-review-verification.json`、`artifacts/live-002-review-feedback.txt`；未改作者产物与前三份 LIVE-001 报告。

## 0. 裁决：REJECT（两处实质事实/归因错误，均可窄修；Q1–Q5 主要结论成立）

LIVE-002 的**主要探测结论我都独立复核通过**：监听进程、匿名 401/404、日志 28=18+10 且全部早于本次 boot、候选 token 0、已装仍 14 文件、注册文件无版本/指纹 → **“无法区分旧包与候选包”成立**；也没有发现越界，没有把 GUI 写成已验证。**但产物中有两处实质性事实错误**，都会污染 LIVE-003 的统一口径：

1. **I-1 把不存在的日志路径归因给 LIVE-001**：LIVE-001 现行 rev.3 的 D-8（md L203）与 evidence `runtimeObservability.harnessLog.path`（L654）记录的**是正确的** `C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`；我在两份 LIVE-001 产物中 grep `harness\logs` / `$DSH_HOME\logs` 均为 **0 命中**，只有 C-23/C-24 的命令简写用了裸 `harness.log`。因此“LIVE-001 记录 `…\harness\logs\harness.log`”不成立，也不是环境变化，更不是“两者对 $DSH_HOME 理解不同”。
2. **Q2 登记面不完整**：`desktop-storage.json` 还有 `dsh-desktop-workbenches.known-providers.v1`（含 `local-dev/dsh-agent-team` 的 id/sourcePackage/title/description/category/repository/screenshot）、`introduced-local.v1`、`native-location.v1`。作者写“desktop-storage.json 仅 `dsh-agent-team.manager.v1` / 仅 `mode`/`workspaceId`”**不成立**。该已知 provider 项同样**没有** version/hash，故“无法区分”的结论仍然成立，但登记面必须补齐。

## 1. 独立复核结果（不采信作者结论）

### 1.1 Q1 可达性与监听者
| 项 | 我的实测 |
|---|---|
| 监听 | `127.0.0.1:43129` Listen，OwningProcess **345128** |
| 进程 | `DSH Desktop`，StartTime **2026-11-20 09:22:17**（早于本任务，作者未启动） |
| 匿名 `GET /` | **401**，68 B，body `dsh web authentication required; reopen the URL printed by dsh web.` |
| 匿名 `GET /api/plugins` | **401**，12 B，body `unauthorized` |
| 匿名 `GET /favicon.ico` | **404**，0 B |

→ Q1“TCP/HTTP 可达，但只证明进程在监听、不证明加载候选”**成立**。

### 1.2 Q2 工作台注册（核心）
- `state.json` 实测：1506 B、SHA256 `5d8a961f…da916`、mtime 17:47:54.367；顶层键仅 `revision`、`state`；`state` 键正是作者列出的 9 个（`favorites`/`hiddenWorkspaces`/`version`/`added`/`pinned`/`active`/`sessionBindings`/`recentSessions`/`notes`）；`revision=150`、`state.version=1`；`added`/`pinned` 均含 `local-dev/dsh-agent-team`；`active=null`；15 条 `sessionBindings` 全部指向 `local-dev/dsh-dev-workbench`。
- **“无 version/hash/内容指纹 → 无法区分”成立**：`version` 是 schema 版本 1；`revision` 是自增修订号；`added`/`pinned` 是纯 id 字符串；`notes` 空。
- **但作者的“其它登记位置”表漏了 `desktop-storage.json` 的 workbench 三键**（见 §0-2）：
  - `dsh-desktop-workbenches.known-providers.v1` = `{"local-dev/dsh-agent-team":{"id":"local-dev/dsh-agent-team","sourcePackage":"dsh-agent-team","title":"团队指挥台","description":"…","category":"其他","repository":"https://github.com/local-dev/dsh-agent-team","screenshot":""}}` —— 只有展示元数据，**无 version/hash**；
  - `dsh-desktop-workbenches.introduced-local.v1` = `["local-dev/dsh-dev-workbench","local-dev/dsh-agent-team"]`；
  - `dsh-desktop-workbenches.native-location.v1` = `{"sessionId":"session-b280753d-…","workspaceId":"70b9d38f-…"}`。
  - 二者（含 `dsh-agent-team.manager.v1`）均无指纹。**结论不变，证据面需补全**。
- 交叉：`profile/package.json` 仅 `file:…dsh-agent-team-0.5.1.tgz`（旧 tgz 路径）；已装目录 14 文件、`src/index.js` SHA256 `126d4d82…`、`package.json` `1c77d3d3…`，与 LIVE-001 记录一致；候选独有 9 文件全部缺失。→ 已装内容仍是旧版（代码事实），但**注册 id 指向哪个版本仍不可判定**。

### 1.3 Q3 日志
- 实际路径：`C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log`（存在）；`$DSH_HOME\logs\harness.log` **不存在**；`$DSH_HOME\logs` 仅 1 个 2026-11-11 的 startup 日志（26360 B）。
- 全文扫描（我独立重算）：`dsh-agent-team` 命中 **28** 行；其中含 `dsh-agent-teams`（复数、`@nanmicoder` 包）**10** 行；其余 **18** 行全部是 `warn dsh-agent-team: team request failed: 不支持的操作`，首行 L177、末行 L19364（2026-11-19T18:04:05.916+08:00）。
- 最后一次 `[desktop] starting` = **L20150 @ 2026-11-20T01:22:17.109Z（本地 09:22:17.109）**；28 行最大行号 19364 < 20150，**boot 后 0 行**。
- 候选 token（10 个）**全部 0 命中**；`token=` 行共 60 行（日志本身），**未进入产物**。
- → “28 条全部早于本次 boot、10 条不得混算、候选 token 0、未观察到≠不存在”**全部成立**。

### 1.4 Q4 匿名探测
- 作者机器写入的探针 JSON：10 个端点各 1 次 GET；401×9、404×1；`credentialsSent=false`、`redirectsFollowed=false`、`retries=0`。
- 我的独立单次 GET 复核：`/` 401/68 B、`/api/plugins` 401/12 B、`/favicon.ico` 404/0 B，与作者一致。
- 脚本核对：`LIVE-002-http-probe.py` 固定 `BASE=http://127.0.0.1:43129`、`method="GET"`、`NoRedirect`、每端点 1 次；无 Authorization/Cookie；`LIVE-002-http-probe-static.py` 复用同一 `probe()` 只加 `/index.html`、`/favicon.ico`；无 POST/PUT。
- **推理判断**：
  - “401 仅证明匿名请求未被接受，不能反推端点存在/插件状态”——**成立**。
  - “favicon 404 证明并非所有路径统一前置鉴权，因此更不能用 401 反推端点”——**方向成立，但措辞略强**：404 只证明“至少有一条路径匿名得到 404”，不能证明“路由/中间件顺序”本身；若鉴权层对不存在的静态路径特判 404，也能产生同样现象。建议改为“至少一条路径匿名返回 404，说明闸门不是对所有路径的统 401 前置；其内部顺序不可观测”。属**表述层**，不影响“401 不可反推”的结论。

### 1.5 Q5/Q6 边界与快照
- 网络：脚本仅回环、GET、单次、无凭证、无重定向；`getproxies()={}`（作者 C-22），我复核无代理。日志 `?token=` 行未进入任何产物（我对 10 个 LIVE-002 产物做 `token=<16+>` 扫描，命中 0）。
- 进程：监听 PID 345128 启动于 09:22:17，早于任务 18:02:30；未发现新 server/新进程。
- 快照：作者给出 state.json（18:03:12 读、mtime 17:47:54、hash）、日志（18:04:09 读、34543 行/5793185 B）、patch（18:05:19、1026 行/55534 B/hash）、storage（18:05、98917 B/hash），并在 §8 单列 I-2/I-3/I-5 无法归因变化。**这种“读取时点 + mtime + 动态项单列”的处理足以支撑其结论**；我只补一句：日志在我复核时已增至 34641 行/5811323 B，作者结论应理解为“截至 18:04:09 快照”。

## 2. 问题清单（按实质/表述分层）

### 实质 1：I-1 归因错误（必须改）
- 作者 md L121：“LIVE-001 的 D-8 / C-23/C-24 记录路径为 `C:\…\dsh-desktop\harness\logs\harness.log`”；evidence L113 `pathDiscrepancy` 同义。
- 实测：LIVE-001 rev.3 **md L203** 与 **evidence L654** 都是 `C:\…\dsh-desktop\logs\harness.log`；在 LIVE-001 两份产物中检索 `harness\logs`、`$DSH_HOME\logs` **0 命中**；只有 **C-23/C-24（md L387–L388）** 的命令行写作裸 `harness.log`。
- 结论：**不是 LIVE-001 的路径错误，也不是“环境变化”或“$DSH_HOME 理解不同”**；是 LIVE-002 把“命令简写未带目录”误读成“LIVE-001 记录了错误路径”。正确的表述应为：“LIVE-001 D-8/证据路径正确；C-23/C-24 命令简写未带目录；我按假设路径 `$DSH_HOME\logs` 试探不存在，实际文件在 `dsh-desktop\logs`——这是一次自证式的路径确认，不是 LIVE-001 的不一致。”
- 影响：LIVE-003 若照抄 I-1，会把一条不存在的“LIVE-001 错误”写进统一口径；必须改 md §4.1、§8 I-1、evidence `pathDiscrepancy`、C-11 标签。

### 实质 2：Q2 登记面不完整（必须改）
- 作者 md §3.2 与 evidence `crossChecks.desktopStorageAgentTeamKeys` 只列 `dsh-agent-team.manager.v1`，并称“desktop-storage 仅 mode/workspaceId”。
- 实际 `desktop-storage.json` 另有 `dsh-desktop-workbenches.known-providers.v1`（含 agent-team 的展示元数据）、`introduced-local.v1`、`native-location.v1`；三者均无 version/hash。
- 影响：**“无法区分”结论仍成立**（无指纹），但“其它登记位置”清单不完整；LIVE-003 统一登记面时应写全三处 workbench 键，并说明“known-providers 只含展示元数据、不含版本/摘要”。
- 最小改动：md §3.2 增一行；evidence `crossChecks` 增 `knownProviders`/`introducedLocal`/`nativeLocation` 字段；把“仅 manager.v1”改为“manager.v1 无指纹；known-providers/introduced-local/native-location 亦无指纹”。

### 表述/卫生（非阻断）
- `artifacts/__pycache__/LIVE-002-http-probe.cpython-312.pyc` 是运行脚本留下的缓存（18:04:57），建议删除，保持产物目录干净。
- Q4 “8 个 `/api/*` 401” 实际含 `/api` 本身（7 个 `/api/*` + `/api`），宜写“`/api` 与 7 个 `/api/*`”。
- 404 推理措辞略强（见 §1.4），建议改为“至少一条路径匿名 404，说明不是所有路径统一 401 前置”。
- `LIVE-002-http-probe.py` 未显式 `ProxyHandler({})`，其“无代理”依赖运行时环境（作者已用 C-22 证明为空）；建议脚本内固化，属加固建议。

## 3. 边界与越界判断

- 作者的边界声明与我的复核一致：未安装/卸载、未写宿主配置、未改 app.asar、未启动/重启、未读凭证、未发 POST、GET 单次无重试、仅回环。
- 未发现越界证据。**注意**：作者对 `harness.log` 的读取是共享只读、未复制/未解锁，处理得当。
- 任何“GUI 已加载候选/已验收”的表述：作者**没有**这样写；Q5/§7.2 明确列为无法证实。本审查同样不认定 GUI 已验证。

## 4. 我未做的事 / 审查边界

1. 我**没有**运行作者的 `LIVE-002-verify.py`，因为该脚本会回写 `LIVE-002-evidence.json` 的 `selfCheck`（会改动作者产物）；我按其断言思路独立重算关键事实，未采信其“42/42”自报。
2. 我未尝试任何带凭证请求，未读 `.credentials.yaml`，未从日志中抄录 `?token=` 值（只统计行数）。
3. 我未打开/解包 `app.asar`；未验证 GUI 渲染、浏览器加载的 client 版本、候选 HTTP 端点。
4. 我只做了 3 次单次匿名回环 GET（`/`、`/favicon.ico`、`/api/plugins`），未重试、未跟随重定向、未使用代理。
5. 动态值（日志行数、storage 大小）在我复核时已变化；所有结论均按“作者快照时点”理解。

## 5. 命令与证据（cwd 均为 `D:\技术研发部\agent-team`）

| # | 命令（简写） | exit | 关键输出 |
|---|---|---|---|
| V-01 | `Get-NetTCPConnection -LocalPort 43129 -State Listen` + `Get-Process -Id 345128` | n/a(cmdlet) | 127.0.0.1:43129 Listen / PID 345128 / DSH Desktop / StartTime 09:22:17 |
| V-02 | 单次匿名 GET `/`、`/favicon.ico`、`/api/plugins`（urllib，无代理、无重定向、无凭证） | **0** | 401/68 B、404/0 B、401/12 B |
| V-03 | `python -X utf8 artifacts\live-002-review-verify.py`（state/storage/log/live-001 路径/产物 token/边界一次性复核） | **0** | state 9 键；known-providers 含 agent-team；log 28=10 复数+18；boot 后 0；token 0；LIVE-001 错路径 0 命中；pycache True |
| V-04 | 读 `LIVE-002-gui-http-probe.md`、`LIVE-002-evidence.json`、`LIVE-002-http-probe*.json`、`LIVE-002-harness-log-scan.json`、5 个脚本 | n/a | 见 §1 |
| V-05 | 读 `desktop-storage.json` 全部 workbench 相关键与 `known-providers.v1` 值 | n/a | 见 §1.2、§2 实质 2 |
| V-06 | 复核 `$DSH_HOME\logs\harness.log` 不存在、`dsh-desktop\logs\harness.log` 存在 | n/a | 见 §1.3 |

## 6. 结论

- **Q1–Q5 的实质结论成立**：可达但仅证明监听；注册仍存在但无版本/指纹 → 无法区分；日志 28=18+10、boot 后 0、候选 token 0；10 次匿名 GET 9×401+1×404 且 401 不可反推；已装仍旧版 14 文件；边界未越。
- **必须修两处**：I-1 的 LIVE-001 路径归因错误；Q2 漏列 `desktop-storage` 的 workbench 三键（其中 known-providers 含 agent-team 展示元数据但无指纹）。
- **裁决：REJECT**（窄修即可，不需重做探测）。修完后 Q1–Q5 可原样保留，**不得**把本次结果表述为 GUI 已验证或候选已加载。