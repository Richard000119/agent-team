# DSH 侧验收：Codex 候选 0.5.8-session-link.1

日期：2026-11-25 15:50–16:15 Asia/Shanghai。执行身份：DSH 主会话（本验收会话），未使用 Codex 会话。

## 结论

**有条件通过（源码与候选包层面）。真实宿主功能验收未开始，仍是未核实状态。**

本会话独立复现了 Codex 候选的全部可复现证据：候选包逐字节一致、Python 全量回归 37/37、官方 JS 套件三轮 507/506/0fail/1skip。但候选**尚未安装到宿主**，因此任务账本要求的“已加载状态、A→B→A 真实会话与关联证据”全部不成立。验收交接把“安装并重启”列为 DSH 侧步骤，实际未执行。

## 1. 候选包

| 项目 | Codex 交接值 | 本会话复核 | 结论 |
|---|---|---|---|
| 版本 | 0.5.8-session-link.1 | package.json 同值 | 一致 |
| 大小 | 308696 bytes | 308696 | 一致 |
| SHA256 | 89dbb7e7…400d66 | `89DBB7E77870F65F1DF832B0059AF586D500B457237A637E226A54492B400D66` | 一致 |
| 文件数 | 40 | 40 | 一致 |
| 逐字节 | 全部匹配源码 | 解包后 40/40 与 `plugin/dsh-agent-team` 源码哈希相同，MISMATCH=0 | 一致 |
| 白名单 | 无 test/scripts/data | 无 `test/`、`scripts/`、`data/`、`.sql`、`.tgz`、`.log` | 一致 |

首次比对因路径切片差一字符误报 40 项 MISSING-SRC，修正后为 0 差异；该误报不写入结论。

## 2. 回归

| 检查 | 结果 | 证据 |
|---|---|---|
| Python `-X utf8 -m unittest discover -s tests -v` | **37/37，exit 0** | 本会话实跑 |
| JS `node test/run-suite.mjs -- <50 extras>` 第 1 轮 | 507 例 / 506 pass / 0 fail / 1 skip，exit 0 | `%TEMP%/js-suite-round1.log` |
| 同上 第 2 轮 | 507 / 506 / 0 / 1，exit 0 | round2 |
| 同上 第 3 轮 | 507 / 506 / 0 / 1，exit 0 | round3 |
| guard（真实工作区零写入） | 通过：不可归因写入 0、可写范围内不可归因 0 | 各轮日志 `__r5_guard__` |
| bundle 一致性 | `lib/client.js` = `1D32B8C7…6126c`，等于内存复现 build 的预期值与候选 manifest | 一致 |

**508 与 507 的差异**：本工作树现有 58 份 `*.test.js`，Codex 交接为 57 份。多出的是 2026-11-24 的 `task-acceptance-route.test.js`，晚于 0.5.8 版本字符串，不属于本候选功能，但计入套件总数，因此轮次总数为 507 而非交接的 503。1 项 skip 是 `p0-read` 真实工作区绑定用例（需 `WORKBENCH_WORKSPACE_ID`），与本候选无关。

**基线陷阱（可复用）**：直接 `node --test test/*.test.js` 且不设 `TEAM_TEST_PYTHON`，会得到 8 个失败（`task-acceptance-route` 7 个 500/404 不匹配、`host.test.js` 1 个 500/200）。这不是代码缺陷：相关用例需要 bundled Python 才能调起 tracker。补 `TEAM_TEST_PYTHON=<bundled python>` 后 `task-acceptance-route` 9/9、`host.test.js` 5/5 全通过；`host.test.js` 另需 `DSH_PROFILE_DIR` 指向装有插件的 profile。复核套件必须先固定这两个环境变量，否则会把环境误判成缺陷。

## 3. 阻断项：候选未安装、未加载

| 事实 | 实测 |
|---|---|
| 已安装包 | `%APPDATA%/dsh-desktop/harness/profiles/web/node_modules/dsh-agent-team` = **0.5.7** |
| 已安装源码 | 只有 26 个文件，**不含** `session-link-*`、`session-root-*`、`command-message-*`（grep 0 命中） |
| 关键文件哈希 | `src/index.js` 工作区 `4D8FCB22…071D` ≠ 已装 `44532BD4…AA7C`；`lib/client.js` `1D32B8C7…6126c` ≠ 已装 `54E7120A…B0B3`；`org-model.js` 相同 |
| 宿主配置 | `profiles/web/cordis.patch.yml` 的 `dsh-agent-team` 行仍指向工作区源码，未切换到候选 |

因此以下验收项**无法执行**，账本中如实记为未核实，不得以源码测试代替：

1. 宿主加载后版本与文件哈希。
2. `/api/agent-team/session-link` 的能力分项。
3. 七个普通会话工具是否注册、是否对验收会话 preset 可见（`registered` ≠ 模型可见）。
4. A→B→A 真实往返、忙/冷目标、重复与冲突、unknown 不重发、重启恢复、失效绑定、循环与来源。

## 4. 额外风险（尚未触发，但需在执行前确认）

- **重启影响**：本会话是当前 GUI 会话。安装候选要求改写 `profiles/web` 的插件包并重启 Harness，重启会中断本会话；Codex 交接原文也要求「在当前 DSH 工作结束后处理」。
- **模型额度**：`0.5.8` 的 `session-root-ensure` 支持显式 `modelPolicy`/`selection`。此前 D-3 的真实 MiniMax-M3 调用次数存在冲突记录（P4-011 称已用 1 次，P4-013 又称额度完整），供应商是否计费未核。真实 A→B→A 至少产生一次模型调用，执行前须由用户明确授权次数与路由。
- **默认模型副作用**：指南明确 `selectModel` 会修改宿主全局默认模型。本 GUI 当前主模型为 `qwen-token-plan-cn/deepseek-v4.1-flash`，而记忆中的路由事实显示该路线曾报 503 配额不可用；验收新建 B 时应避开或先确认可用性。
- **工具可见性前置**：`session-link-tools.js` 从 `exec.agent` 取身份并要求工作区成员资格；若验收会话的 preset 不暴露这七个工具，所有 A→B→A 场景将因“工具不可见”直接无法执行，需先做只读能力检查再决定是否继续。

## 5. 建议的后续顺序

1. 先做**只读核验**：不装包，用工作区源码在独立 profile 或测试宿主里只读确认 `/api/agent-team/session-link` 能力分项与七工具注册（不写盘、不调模型）。
2. 由用户确认：是否授权安装候选并重启 Harness、授权多少笔模型调用、允许哪条路由。
3. 安装后按《真实场景矩阵》逐项留证，先做一个 A→B→A 往返，再扩到忙/冷、重复、unknown、重启恢复。
4. 全部证据成立后，由不同于执行者的身份审核 SESS-008，方可宣称业务验收通过。

## 6. 证据位置

- 轮次日志：`%TEMP%/js-suite-round{1,2,3}.log`（临时目录，不保证长期保留）。
- 误配基线日志：`%TEMP%/js-full-accept.log`。
- 解包目录：`%TEMP%/dsh-accept-b73d1b677e7b410b97b018b98de42314`（验收后未清理，可复核对）。
- 候选与清单：`artifacts/candidate/`。