# Efrex 项目机制与调用链报告

> 依据 2026-12-11 工作区当前源码整理。本文描述已经实现的行为；文件中的代码注释与旧版说明若有差异，以实际实现为准。本文仅做源码分析，没有运行应用或测试。

## 1. 先理解整体结构

这是一个 Electron + Vue 3 桌面 Agent 客户端。Vue 负责交互和展示，Electron 主进程负责桌面能力、输入校验和任务调度，独立 Worker 负责模型请求、工具执行和真实对话上下文。

```mermaid
flowchart TD
  UI[Vue 组件 / App.vue] --> Store[useSessionStore]
  UI --> Bridge[preload.cjs / window.agent 等]
  Store --> Bridge
  Bridge -->|ipcRenderer.invoke| Main[index.js / ipcMain.handle]
  Main --> Manager[SessionProcessManager]
  Main --> Repo[SessionRepository]
  Main --> Host[dist/agent-host.mjs]
  Host --> Disk[配置 / 历史 JSONL / 图片文件]
  Manager --> Transport[worker-transport.js]
  Transport -->|stdin JSON 行命令| Worker[agent/desktop/worker.ts]
  Worker --> Runtime[agent/src / query / tools / providers / MCP]
  Worker --> Transcript[Agent transcript JSONL]
  Worker -->|stdout JSON 行事件| Transport
  Transport --> Manager
  Manager -->|subscribe / agent:event| Bridge
  Bridge -->|onEvent callback| Store
  Store --> UI
```

主进程和渲染器各自持有一份用于展示的会话状态，双方使用同一个 `reduceSessionEvent()` 更新状态。Worker 中的 `messages` 才是模型和工具使用的完整 Agent 消息上下文，不能把它与 Vue 的展示消息数组混为一谈。

前端不会直接调用 `session-manager.js` 或 Worker。前端所有跨边界操作都经过 Preload 暴露的方法。

## 2. 文件职责与阅读顺序

| 文件 | 核心职责 |
| --- | --- |
| [index.js](index.js) | Electron 生命周期、窗口/托盘、全部 IPC handler、路径授权、连接设置、组装 Manager 和 Repository |
| [preload.cjs](preload.cjs) | 用 `contextBridge` 向 Vue 暴露受控 API；把 API 调用转换为 IPC；把主进程事件转换为回调 |
| [src/App.vue](src/App.vue) | 页面编排、初始化订阅、工作区切换、发送/取消、权限与提问交互、设置面板 |
| [src/composables/useSessionStore.js](src/composables/useSessionStore.js) | 多会话 Map、快照安装、事件归并、草稿保存、发送保护、当前会话选择 |
| [src/session-state.js](src/session-state.js) | 主进程与前端共享的会话结构及事件 reducer |
| [src/conversation.js](src/conversation.js) | 将流式事件和历史消息转换为界面展示结构 |
| [desktop/session-manager.js](desktop/session-manager.js) | 会话身份、历史懒加载、提交去重、FIFO 调度、Worker 生命周期、事件封装 |
| [desktop/worker-transport.js](desktop/worker-transport.js) | 启动子进程、JSON 行编解码、requestId/ack、超时与进程树回收 |
| [desktop/session-repository.js](desktop/session-repository.js) | 桌面会话元数据、草稿、内嵌图片缓存和中断恢复 |
| [agent/desktop/worker.ts](agent/desktop/worker.ts) | 桌面 Agent 适配层；初始化 runtime、恢复上下文、处理命令、执行 query、输出事件 |
| [agent/desktop/host-api.ts](agent/desktop/host-api.ts) | 主进程复用 Agent 纯工具的统一导出入口 |
| [agent/desktop/HOST_API.md](agent/desktop/HOST_API.md) | 主进程与 Agent runtime 的边界说明 |
| [agent/src/query.ts](agent/src/query.ts) | 模型与工具的 Agent 主循环 |

推荐先读 `preload.cjs → index.js 的 agent:* handlers → useSessionStore → session-manager → worker-transport → worker.ts`，最后深入 `agent/src`。

## 3. 两种通信与三种“完成”

### 3.1 Vue 与 Electron：IPC

请求型 API 示例：

```js
// Vue
await window.agent.cancel({ sessionKey, runId })

// preload.cjs：方法名和 IPC 通道通过这里显式关联
cancel: payload => ipcRenderer.invoke('agent:cancel', payload)

// index.js
ipcMain.handle('agent:cancel', (event, payload) => {
  const session = targetSession(event, payload)
  return manager.cancel(session.sessionKey, payload.runId)
})
```

`invoke()` 返回 Promise。handler 返回值成为它的结果；handler 抛错或返回 rejected Promise 时，前端收到拒绝。

事件型 API 则在初始化时注册一次，之后由 Electron 触发：

```js
// App.vue：调用注册方法，传入业务回调，保存清理函数
unsubscribeFlush = window.agent?.onFlushDrafts(() => store.flushDrafts())

// preload.cjs：onFlushDrafts 内部注册 listener
ipcRenderer.on('agent:flush-drafts', listener)

// index.js：随后某个时刻发送事件，Electron 自动执行 listener
win.webContents.send('agent:flush-drafts')
```

`onFlushDrafts` 是 JavaScript API 名，`agent:flush-drafts` 是事件通道名；两者由 Preload 的代码连接。发送事件时不需要再次调用注册方法。`onEvent`、`onFocus` 同样如此。

### 3.2 Manager 与 Worker：标准输入/输出

这里使用 `child_process.spawn()`，没有使用 Electron IPC，也没有使用 `child.send()`。

- 主进程往 Worker 的 stdin 写入一行 JSON：`{ type, ...payload, requestId }`。
- Worker 往 stdout 写入一行 JSON；transport 按换行切分并解析。
- `ack` 按 `requestId` 找到对应 Promise；`error` 字段使 Promise 拒绝。
- 其他事件交给 Manager 回调；stderr 只保留最后 2000 字符用于进程退出诊断。
- 启动等待 `ready` 最多 60 秒；每条 command 等待 ack 最多 60 秒。

### 3.3 必须区分的时间点

| 信号 | 实际含义 |
| --- | --- |
| `window.agent.send()` resolve | Manager 已接受提交并入队，返回 `{ sessionKey, runId, submissionId }` |
| Worker 的 `send` ack | Worker 的命令入口已处理发送命令；模型任务仍异步执行 |
| Worker 的 `done / cancelled / error` | 本轮 Agent 执行结束，Manager 和前端才能结束运行状态 |

不能通过 `await window.agent.send()` 判断模型回答已经完成。

## 4. 应用启动与前端初始化

### 4.1 主进程启动

1. 模块加载时创建 Manager、注册订阅和 IPC handlers。Manager 此时不启动 Worker。
2. 获取单实例锁；第二个实例通过 `second-instance` 唤起已有窗口。
3. `app.whenReady()` 读取 `userData/workspaces.json`，恢复已记住的工作区。
4. 创建 Repository，读取 `userData/session-state/sessions.json` 并恢复草稿。
5. 根据保存的会话元数据执行 `manager.create()`。上次仍为 `queued / starting / running / waiting` 的会话标为 `interrupted`，不会自动重新执行。
6. 将尚未执行的提交恢复到草稿，checkpoint 后创建托盘和窗口。
7. 开发时可加载 `VITE_DEV_SERVER_URL`；否则加载 `dist/index.html`。窗口启用 `contextIsolation`，使用 `preload.cjs`。

### 4.2 App.vue 挂载

1. `useSessionStore(window.agent)` 创建响应式 Map，先加入本地 `home` 占位会话。
2. `onMounted()` 注册键盘、`onEvent`、`onFocus`、`onFlushDrafts`。
3. `refreshHistory()` 调用 `agent.history()`，将历史索引安装到 Store。
4. `store.initialize()` 调用 `agent.snapshot()`，安装主进程会话快照，恢复草稿和附件，初始化 revision 与签名。
5. 优先处理 `snapshot.focus`；否则尝试恢复上次工作区中带草稿的会话，或打开该工作区的未开始会话。

先订阅再读取快照，可以接住初始化期间产生的事件。未知会话的事件暂存于 `pending`，会话安装后补回；`seq` 用来阻止重复或旧事件覆盖新状态。

组件卸载时清理订阅、键盘监听及 ResizeObserver，并发起草稿刷新。

## 5. index.js 全部 IPC handle 清单

以下 API 均在 `preload.cjs` 映射。`targetSession(event, payload)` 先 `manager.get(payload.sessionKey)`，再按发起窗口校验该会话工作区。

### 5.1 窗口与系统能力

| IPC 通道 | 前端入口 | 主进程处理与返回 |
| --- | --- | --- |
| `window:is-maximized` | `windowControls.isMaximized()` | 从 `event.sender` 找所属窗口，返回是否最大化；无窗口为 false |
| `window:minimize` | `windowControls.minimize()` | 最小化所属窗口，无业务返回值 |
| `window:toggle-maximize` | `windowControls.toggleMaximize()` | 最大化/还原，返回切换后的布尔值；找不到窗口返回 false |
| `window:close` | `windowControls.close()` | 调用窗口 `close()`；未退出时被 close 监听器拦截为“刷新草稿并隐藏” |
| `link:open-external` | `agent.openExternal(url)` | 只接受合法 HTTP/HTTPS URL，通过 `shell.openExternal()` 打开，成功返回 true，格式不合法返回 false |
| `workspace:open-folder` | `agent.openWorkspaceFolder(workspace)` | 授权并规范化工作区，调用 `shell.openPath()`；无错误字符串返回 true |

窗口按钮由 `WindowBar.vue` 等界面入口触发；外部链接和目录打开最终都由主进程调用系统能力。

### 5.2 创建、历史、快照和草稿

| IPC 通道 | 前端入口与参数 | 主进程 / Manager / Repository 的处理 |
| --- | --- | --- |
| `agent:create` | `agent.create({ workspace })`，由 `store.create()` 调用 | 退出中拒绝；授权工作区；`manager.openDraft()` 优先复用该工作区尚未开始且有草稿的会话，否则复用其他未开始会话或创建新会话；checkpoint 并返回深拷贝 |
| `agent:load` | `agent.load({ sessionKey })`，由 `store.select()` 调用 | `targetSession()` 后 `manager.load()`；已有加载结果直接返回；持久化历史通过 host-api 读取，无需 Worker |
| `agent:snapshot` | `agent.snapshot()`，由 `store.initialize()` 调用 | 返回 `{ sessions: manager.snapshot(), focus: pendingFocus, drafts: repository.snapshotDrafts() }` |
| `agent:focus-ack` | `agent.focusAck()` | 清空 `pendingFocus`；App 完成通知定位后调用 |
| `agent:draft` | `agent.saveDraft({ key, draft })` | 非 home 草稿校验对应会话；`repository.saveDraft()` 校验 revision，编码草稿并落盘 |
| `agent:drafts-flushed` | Preload 自动 invoke | 根据 `event.sender.id` 调用退出等待回调；不经过 Manager |
| `agent:history` | `agent.history()`，由 `refreshHistory()` 调用 | `loadDesktopHistory()` 读取磁盘索引；重建窗口的 historySessions 授权索引；`manager.registerHistory()` 安装元数据并广播；按日期排序返回 |

`agent:create` 不一定产生新 ID，也不会启动模型。`agent:load` 只加载展示历史；真正恢复 Agent 内存上下文发生在下次发送、启动 Worker 时。

### 5.3 执行、取消、授权与回答

| IPC 通道 | 前端入口与参数 | 主进程与 Manager 的处理 |
| --- | --- | --- |
| `agent:send` | `agent.send({ sessionKey, text, attachments, images, submissionId, rawDraft })` | 退出中拒绝；校验工作区、文本/图片/附件；构造展示图片；`manager.send()` 接受提交并排队 |
| `agent:cancel` | `agent.cancel({ sessionKey, runId })` | 校验会话后 `manager.cancel()`；排队/启动中直接取消并回收 Worker；运行中发 Worker `cancel` |
| `agent:permission` | `agent.permission({ sessionKey, runId, id, allowed })` | id 必须为字符串、allowed 必须为布尔值；`manager.reply(..., 'permission', ...)`，匹配运行与待授权请求 |
| `agent:permission-mode` | `agent.setPermissionMode({ sessionKey, mode })` | 仅允许 `default / plan / acceptEdits / bypassPermissions`；`manager.setPermissionMode()` 向已初始化 Worker 发送命令并更新状态 |
| `agent:answer` | `agent.answer({ sessionKey, runId, id, answers })` | id 为字符串，answers 为对象或 null；`manager.reply(..., 'answer', ...)`，匹配待回答请求 |

发送入口具体校验：文本不是字符串时视为空；文本超过 50000 字符拒绝；文本、路径附件、图片同时为空时拒绝。`validateDesktopPastedImages()` 校验内嵌图片。所有路径附件必须出现在当前窗口 `selectedPaths` 授权集合中。主进程还会读取图片类型附件的预览，加入 `displayImages` 供会话展示。

### 5.4 连接设置

| IPC 通道 | 前端入口 | 处理方式 |
| --- | --- | --- |
| `agent:settings:read` | `agent.readSettings({ workspace })` | 授权工作区；直接调用 host-api 的 `readDesktopConnection()`；通过当前窗口的 `agent:event` 推送设置快照或 `settings_error` |
| `agent:settings:save` | `agent.saveSettings({ workspace, provider, model, baseUrl, apiKey })` | 授权工作区；provider 只允许 openai/anthropic，其余指定字段必须为字符串；`saveDesktopConnection()` 写配置；推送快照和 `settings_saved`，失败推送 `settings_error` |

设置读取和保存的业务结果通过事件返回，不能只看 invoke 的 resolve。参数校验位于 try 之前，校验失败也可能直接让 invoke 拒绝，由 App 的 catch 展示错误。

App 对不带 `sessionKey` 的设置事件按 `workspace` 匹配当前工作区，更新模型标签、设置快照、保存中状态和错误。当前设置入口直接在主进程读写，不通过 Worker 的 `get_settings / save_settings` 命令。

### 5.5 附件与剪贴板

| IPC 通道 | 前端入口 | 处理方式与返回 |
| --- | --- | --- |
| `dialog:pick-attachment` | `fileDialog.pickFiles()` / `pickFolder()` | 文件支持多选，目录为单选；登记 selectedPaths；目录还登记 selectedWorkspaces 并记住；取消返回 []，否则返回路径数组 |
| `file:authorize-pasted` | `fileDialog.authorizePastedPaths(paths)` | 必须为数组；按图片数量上限截断；`inspectDesktopAttachmentPath()` 检查并登记路径；返回有效元数据数组 |
| `file:read-image-preview` | `fileDialog.readImagePreview(path)` | 仅允许已授权路径；读取图片元数据/预览，不合法返回 null |
| `clipboard:read` | `fileDialog.readClipboard()` | 优先读取剪贴板图片，转换 PNG 并检查尺寸上限；否则 Windows 尝试 FileNameW 文件路径，检查并授权；返回 image/file 对象或 null |

`fileDialog.getPathForFile(file)` 由 Preload 的 `webUtils.getPathForFile()` 本地完成，没有对应的 ipcMain.handle。

## 6. 发送一条消息的完整过程

```mermaid
sequenceDiagram
  participant UI as ChatComposer / App
  participant S as SessionStore
  participant M as index.js / Manager
  participant T as Transport
  participant W as Worker
  UI->>S: send(target, payload)
  S->>M: agent:send + submissionId + rawDraft
  M->>M: 校验 / load / 去重 / submitted / 入队
  M-->>S: agent:event(submitted)
  M-->>S: 接受结果 {runId,...}
  S->>S: 清除本次草稿并 flush
  M->>T: 按名额 launch
  T->>W: 启动进程（必要时）
  W-->>T: ready
  T->>W: initialize(sessionId,resume)
  W-->>T: ack
  T->>W: set_permission_mode
  W-->>T: ack
  M-->>S: status running
  T->>W: send(text,attachments,images,runId)
  W-->>T: ack（长任务独立执行）
  loop 模型与工具循环
    W-->>T: event / tasks / permission_request 等
    T-->>M: Worker event
    M-->>S: agent:event({sessionKey,runId,seq,event})
    S-->>UI: 响应式状态变化
  end
  W-->>T: done / cancelled / error
  T-->>M: 终止事件
  M-->>S: 归并状态并广播
```

### 6.1 前端准备

`ChatComposer.vue` 将输入与附件组装后 emit `send`；App 的 `send()` 检查当前忙碌/历史加载状态以及空输入。home 没有工作区时弹出选目录框，调用 `store.create()`，把 home 草稿与附件迁到真实会话。

`store.send()` 进一步检查运行状态、正在提交集合 `sending`、附件是否缺失或需要重新授权。它保存 `rawDraft` 快照并生成 `crypto.randomUUID()` 作为 `submissionId`。

请求被 Manager 接受后，只有当前文本仍等于提交文本才清空输入；附件只移除这次提交的 ID，保护用户在等待期间新增的内容。随后 `nextTick()` 和 `flushDrafts()` 持久化新草稿状态。失败保留输入并设置会话错误。

### 6.2 Manager 接受与调度

`manager.send()` 按以下顺序工作：

1. 检查是否退出及 submissionId 是否有效。
2. 用 submissions Map 检查重复提交，同一 ID 同一会话返回原结果，跨会话使用则拒绝。
3. `await load(key)` 后再次去重，处理并发发送期间的竞态。
4. 当前会话 active 时拒绝。
5. 创建 runId，记录 pendingSubmission，发出 `submitted`，放入 FIFO 队列并启动 `drain()`。
6. 立即返回接受结果。

`drain()` 默认最多保有 4 个 Worker。已有空闲 Worker 可以复用；名额满时优先回收空闲进程；全部忙碌时让队首等待。状态不是 queued 的项会被移除。正在回收的 Worker 退出后才释放名额。

`launch()` 等待 ready，首次使用时 initialize（已有持久化历史则 resume），下发权限模式，再进入 running 并发 send。每个 await 后检查 runId 和状态，避免取消后的旧启动流程继续发送。

### 6.3 Worker 中实际做什么

Worker 启动时绑定 `EFREX_DESKTOP_SESSION_ID`，在该会话工作区运行 `setup()`，初始化配置、AppState、文件缓存、权限桥接、任务订阅、MCP 和技能命令。

`send()` 执行过程：

1. 防止并发发送或恢复期间发送，扫描配置错误，创建本轮 AbortController。
2. 等待技能命令加载，组装内置工具与当前 MCP 工具，创建 toolUseContext。
3. `prepareAttachmentInput()` 处理路径附件和粘贴图片，发出附件加载事件。
4. `processTextPrompt()` 转换用户输入；附加图片元数据，必要时直接结束。
5. 把输入加入完整 messages，并 `recordTranscript()`；发 `session_active`，Manager 将会话标为 persisted。
6. 构造系统提示词、用户与系统上下文，遍历 `query()` 异步生成器。
7. 用户/助手的完整消息写入 messages 和 transcript；每个 query 事件以 `{ type: 'event', event }` 输出。
8. 统计 token，flush transcript，刷新历史索引；在 finally 释放 controller 并输出本轮结束事件。

`agent/src/query.ts` 继续调用模型流接口 `queryModelWithStreaming`，并通过 StreamingToolExecutor / 工具编排执行工具，将工具结果接入后续模型循环。权限检查通过 Worker 提供的 `canUseTool`，因此需要人类回答时可以挂起，等待 GUI 的回复。

MCP 在启动阶段异步加载；代码创建 `mcpLoad` 链管理加载/重载，而 send 并未显式等待该链。具体可用工具取决于当时 state 中已装载的工具，后续通过 refreshTools 更新。

## 7. Worker 命令协议

| command type | Manager 是否使用 | Worker 处理 |
| --- | --- | --- |
| `initialize` | 是，首次 launch | 校验绑定会话 ID；resume 为真时等待恢复结束，再 ack |
| `set_permission_mode` | 是，launch 或切换模式 | 校验模式，执行 transitionPermissionMode，更新上下文并重新检查挂起权限 |
| `send` | 是 | 记录 desktopRunId，异步启动 send；命令入口随后 ack；运行结果另外发事件 |
| `cancel` | 是 | abort 本轮，终止挂起权限并将待回答 Promise 解析为 null；随后 ack |
| `permission` | 是 | 用 id 找 ToolUseConfirm，允许则 onAllow，拒绝则 onReject；随后 ack |
| `answer` | 是 | 用 id resolve 待回答 Promise，null 代表取消；随后 ack |
| `shutdown` | 是 | cancel，最多等待 controller 释放 4 秒，flush transcript，再 ack |

GUI 未使用的独立 `clear`、`resume`、`get_settings`、`save_settings` Worker 命令已移除。历史上下文恢复仍由 `initialize({ resume: true })` 完成；设置仍通过主进程 host-api 读写。不支持的命令会得到错误 ack。

除 send 外，带 runId 的命令必须匹配 Worker 当前 desktopRunId。一般命令的 ack 只代表命令分支已处理；例如 permission 的 onAllow 使用异步调用，并未等整个工具执行完成。

## 8. 事件回流和状态一致性

### 8.1 统一信封

Manager 的 `emit()` 生成：

```js
{
  sessionKey,  // 工作区 + 会话 UUID
  runId,       // 本次提交的执行 UUID
  seq,         // 会话内递增事件序号
  event        // 实际业务事件
}
```

Manager 先调用 reducer 更新主进程投影，再通知 subscribers，然后执行 onChange。index.js 的订阅器把信封通过 `agent:event` 广播给所有未销毁窗口。

Worker 回调会丢弃旧 handle 或 runId 不匹配的事件。Worker 不再发布恢复后的展示消息和历史会话列表；展示历史与索引由主进程只读路径提供。

### 8.2 前端如何归并

App 发现 payload 有 sessionKey，就交给 `store.onEvent()`；当前会话按需滚动，done 时刷新历史。没有 sessionKey 的设置事件走 App 独立处理。

Store 的 entries 始终保留多个会话；`current` 只是按 selectedKey 取值。`slot(field)` 将当前会话字段包装为可读写 computed。切换页面不会停止后台任务。

`install(snapshot)` 仅在快照 seq 不旧于本地时应用，并保留本地草稿、附件、回答输入和滚动位置。未知会话事件缓存后补回；非当前会话的真实任务事件标记 unread。

### 8.3 关键事件与效果

| 事件 | reducer / Manager 效果 |
| --- | --- |
| `submitted` | 设置 runId，进入 queued，追加用户消息和助手占位，设置标题与 loaded |
| `status` | 更新 queued/starting/running/waiting 等状态 |
| `history_loaded` | 安装展示历史、模型和权限模式，标记 loaded |
| `event` 及 text/reasoning/tool_* 等 | `conversation.js` 更新助手内容、工具卡片及执行细节 |
| `tasks` | 更新任务列表 |
| `permission_request` | 加入 permissionQueue；Manager 另发 waiting |
| `question_request` | 加入 questionQueue，激活首题；Manager 另发 waiting |
| `permission_resolved / question_resolved` | 移除请求；Manager 根据剩余队列恢复 running 或保持 waiting |
| `permission_mode` | 更新会话模式 |
| `ready / settings` | 更新会话模型信息 |
| `done / cancelled` | 状态回到 idle，清空请求队列并结束助手占位 |
| `error` | 状态 error 并显示错误 |
| `exit` | 状态 interrupted，提示任务中断 |
| `storage_error` | 显示存储错误，不终结执行 |

不是每个 Worker 事件都有专门 UI 消费，例如 mcp_snapshot 等可被传输和广播，但当前 reducer 未必展示它们。

### 8.4 身份与防过期字段

| 字段 | 解决的问题 |
| --- | --- |
| sessionKey | 对工作区 realpath 规范化，Windows 转小写，再与会话 UUID JSON 组合，避免不同项目同名 ID 冲突 |
| runId | 区分同一会话多轮任务，防止旧事件/旧弹窗作用于新执行 |
| seq | 丢弃重复或过期事件 |
| submissionId | Manager 在当前进程内接受提交去重；submissions Map 未持久化 |
| requestId | transport 的单条命令与 ack 配对，与权限请求 id 无关 |
| permission/question id | 对应一次具体工具授权或模型提问 |
| revision | 草稿新旧版本保护 |

Store 每次 send 新建 submissionId；只有实际复用同一个 ID 的重试才能命中 Manager 去重。

## 9. 权限、提问、取消和会话切换

### 9.1 工具授权

`query → baseCanUseTool → permissionQueueOps.push()` 生成 UUID，保存确认对象并输出 permission_request。App 展示队首 ToolPermissionCard。用户决定后 `decide()` 发送 sessionKey、runId、请求 id 和 allowed。

Manager 检查运行仍 active 且请求仍在队列，再通过 transport 发 permission。Worker 找回确认对象调用 onAllow/onReject。Manager 在命令 ack 后也发 permission_resolved 并重算状态；Worker 的权限移除回调同样可能输出 resolved，reducer 按 id 过滤，重复移除不会重复排队。

### 9.2 模型提问

Worker 对 AskUserQuestion 特殊桥接：建立 Promise，保存 resolve，输出 question_request 并等待。App 将答案存于当前会话 answerValues；提交 answers 对象，取消传 null。Manager 校验后发 answer，Worker resolve，query 得到 allow 或 deny 后继续。

### 9.3 取消

- queued/starting：Manager 从队列移除，发 cancelled、清 pendingSubmission、回收 Worker，再唤醒调度。
- running/waiting：发 Worker cancel；Worker abort 并释放挂起确认/提问。UI 结束状态以随后 cancelled 等事件为准。
- Worker 异常退出：transport 拒绝未完成请求，Manager 删除 handle，发 exit 并继续调度。

### 9.4 切换历史与新会话

`resumeSession()` 的名称表示“界面打开会话”：调用 store.select，必要时 agent:load 加载展示历史。它不会立即创建 Worker。

真正续聊时，launch 的 initialize(resume: true) 调用 `loadConversationForResume()` 和 `processResumedConversation()`，恢复完整 Agent 状态、消息及 transcriptParent，再发送新输入。

`newChat()` 调用 store.create；Manager 的 openDraft 可复用未开始会话。每个已运行会话保持自己的 Worker 身份；切换 sidebar 不发送取消或切换 Worker 命令。

## 10. 存储、草稿与恢复

### 10.1 三类存储

| 位置 | 内容与责任方 |
| --- | --- |
| Electron `userData/workspaces.json` | 主进程记住最近最多 30 个工作区 |
| `userData/session-state/sessions.json` 和 `draft-images/` | Repository 保存会话元数据、草稿、待恢复提交和内嵌图片 |
| Agent 配置目录（默认 `~/.efrex`，可由 `Efrex_CONFIG_DIR` 指定） | settings.json、projects 下的会话 JSONL 等，由 Agent 工具和 runtime 管理 |

桌面 Repository 不保存完整聊天流；完整历史由 Worker 的 recordTranscript/flushTranscript 写入 Agent JSONL，主进程 host-api 只读解析。

### 10.2 草稿刷新

Store 同步深度 watch 全部会话 draft/attachments，用内容签名检测变化，写入 dirty Map 并增加 revision。连续输入合并 200ms 后调用 flushDrafts。

flushDrafts 清定时器、取出并清空 dirty，批量调用 saveDraft。失败时设置会话错误，并把尚未被更新版本替代的草稿放回 dirty；该函数会捕获单项保存错误。

Repository 拒绝旧 revision，encodeDraft 处理数据和图片，然后写 `.tmp` 再 rename 为 sessions.json。内嵌图片按 SHA-256 内容哈希单独存文件；外部文件只保存引用，恢复后 needsReauthorize 为 true；图片缓存缺失则 missing 为 true。

源码注释把 encodeDraft/decodeDraft 写作“加密/解密”，实际实现是序列化、图片外置和读取，**没有加密**。

checkpoint 保存会话元数据，以及 queued/starting 状态下的 pendingSubmission.rawDraft。recoverDrafts 将这些尚未执行的提交合并回草稿，并避免恢复同一份内容两次；重启不会自动提交。

### 10.3 flush-drafts 的完整闭环

```mermaid
sequenceDiagram
  participant M as index.js
  participant P as Preload
  participant S as App / Store
  participant R as Repository
  M->>P: send(agent:flush-drafts)
  P->>S: await callback() → flushDrafts()
  S->>P: saveDraft({key,draft})
  P->>M: invoke(agent:draft)
  M->>R: saveDraft → flush
  R-->>S: IPC 完成
  P->>M: finally invoke(agent:drafts-flushed)
  M->>M: 解除该窗口的退出等待
```

Preload 的 finally 无论回调成功或失败都会回执，因此 drafts-flushed 表示刷新流程结束，并不保证所有草稿落盘成功。普通窗口关闭时没有建立退出 waiter，这个回执不会阻塞隐藏动作。

## 11. 关闭窗口、退出与 Worker 回收

普通点击关闭按钮：window:close → win.close → close 监听器 preventDefault → 通知 flush → win.hide。进程、托盘与 Worker 保持运行，`window-all-closed` 不退出应用。

真正退出：托盘退出或 before-quit → exitApplication：

1. 设置 quitting，防止重复退出和新提交。
2. 向全部窗口发 flush-drafts，按 webContents.id 等待回执，每个窗口最多等 1.5 秒。
3. checkpoint。
4. manager.shutdown 设置 closing、清空队列，给 Worker 发 shutdown，每个等待最多 5 秒。
5. retire 所有 Worker；Windows taskkill /T /F 回收整个进程树，transport 最后最多等 close 2 秒。
6. 再 checkpoint，清理未引用的草稿图片，app.quit。

任务正常 done/cancelled/error 后，Manager 清 pendingSubmission 并安排默认 60 秒空闲回收；期间同会话下一轮可复用进程。满载时可以提前回收空闲进程给其他会话。退役过程保留名额，直到 transport.stop 完成。

## 12. 工作区授权与 host-api 边界

主进程按 webContents.id 维护 selectedPaths、selectedWorkspaces、historySessions；另有跨窗口的 rememberedWorkspaces。工作区只有来自目录选择、已记住目录或该窗口加载的历史索引才通过 authorizeWorkspace。

窗口销毁时清理对应授权索引。恢复草稿中的外部附件不会自动获得路径授权，因此需要重新选择。读预览和发送路径附件都检查当前窗口已授权集合。

读取历史、连接配置、图片检查等轻量操作直接通过 `dist/agent-host.mjs` 完成，不创建 Worker。这个文件由 `agent/desktop/host-api.ts` 构建，是主进程引用 `agent/src` 能力的统一入口。导出模块必须兼容 Node/Electron，避免 bun 专属依赖、终端 UI、原生模块及 import 时改变 cwd 等副作用。

配置保存后，常驻 Worker 通过配置变更检测刷新：每 2 秒检查文件签名，发送前也扫描；变更时更新 state、应用环境变量、清模型客户端缓存并发布设置事件。MCP 配置变化安排重载，运行期间延后到本轮结束处理。

## 13. 构建与当前实现边界

- `npm run dev`：先构建 host 模块，再启动 Vite。
- `npm run build`：构建 Vue renderer 和 host 模块，不包含独立 Worker 可执行文件编译。
- `npm start`：prestart 安装 Agent 依赖，再 build 并启动 Electron。
- `npm run agent:compile`：用 Bun 将 worker.ts 编译为 Worker 可执行文件。
- Worker 启动优先级：EFREX_WORKER_PATH → 打包 resources/agent-worker → Bun 执行源码 → 本地已编译 Worker。
- 打包时 renderer/host 位于应用文件中，Worker 通过 extraResources 单独发布。

当前 package.json 已提供 test:host、test:sessions、agent:test、test:electron；AGENTS.md 中“没有自动化测试脚本”的描述已经落后于实际脚本。

本文需要特别记住的行为：历史浏览不启动 Worker；接受提交不代表任务完成；关闭窗口不停止任务；桌面快照与 Agent transcript 分工保存；事件包含会话和执行身份；前端组件通过 Store 和 Preload 调用系统能力，Agent runtime 保持在 agent/ 目录中。
