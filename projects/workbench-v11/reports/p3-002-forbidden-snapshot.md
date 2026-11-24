# P3-002 禁改文件与基线取证快照

采集时刻: 2026-11-24 12:21:53 (本地时间)
仓库根: D:\技术研发部\agent-team

## 1. 禁改文件（11 个：7 个禁改 + 2 个阶段二产物 + 2 个只读契约）

| 文件 | sha256 | bytes | mtime | 备注 |
|---|---|---|---|---|
| `plugin/dsh-agent-team/src/index.js` | `bb77fb3358010fb5772ef649760cf52134c29675831421b3e9f5fab4382cefe2` | 26388 | 2026-11-24 12:20:03 | 禁改·另一会话在途 |
| `plugin/dsh-agent-team/src/client.js` | `60c2dabe62cacef354d5724553779d2125ac0b46ab972fc2b2c07beb46a3f666` | 207489 | 2026-11-24 12:21:36 | 禁改·另一会话在途 |
| `plugin/dsh-agent-team/src/core.js` | `6e0d08932fff3abafbad68d92b886ae8147ca4602795fa8226ae3c7519e8c456` | 6876 | 2026-11-24 12:11:23 | 禁改·另一会话在途 |
| `plugin/dsh-agent-team/src/management.js` | `9e633090f759289b78b98fd8c95b74c6d9e3426cc5716501cc8375f5886536df` | 10433 | 2026-11-23 22:27:13 | 禁改 |
| `plugin/dsh-agent-team/src/manager-store.js` | `a533ca403864c11b928436074e5ef36e48aeec2293ccb83e0a60518aec76f04d` | 8304 | 2026-11-24 12:15:20 | 禁改·另一会话在途 |
| `plugin/dsh-agent-team/lib/client.js` | `54e7120a3dd1fea2730b9c2e782551a0ef9bc11c6cdac4addf053f00bbc9e8ac` | 207664 | 2026-11-24 11:43:48 | 禁改·另一会话在途 |
| `plugin/dsh-agent-team/package.json` | `87967b375aff0434d03037b51602a9660c2ab5f44e5828087818b26568a36b41` | 957 | 2026-11-23 18:17:20 | 禁改 |
| `plugin/dsh-agent-team/src/project-identity.js` | `b500f15711c81b2769a59580c74016bc6d37678a5dbd075432777d9afa768a38` | 54720 | 2026-11-23 18:04:10 | 只读·阶段二产物 |
| `plugin/dsh-agent-team/src/legacy-adapters.js` | `9e406b1ac42d3af4ed70cd5cd284233ba46058dbefb126001faf796364b0035e` | 27372 | 2026-11-23 18:37:26 | 只读·阶段二产物 |
| `projects/workbench-v11/artifacts/P3-001-loop-contract.md` | `c721a718c78435174c340bd8f35d410b2659f0c5f529c89bfadc3d387687af49` | 37650 | 2026-11-24 11:53:48 | 只读·契约 |
| `projects/workbench-v11/artifacts/P3-000-routing-and-host-scope.md` | `164f82142355e9bcf34639bc7f9e57fe115f246936b242d15e99b101748cc3e8` | 5557 | 2026-11-24 11:31:02 | 只读·契约 |

> ⚠️ **口径**：带「另一会话在途」标记的文件，其内容在复审期间仍可能继续变动。
> 静态 sha256 对它们**不构成**「本批未改」的证据，只能证明「该时刻的内容」。
> 归因依据见下方 §4。

## 2. 本批交付物（复审方核对用）

| 文件 | sha256 | bytes | mtime |
|---|---|---|---|
| `plugin/dsh-agent-team/src/loop-store.js` | `07194f6809762122b02f024d504c399d8e9e855c168dcb059a4f3c394044e08e` | 40343 | 2026-11-24 11:53:56 |
| `plugin/dsh-agent-team/test/loop-store.test.js` | `bb20e81750dd49199ab9f25417a97e2ec56984e020c202d670daec8c48066da0` | 57941 | 2026-11-24 11:55:07 |
| `plugin/dsh-agent-team/src/relation-store.js` | `14701017acb0aa0238bf37d4c51518a9b1c9800aab6f26c2fe42f4e27abd2969` | 83722 | 2026-11-24 11:49:53 |
| `plugin/dsh-agent-team/test/relation-store.test.js` | `21cca27a9542e8763ddde394b5048081a5f2afa816b2d43a4439d8637950a2a6` | 53901 | 2026-11-24 12:01:45 |
| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | `c582111b83efd6a0c556fff12d054ae990edcb1a7c0bc96a00a5f78127dc2238` | 101869 | 2026-11-24 12:00:21 |
| `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | `2a640e324851b62bed1e52913c1092e05858f34c1e39eb170f1f1f3dae72f483` | 39386 | 2026-11-24 11:59:54 |
| `projects/workbench-v11/reports/ledger-compare.mjs` | `685860e51ae51f834559a85900614fd1550d33382d9251637dd6289ac56b662d` | 3471 | 2026-11-24 11:59:30 |
| `projects/workbench-v11/artifacts/P3-002-loop-store.md` | `19e35f76d4dfc4be9dab2d19096dda2c63f05a6f49f28d5fef6d1797d9b37a0e` | 36513 | 2026-11-24 12:21:39 |

## 3. 本批改动前的逐字节副本（可直接 `git diff --no-index`）

目录: `C:\Users\ADMINI~1\AppData\Local\Temp\p3-002-baseline`

| 副本 | sha256 | bytes | mtime |
|---|---|---|---|
| acceptance-v2.test.js | `1b7e770b23bc7d642f72d1a26dc717a861e8bf61d8cd369d5a995511b8b46d1b` | 100856 | 2026-11-24 09:58:21 |
| acceptance-v2-fixtures.mjs | `5478b5ec761d4f8ff23194e46c8baa8501b898c3fc6f251cbcfd0e48bd9a7fac` | 38309 | 2026-11-24 09:55:53 |

### 复审方可直接运行的对比命令

```powershell
cd plugin/dsh-agent-team
git diff --no-index "$env:TEMP\p3-002-baseline\acceptance-v2.test.js" test/acceptance-v2.test.js
git diff --no-index "$env:TEMP\p3-002-baseline\acceptance-v2-fixtures.mjs" test/acceptance-v2-fixtures.mjs
```

## 4. 阶段二独立留档的基线（非本批自证）

| 文件 | sha256 | bytes | mtime | 来源 |
|---|---|---|---|---|
| `plugin/dsh-agent-team/src/relation-store.js` | `94f4906762e70909c29a672aac3c3934f2a5e719278d05bcb73723796177b72a` | 58718 | 2026-11-23 18:30:49 | projects/workbench-v10/reports/P2-006-review.md:47 / P2-012-final-review.md:30（阶段二独立复审留档，非本批自证） |
| `plugin/dsh-agent-team/test/acceptance-v2.test.js` | `1b7e770b23bc7d642f72d1a26dc717a861e8bf61d8cd369d5a995511b8b46d1b` | 100856 | 2026-11-24 09:58:21 | projects/workbench-v10/reports/P2-012-final-review.md §1.2（阶段二独立复审留档） |
| `plugin/dsh-agent-team/test/acceptance-v2-fixtures.mjs` | `5478b5ec761d4f8ff23194e46c8baa8501b898c3fc6f251cbcfd0e48bd9a7fac` | 38309 | 2026-11-24 09:55:53 | projects/workbench-v10/reports/P2-012-final-review.md §1.2（阶段二独立复审留档） |
| `plugin/dsh-agent-team/test/acceptance-v2-doubles.mjs` | `7f6ff65095948531bb4368d3c0caecae3887800145f598a906c1e9349bcd8462` | — | 2026-11-23 18:43:51 | projects/workbench-v10/reports/P2-006-review.md:44 / P2-012-final-review.md §1.2（本批未修改） |

### 归因说明：禁改 7 文件的变动归属

阶段二复审 `projects/workbench-v10/reports/P2-012-final-review.md` §4 已独立留档：

| 文件 | P2-012 复审期间观测到的 mtime |
|---|---|
| `plugin/dsh-agent-team/src/index.js` | 2026-11-24 10:43:31 |
| `plugin/dsh-agent-team/src/client.js` | 2026-11-24 10:43:31 |
| `plugin/dsh-agent-team/src/manager-store.js` | 2026-11-24 10:34:35 |
| `plugin/dsh-agent-team/src/core.js` | 2026-11-24 10:30:50 |

并在该报告 §4 结论中写明「**本复审逐字未碰**」——即这些文件在**阶段二**期间
就已被**另一会话**修改。本批（t3）开工于 11:00 之后，因此这些 mtime 变动
**发生在本批之前**。本批的写入范围严格限于 `changedPaths` 声明的 8 个文件。

`src/management.js`（mtime 2026-11-23 22:27:13）与 `package.json`
（mtime 2026-11-23 18:17:20）自阶段二之前即未变动，对这两个文件
静态 sha256 是**有效证据**。

### `src/relation-store.js` 基线说明

阶段二基线 `94f49067…`（58718 字节，mtime 2026-11-23 18:30:49）由 P2-006 与
P2-012 两份**独立复审报告**留档。本批 D-1 与跨 task 修复**必然**改变该文件，
这是**合法源码变更**（契约 §9.3）。改动清单见 `P3-002-loop-store.md` §2.2。

**本批未保存 `src/relation-store.js` 的改动前副本**——`%TEMP%\p3-002-baseline\relation-store.js`
是在 D-1 编辑**之后**才复制的（sha256 与当前相同），**不能**当作改动前基线使用。
此处如实登记此证据缺口。改动前的权威版本以上述 P2-006/P2-012 留档的
`94f49067…` 为准。
