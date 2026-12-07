# 多进程会话接入（2026-12-05 已实施）

桌面层现在采用「每个活动会话一个 worker、发送时按需启动」。下面旧章节保留为改造前的分析与设计依据；实际行为以本节及代码为准。

## 当前调用链

```text
Vue useSessionStore（每会话消息、任务、草稿、授权和滚动位置）
  ↕ preload.cjs：显式 sessionKey / runId 的 IPC
Electron SessionProcessManager（应用级会话注册表、消息投影和 FIFO 调度）
  ↕ worker-transport：ready + initialize 确认 + send 确认
独立 worker（固定 UUID、Agent runtime、工具与 transcript）
```

- `desktop/session-manager.js`：最多 4 个子进程；starting/running/waiting 均占名额，其余任务排队。完成释放活动名额，空闲进程保留 60 秒；队列需要名额时优先回收空闲进程。启动中取消不会继续发送。
- `desktop/worker-transport.js`：开发态 Bun / 打包态 worker 启动、JSON Lines 确认、超时与 Windows 进程树清理。
- `src/session-state.js`：主进程和 renderer 共用的纯事件 reducer；envelope 为 `{ sessionKey, runId, seq, event }`。重复序号和旧轮次事件被丢弃。
- `src/composables/useSessionStore.js`：viewed session 与后台执行分开；草稿、附件、授权、问题、任务和滚动状态按会话维护。异步附件读取绑定发起时的会话。
- `agent/src/utils/sessionHistory.ts` / `desktopMessages.ts`：经 `host-api.ts` 提供 Node 兼容的只读历史加载和消息投影。浏览历史不启动 worker、不调用 runtime resume；继续发送时才恢复专属 worker，等待恢复确认后再发送。

## 桌面接口

`window.agent` 提供 `create({workspace})`、`load({sessionKey})`、`snapshot()`、`send({sessionKey,submissionId,text,attachments,images,rawDraft})`、`cancel({sessionKey,runId})`、`permission/answer({sessionKey,runId,id,...})`、`setPermissionMode({sessionKey,mode})` 和 `saveDraft({key,draft})`。

新会话 UUID 在发送前分配，worker 通过启动环境绑定相同 UUID；一进程只服务一个会话。`submissionId` 去重，`runId` 区分轮次。`send` 返回表示已接受并启动或排队，不表示完成。`/clear`、`/reset`、`/new` 转桌面新建；`/resume`、`/continue` 转桌面导航，旧 worker 不改变身份。

## 后台与恢复

- 关闭窗口隐藏到托盘；切换项目、会话、最小化和隐藏不终止任务。托盘提供打开与退出；未聚焦时任务完成/等待输入会通知，点击定位对应会话。
- 主进程保留消息投影与待处理请求，renderer 重载通过快照和序号重连。窗口销毁不清理 worker。
- 明确退出时保存草稿、请求取消与 transcript 刷盘，最多等待 5 秒，再清理子进程树。重启后的活动任务标为中断，不自动执行工具或模型请求；旧排队输入恢复成草稿。
- `userData/session-state/sessions.json` 保存版本化草稿、元数据和恢复信息，以临时文件原子替换。图片缓存位于相邻 `draft-images/`，JSON 只存资源 ID；退出时清理无引用资源。
- 外部文件重启/重载后显示「需重新选择」，沿用文件选择器授权；应用缓存的粘贴图片可直接恢复。附件缺失不会静默丢弃。
- 并发会话共用项目文件；不自动创建 worktree。任务列表默认使用固定会话 UUID，避免进程间共用任务目录。

## 验证入口

- `npm run test:sessions`：并发上限、FIFO、重复提交、启动取消、旧轮次回复、消息/草稿隔离、图片缓存和恢复。
- `npm run test:host`：Node host 边界、历史和设置。
- `npm run test:electron`：临时 profile + localhost 模型，验证 4 并发/第 5 个排队、隐藏运行、导航、renderer 重载，以及进程重启后文字/图片草稿与附件授权恢复。
- `npm run agent:test`：真实 runtime 的桥接、跨项目、恢复续聊和原有工具回归。当前工具池部分工具被注释，依赖这些工具的旧用例需按工具配置解释，不为通过测试改变工具池。
- `npm run build` / `npm run agent:compile`：生产 renderer / host 与打包 worker。

---

# 会话输入到 Agent 运行：文件与调用链

本文依据当前工作区代码整理，重点是 Electron 与 Vue 的桌面接入层。`agent/` 内部只列必要入口，不展开终端项目的实现。

## 整体结构

```text
Vue 3 界面（src/App.vue）
  ├─ 输入、附件、当前项目、消息和运行状态
  └─ window.agent / window.fileDialog
         ↓ preload.cjs：受限 IPC 桥
Electron 主进程（index.js）
  ├─ 校验工作目录、附件和会话恢复权限
  └─ desktop-agent.js：管理子进程与 JSON Lines 通信
         ↓ stdin 命令                 ↑ stdout 事件
agent/desktop/worker.ts（Bun / 编译后的独立进程）
  └─ Agent 核心：准备输入、query、工具权限、记录与恢复会话
```

技术框架：Electron 负责窗口、文件选择与 IPC；Vue 3 负责界面状态和渲染；Vite 构建 renderer；Bun 执行开发态 worker，打包态使用编译后的 `desktop-worker.exe`。入口和脚本见 `package.json`、`vite.config.js`、`src/main.js`。

## 关键文件

| 文件 | 在这条链路中的作用 |
| --- | --- |
| `src/App.vue` | 会话输入与发送、工作目录和附件选择、导航与恢复、全局 `busy`、订阅 Agent 事件。当前运行阻塞的主要界面控制在此。 |
| `src/components/HeroSection.vue` | 空白页的首轮输入，向 `App.vue` 提交文本和附件。 |
| `src/components/Sidebar.vue` | 展示项目和历史会话，发出恢复、新建、切换目录等操作；运行时按 `busy` 禁用多个入口。 |
| `src/components/WindowBar.vue`、`src/components/TopMenuBar.vue` | 前进后退和菜单操作入口，部分动作按 `busy` 禁用。 |
| `src/conversation.js` | 将流式事件整理为助手文本、推理片段、工具调用与结果；把恢复的扁平消息转换为界面消息。 |
| `src/components/AgentRun.vue`、`ToolActivityGroup.vue`、`ToolCallCard.vue`、`ToolPermissionCard.vue` | 展示执行过程、工具状态与授权请求。 |
| `preload.cjs` | 向 renderer 暴露 `window.agent`、文件选择和窗口控制；`agent:event` 是运行事件的唯一订阅通道。 |
| `index.js` | IPC handler；校验输入、工作目录和附件授权；处理 `send/start/resume/history/cancel/clear`；把请求交给进程管理层。 |
| `desktop-agent.js` | 以 `webContents.id` 为键管理 worker；启动/停止子进程；通过 stdin 写入 JSON Lines 命令，把 stdout 事件发回 renderer。 |
| `agent/desktop/worker.ts` | Agent 桌面入口：维护单份运行状态和消息，准备附件，调用 `query()`，输出事件，保存和恢复会话。 |

## 一次发送如何流转

1. `HeroSection.vue` 或聊天区 composer 将文本与附件交给 `App.vue` 的 `send()`。首次发送前可能通过 `pickWorkspace()` 打开文件夹选择器。
2. `App.vue` 立即添加用户消息和运行中的助手消息，设置 `busy = true`，调用 `window.agent.send({ text, attachments, workspace })`。
3. `preload.cjs` 调用 `agent:send`。`index.js` 校验文本长度、已选择的工作目录和经文件选择器授权的附件路径。
4. `desktop-agent.js` 确保对应窗口的 worker 已 `ready`，再写入 `{ type: 'send', text, attachments }`。这里的 Promise 在写入命令后结束，**不代表 Agent 已完成运行**。
5. worker 准备附件和用户输入，调用 Agent 查询循环；通过 stdout 发出 `event`、`permission_request`、`question_request`、`sessions`、`done`、`cancelled`、`error` 等事件。
6. `desktop-agent.js` 转发为 `agent:event`；`App.vue` 的单个 `onEvent` 回调更新当前 `messages`，由 `conversation.js` 解释流式内容和工具状态。结束事件把 `busy` 清零，并刷新历史列表。

附件在 worker 中按类型处理：较小的图片编码为图像块，较小的文本文件直接加入提示词，其他文件仅传路径供工具读取。当前工作区的会话列表由 worker 读取记录；全局历史由 Electron 主进程通过 `agent-host.mjs` 直接读取。

## 当前切换会话为何受阻

这是明确的状态和进程设计约束，并非主线程同步等待 Agent 查询导致整个窗口冻结。

- `App.vue` 使用单个全局 `busy` 表示当前运行。`Sidebar.vue` 的会话、新建任务、项目入口和 `WindowBar.vue` 的导航入口在 `busy` 时禁用；`resumeSession()`、`newChat()`、`goBack()`、`goForward()`、`switchWorkspace()` 也各自提前返回。
- renderer 只有一份 `messages`、`activeSessionId`、`currentWorkspace`、`permission` 和 `question`。事件回调没有按会话 ID 分流，默认把所有运行事件写入当前消息列表。直接放开按钮会造成旧会话流写入新会话视图。
- `desktop-agent.js` 每个 `webContents` 仅保留一个 worker；切换工作目录会停止旧 worker。worker 自身只有一个 `controller` 和一个 `messages` 数组，运行中拒绝第二次 `send`，`resume()` 也要求先停止当前请求。
- 当前 `resume` 是将历史会话载入同一 worker 的活动状态，并非只读查看。即使目标会话和正在运行的会话在同一项目，也不能在运行期间直接恢复而不影响任务。

因此，若目标是“运行中浏览其他会话，同时原任务继续执行”，需要把**查看历史**与**切换 worker 的活动会话**拆开，并给运行事件明确的会话归属。仅移除 `:disabled="busy"` 或函数开头的 `busy` 判断不足以安全实现。

## 改造时优先关注的边界

1. 在 renderer 将“当前查看的会话”和“正在运行的会话”分开；为消息、草稿、权限请求和运行状态建立按会话索引的存储。事件需带稳定的运行或会话 ID，才能更新正确的会话。
2. 增加只读历史加载路径，使浏览记录不调用会改变 worker 活动状态的 `resume`。返回当前运行会话时，继续展示其已缓存的流式消息。
3. 若还要求多个会话**同时运行**，再将 `desktop-agent.js` 的单 worker 映射改成按窗口和会话管理，并处理进程生命周期、并发权限请求、取消目标与工作目录隔离。
4. 保留 `busy` 对“当前会话重复发送”的限制，但不要用它统一锁住所有导航。相关入口与守卫都要同步调整。

当前仓库的 `tests/conversation.test.js` 主要覆盖消息整理；以上为代码路径分析，尚未改动运行行为。

## 多会话同时交互：目标架构

**建议每个正在运行或等待输入的会话使用一个独立 worker 子进程，并在真正发送时按需启动。** “SessionProcessManager”只是 Electron 主进程中的进程注册表，并不表示把多个 Agent 会话放进同一个 worker。当前 worker 的 `cwd`、Agent 状态、消息数组、取消控制器、设置和 MCP 客户端均为进程内单例。把多个并发会话塞进同一个 worker，必须重构这些全局状态及其依赖；按会话隔离进程更符合现有实现。无需让所有历史会话常驻：只读浏览从磁盘加载，空闲 worker 可在保存完毕后退出，下次发送时恢复。

```text
renderer：SessionStore
  viewedSessionKey ───────────────→ 当前显示的消息、草稿和操作
  sessions[workspace, sessionId]
    ├─ messages / draft / attachments
    ├─ status: idle | starting | running | waiting | done | error
    ├─ permission / question / lastEventSeq
    └─ title / date / unread
                    │ send / cancel / reply（显式 sessionKey）
                    ▼
main：SessionProcessManager
  Map<webContentsId, Map<sessionKey, WorkerHandle>>
                    │ 每个活动会话一个 worker
                    ▼
worker：单会话 Agent 状态 + JSONL transcript
```

`sessionKey` 建议由规范化工作目录与 Agent 的 `sessionId` 组合，避免不同项目的 ID 或路径混淆。首次创建会话时要**在发送前**取得稳定 ID 并立即加入侧栏；目前 `App.vue` 发送时把 `activeSessionId` 置空，直到完成后才从会话列表推断 ID，无法表示正在运行的新会话。可由主进程分配 ID 并让 worker 采用它，或由 worker 启动后上报自己的 `getSessionId()`；最终必须和 transcript 文件中的 ID 一致。

### 命令与事件契约

| 方向 | 建议内容 |
| --- | --- |
| renderer → main | `create(workspace)`、`send(sessionKey, text, attachments)`、`cancel(sessionKey)`、`answer(sessionKey, requestId, value)`、`permission(sessionKey, requestId, allowed)`、`load(sessionKey)`；每个写操作都明确目标会话。 |
| main → worker | 继续使用现有 JSON Lines；一个 worker 只持有一个会话。新会话启动和旧会话恢复应是两个明确路径。 |
| worker → main → renderer | 所有事件统一包为 `{ sessionKey, runId, seq, event }`。`runId` 区分同一会话的不同轮次；`seq` 帮助识别重复或乱序事件。 |

主进程负责进程注册、命令路由、退出清理和恢复授权。历史读取使用独立的只读任务或只读 API；**点击 recent-link 只切换查看目标**，不能顺带停止当前 worker 或把另一个会话恢复到它内部。若目标已有活动 worker，直接读内存状态；若没有，则从 transcript 加载快照。目标会话再次发送时才启动或恢复专属 worker。

### 按需启动与进程复用

当前预启动点在 `App.vue` 的 `switchWorkspace()`：选择或恢复最近工作目录后调用 `window.agent.start()`。`index.js` 的 `agent:start` 会调用 `desktop-agent.js` 的 `startAgent()`；后者按窗口仅保留一个 worker，换工作目录就停止旧进程。`agent:resume` 目前也会触发 `startAgent()`；设置读取和保存已改为主进程直接调用 `agent-host.mjs`。这些入口需要一起调整，才能真正做到只在运行时启动。

- 选择项目、切换项目、新建任务和点击历史会话只更新界面状态并读取元数据/消息；都不启动或重启长期运行的 Agent worker。读取连接设置改为主进程的轻量只读路径，避免打开设置意外启动 worker。现有 `--history` 短命子进程可暂留，它不是常驻 Agent worker，后续可替换为主进程读取。
- 首次点击发送时，主进程按 `sessionKey` 查找 worker；没有则启动，等待 `ready`，历史会话先恢复内部状态，再写入本轮 `send`。`send` 与 `resume` 的顺序须由主进程串行保证，不能只把两个命令连续写入 stdin 后假设恢复已完成。冷启动期间仅该会话显示“启动中”，其他会话照常交互。
- 同一会话完成一轮后可以短暂保留 worker，以便连续追问免去再次加载；超时且空闲时先确认 transcript 已刷盘，再退出。运行中、等待授权/提问中的 worker 不回收。切换工作目录不影响其他会话的进程。
- 不建议采用共享线程池来承载多个 Agent 会话：worker 当前依赖进程级 `cwd`、环境变量、模块缓存及全局状态，线程复用仍需大范围隔离改造。可以用“有限并发的进程管理器”控制资源数量，但每个运行中的会话仍独占一个进程；超过上限时显式排队。

### 界面状态与交互

- `viewedSessionKey` 仅决定显示哪个会话；运行事件始终写入 `sessions[sessionKey]`，即使该会话不在屏幕上。切回时直接显示累计进度，不等待重新加载。
- 每个会话有自己的 `running`、草稿、附件、错误和待处理授权。发送按钮和停止按钮只取**当前查看会话**的状态；新建任务、切换项目、侧栏导航始终可用。一个会话在运行中仍可继续接收其授权或问题回答，但不重复发送下一轮。
- `recent-link` 左侧或标题旁放一个小的圆角线性活动图标/点：`starting/running` 做轻微呼吸动画，`waiting` 用静态提示点，`done/idle` 不显示。仅在 `running` 动画，尊重 `prefers-reduced-motion`。侧栏会话来源需合并内存中的新会话与磁盘历史，避免运行中的新任务在首次落盘前消失。
- 未查看会话产生权限请求或提问时，在其 recent-link 显示待处理标记；切入后展示对应卡片。可选地给侧栏显示一个简短通知，但不要把其他会话的弹窗插入当前对话。
- 停止仅取消指定 `sessionKey` 的当前 `runId`。关闭窗口时再终止属于该窗口的所有 worker；普通导航不终止进程。

### 未发送输入的保存

**历史会话也要有独立草稿。** `SessionStore` 为每个 `sessionKey` 保存 `{ text, attachments }`，另设一个新任务草稿键。`attachments` 记录已选图片/文件的路径、名称和类型；预览需要时再读取文件，不把图片的 base64 放进响应式状态或 transcript。输入框、附件条和移除操作都直接更新当前会话的草稿。切换会话只更改 `viewedSessionKey`，不清空原会话草稿；切回后文本、图片和文件选择立即恢复。不同项目的同名会话仍按完整 `sessionKey` 区分。

当前 `App.vue` 只有共享的 `draft`、`chatAttachments`、`homeDraft`，且 `resumeSession()` 会清空附件；`HeroSection.vue` 的附件还存在组件局部 `attachments` 中，组件卸载后会丢失。迁移时首轮输入和历史会话输入都必须由同一个上层草稿存储管理，组件只负责展示和编辑。

发送时先对目标会话的草稿做快照。命令成功被 worker 接收后，只清空**该会话**已发送的文本和附件；如果用户在等待接收期间继续输入，只删除快照对应的部分，不能抹掉新内容。校验失败或发送失败时保留完整草稿；Agent 运行失败不应把已经提交的消息重新塞进输入框。未发送图片保持原路径引用，不因切换会话被重新上传或拷贝。

切换会话期间的草稿保存首先由内存 `SessionStore` 保证。若还要在**关闭并重启应用后**恢复草稿，可将文本及附件元数据写入 Electron `userData` 下的本地草稿文件，按会话键更新并在发送成功后删除已提交内容。现有 `index.js` 的附件授权 `selectedPaths` 只在当前窗口内存中有效；重启后恢复的图片/文件路径应显示为“需重新选择”，由用户重新通过文件选择器授权并确认文件仍存在，再允许发送。不要仅凭草稿文件中的路径绕过现有 IPC 校验。

### 生命周期与落盘

1. **新建**：建立稳定 session ID → 加入 SessionStore 和侧栏；此时不启动 worker。首次点击发送后再启动专属 worker 并发送第一轮。标题可先取用户输入首行。
2. **运行**：worker 按既有逻辑追加 transcript；主进程转发带会话标识的事件；Store 按 ID 更新。导航只改变 `viewedSessionKey`。
3. **完成**：等待 transcript 刷盘，更新状态和历史元数据。可保留 worker 供下一轮，或在空闲期退出；退出后必须能从 transcript 恢复并继续同一 ID。
4. **重启应用**：从磁盘恢复历史列表及已保存消息。异常退出时不可把先前的 `running` 当作仍在运行；标为已中断，允许继续发送。

同一项目中的并发 Agent 可能同时修改相同文件；进程隔离只隔离会话内存，不隔离项目文件。界面应允许并发，并在工具层保留正常的文件冲突处理。资源上可设置明确的最大活动任务数，达到上限时提示并排队或拒绝启动，不能悄悄停止旧任务。

### 建议实施顺序

1. 先定义会话 ID、事件 envelope 和 `SessionStore`，把 `App.vue` 的消息、运行状态与未发送草稿迁移为按会话索引；验证历史会话之间切换后文字和图片仍在。
2. 把 `desktop-agent.js` 改为按会话管理并按需启动 worker，所有 IPC 命令增加目标会话；移除切换工作目录和读取设置时的隐式启动，保证旧会话恢复和首次启动都能绑定正确 ID。
3. 加只读历史加载与 recent-link 运行/等待标记，再开放运行时导航。
4. 验证两个会话并行输出、切换进度、各自草稿和附件、发送失败保留草稿、分别授权与取消、不同项目并行、完成后继续、进程异常退出及应用重启恢复。
