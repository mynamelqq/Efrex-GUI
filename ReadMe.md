# Efrex Code

Efrex Code 是从 ChatUI-CLI 迁移而来的桌面 AI 代码助手。Vue 负责交互，Electron 主进程管理整个应用的会话，独立的 Bun worker 执行模型请求和工具调用。

**会话的生命周期比窗口和 worker 都长。** 切换项目或隐藏窗口时，任务仍能继续。空闲 worker 被回收后，下次发送可以从对话记录恢复上下文。应用退出后，未完成的任务需要用户重新发起。

## 进程如何协作

```text
Vue 3 · src/App.vue + src/composables/
  │ window.agent 等接口
  ▼
preload.cjs ── Electron IPC ──► index.js + desktop/
                                ├─ agent-host.mjs     配置、历史、项目与技能
                                ├─ SessionRepository  会话快照、选中项与草稿
                                └─ SessionProcessManager
                                     │ worker-transport.js
                                     │ stdin ↓ 命令   stdout ↑ 事件（JSON Lines）
                                     ▼
                               agent/desktop/worker.ts
                                     └─ agent/src/query.ts → 模型与工具
```

桌面端有两条复用 Agent 代码的路径。

- **主进程直接调用**。[host-api.ts](agent/desktop/host-api.ts) 将兼容 Node 的能力导出为具名函数，构建到 `dist/agent-host.mjs`。读取历史、重命名会话、保存模型连接、查询项目上下文等操作都能独立完成，无需启动会话 worker。
- **会话 worker 执行**。[worker.ts](agent/desktop/worker.ts) 直接引用 `agent/src/`，维护模型上下文，处理工具、权限、提问和对话记录。主进程启动子进程时将工作目录设为项目目录，通过 `EFREX_DESKTOP_SESSION_ID` 绑定会话。

渲染层通过 [preload.cjs](preload.cjs) 暴露的接口访问桌面能力。会话走 `window.agent`，文件选择、工作区文件、侧栏终端和窗口控制分别走 `fileDialog`、`workspaceFiles`、`sidebarTerminal` 和 `windowControls`。

## 一条消息如何执行

### 1. 打开会话与预热

[SessionProcessManager](desktop/session-manager.js) 用项目真实路径和会话 UUID 组成 `sessionKey`，Windows 下路径统一转为小写。打开新对话时优先复用同项目尚未开始的会话，有草稿的优先。新建时立即分配 UUID。

历史列表先注册元数据。打开会话时，`ensureLoaded()` 通过 Host 读取正文，同一会话的并发读取共享一次加载。**界面加载历史和 worker 恢复上下文是两步**。前者让用户看到消息，后者通过 `initialize` 的 `resume` 参数让 Agent 接着上次的对话工作。

[useSessionStore.js](src/composables/useSessionStore.js) 会延迟请求预热当前会话。调度器只为最近选中的会话保留一个预热进程，有正式任务排队或没有空位时跳过。发送和预热共享初始化过程，预热失败后发送时可以重试。

### 2. 提交与两层排队

| 队列 | 何时进入 | 如何继续 |
| --- | --- | --- |
| [渲染层消息队列](src/composables/useMessageQueue.js) | 同一会话忙碌时继续输入 | 消息暂存在该会话的 `queuedMessages`，会话空闲后依次提交 |
| [主进程调度队列](desktop/session-manager.js) | 主进程接受一轮新任务 | `drain()` 按 FIFO 调度各会话，复用已有 worker 或分配新进程 |

[主进程](index.js) 在 `agent:send` 中校验输入、粘贴图片以及当前窗口获准使用的附件路径。管理器按 `submissionId` 去重，同一会话重试已接受的提交会得到原结果。每次新提交生成独立的 `runId`。同一会话已有活动任务时，管理器拒绝另一轮直接提交。

默认最多 **6 个会话 worker**，预热和空闲进程也占用名额。空闲 **10 分钟**后回收。队首任务需要新进程且名额已满时，优先回收空闲进程。如果所有进程都在工作，队首任务继续等待。

### 3. 执行、等待与取消

```text
submitted → queued → starting → running ⇄ waiting
                                   │
                                   ├─ done / cancelled → idle
                                   ├─ error            → error
                                   └─ exit             → interrupted
```

- **启动**。主进程等待 worker 就绪，完成 `initialize`，同步 `set_permission_mode`，再下发 `send`。普通消息进入 `query()` 循环。手动 `/compact` 走上下文压缩分支，需要已有消息且不能携带附件。
- **等待**。工具授权或用户提问会让会话进入 `waiting`，此时仍占用 worker。回复须匹配当前 `runId` 和待处理请求 ID。所有待处理请求解决后才回到 `running`。
- **取消**。排队或启动中的任务由主进程直接撤销。已运行或正在等待的任务通过 `cancel` 通知对应 worker。任务结束后调度器继续处理队列。

### 4. 流式事件如何更新界面

主进程将事件封装成 `{ sessionKey, runId, seq, event }`，先更新自己的会话状态，再广播给渲染层。两端共用 [session-state.js](src/session-state.js) 的 `reduceSessionEvent()`，由 [conversation.js](src/conversation.js) 把文本、推理、工具调用和结果组织成可显示的消息。

- `sessionKey` 决定更新哪条会话，切换页面不会改变后台事件的归属。
- `runId` 区分同一会话的不同轮次，`submitted` 建立新轮次，旧轮次的迟到事件会被忽略。
- `seq` 在每个会话内单调递增。渲染层丢弃重复或过期事件，合并快照时保留本地草稿、排队消息和滚动位置。

## 哪些状态可以恢复

| 场景 | 恢复机制 |
| --- | --- |
| 切换会话或关闭到托盘 | 主进程继续调度，worker 继续执行。托盘菜单中的“退出”才会触发应用清理 |
| 渲染页面重载 | `agent:snapshot` 返回活动会话的完整状态、选中项和草稿。非活动会话可省略正文，打开时再取 |
| worker 回收后续聊 | worker 从 Agent 保存的对话记录（transcript）恢复模型上下文 |
| 应用重新启动 | 从桌面快照恢复会话索引和草稿。上次仍处于活动状态的任务标记为 `interrupted`，不会自动重放 |

[SessionRepository](desktop/session-repository.js) 在 Electron 的 `userData/session-state/` 下维护 `sessions.json`，草稿图片单独存放在 `draft-images/`。快照采用临时文件替换写入。完整对话记录由 worker 通过 [sessionStorage.ts](agent/src/utils/sessionStorage.ts) 写入，桌面快照只保存恢复界面所需的信息。

**排队消息的恢复取决于提交到了哪一层。** 主进程已接收、仍在 `queued` 或 `starting` 的提交可从检查点恢复为草稿。仅在渲染层 `queuedMessages` 中等待的追问保存在内存中，重启后不会恢复。

项目信任和工具授权分别处理。主进程检查工作区信任状态，worker 按本轮权限模式处理工具请求。恢复快照或历史时，`bypassPermissions` 会回到 `default`。

## 本地开发与验证

准备 Node.js、npm 和 Bun，在仓库根目录执行。

```bash
npm install
npm start
```

`npm start` 通过 `prestart` 安装锁定的 Agent 依赖，随后构建渲染层和 Host 模块并启动 Electron。单独运行构建或测试前，可先执行 `npm run agent:install`。

| 命令 | 用途 |
| --- | --- |
| `npm run dev` | 构建 Host 并启动 Vite。Electron 可通过 `VITE_DEV_SERVER_URL` 加载开发页面 |
| `npm run build` | 构建 Vue 页面和 Host 模块 |
| `npm run agent:compile` | 将 worker 编译为独立的 `desktop-worker.exe` |
| `npm run test:sessions` / `npm run test:host` | 验证会话机制和 Host 接口 |
| `npm run agent:test` / `npm run test:electron` | 验证 worker 行为和 Electron 会话流程 |
| `npm run test:workspaces` / `npm run test:workspace-ui` / `npm run test:skills` | 验证工作区、桌面交互和技能 |
| `npm run package:portable` / `npm run package:win` | 生成 Windows x64 便携包或 NSIS 安装包，输出到 `release/` |

[worker-transport.js](desktop/worker-transport.js) 优先使用 `EFREX_WORKER_PATH` 指定的程序，其次查找安装包内的 `agent-worker/`。开发环境通常由 Bun 直接运行 TypeScript 入口，可用 `EFREX_BUN_PATH` 指定 Bun。找不到 Bun 时再尝试本地编译产物。

## 修改机制时从哪里入手

- 改界面交互先看 [App.vue](src/App.vue)、[composables](src/composables/) 和 [Vue 组件](src/components/)。渲染层通过 IPC 调用桌面能力。
- 改会话调度先看 [session-manager.js](desktop/session-manager.js)。新增事件时同步检查两端共享的状态处理和消息展示。
- 改模型或工具行为先看 [worker.ts](agent/desktop/worker.ts) 和 [Agent 核心](agent/src/)。主进程需要复用的函数按 [Host API 约定](agent/desktop/HOST_API.md) 导出。
- 仓库规范见 [AGENTS.md](AGENTS.md)，会话接入的设计背景见 [AGENT_SESSION_FLOW.md](AGENT_SESSION_FLOW.md)。
