# 未央模型接入层

适用范围：`@dsm93721/dsh-weiyang@0.4.0`，DeepSeek Harness `0.4.0-rc.2`。

## 1. 定位

未央演化插件把 **DSH 之上的一层模型接入控制面** 作为其运行时底座之一，与自进化插件工坊（`weiyang_evolve`）和演化预设（`preset-weiyang`）并列：

```text
Agent / preset / tools
        │
        ▼
   ctx.llm（provider = weiyang, model = 别名）
        │  未央模型网关适配器
        │  1. 读别名与 target 配置
        │  2. 解析上游本地元数据与声明能力
        │  3. 按请求要求选择/排序 target
        │  4. 在可见输出前按 fallbackOn 切换
        ▼
   ctx.llm（上游 provider/model）
        │  DSH 自带 dsh-llm / pi-ai / DeepSeek 适配器
        ▼
   供应商 wire protocol
```

它解决的是“**接一个新模型时，哪些东西可以只改配置、哪些能力必须由上层统一处理**”：

- 用声明式 `models[].targets[]` 把上游 DSH 路由组合成稳定的模型别名；
- 按 tools、vision、reasoning、minContext 等条件筛选 target；
- 在模型输出任何可见内容之前，按错误码在前置 target 之间降级；
- 提供只读的 `weiyang_models` 工具查看目录、可用性和静态诊断；
- 让 agent 预设不再假设某个具体模型，只需要面对 DSH 的模型选择与工具契约。

**不负责**：供应商 HTTP/SSE wire 协议、凭据存储、工具执行、权限、会话日志、上下文压缩、流式 UI、模型能力实测。这些由 DSH 自带服务承担；本包的 `lib/` 不导入任何第三方运行时包。

## 2. 为什么不重写供应商适配器

基于本机 DSH `0.4.0-rc.2` 的实际接口：

- `ctx.llm` 已经提供 provider-neutral 的消息、内容块、流式 chunk、工具调用、replay、usage 与错误码协议；
- `dsh-llm-pi-ai` 等适配器已经支持 OpenAI 兼容网关、Anthropic、Gemini、自托管 Chat Completions 等协议，并按 profile 解析凭据；
- agent loop、compaction、token meter、工具过滤与 session 重建都依赖这套标准请求。

因此，再写一套供应商 wire adapter 只会制造分叉。未央的增量在 **适配器之上**：把多个上游路由组合为稳定别名，做能力门控和失败切换；真正的新协议仍应实现为 DSH `LlmAdapter`（或使用 pi-ai 的配置路由），再把 `provider`/`model` 加进本网关的 target。

## 3. 配置契约

Host 行 id 为 `weiyang-model-gateway`，默认配置在 `cordis.patch.yml`：

```yaml
- id: weiyang-model-gateway
  name: './lib/model-gateway.js'
  config:
    route: weiyang
    providerName: 未央模型网关
    models:
      - id: auto
        name: 未央自动
        requires:
          tools: true
        targets:
          - provider: deepseek-official
            model: deepseek-flash
            tools: true
          - provider: deepseek-official
            model: deepseek-v4-pro
            tools: true
```

### 顶层

| 字段 | 默认 | 说明 |
|---|---|---|
| `route` | `weiyang` | 注册到 `ctx.llm` 的 provider route；不能与任何 target 的 `provider` 相同 |
| `providerName` | `未央模型网关` | 模型选择器里的 provider 显示名 |
| `models` | `[]` | 模型别名数组；没有别名时路由仍注册，但模型选择器为空 |

### 模型别名

| 字段 | 说明 |
|---|---|
| `id` | 模型 id，也是 `GenerateOptions.model`；全局唯一 |
| `name` | 显示名，缺省为 `id` |
| `description` | 可选说明 |
| `enabled` | 默认 `true`；禁用后不暴露给选择器，但保留配置 |
| `targets` | 至少一个，按优先级排列；每个 target 由 `provider`+`model` 指定上游 DSH 路由 |
| `requires` | `{tools, vision, reasoning, minContext}`；全部是硬约束，默认不要求 |
| `fallbackOn` | 允许降级的失败码数组；省略时使用默认值（见 §5） |

### 上游 target

| 字段 | 默认 | 说明 |
|---|---|---|
| `provider` / `model` | 必填 | 已注册上游 DSH provider 与模型 id；网关不复制其 wire 代码 |
| `enabled` | `true` | 禁用单个 target |
| `tools` | `true` | **配置声明**的 tool-calling 能力；DSH 的模型元数据没有统一 tools 字段，因此必须声明。`tools:false` 的 target 不会被带工具的请求选中 |
| `vision` | 取上游 `inputModalities` | 显式布尔值优先；未给出时按上游元数据推导 |
| `reasoningEfforts` | 取上游 `reasoning.efforts` | 显式字符串数组优先；空数组表示不支持显式推理级别 |
| `contextWindow` | 取上游 `context.contextWindow` | 正整数覆盖值 |

配置只允许出现上述字段。未知键、空 target、重复别名/target、`provider` 指向网关自身、非法 `minContext` 等都会在插件激活时抛错，不会悄悄忽略。

## 4. 路由与元数据语义

### 4.1 请求进入网关时

1. `ctx.llm` 先按 provider `weiyang` 选择本适配器；
2. 适配器对本别名的每个启用 target 检查：上游 provider 是否已注册、`ctx.llm.resolveModelInfo` 是否可读取本地元数据；
3. 生成候选列表（不发起模型请求）：
   - 请求带 `tools` 或 `toolHistory` 时，只保留 `tools === true` 且别名 `requires.tools` 满足的 target；
   - `requires.vision: true` 时只保留视觉 target；否则图像请求稳定地把视觉 target 排在前面，仍允许退化到文本 target（上游 DSH 会把图像投影为占位文本）；
   - 显式 `reasoningEffort` 必须在 target 的推理级别中；
   - `requires.minContext` 要求 target 的上下文窗口达到阈值；
   - 上游 provider 未注册或元数据解析失败时跳过，并记录诊断。
4. 候选为空时立即返回一个终态错误，不调用任何上游：
   - `UNSUPPORTED_REASONING_EFFORT`：请求带显式 effort；
   - `NO_CAPABLE_MODEL`：有可用 target，但都不满足 tools/vision/reasoning/context 条件；
   - `NO_ADAPTER`：没有任何可用 target；
   - `UNKNOWN_MODEL`：模型别名未配置或已禁用。

### 4.2 别名元数据如何返回给 DSH

`resolveModel` 采用**保守合并**：

- `inputModalities`：可用 target 的并集（至少 `text`；任一 target 支持图像则包含 `image`），这样 DSH 不会在进入网关前丢掉图像；具体 target 若是文本模型，由上游 DSH 再投影；
- `context.contextWindow`：所有可用 target 的**最小值**；有 target 缺失上下文元数据时省略，避免虚报容量；
- `defaultMaxTokens`：所有可用 target 都有值时取最小值，否则省略；
- `reasoning.efforts`：所有可用 target 的交集；`defaultEffort` 只在交集内保留；
- `systemPromptUpdate` / `toolUpdate`：只有所有可用 target 都支持时才暴露；`toolUpdate` 必要时降为 `addition-only`，避免把历史 tool-update 块发给不支持的 fallback。

这些值是 DSH 做上下文投影与输出上限的依据，不代表模型真实能力已被验证。

## 5. 降级语义

### 5.1 只在可见输出前切换

网关先把上游的 `block-start`/`usage` 等非内容块暂存，直到看到第一个内容块（`text-delta`、`reasoning-delta`、`tool-call-delta`、`block-end` 或未知内容类型）。此时：

- 如果内容出现前上游以错误结束，且错误码在 `fallbackOn` 中、还没有输出内容，网关丢弃暂存块并尝试下一个 target；
- 一旦已经向 DSH 输出了任何内容，后续错误只能作为**一个**终态 `finish` 返回，绝不切换到另一个 target，避免重复文本或重复工具调用；
- `aborted` 或请求 `signal` 已取消时不降级。

默认 `fallbackOn`：

`RATE_LIMIT`、`SERVER`、`TIMEOUT`、`TRANSPORT`、`STREAM_CLOSED`、`EMPTY_RESPONSE`、`MALFORMED_RESPONSE`、`QUOTA`、`ACCOUNT_QUOTA`、`MISSING_CREDENTIAL`、`UNKNOWN_MODEL`、`NO_ADAPTER`、`MODEL_UNSUPPORTED`、`CONTEXT_WINDOW_EXCEEDED`。

`AUTH`、`INVALID_REQUEST`、`INVALID_CREDENTIAL`、`UNSUPPORTED_CONTENT` 等默认不切换；用户可在别名的 `fallbackOn` 中显式加入或移除错误码。上游自定义失败码也可以写入，是否切换由用户决定。

### 5.2 重试分层

- 网关内部降级只发生在**一次上游模型调用失败**时；它不修改 DSH 的 session 事件，也不代替 DSH 重试。
- 网关把最终成功或最终失败的 `finish` 返给 DSH；DSH 自己的 `dsh-llm-retry` 仍可在外层按 provider retry policy 重试整个请求。两层叠加可能重复尝试，属于部署策略；配置时应明确。
- 失败尝试不生成新的 session 事件。模型可见输入与 DSH 外层请求一致，但内部换过哪些 target 只体现在最终错误文本或 `weiyang_models` 日志/诊断中；不会凭空写入自造事件类型。

## 6. 诊断工具 `weiyang_models`

只读，不发起模型请求，不写台账。

```text
weiyang_models{op:"list"}                       # 所有别名与 target 的本地可用性
weiyang_models{op:"list", args:{model:"auto"}}  # 指定别名
weiyang_models{op:"check"}                      # 静态核对
```

`list` 返回每个 target 的：

- 上游 `provider/model`、是否已注册且 `resolveModelInfo` 成功；
- `tools` 声明、从上游元数据或覆盖值得到的 vision/context/reasoning；
- 诊断文本（已做凭据形态遮蔽）。

`check` 额外返回 `errors` / `warnings`，并明确 `network:false, verified:false`。能查出的问题包括：没有任何模型别名、别名没有可用 target、`requires` 无法被任何可用 target 满足。不能查出的问题包括：配置声明 tools 但模型实际不会调用工具、上游 adapter 元数据错误、凭据是否有效。`check` 通过不等于模型真实可用。

## 7. 接入一个新模型

### 第一步：在 DSH 上游提供服务

如果协议已由 DSH / pi-ai 支持，优先使用现有 provider 配置，例如：

```yaml
- insert:
    - id: llm-pi-ai-team-gateway
      name: '@deepseek-ai/dsh-llm-pi-ai/provider'
      config:
        provider: team-gateway
        displayName: Team Gateway
        apiKeyEnv: TEAM_GATEWAY_API_KEY   # 凭据引用，不是明文密钥
        api: openai-completions
        baseURL: https://gateway.example.com/v1
        models:
          - id: team-large
            contextWindow: 262144
```

若是全新的 wire protocol，则实现一个标准 DSH `LlmAdapter` Host 插件（不属于本包）；它只负责供应商 wire 语义，并注册自己的 provider route。

### 第二步：把上游加入网关

通过 profile/bundle patch 覆盖 `weiyang-model-gateway` 行。覆盖会替换完整 config；请保留 `auto` 等已有模型，或按自己的需要重新声明：

```yaml
- id: weiyang-model-gateway
  name: '@dsm93721/dsh-weiyang/model-gateway'
  config:
    route: weiyang
    providerName: 未央模型网关
    models:
      - id: auto
        name: 未央自动
        requires:
          tools: true
        targets:
          - provider: deepseek-official
            model: deepseek-flash
            tools: true
          - provider: team-gateway
            model: team-large
            tools: true
            vision: false
```

重新加载 bundle 后，`weiyang_models{op:"check"}` 与 `weiyang_models{op:"list"}` 应显示新 target；在模型选择器中选 provider **未央模型网关** 的 **未央自动** 即可。**不需要修改 agent 预设、工具 schema 或研究提示词。**

### 第三步：验证边界

- 真实工具调用、真实图像输入、真实推理级别需在该 target 上实际测试；
- 需要 provider 原生 replay/缓存时，优先直接选上游 DSH 路由，见 §8；
- 不要在 `models` 中放 API key、token、headers 或 base URL；这些属于上游 provider 配置与凭据服务。

## 8. 已知限制

1. **代理会断开供应商原生 replay。** DSH 只把 replay state 交给拥有历史 assistant message 同一适配器的路由；经 `weiyang → 上游` 两层后，上游适配器不是历史来源适配器，原生 replay metadata 会被 DSH 剥离。依赖 Anthropic signed thinking 或 provider response id 的场景，直接使用上游 DSH 路由。
2. **降级是“单次尝试内、可见输出前”的，不是事务性重放。** 一旦上游已输出内容，网关不会切换；已经发生的隐藏失败尝试不会写入 session log。
3. **capability 是声明 + 上游元数据。** `tools` 没有统一的 DSH 模型元数据，必须用户声明；vision/reasoning/context 可能来自上游 adapter，也可能错误或缺失。`weiyang_models{op:"check"}` 只做静态检查。
4. **图像预算与价格不精确。** 网关不覆盖 `imageRequestPricing`（返回 `undefined`），token meter 只能使用中性估计；图片缩放/预算最终由上游适配器执行。
5. **不做成本/延迟优化。** 选择顺序按配置；不按价格、延迟、成功率自动打分，也不根据历史调用统计学习权重。
6. **不做文本模型工具桥接。** `tools:false` 的 target 不会被带工具的请求选中，不会把工具调用“翻译”成纯文本协议；这是为了避免把不支持的模型伪装成支持。
7. **没有自动发现/自动注册。** 新 provider 的接入需要用户改配置；`weiyang_models` 不会替用户探测或写入配置。
8. **不是新的模型运行时。** 上下文压缩、权限、工具执行、会话恢复、凭据、重试、UI 均由 DSH 与其插件提供；本包只在这一层之上做目录、路由和前置降级。
9. **单进程、单租户假设。** 网关目录随插件进程加载；配置修改通过 DSH 正常重载生效；不做跨进程动态配置广播。
10. **没有行为效果证据。** 尚未对新模型接入耗时、错误率、成本或用户体验做对照；测试证明的是配置校验、路由和流式降级的代码路径。

## 9. 验证

`npm` 不在本机验证路径中；使用 DSH Electron Node：

```sh
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" --test \
  test/model-gateway.test.mjs test/engine.test.mjs test/check.test.mjs test/tools.test.mjs test/concurrency.test.mjs \
  test/taihe/engine.test.mjs test/taihe/verify.test.mjs test/taihe/tools.test.mjs test/taihe/gist.test.mjs test/taihe/flow.test.mjs
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" test/registration-smoke.mjs
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" test/taihe/registration-smoke.mjs
ELECTRON_RUN_AS_NODE=1 "$DSH_NODE_EXECUTABLE" test/preset-check.mjs
```

测试覆盖：配置拒绝、能力推导、别名元数据交集、tools/vision/reasoning/context 筛选、图像优先排序、前置失败降级、输出后不降级、全部 target 失败汇总、无候选/未知别名/取消、插件注册与幂等清理。`test/model-gateway.test.mjs` 使用假上游，不联网、不消耗模型调用。
