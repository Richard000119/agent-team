# Commander 本轮复核证据

日期：2026-11-25，Asia/Shanghai。范围：复核与安排，不含功能实现、部署、重启、远端推送或真实模型探针。

## 当前工作树与安装文件

HEAD：1610b52。源码 package.json 与已安装 package.json 均为 0.5.7。
只读比较路径：`%APPDATA%/dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team`。

| 文件 | 工作树 SHA256 | 已安装 SHA256 |
|---|---|---|
| src/index.js | C71D65FF7E2F05010539001624E39FF5C44C62107D1E7F6192349C54D2AE87A5 | 44532BD466F237F1FB4C755EF68392D8AF92F1CF88147AA1EAE4CEE180BCAA7C |
| src/model-dispatch-api.js | E86C6C1E9B7A7CBD934C5A6212E66B45C0857662F0C4CF1CA362BC68B9534504 | 097D3A248D9EAEBE5D25FAA672EA4C9D938382C37DBA22DAD8023803668C1BA5 |
| src/org-model.js | 640B9A028E29DF93FE41E835BD1765D19596DBD1148D4E4029850BCF0C8D041D | 同工作树 |
| lib/client.js | 54E7120A3DD1FEA2730B9C2E782551A0EF9BC11C6CDAC4ADDF053F00BBC9E8AC | 同工作树 |

文件一致不能证明当前运行进程已加载。版本号相同不能证明修复已部署。

## 本轮真实测试

使用 DSH bundled Python，未使用系统 python alias。

1. 插件目录：`TEAM_TEST_PYTHON=<bundled Python> node --test --test-reporter=dot test/*.test.js`，exit 1。输出唯一失败为 evidence-index 的“绝对路径、父级越界与符号链接逃逸判 invalid-path”，错误 `ENOTEMPTY: directory not empty, rmdir .../dsh-evidence-iODsFV/projects/demo/artifacts`。dot reporter 未给出总数，不引用历史报告数字代替本轮结果。
2. 根目录：`<bundled Python> -X utf8 -m unittest discover -s tests -v`，37 tests，errors=1，exit 1。`test_reports_and_lock_symlink_escape` 在 TemporaryDirectory.cleanup → shutil.rmtree → os.rmdir 时抛 `WinError 145`，临时目标 `.../tmpsu0mr584/projects/demo`。
3. 独立复跑 `-m unittest discover -s tests -p test_plugin_bridge.py -v`，12 tests，errors=1，同一用例在 cleanup 阶段出现相同 WinError 145。

裁定：当前不能宣称测试全绿；以上为清理阶段错误，暂不裁定生产业务逻辑缺陷。修复清理/句柄问题后需重新跑相关测试及发布所需套件。

补充留档复跑：`node --test test/evidence-index.test.js` 为 7 tests、pass 6、fail 1，同一 ENOTEMPTY；输出见 `artifacts/js-evidence-index.log`。Python 全量再次运行 37 tests、errors=1，同一 cleanup 错误，原始输出见 `artifacts/python-regression.log`。两个错误可独立重现，无需依赖全量并行运行。

## 证据冲突

P4-011-d3-real-dispatch.md 写 D-3 一次调用已使用，P4-013-minimax-followup.md 又写额度完整。后者 signal 形状复现明确是本地模拟，并非直接执行宿主原函数，无法单靠该实验重新授予额度或证明供应商未调用。统一保留：真实模型闭环未成立；次数和计费未知项须另做核账，不自动重试。

## 执行身份

本轮使用 Codex collaboration 子 Agent。`/root/workspace_review` 为独立审查任务标识；它不是 DSH session ID，也不能作为 DSH 普通会话通信已实现的证据。

## 结束前发现并发变更

本轮结束前 `git status` 新出现 `src/model-dispatch-api.js`、`test/model-dispatch-signal.test.js` 的修改，以及 timeout-abort 测试、mutation-dispatch-cancel-check 和两个 Python 修改脚本。本轮三个执行身份均未进行这些源码修改，故不纳入本轮交付，也未还原。以上测试、哈希和 HEAD 均为采样时证据；不把它们视为覆盖后续并发修改后的最终工作树。后续 SESS-001 应先固定实际基线再运行。
