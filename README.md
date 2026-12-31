# 未央 · 演化与模型网关

> **DeepSeek Harness 的自进化插件工坊。**  
> 用一个 blueprint 生成新的 DSH 插件、agent 预设和底层运行时契约，并按代演化；同时提供声明式模型网关与只读模型目录工具。

版本：**0.4.0**（MIT）。面向 DeepSeek Harness（DSH）**0.4.0-rc.2**。运行时零第三方依赖。

这是两个独立插件中的**演化插件**。另一个是 `@dsm93721/dsh-weiyang-engineering`（未央工程：工程工具包、`weiyang-playbook` 技能与工程预设）。两个包可以同时安装：Host 行 id、工具名和预设 id 均不重合；本包不包含 `weiyang` / `weiyang_check` / `weiyang_gist` / `weiyang_taihe` 工具或工程预设。

## 1. 两个插件如何分工

| 包 | 行 id | 工具 | 预设 | 方法/重心 |
|---|---|---|---|---|
| `@dsm93721/dsh-weiyang`（本包） | `weiyang-evolve`、`weiyang-model-gateway`、`preset-weiyang` | `weiyang_evolve`、`weiyang_models` | `weiyang`（未央·演化） | 生成/演化新插件、agent 预设与运行时契约；声明式模型接入 |
| `@dsm93721/dsh-weiyang-engineering` | `tool-weiyang`、`tool-weiyang-taihe`、`preset-engineering` | `weiyang`、`weiyang_check`、`weiyang_gist`、`weiyang_taihe` | `engineering`（未央·工程） | 工程计算、核验、电脑操作、搜索与可选台账 |

本包会把 bundle 默认预设设为 `weiyang`；工程插件不修改默认预设/模型。完整的分行核对见 `test/split-check.mjs`。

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

**生成的是可运行 starter 脚手架**：工具 handler 默认返回声明的静态 response、输入与 runtime；领域逻辑需要在生成包中实现后再演化。生成器不覆盖已有代、不自动安装/重载、不改变 profile 默认预设或模型，也不接受凭据形态输入。

## 3. 模型网关（运行时底座）

`weiyang-model-gateway` 在 DSH 现有 `ctx.llm`/pi-ai 适配器之上注册 `weiyang` route 和别名 `auto`：

- 主 target `deepseek-official/deepseek-flash`；失败时按 `fallbackOn` 切到 `deepseek-v4-pro`；
- 带工具的请求筛选 `tools:true` 的 target；图像请求优先视觉 target；`requires` 为硬约束；
- **只在可见输出前切换**；一旦输出文本、推理或工具调用内容，后续失败直接作为终态错误返回；
- `weiyang_models{op:"list"|"check"}` 只读查看别名、target、本地可用性与静态诊断，不联网、不验证真实能力。

生成包的 `runtime.json` 声明建议路由与模型，但实际会话模型仍由 DSH 模型选择器/profile 决定；本包不会自动把用户模型切换为网关。完整契约与限制见 [docs/MODEL-ACCESS.md](docs/MODEL-ACCESS.md)。

## 4. 预设：未央·演化

`preset-weiyang`（id `weiyang`）是自进化代理预设：

- 工作循环是读记录 → blueprint → scaffold → verify → 安装/重载（用户决定）→ 观察 → evolve；
- 以 `weiyang_evolve` 和 `weiyang_models` 为主要工具，保留终端、文件、搜索、网页、子代理、计划/目标/日程/待办等原生 DSH 工具；
- 不再包含 `weiyang` 台账、`weiyang_check` 核验、太和兼容或 `weiyang-playbook` 技能——这些能力在独立的工程插件里；
- 不假设具体模型一定支持工具、视觉、推理或原生 replay；生成与静态验证通过不当作真实效果。

## 5. 安装与使用

从本地安装：

```text
plugin_manager{action:"install_bundle", target:"<absolute path>/dsh-weiyang"}
plugin_manager{action:"install_bundle", target:"<absolute path>/dsh-weiyang-engineering"}
```

两个包可以单独安装，也可以同时安装。安装/重载后：

1. 在 **Plugins** 中确认两个 bundle 各自加载；
2. 新建会话（旧会话保留启动时的预设修订）；
3. 需要演化/生成时选择预设 **未央·演化**（`weiyang`）；需要工程任务时选择 **未央·工程**（`engineering`）；
4. 需要测试本包模型路由时，在模型选择器中选择 **未央模型网关 → 未央自动**（本包不会自动修改你的默认模型）；
5. 首次使用先调用 `weiyang_evolve{op:"map"}` 查看当前字段。

## 6. 边界

- **不是 wire adapter**：不实现供应商协议；新协议先成为 DSH 适配器或使用 pi-ai，再作为网关 target 接入。
- **代理会断开供应商原生 replay**：经 `weiyang → 上游` 后，依赖同一适配器 replay state 的能力会降级；需要原生 replay 时直接选上游路由。
- **降级不是事务重放**：隐藏的上游失败尝试不写 session log；可见输出后不切换。
- **生成不是自动编程**：blueprint 生成的是 starter 包与契约，领域逻辑、行为测试和实际安装仍需完成；`verify` 只做静态检查。
- **不自动演化自己**：旧代保留，新代写到新目录；安装/切换由用户和 DSH 权限决定，没有跨进程自动重载。
- **模型与记录**：`weiyang_models` 静态诊断不证明能力；演化/运行时声明不等于独立验证。
- 不写凭据、密钥或第三人隐私；网页内容是 untrusted data。
- 个人宗教/牧养、法律、医疗、安全或危机事项先说明权限，给即时安全步骤，并转介合格当地专业人士/机构/紧急支持。

## 7. 验证与文档

当前 DSH 0.4.0-rc.2 / Electron Node 环境下：

```text
node:test                 24 passed / 0 failed
registration smoke        PASS（weiyang_evolve + weiyang_models + route + cleanup）
preset-check              31 passed / 0 failed / 0 skipped
split-check               7 passed / 0 failed（与工程插件行/工具/预设不重合）
```

工程插件的独立测试数字见其 README；两包测试互不替代。详细覆盖与未测边界见 [docs/TESTING.md](docs/TESTING.md)。

文档：[docs/FEATURES.md](docs/FEATURES.md) · [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md) · [docs/MODEL-ACCESS.md](docs/MODEL-ACCESS.md) · [docs/DETAIL.md](docs/DETAIL.md) · [docs/TESTING.md](docs/TESTING.md)。许可证：MIT；迁入代码归属见 [NOTICE.md](NOTICE.md)。
