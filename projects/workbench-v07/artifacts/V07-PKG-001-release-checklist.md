# V07-PKG-001/002 发布候选清单（0.5.2 候选打包与核验，不安装）

- 原任务：V07-PKG-001「打包 0.5.2 候选并核验（不安装）」→ 复审 APPROVE（`src/index.js` 版本改动裁定保留）
- 本修订：V07-PKG-002「按复审意见订正安装前条件、README 版本表述并重新打包」
- 团队/角色：engineering / developer
- assignee：`V07-PKG-001-developer-lane3` / `V07-PKG-002-developer-lane3`
- 插件：`plugin/dsh-agent-team`，版本 `0.5.1` → `0.5.2`
- 证据原文：`projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt`（V2 章节为本次追加；历史段落保留原文，作废段以 `V2-0` 标注）
- 结论：**候选包已产出并通过静态核验；未安装、未部署、未点火。安装只准使用 `r3-v052b`。**

---

## 0. 修订记录（V07-PKG-002）

| # | 复审意见 | 处理 |
| --- | --- | --- |
| A1 | §7.3 的 pnpm-lock 举例错误（r2 路径不在任何 lockfile；lock 记的是 `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`，integrity 等于 68195 B 旧包） | 按实读结果重写 §7.2，消除与备份节的矛盾 |
| A2 | 备份/回退范围只覆盖插件目录 | 重写 §7.3：补 profile `package.json`、`pnpm-lock.yaml`、`cordis.patch.yml`、`desktop-storage.json` 相关键、lockfile 引用的旧 tgz；并给出「只还原 node_modules 不算回退」的说明 |
| A3 | §7.1 未写明 r2 不含两个新文件 | §7.1 补入：r2 的 23 文件候选不含 `command-outcome.js`、`evidence-index.js`，其核验结论不得沿用到 0.5.2 |
| A4 | 缺重启影响与落地复核 | 新增 §7.4 落地复核与 §7.5 重启影响：重启中断全部会话；重启后必须再做 25/25 落地复核 |
| B5 | `README.md` 仍有 2 处 v0.5.1，其中「与 src/index.js 一致」已不成立 | 已改（见 §8.1），改为「以 package.json 的 version 为准」的不依赖写法 |
| B6/B7 | 包内容变化 → 必须重新打包到新目录；`r3-v052` 作废 | 已重新打包到 `r3-v052b`（§1），`r3-v052` 标注为**已被取代** |
| C8 | 证据瑕疵（重复段、失败尝试未标注、§8 条目数不一致） | 追加 `V2-0` 作废公告 + 重新采集（§12），未手改任何历史输出 |

---

## 1. 候选包身份（**安装唯一可用**）

| 项 | 值 |
| --- | --- |
| path | `projects/workbench-v07/artifacts/release/r3-v052b/dsh-agent-team-0.5.2.tgz` |
| size | **174805 B** |
| sha256 | `D01237BF972A932E1E153FF14F273E5D4A8488E714734295AB226AD053254934` |
| sha1 | `65DB81311F64667E6A62B3BEE37E6EEBD9F74D3A` |
| shasum（sha1 base64，npm 口径） | `ZduBMR9kZn5qYrO+435u69n3TTo=` |
| integrity（sha512 base64） | `sha512-zCr530ClyM5BR4Q6HJ7pC1ttHrnNR5FmgM2BIyqO7cb6cz/idI+ByNSTCtCQAVzkzX91nbwyutrrn5zrwiq7fw==` |
| 条目数 | **25**（全部在 `package/` 下；去重 25） |
| 打包时间 | 2026-11-21 00:31:05 |

npm 自身 `npm notice shasum` / `integrity` 与上表逐字符一致（证据 `V2-2-PACK`）。

打包命令（原文，cwd `plugin\dsh-agent-team`）：

```
npm.cmd pack --ignore-scripts --pack-destination "D:\技术研发部\agent-team\projects\workbench-v07\artifacts\release\r3-v052b"
```

`[exit code: 0]`。`--ignore-scripts` 必须保留：`package.json` 的 `prepack` 是 `node scripts/build.mjs`，若触发会在打包瞬间隐式重写 `lib/client.js`。打包后复核 `lib/client.js` 仍为 `93764DFF…5622C`。

### 1.1 `r3-v052` 已被取代（不要再装）

| 项 | `r3-v052`（作废） | `r3-v052b`（现行） |
| --- | --- | --- |
| size | 174724 B | 174805 B |
| sha256 | `D7016C067F7EF0BE0F54510E4DBECE52CB2F3D24417134F8D4A5923939A371F8` | `D01237BF972A932E1E153FF14F273E5D4A8488E714734295AB226AD053254934` |
| 条目数 | 25 | 25 |
| 与现行包差集 | README.md 旧（`81EE111F…8A55F`） | README.md 新（`C2DA4D5A…91AE2`） |

- 两者仅 `README.md` 一个文件不同（证据 `V2-7`：新增 0 / 删除 0 / 修改 1）。
- `r3-v052` 已随 HEAD `480bdbb` 提交入库，作为历史留档**保留不删**，但其 README 含「版本 0.5.1 / 与 src/index.js 一致」的失效表述。
- **安装判据与安装动作只认 `r3-v052b`。** 若落地字节等于 `r3-v052` 的清单，等同装错包。

### 1.2 条目清单（25）

```
package/LICENSE            package/README.md          package/cordis.patch.yml
package/package.json       package/lib/client.js
package/src/attention.js   package/src/bridge.py      package/src/client.js
package/src/command-outcome.js   package/src/core.js  package/src/evidence-index.js
package/src/index.js       package/src/management.js  package/src/manager-store.js
package/src/model-dispatch-adapter.js  package/src/model-dispatch-api.js
package/src/model-dispatch-store.js    package/src/observe.js
package/src/overview.js    package/src/p0-adapter.js  package/src/p0-api.js
package/src/p0-contract.js package/src/p0-read.py     package/src/p0-store.js
package/src/p0-store.py
```

---

## 2. 构建：`lib/client.js` 逐字节可重建

| 阶段 | sha256 | size |
| --- | --- | --- |
| 重建前 `lib/client.js` | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` | 196651 |
| `node scripts\build.mjs` 第 1 次后 | `93764DFF…5622C` | 196651 |
| 第 2 次后（幂等） | `93764DFF…5622C` | 196651 |
| 独立复算（不经 build.mjs，按同一变换从 `src/client.js` 重算，`expected === disk` 为 true） | `93764DFF…5622C` | 196651 |
| 两次打包（r3-v052 / r3-v052b）后的 `lib/client.js` | `93764DFF…5622C` | 196651 |

- 输入 `src/client.js` sha256 = `0BBB662BF059643A044C0CB7CEE0D54A4799EC82755514B7E377BDA718D73D29`（196545 B）。
- **判定：`lib/client.js` 由 `src/client.js` 逐字节可重建；构建幂等，无时间戳/随机量；打包未隐式改动。**

---

## 3. 包内 vs 源树：逐文件 sha256 比对 → 25/25 一致（`r3-v052b`）

解包到 `projects/workbench-v07/artifacts/release/r3-v052b/_unpacked-0.5.2b/`（独立目录，不动工作树）：

```
合计: 包内文件 25 个；一致 25 个；不一致/缺失 0 个 -> 25/25 一致
```

关键文件：

| 文件 | sha256（`r3-v052b`） |
| --- | --- |
| package.json | `99AAE380AADA8D8F2FE7FFC791A984D26E0F0593CFB7261C99F2EAD03F987F71` |
| README.md | `C2DA4D5A67FBDA12A375F96728570BF5B2420F2B01AFDAA695B017CC10E91AE2` |
| lib/client.js | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` |
| src/index.js | `B90D92B26CAB192A2D933AAD444664EC50B64DCBC6F00532469C91A174DA140C` |
| src/client.js | `0BBB662BF059643A044C0CB7CEE0D54A4799EC82755514B7E377BDA718D73D29` |
| src/command-outcome.js | `A9CDC6714441CD81A2F7220FD5E54C501F3580BE93AC5A8663B36EDB9BCFFA7B` |
| src/evidence-index.js | `F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A` |
| src/management.js | `3B1A8B09E450BEA0F703DAC602F3A1F63D81CBB84CB0DFC60BF0FA6FB8E3B8EB` |
| src/overview.js | `373896B14871EC85CABF05823F4A79B5A2D51D608B74D53737796DE181737863` |
| cordis.patch.yml | `4935A63F27D9D03A5277CAFC44F8E61E7857B0932F5D950C631D4450BD85BC52` |
| LICENSE | `D96A090086530D8084EBB62DE11B080FA06166F3E5A78385097E4F26761227CA` |

其余 14 个 `src/*.js`、`src/*.py` 的逐文件 sha256 见证据 `V2-5`，全部 `OK`。**这份 25 条清单就是安装判据的唯一依据。**

---

## 4. 排除项实测（`r3-v052b`，逐项计数必须为 0）

| 排除项 | 规则 | 命中数 |
| --- | --- | --- |
| `test/` | `(^\|/)test/` | 0 |
| `node_modules/` | `(^\|/)node_modules/` | 0 |
| `projects/` | `(^\|/)projects/` | 0 |
| `reports/` | `(^\|/)reports/` | 0 |
| `artifacts/` | `(^\|/)artifacts/` | 0 |
| `*.mjs` | `\.mjs$` | 0 |
| `__pycache__/` | `__pycache__` | 0 |
| `*.pyc` | `\.pyc$`（源树 `src/__pycache__/` 有 2 个 pyc，未入包） | 0 |
| `*.tgz` | `\.tgz$` | 0 |
| **合计违规** | | **0** |

不在 `package/` 下的条目：0；含反斜杠/绝对路径/`..` 的条目：0。**判定：排除项 0 违规。**

---

## 5. 与上一版已审定候选（r2）的差集

上一版（未被覆盖、未被改写）：

| 项 | 值 |
| --- | --- |
| path | `projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz` |
| size / sha256 | 150043 B / `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4` |
| 条目数 | 23 |

`r3-v052b` 相对 r2：**新增 2、删除 0、修改 7、未变 16**（合计 25，证据 `V2-11`）。

**新增 2**

| 文件 | sha256 |
| --- | --- |
| `src/command-outcome.js` | `A9CDC6714441CD81A2F7220FD5E54C501F3580BE93AC5A8663B36EDB9BCFFA7B` |
| `src/evidence-index.js` | `F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A` |

**修改 7**

| 文件 | 旧 sha256 | 新 sha256 |
| --- | --- | --- |
| `package.json` | `34F9786EAE18B0AFBFBE6988E677FB17E892D8C6D6C64F1FB754907752672C08` | `99AAE380AADA8D8F2FE7FFC791A984D26E0F0593CFB7261C99F2EAD03F987F71` |
| `README.md` | `81EE111FC477144A6DA9D43DAFC84EEF8E46544EBDCAA146EFD417815BD8A55F` | `C2DA4D5A67FBDA12A375F96728570BF5B2420F2B01AFDAA695B017CC10E91AE2` |
| `src/index.js` | `5970ED5085D018A89EDBD795F1F8D21935CFFA5D1476BBC20017D8C4C9AA842A` | `B90D92B26CAB192A2D933AAD444664EC50B64DCBC6F00532469C91A174DA140C` |
| `src/client.js` | `4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF` | `0BBB662BF059643A044C0CB7CEE0D54A4799EC82755514B7E377BDA718D73D29` |
| `lib/client.js` | `B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B` | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` |
| `src/management.js` | `625DB4F720C2518EDA0CB2E6219C17638AE71DFB3F050200BE34DEFF4156C2D3` | `3B1A8B09E450BEA0F703DAC602F3A1F63D81CBB84CB0DFC60BF0FA6FB8E3B8EB` |
| `src/overview.js` | `D5E2D3FBB1FE7E04FF5EAA87D95D79EDD0A36F1B288D97B559B6B2FDEF15A2D5` | `373896B14871EC85CABF05823F4A79B5A2D51D608B74D53737796DE181737863` |

差集来源归因：

- `package.json`：仅 `0.5.1 → 0.5.2` 一行。
- `README.md`：本次 V07-PKG-002 的版本表述订正（§8.1）。
- `src/index.js`：与 r2 共 91 行差异，其中仅 1 行是版本字面量，其余是 r2 打包之后已提交的 v07 代码（`command-outcome` / `evidence-index` 接入、model route、`capabilities` 增加 `'command-outcome'`）。
- `src/client.js`、`src/management.js`、`src/overview.js`、`lib/client.js`：差异全部来自 r2 之后已提交的 v07 代码，本次车道未改动这些文件。

---

## 6. `node --check` 统计（`r3-v052b`）

对解包副本 `_unpacked-0.5.2b/package` 内全部 `.js`（cwd 设为该目录，不动工作树）：

```
待检 .js 文件数 = 18
node --check 统计: pass=18  fail=0  total=18
```

覆盖 `src/*.js` 17 个 + `lib/client.js` 1 个，全部 `PASS`。

---

## 7. 安装前条件清单（**仅列出，本次未执行任何安装动作**）

### 7.1 判据（唯一）

1. 把 `r3-v052b/dsh-agent-team-0.5.2.tgz` 解包，对包内 **25 个文件**逐个算 sha256，与 §3 清单逐条比对，必须 **25/25 一致**。任一不一致即停止。
2. **不得用 `version` 字段、也不得用宿主 application/界面状态**（「插件显示 0.5.2」「能力列表里多了一项」「启动没报错」）作为安装成功判据 —— 版本号可以被打进包而代码没生效；宿主状态是滞后、可缓存、可残留的观测。
3. **r2 的核验结论不得沿用到 0.5.2。** r2（150043 B / 23 文件）**不含** `src/command-outcome.js` 与 `src/evidence-index.js`，与当前包不是「仅差版本号」的关系；对 r2 做过的任何逐字节 / 可解析 / 导入结论都不覆盖这两个新文件，也不覆盖本包新增的 `command-outcome` 能力面。
4. 同理，**`r3-v052`（174724 B）的结论也不能直接沿用**：它的 README 与现行包不同（§1.1），25 条清单里的 `README.md` 哈希不同。

### 7.2 安装路径必须用新路径（lockfile 实读事实）

宿主 profile 的实读结果（只读，未修改）：

- `profiles/web/package.json` 第 5 行写死：
  `"dsh-agent-team": "file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz"`
- `profiles/web/pnpm-lock.yaml`：
  - `importers..dependencies.dsh-agent-team` 的 `specifier` / `version` 都是
    `file:D:/技术研发部/agent-team/plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`（L12–L13）；
  - `packages` 里同一路径条目（L35–L36）的 `resolution.integrity` 为
    `sha512-Q6dKF7fYPYw79a1Lwt3XhzIdzRDA9ynrqfzUXoe4Mg0IrpJIzZhkYSgavoRmSXv1yMNQbC6W4IsCZSYX1FEeUw==`，
    **这正好等于 68195 B / `7483E976…857C` 那个旧包的 sha512**（本次实算核对一致）。
- `r2-readme-repack` 路径在 `pnpm-lock.yaml`、`package.json`、`desktop-storage.json`、`cordis.patch.yml` 里**各 0 处命中** —— 即 **r2 不在任何 lockfile 里**。

由此得出的正确结论：

- 危险路径是**被 lockfile 引用的那一个文件**：`plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz`。任何把新字节覆盖写到该路径（含同名重打、复制覆盖）都会让 pnpm 的 integrity 校验与实际字节冲突，安装会失败或产生不可解释结果。
- 覆盖 `r3-v052` 路径同样不可接受（它是 174724 B 的另一份候选，且已入库留档）。
- 因此本次安装必须走**新路径** `projects/workbench-v07/artifacts/release/r3-v052b/dsh-agent-team-0.5.2.tgz`，由安装流程去改写 profile 的 `package.json` 与 `pnpm-lock.yaml`（人工不要手改 lockfile；若必须手工指定，先备份 `package.json` + `pnpm-lock.yaml` 再删除对应条目让 pnpm 重新解析）。
- 旧的 `dsh-agent-team-0.5.1.tgz`（68195 B）必须**原样保留**，它是 lockfile integrity 的对应物，也是回退锚点。

### 7.3 替换前备份（范围必须完整）

按顺序备份以下 6 项，缺一项就不算可回退：

| # | 目标 | 现状（实测） | 说明 |
| --- | --- | --- | --- |
| 1 | `profiles/web/node_modules/dsh-agent-team/` | 14 个文件，`package.json` 版本 0.5.1 | 落地目录；递归备份全部字节与目录结构 |
| 2 | `profiles/web/package.json` | 2447 B | 依赖行写死 `file:…dsh-agent-team-0.5.1.tgz` |
| 3 | `profiles/web/pnpm-lock.yaml` | 3960 B | importer + packages 两处 integrity |
| 4 | `profiles/web/cordis.patch.yml` | 55534 B | 插件补丁投影；宿主自身也在写 `.bak`，覆盖前必须自留一份 |
| 5 | `profiles/web/desktop-storage.json` | 99109 B | 至少含下列键：`dsh-desktop-workbenches.known-providers.v1`、`dsh-desktop-workbenches.native-location.v1`、`dsh-desktop-workbenches.introduced-local.v1`（内含 `"local-dev/dsh-agent-team"`）、`dsh.plugin-manager.install-registry`、`dsh-agent-team.manager.v1` |
| 6 | `plugin/dsh-agent-team/dsh-agent-team-0.5.1.tgz` | 68195 B / `7483E976…857C` | lockfile 直接引用的旧包，原样保留 |

**回退方案**（按被改动项逐层还原，不是只还原 `node_modules`）：

1. 停掉安装/升级流程，确认没有正在写的 profile 操作。
2. 还原第 1 项落地目录 → 还原第 2/3 项 `package.json` + `pnpm-lock.yaml`（两者必须成对还原，否则 lockfile 与依赖声明互相矛盾）→ 还原第 4 项 `cordis.patch.yml` → 还原第 5 项 `desktop-storage.json`（或至少删除新写入的 registry / generation 键，让宿主重新登记旧包）。
3. 第 6 项始终不动。
4. 回退核验同样**只看字节**：对还原后的 `node_modules/dsh-agent-team/` 逐文件 sha256 与备份副本比对（应 14/14 一致），而不是看界面显示的版本号。
5. 只还原 `node_modules` 而去掉其他 4 项，会出现「文件是旧的、声明与登记是新的」的半回退状态，不算回退。

### 7.4 安装后落地复核（必须做）

1. 安装完成后，对**已落地**的 `profiles/web/node_modules/dsh-agent-team/` 与 §3 的 25 条清单做逐文件 sha256 比对，必须 **25/25 一致**（落地目录可能被安装器裁剪或加层，比对以包内相对路径为准；若缺文件必须逐条列明，不能笼统判过）。
2. 判据同上：**不得**用 `version` 字段或 application 状态代替。
3. 安装登记类副作用（`.install-complete`、`.generations-migrated`、`desktop-storage.json` 的 registry 键）可以检查，但只能作为辅助信息，不能作为判据。

### 7.5 重启影响

- 安装/切换插件包需要重启 DSH 才真正生效；**重启会中断当前全部会话**（含正在执行的 Agent 回合、工具调用与未落盘的中间结果）。
- 因此安装必须安排在没有任何会话处于任务中间态时执行；执行前先让各车道收尾并把证据落盘。
- **重启后必须再做一次 25/25 逐文件 sha256 落地复核**（§7.4）——重启前的一致不能替代重启后的一致，因为重启才是触发器。
- 重启后同样**不得**用「插件列表显示 0.5.2」「能力里出现 command-outcome」作为成功证据。

### 7.6 已知边界（必须随结论一起陈述）

- 本包**未在真实宿主点火**：未安装、未部署、未重启、未启动 server，因此没有任何运行时证据。
- 包内的命令结局归因依赖 `apply()` 阶段对 `agent/inbox/claimed` 的实时订阅（该 dispatch 是 live-only、无持久化），**订阅是否可达在本次核验中为 unknown**。
- 任何后续关于「结局归因是否生效」的判断，都必须写明 **订阅可达性 unknown**，不能从本次打包/静态核验推出可用。

---

## 8. 改动文件

### 8.1 `plugin/dsh-agent-team/README.md`（V07-PKG-002）

`git --no-pager diff` 原文见证据 `V2-1`，共 4 处：

| 行 | 旧 | 新 | 理由 |
| --- | --- | --- | --- |
| 21 | `## 发布说明（候选包 v0.5.1）` | `## 发布说明（候选包 v0.5.2）` | 版本表述 |
| 23 | `…下一版本号待定（未获授权，不改版本号）。` | `…版本号随后由 V07-PKG-001 授权提升为 0.5.2（仅改版本字面量，未改逻辑）。` | 原句在版本已提升后为假 |
| 34 | `版本 0.5.1（与 src/index.js 中的 version='0.5.1' 一致）` | `版本以 package.json 的 version 字段为准（本候选为 0.5.2），并与 src/index.js 中 apply() 里的 version 常量保持一致` | 去掉会随版本漂移的硬编码，同时保留可核对的约束 |
| 39 | `src/*.js（15 个）` | `src/*.js（17 个）` | v06/v07 新增两个模块后该计数已过期；当前包内实为 17 个 |

改后 `README.md` 内 `0.5.1` 出现次数：**0 处**；新 sha256 = `C2DA4D5A…91AE2`。

> 边界披露：任务允许改 README 与已有版本字面量；第 39 行属于同一张发布白名单表里的**过期计数**（非逻辑），一并订正并在此披露。如需严格只改版本表述，回退这一行即可（会改变 `README.md` 的 sha256，需重新打包）。

### 8.2 V07-PKG-001 的源码改动（复审已裁定保留）

| 文件 | 改动 |
| --- | --- |
| `plugin/dsh-agent-team/package.json` | `"version": "0.5.1"` → `"0.5.2"` |
| `plugin/dsh-agent-team/src/index.js` | `const version='0.5.1'` → `'0.5.2'`（字节数 19838 不变，LF 不变） |

> 边界张力：任务第 1 步要求同步 `src/index.js` 版本字面量，硬性边界又列「禁止改 `src/**`」。按第 1 步执行并披露；复审已裁定**保留**。

### 8.3 生成物

`projects/workbench-v07/artifacts/release/r3-v052b/**`（候选 tgz + 解包副本）、`V07-PKG-001-release-checklist.md`（本文件）、`V07-PKG-001-utf8.txt`（证据，V2 章节为本次追加）。

### 8.4 `git status` 两次快照（条目数均按原文数得，不另行手写估算）

**（a）打包完成当时**（证据 `V2-10`）：

```
 M plugin/dsh-agent-team/README.md
 M projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt
 M projects/workbench-v07/events.jsonl
 M projects/workbench-v07/tasks.json
?? projects/workbench-v07/artifacts/release/r3-v052b/
```

= **5 条**（`-uall` 展开后 `r3-v052b` 为 26 个未跟踪文件：1 个 tgz + 25 个解包副本）。

**（b）交付前最终**（证据 `V2-14`，本清单与证据在本步骤中又被写了一次）：

```
 M plugin/dsh-agent-team/README.md
 M projects/workbench-v07/artifacts/V07-PKG-001-release-checklist.md
 M projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt
 M projects/workbench-v07/events.jsonl
 M projects/workbench-v07/tasks.json
?? projects/workbench-v07/artifacts/release/r3-v052b/
```

= **6 条**（比 (a) 多出的 1 条是本清单自身 `M …V07-PKG-001-release-checklist.md`）。

两次快照共同点：允许集合外条目 **0** 条；无 `.npmignore`；`r3-v052/` 相关 **0** 条改动（已审包未被覆盖）。

> 说明：`package.json` 与 `src/index.js` 不在此列表，是因为它们已随 HEAD `480bdbb`（`build(pkg): 0.5.2 候选包与安装前条件（V07-PKG-001，复审 APPROVE，174724B/25 文件）`）提交入库；本车道**未**执行任何 `git add/commit`。

---

## 9. 明确未做

- **未安装**插件（未执行 install / 卸载 / 替换宿主落地目录），**未部署**，**未重启 DSH**，**未启动任何 server**，**未点火**。
- 未改宿主任何配置：profile 的 `package.json` / `pnpm-lock.yaml` / `cordis.patch.yml` / `desktop-storage.json` 均**只读**（仅 `Select-String` / `Get-Content` / `Get-FileHash`）。
- 未执行 `npm install` / `npm ci`；未创建子代理；未 `git add` / `commit` / `clean` / `checkout`（仅只读 `git status` / `git diff` / `git log` / `git diff --no-index`）。
- 未触碰 `projects/workbench-live-readonly` 或其它项目目录；r2 候选未被覆盖（复算仍 150043 B / `7BA63D57…7BC4`）；`r3-v052` 未被覆盖（仍 174724 B / `D7016C06…71F8`）。

---

## 10. 全量测试（回归锁）

```
cwd: plugin\dsh-agent-team
TEAM_TEST_PYTHON = <bundled python: …\office-runtime\primary-runtime\dependencies\python\python.exe>
node --test test\*.test.js
tests 146 / pass 146 / fail 0 / cancelled 0 / skipped 0 / todo 0 / [exit code: 0]
```

原文见证据 `V2-9`。本次只改 README，未触碰 `src/**` 与 `test/**`，回归数不变。

---

## 11. 复现命令

```powershell
Set-Location 'D:\技术研发部\agent-team\plugin\dsh-agent-team'
node scripts\build.mjs
npm.cmd pack --ignore-scripts --pack-destination "D:\技术研发部\agent-team\projects\workbench-v07\artifacts\release\r3-v052b"

$d='D:\技术研发部\agent-team\projects\workbench-v07\artifacts\release\r3-v052b'
tar -tzf "$d\dsh-agent-team-0.5.2.tgz"            # 期望 25 条，全在 package/ 下
tar -xzf "$d\dsh-agent-team-0.5.2.tgz" -C "$d\_unpacked-0.5.2b"
# 逐文件 sha256：包内 25 个 vs 源树对应路径，期望 25/25 一致
```

---

## 12. 证据文件如何处理（C8）

历史输出**一行未改**，全部用「追加标注 + 重新采集」处理（见证据 `V2-0`）：

| 瑕疵 | 处理 |
| --- | --- |
| 第 1 个 `[S1-HASH-AFTER-BUMP]` 段重复且误粘了 `git diff` 正文（`$o` 变量未重置） | `V2-0 [作废-1]` 指明作废，有效段为紧随其后的第 2 个同名段；未重跑（结论不受影响） |
| `[S2b-RECOMPUTE]` 有一次 `STDERR \| The system cannot find the path specified.` / `[exit code: 1]`（`node -e` 内联传参失败） | `V2-0 [作废-2]` + 紧邻的「作废-2 更正补记」指明该失败属命令行传参问题；有效结果为改用临时探针脚本那次（`byte-identical = true`） |
| 旧清单 §8 摘写「5 项 git status」与 S13 原文 6 项不符 | 本文件 §8.4 改用脚本直接数出的条目数并保留原文；证据 `V2-10` 为本次新采集 |
| 旧 §7.3 的 pnpm-lock 举例错误 | 本文件 §7.2 按实读重写（r2 路径 0 命中；lock 引用的是 `dsh-agent-team-0.5.1.tgz`，integrity 等于 68195 B 旧包） |
