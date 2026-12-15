import { lstatSync, readFileSync, unlinkSync } from 'node:fs'
import { isAbsolute } from 'node:path'
import { z } from 'zod/v4'
import { buildTool, type ToolDef } from 'src/Tool.js'
import type { PermissionDecision } from 'src/types/permissions.js'
import { fileHistoryEnabled, fileHistoryTrackEdit } from 'src/utils/fileHistory.js'
import { expandPath } from 'src/utils/path.js'
import { checkReadPermissionForTool, checkWritePermissionForTool } from 'src/utils/permissions/filesystem.js'

const inputSchema = z.strictObject({
  file_path: z.string().min(1).refine(isAbsolute, 'Use an absolute file path')
})

type DeleteResult = {
  type: 'delete'
  filePath: string
  originalFile: string
}

// Bound the snapshot stored in the transcript and rendered in the diff viewer.
function inspectFile(path: string) {
  const info = lstatSync(path)
  if (!info.isFile()) throw new Error('Delete only supports regular files.')
  if (info.size > 2 * 1024 * 1024) throw new Error('Delete supports files up to 2 MiB.')
  return info
}

export const FileDeleteTool = buildTool({
  name: 'Delete',
  inputSchema,
  maxResultSizeChars: 4096,
  userFacingName: () => 'Delete',
  async description() {
    return 'Delete one regular UTF-8 or UTF-16LE text file up to 2 MiB. No directories or symlinks.'
  },
  getPath(input) {
    return input.file_path
  },
  async checkPermissions(input, context): Promise<PermissionDecision> {
    const permissions = context.getAppState().toolPermissionContext
    const write = checkWritePermissionForTool(FileDeleteTool, input, permissions)
    if (write.behavior === 'deny') return write
    const read = checkReadPermissionForTool(FileDeleteTool, input, permissions)
    return read.behavior === 'deny' || write.behavior === 'allow' ? read : write
  },
  async call(input, context, _canUseTool, assistantMessage) {
    const filePath = expandPath(input.file_path)
    const before = inspectFile(filePath)
    const lastRead = context.readFileState.get(filePath)
    if (lastRead && Math.floor(before.mtimeMs) > lastRead.timestamp) {
      throw new Error('File changed since last read. Read it again before deleting.')
    }
    const bytes = readFileSync(filePath)
    const encoding = bytes[0] === 0xff && bytes[1] === 0xfe ? 'utf-16le' : 'utf-8'
    const originalFile = new TextDecoder(encoding, { fatal: true }).decode(bytes)
    if (originalFile.includes('\0')) throw new Error('Cannot delete binary files with Delete.')

    if (fileHistoryEnabled() && assistantMessage?.uuid) {
      await fileHistoryTrackEdit(context.updateFileHistoryState, filePath, assistantMessage.uuid)
    }
    context.abortController.signal.throwIfAborted()
    const current = inspectFile(filePath)
    if (current.dev !== before.dev || current.ino !== before.ino ||
        current.ctimeMs !== before.ctimeMs || !bytes.equals(readFileSync(filePath))) {
      throw new Error('File changed during deletion. Read it again before deleting.')
    }
    unlinkSync(filePath)
    context.readFileState.delete(filePath)
    return { data: { type: 'delete' as const, filePath, originalFile } }
  },
  mapToolResultToToolResultBlockParam({ filePath }: DeleteResult, toolUseID) {
    return { type: 'tool_result', tool_use_id: toolUseID, content: `Deleted ${filePath}` }
  }
} satisfies ToolDef<typeof inputSchema, DeleteResult>)
