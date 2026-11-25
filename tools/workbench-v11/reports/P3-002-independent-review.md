<!-- p0-path-migration:2026-11-25
本目录已于 2026-11-25 从 `projects/workbench-v11` 迁至 `tools/workbench-v11`。
原因：p0-read.py 会扫描 `projects/` 下每个目录并要求六个旧账本文件；`projects/workbench-v11`
仅为产物工作区（artifacts/ + reports/），无 project.json，导致 sample() 报
SOURCE_INVALID，进而使 p0-store.py:364 的 `or s['errors']` 对所有 bind 模式
抛出 SOURCE_CHANGED。迁出后 p0 身份集仍为 12 个 mission、bindingCandidateHash 不变。
本文中仍出现的 `projects/workbench-v11` 路径属**历史证据记录**（当时确为该路径），特此说明，
未作改写以免篡改审计痕迹。复算命令请改用 `tools/workbench-v11/reports/`。
-->

# P3-002 独立复审结论（冻结版本）

- 结论：**rejected**（针对下列冻结 SHA-256 的实现；不是对 t5 后续修复版本的判断）
- 复审人：qa-reviewer-m3
- 复审时间：2026-11-24（Asia/Shanghai）
- 证据等级：源码 + 注入式测试替身（S）；没有在真实宿主验收，不声称 T2-07/T2-12 已完成。

## 1. 审查对象锚点

以下 SHA-256 是本复审实际读取/运行的冻结版本。t5 已获授权修改部分文件，因此本报告的结论仅对这些散列对应版本有效：

| 文件 | SHA-256 |
|---|---|
| `plugin/dsh-agent-team/src/relation-store.js` | `14701017acb0aa0238bf37d4c51518a9b1c9800aab6f26c2fe42f4e27abd2969` |
| `plugin/dsh-agent-team/src/loop-store.js` | `07194f6809762122b02f024d504c399d8e9e855c168dcb059a4f3c394044e08e` |
| `plugin/dsh-agent-team/test/relation-store.test.js` | `21cca27a9542e8763ddde394b5048081a5f2afa816b2d43a4439d8637950a2a6` |
| `plugin/dsh-agent-team/test/loop-store.test.js` | `bb20e81750dd49199ab9f25417a97e2ec56984e020c202d670daec8c48066da0` |
| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | `c582111b83efd6a0c556fff12d054ae990edcb1a7c0bc96a00a5f78127dc2238` |
| `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | `2a640e324851b62bed1e52913c1092e05858f34c1e39eb170f1f1f3dae72f483` |

Attempt 1 在 t5 开工前自行取得的 SHA-256/mtime 快照位于临时根 `C:\Users\Administrator\AppData\Local\Temp\qa-p3-5b6908d41f7e4376abc2e6ef47f1424c\before.json`。该快照显示六个被测文件 hash 与 mtime 均未变化。随后 captain 报告已于 12:23 独立核对同一冻结版本。不得将本报告误用于 t5 修改后的版本。

改前证据：`relation-store.js` 改前副本不可得，采用阶段二独立复审留档：`P2-012-final-review.md` 第30行记录 SHA `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a`、58718 bytes、mtime 2026-11-23 18:30:49；此缺口按 captain 裁定不计为未达标。`acceptance-v2.test.js`、`acceptance-v2-fixtures.mjs` 改前副本位于 `%TEMP%\p3-002-baseline\`，其 SHA 与 `P2-012-final-review.md` 第42–43行记录逐字匹配。`relation-store.test.js` 改前副本不可得，无法声称该文件逐行差异已闭合。

## 2. 必须驳回的发现

### R1 — 人工登记允许伪造宿主确认

- 文件/位置：`plugin/dsh-agent-team/src/relation-store.js:502-523`（关键确认判断为 502–520；写入/序列化处另见 `:527-548`）。
- 问题：`hostVerified` 仅由请求字段 `src.hostVerified === true` 决定；当调用者同时给出 `confirmationStatus='confirmed'` 和任意非空 `confirmationEvidenceRef`，代码接受该声明并将未知原因置空。确认登记者可自我授予 hostVerified，不要求宿主来源或可信证据。
- 独立攻击结果：直接调用 `registerPlanReference({missionId,planVersionId:'forged',revision:1,contentHash:'fake',confirmationStatus:'confirmed',confirmationEvidenceRef:'fake',hostVerified:true,source:'manual'})` 成功；随后 `store.create('attempt',...)` 成功。回显记录 `confirmationUnknownReason:null`。复现记录在临时根 `...\extra.log` 与 captain 独立探针结论一致。
- 必须修复：人工登记路径不得接受任意调用者提供的 `hostVerified:true` 作为宿主确认权威。宿主确认必须来自可验证的宿主权威通道/证据；无法验证时始终保留 `PLAN_CONFIRMATION_NOT_HOST_VERIFIED`，不得据此解除未知状态或通过执行门禁。

### R2 — rework 忽略 taskId，且在两种分支产生错误语义/数据

- 文件/位置：`plugin/dsh-agent-team/src/loop-store.js:794-841`，尤其 `:800-802` 只核 mission；`rerun:true` 在 `:806-815` 创建新 Attempt；新 Submission 与旧状态写入在 `:819-832`。
- 问题：`rework` 接受调用方的 taskId，但只比对 missionId。独立复现以任务 T-001 的提交传入 `taskId:'WRONG-TASK'`、`rerun:false`，方法成功创建 Submission，并把旧提交由 `submitted` 改为 `superseded`（revision 1→2）；错误 taskId 被静默忽略。按契约 task 身份由 Attempt 推导，submission 没有 task_id 列。`rerun:true` 则会把错误 taskId 写入新 Attempt，造成任务身份分叉。
- 必须修复：在任何副作用之前（尤其 `rerun:true` 创建 Attempt 之前）由 `previousSubmissionId` → 原 Attempt 推导旧 `(missionId,taskId)`，并验证与传入的二元组完全相同；不符须 409，且 Attempt/Submission 行数、旧提交状态/revision/hash 均不变。

两项均由 Captain 在本轮独立重现，见 `P3-005-captain-confirmed-defects.md`；此处拒绝依据仍是本复审自己的探针与源码路径观察。

## 3. 独立验证摘要

### 多轮全套测试

工作目录 `plugin/dsh-agent-team`，命令三次连续执行：

```powershell
$env:TEAM_TEST_PYTHON='C:\Users\Administrator\AppData\Local\Programs\DSH Desktop\resources\office-runtime\primary-runtime\dependencies\python\python.exe'
node --test test/project-identity.test.js test/relation-store.test.js test/legacy-adapters.test.js test/acceptance-v2.test.js test/loop-store.test.js
```

每轮原始尾部摘要：

```text
ROUND=1 EXIT=0
ℹ tests 104
ℹ pass 104
ℹ fail 0
ℹ duration_ms 23003.5276

ROUND=2 EXIT=0
ℹ tests 104
ℹ pass 104
ℹ fail 0
ℹ duration_ms 25359.7444

ROUND=3 EXIT=0
ℹ tests 104
ℹ pass 104
ℹ fail 0
ℹ duration_ms 24502.0705
```

原始日志位于 TEMP 根 `round-1.log` 至 `round-3.log`。这是稳定绿灯，但不能覆盖下面的明确反例。

### 独立变异矩阵

在 TEMP 副本中修改实现代码，分别运行：

```powershell
node --test test/relation-store.test.js test/loop-store.test.js
```

在每个 mutant 下，命令均退出 1；本体没有被改动。矩阵（测试总数 55）：

| TEMP 变异 | 结果 |
|---|---:|
| bypass-parents：绕过 validateParents | 35 pass / 20 fail |
| unregistered：跳过未登记拒绝 | 47 / 8 fail |
| cross-mission：跳过跨 mission 拒绝 | 52 / 3 fail |
| unconfirmed：跳过确认状态门 | 52 / 3 fail |
| revision：跳过 revision 门 | 53 / 2 fail |
| hash：跳过 contentHash 门 | 53 / 2 fail |
| cross-task：将 `||` 改成 `&&` 语义 | 53 / 2 fail |
| transition：放开状态迁移拒绝 | 52 / 3 fail |
| intent-idempotency：放开 requestId intent 冲突门 | 54 / 1 fail |

精确测试结果文件：TEMP `mutation-<name>.log`。变异驱动脚本见本报告目录 `qa-mutations.mjs`；其操作是读副本、写入各变异并恢复副本，不碰工作区被测源/测试。变异证据支持 D-1 与 requestId/状态迁移守门的判别力，但不抵消 R1、R2。

### 跨 task 返工反例

独立调用 `loop.rework({missionId,taskId:'WRONG-TASK',previousSubmissionId:<T-001提交>,submission:...,rerun默认false})` 成功；提交数从 1 增至 2；旧提交 status `submitted`→`superseded`、revision 1→2。旧内容字段保留，但状态与 revision 已被改变，违反要求的 0 状态变化。详见 TEMP `extra.log`。源码层 relation-store 的 `supersedes` 直接校验使用 `(missionId,taskId)`，但 loop-store 的高层 `rework` 在构造提交前漏掉 taskId 一致性检查，故仍可绕过调用语义。

### plan_reference 复合主键、直接写路径及四态

源码检查：`store.create` 在 `relation-store.js:1398` 调用 `validateParents`；attempt 分支 `:1098-1179` 对 assignment 与 plan 引用执行校验。直接 API 的 D-1 测试位于 `test/relation-store.test.js:842-918` 等，可见临时变异中守门移除后红灯。跨 mission 拒绝、同名 plan 跨 mission 的注册语义在相应 D-1 测试和复合主键表定义处覆盖。

独立构造的 `Attempt=ended` 快照为 `reviewCount:0, reviewVerdict:null`，证明执行结束不蕴含审核通过（TEMP `extra.log`）。新旧 submission 精确审核等路径有全套测试覆盖；但针对“审核旧提交不改新提交的 revision/hash”未另作独立断言探针，按证据纪律不将此点声明为独立通过。

### 测试未弱化 / 阶段二 69 条基线

`acceptance-v2.test.js` 与 fixtures 有阶段二可核对副本。实现者基于原本报告的差异是纯插入 +15 行 / +24 行、0 删除；阶段二独立记录的原本 SHA 与副本一致。`__evidence__` 覆盖断言在当前文件 `acceptance-v2.test.js:1944-1946` 仍显式要求至少16个节点及两个证据节点；不能把报告宣传语“全部 14 条”单独当成逐字证据。该二文件未见删除既有行，改动属 setup 登记插入。

限制：`relation-store.test.js` 改前副本缺失，故无法逐行证明它的原有 20 条断言完全未改动；仅能基于实施任务报告和当前测试的结构/行为，不能核实“既有 69 条基线每条断言、分支都未被削弱”。`loop-store.test.js` 为新增文件，不属于 69 条阶段二基线。拒绝判断无须把此证据缺口当作额外缺陷，但不将该 acceptance 标成通过。

### 旧账本零破坏

实跑：

```powershell
node tools/workbench-v11/reports/ledger-compare.mjs "$env:TEMP\p3-002-ledger-before.txt"
```

输出：`BASELINE_FILES=424 / CURRENT_FILES=2277 / MISSING=0 / CHANGED=0 / VERDICT=ZERO_DAMAGE`，退出 0。该基线快照采集于 `2026-11-24T11:39:44.8173095+08:00`（文件 mtime），在 t3 写入之前；由它支持的是阶段三范围之前的旧账本无损。相较更早的 48 文件 `p2005r1-after` 基线，存在历史并发期间 5 个内容变化；Captain 核验这 5 项 mtime 均不晚于 11:12:38，而阶段三首个产物为 11:31:02。故不能将更早基线的历史变化归因于阶段三。阶段三项目内新增文件属 additions，不是丢失/改写旧基线文件。

## 4. 禁改文件与归因

阶段二遗留并行会话已确认：`src/index.js`、`src/client.js`、`src/core.js`、`src/manager-store.js`、`lib/client.js` 在 t3 写入 11:49–12:01 之后，12:10–12:18 另有会话持续更新；mtime 区间不重叠，不能归因给 t3。`src/management.js` 与 `package.json` 使用有效静态 SHA，分别 `9e633090f759289b78b98fd8c95b74c6d9e3426cc5716501cc8375f5886536df` / `87967b375aff0434d03037b51602a9660c2ab5f44e5828087818b26568a36b41`。结论：没有证据表明 t3 修改禁改文件；不将并发主体改动归罪于 t3。安装、重启、构建、真实指令投递、真实模型调用均未执行；临时工作区测试可能调用的外部宿主边界以契约范围为准，本报告不称真实宿主验收。

## 5. 复审副作用登记

1. 创建临时目录 `C:\Users\Administrator\AppData\Local\Temp\qa-p3-5b6908d41f7e4376abc2e6ef47f1424c`，副本和测试日志均留在此目录；没有清理，供复核。被测源/测试在 TEMP 副本中被暂时变异，脚本完成后恢复到原副本字节；工作区被测文件在复审快照中 hash/mtime 未变。恢复前后 TEMP 副本文件 hash 与冻结工作区版本相同。
2. 创建本报告目录下两个复算脚本：`qa-mutations.mjs`（变异矩阵）和 `qa-extra-probes.mjs`（伪造宿主确认、错误 taskId、四态探针）。这是本复审新增工作区文件；未改被审实现、测试、旧账本。
3. 新建 `projects/workbench-v11/reports/qa-review-temp-path.txt` 保存 TEMP 路径（原内容不存在）。第一次多轮命令在 plugin 子目录相对寻址，未找到该文件，未运行测试；这属于复审命令路径错误而不是套件失败。随后显式固定 TEMP 绝对路径，三轮均成功。该路径记录文件与本报告和两个复算脚本均为报告范围新增副作用，可在核对完整绝对路径后由维护者删除恢复。未在真实 projects 下创建任何探针目录。
4. 旧账本逐文件复算为零变化。

## 6. 必须修复后再审

1. `relation-store.js:502-523`：移除手工请求可自授 `hostVerified` 的语义；未能由可信宿主通道验证的确认必须保留未知原因，不得以任意证据字符串解除。
2. `loop-store.js:794-841`（校验缺失点 `:800` 后）：先从被返工提交关联的 Attempt 取得旧任务身份，再校验输入 `(missionId,taskId)`；两者都匹配后才允许创建新 Attempt/Submission 或更新旧提交。错配统一 409，且不得发生数据库副作用。

真实宿主仍是 0.5.6；T2-07/T2-12 均为「未在真实宿主验收」。本报告只批准 S 级源码和接口替身证据范围；当前两处明确缺陷导致本轮结论 **rejected**。
