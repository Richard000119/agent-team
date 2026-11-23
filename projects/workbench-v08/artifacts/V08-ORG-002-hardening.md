# V08-ORG-002 组织模型数据完整性加固 — 实现说明

- 任务：V08-ORG-002「组织模型数据完整性加固」（前置 V08-ORG-001，v2 复审 APPROVE）
- assignee：`V08-ORG-002-developer-org`
- 日期：2026-11-23
- 依据：`reports/v08-org-001-review.md` §5.1–§5.6
- 改动文件（仅这三个）：
  - `plugin/dsh-agent-team/src/org-model.js`（+150/−48，数据完整性逻辑）
  - `plugin/dsh-agent-team/src/index.js`（**仅注释：3 行换 4 行**，见第 5 条）
  - `plugin/dsh-agent-team/test/org-model.test.js`（+322/−1，唯一被删的一行是第 3 行 `import` 增加 `readdir`；既有 16 条测试逐字未改）
- 未改动：`client.js`、`lib/`、`package.json`、`scripts/`、`README`、`evidence-index/command-outcome/management/overview` 及任何既有测试文件
- 验证结论：`node --check` 两个源文件通过；`node --test test/org-model.test.js` **22/22**；全量 `node --test test/*.test.js` **173/173 全绿**（基线 167，新增 6 条）
- 原始输出：`artifacts/V08-ORG-002-tests-utf8.txt`（环境头 + `node --check` ×2 + 定向测试 + 全量测试 + 路由级探针）

## 一、六条一览

| # | 复审条目 | 修前行为 | 修后行为 | 主要改动位置 | 覆盖测试 |
| --- | --- | --- | --- | --- | --- |
| 1 | §5.1 迁移后旧回执返回 v1 结构 | v1 回执原样重放，返回 `org.version:1`、无 `project.profile` | 旧回执一律 **409**「迁移后旧回执已失效」，且旧 response 载荷在落盘时被丢弃；新 requestId 正常 | `RECEIPT_VERSION`、`normalizeReceipt`、`replay`、`remember` | `a migrated v1 file refuses its old receipts…` |
| 2 | §5.3 v2 判定只看 `version` | 缺 `version` 的 v2 形状文件被当 v1：profile 重置 dev/default，写后自定义绑定永久丢失 | 任一 `projects[*]` 有 `profile` 即判 v2，再兜底 `version >= 2`；自定义 profile 与绑定读写均保留 | `declaresProfile`、`normalizeModel` | `a version-less file whose project has a profile…` |
| 3 | §5.4 损坏文件被写操作覆盖 | 读降级为空模型，随后写直接覆盖原字节 | 写前先备份为 `org.json.corrupt-<UTC>`，响应 `errors` 说明路径；备份失败 **409** 且原文件不变 | `orgStore.read`（`corrupt`）、`backupCorrupt`、`mutate`、`viewFor` | `a write over a corrupt file backs the original up…` / `when the corrupt file cannot be backed up…` |
| 4 | §5.2 unbind 与 bind 不对称 | 项目未落盘时任意 role 都返回 200 no-op | 项目未落盘 / role 不在当前 profile → **409**；仅"槽位本来就是空"仍幂等 no-op | `unbind` 的 `kind:'role'` 分支 | `org-unbind refuses an unpersisted project and an unknown role…` |
| 5 | §5.6 注释过期 | `index.js:50` 写死 "six project roles" | 改为"角色集来自项目所选模板，不是固定清单" | `src/index.js` 4 行注释 | 无（仅注释） |
| 6 | §5.6 模板不可枚举 | org 读响应无模板目录 | `action:'org'` 增加 `templates:[{id,label,roles:[{key,label,order}]}]`（只读副本，不入库） | `templateCatalog`、`view` | `the org response carries a read-only template catalog…` |

## 二、逐条说明

### 1（§5.1）迁移后旧回执不再返回 v1 结构

**根因**：v1 与 v2 的 requestId 指纹算法完全一致，回执表 `requests` 被原样迁移，于是旧 requestId 重放会命中 v1 时代写下的 response（`org.version:1`、`project` 无 `profile`、无 `migratedFromV1`）。下一层 UI/命令寻址若消费该结构会读到 `undefined`。

**改法**：给回执加显式版本，而不是"迁移时清空 `requests`"。

- `RECEIPT_VERSION = 2`；`remember()` 写入 `{ fingerprint, at, receiptVersion: 2, response }`。
- `normalizeReceipt()`：读取时 `receiptVersion` 缺失即视为 `1`。**只有 `receiptVersion === 2` 的回执才保留 `response`**；旧版本回执只保留 `fingerprint`/`at` 作为"这个 requestId 曾被用过"的证据，旧 response 载荷在落盘时被丢弃（不会被持久化，也不可能再被返回）。
- `replay()` 三道检查，顺序为：回执存在 → 版本必须为 2（否则 409）→ response 结构必须完整（否则 409）→ 指纹不一致才是 409。**拒绝优先于任何业务校验**，所以拿旧 requestId 发任何 org 写请求都会先被挡下。

**为什么不选"清空 `requests`"**：清空会让旧 requestId 变成"全新的"请求而被再次执行（对 bind 是乱写、对 profile 是重复切换），属于静默重放/重复执行；保留 fingerprint 后旧 requestId 一律被明确拒绝，语义可审计。

**行为变化**：
- `org-bind` / `org-unbind` / `org-profile` 使用旧版回执的 requestId → HTTP **409**，文案含「迁移后旧回执已失效」，并提示换新 requestId。
- 迁移后的文件再次落盘时，`requests[*]` 中旧条目形如 `{fingerprint, at, receiptVersion: 1}`（无 `response`）；`receiptVersion:2` 的回执不受影响。
- 新 requestId 与非迁移文件的正常回执行为不变（同载荷重放仍返回首次响应）。

**兼容性**：v1 只存在于 15:50–15:58、v2 尚未安装，真实工作区没有 `org.json`，因此现网零影响；本工作区也无 `.agent-team-manager/`。

**回退**：删掉 `receiptVersion` 的两处判定（`replay` 中两个 `if`）即可回到旧重放语义；若要连写入也回退，再把 `remember()` 里的 `receiptVersion` 字段去掉。文件格式向后兼容（多一个字段不影响旧读取）。

**测试**：`a migrated v1 file refuses its old receipts with 409 while a new requestId works`
- v1 文件带一条 v1 形状回执 → 读迁移后 `org-bind`/`org-unbind` 均 409 且文案匹配 `/迁移后旧回执已失效/`；
- 新 requestId 返回 v2 形状（`org.version===2`、`org.project.profile.id==='dev'`）；
- 落盘后旧 requestId 仍 409，`onDisk.requests['legacy-c-1'].receiptVersion===1` 且 `'response' in … === false`；
- 另覆盖"v2 文件里没有 `receiptVersion` 的回执"同样 409。

### 2（§5.3）v2 判定改为形状优先

**根因**：`storedVersion = Number.isInteger(raw.version) ? raw.version : 1` —— `version` 丢失即被判 v1，`normalizeProfile(profile, migrated=true)` 强制回落 `dev/default`，下一次写就把 dev 六键固化，原 custom profile 与其绑定永久丢失。

**改法**（`normalizeModel`）：

```js
const storedVersion = Number.isInteger(raw.version) ? raw.version : null
const explicitV2 = Object.keys(projects).some(id => declaresProfile(projects[id]))
const migrated = !(explicitV2 || (storedVersion !== null && storedVersion >= 2))
```

`declaresProfile()` 判断"任一 `projects[*]` 是对象且自有 `profile` 字段"。即：**只要有项目带 `profile` 就是 v2**，`version >= 2` 只是兜底；两者都不满足才迁移。判定是文件级的（一个文件里任一项目带 profile 即整份按 v2 读）。

**行为变化**：
- 缺 `version` 但项目带 `profile`：`migratedFromV1:false`、不写 `migrate` 历史、custom profile（含 `source:'custom'`）与既有绑定原样读出；写后落盘补上 `version:2`，原绑定不丢（测试断言 `alpha` 绑定在写后仍在）。
- `version:1` 但项目带 `profile`（异常混合形状）：按 v2 处理，不重置 profile。
- 真正的 v1（无任何 `profile` 且 `version < 2` 或缺 `version`）行为不变：仍迁移、仍记一次 `migrate`、仍默认 dev/default。
- 读仍然不写盘（既有测试 + 新测试都断言读后文件字节不变）。

**回退**：把 `migrated` 恢复为 `storedVersion === null ? true : storedVersion < 2`（并删除 `declaresProfile` 的使用）。文件格式无变化。

**测试**：`a version-less file whose project has a profile keeps the custom profile and its bindings through a write`
- 手工去掉 `version` 的 custom 文件 → `migratedFromV1===false`、profile `custom`、`roles:['alpha','beta']`、`alpha` 绑定可见、无 `migrate` 历史、读后文件字节不变；
- 写入 `beta` 绑定后落盘：`version:2`、`profile.id==='custom'`、`alpha` **仍在**、`beta` 新增。

### 3（§5.4）损坏文件上的写操作先备份

**根因**：读降级为空模型（200 + `error`），随后 `mutate()` 无条件把空模型 + 新绑定写回，原损坏字节被直接覆盖，调用方只能从 `error` 字符串知道"降级过"。

**改法**：

- `read()` 增加 `corrupt` 标志：`ENOENT` → `corrupt:false`；JSON 解析失败 / 缺 `projects` 对象 → `corrupt:true`（错误文案不变，仍是"已按空组织模型降级"）。
- `mutate()`：若 `corrupt`，先 `backupCorrupt()` 复制原文件到同目录 `org.json.corrupt-<UTC时间戳>`，把说明追加进本次响应的 `readError`，之后再以空模型继续业务并写入。
  - 时间戳取自 `now()`（UTC ISO），把 `:`/`.` 换成 `-`，例如 `org.json.corrupt-2026-11-23T08-30-40-758Z`（Windows 文件名安全）。
  - 用 `copyFile(src, dst, COPYFILE_EXCL)`：**永不覆盖已有备份**；同一毫秒重名时依次尝试 `-1`…`-19` 后缀，超过 20 个候选则拒绝写。
  - 备份失败 → `fail(..., 409)`，**在创建临时文件之前抛错**，因此原文件、同目录内容都不变（测试断言目录里只有 `org.json`，无备份、无 `.tmp`）。
- 响应：`error` 字符串含「写入前已备份损坏文件为 <路径>，并以空组织模型继续本次写入」；`errors[0]` 增加结构化 `backupPath`（仅在确实备份时出现，既有 `errors` 元素语义不变）。

**行为变化**：
- 损坏文件 + 写：HTTP 仍 200（写成功），`errors` 说明"已备份损坏文件为 X"；同目录出现一个 `.corrupt-*` 备份，字节与原文件完全一致；`org.json` 变为正常 v2 文档；之后正常写入不再产生备份。
- 备份无法创建（如源不可复制/目录不可写）：HTTP **409**，文案含「本次写入已拒绝」，原内容不变。
- 读（`action:'org'`）行为完全不变：仍是 200 + `error` + 空模型视图，**不**备份、不写盘（读路径不触碰备份逻辑）。
- 只损坏一次就只备份一次；后续写若再次损坏会再生成一份新备份（不覆盖旧备份）。
- 备份发生在业务校验之前：若该写请求随后被业务校验拒绝（如角色不属于当前模板），备份仍然保留、原文件仍未被改动（备份是数据保护动作，不写模型）。

**测试模拟说明**：任务允许"用只读目录模拟"备份失败，但本机实测 Windows 上 `chmod 0o555` 对目录不生效（在 0555 目录内创建文件、`copyFile` 均成功），无法模拟。因此备份失败用例改用"`org.json` 是一个目录"这一**真实且确定**的不可复制源（`readFile` → `EISDIR`，`copyFile` → `EPERM`），断言完全等价：409、原内容（目录内 `keep.txt`）不变、目录里除 `org.json` 外没有任何新文件。

**回退**：删除 `mutate()` 中的 `if (corrupt) { … }` 块（保留 `read()` 的 `corrupt` 字段无害），即回到"损坏也直接覆盖"的旧行为；备份文件是普通文件，可直接删除。

**测试**：
- `a write over a corrupt file backs the original up, reports it, and recovers an empty model`：备份文件存在且名字匹配 `/^org\.json\.corrupt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/`、内容与原损坏字节一致、`errors[0].backupPath` 指向真实文件、落盘为 v2 且含新绑定、第二次写 `errors` 为空且不再新增备份。
- `when the corrupt file cannot be backed up the write is refused with 409 and the original is untouched`：409、文案含「备份」「本次写入已拒绝」、`org.json` 仍是目录、`keep.txt` 内容不变、目录内无备份/临时文件。

### 4（§5.2）unbind 与 bind 对称

**根因**：`org-unbind` 的 `kind:'role'` 分支在"项目未落盘"时直接走 no-op（任意 role 都 200 + 「当前没有绑定角色「x」，无需解绑。」），而同一条非法 role 在 bind、以及在已落盘项目上的 unbind 都是 409，错误提示也没说明"角色不属于当前模板"。

**改法**：该分支改为先判定再降级：

1. 项目未落盘 → `fail(…, 409)`，文案说明"项目尚未落盘、无法校验角色是否属于当前模板，请先绑定项目指挥官并完成一次写入后再解绑"；
2. 项目已落盘 → 先 `requireProfileRole()`（role 不在当前 profile → 409 + 可用角色清单），再判断槽位：
   - 槽位为空 → 200 + `changed:false` +「当前没有绑定 X，无需解绑。」（真正的幂等 no-op，保持不变）；
   - sessionId 不匹配 → 409（不变）；
   - 匹配 → 正常解绑（不变）。

**行为变化**：只影响"未落盘项目上的 unbind"和"文案"两类路径；已落盘 + 合法 role 的空槽位仍是幂等 no-op。被拒绝的 unbind **不会创建 `org.json`**（测试断言 `ENOENT`）。

**回退**：把该分支恢复为"未落盘就写 notice"，其余不动。

**测试**：`org-unbind refuses an unpersisted project and an unknown role with 409 while a genuine no-op stays idempotent`
- 未落盘 + `analyst` / `not-a-role` → 409，文案含「尚未落盘」与角色 key；
- 被拒绝后 `org.json` 仍不存在；
- 绑定指挥官后解绑未绑定的 `analyst` → 200、`changed:false`、「无需解绑」；
- 切到 marketing 后解绑 dev-only 的 `architect` → 409，文案含「不属于当前项目模板」与当前可用角色 `market-research`。

### 5（§5.6）过期注释

`src/index.js` 原第 50–52 行：

```
// Explicit organization bindings (overall commander / project commander / six
// project roles). Host services go through hostService so an undeclared cordis
```

改为不写死数量的表述：

```
// Explicit organization bindings (overall commander / project commander / the
// roles of the project's selected profile). The role set comes from the profile,
// never from a fixed list. Host services go through hostService so an undeclared
```

`src/index.js` 本次**只有注释变化（3 行替换为 4 行，git diff 可核）**，路由与响应组装未改。

`org-model.js` 中另有两处出现 "six"，均描述 `dev` 模板自身的六个角色（`ORG_ROLES` 别名注释、`dev` 模板定义），是事实陈述而非"组织模型固定六类"的断言，故按最小改动原则保留。

**回退**：`git checkout -- plugin/dsh-agent-team/src/index.js`。

### 6（§5.6）org 响应提供只读模板目录

**改法**：新增导出 `templateCatalog()`，返回 `[{id,label,roles:[{key,label,order}]}]`（内置 `dev` / `marketing` / `business-analysis`；`custom` 不在列，因为它的 roles 由调用方提供）。`view()` 在 `viewFor()` 结果上追加 `templates`。每次调用都 `cloneRoles` 出全新对象，**不引用模块级 `ORG_TEMPLATES`**。

**范围与取舍**：只有 `action:'org'`（读）响应带 `templates`。写响应（`org-bind` / `org-unbind` / `org-profile`）**不带**，因此幂等回执里不会嵌入静态元数据，`org.json` 也不会因此膨胀；既有字段语义全部未动（纯新增字段）。若下一任务需要写响应也带，只需把 `result.templates = templateCatalog()` 移到 `viewFor()` 即可。

**行为变化**：`action:'org'` 响应多一个 `templates` 字段；其余字段、状态码、历史/视图语义不变。响应被消费方就地修改（改 label、push 角色、截断数组）不会影响服务端模板，也不会写回 `org.json`（测试断言语义与磁盘双重校验）。

**回退**：删除 `view()` 中的 `result.templates = templateCatalog()`（`templateCatalog` 可保留为预留导出）。

**测试**：`the org response carries a read-only template catalog that is never written back`
- `templates` 与 `ORG_TEMPLATES` 逐项深等（id 顺序、中文 label、role 顺序与 order）；
- `view.templates[0].roles !== ORG_TEMPLATES.dev.roles`（不是同一引用）；
- 就地篡改响应后再次读：`templates` 仍与原始目录一致，`ORG_TEMPLATES.dev` 未被污染；
- 写一次后 `org.json` 顶层无 `templates`，写响应也无 `templates`。

## 三、契约变化速查（给"命令寻址 / UI"下一任务）

| 项 | 变化 |
| --- | --- |
| `action:'org'` 响应 | 新增 `templates`（只读副本；仅读响应有） |
| `errors[]` 元素 | 仍为 `{error}`；写操作在损坏文件恢复时多一个 `backupPath` |
| `org-bind` / `org-unbind` / `org-profile` 新增 409 | ① requestId 回执版本过旧 / 回执不完整（文案含「迁移后旧回执已失效」）；② `org-unbind` 项目未落盘；③ 损坏文件备份失败（文案含「本次写入已拒绝」） |
| `requests[*]` 落盘形状 | 新增 `receiptVersion`；旧版回执落盘时只有 `{fingerprint,at,receiptVersion:1}` |
| `org.json` 同目录 | 可能出现 `org.json.corrupt-<UTC>` 备份（仅当写操作遇到损坏文件） |
| 回执语义 | 仍是"首次执行时点快照"（复审 §5.5），UI 不要当作实时状态；本次未改变该语义 |

## 四、未改变的不变式（回归保护）

- 读 `action:'org'` 永不写盘、永不备份；`org.json` 不存在时按空模型返回（`error:null`）。
- 损坏文件读取仍是 200 + `error` + 空模型视图（既有 `damaged org.json degrades…` 测试原样通过）。
- v1 → v2 迁移仍只记录一次 `migrate` 历史、仍只在写入时落盘。
- requestId 指纹算法、同载荷重放返回首次响应、不同载荷 409 均不变（仅增加"旧版本回执"前置判定）。
- 写盘仍是"同目录临时文件 + rename"原子替换；`REQUEST_LIMIT=200` / `HISTORY_LIMIT=500` / `VIEW_HISTORY=50` 未变。
- 既有 16 条 `org-model.test.js` 用例一行未改（`git diff -- test/org-model.test.js` 唯一删除行是第 3 行 `import`，为新增 `readdir`）。
- 插件未安装、宿主未重启、未 `npm install`、未改宿主配置、git 只读（仅 `git diff/status/log`）。

## 五、验证与复跑

```powershell
Set-Location 'D:\技术研发部\agent-team\plugin\dsh-agent-team'
$env:TEAM_TEST_PYTHON = "$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
$env:WORKBENCH_WORKSPACE_ID = 'b97b1daf-a1ab-43a4-a607-0c9572b4a241'
node --check src/org-model.js
node --check src/index.js
node --test test/org-model.test.js      # 22 pass / 0 fail
node --test test/*.test.js              # 173 pass / 0 fail（基线 167）
```

真实输出（含路由级探针）见 `artifacts/V08-ORG-002-tests-utf8.txt`。路由级探针用 `test/p0-support/schema-stub.js` 载入工作区 `src/index.js`，在临时工作区经真实 `/api/agent-team` 处理器验证状态码透出：org 读 200（含 templates）、未落盘 unbind 409、v1 回执重放 409、损坏文件写 200（`errors` 含备份路径且备份字节一致）、恢复后读 200 且 `migratedFromV1:false`。

## 六、回退总览

- 单条回退：见各条"回退"小节（都只涉及局部 `if`/赋值，不影响文件格式向后兼容）。
- 整体回退：本次改动未提交，`git checkout -- plugin/dsh-agent-team/src/org-model.js plugin/dsh-agent-team/src/index.js plugin/dsh-agent-team/test/org-model.test.js` 即回到 V08-ORG-001 的 v2 状态。
- 数据回退：备份文件与 `requests` 里的旧回执条目都是附加数据；如需清理，删除 `*.corrupt-*` 与旧回执条目即可，`version:2` 文档结构不变。
