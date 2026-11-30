# 当前共享根只读审计：AUDIT-CURRENT-001

**审计时间**：2026-11-28（Asia/Shanghai）  
**范围**：`D:\技术研发部\agent-team` 当前共享根；未创建 worktree，未修改产品文件、版本、安装目录或候选包。  
**结论：REPAIR_FIRST**

## 1. 当前变更范围与状态

审计时 HEAD 为 `6e0f3e9 chore(batch-traceability): 记录 BT-P0-2 第 2 轮修整后的账本状态`，分支为 `codex/p0-2-batch-dispatch`。工作树包含 22 个已修改文件及多组未跟踪产物，主要范围为：

- 身份协议：`src/identity-prompts.js`、CLI `agent_team.py`、模板 tracker/prompt、`protocols/agent-rules.md` 与 `protocols/task-status.md`，以及对应测试。
- 既有 UI / 成员拓扑：`src/client.js`、`dispatch-form.js`、`org-binding-form.js`、`role-binding-form.js`、`session-picker.js`、新增 `member-topology.js` 及 `lib/client.js`。
- 批次 P0-2：`batch-store.js`、`batch-service.js`、`batch-api.js` 已在 HEAD；P0-2 任务账本当前为 `completed` 且独立审核 `approved=true`，但真实跨工作区宿主投递和 `node:sqlite` 可用性仍按既有报告为 UNKNOWN。
- 项目 `role-flow-implementation` 中 `IDENTITY-001` 仍为 `in_progress`，没有完成摘要或独立审核；`BACKEND-001` / `RUNTIME-001` 为 pending。不能把身份改动称为已交付审核版本。

## 2. 可阻断问题

### P0 — CLI 身份提示词产生错误的 Windows 命令文本

`tests/test_agent_team.py` 定向运行结果为 **15 个测试、1 个失败**：`test_prompts_use_launcher_and_reviewer_does_not_start`。失败断言找不到 `.\\team.cmd`。根因是 Python f-string 中写成单反斜杠 `.` + `\\t` 组合，`	` 被解释为制表符；`agent_team.py` 与 `plugin/dsh-agent-team/templates/tracker/agent_team.py` 都受影响。直接调用也能观察到命令文本被破坏（PowerShell 可视输出不可靠，测试对字符串的断言已确认）。

**返修**：在两个 Python 文件所有提示词命令中使用能产生字面 `.` + `\\` 的转义（例如源码字符串写 `.\\\\team.cmd`），重新运行 `tests/test_agent_team.py`，并新增/保留字节级断言确认输出包含 `.\\team.cmd` 且不含制表符。模板与根文件必须同改。

### P0 — 身份交付尚未达到发布门禁

`projects/role-flow-implementation/tasks.json` 中 `IDENTITY-001` 状态仍为 `in_progress`，`artifacts` 为空，`review` 为空。当前身份实现没有项目账本上的完成提交和独立审核；不能在此状态下安装或宣称收口。修复命令文本后，需由实现者提交 artifact，再由独立 reviewer 依据验收标准审查并登记通过。

## 3. 安装/打包前应修复的 P1

### P1 — dry-run 包含不应发布的 Python 字节码

在临时副本执行 `pnpm pack --dry-run`（未写共享根）退出 0，但 tarball contents 包含：

`templates/tracker/__pycache__/agent_team.cpython-312.pyc`

包的 `files` 白名单包含整个 `templates`，当前没有 `.npmignore`。该 pyc 是本地运行时生成物，不应进入候选包，也可能与模板源码不一致。

**返修**：删除/不跟踪该缓存，并在包规则中排除 `**/__pycache__/**` 与 `*.py[cod]`；再次 dry-run 确认内容清单不含缓存。

### P1 — 模板身份文档没有完全跟上运行时协议

`src/identity-prompts.js` 已包含 `parallel.allowed=true`、默认不派生子会话、`submissionKey` 绑定、批次事件与后台不自动唤醒等新口径；`templates/prompts/identity-descriptors.md` 是包内新工作区使用的文档，但目前只保留较高层原则，未明确写出默认不派生子会话和提交版本键绑定。模板标题声明修改身份边界时应同步检查；继续使用会让新启用工作区看到旧的并行/审核细节。

**返修**：补齐模板中默认并行关闭/显式 `parallel.allowed=true`、审核绑定当前 `submissionKey`、提交者不得自审、批次事件不可用时不自动唤醒等条款，并做模板/运行时协议定向回归。

## 4. 已验证但不应误报为宿主验收

- 身份、成员拓扑、UI/派发/绑定/会话选择定向回归：**75/75 通过**。
- P0-2 batch store/service/API 与 parity 定向回归：**29/29 通过**。
- 临时副本 `scripts/build.mjs` 成功；由当前 `src` 生成的临时 `lib/client.js` SHA-256 与当前 `lib/client.js` 相同（`FF550D5DCECEAD37481F7F975D7F0107E2D697C7B70C86C0E80DA6728942880B`）。这证明 bundle 可重现，不证明宿主加载成功。
- `pnpm pack --dry-run` 在临时副本成功，包内容包含所有 `src/*.js`、`lib/client.js`、模板和文档；因此它会同时带入当前身份、UI/成员拓扑与 P0-2 源码，当前无法按单一已审核提交归属。打包前须冻结 intended scope/hash。
- 既有 P0-2 独审报告记录干净 worktree 完整套件 **1012 tests / 998 pass / 13 fail / 1 skipped，newFailures=[]**，并明确真实宿主投递为 UNKNOWN；这不是本次 75/29 定向测试的替代品。
- 当前工作树 `git diff --check` 报告了 `projects/batch-traceability/tasks.json` 和 `events.jsonl` 的 CRLF/trailing-whitespace 变更；这些是账本格式噪声，不作为功能通过证据，发布前应保持审计产物与源码变更边界清晰。

## 5. 实际命令日志（摘要）

```text
git status --short; git branch --show-current; git log -1 --oneline
git status: 22 modified paths plus untracked artifacts
branch: codex/p0-2-batch-dispatch
HEAD: 6e0f3e9 chore(batch-traceability): 记录 BT-P0-2 第 2 轮修整后的账本状态

node --test identity/UI/member-topology/workspace/binding/dispatch/session tests
=> 75 pass, 0 fail

node --test batch-store.test.js batch-service.test.js batch-api.test.js batch-contract-parity.test.js
=> 29 pass, 0 fail

python -m unittest tests/test_agent_team.py
=> 15 tests, 1 failure: test_prompts_use_launcher_and_reviewer_does_not_start

node --check [targeted changed JS files]
=> node_syntax=pass
python ast.parse(agent_team.py, templates/tracker/agent_team.py)
=> python_ast=pass

pnpm pack --dry-run (temporary copy; no shared-root write)
=> exit 0; package dsh-agent-team@0.7.0-rc.53
=> includes templates/tracker/__pycache__/agent_team.cpython-312.pyc

temporary scripts/build.mjs (temporary copy)
=> exit 0; generated lib hash equals current lib hash FF550D5D...
```

## 6. 决策

当前不具备安装条件。先修复两个 P0：CLI/template 提示词转义回归、IDENTITY-001 完成并独立审核；随后处理 pyc 包污染与模板协议同步两个 P1。修复后重新进行同一组定向测试、临时构建、dry-run 内容检查，并再次核对 intended scope/hash。当前报告不执行安装、不宣称真实 DSH 宿主验收，也不改变任何产品文件。