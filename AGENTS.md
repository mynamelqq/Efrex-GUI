# Repository Guidelines

## Project Structure & Module Organization

This repository is an Electron desktop UI built with Vue 3 and Vite. The Electron entry point is `index.js`; `preload.cjs` exposes the secure bridge used by the renderer. Vue application code lives in `src/`, with the root composition in `src/App.vue` and reusable dashboard pieces in `src/components/` (for example, `Sidebar.vue` and `TerminalPanel.vue`). Global styling is in `styles.css`, while `index.html` is the Vite page shell. Generated output belongs in `dist/` and should not be committed.

## Build, Test, and Development Commands

Run these commands from the repository root:

- `npm install` — install the locked dependencies from `package-lock.json`.
- `npm run dev` — start the Vite development server for renderer work and hot reload.
- `npm run build` — create the production renderer bundle in `dist/`.
- `npm start` — build the renderer, then launch the Electron application.

There is currently no automated test script. Verify UI changes manually in the Electron window and confirm that the production build succeeds.

## Coding Style & Naming Conventions

Use two-space indentation, semicolon-free JavaScript, and single quotes, matching the existing Vue and Electron files. Use `PascalCase` for Vue component filenames and component names, `camelCase` for functions and variables, and kebab-case for CSS classes. Keep renderer-only code in `src/`; keep Electron APIs and IPC handlers in `index.js`/`preload.cjs`. Do not commit `node_modules/`, `dist/`, or local `.claude/` files.

## Frontend Design Principles

Use a Notion-like, Linear Light Mode, clean minimalist AI workspace style with Swiss-inspired typography. Keep the interface content-first: use a monochrome white and soft-gray palette with only subtle accents, clear type hierarchy, generous whitespace, and a consistent spacing system. Favor borderless hierarchy and very soft diffuse shadows over visible outlines, gradients, heavy shadows, or decorative chrome.

Keep the conversation heading, message stream, and composer on the same centered visual axis (currently a 768px maximum width). Place user messages on the right in quiet light-gray rounded bubbles; show assistant responses directly on the white canvas without redundant role labels. Treat the composer as the primary interaction surface: a roomy multiline text area above a compact toolbar, with a generous radius and a subtle shadow. Focusing a text area must not change its container border color or shadow; the caret provides the focus cue. Preserve visible keyboard focus for buttons and other non-text controls.

Use one clear entry point for each action. Keep sidebar actions lightweight, with line icons and a soft hover surface; avoid heavy filled navigation buttons. Let the white main canvas sit gently within the light-gray app background with a rounded upper-left corner. Keep the top window bar quiet and integrated with the canvas, without duplicate branding or hard full-width dividers. Minimize, maximize, and close controls should have consistent neutral hover feedback; never show a red hover block on the close button. Components should expose primary content and actions immediately and remain visually coherent across the dashboard and Electron window controls.

## Testing Guidelines

No test framework or coverage threshold is configured. For changes, run `npm run build`, launch with `npm start`, and exercise affected interactions such as window controls and attachment dialogs. If tests are added, place them beside the feature or under a clearly named `tests/` directory and add a corresponding npm script.

## Commit & Pull Request Guidelines

Existing commits use short imperative descriptions (for example, `Refine window drag and text selection`). Follow that style, keeping each commit focused. Pull requests should explain the user-visible change, list validation commands, link related issues when applicable, and include screenshots or a short recording for visual/UI changes.
输出 CSS 时请遵守：
1. 每个选择器单独成行，规则块用 { } 换行展开
2. 每条声明单独一行，以分号结尾
遵循极简主义设计原则，严格控制界面文字数量。仅保留实现功能、交互操作和必要信息展示所需的文字。