# UI-004-IMPL 浏览器取证（真实 bundle + 真实宿主处理函数）

## 浏览器与环境

- 浏览器：**本机 Microsoft Edge 158.0.4370.45**，由 playwright-core@1.65.1 驱动（`executablePath` 来自环境变量 `UI_PREVIEW_CHROMIUM=C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe`）。
- **chromium 1255 未下载**：`%LOCALAPPDATA%\ms-playwright` 下只有 `.links` 与 `__dirlock`，`chromium-1255\chrome-win64\chrome.exe` 不存在；轮询 180 秒（18 次 × 10 秒）后仍缺失，故改用本机 Edge 取证，未硬编其它浏览器路径。
- 渲染对象：`node scripts/build.mjs` 产出的真实 `plugin/dsh-agent-team/lib/client.js` 最终 bundle（React 18 UMD 挂载，非伪客户端）。
- 数据面：`/api/agent-team`（overview / workspace-status / snapshot / agents / p0-read）走**真实宿主处理函数**（fixture 内启动 `host.apply`，Python 3.12.14 为本机 DSH 自带 runtime）；仅 `session-root-*` 这类需要真实 DSH 会话存储的写入面在 `page.route('**/session-link')` 内以有状态夹具应答。因此下面的 POST 计数是客户端真实行为，不是脚本自报。

## 复现命令

```powershell
cd plugin\dsh-agent-team
node scripts/build.mjs
$env:UI_PREVIEW_CHROMIUM='C:\Program Files (x86)\Microsoft\Edge\Application\msedge.exe'
node scripts/ui-004-collab-preview.mjs ..\..\projects\ui-004\artifacts\UI-004-IMPL\preview
# exit 0，输出已落盘 projects/ui-004/artifacts/UI-004-IMPL/collab-preview-run.log
```

脚本：`plugin/dsh-agent-team/scripts/ui-004-collab-preview.mjs`（新脚本，见下节说明）。
指标机读文件：`projects/ui-004/artifacts/UI-004-IMPL/preview/collab-metrics.json`；可读摘要：`projects/ui-004/artifacts/UI-004-IMPL/preview/metrics-summary.txt`。

## 为什么不用 scripts/ui-003-preview.mjs 取证

原 `ui-003-preview.mjs` 因以下**与本任务无关的并发文案/顺序漂移**整体不可跑：其 identity 步骤等待 `.atw-modal .atw-pill` 文案「全局 · 总指挥」，而当前 `src/client.js:92` 的 `slotName` 已不再输出「全局 · 」前缀；且第 120 行 `click('操作指引')` 需要先打开 tools modal。该脚本同时覆盖 cockpit/看板/操作指引等无关面，本任务不修改它（仅保留此前一处 `executablePath` 环境变量覆盖）。

**原 ui-003 脚本因上述文案漂移与无关面依赖不适配本任务取证，改用新脚本 `scripts/ui-004-collab-preview.mjs`，断言语义未变**：仍对齐 `ui-003-preview.mjs:124-134` 的宽/窄容器几何断言，并按 review 要求补齐完成态（第三步）与请求计数。

## 断言 → 实测值 → 证据

全部 22 条断言 PASS（`failures=0`，脚本 exit 0）。截图与数值一一对应：

| # | 断言 | 实测值 | 证据 |
|---|---|---|---|
| 1 | 宽屏会话面板无横向溢出 | panel scrollWidth=1030 = clientWidth=1030 | `preview/collab-wide.png`、`preview/collab-metrics.json` |
| 2 | 宽屏文档无横向溢出 | document scrollWidth=1440 = clientWidth=1440 | 同上 |
| 3 | 宽屏摘要 + 当前步骤双列 | grid `columns = "234.656px 733.344px"`（共 982px，含 20px gap） | `preview/collab-wide.png` |
| 4 | 宽屏桌面摘要 aside 可见 | `display: block`，box 234.66×204 | 同上 |
| 5 | 默认态不渲染空恢复卡 | `emptyRecoveryVisible=false`、`recoveryCardCount=0` | `preview/collab-wide.png` |
| 6 | 默认态首步激活 | `activeStep = "1\n选择角色与会话"` | 同上 |
| 7 | 确认前无 bind POST | `session-root-bind` 计数 = **0** | `preview/collab-confirm.png`、metrics.json `posts` |
| 8 | 窄屏面板无横向溢出 | width=scrollWidth=clientWidth=618 | `preview/collab-confirm.png` |
| 9 | 窄屏文档无横向溢出 | document 700/700 | 同上 |
| 10 | 窄屏桌面摘要折叠 | `.atw-collab-summary-desktop` `display: none`，几何 0×0 | 同上 |
| 11 | 窄屏原生 details 摘要可用 | `display: block`、visible=true、`open=false`（原生折叠可展开） | 同上 |
| 12 | 窄屏进入确认步 | `activeStep = "2\n核对并确认绑定"` | 同上 |
| 13 | 候选行显示被核对的会话 | 面板含「候选根会话：root-preview」 | 同上 |
| 14 | 确认步同样无空恢复卡 | `recoveryCardCount=0` | 同上 |
| 15 | 确认后恰好 1 次 bind POST | `bindPosts=1`（19 条 POST 序列中仅 1 条 `session-root-bind`） | `preview/collab-narrow-complete.png`、metrics.json `posts` |
| 16 | 完成页出现「绑定已核对」 | `hasCompleteCard=true`（h3 文案「绑定已核对」） | `preview/collab-narrow-complete.png` |
| 17 | 第三步成为激活步 | `activeStep = "3\n查看完成回执"`（aria-current） | 同上 |
| 18 | 完成态窄屏无横向溢出 | 618/618 | 同上 |
| 19 | 完成态宽屏仍双列且无溢出 | `columns="234.656px 733.344px"`、panel 1030/1030 | `preview/collab-wide-complete.png` |
| 20 | 页面错误数 | `pageErrors = 0` | metrics.json |
| 21 | session-link 失败响应数 | `failedResponses = 0`（全程无 4xx/5xx） | metrics.json |
| 22 | 面板自身 console error | `consoleErrors = 0` | metrics.json |

## 四态几何/可见性原始数值（来自 collab-metrics.json）

```
wide           vp=1440x900 panel=1030/1030/1030 doc=1440/1440 cols="234.656px 733.344px" summary=block fold=none(false)  recovery=0 emptyRecovery=false active="1\n选择角色与会话" completeCard=false hiddenFocusable=0
confirm        vp=700x600  panel=618/618/618   doc=700/700   cols="570px"              summary=none  fold=block(true)  recovery=0 emptyRecovery=false active="2\n核对并确认绑定" completeCard=false hiddenFocusable=0 candidate=true
narrow-complete vp=700x600 panel=618/618/618   doc=700/700   cols="570px"              summary=none  fold=block(true)  recovery=0 emptyRecovery=false active="3\n查看完成回执" completeCard=true  hiddenFocusable=0
wide-complete  vp=1440x900 panel=1030/1030/1030 doc=1440/1440 cols="234.656px 733.344px" summary=block fold=none(false)  recovery=0 emptyRecovery=false active="3\n查看完成回执" completeCard=true  hiddenFocusable=0
```

- 屏高：宽屏 900、窄屏 600（`viewport` 字段逐态记录）。
- 可聚焦：`hiddenFocusable = 0`（四态均无「不可见但可聚焦」元素）。
- 首屏：确认步 `layout.current` top=500.19、高 407.59，落在 600px 视口内；完成态 top=212.19、高 322.80，整块在首屏内（此前缺陷态被「待处理操作与查证」卡片挤到首屏外）。

## 完成态面板文案摘录（narrow-complete，去换行）

```
绑定已核对 / 当前工作区 · agent-team · 项目指挥 / 会话 · root-preview / 绑定版本 · 2
打开此会话对话 ｜ 进入消息协作
真实会话在 DSH 对话中打开；此面板不代替会话发送消息。
```

即只读查证入口（会话 ID、绑定版本 2、打开会话）在完成页可达且不触发任何发送。
