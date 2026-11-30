# IDENTITY-001 第二轮独立复核与发布范围

**结论：READY_TO_PACKAGE（限 C 隔离 checkout 的身份提交范围）**  
复核范围是 D 源与 `C:\Users\Administrator\.codex\worktrees\p0-3-batch-accept\agent-team` 的 9 个身份文件修复；没有修改源码、提交或安装。这个结论不包括 D 共享根里的 UI/member-topology dirty 变更，也不代表真实 DSH 宿主验收。

## 四项返修复核

- 根 CLI `agent_team.py` 与模板 `templates/tracker/agent_team.py` 命令转义均输出字面 `.\\team.cmd`；两文件 SHA-256 一致（`BD89EF7D…`）。D 源与 C 副本九个身份文件逐一哈希完全一致。
- C 副本 `python -m unittest tests/test_agent_team.py`：15 tests，OK，1 skipped；身份 Node 测试 7/7 通过。D 源复跑同样为 Python 15/1 skipped、Node 7/7。
- Python tracker 在 C 副本以内存 `compile()` 通过；`py_compile` 尝试因只读 checkout 拒绝创建 `__pycache__`，没有改动工作树。D 源前轮已通过 py_compile；两份 tracker 当前 hash 相同。
- 身份模板明确 parallel 默认关闭、需 `parallel.allowed=true`、评审绑定当前 `submissionKey`、新提交使旧审查失效、批次事件/通知不可用时不承诺自动唤醒；身份 Node 测试覆盖这些模板约束。

## 包清单和范围

- C 隔离 checkout 的临时 `pnpm pack --dry-run`：exit 0、72 个文件、0 个 `__pycache__`/`.pyc`/`.pyo`。临时 build exit 0，生成的 lib bundle 与当前 C checkout `lib/client.js` 哈希一致。
- D 源 dry-run 为 73 文件、缓存为 0，但包含共享根 UI/member-topology dirty 代码。C checkout 的 git status 仅有 9 个身份协议文件，未包含那些 dirty UI diff；本次 READY_TO_PACKAGE 只覆盖 C checkout 清单。
- 包仍包含既有 P0-2 源码；该功能已有独立审核完成记录，真实跨工作区投递和宿主 sqlite/DSH 加载仍为 UNKNOWN。不得把 package dry-run 或定向测试描述成宿主验收。

## 账本审核

身份任务的当前 submission 已在返修后重新提交，status=`review`、`updated_at=2026-11-28T19:08:33`；新 summary 绑定 Python 15/15、Node 7/7、D/C manifest 73/72 的证据。本轮审核针对该新 submission，而非 18:36 的旧提交。独立审核结果已由 `team.cmd review-task` 登记为通过。

**命令摘要**：Python unittest（D/C 各 15，1 skip）；身份 Node（D/C 各 7/7）；C 内存 compile；C/D 九文件 SHA-256 比对全部 match；C 临时 pack（72/0 cache）；D 临时 pack（73/0 cache）；C 临时 build hash match；`git diff --check` 通过。