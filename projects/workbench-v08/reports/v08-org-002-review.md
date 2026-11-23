# V08-ORG-002「组织模型数据完整性加固」窄幅独立复审报告

- 复审人标签：`V08-ORG-002-reviewer-org`
- 复审角色：独立复审员（窄幅：只核 §5.1–§5.6 六条是否落实、是否引入回归；不重审组织模型主体）
- 复审时间：2026-11-23 16:33–16:50（Asia/Shanghai）
- 基线：git 提交 `1b91a05`（V08-ORG-001 已批准版本；`git diff 1b91a05` 即本轮改动）
- 复审对象：`projects/workbench-v08/tasks.json` V08-ORG-002（`status=review`，`review=null`）
  - 作者产物：`artifacts/V08-ORG-002-hardening.md`、`artifacts/V08-ORG-002-tests-utf8.txt`
  - 代码：`src/org-model.js`（+150/−48）、`src/index.js`（+4/−3，**仅注释**）、`test/org-model.test.js`（+322/−1）
- 独立证据：
  - 探针 `artifacts/v08-org-002-review-probe.mjs`（84 条断言，自建上下文，不 import 作者测试）
  - 原始输出 `artifacts/v08-org-002-review-utf8.txt`（`started_at 2026-11-23T08:41:32.679Z` = 16:41:32 +08:00，`cases=84 pass=84 fail=0`）
  - 复用 001 复审保存的真实 v1 样本 `artifacts/v08-org-001-review-v1-real.json`（作者 15:57 v1 冒烟遗留，sha256 `463c1fd3…0fbc`）
- 判定：**APPROVE**（六条全部落实，无阻断项；提出 4 条非阻断建议 + 1 条未归因观察）

## 一、结论

| # | 复审条目 | 落实判断 | 关键证据 |
| --- | --- | --- | --- |
| 1 | §5.1 回执版本化：旧回执不再返回 v1 结构 | ✅ 落实 | S1a–S1k、S1l–S1o、RT4 |
| 2 | §5.3 v2 判定形状优先，custom 绑定不丢 | ✅ 落实 | S2–S2d、S2f、RT（读） |
| 3 | §5.4 损坏文件写前备份 / 备份失败 409 | ✅ 落实（含 EXCL 与 20 候选边界） | S3a–S3r、RT3、RT6 |
| 4 | §5.2 unbind 与 bind 对称 | ✅ 落实 | S4a–S4j、RT2 |
| 5 | §5.6 index.js 注释 | ✅ 落实（代码行 0 改动） | 第二节机械核对 |
| 6 | §5.6 org 响应新增 templates（只读深拷贝、不落库） | ✅ 落实 | S6–S6i、RT1 |

- 改动面严格限于 3 个文件；既有 16 条测试逐字未改（测试文件仅 import 行 +1 处、文件末尾追加）。
- 独立复跑：定向 **22/22**、全量 **173/173**（0 fail / 0 skip），与作者声明一致。
- 未发现回归：迁移、读不写盘、幂等、并发、profile 切换、写响应无 templates 等既有语义均保持。
- 未发现"旧回执处理误拒新请求"或"备份逻辑改动原文件"的问题。

## 二、范围审计

命令与原文（2026-11-23 16:42 前后，工作区 `D:\技术研发部\agent-team`）：

```text
$ git diff 1b91a05 --name-status -- plugin/dsh-agent-team
M	plugin/dsh-agent-team/src/index.js
M	plugin/dsh-agent-team/src/org-model.js
M	plugin/dsh-agent-team/test/org-model.test.js

$ git diff 1b91a05 --numstat -- plugin/dsh-agent-team
4	3	plugin/dsh-agent-team/src/index.js
150	48	plugin/dsh-agent-team/src/org-model.js
322	1	plugin/dsh-agent-team/test/org-model.test.js

$ git diff 1b91a05 --name-only -- <client.js / lib / package.json / scripts / README.md /
    evidence-index.js / command-outcome.js / management.js / overview.js / core.js /
    manager-store.js / attention.js / observe.js / p0-* / model-dispatch-* / bridge.py /
    cordis.patch.yml / 其余全部 test/*.test.js>
（空输出 —— 其他插件文件零 diff）
```

**index.js 仅注释**（机械核对）：`git diff` 的 7 条变更内容行**全部**以 `//` 开头，非注释变更行数 = **0**；替换的 3 行注释 → 4 行注释（"角色集来自项目所选模板"），路由/响应/`capabilities` 未动（RT0/RT1 复验路由仍注册、读响应含 templates）。

**既有 16 条测试逐字未改**：测试文件 diff 只有 2 个 hunk —— `@@ -1,6 +1,6 @@`（唯一删除行是 `import … rm }` → 增加 `readdir`，全文件 diff 删除行数 = 1）与 `@@ -538,3 +538,324 @@`（在文件末尾追加，3 行上下文不变）。逐行比对：基线前 540 行与当前前 540 行在**仅归一化 import 行**后差异 = **0**，当前第 541 行起才是新增测试；`git show 1b91a05:…test.js | Select-String '^test\('` = 16，当前 = 22。

## 三、六条逐一独立验证

### 3.1 §5.1 回执版本化（S1 / RT4）

用**真实 v1 文件**（含 v1 时代 o-1/c-1/r-1 三条回执）验证：

```text
S1   迁移读取仍正常：version=2、migratedFromV1=true、dev/default
S1a  o-1 重放 → 409「requestId「o-1」的回执来自旧版组织模型（迁移后旧回执已失效）；请更换新的 requestId 后重试。」
S1a2 拒绝响应中没有 org 视图（不可能出现 org.version:1）
S1b  o-1 换 org-unbind → 仍 409 旧回执（拒绝优先于业务校验）
S1c  c-1 换 org-profile → 409 旧回执
S1d  r-1（原角色绑定）→ 409 旧回执
S1e  被拒后绑定/状态未变、文件字节未变（读不写盘）
S1f  新 requestId → 200，org.version=2、project.profile=dev；响应 JSON 不含 "version":1
S1g  落盘 requests：o-1/c-1/r-1 = {receiptVersion:1, response 已丢弃}；fresh-1 = {receiptVersion:2, response 保留}
S1h  从磁盘重建模型后 o-1 仍 409（旧 response 确实不可达）
S1i  新回执同 requestId 同载荷重放 → 深度相等（幂等未回退）
S1j  新回执同 requestId 不同载荷 → 409
S1l  v2 文件中"无 receiptVersion 的旧回执" → 409
S1m  receiptVersion:2 但缺 response → 409「回执不完整」
S1n  上述两次拒绝都不写盘
S1o  receiptVersion:2 的条目仍按指纹比较（不同载荷 → 409「不同的组织请求」）
REG6 bind/unbind/profile 新回执全部 receiptVersion:2 且保留 response
```

路由层（RT4）：`POST org-bind` 用旧 requestId → 409，响应无 `org` 字段；新 requestId → 200 且 `org.version=2`（RT5）。
结论：**落实**。旧回执一律拒绝，旧 response 在落盘时被丢弃并从磁盘不可达；新回执幂等行为不变。

### 3.2 §5.3 v2 判定形状优先（S2）

```text
S2   缺 version 但含 profile 的 custom 文件读取：
     migratedFromV1=false、profile=custom/custom、roles=[alpha,beta]、alpha=child-alpha、migrate=0
S2b  读取不写盘（字节不变）
S2c  写 beta → 200 changed=true，视图中 alpha 仍在、beta 新增
S2d  落盘：version=2、profile.id=custom、alpha 原绑定仍在、beta 新增
S2e  真 v1（无任何 profile）仍迁移：migratedFromV1=true、dev/default、analyst 保留、migrate 恰好 1 条
S2f  version:1 + profile 的混合形状 → 按 v2 处理（不重置 profile、无 migrate）
```

结论：**落实**。判定依据为 `projects[*].profile` 存在（代码 `declaresProfile`），`version >= 2` 仅兜底；custom profile 与绑定不再被误迁丢失。

### 3.3 §5.4 损坏文件写前备份（S3 / RT3 / RT6）

```text
S3a  损坏读取仍 200 + error + 空模型（既有行为不变）
S3a2 读响应不冒充已备份（errors[0] 无 backupPath）
S3b  读路径不备份、不写盘
S3c  损坏写 → 200、恢复 v2、errors[0] 含 backupPath，error 文案含「已备份」+「降级」
S3d  同目录恰好 1 个 org.json.corrupt-<UTC>，命名匹配 /^org\.json\.corrupt-\d{4}-\d{2}-\d{2}T\d{2}-\d{2}-\d{2}-\d{3}Z$/
S3e  备份字节与原损坏文件完全一致（sha256 相同）
S3f  backupPath 指向真实文件
S3g  恢复后的 org.json 是正常 v2 文档
S3h  第二次写：errors=[]、不新增备份、无 .tmp 残留
S3i  损坏恢复那次写的回执可按幂等重放
S3j  再次损坏 → 共 2 份备份，旧备份内容不变；S3j2 两份内容分别为两次原始字节
S3p  固定同毫秒的两次损坏写 → base 与 base-1 两份（COPYFILE_EXCL 不覆盖），内容分别正确
S3q  20 个候选名全被占用 → 409「无法创建备份文件名（已尝试 20 个候选）」；原文件字节不变、无新增 .tmp
S3r  并发两次写损坏文件 → 两次成功、只产生 1 份备份，两份绑定都落盘
S3k  备份失败（org.json 是目录）→ 409「…无法备份原文件（EPERM）；…本次写入已拒绝」
S3k2 文案同时含「本次写入已拒绝」；S3l 目录结构不变（只有 org.json，无备份/临时文件）
S3m  org.json 仍是目录，keep.txt 内容不变（发生在临时文件创建之前）
S3n/S3o 损坏 + 业务校验拒绝：备份已生成、原文件字节不变
```

路由层：RT3 损坏写 → 200 + `errors[0].backupPath` + 备份字节一致；RT6 备份失败 → 409 且原目录/`keep.txt` 未变。

结论：**落实**。备份发生在临时文件创建前；`COPYFILE_EXCL` 不覆盖旧备份；失败即拒绝且原文件不变。

### 3.4 §5.2 unbind 与 bind 对称（S4 / RT2）

```text
S4a  未落盘项目 unbind 合法 role → 409，文案含「尚未落盘」
S4b  未落盘项目 unbind 未知 role → 409
S4c  被拒的 unbind 不创建 org.json
S4d  已落盘 + 合法 role 的空槽位 → 200 changed=false「无需解绑」（幂等保留）
S4f  unbind 合法 role 但 sessionId 不匹配 → 409（既有行为）
S4g  unbind 匹配绑定 → 200 changed=true（既有行为）
S4h  不属当前 profile 的 role unbind → 409 + 可用角色清单
S4i  对照：同一 role 的 bind 也是 409（bind/unbind 对称）
S4j  kind=commander 解绑正常（未被牵连）
RT2  路由层未落盘 unbind → 409，状态码透出
```

结论：**落实**。仅"槽位本来就空"是幂等 no-op。

### 3.5 §5.6 index.js 注释（第二节已机械核对）

非注释变更行 0；S5/S5b 复验读接口仍 200、写前置校验仍 400（行为未变）。
结论：**落实**（仅注释）。

### 3.6 §5.6 templates 只读目录（S6 / RT1）

```text
S6   templates = [dev, marketing, business-analysis]，与 ORG_TEMPLATES 深等（id/label/roles/order）
S6b  templates 与模块级 ORG_TEMPLATES 不是同一引用
S6c  就地篡改响应（改 label、改角色 label、push 角色、截断数组）后再请求：templates 仍与原始目录深等，ORG_TEMPLATES 未被污染
S6d  每次请求都是新对象（无共享引用）
S6e  bind/unbind/profile 写响应都不含 templates
S6f  回执重放返回同一写响应且不含 templates
S6g  org.json 顶层与项目层都没有 templates（不落库）
S6h  templateCatalog() 导出存在且每次返回新副本
S6i  带 templates 的读响应仍不写盘（内容与 mtime 不变）
RT1  路由层 org 读 200 且 templates 三个
```

结论：**落实**。

## 四、必核项 a–e 对照

| 项 | 要求 | 结果 | 证据 |
| --- | --- | --- | --- |
| a | v1 文件 + 旧 requestId → replay 409，响应**没有** `org.version:1` 旧结构 | ✅ | S1a（错误响应无 org 字段）、S1f2（新响应无 version:1）、S1g/S1h（旧载荷落盘即丢弃、重建模型不可达）、RT4 |
| b | 缺 version 含 profile 的 custom 文件：读回 custom、写后绑定仍在 | ✅ | S2/S2c/S2d |
| c | 损坏文件：备份字节一致、响应含路径；模拟备份失败 → 409、原文件/目录不变 | ✅ | S3c/S3e/S3f（字节一致）、S3k/S3l/S3m（409、目录与 keep.txt 不变）、RT3/RT6 |
| d | unbind 未知 role 409、空槽位 no-op 200 | ✅ | S4a/S4b/S4d/S4h |
| e | templates 深拷贝（篡改后不受影响）、org.json 无 templates | ✅ | S6c/S6g/S6h |

## 五、回归检查（只查本轮改动影响面）

```text
REG1  v1 读迁移不变：migrate 1 条、读不写盘
REG2  首次写落 v2 且 migrate 只出现一次
REG3  并发 5 次同 requestId 返回同一响应
REG4  并发下角色 history 只写一次（receiptVersion=2 回执复用）
REG5  切 marketing 仍解绑被移除角色并写 profile-changed
REG6  bind/unbind/profile 新回执都带 receiptVersion:2 且保留 response
S1e/S1n  被拒的旧回执/旧版本回执不写盘
S3b/S6i  读路径不写盘（损坏读、带 templates 读）
```

- 写响应仍无 `templates`、读响应仍无写副作用；`errors` 既有语义保持（无备份时 `errors=[]`，损坏写时 1 条并附 `backupPath`）。
- 既有 16 条测试逐字未改且全绿（见第二节/第六节）。

## 六、测试独立复跑

独立执行（2026-11-23 16:34:54–16:35:30，工作目录 `plugin/dsh-agent-team`，node v24.17.0，`TEAM_TEST_PYTHON`/`DSH_PROFILE_DIR`/`WORKBENCH_WORKSPACE_ID=b97b1daf-a1ab-43a4-a607-0c9572b4a241` 按约定设置）：

```text
$ node --check src/org-model.js        started 16:34:54.377  exit=0
$ node --check src/index.js            started 16:34:54.635  exit=0

$ node --test test/org-model.test.js   started 16:34:54.904  exit=0
ℹ tests 22   ℹ pass 22   ℹ fail 0   ℹ skipped 0   ℹ todo 0
finished 16:34:55.900

$ node --test "test/*.test.js"         started 16:35:04.862  exit=0
ℹ tests 173  ℹ pass 173  ℹ fail 0   ℹ skipped 0   ℹ todo 0
finished 16:35:30.528
```

与作者声明（22/22、173/173）一致；全量为基线 167 + 新增 6。

## 七、新发现的问题与非阻断建议

未发现阻断级新问题。以下均为非阻断：

1. **被业务校验拒绝的写也会留下备份，但拒绝响应不告知路径**（S3n/S3o）：损坏文件上先备份、再因非法角色/未知工作区等拒绝；异常路径没有响应体，调用方不知道已产生 `.corrupt-*`。反复重试会在目录里静默累积备份（同毫秒 20 个后改为 409 拒绝）。建议：业务校验全部通过后再备份，或在拒绝文案/错误体里附 `backupPath`。
2. **旧回执拒绝优先于载荷校验**（S1b/S1c）：同一旧 requestId 换动作/载荷返回的是"旧回执已失效"而非"载荷冲突"，调用方无法从状态码区分（均为 409）。可接受、文案已说明；若下一层需要机器区分，建议加错误码。
3. **空 `projects` + 缺 version 仍标 `migratedFromV1:true`**：无实际数据影响，仅语义噪声；可选优化为"无 projects 内容时不标记迁移"。
4. **混合形状按整份 v2 读**（S2f）：文件中只要任一项目带 `profile`，其余 v1 形状项目不再写 `migrate` 记录（仅手改文件可能出现）；属既定设计，建议在实现说明补一句。
5. **`profile:null` 等畸形 profile**：形状判定为 v2 后 `normalizeProfile` 静默回落 dev/default（无 migrate 记录）。仅手改文件可达；建议归一化时记一条 warn 或降级说明。
6. **备份无自动清理/上限**：`.corrupt-*` 只增不减（同毫秒最多 20 个后拒绝写），建议文档说明由运维清理，或在响应中提示。
7. **测试临时目录**：全量测试会在 `%TEMP%` 留下大量 `p0-fixture-*`/`model-*` 目录（既有测试行为，非本任务引入）；作者的 002 路由探针临时目录已清理。

## 八、边界与观察项

| 检查 | 证据 | 结论 |
| --- | --- | --- |
| 未装插件 | 已安装 `profiles/web/node_modules/dsh-agent-team/src/index.js` 的 git blob = `b6287b2e…`（早于 V08-ORG-001 的 `710cfe62…`），且已安装目录没有 `org-model.js`；安装副本 mtime 13:38:17 | 未安装（001/002 均未安装） |
| 未重启 | DSH Desktop 主进程 PID 82976 `StartTime=13:32:45`（早于任务 16:21）；16:35/16:39 的是其子进程 | 未见重启 |
| 未 npm install | `plugin/dsh-agent-team` 下无 `node_modules`、无 `package-lock.json`；profile 的 `pnpm-lock.yaml` 13:38:20、`package.json` 14:48:39 | 未安装依赖 |
| 只写工作区/临时目录 | 工作区无 `.agent-team-manager`；作者只改了 3 个插件文件 + 2 个 artifacts；测试只写 `%TEMP%` 与临时工作区 | 符合 |
| **观察（未归因）** | `profiles/web/cordis.patch.yml` mtime **16:31:24**，处于作者窗口；同一秒 `.dsh-market/log.ndjson` 有 4 条 `toggle dsh-dev-workbench -> off`（16:31:25–27），与此前 14:48–14:49（对应 001 复审时该文件 mtime 14:49:13）同一模式；文件内容为 MCP/预设/mnemon/主题等宿主设置，`dsh-agent-team` 行仍只是既有的 workspaceRoot/python/modelDispatch，无 org 相关新键 | 无证据归于本次代码改动（diff 无配置）；列为观察项，不作为阻断 |

## 九、未核实项

1. **未在已安装宿主验证**：本轮未安装、未重启；路由级证据来自工作区 `src/index.js` + `test/p0-support/schema-stub.js`（与 `test/p0-host.test.js` 同法）调用 `apply` 注册的真实 fetch 处理器，而非运行中的 0.5.6 宿主。
2. **备份失败源**：只用"`org.json` 是目录"（`copyFile` → EPERM）模拟；未验证 ACL 拒绝/磁盘满（ENOSPC）等其他错误，但代码路径相同（非 EEXIST → 409）。
3. **20 候选耗尽**：用固定时钟构造 20 个候选名验证；未验证真实同毫秒连续 20 次损坏（逻辑等价）。
4. **跨进程并发写**：单进程串行链已验（S3r/REG3）；无文件锁，与既有实现一致。
5. **v1 源码不可得**（沿用 001 结论）：真实 v1 样本来自作者 15:57 冒烟遗留文件；未覆盖"v1 历史行缺 kind"等更多历史形状。
6. **宿主配置 16:31:24 写入的归因**：见第八节观察项，未能归因到具体主体。

## 十、复跑方法

```powershell
cd D:\技术研发部\agent-team
$env:TEAM_TEST_PYTHON="$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
node projects\workbench-v08\artifacts\v08-org-002-review-probe.mjs
# 原始输出：projects\workbench-v08\artifacts\v08-org-002-review-utf8.txt

cd plugin\dsh-agent-team
$env:DSH_PROFILE_DIR="C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web"
$env:WORKBENCH_WORKSPACE_ID="b97b1daf-a1ab-43a4-a607-0c9572b4a241"
node --test test/org-model.test.js      # 22/22
node --test "test/*.test.js"            # 173/173
```

探针只在系统临时目录创建/删除工作区（备份用例也在临时目录内），不修改 src/test/账本/作者产物；固定时钟用例只替换探针进程内的 `Date` 并在 finally 恢复。
