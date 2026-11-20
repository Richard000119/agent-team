# LIVE-001 独立审查报告（只读盘点宿主插件安装面与候选可用性差异）

- **审查人**：`LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`
- **真实 DSH_SESSION_ID（环境变量实读）**：`f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`
- **与被审作者不同身份**：作者 assignee = `LIVE-001-architect-031a87ba-a05f-4f96-8869-3db80f496096`（不同会话、不同 ID）
- **被审任务**：LIVE-001（status 提交时为 `review`）
- **cwd**：`D:\技术研发部\agent-team`
- **环境**：Windows / PowerShell 5.1（`pwsh` 包装）、DSH file policy = danger-full-access、approval prompts disabled
- **审查时段**：2026-11-20T17:24:45+08:00 起 → 2026-11-20T17:36 左右（Asia/Shanghai）
- **审查性质**：只读复核。未安装/卸载插件、未写宿主配置、未改 DSH 安装目录、**未打开/未解包 app.asar**、未启动/重启 DSH 或任何 server、未读凭证值。
- **我的写入范围**：本文件、`artifacts/live-001-review-hashes.json`、`artifacts/live-001-review-verification.json`；另有 3 个 `%TEMP%\live001-review-*` 临时解包目录（详见 §7，均已删除）。
- **未改动**：作者两份产物、上游 workbench-p0 报告与证据、账本原始内容（除本次 review-task 合法写入）。

## 0. 裁决：REJECT（最小修订后可复审，不需重做全量盘点）

作者对宿主安装面、同版本号不同内容、9 个候选独有文件、配置层无 `modelDispatch`、"未配置"≠"已禁用"等**主要结论我独立复核全部成立**，只读边界也守住了。但产物中存在 3 处**实质性证据缺陷**，其中第 1 条直接动摇本任务的核心身份锚：

| # | 缺陷 | 性质 | 最小修订 |
|---|---|---|---|
| **F-1** | 候选包 sha256 记错 1 个十六进制字符：产物与 C-03 写 `…C47C419…`，实算为 `…C47D419…`（第 49 个字符，0-based index 48，C→D） | **实质证据缺陷**。全任务结论建立在"只能用 sha256 区分"上，而记录值无法通过任何 `Get-FileHash` 复现；C-03 却标注为"实际命令输出" | 两份产物 3 处（md L28/L300、json L31）改为 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4` |
| **F-2** | 候选文件数写成 24（"14 vs 24"、"净增 10 个文件"、`tarEntryCount: 24`、C-39"24 条"），实为 **23 个文件 / 23 条 tar 条目 / 净增 9** | 实质数字错误，影响 A-1 的安装影响面与备份体积描述；且与 D-4 表仅 23 行自相矛盾 | 24→23、净增 10→9、条目数 23；并同步 evidence `candidateFileCount`、`tarEntryCount` |
| **F-3** | D-9/A-4 把候选 README 读错：README L65 说 `projects/<slug>/`（`project.json`、`tasks.json`、`goal.md`）是"模型分派冻结正文与版本 token 的**来源**"，作者却断言 `project.json` "格式不符、缺冻结正文与版本 token 字段"，并让用户去**改写 project.json 补齐字段** | **错误归因**，且 A-4 会让用户无必要地改写账本文件。候选代码实际只从 project.json 取 `created_at` 做 origin 断言（adapter L49），版本 token 由 `makeTaskVersionToken(snapshot)` 运行时计算（adapter L14/L18） | 撤回"project.json 格式不符"结论；A-4 改为"恢复/创建符合 P0 契约 schema 1 的 SQLite 基线（`user_version`/表结构），不是新建空文件"，并保留"不得改写 project.json" |

以下为**非阻断**的修正/建议（不影响裁决方向，但复审时请一并处理）：A-1 缺安装后置校验与同版本号安装器行为风险；A-2 缺 patch 配置合并语义；"磁盘上没有解包副本"表述不精确；执行窗口与产物 mtime 不一致；动态证据未标注快照时点。

## 1. 我实际执行的命令（cwd 均为 `D:\技术研发部\agent-team`）

> PowerShell cmdlet 不设置 `$LASTEXITCODE`，故 cmdlet 记 `n/a(cmdlet, 成功)`；`tar` 为原生进程，记真实 exit code。

| # | 命令（简写） | exit | 关键输出 |
|---|---|---|---|
| R-01 | `Get-Item` + `Get-FileHash -LiteralPath <候选 tgz> -Algorithm SHA256` | n/a | `Length=150043`；`LastWriteTimeUtc=2026/11/20 8:03:45`；`Hash=7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4` |
| R-02 | `Get-FileHash -LiteralPath 'plugin\dsh-agent-team\dsh-agent-team-0.5.1.tgz'` | n/a | 存在；`Length=68195`；`Hash=7483E976073489E7C03F7C99909B98068DFF4069A707DA48E0C3E8A5CD46857C` |
| R-03 | `tar -tzf <候选 tgz>`（只列清单，不落盘） | **0** | **23 条**，全部 `package/…`；含 9 个 `src/model-dispatch-*`、`src/p0-*`（另有 `p0-read.py`、`p0-store.py`） |
| R-04 | `tar -tzf 'plugin\dsh-agent-team\dsh-agent-team-0.5.1.tgz'` | **0** | **14 条**，全部 `package/…` |
| R-05 | `Get-ChildItem <已装目录> -Recurse -File` + 逐文件 `Get-FileHash` | n/a | **14 个文件**，hash 与作者 D-4 表**逐一相同**（见 §2） |
| R-06 | 候选 tgz 解到 `%TEMP%\live001-review-<session>` 后逐文件 `Get-FileHash`，再 `Remove-Item -Recurse -Force` | tar **0** / 删除成功 | **23 个文件**，hash 与作者 evidence 的 `fileHashes` **23/23 相同**；临时目录已删（`deleted=True`） |
| R-07 | 现装源 tgz 解到 `%TEMP%` 独占目录后与已装目录逐文件比对，再删除 | tar **0** / 删除成功 | **14/14 完全相同（mismatches=0）**，已装 = 源 tgz 逐字节副本 |
| R-08 | 脚本化集合比对（已装 14 vs 候选 23） | n/a | `same=9 diff=5 onlyInstalled=0 onlyCandidate=9` |
| R-09 | `Select-String <profile>\cordis.patch.yml -Pattern 'modelDispatch\|model-dispatch\|p0-'`；`-Pattern 'dsh-agent-team'`；`(Get-Content).Count` | n/a | **modelDispatch 0 命中；dsh-agent-team 0 命中；1025 行** |
| R-10 | `Get-Content <profile>\cordis.patch.yml` 第 1016–1025 行 | n/a | 恰为 `subagent-model-selection-settings`，`enabled: true`，`allowedModels: [localhost/MiniMax-M3, qwen-token-plan-cn/deepseek-v4.1-flash]` |
| R-11 | `Get-Content <profile>\cordis.yml -Raw` | n/a | `[]`（223 B，注释说明 bundle → cordis.patch.yml → --patch 叠加） |
| R-12 | `Select-String <DSH_HOME>\desktop-host-sources.patch.yml -Pattern 'modelDispatch\|model-dispatch\|p0-'` | n/a | 4466 B；**0 命中**；含 `ui-brand-official`/`ui-settings-account` 的 `disabled: true` |
| R-13 | `Get-Content <DSH_HOME>\desktop-host-plugins.json -Raw` | n/a | `{"version":1,"disabled":[]}`（37 B） |
| R-14 | `Get-Content <profile>\.dsh-market\state.json -Raw` | n/a | `{"disabled":["dsh-dev-workbench"],...}`（`dsh-agent-team` 未禁用） |
| R-15 | `Get-Content <profile>\desktop-storage.json -Raw` + 正则计数 | n/a | 读取时 **98104 B**（作者记 97398 B，文件在宿主运行中持续增长）；`modelDispatch=0`、`model-dispatch=0`、`p0-=0`、`dsh-agent-team=6` |
| R-16 | `Select-String <DSH_HOME>\logs\harness.log`（注意日志在 `dsh-desktop\logs`，不在 `harness\logs`） | n/a | 读取时 **34070 行**；`dsh-agent-team: team request failed` 精确 **18 条**，末条 L19364 @2026-11-19T10:04:05.916Z；`modelDispatch/DISPATCH_DISABLED/p0-*` **0 命中**；日志仍在增长（17:27:02Z 仍有写入） |
| R-17 | `Get-Item resources\app.asar`；`Test-Path resources\app.asar\node_modules`；列 `resources\app.asar.unpacked` | n/a | `Length=369424689`、`PSIsContainer=False`、`LastWriteTimeUtc=2026/10/20 11:15:50`；内层 `node_modules` **False**；**`app.asar.unpacked` 存在（837 文件）**，仅含原生依赖（sharp / ripgrep / node-pty / pnpm / sherpa-onnx / koffi / libreoffice），**不含 dsh 核心 bundle** |
| R-18 | `Test-Path .agent-team-workbench-p0`、`…\p0.sqlite3`；读 `projects\workbench-live-readonly\project.json` | n/a | 目录与库均 **False**；project.json = `{slug, goal, status, created_at}` 四字段 |
| R-19 | `Select-String <已装>\src\*.js,lib\*.js -Pattern 'modelDispatch\|model-dispatch'`；`DISPATCH_DISABLED` | n/a | 均为 **0 命中**；已装 `src/index.js` L14 `Config=Schema.object({workspaceRoot,python})`、L22 capabilities 六项（无 `p0-contract-v1`） |
| R-20 | 读候选 `src/index.js`、`src/model-dispatch-adapter.js`、`README.md`（上游 unpacked 镜像，只读） | n/a | 候选 L19 schema `{enabled:false, allowedRoutes:[], …}`；L20 Config 展开 `modelDispatchSchema`；L28 capabilities 含 `p0-contract-v1`；L131–132 `if(settings.enabled!==true)return rejected('DISPATCH_DISABLED',503)`；README L15/L64/L65/L75/L91-92 |
| R-21 | 比对宿主关键文件 mtime 与会话起点 | n/a | `cordis.patch.yml` 09:04:54Z、`package.json`/`pnpm-lock.yaml`/`node_modules\dsh-agent-team` 01:16Z、`desktop-host-sources.patch.yml` 11/11、`desktop-host-plugins.json` 10/09 —— **全部早于作者会话（17:16 起）**，佐证作者未写宿主配置 |
| R-22 | `Select-String resources\dsh-desktop*.patch.yml -Pattern 'modelDispatch\|model-dispatch'`（作者未列的第 5 个 patch 面） | n/a | 三个文件均 **0 命中**（补强"未配置"结论） |
| R-23 | `Select-String <profile>\pnpm-lock.yaml -Pattern 'dsh-agent-team'` | n/a | 记录 `resolution: {integrity: sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==, tarball: file:…/dsh-agent-team-0.5.1.tgz}` |
| R-24 | 扫两份产物中的凭证样字符串 | n/a | 仅命中披露语句里的 "Bearer token" 字样；**未发现任何密钥值被抄录** |

补充：我还核对了候选 `src/index.js`/`model-dispatch-adapter.js` 对 `project.json` 的实际用法（R-20 追加）：`model-dispatch-adapter.js` L49 `assert p['created_at']==…originCreatedAt`，L14 `makeTaskVersionToken(snapshot)`，L45 同读 `['project.json','tasks.json','goal.md']`；`src/index.js`/`p0-read.py` 无"冻结正文字段"要求。这是 F-3 的直接依据。

## 2. 逐条判断（对应任务书 8 项）

### 2.1 候选包与已装来源 tgz（任务书第 1 条）
- **候选**：`projects\workbench-p0\artifacts\release\r2-readme-repack\dsh-agent-team-0.5.1.tgz`，**150043 B**，`LastWriteTimeUtc 2026-11-20T08:03:45Z`。
  - 实算 sha256 = `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`，与上游 `model-selection-final-delivery.md` L20、`qa-001-review.md` L82/L136 一致（均为 `…C47D419…`）。
  - 作者记 `…C47C419…`：**仅第 49 个字符不同（D→C）**，不是另一个包的 hash（旧包为 `F04EA697…`，146792 B），也不是大小写/字节序问题 → **转录错误**。
- **已装来源**：`plugin\dsh-agent-team\dsh-agent-team-0.5.1.tgz` 确实存在，**68195 B**，sha256 **`7483E976073489E7C03F7C99909B98068DFF4069A707DA48E0C3E8A5CD46857C`**，与作者记录一致；`.modules.yaml` L13–14 的 `hoistedLocations` 指向该 `file:` 路径。**成立**。

### 2.2 已装 vs 候选文件集合（任务书第 2 条）
- 已装目录：`…\profiles\web\node_modules\dsh-agent-team`，**14 个文件**，逐文件 hash 与作者 D-4 表**完全一致**（`cordis.patch.yml 4935A63F…`、`LICENSE D96A0900…`、`package.json 1C77D3D3…`/962 B、`README.md 22C519EC…`/2615 B、`lib/client.js C6FF4569…`/99271 B、`src/client.js 4A469523…`/99165 B、`src/index.js 126D4D82…`/10284 B，及 5 个相同源文件）。
- 集合比对：**相同 9、不同 5、已装独有 0、候选独有 9** —— 作者"9 相同 5 不同"与"候选独有 9 个 model-dispatch/p0 文件"**属实**。
- 但**候选总文件数 = 23，不是 24**：`tar -tzf` 23 条目；解包后 23 文件；上游 final delivery 也称"23个包文件"、QA 独审称"23 项"。故"14 vs 24""净增 10"**不成立，应为 14 vs 23、净增 9**。
- 已装 = 源 tgz 的逐字节副本：我在 `%TEMP%` 独占目录解包后 **14/14 hash 相同、无多余无缺失**，**成立**。

### 2.3 "同版本号无法区分，必须靠 sha256"（任务书第 3 条，关键判断）
- **成立**：两包 `name` 均为 `dsh-agent-team`、`version` 均为 `0.5.1`，但字节数 68195 vs 150043、内容 14 vs 23 文件、5 个同名文件 hash 不同。任何按 `name@version` 判等的机制都会认为"已是最新"，**版本号绝对不能作为身份依据**。
- **作者未覆盖的风险（需补入 A-1）**：
  1. **安装器可能因同名同版本而 no-op / 报 already installed / 只回 `applied` 而未真正替换**。Plugin Manager 的安装结果必须以"安装后逐文件 hash 复算"为准，不能以返回的 `application` 状态或版本号为准；
  2. **pnpm 侧完整性冲突**：`pnpm-lock.yaml` 对现有 `file:` 依赖记录了 `sha512-Q6dKF7…`。若按 A-6 把候选**覆盖到同名同路径**的旧 tgz，`pnpm install` 会因 tarball integrity 与 lockfile 不符报错或要求刷新 lockfile —— 作者只提示"破坏回退路径"，**未提示这条**；
  3. 换用新绝对路径安装会新增/改写 profile `package.json` 依赖与 lockfile 条目，属持久化改动，回退时需一并还原（作者提了"二选一"，但未列入回退清单）。
- 建议 A-1 增补**后置校验**：安装后对 `node_modules\dsh-agent-team` 全量 23 文件复算 sha256 并与候选集合逐项比对，输出 `23/23` 才算替换成功；重启后仍需再验（防止模块缓存）。

### 2.4 "宿主当前未配置 modelDispatch" 的证据强度（任务书第 4 条）
- **独立抽样复核至少两处，均 0 命中**：`cordis.patch.yml`（1025 行，`modelDispatch|model-dispatch|p0-` 0 命中、`dsh-agent-team` 0 命中）、`desktop-host-sources.patch.yml`（4466 B，0 命中）、`desktop-storage.json`（0 次）、`desktop-host-plugins.json`（`disabled: []`）、`.dsh-market\state.json`（仅 `dsh-dev-workbench`）。
- **我额外补查了作者未列的第 5 个面**：`resources\dsh-desktop.patch.yml`、`dsh-desktop-safe.patch.yml`、`dsh-desktop-market.patch.yml`，同样 0 命中 → "未配置"结论在可观测配置面内**成立**。
- **"未配置" vs "已禁用" 作者区分严格**：D-7 明确三态（schema 默认值 / 宿主配置 / 运行时行为），并写出"本报告不声称宿主当前已禁用模型分派"；evidence `mustNotBeStatedAs` 也写了。**这一点做得好，应保留**。
- `subagent-model-selection-settings` 确实存在（profile patch L1017–1025，`enabled: true`，allowedModels 两项与作者引用逐字一致），作者明确"不能用来论证 modelDispatch 已启用"，**正确**。它只是**可作 A-2 的 allowedRoutes 映射来源**，不等于已启用。
- 残余边界（作者已用 not-observed 覆盖）：不能排除环境变量/运行期注入/未列出的配置面；"未配置"仍不等于"运行时一定 503"，只能说"无显式启用配置"。

### 2.5 已装旧版运行迹象（任务书第 5 条）
- `harness.log` 现有 **18 条** `warn dsh-agent-team: team request failed: 不支持的操作`，末条 L19364 @2026-11-19T10:04:05.916Z；全日志 `modelDispatch|DISPATCH_DISABLED|p0-*` **0 命中**。作者"12+ 条"是读取时点的下界（日志在增长），**成立**。
- 作者**没有**把"已装旧版在跑"写成"候选已加载"：D-8 明确"这是已装旧版的注册，不能据此说候选已被 GUI 加载"，§6 第 2 条再次否定。**边界守住了**。
- 小瑕疵：日志中"加载并处理请求"由 warn 行推断，严格说只能证明**插件代码被调用**；建议措辞为"已装插件代码在宿主进程内被调用（有运行时告警）"，不写"已装载"这种不可直接观测的状态。

### 2.6 app.asar 未被打开/解压（任务书第 6 条）
- 复核：`app.asar` 369424689 B、`PSIsContainer=False`、mtime 2026-10-20；`resources\app.asar\node_modules` **不存在**。
- **"未打开"无法用元数据正面证明**（只能证明未产生解包副本、未改安装目录）。就本次审查可见范围：无解包目录、无新增文件、mtime 未变，**支持**"未解压/未写入"；"未 open 读取"属不可证否项，报告已用 not-observed 表述，可接受。
- **但表述需精确**：`resources\app.asar.unpacked` **确实存在**（837 文件，仅原生依赖）。作者 D-2/§4-10 写"磁盘上没有解包副本可供只读遍历"会被理解为"完全没有 unpacked 目录"。正确表述应为："app.asar 本体不可只读枚举；`app.asar.unpacked` 仅含原生依赖，无 dsh 核心 bundle，故内置 bundle 能力仍 not-observed"。结论不变，但必须改这句话，否则属于事实性不准确。

### 2.7 六项受权动作（任务书第 7 条）
覆盖度：A-1 安装替换、A-2 注入 modelDispatch、A-3 重启、A-4 P0 数据、A-5 GUI/HTTP 观测、A-6 受控副本 —— **六项齐全**，且都写了影响面/回退，A-1 明确"重启中断全部现有会话"、A-2 标注"禁止写配置的边界冲突，必须用户授权"、A-5 明确"取令牌属读凭证"。这些是**加分项**。
需要补充/修正：
1. **A-1 缺后置校验**（见 2.3）；且"需要重启才能生效"应写成"视 installBundle 返回 `applied`/`restart-required` 而定，`restart-required` 时必须重启"（候选 README L15 是条件式，不是无条件）。
2. **A-2 缺 patch 合并语义**：对同一 `id` 追加 config 覆盖时，若 patch 层是替换而非深合并，会把 bundle patch 注入的 `workspaceRoot`/`python` 覆盖掉，导致插件加载即失败。A-2 必须要求覆盖项**同时带上 `workspaceRoot`、`python`**，或先验证合并语义；改前备份 `cordis.patch.yml` 已有，保留。
3. **A-4 归因错误 + 方案不完整**（F-3）：不应改写 `project.json`；`p0.sqlite3` 不能"新建空文件"——候选以 `contractVersion: 1`、`user_version` 及固定表结构读取，空库会直接失败；应写"用基线库恢复（或让插件/CLI 初始化），并校验 `user_version`/表结构"，同时把上游 final delivery 勘误 4 带入：实际以 `mode=rw` 打开、禁止隐式创建，"只读打开"不精确。
4. **A-5 的 401 结论**只证明匿名 GET 被拒，不能推出"端点需要令牌"的唯一解释（也可能是路由未注册/来源限制）；建议写成"匿名探测不可用，需登录态或用户手动回报"，已是这个意思，措辞再收紧即可。
5. A-3 的前置"产出已落盘"很好；建议再加"重启前记录当前 `node_modules\dsh-agent-team` 的 14 文件 hash 快照"，回退时可判定是否复原。

### 2.8 not-observed 七项（任务书第 8 条）
- evidence `notObserved` 共 **7 项**，**每项都有 reason**：app.asar 内置能力、宿主运行时 modelDispatch 取值、候选真实安装激活、GUI 渲染、HTTP 分派端点、`runtimeDispatchAccepted`、`project.json` 冻结正文格式。
- **没有**把未观察项写成已证实：§6 用"未证明"逐条列出，§4 结论表用"not-observed + 原因"标注。**成立**。
- 唯一问题是第 7 项（project.json 格式）本身建立在误读上（F-3），应改为"候选所需 `project.json` 字段语义未观测到（README 仅称其为冻结正文与版本 token 的来源）"，或者直接删除该项，因为它不是候选的运行前置条件。

## 3. 边界合规（对作者）

| 边界 | 我的核实 | 结论 |
|---|---|---|
| 禁止安装/卸载 | 无 install 日志、`node_modules` 与 lockfile mtime 均早于会话（01:16Z） | 合规 |
| 禁止写宿主配置 | profile patch 09:04:54Z、host patch 11/11、host-plugins 10/09，全部早于 17:16 | 合规 |
| 禁止改 DSH 安装目录 / 触碰 app.asar | 仅元数据；无解包产物；asar mtime 未变 | 合规（"未 open"不可证否，已用 not-observed 表述） |
| 禁止启动/重启 | 无重启迹象；宿主持续运行，日志连续 | 合规 |
| 禁止读凭证值 | 产物中无密钥值；仅键名与"存在 Bearer token"字样 | 合规（读键名仍属敏感面，已披露，可接受） |
| 唯一写入 | 只有 artifacts 两份 + `%TEMP%` 解包（已删、已披露） | 合规；`%TEMP%` 解包不构成越界（任务书允许，且非 app.asar），但**必须保留披露** |
| 网络 | 仅 1 次匿名 GET `/api/plugins`（401），未重试 | 合规，但该探测本属 LIVE-002 范围，建议在 LIVE-002 统一做，避免重复/口径不一 |

**关于作者解包旧 tgz 做 14/14 比对是否越界**：不越界。任务书明确允许"确需解包临时文件时用 `%TEMP%` 独占子目录并删除"，作者做到了独占目录、比对后删除、显式记录，且对象是工作区内的插件 tgz 而非 `app.asar`。**不需要因此拒审**，披露已完成。

## 4. 其他风险与建议（非阻断）

1. **动态证据未标注时点**：`desktop-storage.json`（作者 97398 B → 我读 98104 B）、`harness.log`（33916 → 34070 行、12+ → 18 条）都在宿主运行中变化。建议在产物中统一加"快照时点 + 该值随时间变化"的注记，避免复审时被判为前后矛盾。
2. **执行窗口不一致**：报告写"17:16:21 → 17:20:53"，但两份产物 mtime 为 17:23:33 / 17:23:47，账本提交 17:24:09。建议改成"分析结束 17:20:53；产物落盘 17:23:33–17:23:47"。
3. **身份锚应双写**：除 sha256 外建议同时记录 `sha1 f89c1666…` 与字节数（上游已给），三者一致才可安装；本次 F-1 若有三值交叉就能自纠。
4. **对"候选包 version 字段"结论再确认一次**：两包 package.json 的 `version` 都是 `0.5.1`，`files` 字段不同（候选 `src/*.py`）。D-5 的解读正确，可保留。
5. **LIVE-002/003 口径**：本任务已出现一次 `/api/plugins` 匿名探测，建议在 LIVE-002 中明确"401 只证明匿名未授权，不证明插件未加载"，避免把 401 当插件状态证据。

## 5. 我未证明/未做的事（审查边界）

1. 我**没有**打开或解包 `app.asar`，因此同样无法枚举其内置 bundle；对作者"app.asar 内部不可枚举"的结论只能复核其推理与元数据，不能独立证实内容。
2. 我**没有**浏览器自动化，未验证 GUI 是否加载候选（候选也未安装）；未验证任何候选 HTTP 端点。
3. 我**没有**读取 `.credentials.yaml` / profile patch 中 token 的值（只做了产物层面的"是否抄录"扫描），因此无法独立证明作者未在别处记录凭证值，只能证明**两份交付产物中无凭证值**。
4. 我**没有**重装/重启/改配置，因此"安装器遇到同名同版本会如何"是基于 lockfile 与包格式的**风险推断**，未被实测；这正是 A-1 必须加后置校验的原因。
5. 我**未**运行 `npm pack/build`、未启动任何 server、未安装/卸载任何插件。

## 6. 复审最小清单（给作者）

- [ ] 修正候选 sha256 为 `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`（md L28/L300、json L31、C-03 输出摘录）。
- [ ] 候选文件数 24→**23**、tar 条目 24→**23**、"净增 10"→**9**（md D-4 标题、A-1 影响面；json `candidateFileCount`/`tarEntryCount`）。
- [ ] 删除/改写 D-9 与 A-4 中"project.json 格式不符、需补齐冻结正文与版本 token 字段"的结论；改为"`projects/<slug>/`（project.json/tasks.json/goal.md）是冻结正文与版本 token 的来源；token 由运行期 `makeTaskVersionToken` 计算，project.json 仅需 `created_at` 等既有字段"。
- [ ] A-4 改为"恢复/校验 P0 SQLite 基线（contractVersion 1、user_version、表结构），不是新建空库"，补 `mode=rw`、禁止隐式创建的说明；明确**不改写** `project.json`。
- [ ] A-1 补"安装后 23 文件 hash 后置校验"与"同名同版本安装器可能 no-op / 只回 applied"的风险；补"覆盖同路径旧 tgz 会与 `pnpm-lock.yaml` 的 `sha512-Q6dKF7…` 冲突"。
- [ ] A-2 补"config 覆盖须同时带 `workspaceRoot`/`python` 或先验证 patch 合并语义"。
- [ ] 把"磁盘上没有解包副本"改为"`app.asar.unpacked` 仅含原生依赖（无 dsh 核心 bundle），故内置能力仍 not-observed"。
- [ ] 对齐执行窗口与产物 mtime；给 `desktop-storage.json`/`harness.log` 数值加"快照时点"注记。

## 7. 我自己的临时写入与清理（如实披露）

| 路径 | 用途 | 清理 |
|---|---|---|
| `%TEMP%\live001-review-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` | 解包候选 tgz，独立复算 23 文件 hash | 已 `Remove-Item -Recurse -Force`，复核不存在 |
| `%TEMP%\live001-review-src-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` | 首次解包源 tgz（相对路径计算有误，未采信） | 已删除 |
| `%TEMP%\live001-review-src2-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` | 重新解包源 tgz，14/14 比对 | 已删除，`mismatches=0` |

持久写入仅：本文件、`artifacts/live-001-review-hashes.json`（14 已装 + 23 候选逐文件 hash 与集合比对）、`artifacts/live-001-review-verification.json`（配置层/日志/asar/P0 复核数据）、账本 review 记录。

## 8. 结论

- **只读边界**：作者守住，无越界；`%TEMP%` 解包已披露，可接受。
- **主要事实结论**：同版本号不同内容、候选独有 9 文件、已装 = 旧 tgz 逐字节、配置层无 `modelDispatch`、已装旧版确有运行迹象、候选未安装/未加载/未验 —— **我独立复算全部成立**。
- **不能放过的问题**：核心 sha256 记错（F-1）、候选文件数记错（F-2）、`project.json` 需求误读并据此让用户改写账本文件（F-3），另加 A-1/A-2 风险缺口与 `app.asar.unpacked` 表述不准确。
- **裁决：REJECT**，按 §6 最小修订后复审即可，**不需要**重做全量盘点。