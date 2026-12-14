# Electron 主进程复用入口

`host-api.ts` 是主进程导入 `agent/src` 的唯一入口。根目录运行 `npm run build` 时，Bun 会将它打包成 `dist/agent-host.mjs`；`index.js` 直接导入该文件。只需读取配置、会话或其他本地数据的 IPC 应在主进程调用这里导出的函数，无需启动 Agent 工作进程。

新增导出时，先确认依赖链能在 Node/Electron 中运行，不在模块加载时修改工作目录或启动 Agent，也不依赖 `bun:*`、Ink/React UI 或原生 `.node` 模块。用 `npm run test:host` 验证打包后的 Node 模块。需要执行模型请求、工具或维护会话状态的代码继续放在隔离的 `worker.ts` 中。

设置文件仍是原有的 `Efrex_CONFIG_DIR/settings.json`（默认 `~/.efrex/settings.json`）。主进程每次从磁盘读取，避免长驻进程的配置缓存；运行中的工作进程通过现有的设置文件变更检测刷新自身状态。

`isDesktopWorkspaceTrusted` / `trustDesktopWorkspace` 使用同一配置目录中的 `trusted-workspaces.json` 保存用户明确批准的真实目录路径。目录选择、最近项目和历史索引只提供候选目录，不构成信任；主进程在创建、加载会话、预热及其他项目操作前检查批准记录，前端仅在用户确认后调用信任 IPC。

`loadDesktopSession(workspace, sessionId)` 是只读历史入口；解析消息链并调用纯函数 `desktopMessages.ts` 生成展示消息，不调用 `processResumedConversation`，不切换 cwd 或初始化 runtime。真正续聊仍由会话专属 worker 执行恢复。主进程的活动会话投影与 renderer 共用 `src/session-state.js`，这两个纯 JavaScript 模块需随 Electron 包发布。
