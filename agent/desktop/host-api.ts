// Keep this entry free of Agent runtime and terminal UI imports.
export { readDesktopProjectContext } from '../src/utils/desktopProjectContext.js'
export { listDesktopSkills } from '../src/utils/desktopSkills.js'
export { isDesktopWorkspaceTrusted, trustDesktopWorkspace } from '../src/utils/workspaceTrust.js'
export { findDesktopPlan, loadDesktopHistory, loadDesktopSession, renameDesktopSession, deleteDesktopSession } from '../src/utils/sessionHistory.js'
export { createDesktopBranch } from '../src/utils/desktopBranch.js'
export { getEfrexConfigHomeDir } from '../src/utils/envUtils.js'
export { validateUuid, extractJsonStringField } from '../src/utils/sessionStoragePortable.js'
export { readDesktopConnection, saveDesktopConnection } from '../src/utils/settings/desktopConnection.js'
export {
  MAX_DESKTOP_IMAGE_FILE_BYTES,
  MAX_DESKTOP_PASTED_IMAGES,
  inspectDesktopAttachmentPath,
  readDesktopImageFileMeta,
  validateDesktopPastedImages
} from '../src/utils/imagePastePortable.js'
