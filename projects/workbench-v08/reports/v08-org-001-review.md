# V08-ORG-001「组织模型存储与绑定 API」v2 独立复审报告

- 复审人标签：`V08-ORG-001-reviewer-org`
- 复审角色：独立复审员（只读审计；不做实现、不改代码、不跑作者脚本）
- 复审时间：2026-11-23 16:05–16:22（Asia/Shanghai）
- 基线：git 提交 `c3c4e30`（`git diff c3c4e30` 即工作树相对基线的全部改动）
- 复审对象：作者 v2 重交（账本 `status=review`，`review=null`，`review_history=[]`；v1 于 15:58:12 提交后被 block，15:59:55 重启，16:03:59 重交）
- 被审产物：
  - `projects/workbench-v08/artifacts/V08-ORG-001-implementation.md`
  - `projects/workbench-v08/artifacts/V08-ORG-001-tests-utf8.txt`
  - 代码：`plugin/dsh-agent-team/src/org-model.js`（新增）、`plugin/dsh-agent-team/test/org-model.test.js`（新增）、`plugin/dsh-agent-team/src/index.js`（增量）
- 独立证据：
  - 探针脚本 `projects/workbench-v08/artifacts/v08-org-001-review-probe.mjs`
  - 探针原始输出 `projects/workbench-v08/artifacts/v08-org-001-review-utf8.txt`（153 条断言）
  - 真实 v1 样本副本 `projects/workbench-v08/artifacts/v08-org-001-review-v1-real.json`（见 4.5）

## 一、结论

**APPROVE（通过，无阻断项）。**

模板语义、custom 校验、profile 切换语义、v1→v2 迁移、既有校验、幂等与并发、测试与边界均经独立复算通过；未发现越界改动。共提出 6 条非阻断建议（5.1–5.6），其中 5.1（v1 旧回执重放返回旧结构）建议在下一任务（命令寻址 / UI）开始前处理或明确文档化。

判定依据（要点）：

1. 相对基线只有 3 处改动：`index.js` +11/−1、两个新文件；`test/` 及点名文件零 diff（第二节）。
2. `ORG_TEMPLATES` 内置 3 个角色表 + `custom` 由绑定方给 roles，共 4 个可选 profile；三套内置角色表的 key 与作者描述逐字一致（4.1）。
3. 未选择时读取 `source:'default'`；显式选 dev 才变 `'template'`；重复选择 no-op；`default→template` 恰记 1 次 changed（4.1/4.2）。
4. 切 marketing 后 `profile.roles`、`roles` 槽位同步变化，旧 `architect` 绑定解绑并写 `reason:'profile-changed'` history，同名 key 绑定保留（4.2）。
5. custom 的 21 种非法输入全部 400 且不落盘；key/label/数量/重复/未知模板全覆盖；label 按码点计（24 个 emoji 通过、25 个中文拒绝）；1 与 12 个角色的边界通过（4.3）。
6. 不属于当前 profile 的 role，`org-bind` 与 `org-unbind` 均 409，错误信息列全可用角色（4.4）。
7. v1→v2：读取不写盘、写操作落成 v2、migrate 记录恰好一次、六键绑定按 key 保留；并用作者 15:57 遗留的**真实 v1 org.json** 复算通过（4.5）。
8. 既有校验（工作区 403、归属 403、主会话、直系子会话、未绑指挥官 409、双角色 409、confirmed/requestId、损坏降级、读不写盘）逐条自造输入复核通过（4.6）。
9. 幂等（同载荷重放 / 异载荷 409 / 并发 5 次同 requestId / 并发 6 角色）通过；独立复跑测试 16/16 与 167/167、0 skip（4.7/4.8）。
10. 未装插件（已安装副本与基线 blob 完全一致、无 org-model.js）、未 npm install、未改宿主配置、未在工作区落盘（4.9）。

## 二、范围审计（要求 1）

命令与输出原文（2026-11-23 16:18:31，工作区 `D:\技术研发部\agent-team`）：

```text
$ git diff c3c4e30 --name-status
M	plugin/dsh-agent-team/src/index.js

$ git diff c3c4e30 --numstat
11	1	plugin/dsh-agent-team/src/index.js

$ git diff c3c4e30 --name-only -- \
    plugin/dsh-agent-team/src/client.js plugin/dsh-agent-team/lib \
    plugin/dsh-agent-team/package.json plugin/dsh-agent-team/scripts \
    plugin/dsh-agent-team/README.md plugin/dsh-agent-team/src/evidence-index.js \
    plugin/dsh-agent-team/src/command-outcome.js plugin/dsh-agent-team/src/management.js \
    plugin/dsh-agent-team/src/overview.js plugin/dsh-agent-team/test
（空输出）

$ git status --porcelain -- plugin/dsh-agent-team
 M plugin/dsh-agent-team/src/index.js
?? plugin/dsh-agent-team/src/org-model.js
?? plugin/dsh-agent-team/test/org-model.test.js

$ git hash-object plugin/dsh-agent-team/src/index.js      → 710cfe624c778f65177912b5e678dbb6860dbccb
$ git rev-parse c3c4e30:plugin/.../src/index.js          → b6287b2e554f5ca3d0c360816a3c5aa484f3fe75
$ git hash-object plugin/dsh-agent-team/src/org-model.js → c0d1c6d84f196d012cd5eb07bfd7f99ef676ff99
$ git hash-object plugin/dsh-agent-team/test/org-model.test.js → dc778e7384f1166db6561de62a2e2012ed3393ec
```

`index.js` 的 4 个 hunk（逐行核对，无其它改动）：

```diff
+import { createOrgModel } from './org-model.js'                       // 1 行 import
-  ...'command-outcome']
+  ...'command-outcome','org-model']                                    // capabilities +1 项
+  const org=createOrgModel({root:config.workspaceRoot,service:name=>hostService(ctx,name)})  // + 注释
+  if (['org','org-bind','org-unbind','org-profile'].includes(body.action)) return Response.json(await org.request(body),{headers})
```

结论：**通过**。要求中"三个 org 分支"实际实现为 **1 个 if 分支统一分派 4 个 action**（具体逻辑全在新模块 `org-model.request`），属等价且更内聚的写法，非越界（见 5.6）。`test/` 零 diff，既有断言未改（`git diff c3c4e30 -- test` 为空）。

README/package.json 无需改动：`package.json.files` 含 `src/*.js`，新增 `src/org-model.js` 会随包；`lib/client.js` 未变，三处"delivered bundle 与 workspace source 一致"测试仍通过。

## 三、独立复算环境

| 项 | 值 |
| --- | --- |
| 工作目录 | `D:\技术研发部\agent-team`（探针）/ `plugin\dsh-agent-team`（测试复跑） |
| node | v24.17.0 |
| TEAM_TEST_PYTHON | `C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe` |
| DSH_PROFILE_DIR | `C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web` |
| WORKBENCH_WORKSPACE_ID | `b97b1daf-a1ab-43a4-a607-0c9572b4a241` |
| 探针 | `node projects/workbench-v08/artifacts/v08-org-001-review-probe.mjs`（自建上下文，不 import 作者测试；只在 `%TEMP%` 建临时工作区并清理） |
| 探针结果 | `started_at 2026-11-23T08:18:55.248Z`（=16:18:55 +08:00）/ `finished_at ...55.910Z`，`cases=153 pass=153 fail=0`，wall 0.9s |

探针断言分 7 组：A 模板与 profile（A1–A7c）、B custom 校验（B1–B30）、C 角色 key 与 profile（C1–C4）、D 迁移（D1–D6g）、E 既有校验（E1–E10）、F 幂等与并发（F1–F6b）、G HTTP 路由（G0–G7）。下文引用 `[编号]` 时均可在原始输出中检索到同名行；正文代码块为原始输出摘录（时间戳、临时路径、部分 JSON 细节按需省略），完整原文见 txt。

## 四、逐项独立核实

### 4.1 模型与模板（要求 2）

```text
A1  ORG_TEMPLATES keys: ["dev","marketing","business-analysis"]
A1b ORG_PROFILE_IDS: ["dev","marketing","business-analysis","custom"]
A1c dev: 1:analyst/项目分析 2:architect/项目架构 3:frontend/前端开发 4:backend/后端开发 5:test/测试 6:audit/审计
A1c marketing: 1:market-research/市场调研 2:audience/受众分析 3:content/内容策划 4:channel/渠道投放 5:analytics/数据分析 6:conversion/转化优化
A1c business-analysis: 1:requirements/需求分析 2:process/流程分析 3:data/数据核对 4:stakeholders/干系人 5:report/报告输出
A2  首次读取 profile: {"id":"dev","label":"开发项目","source":"default",...}
A2b 空项目读取不落盘  || before=null
A3  analyst 槽位: {"sessionId":"a-1","declaredAt":"<ISO>","declaredBy":"operator","source":"manual","live":true,"activity":"idle","header":{...}}
A3g disk profile: {...,"source":"default"}（落盘仍是 default，不冒充 template）
A3h history: bind/commander + bind/role×6（项目 7 条）；顶层 bind/overall-commander 1 条
A3l 冷会话（实时集合里没有，仅持久化 header）: live=false、activity=inactive、header 来自持久化
```

- `ORG_TEMPLATES` 只有 **3 个内置角色表**，`custom` 是第 4 个可选 profile（无固定角色表，由绑定方给 roles）——与作者描述、以及 v1 block 时的修订要求"dev/marketing/business-analysis/custom"一致；三套内置角色表的 key 与描述逐字一致。
- 未显式选择时读接口 `source:'default'`，绑定总指挥/指挥官/角色都不会把它改成 template；只有显式 `org-profile dev` 才变 `source:'template'`（A7）。**未冒充 template/manual。**
- 落盘含总指挥、项目指挥官、按模板生成的槽位、来源与时点（`declaredAt/declaredBy/source:'manual'`），满足验收标准 1；读接口返回 profile 定义 + 绑定值 + live/activity/header，满足验收标准 3。

### 4.2 切换到 marketing 与同名 key 保留（要求 2）

```text
A4  profile: {"id":"marketing","label":"市场营销项目","source":"template", roles=marketing 六键}
A4c roles 槽位 = marketing 六键；analyst/architect 不在 roles 中
A4d unbound: [{"key":"analyst","sessionId":"a-1"},{"key":"architect","sessionId":"ar-1"}]
A4e history: unbind/role/analyst/sessionId=a-1/reason=profile-changed
             unbind/role/architect/sessionId=ar-1/reason=profile-changed
A4f history: profile/profileId=marketing/fromProfileId=dev
A4g notice: 已切换为「市场营销项目」；以下角色不在新模板中，已解绑：项目分析、项目架构。
A4h 绑定 market-research 成功
A5  切到 custom[{market-research,extra}]：market-research 绑定保留（sessionId 不变）、extra=null、unbound=[]
A5b 没有产生多余 unbind（profile-changed 仍为 2 条）
A6  重复选同一 custom：changed=false，"未重复写入"，historyCount 不变
A7  default→template：before=default、changed=true、after=template；再选 dev changed=false
```

结论：**通过**。语义与作者描述一致，且"同名 key 保留"在 marketing→custom 场景验证（不是仅 dev→custom）。

### 4.3 custom 校验（要求 3）

21 种非法输入逐条独立构造，全部 `status=400` 且**文件内容与 mtime 均未变化**（B22），`profile` 未被污染（B23）：

| 用例 | 输入 | 结果 |
| --- | --- | --- |
| B1–B3 | 缺 roles / roles 非数组（对象、字符串） | 400「自定义模板必须提供 roles 数组。」 |
| B4 | `roles: []` | 400「角色数量必须为 1–12 个。」 |
| B5 | 13 个角色 | 400 同上 |
| B6 | key `Bad_Key`（大写+下划线） | 400「key…不合法：必须以小写字母开头，仅含小写字母、数字或连字符，长度 2–24。」 |
| B7 | key `a`（1 位，低于下限 2） | 400 同上 |
| B8 | key 25 位（超上限 24） | 400 同上 |
| B9 | key `9lead`（数字开头） | 400 同上 |
| B10 | key `ab cd`（空格） | 400 同上 |
| B11 | key 非字符串 123 | 400「key「(空)」不合法…」 |
| B12 | label `''` | 400「名称必须为 1–24 个字符。」 |
| B13 | label 全空格（trim 后空） | 400 同上 |
| B14 | label 25 字符 | 400 同上 |
| B15 | label 非字符串 42 | 400 同上 |
| B16 | key 重复 `dup` | 400「角色 key「dup」重复。」 |
| B17/B18 | 角色项 null / 数组 | 400「第 1 个角色必须为 {key,label} 对象。」 |
| B19/B21 | 未知模板 `marketing-plus` / `custom-plus` | 400「未知的项目模板…；可用内置模板：dev、marketing、business-analysis，或 custom。」 |
| B20 | 空 `profileId` | 400「profileId 不能为空。」 |

边界与正例：

- B24：label `'中'.repeat(24)`、`'😀'.repeat(24)`（24 码点 / 48 UTF-16 单元）、key 24 位 —— 全部通过，**证明按 Unicode 码点计数**；`'中'.repeat(25)` → 400（B24b）。
- B25：12 个角色（上限）通过；B30：1 个角色（下限）通过且旧槽位被解绑。
- B27–B29：合法 custom `[research, reporting]` 可选中、可绑定、可读回，落盘 `source:'custom'` 且 roles 两键。
- B26：内置模板忽略传入 `roles`（`dev` + 垃圾 roles → 仍 dev 六键）。属作者文档化的取舍（实现说明 §5.1），不误导。

### 4.4 角色 key 必须属于当前 profile（要求 4）

```text
C1 org-bind role=architect（当前 marketing）→ 409
   角色「architect」不属于当前项目模板「市场营销项目」；当前可用角色：
   market-research（市场调研）、audience（受众分析）、content（内容策划）、
   channel（渠道投放）、analytics（数据分析）、conversion（转化优化）。
C1b 错误信息列全 marketing 六个可用角色
C2 org-unbind role=architect → 409，同样的可用角色列表
C2b 被拒后 roles 只有 marketing 槽位、无 architect
C3 market-research 可绑定
```

结论：**通过**（bind 与 unbind 都 409 + 列表）。仅有一个边界不一致，见 5.2。

### 4.5 v1→v2 迁移（要求 5）

**(a) 合成 v1 样本（版本 1、六键 roles、analyst/backend 已绑）**

```text
D1  version=2、migratedFromV1=true、profile=dev/default
D1b 原六键绑定按 key 保留：analyst=a-1、backend=be-1
D1c migrate history 恰好 1 条：{action:'migrate', kind:'profile', profileId:'dev',
    reason:'v1-to-v2', declaredBy:'system:migration'}
D1d 读取后文件字节完全不变（读不写盘）
D1e 再读一次仍不写盘、migrate 仍 1 条
D2  首次写操作后 disk.version=2、migrate=1；六键绑定仍在，新 architect 落盘
D2d 再读 migratedFromV1=false、migrate 仍 1 条（只迁移一次）
D2e 第二次写操作不会重复追加 migrate
```

**(b) 真实 v1 样本（强证据）**

作者 15:57 的 v1 路由冒烟在 `%TEMP%\v08-org-route-rZS4k5\.agent-team-manager\org.json` 遗留了一份**真实 v1 文件**（version 1、六键 roles、3 个 v1 回执 o-1/c-1/r-1）。我只读复制为 `artifacts/v08-org-001-review-v1-real.json`（sha256 与原文件一致 `463c1fd3…0fbc`），用它复算：

```text
D6  读取：version=2、migratedFromV1=true、dev/default、commander=commander-1、
    architect=child-1（绑定按 key 保留）
D6b 读取不写盘（字节不变）
D6c 历史 actions: bind/commander, bind/role, migrate/profile（2 条原历史 + 1 条 migrate）
D6d 重放真实 v1 回执 o-1 → 返回 v1 旧结构（org.version=1、project 无 profile），不是 409
D6e 重放（写动作）把真实 v1 落成 v2：version=2、migrate=1、architect 不丢
D6f 重放不改变当前视图（仍 dev/default、architect 在 child-1、migratedFromV1=false）
D6g 再次重放仍返回同一 v1 旧结构（回执未升级）
```

结论：迁移本身**通过**——不写坏数据、只迁移一次、绑定按 key 保留、读不写盘。D6d 是作者已提示的"v1 旧回执可能返回旧结构"，我判定**非阻断**（理由与建议见 5.1）。

### 4.6 既有校验未回退（要求 6）

全部自造输入（E 段），逐条核对：

| 用例 | 输入 | 期望 | 实际 |
| --- | --- | --- | --- |
| E1/E1b/E1c | 未注册工作区 org / org-bind / org-profile | 403 | 403「未知工作区；请先在 DSH 中打开该工作区。」 |
| E2 | 会话不在 `workspace.sessionIds` | 403 | 403「会话 foreign-1 不属于工作区…」 |
| E3 | 子会话绑项目指挥官 | 403 | 403「必须是主会话，不能是成员子会话。」 |
| E3b | `origin='subagent'` 无父的主会话绑指挥官 | 403 | 403「不能是子代理会话。」 |
| E4 | 非直系子会话绑角色 | 403 | 403「必须是项目指挥官的直接子会话…」 |
| E4b | 宿主查不到 header 的会话绑角色 | 403 | 403「无法确认角色会话的归属信息…」 |
| E5 | 同会话双角色 | 409 | 409「同一会话不能同时担任…已担任项目分析。」且状态未写坏 |
| E6 | 同槽位换会话 | rebind 允许 | 200、changed=true、entry.action=rebind |
| E7–E7j | 缺 confirmed / false / 缺 requestId / requestId 201 字符 / kind 非法 / role 空 / org-profile 缺参 / 未知 action / body 非对象 | 400 | 全部 400（中文错误） |
| E8 | 未绑指挥官绑角色 | 409 | 409「该项目尚未绑定项目指挥官…」 |
| E9 | 损坏 JSON / 缺 projects | 200 + error + 空模型 | 200、`error` 含"降级"、errors 1 条、dev/default；读取不修复不写盘（E9b/E9c） |
| E10 | 连续 3 次 org 读取 | 文件与 mtime 不变 | mtime 前后一致（原始输出 E10 行） |
| A3j | 直接 `ctx.agents` 访问 | 守卫生效 | 抛 `cannot get property "agents" without inject`，org 仍可经 `ctx.get` 工作 |

结论：**通过**，既有校验无回退。

### 4.7 幂等与并发（要求 7）

```text
F1  同 requestId 同载荷重放 → 深度相等
F1b 重放不重复写 history（总指挥 history=1）
F2  同 requestId 不同载荷 → 409；绑定仍是首次的 root-1
F3  org-profile 重放相等；F3b 不同 profileId → 409
F4  并发 5 次同 requestId → 5 个响应完全相同（都返回首次 changed=true 的快照）
F4b 并发下 commander history 恰好 1 条
F5  并发绑定 6 个不同角色全部成功
F5b/F5c 6 个槽位无丢失更新，落盘齐全（串行链 + 临时文件 rename）
F6  切换 profile 后旧 requestId 重放返回首次快照（profile=marketing，当前为 business-analysis）
F6b 该重放不改变当前状态
D3  旧回执指纹不同 → 409（fail-closed，不返回错数据）
```

结论：**通过**。关于"profile 切换后旧 requestId 重放"：返回首次响应是幂等的标准语义，重放不会回写状态；消费方需知道响应是时点快照（见 5.5）。

### 4.8 测试（要求 8）

独立复跑（2026-11-23 16:14:56–16:15:33，工作目录 `plugin\dsh-agent-team`，环境同上表）：

```text
$ node --check src/org-model.js          started 16:14:56.704  exit=0
$ node --check src/index.js              started 16:14:56.993  exit=0

$ node --test test/org-model.test.js     started 16:15:01.576  exit=0
ℹ tests 16   ℹ pass 16   ℹ fail 0   ℹ skipped 0
finished 16:15:02.553

$ node --test "test/*.test.js"           started 16:15:06.961  exit=0
ℹ tests 167  ℹ pass 167  ℹ fail 0   ℹ skipped 0
finished 16:15:33.776
```

- 16 与 167 与作者声明一致；0 skip（含 `WORKBENCH_WORKSPACE_ID` 那条真实 P0 绑定用例）。
- `git diff c3c4e30 -- test` 为空：**只有新增文件**，既有断言未改。
- 注意：`test/host.test.js`、`test/host-route-guard.test.js` 按 `DSH_PROFILE_DIR` 加载**已安装的 0.5.6 副本**（非工作区源码），因此 167 中的宿主用例并不覆盖新 org 代码；org 路由由 `test/p0-host.test.js` 的 Schema stub 载入工作区 `src/index.js`（新代码）但与 org 无关。**org 的路由接线由我的 G 段探针独立覆盖**（探测等价于生产 `apply` 的路由回调）。

### 4.9 边界（要求 9）

| 检查 | 证据 | 结论 |
| --- | --- | --- |
| 没装插件 | 已安装 `profiles/web/node_modules/dsh-agent-team/src/index.js` 的 git blob = `b6287b2e5…` = `c3c4e30:` 基线 blob；已安装目录**没有** `org-model.js`；`src/client.js/core.js/management.js/overview.js/evidence-index.js/command-outcome.js`、`lib/client.js`、`package.json`、`README.md` 与基线 blob 全等 | 未安装 |
| 没重启宿主 | 主 Electron 进程 PID 82976 `StartTime=2026/11/23 13:32:45`（早于任务 15:49；16:16 的是其子进程），已安装副本 mtime 13:38:17 早于任务 | 未见重启 |
| 没 npm install | `plugin/dsh-agent-team` 下无 `node_modules`、无 `package-lock.json`；profile 的 `pnpm-lock.yaml`/`package.json` mtime 13:38/14:48（早于任务） | 未安装依赖 |
| 没改宿主配置 | `profiles/web/cordis.yml` 14:42:51、`cordis.patch.yml` 14:49:13、`package.json` 14:48:39，均早于 15:49；15:40 后仅有 `cache/compile-cache`、`sessions/`、`storages/workspace.json`、`desktop-storage.json`、`desktop-workbenches/state.json` 等运行时状态变化 | 未改配置 |
| 只写工作区 org.json / 测试临时目录 | 工作区**不存在** `.agent-team-manager/`（未落盘任何 org 数据）；写入只发生在 `%TEMP%`（作者的 `v08-org-smoke`、`v08-org-route-rZS4k5` 遗留；我的探针临时目录均已清理） | 符合 |

## 五、逐条核对表

| # | 要求 | 结论 | 证据 |
| --- | --- | --- | --- |
| 1 | 范围：仅 index.js 增量 + 两新文件；点名文件零 diff；既有断言未改 | ✅ | 第二节 |
| 2 | 模板：4 个可选 profile、六类 key 与描述一致 | ✅（3 角色表 + custom，共 4 个 profile id） | A1–A1h |
| 3 | 未选时 `source:'default'`，不冒充 | ✅ | A2、A3f、A7 |
| 4 | 切 marketing：profile.roles/槽位变化、旧绑定解绑 + `reason:'profile-changed'`、同名 key 保留 | ✅ | A4–A5c |
| 5 | 重复同模板 no-op；`default→template` 记一次 changed | ✅ | A6、A7–A7c |
| 6 | custom：key 正则 / label 1–24 码点 / 数量 1–12 / 重复 / 空数组 / 未知模板；合法 custom 可绑定读取 | ✅ | B1–B30 |
| 7 | 不属于当前 profile 的 role：bind/unbind 均 409 + 可用角色列表 | ✅（空项目 unbind 例外见 5.2） | C1–C3 |
| 8 | v1→v2：读不写盘、写落 v2、migrate 一次、六键按 key 保留 | ✅ | D1–D2e、D6–D6g（真实 v1） |
| 9 | 既有校验未回退（≥4 条自造） | ✅（14 组、30+ 断言） | E1–E10、A3j |
| 10 | 幂等与并发；profile 切换后旧 requestId 重放 | ✅（快照语义见 5.1/5.5） | F1–F6b、D3、D6d |
| 11 | 测试 16 / 167，`git diff -- test` 仅新增 | ✅ | 4.8 |
| 12 | 边界：未装/未重启/未 install/未改配置/只写允许位置 | ✅ | 4.9 |
| AC1 | 落盘含总指挥/项目指挥官/角色成员，显式绑定 + 来源与时点 | ✅（角色由 profile 决定，dev 即六类） | A3–A3h |
| AC2 | 会话归属 / 指挥官主会话 / 角色直系子会话 | ✅ | E2–E5 |
| AC3 | 只读返回绑定与宿主实时状态；不推断不补位；正反例 | ✅ | A2d、A3e、A3l、A4c、E1–E10 |

## 六、非阻断建议（不影响本次通过）

### 5.1 v1 旧回执重放会返回旧结构（建议下一任务前处理）
- 事实：v1 与 v2 的 `requestId` 指纹算法相同（我用真实 v1 文件复算：o-1 `1c530986…`、c-1 `67bf5d93…`、r-1 `0f370c78…` 与存储值完全一致）。因此迁移后重放 v1 时代的 requestId 会原样返回 **v1 形状**响应（`org.version:1`、`project` 无 `profile`、无 `migratedFromV1`），D6d 已复现；第二次重放仍是旧结构（D6g）。
- 判断：这**不构成阻断**。理由是（a）落盘数据仍是正确的 v2，重放不回写状态（D6e/D6f）；（b）v1 从未安装、当前工作区也没有 `org.json`，真实工作区不会存在 v1 回执（v1 只活了 15:50–15:58，仅留下 %TEMP% 冒烟文件）；（c）同载荷返回首次响应是幂等的标准语义。
- 但下一任务（命令寻址/UI）会消费 org 响应，旧形状缺 `profile` 可能触发 `undefined` 访问。建议：迁移时丢弃 `requests` 回执（或给回执加 `receiptVersion`，旧版本 requestId 一律 409 提示换新 requestId），并在实现说明中写明"回执是时点快照，可能不含新字段"。

### 5.2 空项目的 `org-unbind role` 不校验 profile（C4）
- 事实：项目从未落盘时 `org-unbind` 走"空槽位 no-op"分支，任意 role key 都返回 200 + `当前没有绑定角色「x」，无需解绑。`；而同一非法 role 在 bind、以及在已落盘项目上的 unbind 都是 409。
- 影响：无状态变化、`changed:false`，不会写坏数据；但与要求 4 的"绑定与解绑都拒绝"字面不一致，且错误提示没说明"该角色不属于当前模板"。
- 建议：unbind 先 `requireProfileRole`，或在该分支的 notice 中区分"角色不在当前模板"。

### 5.3 缺 `version` 的 v2 形状文件被当成 v1（D4/D4b）
- 事实：手工删除 `version` 的 v2 文件（含 custom profile 与绑定）读取时 `migratedFromV1=true`、profile 重置为 dev/default、视图中出现 dev 六键；随后一次写操作（D4b）把 dev/default 固化落盘，`analyst` 新绑定写入，原 custom 的 `alpha` 绑定**永久丢失**（落盘 roles 仅 dev 六键）。
- 影响：只有文件被手工改坏/裁掉 version 时触发；正常写入恒带 `version:2`（D1–D2e 已证）。
- 建议：v2 判据改为"`projects[*].profile` 存在且可解析"或同时要求 `version >= 2`；仅在无 profile 时才迁移。

### 5.4 损坏文件的写操作会以空模型覆盖原内容（E9d）
- 事实：`org.json` 非法 JSON 时读取降级为空模型（200 + error），随后任一写操作会把空模型 + 新绑定写回，**原损坏内容被直接覆盖**，调用方只从响应的 `error` 字段得知降级。
- 影响：作者只在实现说明写了"损坏仍按空模型降级，不抛穿"，未写"写入会覆盖"；这是复审任务允许的取舍，但建议显式化。
- 建议：写前若 `readError` 非空则拒绝写（409/503，提示先修复/备份），或先写 `org.json.bak-<ts>` 再覆盖；并在实现说明补充该行为。

### 5.5 幂等回执是"时点快照"（F6、G6c）
- 事实：profile 切换后重放旧 requestId 返回切换前的 profile 与槽位；G6c 中重放的响应仍是 dev 六键，而当前已是 marketing。
- 判断：属标准幂等语义、不改状态，不阻断；但 UI/命令层不要把它当实时状态。建议文档明确，或在契约里注明"响应仅代表首次执行时点"。

### 5.6 其它小项
- `index.js:50-52` 注释仍写 "six project roles"，是 v1 措辞；建议改为"roles from the selected profile"（仅注释）。
- 模板目前不可枚举：`ORG_TEMPLATES/ORG_PROFILE_IDS` 只在服务端模块导出，org 读响应没有 `templates` 字段。本任务不做 UI，可接受；下一任务做模板选择界面时建议在 `org` 响应附上内置模板列表。
- `ORG_PROFILE_IDS`、`orgStore`、`buildProfile`、`sameProfile` 为导出但当前无外部调用（测试也未用），属预留接口，可保留。

## 七、未核实项

1. **v1 源码不可得**：v1 未提交（只在 15:50–15:58 存在），无法逐行核对其历史行/回执写入逻辑。我用作者 15:57 遗留的真实 v1 `org.json` 复算迁移与回执（副本见 artifacts），但如需覆盖"v1 历史行缺 `kind` 会被丢弃"这类极端形状，需要 v1 源码或更多样本。
2. **真实宿主路由未验证**：本轮未安装插件、未重启。G 段用工作区 `src/index.js` + `test/p0-support/schema-stub.js`（与 `test/p0-host.test.js` 同法）验证路由接线与状态码透出；运行中宿主仍是 0.5.6，org 接口在宿主里尚不存在。安装后建议按 5.1 的结论做一次带 v1 文件的重放冒烟。
3. **作者 `tests-utf8.txt` 的原始输出**：只做命令/数字/时间一致性核对（16/167、node --check、环境变量一致），我独立复跑得到相同结果；未验证其终端环境。
4. **多进程并发**：单进程内串行链已验（F4/F5）；两个进程同时写同一 `org.json` 无文件锁，与既有 `manager-store` 行为一致，本任务未要求。

## 八、如何复跑

```powershell
cd D:\技术研发部\agent-team
$env:TEAM_TEST_PYTHON="$env:LOCALAPPDATA\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe"
node projects\workbench-v08\artifacts\v08-org-001-review-probe.mjs
# 原始输出：projects\workbench-v08\artifacts\v08-org-001-review-utf8.txt

cd plugin\dsh-agent-team
$env:DSH_PROFILE_DIR="C:\Users\Administrator\AppData\Roaming\dsh-desktop\harness\profiles\web"
$env:WORKBENCH_WORKSPACE_ID="b97b1daf-a1ab-43a4-a607-0c9572b4a241"
node --test test/org-model.test.js      # 16/16
node --test "test/*.test.js"            # 167/167
```

探针只在系统临时目录创建/删除工作区，不修改 src/test/账本/作者产物；`v08-org-001-review-v1-real.json` 是对作者遗留 v1 冒烟文件的只读副本（原文件未改动）。

