# workbench-p0 最终候选交付记录

Commander：session-a69e4ca1-9807-4c04-956f-9e3f63c22cd9。2026-11-20，Asia/Shanghai。

本次交付限定为 P0-A 只读兼容底座、P0-B 小白概览/背景草稿/结构化计划及显式模型选择候选实现、唯一候选包和验证证据。不涉及安装部署、真实 GUI 或供应商执行验收，不包含 P1 自主调度、自动切模或额外自动分派。

## 完成门

根已执行 team.cmd status 并读取 tasks.json：9/9 completed，全部 review.approved=true。MODEL-002 原拒审与 M2-R1 批准保留；MODEL-003 的 v1/R1/R2 三次拒审与 R3 批准共四条历史保留。INTEGRATE-001 @16:24:07 批准；QA-001 @16:58:59 批准。最后执行 finish-project 的结果以项目账本为准。

实际执行身份：MODEL-003 作者4349ba0a-416d-4885-a57e-8735958388cf / Reviewer7fdf6822-221b-4b67-bf1a-5c89949371f7；集成作者debe2859-941e-4f8c-954b-3043a67501b5 / Reviewer7956bf62-5d1b-49dd-a8bc-9c15a2b4428f；QA作者21c9d69a-05d4-45e1-a765-350a1ac1ed81 / Reviewer12b8b8c9-89d7-47fa-abe1-92c338e81465。MODEL-003及集成的assignee含根ID属于角色标签误用，不代表真实作者；未手改历史标签。集成标签由Worker误用，非根预置。

编码/修订指定 localhost/MiniMax-M3、不附effort；协调/QA/独审指定 qwen-token-plan-cn/deepseek-v4.1-flash/high。工具调用显式指定，未使用fallback。指定参数不构成实际请求模型或供应商执行证明。

## 唯一候选包

[最终候选包](../artifacts/release/r2-readme-repack/dsh-agent-team-0.5.1.tgz)

- 版本：0.5.1；150043 B；23个包文件。
- SHA256：7BA63D5797DC213EA13581D272B6C72F2DAA8F4C82CEAC47D4195DBD56A57BC4。
- SHA1：f89c166601aa193c6abc6f93eafbc46e7f4c25ad。
- integrity：sha512-prQ6lwD2Y1IdGOuql8AzykZiuh0Bd7ChEaIsN7pxTXKe6YcEMaeFj/Knemg86FoPg3VtigD6dpKbgl55ipPn5A==。
- release目录根下146792 B旧包已作废；不得替代上述最终候选。

R3冻结关键SHA256：src/client.js=4903FB251C33A0D19801029824EC1E6AE7B4BE6D23BCA9B5D5A083AF49BCDFBF；lib/client.js=B3651A08119959DD0EC18BA924AD0C7B39057C00192164B81F278737953C414B；test/model-client.test.js=8AC4170564B772D81F277C5D038B26B0942841B14D061E0547D14CCA8FCB790C。集成仅授权修改package files与README，故37行R3锚最终35匹配+2授权差异。所有pack均ignore-scripts，集成及QA未运行build；bundle用内存逐字节复算。

## 独立证据

- [MODEL-003 R3独审](model-003-r3-review.md)：42客户端测试；16 UI断言、9真实后端模块接缝检查通过。只读刷新来源后使用新token、新requestId准备预览，失败/目标丢失不发送prepare。
- [集成独审](integrate-001-review.md)：23文件与工作树逐字节匹配；三个Python资源同目录；无测试/探针/缓存入包；15 JS语法、3 Python内存compile、17独立烟测通过。
- [QA独审](qa-001-review.md)：独立自写7套探针207/207通过，真实多进程CAS、三个相位外部kill、原ID恢复、canonical跨语言、默认unknown权威禁止确认、P0控制spy=0、包内SQLite与基线恢复/Connection.backup通过；产品测试p0 16/16、model51/51、全suite97/97，exit0。QA作者另有232/232自检，二者计数不相加。

## 勘误与残余

1. QA作者报告旧profile归属计数有误：正确是全suite97项中92项workspace/候选与5项旧profile host测试。旧profile5/5仅L4证据，不证明候选宿主加载。Reviewer已单列纠正；不修改原证据。
2. 集成清单引用的integration-r3-freeze-check.json不存在；冻结检查以before快照、原脚本及Reviewer独立复算为证，不能声称存在该JSON。
3. 集成“37/37”描述写入前冻结时点；最终35/37加2授权文件变化。日志unauthorized_changed=undefined为打印瑕疵，JSON=[]且独立复算无越权变化。
4. README说p0.sqlite3“只读打开”不精确：实际mode=rw、禁止隐式创建。逻辑上不改旧业务源，不等于物理只读SQLite连接；新草稿库存在授权写入。
5. R2 hashes.json曾被作者误覆盖，后依据Reviewer独立日志重建；数值37/37一致但非原件字节保全。可信锚为Reviewer原日志及R3正式审定态。原Reviewer历史报告/探针保留。
6. 前端三个非阻断残余：accepted后确认按钮仍可点（服务端幂等防二次创建）；自动回退任务时未决横幅暂不显示但记录保留、切回可恢复；禁止切换工作区的横幅措辞强于选择器实际行为。未扩修已审范围。

## 未验与运行边界

真实GUI/浏览器、真实HTTP/Host Schema、安装/部署/server、实际owner/非owner、真实子会话创建、实际模型请求与供应商执行、付费/业务探针、真实磁盘满/ACL和断电均未验。Q06 FULL/IOERR是隔离注入，不能当真磁盘满；Reviewer未独立重跑全部Q06与作者26模型探针，而是审脚本/证据并运行模型四文件51项，报告边界保留。

runtimeDispatchAccepted=not-run；hostRequestModel=null；verificationStatus=unavailable；supplierExecution=unknown；actualModel=unknown。默认modelDispatch.enabled=false且allowlist为空，默认值不代表宿主当前配置。实际生产authority未可信接入时freeze/confirm拒绝；fixture权限成功只属测试层。未修改DSH应用archive，未启动替代server，未作上线声明。
