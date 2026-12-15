import { copyFile, mkdir } from 'node:fs/promises'
import { createRequire } from 'node:module'
import path from 'node:path'

const require = createRequire(import.meta.url)
const manifestPath = require.resolve('material-icon-theme/dist/material-icons.json')
const manifest = require(manifestPath)
const themeRoot = path.resolve(path.dirname(manifestPath), '..')

// 仅保留浅色文件图标。目录由 WorkspaceFileIcon 自己绘制。
function associations(key) {
  const entries = { ...manifest[key], ...manifest.light[key] }
  return Object.fromEntries(Object.entries(entries).map(([pattern, id]) => {
    const file = path.basename(manifest.iconDefinitions[id].iconPath)
    return [pattern.toLowerCase(), file]
  }))
}

export const fileTheme = {
  names: {
    ...associations('fileNames'),
    'chart.yaml': 'helm.svg',
    'kustomization.yaml': 'kubernetes.svg',
    'kustomization.yml': 'kubernetes.svg'
  },
  workflow: path.basename(manifest.iconDefinitions['github-actions-workflow'].iconPath),
  extensions: associations('fileExtensions')
}

export function workspaceIconTheme() {
  const id = 'virtual:workspace-icon-theme'
  return {
    name: 'workspace-icon-theme',
    resolveId(source) {
      if (source === id) return '\0' + id
    },
    load(source) {
      if (source === '\0' + id) return 'export default ' + JSON.stringify(fileTheme)
    },
    async writeBundle({ dir }) {
      const dest = path.join(dir, 'file-icons')
      await mkdir(dest, { recursive: true })
      const files = new Set([fileTheme.workflow, ...Object.values(fileTheme.names), ...Object.values(fileTheme.extensions)])
      await Promise.all([...files].map(file =>
        copyFile(path.join(themeRoot, 'icons', file), path.join(dest, file))
      ))
      await copyFile(path.join(themeRoot, 'LICENSE'), path.join(dest, 'LICENSE.txt'))
    }
  }
}
