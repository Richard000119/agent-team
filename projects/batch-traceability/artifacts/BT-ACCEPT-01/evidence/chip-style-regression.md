# 状态胶囊变黑的来龙去脉（2026-11-29）

## 用户看到的现象

控制台里「指挥官」等标签从彩色变成黑色实心文字，怀疑配色被改坏了。

## 事实链

1. `commanderChip` / `statusChip` 渲染的是 `<span class="atw-mini-badge atw-status-chip" data-state="ready|inactive|unknown">`。
2. CSS 里只有两条状态规则：`[data-state=ready]`（强调色）与 `[data-state=unknown]`（虚线灰）。**从来没有 `[data-state=inactive]` 规则**，`.atw-mini-badge` 也不设 `color`，所以 `inactive` 胶囊一直继承父级正文字色。
3. 0.7.0 之前，这些位置几乎都显示 `ready`（当时存在一条指向空壳会话的总指挥绑定），所以看起来是强调色；看不出 `inactive` 缺规则。
4. 0.7.0 按裁定「没有真实会话就按未设置处理」后，总指挥变成 `unbound`、六个工作区没有项目指挥，这些胶囊第一次大面积进入 `inactive`，于是集体显示为正文黑色。**不是配色被改，是一条缺失的规则被暴露出来。**
5. 0.7.1 修复：`.atw-status-chip{color:var(--atw-muted)}` 打底，补 `[data-state=inactive]{color:var(--atw-muted);border-color:var(--atw-line);background:color-mix(...)}`；全局指挥官未设置时文案改为「未设置」/「未设置：绑定会话不存在」。

## 现场取证

- 宿主已装 `0.7.1`（`GET /api/agent-team` → `version 0.7.1`），`verify-overall-guard.mjs` 8/8 PASS。
- 实际下发的 `lib/client.js` 内含三条规则：
  - `.atw-status-chip{color:var(--atw-muted)}`
  - `.atw-status-chip[data-state=ready]{…}`
  - `.atw-status-chip[data-state=inactive]{color:var(--atw-muted);…}`
- `--atw-muted: #725214`（暖棕灰），因此 `inactive` 胶囊不再是正文黑。
- 在页面 DOM 中执行 `document.documentElement.innerHTML.includes('atw-status-chip[data-state=inactive]')` → `true`。
- 回归护栏：`test/chip-state-style.test.js` 三个用例，断言三种状态规则都存在于源码与构建产物、基础规则给出中性色、未绑定走 `inactive`。

## 仍然要人决定的两件（与本条无关）

- 4 条 `org-*` 卡单没有 reconcile/abandon 入口。
- 6 个没有项目指挥的工作区要不要补绑（会真的创建会话）。
