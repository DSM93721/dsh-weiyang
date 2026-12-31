# 隐私、脱敏与本地数据滞留

适用范围：`@dsm93721/dsh-weiyang@0.5.0` 的 `weiyang_evolve`、`weiyang_epigenome`、`weiyang_models` 及 `weiyang-epigenome` Host 上下文。配置文件、系统设置和 DSH 自己的会话日志由 DSH 管理，不在本包的存储机制内。

## 1. 数据流审查结论

| 组件 | 读取 | 写入/滞留 | 不写入 |
|---|---|---|---|
| `weiyang_evolve` | 当前 workspace 的 `evolved/`，以及 blueprint 输入 | 仅在 `workspace/evolved/<id>-v<version>/` 生成候选包（源码、契约、谱系、blueprint）；`map`/`plan`/`verify` 只读 | 不把 workspace 绝对路径、用户名、主机名、profile、session id、环境变量或凭据写入生成包；不联网 |
| `weiyang_epigenome` | 基因型 manifest 与 `workspace/.weiyang/epigenome/state.json` | 只在 `workspace/.weiyang/epigenome/state.json` 写标记、脱敏观测、证据 id、随机 id、时间戳与单步回滚快照；写入使用临时文件和短锁 | 不写 session id、workspace 绝对路径、profile、主机名、原始长对话或附件；不联网 |
| `weiyang_models` | 本地已加载的网关配置、target 声明与上游 models 元数据 | 不持久化 | 不发模型请求、不写文件、不记录凭据 |
| 上下文 `weiyang:epigenome` | 读取表观状态并派生表型 | 不写文件 | 只输出 `[EPIGENOME]` 的 genotype/stage/计数/有效标记，不输出本机路径 |

`weiyang_evolve` 生成的候选包会保留用户提供的 blueprint 文本（这是生成的输入内容），其中若含敏感信息，需由用户自行删改；生成器会拒绝明显的凭据形态，但不会把 blueprint 变成匿名文档。表观层对以下自由文本执行脱敏后才落盘和注入：`observation.summary`、`observation.ref`、`mark.title`、`mark.value`、`retire.reason`。

## 2. 脱敏规则

`lib/epigenome.js` 在写入和上下文输出前替换：

- PEM 私钥块、JWT、`sk-` 常见 key、`gh[pousr]_`/`xox[baprs]-`/`AIza`/`AKIA` token；
- `Bearer` token、`api_key`/`password`/`secret`/`token` 等赋值、带凭据的 URL；
- 邮箱地址；
- Windows 盘符路径、UNC 路径、`/home`、`/Users`、`/root` 下的 POSIX 路径、`file://` URL。

替换为 `[redacted-key]`、`[redacted-token]`、`[redacted-email]`、`[redacted-path]` 等占位符，并在观测上记录 `redacted:true`。这是基于模式的尽力脱敏，不是对自由文本的完整性或匿名性保证；非模式文本（例如普通姓名、项目名或未带凭据的 URL）仍可能被保留。

DSH 的会话日志、工具调用记录与用户消息由 DSH 管理；本包不能删除或重写它们。插件只在状态/上下文中处理自己的副本。

## 3. 短期临时文件

- 写锁 `state.lock/owner.json` 含随机 token、进程 id 与创建时间，用于最长约 1 秒的写入互斥；正常完成即删除，崩溃/陈旧锁会在后续写入时清理。
- 状态写入先写同目录临时文件，再原子 rename；临时文件失败时清理。
- `weiyang_evolve` 的 `.staging-*` 是生成暂存目录，成功后 rename 为目标目录；预算检查在写入前执行。

## 4. 发布仓库与 `.gitignore`

公开仓库只包含源码、测试、文档与公开契约，不包含：

- `.weiyang/` 表观状态；
- `.dsh/` 或任何 ledger；
- `evolved/` 生成包；
- `.env*`、`*.pem`、`*.key`、日志或凭据；
- 本机绝对路径、真实用户邮箱或 token。

`.gitignore` 显式忽略上述运行状态和凭据文件，避免本地运行时被误提交。测试中的 `C:\\work`、`user@example.com` 与 `sk-FAKE...` 是合成的夹具，不是本机路径或真实凭据；旧版本 0.2.0 的示例文件和 0.4.0 发布说明已从公开树移除以减少过时内容。

## 5. 用户控制

- 删除 `workspace/.weiyang/epigenome/`（或整个 `.weiyang/`）即可清除表观状态；
- 删除 `workspace/evolved/` 即可清除生成的候选包；
- 卸载插件并删除插件代码后，本包不会留下云副本或自动重装机制；
- 没有任何自动安装、自动重载、后台同步或向外发布数据的路径。
