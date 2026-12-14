import { mkdirSync, readFileSync, realpathSync, writeFileSync } from 'node:fs'
import { join } from 'node:path'
import { getEfrexConfigHomeDir } from './envUtils.js'

const trustFile = () => join(getEfrexConfigHomeDir(), 'trusted-workspaces.json')
const identity = (workspace: string) => {
  const resolved = realpathSync.native(workspace)
  return process.platform === 'win32' ? resolved.toLowerCase() : resolved
}

function readTrustedWorkspaces(): string[] {
  try {
    const value = JSON.parse(readFileSync(trustFile(), 'utf8'))
    if (!Array.isArray(value) || value.some(item => typeof item !== 'string')) {
      throw new Error('工作目录信任记录格式无效')
    }
    return value
  } catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return []
    throw error
  }
}

export function isDesktopWorkspaceTrusted(workspace: string): boolean {
  return readTrustedWorkspaces().includes(identity(workspace))
}

export function trustDesktopWorkspace(workspace: string): void {
  const trusted = new Set(readTrustedWorkspaces())
  trusted.add(identity(workspace))
  mkdirSync(getEfrexConfigHomeDir(), { recursive: true })
  writeFileSync(trustFile(), `${JSON.stringify([...trusted], null, 2)}\n`, 'utf8')
}
