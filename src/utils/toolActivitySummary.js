import {
  getFileToolKind,
  getToolFilePath,
  normalizeFileKey,
  parseToolInput,
  splitDisplayPath
} from './fileDiffAggregate.js'

const WORKFLOW_ORDER = [
  'search',
  'read',
  'list',
  'web',
  'command',
  'edit',
  'delete',
  'task',
  'question',
  'load',
  'mcp',
  'other'
]

const RECOGNIZABLE_COMMAND_RE = /^(?:npm|pnpm|yarn|bun|npx|node|git|rg|grep|pytest|python|python3|vitest|jest|tsc|vite|cargo|go|make|docker|eslint|prettier|mvn|gradle)\b/i

const collapseSpaces = value => String(value ?? '').replace(/\s+/g, ' ').trim()

const truncateText = (value, maxLength = 32) => {
  const clean = collapseSpaces(value)
  if (!clean) return ''
  return clean.length > maxLength ? `${clean.slice(0, maxLength - 1)}…` : clean
}

const parseInputSafe = tool => {
  const parsed = parseToolInput(tool?.input)
  if (Object.keys(parsed).length > 0) return parsed
  if (typeof tool?.input === 'string' && tool.input.trim()) {
    return { command: tool.input }
  }
  return {}
}

export function classifyToolActivity(tool) {
  const name = String(tool?.name || '').trim()
  const lower = name.toLowerCase()
  if (/askuser|question/.test(lower)) return 'question'
  if (/^task(create|update|list|get)$/.test(lower)) return 'task'
  if (/toolsearch|discoverskills|skill/.test(lower)) return 'load'
  if (/websearch|webfetch|webscrape|search_web|scrape|fetch/.test(lower)) return 'web'
  if (/edit|write|notebook/.test(lower)) return 'edit'
  if (name === 'Delete') return 'delete'
  if (/^(glob|grep)$/.test(lower)) return 'search'
  if (/read/.test(lower)) return 'read'
  if (/^(ls|list)$/.test(lower)) return 'list'
  if (/powershell|bash|shell|exec|terminal/.test(lower)) return 'command'
  if (/^mcp__/.test(lower)) return 'mcp'
  return 'other'
}

export function getToolGroupIcon(tools = []) {
  const categories = new Set((tools || []).map(classifyToolActivity))
  if (categories.has('edit')) return 'pencil'
  if (categories.has('read') || categories.has('list')) return 'book'
  if (categories.has('search') || categories.has('web')) return 'search'
  if (categories.has('command')) return 'terminal'
  if (categories.has('question')) return 'chat'
  if (categories.has('task')) return 'check'
  return 'wrench'
}

const getDisplayFileName = filePath => {
  const { fileName } = splitDisplayPath(filePath)
  return fileName || String(filePath || '').trim()
}

const formatNameList = (names, unit, maxNames = 2) => {
  if (!names.length) return ''
  if (names.length === 1) return names[0]
  if (names.length <= maxNames) return names.join('、')
  return `${names.slice(0, maxNames).join('、')} 等 ${names.length} 个${unit}`
}

const extractReadEntry = tool => {
  const input = parseInputSafe(tool)
  const fileObj = tool?.toolUseResult?.file
  const filePath = String(
    input.file_path
    || input.path
    || input.fileName
    || tool?.toolUseResult?.filePath
    || fileObj?.filePath
    || ''
  ).trim()

  const offset = Number(input.offset)
  const limit = Number(input.limit)
  let rangeLabel = ''
  if (offset > 0 && limit > 0) {
    rangeLabel = `#L${offset}-${offset + limit - 1}`
  } else if (
    Number(fileObj?.startLine) > 0
    && Number(fileObj?.numLines) > 0
    && Number(fileObj?.totalLines) > Number(fileObj?.numLines)
  ) {
    const start = Number(fileObj.startLine)
    rangeLabel = `#L${start}-${start + Number(fileObj.numLines) - 1}`
  } else if (offset > 0) {
    rangeLabel = `#L${offset}+`
  }

  return {
    fileKey: filePath ? normalizeFileKey(filePath) : '',
    fileName: filePath ? getDisplayFileName(filePath) : '',
    rangeLabel
  }
}

const collectReadFiles = readTools => {
  const map = new Map()
  for (const tool of readTools) {
    const entry = extractReadEntry(tool)
    if (!entry.fileKey) continue
    if (!map.has(entry.fileKey)) {
      map.set(entry.fileKey, { ...entry, count: 1 })
    } else {
      map.get(entry.fileKey).count++
    }
  }
  return [...map.values()]
}

const isCreatedFileBucket = tools => {
  const firstTool = tools[0]
  const firstResult = firstTool?.toolUseResult
  const firstInput = parseInputSafe(firstTool)
  const firstKind = getFileToolKind(firstTool)
  return Boolean(
    firstResult?.type === 'create'
    || firstResult?.originalFile === null
    || (firstKind === 'edit' && firstResult?.type !== 'update' && firstInput.old_string === '')
    || (firstKind === 'write' && firstResult?.type !== 'update' && firstResult?.originalFile == null)
  )
}

const collectEditFiles = editTools => {
  const map = new Map()
  for (const tool of editTools) {
    const filePath = getToolFilePath(tool)
    if (!filePath) continue
    const fileKey = normalizeFileKey(filePath)
    let bucket = map.get(fileKey)
    if (!bucket) {
      bucket = {
        fileKey,
        fileName: getDisplayFileName(filePath),
        tools: []
      }
      map.set(fileKey, bucket)
    }
    bucket.tools.push(tool)
  }
  return [...map.values()].map(bucket => ({
    fileKey: bucket.fileKey,
    fileName: bucket.fileName,
    isCreated: isCreatedFileBucket(bucket.tools)
  }))
}

const extractCommandSnippet = (command, maxLength = 34) => {
  const rawLines = String(command || '')
    .replace(/\r\n/g, '\n')
    .split('\n')
    .map(line => line.trim())
    .filter(line => line && !line.startsWith('#'))

  if (!rawLines.length) return ''
  let primary = rawLines[0]
  // 多行脚本首行仅为切目录命令时，跳到下一行真正的执行指令
  if (rawLines.length > 1 && /^(?:cd|Set-Location)\s+[^;&|]+$/i.test(primary)) {
    primary = rawLines[1]
  }
  // 去掉同行前置切目录命令，优先露出真正的执行指令
  const stripped = primary.replace(/^(?:cd|Set-Location)\s+[^;&|]+?\s*(?:&&|;)\s*/i, '')
  if (stripped) primary = stripped
  return truncateText(primary, maxLength)
}

const extractCommandInfo = (tool, maxLength = 34) => {
  const input = parseInputSafe(tool)
  const rawDesc = typeof input.description === 'string' ? input.description.trim().replace(/[.。]+$/, '') : ''
  if (rawDesc) {
    return {
      label: truncateText(rawDesc, maxLength),
      hasDescription: true,
      isRecognizable: true,
      isMultiline: false
    }
  }
  const rawCommand = typeof input.command === 'string' ? input.command : ''
  const isMultiline = rawCommand.trim().includes('\n')
  const label = extractCommandSnippet(rawCommand, maxLength)
  return {
    label,
    hasDescription: false,
    isRecognizable: RECOGNIZABLE_COMMAND_RE.test(label),
    isMultiline
  }
}

const pickHighlightCommand = (commandTools, maxLength = 26) => {
  const infos = commandTools
    .map(tool => extractCommandInfo(tool, maxLength))
    .filter(info => info.label)
  if (!infos.length) return null

  const described = [...infos].reverse().find(info => info.hasDescription)
  if (described) return described

  const recognizable = [...infos].reverse().find(info => info.isRecognizable && !info.isMultiline)
  if (recognizable) return recognizable

  const singleLine = [...infos].reverse().find(info => !info.isMultiline)
  return singleLine || infos[infos.length - 1]
}

const extractSearchEntry = (tool, maxLength = 24) => {
  const input = parseInputSafe(tool)
  const lower = String(tool?.name || '').toLowerCase()
  if (lower === 'glob') {
    return {
      subKind: 'glob',
      target: truncateText(input.pattern || input.path || '', maxLength)
    }
  }
  return {
    subKind: 'grep',
    target: truncateText(input.pattern || input.query || '', maxLength)
  }
}

const extractHostFromUrl = value => {
  const raw = String(value || '').trim()
  if (!raw) return ''
  try {
    return new URL(raw).hostname.replace(/^www\./i, '')
  } catch {
    return truncateText(raw, 24)
  }
}

const extractWebEntry = (tool, maxLength = 24) => {
  const input = parseInputSafe(tool)
  const lower = String(tool?.name || '').toLowerCase()
  if (/search/.test(lower)) {
    return {
      subKind: 'search',
      target: truncateText(input.query || input.search_query || '', maxLength)
    }
  }
  const url = input.url || (Array.isArray(input.urls) ? input.urls[0] : '')
  return {
    subKind: 'fetch',
    target: url ? extractHostFromUrl(url) : truncateText(input.query || '', maxLength)
  }
}

const extractMcpInfo = tool => {
  const parts = String(tool?.name || '').split('__').filter(Boolean)
  if (parts.length >= 3 && parts[0].toLowerCase() === 'mcp') {
    return {
      server: parts[1],
      action: parts.slice(2).join('_')
    }
  }
  return { server: 'MCP', action: '' }
}

const formatReadClause = (readTools, { running, compact, allowTwoNames }) => {
  const verb = running ? '正在查看' : '查看了'
  const files = collectReadFiles(readTools)
  if (!files.length) {
    return readTools.length > 1 ? `${verb} ${readTools.length} 个文件` : `${verb}文件`
  }
  if (files.length === 1) {
    const file = files[0]
    if (!compact && readTools.length === 1 && file.rangeLabel) {
      return `${verb} ${file.fileName} ${file.rangeLabel}`
    }
    return `${verb} ${file.fileName}`
  }
  const names = files.map(file => file.fileName)
  if (!compact) {
    return `${verb} ${formatNameList(names, '文件', 2)}`
  }
  if (allowTwoNames && names.length === 2 && names.join('、').length <= 28) {
    return `${verb} ${names.join('、')}`
  }
  return `${verb} ${names.length} 个文件`
}

const formatSearchClause = (searchTools, { running, compact }) => {
  const entries = searchTools.map(tool => extractSearchEntry(tool, compact ? 16 : 24))
  const globEntries = entries.filter(entry => entry.subKind === 'glob')
  const grepEntries = entries.filter(entry => entry.subKind === 'grep')
  const searchVerb = running ? '正在搜索' : '搜索了'
  const findVerb = running ? '正在查找' : '查找了'

  if (entries.length === 1) {
    const single = entries[0]
    if (single.subKind === 'glob') {
      return single.target ? `${findVerb}文件 ${single.target}` : `${findVerb}文件`
    }
    if (!single.target) return `${searchVerb}代码`
    return compact ? `${searchVerb} “${single.target}”` : `${searchVerb}代码 “${single.target}”`
  }

  if (globEntries.length === entries.length) {
    return `${findVerb} ${entries.length} 组文件`
  }

  if (grepEntries.length === entries.length) {
    if (!compact) {
      const uniqueTargets = [...new Set(grepEntries.map(entry => entry.target).filter(Boolean))]
      if (uniqueTargets.length === 2 && uniqueTargets.join('、').length <= 24) {
        return `${searchVerb} “${uniqueTargets[0]}”、“${uniqueTargets[1]}”`
      }
    }
    return `${searchVerb} ${entries.length} 处代码`
  }

  return compact
    ? `${searchVerb} ${entries.length} 处代码与文件`
    : (running
      ? `正在搜索 ${grepEntries.length} 处代码并查找文件`
      : `搜索了 ${grepEntries.length} 处代码并查找了文件`)
}

const formatListClause = (listTools, { running }) => {
  const verb = running ? '正在浏览' : '浏览了'
  if (listTools.length === 1) {
    const input = parseInputSafe(listTools[0])
    const dir = input.path ? getDisplayFileName(input.path) : ''
    return dir ? `${verb}目录 ${dir}` : `${verb}目录`
  }
  return `${verb} ${listTools.length} 个目录`
}

const formatEditClause = (editTools, { running, compact, allowTwoNames }) => {
  const files = collectEditFiles(editTools)
  const editVerb = running ? '正在编辑' : '编辑了'
  const createVerb = running ? '正在新建' : '新建了'

  if (!files.length) {
    return editTools.length > 1 ? `${editVerb} ${editTools.length} 个文件` : `${editVerb}文件`
  }

  const createdFiles = files.filter(file => file.isCreated)
  const modifiedFiles = files.filter(file => !file.isCreated)

  if (files.length === 1) {
    const single = files[0]
    return `${single.isCreated ? createVerb : editVerb} ${single.fileName}`
  }

  const names = files.map(file => file.fileName)
  if (!compact) {
    if (createdFiles.length === files.length) {
      return `${createVerb} ${formatNameList(names, '文件', 2)}`
    }
    if (modifiedFiles.length === files.length) {
      return `${editVerb} ${formatNameList(names, '文件', 2)}`
    }
    if (createdFiles.length === 1 && modifiedFiles.length === 1) {
      return `${createVerb} ${createdFiles[0].fileName}，${editVerb} ${modifiedFiles[0].fileName}`
    }
    return `${editVerb} ${formatNameList(names, '文件', 2)}`
  }

  const verb = createdFiles.length === files.length ? createVerb : editVerb
  if (allowTwoNames && names.length === 2 && names.join('、').length <= 28) {
    return `${verb} ${names.join('、')}`
  }
  return `${verb} ${names.length} 个文件`
}

const formatCommandTarget = info => {
  if (!info?.label) return ''
  // 中文命令描述用引号隔开，避免与动词间出现生硬空格
  if (info.hasDescription && /^[\u4e00-\u9fff]/.test(info.label)) {
    return `“${info.label}”`
  }
  return ` ${info.label}`
}

const formatCommandClause = (commandTools, { running, compact }) => {
  const verb = running ? '正在运行' : '运行了'
  if (commandTools.length === 1) {
    const info = extractCommandInfo(commandTools[0], compact ? 26 : 38)
    if (!info.label) return `${verb}命令`
    if (compact && info.isMultiline && !info.hasDescription) return `${verb}命令`
    return `${verb}${formatCommandTarget(info)}`
  }

  if (compact) {
    return `${verb} ${commandTools.length} 条命令`
  }

  if (commandTools.length === 2) {
    const first = extractCommandInfo(commandTools[0], 18)
    const second = extractCommandInfo(commandTools[1], 18)
    if (
      first.label
      && second.label
      && first.label !== second.label
      && !first.isMultiline
      && !second.isMultiline
      && first.label.length <= 18
      && second.label.length <= 18
    ) {
      return `${verb} ${first.label}、${second.label}`
    }
  }

  const highlight = pickHighlightCommand(commandTools, 24)
  if (highlight?.label) {
    return `${verb}${formatCommandTarget(highlight)} 等 ${commandTools.length} 条命令`
  }
  return `${verb} ${commandTools.length} 条命令`
}

const formatWebClause = (webTools, { running, compact }) => {
  const entries = webTools.map(tool => extractWebEntry(tool, compact ? 18 : 26))
  const searches = entries.filter(entry => entry.subKind === 'search')
  const fetches = entries.filter(entry => entry.subKind === 'fetch')
  const searchVerb = running ? '正在搜索网页' : '搜索了网页'
  const fetchVerb = running ? '正在查阅' : '查阅了'

  if (entries.length === 1) {
    const single = entries[0]
    if (single.subKind === 'search') {
      return single.target && !compact ? `${searchVerb} “${single.target}”` : searchVerb
    }
    return single.target ? `${fetchVerb} ${single.target}` : `${fetchVerb}网页`
  }

  if (searches.length === entries.length) {
    return running ? `正在搜索 ${entries.length} 次网页` : `搜索了 ${entries.length} 次网页`
  }
  if (fetches.length === entries.length) {
    return `${fetchVerb} ${entries.length} 个网页`
  }
  return running ? `正在查阅 ${entries.length} 个网页资源` : `查阅了 ${entries.length} 个网页资源`
}

const formatTaskClause = (taskTools, { running, compact }) => {
  if (taskTools.length === 1) {
    const tool = taskTools[0]
    const lower = String(tool?.name || '').toLowerCase()
    const input = parseInputSafe(tool)
    if (lower === 'taskcreate') {
      const subject = !compact ? truncateText(input.subject || '', 22) : ''
      const verb = running ? '正在创建任务' : '创建了任务'
      return subject ? `${verb} “${subject}”` : verb
    }
    if (lower === 'taskupdate') {
      if (!running && input.status === 'completed') return '完成了任务'
      return running ? '正在更新任务' : '更新了任务'
    }
    return running ? '正在查看任务' : '查看了任务'
  }
  return running ? `正在更新 ${taskTools.length} 项任务` : `更新了 ${taskTools.length} 项任务`
}

const formatQuestionClause = (questionTools, { running }) => {
  if (running) return '正在等待用户回复'
  return questionTools.length > 1 ? `向用户确认了 ${questionTools.length} 个问题` : '询问了用户'
}

const formatLoadClause = (loadTools, { running }) => {
  if (loadTools.length === 1) {
    const input = parseInputSafe(loadTools[0])
    const name = truncateText(input.skill || input.name || input.query || '', 20)
    const isSkill = /skill/i.test(String(loadTools[0]?.name || ''))
    const verb = running ? '正在加载' : '加载了'
    if (isSkill) return name ? `${verb}技能 ${name}` : `${verb}技能`
    return name ? `${verb}工具 ${name}` : `${verb}工具`
  }
  return running ? `正在加载 ${loadTools.length} 项工具` : `加载了 ${loadTools.length} 项工具`
}

const formatMcpClause = (mcpTools, { running, compact }) => {
  const infos = mcpTools.map(extractMcpInfo)
  const servers = [...new Set(infos.map(info => info.server).filter(Boolean))]
  const verb = running ? '正在调用' : '调用了'
  if (mcpTools.length === 1) {
    const { server, action } = infos[0]
    if (!compact && action) return `${verb} ${server}.${truncateText(action, 20)}`
    return `${verb} ${server} 工具`
  }
  if (servers.length === 1) {
    return `${verb} ${servers[0]}（${mcpTools.length} 次）`
  }
  return `${verb} ${mcpTools.length} 个外部工具`
}

const formatOtherClause = (otherTools, { running }) => {
  const verb = running ? '正在调用' : '调用了'
  if (otherTools.length === 1) {
    const rawName = String(otherTools[0]?.name || '').trim()
    if (rawName && rawName !== '工具调用') {
      return `${verb} ${truncateText(rawName, 24)}`
    }
    return `${verb}工具`
  }
  return `${verb} ${otherTools.length} 个工具`
}

const formatCategoryClause = (category, categoryTools, options) => {
  switch (category) {
    case 'read':
      return formatReadClause(categoryTools, options)
    case 'search':
      return formatSearchClause(categoryTools, options)
    case 'list':
      return formatListClause(categoryTools, options)
    case 'edit':
      return formatEditClause(categoryTools, options)
    case 'delete': {
      const names = collectEditFiles(categoryTools).map(file => file.fileName)
      const verb = options.running ? '正在删除' : categoryTools.every(tool => tool.status === 'done') ? '已删除' : '删除'
      return `${verb} ${formatNameList(names, '文件', 2)}`
    }
    case 'command':
      return formatCommandClause(categoryTools, options)
    case 'web':
      return formatWebClause(categoryTools, options)
    case 'task':
      return formatTaskClause(categoryTools, options)
    case 'question':
      return formatQuestionClause(categoryTools, options)
    case 'load':
      return formatLoadClause(categoryTools, options)
    case 'mcp':
      return formatMcpClause(categoryTools, options)
    default:
      return formatOtherClause(categoryTools, options)
  }
}

const buildClausesSummary = (tools, running) => {
  const buckets = new Map()
  for (const tool of tools) {
    const category = classifyToolActivity(tool)
    if (!buckets.has(category)) buckets.set(category, [])
    buckets.get(category).push(tool)
  }

  const orderedCategories = WORKFLOW_ORDER.filter(category => buckets.has(category))
  if (!orderedCategories.length) return ''

  // 特判：仅读取并编辑同一个文件时合并表述，避免文件名重复
  if (
    orderedCategories.length === 2
    && orderedCategories[0] === 'read'
    && orderedCategories[1] === 'edit'
  ) {
    const readFiles = collectReadFiles(buckets.get('read'))
    const editFiles = collectEditFiles(buckets.get('edit'))
    if (
      readFiles.length === 1
      && editFiles.length === 1
      && readFiles[0].fileKey === editFiles[0].fileKey
    ) {
      return `${running ? '正在查看并编辑' : '查看并编辑了'} ${editFiles[0].fileName}`
    }
  }

  const clauses = []
  const compact = orderedCategories.length > 1
  const allowTwoNames = orderedCategories.length === 2

  // 动作类型达到 3 类及以上且同时包含搜索与读取时，合并为“搜索并查看”以保持标题简洁
  const mergeExplore = (
    orderedCategories.length >= 3
    && buckets.has('search')
    && buckets.has('read')
  )

  if (mergeExplore) {
    const readFiles = collectReadFiles(buckets.get('read'))
    const exploreVerb = running ? '正在搜索并查看' : '搜索并查看了'
    if (readFiles.length === 1) {
      clauses.push(`${exploreVerb} ${readFiles[0].fileName}`)
    } else if (readFiles.length > 1) {
      clauses.push(`${exploreVerb} ${readFiles.length} 个文件`)
    } else {
      clauses.push(running ? '正在探索代码' : '探索了代码')
    }
  }

  for (const category of orderedCategories) {
    if (mergeExplore && (category === 'search' || category === 'read' || category === 'list')) {
      continue
    }
    const clause = formatCategoryClause(category, buckets.get(category), {
      running,
      compact,
      allowTwoNames
    })
    if (clause) clauses.push(clause)
  }

  if (!clauses.length) return running ? '正在执行工具' : '执行了工具'

  // 进行中状态去除后段重复的“正在”前缀
  if (running && clauses.length > 1) {
    return clauses
      .map((clause, index) => (index === 0 ? clause : clause.replace(/^正在/, '')))
      .join('、')
  }

  return clauses.join('，')
}

export function buildToolActivitySummary(tools = []) {
  const list = Array.isArray(tools) ? tools.filter(Boolean) : []
  if (!list.length) return ''

  const runningTools = list.filter(tool => tool.status === 'running')
  if (runningTools.length > 0) {
    const activeSummary = buildClausesSummary(runningTools, true)
    return `${activeSummary.replace(/(?:…|\.{3})$/, '')}…`
  }

  const baseSummary = buildClausesSummary(list, false)
  const cancelledCount = list.filter(tool => tool.status === 'cancelled').length

  if (cancelledCount > 0) {
    return cancelledCount === list.length
      ? `${baseSummary}（已停止）`
      : `${baseSummary}（${cancelledCount} 项已停止）`
  }

  return baseSummary
}
