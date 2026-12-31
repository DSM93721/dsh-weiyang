# 发育 / 表观遗传层（0.5.0）

`weiyang-epigenome` 把未央元神的“自我演化”实现为**冻结基因型上的表观发育**，而不是运行时改写源码。它适配 DSH Host 服务；实际状态逻辑在 `lib/epigenome.js`，基因型校验在 `lib/genome.js`。

## 1. 三层

| 层 | 内容 | 位置 / 可变性 |
|---|---|---|
| 基因型 | Host 代码、预设、工具定义、运行时契约；`genome.json` 固定 `lib/**/*.js`、`cordis.patch.yml`、`package.json` 的 SHA-256 | 安装包内；启动时校验，不写入 |
| 表观层 | 观测、`focus` / `procedure` / `policy` 标记、证据、状态、单步回滚 | workspace 的 `.weiyang/epigenome/state.json`；有界、版本化 |
| 表型 | 由基因型 + 有效标记 + 当前时间推导出的行为摘要和上下文 | 每次读取重算（`phenotypeOf`），不单独持久化 |

`stage` 是由有效标记数推导的粗标签：`seed`（无有效标记）、`expressed`（仅有 somatic）、`differentiated`（有 germline）。它不是效果或生命性证明。

维护约束：任何未来经授权修改 `lib/**/*.js`、`cordis.patch.yml` 或 `package.json` 后，都必须用 `buildGenomeManifest()` 重新生成 `genome.json`；否则启动校验失败，表观层按 fail-closed 处理。普通文档、测试和状态文件不在基因型清单内。

## 2. Host 行与工具

`cordis.patch.yml` 中的 `weiyang-epigenome` 行加载 `./lib/epigenome-host.js`，注册 `weiyang_epigenome` 工具和 `weiyang:epigenome` 运行时上下文（order 245，非必需，不插值）。上下文只在 `preset=weiyang` 且存在有效标记时出现，显示为：

```text
[EPIGENOME] genotype=<hash> stage=<stage> active=<n> (germline=<n>,somatic=<n>) revision=<n> phenotype=<hash>
- <kind>/<scope> <id>: <title>: <value>
```

`weiyang_epigenome` 操作：

| op | 行为 |
|---|---|
| `map` | 返回字段、边界与用户控制；不需要 workspace |
| `status` | 读取状态与表型，显示标记、观测数、上限、可回滚性；不创建状态文件 |
| `phenotype` | 返回当前有效表型、stage 与哈希 |
| `observe` | 记录一条脱敏观测，返回 `obs-...` id；最多 32 条，满时丢弃最旧并计数 |
| `propose` | 提出 `focus` / `procedure` / `policy` 标记（`somatic` 或 `germline`）；可引用 observation id 作证据；最多 24 个标记，满时拒绝 |
| `promote` | 仅 `proposed` 标记可激活；至少需要一条观测证据；`germline` 还必须带 `userApproved:true` |
| `retire` | 将标记置为 retired；可附脱敏原因 |
| `rollback` | 单步撤销上一次状态修改（恢复 `previous` 快照；再次调用撤销这次回滚） |
| `prune` | 移除 retired 标记；不删除 observations |

状态有单步 `previous` 快照，因此文件会同时保存当前状态和上一次状态；总大小仍受 256 KiB 上限约束。

## 3. 证据与用户权限

- `userApproved:true` 是**须用户明确同意**的治理标志，不是密码学身份认证；lead 在调用前必须获得用户同意。用户始终可以删除状态、卸载插件并删除代码。
- `subagent` 只能 `map/status/phenotype`；写入操作由 Host 行拒绝（`WEIYANG_EPIGENOME_LEAD_ONLY`）。
- 证据是 `observe` 记录的自报摘要；它不是独立验证。`promote` 的“有证据”只检查存在引用，不证明效果。
- 标记只给模型提供行为/计划约束；不执行文本中的代码，不改变 DSH 权限、预设工具目录、审批或安装状态。
- 用户清除：删除 `.weiyang/epigenome/`（或整个 `.weiyang`）；没有隐藏副本，也不会写入已安装包或 profile。

## 4. 脱敏与有界存储

写入前 `sanitizeText` 会替换私钥块、JWT、常见 API key、Bearer token、`password/secret/token=...`、带凭据 URL、邮箱、Windows/UNC 本机路径、`/home`、`/Users`、`/root` 路径和 `file://` URL；命中时记录 `redacted:true`。不保存原始长对话、凭据或附件；`ref` 也只保存脱敏后的短引用。脱敏是模式替换，不是对所有自由文本的完整性或匿名性保证；用户应避免提交不愿长期保留的摘要。

失败语义：

- `genome.json` 缺失、hash 不符或出现未登记 `lib/*.js`：`genotype=unverified`，表观写入失败；上下文显示警告。
- 状态无法解析、超过大小、属于另一份基因型：`STATE_CORRUPT` / `STATE_TOO_LARGE` / `GENOTYPE_MISMATCH`；不加载旧标记。
- `.weiyang` / `epigenome` 或状态文件是符号链接/非普通目录：`PATH_UNSAFE`，拒绝读写。
- 状态写入使用同目录临时文件 + rename；写操作使用短锁目录，超时返回 `WEIYANG_EPIGENOME_BUSY`。

## 5. 生成包的上限

`weiyang_evolve` 的 `scaffold` / `evolve` 在写入前统计 `evolved/`：

- 顶层目录最多 **64** 个（包括 `.staging-*`）；
- 单条谱系 generation 最多 **32**；
- `evolved/` 内文件总字节最多 **32 MiB**。

超限时返回 `WEIYANG_EVOLVE_BUDGET`，不会自动删除旧代或回收空间；由用户清理/归档。`weiyang_evolve` 是生成候选包的工具，不是本插件的自我更新；本插件的自我发育只走表观层。

## 6. 不声称的内容

这不是生物发育、意识或自主生存的实现；没有自动后台发育循环、没有运行时源码自改、没有自动安装/重载、没有独立验证。它是一个有界、可审阅、可回滚的状态层，让冻结的宿主插件能根据经验改变行为表达。
