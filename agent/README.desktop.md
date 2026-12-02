# CLI 核心迁移状态

对话界面按一条用户消息和一条助手消息组织每轮内容。助手消息内的“思考过程”可展开查看推理、阶段性文本和工具调用；工具结果再次展开。流式正文显示在思考过程下方，运行中的用时动态更新。结束后显示复制与 Token、耗时详情。历史恢复从原 transcript 重新组装相同的 step 和工具层级；用户上滑查看历史时停止自动滚动。附件预读时显示独立的读取状态。

本目录复制自 `F:\ChatUI-Cli` 的源码、workspace 包及构建配置，保持原路径和 TypeScript import 结构。`src/query.ts`、`src/services/`、`src/utils/settings/`、`src/tools.ts` 和各 workspace 包是后续 Electron 主进程适配的基础。

Electron 现在通过 `desktop/worker.ts` 调用原 `query()` 和 `processUserInput()`，并把事件发给 Vue。CLI 的 `index.tsx`、`QueryApp.tsx`、`launcher.tsx` 及 Ink 组件一并保留，作为现有交互语义的参考。桌面版已有流式消息、在对话内按工具调用、输入参数、执行结果分层展开的详情、单次工具确认、`AskUserQuestion`、请求取消、CLI transcript 写入与会话列表/恢复；恢复后可继续在原会话对话。工具执行结果在实时消息与恢复后的会话中均完整保留，由用户在消息内展开查看。助手文本以安全的 Markdown 显示，网页链接交由系统浏览器打开。工作进程写入 transcript 时沿用上一条消息的父节点，保留完整的工具调用链。桌面版使用 CLI 的 MCP 配置与连接模块装载工具。复制来的 `tools.ts` 已启用原有的 Glob、Grep、Read、Write、Edit 和 PowerShell，实现真实的代码检索与修改。选中的常见文本文件（128 KiB 内）及图片（10 MiB 内）会进入模型请求，其他文件只提供路径供工具读取。Vue 首页和对话页采用统一的项目侧栏、居中内容区和底部输入区，不显示演示统计。侧边栏的模型连接面板使用 CLI 原 `updateSettingsForSource('userSettings')` 写入用户配置，支持 OpenAI 兼容接口和 Anthropic 接口；密钥只写入工作进程，读取状态不回传密钥内容。插件、其他配置项界面及 Ink 专用命令交互仍需适配。

桌面工作进程调用原实现的 `getSettingsWithErrors`、`applySafeConfigEnvironmentVariables`、`changeDetector` 和 `applySettingsChange`。配置文件的缓存、失效与权限规则刷新由 CLI 核心负责；设置变化后重新计算配置注入的环境变量（包括已从设置中删除的键）、刷新当前模型并清理请求客户端缓存，确保下一次请求使用新的 API 地址。为应对部分 Windows 环境中文件监听事件缺失，桌面进程每两秒核对一次配置文件时间戳，并在发送任务前再次检查。各级 `.mcp.json` 变化时使用原 MCP 配置和连接模块清理旧连接并重载工具；正在执行的请求完成后再重载。用户可在首页及对话输入区选择工作目录；首次发送前必须选择目录，切换后桌面窗口保留，后台工作进程按新目录重新初始化，使项目设置、权限、MCP 和会话存储都来自该目录。IPC 发送前核对目标目录与实际工作进程，目录切换时终止旧进程并结束其启动等待，避免请求落到另一目录。侧边栏随之显示新目录的会话列表。

复制源码时未带入 `node_modules`、构建产物或本地配置。开发运行依赖 Bun；`npm start` 会先执行 `bun install --frozen-lockfile` 并优先运行工作进程的 TypeScript 源码。`npm run package:portable` 会编译独立的 Windows 工作进程、解包 Electron，并生成 `release/Efrex-Code-Windows-x64.zip`；解压后直接运行 `win-unpacked/Efrex Code.exe`，目标机器不需要安装 Bun。`npm run package:win` 用于生成 NSIS 安装程序，首次构建需要下载 NSIS 辅助工具；当前环境无法解析 GitHub，因此安装程序构建尚未验证。`npm run agent:test` 使用本地模拟模型端点验证原 `query()` 的流式回复、IPC 桥接、会话恢复、权限拒绝、提问回答和配置刷新。
