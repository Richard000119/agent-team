# V06-EVID-001 独立复审报告

- 任务：V06-EVID-001「产物证据索引后端与测试」
- 复审员标签：`V06-EVID-001-reviewer-lane3r`（独立复审，未参与实现）
- 复审时点：2026-11-20 18:25–18:40（Asia/Shanghai）
- 基线提交：`f2114db`（本次改动前快照）
- 结论：**APPROVE**（无「可复现的实质错误」；6 条非阻断建议、若干未核实项见后文）

> 只读声明：本次复审未修改 `src/`、`test/`、`lib/`、账本或作者产物；git 仅使用 `diff/status/log/show/ls-tree`，未执行 add/commit/clean/checkout；未安装/重启宿主；未触碰 `projects/workbench-live-readonly`。所有新增文件仅为复审产物（本报告、探针、原始输出）。

---

## 1. 复核方法

| 手段 | 说明 |
| --- | --- |
| 真实代码加载 | 用 `node:module registerHooks` 加载真实 `src/index.js`（Schema 用既有 `test/p0-support/schema-stub.js`，与作者测试同一手法），并把 `src/evidence-index.js` 的 `node:fs/promises` 换成本地插桩包装：记录每次 `readFile`、把全部写类调用（writeFile/mkdir/rename/utimes/open/rm/chmod/truncate/copyFile/cp）记录并抛错 |
| 构造用例实测 | 自建临时工作区与项目，覆盖绝对路径、盘符相对、UNC、设备路径、`..`、realpath 越界、文件/目录符号链接、悬空链接、链接环、目录、空串、NUL、重复、大小写差异、8 MiB 边界、超大文件 |
| 真实路由 | 直接调用真实 `POST /api/agent-team` handler，记录真实 HTTP 状态码与响应体，共 17 个契约用例；调用前后对工作区与外部目录做全量树快照（路径/size/mtime/sha256） |
| 哈希交叉验证 | 模块 `sha256` 与 Node `createHash`、Windows `Get-FileHash`（CNG）、Python `hashlib` 三方交叉 |
| 测试复跑 | 自己运行 `node --test test\evidence-index.test.js` 与全量 `node --test test\*.test.js`（`TEAM_TEST_PYTHON` 指向随包 Python） |
| 只读/未构建佐证 | `git diff --name-status f2114db`、`git status`、`lib/client.js` 等 mtime、用户目录下是否存在已安装副本、宿主主进程启动时间 |

产物：
- 探针脚本：`projects/workbench-v06/artifacts/v06-evid-001-review-probe.mjs`
- 原始输出（UTF-8，无 BOM，69 091 字节）：`projects/workbench-v06/artifacts/v06-evid-001-review-utf8.txt`
- 本报告：`projects/workbench-v06/reports/v06-evid-001-review.md`

---

## 2. 逐条核对表

| # | 核查点 | 结论 | 独立证据 |
| --- | --- | --- | --- |
| 1 | 改动范围严格 3 文件 | **通过** | `git diff --name-status f2114db -- plugin/dsh-agent-team` 仅 `M src/index.js`；未跟踪仅 `src/evidence-index.js`、`test/evidence-index.test.js`；5 个敏感文件零 diff |
| 2 | 路径安全（绝对/盘符相对/UNC/`..`/realpath 越界/符号链接逃逸）且不读取内容 | **通过** | 31 个路径用例全部符合预期；readFile 插桩记录中越界文件、超大文件、悬空链接命中数为 0 |
| 3 | 大文件策略（>8 MiB 跳过哈希、size 照实、8 MiB 仍计算） | **通过** | 8 388 609 字节 → `too-large`/`sha256=null`/`size=8388609`/有 mtime；恰好 8 388 608 字节 → `ok` 且哈希与 Python hashlib 一致 |
| 4 | 只读性（模块与路由无写操作、失败路径不改状态） | **通过** | 写类 fs 调用拦截计数 0；产物 mtime/字节前后一致；17 个路由请求（含全部失败路径）前后工作区 15 项树快照完全一致 |
| 5 | 路由契约与实现一致 | **通过** | 17 个用例真实状态码：400/403/404/500 全部与文档表一致（详见 §6） |
| 6 | 测试真实有效、104 数字、既有断言未改 | **通过** | 专项 7/7 exit 0；全量 104/104 exit 0；`git diff f2114db -- test` 为空；新增文件唯一 |
| 7 | 边界与盲点是否记录 | **基本通过** | 目录/空串/非串/NUL/大小写差异均实测；重复条目、硬链接、TOCTOU 细节见 §8/§10 |
| 8 | 未跑 build、未装插件、未重启宿主 | **佐证充分（非绝对证明）** | 5 个敏感文件 mtime 全部早于 18:19；`lib/client.js` 15:40:04；用户目录下无 `dsh-agent-team` 安装副本；宿主主进程 09:22:13 启动 |

---

## 3. 范围核对（第 1 条）

时点：2026-11-20 18:34。

```
$ git --no-pager diff --name-status f2114db -- plugin/dsh-agent-team
M	plugin/dsh-agent-team/src/index.js

$ git status --short -- plugin/dsh-agent-team
 M plugin/dsh-agent-team/src/index.js
?? plugin/dsh-agent-team/src/evidence-index.js
?? plugin/dsh-agent-team/test/evidence-index.test.js
```

- `src/index.js` 的 diff 为 **+14 / -0**（1 行 import + 13 行 evidence 分支），基线 200 行 → 现在 214 行（`git show f2114db:.../index.js` 实测 200 行；当前 214 行）。
- `lib/client.js`、`package.json`、`scripts/build.mjs`、`src/client.js`、`cordis.patch.yml` **零 diff**（`git diff` 未列出即与基线逐字节一致）。
- 敏感文件 mtime 全部早于作者开工时间 18:19：`lib/client.js` 15:40:04、`src/client.js` 15:38:57、`package.json` 15:58:22、`scripts/build.mjs` 2026-11-19 15:14:40、`cordis.patch.yml` 2026-11-19 15:14:26；作者文件 `src/index.js` 18:19:08、`src/evidence-index.js` 18:19:04、`test/evidence-index.test.js` 18:22:49。
- 工作区里 `projects/workbench-live-readonly` 的改动是另一会话的在跑工作，本次复审未读写其中任何文件（`git status` 中相关条目不属本车道）。

结论：范围严格限于 3 个文件，未越界。

---

## 4. 路径安全实测（第 2 条）

探针把 `src/evidence-index.js` 的 `node:fs/promises` 换成插桩包装，真实执行 `buildEvidenceIndex`。本机符号链接能力可用（`fileLinks=true, dirLinks=true, ledgerLink=true`，**0 个用例被跳过**）。

31 个声明的实测结果（`status / reason`）：

```
absolute-outside-file        invalid-path absolute-path
drive-relative-C:foo         invalid-path absolute-path      <- C:foo 盘符相对
absolute-backslash           invalid-path absolute-path      <- C:\Windows\win.ini
absolute-forward-slash-drive invalid-path absolute-path
unc                          invalid-path absolute-path      <- \\server\share\x
device-path                  invalid-path absolute-path      <- \\?\C:\Windows\win.ini
rooted-posix                 invalid-path absolute-path      <- /etc/passwd
drive-relative-subpath       invalid-path absolute-path      <- C:artifacts/alpha.md
parent-backslash             invalid-path parent-traversal   <- ..\..\x
parent-slash                 invalid-path parent-traversal   <- ../outside/secret.txt
parent-midpath               invalid-path parent-traversal   <- artifacts/../../outside/secret.txt
parent-trailing              invalid-path parent-traversal   <- artifacts/..
empty-string                 invalid-path empty-path
whitespace                   invalid-path empty-path
non-string-number            invalid-path not-a-string
non-string-null              invalid-path not-a-string
nul-byte                     invalid-path nul-byte
directory                    invalid-path not-a-regular-file
directory-trailing-slash     invalid-path not-a-regular-file
dot-directory                invalid-path not-a-regular-file  <- "."
symlink-escape               invalid-path symlink-escape       <- 项目内链接指向项目外文件
dangling-symlink-escape      invalid-path symlink-escape       <- 悬空链接指向项目外
symlink-inside-allowed       ok                               <- 项目内链接指向项目内文件（文档声明允许）
oversize                     too-large    size-over-limit
exact-8MiB                   ok
normal                       ok
duplicate                    ok
windows-case-drift           ok                               <- ARTIFACTS/ALPHA.MD
missing                      missing      not-found
dot-segment                  ok                               <- artifacts/./alpha.md
double-slash                 ok                               <- artifacts//alpha.md
```

补充实测（`projects` 之外的目录/文件均**未被读取**）：

```
readFile 记录（路径用例阶段）: 7 条
  ...\artifacts\alpha.md  ×6（普通/重复/大小写/dot/双斜杠/项目内链接目标）
  ...\artifacts\edge.bin  ×1（恰好 8 MiB，正常哈希）
越界文件命中: []
悬空链接读取尝试: 0
项目外 secret 的 sha256 未出现在任何结果中: true
```

- 越界文件、超大文件、悬空链接的目标**没有被读取**（readFile 插桩为零命中）；所有非法声明返回 `size=null / mtime=null / sha256=null`。
- 项目内目录联接（junction）指向项目外：`artifacts/outdir/leak.txt` → `invalid-path / symlink-escape`。
- 链接环：`loopA -> loopB -> loopA` → `invalid-path / symlink-loop`，不哈希（补测 B7）。

---

## 5. 大文件策略（第 3 条）

| 用例 | 实测结果 |
| --- | --- |
| 8 MiB + 1 字节（8 388 609） | `too-large`，`reason=size-over-limit`，`size=8388609`（照实），`mtime` 存在，`sha256=null` |
| 恰好 8 MiB（8 388 608，全零） | `ok`，`size=8388608`，`sha256=2daeb1f3…3053e74` |
| 8 MiB 全零的独立哈希 | Python `hashlib` = `2daeb1f36095b44b318410b3f4e8b5d989dcc7bb023d1426c492dab0a3053e74`（一致） |

- 超大文件的路径**不在** readFile 记录中 → 确实没有为超限文件读取内容或计算哈希。
- 代码另有「stat 后 read 再检查一次长度」的保护（`src/evidence-index.js` 第 177-180 行），本次未构造真实竞态，仅代码核实。

---

## 6. 只读性（第 4 条）

| 证据 | 结果 |
| --- | --- |
| 写类 fs 调用拦截（writeFile/mkdir/rename/utimes/unlink/rm/chmod/truncate/open/copyFile/cp） | **0 次**（超限即抛错，未触发） |
| 产物 stat 前后（alpha/beta/big/edge） | `size`、`mtimeMs`、`sha256` 四项前后完全一致（原始输出 §readOnly） |
| 路由请求前后工作区树快照 | 15 项（文件/目录/链接）完全一致；外部目录同样一致 |
| 失败路径是否改状态 | 17 个请求包含 400/403/404/500 全部失败路径，快照仍一致；evidence 分支在 `calls++` 之前 return，不占 bridge 限流，不经 `runBridge`，无 Python 进程 |
| 静态检查 | `src/evidence-index.js` 内无任何写类调用（grep 无 writeFile/mkdir/rename/utimes/unlink/rm/chmod/open/truncate/copyFile/cp）；路由分支仅 `resolveWorkspace` + `readEvidenceIndex` |

现有测试的只读断言（产物 mtime/字节前后一致）也独立复跑通过。

---

## 7. 路由契约实测（第 5 条）

真实 `src/index.js` handler，真实临时工作区。**17/17 与文档一致**：

| 用例 | 实测状态 | 响应要点 |
| --- | --- | --- |
| tracker + 正常项目 | 200 | `ok:true`、`workspaceId/slug` 回显、`summary` 正确、哈希与手工一致、`partial`/`no-declared-artifacts` 正确 |
| 项目存在但 `tasks:[]` | 200 | `total=0`、`coverage=null` |
| slug `../escape` | 400 | `slug 仅允许字母、数字、下划线和连字符…` |
| slug `demo/` | 400 | 同上 |
| slug 51 字符（超 pattern 48） | 400 | 同上 |
| slug 201 字符（超 text 200） | 400 | `slug不能为空，且不能超过 200 字符` |
| 缺 slug | 400 | 同上 |
| slug 非字符串（42） | 400 | 同上 |
| 缺 workspaceId | 400 | `workspaceId不能为空…` |
| 未注册工作区 | 403 | `未知工作区` |
| 已注册非 tracker 工作区 | 403 | `产物证据索引仅支持团队工作区` |
| 项目不存在 | 404 | `项目不存在：nope` |
| 缺 `tasks.json` | 404 | `项目缺少 tasks.json` |
| `tasks.json` 非法 JSON | 500 | `任务账本不是有效 JSON` |
| `tasks` 非数组 | 500 | `任务账本格式错误：需要 tasks 数组` |
| 项目目录为指向 projects 外的目录联接 | 403 | `项目目录不在工作区 projects 目录内` |
| `tasks.json` 为指向项目外的符号链接 | 403 | `任务账本解析到项目目录之外` |
| GET /api/agent-team（回归） | 200 | `ok:true`、`version=0.5.1`、capabilities 原样 |

> 说明：与作者一致，这是「真实 handler + test-only Schema stub」，不是真实宿主进程内 HTTP（插件未安装）。真实宿主侧的 exact-route 授权属既有 host 测试覆盖范围，本次未装插件。

---

## 8. 测试独立复跑与「104」（第 6 条）

时点：2026-11-20 18:30–18:31，cwd `plugin\dsh-agent-team`。

```
$ node --test test\evidence-index.test.js
✔ 7 个用例全 PASS
ℹ tests 7 / pass 7 / fail 0 / skipped 0
EXIT_CODE=0

$ $env:TEAM_TEST_PYTHON = "C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
$ node --test test\*.test.js
ℹ tests 104 / pass 104 / fail 0 / skipped 0
ℹ duration_ms 36257.3
EXIT_CODE=0
```

- **104 = 97（既有）+ 7（新增）**；我实测全绿，作者报告的 7/104 数字真实，无造假。
- 既有断言未改：`git diff f2114db -- plugin/dsh-agent-team/test` **输出为空**（既无 M 也无 A/D）；唯一变化是未跟踪的新文件 `test/evidence-index.test.js`；其余测试文件 mtime 均早于 18:19。
- 基线说明复核：清空 `TEAM_TEST_PYTHON` 后单跑 `test/host.test.js` 得到 **5 tests / 4 pass / 1 fail**，失败正是 `installed host registers route and snapshots real workspace through bridge`（bridge Python 为空）。这与作者「基线唯一失败来自该环境变量」的解释一致；`f2114db` 时点的 97/96/1 因禁止 checkout 未整包重跑，仅做算术与环境复现。
- 测试有效性抽查：断言用 `node:crypto` 独立计算哈希（不是调用被测函数自证）；越界符号链接子用例在本机**真实执行**（无 skip 诊断）；8 MiB 边界用稀疏 `truncate` 构造，断言 `sha256=null` 与边界值仍哈希。

---

## 9. 边界与盲点（第 7 条）

| 场景 | 实测/结论 | 是否已记录 |
| --- | --- | --- |
| 声明指向目录 | `invalid-path / not-a-regular-file`，不读取 | 是（实现文档 §2） |
| 空字符串 / 全空白 / 非字符串 / NUL | `invalid-path` 且 reason 明确 | 是（§2 第 1 条） |
| 重复条目 | `artifacts/alpha.md` 两次 → 两条都 `ok`，`summary.total` 计 2 条（按声明逐条计数，不去重） | **未明写**（非阻断建议③） |
| Windows 大小写差异 | `ARTIFACTS/ALPHA.MD` 解析到同一文件 → `ok`，哈希一致 | 部分（§2 只写了包含判断大小写不敏感） |
| 项目内符号链接指向项目内文件 | 允许，按最终目标哈希 | 是（§2 边界说明） |
| 悬空符号链接指向项目外 | `symlink-escape`，不读取 | 是（§2 第 4 条） |
| 链接环 ELOOP | `invalid-path / symlink-loop` | 代码有分支，文档未单列（补测通过） |
| `projects/` 内兄弟项目符号链接别名 | `readEvidenceIndex` **接受**，以别名 slug 返回目标项目账本（`{"alias":{"ok":true,"slug":"aliasin","firstTaskId":"SIBLING"}}`）。仍在 `projects` 内、非越界，但与实现文档「防止链接别名到其它项目」的表述不符 | **文档表述过强**（非阻断建议①） |
| 项目外文件的硬链接放进项目 | `ok` 且哈希等于项目外内容（`889184f3…`）——硬链接不是路径越界，但内容来自项目外 | **未记录**（非阻断建议④） |
| TOCTOU（realpath/stat 与 read 之间被替换） | 代码只在读后复查长度；`size/mtime` 可能来自 stat 时点而 `sha256` 来自 read 时点 | 部分（§7.3 只写「不做原子快照」，未写字段可能不同时点） |
| tasks.json 并发改写 | 只读打开，不与 CLI 写锁互斥（文档承认） | 是（§7.4） |

---

## 10. 未跑 build / 未安装 / 未重启（第 8 条）

| 证据 | 结果 |
| --- | --- |
| 构建产物 `lib/client.js` mtime | **2026-11-20 15:40:04**（远早于作者 18:19 的改动），若跑过 `scripts/build.mjs` 该文件必然更新 |
| `src/client.js` / `package.json` / `scripts/build.mjs` / `cordis.patch.yml` | git 零 diff，mtime 均为 15:38 / 15:58 / 11-19 15:14 / 11-19 15:14 |
| 用户目录下已安装副本 | 递归（深度 4）搜索 `dsh-agent-team` 目录：**不存在**；安装动作会创建副本 |
| 宿主进程 | 主进程 PID 351316 启动于 09:22:13（改前），复审时仍在运行；作者会话与账本状态在改后持续存在 |
| 既有构建一致性测试 | 全量中 `delivered bundle is exactly generated from workspace source` 通过，说明 `lib/client.js` 与未改动的 `src/client.js` 仍一致 |

结论：作者「未跑 build、未装插件、未重启宿主」与现有文件状态一致；但「未重启」本质是负命题，无法从文件状态给出绝对证明（见 §12）。

---

## 11. 结论与判定

- 未发现可复现的实质错误：**没有错误的哈希**（6 个真实产物三方交叉一致；8 MiB 边界与 +1 字节均正确）、**没有错误的越界放行**（绝对/盘符相对/UNC/设备/`..`/realpath/符号链接/悬空链接全部按预期拒绝且未读取内容）、**没有实际写操作**（写类调用 0 次，产物与树快照不变）、**测试数字真实**（7/7、104/104 独立复现）、**范围未越界**（严格 3 文件）。
- 因此判定 **APPROVE**。以下均为非阻断建议，不影响验收。

---

## 12. 非阻断建议（可选优化 / 文档修正）

1. **实现文档 §2 第 62 行表述过强**：原文称 `readEvidenceIndex` 的直接子目录校验可「防止链接别名到其它项目」；实测 `projects/aliasin -> projects/realproj`（兄弟项目联接）会被接受并以别名 slug 返回目标账本。仍在授权 `projects` 内，不构成越界，但建议改述为「只阻止指向 `projects` 之外的别名」，或补 `samePath(projectReal, resolve(projectsReal, slug))` 以实现严格 slug 身份。
2. **行数小差异**：文档三处写 `test/evidence-index.test.js` 274 行，实际 277 行（node 统计，文件以 LF 结尾）；`src/evidence-index.js` 396 行、`src/index.js` 200→214 行均正确。
3. **重复声明语义未写明**：同一声明重复出现会得到多条 `ok` 并重复计入 `summary.total`。建议在文档写明「按声明逐条计数、不去重」，或按需去重。
4. **硬链接未纳入防护说明**：项目内硬链接指向项目外文件时按普通项目内文件哈希（实测哈希等于外部内容）。属 OS 语义而非路径越界，建议在限制清单中注明「硬链接按目标文件内容处理」。
5. **TOCTOU 字段级说明**：§7.3 已承认竞态，但未说明「stat 与 read 之间被替换时 `size/mtime` 可能来自旧文件而 `sha256` 来自新文件」；建议补一句，避免证据消费方误以为四元组同源。
6. **evidence 路由绕过 `calls` 并发限流**：该分支在 `calls++` 前 return；大量并发请求可同时对多个 ≤8 MiB 文件做哈希。只读、无写风险，属可选加固点。
7. **`ELOOP` 分支无自动化测试**：本次补测证明行为正确；若要固化，可加一条链接环用例（作者文档只列了 EACCES 未覆盖）。

---

## 13. 未核实项（明确声明）

1. **EACCES/EPERM `unreadable` 分支**：以当前高权限账户未能稳定构造「stat 成功、readFile 拒绝」的真实场景，未自动化验证（作者已在 §7.1 声明未覆盖）。
2. **真实宿主进程内 HTTP**：插件未安装，路由用 test-only Schema stub 加载真实 handler 验证；真实宿主 exact-route 授权未在本任务复测。
3. **`f2114db` 基线整包测试**：禁止 checkout，未重跑 97/96/1；仅复现了 `host.test.js` 在空 `TEAM_TEST_PYTHON` 下的 1 个失败，与作者解释一致。
4. **「未重启宿主」的绝对证明**：只能给出 mtime / git / 无安装副本 / 主进程启动时间等佐证。
5. **TOCTOU 竞态复现**：只做了代码核实与文档核对，未构造真实并发替换。
6. **Windows ACL / 杀软对读取的影响**：未测试。

---

## 14. 复现命令

```powershell
# 1) 范围
git --no-pager diff --name-status f2114db -- plugin/dsh-agent-team
git status --short -- plugin/dsh-agent-team

# 2) 独立探针（只读；写类 fs 调用会被拦截并计数）
node projects\workbench-v06\artifacts\v06-evid-001-review-probe.mjs

# 3) 测试
cd plugin\dsh-agent-team
$env:TEAM_TEST_PYTHON="$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
node --test test\evidence-index.test.js
node --test test\*.test.js

# 4) 哈希交叉
Get-FileHash projects\workbench-v06\artifacts\V06-EVID-001-implementation.md -Algorithm SHA256
```

快速检索原始输出：

```powershell
Select-String -Path projects\workbench-v06\artifacts\v06-evid-001-review-utf8.txt -Pattern '"result"|"failures"|===== SECTION B|alias|hardlink|loopA'
```
