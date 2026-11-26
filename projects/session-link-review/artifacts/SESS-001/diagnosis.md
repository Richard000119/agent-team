# SESS-001 Windows 测试基线恢复

执行者：codex-baseline（普通 Codex 会话）；日期：2026-11-25 Asia/Shanghai。
提交独立 review；未自审、未提交 Git、未同步 .Codex/tasks/board.json。

## 结论和根因

本机 Windows 临时目录中的文件符号链接在目标被先删除后仍可由目录枚举看见，但 Python lexists/is_symlink 返回 False、Node lstat 返回 ENOENT，直接 unlink 也失败。递归清理因此留下 reparse point，最终父目录删除报 WinError145 / ENOTEMPTY。这是本机运行环境可重复的悬空链接清理行为，不将它泛化为所有 Windows 的行为。

原 Python 用例根目录含 outside/secret.txt 和指向它的 projects/demo/.agent-team.lock；原 JS 用例根目录含 outside.txt 和指向它的 projects/demo/artifacts/escape.txt。递归遍历删除目标先于链接时触发问题。失败后只读枚举确认残留的正是这两个 reparse point。原测试的逃逸断言均先通过，失败来自 cleanup。

两个最小复现完全不导入 tracker/plugin，不创建持久文件句柄：

- `probe-cleanup.py` / `probe-cleanup.log`：目标先删后，枚举可见链接，lexists/is_symlink False，shutil.rmtree 报 FileNotFoundError；tempfile 的错误处理最终表现为基线中的 WinError145。恢复目标后可显式 unlink 并严格清理。链接先删时 rmtree 成功。
- `probe-cleanup.mjs` / `probe-node-cleanup.log`：目标先删后 lstat ENOENT、recursive rm ENOTEMPTY；恢复目标并 unlink 链接后 rm 成功。链接先删时 rm 成功。

这证明无需生产逻辑或未释放的插件句柄即可重现，因而本次无需修改共享 src。未对 OS 过滤驱动或底层文件系统作进一步归因。

## 修复

- `tests/test_plugin_bridge.py`：所有成功创建的测试链接登记在专用列表；unittest LIFO cleanup 先严格 unlink 链接，再 TemporaryDirectory.cleanup。reports 链接在测试中显式删除后移出列表，避免重复删除。删除原有 symlink 创建失败 skip：能力缺失会明确失败。
- `plugin/dsh-agent-team/test/evidence-index.test.js`：symlink 创建后用 try/finally，先 unlink 再让 workspace 的递归 cleanup 执行。保留 invalid-path、symlink-escape、sha256=null 全部断言。删除原有创建失败时跳过子用例的分支。

不使用 ignore_cleanup_errors、清理重试、skip 或吞清理异常；显式 unlink 失败仍会使测试失败。完整改动见 `fix.diff`。

## 基线、命令及原始结果

HEAD：1610b52cf71ea4e7601a151d0cd2cea3e25f3aa0。
开始前已存在多项并发修改（model-dispatch、command-message、session-delivery 等），见 `git-status-before.txt`；未覆盖、还原或重复实现这些修改。结束采样见 `git-status-after.txt`。

运行时：

- Python：`C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe`，3.12.14。
- Node：`C:\nvm4w\nodejs\node.exe`，v24.13.0。

在仓库根设置 `$suitePython` 为上述 bundled Python 路径，然后执行：

```powershell
& $suitePython -X utf8 -m unittest discover -s tests -p test_plugin_bridge.py -v
& $suitePython -X utf8 -m unittest discover -s tests -v
& $suitePython -X utf8 projects/session-link-review/artifacts/SESS-001/probe-cleanup.py
node projects/session-link-review/artifacts/SESS-001/probe-cleanup.mjs
```

插件目录执行针对性测试：`node --test test/evidence-index.test.js`。

| 阶段 | 原始日志 | 结果 / exit |
|---|---|---|
| 修改前 Python 针对性 | python-baseline.log | 12 tests，1 cleanup error / 1 |
| 修改前 JS 针对性 | js-baseline.log | 7 tests，6 pass、1 cleanup fail / 1 |
| 修改后 Python 针对性 | python-targeted.log | 12 tests 全通过、无 skip / 0 |
| 修改后 JS 针对性 | js-targeted.log | 7 pass、0 fail、0 skipped / 0 |
| 修改后 Python 全量 | python-full.log | 37 tests 全通过、无 skip / 0 |
| 修改后 JS 全量 | js-full.log | 400 tests，398 pass、0 fail、2 skipped / 0 |

JS 全量不能直接用裸 node --test：guard 要求 runner 预先采集基线。本轮在插件目录使用以下完整调用，将日志先写系统 TEMP，runner 结束后才复制进本产物目录：

```powershell
$env:TEAM_TEST_PYTHON = $suitePython
$env:SUITE_RUN_ID = 'sess001-' + [guid]::NewGuid().ToString('N')
$suiteLog = Join-Path $env:TEMP ($env:SUITE_RUN_ID + '-full.log')
$includedTests = @('aaa-acceptance-v2-guard-baseline.test.js',
  'relation-store.test.js','legacy-adapters.test.js','project-identity.test.js',
  'acceptance-v2.test.js','acceptance-v2-guard.test.js','zzz-acceptance-v2-guard-final.test.js')
$extraTests = @(Get-ChildItem test -Filter *.test.js |
  Where-Object { $_.Name -notin $includedTests } |
  ForEach-Object { 'test/' + $_.Name })
node test/run-suite.mjs -- @extraTests *> $suiteLog
$suiteExit = $LASTEXITCODE
Copy-Item -LiteralPath $suiteLog -Destination ../../projects/session-link-review/artifacts/SESS-001/js-full.log
```

专用 runner 自带 7 个测试文件，其余全部顶层 *.test.js 作为 extra 加入，包含开始采样已存在的并发开发测试。没有排除 guard，没有更改 guard。

guard 通过：套件可归因变化 0、不可归因变化 23、落在套件可写范围内的变化 0。23 项包括本任务并行写出的 python-full.log，以及 SESS-002 的源码取证脚本、manifest 和 host-source 文件；完整逐项列表在 js-full.log。工作树不是静态快照，但没有将这些外部写入误报为测试故障，也不宣称整个工作区零变化。

JS 全量 2 个原有 skip：`p0-read reaches the real store and reports the registered binding` 需要 WORKBENCH_WORKSPACE_ID；`installed host smoke requires the plugin to be installed in the profile` 需要 DSH_PROFILE_DIR。均不属于本次修复的路径防护测试；本次没有设置真实宿主验收环境或执行真实模型请求。

`git diff --check -- tests/test_plugin_bridge.py plugin/dsh-agent-team/test/evidence-index.test.js` exit 0。
最终 SHA256：Python 测试 D8C27BC97ECFE53707A3F0FE7994BECE9B8C14B164C2789FC0065C6335BE9B6D；JS 测试 D1E8A8CC2124B82F5290C135AD90D248D4DF153F5693497830B77BEF5A0DA383。

## 交接和限制

SESS-001 已完成修复与回归，提交 review，等待独立 reviewer / Commander 核验后批准；本结果可用于解除 Windows cleanup 基线阻断，不能代替 SESS-002 宿主契约或 SESS-008 真实 DSH 验收。后续并发源码变化需要对应阶段回归，不把本次结果当作未来工作树证据。未安装、重启、推送、改宿主 archive 或调用业务模型。建议 reviewer 复跑针对性命令，并核对完整日志中的 guard 与两项宿主 skip。
