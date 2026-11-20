# BACK-001 implementation report v2 — incident rebaseline

本报告补充 [backend-store-implementation.md](backend-store-implementation.md)，不删除或改写旧报告、旧测试输出或事故报告。项目指挥裁决将当前五个 JSON 显式定版为 `p0-contract-fixtures-v2-incident-rebaseline`；这是事故后的新版本，不是原提交恢复。

## v2 输入与核验

五个 frozen JSON 原字节未重生成、未覆盖、未改 UUID。新增 [manifest.json](../../../plugin/dsh-agent-team/test/fixtures/p0-contract/manifest.json) 明确记录版本、`fixtureOnly`、事故来源、原 valid/snapshot hash、其余原 hash unknown、当前文件 SHA256 与字节数。当前 manifest SHA256 为 `F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`。

独立验证脚本 [fixture-v2-verify.mjs](fixture-v2-verify.mjs) 在不运行 generator 的条件下完成：

- 五项均按 UTF-8 解析，当前 bytes/hash 与 manifest 逐项一致。
- `valid-plan.json` 与 `snapshot.json` 的 workspaceKey、missionId、generation、slug、draft scope 一致。
- valid plan 的完整 preview payload、resolved references、canonical JSON、payload hash 一致。
- valid plan 的四任务 DAG、refs、reviewer/candidate、parallel/join 结构和全部叶字段通过 contract 校验。
- incomplete payload 通过 shape 校验但按预期无法通过完整 plan 校验。
- canonical golden 的纯函数 canonical JSON 与 SHA256 一致。
- errors fixture 同时覆盖 `DEPENDENCY_INVALID` cyclePath 与 `GOAL_CONFLICT`。

[fixture-v2-verify-output.json](fixture-v2-verify-output.json) 记录五文件当前 hash/bytes、scope、draftId、payloadHash，verify 检查结果为 PASS。

## 真实 fixture 来源核验

原事故生成的临时数据库位于 `C:\Users\Administrator\AppData\Local\Temp\p0-fixture-61Gbe8`。本轮仅以只读 SQLite URI 打开，没有修改它。 [fixture-v2-provenance.json](fixture-v2-provenance.json) 证明：

- 数据库中 draft 的 `payload_json`、`preview_json`、`payload_hash` 与 current `valid-plan.json` 一致；
- 两个 references 的完整 canonical JSON、scope、confirmed actor 与 current valid-plan resolvedReferences 一致；
- binding record 与 current snapshot binding 一致；
- requests 中 freeze 响应与两项 references 一致；
- 五个文件 bytes/hash 与 manifest 一致。

因此 v2 文件的真实隔离 fixture 来源可解释，但来源是事故后当前状态，不能提升为原提交恢复证据。

## v2 候选测试

在 manifest 建立后，只运行既有三个候选测试套件，未运行 generator：

```
node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js
```

结果保存在 [backend-store-test-v2.txt](backend-store-test-v2.txt)：**12 pass、0 fail、0 skip，exit 0，30.056s**。该结果证明当前 v2 输入下候选实现可复验；旧 [backend-store-test-final.txt](backend-store-test-final.txt) 仍保留，但其 12 pass 已按事故规则标记为污染后输入，不具备原版本资格。

## 状态

实现源码没有改动，未重新 `complete-task`，任务仍保持原 `review` 状态。未启动 BACK-002。后续需要独立 Reviewer 按 v2 manifest 核验，并由项目指挥在事件闭合后决定是否解除后继启动门。
