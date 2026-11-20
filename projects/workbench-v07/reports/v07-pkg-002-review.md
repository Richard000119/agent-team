# V07-PKG-002 窄幅独立复审报告（订正落实 + 新包身份）

- 任务：V07-PKG-002「订正安装前条件清单与证据瑕疵」（收尾任务）
- 车道 / 复审：engineering / `V07-PKG-002-reviewer-lane3r`
- 结论：**APPROVE（无阻断项；非阻断建议 7 条）**
- 基线：git `480bdbb`（V07-PKG-001 打包产物入库后）；前序 `5e98ba8`（CMD-002）、`81e4d13`（CMD-001）
- 复审时点：2026-11-21 00:35–00:47 (+08:00)
- 方式：窄幅只读审计，只核「上次两处必须在安装前订正 + 证据瑕疵处理 + 新包身份」。未改 `src/`、`lib/`、`test/`、`package.json`、`README.md`、账本或作者产物；**未在仓库运行 `scripts/build.mjs` 或 `npm pack`**；解包只写 `%TEMP%`；宿主 profile 只读；git 仅只读命令；未创建子代理。
- 复审产物：
  - 探针：`projects/workbench-v07/artifacts/v07-pkg-002-review-probe.mjs`（自实现 tar 解析，13 组自检，ALL-PASS）
  - 原始输出：`projects/workbench-v07/artifacts/v07-pkg-002-review-utf8.txt`（探针全文 + 身份/清单/差集/README/清单 §7/宿主/测试/git 原始输出与 `[exit code]`）
  - 本报告：`projects/workbench-v07/reports/v07-pkg-002-review.md`

---

## 一、结论

**APPROVE。** 五类 REJECT 条件均未出现：

| REJECT 条件 | 复核结果 |
|---|---|
| 新包身份/内容不符 | **未出现**：五项身份自算全 MATCH（174805 B / `D01237BF…4934` / `65DB8131…4D3A` / `ZduBMR9k…TTo=` / `sha512-zCr530…7fw==`）；25 条结构干净；`%TEMP%` 解包 **25/25** 与源树逐文件 sha256 一致 |
| 差集不止 README | **未出现**：自解两包比清单+sha256 = **新增 0 / 删除 0 / 修改 1 / 未变 24**，唯一不同就是 `README.md`（`81EE111F…8A55F` → `C2DA4D5A…91AE2`） |
| 清单订正没落实 | **未出现**：§7 逐条机检全过（见 §2.6 表），且 §7.2/§7.3 的每条事实都经我只读实读复算 |
| README 仍有假话 | **未出现**：包内 README `0.5.1` 出现 **0** 处；`src/*.js（17 个）` 与包内实际 **17** 一致；「版本以 package.json 为准并与 src/index.js 保持一致」在包内成立（两者均 0.5.2，常量确在 `apply()` 内） |
| 证据被手改 | **未出现**：**旧 28144 B 与 `480bdbb` 提交版本逐字节相同**（append-only），追加 36650 B 只含 `V2-0` 作废公告与 `V2-1…V2-15`；未见「没重跑却说重跑」 |

上次两处「安装前必须订正」均已真改对：**§7.2** 把 danger path 改为 `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz` 并附 integrity 串与「r2 不在任何 lockfile」；**§7.3** 备份扩到 6 项并写明「只还原 node_modules 不算回退」。r2 与 r3-v052 不可沿用、重启中断会话与重启后 25/25 复核也都写进了 §7.1/§7.4/§7.5。

---

## 二、独立复算证据（命令原文 / 输出摘录 / 时点）

> 原始输出见 `artifacts/v07-pkg-002-review-utf8.txt`；探针 cwd = 仓库根，node v24.17.0。

### 2.1 新包身份五项（复算时点 2026-11-21 00:36）

```
Get-Item  …\r3-v052b\dsh-agent-team-0.5.2.tgz → size=174805  mtime=2026-11-21 00:31:05.348
Get-FileHash -Algorithm SHA256 → D01237BF972A932E1E153FF14F273E5D4A8488E714734295AB226AD053254934
Get-FileHash -Algorithm SHA1   → 65DB81311F64667E6A62B3BEE37E6EEBD9F74D3A
node sha1 base64               → ZduBMR9kZn5qYrO+435u69n3TTo=
node sha512 base64             → sha512-zCr530ClyM5BR4Q6HJ7pC1ttHrnNR5FmgM2BIyqO7cb6cz/idI+ByNSTCtCQAVzkzX91nbwyutrrn5zrwiq7fw==
```

| 项 | 作者报告 | 独立实算 | 判定 |
|---|---|---|---|
| size | 174805 B | 174805 B | MATCH |
| sha256 | `D01237BF…4934` | `D01237BF…4934` | MATCH |
| sha1 | `65DB8131…D3A` | `65DB8131…4D3A` | MATCH |
| shasum | `ZduBMR9k…TTo=` | 同 | MATCH |
| integrity | `sha512-zCr530…7fw==` | 同 | MATCH |
| 条目数 | 25 | 25（GNU tar 25；自解析 25） | MATCH |

条目结构：25/25 在 `package/` 下、去重 25、无重复、无绝对路径/盘符、无反斜杠、无 `..`/`.` 段、全为普通文件、tar 头校验和全有效。

### 2.2 解包 25/25（`%TEMP%` 独立目录）

解包目录：`C:\Users\ADMINI~1\AppData\Local\Temp\v07-pkg-002-review-lane3r\unpack\package`（自解析条目字节写盘，不用作者的 `_unpacked-0.5.2b`）。

```
合计: 25 个；一致 25；不一致/缺失 0 -> 25/25
```

指定文件全部「在包内 + 与工作树同 sha256 + 同大小」：

| 文件 | sha256 | 判定 |
|---|---|---|
| `src/command-outcome.js` | `A9CDC6714441CD81A2F7220FD5E54C501F3580BE93AC5A8663B36EDB9BCFFA7B` | OK |
| `src/evidence-index.js` | `F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A` | OK |
| `lib/client.js` | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C`（196651 B） | OK |
| `README.md` | `C2DA4D5A67FBDA12A375F96728570BF5B2420F2B01AFDAA695B017CC10E91AE2`（9777 B） | OK |

### 2.3 差集：只差 README

```
r3-v052  : 174724 B / D7016C06…71F8 / 25 条（未被覆盖，mtime 仍 00:16:21.106）
r3-v052b : 174805 B / D01237BF…4934 / 25 条
[新增] 0    [删除] 0
[修改] 1    ~ README.md old=81EE111FC477144A6DA9D43DAFC84EEF8E46544EBDCAA146EFD417815BD8A55F
                        new=C2DA4D5A67FBDA12A375F96728570BF5B2420F2B01AFDAA695B017CC10E91AE2
[未变] 24
```

作者「仅 README 一个文件不同（+0/−0/~1）」**成立**。

对 r2 的差集也复算：**新增 2 / 删除 0 / 修改 7 / 未变 16**（README 由「未变」变成「修改」，与清单 §5 改后的 7/16 一致），r2 仍 150043 B / `7BA63D57…7BC4` 且不含 `command-outcome.js`、`evidence-index.js`。

### 2.4 README 事实性（包内副本）

```
包内 README 0.5.1 出现 0 处；0.5.2 出现 3 处
包内 src/*.js 实际 = 17；源树 = 17；README 声明 = 17
package.json version = 0.5.2；src/index.js const version = 0.5.2；version 常量位于 apply() 内 = true
包内 README 与源树逐字节一致 = true
```

- 第 21/23/34/39 行 4 处订正与 `git diff 480bdbb -- plugin/dsh-agent-team/README.md`（4 增 4 删 = 8 行）完全对应，无额外改动。
- 「版本以 `package.json` 的 `version` 为准（本候选为 `0.5.2`），并与 `src/index.js` 中 `apply()` 里的 `version` 常量保持一致」——**在包内成立**：包内 `package.json` = 0.5.2、包内 `src/index.js` = 0.5.2，且 `const version` 确实位于 `export function apply(ctx, config)` 体内。
- `lib/client.js` 仍 `93764DFF…5622C`；按 `build.mjs` 变换内存重算与工作树、包内两份都逐字节一致（未运行仓库 build）。

### 2.5 清单 §7 四项是否落实（机检 + 实读复算）

| 要求 | 清单落点 | 我的独立核对 | 判定 |
|---|---|---|---|
| lockfile 举例改对 | §7.2 | 实读 `profiles/web/package.json` L5、`pnpm-lock.yaml` L12/L13/L35/L36 均指向 `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`；L36 integrity `sha512-Q6dKF7…F1FEeUw==` 与 68195 B / `7483E976…857C` 旧包**实算 sha512 完全相同**；`r2-readme-repack` 在 `pnpm-lock.yaml` / `package.json` / `desktop-storage.json` / `cordis.patch.yml` **各 0 命中**；清单「r2 不在任何 lockfile」结论成立 | **落实** |
| 备份范围扩到 6 项 | §7.3 | 6 项逐一存在且现状数字与实读一致：落地目录 14 文件、`package.json` 2447 B、`pnpm-lock.yaml` 3960 B、`cordis.patch.yml` 55534 B、`desktop-storage.json` 99109 B、旧 tgz 68195 B；desktop-storage 五个键（known-providers.v1 / native-location.v1 / introduced-local.v1 / dsh.plugin-manager.install-registry / dsh-agent-team.manager.v1）**全部存在** | **落实** |
| 回退顺序 + 只看字节 | §7.3 | 回退 1→5 步写明（落地目录 → package.json+pnpm-lock 成对 → cordis.patch.yml → desktop-storage.json 或删新 registry 键；旧 tgz 不动），并写「回退核验同样只看字节（14/14），不是看界面版本号」「只还原 node_modules 而其余 4 项不还原 = 半回退，不算回退」 | **落实** |
| r2 与 r3-v052 都不可沿用 | §7.1 | 条目 3 明写 r2（150043 B / 23 文件）不含两个新文件、结论不得沿用；条目 4 明写 `r3-v052`（174724 B）README 不同、不能直接沿用 | **落实** |
| 重启影响 + 重启后复核 | §7.4/§7.5 | §7.4 落地 25/25 复核且「不得用 version/application 状态」；§7.5 写「重启会中断当前全部会话」「重启后必须再做一次 25/25 逐文件 sha256 落地复核」并再次禁止用界面状态 | **落实** |
| unknown 边界保留 | §7.6 | 「订阅是否可达在本次核验中为 unknown」保留 | **落实** |

### 2.6 证据诚信：历史是否被手改

用 `git show 480bdbb:…/V07-PKG-001-utf8.txt` 取提交版本字节，与当前文件逐字节比较：

```
HEAD(480bdbb) 证据 = 28144 B
当前证据         = 64794 B   净增 = 36650 B
当前文件以旧字节为前缀（历史未被改写）= True
追加段首段 = 「V2-0 作废公告（历史段落，逐条指明，不改写原文）」
```

- **旧 28144 B 一个字节都没变**，追加内容全部在末尾；`V2-0` 的 `[作废-1]/[作废-2]/[作废-3]` 三条逐一说明作废原因与有效替代段，且 `[作废-1]` 明说「未重跑（结论不受影响）」——没有把没重跑的说成重跑。
- 追加的 `V2-2-PACK` 是**真跑的新 pack**：其 `npm notice shasum: 65db8131…`、`integrity: sha512-zCr530…trrn5zrwiq7fw==`、`package size: 174.8 kB`、`total files: 25`、`README 9.8kB` 与我的独立实算及包内条目一一对应，不可能从旧包复制。
- `V2-9` 测试原文的 `duration_ms = 56271.5943`，我独立复跑为 `56453.2643`——两次不同实测，符合真跑特征。
- `V2-10` 的 5 条 git status 与 `V2-14` 的 6 条 git status 都与当时产物状态自洽（第 6 条是清单自身被改）。
- `V2-13` 记录「清单 23039 B / 360 行」而最终清单是 23715 B / 376 行，因为 V2-13 之后 §8.4 又补写了内容；属中间快照，建议标注时点（非阻断，见 §四.3）。

### 2.7 测试（独立复跑）

```
$env:TEAM_TEST_PYTHON=<随包 python>; cd plugin\dsh-agent-team; node --test test\*.test.js
ℹ tests 146   ℹ pass 146   ℹ fail 0   ℹ cancelled 0   ℹ skipped 0   ℹ todo 0
ℹ duration_ms 56453.2643   [exit code: 0]
```

`git diff --stat 480bdbb -- plugin/dsh-agent-team/test` 为空——无既有断言被改。

### 2.8 边界

| 检查 | 结果 |
|---|---|
| 未在仓库跑 build | `lib/client.js` mtime 仍 `2026-11-21 00:15:40.639`（PKG-001 时的构建时间），本次窗口内未变 |
| 未安装/未部署 | 宿主落地目录仍 **14 文件**，mtime `2026-11-20 09:16:37.137`；`package.json` / `pnpm-lock.yaml` / `cordis.patch.yml` / `desktop-storage.json` mtime 分别为 09:16:37 / 09:16:37 / 17:41:17 / 23:53:30，**均在本次窗口之前，未被写** |
| 未重启/未起 server | DSH Desktop 监听启动时间最晚 `2026-11-20 16:44:21`（43129 = 09:22:17、8080 = 16:44:21），窗口内无新增监听 |
| 已审包未被覆盖 | `r3-v052` 仍 174724 B / `D7016C06…71F8`；r2 仍 150043 B / `7BA63D57…7BC4`；旧 tgz 仍 68195 B / `7483E976…857C` |
| git status | 作者侧允许集合：`M README.md`、`M 清单`、`M 证据`、`M events/tasks`、`?? r3-v052b/`，**集合外 0 条**；无 `.npmignore`；`r3-v052` 相关 0 条改动 |
| 其它项目 | 未触碰 `workbench-p0` / `workbench-live-readonly` 等；`480bdbb` 由集成侧于 00:29:19 提交（早于本任务 00:29:23），本车道确实未 add/commit |

---

## 三、逐条核对表（本次 8 个必核点）

| # | 核对点 | 我的独立证据 | 判定 |
|---|---|---|---|
| 1 | 新包身份五项 + 25 条结构 | §2.1（5/5 MATCH、结构 0 违规） | **通过** |
| 2 | 解包 25/25 + 四个关键文件 | §2.2（25/25；三个指定文件 + README 均一致） | **通过** |
| 3 | 与 r3-v052 差集真的只有 README | §2.3（0/0/1/24） | **通过** |
| 4 | README 事实（0.5.1=0、17 个、版本一致性） | §2.4（全部成立） | **通过** |
| 5 | 清单四项订正 | §2.5（§7.1–§7.6 全部落实，事实源逐条实读复算） | **通过** |
| 6 | 证据诚信（历史未手改、作废标注、无假重跑） | §2.6（旧 28144 B 逐字节相同） | **通过** |
| 7 | 测试 146 pass / 0 fail | §2.7 | **通过** |
| 8 | 边界 | §2.8 | **通过** |

---

## 四、非阻断建议

1. **`V2-0 [作废-3]` 的交叉引用差一号**：写「已在本节 `V2-9` 用新采集的原文替代该摘写」，但这次重采的 git status 原文在 `V2-10`（`V2-9` 是测试）。建议把引用改为 `V2-10`。
2. **`V2-0 [作废-2]` 的正文被 PowerShell 引号截断成半句**（`该次用 node --input-type=module -e \` 后断行），虽然紧跟 `[作废-2 更正补记]` 补全了，建议在该行直接标「（文本被截断，见下方补记）」，避免读者把断行当成原文。
3. **`V2-13` 是中间快照**：它写「清单 23039 B / 360 行」，而最终清单是 23715 B / 376 行（V2-13 之后 §8.4 又补写）。建议注明「V2-13 为当时快照，终态另见交付 md 目录」或补一条终态。
4. **README 的修改尚未提交**（当前仍是 `M`）。tgz 是从工作树打包，安装不受影响；但合并时应与其它改动一起提交，避免工作树/仓库 README 与包内 README 版本观感不一致。
5. **`_unpacked-0.5.2b/` 解包副本留在 `artifacts/release/r3-v052b/` 内**：会给 `git status` 增加 25 个未跟踪文件。若不想入库，建议核验后清理或加入 `.gitignore`；若作为证据留档则保持不动（这不影响判据）。
6. **§7.2 可再点名 lock 的第四处引用**：同一路径在 `pnpm-lock.yaml` 里出现 `L12/L13`（importer）与 `L35`、`L82`（packages 两段）。现在只写了 L35–L36，若人工删条目重建 lock，建议把 L82 也列出以免漏改。
7. **§8.1 第 39 行计数的归属**：该行「15→17」是 v06/v07 就应更新的过期计数，与版本表述不是同一类；现有边界披露已说明，建议再补一句「与本任务版本订正同批处理」即可。

---

## 五、未核实项（明确未做，不据此推断）

1. **未安装/未点火**：宿主运行证据为零；包内命令结局归因依赖 live-only 的 `agent/inbox/claimed` 订阅，**订阅可达性 = unknown**（与清单 §7.6 一致，我未取得反证）。
2. **未实测新 `file:` 路径的 pnpm 解析**：只核对既有 lockfile 记录与旧包 integrity 相符；换路径后 pnpm 的实际解析结果未验证。
3. **未重打包/未跑仓库 build**：候选包字节只做「解包 + 哈希 + 差集」核验，未做同输入重打包一致性实测（tar 头 mtime 全为 1985-10-26，确定性迹象在，但未实测）。
4. **未核 GUI 视觉/能力展示**：属运行期，本任务不涉及。
5. **`480bdbb` 的提交者身份**：git 记录作者为 `wei`，提交时间 00:29:19 早于本任务创建（00:29:23）；只能据此判断该提交不属本车道本任务，无法进一步核实是谁执行。

---

## 六、边界声明

- 未修改 `src/**`、`lib/**`、`test/**`、`package.json`、`README.md`、账本 `tasks.json`/`events.jsonl` 或作者产物；写下的只有本报告、探针与证据三个复审文件。
- 未在仓库执行 `node scripts/build.mjs`、`npm pack`、`npm install`；未安装/卸载插件；未重启 DSH；未启动 server；未创建子代理。
- 解包仅写入 `%TEMP%\v07-pkg-002-review-lane3r\`；仓库内零解包写入。
- 宿主 profile 四文件仅 `readFileSync` 只读读取（未写）；git 仅 `log`/`status`/`diff`/`show`/`cat-file`/`hash-object` 等只读命令，未 `add`/`commit`/`clean`/`checkout`。
