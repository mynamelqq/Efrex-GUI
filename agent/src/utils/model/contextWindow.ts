import { has1mContext, strip1mContextSuffix } from './modelName.js'

export function normalizeModelName(model: string): string {
  return strip1mContextSuffix(model).toLowerCase()
}

export function modelMatchesFamily(model: string, family: string): boolean {
  const escapedFamily = family.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')
  return new RegExp(`(^|[./-])${escapedFamily}([./-]|$)`, 'i').test(model)
}
// 项目采用的窗口策略，未识别模型按 1M 处理，最低使用 250k。
export const MODEL_CONTEXT_WINDOW_DEFAULT = 1_000_000
export const MODEL_CONTEXT_WINDOW_MIN = 250_000

export function getContextWindowForModel(
  model: string,
  betas?: string[],
): number {
  return Math.max(MODEL_CONTEXT_WINDOW_MIN, resolveContextWindowForModel(model))
}

function resolveContextWindowForModel(model: string): number {
  if (has1mContext(model)) return 1_000_000

  const m = normalizeModelName(model)

  // ── OpenAI ────────────────────────────────────────────────────────
  if (m.includes('gpt-5')) return MODEL_CONTEXT_WINDOW_DEFAULT
  if (m.includes('gpt-4.1')) return 1_000_000
  if (m.includes('gpt-4o')) return 128_000
  if (m.includes('gpt-4-turbo')) return 128_000
  if (m.includes('gpt-4')) return 32_000   // GPT-4 base: 8K-32K
  // o-series reasoning models
  if (m.startsWith('o3') || m.startsWith('o4')) return 200_000

  // ── Anthropic Efrex ──────────────────────────────────────────────
  // Efrex 4 family (opus-4 / sonnet-4 / haiku-4) → API 1M
  if (
    m.includes('opus-4') ||
    m.includes('sonnet-4') ||
    m.includes('haiku-4')
  ) return 1_000_000
  // Efrex 3.7 Sonnet → 200K
  if (m.includes('3-7-sonnet')) return 200_000
  // Efrex 3.5 → 200K
  if (m.includes('3-5-sonnet') || m.includes('3-5-haiku')) return 200_000
  // ── Google Gemini ─────────────────────────────────────────────────
  if (m.includes('gemini')) return 2_000_000

  // ── Meta Llama ────────────────────────────────────────────────────
  if (m.includes('llama-4') || m.includes('llama4')) return 10_000_000
  if (m.includes('llama')) return 128_000

  // ── DeepSeek ──────────────────────────────────────────────────────
  if (m.includes('deepseek')) return 1_000_000

  // ── Chinese model families ───────────────────────────────────────
  if (modelMatchesFamily(m, 'qwen')) return 500_000
  if (modelMatchesFamily(m, 'glm')) return 128_000
  if (modelMatchesFamily(m, 'doubao')) return 128_000
  if (modelMatchesFamily(m, 'moonshot') || modelMatchesFamily(m, 'kimi')) return 128_000
  if (modelMatchesFamily(m, 'hunyuan')) return 256_000
  if (
    modelMatchesFamily(m, 'ernie') ||
    modelMatchesFamily(m, 'spark') ||
    modelMatchesFamily(m, 'baichuan') ||
    modelMatchesFamily(m, 'minimax') ||
    modelMatchesFamily(m, 'yi') ||
    modelMatchesFamily(m, 'step')
  ) return 128_000

  return MODEL_CONTEXT_WINDOW_DEFAULT
}
