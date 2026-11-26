# SESS-007 最终独立回归与候选检查

执行者：codex-final-qa；日期：2026-11-25 Asia/Shanghai。第二轮源码回归、只读构建校验及本地候选包检查全部通过，提交独立review，不自审。未修改源码、既有测试或客户端，未安装依赖/插件、部署、重启或调用真实DSH业务模型。

## 候选包

版本 **0.5.8-session-link.1**；package.json与index.js元数据一致。

- 路径：`projects/session-link-review/artifacts/candidate/dsh-agent-team-0.5.8-session-link.1.tgz`
- 大小：**308696 bytes**；40个普通文件，未压缩内容1095921 bytes。
- SHA256：**89dbb7e77870f65f1df832b0059af586d500b457237a637e226a54492b400d66**
- 逐文件名称/size/SHA256：本目录pack-manifest.json；候选目录另存同内容的dsh-agent-team-0.5.8-session-link.1.manifest.json。

全部包内文件均与当前源码及本轮固定基线逐字节一致。只读打开tar，未解压或运行包。

## 首轮证据与固定输入

首轮全部10份文件完整复制保存在round1/，包括原qa-report、source-manifest、JS/Python日志、精确复现及未创建候选的pack-manifest，没有删除或覆盖首轮失败。首轮Python37通过；JS503例500通过、1失败、2宿主条件skip。唯一失败为旧routes.size=2断言；原作者改为三条明确路径集合并保留原安全断言，协调者已独立审核，见artifacts/reviews/SESS-007-route-fix-review.md。

重新start-task后采样166项基线；与首轮对比仅model-dispatch-api.test.js哈希变化，生产代码未变。本轮测试后及pack后166项输入均无漂移。HEAD仍为1610b52cf71ea4e7601a151d0cd2cea3e25f3aa0。git-status-before.txt保存原有工作树修改和未跟踪文件；它们是QA输入，不算本轮新增开发成果。候选是当前工作树本地包，不宣称已提交Git或已发布。

## 第二轮实际验证

Node v24.13.0，npm 11.6.2；DSH bundled Python 3.12.14：
`C:/Users/Administrator/AppData/Local/Programs/DSH Desktop/resources/office-runtime/primary-runtime/dependencies/python/python.exe`。

Python与JS并行，设置PYTHONDONTWRITEBYTECODE=1。所有全量日志先写系统TEMP，JS guard结束后才拷入本目录；期间源码和报告保持静态。

| 检查 | 真实结果 | 证据 |
|---|---|---|
| bundled Python `-X utf8 -m unittest discover -s tests -v` | **37/37通过**，无skip，exit0，5.333s | python-full.log |
| JS `node test/run-suite.mjs -- <extraFiles>` | **503例，501 pass、0 fail、2 skipped**，exit0，102145.4154ms | js-full.log |
| guard | 套件归因0、不可归因0、可写范围内不可归因0，实际通过 | js-full.log的__r5_guard__ |
| 166项固定输入 | 测试后及pack后全部不变 | source-manifest.json、static-checks.json |
| 构建变换 | 与lib/client.js逐字节一致，未运行构建写文件 | verify-candidate.py、static-checks.json |
| JS/MJS语法 | **125份**node --check全部通过 | static-checks.log |
| Python语法 | **14份**compile(bytes,path,'exec')内存编译通过，无pyc | static-checks.json |
| 格式检查 | 限定8个已跟踪文件git diff --check exit0；范围内28份未跟踪文件无空白诊断 | diff-check.log、diff-check-details.json、scoped-diff-check.log |
| npm pack | --ignore-scripts，exit0 | npm-pack.json、npm-pack-stderr.log |
| 包白名单/字节/hash | **40/40匹配**源码与基线 | pack-manifest.json、pack-verification.log |

JS使用全部57份顶层test/*.test.js，runner默认7份，extra是除此7份以外全部50份，每份仅一次。cwd为plugin/dsh-agent-team，命令如下：

```powershell
$env:TEAM_TEST_PYTHON = '<上述bundled Python绝对路径>'
$env:PYTHONDONTWRITEBYTECODE = '1'
$env:SUITE_RUN_ID = '<唯一运行ID>'
$defaults = @('aaa-acceptance-v2-guard-baseline.test.js','relation-store.test.js',
 'legacy-adapters.test.js','project-identity.test.js','acceptance-v2.test.js',
 'acceptance-v2-guard.test.js','zzz-acceptance-v2-guard-final.test.js')
$extras = @(Get-ChildItem test -Filter *.test.js |
 Where-Object { $_.Name -notin $defaults } | Sort-Object Name |
 ForEach-Object { 'test/' + $_.Name })
node test/run-suite.mjs -- @extras
```

两项skip均是原有真实宿主条件，本轮不设置DSH_PROFILE_DIR和WORKBENCH_WORKSPACE_ID：

1. p0-read reaches the real store and reports the registered binding：需WORKBENCH_WORKSPACE_ID。
2. installed host smoke requires the plugin to be installed in the profile：需安装有插件的DSH_PROFILE_DIR。

没有把未执行宿主测试算作成功，也没有为了消除skip操作真实宿主或调用模型。未测量覆盖率，不将全量通过等同于100%代码覆盖。

构建校验在内存严格复现scripts/build.mjs的UTF-8读取、ModuleLoader固定模板和单次String.replace；bundle SHA256为1d32b8c709dcbaec7cb92ff88034c030d5d8640a9ced60aaa043d792f216126c。格式检查未包含原plugin-research/index.json；未跟踪文件no-index返回1表示内容差异，要求无任何空白诊断，没有忽略诊断。范围见diff-check-details.json。

## 本地打包与白名单

全部测试和静态检查通过后，插件目录实际执行：

```powershell
npm.cmd pack --ignore-scripts --json --pack-destination 'D:/技术研发部/agent-team/projects/session-link-review/artifacts/candidate'
```

未运行prepack/build、未安装依赖。白名单只允许顶层package.json、README.md、LICENSE、cordis.patch.yml，src/*.js、src/*.py，lib/client.js、docs/*.md。完整文件集合等于当前运行目录预期集合；新roots三模块、消息三模块、tools/runtime、index、bundle、docs/session-collaboration.md齐全；Python兄弟bridge.py、p0-read.py、p0-store.py齐全。无test、node_modules、SQLite/journal、缓存、取证脚本、host-source、项目artifacts或QA脚本。检查拒绝路径越界、重复、软链接及非普通文件，未解压或运行包。

一次校验因npm命令仍在运行时过早启动，得到文件尚不存在；原日志保留pack-verification-before-ready.log。随后等待npm exit0再做完整tar校验，结果通过，日志pack-verification.log。该编排检查失误未修改生产文件，也没有替代或掩盖测试结果。

## 验证边界与交接

前序独立审查可见artifacts/reviews/SESS-003-review.md、SESS-004-review.md、SESS-005-review.md、SESS-006-review.md。本轮不重复源码审查；候选全部40文件均有hash，源码采样见166项source-manifest。既有两库固定旧端点竞态仍明确atomicRevocation:false；execution无关联证据保持unknown，accepted只代表admission。

这些结果只证明源码、隔离fake宿主/真实本地SQLite与OS进程测试和包内容。真实DSH加载hash、preset工具可见性、busy/cold、真实A→B→A、跨工作区/重启与模型执行仍须008。008保持pending，不自动触发；未更改.Codex/tasks/board.json。

下一步：complete-task将007提交review，由主协调独立核验报告、日志和候选hash。本会话不批准007，不部署。
