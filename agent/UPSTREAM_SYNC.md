# Agent 上游同步记录

比较日期：2026-12-12。来源为 `F:/ChatUI-Cli/src`（HEAD `5dc57e6`），桌面仓库同步前 HEAD 为 `1cb33c8`。比较使用文件内容并忽略 CRLF/LF 差异，未修改来源目录。

## 已同步

| 文件 | 处理 |
| --- | --- |
| `src/Tool.ts` | 同步可选 `agentId`，修正上游缩进空白 |
| `src/QueryApp.tsx` | 按要求直接替换上游版本，接入终端会话的替换状态初始化、恢复和写入等待 |
| `src/commands.ts` | 同步分支命令注册及上游导入清理 |
| `src/commands/branch/{index,branch}.ts` | 直接复制新增分支命令：保存分支快照、生成唯一标题、保留内容替换记录 |
| `src/commands/clear/conversation.ts` | 直接替换：清空前等待写入完成，并清空替换状态 |
| `src/types/logs.ts` | 直接替换：启用 `content-replacement` 日志条目 |
| `src/utils/getWorktreePaths.ts` | 直接复制：供跨 worktree 搜索会话标题使用 |
| `src/utils/toolResultStorage.ts` | 直接替换：新增状态初始化及历史替换决策重建 |
| `src/utils/__tests__/toolResultStorage.test.ts` | 直接复制上游生命周期测试 |
| `src/utils/sessionStorage.ts` | 同步替换记录写入和读取、附件识别、写入等待、标题保存和搜索；保留桌面适配 |
| `src/query.ts` | 同步替换记录持久化回调；保留消息数组浅拷贝 |

`sessionStorage.ts` 保留 `flushTranscript()`，供桌面 worker 在完成、取消和恢复时等待写入；内置命令名继续使用静态集合并加入 `branch`、`fork`，避免通过 `COMMANDS` 将终端 UI 和 `bun:bundle` 引入存储依赖链。

上游将替换状态的生命周期接在 `QueryApp.tsx` 中。桌面端对应接在 `desktop/worker.ts`：新会话创建状态，每轮请求复用，恢复历史后根据消息和记录重建。新增 `desktop/content-replacement.test.ts` 验证历史会话连续两轮请求复用同一预览。

## 有意保留的桌面差异

| 文件或目录 | 原因 |
| --- | --- |
| `src/components/TaskListV2.tsx` | 保留 Vue 任务列表 |
| `src/hooks/useCanUseTool.tsx`、`src/hooks/toolPermission/createCanUseTool.ts` | 保留 React 包装层与独立权限逻辑的分离 |
| `src/hooks/useTaskV2.ts` | 保留无 React 的任务订阅、刷新、快照接口和桌面任务切换修复 |
| `src/constants/prompts.ts`、`src/constants/systemPromptSection.ts`、`src/context.ts` | 保留环境、日期、Git 上下文和进度提示；不跟随上游移除 |
| `src/tools.ts` | 保留 PowerShell、文件读写和提问工具的桌面配置，不跟随上游禁用这些工具或切换到 Bash |
| `src/services/mcp/client.ts` | 保留重连时清理工具、资源、命令缓存的逻辑，不跟随上游注释掉失效处理 |
| `src/tools/FileReadTool/FileReadTool.ts`、`src/utils/errorLogSink.ts`、`src/utils/log.ts`、`src/utils/logPaths.ts` | 保留根目录共享 `logPaths.ts` 的布局；上游新增的同名模块内容与根模块相同，无需重复引入 |
| `src/utils/desktopMessages.ts`、`src/utils/sessionHistory.ts`、`src/utils/imagePastePortable.ts`、`src/utils/processUserInput/processDesktopAttachments.ts`、`src/utils/settings/desktopConnection.ts` | 桌面专用代码保留 |
| `src/diff.md` | 保留首次迁入后的历史差异记录，本次结果见本文 |

## 验证

- `npm run build`：通过，包含 Vue 生产构建及 Node host bundle。
- `bun build ./desktop/worker.ts --target=bun --outfile ./dist/desktop-worker-check.mjs`：通过。
- `npm run test:host`：3 项通过。
- `bun test --timeout 15000 src/utils/__tests__/toolResultStorage.test.ts`：通过，独立子进程覆盖 5 个生命周期用例。
- `bun test --timeout 15000 desktop/content-replacement.test.ts src/utils/__tests__/toolResultStorage.test.ts`：通过，桌面恢复连续请求复用历史预览。
- `QueryApp.tsx` 与上游文件逐字节一致。单独打包该终端组件仍因现有 `utils/load.js` 和 `components/TaskListV2.js` 缺失失败；这些终端依赖不在当前桌面构建入口中。
- `bun test --timeout 15000 desktop`：13 项通过，1 项失败。技能命令事件断言 `desktop/bridge.test.ts:55` 在同步前 HEAD 的独立副本中同样失败。
- Electron 会话冒烟测试：在 `persistent draft after reload` 等待超时。同步前 HEAD 的独立副本通过了该阶段，但在后续 `electron-draft-restart.mjs:36` 草稿附件恢复断言失败，不能宣称完整冒烟通过；本次未改动 renderer、草稿逻辑或该测试。
- `git diff --check`：通过。

依赖按两个仓库锁文件安装，锁文件未改动；构建输出不纳入提交。
