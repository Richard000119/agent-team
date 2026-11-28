# BT-P0-4 复核答复：第二轮 changes_requested 的修复（s4）

- 复核来源：`artifacts/BT-P0-4/submissions/s3/review/review-report.md`（结论 changes_requested，B-4 / B-5 两个新阻断）
- 本轮重点：上一轮的 B-1/B-2/B-3 已被确认关闭，本轮只处理新发现的两项，并补两条防止再犯的用例
- 包：`output/p0-4-review3/dsh-agent-team-0.7.0-rc.57.tgz`，632561 字节，SHA-256 `210a7a3b833fc78432d487c24d05be3629e57d0c85cf805e62c008290621936f`
- 测试：定向 22/22；全量 1134 项 / 1131 通过 / 0 失败 / 3 跳过

## B-4 未绑定会话身份坍缩（换会话即换主体）

复核复现路径：执行人 `user:alice` 在绑定会话提交成功；同一人的**未绑定会话**审核返回 200 approved，`reviewerPrincipalKey` 是共享常量 `session:unknown`，`distinct=true`。

三处一起改：

1. **入口不再丢会话号**：`src/index.js:160` 起，`resolveCaller` 返回 null 时的兜底从 `{kind:'session'}` 改为 `{kind:'session', sessionId: auth.sessionId ?? null}`。原来丢字段等于把所有未绑定会话合并成一个身份。
2. **没有主体键就不许猜**：`src/batch-service.js:133` 的兜底从 `session:${sessionId ?? 'unknown'}` 改为 `{key: null, source: 'anonymous'}`；`assertExecutor` / `assertReviewer` 在 `!principal.key` 时直接 403 `PRINCIPAL_REQUIRED`（`src/batch-service.js:148`、`:170`）。共享常量不再可能成为可审核主体。
3. **保留前缀不可登记**：`principalRegister` 拒绝 `session:` / `owner:` 开头的主体键，返回 400 `INVALID_FIELD`（`src/batch-service.js:828` 起）。这两个前缀只由服务端按身份来源生成，外部可登记就等于可伪造会话或 owner 身份。

回归用例 `test/batch-delivery-identity.test.js` 新增一条「未绑定会话与保留前缀都不能造出可审核主体」：登记 `session:unknown` 与 `owner:root` 均 400；未绑定会话提交 403；无会话号的匿名调用提交 403。

## B-5 既有批次库升级即崩

复核指出 `principals_session` 索引写在 `SCHEMA` 数组里，而 `ALTER TABLE principals ADD COLUMN session_id` 在其后才执行，旧形状库一打开就 `no such column: session_id`，全部批次动作 503。

改法（`src/batch-store.js:344-350`）：索引从 `SCHEMA` 数组移出，改为在 `PRAGMA table_info` 检查、`ALTER` 之后执行：

```js
const columns = db.prepare('PRAGMA table_info(principals)').all().map(row => row.name)
if (!columns.includes('session_id')) db.exec('ALTER TABLE principals ADD COLUMN session_id TEXT')
db.exec('CREATE INDEX IF NOT EXISTS principals_session ON principals(session_id)')
```

新增用例 `test/batch-store-migration.test.js`：用 `node:sqlite` 造一个 rc.55 形状的库（`principals` 无 `session_id`，且已有一条 `user:legacy` 记录），再用 `createBatchStore` 打开——断言不抛错、迁移后表里有 `session_id`、`PRAGMA index_list` 里有 `principals_session`、旧记录仍可读、迁移后仍能按会话绑定新主体。

仓库里原本没有旧库样本，这条用例就是为了让「升级路径」不再只靠人工推演。

## 判定点 1 / 7 / 10 的现状

| 判定点 | 上轮 | 现在 |
| --- | --- | --- |
| 1 自审判定 | 不通过（B-4） | 主体键、会话号、owner 提交保护、无主体键拒绝四道；未绑定会话不再能获得身份 |
| 7 生产接线 | 不通过（会话坍缩） | 兜底保留会话号，`session:unknown` 不再出现；HTTP 恒 owner 仍是有意设计 |
| 10 回归风险 | 不通过（B-5） | 索引移到 ALTER 之后，并有旧库迁移用例 |

其余判定点（2/3/4/5/6/8/9）本轮未改动，上轮实测通过。

## 仍未核验（不构成阻断，但不得据此关批）

1. 真实宿主上的稳定主体一致性仍未采集；`identitySource` 恒为 owner 登记，`independenceVerified` 恒 `false`。
2. LiveShare 三元组探针仍是并行加固项，不参与交付判定。
3. 现场「两个独立已登录主体」证据仍缺，路线 A 的过渡性不变。

## 复核请求

按同一批 10 个判定点复审 `4ca5051` 之后的修复提交，重点确认：未绑定会话是否还有任何路径能获得可审核主体键；旧形状库（rc.55）打开后是否所有批次动作可用。
