# V07-PKG-001 打包车道独立复审报告

- 任务：V07-PKG-001「打包 0.5.2 候选并核验（不安装）」
- 车道 / 复审：engineering / `V07-PKG-001-reviewer-lane3r`
- 结论：**APPROVE（无阻断项；非阻断建议 9 条，其中 2 条属「安装前必须修正/补齐」的清单措辞与范围项）**
- 基线：git `5e98ba8`（V07-CMD-002 复审 APPROVE 后）；前序 `81e4d13`（V07-CMD-001 APPROVE）
- 复审时点：2026-11-21 00:18–00:35 (+08:00)
- 方式：只读审计。未改 `src/`、`lib/`、`test/`、`package.json`、账本或作者产物；**未在仓库运行 `scripts/build.mjs` 或 `npm pack`**（构建一致性改为内存重算 + `%TEMP%` 副本比对）；未安装/部署/重启/起 server；解包只写入 `%TEMP%`；git 只用只读命令（`log` / `status` / `diff` / `hash-object` / `rev-parse` / `diff --no-index`）；未创建子代理。读取宿主 `profiles\web\pnpm-lock.yaml` 等文件为只读核对（见 §2.7）。
- 复审产物：
  - 探针：`projects/workbench-v07/artifacts/v07-pkg-001-review-probe.mjs`（只读，自实现 tar 解析，11 组自检）
  - 原始输出：`projects/workbench-v07/artifacts/v07-pkg-001-review-utf8.txt`（探针全文 + 身份/清单/git/宿主/测试原始输出与 `[exit code]`）
  - 本报告：`projects/workbench-v07/reports/v07-pkg-001-review.md`

---

## 一、结论

**APPROVE。** 判定清单中的 REJECT 条件逐项均未出现：

| REJECT 条件 | 复核结果 |
|---|---|
| 包内容与实际不符 | **未出现**：包内 25 个文件与源树 `plugin/dsh-agent-team` **25/25 逐文件 sha256 一致**（含大小），无多无少 |
| 排除项违规 | **未出现**：`test/`、`node_modules/`、`projects/`、`reports/`、`artifacts/`、`*.mjs`、`__pycache__/`、`*.pyc`、`*.tgz` 逐项命中 **0**，合计 0 |
| 版本不一致 | **未出现**：包内与源树的 `package.json`、`src/index.js` 版本字面量均为 `0.5.2`；相对 `5e98ba8` **只有 2 个文件、2 行**（各 1 行版本字面量） |
| prepack 被隐式触发 | **未出现**：命令原文含 `--ignore-scripts`；`lib/client.js` mtime（00:15:40.639）早于打包（00:16:21.106），且其 blob 仍等于 `5e98ba8` 的 `446d169c…`，字节与 `93764DFF…5622C` 一致 |
| 安装判据写成看 version | **未出现**：§7.2 明确禁止用 `version` 或宿主 application 状态作判据；唯一判据是逐文件 sha256 25/25（§7.1） |
| 范围越界 | **未出现**：`git status` 仅 `M package.json`、`M src/index.js` + v07 目录（账本 2 个 M、新增 artifacts）；未碰其它项目、未改 test |

唯一需要指正的是**安装前清单里 pnpm-lock 的示例路径写错**（把 r2 路径当成 lockfile 记录路径）与**回退范围只写了插件目录**。二者都不改变候选包字节、版本与范围，按规则属非阻断；但它们是「安装前必须满足的条件」的一部分，建议在真正安装前先把清单订正（见 §四.1、§四.2）。

---

## 二、独立复算证据（命令原文 / 输出摘录 / 时点）

> 全部原始输出见 `artifacts/v07-pkg-001-review-utf8.txt`；探针 cwd = 仓库根，node v24.17.0，Windows PowerShell 5.1。

### 2.1 候选包身份：五项全部 MATCH（复算时点 2026-11-21 00:19–00:21）

```
Get-Item  …\r3-v052\dsh-agent-team-0.5.2.tgz   → size=174724  mtime=2026-11-21 00:16:21.106
Get-FileHash -Algorithm SHA256                 → D7016C067F7EF0BE0F54510E4DBECE52CB2F3D24417134F8D4A5923939A371F8
Get-FileHash -Algorithm SHA1                   → 07145AC95DAA908A4A0DC6A12DCA14B5473513ED
node crypto sha1 digest('base64')              → BxRayV2qkIpKDcahLcoUtUc1E+0=
node crypto sha512 digest('base64')            → sha512-frRgsDjAb50AmxcNg6pb6opMWxBmR3gjLQSSN+tc35P6KWOg4C2M3PhN5QEbJGQkiFqGFSWS5vlALU8ZR7e08A==
```

| 项 | 作者清单 | 我的独立实算 | 判定 |
|---|---|---|---|
| size | 174724 B | 174724 B | MATCH |
| sha256 | `D7016C06…A371F8` | `D7016C06…A371F8` | MATCH |
| sha1 | `07145AC9…3513ED` | `07145AC9…3513ED` | MATCH |
| shasum（sha1 base64） | `BxRayV2qkIpKDcahLcoUtUc1E+0=` | 同 | MATCH |
| integrity（sha512 base64） | `sha512-frRgsD…R7e08A==` | 同 | MATCH |
| 条目数 | 25 | 25（GNU tar 25；探针自解析 25） | MATCH |

### 2.2 条目结构：25 条、全在 `package/`、无重复/绝对路径/`..`

```
tar -tzf <tgz>            → 25 行，全部 package/ 前缀
@(tar -tzf <tgz>).Count   → 25
```

探针自实现 tar 解析（不经 GNU tar）独立得到同样 25 条，并额外核验：

- 前缀：25/25 以 `package/` 开头（违规 0）
- 唯一性：去重后 25，重复 0
- 路径：无盘符/绝对路径 0、反斜杠 0、`..`/`.` 段 0、空段 0
- 类型：25/25 为普通文件（无 symlink、无目录条目）
- tar 头校验和：25/25 有效（坏头 0），尾部 1 个零块

条目尺寸与 `npm notice Tarball Contents` 逐条一致（如 `lib/client.js` 196651、`src/client.js` 196545、`src/index.js` 19838、`src/p0-store.py` 48497）；25 项尺寸合计 615710 B ≈ npm 报的 `unpacked size: 615.7 kB`。

### 2.3 逐文件比对的独立性

解包目录：`C:\Users\ADMINI~1\AppData\Local\Temp\v07-pkg-001-review-lane3r\unpack\package`（**%TEMP% 内，仓库零写入**；探针用自解析出的条目字节写盘，不复用作者的 `_unpacked-0.5.2`）。

```
合计: 包内文件 25 个；一致 25 个；不一致/缺失 0 个 -> 25/25
```

指定文件均「在包内 + 与工作树 sha256 一致 + 尺寸一致」：

| 文件 | sha256 | 判定 |
|---|---|---|
| `src/command-outcome.js` | `A9CDC6714441CD81A2F7220FD5E54C501F3580BE93AC5A8663B36EDB9BCFFA7B` | OK |
| `src/evidence-index.js` | `F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A` | OK |
| `lib/client.js` | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` | OK |
| `src/index.js` | `B90D92B26CAB192A2D933AAD444664EC50B64DCBC6F00532469C91A174DA140C` | OK |
| `package.json` | `99AAE380AADA8D8F2FE7FFC791A984D26E0F0593CFB7261C99F2EAD03F987F71` | OK |

### 2.4 排除项逐项计数（违规 0）

| 排除项 | 包内命中 | 源树同类文件数（证明检查非空转） |
|---|---|---|
| `test/` | 0 | 35 |
| `node_modules/` | 0 | 0 |
| `projects/` | 0 | 0 |
| `reports/` | 0 | 0 |
| `artifacts/` | 0 | 0 |
| `*.mjs` | 0 | 1（`scripts/build.mjs`） |
| `__pycache__/` | 0 | 2 |
| `*.pyc` | 0 | 2 |
| `*.tgz` | 0 | 9 |
| **合计** | **0** | — |

结构性保证也独立复算：`package.json` 的 `files` 白名单展开（`src/*.js`、`src/*.py`、`lib/client.js`、`cordis.patch.yml`、`README.md`、`LICENSE` + 必带的 `package.json`）= **25 个**，与实际入包集合**完全相同**（差集为 0）；`scripts/build.mjs` 不在白名单，故未入包。`node_modules/`、`projects/`、`reports/`、`artifacts/` 在本源树同类计数为 0，这 4 条规则本次不可能被触发——命中 0 只能由白名单结构性保证，不应读作「实测拦住了它们」。

### 2.5 版本号与改动面

```
git diff --numstat 5e98ba8 -- plugin/dsh-agent-team
1  1  plugin/dsh-agent-team/package.json
1  1  plugin/dsh-agent-team/src/index.js

git diff 5e98ba8 -- plugin/dsh-agent-team   → 仅两处 hunk：
-  "version": "0.5.1",          +  "version": "0.5.2",
-  const version='0.5.1'        +  const version='0.5.2'
```

- 包内 `package.json` version = `0.5.2`；包内 `src/index.js` `const version='0.5.2'`；源树同值。
- `src/index.js` = 19838 B，**CR 0 / LF 281**（LF 未变）；`git diff --stat 5e98ba8 -- test` 为空（既有断言零改动）。
- 与 r2 的 `src/index.js` 行级差（`git diff --no-index --numstat`）= **86 增 / 5 删 = 91 行差异**，其中 0.5.x 相关只有 `const version` 一行（另一条是 `capabilities` 增加 `'command-outcome'`，属 r2 之后已提交的 v07 代码）。作者「91 行里只有 1 行是版本字面量」的说法**成立**。
- `package.json` 与 r2 的差 = 1 增 / 1 删，即仅版本行。

### 2.6 prepack 未触发：三条独立证据

```
Get-Item lib/client.js  → 2026-11-21 00:15:40.639  196651
tgz                     → 2026-11-21 00:16:21.106  174724

git hash-object plugin/dsh-agent-team/lib/client.js  → 446d169c420fdb6f695bdf0eb67cb95024ac3d63
git rev-parse 5e98ba8:plugin/dsh-agent-team/lib/client.js → 446d169c420fdb6f695bdf0eb67cb95024ac3d63
```

1. 作者证据 `S4-PACK` 的命令原文明确含 `--ignore-scripts`（`npm.cmd pack --ignore-scripts --pack-destination …`，exit 0）。
2. `lib/client.js` 的 mtime 为 **00:15:40.639**，早于打包 00:16:21.106；`prepack` 若在打包瞬间执行过 `scripts/build.mjs`，`writeFile` 必然把 mtime 推到 00:16:2x。**mtime 直接排除打包时重写**。
3. 该文件 git blob 与已 APPROVE 的 `5e98ba8` 完全相同（`446d169c…`），且工作树无 `M`；sha256 仍为 CMD-002 复审确认的 `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C`（196651 B）。

补充：即使 prepack 真的被执行过，`build.mjs` 变换幂等（§2.7 已证），字节也不会变——所以本条的实际风险为零；mtime + blob 只是把「未触发」也证到了。

### 2.7 构建可重建：内存重算逐字节一致（**未运行仓库 build**）

按 `scripts/build.mjs` 原文的同一变换（`window.__ModuleLoader__.load({...` + `source.replace('export function buildClient','function buildClient')` + `\nreturn buildClient(require('react'))\n}})\n`）在内存重算：

```
src/client.js          sha256=0BBB662B…D73D29  bytes=196545
recomputed expected    sha256=93764DFF…5622C   bytes=196651
disk lib/client.js     sha256=93764DFF…5622C   bytes=196651
package lib/client.js  sha256=93764DFF…5622C   bytes=196651
byte-identical(expected, disk lib/client.js)    = true
byte-identical(expected, package lib/client.js) = true
```

`node --check` 对 `%TEMP%` 解包副本 18 个 `.js`：**pass=18 / fail=0**（覆盖 `src/*.js` 17 + `lib/client.js` 1）。

### 2.8 与 r2 候选的差集（自己解析两份包）

```
r2: size=150043  sha256=7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4  mtime=2026-11-20 16:03:45
    条目数 23
0.5.2: 条目数 25
[新增] 2: src/command-outcome.js, src/evidence-index.js
[删除] 0
[修改] 6: package.json, src/index.js, src/client.js, lib/client.js, src/management.js, src/overview.js
[未变] 17
校验: 2+0+6+17 = 25
```

`tar -tzf r2 | Select-String 'command-outcome|evidence-index'` → **无输出**，即 r2 确实不含这两个文件；且 r2 的 size/sha256/条目数与任务给定的 150043 / `7BA63D57…7BC4` / 23 完全一致，**未被覆盖**。

### 2.9 全量测试（独立复跑，非引用作者输出）

```
$env:TEAM_TEST_PYTHON=<随包 python>; cd plugin\dsh-agent-team; node --test test\*.test.js
ℹ tests 146   ℹ pass 146   ℹ fail 0   ℹ cancelled 0   ℹ skipped 0   ℹ todo 0
ℹ duration_ms 53428.9461   [exit code: 0]
```

与 CMD-002 复核基线一致（137 + 新增 9 = 146）。`git diff 5e98ba8 -- plugin/dsh-agent-team/test` 为空，**没有既有断言被改**；`src/index.js` 的唯一改动是版本字面量，不影响任何测试输入。

### 2.10 边界复核（只读）

| 检查 | 结果 |
|---|---|
| 未安装 | 宿主 `…\profiles\web\node_modules\dsh-agent-team` 仍为 **14 文件**，mtime `2026-11-20 09:16:37.137`（远早于 00:14–00:19 执行窗口）；profile `package.json` / `pnpm-lock.yaml` mtime 同为该时刻 |
| 未重启 DSH / 未起 server | 全部监听端口中属主为 `DSH Desktop` 的是 `43129`/`9230`（pid 345128，started 2026-11-20 09:22:17）、`43127`（pid 351316，09:22:13）、`3999`（pid 591124，16:44:11）、`8080`（pid 593852，16:44:21）；**没有一条是在 00:14–00:19 窗口内启动的**，即无新起 server、无重启 |
| 未碰其它项目 | `git status --porcelain` 仅 `M plugin/…/package.json`、`M plugin/…/src/index.js`、`M projects/workbench-v07/{events.jsonl,tasks.json}` + v07 新增 artifacts；`*.tgz` 无改动（r2 未被覆盖） |
| 未在仓库跑 build/pack（复审侧） | 本复审未执行 `build.mjs` / `npm pack`；`lib/client.js` 内容与 blob 在审计前后一致 |

---

## 三、逐条核对表（任务 10 个必核点）

| # | 核对点 | 我的独立证据 | 判定 |
|---|---|---|---|
| 1 | 候选包身份（size/sha256/sha1/shasum/integrity）+ 25 条 / 全在 `package/` / 无重复 / 无绝对路径 / 无 `..` | §2.1、§2.2；五项 MATCH，结构 0 违规 | **通过** |
| 2 | 解包到 `%TEMP%` 与源树逐文件 sha256 = 25/25；三个关键文件在包内且一致 | §2.3 | **通过** |
| 3 | 排除项逐项计数 9 类，违规 0 | §2.4（0/0/0/0/0/0/0/0/0，合计 0） | **通过** |
| 4 | `package.json` 与 `src/index.js` 均 0.5.2；改动只有这两处；`git diff 5e98ba8` 只有两个文件的版本行 | §2.5 | **通过** |
| 5 | prepack 未触发；`lib/client.js` 仍为 `93764DFF…`；打包前后未变；证据里命令原文含 `--ignore-scripts` | §2.6（命令原文 + mtime + git blob 三证） | **通过** |
| 6 | 按 `build.mjs` 变换内存重算与包内 `lib/client.js` 逐字节一致 | §2.7（byte-identical = true，两侧都比） | **通过** |
| 7 | r2 不含 `command-outcome.js` / `evidence-index.js`；r2 结论不能沿用；是否该写进安装前条件 | §2.8；**提醒成立**（23 vs 25，差集新增恰为这两个文件）。**应当**写入安装前条件（现仅在 §5 事实段），见 §四.4 | **通过（附非阻断）** |
| 8 | 独立全量测试仍 146 pass / 0 fail；无既有断言被改 | §2.9 | **通过** |
| 9 | 安装前条件清单是否站得住（判据只能是逐文件 sha256；覆盖同路径旧 tgz 与 pnpm-lock 旧 integrity 冲突；备份与按字节回退；未点火、订阅可达性 unknown） | 判据正确、unknown 正确；**但存在 2 处需订正/补齐**（§四.1、§四.2） | **通过（附非阻断 + 安装前必改）** |
| 10 | 未安装/部署/重启/起 server；未碰其它项目；`git status` 只有预期 2 文件 + v07 | §2.10 | **通过** |

---

## 四、非阻断建议

### 4.1【安装前必须修正】§7.3 的「pnpm-lock 记录路径」举例是错的

清单写：「不要把 0.5.2 覆盖写到任何已被 lockfile 记录的旧 tgz 路径（例如 r2 的 `…/r2-readme-repack/dsh-agent-team-0.5.1.tgz`）：pnpm-lock 里**该路径**对应的 integrity 是旧包的 sha512」。

只读实读宿主 `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web\pnpm-lock.yaml`：

```
L35: dsh-agent-team@file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz:
       resolution: {integrity: sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==, tarball: file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz}
       version: 0.5.1
```

- lockfile 记录的路径是 **`plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`**（68195 B / sha256 `7483E976…857C` / 14 文件，其 sha512 base64 **正好等于** `sha512-Q6dKF7…`，我已独立实算）。
- **r2 路径不在任何 lockfile 里**（`projects/workbench-p0/...` 只是候选 repack，从未被记录/安装）。所以「例如 r2 的 …」这一举例与事实不符，且与清单 §7.4 自己写的「当前已安装包 68195 B / `7483E976…` / 14 文件」互相矛盾。
- 规范句本身（「不要覆盖任何已被 lockfile 记录的旧 tgz 路径」+「必须用新路径」）是对的，**例子要改为** `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`，并附上面这条 `integrity` 串与 source 路径。否则安装者按字面理解，可能误以为只有 r2 路径危险。

### 4.2【安装前必须补齐】备份/回退范围只有插件目录，缺 profile 依赖清单与安装登记

§7.4/§7.6 只要求备份「宿主当前的插件安装目录与当前已安装包」、回退「把落地目录还原为备份字节」。但走宿主 pnpm 路径安装时，`…\profiles\web\package.json` 的 `specifier/version`、`pnpm-lock.yaml` 的 `resolution.integrity/tarball`、以及安装登记（`desktop-storage.json` 的 `dsh.plugin-manager.install-registry` 片段）都会被改写；**只还原 `node_modules\dsh-agent-team` 不是完整回退**，依赖仍指向候选 tgz。建议补：安装前同时快照并记录上述三个文件的 sha256，回退时一并还原并复核（可用本仓库 `projects/workbench-live-readonly/artifacts/LIVE-003-boundary-and-authorization.md` §A-1/§A-6 的既有结论作为依据）。

### 4.3【建议补充】重启语义与「落地后重启再验一次」

若安装器返回 `restart-required`，重启会中断全部现有 DSH 会话（含本项目 Agent 会话），这是安装前必须告知使用者的成本；同时模块缓存可能让「装完立刻验」通过而运行期仍旧，建议在 §7.5 增加「重启后再对落地目录做一次 25/25 复核」。

### 4.4【建议补充】把「r2 结论不得沿用」写成安装前条件

§5 已正确给出事实（r2 23 文件、不含两个新模块），但 §7 的安装前条目没有这一句。建议在 §7.1 追加：**判据只以本清单 §3 的 25 文件为基准；r2 的 23 文件核验结论不可沿用**（r2 早于 v06/v07 合入）。

### 4.5【建议】`README.md` 仍写 v0.5.1，且随包发布

探针扫描包内文本文件，0.5.x 提及共 4 行，其中两行是旧的：

```
README.md:21: ## 发布说明（候选包 v0.5.1）
README.md:34: 包名 `dsh-agent-team`，版本 `0.5.1`（与 `src/index.js` 中的 `version='0.5.1'` 一致）。…
```

第 34 行现在已不成立（`src/index.js` 是 0.5.2）。这不属任务要求同步的两个文件，且清单 §8 声称「未改 README」为真；但候选包自带的 README 会误导版本，建议在下一步（或明确标注为「后续清理」，不在本任务扩范围）修正。若坚持只改两处，请在清单里显式记一句「README 的 0.5.1 文本未同步」。

### 4.6【建议】证据文件的小瑕疵

- `S1-HASH-AFTER-BUMP` 出现两次：第一次那段其实是误粘贴的 `git diff` 输出，无实际 hash；第二次才是真实输出。建议删掉重复/误粘段，或标注「首段作废」。
- `S2b-RECOMPUTE` 有一次 `[exit code: 1]`（探针未落盘），随后重跑成功；建议在首条失败记录后标注「已废弃，以下为重跑」。
- 清单 §8 的 git status 摘写为 `?? projects/workbench-v07/artifacts/`，而证据 `S13` 实际是两条独立条目（`?? …/V07-PKG-001-utf8.txt`、`?? …/release/`）。属摘写，不影响结论，但「证据原文 vs 清单转述」应逐字对齐。

### 4.7【建议】§4 排除项说明可更精确

`node_modules/`、`projects/`、`reports/`、`artifacts/` 在源树同类计数本就为 0，本次命中 0 是**白名单结构性保证**而非「实测拦住」。清单已提到 `files` 白名单，建议明确区分「实测触发过的排除项（`test/`、`*.mjs`、`__pycache__/`、`*.pyc`、`*.tgz`）」与「结构性保证（其余 4 项）」。

### 4.8【建议】记录包的可重复性事实

25 条 tar 头 mtime 全为 `1985-10-26`（npm 固定的确定性时间戳），说明同输入可产出同字节包；建议在清单里记一句，便于后续「重打包应与本 sha256 一致」的比对。

### 4.9【建议】边界张力留一条显式裁定

清单已如实披露「任务第 1 步要求同步 `src/index.js` 版本 vs 硬性边界禁止改 `src/**`」，处理（仅改版本字面量 + 显式披露）是恰当的。建议在项目决策记录里留一行裁定，避免后续复审再次就此反复。

---

## 五、未核实项（明确未做，不据此推断）

1. **未安装、未点火**：没有真实宿主运行证据；包内命令结局归因依赖 `agent/inbox/claimed` 的 live-only 订阅，**订阅可达性 = unknown**（与作者 §7.7 一致，我未取得反证）。
2. **未实测 `pnpm install` 新路径解析**：只读到既有 lockfile 记录与旧包 integrity 相符；换用新 `file:` 后的实际解析结果未验证。
3. **未重打包**：禁止在仓库 `pack`，因此「同输入重打包字节一致」只由 tar 确定性 + 白名单推导，未实测。
4. **未运行仓库 `scripts/build.mjs`**：构建一致性来自内存重算（两侧都比对），不依赖脚本执行路径。
5. **未核实 GUI 视觉/能力展示**：属运行期，本任务不涉及。
6. 证据中 `npm notice` 仅作者一次打包；我未用 npm 自身再打一次包（会写产物）。
7. 宿主其它常驻里监听（nginx `:80/:443`、cloudflared、`svchost` 系列等）虽非本次产生、启动时间均早于执行窗口，但其归属不在本任务范围，未深查。

---

## 六、边界声明

- 未修改 `src/**`、`lib/**`、`test/**`、`package.json`、`scripts/build.mjs`、`cordis.patch.yml`、`README.md`、账本 `tasks.json`/`events.jsonl`、作者的任何产物。
- 未在仓库执行 `node scripts/build.mjs`、`npm pack`、`npm install`；未安装/卸载插件；未重启 DSH；未启动 server；未创建子代理。
- 解包仅写入 `%TEMP%\v07-pkg-001-review-lane3r\`（unpack 与 r2 两份副本），仓库内零解包写入。
- git 仅只读命令；未 `add`/`commit`/`clean`/`checkout`。
- 新增的复审文件只有三处：`artifacts/v07-pkg-001-review-probe.mjs`、`artifacts/v07-pkg-001-review-utf8.txt`、`reports/v07-pkg-001-review.md`。
