import { readdir, readFile, realpath, stat } from 'node:fs/promises'
import { homedir } from 'node:os'
import { basename, dirname, join, relative, resolve, sep } from 'node:path'
import { getEfrexConfigHomeDir } from './envUtils.js'
import { coerceDescriptionToString, parseBooleanFrontmatter, parseFrontmatter } from './frontmatterParser.js'
import { roughTokenCountEstimation } from '../services/tokenEstimation.js'
import { extractDescriptionFromMarkdown, parseSkillPaths } from '../skills/skillMetadata.js'
import { verifyMetadata } from '../skills/bundled/verifyContent.js'
import { isSettingSourceEnabled } from './settings/constants.js'

type Source = 'userSettings' | 'projectSettings'
type SkillFile = {
  file: string
  name: string
  source: Source
  loadedFrom: 'skills' | 'commands_DEPRECATED'
}

export type DesktopSkillInfo = {
  name: string
  description: string
  whenToUse?: string
  argumentHint?: string
  source: Source | 'bundled' | 'mcp'
  loadedFrom: SkillFile['loadedFrom'] | 'bundled' | 'mcp'
  conditionalRoot?: string
}

export type DesktopContextSkillInfo = {
  name: string
  description: string
  whenToUse?: string
  source: Source | 'bundled'
  loadedFrom: SkillFile['loadedFrom'] | 'bundled'
  path?: string
  tokens: number
}

const MAX_LISTING_DESC_CHARS = 250

function estimateSkillListingTokens(name: string, description: string, whenToUse?: string) {
  const combined = whenToUse ? `${description} - ${whenToUse}` : description
  const clipped = combined.length > MAX_LISTING_DESC_CHARS
    ? combined.slice(0, MAX_LISTING_DESC_CHARS - 1) + '\u2026'
    : combined
  return roughTokenCountEstimation(`- ${name}: ${clipped}`)
}

async function entries(dir: string) {
  return readdir(dir, { withFileTypes: true }).catch(() => [])
}

async function skills(dir: string, source: Source): Promise<SkillFile[]> {
  return (await entries(dir))
    .filter(entry => entry.isDirectory() || entry.isSymbolicLink())
    .map(({ name }) => ({ file: join(dir, name, 'SKILL.md'), name, source, loadedFrom: 'skills' }))
}

async function commands(base: string, source: Source, dir = base, parents = new Set<string>()): Promise<SkillFile[]> {
  const id = await realpath(dir).catch(() => null)
  if (!id || parents.has(id)) return []
  const ancestors = new Set(parents).add(id)
  const files: string[] = []
  const children: Promise<SkillFile[]>[] = []
  for (const entry of await entries(dir)) {
    const file = join(dir, entry.name)
    const info = entry.isSymbolicLink() ? await stat(file).catch(() => null) : entry
    if (info?.isDirectory()) children.push(commands(base, source, file, ancestors))
    else if (info?.isFile() && entry.name.endsWith('.md')) files.push(file)
  }
  const skill = files.find(file => /^skill\.md$/i.test(basename(file)))
  const local = (skill ? [skill] : files).map(file => ({
    file,
    name: (skill ? relative(base, dir) || basename(dir) : relative(base, file).slice(0, -3)).split(sep).join(':'),
    source,
    loadedFrom: 'commands_DEPRECATED' as const,
  }))
  return [...local, ...(await Promise.all(children)).flat()]
}

async function discover(workspace?: string) {
  const roots: { dir: string; source: Source }[] = []
  if (isSettingSourceEnabled('userSettings')) roots.push({ dir: getEfrexConfigHomeDir(), source: 'userSettings' })
  if (workspace && isSettingSourceEnabled('projectSettings')) {
    const home = resolve(homedir())
    for (let dir = resolve(workspace); relative(home, dir); dir = dirname(dir)) {
      roots.push({ dir: join(dir, '.efrex'), source: 'projectSettings' })
      if (dirname(dir) === dir || await stat(join(dir, '.git')).catch(() => null)) break
    }
  }
  return (await Promise.all([
    ...roots.map(({ dir, source }) => skills(join(dir, 'skills'), source)),
    ...roots.map(({ dir, source }) => commands(join(dir, 'commands'), source)),
  ])).flat()
}

// 发送前只检查元数据，包含不可手动调用的技能，正文变化也会使缓存失效。
export async function desktopSkillRevision(workspace: string, dynamicDirs: string[]) {
  const [files, dynamic] = await Promise.all([
    discover(workspace),
    Promise.all(dynamicDirs.map(dir => skills(dir, 'projectSettings'))),
  ])
  const versions = await Promise.all([...files, ...dynamic.flat()].map(async ({ file }) => {
    const info = await stat(file, { bigint: true }).catch(() => null)
    return info && JSON.stringify([file, String(info.ino), String(info.size), String(info.mtimeNs), String(info.ctimeNs)])
  }))
  return versions.filter(Boolean).sort().join('\n')
}

export async function listDesktopSkills(workspace?: string, includeConditional = false): Promise<DesktopSkillInfo[]> {
  const files = await discover(workspace)
  const results = await Promise.all(files.map(async ({ file, name, source, loadedFrom }) => {
    try {
      const [raw, id] = await Promise.all([readFile(file, 'utf8'), realpath(file)])
      const { frontmatter: meta, content } = parseFrontmatter(raw, file)
      const conditionalRoot = loadedFrom === 'skills' && parseSkillPaths(meta) ? dirname(file) : undefined
      const item: DesktopSkillInfo = {
        name, source, loadedFrom, conditionalRoot,
        description: coerceDescriptionToString(meta.description, name) ??
          extractDescriptionFromMarkdown(content, loadedFrom === 'skills' ? 'Skill' : 'Custom command'),
        argumentHint: meta['argument-hint'] == null ? undefined : String(meta['argument-hint']),
        whenToUse: meta.when_to_use as string | undefined,
      }
      return { id, item, visible: meta['user-invocable'] === undefined || parseBooleanFrontmatter(meta['user-invocable']) }
    } catch {
      return null
    }
  }))
  const items: DesktopSkillInfo[] = [{
    ...verifyMetadata,
    source: 'bundled',
    loadedFrom: 'bundled',
  }]
  const seen = new Set<string>()
  const names = new Set(items.map(item => item.name))
  for (const result of results) {
    if (!result || seen.has(result.id)) continue
    seen.add(result.id)
    const { item, visible } = result
    if (item.conditionalRoot && !includeConditional) continue
    if (names.has(item.name)) continue
    if (!item.conditionalRoot) names.add(item.name)
    if (visible) items.push(item)
  }
  return items
}

// 统计会话初始注入到模型 skill_listing 的技能及其预估 token 占用。
export async function listDesktopContextSkills(workspace?: string): Promise<DesktopContextSkillInfo[]> {
  const files = await discover(workspace)
  const results = await Promise.all(files.map(async ({ file, name, source, loadedFrom }) => {
    try {
      const [raw, id] = await Promise.all([readFile(file, 'utf8'), realpath(file)])
      const { frontmatter: meta, content } = parseFrontmatter(raw, file)
      if (loadedFrom === 'skills' && parseSkillPaths(meta)) return null
      if (parseBooleanFrontmatter(meta['disable-model-invocation'])) return null
      const description = coerceDescriptionToString(meta.description, name) ??
        extractDescriptionFromMarkdown(content, loadedFrom === 'skills' ? 'Skill' : 'Custom command')
      const whenToUse = meta.when_to_use as string | undefined
      return {
        id,
        item: {
          name,
          description,
          whenToUse,
          source,
          loadedFrom,
          path: file,
          tokens: estimateSkillListingTokens(name, description, whenToUse),
        } as DesktopContextSkillInfo,
      }
    } catch {
      return null
    }
  }))
  const items: DesktopContextSkillInfo[] = [{
    ...verifyMetadata,
    source: 'bundled',
    loadedFrom: 'bundled',
    tokens: estimateSkillListingTokens(verifyMetadata.name, verifyMetadata.description),
  }]
  const seen = new Set<string>()
  const names = new Set(items.map(item => item.name))
  for (const result of results) {
    if (!result || seen.has(result.id)) continue
    seen.add(result.id)
    if (names.has(result.item.name)) continue
    names.add(result.item.name)
    items.push(result.item)
  }
  return items
}
