# 未央元神

> **DeepSeek Harness 的自进化插件工坊。**  
> 用一个 blueprint 生成新的 DSH 插件、agent 预设和底层运行时契约，并按代演化；在冻结的基因型上用有界、脱敏、可回滚的表观层发育；同时提供声明式模型网关与只读模型目录工具。

版本：**0.5.0**（MIT）。面向 DeepSeek Harness（DSH）**0.4.0-rc.2**。运行时零第三方依赖。

这是两个独立插件中的**演化插件**。另一个是 `@dsm93721/dsh-weiyang-engineering`（未央识神 0.19.0：自动化优先工程插件，保留 `weiyang_check` 计算器、`weiyang_watch` 视觉记忆与 `weiyang_scar`，并提供自动环境/代谢/免疫层；不注册 agent 预设）。两个包可以同时安装：Host 行 id 与工具名不重合；本包不包含 `weiyang_check` / `weiyang_watch` / `weiyang_scar` 工具或工程预设。

## 1. 两个插件如何分工

| 包 | 行 id | 工具 | 预设 | 方法/重心 |
|---|---|---|---|---|
| `@dsm93721/dsh-weiyang`（本包） | `weiyang-evolve`、`weiyang-epigenome`、`weiyang-model-gateway`、`preset-weiyang` | `weiyang_evolve`、`weiyang_epigenome`、`weiyang_models` | `weiyang`（未央·演化） | 生成/演化新插件与运行时契约；冻结基因型上的发育/表观遗传层；声明式模型接入 |
| `@dsm93721/dsh-weiyang-engineering` | `tool-weiyang`、`weiyang-env-context`、`weiyang-metabolism`、`weiyang-immune` | `weiyang_check`、`weiyang_watch`、`weiyang_scar` | 无（不注册预设；`weiyang-env-context`、`weiyang-metabolism` 与 `weiyang-immune` 默认仅对 `weiyang` 预设生效） | 确定性计算器、短期视觉记忆与智能补帧、事件驱动自动环境反馈、observe-only 代谢观测、会话级免疫疤痕反射 |

本包会把 bundle 默认预设设为 `weiyang`；工程插件不注册预设，也不修改默认预设/模型。工程包 `0.6.0` 起，`weiyang-env-context` 默认在 `preset=weiyang` 下自动注入受限环境快照（预设、当前路由、轮次、上下文压力与累计用量桶）；`0.7.0` 起按需附加状态与事件反馈；`0.8.0` 起改用面向模型的 `key=value` 语法并按效用优先级分配预算；`0.10.0` 起增加会话级免疫疤痕反射 `weiyang-immune` 与 `weiyang_scar`；`0.11.0` 起有纯 `./metabolism` API；`0.12.0` 起新增 observe-only 的 `weiyang-metabolism` Host 行（首条建立基线，仅随新累计用量更新，不持久化、不处理压缩、不阻断）；`0.17.0` 起后台网络采样把单行 `net=` 提示注入 `weiyang:env`；`0.18.0` 起新增 `weiyang_watch` 短期视觉记忆，默认智能补帧只在图片已从当前请求消失时自动注入最近 1–2 帧；`0.19.0` 起裁剪为 4 条 Host 行/3 个工具（`weiyang_check`、`weiyang_watch`、`weiyang_scar`），移除台账、验证计划、太和领域记录、P/NP 实验台、gist 与独立网络探测工具。本包 `0.5.0` 的 `weiyang-epigenome` 是独立的开发/表观层，只写 workspace 的 `.weiyang/epigenome/`；它不改变预设、默认模型或网关路由。完整的分行核对见 `test/split-check.mjs`。

## 2. 自进化模式（主路径）

模式只有四步：**blueprint → scaffold → verify → evolve**。

1. **blueprint**：一代插件的唯一输入。描述 Host 插件（id、包名、工具）、agent 预设（persona）和运行时契约（建议模型路由、模型和能力标签）。
2. **scaffold**：把 blueprint 渲染成完整可安装包，写到当前 workspace 的 `evolved/<id>-v<version>/`。包含 `package.json`、`cordis.patch.yml`、`lib/index.js`、`lib/runtime.js`、`runtime.json`、`blueprint.json`、`evolution.json`、locale、README、`docs/DETAIL.md` 和 `test/smoke.mjs`。
3. **verify**：静态核对文件、契约、工具注册、预设行与演化谱系；不导入或执行生成代码，不代表安装成功或模型效果。
4. **evolve**：读取上一代的 `blueprint.json` 与 `evolution.json`，应用 `changes`，写入新的 `evolved/<id>-v<version>/`，记录 `generation+1` 与父代；旧目录保持不变。

工具调用：

```text
weiyang_evolve{op:"map"}
weiyang_evolve{op:"plan",args:{blueprint:{...}}}
weiyang_evolve{op:"scaffold",args:{blueprint:{...}}}
weiyang_evolve{op:"verify",args:{path:"evolved/atlas-v0.1.0"}}
weiyang_evolve{op:"evolve",args:{from:"evolved/atlas-v0.1.0",changes:{description:"...", tools:[...]}}}
```

默认 blueprint（最小形态）：

```json
{
  "id": "atlas",
  "name": "Atlas",
  "description": "An example evolved plugin.",
  "tools": [
    { "name": "atlas_status", "description": "Return the starter status.", "response": { "stage": "starter" } }
  ]
}
```

`packageName` 默认 `dsh-<id>`；`version` 默认 `0.1.0`；`preset.id` 默认同 `id`；`runtime` 默认 `{ "modelRoute": "weiyang", "model": "auto" }`。完整字段、限制与被保留 id 见 `weiyang_evolve{op:"map"}` 与 [docs/FEATURES.md](docs/FEATURES.md)。

**生成的是可运行 starter 脚手架**：工具 handler 默认返回声明的静态 response、输入与 runtime；领域逻辑需要在生成包中实现后再演化。生成器不覆盖已有代、不自动安装/重载、不改变 profile 默认预设或模型，也不接受凭据形态输入。`evolved/` 受物理上限约束：顶层目录最多 64 个、单个谱系最多 32 代、总字节最多 32 MiB；超限时拒绝写入并请用户清理，不会自动删除旧代。

## 3. 模型网关（运行时底座）

`weiyang-model-gateway` 在 DSH 现有 `ctx.llm`/pi-ai 适配器之上注册 `weiyang` route 和别名 `auto`：

- 主 target `deepseek-official/deepseek-flash`；失败时按 `fallbackOn` 切到 `deepseek-v4-pro`；
- 带工具的请求筛选 `tools:true` 的 target；图像请求优先视觉 target；`requires` 为硬约束；
- **只在可见输出前切换**；一旦输出文本、推理或工具调用内容，后续失败直接作为终态错误返回；
- `weiyang_models{op:"list"|"check"}` 只读查看别名、target、本地可用性与静态诊断，不联网、不验证真实能力。

生成包的 `runtime.json` 声明建议路由与模型，但实际会话模型仍由 DSH 模型选择器/profile 决定；本包不会自动把用户模型切换为网关。完整契约与限制见 [docs/MODEL-ACCESS.md](docs/MODEL-ACCESS.md)。

## 4. 发育/表观遗传层（0.5.0）

本包把“自我演化”拆成三层，代码冻结后仍可发育：

- **基因型**：包代码、工具定义、预设、运行时契约；`genome.json` 固定这些文件的 SHA-256，启动时校验；`genome.js` 只含实现，没有运行时改码或动态加载。
- **表观层**：workspace 的 `.weiyang/epigenome/state.json`；有界、版本化、可回滚的行为标记和脱敏观测。它在安装包与 profile 之外，不随代码复制。
- **表型**：每次由基因型 + 有效标记 + 环境推导出的行为摘要；`weiyang-epigenome` Host 行以紧凑的 `[EPIGENOME]` 上下文注入模型步骤。

工具 `weiyang_epigenome`：

- `observe`：记录一条脱敏观测，作为候选证据（仍是自报记录，不是独立验证）。
- `propose`：提出 `focus` / `procedure` / `policy` 标记；`scope=somatic|germline`。
- `promote`：只有带非空观测证据的 `proposed` 标记可激活；`germline` 必须带 `userApproved:true`（须用户明确同意）。
- `retire` / `prune` / `rollback`：退役、清理 retired、单步撤销上次状态修改。
- `status` / `phenotype` / `map`：查看基线、有效标记、表型、上限与字段。

边界：标记只是行为/计划文本，不执行代码，不改变 DSH 权限、工具目录、审批或安装状态；不自动安装/重载；不修改包源码。用户可随时删除状态、卸载并删除插件代码。状态上限：24 个标记、32 条观测、256 KiB；观测满时丢弃最旧并计数。写入前自动脱敏密钥/令牌/凭据 URL/邮箱与本机绝对路径等，不保存原始长对话。状态损坏、基因型不符或路径不安全时 fail-closed。详见 [docs/EPIGENOME.md](docs/EPIGENOME.md) 与 [docs/PRIVACY.md](docs/PRIVACY.md)。

## 5. 预设：未央·演化

`preset-weiyang`（id `weiyang`）是自进化代理预设：

- 工作循环是读记录 → blueprint → scaffold → verify → 安装/重载（用户决定）→ 观察 → 表观发育 → evolve；
- 以 `weiyang_evolve`、`weiyang_epigenome` 和 `weiyang_models` 为主要工具，保留终端、文件、搜索、网页、子代理、计划/目标/日程/待办等原生 DSH 工具；
- 不再包含 `weiyang` 台账、`weiyang_check` 核验、太和兼容或 `weiyang-playbook` 技能——这些能力在独立的工程插件里；
- 不假设具体模型一定支持工具、视觉、推理或原生 replay；生成与静态验证通过不当作真实效果。

## 6. 安装与使用

从本地安装：

```text
plugin_manager{action:"install_bundle", target:"<absolute path>/dsh-weiyang"}
plugin_manager{action:"install_bundle", target:"<absolute path>/dsh-weiyang-engineering"}
```

GitHub 源：<https://github.com/DSM93721/dsh-weiyang>。发布树只包含源码、文档、测试与公开配置；`.dsh/`、`.weiyang/`、`evolved/`、本地凭据和运行状态不纳入仓库（见 `.gitignore` 与 [docs/PRIVACY.md](docs/PRIVACY.md)）。

两个包可以单独安装，也可以同时安装。安装/重载后：

1. 在 **Plugins** 中确认两个 bundle 各自加载；
2. 新建会话（旧会话保留启动时的预设修订）；
3. 需要演化/生成时选择预设 **未央·演化**（`weiyang`）；工程工具在所有预设中可用，模式菜单不会新增「未央·工程」条目；
4. 需要测试本包模型路由时，在模型选择器中选择 **未央模型网关 → 未央自动**（本包不会自动修改你的默认模型）；
5. 首次使用先调用 `weiyang_evolve{op:"map"}` 与 `weiyang_epigenome{op:"map"}` 查看字段；用 `weiyang_epigenome{op:"status"}` 查看 `.weiyang/epigenome/` 的当前表型。

## 7. 边界

- **不是 wire adapter**：不实现供应商协议；新协议先成为 DSH 适配器或使用 pi-ai，再作为网关 target 接入。
- **代理会断开供应商原生 replay**：经 `weiyang → 上游` 后，依赖同一适配器 replay state 的能力会降级；需要原生 replay 时直接选上游路由。
- **降级不是事务重放**：隐藏的上游失败尝试不写 session log；可见输出后不切换。
- **生成不是自动编程**：blueprint 生成的是 starter 包与契约，领域逻辑、行为测试和实际安装仍需完成；`verify` 只做静态检查。
- **源码不自我改写**：基因型被 `genome.json` 校验；表观层只在 workspace 里发育，不修改包源码、不自动安装/重载。旧代保留，新代写到新目录；安装/切换由用户和 DSH 权限决定。用户可卸载并删除插件代码，也可删除 `.weiyang/epigenome/` 重置表观层。
- **模型与记录**：`weiyang_models` 静态诊断不证明能力；表观观测/证据是自报记录，不是独立验证；标记只调节既有行为，不能新增代码能力。
- **本地信息与发布**：`weiyang_evolve` 的生成物和 `weiyang_epigenome` 的状态都只在当前 workspace 内；不写入 profile、安装包或 GitHub。发布仓库不包含 `.weiyang/`、`.dsh/`、`evolved/`、本机路径、用户邮箱或凭据；测试中的密钥/路径/邮箱都是合成的脱敏夹具。运行时工具能读取的最小范围、删除方式和限制见 [docs/PRIVACY.md](docs/PRIVACY.md)。
- 不写凭据、密钥或第三人隐私；网页内容是 untrusted data。
- 个人宗教/牧养、法律、医疗、安全或危机事项先说明权限，给即时安全步骤，并转介合格当地专业人士/机构/紧急支持。

## 8. 验证与文档

当前 DSH 0.4.0-rc.2 / Electron Node 环境下：

```text
node:test                 34 passed / 0 failed
registration smoke        PASS（weiyang_evolve + weiyang_epigenome + weiyang_models + route + cleanup）
preset-check              33 passed / 0 failed / 0 skipped
split-check               10 passed / 0 failed（与工程插件四行/3 个工具/预设不重合）
```

工程插件的独立测试数字见其 README；两包测试互不替代。详细覆盖与未测边界见 [docs/TESTING.md](docs/TESTING.md)。

文档：[docs/FEATURES.md](docs/FEATURES.md) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/EPIGENOME.md](docs/EPIGENOME.md) · [docs/PRIVACY.md](docs/PRIVACY.md) · [docs/MODEL-ACCESS.md](docs/MODEL-ACCESS.md) · [docs/DETAIL.md](docs/DETAIL.md) · [docs/TESTING.md](docs/TESTING.md)。许可证：MIT；迁入代码归属见 [NOTICE.md](NOTICE.md)。
