import { mkdirSync, readFileSync, writeFileSync } from 'node:fs'
import { dirname, join, resolve } from 'node:path'
import { getEfrexConfigHomeDir } from '../envUtils.js'

type Settings = Record<string, unknown> & { env?: Record<string, string> }
type ConnectionInput = { provider: 'openai' | 'anthropic'; model: string; baseUrl: string; apiKey: string }

const userSettingsPath = () => join(getEfrexConfigHomeDir(), 'settings.json')

function readSettingsFile(file: string): Settings {
  let text: string
  try { text = readFileSync(file, 'utf8') }
  catch (error) {
    if ((error as NodeJS.ErrnoException).code === 'ENOENT') return {}
    throw error
  }
  if (!text.trim()) return {}
  let value: unknown
  try { value = JSON.parse(text) }
  catch { throw new Error(`Invalid JSON syntax in settings file at ${file}`) }
  if (!value || typeof value !== 'object' || Array.isArray(value)) throw new Error(`Invalid settings file at ${file}`)
  return value as Settings
}

/** A fresh disk read keeps the host independent of the worker's settings cache. */
export function readDesktopSettings(workspace?: string) {
  const files = [userSettingsPath()]
  if (workspace) {
    const root = resolve(workspace)
    files.push(join(root, '.efrex', 'settings.json'), join(root, '.efrex', 'settings.local.json'))
  }
  return files.reduce<Settings>((merged, file) => {
    const source = readSettingsFile(file)
    return { ...merged, ...source, env: { ...merged.env, ...source.env } }
  }, {})
}

export function readDesktopConnection(workspace?: string) {
  const settings = readDesktopSettings(workspace)
  const env = settings.env || {}
  const provider = String(env.Provider || settings.modelType || process.env.Provider || 'openai').toLowerCase()
  const normalizedProvider = provider === 'anthropic' ? 'anthropic' : 'openai'
  return {
    type: 'settings_snapshot',
    provider: normalizedProvider,
    model: String(env.MODEL || settings.model || process.env.MODEL || ''),
    baseUrl: String(env.BASE_URL || process.env.BASE_URL || ''),
    hasToken: Boolean((env.AUTH_TOKEN || process.env.AUTH_TOKEN || '').trim()),
    file: userSettingsPath(),
    errors: [] as unknown[]
  }
}

export function saveDesktopConnection(value: ConnectionInput, workspace?: string) {
  if (!value || (value.provider !== 'openai' && value.provider !== 'anthropic')) throw new Error('请选择有效的服务类型')
  const model = typeof value.model === 'string' ? value.model.trim() : ''
  const baseUrl = typeof value.baseUrl === 'string' ? value.baseUrl.trim() : ''
  const apiKey = typeof value.apiKey === 'string' ? value.apiKey.trim() : ''
  if (!model || model.length > 200) throw new Error('请输入有效的模型名称')
  if (baseUrl.length > 2000) throw new Error('API 地址过长')
  if (baseUrl) {
    const url = new URL(baseUrl)
    if (url.protocol !== 'http:' && url.protocol !== 'https:') throw new Error('API 地址须使用 http 或 https')
  }
  if (apiKey.length > 8192) throw new Error('API 密钥过长')
  const settings = readSettingsFile(userSettingsPath())
  const env = { ...settings.env }
  if (!apiKey && !env.AUTH_TOKEN && !process.env.AUTH_TOKEN?.trim()) throw new Error('请输入 API 密钥')
  env.Provider = value.provider
  env.MODEL = model
  if (baseUrl) env.BASE_URL = baseUrl
  else delete env.BASE_URL
  if (apiKey) env.AUTH_TOKEN = apiKey
  if (value.provider === 'openai') {
    env.OPENAI_MODEL = model
    if (baseUrl) env.OPENAI_BASE_URL = baseUrl
    else delete env.OPENAI_BASE_URL
    env.OPENAI_API_KEY = env.AUTH_TOKEN
    delete env.ANTHROPIC_MODEL
    delete env.ANTHROPIC_BASE_URL
    delete env.ANTHROPIC_AUTH_TOKEN
  } else {
    env.ANTHROPIC_MODEL = model
    if (baseUrl) env.ANTHROPIC_BASE_URL = baseUrl
    else delete env.ANTHROPIC_BASE_URL
    env.ANTHROPIC_AUTH_TOKEN = env.AUTH_TOKEN
    delete env.OPENAI_MODEL
    delete env.OPENAI_BASE_URL
    delete env.OPENAI_API_KEY
  }
  settings.modelType = value.provider
  settings.model = model
  settings.env = env
  const file = userSettingsPath()
  mkdirSync(dirname(file), { recursive: true })
  writeFileSync(file, `${JSON.stringify(settings, null, 2)}\n`, 'utf8')
  return readDesktopConnection(workspace)
}
