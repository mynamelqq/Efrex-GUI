import { LRUCache } from 'lru-cache'
import { normalize } from 'path'
import type { Message } from '../package/message.js'
import { expandPath } from './path.js'

export type FileState = {//Grep的文本作为缓存offsetlimit
  content: string
  timestamp: number
  offset: number | undefined
  limit: number | undefined
// 当此条目由**自动注入**生成（例如 CLAUDE.md 文件），
// 且注入内容与磁盘文件不一致时（已剔除 HTML 注释、剔除前置元数据、截断 MEMORY.md 内容），该值为 true。
// 模型仅查看了**部分内容**；
// 执行编辑/写入操作前，必须先要求用户显式执行读取操作。
// 此处的 `content` 存储的是**磁盘原始字节数据**（用于 getChangedFiles 生成差异对比），而非模型实际看到的内容。
  isPartialView?: boolean//标记文件内容是否被自动处理过（删减、截断）、模型只看到了不完整内容；
}

// Default max entries for read file state caches
export const READ_FILE_STATE_CACHE_SIZE = 100

// Default size limit for file state caches (25MB)
// This prevents unbounded memory growth from large file contents
const DEFAULT_MAX_CACHE_SIZE_BYTES = 25 * 1024 * 1024

/**
 * A file state cache that normalizes all path keys before access.
 * This ensures consistent cache hits regardless of whether callers pass
 * relative vs absolute paths with redundant segments (e.g. /foo/../bar)
 * or mixed path separators on Windows (/ vs \).
 */
export class FileStateCache {
  private cache: LRUCache<string, FileState>

  constructor(maxEntries: number, maxSizeBytes: number) {
    this.cache = new LRUCache<string, FileState>({
      max: maxEntries,
      maxSize: maxSizeBytes,
      sizeCalculation: value => Math.max(1, Buffer.byteLength(value.content)),
    })
  }

  get(key: string): FileState | undefined {
    return this.cache.get(normalize(key))
  }

  set(key: string, value: FileState): this {
    this.cache.set(normalize(key), value)
    return this
  }

  has(key: string): boolean {
    return this.cache.has(normalize(key))
  }

  delete(key: string): boolean {
    return this.cache.delete(normalize(key))
  }

  clear(): void {
    this.cache.clear()
  }

  get size(): number {
    return this.cache.size
  }

  get max(): number {
    return this.cache.max
  }

  get maxSize(): number {
    return this.cache.maxSize
  }

  get calculatedSize(): number {
    return this.cache.calculatedSize
  }

  keys(): IterableIterator<string> {
    return this.cache.keys()
  }

  entries(): IterableIterator<[string, FileState]> {
    return this.cache.entries()
  }

  dump(): ReturnType<LRUCache<string, FileState>['dump']> {
    return this.cache.dump()
  }

  load(entries: ReturnType<LRUCache<string, FileState>['dump']>): void {
    this.cache.load(entries)
  }
}

/**
 * Factory function to create a size-limited FileStateCache.
 * Uses LRUCache's built-in size-based eviction to prevent memory bloat.
 * Note: Images are not cached (see FileReadTool) so size limit is mainly
 * for large text files, notebooks, and other editable content.
 */
export function createFileStateCacheWithSizeLimit(
  maxEntries: number,
  maxSizeBytes: number = DEFAULT_MAX_CACHE_SIZE_BYTES,
): FileStateCache {
  return new FileStateCache(maxEntries, maxSizeBytes)
}

// Helper function to convert cache to object (used by compact.ts)
export function cacheToObject(
  cache: FileStateCache,
): Record<string, FileState> {
  return Object.fromEntries(cache.entries())
}

// Helper function to get all keys from cache (used by several components)
export function cacheKeys(cache: FileStateCache): string[] {
  return Array.from(cache.keys())
}

// Helper function to clone a FileStateCache
// Preserves size limit configuration from the source cache
export function cloneFileStateCache(cache: FileStateCache): FileStateCache {
  const cloned = createFileStateCacheWithSizeLimit(cache.max, cache.maxSize)
  cloned.load(cache.dump())
  return cloned
}

// Merge two file state caches, with more recent entries (by timestamp) overriding older ones
export function mergeFileStateCaches(
  first: FileStateCache,
  second: FileStateCache,
): FileStateCache {
  const merged = cloneFileStateCache(first)
  for (const [filePath, fileState] of second.entries()) {
    const existing = merged.get(filePath)
    // Only override if the new entry is more recent
    if (!existing || fileState.timestamp > existing.timestamp) {
      merged.set(filePath, fileState)
    }
  }
  return merged
}

function normalizeLineEndings(content: string): string {
  return content.replace(/\r\n/g, '\n')
}

function parseMessageTimestamp(timestamp: unknown): number {
  if (typeof timestamp === 'string') {
    const parsed = Date.parse(timestamp)
    if (Number.isFinite(parsed)) {
      return Math.floor(parsed)
    }
  }
  return Date.now()
}

function extractToolResultMeta(
  message: Message,
): { toolUseId?: string; isError: boolean } {
  if (message.type !== 'user') return { isError: false }
  const content = message.message.content
  if (!Array.isArray(content)) return { isError: false }
  for (const rawBlock of content) {
    if (!rawBlock || typeof rawBlock !== 'object') continue
    const block = rawBlock as unknown as Record<string, unknown>
    if (block.type === 'tool_result') {
      return {
        toolUseId:
          typeof block.tool_use_id === 'string' ? block.tool_use_id : undefined,
        isError: block.is_error === true,
      }
    }
  }
  return { isError: false }
}

/**
 * Rebuild readFileState from a resumed conversation's message history.
 * Clears any stale entries first, then replays Read / Write / Edit toolUseResult
 * records in chronological order so subsequent Write/Edit staleness checks know
 * which files were already read or written in the resumed session.
 */
export function restoreReadFileState(
  cache: FileStateCache,
  messages: Message[],
  baseDir: string,
): void {
  cache.clear()

  const toolUseInputs = new Map<string, Record<string, unknown>>()

  for (const msg of messages) {
    if (msg.type === 'assistant') {
      const content = msg.message.content
      if (!Array.isArray(content)) continue
      for (const rawBlock of content) {
        if (!rawBlock || typeof rawBlock !== 'object') continue
        const block = rawBlock as unknown as Record<string, unknown>
        if (
          block.type === 'tool_use' &&
          typeof block.id === 'string' &&
          block.input &&
          typeof block.input === 'object'
        ) {
          toolUseInputs.set(block.id, block.input as Record<string, unknown>)
        }
      }
      continue
    }

    if (msg.type !== 'user') continue

    const { toolUseId, isError } = extractToolResultMeta(msg)
    if (isError) continue

    const rawResult = (msg as { toolUseResult?: unknown }).toolUseResult
    if (!rawResult || typeof rawResult !== 'object') continue

    const tur = rawResult as Record<string, unknown>
    const timestamp = parseMessageTimestamp(msg.timestamp)

    // 1. FileReadTool text result
    if (tur.type === 'text' && tur.file && typeof tur.file === 'object') {
      const file = tur.file as Record<string, unknown>
      if (
        typeof file.filePath === 'string' &&
        typeof file.content === 'string'
      ) {
        const fullPath = expandPath(file.filePath, baseDir)
        const toolInput = toolUseId ? toolUseInputs.get(toolUseId) : undefined
        let offset: number | undefined
        let limit: number | undefined

        if (toolInput) {
          offset =
            typeof toolInput.offset === 'number' ? toolInput.offset : undefined
          limit =
            typeof toolInput.limit === 'number' ? toolInput.limit : undefined
        } else {
          const startLine =
            typeof file.startLine === 'number' ? file.startLine : 1
          const numLines =
            typeof file.numLines === 'number' ? file.numLines : undefined
          const totalLines =
            typeof file.totalLines === 'number' ? file.totalLines : undefined
          const isFull =
            startLine === 1 &&
            numLines !== undefined &&
            totalLines !== undefined &&
            numLines === totalLines
          if (!isFull) {
            offset = startLine
            limit = numLines
          }
        }

        cache.set(fullPath, {
          content: normalizeLineEndings(file.content),
          timestamp,
          offset,
          limit,
        })
      }
      continue
    }

    // 2. FileWriteTool result (create / update)
    if (
      (tur.type === 'create' || tur.type === 'update') &&
      typeof tur.filePath === 'string' &&
      typeof tur.content === 'string'
    ) {
      const fullPath = expandPath(tur.filePath, baseDir)
      cache.set(fullPath, {
        content: normalizeLineEndings(tur.content),
        timestamp,
        offset: undefined,
        limit: undefined,
      })
      continue
    }

    // 3. FileEditTool result (update / create)
    if (
      (tur.type === 'update' || tur.type === 'create') &&
      typeof tur.filePath === 'string' &&
      typeof tur.originalFile === 'string' &&
      typeof tur.oldString === 'string' &&
      typeof tur.newString === 'string'
    ) {
      const updatedContent =
        tur.oldString === '' && tur.type === 'create'
          ? tur.newString
          : tur.replaceAll === true
            ? tur.originalFile.replaceAll(tur.oldString, tur.newString)
            : tur.originalFile.replace(tur.oldString, tur.newString)

      const fullPath = expandPath(tur.filePath, baseDir)
      cache.set(fullPath, {
        content: normalizeLineEndings(updatedContent),
        timestamp,
        offset: undefined,
        limit: undefined,
      })
    }
  }
}
