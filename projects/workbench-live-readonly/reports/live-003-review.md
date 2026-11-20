# LIVE-003 独立审查报告

- **审查人**：`LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`（真实 DSH_SESSION_ID 实读）
- **被审任务**：LIVE-003（作者 `37f37dba-a427-4563-bc4d-5da282251bea`，与本审查人不同）
- **cwd**：`D:\技术研发部\agent-team`
- **时间**：2026-11-20T18:34:07–18:47 +08:00（Asia/Shanghai）
- **性质**：只读复核。未安装/卸载、未写宿主配置、未碰 `app.asar`、未启动/重启任何进程或 server、未读凭证值；**本轮未发 HTTP 请求**，只读文件、脚本与 JSON。
- **本轮写入**：本文件、`artifacts/live-003-review-verification.json`；未覆盖前五份报告，未改作者产物。

## 0. 裁决：REJECT（A/B 证据面合格；受权/档位清单存在会让用户误操作的具体缺口）

LIVE-003 的**已证实/未证实的证据面做得很好**：A 节 25 条、B 节 18 条、红线纪律、活文件时点、单次 GET 的边界我都独立复核通过。**但这份文档会直接交给用户照着执行**，而 C/D 两节的执行顺序与回退覆盖存在三个具体缺口，按“用户会照着执行”的标准必须修：

1. **最小完整组合少了“第二次重启”或顺序错了**：`A-6 + A-1 + A-3 + A-2 + A-4 + A-5` 把 A-2 放在 A-3 之后；A-2 是 profile patch 配置，写完后需要再次重启才生效（T-4 自己也写了“二次重启”）。用户照这条组合执行，会得到“配置写了但没生效”的假象。
2. **T-3/T-4 的 `includes` 没有 A-5，但它们的 `canProve` 却包含 GUI/HTTP/端点观测**：T-3 只在正文括注“需 T-1 的观测手段”，T-4 连括注都没有；用户若只批 T-3 或 T-4，拿不到观测通道，无法证明表里承诺的东西。
3. **回退覆盖不足**：A-1 只要求备份 `node_modules` 与 14 文件 hash、T-2 写“可只还原目录回退”；但 installBundle/pnpm 路径可能同时改写 profile `package.json`、`pnpm-lock.yaml`（甚至安装登记），只还原目录会让依赖仍指向候选。A-1 仅在“pnpm 路径”提到还原 package.json/lockfile，installBundle 路径没有同等要求。

其余为非阻断/表述层（T-1“零改动”、T-3“成功装载”、probe `hits` 与报告行数口径、任务摘要日志 hash）。逐项见 §4。

## 1. A 节抽查（至少 8 项；全部与我的复算一致）

| # | 文档结论 | 我的独立复核 |
|---|---|---|
| C-01 | 已装 14 文件、共 246004 B | 14 文件，逐文件求和 **246004** ✓ |
| C-02 | 旧 tgz 68195 B、`7483E976…57C`、14 条目 | 68195 B、`7483E976073489E7C03F7C99909B98068DFF4069A707DA48E0C3E8A5CD46857C`、14 条 ✓ |
| C-03 | 已装 = 源 tgz 逐字节副本 14/14 | 我此前已复算 14/14；本轮目录 hash 与 tgz 成员 hash 仍一致 ✓ |
| C-04 | 候选 150043 B、`7BA63D57…BC4`、23 文件、SHA1/MD5 | 150043 B；`7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`；23/23；SHA1 `F89C1666…`、MD5 `3E31F36F…` ✓ |
| C-05 | 同名同 version 0.5.1、字节/文件数不同 → 只能靠 sha256 | 两包 package.json 均 0.5.1；68195 vs 150043；14 vs 23 ✓ |
| C-06 | 9 同 / 5 异 / 0 已装独有 / 9 候选独有 / 净增 9 | 集合比对一致；9 个候选独有文件 hash 逐条与 tgz 实算相同 ✓ |
| C-07 | 已装 index.js `modelDispatch` 0、`DISPATCH_DISABLED` 0、`p0-contract-v1` 0 | 实测均为 0；`Config` 仅 workspaceRoot/python ✓ |
| C-08 | 候选 schema `enabled:false`、守卫 `DISPATCH_DISABLED` 503、capabilities 含 `p0-contract-v1` | 候选 index.js 实读：`DISPATCH_DISABLED` 1 处、`p0-contract-v1` 1 处；schema 默认 false ✓ |
| C-09 | `p0-store.py` `mode=rw`、库缺失返回 None、`user_version`/`SCHEMA_UNSUPPORTED` 各 3 | 候选源码实读：`mode=rw` 1、`user_version` 3、`SCHEMA_UNSUPPORTED` 3 ✓ |
| C-10 | `project.json` 不需改写；adapter 取 `created_at` | `project.json` 2、`created_at` 3、`makeTaskVersionToken` 2 ✓ |
| C-11 | 6 个配置面 0 命中 `modelDispatch`；patch 1026 行/55534 B | patch `D6A9115C…`/55534/1026、`dsh-agent-team` 0、`modelDispatch` 0；cordis.yml `C300DCF2…`/223；host-sources `C032BDE1…`/4466；host-plugins `3AB365BB…`/37；market `9098A350…`/98；pkg/lock 均 0 命中 ✓ |
| C-13 | state.json 仅 id 级、无 hash、revision 152 | 1506 B/`6EF965D0…`/revision 152；9 个 state 键；added+pinned 含 agent-team；15 条绑定全指 dev-workbench ✓ |
| C-14 | desktop-storage 四键均无指纹、296 顶层键 | 296 键；known-providers 7 字段无 version/hash；introduced-local/native-location/manager 均无指纹 ✓ |
| C-16 | 单次匿名 GET `/` → 401/68 B | probe JSON：requestCount=1、requestsSentTotal=1；401/68 B/7.926 ms ✓ |
| C-18 | 28 行 = 18 旧版告警 + 10 另一包；boot 后 0；token 0 | 我独立扫当前日志：28/10/18，boot L20150 后 0，候选 token 0 ✓ |
| C-19 | app.asar 369424689 B；unpacked 837 文件仅原生依赖 | 369424689 B、mtime 一致；unpacked 837 ✓ |
| C-21 | P0 目录与 sqlite 均不存在 | 均 False ✓ |
| C-24 | 23 个候选文件 hash 全固化 | evidence `fileHashes` 23 条，与 tgz 内存实算 **23/23** 一致 ✓ |
| C-25 | storage 内容可被回写、不能按 mtime 判内容 | 本轮读 storage 仍为 `D7FFF957…`/99061（与 18:18:16 相同）、mtime 18:22:02；LIVE-002 复审期间确见 18:19/18:20 的 `96c87a9e/f80f35d5` → O-1 成立 ✓ |

> 另外核对了 §1.4 的 10 份上游产物 hash/字节数（LIVE-001/002 两份 md+evidence、五份审查、root-directive-defects），**逐一与磁盘实算相同**；`root-directive-defects` 的两条纠正也与事实一致。

## 2. B 节 18 项判断

- B-01…B-18 共 18 条，**全部写明“未证实/not-observed”与技术原因**，没有发现把“未观察”写成“不存在”。
- B-10（app.asar 内置能力）明确“未观察到，不是不存在”；B-16（装载成功是否写日志）、B-18（环境变量/运行期注入）也保持了“不可证否”的边界。
- 与 A 节的对应关系完整：B-03/B-04/B-05/B-06/B-07/B-08 分别指向 GUI 加载、client 版本、HTTP 端点、modelDispatch 运行时、p0 能力、真实分派；未发现明显漏项。
- 唯一可补的（非阻断）：B-01 可再细分“installBundle 是否改写 profile package.json/lockfile”，这直接关系到 A-1 的回退是否只还原目录即可（见 §4-R3）。

## 3. 红线与活文件处理

**红线**：
- **注册/pinned ≠ 已加载**：C-13 只写“注册/added/pinned”，C-15 明确“无法区分”，B-13 把“GUI 历史加载”列为未证实；没有宣称已加载。
- **默认 disabled ≠ 宿主已禁用**：C-08 写 schema 默认 false，C-11 明确“未配置 ≠ 已禁用”，B-06/B-18 把运行时取值列为未观察。
- **401 ≠ 插件未安装**：C-16 的边界段明确“不得当作插件安装/加载或端点存在性证据”。
- **低层不推高层**：§1.2 三层证据、C-15 限定在配置事实内、C-20 把“代码被调用”与“已装载生效”分开。
→ 四条红线均守住。

**活文件**：
- §1.3 表对 `cordis.patch.yml`、`desktop-storage.json`、`harness.log`、`state.json` 都给了 readAt + mtime + 大小 + SHA256，并声明动态性；C-13/C-14/C-18 也带快照值。**处理充分。**
- 我复核当前值：patch `D6A9115C…`/55534/1026、storage `D7FFF957…`/99061、state `6EF965D0…`/1506/revision 152，与文档快照一致；日志已从 5931552 B 增到约 5953274 B，属正常追加，文档已声明。
- O-1（storage 回写到相同字节，不能按 mtime 判内容）、O-2（state revision 150→152）、O-3（patch 1026 vs LIVE-001 1025）、O-4（日志增长）、O-5（`$DSH_HOME\logs` 无 harness.log）**均与实测一致，归因写法也恰当**（不把无法归因写成已归因）。

## 4. 受权清单与档位（本轮的拒绝理由）

### R-1（实质）最小完整组合缺第二次重启/顺序问题
- §6 第 353 行：“**最小完整组合 = A-6 + A-1 + A-3 + A-2 + A-4 + A-5**”。
- 但 A-2 是写 `cordis.patch.yml` 的启动期配置；T-4 自己的风险列写“写配置+建库+**二次重启**”。按该组合顺序（A-3 在 A-2 之前），用户写完 A-2 后**还必须再重启一次**，组合里没有列出。
- 三种可执行修法（择一）：
  - 把组合改为 **A-6 → A-1 → A-2 → A-3 → A-4 → A-5**（A-2 在唯一一次重启前，合并为一次重启）；或
  - 保持 A-3 在前，明确追加 **A-3（第二次）** 在 A-2 之后；或
  - 在 T-4 的 `includes` 里明确写“T-3 + A-2 + A-3(第二次) + A-4”，并同步组合。
- 同时把 §6“顺序硬约束”补一条：**A-2 必须在 A-3 之前，或在 A-2 后追加一次 A-3**。

### R-2（实质）T-3/T-4 的 includes 与 canProve 不匹配
- T-3 的 `includes` = `T-2 + A-3`，但 `canProve` 含“默认 schema 下分派端点是否 503（需 T-1 的观测手段）”“GUI 是否出现候选界面”；**A-5（登录态观测/令牌）不在 includes**。
- T-4 的 `includes` = `T-3 + A-2 + A-4`，`canProve` 含“modelDispatch 是否真正生效”“启用后端点行为”；同样**没有 A-5**。
- 用户若只批 T-3/T-4，拿不到观测通道，无法证明表里承诺的东西；T-3 只在正文括注提了一次，T-4 没有。
- 修法：T-3/T-4 的 `includes` 加入 **A-5（只读观测）**，或在 tier 定义里写明“叠加 T-1 的观测通道”；`canProve` 与 `includes` 必须一一对应。

### R-3（实质）T-2“只还原目录回退”与 A-1 备份覆盖不足
- A-1 前置只要求备份 `node_modules`（14 文件）并记录 14 文件 hash；回退只对“pnpm 路径”提到还原 `package.json`/`pnpm-lock.yaml`。
- 但 installBundle 路径也可能改写 profile `package.json`/`pnpm-lock.yaml`（以及安装登记）。T-2 写“可只还原目录回退，无需重启”，对 installBundle 路径是**过度承诺**：目录还原后依赖仍可能指向候选。
- 修法：A-1 前置**无论走哪条路径**都备份 profile `package.json` 与 `pnpm-lock.yaml`（并记录安装登记），回退清单同步；T-2 改为“目录回退 + 依赖清单回退”，或明确 T-2 只适用于不改依赖清单的安装方式。

### R-4（表述）T-1“零改动”
- T-1 标“零改动增量”，但“登录后在浏览器里手工回报”本身可能产生会话/状态写入；O-2 已记录 state revision 150→152（无候选动作）。建议改为“**零安装/零配置改动**；浏览或令牌访问可能更新宿主会话/状态文件（见 O-2）”。

### R-5（表述/判据）T-3“成功装载”过强
- T-3 的 `canProve` 写“重启后插件是否成功装载”；但 B-16 已说装载成功不一定写日志，GUI 观测又需要 A-5。建议改为“重启后是否出现候选 GUI/加载失败记录”，把“成功装载”降为可观测判据，而不是状态断言。

### R-6（证据标注）probe `hits` 与报告行数口径
- `LIVE-003-probe.json` 的 `harnessLog.hits` 是 **32 / 14**（正则出现次数），而报告 C-18 用的是 **28 / 10**（行数，来自 `agentTeamLineNumbers`/`nanmicoderLineNumbers`）。**报告是对的**，但 evidence 里两个口径并列且未标注，用户可能误以为自相矛盾。建议把 `hits` 改名为 `occurrences`，并补 `lineCounts`（28/18/10）或在 evidence 注明“hits 是出现次数，不是行数”。

### R-7（元数据）任务摘要日志 hash 不一致
- `tasks.json` 的 LIVE-003 summary 写 `harness.log 5931552 B/79B251D0…`，而 md §1.3、C-18、probe.json、evidence 都是 `D2FF874E…`。产物一致、摘要笔误；建议修正 summary，避免根/用户对不上。

## 5. 单次 GET / 无重复探测

- probe JSON `httpProbe`：`requestCount=1`、`requestsSentTotal=1`、`requestsSentInThisRun=0`、`reusedByNoHttpRun=true`；唯一请求 @18:24:27.279，401/68 B/7.926 ms。
- probe 脚本：`--no-http` 时若已有 probe JSON 就复用 `httpProbe`，不发送请求；build/verify 不联网；`--no-http` 复跑生成 0 次请求。
- 产物里没有第二个 GET 记录；与文档“全程 1 次匿名 GET”一致。**未发现重复探测。**

## 6. 命令与边界

| # | 命令（简写） | exit | 关键输出 |
|---|---|---|---|
| W-01 | `Get-FileHash`/`Get-Item` 候选与旧 tgz | n/a | 150043/`7BA63D57…D419…`；68195/`7483E976…` |
| W-02 | Python `tarfile` 内存列候选/旧包 + 逐成员 sha256 | 0 | 23/14；14/14 相同；23/23 fileHashes 一致 |
| W-03 | 遍历已装目录 + 求和 | 0 | 14 文件 / 246004 B |
| W-04 | 读 6 个配置面 + state/storage/patch/log | 0 | 见 §1 |
| W-05 | 扫 harness.log 行数/plural/boot/token | 0 | 28/10/18，boot L20150 后 0，token 0 |
| W-06 | 解析 probe/evidence/verify JSON，核对计数与 action/tier | 0 | 25/18/7/6；requestCount 1 |
| W-07 | 实算 §1.4 十份上游产物 hash | 0 | 逐一相同 |

- 我未发 HTTP 请求、未启动/重启、未写宿主配置、未碰 app.asar、未读凭证；只读文件与 JSON。
- 本批准（若后续修订）也不表示 GUI 已验证/候选已加载。

## 7. 结论

- **A/B 证据面**：A 节 25 条抽查 18 条全部成立，B 节 18 条无越级/漏列，红线守住，活文件时点与 O-1…O-5 处理恰当，单次 GET 无重复。**这部分质量很高。**
- **C/D 受权清单**：存在 R-1、R-2、R-3 三个会让用户误操作/无法验证承诺的实质缺口；R-4、R-5、R-6、R-7 为非阻断的表述/证据标注问题。
- **裁决：REJECT**。最小修订只需改 C/D 的执行顺序与 includes/回退清单，并把三处表述收紧；**不需要重做只读盘点**。修完后 A/B 可原样保留，C/D 按“用户照着执行”再走一轮即可。