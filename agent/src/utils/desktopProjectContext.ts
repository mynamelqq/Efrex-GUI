import { lstat, readFile } from 'node:fs/promises'
import { basename, dirname, join } from 'node:path'
import { getBaseSystemPrompt } from '../constants/baseSystemPrompt.js'
import { roughTokenCountEstimation as estimate } from '../services/tokenEstimation.js'
import { listDesktopContextSkills } from './desktopSkills.js'
import { getEfrexConfigHomeDir, isEnvTruthy } from './envUtils.js'

const prompt = estimate(getBaseSystemPrompt().join('\n\n'))

type InstructionEntry = {
  path: string
  scope: 'user' | 'project' | 'local'
}

function instructionPaths(workspace: string): InstructionEntry[] {
  if (isEnvTruthy(process.env.DISABLE_Efrex_MDS)) return []
  const directories: string[] = []
  for (let dir = workspace; dirname(dir) !== dir; dir = dirname(dir)) {
    directories.unshift(dir)
  }
  return [
    { path: join(getEfrexConfigHomeDir(), 'Efrex.md'), scope: 'user' },
    ...directories.flatMap(dir => [
      { path: join(dir, 'AGENTS.md'), scope: 'project' as const },
      { path: join(dir, '.efrex', 'AGENTS.md'), scope: 'project' as const },
      { path: join(dir, 'AGENTS.local.md'), scope: 'local' as const }
    ])
  ]
}

async function readInstruction({ path, scope }: InstructionEntry) {
  try {
    if (!(await lstat(path)).isFile()) return null
    const content = (await readFile(path, 'utf8'))
      .replace(/^\uFEFF?---\r?\n[\s\S]*?\r?\n---(?:\r?\n|$)/, '')
      .replace(/<!--[\s\S]*?-->/g, '')
      .trim()
    if (!content) return null
    return {
      path,
      name: basename(path),
      scope,
      tokens: estimate(content),
      preview: content.slice(0, 320).replace(/^#{1,6}\s+/gm, '').replace(/\s+/g, ' ')
    }
  } catch (error) {
    const code = (error as NodeJS.ErrnoException).code
    if (code === 'ENOENT' || code === 'ENOTDIR') return null
    throw error
  }
}

// 设置页展示磁盘上的指令正文、初始加载的技能摘要与静态提示词，不展开运行时引用。
export async function readDesktopProjectContext(workspace: string) {
  const [rawFiles, skillItems] = await Promise.all([
    Promise.all(instructionPaths(workspace).map(readInstruction)),
    listDesktopContextSkills(workspace)
  ])
  const files = rawFiles.filter(file => file !== null)
  return {
    files,
    instructions: files.reduce((total, file) => total + file.tokens, 0),
    skills: skillItems.reduce((total, skill) => total + skill.tokens, 0),
    skillItems,
    prompt
  }
}
