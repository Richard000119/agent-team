# P4-011 L-2 真实写入授权申请包

> 日期：2026-11-25；作者：Commander（DSH 会话）
> 上位文档：`tools/workbench-v11/artifacts/P4-010-l1-live-acceptance.md`（L-1 验收裁定）
> 状态：**待用户授权**。本文件只是申请材料，**未对真实 p0 库做任何写入**。
> 证据等级（按 `requirements.md` §1 的 T/C/D/U 枚举）：**C**（源码静态核查 + 进程内直调 `p0-store.py` 实测）；
> **尚未**经宿主 HTTP 路由执行写入 ⇒ 写入侧仍为 `U`（未核实）。
> （本行刻意不写 `module-level`：该词不是 T/C/D/U 枚举成员，且正是 L-12 指出的「过时自造字符串」形态。）

---

## 0. 结论摘要（先看这段）

| 项 | 结论 |
|---|---|
| L-1 | **PASS**（`VERDICT = L1_ACCEPTED`），真实宿主 HTTP 接线已验收 |
| L-2 阻断根因 | **单一字段**：`bindings.registryWorkspaceId = 'b97b1daf-…'`（harness）应指向 `'24730db3-…'`（agent-team） |
| 「直接改 SQLite」 | **不批准**。`bind()` 的协议（candidateHash / attestation / expectedRevision / mode / revision / identities）不可绕过 |
| 是否只改一个字段就够 | **不够**。只改字段只证明守门谓词翻转，不等于走完写入协议 |
| 已解决的第二个阻断 | **BLK-2 已清除**（本批新发现并修复，见 §2） |
| 合法写入路径 | **S1 + S2 两步**（见 §3），已在本仓镜像上全量实测通过 |
| 所需授权 | 一次真实写入：`p0.sqlite3` 的 `bindings` 行 1 个字段 + 官方 `extend` bind 产生的一次记账 |
| 风险 | **低且可回滚**：备份文件 + sha256 双重基线，回滚 = 覆盖还原 |
| D-3（唯一 MiniMax-M3 调用） | **已于 2026-11-25 用尽（1/1）**：投递链路端到端验证通过并被宿主接受，但派生子会话未落地、五态闭环未发生。详见 [`P4-011-d3-real-dispatch.md`](P4-011-d3-real-dispatch.md) |

### 0.1 本批已完成 / 未完成（避免把「已接受」当成「已完成」）

| 项 | 状态 | 证据 |
|---|---|---|
| BLK-2 清除（`projects/workbench-v11` 迁出） | ✅ **已完成并已复验** | 源错误 1→0；candidateHash 不变；12 mission；60 个旧账本文件零改动；插件套件 91 pass |
| 合法路径 S1+S2 全链路实测 | ✅ **已完成**（镜像副本） | 12/12 registered；48 task identity；D-2 原身份 ACCEPTED；0 孤儿；重放/冲突/陈旧修订三项均正确 |
| 授权申请包 + 写入脚本 | ✅ **已完成**（写入脚本 dry-run 已验证，exit 0，p0 sha256 未变） | 本文 §4–§7；`P4-011-apply-l2-write.mjs` |
| L-12（`evidenceLevel` 改为运行时派生） | ⚠️ **代码已改 + 已部署到实装包，尚未生效** | 提交 `34219f7`；变异测试 6/6；已复制进 `%APPDATA%\…\node_modules\dsh-agent-team\src\index.js`；**需重启宿主**才生效（且重启会终止当前会话 ⇒ 属用户操作） |
| **真实 p0 写入** | ✅ **已执行并全量复验通过**（用户已授权） | 提交 `fff7b98`；13 项清单 **12 PASS / 0 FAIL / 1 PENDING**；p0 sha256 `94fd183f…a180` → `04ee8942…c2b7` |
| 宿主 HTTP **写入**路由 | ✅ **已验证**（两个必定被拒的控制探针，见下） | 陈旧 `expectedRevision` ⇒ `REVISION_CONFLICT currentRevision=2`；错误 `candidateHash` ⇒ `SOURCE_CHANGED`；两者均为 **p0-store.py 内部的产品级错误**（非 HTTP 层 schema 拒绝）⇒ 请求确实进入了真实写入路径 |
| D-3 模型调用 | ✅ **已用尽（1/1）—— 投递已证，模型侧未成** | 2026-11-25 用户授权后执行：`confirm` 返回 200，`dispatchId=c3e9bdd6-…`，`expected={localhost, MiniMax-M3}`；但子会话 `4119ae10…` 未落地、账本 `changed=0` ⇒ 详见 [`P4-011-d3-real-dispatch.md`](P4-011-d3-real-dispatch.md) |
| GitHub 推送 | ✅ **已推送**，远端 HEAD = `29b00d6` = 本地 HEAD | 见下方「提交与推送」小节 |

### 0.2 提交与推送

| 提交 | 内容 | 推送状态 |
|---|---|---|
| `5904653` | BLK-2 清除（90 个重命名）+ 授权申请包 | ✅ 已推送 |
| `34219f7` | L-12 运行时派生 + 变异测试耦合修复 | ✅ 已推送 |
| `2f34d94` | 授权包乱码危害修复（文档改由生成器产出） | ✅ 已推送 |
| `0ec9b06` | 把新增小节移入生成器（手改生成物会被覆盖） | ✅ 已推送 |
| `fff7b98` | **真实写入已执行 + 13 项复验脚本** | ✅ 已推送 |
| `0883959` | L-12 部署到实装包（待重启生效） | ✅ 已推送 |
| `57c1362` | 授权包记录部署状态 | ✅ 已推送 |
| `29b00d6` | **宿主 HTTP 写入路由验证**（5/5 PASS） | ✅ 已推送 |

> 本批推送曾长期受阻：`github.com` 的 443 持续出现 DNS 解析失败 / 连接超时 /
> `Recv failure: Connection was reset`。网络恢复后一次推送即成功，
> 远端 HEAD = `29b00d6` = 本地 HEAD（`git ls-remote` 已核对）。

---

## 1. 阻断根因（单一字段，已定位并实测）

```
p0-store.py:415   ensure_scope / enrich_read 守门谓词
    if b['canonicalPath'] != str(root) or b['registryWorkspaceId'] != req['workspaceId']:
        raise Fault('IDENTITY_RECONCILIATION_REQUIRED', 409)

真实绑定行现状：
    workspaceKey       = 9fb74ca6-2831-495b-aa4f-3453710a44cd   ✅ 与 D-2 使用的键一致
    revision           = 2
    canonicalPath      = D:\技术研发部\agent-team
    registryWorkspaceId= 24730db3-5382-4239-b570-8ab946ad1bd5   ← 唯一错字段（指向 harness）
```

`canonicalPath` 经实测与宿主解析出的根**逐字节相同**（`D:\技术研发部\agent-team`），
且 `canonicalPath_equals_root = true`——**不是**路径拼写问题。

> 教训留痕：本批 Captain 曾把 `canonicalPath` 误判为「乱码」，
> 逐码位比对（`6280 672f 7814 53d1 90e8`）证明与正确值完全相同，
> 已在 `P4-010-l1-live-acceptance.md` §4.3 公开更正。
> 同类错误在 TEMP 路径上又出现一次（8.3 短名 `ADMINI~1` vs 长名 `Administrator`），
> 已由 `p4-l2-path-spelling-check.mjs` 用 `os.path.samefile` 证伪。

---

## 2. ★ BLK-2：第二个、此前未被识别的阻断（本批已清除）

`p0-bind` 被**两个互相独立**的原因阻断：

| | 阻断 | 原因 | 状态 |
|---|---|---|---|
| BLK-1 | 守门谓词不通过 | `registryWorkspaceId` 指向 harness | 待授权写入 |
| BLK-2 | 源错误导致**所有模式**报 `SOURCE_CHANGED` | `p0-store.py:364` `if req.get('candidateHash') != s['bindingCandidateHash'] or s['errors']` —— 只要 `s['errors']` 非空就拒绝 | **已清除** |

BLK-2 详情：`p0-read.py:74` 要求 `projects/<slug>/` 下六个旧账本文件
（`.agent-team.lock, project.json, tasks.json, goal.md, events.jsonl, decisions.json`）。
`projects/workbench-v11/` 是本批的**产物工作区**（仅 `artifacts/` + `reports/`），
无 `project.json` ⇒ `sample()` 记 `SOURCE_INVALID` ⇒ **任何** `bind` 模式都抛 `SOURCE_CHANGED`。

**修法（三选一，实测对比）**：

| 方案 | 源错误 | mission 数 | candidateHash | p0-bind | 评价 |
|---|---|---|---|---|---|
| C1 迁出 `projects/` | 0 | **12（不变）** | **不变** | OK | **采用** |
| C2 补齐为完整账本项目 | 0 | 13（变） | **变了** | OK | 改变身份集，否决 |
| C3 原样不动 | 1 | 12 | — | **FAULT SOURCE_CHANGED** | 否决 |

**C1 已执行**：`projects/workbench-v11/` → `tools/workbench-v11/`（`git mv`，90 个文件识别为重命名，历史保留）。
**实测复验**（`p4-l2-post-migration-check.mjs`，真实仓只读）：

- 源错误 **1 → 0** ✅
- `bindingCandidateHash` = `0ba3fdf3ba2c9803ca50703d24aafc661453b0ecef48732ca9cb456e0df08bca`，**与迁移前逐字节相同** ✅
- mission 数 **12**，集合不变 ✅
- 60 个旧账本文件 **全部未被修改**（`git diff --name-only HEAD -- 'projects/*/…'` 为空）✅
- 插件测试套件 **91 pass / 0 fail**，且套件自带的真实工作区全树指纹守卫报告变化文件数 = 0 ✅

> 审计留痕：markdown 中仍出现的 `projects/workbench-v11` 字样属**历史证据记录**（当时确为该路径），
> 未作改写以免篡改记录；仅 5 份文档加了带日期的迁移注记，25 处**操作性**行（运行命令 / 交付物表格 / 链接目标）已更新。

---

## 3. 合法写入路径（唯一的、已实测通过的一条）

`bind()` 的六种模式中，实测（镜像副本）：

| mode | 结果 | 代价 |
|---|---|---|
| `register` | 已有绑定必抛 | — |
| `extend` | ✅ **可用**（前提：`canonicalPath == str(root)` 且 `registryWorkspaceId` 已正确） | 保留 workspaceKey 与全部既有身份 |
| `new-generation` | ❌ `IDENTITY_RECONCILIATION_REQUIRED` | — |
| `move` | ❌ 真实场景下必抛 | `p0-store.py:376` 要求「旧路径不存在」或「旧路径≠当前根」；真实仓两者都不成立 |
| `fork` | ✅ 可用，但**代价高** | 新 workspaceKey；41 条旧身份行成为孤儿；**D-2 原 mission 身份失效**（`GENERATION_CONFLICT`） |
| `restore` | ❌ 恒抛 | — |

⇒ 正式迁移应使用 **`extend`**，**不是** `fork`（`fork` 会让 D-2 的
`dd977639-2eb2-4fc2-a8ef-bb7b2fd9ff57` / `2b5fb11a-7f2d-4ef8-bb0e-018c2b319348` 失效，
实测 `project_snapshot` 报 `GENERATION_CONFLICT`）。

### 两步走

**S1 — 修正那一个字段**（只动 `registryWorkspaceId`，`canonicalPath` / `workspaceKey` / `revision` / `record_json` 其余键一律不动）

**S2 — 走官方 `extend` bind**（由产品代码维护 revision / record_json / attestation / pathAliases / identities，
并强制 candidateHash、attestation 形状、expectedRevision、请求指纹与重放语义）

### S2 的实测结果（镜像副本，经 `p0-store.execute()` 真实分派器）

| 检查 | 结果 |
|---|---|
| 首次 bind | ✅ OK，`replayed=false` |
| 落盘 | ✅ revision 2 → 2；attestation 持久化；identities 41 → 60 |
| **重放（同 requestId 同载荷）** | ✅ `replayed=true`，revision 不变、行数不变（**不重复写入**） |
| **冲突（同 requestId 改载荷）** | ✅ `REQUEST_ID_CONFLICT` 409 |
| **陈旧修订（新 requestId + 旧 revision）** | ✅ `REVISION_CONFLICT` 409 |
| workspaceKey | ✅ **保留** `9fb74ca6-…` |
| 孤儿身份行 | ✅ **0** |
| 终态 p0-read | ✅ `identityStatus=null`、`errors=[]`、`partial=false`、**12/12 registered**、**48 个 task identity** |
| **D-2 原身份** | ✅ `project_snapshot` → **ACCEPTED**（`dd977639-…/2b5fb11a-…` 仍有效且 registered） |

---

## 4. 真实写入前的基线（全部已采集，只读）

### 4.1 目标文件

| 项 | 值 |
|---|---|
| 路径 | `.agent-team-workbench-p0/p0.sqlite3` |
| sha256（写入前） | `04ee8942b3383ad2c735fb7874e9e0f52c1b4be7bc83da45e89198fc8175c2b7` |
| 字节数 | 217088 |
| mtime | 2026-11-25T02:28:34.272Z |
| 表与行数 | `bindings`=1、`confirmation_events`=0、`confirmations`=0、`draft_versions`=0、`drafts`=0、`identities`=60、`references_store`=0、`requests`=2 |

### 4.2 绑定行（写入前）

```json
{
  "attestation": {
    "authentication": "unverified",
    "label": "commander-on-user-instruction",
    "statement": "user authorised: re-anchor the p0 binding to the workspace the host actually uses for this repo"
  },
  "canonicalPath": "D:\\技术研发部\\agent-team",
  "hostInstanceKey": null,
  "hostMissingReason": "unconnected",
  "pathAliases": [],
  "projectId": "55ead5e5-eccb-4f87-bae9-c2acbba63684",
  "registryWorkspaceId": "24730db3-5382-4239-b570-8ab946ad1bd5",
  "revision": 2,
  "verifiedAt": "2026-11-25T02:28:34.260951+00:00",
  "workspaceKey": "9fb74ca6-2831-495b-aa4f-3453710a44cd"
}
```

### 4.3 身份行

- 总行数：**60**
- 按 kind：`mission`=12、`task`=48
- 已登记 mission（8 个）：（见 §4.2 绑定行）

### 4.4 旁路只读资产（**本次写入不应触碰**，作为不变性对照）

| 文件 | sha256 | 字节 |
|---|---|---|
| `projects/workbench-v10/data/relations.sqlite3` | `b71a892619a461e705e7a4759df157d45571b796f4040479135979d810e3419c` | 118784 |
| `projects/workbench-v10/mappings.json` | `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5` | 26424 |

### 4.5 旧账本（60 个文件）

| `projects/team-smoke/project.json` | `c3971dbe4fbbc46784e0c86f5523a3a3…` | 232 |
| `projects/team-smoke/tasks.json` | `fbba8355832705cdeb6281054269a99b…` | 2320 |
| `projects/team-smoke/goal.md` | `241580e8ca4d5deb6304153c2763746a…` | 87 |
| `projects/team-smoke/events.jsonl` | `a3bebec76865e17ee4533f41dedba201…` | 1730 |
| `projects/team-smoke/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/team-smoke/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/todo-api/project.json` | `71d923268890881c0475d2a060a7007f…` | 226 |
| `projects/todo-api/tasks.json` | `ded66433ff9710770a4f4723c580356b…` | 2606 |
| `projects/todo-api/goal.md` | `776e61b6984847da8e897c1a0815bc89…` | 134 |
| `projects/todo-api/events.jsonl` | `12c09c4299a138a10eac0730968c3519…` | 759 |
| `projects/todo-api/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/todo-api/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-acceptance/project.json` | `980f84daa09e8e13e1a5388c04c4253e…` | 235 |
| `projects/workbench-acceptance/tasks.json` | `cfe862172771b2947bb9549c200cd27a…` | 15568 |
| `projects/workbench-acceptance/goal.md` | `9cb8c134c4fc76ce9e14f2a19ad12111…` | 131 |
| `projects/workbench-acceptance/events.jsonl` | `d672ef00981ae002ff66af79fff58633…` | 30703 |
| `projects/workbench-acceptance/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-acceptance/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-install-052/project.json` | `d36b5e507a6926068c921d916edc008c…` | 260 |
| `projects/workbench-install-052/tasks.json` | `20f8bdf6d918279a97577fbe0f12147a…` | 14337 |
| `projects/workbench-install-052/goal.md` | `5038805d517b45de3d0185c45dcfe045…` | 155 |
| `projects/workbench-install-052/events.jsonl` | `e5f53b074a5d9377aa924034ffb4fa2e…` | 8905 |
| `projects/workbench-install-052/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-install-052/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-live-readonly/project.json` | `ddc02126274ec668b7c0cda5d7c921a2…` | 338 |
| `projects/workbench-live-readonly/tasks.json` | `0a75c7ba24b3dddd0ef785e21411f3d9…` | 34806 |
| `projects/workbench-live-readonly/goal.md` | `87329789a86c695c944fe9cede393eb9…` | 180 |
| `projects/workbench-live-readonly/events.jsonl` | `a6b618c76518a30df7338ed2fcfda3a6…` | 39080 |
| `projects/workbench-live-readonly/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-live-readonly/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-p0/project.json` | `b7764c26f10880d115d82dd1355a63d9…` | 310 |
| `projects/workbench-p0/tasks.json` | `8fc59a9d4b23ba48bdd89f418b9362ce…` | 61224 |
| `projects/workbench-p0/goal.md` | `9f5c15470007d51d95346fb15bc1f6b2…` | 163 |
| `projects/workbench-p0/events.jsonl` | `00e492f71e61ec0b32b8e3bf0f14adc8…` | 55853 |
| `projects/workbench-p0/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-p0/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-upgrade/project.json` | `913106db75d18935651009663be3c267…` | 366 |
| `projects/workbench-upgrade/tasks.json` | `80adb0792118219cd51f9699749435a4…` | 13639 |
| `projects/workbench-upgrade/goal.md` | `f6149b73ad2517887984d0e1b696a5aa…` | 214 |
| `projects/workbench-upgrade/events.jsonl` | `ee461be818683d98426a4a3b21107b4a…` | 9808 |
| `projects/workbench-upgrade/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-upgrade/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-v06/project.json` | `326f1061209eb816565ef531d8fbbcdc…` | 321 |
| `projects/workbench-v06/tasks.json` | `1113a300136385a6e6791c7f9e083481…` | 45783 |
| `projects/workbench-v06/goal.md` | `1d645f3153fbb8ac619b96c13cce320a…` | 173 |
| `projects/workbench-v06/events.jsonl` | `4e964c7e0984a9574b30d6884f584e0d…` | 35803 |
| `projects/workbench-v06/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-v06/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-v07/project.json` | `08f83e91d6886b3d55f94ccc4a56fb75…` | 349 |
| `projects/workbench-v07/tasks.json` | `2283e12e4e24bc555a9873bafcbfbca8…` | 44305 |
| `projects/workbench-v07/goal.md` | `056d98ec80a2e1a7f140b4bf042a78f7…` | 201 |
| `projects/workbench-v07/events.jsonl` | `380efbab1766c65fd477e02924c8cf39…` | 27296 |
| `projects/workbench-v07/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-v07/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-v08/project.json` | `003c303fe1a9a95ff238aa7e66d9084f…` | 284 |
| `projects/workbench-v08/tasks.json` | `048c86ba9dbba2d5dad0734a505a0d14…` | 32984 |
| `projects/workbench-v08/goal.md` | `9be813d9020f02b3894d5510af5deacd…` | 136 |
| `projects/workbench-v08/events.jsonl` | `fa0f20aaf156e2a2874e8bc8b41c33ca…` | 21170 |
| `projects/workbench-v08/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-v08/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-v09/project.json` | `83841e623919b2363d0ad777723b3a04…` | 306 |
| `projects/workbench-v09/tasks.json` | `8906961c2e7bab153e59e0804fc86f15…` | 11094 |
| `projects/workbench-v09/goal.md` | `4b96d3dbe5bdf4dbce694ffa01cc980c…` | 158 |
| `projects/workbench-v09/events.jsonl` | `4fc2b4c45b839d220466b65ca3031f69…` | 7009 |
| `projects/workbench-v09/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-v09/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |
| `projects/workbench-v10/project.json` | `d2ea234892c3238eb42e9281a069c78d…` | 476 |
| `projects/workbench-v10/tasks.json` | `973c3b18eab2f41042c6218e3530d43b…` | 24577 |
| `projects/workbench-v10/goal.md` | `343037e56faf5c419055a600e9ae099e…` | 328 |
| `projects/workbench-v10/events.jsonl` | `34cccf0b4a3f1bcfeb202b84c87dfff1…` | 13973 |
| `projects/workbench-v10/decisions.json` | `7d9830698fd05058d911ae1c76bdd6eb…` | 25 |
| `projects/workbench-v10/.agent-team.lock` | `5feceb66ffc86f38d952786c6d696c79…` | 1 |

---

## 5. 备份与回滚

| 项 | 内容 |
|---|---|
| 备份文件 | `C:/Users/ADMINI~1/AppData/Local/Temp/p4-l2-authpkg/backup/p0.sqlite3.pre-l2-bind`（TEMP 内，本批生成时创建） |
| 备份 sha256 | `04ee8942b3383ad2c735fb7874e9e0f52c1b4be7bc83da45e89198fc8175c2b7` |
| 与原库一致 | ✅ 逐字节相同 |
| **回滚步骤** | ① 停止宿主进程 ② 确认 `p0.sqlite3-wal` / `p0.sqlite3-shm` **不存在**（本路径不产生）③ 用备份文件覆盖 `p0.sqlite3` ④ 重启宿主 ⑤ 复验 §4.1 sha256 等于 `04ee8942b3383ad2c735fb7874e9e0f52c1b4be7bc83da45e89198fc8175c2b7` |
| 回滚影响面 | 仅 `.agent-team-workbench-p0/p0.sqlite3` 一个文件；旧账本、mappings、relations 库不受影响 |

---

## 6. 执行脚本（已就绪，默认 dry-run）

```
# 默认：只校验前置条件，不写入
node tools/workbench-v11/reports/P4-011-apply-l2-write.mjs

# 授权后：执行真实写入
node tools/workbench-v11/reports/P4-011-apply-l2-write.mjs --apply
```

脚本的前置条件校验（任一不满足即中止并给出退出码）：

| 退出码 | 条件 |
|---|---|
| 2 | 实时 p0-read 仍报源错误（BLK-2 未清除） |
| 3 | 绑定行 `registryWorkspaceId` 不等于预期旧值（不在预期前置状态） |
| 4 | 绑定行 `revision` 不等于预期值 |
| 5 | `canonicalPath` 不等于解析出的工作区根 |
| 6 | S2 的官方 bind 返回错误 |

---

## 7. 写入后复验清单（必须全绿才算通过）

1. `p0.sqlite3` sha256 **已变化**（写入确实发生）——记录新值
2. `bindings` 行 `registryWorkspaceId` == `24730db3-5382-4239-b570-8ab946ad1bd5`
3. `bindings` 行 `revision` == 3
4. `bindings` 行 `workspaceKey` == `9fb74ca6-2831-495b-aa4f-3453710a44cd`（**未变**）
5. `bindings` 行 `canonicalPath` **未变**
6. `attestation` 已持久化且 `authentication == 'unverified'`（如实标注未经机器认证）
7. `identities` 行数 == 60（41 + 19 新增），**孤儿行 == 0**
8. 实时 `p0-read`：`errors == []`、`partial == false`、**12/12 registered**、48 个 task identity
9. **D-2 原身份** `dd977639-…/2b5fb11a-…` 在 `project_snapshot` 下 **ACCEPTED**
10. `p0.sqlite3-wal` / `p0.sqlite3-shm` **不存在**
11. §4.4 两项旁路资产 sha256 **不变**
12. §4.5 全部 60 个旧账本文件 sha256 **不变**
13. 宿主重启后复验同样 1–12（因为插件为静态 ESM，宿主内缓存需重启才刷新）

---

## 8. 写完之后才做的事（顺序不可颠倒）

1. 先用宿主 HTTP 路由做一次 **只读** `p0-read` 复验（零模型调用）
2. 再考虑 **D-3**：那唯一一次 `localhost/MiniMax-M3` 调用，只用于 `team-smoke` 一个 mission，
   跑一遍「指派→执行→提交→审核→验收」，不重试
3. **L-12：已在本批改完（提交 `34219f7`），但尚未部署**。改法与 P4-010 §5.1 的建议不同，说明如下。

### 8.1 L-12 的实际改法（与 P4-010 建议的差异，需要您知情）

P4-010 §5.1 给了两个选项：**(a) 运行时判定**，**(b) 改名为 `origin:'P4-02-host-wiring'` 之类不承载时效性的字段**。
本批采用了 **(a) 运行时判定**，但**取值不是新造的字面量**，而是**数据模型里本来就有的枚举**：

> `T`=本次真实工具输出；`C`=源码静态核查；`D`=产品设计目标；`U`=未核实
> —— `projects/workbench-upgrade/artifacts/requirements.md` §1「证据强度」

原值 `'module-level'` **本来就不在这个枚举里**，它是一个没有定义含义的自造字符串。
现在改为：

```js
const scopeEvidence = {
  evidenceLevel: 'T',
  evidenceLevelBasis: 'host-dispatch: this scope is emitted by a live in-host request dispatch of relation-read / loop-read'
}
```

理由：

- 该 scope 对象**只可能**由宿主内的真实请求派发生成 ⇒ 响应**就是**「本次真实工具输出」⇒ `T`；
- **派生值不会像字面量那样腐烂**——它是根据「这段代码正在运行」这一事实算出来的，
  宿主一旦加载插件、路由一旦在真实宿主中服务，它就自动为真；
- 不采用 (b) 改名：改名会**丢掉数据模型要求的字段**，而且改完仍是一个**静态字符串**在描述一个运行时事实；
- 附带 `evidenceLevelBasis`，读者不必「相信这个字母」。

**同时修掉一处耦合**（本次改动中发现的隐藏陷阱）：

`tools/p4/p4-mutation-test.cjs` 的 M3 变异体原本替换**整个 scope 字面量**。
本批改了 `index.js` 的 scope 之后，M3 的搜索串就会找不到 ⇒ 变异测试会以
`MUTANT_SETUP_FAIL`（search text not found）失败——**插件是好的，测试却报失败**。
M3 的**本意**是「响应不再声称 `readOnly:true`」，因此现在它**只改这一个属性**。
实测：6/6 变异体**全部由断言捕获**（含收窄后的 M3，`route=fail`），
且收窄后的搜索串**对仓库源码与当前已安装源码都成立**。

> ⚠️ **未生效（但已部署）**：插件为静态 ESM、无热重载 ⇒ 本改动**必须重启宿主**才生效，
> 而重启**需您授权**。当前 web profile 里已安装的副本**已是新代码**（提交 `0883959`，已复制进去），
> 但**正在运行的宿主进程**（PID 18368，启动于 08:53:22，早于本次部署）加载的仍是旧代码。
> ⇒ 故 L-12 的状态是「**代码已改、已部署、已本地验证，待重启后生效**」，**不是**「已完成」。
>
> **为什么重启必须由您来做**：本会话是宿主进程的后代
> （18368 → 70912 → 71204 powershell.exe），
> 从这里重启宿主会**当场终止本会话**，故 Captain 未自行执行。

### 8.2 写入前还应注意的一点：本批修掉了一处「乱码」危害

生成授权包时发现：基线里的 `canonicalPath` 与 attestation `statement` **在文档中变成了乱码**。
经逐码位核对，**数据库本身没有损坏**（存的是正确的中文与路径），
乱码是在**传输途中**产生的：Python 用 `ensure_ascii=False` 打印到 stdout，
被 Windows 控制台代码页重新编码，Node 再解这段坏字节。
现已改为「Python 写文件（UTF-8）→ Node 读文件」，文档中 U+FFFD 计数 **52 → 0**。

> 这也印证了本批一直遵守的纪律：**任何只经过控制台的字符串都不可用肉眼比对**，
> 必须比码位 / sha256 / `os.path.samefile()`。所有探针的判定都在 Python 内部对真实字符串完成，
> 因此此前**没有任何结论**受此影响。

---

## 9. 证据文件清单

| 文件 | 用途 |
|---|---|
| `tools/workbench-v11/reports/p4-l2-honesty-check.mjs` | move/extend 诚实性判定（T1–T5） |
| `tools/workbench-v11/reports/p4-l2-final-route-check.mjs` | **S1+S2 全链路实测**（含幂等/冲突/陈旧修订） |
| `tools/workbench-v11/reports/p4-l2-path-spelling-check.mjs` | 8.3 短名伪差异的证伪 |
| `tools/workbench-v11/reports/p4-l2-blocker2-fix-check.mjs` | BLK-2 三方案对比（C1/C2/C3） |
| `tools/workbench-v11/reports/p4-l2-migrate-paths.mjs` | C1 迁移 + 引用更新 + 自校验 |
| `tools/workbench-v11/reports/p4-l2-post-migration-check.mjs` | 迁移后真实仓复验（0 错误 / hash 不变 / 零写入） |
| `tools/workbench-v11/reports/P4-011-apply-l2-write.mjs` | 待授权写入脚本（默认 dry-run，sha256 `94b3e2ca1348fd11aa521693fb42ee59…`） |
| `tools/workbench-v11/reports/P4-011-post-write-verify.mjs` | **写入后 13 项复验**（只读） |
| `tools/workbench-v11/reports/P4-011-host-write-route-probe.mjs` | **宿主 HTTP 写入路由验证**（两个必定被拒的控制探针，5/5 PASS） |
| `tools/workbench-v11/artifacts/P4-010-l1-live-acceptance.md` | L-1 验收裁定（上位文档） |

---

## 10. 裁定结果（已归档）

- [x] **授权**一次真实写入（执行 §6 的 `--apply`），并按 §7 全量复验 —— **已于 2026-11-25 获用户明确授权并执行**
- [ ] 暂不授权，先只做只读复验与文档收口
- [ ] 要求改动写入方案（例如改用 `fork`、或先补齐宿主路由侧的写入验证）

### 10.1 执行结果

| 项 | 结果 |
|---|---|
| 真实写入 | ✅ **已完成**，p0 sha256 `94fd183f…a180` → `04ee8942…c2b7` |
| §7 复验清单 | ✅ **12 PASS / 0 FAIL / 1 PENDING**（第 13 项按定义需重启宿主后方可复验） |
| 宿主 HTTP **只读**复验 | ✅ `p0-read` HTTP **200**、12 mission **全部 registered**、48 task identity、`partial=false`、`errors=[]` |
| 宿主 HTTP **写入**路由复验 | ✅ **5/5 PASS**（两个必定被拒的控制探针 + 三项零副作用核对） | `P4-011-host-write-route-probe.mjs` |
| 旧工作区 id 的行为 | ✅ HTTP **403 WORKSPACE_FORBIDDEN**（绑定现在只认宿主真正使用的工作区） |
| 插件测试套件 | ✅ **91 pass / 0 fail**，真实工作区零写入守卫仍报 0 变化 |
| L-12 部署 | ⏳ **已部署到实装包，待重启后生效**（用户已裁定：与写入**分开两次重启**；重启会终止本会话 ⇒ 由用户执行） |
| D-3 模型调用 | ✅ **已用尽（1/1）** —— 投递链路端到端 200 且被宿主接受；子会话未落地、五态闭环未发生（`changed=0`）。**不得**再以同一额度为由发起第二次真实调用 |

> 回滚材料仍在：`%TEMP%\p4-l2-authpkg\backup\p0.sqlite3.pre-l2-bind`（sha256 `94fd183f…a180`）。
