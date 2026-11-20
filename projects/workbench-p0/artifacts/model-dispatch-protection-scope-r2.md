# MODEL-002 R2保护证据范围补正与冻结

本轮只读核验，未重跑绿测试，未运行generator，未编辑共享文件。机器证据：model-dispatch-protection-current-v2.json（含采样UTC、全部hash/bytes/逐项比较与7候选复核）；历史前后证据为model-dispatch-protected-before.json及model-dispatch-protected-after.json。

## 历史23文件准确范围

历史采样是在分组回归前后，不是在本任务最初编辑前；只证明该采样区间字节一致。完整名单（workspace相对）：

- plugin/dsh-agent-team/src/attention.js
- plugin/dsh-agent-team/src/bridge.py
- plugin/dsh-agent-team/src/client.js
- plugin/dsh-agent-team/src/core.js
- plugin/dsh-agent-team/src/management.js
- plugin/dsh-agent-team/src/manager-store.js
- plugin/dsh-agent-team/src/observe.js
- plugin/dsh-agent-team/src/overview.js
- plugin/dsh-agent-team/src/p0-adapter.js
- plugin/dsh-agent-team/src/p0-api.js
- plugin/dsh-agent-team/src/p0-contract.js
- plugin/dsh-agent-team/src/p0-read.py
- plugin/dsh-agent-team/src/p0-store.js
- plugin/dsh-agent-team/src/p0-store.py
- plugin/dsh-agent-team/src/__pycache__/bridge.cpython-312.pyc
- plugin/dsh-agent-team/src/__pycache__/p0-store.cpython-312.pyc
- plugin/dsh-agent-team/lib/client.js
- plugin/dsh-agent-team/test/fixtures/p0-contract/canonical-golden.json
- plugin/dsh-agent-team/test/fixtures/p0-contract/errors.json
- plugin/dsh-agent-team/test/fixtures/p0-contract/incomplete.json
- plugin/dsh-agent-team/test/fixtures/p0-contract/manifest.json
- plugin/dsh-agent-team/test/fixtures/p0-contract/snapshot.json
- plugin/dsh-agent-team/test/fixtures/p0-contract/valid-plan.json

修正此前过度保守的“未采完整5JSON/manifest”：这6项实际均在历史23列表中，且历史前后hash一致；此前未做的是将它们与正式v2权威记录及manifest bytes字段逐项比对。现不把本轮比对倒称当时已执行。

## 当前对已审v2基线核验

直接只读当前manifest.json、五JSON和reports/back-001-v2-hashes.json的after记录。manifest版本p0-contract-fixtures-v2-incident-rebaseline；manifest SHA256 F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57，与正式v2一致。当前manifest实际bytes保存JSON；v2旧hash记录未记录manifest bytes，不编造历史长度。

五文件均同时满足：当前SHA256=manifest登记=正式v2 after hash；当前字节数=manifest登记bytes。

|文件|bytes|SHA256|
|---|---:|---|
|incomplete.json|752|0CDF7DE52A55231DB93FEBB5D5B056A66FB90727E6ACAF3B4200EFB2A41733DE|
|valid-plan.json|29342|5C037380CA8B41AAEDDC1E3B2BF21FE3D0070C6B1E58EC1E6C64095701FCF15E|
|canonical-golden.json|503|5E688906FB5DAF64203BB6EFD91651E93CF287E01CBAA48851CE9988FE1A8EC5|
|errors.json|307|34055FEE1CFEA7DB73969051D715C0DA23AB504EB5D4B7E4320923BA5FA6EDAE|
|snapshot.json|18145|23E82B9C716BECB5F9EED1AF9370F3863DC52C46A8365AAE79751AEA160BCD9A|

## 未涵范围与证据界限

BACK库在历史23指p0-store.js/py源码，不是部署/生产SQLite数据；真实库未读取/前后采样。测试只操作隔离temp库，不能据此声称生产库字节不变。API有p0-api.js（也已对移交指定hash核定）；client源码及lib/client.js均历史前后和当前一致。

未采整套package、README、protocols、项目报告、test helpers、BACK/client测试源码、五fixture以外项目业务JSON等。不把未编辑陈述当hash证明。23项现又只读实算一致，详逐项JSON。无需为补证重跑43个绿测试。

## R2七文件冻结

model-dispatch-r2-hashes.json所列3src、3test和src/index.js，当前逐项实算全部相同。从本补证完成起冻结供7125独立复核；无源码变更，新hash不变：index 5970ed5085d018a89edbd795f1f8d21935cffa5d1476bbc20017d8c4c9aa842a，其余见该hash文件及current-v2 JSON。未complete/自审。后续修订须先协调新版本再解除冻结。
