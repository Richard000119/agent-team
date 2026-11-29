# BT-ACCEPT-01 现场验收：重启交接说明

写于 2026-11-29 02:2x，重启 DSH Desktop 之前。

## 现在磁盘上的状态

| 项 | 值 |
| --- | --- |
| 仓库分支 | `codex/p1-board-index` |
| 最近提交 | `c2e0173` 现场验收驱动（自动挑目标 + 重启后自动跑验收） |
| 已实现契约动作 | 18 个（含本轮补齐的 `batch-waive-target` / `batch-close`） |
| 已安装世代 | `dsh-agent-team+0.7.0-rc.59+266b9badb20a`（插件管理器，状态 restart-required） |
| 运行中宿主 | 仍是 `0.7.0-rc.54`（进程内已加载旧模块，重启前预检缺 11 个动作） |
| 全量套件 | 1190 用例 / 1187 通过 / 0 失败 / 3 跳过 |

## 重启会自动做什么

`scripts/acceptance/restart-dsh.ps1 -DelaySeconds 10` 已由会话拉起（隐藏窗口）：

1. 等 10 秒让当前轮收尾；
2. 结束并重新启动 `DSH Desktop.exe`；
3. 从监听表里找出新宿主的界面端口（端口每次启动都可能变）；
4. 跑 `field-acceptance.mjs --phase preflight`：缺失动作即停，退出码 3；
5. 预检通过后跑 `--phase run`：建三目标批次、逐目标尝试真实下发到收下为止、看板核对三目标状态、
   给一个目标写显式豁免、提前关批必须被拒（`CLOSE_UNSETTLED` / `ATTEMPT_UNSETTLED`）、
   自审探测必须被拒（`SELF_REVIEW_FORBIDDEN` / `SUBMISSION_NOT_FOUND`）、`batch-list` 与 `batch-get` 对得上；
6. 全过程写进 `evidence/restart-<stamp>.log`，批次号与逐项结果写进 `evidence/field-run.json`。

## 重启后人工要看的

1. `evidence/restart-*.log` 里 `phase preflight exit=0` 与 `phase run exit=` 的数字。
2. `node scripts/acceptance/field-acceptance.mjs --phase verify`：核对重启恢复（批次可读、豁免在、派发回执在、版本已换）。
3. 若 `run` 卡在 `ROLE_NOT_BOUND`：说明宿主里除 agent-team 外没有其他工作区绑了项目指挥；需要先在
   「团队」里给一个测试工作区绑定项目指挥，再重跑 `run`（批次不删，证据保留）。
4. 通过后把 `field-run.json`、`restart-*.log`、`verify` 输出一起作为证据，走
   `team.cmd complete-task batch-traceability BT-ACCEPT-01` 与独立 `review-task`，再给发布决策建议。

## 已知边界（写进验收结论用）

- 控制台路由的调用主体是 `owner`，独立审核的正向取证需要会话主体（项目指挥）派发时携带 caller；
  负向守卫（自审被拒）可以在控制台直接验。
- 豁免不删除已有投递记录，只冻结后续动作并保留原查证事项（`pendingOperationId`）。
- 关批后补交付没有联动「补救批次」字段，属于契约 §3 的「补交付另建批次」，看板只提示另建。

## 2026-11-29 02:2x 重启已改为 WMI 独立进程

- 上一轮 02:21 的重启用 DSH 工具子进程拉起，Stop-Process 时把自己所在的进程树一起结束（日志停在「停止 DSH Desktop」），宿主仍是 rc.54。
- 本轮改用 Invoke-CimMethod Win32_Process Create 拉起 estart-dsh.ps1 -DelaySeconds 20，父进程是 WMI 服务，不会被连坐。
- 重启前已在 rc.54 上跑 --phase seed 留下批次 9e28255c-3b58-482c-93fb-a199f25f4e75（源 commander 工作区，目标 agent-team 真实下发 200）。
- 脚本会自动跑 preflight（重试 5 次）→ run → verify，日志 evidence/restart-<stamp>.log，结果 ield-run.json 与 estart-done.json。
