# 0.7.0 发布记录（2026-11-29）

| 项 | 值 |
| --- | --- |
| 分支 | `main`（`codex/p1-board-index` 快进合并，73 个提交） |
| 发布提交 | `d785074` release(agent-team): 0.7.0 正式版 |
| 标签 | `v0.7.0` |
| 版本 | `plugin/dsh-agent-team/package.json` → `0.7.0` |
| 变更记录 | `plugin/dsh-agent-team/CHANGELOG.md`（新增） |
| 构建 | `node scripts/build.mjs` → `Built dsh-agent-team client`，`lib/client.js` 与 `src` 同源 |
| 发布门禁 | `node test/run-suite.mjs --all` → tests 1195 / pass 1192 / fail 0 / skipped 3 / exit 0（54.6s） |
| 包 | `plugin/dsh-agent-team/dsh-agent-team-0.7.0.tgz`（76 文件） |
| 装盘 | `install_local_workbench --replace` → generation `dsh-agent-team+0.7.0+986df5e214f4`，`restart-required` |
| 重启 | WMI 拉起 `restart-dsh.ps1 -DelaySeconds 40 -SkipAcceptance`（pid 4568），端口随后变化 |

## 重启后核对（待执行）

1. `GET /api/agent-team` → `version` 应为 `0.7.0`，`capabilities.batch.actions` 18 个。
2. `scripts/acceptance/verify-overall-guard.mjs --base <新端口>` → 8/8 PASS（全局指挥官按未设置处理、目标行带指挥状态、无指挥不误导下发、`batch-get` 带 `closeDecision`）。
3. 界面「项目概览」：全局指挥官显示「未设置」，不再是作者宿主机的总指挥。
4. 旧记录可查：`batch-list` 仍返回 4 个批次（2 closed / 2 open），关批批次可看 `closeDecision`。

## 未随本次发布处理（已披露）

- 4 条 `org-*` 卡单（actor `org-owner`）：`org-model.js` 只暴露 org-bind/org-unbind/org-profile/org-dispatch，没有 reconcile/abandon 入口。
- 6 个没有项目指挥的工作区未补绑：补绑会真的创建会话，等操作者决定。

## 重启后核对结果（2026-11-29 12:00，端口 60029）

- GET /api/agent-team → `version 0.7.0`，`capabilities` 数组 19 项；`field-acceptance --phase preflight` → 载入动作 **18 个；缺失 0 个**。
- `verify-overall-guard.mjs` → **8/8 PASS**（全局指挥官 `unbound`、每行都带状态、目标行带指挥、无指挥不误导下发、`batch-get` 带 `closeDecision`）。
- 日志：`evidence/release-0.7.0-live.log`。
- 结论：0.7.0 已装盘并生效，发布完成。

