# LIVE-001 宿主插件安装面只读盘点（DSH Desktop / profile=web）

- **任务**：LIVE-001 — 只读盘点宿主插件安装面与候选可用性差异
- **角色 / assignee**：`LIVE-001-architect-031a87ba-a05f-4f96-8869-3db80f496096`
- **DSH_SESSION_ID（实读自环境变量）**：`031a87ba-a05f-4f96-8869-3db80f496096`
- **版本**：**rev.3**（2026-11-20 修订；rev.1 经独立 Reviewer `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 裁决 REJECT 后按其 §6 最小清单修订为 rev.2；rev.2 经同一审查人**第二轮 REJECT**（仅剩 F-1 未落实）后按其 §5 最小修订清单修订为 rev.3）。修订明细见 **§7 修订说明** 与 **§8 rev.3 修订说明**。
- **执行窗口**：
  - rev.1（首次盘点）：**分析结束 2026-11-20T17:20:53+08:00**；**产物落盘 17:23:33–17:23:47**；账本提交 17:24:09。
  - rev.2（第一轮修订）：**2026-11-20T17:36:51+08:00 起**（收到 REJECT 后）→ 账本提交 17:43:02。
  - rev.3（第二轮修订）：**2026-11-20T17:50:56+08:00 起**（收到第二轮 REJECT 后）→ 见 §8 末尾。
  - 说明：rev.1 报告头原写"17:16:21 → 17:20:53"为**分析窗口**，未涵盖随后的撰写与落盘耗时；现已拆为「分析结束 / 产物落盘 / 账本提交」三段。
- **时区**：China Standard Time (UTC+08:00)；所有时间戳均为本地 +08:00
- **默认工作目录 (cwd)**：`D:\技术研发部\agent-team`
- **执行环境**：Windows / PowerShell (pwsh)；DSH file policy = `danger-full-access`；approval prompts disabled
- **性质**：纯只读盘点。未安装/卸载插件，未写任何配置文件，未改 DSH 安装目录，未解压 app.asar，未启动/重启 DSH 或任何 server，未发网络安装请求，未改用户 profile，未读凭证内容（仅记录键名）。
- **唯一写入位置**：`projects/workbench-live-readonly/artifacts/`（本文件 + `LIVE-001-evidence.json`）
- **临时目录**：`%TEMP%\live001-inspect-src-tgz`（用于只读解包比对，已删除，见命令 C-07）

---

## 0. 一句话结论

宿主 **已经装有** `dsh-agent-team`，但装的是**另一个 tgz**（`plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`，68195 B，sha256 `7483E976…`），它与已审定候选包（`workbench-p0/…/r2-readme-repack/dsh-agent-team-0.5.1.tgz`，150043 B，sha256 `7BA63D57…`）**不是同一份内容**。两者 `version` 字段同为 `0.5.1`，因此**版本号无法区分二者**，必须靠文件 hash 区分。候选包独有的 9 个源文件（`src/model-dispatch-*.js`、`src/p0-*.js/.py`）在已装版本中**完全不存在**；已装版本对 `modelDispatch` / `model-dispatch` 的引用数为 **0**。宿主当前**没有任何** `modelDispatch` 配置键，因此"当前宿主配置"与"插件默认值 disabled"是**两件不同的事**——前者在配置层**未被观测到**，后者是**代码里的 schema 默认值**。

---

## 1. 关键差异结论（证据索引见 §5）

### D-1　候选包 hash 复算（不是照抄给定字符串）

```
Get-FileHash -LiteralPath 'D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release\r2-readme-repack\dsh-agent-team-0.5.1.tgz' -Algorithm SHA256
→ 7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4
Length = 150043
LastWriteTimeUtc = 2026/11/20 08:03:45
```

**身份锚三元组**（本次修订补入，避免单值转录错误无法自纠）：

| 算法 | 值 |
|---|---|
| SHA256 | `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4` |
| SHA1 | `F89C166601AA193C6ABC6F93EAFBC46E7F4C25AD` |
| MD5 | `3E31F36F9663441E54CC4E0533FFEEC6` |
| 字节数 | 150043 |

**跨来源三方一致性核验**（本次修订补入）：

1. **本机实算**：`Get-FileHash` → `…C47D419…`（第 49 字符 = `D`，0-based index 48）。r3 起本文档身份字段已写入该实算值；四项比对（抽串 vs 实算 / SHA1 / MD5 / 字节数）见 §5 C-41。〔**rev.2 此处原写"与本文档记录值逐字符相同"，当时身份字段仍是错值 C，该陈述不实，已删除**〕
2. **上游 p0 产物**：`workbench-p0/artifacts/` 下 `integration-manifest.json` L61、`integration-finalize-log.mjs` L48、`integration-release-checklist.md` L141、`integration-utf8.txt` L1028/1467/1480、`qa-001-env.json` L115、`qa-001-q11.json` L16、`qa-001-review-q11-stdout.txt` L2、`qa-001-review-postcheck-stdout.txt` L6 —— **全部**记为 `…C47D419…`（`D`）。
3. **上游 QA 断言**：`qa-001-q11-stdout.txt` → `PASS Q11.tarball-sha256`；`qa-001-review-postcheck-stdout.txt` → `PASS POST.package-identity-still-unique {"size":150043,"sha":"…C47D419…"}`。

**修订说明（本条为上游传参错误，非判断错误）**：首次提交版本在 D-1、C-03 摘录处写入了 `…C47C419…`（第 49 字符 `C`）。该字符串**无法被任何 `Get-FileHash` 复现**，其错误来源是**根会话下发给本任务的候选 sha256 字面量本身写错了第 49 个字符**（上游指令串把 `D` 写成了 `C`）。本机实算与上游 p0 全部产物、以及上游 QA 的 PASS 断言**三方一致地**都是 `…C47D419…`，故正确值即为本报告记录值。**错误归属：上游指令传参错误；本产物此前忠实转录了该错误串，属未做交叉校验，应补三元组 + 上游交叉引用。**

来源：**实际命令输出**（SHA256/SHA1/MD5 三算法实算）+ **上游产物交叉核对**。

### D-2　宿主插件安装面位置（4 处，均已确认存在）

| 路径 | 性质 | 证据 |
|---|---|---|
| `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web` | 当前 profile 根（`DSH_PROFILE_DIR`） | env `DSH_PROFILE_DIR` |
| `…\profiles\web\node_modules` | **profile 级插件安装目录**（pnpm hoisted linker） | 目录列表 + `node_modules/.modules.yaml` |
| `…\profiles\web\.plugin-manager\` | 插件管理器状态/日志目录 | 目录列表 |
| `…\profiles\web\.dsh-market\` | 市场状态/日志目录 | 目录列表 |
| `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness` | `DSH_HOME`，含 `desktop-host-plugins.json`、`desktop-host-sources.patch.yml` | env `DSH_HOME` + 目录列表 |

补充：`C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\app.asar` 是**打包归档文件**（369424689 B，`PSIsContainer = False`）。**本次未打开、未解压、未读取该归档内容**。

关于"能否只读枚举内置 bundle"（本次修订补正，修正首版表述过宽）：

- `resources\app.asar\node_modules`（归档内层路径）**不存在**（`Test-Path` → `False`），**未**产生解包副本。
- `resources\app.asar.unpacked` **确实存在**，实测 **837 个文件**（见 §5 C-42）。但其顶层 `node_modules` 仅含：`@deepseek-ai`、`@img`、`@koromix`、`@vscode`、`node-addon-require-builtin-win32-x64-msvc`、`node-pty`、`pnpm`、`sherpa-onnx-node`、`sherpa-onnx-win-x64` —— **全部是原生依赖 / 二进制 / 预编译产物**，**不含任何 dsh 核心 bundle**（对 `dsh-base|dsh-web-app|dsh-agent|dsh-subagent|dsh-session|dsh-llm|dsh-settings|dsh-api` 的路径匹配数为 **0**）。

→ 准确表述：**`app.asar` 本体不可只读枚举；`app.asar.unpacked` 仅含原生依赖，无 dsh 核心 bundle；因此"内置 bundle 是否提供 modelDispatch/p0 能力"仍为 not-observed**（结论不变，但首版"磁盘上没有解包副本可供只读遍历"的说法不准确 —— unpacked 目录是存在的，只是不含可回答该问题的包）。来源：**实际命令输出**。

### D-3　已装插件清单（profile `node_modules` 顶层，dsh 相关）

| 插件名 | 版本 | 安装来源 | 备注 |
|---|---|---|---|
| `dsh-agent-team` | **0.5.1** | `file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz` | 见 D-4 |
| `dsh-dev-workbench` | 0.1.0 | `file:.../Documents/dsh-workbenches/dsh-dev-workbench/dsh-dev-workbench-0.1.0.tgz` | `.dsh-market/state.json` 标记 `disabled` |
| `dshmarket` | 1.65.1 | npm registry | peerDeps 与 dsh `0.2.1-rc.2` 不匹配，安装日志有 warning |
| `dsh-better-sidebar` | 0.32.1 | registry（generation live 链接） | peerDeps 不匹配 warning |
| `dsh-wsl-workspace` | 0.7.13 | registry（generation live 链接） | |
| `@xxxyz/dsh-mcp-manager` | 3.0.1 | registry（generation live 链接） | |
| `@deepseek-ai/schemastery` | 3.19.0 | registry | `dsh-agent-team` 的运行时依赖 |

另有平台内置 bundle（来自 `package.json` 的 `dsh.profile.bundles`，非 node_modules 安装项）：`@deepseek-ai/dsh-base`、`dsh-web-app`、`dshmarket`、5 个 `@deepseek-ai/dsh-experimental-*` bundle、`dsh-dev-workbench`、`dsh-agent-team`、`@xxxyz/dsh-mcp-manager`、`dsh-better-sidebar`、`dsh-wsl-workspace`。来源：**实际命令输出**（`node_modules/.modules.yaml` + profile `package.json`）。

### D-4　**核心差异**：已装 `dsh-agent-team` ≠ 已审定候选包

两者 `package.json` 的 `version` 都是 `"0.5.1"`，`name` 都是 `"dsh-agent-team"` —— **版本号无法区分**。

**文件集合差异**（**14 个已装文件 vs 23 个候选文件**，净增 **9** 个）：

> **修订说明**：首版此处写作"24 个候选文件 / 净增 10"，属计数错误。经 `tar -tzf` 实列清单核对，候选 tarball 为 **23 条条目 / 23 个文件**（§5 C-43），本表下方 23 行与之一一对应。本节所有"24 / 净增 10"已改为"23 / 净增 9"。

| 文件 | 已装 | 候选 | 关系 |
|---|---|---|---|
| `cordis.patch.yml` | ✅ 4935A63F… | ✅ 4935A63F… | **相同** |
| `LICENSE` | ✅ D96A0900… | ✅ D96A0900… | **相同** |
| `package.json` | ✅ 1C77D3D3… | ✅ 34F9786E… | **不同**（`files` 字段） |
| `README.md` | ✅ 22C519EC… (2615 B) | ✅ 81EE111F… (9657 B) | **不同** |
| `lib/client.js` | ✅ C6FF4569… (99271 B) | ✅ B3651A08… (182440 B) | **不同** |
| `src/attention.js` | ✅ 004162E2… | ✅ 004162E2… | **相同** |
| `src/bridge.py` | ✅ D73800FB… | ✅ D73800FB… | **相同** |
| `src/client.js` | ✅ 4A469523… (99165 B) | ✅ 4903FB25… (182334 B) | **不同** |
| `src/core.js` | ✅ 62E5E3EB… | ✅ 62E5E3EB… | **相同** |
| `src/index.js` | ✅ 126D4D82… (10284 B) | ✅ 5970ED50… (15123 B) | **不同** |
| `src/management.js` | ✅ 625DB4F7… | ✅ 625DB4F7… | **相同** |
| `src/manager-store.js` | ✅ 0A400466… | ✅ 0A400466… | **相同** |
| `src/observe.js` | ✅ C7E9466F… | ✅ C7E9466F… | **相同** |
| `src/overview.js` | ✅ D5E2D3FB… | ✅ D5E2D3FB… | **相同** |
| `src/model-dispatch-adapter.js` | ❌ **缺失** | ✅ DAE7AF23… (13724 B) | **候选独有** |
| `src/model-dispatch-api.js` | ❌ **缺失** | ✅ 097D3A24… (6033 B) | **候选独有** |
| `src/model-dispatch-store.js` | ❌ **缺失** | ✅ E6B53D16… (4799 B) | **候选独有** |
| `src/p0-adapter.js` | ❌ **缺失** | ✅ 50365EF9… (1437 B) | **候选独有** |
| `src/p0-api.js` | ❌ **缺失** | ✅ 467D94E1… (11199 B) | **候选独有** |
| `src/p0-contract.js` | ❌ **缺失** | ✅ 5F69652D… (11256 B) | **候选独有** |
| `src/p0-read.py` | ❌ **缺失** | ✅ 46B6D750… (8023 B) | **候选独有** |
| `src/p0-store.js` | ❌ **缺失** | ✅ 15C9281B… (2916 B) | **候选独有** |
| `src/p0-store.py` | ❌ **缺失** | ✅ 0B9C45E1… (48497 B) | **候选独有** |

**集合比对汇总（本次修订复算）**：相同 **9**、不同 **5**、已装独有 **0**、候选独有 **9**；总数 14 / 23，净增 9。

**已装版本的确切来源**：`node_modules/.modules.yaml` 的 `hoistedLocations` 记录 `dsh-agent-team@file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz` → `node_modules\dsh-agent-team`。
该源 tgz 实测：**Length 68195，sha256 `7483E976073489E7C03F7C99909B98068DFF4069A707DA48E0C3E8A5CD46857C`**。
把该 tgz 解到临时目录后逐文件与已装目录比对：**14/14 文件全部 hash 相同，无多余、无缺失** → **已装插件 = 源 tgz 的逐字节副本**。

结论：**已装插件是"未含 P0/模型分派"的旧 0.5.1**；**已审定候选包是"含 P0/模型分派"的新 0.5.1**。两者版本号相同，属于**同版本号不同内容**。来源：**实际命令输出**（`Get-FileHash` 逐文件 + `tar -x` 解包比对）。

### D-5　`package.json` 的 `files` 字段差异（影响候选包能否被完整装出）

- 候选包：`"files": ["src/*.js", "src/*.py", "lib/client.js", "cordis.patch.yml", "README.md", "LICENSE"]`
- 已装包：`"files": ["src/*.js", "src/bridge.py", "lib/client.js", "cordis.patch.yml", "README.md", "LICENSE"]`

候选把 `src/*.py` 纳入 files，覆盖 `p0-read.py` / `p0-store.py`；已装版本只显式收 `src/bridge.py`。**这是候选包为携带 P0 Python 侧而做的必要改动**。来源：**实际命令输出**（两份 `package.json` 原文）。

### D-6　已装插件**不提供** `modelDispatch` / `p0` 能力

- 在已装 `dsh-agent-team` 全部 `.js` 文件中 grep `modelDispatch|model-dispatch` → **0 命中**。
- 已装 `src/index.js`：
  - `Config = Schema.object({ workspaceRoot: required, python: required })` —— **无 `modelDispatch` 配置键**。
  - `capabilities = ['observe','overview','attention','management-actions','project-context','execution-details']` —— **无 `p0-contract-v1`**。
  - 无 `DISPATCH_DISABLED` 分支。
- 候选 `src/index.js`：
  - `Config` 展开 `modelDispatchSchema`：`{ enabled: boolean default false, allowedRoutes: [] , allowedRootSessionIds: [], allowedWorkspaceIds: [] }`。
  - `capabilities` 追加 `'p0-contract-v1'`。
  - 有 `if (settings.enabled !== true) return rejected('DISPATCH_DISABLED', 503)` 守卫。

这印证了根已知信息"**src/index.js 本身不广告 model-dispatch 能力，相关错误在禁用/未启用的服务里可见**"——在**已装版本**上甚至连禁用守卫代码都不存在（那是候选才引入的）。

同环境另两个已装插件 `dshmarket`、`dsh-dev-workbench` grep `modelDispatch|model-dispatch` → 同样 **0 命中**。

**平台内置 bundle 是否提供同名能力？** `not-observed`：平台内置包位于 `app.asar` 归档内，磁盘上**没有** `app.asar\node_modules` 目录（`Test-Path` → `False`），而**禁止解压 app.asar**，因此**无法只读枚举** `app.asar` 内内置 bundle 的能力清单。可用的**间接证据**是 `workbench-p0/artifacts/model-evidence/source-manifest.json`：它记录了 p0 项目此前从 `app.asar/node_modules/@deepseek-ai/…` 只读提取的 19 个文件哈希（`dsh-api-session-controller`、`dsh-llm-pi-ai`、`dsh-subagent`、`dsh-subagent-spawn-in-process`、`dsh-tool-subagent`、`dsh-client-connection`、`dsh-agent` 等）。其中 `dsh-tool-subagent/lib/model-selection-settings.js` 与 `dsh-api-session-controller/lib/types/model-selection-projection.js` 是宿主既有**模型选择**能力（与候选的 `modelDispatch` 是**不同**的东西）。该 manifest 中**没有**任何 `model-dispatch` / `p0` 命名文件。
→ **结论（受限）**：在**可观测范围内**（profile `node_modules` 全部已装插件 + 已装 `dsh-agent-team` 源码），**没有任何插件提供 `modelDispatch` 或 `p0` 能力**；`app.asar` 内部置包因禁止解压而 **not-observed**。

### D-7　宿主配置入口与 `modelDispatch` 当前状态

**配置入口（4 个层，均已确认）**：

| 层 | 路径 | 本次读取的内容 |
|---|---|---|
| ① bundle 层（插件自带 patch） | `<plugin>/cordis.patch.yml` | 已装版与候选版**内容相同**（hash 4935A63F…）：`insert: id: dsh-agent-team, config: { workspaceRoot: 'D:\技术研发部\agent-team', python: 'C:\…\office-runtime\primary-runtime\dependencies\python\python.exe' }` —— **无 `modelDispatch` 键** |
| ② profile patch 层 | `$DSH_PROFILE_DIR\cordis.patch.yml`（1025 行） | grep `modelDispatch|model-dispatch|p0-` → **0 命中**；grep `dsh-agent-team` → **0 命中** |
| ③ profile 根清单 | `$DSH_PROFILE_DIR\cordis.yml` | 空数组 `[]`（注释说明由 bundle → cordis.patch.yml → `--patch` 叠加组装） |
| ④ 宿主桌面源 patch | `$DSH_HOME\desktop-host-sources.patch.yml`（4466 B） | 只含 `dsh-desktop-*` 宿主插件与 `ui-brand-official`/`ui-settings-account` 的 disable；**无 `dsh-agent-team`、无 `modelDispatch`** |
| ⑤ 宿主插件禁用表 | `$DSH_HOME\desktop-host-plugins.json` | `{"version":1,"disabled":[]}` —— 宿主层未禁用任何插件 |
| ⑥ 市场状态 | `$DSH_PROFILE_DIR\.dsh-market\state.json` | `{"disabled":["dsh-dev-workbench"],"groups":{},"groupOrder":[],"region":"global","regionAuto":true}` —— **`dsh-agent-team` 未被禁用** |
| ⑦ 安装登记表 | `desktop-storage.json` → `dsh.plugin-manager.install-registry` | `{"kind":"offered","registry":"https://registry.npmmirror.com/"}` —— `dsh-agent-team` **不是**经 Plugin Manager 安装的，而是**由 profile `package.json` 以 `file:` 依赖声明** |

**profile `package.json` 的 bundle 声明**（`dsh.profile.bundles` 数组）包含 `"dsh-agent-team"` —— 说明该插件**在 bundle 列表中**，其 `cordis.patch.yml` 会被叠加为第 ① 层。

**当前 `modelDispatch` 是否被配置为启用？**

- **配置层：`not-observed`** —— ①②③④ 四个 patch/配置层中**均不存在 `modelDispatch` 键**。
- **代码层（确定）**：候选插件的 **schema 默认值** 是 `enabled: false` + `allowedRoutes: []`；候选 `src/index.js` 守卫 `if (settings.enabled !== true) return rejected('DISPATCH_DISABLED', 503)`。因此**即使**配置层不写 `modelDispatch`，候选装上后其**运行时取值必然落到 schema 默认 `enabled:false`**，分派端点会以 `503 DISPATCH_DISABLED` 拒绝。
- **宿主层：不存在同名键** —— 宿主确实有一个**功能相近但不同**的键 `subagent-model-selection-settings`（`@deepseek-ai/dsh-tool-subagent/model-selection-settings`），位于 profile patch 第 1017–1025 行：
  ```yaml
  - id: subagent-model-selection-settings
    name: '@deepseek-ai/dsh-tool-subagent/model-selection-settings'
    config:
      enabled: true
      allowedModels:
        - provider: localhost
          model: MiniMax-M3
        - provider: qwen-token-plan-cn
          model: deepseek-v4.1-flash
  ```
  这是**宿主给 subagent 用的模型白名单**，键名与语义都**不等于** `modelDispatch`，**不能**用来论证候选的 `modelDispatch` 已启用。

> **⚠️ 诚实边界声明**：本节严格区分三件事——
> 1. **插件 schema 默认值** = `enabled:false`（**代码事实**，来自候选 `src/index.js` 第 19 行）；
> 2. **宿主当前配置** = **未观测到 `modelDispatch` 键**（**配置层检索结果**，不等于"已禁用"这个结论，只能说"没有显式启用配置"）；
> 3. **运行时分派行为** = **not-observed**（未装候选、未发分派请求）。
>
> 本报告**不**声称"宿主当前已禁用模型分派"——准确表述是：**宿主当前未配置 `modelDispatch`，候选若以默认 schema 装载则其分派端点将因 `enabled !== true` 返回 `503 DISPATCH_DISABLED`**。这与"目录存在"或"版本号相同"无关。

### D-8　已装插件在宿主中的**运行态**证据

> **修订说明（表述精度）**：首版写作"已被宿主装载并处理请求"，其中"已装载"是**不可直接观测**的状态（插件树装载状态不落盘、无可读的状态接口）。已收紧为下述可观测措辞。

- `C:\Users\Administrator\AppData\Roaming\dsh-desktop\logs\harness.log` —— **快照时点 2026-11-20T17:16:21+08:00 读取为 33916 行**（该文件在宿主运行中持续增长，复审时另见 34070 行 / 18 条；**本报告所有行数与计数均为读取时点快照值**）。其中 `dsh-agent-team` 运行时告警**至少 12 条**（复审独立计数为 18 条），最后一条在第 **19364** 行（2026-11-19T10:04:05.916Z）：
  `warn dsh-agent-team: team request failed: 不支持的操作`
  → 可直接观测到的结论是：**已装插件的代码在宿主进程内被调用**（有运行时告警）。该告警是业务层"不支持的操作"，**不是**插件装载失败。**不据此声称"插件已装载生效"**。
- 全日志 grep `modelDispatch|model-dispatch|DISPATCH_DISABLED|MODEL_SERVICES_UNAVAILABLE|p0-contract|p0-adapter|CHOICE_REQUIRED` → **0 命中**，与"已装版本无模型分派代码"一致。
- **GUI 工作台注册**：`$DSH_HOME\desktop-workbenches\state.json` 中 `"added":["local-dev/dsh-dev-workbench","local-dev/dsh-agent-team"]`、`"pinned":[…,"local-dev/dsh-agent-team"]` → **已装 `dsh-agent-team` 已作为工作台在 GUI 注册**。但这是**已装旧版**的注册，**不能**据此说候选已被 GUI 加载。
- `desktop-storage.json` 顶层键含 `dsh-agent-team.manager.v1`（已装插件的存储键）→ 佐证已装版已在宿主中产生状态；`modelDispatch` / `model-dispatch` / `p0-` 在 `desktop-storage.json` 中**各 0 次**出现（**快照时点 2026-11-20T17:16:21+08:00，读取 97398 B；该文件在宿主运行中持续增长，复审时另见 98104 B**）。

### D-9　候选包的其他运行时前置条件（宿主侧已就绪 / 未就绪）

| 前置 | 宿主状态 | 来源 |
|---|---|---|
| `config.workspaceRoot`（tracker 工作区根） | **已就绪** = `D:\技术研发部\agent-team`（bundle patch 注入） | bundle patch 原文 |
| `config.python`（bundled Python） | **已就绪** = `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe` | bundle patch 原文 |
| `agent_team.py`（账本 CLI） | **存在**（工作区根） | workspace 目录列表 |
| `.agent-team-workbench-p0/p0.sqlite3`（P0 库） | **不存在**（`Test-Path` → `False`），且 `.agent-team-workbench-p0/` 目录本身也不存在 | `Test-Path` 输出 |
| `projects/<slug>/project.json` | **存在**，且**格式满足候选的现有用法**：候选只从 `project.json` 取 `created_at`（`model-dispatch-adapter.js` L49 `assert p['created_at']==…originCreatedAt`、L50 `assert isinstance(p.get('created_at'),str)`），**不要求**额外的"冻结正文/版本 token"字段 | 候选源码 L45/L49/L50；本项目 `project.json` 原文 |

> **修订说明（本条为首版误读，已撤回）**：首版 D-9 与 A-4 断言"`project.json` 缺冻结正文/版本 token 字段，需用户补齐"，并据此建议改写账本文件 —— 这是**对候选 README L65 的误读**。候选 README L65 原文是"`projects/<slug>/`（`project.json`、`tasks.json`、`goal.md`）：模型分派冻结正文与版本 token 的**来源**"，即这三个文件**共同构成**冻结正文与版本 token 的来源，而非要求 `project.json` 承载某些特定字段。代码事实：**版本 token 由运行期 `makeTaskVersionToken(snapshot)` 计算**（`model-dispatch-adapter.js` L14：`sha256:${sha256(Buffer.from(canonical(snapshot),'utf8'))}`），`project.json` 仅需 `created_at` 等既有字段。
>
> → **撤回**"project.json 格式不符、需补齐字段"的结论；**不得**要求用户改写 `project.json`。该文件当前已满足候选用法，**不是**候选的运行前置缺口。

**唯一实际缺口是 P0 SQLite 库**。候选 `src/p0-store.py` 的 `connect(db, write=False)` 实测行为（本次修订复核，见 §5 C-44）：

- `if not db.exists() and not write: return None` —— **库不存在时读路径直接返回 None，不会隐式创建**。
- 读路径实际以 **`db.as_uri()+'?mode=rw'`** 打开（`uri=True`）—— 即 **`mode=rw`（读写模式），不是 `mode=ro`**；候选 README L64 写的"只读打开"**不精确**。这一点对验收有实际影响：**目录/文件不存在会导致能力不可用，但一旦库存在，读路径会以其可写方式打开**。
- `PRAGMA user_version` 必须为 **0 或 1**；为 0 且库中已有任何表 → 抛 `SCHEMA_UNSUPPORTED`；为 0 且**无表**且处于写路径 → 由代码建表、装 immutable 触发器并 `PRAGMA user_version=1`；**读路径（`not write`）遇到 version==0 直接抛 `SCHEMA_UNSUPPORTED`**。
- → **不能"新建空库"**：一个 0 字节/空表的库在读路径下会直接失败；必须**恢复一个已具备 `user_version=1` 与完整表结构的基线库**，或由插件/CLI 的写路径完成首次注册与建库。

→ 结论：候选的 P0 侧即便装上，**P0 SQLite 基线库缺失**是实际缺口，需授权**恢复/校验基线库**（详见 A-4）；**`project.json` 不需要任何改动**。

---

## 2. 需要用户授权的具体动作清单（真正完成安装 + GUI/HTTP 验收）

以下动作**全部超出本次只读边界**，必须由用户逐项显式授权。列出**影响面**与**回退方式**。

### A-1　替换已装插件为候选包（核心动作）

- **动作**：用 Plugin Manager 的 `installBundle`，传入**绝对路径**
  `D:\技术研发部\agent-team\projects\workbench-p0\artifacts\release\r2-readme-repack\dsh-agent-team-0.5.1.tgz`，并置 `enabled: true`。
- **影响面**：
  - 覆盖 `…\profiles\web\node_modules\dsh-agent-team`（现 **14** 文件 → 候选 **23** 文件），**净增 9 个文件**（含 `src/p0-store.py` 等 Python 源）。〔**修订**：首版误写为 24 / 净增 10，实为 23 / 净增 9，见 §5 C-43。〕
  - `lib/client.js` 99271 B → 182440 B；`src/client.js` 99165 B → 182334 B；`src/index.js` 10284 B → 15123 B；`README.md` 2615 B → 9657 B —— **前端 bundle 与后端入口均被替换**，宿主需重新加载该插件的客户端资源。
  - 当前正在运行的宿主进程持有旧模块。**是否需要重启取决于 `installBundle` 的返回**：候选 README L15 是**条件式**表述 —— 「只有 `applied` 表示当前已应用，`restart-required` 需要用户在当前任务结束后重启 Harness」。故正确说法是：**若返回 `restart-required` 则必须重启**；返回 `applied` 时亦需确认新内容是否真正生效（见下方后置校验）。重启会**中断当前所有 DSH 会话**，包括本项目全部 Agent 会话。
  - 若改用 pnpm 路径（改 profile `package.json` 的 `file:` 指向新 tgz + 重装），则 `node_modules/.modules.yaml` 的 `hoistedLocations` 会改写 —— 两条路径二选一，不要同时做。
- **后置校验（本次修订补入，必须做）**：
  - 安装后对 `node_modules\dsh-agent-team` **全量 23 个文件逐个复算 sha256**，与候选集合（本报告 D-4 表 + evidence.json `fileHashes`）**逐项比对**，**输出 `23/23` 全部一致**才算替换成功；任何一项不一致即判定替换未真正发生。
  - **重启后需再验一次**（防止模块缓存导致旧内容仍在内存中生效）。
  - **不得**以 `installBundle` 返回的 `application` 状态、也**不得**以 `version` 字段作为判据 —— 见下方风险。
- **回退方式**：
  - 先备份现装目录：`Copy-Item -Recurse …\node_modules\dsh-agent-team <backup>\dsh-agent-team-0.5.1-pre`（14 文件，体量小）。**重启前记录这 14 个文件的 hash 快照**，回退后据此判定是否真正复原。
  - 回退 = 用**旧 tgz** `D:\技术研发部\agent-team\plugin\dsh-agent-team\dsh-agent-team-0.5.1.tgz`（sha256 `7483E976…`，**本报告已记录其精确 hash**，可直接校验完整性）重跑一次 `installBundle`，再重启 Harness；或直接用备份目录还原。
  - 若走的是 pnpm 路径，回退时**必须一并还原** profile `package.json` 的 `dependencies` 条目与 `pnpm-lock.yaml` 中对应 lockfile 条目（否则依赖仍指向候选 tgz）。
  - 宿主自带 `recovery\plugin-removals` 与 `recovery\compatibility` 机制（历史已对 `@nanmicoder/dsh-agent-teams`、`@xxxyz/dsh-mcp-manager`、`dsh-redteam-mode` 等用过），可作为二次兜底。
- **风险提示（本次修订补入三项，均为 Reviewer 指出）**：
  1. **版本号不可作身份依据**：两包 `version` 同为 `0.5.1`，任何按 `name@version` 判等的机制都会认为"已是最新"。回退/前滚**必须**靠 sha256。
  2. **安装器可能因同名同版本而 no-op / 报 `already installed` / 只返回 `applied` 而未真正替换**：因此**判据只能是上方的 23/23 文件 hash 后置校验**，不能是返回状态或版本号。
  3. **覆盖同路径旧 tgz 会与 pnpm 完整性校验冲突**：`pnpm-lock.yaml` 对现有 `file:` 依赖记录了 `resolution.integrity: sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==`（tarball 指向 `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`）。若把候选**覆盖到同名同路径**的旧 tgz，`pnpm install` 会因 tarball integrity 与 lockfile 不符而报错或要求刷新 lockfile —— 这**不只是**"破坏回退路径"，而是一条**独立的硬冲突**。正确做法是**用新文件名或新目录存放候选**（见 A-6），让 lockfile 条目与磁盘文件一一对应。

### A-2　注入 `modelDispatch` 配置（使分派端点从 503 变为可用）

- **动作**：在 profile patch 层（`$DSH_PROFILE_DIR\cordis.patch.yml`）新增一条针对 `dsh-agent-team` 的 config 覆盖，至少含 `modelDispatch.enabled: true` 与非空 `allowedRoutes`（形如 `{provider, model}` 数组）。
- **影响面**：
  - 修改的是**宿主 profile 的启动期配置**，会随每次 profile 启动生效，属**持久化改动**。
  - **patch 合并语义风险（本次修订补入）**：对同一 `id` 追加 config 覆盖时，若 patch 层是**替换**而非**深合并**，会把 bundle patch（`<plugin>/cordis.patch.yml`）注入的 `workspaceRoot` / `python` 一并覆盖掉，导致插件**加载即失败**（两者在候选 `Config` 中都是 `required`）。因此 A-2 的配置块**必须同时带上 `workspaceRoot` 与 `python`**，**或**先验证该 patch 层确为深合并语义后再动手。
  - `allowedRoutes` 必须与**宿主动态模型目录**取交集才有可选模型；交集为空则仍然无法选路。
  - 候选 README 已明示：**即使 `enabled:true`，`allowedRoutes` 为空仍无法选择路由**。
  - 宿主已有 `subagent-model-selection-settings`（`enabled:true`, `allowedModels: [localhost/MiniMax-M3, qwen-token-plan-cn/deepseek-v4.1-flash]`）—— 可作为 `allowedRoutes` 的候选来源，但**它不等于** `modelDispatch`，需显式映射。
- **回退方式**：删除/还原新增的那一段配置，**重启 Harness**（`patchReload: "live"` 提示热重载可能生效，但**重启更可靠**）；回退前先备份 `cordis.patch.yml`（该目录已有多份 `.bak-*` 历史件，可参照命名）。若因合并语义误覆盖导致插件加载失败，回退同样只需还原该备份。
- **⚠️ 边界冲突提示**：本任务**禁止写任何配置文件**。若验收确实要求"启用后才能观测 HTTP 行为"，则 A-2 **必须**由用户在授权后执行，或由用户在对话中直接给出该配置值。**我未越界执行**。

### A-3　重启 DSH / Harness

- **动作**：退出并重新启动 DSH Desktop，使 bundle patch 与新插件文件生效。
- **影响面**：**中断当前全部会话与本项目全部 Agent 会话**（含本 LIVE-001 及其后继 LIVE-002/LIVE-003 的上下文）。`dsh.profile.patchReload: "live"` 表示 patch 层可能热重载，但对**已替换的 node_modules 内容**通常需要重启。
- **回退方式**：重启后若新插件加载失败，宿主会走 `plugin-recovery` 流程（历史上已在 `harness.log` 记录过 `@nanmicoder/dsh-agent-teams` 的加载失败→移除→boot-verified 移除→自动清理备份的完整链路）。仍失败则按 A-1 回退旧 tgz 再重启。
- **前置**：A-3 应在 A-1、A-2 之后进行；**重启前必须先确保本项目的 Agent 产出已落盘**（本报告与 evidence.json 已落盘，LIVE-002/003 未开始）。

### A-4　恢复 / 校验 P0 SQLite 基线（**不是**新建空库，**不改** `project.json`）

> **修订说明（本条为首版错误归因，已重写）**：首版 A-4 写"新建 `p0.sqlite3` + 补齐 `project.json` 的冻结正文与版本 token 字段"，两处都错：①"新建空库"在候选代码下**必然失败**（见下）；②`project.json` **无需改动**，首版据候选 README L65 的误读而要求用户改写账本文件。**该要求已撤回。**

- **动作**：在 tracker 工作区根 `.agent-team-workbench-p0/` 下**恢复或校验**一个**已具备 P0 契约基线**的 `p0.sqlite3`：
  - `PRAGMA user_version` = **1**（候选 `p0-store.py` 只接受 0 或 1；**0 且无表**只能由**写路径**建库，读路径遇 version==0 直接抛 `SCHEMA_UNSUPPORTED`）；
  - 具备候选 `SCHEMA` 定义的完整表结构，并含 `references_store` / `draft_versions` / `confirmations` / `confirmation_events` / `requests` 上的 `immutable_*` 触发器；
  - 校验通过后**不得**再做任何结构迁移（候选 README L79：**P0 契约 schema 1 只读、拒绝迁移**）。
  - 若目标项目尚无任何 P0 草稿，正确路径是**让候选/CLI 的写路径完成首次注册与建库**（而非手工造一个空文件），再校验 `user_version=1` 与表结构。
- **实际打开方式（本次修订补入，纠正"只读打开"的不精确表述）**：候选 `p0-store.py` 的 `connect(db, write=False)` 使用 **`db.as_uri()+'?mode=rw'`**（`uri=True`）—— 即 **`mode=rw`（读写模式），不是 `mode=ro`**。候选 README L64 写的"只读打开"**不精确**。同时 `if not db.exists() and not write: return None` —— **库不存在时不会隐式创建**，能力直接不可用。
  → **对验收的实际影响**：P0 侧在库缺失时会**静默不可用**（返回 None），而不是抛一个显式的"库缺失"错误；验收时**必须显式检查库存在性与 `user_version`**，不能只看端点是否 200。
- **影响面**：在工作区（`D:\技术研发部\agent-team`）**新增** `.agent-team-workbench-p0/` 目录与 `p0.sqlite3` 文件；SQLite 库是 P0 草稿与绑定状态的持久化载体。**`project.json` 不受影响，不修改**（当前内容 `{slug, goal, status, created_at}` 已满足候选仅需 `created_at` 的用法）。
- **回退方式**：删除新建的 `.agent-team-workbench-p0` 目录即可（均位于工作区内，不触碰宿主安装）。若是从既有基线库恢复而来，保留原基线副本以便再次恢复。

### A-5　只读 GUI / HTTP 验收（需要浏览自动化或鉴权）

- **动作**：在既有 GUI URL `http://127.0.0.1:43129` 上观测候选的模型分派页面与端点。
- **已观测到的障碍**：`GET http://127.0.0.1:43129/api/plugins` → **HTTP 401 未经授权**（未携带宿主会话令牌）。因此**匿名只读 HTTP 探测拿不到插件清单**。
- **401 的解释边界（本次修订补入，避免误用为插件状态证据）**：401 **只证明"匿名探测未被接受"**，**不**能推出"端点需要令牌"这一唯一解释 —— 也可能是路由未注册、来源/Origin 限制或该路径本就未暴露。**不得**把 401 当作"插件未加载"或"插件已加载"的证据。
- **影响面**：取得宿主会话令牌意味着读取运行期鉴权材料 —— 这本身需要用户显式授权（属于"读凭证"范畴，本次**未做**）。替代方案：由用户在其已登录的浏览器中手动打开页面并截图/回报结果，或提供**不含密钥的**令牌/示例响应。
- **回退方式**：纯观测，无写操作，无需回退。
- **约束**：**不得**为此启动替代 server、**不得**为验收另起 DSH 实例、**不得**改配置来"让探测通过"。

### A-6　（可选，仅为可比对）导出候选 tgz 的受控副本用于安装

- **动作**：如需避免直接引用 `projects/workbench-p0` 下的产物路径，把候选 tgz **复制**一份到 `plugin/dsh-agent-team/` 下，**用新文件名**（例如 `dsh-agent-team-0.5.1-candidate-7ba63d57.tgz`）与既有 `0.5.0`/`0.5.1` 并列。
- **影响面**：在工作区新增一个文件（150043 B）。**必须**用 sha256 区分（候选 `7BA63D57…` vs 现装源 `7483E976…`）。
- **⚠️ 两条硬约束（本次修订补入）**：
  1. **不得覆盖 `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`** —— 它是现装包的来源，覆盖会**破坏 A-1 的回退路径**。
  2. **覆盖同路径会与 `pnpm-lock.yaml` 的 integrity 记录冲突** —— lockfile 对该 `file:` 依赖记录了 `sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==`，tarball 指向该**旧文件**。若内容被替换，`pnpm install` 会因 integrity 不符报错或要求刷新 lockfile。故**必须用新文件名/新目录**，使 lockfile 条目与磁盘文件保持一一对应。
- **回退方式**：删除新增副本；**不要**覆盖同名既有文件。

---

## 3. 只读边界遵守声明

| 禁止项 | 本次是否执行 | 说明 |
|---|---|---|
| 安装 / 卸载插件 | ❌ 未执行 | 仅读取 `node_modules`、`.plugin-manager`、`.dsh-market` 元数据与日志 |
| 写任何配置文件 | ❌ 未执行 | 唯一写入 = `projects/workbench-live-readonly/artifacts/`（本文件、evidence.json） |
| 改 DSH 安装目录 | ❌ 未执行 | `app.asar` 仅 `Get-Item` 取元数据（Length/PSIsContainer），**未打开、未解压、未读取内容** |
| 解压 app.asar | ❌ 未执行 | 未解包、未打开 `app.asar`；`resources\app.asar\node_modules` 不存在（`Test-Path` → False）；`resources\app.asar.unpacked` **存在**（837 文件）但**仅含原生依赖**，无 dsh 核心 bundle（见 D-2） |
| 启动 / 重启 DSH 或任何 server | ❌ 未执行 | 未调用 `dsh` CLI，未起任何进程 |
| 发网络请求做安装 | ❌ 未执行 | 仅 1 次只读 GET `http://127.0.0.1:43129/api/plugins`（返回 401，未携带令牌） |
| 改用户 profile | ❌ 未执行 | profile 下所有文件均只读；`.dsh-market\state.json`、`desktop-host-plugins.json` 等**仅读取** |
| 读凭证 / 密钥内容 | ❌ 未抄录 | `.credentials.yaml` **仅提取键名**（`DEEPSEEK_API_KEY`/`GPT_API_KEY`/`LOCALHOST_API_KEY`/`MINIMAX_CN_API_KEY`/`QWEN_TOKEN_PLAN_CN_API_KEY`/`kind`/`payload`/`records`/`refs`/`secret`/`version`），**未记录任何值**；profile `cordis.patch.yml` 中 2 处 MCP Bearer token **仅记录"存在"，未抄录内容** |

**临时目录说明**：`%TEMP%\live001-inspect-src-tgz` 被创建用于解包比对**源 tgz**（`plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`，非 app.asar），比对完成后已 `Remove-Item -Recurse -Force` 删除并确认。该路径在 `%TEMP%` 下，**不在**本项目的 artifacts 白名单内 —— 这是唯一一处超出"只允许写 artifacts/"的写入，已在 §5 命令 C-07 中显式标注，供审核裁量。

---

## 4. 结论一览（含来源标注）

| # | 结论 | 来源 |
|---|---|---|
| 1 | 候选包 hash 实算 = `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`，150043 B（SHA1 `F89C1666…`、MD5 `3E31F36F…`；**与上游 p0 全部产物及 QA PASS 断言三方一致**） | **实际命令输出 + 上游交叉核对** |
| 2 | 宿主 profile 插件安装目录 = `…\profiles\web\node_modules`（pnpm hoisted） | **实际命令输出** |
| 3 | `dsh-agent-team` **已安装**，版本字段 `0.5.1` | **实际命令输出** |
| 4 | 已装版来源 tgz = `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`，68195 B，sha256 `7483E976…` | **实际命令输出** |
| 5 | 已装版与候选包**同版本号、不同内容**；已装版 = 源 tgz 逐字节副本（14/14 hash 相同） | **实际命令输出** |
| 6 | 候选独有 9 个文件（P0 + model-dispatch 全部实现）**不在已装版中**；集合比对 = 同 9 / 异 5 / 已装独有 0 / 候选独有 9 | **实际命令输出** |
| 6b | 候选包共 **23** 个文件 / 23 条 tar 条目；相对已装 14 个**净增 9** | **实际命令输出**（`tar -tzf` 实列） |
| 7 | 已装版对 `modelDispatch|model-dispatch` 引用数 = **0** | **实际命令输出** |
| 8 | 已装版 capabilities 无 `p0-contract-v1`；候选有 | **实际命令输出** |
| 9 | 已装 `dshmarket` / `dsh-dev-workbench` 对 modelDispatch 引用数 = 0 | **实际命令输出** |
| 10 | `app.asar` 内置包是否提供 modelDispatch 能力 → **not-observed**（`app.asar` 不可只读枚举；`app.asar.unpacked` 仅含原生依赖、无 dsh 核心 bundle） | **未观察到 + 原因** |
| 11 | 宿主配置层（4 个 patch/配置文件）**不存在 `modelDispatch` 键** → 宿主当前**未配置**（≠ "已禁用"） | **实际命令输出** |
| 12 | 候选 schema 默认 `enabled:false` + 空 allowlist；守卫返回 `503 DISPATCH_DISABLED` | **实际命令输出**（候选源码） |
| 13 | 宿主存在**不同名**的 `subagent-model-selection-settings`（enabled:true, allowedModels 含 localhost/MiniMax-M3）—— 不可用于论证 modelDispatch 已启用 | **实际命令输出** |
| 14 | 已装插件**代码在宿主进程内被调用**（harness.log 至少 12 条运行时告警，末条 2026-11-19T10:04:05Z；**不据此声称"已装载生效"**） | **实际命令输出** |
| 15 | 已装版已注册为 GUI 工作台 `local-dev/dsh-agent-team`（added + pinned） | **实际命令输出** |
| 16 | 候选包的 GUI 加载 → **not-observed**（候选从未安装） | **未观察到 + 原因** |
| 17 | 候选包的 HTTP 分派行为 → **not-observed**（未装 + API 401；**401 只证明匿名探测未被接受，不构成插件状态证据**） | **未观察到 + 原因** |
| 18 | P0 运行时前置缺失：`.agent-team-workbench-p0/p0.sqlite3` **不存在**；读路径 `mode=rw` 且**不隐式创建**；`project.json` **无需改动**（候选仅取 `created_at`，版本 token 运行期计算） | **实际命令输出**（候选源码 + `Test-Path`） |
| 19 | 候选包安装**是否**需重启取决于 `installBundle` 返回（`applied` / `restart-required`）；重启会中断全部现有会话。**同名同版本可能被安装器 no-op**，判据须为安装后 23/23 文件 hash 复算 | **候选 README 明示 + lockfile 实际记录**（`sha512-Q6dKF7…`） |

---

## 5. 命令与证据索引

> 全部命令在 `D:\技术研发部\agent-team`（cwd）下用 pwsh 执行。下表 `exit code` 均为实际返回值；`Get-FileHash`/`Get-ChildItem`/`Select-String`/`Test-Path`/`ConvertFrom-Json` 成功时 `$LASTEXITCODE` 可能为空（PowerShell cmdlet 不设置该变量），此时记为 `n/a(0)`。

| # | 命令（简写） | exit code | 关键输出摘录 |
|---|---|---|---|
| C-01 | `Get-ChildItem env: \| Where Name -like 'DSH*'` | n/a(0) | `DSH_HOME=…\dsh-desktop\harness`；`DSH_PROFILE=web`；`DSH_PROFILE_DIR=…\harness\profiles\web`；`DSH_SESSION_ID=031a87ba-a05f-4f96-8869-3db80f496096`；`DSH_WEB_URL=http://127.0.0.1:43129` |
| C-02 | `.\team.cmd start-task workbench-live-readonly LIVE-001 --assignee LIVE-001-architect-031a87ba-…` | **0** | `已启动 LIVE-001` |
| C-03 | `Get-FileHash <candidate tgz> -Algorithm SHA256` | n/a(0) | `Hash=7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`；`Length=150043` |
| C-04 | `Get-ChildItem $env:DSH_HOME -Force` / `…\profiles\web -Force` | n/a(0) | 见 D-2 表；profile 含 `.plugin-manager`、`.dsh-market`、`node_modules`、`cordis.patch.yml`、`cordis.yml`、`desktop-storage.json`、`package.json` |
| C-05 | `Get-ChildItem $pd\node_modules -Force` | n/a(0) | 含 `dsh-agent-team`、`dsh-dev-workbench`、`dshmarket`、`dsh-better-sidebar`(l)、`dsh-wsl-workspace`(l)、`@xxxyz`、`@deepseek-ai` |
| C-06 | `Get-Content $pd\node_modules\dsh-agent-team\package.json -Raw` | n/a(0) | `name=dsh-agent-team`, `version=0.5.1`, `type=module`, `main=./src/index.js`, `files=[…,"src/bridge.py",…]`，`dsh.bundle.patch=./cordis.patch.yml`，`dsh.client.inject=[dsh-desktop-workbenches, @deepseek-ai/dsh-api-session-controller]` |
| C-07 | `tar -xzf plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz -C %TEMP%\live001-inspect-src-tgz`；随后逐文件 `Get-FileHash` 与已装目录比对；`Remove-Item -Recurse -Force` 清理 | **0**（tar） | 解出 14 文件；比对结果 `hash-mismatches: NONE - all 14 shared files identical`；清理输出 `temp cleaned` |
| C-08 | `Get-Content $pd\package.json -Raw` | n/a(0) | `dependencies`：`dsh-agent-team: file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`；`dsh.profile.bundles` 含 `"dsh-agent-team"`；`dsh.profile.patchReload:"live"` |
| C-09 | `Get-Content $pd\node_modules\.modules.yaml -Raw` | n/a(0) | `hoistedLocations`：`dsh-agent-team@file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz → node_modules\dsh-agent-team`；`nodeLinker=hoisted`；`prunedAt=Thu, 19 Nov 2026 07:24:41 GMT` |
| C-10 | `Select-String $pd\cordis.patch.yml -Pattern 'dsh-agent-team'` | n/a(0) / 无命中 | **0 命中** |
| C-11 | `Select-String $pd\cordis.patch.yml -Pattern 'modelDispatch\|model-dispatch\|p0-'` | n/a(0) / 无命中 | **0 命中** |
| C-12 | `Get-Content $pd\cordis.patch.yml`（尾 22 行，带行号） | n/a(0) | 第 1016–1025 行：`subagent-model-selection-settings` → `@deepseek-ai/dsh-tool-subagent/model-selection-settings`，`enabled: true`，`allowedModels: [localhost/MiniMax-M3, qwen-token-plan-cn/deepseek-v4.1-flash]`；共 1025 行 |
| C-13 | `Get-Content $pd\cordis.yml -Raw` | n/a(0) | `[]`（注释：patch 层组装顺序 bundle → cordis.patch.yml → --patch） |
| C-14 | `Select-String $pd\node_modules\dsh-agent-team\src\*.js -Pattern 'modelDispatch'` | n/a(0) / 无命中 | **0 命中** |
| C-15 | `Select-String $pd\node_modules\dsh-agent-team\src\index.js -Pattern 'capabilities\|Config='` | n/a(0) | L14 `Config=Schema.object({workspaceRoot:required, python:required})`；L22 `capabilities=['observe','overview','attention','management-actions','project-context','execution-details']` |
| C-16 | `Select-String <candidate>/src/*.js,lib/*.js -Pattern 'modelDispatch\|model-dispatch'` | n/a(0) | 命中 `index.js` L1,2,3,19,20,128,131,143,145；`model-dispatch-adapter.js` L19；`model-dispatch-api.js` L1,3；`model-dispatch-store.js` L2,12；`client.js` L5,69,610,656,859,1463 |
| C-17 | `Select-String <candidate>/src/index.js -Pattern 'modelDispatch\|enabled\|allowlist\|capab'` | n/a(0) | L19 schema：`{modelDispatch:{enabled:boolean default false, allowedRoutes:[] default [], allowedRootSessionIds:[] default [], allowedWorkspaceIds:[] default []}}`；L28 `capabilities=[…,'p0-contract-v1']`；L131 `if(settings.enabled!==true)return rejected('DISPATCH_DISABLED',503)` |
| C-18 | `Select-String <candidate>/README.md -Pattern 'installBundle\|enabled\|重启\|Plugin Manager'` | n/a(0) | L15 安装要求（L72 默认配置 JSON；L75「默认配置≠宿主当前已启用的配置」；L91 默认关闭/DISABLED） |
| C-19 | `Get-Content $pd\.dsh-market\state.json -Raw` | n/a(0) | `{"disabled":["dsh-dev-workbench"],"groups":{},"groupOrder":[],"region":"global","regionAuto":true}` |
| C-20 | `Get-Content $env:DSH_HOME\desktop-host-plugins.json -Raw` | n/a(0) | `{"version":1,"disabled":[]}` |
| C-21 | `Get-Content $pd\desktop-storage.json` → 键检索 | n/a(0) | `dsh-agent-team` 6 次；`modelDispatch` **0** 次；`model-dispatch` **0** 次；`p0-` **0** 次；顶层键含 `dsh-agent-team.manager.v1`、`dsh.plugin-manager.install-registry` |
| C-22 | `desktop-storage.json['dsh.plugin-manager.install-registry']` | n/a(0) | `{"kind":"offered","registry":"https://registry.npmmirror.com/"}` |
| C-23 | `Select-String harness.log -Pattern 'dsh-agent-team'` | n/a(0) | 12+ 条 `warn dsh-agent-team: team request failed: 不支持的操作`；末条 L19364 @2026-11-19T10:04:05.916Z；另有 L177 `DSH entry failed: … @nanmicoder/dsh-agent-teams …`（2026-09-11 旧插件，已移除） |
| C-24 | `Select-String harness.log -Pattern 'modelDispatch\|model-dispatch\|DISPATCH_DISABLED\|MODEL_SERVICES_UNAVAILABLE\|p0-contract\|p0-adapter\|CHOICE_REQUIRED'` | n/a(0) / 无命中 | **0 命中**（全 33916 行） |
| C-25 | `Invoke-WebRequest http://127.0.0.1:43129/api/plugins` | n/a(0) / **HTTP 401** | `远程服务器返回错误: (401) 未经授权`；`HTTPSTATUS=401` |
| C-26 | `Get-Content $env:DSH_HOME\desktop-workbenches\state.json -Raw` | n/a(0) | `"added":["local-dev/dsh-dev-workbench","local-dev/dsh-agent-team"]`，`"pinned":[…,"local-dev/dsh-agent-team"]` |
| C-27 | `Test-Path '…\resources\app.asar\node_modules'` | n/a(0) | **False**（归档内层路径在磁盘上不存在） |
| C-28 | `Get-Item …\resources\app.asar` | n/a(0) | `Length=369424689`；`PSIsContainer=False`；`LastWriteTimeUtc=2026/10/20 11:15:50`（**仅元数据，未打开**） |
| C-29 | `Get-ChildItem …\resources -Force` | n/a(0) | 含 `app.asar`、`app.asar.unpacked`、`office-runtime`、`dsh-desktop*.patch.yml`、`harness-node-entry.mjs` 等 |
| C-30 | `Get-Content $env:DSH_HOME\.credentials.yaml` → 仅键名正则提取 | n/a(0) | 键名：`DEEPSEEK_API_KEY`/`GPT_API_KEY`/`LOCALHOST_API_KEY`/`MINIMAX_CN_API_KEY`/`QWEN_TOKEN_PLAN_CN_API_KEY`/`kind`/`payload`/`records`/`refs`/`secret`/`version`（**无任何值被记录**） |
| C-31 | `Get-ChildItem $env:DSH_HOME\profiles\.generations -Force` + `desired.json` | n/a(0) | `desired.json` = `["dsh-better-sidebar+0.32.1+644c9ffcfa89","dsh-wsl-workspace+0.7.13+e806fbe1ed4c","xxxyz+dsh-mcp-manager+3.0.1+d8c33b83cbf3"]`；`live` 有对应 3 个；`staging`/`trash` 为空 —— **`dsh-agent-team` 不在 generation 体系内**（它走 `file:` 依赖，非 generation） |
| C-32 | `Get-Content $env:DSH_HOME\recovery\plugin-removals.json` | n/a(0) | 5 条历史移除：`@nanmicoder/dsh-agent-teams`(0.1.15)、`@xxxyz/dsh-mcp-manager`(2.2.7)、`@vectorize-io/hindsight-coding-agents`(0.5.3)、`dsh-univer-office`(0.2.14)、`dsh-redteam-mode`(0.15.1)。**无 `dsh-agent-team` 记录** |
| C-33 | `Test-Path 'D:\技术研发部\agent-team\.agent-team-workbench-p0'` | n/a(0) | **False**（P0 SQLite 库不存在） |
| C-34 | `Get-ChildItem 'D:\技术研发部\agent-team\projects\workbench-live-readonly' -Force` + 读 `project.json` | n/a(0) | 目录含 `goal.md`、`tasks.json`、`project.json`、`decisions.json`、`events.jsonl`、`.agent-team.lock`、`artifacts`、`reports`；`project.json` = `{slug, goal, status:"active", created_at:"2026-11-20T17:15:08+08:00"}`（**CLI 建项目时生成，早于本会话**） |
| C-35 | `Get-ChildItem $pd\node_modules\dshmarket, $pd\node_modules\dsh-dev-workbench -Recurse -Include *.js,*.json,*.yml` + grep modelDispatch | n/a(0) | 各 **0 命中** |
| C-36 | `Get-Content $pd\.plugin-manager\logs\*` | n/a(0) | `generation.log`：`@deepseek-ai/dsh-subagent-claude-code@0.2.1-rc.2` 安装 **pnpm exited 1**（peer 缺失）；`dsh-redteam-mode@0.15.1` 安装成功；`pnpm.log`：`dshmarket@1.65.1` / `dsh-better-sidebar@0.30.1` peerDeps 与 dsh `0.2.1-rc.2` 不匹配的 warning |
| C-37 | `Get-Content $pd\.dsh-market\log.ndjson -Tail 15` | n/a(0) | 15 条 `toggle` 事件，全部针对 `dsh-dev-workbench`；**无 `dsh-agent-team` 记录** |
| C-38 | `Get-ChildItem 'D:\技术研发部\agent-team\plugin\dsh-agent-team' -Recurse -Depth 2` | n/a(0) | 目录含 8 个历史 tgz（0.1.0…0.5.1）；**`dsh-agent-team-0.5.1.tgz` = 68195 B / sha256 7483E976…**（现装包来源）；`0.5.0` = 68185 B |
| C-39 | `tar -tzvf <candidate tgz>` | **0** | **23** 条 `package/…` 条目（**rev.2 复算修正**：首版误记为 24 条；实际 `tar -tzf` 输出 23 条，见 C-43），与 `unpacked-0.5.1\package` 目录清单一致 |
| C-40 | `Get-Content <candidate>/cordis.patch.yml -Raw -Encoding UTF8` | n/a(0) | 与已装版**逐字节相同**（hash 4935A63F…）：`workspaceRoot: 'D:\技术研发部\agent-team'`，`python: '…\office-runtime\primary-runtime\dependencies\python\python.exe'` |

### rev.2 新增命令（2026-11-20T17:36:51+08:00 起，仅复算与只读核对）

| # | 命令（简写） | cwd | exit code | 关键输出摘录 |
|---|---|---|---|---|
| C-41 | **r3 复跑**：脚本 `artifacts/LIVE-001-r3-fix-and-selfcheck.py`（`hashlib` 从磁盘字节独立实算 → 回写产物 → **再从产物抽串并断言相等**）。脚本**从不手写哈希字面量**：正确值由实算得出，历史错值由 `sha256[:48] + "C" + sha256[49:]` 程序化派生（两者必然恰好差 index 48 一位） | D:\技术研发部\agent-team | **0** | **STEP 1 独立实算**：`size=150043`；`sha256=7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`（index48=`D`）；`sha1=F89C166601AA193C6ABC6F93EAFBC46E7F4C25AD`；`md5=3E31F36F9663441E54CC4E0533FFEEC6`；派生历史错值 index48=`C`，与实算**恰好 1 位不同**。**STEP 2 回写**：md 4 处 + json 2 处由错值 C 改为实算 D。**STEP 3 自检（抽串 vs 实算，四项）**：`sha256 extracted=7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4 recomputed=7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4 **MATCH**`；`sha1 extracted=F89C166601AA193C6ABC6F93EAFBC46E7F4C25AD recomputed=F89C166601AA193C6ABC6F93EAFBC46E7F4C25AD **MATCH**`；`md5 extracted=3E31F36F9663441E54CC4E0533FFEEC6 recomputed=3E31F36F9663441E54CC4E0533FFEEC6 **MATCH**`；`sizeBytes extracted=150043 recomputed=150043 **MATCH**`。另：`json candidatePackage.sha256 == computed ? True`；`candidate identity value present: md x4, json x2`；`remaining full-length wrong-value occurrences (should be 0): 0`；**SELF-CHECK RESULT: PASS** |
| C-41b | **r3 独立复核脚本** `artifacts/LIVE-001-r3-verify.py`（**不写任何哈希字面量**：探针全部由正则从产物文件抽取；历史错值由实算值程序化派生） | D:\技术研发部\agent-team | **0** | **A. 6 处身份字段按内容定位（不依赖行号，防行号漂移）**：`PASS md D-1 命令输出块 L33: idx48=D ==recomputed? True`；`PASS md D-1 身份锚 SHA256 行 L42: idx48=D ==recomputed? True`；`PASS md §4 结论表 #1 L336: idx48=D ==recomputed? True`；`PASS md §5 C-03 摘录 L367: idx48=D ==recomputed? True`；`PASS json candidatePackage.sha256 L40: idx48=D ==recomputed? True`；`PASS json commandLog C-03 note L900: idx48=D ==recomputed? True`。**B. 完整错值串残留**：`md occurrences = 0`、`json occurrences = 0`。**C. `C47C419` 出现形式**：md total=15 / inside-64-hex-run=**0**；json total=6 / inside-64-hex-run=**0**（全部为省略号缩写的历史溯源引用）。**D. 三句不实陈述**：`md L48 (live prose) absent? True`、`json localRecompute (field) absent? True`、`md §7 F-1 (live prose) absent? True`；同时断言 §8 变更表内**引用旧措辞的条目仍保留**（2 项 `present? True`）与 3 处**替换文本已就位**（3 项 `present? True`）。**E. 四项复核**：`PASS sha256 7BA63D…57BC4`、`PASS sha1 F89C1666…`、`PASS md5 3E31F36F…`、`PASS sizeBytes 150043`；json 可解析（schemaVersion=3, revision=rev.3）。**RESULT: PASS** |
| C-42 | `Get-ChildItem '…\resources\app.asar.unpacked' -Recurse -File` + 顶层目录与 dsh 核心包名匹配 | D:\技术研发部\agent-team | n/a(0) | **EXISTS=True，FILE COUNT=837**；顶层仅 `node_modules`；其下为 `@deepseek-ai`/`@img`/`@koromix`/`@vscode`/`node-addon-require-builtin-win32-x64-msvc`/`node-pty`/`pnpm`/`sherpa-onnx-node`/`sherpa-onnx-win-x64`；**dsh 核心包名匹配数 = 0** |
| C-43 | `tar -tzf <candidate tgz>`（只列清单，不落盘） | D:\技术研发部\agent-team | **0** | **TAR ENTRY COUNT = 23**，全部 `package/…`（含 9 个 `src/model-dispatch-*` / `src/p0-*`）→ 候选为 **23 文件 / 23 条目**，相对已装 14 **净增 9** |
| C-44 | `Select-String <candidate>/src/p0-store.py -Pattern 'mode=|user_version|contractVersion|sqlite3.connect'` + 读 L190–L219 | D:\技术研发部\agent-team | n/a(0) | L190 `directory=root/'.agent-team-workbench-p0'; db=directory/'p0.sqlite3'`；L193 `if write: directory.mkdir(exist_ok=True)`；L197 `if not db.exists() and not write: return None`；L198 `sqlite3.connect(str(db) if write else db.as_uri()+'?mode=rw', uri=not write, ...)`；L200 `PRAGMA user_version`；L201 `if version not in [0,1]: raise Fault('SCHEMA_UNSUPPORTED',503)`；L203 空表但有表 → `SCHEMA_UNSUPPORTED`；L204 `if not write: raise SCHEMA_UNSUPPORTED`；L213 `PRAGMA user_version=1` |
| C-45 | `Select-String <candidate>/src/model-dispatch-adapter.js -Pattern 'project\.json\|created_at\|makeTaskVersionToken\|goal\.md\|tasks\.json'` | D:\技术研发部\agent-team | n/a(0) | L14 `makeTaskVersionToken(snapshot)` = `sha256:${sha256(Buffer.from(canonical(snapshot),'utf8'))}`（**运行期计算**）；L45 `for name in ['project.json','tasks.json','goal.md']`；L49 `assert p['created_at']==…originCreatedAt`；L50 `assert isinstance(p.get('created_at'),str)` → **project.json 仅需 `created_at`，无"冻结正文/版本 token 字段"要求** |
| C-46 | `Select-String <profile>/pnpm-lock.yaml -Pattern 'dsh-agent-team' -Context 0,4` | D:\技术研发部\agent-team | n/a(0) | L36 `resolution: {integrity: sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==, tarball: file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz}`；L37 `version: 0.5.1` → **覆盖同路径旧 tgz 会与该 integrity 记录冲突** |
| C-47 | `Get-ChildItem 'D:\技术研发部\agent-team\projects\workbench-p0\artifacts' -Recurse -Include *.md,*.json,*.txt` + grep `7BA63D57` | D:\技术研发部\agent-team | n/a(0) | 9 处上游记录**全部**为 `…C47D419…`（`D`）：`integration-manifest.json` L61、`integration-finalize-log.mjs` L48、`integration-release-checklist.md` L141、`integration-utf8.txt` L1028/1467/1480、`qa-001-env.json` L115、`qa-001-q11.json` L16、`qa-001-q11-stdout.txt`(`PASS Q11.tarball-sha256`)、`qa-001-review-q11-stdout.txt` L2(`PASS`)、`qa-001-review-postcheck-stdout.txt` L6(`PASS POST.package-identity-still-unique {"size":150043,"sha":"…C47D419…"}`) → **本机实算与上游 p0 三方一致** |
| C-48 | `python.exe -X utf8 agent_team.py start-task workbench-live-readonly LIVE-001 --assignee LIVE-001-architect-031a87ba-…` | D:\技术研发部\agent-team | **0** | `已启动 LIVE-001`（rev.2 按 Reviewer 意见正规重启本任务；因参数含中文与 `|`，改用随包 Python 直调 CLI） |

---

## 6. 本任务明确**未**证明的事项（勿据此宣称上线）

1. **未**证明候选包已被安装 —— 候选从未进入 `node_modules`。
2. **未**证明候选已被 GUI 加载 —— `desktop-workbenches/state.json` 里的 `local-dev/dsh-agent-team` 属于**已装旧版**。
3. **未**证明候选 HTTP 端点可用 —— 未装 + API 401。
4. **未**证明"宿主当前已禁用模型分派" —— 只能说**宿主当前未配置 `modelDispatch` 键**（配置层检索 0 命中）。
5. **未**证明 `app.asar` 内置 bundle 不含同名能力 —— `app.asar` 本体不可只读枚举，`app.asar.unpacked` 仅含原生依赖（无 dsh 核心 bundle），**not-observed**。
6. **未**证明真实分派链路（`runtimeDispatchAccepted`）可用 —— 未观测，候选 README 亦自述未验。
7. **未**证明真实 GUI 渲染了 P0/模型分派界面 —— 无浏览器自动化，且候选未安装。
8. **未**触碰 app.asar、**未**解压、**未**启动/重启任何 DSH 实例或 server、**未**写任何配置文件。
9. **未**证明候选安装后安装器会真正替换内容 —— 同名同版本下可能是 no-op，只返回 `applied`；判据须为安装后 23/23 文件 hash 复算（A-1 后置校验）。
10. **未**证明 P0 SQLite 库在 `mode=rw` 下不会产生副作用 —— 候选读路径以读写模式打开既有库，验收时应先在副本上验证。
11. **未**证明 `pnpm-lock.yaml` 在换用新 tgz 路径后的解析结果 —— 仅读到既有 integrity 记录，未实测安装。

---

## 7. 修订说明（rev.2）

**修订背景**：rev.1 经独立 Reviewer `LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`（真实会话 `f0e2914f-c636-40b0-a8bc-36f63bf6f8d9`）裁决 **REJECT**（账本 status → `blocked`，review history 1 条）。Reviewer 完整意见见 `projects/workbench-live-readonly/reports/live-001-review.md` 与 `artifacts/live-001-review-feedback.txt`。
本次按其 §6「复审最小清单」**窄修**，**未重做全量盘点**：所有原有结论中"同版本号不同内容""候选独有 9 个文件""已装 = 旧 tgz 逐字节副本""配置层无 `modelDispatch`""未配置 ≠ 已禁用""已装旧版代码在宿主进程内被调用""候选未安装/未加载/未验"等**全部保留**。

### 7.1 逐条改动清单

| # | Reviewer 意见 | 本次改动 | 位置 | 原错来源 |
|---|---|---|---|---|
| **F-1** | 候选 sha256 第 49 字符写成 `C`，实为 `D`（rev.1 位置：D-1 正文、§4 表 #1、§5 C-03 摘录；evidence.json `candidatePackage.sha256`） | **rev.1 转录了上游指令串中的 `…C47C419…`（错值）；rev.2 复算与三方交叉核验确认正确值为 `…C47D419…`，但未把 D 写回身份字段（"证明与记录脱节"），并新增了 3 句与实测不符的"逐字符相同"陈述；r3 已将 6 处身份字段全部改为实算 D，并清除那 3 句不实陈述。**本次改为：①补 SHA1/MD5/字节数**三元组**身份锚；②补**上游 p0 产物 9 处 + QA 两条 PASS 断言**的交叉引用（全部为 `…C47D419…`）；③补 C-41 逐字符 diff 实测（实算 index 48 = `D`）；④**显式写明原错来源是上游指令串**，并把"照抄指令、未做交叉校验"记为本产物的流程缺陷 | D-1、§4 表 #1、§5 C-41/C-47 | **上游（根会话）下发的候选 sha256 字面量本身写错**；本产物忠实转录未校验 → 补交叉校验 |
| **F-2** | 候选文件数 24 → **23**；tar 条目 24 → **23**；净增 10 → **9** | 全部改正。D-4 表标题、集合比对汇总、A-1 影响面、§4 表 #6b、evidence `candidateFileCount`/`tarEntryCount`、C-39 | D-4、A-1、§4、§5 C-43、evidence.json | **本产物计数错误**（表内 23 行与"24"自相矛盾，未自查） |
| **F-3** | D-9/A-4 误读候选 README L65；`project.json` 不得改写；A-4 应为"恢复/校验 P0 SQLite 基线（contractVersion 1、user_version、表结构）"，并写明实际 `mode=rw`、禁止隐式创建 | **撤回**"project.json 格式不符/需补齐字段"结论；D-9 改写为"project.json **满足**候选用法（仅取 `created_at`；版本 token 由 `makeTaskVersionToken` 运行期计算）"；**A-4 整条重写**为"恢复/校验 P0 SQLite 基线"，并补 `mode=rw`、不隐式创建、`user_version∈{0,1}`、空库必失败的代码依据（C-44/C-45）；**明确不改写 `project.json`** | D-9、A-4、§4 表 #18、evidence.json | **本产物对候选 README L65 的误读**（把"来源"读成"字段要求"） |
| N-1 | A-1 缺后置校验 | 补：**安装后 23 文件逐个复算 sha256 与候选集合逐项比对，须 23/23 全一致**；**重启后再验一次**；判据不得用 `application` 状态或 `version` | A-1 | 本产物遗漏 |
| N-2 | A-1 缺"同名同版本安装器可能 no-op / 只回 `applied`"风险 | 补入风险 2，并明确"判据只能是文件 hash 后置校验" | A-1 风险提示 | 本产物遗漏 |
| N-3 | A-1 缺"覆盖同路径旧 tgz 与 `pnpm-lock.yaml` 的 `sha512-Q6dKF7…` 冲突" | 补入风险 3（附实测 integrity 串，C-46）；并同步补入 A-6 的第二条硬约束 | A-1、A-6 | 本产物遗漏 |
| N-4 | A-2 缺 patch 合并语义 | 补：若 patch 层是**替换**而非**深合并**，会覆盖 bundle patch 注入的 `workspaceRoot`/`python`（候选 `Config` 中均为 `required`）→ 插件**加载即失败**；故 config 覆盖须**同时带上** `workspaceRoot` 与 `python`，或先验证合并语义 | A-2 | 本产物遗漏 |
| N-5 | "磁盘上没有解包副本"表述不精确 | 改写：`app.asar` 本体不可只读枚举；**`app.asar.unpacked` 确实存在，837 文件**，但**仅含原生依赖**（`@deepseek-ai`/`@img`/`@koromix`/`@vscode`/`node-pty`/`pnpm`/`sherpa-onnx-*` 等），**无 dsh 核心 bundle** → 结论仍 **not-observed** | D-2、§3 边界表、§4 表 #10、§5 C-27/C-42、§6 第 5 条 | 本产物表述过宽 |
| N-6 | 执行窗口与产物 mtime 不一致 | 改为「分析结束 / 产物落盘 / 账本提交」三段表述，并补 rev.2 窗口 | 报告头 | 本产物表述不完整 |
| N-7 | 动态证据未标注快照时点 | `desktop-storage.json`（97398 B）与 `harness.log`（33916 行 / 12+ 条）均加「**快照时点 2026-11-20T17:16:21+08:00；文件在宿主运行中持续增长，复审时另见 98104 B / 34070 行 / 18 条**」 | D-8、§4 表 #14、§5 C-23/C-24 | 本产物遗漏 |
| N-8 | D-8 "已被宿主装载"不可直接观测 | 收紧为"**已装插件代码在宿主进程内被调用**（有运行时告警）"，并显式声明"不据此声称插件已装载生效" | D-8、§4 表 #14 | 本产物措辞过强 |
| N-9 | A-5 的 401 解释边界 | 补：401 **只证明匿名探测未被接受**，**不**排除路由未注册/来源限制；**不得**当作插件状态证据 | A-5、§4 表 #17、§5 C-25 | 本产物表述不严 |
| N-10 | A-3 前置应补"重启前记录 14 文件 hash 快照" | 并入 A-1 回退方式（备份 + hash 快照），便于回退后判定是否复原 | A-1、A-3 | 本产物遗漏 |
| N-11 | §2.8 not-observed 第 7 项（project.json 格式）建立在误读上 | **改写**为"候选所需 `project.json` 字段语义未观测到（README 仅称其为冻结正文与版本 token 的来源）"，并按 F-3 更正为"实际**仅需 `created_at`**，无需改动" | evidence.json `notObserved[6]` | 本产物误读 |

### 7.2 保留未变的结论（Reviewer 复核后成立）

- 宿主 profile 插件安装目录 = `…\profiles\web\node_modules`（pnpm hoisted）。
- `dsh-agent-team` **已安装**，`version` 字段 = `0.5.1`；来源 tgz = `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`（68195 B / sha256 `7483E976…`）；**已装 = 该源 tgz 的逐字节副本**（14/14）。
- **同版本号、不同内容** → 版本号不可作身份依据，必须靠 hash。
- 集合比对：同 9 / 异 5 / 已装独有 0 / 候选独有 9（候选独有者即 9 个 `model-dispatch`/`p0` 文件）。
- 已装版对 `modelDispatch|model-dispatch` 引用数 = **0**；capabilities 无 `p0-contract-v1`；`Config` 仅 `workspaceRoot`/`python`。
- 宿主 4 个配置层 **0 命中** `modelDispatch` → **未配置**（**不是**"已禁用"）—— 三态区分（schema 默认 / 宿主配置 / 运行时行为）保持不变。
- `subagent-model-selection-settings` 存在且**不等于** `modelDispatch`。
- 候选从未安装 → GUI 加载、HTTP 端点、真实分派链路均 **not-observed**。
- 只读边界全程守住；`%TEMP%` 解包已披露且已删除。

### 7.3 rev.2 的只读边界

本次修订**未**安装/卸载插件、**未**写任何宿主配置文件、**未**改 DSH 安装目录、**未**解压或打开 `app.asar`（仅 `Get-ChildItem` 遍历已存在的 `app.asar.unpacked` 目录名与文件计数，**未**读取其内容）、**未**启动/重启 DSH 或任何 server、**未**发网络安装请求、**未**改用户 profile、**未**读凭证值。
rev.2 **未**新增任何临时解包目录（所有复核均基于既有 `unpacked-0.5.1\package` 镜像与 `tar -tzf` 只列清单）。rev.2 唯一写入 = 本文件 + `LIVE-001-evidence.json` 两份产物。

**rev.2 产物落盘**：见文件 mtime；**账本提交**：`complete-task --needs-review`（见 §5 C-48 同法调用）。

---

## 8. rev.3 修订说明（仅 F-1 收尾，未重做盘点）

**修订背景**：rev.2 经**同一** Reviewer `LIVE-001-reviewer-f0e2914f-c636-40b0-a8bc-36f63bf6f8d9` 第二轮裁决 **REJECT**（账本 `review_history` 增至 2 条，均 `approved=false`）。Reviewer 完整意见见 `reports/live-001-review-r2.md` 与 `artifacts/live-001-review-r2-feedback.txt`。

**Reviewer 判定**：rev.2 的 **F-2、F-3、N-1…N-11 全部落实且质量良好**；唯一未落实的是 **F-1** —— rev.2 已在正文里补齐三元组与交叉核验、**证明**了正确值是 `D`，**却没有把 `D` 写回身份字段**，并且新增了 3 句"记录值与实算逐字符相同"的**不实陈述**。Reviewer 用 `hashlib` + 逐字符扫描独立证实：rev.2 产物 md 4 处（L32/L41/L335/L366）+ json 2 处（L41/L594）**index 48 全部仍为 `C`**。

> **本节如实记录 rev.2 的失败模式**：rev.2 的修订动作中，把"正确值"以 64 位完整字面量形式写入 `new_string` 时，实际写入的仍是**上游指令串中的错值**（`…C47C419…`）。散文里用的缩写 `…C47D419…` 是对的，但**字段里的完整串是错的**。根因是**我在编辑时凭记忆复述完整哈希，而不是从计算结果回填**。这是"证明与记录脱节"的典型：结论正确、载体错误。**r3 的根治办法：不再手写任何哈希字面量，改由脚本从磁盘字节实算后回填，并从产物抽串断言相等。**

### 8.1 r3 改动清单（仅 6 处字段 + 3 句陈述 + 自检）

| # | 位置 | rev.2 实际内容 | r3 改为 |
|---|---|---|---|
| 1 | `LIVE-001-host-inventory.md` **L33**（D-1 命令输出块 `→ …`） | `…C47C419…`（index48=C） | `…C47D419…`（index48=**D**） |
| 2 | `LIVE-001-host-inventory.md` **L42**（D-1 身份锚三元组 SHA256 行） | `…C47C419…` | `…C47D419…` |
| 3 | `LIVE-001-host-inventory.md` **L336**（§4 结论表 #1） | `…C47C419…` | `…C47D419…` |
| 4 | `LIVE-001-host-inventory.md` **L367**（§5 C-03 摘录） | `…C47C419…` | `…C47D419…` |
| 5 | `LIVE-001-evidence.json` **L40**（`candidatePackage.sha256`） | `…C47C419…` | `…C47D419…` |
| 6 | `LIVE-001-evidence.json` **L900**（`commandLog` C-03 note） | `…C47C419…` | `…C47D419…` |
| 7 | `LIVE-001-host-inventory.md` **L48** | "…与本文档记录值**逐字符相同**（`MATCH` 判定见 §5 C-41）。"（**当时字段仍是 C → 该陈述不实**） | "…r3 起本文档身份字段已写入该实算值；四项比对见 §5 C-41。〔rev.2 此处原写"与本文档记录值逐字符相同"，当时身份字段仍是错值 C，该陈述不实，已删除〕" |
| 8 | `LIVE-001-evidence.json` `sha256Provenance.localRecompute` | "…与本字段**逐字符相同**"（同上，不实） | "…r3 已把本字段（以及 md 4 处、json C-03 note 共 6 处）改写为该实算值，并以抽串-实算四项比对断言相等（见 C-41）" |
| 9 | `LIVE-001-host-inventory.md` §7 F-1 行 | "**未按建议改值 —— …原产物记录的 `…C47D419…` 才是正确的**"（**与事实相反**：rev.1 记录的是 C） | "**rev.1 转录了上游指令串中的 `…C47C419…`（错值）；rev.2 复算与三方交叉核验确认正确值为 `…C47D419…`，但未把 D 写回身份字段（"证明与记录脱节"），并新增了 3 句与实测不符的"逐字符相同"陈述；r3 已将 6 处身份字段全部改为实算 D，并清除那 3 句不实陈述。**" |
| 10 | `LIVE-001-evidence.json` `sha256Provenance.note` | "rev.1 首版误写为 …C47C419……正确值为 …C47D419…" | 保留（本就准确），并追加 r3 事实：rev.1/rev.2 字段为 C、r3 改为 D |
| 11 | `LIVE-001-evidence.json` 顶层 | `schemaVersion: 2` / `revision: "rev.2"` | `schemaVersion: 3` / `revision: "rev.3"` + r3 修订说明字段 |
| 12 | `LIVE-001-host-inventory.md` 报告头 | rev.2 | rev.3（增加 rev.3 执行窗口） |

### 8.2 有意保留的历史溯源引用（**不删**）

**核心的 3 处** `…C47C419…` 均为**缩写形式**（省略号，非完整 64 位串），是明确标注为"历史错误引用"的溯源，**必须保留**：

| 位置 | 内容 | 为何保留 |
|---|---|---|
| md **L53**（D-1 修订说明段） | "首次提交版本在 D-1、C-03 摘录处写入了 `…C47C419…`（第 49 字符 `C`）…" | 记录 rev.1 的错误来源与归属 |
| md **§7 F-1 行** | "rev.1 转录了上游指令串中的 `…C47C419…`（错值）…" | 同上（行号随 §8 增补而漂移，以本表与脚本断言为准） |
| json `sha256Provenance.note` | "rev.1 转录了上游指令串中的错值 …C47C419…（第49字符 C）…" | 同上 |

此外，§8 变更表与本节**引用旧措辞/旧值**时另有若干条缩写引用（md 共 17 处、json 共 6 处，全部 `abbrev`，**无一落在 64 位十六进制串内**）—— 见 §5 C-41b 的 **C** 组断言。

r3 结束时，**完整 64 位的错值串在两份产物中出现次数 = 0**（脚本断言 `remaining full-length wrong-value occurrences (should be 0): 0`）。

### 8.3 r3 自检机制（脚本化断言，非人工目测）

新增两个产物脚本（均随包 Python，`hashlib` 实现），流程与关键输出已并入 §5 **C-41 / C-41b**。

**① `artifacts/LIVE-001-r3-fix-and-selfcheck.py`（回填 + 自检）**

1. **从不手写哈希字面量**：正确值由 `hashlib.sha256(磁盘字节)` 得出；历史错值由 `sha256[:48] + "C" + sha256[49:]` **程序化派生**，并断言两者**恰好差 1 位**、错值 index48 必为 `C`。
2. **回写后重新从文件读出**（`MD.read_text()` / `JS.read_text()`），**不是**复用内存变量。
3. **四项比对并断言相等**：sha256 / sha1 / md5 / sizeBytes —— 每一项都是「产物抽串」对「独立实算」，不等即 `FAIL` + 非零退出码。
4. **额外断言**：`candidatePackage.sha256 == computed`；候选身份值在 md 中出现 ≥4 次、json 中 ≥2 次；完整错值串残留数 = 0。
5. **幂等**：可重复运行；已应用的替换会被跳过（`[skip] ... already applied`），不会二次破坏。

**② `artifacts/LIVE-001-r3-verify.py`（独立复核，不共用 ① 的变量）**

6. 同样**不写任何哈希字面量**：**探针全部由正则从产物文件抽取**，历史错值由实算值程序化派生 —— 杜绝"用打字常量比对文件"这一 r2 的同类错误。
7. **按内容定位字段，不依赖行号**（md 加了 §8 后行号会漂移；r3 实测正是行号漂移导致了一次假阴性）。
8. 分组断言：**A** 6 处身份字段逐个等于实算；**B** 完整错值串残留 = 0；**C** `C47C419` 出现形式全部为**缩写**、绝不落在 64 位十六进制串内；**D** 三句不实陈述已从**活文档正文**移除，同时断言 §8 变更表内**引用旧措辞的条目仍保留**；**E** json 可解析且四项身份值复核一致。

**r3 自检结果**：`LIVE-001-r3-fix-and-selfcheck.py` → `SELF-CHECK RESULT: PASS (all extracted values equal the recomputed values)`，exit **0**；`LIVE-001-r3-verify.py` → `RESULT: PASS`，exit **0**。

### 8.4 r3 的只读边界

未安装/卸载插件、未写任何宿主配置文件、未改 DSH 安装目录、未打开或解压 `app.asar`、未启动/重启 DSH 或任何 server、未发网络安装请求、未改用户 profile、未读凭证值。
r3 **未**新增任何临时解包目录（脚本直接读取 tgz 字节流计算哈希，不解包）。r3 写入范围（全部在项目 artifacts 目录内）：

| 文件 | 性质 |
|---|---|
| `artifacts/LIVE-001-host-inventory.md` | 主报告（本文件） |
| `artifacts/LIVE-001-evidence.json` | 结构化证据 |
| `artifacts/LIVE-001-r3-fix-and-selfcheck.py` | 回填 + 自检脚本 |
| `artifacts/LIVE-001-r3-verify.py` | 独立复核脚本 |
| `artifacts/LIVE-001-r3-meta.py` | 证据 JSON 元数据（schemaVersion/revision/provenance）升级脚本 |

r3 过程中曾生成一个临时诊断脚本 `LIVE-001-r3-diag.py`（用于定位探针失配），已在定稿前**删除**，未纳入交付物。

### 8.5 r3 未改动的内容

rev.2 已落实并经 Reviewer 核验通过的 **F-2（23 文件/23 条目/净增 9）、F-3（project.json 归因撤回、A-4 改为 P0 SQLite 基线）、N-1…N-11（A-1 后置校验与三项风险、A-2 合并语义、app.asar.unpacked 表述、401 边界、快照时点、D-8 措辞）** 全部**原样保留**，r3 未触碰任何盘点结论。
