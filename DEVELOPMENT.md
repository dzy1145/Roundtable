# 同桌 1.2.0 开发与验收记录

## 选型

先看了现有项目，再决定独立实现。以下项目分别能解决一部分需求，在所查公开资料里，没有找到能直接覆盖这套 Windows 伙伴大厅、四种本机来源、独立世界和三种桌游的完整成品。

| 参考项目 | 公开说明中与本次最相关的部分 |
| --- | --- |
| [DSH Go](https://github.com/ccch1mneyyy/dsh-Go/blob/main/README.zh.md) | 蜂巢把不同设备上的 Agent 拉到一个房间，可以各自作答或协作。 |
| [AionUi](https://github.com/iOfficeAI/AionUi/blob/main/readme.md) | 多客户端接入和由不同模型组成的任务团队。 |
| [DSH Tavern](https://github.com/flizzywine/dsh-tavern) | 基于 DSH 的角色卡与酒馆式角色扮演。 |
| [AI Werewolf](https://github.com/ZhiqiangBao/ai-werewolf) | 真人与大模型混合参赛，独立上下文和观战。 |

本项目自行实现窗口、通信、调度、游戏与存档。可用玩法包括群聊、日常世界、狼人杀、谁是卧底、海龟汤、谁是真人 和猜模型。

## 代码导航

| 模块 | 位置 |
| --- | --- |
| Windows 窗口、离线资源、原生消息桥 | host/Program.cs |
| 客户端定位、模型列表和独立调用 | host/Clients.cs、host/ClientLogin.cs |
| 自定义 API、密钥、原子存储 | host/Api.cs、host/Storage.cs |
| 大厅、模型配置、队伍 | ui/lobby.tsx、ui/connections.tsx |
| 调度、暂停、按房间存储 | ui/desk.ts |
| 自然发言、记忆召回、回溯 | ui/dialogue.ts、ui/threads.ts、ui/room.tsx |
| 狼人杀规则、对局界面 | ui/wolf.ts、ui/wolfroom.tsx |
| 两款推理游戏、词库、谜题、补位、用量 | ui/party.ts、ui/partyroom.tsx、ui/puzzles.ts、ui/cast.ts、ui/pace.tsx |
| 个人角色、语气、分轮结算 | ui/identity.ts、ui/person.tsx、ui/voice.ts、ui/recap.tsx |
| 谁是真人 | ui/hunt.ts、ui/huntroom.tsx |
| 猜模型、旧版身份局 | ui/mystery.ts、ui/mysteryroom.tsx |
| 应用内更新 | ui/updates.tsx、host/ReleaseFeed.cs、host/AppUpdate.cs、host/UpdateInstaller.cs |
| 临时目录与定向会话清理 | host/TurnScope.cs |
| 自动化验收 | tests/、host/Checks.cs |

### 对接入口

- [DSH 的 headless 接口](https://github.com/deepseek-ai/deepseek-harness/blob/master/packages/bundle/headless/README.md) 通过本机桌面包入口和临时模型配置工作。账号通道的 deepseek-flash 是实测的路由标识，模型别名可能随服务方调整。
- [Codex 非交互模式](https://developers.openai.com/codex/noninteractive/) 采用独立临时会话，模型列表通过本机 app-server 获得。
- [Antigravity headless](https://antigravity.google/docs/cli/headless/) 通过 agy 发送独立请求，从成功的结果事件取正文。
- [豆包官方 CLI](https://www.npmjs.com/package/%40bytedance/doubao-cli) 使用单独的登录状态。登录窗口仅显示官方 CLI 产生的 PNG，不保存二维码到房间或导出文件中。
- [Ollama 的 OpenAI 兼容接口](https://docs.ollama.com/openai) 作为本地服务预设之一。三种服务协议均用本机回环服务进行兼容性测试。

### 构建

使用 Windows x64、Node 24、npm、Python 3.11+、.NET 8 SDK、Edge 和 WebView2。从项目根目录运行以下命令。重新打包前先退出当前安装的同桌，以免 Windows 锁住文件。

```powershell
npm ci --registry=https://registry.npmmirror.com
dotnet restore host/Roundtable.csproj
npm run package
python scripts/archive.py
```

打包脚本支持从 DOTNET_ROOT、当前用户的 .dotnet 文件夹或 PATH 查找 SDK。打包会先做类型检查、构建、规则测试和无外网界面测试，接着发布单文件、执行原生检查及真实 WebView2 冒烟测试，最后校验并写入 publish。旧版同名文件有备份。发布物不包含账号、聊天数据、客户端本体或本机测试目录。第三方许可按实际使用的包整理在发布目录。

## 1.2.0 更新协议与验证

发布前将更新说明写入 docs/releases/版本号.md。归档脚本生成 ZIP、SHA256SUMS.txt 和 Roundtable-update.json，三者要一同上传至正式 Release。API 查询遇到限流或网络错误时，只接受从当前仓库 latest/download 跳转到同一仓库正式版本的更新清单，禁止由下载镜像提供校验信息。

在打包并生成版本目录后运行 `node scripts/verify-update.mjs local`，依次检查成功升级和模拟启动失败后的回退。公开发布后运行 `node scripts/verify-update.mjs github`，从公开入口检查并下载更新，验证新程序的 SHA-256 与本机构建一致。

- 正式版本标签使用 v主版本.次版本.修订号，资产名固定为 Roundtable-win-x64.zip。外部 ZIP 的 SHA-256 和长度取自 GitHub Releases 官方元数据。只读取根目录中的同桌.exe 和 SHA256SUMS.txt，校验内部摘要、产品名、版本、Windows GUI 类型和 x64 架构。更新器不执行下载包中的脚本，不请求提权。
- 信任边界是 GitHub 仓库与 HTTPS。发布包尚无独立代码签名。下载缓存及助手位于本机数据目录的 Updates 子目录。确认安装后才重新检查正式版本，解压到程序同目录。助手验证父进程与自身一致，在父进程正常退出后用 File.Replace 交换文件。新进程加载数据和大厅后才发送就绪信号，未成功启动时尝试恢复旧版。
- 原生模拟测试覆盖版本排序、降级与预发布拦截、重定向限制、断点续传、错误摘要、危险路径、重复文件、缓存变动、撤回版本及下载源切换。界面测试覆盖自动检查开关、后台下载、跳过版本、暂停、重试以及未保存时拒绝重启。
- 隔离升级验证使用单独编译的 UPDATE_PROOF 低版本入口。正式包不包含该测试入口。低版本可读本地候选包或公开 GitHub 接口，真实执行校验、替换、启动和回退。测试进程使用临时 WebView2 数据目录和回环接口，不读取个人房间或调用外部模型。
- 「谁是真人」模拟 3–12 人局，验证每轮淘汰、末两人胜利、真人出局、平票加投、插话和保密。界面回归覆盖两轮完整游戏、房间删除及两个旧版身份玩法的续玩。

## 1.1.0 验证范围

- 规则测试涵盖 800 局狼人杀、1,000 局卧底和 250 局匿名身份游戏，以及猜模型、旧角色迁移、发言风格、投票重试、世界记忆和存档分支。批量模拟不调用线上模型。
- 隔离界面测试包含换色与重载、乱序交卷、投票中途失败只重试缺票、两类匿名身份玩法、盲测追问、竞猜积分、结局查看以及永久删除。原生窗口检查核对圆角偏好、最大化和恢复，在隔离目录中建立本机回环对话并通过界面永久删除。
- DSH 将 session-persistence-jsonl 的 root 指向本次临时目录。Codex 使用临时会话并关闭历史保存。Antigravity 只接受本次进程 init 事件的 UUID，使用[官方会话管理命令](https://antigravity.google/docs/cli/conversations/)定向清理。豆包只处理官方列表中工作目录完全相符的会话。
- 真实短句单次检查中，DSH、Codex 和 Antigravity 返回预期内容。豆包会话列表中已无本次会话，末尾清理空目录失败，导致该次结果未交付。后续使用 -C 显式指定工作目录，分离空目录重试与会话清理。该调整经过离线验证，未再次调用在线模型。客户端及服务商后台日志无法由同桌核验或清除。
- 语气体验、模型判断和自定义第三方 API 的实际表现需结合具体服务检验。发行包没有代码签名。

## 1.0.0 验证范围

- 使用合成文本验证 DSH、Codex、Antigravity 与豆包的短消息调用，其中三个客户端完成顺序接力。未使用真实账号跑完整游戏或验证付费自定义接口。
- 17 项规则与状态测试通过。包含 800 局六人和九人狼人杀、1,000 局卧底、三种海龟汤视角、投票和白板胜负、回合信息可见性、跨世界记忆及分支独立性。
- Edge 隔离界面流程通过。包括大厅选人、按模型和档位组队、插话与中断、引用回跳、记忆、世界推进、三款游戏、重新开局和调用上限。使用 1,510 条合成消息验证分页、搜索、重启恢复草稿和模拟磁盘保存失败。
- 正式 EXE 的 41 项原生检查通过，包含 Windows DPAPI、地址绑定、记录恢复、归档、连接参数、UTF-8、三协议解析和截断保护。真实 WPF 与 WebView2 窗口使用本机回环服务器完成新建连接、发消息、收流式响应和保存核验。
- 仅验证了 Windows x64 开发机。程序未签名。更换客户端版本、账户或服务商时，模型名称、推理档位和支持的额外参数可能不同。

发布的同桌.exe 大小为 72,301,457 字节。SHA-256 为 `0ec2c315ec89e294e064112f49549e47e97b2019245db95e74606feef60ee673`。GitHub 发布压缩包和对外校验文件位于 publish/v1.0.0。表内校验值仅对应已发布文件，自行构建时提交号与构建环境可能带来差异。
