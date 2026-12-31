# 未央演化插件功能说明

适用范围：`@dsm93721/dsh-weiyang@0.5.0`，DeepSeek Harness `0.4.0-rc.2`。

## 1. 交付面

| 组成 | 作用 |
|---|---|
| `weiyang-evolve` Host 行 | 注册 `weiyang_evolve`，自进化插件工坊 |
| `weiyang-epigenome` Host 行 | 注册 `weiyang_epigenome` 与 `[EPIGENOME]` 上下文，冻结基因型上的表观发育层 |
| `weiyang-model-gateway` Host 行 | 注册 `weiyang` LLM route 与只读 `weiyang_models` 工具 |
| `preset-weiyang` | 可选预设 `weiyang`（未央·演化）；同时是本 bundle 的默认预设 |
| `tool-weiyang-flow` | 预设作用域内的 lead 计划/目标/日程治理 |
| `lib/evolution/*` | blueprint 校验、确定性渲染、scaffold/evolve/verify |
| `lib/model/*` | 模型目录、能力筛选、适配器代理、模型工具 |
| `lib/genome.js` / `lib/epigenome.js` | 基因型校验；有界、脱敏表观状态与表型 |

本包不包含 `weiyang`、`weiyang_check`、`weiyang_gist`、`weiyang_taihe`、`weiyang_scar`、`weiyang-playbook` 或任何工程预设；工具与技能在 `@dsm93721/dsh-weiyang-engineering`，该包不注册 agent 预设，并从工程包 0.6.0 起提供默认作用于 `preset=weiyang` 的自动环境上下文行（0.7.0 起扩展为事件驱动反馈层，0.8.0 起使用面向模型的 key=value 与效用预算，0.9.0 起增加编码项目 discover/gate，0.10.0 起增加会话级免疫疤痕反射 `weiyang-immune`/`weiyang_scar`，0.11.0 起提供纯代谢 API，0.12.0 起增加 observe-only 的 `weiyang-metabolism` 行；该行不持久化、不处理压缩、不执行阻断）。

## 2. `weiyang_evolve`

### 2.1 操作

| op | args | 行为 |
|---|---|---|
| `map` | 无 | 查看 blueprint 字段、生成文件、限制与边界；只读 |
| `plan` | `{blueprint}` | 校验并 dry-run，返回计划目录/文件/哈希；不写文件 |
| `scaffold` | `{blueprint}` | 生成第 1 代到 `evolved/<id>-v<version>/`；目录存在则拒绝 |
| `evolve` | `{from,changes}` | 从已生成代读取 blueprint，生成新版本目录（默认 patch+1，`generation+1`）；旧代不变 |
| `verify` | `{path}` | 静态检查生成目录的文件、契约、工具注册、预设行与谱系；不执行生成代码 |

所有生成物固定在当前 workspace 的 `evolved/` 下。路径拒绝绝对路径、`..`、越出 `evolved/`、符号链接与非普通文件。写入先在 `.staging-*` 临时目录完成，再原子改名为目标目录；不覆盖已有代。`scaffold`/`evolve` 写入前检查物理上限：顶层目录 64、generation 32、总字节 32 MiB；超限返回 `WEIYANG_EVOLVE_BUDGET`，不自动删除旧代。`plan`/`map` 为只读，`scaffold`/`evolve` 为写操作。`verify` 为只读静态检查。

### 2.2 Blueprint

顶层字段（未知字段拒绝）：

- `id`（必填）：`^[a-z][a-z0-9-]{1,31}$`；保留 `weiyang`、`engineering`。
- `packageName`（可选）：小写 npm 包名；默认 `dsh-<id>`；不得与两个插件包重名。
- `name`（必填，≤80 字符）、`description`（必填，≤600 字符）、`version`（可选数值 `x.y.z`，默认 `0.1.0`）。
- `preset`（可选）：`{id,name,description,persona}`；`id` 默认同 `id`，保留 `weiyang`、`engineering`、`default`；`persona` 默认生成短 starter（≤12000 字符）。
- `runtime`（可选）：`{modelRoute,model,capabilities[],notes}`；默认 `weiyang/auto`、空能力；路由/模型须为 DSH 标识符风格；`capabilities` 最多 16 项、不重复；`notes` ≤2000 字符。
- `tools`（必填，1–8 项）：每项 `{name,description,parameters?,response?,text?}`。`name` 必须匹配 `^[a-z][a-z0-9_]{1,63}$` 且以 `<id 中 - 换 _>_` 开头，防止跨插件工具名冲突；`parameters` 为对象 JSON Schema；`response` 是静态 JSON（≤32768 字节）；`text` ≤4000 字符。

`evolve` 的 `changes` 只允许 `version/name/description/preset/runtime/tools`。`id`、`packageName`、`preset.id` 不可变；`version` 必须大于上一代；省略则 patch+1；`tools` 若提供则整组替换；`preset`/`runtime` 是合并。`from` 必须指向 `evolved/` 下已生成的插件目录，且 `blueprint.json` 与 `evolution.json` 必须一致。

blueprint 中不得包含凭据/密钥形态（私钥头、常见 API key、Bearer、密码赋值、带口令 URL 等）；拒绝时不回显原文。

### 2.3 生成文件与运行时契约

每个生成包包含：

```text
package.json
cordis.patch.yml
lib/index.js
lib/runtime.js
runtime.json
blueprint.json
evolution.json
locale/zh.json
locale/en.json
README.md
docs/DETAIL.md
test/smoke.mjs
```

- `package.json`：声明 `dsh.bundle.patch`、继承父包 `engines`、`weiyang` 标记；
- `cordis.patch.yml`：插入 `<id>-plugin` Host 行与 `preset-<preset.id>` 预设行；预设包含 persona、原生终端/文件/搜索/网页/计划/压缩工具；**不设置默认预设、不包含工程/演化父工具**；
- `lib/index.js`：注册 blueprint 声明的工具，starter handler 返回 `{ok, tool, text, response, input, runtime}`；该包可独立加载；
- `runtime.json` / `lib/runtime.js`：底层运作契约，声明 `modelRoute`、`model`、`capabilities`、`notes`、`preset`、`tools`；
- `blueprint.json`：规范化后的这一代输入；
- `evolution.json`：`generation`、`origin`、`previous`、`blueprintHash`；
- `test/smoke.mjs`：验证包内 runtime 与工具注册的 starter 测试。

`generation=1` 的 `origin` 是本插件包/版本，`previous=null`；之后每代的 `previous` 记录上一代包名、版本、generation 与哈希。`verify` 核对文件、JSON、包版本、预设/工具行、runtime 一致性、哈希与基本谱系；它只读取文件，不导入生成代码。

## 3. 模型网关

`weiyang-model-gateway` 的 route、target、能力筛选、前置降级与只读诊断见 [MODEL-ACCESS.md](MODEL-ACCESS.md)。关键点：

- 默认路由 `weiyang`、别名 `auto`（`deepseek-flash` 主用，`deepseek-v4-pro` 前置失败 fallback）；
- 只有可见输出之前失败才切换；有内容输出后不切换；
- `weiyang_models{op:"list"|"check"}` 不联网，不证明能力；
- 不修改 DSH 会话日志，不重写供应商 wire protocol，不存凭据。

## 4. 发育 / 表观遗传层

`weiyang-epigenome` 行注册 `weiyang_epigenome`（Host 行，所有预设可见）和默认仅对 `preset=weiyang` 生效的 `weiyang:epigenome` 上下文。状态在 workspace 的 `.weiyang/epigenome/state.json`；基因型由 `genome.json` 校验。

- `observe` 记录脱敏观测，`propose` 提出 `focus/procedure/policy` 标记；`promote` 需要非空 observation 证据，`germline` 需要 `userApproved:true`；
- `retire`、`prune`、单步 `rollback`、`status`、`phenotype`、`map`；somatic 标记默认 24 小时 TTL 并受 `maxTtlSeconds` 约束；
- 上有界：24 标记、32 观测、256 KiB 状态；观测满时丢弃最旧并计数；路径不安全、状态损坏、基因型不符 fail-closed；
- 写入前脱敏密钥/令牌/凭据 URL/邮箱/本机路径等；不保存原始长对话；标记只是文本，不执行代码、不改 DSH 权限、不自动安装/重载或修改包源码；subagent 仅可读；
- 用户可删除状态、卸载并删除插件代码；完整协议见 [EPIGENOME.md](EPIGENOME.md)。

## 5. 预设：未央·演化

`preset-weiyang`（id `weiyang`，order 7）组合：

- 演化人格与原生终端/文件/搜索/网页/子代理/计划/目标/日程/待办/技能工具；
- `tool-weiyang-flow`（预设作用域）：lead 计划、目标、日程治理；用户保留最终否决；
- `weiyang_evolve`、`weiyang_epigenome`、`weiyang_models` 由 Host 行注册；
- 不包含工程工具、太和兼容、`weiyang-playbook`。

本 bundle 设置默认预设 `weiyang`；工程插件不注册预设，也不设置默认值。用户显式保存的默认预设/模型优先。

## 6. 与工程插件的分工

| 包 | Host 行 | 工具 | 预设 |
|---|---|---|---|
| 本包 | `weiyang-evolve`、`weiyang-epigenome`、`weiyang-model-gateway` | `weiyang_evolve`、`weiyang_epigenome`、`weiyang_models` | `weiyang` |
| 工程包 | `tool-weiyang`、`tool-weiyang-taihe`、`tool-weiyang-pnp`、`weiyang-env-context`、`weiyang-metabolism`、`weiyang-immune` | `weiyang`、`weiyang_check`、`weiyang_gist`、`weiyang_method`、`weiyang_verify`、`weiyang_taihe`、`pnp_lab`、`pnp_lfp`、`pnp_circuit`、`weiyang_scar` | 无（不注册预设；`weiyang-env-context`、`weiyang-metabolism` 与 `weiyang-immune` 默认仅对 `weiyang` 预设生效） |

两侧行 id 与工具名不重合，工程包不注册预设。`test/split-check.mjs` 在兄弟目录存在时读取两份 patch 并核对；单独安装本包时该项 SKIP。

## 7. 边界

生成、verify、模型目录/检查与预设都是代码/配置能力；不是独立验证、真实安装结果或效果证明。生成包需要实现领域逻辑、运行实际测试，并由用户通过 DSH 安装/重载。没有自动后台演化、自动发布、自动切模型或跨进程版本迁移。表观层不能新增代码能力，也不自改源码；它就是冻结基因型上的有界、可回滚状态层。
