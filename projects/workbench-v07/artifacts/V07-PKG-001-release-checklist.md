# V07-PKG-001 发布候选清单（0.5.2 候选打包与核验，不安装）

- 任务：V07-PKG-001「打包 0.5.2 候选并核验（不安装）」
- 团队/角色：engineering / developer
- assignee：`V07-PKG-001-developer-lane3`
- 项目：`projects/workbench-v07`
- 插件：`plugin/dsh-agent-team`，版本 `0.5.1` → `0.5.2`
- 证据原文：`projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt`（每条含 cwd、命令原文、输出、`[exit code]`）
- 结论：**候选包已产出并通过静态核验；未安装、未部署、未点火。**

> 车道边界：本次只产出可审计的候选包与安装前检查清单。全程未执行 `npm install` / `npm ci`、未安装或卸载插件、未改宿主配置、未重启 DSH、未启动任何 server、未创建子代理。

---

## 1. 候选包身份

| 项 | 值 |
| --- | --- |
| path | `projects/workbench-v07/artifacts/release/r3-v052/dsh-agent-team-0.5.2.tgz` |
| size | **174724 B** |
| sha256 | `D7016C067F7EF0BE0F54510E4DBECE52CB2F3D24417134F8D4A5923939A371F8` |
| sha1 | `07145AC95DAA908A4A0DC6A12DCA14B5473513ED` |
| shasum（sha1 base64，npm 口径） | `BxRayV2qkIpKDcahLcoUtUc1E+0=` |
| integrity（sha512 base64） | `sha512-frRgsDjAb50AmxcNg6pb6opMWxBmR3gjLQSSN+tc35P6KWOg4C2M3PhN5QEbJGQkiFqGFSWS5vlALU8ZR7e08A==` |
| 条目数 | **25**（全部在 `package/` 下；去重后 25，无重复条目） |
| 打包时间 | 2026-11-21 00:16:21 |

npm 自身打印的 `shasum` / `integrity` 与上表逐字符一致（见证据 `S4-PACK` 的 `npm notice shasum/integrity`）。

打包命令（原文）：

```
cd plugin\dsh-agent-team
npm.cmd pack --ignore-scripts --pack-destination "D:\技术研发部\agent-team\projects\workbench-v07\artifacts\release\r3-v052"
```

`[exit code: 0]`。必须 `--ignore-scripts`：`package.json` 的 `prepack` 是 `node scripts/build.mjs`，若触发会在打包瞬间隐式重写 `lib/client.js`。打包后复核 `lib/client.js` sha256 仍为 `93764DFF…5622C`，未被隐式改动。

### 条目清单（25）

```
package/LICENSE
package/README.md
package/cordis.patch.yml
package/package.json
package/lib/client.js
package/src/attention.js
package/src/bridge.py
package/src/client.js
package/src/command-outcome.js
package/src/core.js
package/src/evidence-index.js
package/src/index.js
package/src/management.js
package/src/manager-store.js
package/src/model-dispatch-adapter.js
package/src/model-dispatch-api.js
package/src/model-dispatch-store.js
package/src/observe.js
package/src/overview.js
package/src/p0-adapter.js
package/src/p0-api.js
package/src/p0-contract.js
package/src/p0-read.py
package/src/p0-store.js
package/src/p0-store.py
```

---

## 2. 构建：`lib/client.js` 逐字节可重建

| 阶段 | sha256 | size |
| --- | --- | --- |
| 重建前 `lib/client.js` | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` | 196651 |
| `node scripts\build.mjs` 第 1 次后 | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` | 196651 |
| `node scripts\build.mjs` 第 2 次后（幂等） | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` | 196651 |
| 独立复算（不经 build.mjs，按同一变换从 `src/client.js` 重算） | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` | 196651 |

- 输入 `src/client.js` sha256 = `0BBB662BF059643A044C0CB7CEE0D54A4799EC82755514B7E377BDA718D73D29`（196545 B）。
- 两次 `node scripts\build.mjs` 均 `[exit code: 0]`，输出 `Built dsh-agent-team client`。
- 独立复算脚本把 `src/client.js` 按 build 的同一变换拼出 `expected` 字符串，与磁盘上的 `lib/client.js` 做 `expected === disk` 比较，结果 `true`。
- **判定：`lib/client.js` 由 `src/client.js` 逐字节可重建；构建幂等，不引入时间戳/随机量。**

---

## 3. 包内 vs 源树：逐文件 sha256 比对 → 25/25 一致

解包到独立目录 `projects/workbench-v07/artifacts/release/r3-v052/_unpacked-0.5.2/`（不动工作树），逐文件与 `plugin/dsh-agent-team` 对应路径比 sha256：

```
合计: 包内文件 25 个；一致 25 个；不一致/缺失 0 个 -> 25/25 一致
```

| 文件 | sha256 |
| --- | --- |
| package.json | `99AAE380AADA8D8F2FE7FFC791A984D26E0F0593CFB7261C99F2EAD03F987F71` |
| lib/client.js | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` |
| src/index.js | `B90D92B26CAB192A2D933AAD444664EC50B64DCBC6F00532469C91A174DA140C` |
| src/client.js | `0BBB662BF059643A044C0CB7CEE0D54A4799EC82755514B7E377BDA718D73D29` |
| src/command-outcome.js | `A9CDC6714441CD81A2F7220FD5E54C501F3580BE93AC5A8663B36EDB9BCFFA7B` |
| src/evidence-index.js | `F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A` |
| src/management.js | `3B1A8B09E450BEA0F703DAC602F3A1F63D81CBB84CB0DFC60BF0FA6FB8E3B8EB` |
| src/overview.js | `373896B14871EC85CABF05823F4A79B5A2D51D608B74D53737796DE181737863` |
| cordis.patch.yml | `4935A63F27D9D03A5277CAFC44F8E61E7857B0932F5D950C631D4450BD85BC52` |
| README.md | `81EE111FC477144A6DA9D43DAFC84EEF8E46544EBDCAA146EFD417815BD8A55F` |
| LICENSE | `D96A090086530D8084EBB62DE11B080FA06166F3E5A78385097E4F26761227CA` |

（其余 14 个 `src/*.js`、`src/*.py` 的逐文件 sha256 见证据 `S7`，全部 OK。）

---

## 4. 排除项实测（计数必须为 0）

| 排除项 | 规则 | 命中数 |
| --- | --- | --- |
| `test/` | `(^\|/)test/` | 0 |
| `node_modules/` | `(^\|/)node_modules/` | 0 |
| `projects/` | `(^\|/)projects/` | 0 |
| `reports/` | `(^\|/)reports/` | 0 |
| `artifacts/` | `(^\|/)artifacts/` | 0 |
| `*.mjs` | `\.mjs$`（`scripts/build.mjs` 与 test 里的 `.mjs` 均未入包） | 0 |
| `__pycache__/` | `__pycache__` | 0 |
| `*.pyc` | `\.pyc$`（源树 `src/__pycache__/` 有 2 个 pyc，未入包） | 0 |
| `*.tgz` | `\.tgz$` | 0 |
| **合计违规** | | **0** |

- 不在 `package/` 下的条目：0。
- 含反斜杠 / 绝对路径 / `..` 的条目：0。
- **判定：排除项 0 违规。**

打包之所以天然满足：`package.json` 的 `files` 是白名单（`src/*.js`、`src/*.py`、`lib/client.js`、`cordis.patch.yml`、`README.md`、`LICENSE`），`src/*` 的 `*` 不跨目录，因此 `src/__pycache__/*.pyc` 不会命中。

---

## 5. 与上一版已审定候选的差集

上一版（未覆盖、未被改写）：

| 项 | 值 |
| --- | --- |
| path | `projects/workbench-p0/artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz` |
| size | 150043 B（核验时仍为 150043） |
| sha256 | `7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4`（与任务给定一致） |
| 条目数 | 23 |

差集（文件清单 + sha256 对比，不是只看大小）：

**新增 2 个**

| 文件 | sha256 |
| --- | --- |
| `src/command-outcome.js` | `A9CDC6714441CD81A2F7220FD5E54C501F3580BE93AC5A8663B36EDB9BCFFA7B` |
| `src/evidence-index.js` | `F6B6DC61E4318E1F89EB68D702729E3954EC6B8788A17430FEA14B42269E8E3A` |

**删除 0 个**

**修改 6 个**

| 文件 | 旧 sha256 | 新 sha256 |
| --- | --- | --- |
| `package.json` | `34F9786EAE18B0AFBFBE6988E677FB17E892D8C6D6C64F1FB754907752672C08` | `99AAE380AADA8D8F2FE7FFC791A984D26E0F0593CFB7261C99F2EAD03F987F71` |
| `src/index.js` | `5970ED5085D018A89EDBD795F1F8D21935CFFA5D1476BBC20017D8C4C9AA842A` | `B90D92B26CAB192A2D933AAD444664EC50B64DCBC6F00532469C91A174DA140C` |
| `src/client.js` | `4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF` | `0BBB662BF059643A044C0CB7CEE0D54A4799EC82755514B7E377BDA718D73D29` |
| `lib/client.js` | `B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B` | `93764DFFC0B86759CE13089ED8AF8EE3E873FD6464E55C4ED76314BC7035622C` |
| `src/management.js` | `625DB4F720C2518EDA0CB2E6219C17638AE71DFB3F050200BE34DEFF4156C2D3` | `3B1A8B09E450BEA0F703DAC602F3A1F63D81CBB84CB0DFC60BF0FA6FB8E3B8EB` |
| `src/overview.js` | `D5E2D3FBB1FE7E04FF5EAA87D95D79EDD0A36F1B288D97B559B6B2FDEF15A2D5` | `373896B14871EC85CABF05823F4A79B5A2D51D608B74D53737796DE181737863` |

**未变 17 个**（含 `src/attention.js`、`src/core.js`、`src/p0-*`、`src/bridge.py`、`src/model-dispatch-*`、`cordis.patch.yml`、`README.md`、`LICENSE` 等）。

差集来源归因（证据 `S11`）：

- `package.json`：仅 `0.5.1 → 0.5.2` 一行（+/- 共 2 行）。
- `src/index.js`：与 r2 共 91 行差异，其中**只有 1 行是版本字面量**；其余是 r2 打包之后已提交的 v07 代码（`command-outcome` / `evidence-index` 接入、model route、`capabilities` 增加 `'command-outcome'` 等）。本车道对 `src/index.js` 的改动只有那 1 行（`S1-VERSION-BUMP-DIFF` 是单一 hunk）。
- `src/client.js`、`src/management.js`、`src/overview.js`：差异全部来自 r2 之后已提交的 v07 代码；本次车道未改动这三个文件（`git status` 可证）。
- **事实提示**：r2 的 23 文件候选**不含** `src/evidence-index.js` 与 `src/command-outcome.js`，即 r2 早于 v06/v07 代码合入；当前源树（HEAD `5e98ba8`）才含这两个文件。因此 r2 与当前源树不是「仅差版本号」的关系，不能把 r2 的核验结论直接沿用到 0.5.2。

---

## 6. `node --check` 统计

对**解包副本**（`_unpacked-0.5.2/package`，cwd 设为该目录，不动工作树）内全部 `.js` 执行 `node --check`：

```
待检 .js 文件数 = 18
node --check 统计: pass=18  fail=0  total=18
```

覆盖 `src/*.js` 17 个 + `lib/client.js` 1 个。全部 `PASS`。

---

## 7. 安装前条件清单（**仅列出，本次未执行**）

安装判据只能用「逐文件 sha256 与候选一致（N/N）」：

1. **判据（唯一）**：把待安装 tgz 解包，对包内 25 个文件逐个算 sha256，与 §3 的候选清单逐条比对，必须 **25/25 一致**。任一不一致即停止安装。
2. **不得使用** `version` 字段或 application/宿主状态（如「插件显示 0.5.2」「列表里出现了新能力」）作为安装成功判据 —— 版本号可以被打进包而不生效，宿主状态是滞后、可缓存、可残留的观测，二者都不能证明字节一致。
3. **安装路径必须用新路径**：`projects/workbench-v07/artifacts/release/r3-v052/dsh-agent-team-0.5.2.tgz`。**不要**把 0.5.2 覆盖写到任何已被 lockfile 记录的旧 tgz 路径（例如 r2 的 `…/r2-readme-repack/dsh-agent-team-0.5.1.tgz`）：pnpm-lock 里该路径对应的 `integrity` 是旧包的 `sha512`，覆盖同路径旧 tgz 会让 integrity 与实际文件冲突，安装器会直接拒绝或产出不可解释的失败。
4. **替换前备份**：先备份宿主当前的插件安装目录与当前已安装包（68195 B / `7483E976…` / 14 文件的旧包）；备份需可原样还原（含目录结构与文件字节）。
5. **安装后复核**：安装完成后再对**已落地**的插件目录做一次 25/25 逐文件 sha256 比对；只有落地目录与候选 25/25 一致，才算「安装到位」。
6. **回退方案**：保留 §5 的 r2 包与 68195 B 旧包的备份；回退 = 把落地目录还原为备份字节，并按同样方式做「还原后逐文件 sha256 与备份一致」复核，而不是看版本号回落。
7. **已知边界（必须随结论一起陈述）**：本包**未在真实宿主点火**。包内的命令结局归因依赖 apply() 阶段对 `agent/inbox/claimed` 的实时订阅（该 dispatch 是 live-only、无持久化），因此「订阅是否可达」在本次核验中为 **unknown**。任何后续关于结局归因是否生效的判断，都必须把 **订阅可达性 unknown** 作为前提写明，不能从本次打包/静态核验推出「归因可用」。

---

## 8. 改动文件（本车道全部写入）

| 文件 | 改动 | 说明 |
| --- | --- | --- |
| `plugin/dsh-agent-team/package.json` | `"version": "0.5.1"` → `"0.5.2"` | 仅版本号，无其它字段变动（diff 单一 hunk） |
| `plugin/dsh-agent-team/src/index.js` | `const version='0.5.1'` → `const version='0.5.2'` | 仅版本字面量，字节数不变（19838），行尾仍 LF |
| `projects/workbench-v07/artifacts/release/r3-v052/**` | 新增 | 候选 tgz + 两份解包副本（`_unpacked-0.5.2`、`_prev-r2-0.5.1`） |
| `projects/workbench-v07/artifacts/V07-PKG-001-utf8.txt` | 新增 | 证据原文 |
| `projects/workbench-v07/artifacts/V07-PKG-001-release-checklist.md` | 新增 | 本文件 |

- 未改 `src/client.js`、`src/management.js`、`src/overview.js` 及其它 `src/*`；未改 `lib/**`（仅由 `scripts/build.mjs` 幂等重写为同一字节）、`test/**`、`scripts/build.mjs`、`cordis.patch.yml`、`README.md`。
- 无 `package-lock.json` / `pnpm-lock.yaml` 联动需求（`plugin/dsh-agent-team` 下不存在这两个文件），故未新增/修改任何 lock。
- 未产生 `.npmignore`；`npm pack` 未写入任何额外文件。
- **边界张力披露**：任务第 1 步明确要求「`src/index.js` 里若有硬编码版本文本一并同步」，而硬性边界又列「禁止改 `src/**`」。本车道按第 1 步执行，改动严格限定为那一处版本字面量，并在此显式披露，供评审裁定。
- `git status` 复核（打包后）：只有 `M plugin/dsh-agent-team/package.json`、`M plugin/dsh-agent-team/src/index.js`、`M projects/workbench-v07/events.jsonl`、`M projects/workbench-v07/tasks.json`、`?? projects/workbench-v07/artifacts/`，无其它条目。

---

## 9. 明确未做

- **未安装**插件（未执行 install / 卸载 / 替换宿主插件目录）。
- **未部署**，**未重启 DSH**，**未启动任何 server**（未新增/复用 127.0.0.1:43129 之外的任何服务）。
- **未在真实宿主点火**，因此未取得任何运行时/结局归因证据；§7.7 的 unknown 边界仍然成立。
- 未执行 `npm install` / `npm ci`，未创建子代理，未对 git 做 `add` / `commit` / `clean` / `checkout`（仅只读 `git status` / `git diff` / `git log` / `git diff --no-index`）。
- 未触碰 `projects/workbench-live-readonly` 或其它项目目录；上一版 r2 候选未被覆盖（复核后 size/sha256 与任务给定一致）。

---

## 10. 复现命令（关键几步）

```powershell
Set-Location 'D:\技术研发部\agent-team\plugin\dsh-agent-team'
node scripts\build.mjs
npm.cmd pack --ignore-scripts --pack-destination "D:\技术研发部\agent-team\projects\workbench-v07\artifacts\release\r3-v052"

$dest='D:\技术研发部\agent-team\projects\workbench-v07\artifacts\release\r3-v052'
tar -tzf "$dest\dsh-agent-team-0.5.2.tgz"
tar -xzf "$dest\dsh-agent-team-0.5.2.tgz" -C "$dest\_unpacked-0.5.2"
# 逐文件 sha256：包内 25 个 vs 源树对应路径，期望 25/25 一致
```

证据文件按 `S0`–`S15` 顺序排列，含 `S2b`（独立复算）、`S10`/`S11`（差集与差异归因）、`S13`（打包后 `git status`）。
