// Second-round corrections, part 2: rewrite V09-03 §8.3 / §8.4 / §8.5.
//
// MEASURED ground truth this rewrite is built on:
//
//   .agent-team-workbench-p0/p0.sqlite3            => journal_mode = delete
//   src/model-dispatch-store.js:22  PRAGMA journal_mode=DELETE
//   src/relation-store.js:933       PRAGMA journal_mode=WAL  (verified at
//                                   runtime; throws WAL_UNAVAILABLE if it
//                                   cannot be enabled)
//   src/loop-store.js:297           PRAGMA journal_mode=WAL  (same)
//
// So the WAL-specific rules apply ONLY to the stage-2 relation store.
// The previous §8.3 applied them to all four databases, which was wrong.
//
// The audit's two objections are addressed here:
//   - "正常关闭后 WAL／SHM 可能不存在，不能把『三文件齐全』作为统一前提"
//   - "事件流恢复时按行追加，却没有规定去重、恢复点和备份之后事件的处理"
//
// Also added: stop-write, close-connections, backup manifest, restore
// point, and restore-failure stop conditions — the audit asked for these
// explicitly.

import { readFileSync, writeFileSync } from 'node:fs'

const FILE = 'projects/workbench-v09/artifacts/V09-03-数据权威表.md'
let s = readFileSync(FILE, 'utf8')

const OLD_83_85 = `### 8.3 SQLite／WAL 一致性口径（关键）

1. **不得直接复制 \`.sqlite3\` 文件。** 库处于 WAL 模式时，已提交事务可能**仍留在 \`-wal\` 里**；只复制主库文件会**丢失最近的提交**。
2. **正确备份方式（二选一，必须择一并在备份记录中注明用了哪种）**：
   - **在线备份**：\`VACUUM INTO '<目标路径>'\` —— 产出**单一自洽文件**，无 WAL 残留；
   - **停机冷备**：先确认 \`-wal\` 已 checkpoint（\`-wal\` 消失或大小归零），再**同时**复制 \`.sqlite3\`、\`-wal\`、\`-shm\` **三个文件**。
3. **禁止**只复制 \`.sqlite3\` 而忽略 \`-wal\`／\`-shm\`；也**禁止**在库仍在写入时做文件级复制。
4. **恢复后必须做完整性校验**：
   - \`PRAGMA integrity_check\` 返回 \`ok\`；
   - 比对恢复后的行数与备份记录中的行数（\`p0.sqlite3\` 的 \`bindings\`/\`identities\`、\`dispatch.sqlite3\` 的 \`records\`/\`requests\`）。
5. **阶段二新关系库已启用 WAL**：\`src/relation-store.js:6\` 明确 \`PRAGMA journal_mode=WAL\` + 修订号列 + \`requestId\` 唯一索引。因此 §8.3 的口径**直接适用于新库**，不是假想需求。

### 8.4 账本与数据库的跨存储一致性

账本（JSON）与 SQLite 属**两个独立存储**，**没有**跨存储的原子事务。因此：

1. **备份必须以同一时刻为准**：推荐**先停写**，再取账本快照，再取数据库快照。
2. **恢复顺序：先数据库，后账本**——避免出现「账本里有任务、库里没有对应关系」的悬挂状态。
3. **每次恢复必须记录恢复点时间戳**，并在恢复后跑一次全量核对（任务条目数、关系记录数、事件条数）。

### 8.5 据实登记：本节是规程，不是功能

**当前代码里没有自动备份任务、没有定时快照、没有备份校验器。** 本节是**操作规程**，供人工执行与后续实现对照。

V09-04 的 **T2-13**（「损坏文件不被静默覆盖 → 读取降级并报错、写入前自动备份原文件」）要求的是**单文件损坏保护**，其实现范式见 \`src/org-model.js:330-395\` 的 \`store.mutate\`（损坏自动备份、备份失败则拒绝写入）。**那不等于备份恢复体系**——两者不可互相充抵，本文如实区分。`

const NEW_83_85 = `### 8.3 SQLite／WAL 一致性口径（关键）

> **本轮修订**：上一版把 WAL 规则套在**全部四个数据库**上，这是错的。以下按**各库实际的 journal_mode** 分别规定。

**各库实测的 journal_mode**（本轮实测，非推断）：

| 库 | journal_mode | 证据 | 是否存在 WAL 附属文件 |
|---|---|---|---|
| \`p0.sqlite3\` | \`delete\` | 实测 \`PRAGMA journal_mode\` = \`delete\` | **否** |
| \`dispatch.sqlite3\` | \`DELETE\` | \`src/model-dispatch-store.js:22\` 显式 \`PRAGMA journal_mode=DELETE\` | **否** |
| 阶段二关系库 | \`WAL\` | \`src/relation-store.js:933\` 运行时校验 \`PRAGMA journal_mode=WAL\`，失败抛 \`WAL_UNAVAILABLE\` | **是**（\`-wal\`） |
| 阶段三 loop 库 | \`WAL\` | \`src/loop-store.js:297\` 同上 | **是**（\`-wal\`） |

#### 8.3.1 适用 WAL 规则的库（阶段二关系库 / 阶段三 loop 库）

1. **不得直接复制 \`.sqlite3\` 文件。** WAL 模式下已提交事务可能**仍留在 \`-wal\` 里**；只复制主库文件会**丢失最近的提交**。
2. **正确备份方式（二选一，必须择一并在备份清单中注明用了哪种）**：
   - **在线备份（推荐）**：\`VACUUM INTO '<目标路径>'\` —— 产出**单一自洽文件**，无 WAL 残留，无需停机；
   - **停机冷备**：先停写并**关闭全部连接**（连接关闭后 SQLite 会自动 checkpoint 并删除 \`-wal\`／\`-shm\`），此时复制 \`.sqlite3\` **一个文件即可**。
3. **「三文件齐全」不是统一前提。** 若在库仍打开、\`-wal\` 存在时做冷备，则 \`.sqlite3\`、\`-wal\`、\`-shm\` **必须同时复制**；若已 checkpoint，\`-wal\`／\`-shm\` **本就不存在**，此时只备份 \`.sqlite3\` 即为完整备份。**判断依据是"是否存在 \`-wal\`"，而不是"备份了几个文件"。**
4. **禁止**只复制 \`.sqlite3\` 而忽略**确实存在**的 \`-wal\`；也**禁止**在库仍在写入时做文件级复制。
5. **\`-shm\` 是共享内存索引，不是持久数据**，正常关闭后会被删除；**不需要备份**。若在库打开时复制，\`-shm\` 可复制但**不可作为恢复依据**（恢复时应让 SQLite 自行重建）。

#### 8.3.2 不适用 WAL 规则的库（\`p0.sqlite3\` / \`dispatch.sqlite3\`）

6. 这两个库是 **\`journal_mode=delete\`**（回滚日志模式），**没有 \`-wal\`**。备份时**只需复制 \`.sqlite3\` 单文件**；若旁有残留的 \`-wal\`／\`-shm\`（例如上一次非正常退出），则**先做一次 checkpoint 或改用 \`VACUUM INTO\`**，再只保留 \`.sqlite3\`。
7. 同样禁止在库仍在写入时做文件级复制。

#### 8.3.3 恢复后校验（两��库通用）

8. \`PRAGMA integrity_check\` 必须返回 \`ok\`；
9. 比对恢复后的行数与备份清单中记录的行数（\`p0.sqlite3\` 的 \`bindings\`/\`identities\`、\`dispatch.sqlite3\` 的 \`records\`/\`requests\`、关系库的各表行数）；
10. 对 WAL 库额外确认：\`PRAGMA journal_mode\` 恢复为 \`wal\`，且 \`wal\` 自检字段为真（对应 \`relation-store.js:1292\` 的 \`wal:true\`）。

### 8.4 备份与恢复的执行规程

#### 8.4.1 备份前置条件

1. **停写**：确认备份窗口内**没有任务在推进**（tracker 的 \`add-task\`/\`start-task\`/\`complete-task\` 等写命令不被执行），插件侧无进行中的分派或回执写入。
2. **关闭连接**（仅对 WAL 库需要）：确保没有进程持有该库的打开句柄。关闭后 \`-wal\` 被 checkpoint 并删除。
3. **记录备份清单**：每次备份必须产出一份清单文件，至少包含
   - 备份时间戳（**恢复点**，见 8.4.2）；
   - 每个被备份文件的**相对路径 + 字节数 + sha256**；
   - 每个数据库的**表行数快照**；
   - 采用的备份方式（\`VACUUM INTO\` / 冷备单文件 / 冷备三文件）。

#### 8.4.2 恢复点（recovery point）与"备份之后的事件"

11. **恢复点 = 备份清单里的时间戳**。它必须被记录在案，恢复时用它划分事件流。
12. **备份之后发生的事件不能丢**：恢复 \`events.jsonl\` 时，
    - 以**恢复点**为界，把当前（更旧的）事件流**整体替换**为备份中的事件流；
    - 再把**恢复点之后**新增的事件**追加**到其末尾。
13. **去重规则**（按 \`events.jsonl\` 的逐行内容）：追加前逐行比对，**已在备份流中出现过的行不得重复追加**。判断键取该事件的稳定标识（若事件行带 \`id\`／\`event_id\` 则用其值；否则取整行规范化后的 sha256）。**只允许"整行完全相同"才视为重复**；相似但不相同的事件**必须保留**。
14. 若恢复点之后的事件与被恢复的账本状态**矛盾**（例如事件说任务已完成、而恢复后的 \`tasks.json\` 里该任务不在 \`completed\`），**不得自动改写事件**——必须记录该矛盾并**人工裁定**。

#### 8.4.3 恢复顺序

15. **先数据库，后账本**——避免出现「账本里有任务、库里没有对应关系」的悬挂状态。
16. 恢复完成后的核对项：任务条目数、关系记录数、事件条数、\`PRAGMA integrity_check\` 结果。

#### 8.4.4 恢复失败时的停止条件

17. **任一校验不通过即停止**：\`integrity_check\` 非 \`ok\`、行数与清单不符、事件去重后条数异常、账本与数据库不一致——**任一命中即中止恢复**，保留现场（不覆盖、不删除现有文件），上报人工处理。
18. **不得在恢复未通过校验的状态下继续写入**。中止时的处置顺序：①保留原文件并重命名为 \`*.corrupt-<时间戳>\`；②把备份副本重新放回原位（即**回滚到备份状态**）；③记录中止原因。
19. **部分恢复视为失败**。若账本已恢复而数据库恢复失败，必须把已恢复的账本也回滚到恢复前状态，不得留下"半恢复"状态。

### 8.5 据实登记：本节是规程，不是功能

**当前代码里没有自动备份任务、没有定时快照、没有备份校验器。** 本节是**操作规程**，供人工执行与后续实现对照。

V09-04 的 **T2-13**（「损坏文件不被静默覆盖 → 读取降级并报错、写入前自动备份原文件」）要求的是**单文件损坏保护**，其实现范式见 \`src/org-model.js:330-395\` 的 \`store.mutate\`（损坏自动备份、备份失败则拒绝写入）。**那不等于备份恢复体系**——两者不可互相充抵，本文如实区分。

**本轮不需要、也没有实际恢复任何生产数据。**`

if (!s.includes(OLD_83_85)) {
  console.error('FAIL: §8.3–§8.5 block not found')
  process.exit(1)
}
s = s.replace(OLD_83_85, NEW_83_85)
writeFileSync(FILE, s, 'utf8')
console.log('OK', FILE)
console.log('bytes:', Buffer.byteLength(s, 'utf8'))
