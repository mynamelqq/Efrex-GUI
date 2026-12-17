import type {
  ConnectedMCPServer,
  MCPServerConnection,
} from '../services/mcp/types.js'
import type { Message } from 'src/package/message.js'
import { isEnvDefinedFalsy, isEnvTruthy } from './envUtils.js'
// MCP（Model Context Protocol）服务可以在对话中途随时连接 / 断开。
// 旧方案：用 DANGEROUS_uncachedSystemPromptSection，每一轮对话都重新渲染全部 MCP 指令。只要有服务器晚接入，整个 System Prompt 缓存直接失效，性能很差。
// 本文件实现新方案：增量 Delta 机制
// 不再把全部 MCP 指令塞在静态 system prompt 里；而是通过对话附件（attachment）增量推送变更，让系统提示分片可以稳定缓存，不用每轮重算。
// 这是 MCP 服务指令增量下发模块，配套你上一段 systemPromptSection 缓存体系，用来解决 MCP 服务器动态上下线导致系统提示词频繁失效、缓存频繁击穿的痛点。
export type McpInstructionsDelta = {
  /** Server names — for stateless-scan reconstruction. */
  addedNames: string[]
  /** Rendered "## {name}\n{instructions}" blocks for addedNames. */
  addedBlocks: string[]
  removedNames: string[]
}

/**
 * True → announce MCP server instructions via persisted delta attachments.
 * False → prompts.ts keeps its DANGEROUS_uncachedSystemPromptSection
 * (rebuilt every turn; cache-busts on late connect).
 *
 * Env override for local testing: CLAUDE_CODE_MCP_INSTR_DELTA=true/false
 * wins over both ant bypass and the GrowthBook gate.
 */
export function isMcpInstructionsDeltaEnabled(defaultEnabled = false): boolean {
  if (isEnvTruthy(process.env.CLAUDE_CODE_MCP_INSTR_DELTA)) return true
  if (isEnvDefinedFalsy(process.env.CLAUDE_CODE_MCP_INSTR_DELTA)) return false
  return (
    defaultEnabled || process.env.USER_TYPE === 'ant'
  )
}

// 从压缩边界后的消息重建状态，恢复会话时无需额外维护一份缓存。
export function getMcpUpdate(messages: Message[], clients: MCPServerConnection[]) {
  const known = new Map<string, string>()
  for (const message of messages) {
    if (message.type !== 'user' || !message.isMeta) continue
    const delta = (message as { mcpDelta?: McpInstructionsDelta }).mcpDelta
    if (!delta) continue
    for (const name of delta.removedNames) known.delete(name)
    delta.addedNames.forEach((name, i) => known.set(name, delta.addedBlocks[i]!))
  }
  const current = new Map<string, string>()
  for (const client of clients) {
    if (client.type === 'connected' && client.instructions) {
      current.set(client.name, `## ${client.name}\n${client.instructions}`)
    }
  }
  const addedNames = [...current.keys()].filter(name => current.get(name) !== known.get(name)).sort()
  const removedNames = [...known.keys()].filter(name => !current.has(name)).sort()
  if (!addedNames.length && !removedNames.length) return
  const addedBlocks = addedNames.map(name => current.get(name)!)
  return {
    mcpDelta: { addedNames, addedBlocks, removedNames },
    content: [
      '<system-reminder>',
      'MCP server updates. These server-provided instructions supersede earlier entries for the same servers.',
      removedNames.length && `No longer available: ${removedNames.join(', ')}`,
      ...addedBlocks,
      '</system-reminder>',
    ].filter(Boolean).join('\n\n'),
  }
}





