# agent/src 与初始版本的差异

本文记录当前 `agent/src/` 相对于首次迁入 Agent 时的累计变化，包含工作区尚未提交的修改。统计基于生成本文之前的 Git 状态，不包含本文自身。

## 比较基准

| 基准 | 提交 | 比较结果 |
| --- | --- | --- |
| 仓库最早提交 | `d3959d78dc27c50b470c25d8ad268b65a5609622`（Electron vue3初始化） | 当时不存在 `agent/src/`，当前目录全部算新增：572 个文件，122,318 行新增 |
| 首次迁入 Agent | `77d6e8a`（终端到electron迁移初版） | 20 个文件变化，966 行新增、415 行删除 |

后续说明以 `77d6e8a` 为基准。比较时 HEAD 为 `892de8d`，并纳入工作区中 `agent/src/tools.ts` 的未提交修改。

## 总体变化

原 Agent 的主体实现大部分保留。后续改动主要集中在桌面适配、解除部分 React/Ink 依赖、历史会话读取、附件处理、模型连接设置和默认工具配置。

以下统计来自 `git diff --numstat 77d6e8a -- agent/src`。新增和删除行数包含重构、注释与格式调整，并不直接代表新增或移除的功能规模。

## 文件差异

| 文件 | 新增行 | 删除行 | 主要变化 |
| --- | ---: | ---: | --- |
| `components/TaskListV2.tsx` | 0 | 156 | 删除 React/Ink 任务列表组件 |
| `components/TaskListV2.vue` | 63 | 0 | 新增 Vue 任务列表，展示任务名称和状态图标 |
| `constants/prompts.ts` | 74 | 1 | 加入环境信息和简短进度更新要求 |
| `constants/systemPromptSection.ts` | 10 | 1 | 新增可缓存提示词片段的构造函数 |
| `context.ts` | 2 | 2 | 启用当前日期，恢复 Git 状态计算 |
| `hooks/toolPermission/createCanUseTool.ts` | 113 | 0 | 抽离不依赖 React 的工具权限检查逻辑 |
| `hooks/useCanUseTool.tsx` | 13 | 131 | 缩减为权限逻辑的 Hook 包装层 |
| `hooks/useTaskV2.ts` | 74 | 95 | 去除 React 依赖，导出任务存储、快照和刷新接口 |
| `query.ts` | 4 | 1 | 复制传入消息数组，隔离桌面端追加消息产生的影响 |
| `tools.ts` | 9 | 8 | 调整默认工具注册，Task 系列工具注册被注释 |
| `tools/FileReadTool/FileReadTool.ts` | 1 | 1 | 改为引用仓库根目录的日志路径模块 |
| `utils/desktopMessages.ts` | 59 | 0 | 新增历史记录到桌面消息的转换逻辑 |
| `utils/errorLogSink.ts` | 1 | 1 | 改为引用仓库根目录的日志路径模块 |
| `utils/imagePastePortable.ts` | 109 | 0 | 新增便携的图片粘贴元信息处理逻辑 |
| `utils/log.ts` | 2 | 2 | 调整日志路径引用，清理未使用导入 |
| `utils/logPaths.ts` | 0 | 14 | 删除目录内的日志路径模块 |
| `utils/processUserInput/processDesktopAttachments.ts` | 157 | 0 | 新增桌面附件和粘贴图片处理 |
| `utils/sessionHistory.ts` | 180 | 0 | 新增独立于 Agent runtime 初始化的历史会话读取 |
| `utils/sessionStorage.ts` | 1 | 2 | 用固定命令名集合替代对 `COMMANDS` 的依赖 |
| `utils/settings/desktopConnection.ts` | 94 | 0 | 新增桌面模型连接配置的读取、校验和保存 |
| **合计** | **966** | **415** | **20 个文件变化** |

## 主要行为变化

### 权限检查与任务状态解耦

权限检查主体移入 `createCanUseTool.ts`，桌面 worker 可以直接使用这部分逻辑，React Hook 保留包装职责。

`useTaskV2.ts` 不再依赖 React Hook 和终端 AppState，改为导出可订阅的任务存储，以及任务快照、主动刷新接口。任务列表 ID 变化时重置隐藏状态并切换文件观察目录；全部可见任务完成后仍延迟 5 秒清空并隐藏。

任务视图由 TSX 改为 Vue，保留待处理、进行中、完成、阻塞的图标状态。旧组件中的终端尺寸裁剪、统计文字、活动描述和阻塞说明等展示逻辑没有原样保留。

### 桌面附件与历史会话

`processDesktopAttachments.ts` 处理文件路径和粘贴图片：支持图片读取、缩放及存储，预读指定类型的小型文本文件，并为其他附件提供路径引用。图片元信息作为单独的元消息构造，恢复显示时清理相关标记。

`sessionHistory.ts` 可以在不初始化 Agent runtime 的情况下枚举历史会话、读取标题和工作目录，并加载指定会话。恢复时沿最新有效消息链处理分支和被移除记录，同时补回有效工具调用对应的兄弟工具结果记录。

`desktopMessages.ts` 将记录转换成桌面端使用的用户消息、助手文本、思考内容和工具卡片；关联工具调用与结果，并把历史中没有结果的工具调用标记为已取消。

### 模型连接设置

`desktopConnection.ts` 从用户配置、项目配置和本地项目配置读取连接信息，并提供 OpenAI / Anthropic 配置保存入口。保存前校验服务类型、模型名称、地址和密钥，写入用户级 `settings.json`，同步对应服务的环境变量字段。

### 请求消息与提示词

`query.ts` 将 `params.messages` 浅拷贝到本轮内部状态，避免桌面消费者向原数组追加产出消息时，影响后续模型请求并造成工具调用或结果重复。

系统提示词增加环境信息和自然、简短的进度更新要求；用户上下文启用当前日期，Git 状态计算不再被提前返回空字符串跳过。新增 `systemPromptSection()` 用于创建可缓存的提示词片段。

### 日志路径与命令依赖

删除 `utils/logPaths.ts`，相关文件改用仓库根目录的 `logPaths` 模块。`sessionStorage.ts` 不再导入 `COMMANDS`，改用固定的内置命令名集合，减少对命令模块依赖链的引入。

## 当前未提交的工具配置

比较时，`agent/src/` 中只有 `tools.ts` 存在未提交修改。相对于 HEAD：

- 启用 `GlobTool`、`GrepTool`、`FileEditTool`、`FileReadTool`、`FileWriteTool`。
- 启用 `AskUserQuestionTool`。
- 注释默认注册的 `WebSearchTool`、`WebScrapeTool`。
- `PowerShellTool` 保持启用；`BashTool` 和 Task 系列工具的默认注册仍被注释。

相对于首次迁入提交，文件读写搜索工具和提问工具原本就已注册；累计差异中更明显的功能变化是 Task 系列工具注册被注释。Web 工具当前只有导入，没有加入默认工具数组。

## 值得后续检查的地方

- `prompts.ts` 中新增的 Windows 环境提示仍要求使用 Unix shell 语法，与当前默认启用的 PowerShell 工具存在不一致。
- 删除 `TaskListV2.tsx`、移除 React 任务 Hook 后，保留的终端代码是否仍引用旧接口，需要另行检查。
- `sessionStorage.ts` 的内置命令名变成固定集合，后续新增或调整命令时需要同步维护。

以上为 Git 差异分析，不代表已验证这些改动的运行兼容性。本次未修改运行代码，也未运行构建或交互测试。

## 复查命令

在仓库根目录执行：

```powershell
# 仓库最早提交与当前工作区
git diff --stat d3959d7 -- agent/src

# 首次迁入 Agent 与当前工作区
git diff --stat 77d6e8a -- agent/src
git diff --numstat 77d6e8a -- agent/src
git diff 77d6e8a -- agent/src

# 仅查看尚未暂存的运行代码修改
git diff -- agent/src/tools.ts
```

本文创建后，上述命令的统计可能随后续修改而变化；未跟踪的文件不会出现在普通 `git diff` 中。
