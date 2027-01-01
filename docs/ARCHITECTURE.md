# 未央演化插件架构（0.5.0）

## 1. 总览

`@dsm93721/dsh-weiyang` 是模型无关的 DSH 自进化插件工坊，核心是“生成可安装的下一代 bundle”，并在冻结基因型上提供表观发育层。它由四块组成：

```text
Agent (preset-weiyang)
  ├─ weiyang_evolve ──► blueprint ──► lib/evolution/render.js
  │                                    └─► evolved/<id>-v<version>/
  │                                         ├─ Host plugin (lib/index.js)
  │                                         ├─ agent preset (cordis.patch.yml)
  │                                         └─ runtime contract (runtime.json)
  ├─ weiyang_models ──► weiyang-model-gateway ──► ctx.llm provider/model targets
  ├─ weiyang_epigenome ──► .weiyang/epigenome/state.json ──► [EPIGENOME] phenotype
  └─ flow tools (plan/goal/schedule) ──► DSH session services
```

工程工具、`weiyang-playbook` 技能、自动环境上下文行（`weiyang-env-context`）、observe-only 代谢观测行（`weiyang-metabolism`）与会话级免疫反射行（`weiyang-immune`）位于独立包 `@dsm93721/dsh-weiyang-engineering`。该包不注册工程预设；其上下文行、代谢行与免疫行默认仅对 `preset=weiyang` 生效，是两包的运行时联动，不改变本包的预设、模型路由或默认值。本包不注册这些工具，也不与其共享 Host 行 id。

## 2. 演化工坊（主路径）

| 模块 | 责任 |
|---|---|
| `lib/index.js`（Host `weiyang-evolve`） | 注册 `weiyang_evolve`；解析当前 workspace；只读/写操作的并发安全标记 |
| `lib/evolution/blueprint.js` | 规范化与校验 blueprint；默认值；版本比较；规范化 JSON 与 SHA-256；保留 id/包名 |
| `lib/evolution/render.js` | 确定性渲染 package.json、cordis.patch.yml、Host 插件起始代码、runtime、locale、README、DETAIL、smoke 测试 |
| `lib/evolution/forge.js` | plan/scaffold/evolve/verify；蓝图合并；路径约束；暂存目录 + 原子改名；静态验证 |
| `lib/workspace.js` | 从工作目录服务或 session header 解析 workspace |
| `lib/genome.js` | 固定运行时文件 SHA-256 清单，校验冻结基因型 |
| `lib/epigenome.js` | 有界、脱敏、证据链接的表观状态、表型推导、单步回滚与存储锁 |
| `lib/epigenome-host.js` | Host 行：注册 `weiyang_epigenome` 与 `[EPIGENOME]` 上下文 |

### 2.1 生成流水线

1. `normalizeBlueprint` 校验输入并填默认值；拒绝未知字段、保留 id、错误工具前缀、重复工具、敏感凭据形态。
2. `renderGeneration` 用规范 blueprint 计算哈希与 lineage，渲染 12 个文件。
3. `scaffold` 在 `evolved/.staging-*` 写入全部文件，然后改名为 `evolved/<id>-v<version>/`；目标已存在则失败。写入前检查物理上限（顶层目录 64、generation 32、总字节 32 MiB）；超限拒绝，不删除旧代。
4. `evolve` 读取上一代的 `blueprint.json`/`evolution.json`，合并 `changes`，版本递增并生成新目录；旧目录不变。
5. `verify` 仅静态读取并检查文件完整性、JSON 一致性、包/版本、预设/工具行、runtime、哈希和谱系。

路径只接受 `evolved/<name>`：拒绝绝对路径、`..`、越出 `evolved/`、符号链接与非普通文件。写临时目录使用随机名称；失败清理暂存目录。没有覆盖/更新已有目录的代码路径。

### 2.2 生成包结构

生成的包包含一个 Host 插件、一个 agent 预设和一个运行时契约：

- Host 行 `${id}-plugin` 加载 `./lib/index.js`，注册 blueprint 声明的工具；起始 handler 是静态 response（不是已完成领域逻辑）。
- 预设行 `preset-${preset.id}` 是可选预设，包含 persona 与一组原生 DSH 工具；不修改默认预设/模型。
- `runtime.json` 写入 `modelRoute`、`model`、`capabilities`、`notes`、`preset`、`tools`；`lib/runtime.js` 导出同值对象。
- `evolution.json` 记录 generation、origin、previous 与 blueprintHash，供后续 `evolve` 与 `verify` 读取。

### 2.3 已知限制

- 不生成领域业务逻辑，只生成可运行 starter 脚手架；
- 不执行生成代码（verify 静态），不验证真实安装/DSH reload、模型能力或任务效果；
- 没有后台自动演化、自动安装/发布、跨进程锁定或并发协调；
- blueprint 的 `changes` 不支持修改 `id`/`packageName`/`preset.id`；能力有限，通用插件可通过编辑生成代码并作为新一代 blueprint 演化；
- 生成包相对简单，不含 `weiyang-model-gateway` 或工程工具，但可在 `runtime.json` 声明建议路由；实际使用该路由要求 DSH 中存在对应 provider/route。

## 3. 发育 / 表观遗传层

`weiyang-epigenome` 是第四条 Host 行。它把源码/预设/工具作为**冻结基因型**（`genome.json` 校验 `lib/**/*.js`、`cordis.patch.yml`、`package.json`），把可写状态放在 workspace 的 `.weiyang/epigenome/state.json`，再由状态推导表型并注入上下文。

- 观测 `observe` 与标记 `propose` 只写数据；`promote` 需要 observation 证据，`germline` 需要 `userApproved:true`；`retire`/`rollback`/`prune` 可撤销；最多 24 标记、32 观测、256 KiB。
- 写入前脱敏；符号链接/非普通目录、状态损坏、基因型不符或 manifest 不匹配时 fail-closed。状态锁和临时文件 + rename 保证单写入者；subagent 仅可读。
- 表型只影响模型可见的行为/计划提示，不改 DSH 权限、预设工具目录、审批、安装状态或包源码；没有运行时自改代码、自动加载、自动安装或自动重载。
- 用户可删除 `.weiyang/epigenome/`、卸载并删除插件代码。详细协议见 [EPIGENOME.md](EPIGENOME.md)。

## 4. 模型网关

`weiyang-model-gateway` 注册 `weiyang` route 与 `weiyang_models`，在 DSH 原生适配器之上做：

- 别名/target 目录与能力推导；
- tools/vision/reasoning/minContext 筛选；
- 可见输出前的错误码降级；
- 别名元数据的保守交集；
- 静态目录/检查（不联网）。

它不实现供应商协议、凭据、会话/工具/权限/压缩。代理会断开原生 replay；仅前置失败可切换。详见 [MODEL-ACCESS.md](MODEL-ACCESS.md)。

## 5. 预设与流程

`preset-weiyang` 是自进化预设，默认 `weiyang`。它保留原生 DSH 工具与 `tool-weiyang-flow`（计划/目标/日程）；计划、目标和日程由 lead 治理，用户保留暂停、撤销、清除、审批权，子代理不取得 lead 权限。工程插件只注册 Host 工具行，不注册预设，也不包含 `tool-weiyang-flow` 或设置默认预设。

## 6. 存储与安全

- 生成物只写在当前 workspace 的 `evolved/`；没有全局缓存或共享台账；
- 表观状态只写在当前 workspace 的 `.weiyang/epigenome/`；不写已安装包、profile 或凭据；删除该目录即重置；
- `evolved/` 有物理上限，超限由用户清理，不自动回收；
- 不存凭据/base URL/headers；blueprint 敏感形态拒绝；
- 路径检查与符号链接拒绝；
- 生成目录包含 `blueprint.json`、`runtime.json`、`evolution.json`，便于用户审阅与回滚；
- 两个插件无共享文件或行；`test/split-check.mjs` 在两者并列时核对工程包四行/3 个工具与演化包行/工具不重合，并确认工程包不注册预设。
