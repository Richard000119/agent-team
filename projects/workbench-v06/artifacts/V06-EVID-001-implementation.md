# V06-EVID-001 产物证据索引后端与测试

- 任务：V06-EVID-001「产物证据索引后端与测试」
- 团队/角色：engineering / developer
- assignee：V06-EVID-001-developer-lane3
- 实现日期：2026-11-20（Asia/Shanghai）
- 范围：只做后端与测试，不做 UI；未运行 `scripts/build.mjs`，未改 `src/client.js`、`lib/`、`package.json`、`cordis.patch.yml` 等其它文件。

## 1. 改了什么、为什么

### 1.1 新增 `src/evidence-index.js`（396 行）

独立、纯函数优先的只读模块。输入「项目绝对目录 + 账本任务数组」，按 `task.artifacts` 声明的项目内相对路径逐条产出可复核证据：

- `ok`：文件真实存在，给出 `size`、`mtime`（ISO 8601 UTC）、`sha256`（小写十六进制）。
- `missing`：声明了但文件不存在（`reason: not-found`）。
- `invalid-path`：绝对路径、`..` 越界、符号链接逃逸、非法类型/目录等，带稳定 `reason`。
- `unreadable`：真实读取失败（如 EACCES/EPERM），带 `code` 错误码。
- `too-large`：超过 8 MiB，不计算 sha256（`sha256: null`），`size` 照实。

对外导出：

- `buildEvidenceIndex({ projectDir, tasks, observedAt })`：核心索引函数，测试直接调用。
- `readEvidenceIndex({ workspacePath, slug })`：从 `<workspace>/projects/<slug>/tasks.json` 只读读取账本并调用核心函数；供路由使用。
- `MAX_SHA_BYTES`（8 MiB）、`ARTIFACT_STATUS`、`TASK_EVIDENCE_STATUS`、`isContainedPath`。

为什么独立成模块：路由层保持薄；核心逻辑可脱离宿主上下文用临时目录测试；路径安全规则集中在一处，便于审计。

### 1.2 修改 `src/index.js`（+14 行，200 → 214 行）

1. 新增一行 import：`import { readEvidenceIndex } from './evidence-index.js'`。
2. 在既有 `POST /api/agent-team` 通道内新增 `action === 'evidence'` 只读分支，位置在：
   - `isTracker` 计算之后（可对非 tracker 给出明确错误）；
   - `if (!['snapshot','command','artifact'].includes(body.action))` 兜底判断之前；
   - 不进入 `runBridge`，不改动 `snapshot` / `command` / `artifact` 既有行为。
3. 复用现有 `resolveWorkspace(ctx.workspaceRegistry, body.workspaceId, config.workspaceRoot)` 授权，仅 tracker 工作区可访问；非 tracker 直接 `fail('产物证据索引仅支持团队工作区', 403)`，不返回空结果。
4. 错误沿用文件内既有 `fail(message, status)` 约定（`src/core.js` 的实际签名是 `fail(message, status = 400)`），并保留 `readEvidenceIndex` 抛出的 4xx/5xx 状态码。

### 1.3 新增 `test/evidence-index.test.js`（274 行）

`node:test` + `node:assert/strict`，全部使用 `node:fs/promises` 在系统临时目录建真实文件；覆盖正常、缺失、越界（含符号链接）、大文件、无声明、`readEvidenceIndex` 以及真实路由分支。Windows 无法创建符号链接时只跳过该子用例并打印 `t.diagnostic` 原因，测试整体仍 PASS。

## 2. 路径安全策略

逐条声明的处理顺序（任何一步判定不安全都**不会读取文件内容**）：

1. **语法拒绝**（不触碰文件系统）：
   - 非字符串 → `not-a-string`；
   - 空白 → `empty-path`；
   - 含 NUL → `nul-byte`；
   - 绝对路径（`path.isAbsolute`、`path.win32.isAbsolute`、`win32.parse().root` 三重判断，含 `C:\`、`C:foo` 盘符相对、UNC/设备路径）→ `absolute-path`；
   - 任一 `..` 路径段（同时按 `/` 与 `\` 切分）→ `parent-traversal`。
2. **词法包含**：`resolve(projectRoot, ...safeSegments)` 后必须仍在项目目录内（Windows 大小写不敏感），否则 `outside-project`。
3. **realpath 解析**：用 `realpath` 跟随链接后，最终真实路径必须仍在 `realpath(项目目录)` 内，否则 `symlink-escape`；`ELOOP` → `symlink-loop`。
4. **缺失分支的越界检查**：文件不存在时，向上找到最近的已存在祖先目录并 `realpath`，若该祖先逃逸出项目 → `symlink-escape`；若声明本身是悬空符号链接，用 `readlink`（只读链接本身，不跟随目标）判断目标是否在项目内，越界同样判 `symlink-escape`。
5. **不做的事**：不写账本、不写产物、不 `open(..., 'w')`、不 `utimes`、不 `chmod`；只有 `realpath` / `lstat` / `stat` / `readlink` / `readFile` 这些只读调用。读取不会改变 mtime，测试对 mtime 做了前后一致性断言。

边界说明：

- 项目内符号链接指向项目内另一个真实文件：允许，按最终目标计算证据（这是 realpath 的语义）；指向项目外一律拒绝。
- 目录、设备、管道等非普通文件：`invalid-path` / `not-a-regular-file`，不会尝试读取。
- Windows 大小写差异、8.3 短路径：包含判断使用规范路径 + 小写比较；`readEvidenceIndex` 额外要求项目目录是 `projects` 的直接子目录，防止链接别名到其它项目。

## 3. 大文件策略

- 阈值常量 `MAX_SHA_BYTES = 8 * 1024 * 1024`（8 MiB）。
- `size > 8 MiB` → `too-large`，`sha256: null`，`size` 为真实字节数，`mtime` 照常给出；不读文件内容。
- 恰好 8 MiB → 正常计算 sha256（边界语义是「超过」才跳过）。
- `stat` 与 `readFile` 之间文件增长时，读取后再检查一次长度，仍超限则按实际读取长度标 `too-large`，`sha256: null`，避免为超限文件计算哈希。

## 4. 路由契约

请求：

```http
POST /api/agent-team
Content-Type: application/json

{ "workspaceId": "<registered workspace id>", "slug": "<project slug>" }
```

成功（200）：

```json
{
  "ok": true,
  "workspaceId": "ws-demo",
  "slug": "workbench-v06",
  "observedAt": "2026-11-20T10:20:30.000Z",
  "tasks": [
    {
      "id": "V06-EVID-001",
      "title": "产物证据索引后端与测试",
      "assignee": "V06-EVID-001-developer-lane3",
      "ledgerStatus": "review",
      "declared": 2,
      "evidenceStatus": "partial",
      "reason": null,
      "counts": { "ok": 1, "missing": 1, "invalidPath": 0, "unreadable": 0, "tooLarge": 0 },
      "artifacts": [
        {
          "path": "artifacts/V06-EVID-001-implementation.md",
          "status": "ok",
          "reason": null,
          "code": null,
          "size": 12345,
          "mtime": "2026-11-20T10:19:00.000Z",
          "sha256": "…64 hex…"
        }
      ]
    }
  ],
  "summary": {
    "total": 2,
    "ok": 1,
    "missing": 1,
    "invalidPath": 0,
    "unreadable": 0,
    "tooLarge": 0,
    "tasks": { "total": 1, "declared": 1, "covered": 1, "complete": 0, "noDeclared": 0, "invalidDeclaration": 0 },
    "coverage": 1,
    "artifactCoverage": 0.5
  }
}
```

字段语义：

- 产物级 `status`：`ok` / `missing` / `invalid-path` / `unreadable` / `too-large`。
- 任务级 `evidenceStatus`：`ok`（全部产物 ok）/ `partial`（部分 ok）/ `failed`（有声明但无一个 ok）/ `no-declared-artifacts`（`artifacts: []`，不是缺失）/ `invalid-declaration`（`artifacts` 不是数组）。
- `summary.total` 为产物条目总数；`summary.coverage` = 有声明且至少 1 个 ok 产物的任务数 / 有声明任务数（无声明任务时为 `null`）；`summary.artifactCoverage` = ok 产物数 / 声明产物总数（无声明产物时为 `null`）。
- 所有 `*Coverage` 保留 4 位小数。

错误（沿用 `{ok:false,error}` + HTTP status）：

| 场景 | status | 说明 |
| --- | --- | --- |
| `workspaceId` 缺失/超长 | 400 | 既有 `text()` 校验 |
| `slug` 缺失/超长 | 400 | `text(body.slug, 'slug', 200)` |
| `slug` 非法字符（`../escape` 等） | 400 | `EVIDENCE_SLUG_INVALID` |
| 未注册工作区 | 403 | 既有「未知工作区」 |
| 已注册但非 tracker 工作区 | 403 | 「产物证据索引仅支持团队工作区」（明确错误，不返回空结果） |
| 项目目录解析到 projects 之外 | 403 | `EVIDENCE_PROJECT_OUTSIDE_WORKSPACE` |
| 项目不存在 / 缺 `tasks.json` | 404 | `EVIDENCE_PROJECT_NOT_FOUND` / `EVIDENCE_LEDGER_MISSING` |
| `tasks.json` 非法 JSON / 非 tasks 数组 | 500 | `EVIDENCE_LEDGER_INVALID` |
| 账本/工作区不可读 | 500 | `EVIDENCE_LEDGER_UNREADABLE` 等 |

授权路径：`workspaceRegistry.get` → `isTracker` → `resolveWorkspace`（校验注册路径与 `config.workspaceRoot` 的 realpath 一致）→ `readEvidenceIndex`。不经过 `runBridge`，不执行 Python、不写账本。

## 5. 测试矩阵

命令与结果（原文见 `artifacts/V06-EVID-001-tests-utf8.txt`）：

| # | 命令 | pass | fail | skip | exit |
| --- | --- | --- | --- | --- | --- |
| 1 | `node --check src\evidence-index.js` | - | 0 | - | 0 |
| 2 | `node --check src\index.js` | - | 0 | - | 0 |
| 3 | `node --test test\evidence-index.test.js` | 7 | 0 | 0 | 0 |
| 4 | `node --test test\*.test.js` | 104 | 0 | 0 | 0 |

用例覆盖：

| 用例 | 断言要点 |
| --- | --- |
| 正常产物 | 2 个产物的 size / sha256 / mtime 与手动实算一致；`coverage=1`；读取前后产物 mtime 与字节不变（只读证明） |
| 缺失 | 同一任务一个 ok 一个 missing；missing 的 size/mtime/sha256 为 null；任务 `partial`；缺失不影响另一个产物 |
| 越界 | `C:\Windows\win.ini`、`..\..\x`、`../outside.txt`、项目外绝对路径全部 `invalid-path` 且 reason 正确；越界符号链接 `symlink-escape` 且不哈希（EPERM 时仅跳过该子用例并打印原因） |
| 大文件 | 8 MiB + 1 字节（稀疏文件）→ `too-large`、`sha256=null`、size 正确；恰好 8 MiB 仍正常哈希，证明边界语义 |
| 无声明 | `artifacts: []` → `no-declared-artifacts`，条目数 0，不计入 missing，`coverage=null` |
| `readEvidenceIndex` | 正确读取 `projects/<slug>/tasks.json`；`../escape` slug → 400；未知项目 → 404 |
| 路由 | 用 test-only Schema stub 加载真实 `src/index.js`；tracker 工作区 200 且返回逐任务证据；非 tracker 工作区 403 且错误信息明确；不存在的 slug 404 |

全量基线说明：改动前在同一环境跑全量是 97 tests / 96 pass / 1 fail。唯一失败是既有 `test/host.test.js` 的 installed-host smoke，因为该测试把 `process.env.TEAM_TEST_PYTHON` 直接当 bridge Python，而本会话环境变量为空（spawn 空路径 → 500）。这不是代码回归。验证时按该测试的既有契约把 `TEAM_TEST_PYTHON` 指向随包 Python 后，全量 104/104 全绿（日志第 5 行记录了该环境变量）。未修改任何既有测试断言。

附加只读冒烟（非必需命令）：对真实 `projects/workbench-v06/tasks.json` 调用 `readEvidenceIndex({ workspacePath: 'D:/技术研发部/agent-team', slug: 'workbench-v06' })`，返回 `ok: true`；当时三个任务尚未提交产物，因此 3 个任务均为 `no-declared-artifacts`、`summary.total = 0`、`coverage = null`。证明真实项目路径、账本解析与只读语义可用。

## 6. 代码变更清单

| 文件 | 变更 | 行数变化 |
| --- | --- | --- |
| `src/evidence-index.js` | 新增只读证据索引模块 | +396（新文件） |
| `src/index.js` | 新增 1 行 import + 13 行 `evidence` 只读路由分支 | +14 / -0（200 → 214 行） |
| `test/evidence-index.test.js` | 新增 7 个 `node:test` 用例 | +274（新文件） |
| `artifacts/V06-EVID-001-implementation.md` | 本说明 | 新增 |
| `artifacts/V06-EVID-001-tests-utf8.txt` | 验证原文输出（UTF-8，无 BOM） | 新增 |

未修改：`src/client.js`、`lib/`、`package.json`、`scripts/build.mjs`、`cordis.patch.yml`、`README.md` 及其它 `src` 文件；未新增依赖，未执行 `npm install`，未运行 `scripts/build.mjs`，未安装/卸载插件或重启 DSH，未触碰 `projects/workbench-live-readonly`。

## 7. 未覆盖的边界（如实说明）

1. **EACCES/EPERM 的 `unreadable` 分支没有自动化单测**：当前 Windows 会话以高权限运行，稳定制造「stat 成功但 readFile 拒绝」的场景代价过高，且易受 ACL/杀软干扰。代码路径已实现并带 `code`，但测试矩阵未覆盖，需要时可用受限账户手工验证。
2. **符号链接子用例依赖系统权限**：Windows 无 `SeCreateSymbolicLinkPrivilege` 时该子用例会被跳过（打印 `t.diagnostic`），其余越界用例仍执行。
3. **读取期间的文件竞态**：只在读后重新检查大小，未对内容变化做快照/锁；证据语义是「本次只读扫描时刻的结果」，不做原子快照保证。
4. **`tasks.json` 并发改写**：路由只读打开，不与 tracker CLI 的写锁互斥；可能在一次读取中看到某次写入的结果，但不会写坏账本。
5. **超大目录/海量产物**：逐条串行 realpath/stat/read，未做并发限流或分页；当前账本规模（每任务个位数产物）足够，若单项目产物达到数千条需另评估耗时。
6. **8 MiB 以上产物不提供 sha256**：这是有意的上限策略；需要完整哈希时应由离线复核工具处理。
7. **路由集成测试使用 test-only Schema stub**：与既有 `test/p0-host.test.js` 相同，未在真实宿主进程内发 HTTP；真实宿主侧的 exact-route 授权由既有 host 测试覆盖，本任务未安装插件验证。
8. **未做 UI**：交付健康页面的前端呈现不属于本车道，本任务只交付后端数据与测试。
