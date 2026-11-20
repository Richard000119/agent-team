# FRONT-001 v2 独立复审报告

日期：2026-11-20 UTC+08:00。结论：**PASS / approve（仅候选源码与VM测试层）**。此前F1 reject与fixture事故记录保留；本轮消费显式v2 rebaseline，不是旧字节恢复。未声称真实浏览器、生产HTTP、部署或GUI验收。

## 身份、输入与边界

复用原Reviewer `FRONT-001-reviewer-7125b05f-9b85-4e4a-b138-738228dfba15`，Worker为`7ce20954-5b7d-4cd3-8c30-c508b78d8576`；直属Commander谱系与独立会话关系沿前次报告核验。未改src、lib、test、fixture或ARCH；未build。只写本报告及本人v2 probe/output与UTF8测试输出。

消费manifest版本`p0-contract-fixtures-v2-incident-rebaseline`，manifest SHA256=`F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`。manifest明确五JSON为事故后的显式新基线、未运行generator、不是旧恢复；读取[provenance](<projects/workbench-p0/artifacts/fixture-v2-provenance.json>)只作来源证据，未将其当本Reviewer运行结果。

## v2独立证据

### 五hash与版本门

本人probe逐项重读manifest和五文件，核bytes及SHA256，执行两次均通过：`V2_MANIFEST_AND_FIVE_HASHES=PASS`，时间2026-11-20T12:34:08+08:00；没有运行generator。manifest内容声明的五hash与当前文件一致。独立probe：[front-001-review-v2-probe.mjs](<projects/workbench-p0/reports/front-001-review-v2-probe.mjs>)；UTF8输出：[front-001-review-v2-probe-utf8.txt](<projects/workbench-p0/reports/front-001-review-v2-probe-utf8.txt>)。

### 旧定向与新增F1回归

从plugin/dsh-agent-team只读运行：

```text
node --test test/p0-client.test.js test/client.test.js test/manager-client.test.js test/console-navigation.test.js
10 tests / 10 pass / 0 fail / 0 skipped / exit=0 / 833.0977ms
```

[UTF8完整输出](<projects/workbench-p0/reports/front-001-review-v2-tests-utf8.txt>)。这10项包括旧4入口、原5项P0、以及dirty失组/激活/late snapshot和unknown空组/换workspaceKey/新generation两项F1回归；worker报告中的旧2fail和旧污染证据仍保留，不重新解释为本轮通过。

独立读取并核对v2候选hash：

| 文件 | SHA256 |
|---|---|
| [client源码](<plugin/dsh-agent-team/src/client.js>) | 81D80858BFB345340DE523868301E194266B299161A2CF5CCFADC62DC7581362 |
| [client bundle](<plugin/dsh-agent-team/lib/client.js>) | 57EAE57CA51F28DAF6E472EEAB8F28E6091ACD1EFD7DDDA4DBFEC180EAB81752 |
| [p0-client测试](<plugin/dsh-agent-team/test/p0-client.test.js>) | C649424CCAEFF47B9A26900FC1B4846323C455DB27DF59DBE0D7A75DC08AA40B |
| [manifest](<plugin/dsh-agent-team/test/fixtures/p0-contract/manifest.json>) | F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57 |

worker报告给出的五fixture hash与manifest逐项一致；本Probe再次逐项核验。未build，bundle hash仅核现有候选交审输入。

## F1核查结论

### dirty / 已有Envelope / Mission缺失

刷新返回无旧Mission时，`readSnapshot`只在无既有editingScope时填selected，不自动迁移原selection；已存在编辑scope时保留原scope。移除旧selection effect后，不再因selected变化隐式清空payload、envelope、draftId、dirty、preview或pending。界面显示`EDITING_SCOPE_UNAVAILABLE`，并保留原编辑scope、输入及Envelope。Probe与新增测试均覆盖dirty和已有Envelope。

### unknown原请求、原scope、原body、晚结果

unknown save后的pending保留完整原body，包括workspaceId、workspaceKey、missionIdentity、draftId、requestId、expectedRevision和payload。空missions、workspaceKey变化、同missionId的新generation、激活重读及延迟read都不替换原scope。`p0-request-get`显式以pending原scope请求；重试仅接受原action和原pending body，不换requestId、不换scope、不重新拼payload。第一次retry的409仍保留unknown句柄；成功重试后才清除。测试与Probe均断言原请求对象逐项/逐字节相等，控制陷阱为0。

### selection guard与epoch guard

显式select在payload/envelope/dirty/pending/flight时拒绝切换；来源snapshot不会取得编辑selection的所有权。`readEpoch`使晚到的旧read结果丢弃；组件卸载增加epoch并使旧结果失效。active false/true和hold-read/releaseRead场景通过。旧P0与旧入口回归仍通过。

## 其余合同核查与限制

此前F1报告已核全任务数组description/role/candidate/dependency/acceptance/deliverables/reviewer、完整服务端预览叶、未知字段回显、编辑撤确认、409和导出、P0零控制、生产authority unknown禁用、既有Mission绑定/manual隔离、旧管理入口。v2回归保持这些结果。MODEL-003负责真实模型选择，不能据本任务声称宿主无能力；expectedModel只是计划期望。

本轮结果仍来自VM/React替身、mock HTTP、fixture读核，不证明真实浏览器、屏幕阅读器/键盘/视觉、P0 HTTP/SQLite并发、权限认证、生产confirm、安装部署或既有GUI URL。manifest provenance来自项目文件，不替代独立BACK审计。没有改动任何产品源或fixture。

## 正式决定

已核v2 manifest、五hash、独立F1 probe、10项定向回归与候选hash。缺陷F1的合同阻断条件已由候选修改和独立证据覆盖，真实执行`review-task --approve`返回“审核结果: 通过”、REVIEW_EXIT=0；回读tasks FRONT-001.status=completed、review.approved=true、reviewer为原独立标签，时间2026-11-20T12:35:27+08:00，review_history同时保留12:08:35的reject与本次approve。保留此前reject、incident及v2非恢复历史，不把本次通过追溯为旧版本通过。
