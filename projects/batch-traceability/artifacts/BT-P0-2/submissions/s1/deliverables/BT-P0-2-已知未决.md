# BT-P0-2 已知未决

本文件只列未决与 UNKNOWN，不把未验证事项写成结论。编写时点 2026-11-28，分支 codex/p0-2-batch-dispatch。

## (a) P0-1 既有守门 batch-contract-parity 的 3 条失败

### 根因（只读自查结论，未改契约、未改守门）
`test/batch-contract-parity.test.js` 用契约正文里的三处「可机器核对的枚举」做契约↔实现比对：

1. 含「现有字段（**已冻结，不改名**）」的一行 —— 取出反引号里的冻结 Dispatch 字段名，逐个到
   `src/task-dispatch-service.js` / `src/manager-store.js` 里查是否仍存在；
2. 含「`taskIdentity` 既有形状」的一行 —— 取出 `{...}` 键集合，与实现侧默认字面量的键集合比对；
3. 含 `dispatchStatus` 的表格行 —— 取出反引号枚举，要求覆盖 `src/session-delivery.js` 的
   `DELIVERY_STATUS` 全部取值，外加 `reserved` 与 `unknown`。

P0-1 修订稿契约（基线 9d55c95）把这三处枚举从契约正文里删掉了，因此守门读不到枚举，
三条断言在断言自身处失败（`the contract must state the frozen Dispatch field list` 等），
并不是实现侧缺字段。

### 复算方式
1. 指挥官复算（git worktree，未改任何文件）：
   - bab769e（冻结稿契约）→ pass 4 / fail 0
   - 9d55c95（修订稿契约，无 P0-2 代码）→ pass 1 / fail 3
   结论：该失败在基线即存在，不是 P0-2 引入。
2. 本轮只读自查（不切分支、不改仓库任何文件）：把 bab769e 的契约正文取出，直接代入 parity
   三条断言的原始逻辑，对当前实现源码求值：

       git show bab769e:plugin/dsh-agent-team/docs/batch-traceability-contract.md

   三条断言全部 PASS（逐条命中位置见下）。即「实现侧齐备，只是修订稿契约正文缺枚举」。

### 恢复契约所需的三个枚举（可直接抄给契约所有者）
1. 冻结 Dispatch 字段名（15 个，断言要求 >=10）：

       现有字段（**已冻结，不改名**）：`id`、`workspaceId`、`operationId`、`requestId`、`target`、`deliveryTarget`、`text`、`textHash`、`fingerprint`、`taskIdentity`、`actor`、`delivery`、`status`、`createdAt`、`updatedAt`。

2. taskIdentity 既有形状：

       `taskIdentity` 既有形状：`{workspaceId, projectId, missionId, missionGeneration, taskEntityId, taskGeneration, legacySlug, taskId, unknownReason?}`。

3. dispatchStatus 枚举（表格行的反引号枚举；断言硬性要求覆盖 `DELIVERY_STATUS`
   = created/accepted/failed/rejected/unknown，并额外要求 `reserved` 与 `unknown` 出现）：

       `dispatchStatus`：`reserved`、`created`、`submitted`、`accepted`、`failed`、`rejected`、`unknown`、`commands[].delivery.status`。

### 实现侧逐条命中位置（只读核对结果）
| 断言 | 实现侧结论 |
|---|---|
| 1 冻结 Dispatch 字段名 | 15 个字段全部命中，缺失列表为空。命中行：id→task-dispatch-service.js:73 / manager-store.js:17；workspaceId→23/115；operationId→23/132；requestId→53/119；target→15/20；deliveryTarget→75/—；text→23/4；textHash→92/—；fingerprint→82/131；taskIdentity→89/—；actor→95/—；delivery→49/—；status→5/131；createdAt→—/131；updatedAt→—/128（— 表示该文件未出现，不影响断言，断言查的是两文件并集） |
| 2 taskIdentity 键集合 | 契约键 = 实现键 = {legacySlug, missionGeneration, missionId, projectId, taskEntityId, taskGeneration, taskId, unknownReason, workspaceId}，逐字相等 |
| 3 dispatchStatus 词表 | DELIVERY_STATUS 全部 5 个取值均被契约枚举覆盖；`reserved` 与 `unknown` 均在枚举内 |

### 状态更新（2026-11-28 第 2 轮：已按授权恢复并复测）
裁决采 (A)：指挥官已授权在契约正文恢复这三处枚举（只恢复可机器核对的枚举，不改字段语义与状态规则）。
恢复后复测 `node --test test/batch-contract-parity.test.js` → **4/4 PASS**（exit 0），存档 evidence/parity-after-restore.tap。
本条原为未决项，现已关闭；契约所有者若另有版本，按指令记 UNKNOWN 并上报。

## (b) 跨工作区真实宿主投递为何是 UNKNOWN

- 缺什么权限：按契约 §4，跨工作区投递由 owner 或当前总指挥发起；本会话是工作区内的
  role:开发工程师，既不是 owner 也不是跨工作区总指挥，无权发起。
- 缺什么能力：演示进程内没有宿主会话控制器（sessionController），无法把提示真正送进目标
  工作区的项目指挥会话，因此拿不到真实宿主回执。
- 需要谁来做：由 DSH 宿主 owner 或项目总指挥在宿主侧（已授权的 API / UI）发起
  `batch-dispatch-target`。批次侧会留存 attempt 与 `operationId`，事后可用 `batch-reconcile`
  按原 operationId 查证真实 Command 与宿主证据。
- 当前做法：演示注入器只模拟宿主回执这一层，批次引擎、预留事务、operationId、查证、
  对象级授权、补关联全部走真实实现路径；注入部分在 `scripts/batch-demo.mjs` 与
  `evidence/batch-demo-run1.log` 中标注。**跨工作区真实投递 = UNKNOWN，未伪造结论。**

## (c) 本轮未做或无法验证的项

1. P0-3 接单与任务关联、P0-4 交付审核与回报、关批与豁免：按契约属后续阶段，本任务未做。
2. 宿主真实回执、真实跨工作区投递：见 (b)，未验证。
3. `node:sqlite` 在 DSH 宿主实际 Node/Electron 运行时上的可用性：源码侧做成惰性加载
   （缺失时批次动作返回 STORAGE_UNAVAILABLE，不在 import 期炸包），但**未在真实宿主上
   触发验证**。
4. 宿主安装包未改、未部署、未改 DSH 配置；`src/index.js` 的 `batch-*` 路由接线只随源码提交，
   未在运行中的宿主验证过端到端请求。
5. 独立复审：本轮只做了只读自查与证据修整，复审结论由复审方给出。
6. 原始 121 MB 测试日志中被截断显示的超长行（单行最高约 1.7 MB，内容为 R-5 基线守卫的
   全树差异明细），完整内容只存在于 gzip 原件 `evidence/npm-test-run1.full.log.gz`
   （未纳入 git，因 6.45 MB > 5 MB 上限），需要查阅时用 gunzip 复原。

## (d) 完整套件隔离与顺序依赖不稳定（由 BT-BASE-001 跟踪）

完整套件失败数在 4–18 之间漂移（基线 16、HEAD 11–18）。归因：client bundle 一致性组（共享工作区并发会话正在改 `src/client.js` / `scripts/client-bundle.mjs`）与超时/顺序敏感组。已由项目指挥官另立账本任务 **BT-BASE-001** 跟踪；**BT-ACCEPT-01 现场验收前必须关闭**。本阶段不把它写成结论。

## (e) 未决项清单（不把 UNKNOWN 写成结论）

| 项 | 状态 | 缺什么 / 需要谁 |
|---|---|---|
| 跨工作区真实宿主投递 | UNKNOWN | 缺 owner 或当前总指挥权限（契约 §4），且进程内无宿主会话控制器；需宿主 owner / 总指挥在已授权入口发起 `batch-dispatch-target` |
| 宿主 `node:sqlite` 可用性 | UNKNOWN | 源码侧已惰性加载降级为 STORAGE_UNAVAILABLE，但未在真实宿主运行时触发验证；需宿主侧跑一次批次动作 |
| 完整套件隔离/顺序依赖 | 未决（外部跟踪） | BT-BASE-001，BT-ACCEPT-01 前必须关闭 |
| P0-3 接单与任务关联、P0-4 交付审核与回报、关批与豁免 | 未做 | 属后续阶段，不在本任务范围 |
| 宿主端到端路由验证 | 未做 | 未部署、未改宿主安装包、未改 DSH 配置 |

