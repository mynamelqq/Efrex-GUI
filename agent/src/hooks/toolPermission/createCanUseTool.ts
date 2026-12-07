import { APIUserAbortError } from '@anthropic-ai/sdk'
import type { Tool as ToolType, ToolPermissionContext, ToolUseContext } from '../../Tool.js'
import type { AssistantMessage } from '../../package/message.js'
import type { PermissionDecision } from '../../types/permissions.js'
import { logForDebugging } from '../../utils/debug.js'
import { AbortError } from '../../utils/errors.js'
import { logError } from '../../utils/log.js'
import { hasPermissionsToUseTool } from '../../utils/permissions/permissions.js'
import {
  createPermissionContext,
  type PermissionQueueOps,
} from './PermissionContext.js'
import { handleInteractivePermission } from './handlers/interactiveHandler.js'

export type CanUseToolFn<Input extends Record<string, unknown> = Record<string, unknown>> = (
  tool: ToolType,
  input: Input,
  toolUseContext: ToolUseContext,
  assistantMessage: AssistantMessage,
  toolUseID: string,
  forceDecision?: PermissionDecision<Input>,
) => Promise<PermissionDecision<Input>>

export type CreateCanUseToolOptions = {
  setToolPermissionContext: (context: ToolPermissionContext) => void
  queueOps: PermissionQueueOps
}

/**
 * React-free permission pipeline shared by the terminal UI (useCanUseTool)
 * and the Electron desktop worker.
 */
export function createCanUseTool({
  setToolPermissionContext,
  queueOps,
}: CreateCanUseToolOptions): CanUseToolFn {
  return async (tool, input, toolUseContext, assistantMessage, toolUseID, forceDecision) => {
    return new Promise(resolve => {
      const ctx = createPermissionContext(
        tool,
        input,
        toolUseContext,
        assistantMessage,
        toolUseID,
        setToolPermissionContext,
        queueOps,
      )

      if (ctx.resolveIfAborted(resolve)) return

      const decisionPromise =
        forceDecision !== undefined
          ? Promise.resolve(forceDecision)
          : hasPermissionsToUseTool(tool, input, toolUseContext, assistantMessage, toolUseID)

      return decisionPromise
        .then(async result => {
          if (result.behavior === 'allow') {
            if (ctx.resolveIfAborted(resolve)) return
            resolve(
              ctx.buildAllow(result.updatedInput ?? input, {
                decisionReason: result.decisionReason,
              }),
            )
            return
          }

          const appState = toolUseContext.getAppState()
          const description = await tool.description(input as never, {
            isNonInteractiveSession: toolUseContext.options.isNonInteractiveSession,
            toolPermissionContext: appState.toolPermissionContext,
            tools: toolUseContext.options.tools,
          })

          if (ctx.resolveIfAborted(resolve)) return

          switch (result.behavior) {
            case 'deny': {
              resolve(result)
              return
            }

            case 'ask': {
              if (ctx.resolveIfAborted(resolve)) return
              handleInteractivePermission(
                {
                  ctx,
                  description,
                  result,
                  awaitAutomatedChecksBeforeDialog:
                    appState.toolPermissionContext.awaitAutomatedChecksBeforeDialog,
                },
                resolve,
              )
              return
            }
          }
        })
        .catch(error => {
          if (error instanceof AbortError || error instanceof APIUserAbortError) {
            logForDebugging(
              `Permission check threw ${error.constructor.name} for tool=${tool.name}: ${error.message}`,
            )
            ctx.logCancelled()
            resolve(ctx.cancelAndAbort(undefined, true))
          } else {
            logError(error)
            resolve(ctx.cancelAndAbort(undefined, true))
          }
        })
    })
  }
}
