# 未央元神

面向 DeepSeek Harness 的自进化插件工坊与声明式模型接入底座。

## 安装后出现

- **工具**：`weiyang_evolve`（blueprint → 新插件、agent 预设与运行时契约；按代演化）、`weiyang_epigenome`（冻结基因型上的有界表观发育层）、`weiyang_models`（只读模型目录/静态检查）。
- **预设**：**未央·演化**（id `weiyang`，本 bundle 的默认预设）。
- **模型 route**：`weiyang`（别名 `auto`：`deepseek-flash` 主用，`deepseek-v4-pro` 前置失败 fallback）。
- **流程工具**：计划/目标/日程（`tool-weiyang-flow`，预设作用域）。
- **表观上下文**：存在有效标记时注入 `[EPIGENOME]` 表型摘要；状态位于 workspace 的 `.weiyang/epigenome/state.json`。

## 自进化模式

`weiyang_evolve{op:"map"}` 查看 blueprint 字段；`plan` → `scaffold` → `verify` → `evolve` 生成新的 `evolved/<id>-v<version>/`，每代包含 Host 插件、预设与 `runtime.json`；旧代保留，不覆盖。

## 发育 / 表观遗传

源码、预设和工具构成冻结的基因型，`genome.json` 固定其哈希。`weiyang_epigenome` 通过脱敏观测 → 提出标记 → 有证据时激活 → 表型注入的循环发育；somatic 标记按 TTL 过期，germline 标记须用户明确同意（`userApproved:true`），支持退休、单步回滚与清理。它只调节既有行为，不修改包源码、不自动安装/重载、不改 DSH 权限。生成包受目录数、代数与总字节物理上限；超限拒绝并请用户清理。详见 [EPIGENOME.md](EPIGENOME.md)。

## 两个独立插件

工程工具与 `weiyang-playbook` 技能在独立包 `@dsm93721/dsh-weiyang-engineering`。该包不注册 agent 预设，并在工程包 0.6.0 起提供 `weiyang-env-context`：默认仅在本包的 `preset=weiyang` 下自动注入受限环境快照（路由、轮次、上下文压力与累计用量桶）；0.7.0 起按需增加状态与事件反馈；0.8.0 起改用面向模型的 `key=value` 语法并按效用优先级分配预算；0.9.0 起 `weiyang_verify` 新增 `discover`/`gate` 编码项目闸门；0.10.0 起增加会话级免疫疤痕反射 `weiyang-immune` 与 `weiyang_scar`；0.11.0 起有纯 `./metabolism` API；0.12.0 起增加 observe-only 的 `weiyang-metabolism` 行。本包不包含工程工具，两个包的行 id 与工具名不重合；本包设置默认预设，工程包不注册预设也不设置默认值。

## 边界

生成的是 starter 脚手架；verify 只做静态检查，不执行生成代码、不证明真实安装、模型能力或领域效果。模型网关不重写供应商协议，不存凭据，代理会断开原生 replay。表观观测/证据是自报记录，不是独立验证；用户可删除表观状态、卸载并删除插件代码。详见 [FEATURES.md](FEATURES.md)、[EPIGENOME.md](EPIGENOME.md)、[MODEL-ACCESS.md](MODEL-ACCESS.md) 与 [TESTING.md](TESTING.md)。
