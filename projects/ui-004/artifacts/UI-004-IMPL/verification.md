# UI-004-IMPL 验证报告

任务：UI-004-IMPL（项目 ui-004，团队 engineering，角色 coder）
验证时间：2026-11-27（本机 Asia/Shanghai）
结论：review.md 两条中等缺陷均已消除并有可复现证据；定向测试 85/85 通过；真实 bundle 浏览器四态 22/22 断言通过，无横向溢出、无空恢复卡、确认前 0 次 bind POST、完成页可达、浏览器错误 0。

## 一、改动面（本任务实际修改的文件）

| 文件 | 改动 | 说明 |
|---|---|---|
| `plugin/dsh-agent-team/scripts/ui-004-collab-preview.mjs` | 新增 | 聚焦取证脚本：真实 bundle + 真实宿主处理函数，驱动「工具 → 会话协作」三步并采集几何/请求/错误指标 |
| `projects/ui-004/artifacts/UI-004-IMPL/preview-evidence.md` | 新增 | 断言 → 数值 → 截图/JSON 逐条摘录 |
| `projects/ui-004/artifacts/UI-004-IMPL/preview/*` | 新增 | 4 张截图 + `collab-metrics.json` + `metrics-summary.txt` |
| `projects/ui-004/artifacts/UI-004-IMPL/scoped-tests.log` / `collab-preview-run.log` | 新增/刷新 | 构建与测试输出、预览脚本 stdout+stderr |
| `plugin/dsh-agent-team/scripts/ui-003-preview.mjs` | 仅保留一处 | 只保留此前 `executablePath: process.env.UI_PREVIEW_CHROMIUM || ...` 环境变量覆盖，其余未动（该脚本整体不可跑属无关并发漂移，见 preview-evidence.md） |

未改动 `src/role-binding-form.js`、`src/client.js`、`test/role-binding-form.test.js`、`package.json`：实测未发现新缺陷，缺陷修复与测试覆盖已在工作树中就位（`src/role-binding-form.js:94-98` 条件渲染恢复卡；`:158` `flowStep==='complete' ? (completionValid ? complete : choose)`）。

## 二、review.md 缺陷 → 证据

### 缺陷 1：默认态无条件渲染「待处理操作与查证」卡片

- 代码：`plugin/dsh-agent-team/src/role-binding-form.js:94-97` 计算 `rootNeedsRecovery/bindNeedsRecovery/repairNeedsRecovery`，`:98` `const recovery = hasRecovery ? card('待处理操作与查证', …) : null`。
- 组件级：`plugin/dsh-agent-team/test/role-binding-form.test.js:160` 「ordinary capability gates stay beside their step action and do not create a recovery card」断言默认态标题集合不含「待处理操作与查证」；`:196` 「binding flow renders one actual step and keeps recovery outside it」。均在本次定向运行中通过（见 scoped-tests.log）。
- 浏览器级：四个态（1440×900 默认、700×600 确认、700×600 完成、1440×900 完成）`recoveryCardCount = 0`、`emptyRecoveryVisible = false`。
  - 证据：`projects/ui-004/artifacts/UI-004-IMPL/preview/collab-wide.png`、`collab-confirm.png`、`collab-narrow-complete.png`、`collab-wide-complete.png`；数值见 `preview/collab-metrics.json`（assertions 5、14）与 `preview/metrics-summary.txt:6,15`。
- 首屏效果（缺陷描述的症状消失）：700×600 确认步 `layout.current` top=500.19、height=407.59（首屏内）；完成态 top=212.19、height=322.80（整块在 600px 视口内）。旧缺陷态下恢复卡把当前步骤挤出首屏。
- 恢复能力没有丢：真实待处理事项下卡片仍渲染，由 `test/role-binding-form.test.js:27`（created 候选经 failed/unknown 绑定）、`:106`（unknown ensure 的放弃入口）、`:118`、`:128`（uncertain bind 的放弃入口）、`:147`（blocked 动作解释）、`:182`（放弃后可显式查证原 id）覆盖，全部通过。

### 缺陷 2：完成页 / 第三步 / 只读查证入口缺组件级与浏览器级证据

- 组件级：`test/role-binding-form.test.js:207` 「completion page appears only for a fresh receipt matching the candidate」，覆盖三种不匹配——候选 `sessionId` 不符、回执 `sessionId` 不符、`bindingsFresh=false`（`:207-230`），断言不匹配时不出现完成页、匹配时出现。定向运行通过。
- 浏览器级（本次新增，此前空白）：
  - 第三步可达：绑定点「保存角色绑定」后 `activeStep` 变为 `"3\n查看完成回执"`，完成页卡片 h3 = 「绑定已核对」（assertions 16、17）。
  - 完成态两种视口：窄屏 618/618 无溢出（assertion 18）；宽屏仍双列 `234.656px 733.344px` 且 1030/1030 无溢出（assertion 19）。
  - 只读查证入口可达且不发送：完成页文案含「会话 · root-preview」「绑定版本 · 2」「打开此会话对话」「进入消息协作」及说明「真实会话在 DSH 对话中打开；此面板不代替会话发送消息。」（摘录见 `preview-evidence.md` 末节，截图 `preview/collab-narrow-complete.png`）。
  - 完成页出现时机受回执约束：`confirm` 态 `hasCompleteCard=false`，只有 bind 成功、inspect 返回 fresh revision=2 之后才 `true`（`preview/collab-metrics.json` metrics 逐态 `hasCompleteCard`）。
- 消息 pending/journal 与切区不发送：由 `test/session-collaboration-client.test.js` 覆盖（本次定向运行 69 项全通过）；浏览器侧 POST 序列 19 条中仅 1 条 `session-root-bind`，其余为 overview/workspace-status/snapshot/agents/p0-read/session-root-inspect/session-root-list/session-root-ensure 读操作，无任何消息发送（`preview/collab-metrics.json` → `posts`）。

## 三、design.md「验收标准」逐条对照

| # | 验收标准（design.md:66-72） | 命令/操作 | 实测结果 | 证据路径 |
|---|---|---|---|---|
| 1 | 三步聚焦呈现，首屏缩短，非当前普通表单控件不在 DOM、键盘不能聚焦不可见项 | 浏览器四态采样 `activeStep`、`stepButtons`、`hiddenFocusable` | 三态激活步依次为「1 选择角色与会话」「2 核对并确认绑定」「3 查看完成回执」；`hiddenFocusable=0`（四态均无不可见可聚焦元素） | `preview/collab-metrics.json`（assertions 6/12/17，metrics `hiddenFocusable`） |
| 2 | 宽/窄摘要布局清晰、无水平溢出，窄容器摘要可操作且不遮挡主表单 | `node scripts/ui-004-collab-preview.mjs` | 宽 1440×900：panel 1030/1030、doc 1440/1440、grid 双列 `234.656px 733.344px`、aside `display:block`；窄 700×600：panel 618/618、doc 700/700、aside `display:none`（0×0）、details `display:block` visible 且 `open=false` 可展开 | `preview/collab-wide.png`、`preview/collab-confirm.png`；assertions 1-4、8-11 |
| 3 | 完成/下一步只由经核对结果推进，不跳过 candidate、显式 ack、fresh revision 或绑定确认 | 定向组件测试 + 浏览器 | `test/role-binding-form.test.js:38`、`:207`（三种不匹配回执均不渲染完成页）、`:196` 通过；浏览器 `confirm` 态 `hasCompleteCard=false`，bind 后 fresh revision=2 才为 `true`；代码 `src/role-binding-form.js:158` | `scoped-tests.log`；`preview/collab-metrics.json` |
| 4 | service error、root/bind unknown、处理中、待模型修复、message pending/journal error 不随切分消失；查证/安全放弃在各 step 可达 | 定向组件测试 | `role-binding-form.test.js` 含 unknown ensure/bind 放弃与显式查证（`:106`、`:118`、`:128`、`:147`、`:182`）；`session-collaboration-client.test.js` 69 项（含 service redetection、pending/journal 独立性）全通过 | `scoped-tests.log`（85 pass / 0 fail） |
| 5 | 项目指挥仅当前工作区；总指挥全局唯一；候选与现任槽位/revision 显示服务快照来源 | 定向组件测试 | 本任务未改动该逻辑；`role-binding-form.test.js:11`（精确槽位键，不凭候选/现任版本猜测）、`:20`、`:27` 通过 | `scoped-tests.log` |
| 6 | bundle schema、API payload、operationId、安全回执不变；绑定确认前没有 bind POST | 浏览器请求计数 | 确认前 `session-root-bind` = **0**，点击「保存角色绑定」后 = **1**（共 19 条 POST，序列见 JSON）；确权前 payload 不变（fixture 原样回传字段，未改 API 形状） | `preview/collab-metrics.json`（assertions 7/15、`posts`） |
| 7 | 定向 helper/UI 测试 + 真实 bundle 宽/窄预览通过，记录屏高、溢出、DOM 可见/可聚焦、浏览器错误数 | 两条命令 | `node --test test/role-binding-form.test.js test/session-collaboration-client.test.js` → **tests 85 / pass 85 / fail 0**（duration_ms 1006.92）；预览 → **22/22 断言 PASS，failures=0**，`pageErrors=0`、`consoleErrors=0`、Failed responses=0；屏高 900/600 逐态记录 | `scoped-tests.log`、`collab-preview-run.log`、`preview/collab-metrics.json`、`preview/metrics-summary.txt` |

## 四、无回归证据

- 定向基线复跑：`cd plugin/dsh-agent-team && node scripts/build.mjs && node --test test/role-binding-form.test.js test/session-collaboration-client.test.js` → exit 0，85 pass / 0 fail（`scoped-tests.log` 末尾 ℹ 统计）。
- 与 HEAD 对比：`projects/ui-004/artifacts/UI-004-IMPL/baseline-vs-current.txt`（10 个 role-binding 相关测试文件）工作树与 HEAD 的 exit code 与 pass/fail 完全一致；其中 role-binding-form 16/0、session-collaboration-client 69/0（16+69=85，与本次定向运行吻合）。
- **存量失败**（HEAD 既有，非本任务范围，不计入通过与回归）：role-binding-presentation 3 项、ai-draft-client 22 项、dispatch-form-client 1 项，共 150 pass / 26 fail。本任务未声称全量 `test/*.test.js` 通过。

## 五、局限（供审核人判断）

1. 浏览器为**本机 Microsoft Edge 158.0.4370.45**（playwright-core 驱动）；`chromium-1255\chrome-win64\chrome.exe` 在本机缺失（轮询 180 秒未出现），因此未使用任务书原定的 chromium 1255。
2. `session-root-*` 写入面由脚本内的有状态夹具应答（真实 DSH 会话存储不在预览进程内）；其余 `/api/agent-team` 面走真实宿主处理函数。fixture 不等同于实际 DSH 宿主验收。
3. 未改 `ui-003-preview.mjs` 的其它部分，该脚本整体仍因无关并发文案漂移不可跑（identity/pill 文案、tools modal 顺序），不影响本任务结论。
