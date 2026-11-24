# P2-001 · 阶段二基线快照与旧账本零变化校验工具

- 任务：P2-001（团队任务 t1，attempt 1）
- 项目：`projects/workbench-v10`
- 执行时间：2026-11-23 17:49 ~ 17:5x (+08:00)
- 结论：**通过**。实测 12 个项目 / 48 个账本文件，工具连续执行两次 `diffCount = 0`；快照中 48 条 sha256 已用独立工具（PowerShell `Get-FileHash`）逐条复核，0 处不一致。
- 硬边界遵循：未安装、未打包替换、未重启宿主、未启动真实 Agent、未投递任何 `agent_team.py` 指令、未修改任何 `project.json/tasks.json/goal.md/events.jsonl`。

---

## 1. 产出清单

| 文件 | 作用 |
| --- | --- |
| `projects/workbench-v10/tools/ledger-hash.mjs` | 校验工具（Node ESM，仅用 `node:` 内置模块，无第三方依赖，不需要安装） |
| `projects/workbench-v10/reports/baseline-hashes.txt` | 基线快照（权威基线）：48 条文件级 sha256/字节数/mtime + 231 条 events 行级 sha256 + 末尾机器可读 JSON 段 |
| `projects/workbench-v10/reports/baseline-diff-run1-vs-run2.txt` | 第 1、2 次快照对比结果：`diffCount = 0` |
| `projects/workbench-v10/reports/baseline-diff-run2-vs-run3.txt` | 第 2、3 次快照对比结果：`diffCount = 0` |
| `projects/workbench-v10/artifacts/P2-001-baseline.md` | 本报告 |

## 2. 校验范围（精确界定）

- 根目录：`projects/<slug>/`，其中 `<slug>` = `projects/` 下所有**目录**（运行时实测 12 个）。
- 每项目逐个（共 4 个）文件：
  - `project.json`、`tasks.json`、`goal.md`、`events.jsonl`
- 逐文件记录：`sha256`（全文件字节流）、`bytes`（字节长度）、`mtime`（原始 `mtimeNs`、换算的 `mtimeTicks`（100 ns 精度）、`mtimeIso`）、相对工作区根 POSIX 路径。
- 额外第二道证据：`events.jsonl` 逐行 sha256（231 行），用于把“整文件哈希变了”细化为“新增 N 行 / 既有行变更 M 行”。整文件哈希在追加一行时必然变化，行级哈希可证明**既有事件未被改写**。
- 差异分类（`compare` 输出）：`content-changed`（sha256 变）、`mtime-changed`（字节与 sha256 相同但 mtime 变，即被原样重写）、`file-added`、`file-removed`、`file-reappeared`，以及项目级的 `projectsAdded` / `projectsRemoved` 与 events 行级 `added/changed`。`diffCount = 文件级差异数 + events 行级变更数`。

### 2.1 实测数据（不是估计值）

实测来源：`baseline-hashes.txt` 头部 `# 实测:` 行与 `PER-PROJECT TOTALS` 段，与 `ledger-hash.mjs` 输出一致。

| 指标 | 实测值 |
| --- | --- |
| 项目数 | **12** |
| 账本文件数 | **48**（12 × 4；`ok=48`，`missing=0`） |
| 合计字节 | **485 956** |
| events.jsonl 行数 | **231** |
| 运行态锁文件 | `projects/.agent-team.lock`（exists=true，bytes=1）；项目级 `.agent-team.lock` 12 个（仅记录存在性/字节数，不比对内容） |

逐项目实测（files/bytes）：

```
team-smoke            files=4 bytes=4369
todo-api              files=4 bytes=3725
workbench-acceptance  files=4 bytes=1758
workbench-install-052 files=4 bytes=23657
workbench-live-readonly files=4 bytes=74404
workbench-p0          files=4 bytes=117550
workbench-upgrade     files=4 bytes=24027
workbench-v06         files=4 bytes=82080
workbench-v07         files=4 bytes=72151
workbench-v08         files=4 bytes=54574
workbench-v09         files=4 bytes=18567
workbench-v10         files=4 bytes=9094
```

对照：`tasks.json` 中 P2-002 的验收文字写的是“当前 12 个：team-smoke、todo-api、workbench-p0、workbench-upgrade、workbench-v06…v10 等，以实际磁盘为准”。磁盘实测 12 个，其中 `workbench-acceptance`、`workbench-install-052`、`workbench-live-readonly` 三个不在该文字举例名单内，举例名单本身不全；**以本报告实测清单为准**（P2-002 反填时必须逐目录枚举，不能照抄举例名单）。

## 3. 命令（在仓库根 `D:\技术研发部\agent-team` 下执行）

```bat
:: 1) 采集基线快照（默认写入 projects/workbench-v10/reports/baseline-hashes.txt）
node projects\workbench-v10\tools\ledger-hash.mjs snapshot --label baseline

:: 2) 再采一次（任意输出路径/标签），与基线对比，输出差异数
node projects\workbench-v10\tools\ledger-hash.mjs snapshot --out <另一路径> --label run-B
node projects\workbench-v10\tools\ledger-hash.mjs compare --before projects\workbench-v10\reports\baseline-hashes.txt --after <另一路径> --out <diff 路径>

:: 3) 工具自检（临时目录复刻账本结构，验证可重复性与篡改可检出性）
node projects\workbench-v10\tools\ledger-hash.mjs self-test

:: 4) 防误用自检（输出路径白名单）
node projects\workbench-v10\tools\ledger-hash.mjs self-check
```

退出码：`snapshot` 0=成功 / 2=自检失败；`compare` 0=零差异 / 1=有差异 / 2=用法或参数错误；`self-test` 0=全部通过。

### 3.1 实测运行记录

```
node ...ledger-hash.mjs self-test
[ledger-hash] self-test: pass=11 fail=0
  PASS self-test: 项目数=2
  PASS self-test: 文件数=8
  PASS self-test: 不收录 __pycache__/artifacts
  PASS self-test: 连续两次快照 diffCount=0
  PASS self-test: 字节变化被检出为 content-changed
  PASS self-test: 新增项目被检出（1 个有内容的文件 + 3 个 missing 记录）
  PASS self-test: events 追加行被检出且既有行不变
  PASS self-test: 字节相同但 mtime 变化被单独归类
  PASS self-test: 快照序列化可无损解析
  PASS self-test: 输出写白名单（允许 reports/，拒绝项目根与 artifacts/）
  PASS self-test: .agent-team.lock 不参与差异比对

node ...ledger-hash.mjs self-check    → self-check OK (out=projects/workbench-v10/reports/baseline-hashes.txt)

node ...ledger-hash.mjs snapshot --label baseline  → projects=12 files=48 (ok=48 missing=0) bytes=485956 eventLines=231
node ...ledger-hash.mjs snapshot --label run-B     → projects=12 files=48 (ok=48 missing=0) bytes=485956 eventLines=231
node ...ledger-hash.mjs compare --before <run-A> --after <run-B>  → diffCount = 0 ({})  RESULT: ZERO-CHANGE
node ...ledger-hash.mjs snapshot --label run-C     → 同上 12/48/485956/231
node ...ledger-hash.mjs compare --before <run-B> --after <run-C>  → diffCount = 0 ({})  RESULT: ZERO-CHANGE
```

两次对比结果文件已随附（`baseline-diff-run1-vs-run2.txt`、`baseline-diff-run2-vs-run3.txt`），内容均为：

```
# 差异数 diffCount = 0
# 分类: {}
# events 行: before=231 after=231 新增=0 变更=0
# RESULT: ZERO-CHANGE
(无文件级差异)
```

> 说明（诚实性）：本轮执行期间**没有其他进程写账本**——Team 运行态在 `.agent-teams/workbench-v10-phase2/`，P2-001 未调用 `agent_team.py`，因此三次快照间隔内账本未作为副作用被写入。基线记录的 `projects/workbench-v10/tasks.json`、`events.jsonl` 的 mtime 为 `2026-11-23T09:45:02Z`（即 P2-001~P2-006 被 `add-task` 创建的瞬间），此后未被改动。后续 P2-002 完成后必须重跑 `snapshot` + `compare`，那时的“零变化”才是对迁移过程的真正证据。

## 4. 独立性复核（不复用工具自身结论）

用 PowerShell `Get-FileHash -Algorithm SHA256` 对快照中 48 条记录逐条重算：

```
snapshot-lines=48  checked=48  mismatches=0
```

即：快照里的 sha256、字节数与磁盘当前状态一致，不是抄写或臆造。

## 5. “脚本绝不写入被校验文件”的证据

1. **读路径**：账本文件只用 `fs.openSync(abs,'r')`（只读）+ `fs.readFileSync` + `fs.statSync` 访问；工具内不存在针对账本路径的写 API 调用。
2. **写路径唯一**：`writeAtomically()` 只作用于 `--out` 指向的输出文件；`self-check` 对输出路径做白名单校验（只允许 `projects/<project>/reports/` 下、且文件名不得为 `project.json/tasks.json/goal.md/events.jsonl`、不得是项目根目录或 `artifacts/`）。
3. **`self-test` 的写操作全部发生在 `os.tmpdir()` 下的临时工作区**（`ledger-hash-selftest-*`），脚本结束即 `rmSync` 清理，不触碰真实 `projects/`。
4. **实证**：三次 `snapshot` 之间 `compare` 结果为 0，且独立 `Get-FileHash` 复核一致——若工具曾写账本，第二次与第三次快照必然出现 `content-changed`/`mtime-changed`。

## 6. 未能覆盖的边界（必须知道）

| # | 边界 | 原因 / 影响 | 建议 |
| --- | --- | --- | --- |
| B1 | `.agent-team.lock` 只记录存在性与字节数，不比对内容 | 锁文件被 `msvcrt.locking` 打开时文件指针/锁状态属运行态，且内容恒为单字节 `"0"`，不承载业务数据 | 若需要，单独对锁文件做存在性断言；不要纳入零变化结论 |
| B2 | `decisions.json` 不在 4 个校验文件内 | P2-001 验收明确限定 4 个文件；`decisions.json` 是 CLI `create-project` 写入的空壳（`{"decisions": []}`），由 P2-004 判定为孤儿存储 | P2-002/P2-004 若触碰，应另建快照清单；至少验证其 sha256 未变 |
| B3 | `artifacts/**`、`reports/**`、`inputs/**`、`tools/**`、`baseline-plugin/**`、`qa-fixtures/**` 不校验 | 这些是产物/夹具目录，本阶段会持续新增文件（含本报告自身），纳入会造成必然差异 | 不要把“工具/报告写入”当成账本破坏；账本破坏只由 4 个文件判定 |
| B4 | `**/__pycache__/**` 不校验、也不递归扫描子目录 | 扫描只遍历 `projects/<slug>/` 的直接子项；`workbench-p0/qa-fixtures/**` 下的 `agent_team.py` 等副本不属于任何项目的账本 | 若未来有项目把账本放进子目录，需要扩展 `findLedgerFiles()` 并重采基线 |
| B5 | 新建项目目录会发生 `file-added` 差异 | 若后续有人 `create-project`，`diffCount > 0` 属预期；报告中用 `projectsAdded` 区分 | 差异不为 0 时先看 `projectsAdded/projectsRemoved`，再看 `@file:content-changed` |
| B6 | mtime 依赖文件系统精度 | Windows NTFS 为 100 ns（实测 `mtimeNs` 末位非零），FAT/网络盘可能降到 2 s，`mtime-changed` 判定会变粗 | 跨盘/网络盘使用时以 `sha256` 为准，`mtime` 仅作辅助 |
| B7 | `events.jsonl` 整文件哈希对“追加一行”必然变化 | 因此零变化结论需要 `compare` 的行级统计补充证明“既有 231 行未被改写” | 汇报时必须同时给出文件级 `diffCount` 与行级 `added/changed` |
| B8 | CLI 写入使用 `atomic_json` 的 `os.replace`（临时文件 + 原子替换） | 若快照恰好跨在 replace 前后，可能读到旧或新文件，但不会读到半个文件 | 并发时连续两次快照一致才采信；或用 `.agent-team.lock` 互斥（本工具刻意不取锁以免干扰 CLI） |
| B9 | 不校验宿主/插件产物 | `plugin/dsh-agent-team/**`、已装 bundle、`p0.sqlite3`、`dispatch.sqlite3` 不在本任务范围 | 由 P2-004/P2-006 单独取证 |
| B10 | `attempts`/团队运行态（`.agent-teams/**`）不校验 | 属 DSH 运行时状态，会持续变动 | 由团队状态工具管理，不做零变化断言 |

## 7. 给下游（P2-002 起）的使用约定

1. 迁移前：`node projects\workbench-v10\tools\ledger-hash.mjs snapshot --out projects\workbench-v10\reports\p2-002-before.txt --label p2-002-before`
2. 迁移后：同上 `--label p2-002-after`
3. 判定：`compare --before ... --after ...`，**必须** `diffCount = 0` 且 `RESULT: ZERO-CHANGE`；任何非 0 结果都必须逐条在报告中解释并附差异文件。
4. 报告里引用数字时粘贴工具 stdout 的 `projects=… files=… bytes=… eventLines=…`，不要手写估计值。