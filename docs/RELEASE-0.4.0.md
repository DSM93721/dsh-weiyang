# 0.4.0 — 未央 · 演化与模型网关

未央从“一个带探究工具的模型网关”改为 **自进化插件工坊**，并拆成两个独立、可同时安装的 DSH 插件。

## 新插件分工

- **本包** `@dsm93721/dsh-weiyang`：`weiyang_evolve`、`weiyang_models`、模型网关 route `weiyang`、预设 `weiyang`（未央·演化）、流程治理。
- **工程包** `@dsm93721/dsh-weiyang-engineering`：`weiyang`、`weiyang_check`、`weiyang_gist`、`weiyang_taihe`、`weiyang-playbook` 技能、预设 `engineering`（未央·工程）。

两包的行 id、工具名、预设 id 不重合；只有本包设置默认预设 `weiyang`。工程包保留原先的工具/技能能力，不再作为本包预设的默认方法。

## 自进化模式

blueprint 同时描述 Host 插件、agent 预设与运行时契约。`scaffold` 生成可安装 starter 包；`verify` 静态检查；`evolve` 生成新版本目录并保留父代与演化谱系。详见 [FEATURES.md](FEATURES.md)。

## 保留与变化

- 保留：模型网关的声明式别名、能力筛选、可见输出前降级与静态目录；计划/目标/日程流程治理。
- 移动：探究/工程工具、19 项核验、太和兼容、`weiyang-playbook` 技能移到工程包。
- 移除：成本/速度/风险的探针优先级方法（`probe:priority`、`next` 自动排序、`probe.plan` 的旧排序字段）。

## 验证

本包 `node:test` 24 项、registration smoke、preset-check 31 项、与工程包的 split-check 7 项全部通过（DSH 0.4.0-rc.2 / Electron Node）。工程包另有独立测试。

生成器只产出可运行 starter 与契约；verify 只做静态检查。真实安装、领域行为与模型效果仍未验证。完整边界见 [TESTING.md](TESTING.md) 与 [MODEL-ACCESS.md](MODEL-ACCESS.md)。
