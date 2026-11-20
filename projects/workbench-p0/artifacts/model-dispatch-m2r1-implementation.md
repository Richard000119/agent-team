# MODEL-002 M2-R1窄修正式重提

原assignee从blocked正规start-task后，只改adapter.js、model-dispatch.test.js、model-dispatch-api.test.js。正式model-002-review.md拒审与旧预审完整保留；本次不把旧43绿倒称覆盖合同偏差。

恢复已审cli-worker-v1五段逐字模板，canonical payload键严格为taskRef、rootSessionId、workspacePath、project、task、goalText；workspacePath使用可信resolver/context传入的canonicalRoot原值，不再bound-workspace占位。版本保持v1，修正合同偏差。templateHash覆盖完整模板、版本及显式payload字段/取值规则PROMPT_PAYLOAD_RULE；正文、同源校验/token冻结仍保。

新增独立oracle：五段独立字符串和独立递归Unicode codepoint canonical编码，不读PROMPT_TEMPLATE/构造helper常量来自比。覆盖中文、emoji、私有区排序、空格、CRLF、Windows盘符和UNC路径原值、完整业务字段保留；独立promptText UTF8/hash/templateHash/taskVersionToken匹配。通过API prepare preview及confirm fake dispatch再与独立oracle逐字节比对；实际adapter request.prompt另与独立oracle比对。

隔离持久两类：旧reserved unknown与accepted重开后原/新confirm恢复旧dispatch/child，旧正文/旧templateHash不变、无重投；未reserved旧preview未过期但旧source/template不符409，要求reprepare，不回拼正文。store/API/index均未改，因此P1占用不释放、schema1不迁、accepted不解锁与P2恢复优先保留。

目标验证：model-dispatch-m2r1-utf8.txt记录adapter及两测试node --check各exit0，两个受影响测试文件14pass0fail0skip exit0；没有重跑43矩阵。model-dispatch-m2r1-hashes.json为七候选最新hash，仅三授权项变；model-dispatch-m2r1-protection.json列历史23+index/store/API/storetest共27项本次前后hash相等，含五JSON+manifest/P0/BACK/client/lib，未保护生产SQLite字节等范围沿用scope-r2说明。

失败历史：最初留证脚本尝试JSON.parse Reviewer带BOM的after JSON，解析失败exit1，尚未启动测试也未改候选；已删除该非必要解析步骤，随后留证exit0。无产品测试失败被隐去，原正式REJECT保留。

未generator/build/server/部署/真实Host/付费；没有改index/store/API/其他R2/P0/BACK/client/lib/package/fixture/manifest/Reviewer。implementationReviewPassed待正式复审，runtimeDispatchAccepted、真实owner/GUI/child请求/供应商执行未验。不启动MODEL003。七候选以新hash冻结供原c6ed仅M2-R1复审，正规complete-task --needs-review只交审不宣称验收。
