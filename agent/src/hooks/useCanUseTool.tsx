import * as React from 'react';
import { useCallback } from 'react';
import type { ToolPermissionContext } from '../Tool.js';
import type { ToolUseConfirm } from 'src/components/permissions/PermissionRequest.js';
import { createPermissionQueueOps } from './toolPermission/PermissionContext.js';
import {
  createCanUseTool,
  type CanUseToolFn,
} from './toolPermission/createCanUseTool.js';

export type { CanUseToolFn };

function useCanUseTool(
  setToolUseConfirmQueue: React.Dispatch<React.SetStateAction<ToolUseConfirm[]>>,//当需要用户确认时（`behavior === 'ask'`），Hook 会创建一个 `ToolUseConfirm` 对象并通过此函数推入队列
  setToolPermissionContext: (context: ToolPermissionContext) => void,
): CanUseToolFn {
  return useCallback<CanUseToolFn>(
    (tool, input, toolUseContext, assistantMessage, toolUseID, forceDecision) =>
      createCanUseTool({
        setToolPermissionContext,
        queueOps: createPermissionQueueOps(setToolUseConfirmQueue),
      })(tool, input, toolUseContext, assistantMessage, toolUseID, forceDecision),
    [setToolUseConfirmQueue, setToolPermissionContext],
  );
}

export default useCanUseTool;
