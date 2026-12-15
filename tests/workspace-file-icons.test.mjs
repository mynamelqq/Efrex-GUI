import test from 'node:test'
import assert from 'node:assert/strict'
import { resolveWorkspaceFileIcon } from '../src/utils/workspaceFileIcons.js'
import { fileTheme } from '../vite/workspaceIconTheme.js'

const iconFor = path => resolveWorkspaceFileIcon(path, fileTheme)

function checkKinds(groups) {
  for (const [expected, names] of Object.entries(groups)) {
    for (const name of names) assert.equal(iconFor(name).kind, expected, name)
  }
}

test('文件树区分语言、组件、类型声明和测试文件', () => {
  checkKinds({
    js: ['index.js', 'preload.cjs', 'worker.mjs'],
    ts: ['index.ts', 'script.mts', 'utils.cts'],
    vue: ['工作台.Vue'],
    jsx: ['Button.jsx'],
    tsx: ['Button.TSX'],
    declaration: ['index.d.ts', 'app.d.mts', 'module.d.cts'],
    test: ['api.spec.ts', 'Button.test.tsx', 'test_utils.py', 'main_test.go'],
    python: ['main.py', 'api.pyi'],
    cpp: ['main.cpp', 'engine.hpp'],
    csharp: ['App.cs'],
    rust: ['main.rs'],
    kotlin: ['Main.kt'],
    database: ['init.sql', 'state.sqlite3'],
    powershell: ['build.ps1', 'module.psm1']
  })
})

test('工程文件优先于通用后缀，文件名不区分大小写', () => {
  checkKinds({
    package: ['package.json', 'Cargo.toml', 'pom.xml', 'go.mod', 'requirements-dev.txt'],
    lock: ['bun.lock', 'package-lock.json', 'pnpm-lock.yaml', 'go.sum'],
    docker: ['Dockerfile', 'Dockerfile.dev', 'docker-compose.prod.yml', 'compose.yaml'],
    git: ['.gitignore', '.gitattributes'],
    tsconfig: ['tsconfig.json', 'tsconfig.node.json', 'jsconfig.json'],
    vite: ['vite.config.ts'],
    lint: ['eslint.config.mjs', '.prettierrc.json'],
    test: ['vitest.config.ts', 'jest.config.cjs'],
    config: ['custom.config.mjs'],
    env: ['.env', '.env.production.local'],
    agent: ['AGENTS.md', 'SKILL.md']
  })
})

test('跨项目识别构建工具、框架、基础设施与复合后缀', () => {
  const files = {
    'native/CMakeLists.txt': 'cmake.svg',
    'native/Makefile': 'makefile.svg',
    'android/app/build.gradle': 'gradle.svg',
    'web/webpack.config.js': 'webpack.svg',
    'web/next.config.mjs': 'next_light.svg',
    'web/src/app.component.ts': 'angular-component.clone.svg',
    'web/.editorconfig': 'editorconfig.svg',
    'api/orders.openapi.yaml': 'openapi_light.svg',
    'app/.config/graphqlrc.ts': 'graphql.svg',
    'infra/flake.nix': 'nix.svg',
    'infra/template.bicep': 'bicep.svg',
    'infra/Chart.yaml': 'helm.svg',
    'infra/kustomization.yaml': 'kubernetes.svg',
    '.github\\workflows\\ci.yml': 'github-actions-workflow.svg',
    'game/PROJECT.GODOT': 'godot-assets.svg',
    'device/sensor.ino': 'arduino.svg',
    'docs/report.typ': 'typst.svg'
  }
  for (const [name, asset] of Object.entries(files)) assert.equal(iconFor(name).asset, asset, name)
  assert.equal(iconFor('workflows/ci.yml').kind, 'yaml')
})

test('相似名称不误匹配，未知类型回退到普通文件', () => {
  assert.equal(iconFor('custom.q9').label, 'Q9')
  assert.equal(iconFor('.q9').label, undefined)
  checkKinds({
    json: ['not-package.json'],
    ts: ['contest.ts', 'build.ts'],
    yaml: ['other-compose.yml'],
    file: ['js', 'README.unknown', '.environment', 'constructor', 'file.__proto__', 'DockerfileBackup']
  })
})
