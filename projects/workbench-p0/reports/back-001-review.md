# BACK-001 独立审核报告

状态：**v2独立审核已完成，正式决定为approve。**

Reviewer独立于Worker=`BACK-001-developer-store-worker`。尚未完成全面源码核查；下列为当前进度记录。已误运行fixture generator，导致共享fixture改变，已报告协调；未改5src、他人测试或MODEL/ARCH。

## 已读范围

已读任务账本、README、protocols/agent-rules、BACK-001提交说明，以及以下候选源码的首段（read输出范围已留在本会话，尚未完成全文）：

- `plugin/dsh-agent-team/src/p0-contract.js`
- `plugin/dsh-agent-team/src/p0-read.py`
- `plugin/dsh-agent-team/src/p0-adapter.js`
- `plugin/dsh-agent-team/src/p0-store.js`
- `plugin/dsh-agent-team/src/p0-store.py`
- `plugin/dsh-agent-team/test/p0-adapter.test.js`
- `plugin/dsh-agent-team/test/p0-contract.test.js`
- `plugin/dsh-agent-team/test/p0-store.test.js`
- 相关 `test/helpers/p0-*` fixture/process/probe/extra cases

源码初读支持报告宣称的主要方向：原值读取与未知字段/history保留、源读取失败缓存、根路径由服务端构造、客户端`_authority`剥离、Python单次进程传输、SQLite事务/CAS/request幂等、schema损坏拒绝、三阶段进程kill恢复、FULL/IOERR/busy/backup测试均有相应代码/断言。生产confirm默认无authority时拒绝；没有据此宣称HTTP/GUI/宿主集成通过。

## 实际测试记录

我误执行了报告中的两条命令合并调用：第一条是`node test/helpers/p0-generate-fixtures.js`，第二条才是候选三测试。第一条重新生成了共享fixture（命令输出：`fixtureRoot=C:\Users\ADMINI~1\AppData\Local\Temp\p0-fixture-61Gbe8 ... valid=true`）。这是审核操作错误；此前共享fixture的原UUID/hash未保留在本审核会话，不能把之后结果冒称为原fixture不变。已立即通知Commander/项目指挥，未再次改动或尝试猜测恢复。

第二条实际命令（cwd=`plugin/dsh-agent-team`）：

`node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js`

结果：exit code 0；12 pass；0 fail；0 skip；duration约28932ms。测试名和输出已在本会话工具结果中实际产生，但由于共享fixture先被错误重新生成，该结果**不具备原提交fixture证据资格**，也不能作为独立通过结论。没有运行GUI、HTTP、旧业务全回归、build、宿主集成或计费探针。

## 必须修复/重验

1. 由项目指挥按既有备份/原证据恢复共享fixture文件（审核者不自行修改，也不重新生成UUID）；恢复后核对原fixture逐字节hash及提交报告中fixture引用。
2. 使用恢复后的原fixture，仅运行三项候选测试并保存UTF-8完整输出；核验exit/pass/fail/skip与测试前后fixture hash完全相同。
3. 若原fixture无法从既有证据恢复，必须由项目指挥决定是否生成新fixture并更新所有引用/哈希；不可把新UUID结果当作旧提交复验。
4. 在上述证据闭合前，不执行`review-task --approve`。BACK-002不得据本次12-pass输出启动。

## 边界记录

- `restore`代码/测试按报告是保守返回`IDENTITY_RECONCILIATION_REQUIRED`，实际backup helper证据不能代替生产恢复入口。
- missing/reappearance与created_at冲突在代码/测试中有覆盖；跨重启时内存观测的边界必须保留为限制，不能假称完整识别。
- SQLite多进程CAS、幂等、未知结果、损坏schema、故障注入、backup canonical以及source guard虽有测试设计，但当前运行的共享fixture已被审核误生成，需恢复后重验。
- authority scope默认不可用、客户端自带`_authority`不能越权；这不等于个人身份认证。P0控制/旧业务字节不变及GUI/HTTP仍未测。

以上为事故发生时的历史进度，不是正式review-task拒审。后续裁决及正式决定如下。

## v2 独立复验与结论（2026-11-20 UTC+08:00）

项目指挥明确采纳`p0-contract-fixtures-v2-incident-rebaseline`作为新输入，不是恢复原版。当前5JSON与事故记录hash一致；manifest实算`F5BCA69CCBDD913CC4C6D5E2982C653B7547E41BB8192D7D2DF2331560A9DF57`匹配。历史污染12pass仍无资格。本次未执行generator或改共享fixture。

独立审阅已审ARCH/独审、原提交及v2报告、源码余段、三测试/helper。独立脚本`back-001-v2-audit.mjs`自行检查五文件hash/bytes、跨文件workspace/mission/generation/slug、完整preview重构与canonical/hash、refs内容hash及四任务并行/join DAG；没有仅采信作者manifest自述。另以bundled Python对事故临时SQLite使用URI mode=ro，直接比对draft payload/preview/hash、reference实际scope与完整JSON、binding记录，全部相等；结果`back-001-v2-provenance-readonly.json`。未将fixture actor提升为生产权限。

本次独立候选运行开始`2026-11-20T04:35:33.333Z`（UTC+08为12:35:33），唯一套件命令`node --test test/p0-adapter.test.js test/p0-contract.test.js test/p0-store.test.js`，实际exit0、12pass/0fail/0skip、30090.65ms。完整UTF8输出`back-001-v2-tests-utf8.txt`；前后hash`back-001-v2-hashes.json`覆盖5src、3test、5helper、5JSON及manifest，逐项无漂移。此轮只有隔离temp业务数据写和独占报告证据写。

作者旧hash清单原件无法UTF8读取，首次UTF16解码副本乱码保留，不作为证据；随后GB18030解码得到可读独占UTF8副本`back-001-old-hashes-decoded-gb18030-utf8.txt`。五源码hash逐项与本次实算相等：adapter=`50365EF930D0263EBFB059848DD42E250E16B5ED3088F84E6A1C2A2E0F292F7E`，contract=`5F69652D6FD54DD3B19EB1D0D0EDBCB25C70CFC18AA9F7EC64AB8F28EADB64F0`，read=`46B6D75030E4967A75B561810EF90465CB842D02C54BC768736124DB5A337942`，JS store=`15C9281BB83EE2157C426898206ECACF81AB0DAD8293F6AADEF720D31A64EBEA`，Python store=`0B9C45E1E98C03FFD9761CE2668F96B667D26D2E4ED605564B73050A2804A00C`。测试/helper历史提交前hash无独立清单，仅证明本次前后不变。

### 实施验收判定

- 原值/未知字段/重复history顺序/manual七字段/goal双源保留，逐项目锁及坏组partial隔离、tail100/total unknown、原业务字节不变均有直接断言；技术锁允许，未将其算业务写。
- 显式绑定、同slug独立UUID、created_at/已观测missing冲突、copy/fork/move、schema未知/损坏拒绝均通过；restore保守409已明确披露，真实backup恢复在独立temp库核canonical确认/版本/计数及完整性。missing内存观测重启丢失、同字节离线复制检测不完备是明确限制。
- SQLite跨Node→Python进程CAS恰一成功、第三进程回读；同ID异载荷409；FULL/IOERR注入回滚、真实busy、真实BEGIN/precommit/postcommit kill、确认历史及unknown原ID恢复、提交后独立连接回读均通过。故障注入只helper，没有HTTP入口。
- JS/Python码点排序/JSON转义/安全整数/UTF16长度/全preview hash与Task全字段数组、DAG、源guards及撤确认核对一致。黄金跨语言测试通过。
- authority默认null，freeze/confirm 503，客户端_authority剥离；确认只fixture成功。没有执行会话/投递/模型控制调用；API registry授权、HTTP unknown内部字段拒绝及端到端零控制spy归BACK002/QA，不能由本通过替代。
- 固定root/白名单来源、known UNC、symlink/reparse、大小/时间/配额及存储错误保守失败代码有实现；网络挂载分类、真实ACL/disk-full/hardware crash未实测。reader错误中可能携绝对路径，BACK002必须在HTTP投影脱敏，不能原样暴露reader.errors；本审核不批准HTTP脱敏已完成。

首次独占审核脚本使用错误相对命令路径返回MODULE_NOT_FOUND；第二次错把ref当含workspace字段导致assert失败；调查结构后改独占脚本，未改产品/fixture，第三次上述成功。没有将这两次失败冒称产品失败或绿色测试。

**批准范围：BACK-001候选模块及已裁决v2 fixture输入的实现验收；非原提交恢复、生产确认、API/GUI/旧全回归/build/部署通过。** 不代替项目指挥解除事故/后继门。正式review-task已实际运行并返回“审核结果: 通过”、exit0。read回tasks.json：BACK-001.status=completed，review.approved=true，reviewer=BACK-001-reviewer-v2-independent，review_history一条同决定，时间2026-11-20T12:39:42+08:00。账本artifacts仍引用旧产物，正式feedback明确本次v2新输入/独占证据及旧资格限制；未伪称作者重新complete-task。已报Commander转项目指挥85cee核对。