# 未央 · 演化与模型网关

面向 DeepSeek Harness 的自进化插件工坊与声明式模型接入底座。

## 安装后出现

- **工具**：`weiyang_evolve`（blueprint → 新插件、agent 预设与运行时契约；按代演化）、`weiyang_models`（只读模型目录/静态检查）。
- **预设**：**未央·演化**（id `weiyang`，本 bundle 的默认预设）。
- **模型 route**：`weiyang`（别名 `auto`：`deepseek-flash` 主用，`deepseek-v4-pro` 前置失败 fallback）。
- **流程工具**：计划/目标/日程（`tool-weiyang-flow`，预设作用域）。

## 自进化模式

`weiyang_evolve{op:"map"}` 查看 blueprint 字段；`plan` → `scaffold` → `verify` → `evolve` 生成新的 `evolved/<id>-v<version>/`，每代包含 Host 插件、预设与 `runtime.json`；旧代保留，不覆盖。

## 两个独立插件

工程工具、`weiyang-playbook` 技能与工程预设在独立包 `@dsm93721/dsh-weiyang-engineering`。本包不包含这些工具或预设，两个包的行 id、工具名、预设 id 不重合；本包设置默认预设，工程包不设置。

## 边界

生成的是 starter 脚手架；verify 只做静态检查，不执行生成代码、不证明真实安装、模型能力或领域效果。模型网关不重写供应商协议，不存凭据，代理会断开原生 replay。详见 [FEATURES.md](FEATURES.md)、[MODEL-ACCESS.md](MODEL-ACCESS.md) 与 [TESTING.md](TESTING.md)。
