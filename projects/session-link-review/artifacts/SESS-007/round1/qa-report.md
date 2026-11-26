# SESS-007 最终独立回归（首轮未通过）

执行者codex-final-qa，2026-11-25 Asia/Shanghai。已start-task；未自审、未修改源码/既有测试/客户端，未部署、重启、安装依赖或调用真实DSH业务模型。当前结论：阻塞，尚不能制作候选包。

## 实际结果

固定采样HEAD：1610b52cf71ea4e7601a151d0cd2cea3e25f3aa0。git-status-before.txt记录此前并发实现修改；这些是本轮QA输入，不归为QA新增开发成果。source-manifest.json记录166份插件文件（排除node_modules/cache）及tracker/Python测试输入；本轮后续只读核验基线全部不变。

运行时：Node v24.13.0；npm 11.6.2；DSH bundled Python 3.12.14，路径C:/Users/Administrator/AppData/Local/Programs/DSH Desktop/resources/office-runtime/primary-runtime/dependencies/python/python.exe。

Python：`<bundledPython> -X utf8 -m unittest discover -s tests -v`，37/37通过、无skip，exit0。设置PYTHONDONTWRITEBYTECODE=1。原日志python-full.log。

JS：插件目录设置TEAM_TEST_PYTHON为bundledPython、唯一SUITE_RUN_ID、PYTHONDONTWRITEBYTECODE=1，不设置DSH_PROFILE_DIR/WORKBENCH_WORKSPACE_ID。`node test/run-suite.mjs -- <extraFiles>`，runner默认7文件，extra为除此7份以外的全部50份顶层test/*.test.js，每份仅一次，总57文件。**503例，500 pass、1 fail、2 skip，exit1**，原日志js-full.log。两套件并行，日志写系统TEMP，JS guard全部结束后才拷入产物目录。

guard实际通过：套件归因变化0，不可归因变化0，可写范围内不可归因变化0；没有用并发工作树变化解释失败。

两项skip为原有真实宿主条件：p0-read reaches the real store需要WORKBENCH_WORKSPACE_ID；installed host smoke需要安装到DSH_PROFILE_DIR。未设置这些变量，不将未执行的宿主验证算作成功。

## 唯一阻断：新增路由后旧测试仍断言总数2

定位：plugin/dsh-agent-team/test/model-dispatch-api.test.js:27，测试`official exact-route candidate default disabled, dependency gates and Request Response negatives`。apply当前注册/api/agent-team、/api/agent-team/model-dispatch、/api/agent-team/session-link三条exact route；旧断言assert.equal(routes.size,2)实际得到3。不是模型请求，也不是不稳定计时或guard污染。

独立精确复现：插件目录 `node --test --test-name-pattern 'official exact-route candidate default disabled' test/model-dispatch-api.test.js`，稳定exit1、actual3 expected2；route-count-repro.log。

修订交作者：把旧两路由假设改为当前三条**明确路径集合**的断言，保留model.methods、默认禁用、权限/输入/依赖错误、无泄密及creates=0等原断言；不要简单删断言或放宽为任意>=2。失败点之后的断言本轮尚未执行，修订后须定向通过，再由007按新固定基线重跑全量。QA不修改既有测试。

## 只读构建/语法/格式检查

verify-candidate.py checks：source-manifest全部未变；按原scripts/build.mjs相同模板和单次String.replace变换在内存生成预期bytes，与lib/client.js逐字节相等。bundle SHA256=1d32b8c709dcbaec7cb92ff88034c030d5d8640a9ced60aaa043d792f216126c。未运行构建写文件。

125份JS/MJS使用node --check全部通过；14份Python源码以compile(bytes,path,'exec')内存语法校验通过，无pyc。package和index版本均0.5.8-session-link.1。细节static-checks.json。

限定本轮已跟踪改动的git diff --check范围：src/index.js、src/client.js、lib/client.js、package.json、README.md、test/evidence-index.test.js、tests/test_plugin_bridge.py，exit0。没有将原plugin-research/index.json格式当本轮缺陷；新文件受语法及后续包哈希核验。未声明全仓库diff干净。

## 候选与后续

全量失败，因此未执行npm pack、未产生tgz，pack-manifest.json明确记录未创建，不能声称候选通过。block-task记录精确失败交协调者路由；修正后重启007并保存新一轮基线/全量结果，全部通过再生成本地包和逐文件tar白名单/hash清单。当前记录保留失败历史。

既有003/004/005/006独立审查不代替本轮QA。没有真实DSH加载/工具可见性、busy/cold、模型执行、A→B→A或重启验收；这些仍属008，未推进008或更改其状态。未修改.Codex/tasks/board.json。
