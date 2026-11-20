# Fixture Recovery Assessment (read-only)

时间：2026-11-20 12:20 UTC+08:00。按项目指挥事件②执行：已暂停测试、生成器、源码修订和任何 fixture 覆盖；未运行 `p0-generate-fixtures.js`，未拼接 UUID，未写回五文件。

## 原提交版本证据

原提交五项的逐文件原 hash 在交审材料中有两类证据：

| 文件 | 原交审 hash | 原 hash 来源 | 精确原字节副本已发现 |
|---|---|---|---|
| `valid-plan.json` | `AE983A9A22B0F0D6364342CA5081F91B90249333CDD75478CF21338DC1E36657` | `reports/front-001-review.md` 第28行及 `artifacts/frontend-implementation.md` 第47行 | 否 |
| `snapshot.json` | `FDB7F80CA7B163A22AFDE02403CDDF2997C00EA6422E45360267B001AB982372` | `reports/front-001-review.md` 第29行及 `artifacts/frontend-implementation.md` 第48行 | 否 |
| `incomplete.json` | 未在已读交审缓存中找到原 hash | 架构只规定文件名；未发现原 hash | 否 |
| `canonical-golden.json` | 未在已读交审缓存中找到原 hash | 架构只规定文件名；未发现原 hash | 否 |
| `errors.json` | 未在已读交审缓存中找到原 hash | 架构只规定文件名；未发现原 hash | 否 |

说明：`artifacts/backend-store-source-hashes.txt` 是五个 backend 源码的 hash 清单，不是 fixture manifest；其内容实际是 Windows PowerShell `Set-Content` 默认 ANSI CP936 输出（系统 Default.CodePage=936，文件开头 `0D-0A-41-6C...`，无 BOM；UTF-8 解码在中文路径字节处失败，UTF-16LE 解码产生乱码；已用 Encoding.GetEncoding(936) 正确解码）。它不包含五项 fixture hash，不能用来恢复 fixture。

## 当前候选与逐项核验

当前冻结工作区路径为 `plugin/dsh-agent-team/test/fixtures/p0-contract/`。已只读计算当前候选 hash：

| 文件 | 当前候选 hash | 与原提交 hash | 可否精确恢复 |
|---|---|---|---|
| `valid-plan.json` | `5C037380CA8B41AAEDDC1E3B2BF21FE3D0070C6B1E58EC1E6C64095701FCF15E` | 不等 | 否 |
| `snapshot.json` | `23E82B9C716BECB5F9EED1AF9370F3863DC52C46A8365AAE79751AEA160BCD9A` | 不等 | 否 |
| `incomplete.json` | `0CDF7DE52A55231DB93FEBB5D5B056A66FB90727E6ACAF3B4200EFB2A41733DE` | 原 hash unknown | unknown |
| `canonical-golden.json` | `5E688906FB5DAF64203BB6EFD91651E93CF287E01CBAA48851CE9988FE1A8EC5` | 原 hash unknown | unknown |
| `errors.json` | `34055FEE1CFEA7DB73969051D715C0DA23AB504EB5D4B7E4320923BA5FA6EDAE` | 原 hash unknown | unknown |

当前五文件不能作为原提交字节证据。虽然前端交审报告引用过原 hash，但它没有提供可读的原字节副本；hash 不能反造 JSON。

## 限定候选路径检查

只检查了交审报告直接关联的工作区 fixture 目录、项目 artifact/report 中的 hash/路径引用，以及本轮已知的作者临时 fixture 路径（包括原测试命令输出中明确出现的 `C:\Users\Administrator\AppData\Local\Temp\p0-fixture-uqEyUW`、`p0-fixture-4ilmCh`）。这些临时目录仅包含测试工作区、SQLite 数据库和 legacy fixture 输入，不包含五个 JSON fixture 的历史副本；数据库不是五文件的逐字节副本，不能替代恢复。

已发现的临时数据库 hash（仅记录，不作为 JSON 恢复候选）：

- `C:\Users\Administrator\AppData\Local\Temp\p0-fixture-uqEyUW\.agent-team-workbench-p0\p0.sqlite3` → `75853B35E7C6C097DD24AEE0C48E9FC01946A326DBBFDF514C1A930F785EB1AD`
- `C:\Users\Administrator\AppData\Local\Temp\p0-fixture-4ilmCh\.agent-team-workbench-p0\p0.sqlite3` → `4765C12A810F0E988D8EF9739404734CFE0D935F64D75CA74D5DD305DCBA34F0`

这些是测试中间状态，不能证明与原五文件同一生成事务；未使用它们恢复或覆盖任何文件。

## 生成器副作用判断

仅读取了生成器源码：它写入五个 JSON 文件，并在每次调用时通过 `fixture()` 建立新的临时 workspace/SQLite 状态；不写旧 CLI 项目业务文件。事件消息指明 Reviewer 已误运行它并生成新 UUID；本作者没有独立运行日志或精确误运行时点，因此额外副作用只能确认如下：

1. 五个共享 JSON 被覆盖为当前候选版本；当前 hash 已记录。
2. 生成器创建临时 fixture 工作区和 SQLite 中间文件；这些不是可恢复的五 JSON 原字节。
3. 未有可核实证据表明它修改了源码、旧 `projects/workbench-p0` 业务文件或安装 archive；本作者未将“未发现”表述为完整系统证明。

## 结论与请求裁决

- `valid-plan.json`、`snapshot.json`：已有原 hash，但在限定候选路径中无原字节副本，**unknown / 不可精确恢复**。
- 其余三项：本轮已读材料没有原 hash或原字节副本，**unknown / 不可精确恢复**。
- 因此不能部分拼接或把当前五项冒称原版本；当前 12-pass 测试只能标记为污染后输入证据，不能推动 BACK-002。
- 按项目指挥恢复标准，应由总指挥裁决：若不能提供五项完整可靠原字节副本，则创建新的、明确版本化的五文件 fixture 版本并重新生成统一 manifest；恢复操作在裁决前不执行。
