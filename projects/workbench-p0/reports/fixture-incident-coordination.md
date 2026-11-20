# 共享fixture误生成事件：项目指挥处置

事件路由：2026-11-20 12:15 UTC+08:00，总指挥回报BACK Reviewer982f误执行p0-generate-fixtures.js，5共享fixture UUID重生成，随后12pass。此为消息转引，项目指挥未运行该生成器或采样现场。Reviewer已暂停；源码/测试/helper未变为总指挥转引，待本人事件报告列清。

## 即时冻结

- 5共享fixture及其原提交manifest冻结，禁止再次生成、猜UUID、覆盖原证据或将新hash冒称旧hash。
- BACK独审不能据事件后12pass通过；BACK002、MODEL002启动及FRONT受影响测试/复审过门暂停。FRONT F1自身独占源可继续窄修，但依赖共享fixture的新证据须等版本裁决。
- 982f仅保现场、写自己的事件报告，不恢复、不继续生成或approve。MODEL002不同时交给该会话。

## 已向总指挥发出的三条代理调查

1. Reviewer982f：精确误执行命令/时间/退出、五当前hash、生成器写集合/其他副作用、运行日志；独占reports/back-001-fixture-incident.md，明确12pass基于污染fixture。
2. 唯一作者00ae：只读查五项原提交SHA256及已有原字节副本，按候选逐hash核；不重生成、不覆盖、不过度扫盘；独占artifacts/fixture-recovery-assessment.md，原hash/候选路径/hash/完整性逐项表。待项目指挥裁决才恢复。
3. FRONT7ce：报告已有完整副本/hash与F1测试是否已读新fixture，暂停依赖输入的测试/交审，不改fixture或Reviewer证据。原valid-plan及snapshot的已审采样hash只作核验，不能用于反造数据。

## 恢复裁决标准（尚待证据，未执行）

- 优先精确恢复：五项都有可证明原字节副本，逐项等于原提交hash，作者唯一写回；记录恢复前后hash及副本来源，其他候选源/hash不变。恢复后独立Reviewer在明确冻结窗口重新运行受影响候选测试，并记录原输入恢复证据。事件前/后测试分开，不追改历史。
- 若任一项无可靠原副本：不能部分拼接冒充整版恢复。由作者显式提交新fixture版本、五项一致manifest及来源生成记录，更新其交审报告的新输入hash；FRONT作者重验所有受影响定向用例并更新报告/hash。各自独立Reviewer重新核输入版本/全叶预览/恢复/绑定及F1，旧hash和事件报告保留。是否可复用现五文件须先确认同一完整生成事务来源及无半态，不默认它们有效。
- 复审独立性：误操作不自动证明其他审查无效，但其12pass不能证明原提交；必须正式披露并重验。若Reviewer无法保证冻结/只读，换独立Reviewer。BACK作者不得审自己，FRONT作者不得审自己；项目指挥不代审。
- 所有相关独审通过、输入版本一致且事件闭合后，项目指挥才解除后继启动门。

## 项目指挥正式裁决：显式v2新输入重验（已下达，毋须再审批）

已读[作者评估](<projects/workbench-p0/artifacts/fixture-recovery-assessment.md>)57行及[事件记录](<projects/workbench-p0/reports/back-001-fixture-incident.md>)54行。原五JSON无完整副本；两项仅历史hash，其余原hash未知。source-hashes是CP936源码清单而非fixture manifest，不能恢复。命令精确起止unknown；事件报告12:18:14记录时间及约12:13:48文件时间不可当认证执行起止。

本项目指挥直接裁决：固定当前五JSON为新版本候选 `p0-contract-fixtures-v2-incident-rebaseline`，不再次随机生成、不拼UUID、不称原版恢复。已将四份完整执行请求发总指挥仅代理：

1. 作者00ae立即核五JSON解析/跨文件身份引用/生成来源/canonical与预期断言；成立后新增独占manifest.json列版本、五路径字节hash、fixtureOnly与事故来源及原hash未知边界。保五JSON字节不变，不运行generator；重跑12项、UTF8前后hash，更新交审报告保旧证据。验证失败硬缺口上报，不自行拼改。
2. 982f等作者新manifest/交审后独立核输入语义/来源和源码hash，再仅运行三测试，不带generator；前后五hash必须恒定。事件12pass无资格，新输入重新独审，正式决定/回读及边界齐全。不兼做MODEL002。
3. 7ce等v2 manifest后重验F1新增及原定向回归，由唯一拥有者build更新lib，提交新报告/hash；fixture只读，旧hash保历史。
4. 7125等F1新交审及manifest，独立复审F1各入口scope/ID/body保全与回归，只读不build。与BACK独审引用同一v2输入。

BACK002待v2 BACK独审通过；MODEL002待982f本审完整结束后复用，其index仍待BACK002独审移交；MODEL003仍待FRONT复审及MODEL002。专业验证/输入重建版已解除相应暂停并恢复推进，不继续空等审批；相关验收门未提前通过。CLI如仍review，补充新版本交审证据并由Reviewer明确被审版本，或按合法退回/重提路径，不手改账本/伪造重领。

## 两侧独审闭合与后继放行

项目指挥已读[FRONT v2独审](<projects/workbench-p0/reports/front-001-review-v2.md>)61行及[BACK独审](<projects/workbench-p0/reports/back-001-review.md>)70行。FRONT于12:35:27正式approve：独立10项、F1动态probe、scope/原ID/body/Envelope保全、零控制、v2五hash与bundle一致。BACK于12:39:42正式approve：独立语义/URI只读SQLite来源、12项、5src/3test/5helper/5JSON/manifest前后不变，旧源码清单匹配；测试/helper只证明本轮前后不变，不追造提交前hash。以上是已读独审结论，不冒称项目指挥亲跑。

据此解除本事件两侧重验及后继启动门，保留事故记录/旧污染输出无资格/非原版恢复历史。已发完整代理启动请求：00ae执行BACK002，982f结束独审后执行MODEL002独立模块；index仍仅BACK002拥有，待其独审通过和项目指挥显式移交。MODEL003继续等MODEL002。新增硬接缝：BACK reader.errors可能带绝对路径，BACK002必须HTTP白名单投影脱敏并断言，不把BACK模块通过冒称HTTP脱敏完成。

关闭的是fixture版本与候选层重验阻断；真实HTTP、GUI、部署、生产authority、物理磁盘/硬件故障及实际模型路由仍按各自门验证。本报告是调度和质量事件管理，不代替独立审查或产品上线验收。总指挥仅代理消息与工具，专业恢复由唯一作者完成，项目指挥核证据后裁决。
