# Efrex Code

基于 Electron 的桌面端 AI 代码助手（Agent GUI），由终端 react-ink 项目 `ChatUI-CLI` 迁移而来。
界面采用 Vue 3 + Vite，Agent 运行时独立在 `agent/` 目录，以子进程方式运行，支持多会话并发。

- 作者：Yaqi Li
- 技术栈：Electron 42 · Vue 3 · Vite 8 · Bun · TypeScript
- 打包产物：Windows x64（便携 zip / NSIS 安装包）

---

## 整体架构

```text
Vue 3 界面（src/）
  ↕ preload.cjs：受限 IPC 桥（window.agent / window.fileDialog）
Electron 主进程（index.js + desktop/）
  ├─ SessionProcessManager：应用级会话注册表，最多 4 个并发 worker，FIFO 排队
  ├─ worker-transport：JSON Lines 通信、超时、Windows 进程树清理
  └─ agent-host.mjs：主进程只读访问配置/历史（由 agent/desktop/host-api.ts 打包）
  ↕ stdin 命令 / stdout 事件
独立 worker 进程（agent/desktop/worker.ts）
  └─ Agent 运行时：模型请求、工具执行、权限、transcript 与会话恢复
```

核心设计：**每个活动会话一个 worker，发送时按需启动**。浏览历史不启动进程（走 `host-api` 只读加载），续聊时才恢复专属 worker。空闲进程保留 60 秒后回收。

详见：

- `AGENTS.md` — 仓库规范、模块边界、UI 设计原则
- `AGENT_SESSION_FLOW.md` — 多进程会话接入的完整调用链与设计依据
- `agent/README.desktop.md` — CLI 核心迁移状态
- `agent/desktop/HOST_API.md` — 主进程复用 agent 代码的唯一入口约定

---

## 目录结构

```text
/
├─ index.js               Electron 主进程：IPC、窗口、托盘、通知
├─ preload.cjs            renderer 安全桥
├─ vite.config.js         renderer 构建
├─ src/                   Vue 3 渲染层
│  ├─ App.vue             主界面：会话、输入、消息流、授权
│  ├─ components/         Sidebar、ChatComposer、ToolCallCard、StructuredDiff 等 25 个组件
│  ├─ conversation.js     流式事件 → 界面消息（文本/推理/工具调用）
│  ├─ session-state.js    主进程与 renderer 共用的纯事件 reducer
│  └─ session-order.js    会话排序
├─ desktop/               主进程会话管理
│  ├─ session-manager.js  并发上限 4、FIFO 调度、空闲回收
│  ├─ session-repository.js  会话状态持久化（原子替换）
│  └─ worker-transport.js 开发态 Bun / 打包态 exe 的 worker 启动
├─ agent/                 Agent 运行时（独立 Bun 工程，见下文）
├─ tests/                 node --test 测试：会话、桥接、diff、markdown
├─ dist/                  构建产物（不提交）
└─ release/               打包输出（不提交）
```

---

## agent/ 目录（Agent 运行时）

从 `F:\ChatUI-Cli` 迁移的完整 TypeScript 实现，保持原路径与 import 结构，由 Bun 驱动。

### 桌面接入层 `agent/desktop/`

| 文件 | 职责 |
| --- | --- |
| `worker.ts` | 桌面 worker 入口：维护单会话运行状态，调用 `query()`，输出事件，保存/恢复会话 |
| `host-api.ts` | 主进程导入 `agent/src` 的**唯一入口**，打包为 `dist/agent-host.mjs` |
| `*.test.ts` | 桥接、取消、权限、设置、文件编辑等 13 个测试文件 |

### 核心 `agent/src/`

- `query.ts` — Agent 查询主循环
- `tools/` — 内置工具：Bash、PowerShell、FileRead、FileWrite、FileEdit、Glob、Grep、WebFetch、WebSearch、WebScrape、AskUserQuestion、MCP、TaskCreate/Get/List/Update
- `services/` — API 客户端（Anthropic / OpenAI 兼容）、compact 压缩、MCP、OAuth、用量统计
- `commands/` — 斜杠命令：/clear /compact /effort /model /resume /status /theme /login /mcp 等
- `utils/` — 设置（`~/.efrex/settings.json`）、权限、会话历史、消息处理、安全存储、内置 ripgrep
- `components/` + `ink/` — 原终端 Ink UI（保留作为交互语义参考，GUI 组件在根 `src/components/` 独立演进）
- `skills/`、`memdir/`、`state/`、`hooks/` — 技能、记忆、状态与权限钩子

### workspace 包 `agent/packages/`

- `@ant/ink` — 定制 Ink 终端渲染
- `@ant/model-provider` — Gemini / Grok / OpenAI 提供商适配
- `agent-tools`、`mcp-client`、`color-diff-napi`

---

## 常用命令

在仓库根目录执行（开发依赖 Bun）：

```bash
npm install              # 安装根依赖
npm run dev              # Vite 开发服务器（含 agent:host 构建）
npm start                # 构建并启动 Electron（自动先 bun install）
npm run build            # 生产 renderer + host 模块

npm run agent:test       # agent 运行时测试（bun test）
npm run test:host        # 主进程 host 边界测试
npm run test:sessions    # 会话并发/恢复/草稿测试
npm run test:electron    # 端到端 Electron 会话测试

npm run package:portable # 便携版 → release/Efrex-Code-Windows-x64.zip
npm run package:win      # NSIS 安装包（需下载构建辅助工具）
```

---

## 关键行为约定

- **进程边界**：模型请求、工具执行、会话状态只在 `worker.ts`；只读配置/历史走 `host-api.ts`；renderer 不直接 import Node/Agent 模块。
- **会话**：新会话 UUID 发送前分配，一进程只服务一个会话；`submissionId` 去重、`runId` 区分轮次。
- **后台运行**：关窗隐藏到托盘，任务不中断；完成/等待输入时系统通知；退出时保存草稿并清理进程树。
- **附件**：文本文件 ≤128 KiB、图片 ≤10 MiB 进入模型请求，其余只传路径供工具读取。
- **配置**：`~/.efrex/settings.json`，支持 OpenAI 兼容与 Anthropic 接口；密钥只写入 worker，不回传。
- **代码风格**：两空格缩进、无分号、单引号；Vue 组件 PascalCase；UI 遵循极简、内容优先的浅色设计（详见 `AGENTS.md`）。
