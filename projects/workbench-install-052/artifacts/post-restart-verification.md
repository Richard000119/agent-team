# 重启后复核（0.5.2 生效性）

- 时间：2026-11-23T12:17+08:00（Asia/Shanghai）
- 任务：`workbench-install-052 / V08-INSTALL-002`
- 结论：**重启已发生、落地文件仍是 25/25**；运行时能力（结局归因订阅）**无法在无 owner 凭据的条件下观测**，需界面侧确认。

## 1. 重启证据（harness.log）

| 时点（UTC / 本地） | 日志行 |
|---|---|
| 04:17:04.215Z / 12:17:04 | `[desktop] launch requested (web profile)` |
| 04:17:04.560Z | `[node] Harness process exited (signal SIGTERM)` |
| 04:17:04.561Z | `[desktop] previous Harness stopped; starting profile maintenance` |
| 04:17:04.590Z | `[desktop] projected generations: 3 linked, 0 unlinked` |
| 04:17:04.617Z | `[desktop] profile maintenance done` |

- 新进程：`DSH Desktop` PID 67336 / 66872 / 67032，启动时间 12:17:04 / 12:17:19 / 12:17:40（旧主进程 08:55 仍在，说明只重启了 Harness，未重启桌面应用——与预期一致）。
- `harness.log` 末次写入 12:17:04，与启动时刻一致。

## 2. 落地复核（判据：逐文件 sha256）

- 重启后 `profiles/web/node_modules/dsh-agent-team` 文件数 **25**
- 与候选 `r3-v052b/dsh-agent-team-0.5.2.tgz` 解包逐文件比对：**25/25 一致，0 差异**
- 目录内包含 `src/command-outcome.js`、`src/evidence-index.js`、`lib/client.js`（`93764DFF…5622C`）

## 3. 启动期日志检查

- 重启段内**没有** `dsh-agent-team` 相关 error/warn（历史 `team request failed: 不支持的操作` 全部为 2026-11-19 旧包记录）。
- 启动期有与本插件无关的既有告警：`profile inconsistency: patch layer inserts @deepseek-ai/dsh-mcp-client / @deepseek-ai/dsh-agent-preset, which is not installed`；`dshmarket` / `dsh-better-sidebar` peerDependencies 兼容性 warning。均与 0.5.2 无关。
- 启动期 `projected generations: 3 linked` 表明 profile 维护流程正常完成。

## 4. 未能证实的部分（诚实边界）

- `action:'command-outcome'` 的 `subscription.available` 与 `stats.claimedEvents`：该路由在 owner 鉴权之后，匿名访问一律 401，本会话不持有 owner 凭据，**无法直接读取**。
- GUI 渲染（结局徽章、模型路线、健康维度）同样无法从外部观测。
- 因此「结局归因在真实宿主是否可达」仍为 **unknown**，只能由界面侧观察或 owner 通道确认。

## 5. 界面侧确认清单（供人工核对）

1. 打开「团队指挥台」→「处理记录」：每条命令是否出现结局徽章（成功/中断/失败/截断/未验证）；
2. 若顶部出现「结局归因不可用：…」警告，说明 `subscription.available=false` —— 届时结局会停在「未验证」并带原因码；
3. 「Agent 团队」：成员卡片是否显示 `provider / model`（或「未观测」）；
4. 「管理总览」：交付健康是否出现基于产物的依据（对 `workbench-v06` 等项目应有 8 条声明产物）。

以上任一项可判定，即可把「未知」转为「已验证」或「已确认不可达」。
