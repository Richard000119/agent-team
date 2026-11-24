# 阶段三 · 宿主模型路由实测与决策记录

- 记录时间：2026-11-24
- 记录人：Captain（主 DSH 会话）
- 背景：阶段三启动前核实「整体迁移到 localhost/MiniMax-M3」与「暂不加 gpt-6.1-sol」两条用户决定的实际落地情况

---

## 一、决策原文与实际落地

| 决策 | 用户原话 | 实际落地 |
| --- | --- | --- |
| 路由迁移 | 「整体迁移到 localhost/MiniMax-M3」 | **部分落地**：2 名成员在 MiniMax-M3，2 名成员在 gpt-6.1-sol |
| 白名单 | 「暂时不加，后续处理」 | **未改动白名单**、未重启宿主 ✅ 目的已达 |

### 成员实际路由

| 成员 | 角色 | 实际路由 | 说明 |
| --- | --- | --- | --- |
| `eng-architect` | 工程契约 | `gpt/gpt-6.1-sol` | 显式指定被拒后回落默认 |
| `eng-dev` | 工程执行 | `localhost/MiniMax-M3` | 显式指定生效 |
| `qa-tester-m3` | 测试执行 | `localhost/MiniMax-M3` | 显式指定生效 |
| `qa-reviewer-m3` | 独立复审 | `gpt/gpt-6.1-sol` | 显式指定被拒后回落默认 |

---

## 二、为什么「显式指定 gpt-6.1-sol」会失效

`%APPDATA%\dsh-desktop\harness\profiles\web\cordis.patch.yml`

```
L1015  - id: subagent-model-selection-settings
L1019      allowedModels:
L1020        - provider: localhost
L1021          model: MiniMax-M3
L1022        - provider: qwen-token-plan-cn
L1023          model: deepseek-v4.1-flash
```

`gpt/gpt-6.1-sol` **不在** `allowedModels` 内 → 显式指定被拒 → 宿主回落到 `agent-default-model`：

```
L887  - id: agent-default-model
L888      provider: gpt
L889      model: gpt-6.1-sol
```

**即：成员不显式指定模型时，本来就跑在 gpt-6.1-sol 上。** 白名单没有阻止它被使用，只是阻止了「显式挑选它」。

---

## 三、三条路由实测（各发 1 token 的最小调用，非付费探针）

| 路由 | 状态 | 响应 |
| --- | --- | --- |
| `localhost/MiniMax-M3` | **200** | 正常返回 `pong` |
| `gpt/gpt-6.1-sol` | **200** | 正常返回 |
| `qwen-token-plan-cn/deepseek-v4.1-flash` | **503** | `group_daily_usage_authorization_unavailable` |

### qwen 路由故障性质已改变

- 阶段二时期：`401 {"code":"invalid_api_key"}`
- 本次实测：**503 `group_daily_usage_authorization_unavailable`**（「组日用量授权服务暂时不可用」）

密钥本身完好（`sk-sp-` 前缀，长度 115，与其它密钥指纹不同）。**故障在上游配额授权服务，属可恢复型**，与 401 的永久性失效性质不同。若该服务恢复，原计划的「reviewer 用 deepseek-v4.1-flash」即可启用。

---

## 四、密钥存放位置（不得打印原值）

不在进程环境变量中。位于：

```
%APPDATA%\dsh-desktop\harness\.credentials.yaml  → refs 段
```

五个键均非空且格式合法：`MINIMAX_CN_API_KEY` / `DEEPSEEK_API_KEY` / `LOCALHOST_API_KEY` / `GPT_API_KEY` / `QWEN_TOKEN_PLAN_CN_API_KEY`。

---

## 五、最终决策：方案 A（用户 2026-11-24 确认）

**接受当前分工，不做任何配置改动：**

| 工作类型 | 路由 | 理由 |
| --- | --- | --- |
| 契约设计、独立复审 | `gpt/gpt-6.1-sol` | 判断力密集，模型更强且已验证可用 |
| 工程执行、测试执行 | `localhost/MiniMax-M3` | 迭代密集，需要更快响应 |

**该决策不产生任何配置副作用**：白名单未改、宿主未重启、未安装、未构建。

---

## 六、必须如实登记的覆盖范围限制

> **阶段三的全部执行与评审，实际运行在 `gpt-6.1-sol` 与 `MiniMax-M3` 两个模型上。**
>
> 若最终目标是在 `gpt-6.1-sol` 之外的模型上验证交付，**阶段三的执行验证需要在目标模型上重跑一次**。此限制须写入阶段三最终报告，不得省略。

---

## 七、附带查明的宿主状态（影响阶段三范围）

| 项 | 实测 | 影响 |
| --- | --- | --- |
| 实装插件版本 | **0.5.6**（`%APPDATA%\...\web\node_modules\dsh-agent-team`） | 真实宿主**不含**阶段二模块 |
| 实装 `src/` 模块 | attention / bridge.py / client / command-outcome / core / evidence-index / index / management / manager-store / model-dispatch-* / observe / overview / p0-* | 无 relation-store / legacy-adapters / project-identity |
| 工作区源码版本 | **0.5.7** | 阶段二模块只存在于工作区 |
| `/api/agent-team` | 路由**存在**（实装 0.5.6 `src/index.js:236`） | — |
| 实装 `/api/agent-team/model-dispatch` | 路由**存在**（`src/index.js:208`） | — |
| 未带凭据访问 | **401**（不是 404） | 宿主 owner 门禁，**无可用只读快照**；记为 `HOST_AUTH_REQUIRED` |

### 由此确定的阶段三验收边界

1. 阶段三**不得**接线 `src/index.js` —— 实装宿主是 0.5.6，接了也不生效；且 `src/index.js` 等 6 个文件属另一会话在途改动。
2. 阶段三的「宿主能力」一律指**源码工作区（0.5.7）**的能力，不是运行中的 0.5.6 宿主。
3. 本阶段「走通真实闭环」= **源码层走通数据流与状态机 + 接口层测试替身**，逐条标注「**未在真实宿主验收**」（沿用阶段二 T2-07 / T2-12 的诚实标注法）。
4. **不发送真实模型调用**（符合桌面方案 §八「真实模型调用及执行验证应事先明确范围，不发送无意义的付费探针」）。
5. 真实模型调用与真实宿主验收留待阶段三的**接线批次**，前提：① 宿主门禁/凭据可用；② 决定是否安装 0.5.7（用户当前决定为「不装，只记录」）。
