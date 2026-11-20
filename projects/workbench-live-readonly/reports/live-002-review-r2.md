# LIVE-002 rev.2 独立复审报告

- **审查人**：`LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`（真实 DSH_SESSION_ID 实读）
- **被审任务**：LIVE-002 rev.2（作者 `594369d5-bb8d-4ea6-9fb8-84a6fbac7a88`，与本审查人不同）
- **轮次**：第二轮（rev.1 已被同一审查人于 2026-11-20T18:13:29 REJECT，history 1 条）
- **cwd**：`D:\技术研发部\agent-team`
- **时间**：2026-11-20T18:18:56–18:23 +08:00（Asia/Shanghai）
- **性质**：只读复核。未安装/卸载、未写宿主配置、未改 DSH 安装目录、未碰 `app.asar`、未读凭证值、未启动/重启任何进程或 server；**本轮未重发任何 HTTP 请求**，只读文件与脚本。
- **本轮写入**：本文件、`artifacts/live-002-review-r2-verification.json`；未覆盖 `live-002-review.md`，未改作者产物。

## 0. 裁决：APPROVE

rev.1 的两处实质问题（I-1 错误归因、Q2 登记面漏列）都已按最小修订纠正，且**未重做探测、未改变证据来源**；Q1–Q5 的实质结论无回退；`desktop-storage.json` 是活文件这一点已如实标注。剩余项均为非阻断的表述/时效提示（见 §6）。

## 1. “未重发探测、未改证据来源”核实

| 证据 | 实测 | 判断 |
|---|---|---|
| `LIVE-002-http-probe.json` | mtime **18:03:07**、4726 B、SHA256 `A0C0E535…D9ACADCD`，未重写 | 仍是 rev.1 那次执行 |
| `LIVE-002-http-probe-static.json` | mtime **18:04:57**、1698 B、SHA256 `82A1532D…D05C30F1`，未重写 | 仍是 rev.1 那次执行 |
| `LIVE-002-harness-log-scan.json` | mtime **18:04:09**，未重写 | 未重扫 |
| 端点表时间戳 | evidence 中 10 个 `requestedAt` 仍为 18:03:07.x / 18:04:57.x | 未重发 |
| 新增探测产物 | artifacts 下无新的 probe JSON | 无 |
| 脚本 | `LIVE-002-http-probe.py` 18:14:47、`-static.py` 18:16:43 被修改（加 `sys.dont_write_bytecode` 与 `ProxyHandler({})`），但输出 JSON 未被重写 | 只改脚本、未执行探测 |
| 自述 | `executedAt.rev2.probeRequestsSentInRev2=0`、`Q4.policy.probeRequestsSentInRev2=0`、`boundaries.probeRequestsSentInRev2=0` 三处一致 | 与产物元数据一致 |

**结论**：rev.2 的端点数据确实仍来自 rev.1 那次执行；**没有发现重复探测或更换证据来源的迹象**。严格说，“0 次”无法从服务端日志反证（宿主不逐请求记录），但 mtime/哈希/时间戳/产物清单全部与“0 次”一致，且与作者自述一致。

## 2. R-1（I-1 归因）核实

- `changesNotAttributed` 现为 **I-2、I-3、I-4、I-5、I-6**，**I-1 已移除**。
- evidence `Q3_harnessLog` 的 `pathDiscrepancy` 已删除，新增 `pathClarification`；内容为“LIVE-001 rev.3 D-8（md L203）与 evidence L654 路径正确；其产物检索 `harness\logs`/`$DSH_HOME\logs` 均 0 命中；只有 C-23/C-24 用裸文件名简写；rev.1 把简写误读成路径错误，按假设路径 `$DSH_HOME\logs` 试探得到不存在——属本产物误判，非 LIVE-001 错误、非环境变化”。
- md §4.1（L127–L132）与 §8.1（M-1，L295–L300）表述与事实一致；§8.1 明确把 rev.1 的两种猜测（LIVE-001 转录偏差 / 环境变化）标为“已撤回”。
- 我独立复核：LIVE-001 md L203 与 evidence L654 均为正确路径 `C:\…\dsh-desktop\logs\harness.log`；在 LIVE-001 两份产物中检索 `harness\logs`、`$DSH_HOME\logs` 均 **0 命中**；只有 C-23/C-24（md L387–L388）为裸 `harness.log`。**R-1 已正确闭环。**

## 3. R-2（登记面）核实

我直接解析宿主 `desktop-storage.json`：

| 项 | 实测（本轮读取） |
|---|---|
| 顶层键总数 | **296** |
| workbench/agent-team 相关键 | **4**（3 个 `dsh-desktop-workbenches.*` + `dsh-agent-team.manager.v1`） |
| 无关键 | **292** |
| `known-providers.v1` → `local-dev/dsh-agent-team` | 字段 `id`、`sourcePackage`、`title`（团队指挥台）、`description`、`category`（其他）、`repository`、`screenshot`；**无 version/hash/摘要** |
| `introduced-local.v1` | `["local-dev/dsh-dev-workbench","local-dev/dsh-agent-team"]` |
| `native-location.v1` | `{"sessionId":"session-a69e4ca1-…","workspaceId":"24730db3-…"}`（**会变**，见 §5） |
| `dsh-agent-team.manager.v1` | `{"mode":"project","workspaceId":"24730db3-…"}` |

- md §3.2 表（L109–L115）已**逐键列全 4 处**，并明确 `known-providers` 只有展示元数据、无指纹；evidence `Q2.crossChecks.desktopStorage` 同步含 `workbenchRelatedKeys` / `knownProviders` / `introducedLocal` / `nativeLocation` / `manager`。
- **“无法区分旧包与候选包”仍然成立**：4 处登记面都没有 version/hash/内容指纹；`state.json` 也仍无指纹；`revision`/`version` 是状态文件自身版本。
- 作者“296 个顶层键、292 个无关键”的计数**与实测一致**。

## 4. R-3 / R-4 / R-5 核实

- **R-3（pycache）**：`projects/workbench-live-readonly` 下 `.pyc` 数 **0**、`__pycache__` 目录 **0**；两个探测脚本已加 `sys.dont_write_bytecode = True`。工作区其它目录（`plugin/`、`projects/workbench-p0/`、`tests/`）仍有 9 个**与本交付无关的历史** `.pyc`，不属于 LIVE-002 产物。
- **R-4（/api 计数）**：§5.1 已改为“`GET /api` 与 7 个 `GET /api/*` 子路径返回 401（共 8 条）”，§7.1 同步。
- **R-5（favicon 推理）**：已改为“至少有一条路径对匿名请求返回 404，因此‘所有路径都统一前置 401’不成立；但其内部路由/中间件顺序不可观测，本报告不对顺序下结论”。措辞已收紧。
- 残留：命令索引 C-07 与 §11 N-4 仍保留“/api/* 均为 12 B / 全部 /api/* 匿名 401”的简写。属**表述层**，不影响结论；建议顺手改掉。

## 5. 动态文件（desktop-storage.json）判断

我在复审期间读到该文件**三次不同状态**（同一路径，宿主持续改写）：

| 读取时点 | 字节 | SHA256（前 8 位） | `native-location` |
|---|---|---|---|
| 18:18:16.471（作者生成时快照） | 99061 | `d7fff957` | session-a69e4ca1… / 24730db3… |
| 18:19:08（我读） | 99061 | `96c87a9e` | session-b280753d… / 70b9d38f… |
| 18:20:49（我读） | 98969 | `f80f35d5` | session-a69e4ca1… / 24730db3… |

- 作者已标注“该文件是活的”：§3.2 L117 给出生成本次读取的 99061 B/mtime/hash，L119 明确“18:14:16 首次读取与 18:18:17 生成时重读之间 mtime 与 native-location.sessionId 均变化；本表取值以生成时那次读取为准”；evidence 也有 `readAt`/`firstReadAt`/`readNote`。**该标注足以支撑本任务的结论**（它只需要证明“无指纹”，不依赖动态值）。
- **LIVE-003 引用这些键时需要注意**：
  1. 每次引用都重读并记录 `readAt` + mtime + SHA256；不要把本报告的 99061 B / `d7fff957` 当现值。
  2. `native-location.v1` 的 `sessionId`/`workspaceId` 会随宿主活动改写（我 3 分钟内看到两次不同值），**不得**用它推断“当前活动工作台/已加载包”；它只能作为“读取时点的定位信息”。
  3. `known-providers` 与 `introduced-local` 的语义相对稳定（同一份宿主代码注册），但文件整体会被重写；引用时仍应带读取时点，并说明“该键无 version/hash”。
  4. 不要把 `state.json`、`desktop-storage.json` 的“存在/pin/注册”当成“候选已加载”；二者都只有 id 级信息。

## 6. 非阻断提示

1. **selfCheck 的 storage 断言有时效性**：`LIVE-002-verify.py` 用当前 `desktop-storage.json` 的 SHA256 与 evidence 快照比对；该文件在 18:18 后已再次改写（现 `f80f35d5…`/98969 B），因此现在重跑 verify 会在 storage 摘要一项 FAIL。建议把该断言改为“快照值 + 读取时点/hash”的时序检查，或在产物中注明“该检查仅在生成时点有效”。
2. **残留简写**：C-07 与 §11 N-4 的 “/api/*” 包含 `/api` 本身；建议统一为“`/api` 与 7 个 `/api/*`”。
3. **日志快照**：md §4.1 写“产物生成时已增至 5848017 B”，我复核时日志已更大（约 5.9 MB / 34957 行）；已有“持续增长”注记，保留即可。

## 7. Q1–Q5 未回退

| 项 | 复核 |
|---|---|
| Q1 | 监听 127.0.0.1:43129、PID 345128、启动 09:22:17；/ 401/68 B；只证明监听，不证明加载候选 |
| Q2 | added/pinned 含 local-dev/dsh-agent-team；active=null；15 条绑定全指 dsh-dev-workbench；无 version/hash → **无法区分**（4 处登记面补齐后仍成立） |
| Q3 | 28 条 = 18 条 team request failed + 10 条 @nanmicoder/dsh-agent-teams；全部早于 boot L20150；boot 后 0；候选 token 0 |
| Q4 | 10 端点：401×9 + 404×1；401 不可反推端点；404 措辞已收紧 |
| Q5 | 已装仍 14 文件、候选独有 9 文件全缺失；边界字段全 false；notObserved 10 项均有 reason |

## 8. 边界与命令

- 我本轮只读文件、解析 JSON、读脚本；**未发任何 HTTP 请求**、未启动/重启、未写宿主配置、未碰 app.asar、未读凭证。
- 关键命令（cwd `D:\技术研发部\agent-team`）：`Get-Item`/`Get-FileHash` 读探测 JSON；Python 解析 `desktop-storage.json`（296 键/4 相关键/四键值）；读 `LIVE-002-evidence.json`（revision、executedAt.rev2、changesNotAttributed、corrections、Q2 crossChecks、Q3 pathClarification）；读 md §3.2/§4.1/§5.1/§8.1/§13；清点项目内 `.pyc`。均为 n/a(cmdlet) 或 Python exit 0。

## 9. 结论

- R-1/I-1 已撤回并给出与事实一致的更正；R-2 登记面已补齐 4 处且值可对上；R-3 pycache 已清；R-4/R-5 表述已收紧；rev.2 未重发探测、未改证据来源；Q1–Q5 无回退；动态文件已如实标注。
- **裁决：APPROVE**。§6 的三条为非阻断建议，可在 LIVE-003 或交付说明中处理，不需要再开修订轮。**本批准不表示 GUI 已验证或候选已加载**。