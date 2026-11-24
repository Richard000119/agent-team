# P4-001 · K-3 撤回说明：`schemaVersion` 是**读取器契约版本**，不得随意提升

> **一页说明** · 产出人 eng-architect · attempt `a226c540-77bd-4f73-a606-ccd99249e4bd`
> 触发：Captain 20:54 通知 ——「这是本批**最容易被后来者重犯**的坑（因为 §4.1.1 的原文还留在文件里）」。
> 主文档：`projects/workbench-v11/artifacts/P4-001-identity-migration.md`（§4.1.1 已标撤回，§4.7.5 为撤回全文）。

---

## ① 为什么 `schemaVersion` 是**读取器契约版本**，不是自由的描述字段

两个源码行号（`plugin/dsh-agent-team/src/project-identity.js`）：

| 行号 | 原文 | 作用 |
| --- | --- | --- |
| **:38** | `export const MAPPING_SCHEMA_VERSION = 1` | **硬编码常量** —— 读取器支持的唯一 schema 版本 |
| **:740** | `if (mapping.schemaVersion !== MAPPING_SCHEMA_VERSION) { throw identityFault('MAPPING_SCHEMA_UNSUPPORTED', 500, …) }`（在 `assertMappingShape()` 内，:736 起） | 版本不符即**抛错** |

调用链（:812，在 `loadMappingDocument()` 内）：

```
loadMappingDocument(path)
  → parsed = JSON.parse(...)
  → assertMappingShape(parsed, 'mappings.json')     // :812
       → if (parsed.schemaVersion !== 1) throw MAPPING_SCHEMA_UNSUPPORTED   // :740
```

⇒ **`schemaVersion` 是「读取器愿意解析这份文档」的开关**，不是描述性元数据。
结构扩展（新增 `generationRole` / `generation` / `migration` / `workspaceBinding` /
`missionIdDerivationInputPrevious` 等字段）**由新字段本身承载**，**不需要**动这个数字。

---

## ② 20:49 那次「19/19 全 PASS，产物却是坏的」—— 具体机制

| 环节 | 事实 |
| --- | --- |
| 当时的产品 | `mappings.json` 改写后 `schemaVersion = 2`（sha `6784d602…`、26424 B、mtime `2026-11-24T20:49:27.013`） |
| 当时的判据 | C-19 只检查 **`schemaVersion === 2`** 这个**字面值** |
| 判据结果 | **C-1…C-19 全 PASS，退出码 0** ⇒ 一片绿灯 |
| 产物的真实命运 | `loadMappingDocument()` 返回 `{ exists:true, corrupt:{ message:"mappings.json schemaVersion=2 不受支持" } }`，**`mapping === null`** ⇒ **整份文档对真实读取器不可读**，所有下游消费者随即失败 |
| 本任务实测复现 | ✅（见下方 §④） |
| 后果 | Captain 于 20:49 **回滚**该次改写（回滚判断正确），并于 20:53 **改正 K-3 裁定本身**后重新执行 |

**根因（判据层面的洞）**：C-19 检查的是**「文档里那个数字是不是 2」**，
而真正该问的是**「真实读取器能不能吃下这份文档」**。
前者是**对文档自身的断言**，后者才是**对产物的验收** ——
中间隔着一整个 `assertMappingShape()`。

**这是「单次绿灯 ≠ 验收」的又��实例**：
阶段三已有的同族教训是「HTTP 200 ≠ 业务语义正确」；本例是「**判据全 PASS ≠ 产物可用**」。

---

## ③ 给后续批次的**硬规则**

> **规则 K-3R（版本号提升与读取器放宽必须同批落地，过渡期同时接受两个版本）**

1. **提升 `schemaVersion` 前，必须先确认读取器放宽了约束。**
   判据是：`MAPPING_SCHEMA_VERSION`（`project-identity.js:38`）与
   `assertMappingShape()`（`:740`）**已在同一批中被改**。
   只有读取器先（或同时）接受新版本，文档升版才有意义。
2. **读取器的版本接受集合若从 `{1}` 扩到 `{1,2}`**，则**过渡期必须同时接受两个版本** ——
   不得出现「读取器只认 1、文档写 2」或「读取器只认 2、存量文档还是 1」的空档。
   存量 `mappings.json` 在过渡期内必须仍能被读取。
3. **升版必须是「双写期」**：
   新字段先在 `schemaVersion=1` 下落地（读取器不认识就忽略、但不能因此报错），
   待读取器支持后再单独提一版升 `schemaVersion`。
   ⇒ **结构扩展与版本提升必须拆成两批**，不要捆在一起。
4. **凡是「判据里出现某个字面值」的条目，都必须自问一句**：
   「如果这个字面值写对了、但产物依然不可用，这条判据会 FAIL 吗？」
   若答案是「不会」，这条判据就**没有触及真实路径**，必须改为调用真实入口。
5. **本批的具体落地**：C-19 已由「`schemaVersion === 2`」改为**读者兼容性**判据 ——
   在 TEMP 副本上调用真实入口 `loadMappingDocument()` / `validateMapping()` /
   `createMappingResolver().missions()`，三者全过才算 PASS（§5.1 / §5.0.3）。

---

## ④ 复现证据（本任务实测，2026-11-24 20:56）

| 输入 | 旧 C-19（字面值） | **新 C-19（读者兼容性）** |
| --- | --- | --- |
| `schemaVersion=2` 的坏产物 | **PASS** ❌ 假绿灯 | **FAIL** ✅ `loadMappingDocument corrupt={"message":"mappings.json schemaVersion=2 不受支持"}` |
| 仿改前态（projectId 指回旧代际） | PASS ❌ | **FAIL** ✅ `corrupt={"message":"…mission 3c1ceafe-… 指向不存在的 projectId"}` |
| 真实生效态（20:53，sha `673936c8…`，`schemaVersion=1`） | — | **PASS** ✅ `load=clean validate=ok(0 violations) resolver.missions=12 allOnNewProjectId=true` |

**注**：生效态的 `actual` 里显示 `schemaVersion=1` **不是矛盾**，而是正确结果 ——
C-19 现在检查的是「读取器能否接受并正确解析」，而 `schemaVersion` 依 K-3 撤回**保持 `1`**。

---

## ⑤ 现状

| 项 | 值 |
| --- | --- |
| `mappings.json` | sha `673936c8b9c59fe4a427e59274728e8db11c3a85b63850a2603010c3b53c00a5`、26424 B、mtime `2026-11-24T20:53:18.827` |
| `schemaVersion` | **`1`（保持不变）** |
| 判据 | **19/19 PASS，退出码 0，VERDICT=ALL_PASS** |
| 零破坏 | C-17 `diffs=0`（p0 8 表 43 行逐行相同）；C-18 `changed=0 missing=0`（424 旧账本文件 sha256 全未变） |
| 相关文档 | `P4-001-identity-migration.md` §4.1.1（撤回留痕） / §4.7.0（生效状态） / §4.7.5（撤回全文） / §5.0.2（假绿灯留痕） / §5.0.3（权威输出） / §5.1（C-19 新定义） |
