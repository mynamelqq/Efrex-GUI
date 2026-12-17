import { expect, test } from 'bun:test'
import { mkdirSync, mkdtempSync, rmSync, writeFileSync } from 'node:fs'
import { tmpdir } from 'node:os'
import path from 'node:path'
import { randomUUID } from 'node:crypto'
import { SessionProcessManager } from '../../desktop/session-manager.js'
import { listDesktopSkills, loadDesktopHistory, loadDesktopSession } from '../../dist/agent-host.mjs'

test('resuming CLI skill transcripts parses command tags for both title and messages', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-skill-resume-'))
  const workspace = path.join(configDir, 'proj')
  const projectLogDir = path.join(configDir, 'projects', 'test-proj')
  mkdirSync(workspace, { recursive: true })
  mkdirSync(projectLogDir, { recursive: true })

  const sessionId = randomUUID()
  const transcriptPath = path.join(projectLogDir, `${sessionId}.jsonl`)
  const lines = [
    JSON.stringify({
      type: 'user',
      uuid: randomUUID(),
      sessionId,
      cwd: workspace,
      timestamp: new Date().toISOString(),
      message: {
        role: 'user',
        content: '<command-message>bazi-skill</command-message>\n<command-name>/bazi-skill</command-name>'
      }
    }),
    JSON.stringify({
      type: 'user',
      uuid: randomUUID(),
      sessionId,
      cwd: workspace,
      timestamp: new Date().toISOString(),
      message: {
        role: 'user',
        content: '<command-message>frontend-design</command-message>\n<command-name>/frontend-design</command-name>\n<command-args>分析下这个skill</command-args>'
      }
    }),
  ]
  writeFileSync(transcriptPath, lines.join('\n') + '\n')

  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = configDir
  try {
    const history = await loadDesktopHistory()
    const item = history.find((s: any) => s.id === sessionId)
    expect(item?.title).toBe('/bazi-skill')

    const loaded = await loadDesktopSession(workspace, sessionId)
    expect(loaded.title).toBe('/bazi-skill')
    expect(loaded.messages[0]?.content).toBe('/bazi-skill')
    expect(loaded.messages[0]?.skills).toEqual(['bazi-skill'])
    expect(loaded.messages[1]?.content).toBe('/frontend-design 分析下这个skill')
    expect(loaded.messages[1]?.skills).toEqual(['frontend-design'])
  } finally {
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})

test('desktop skills: host listing, passive AI injection, and multi-token active invocation', async () => {
  const configDir = mkdtempSync(path.join(tmpdir(), 'efrex-skill-test-'))
  const requests: string[] = []
  const server = Bun.serve({
    port: 0,
    async fetch(request) {
      requests.push(await request.text())
      return new Response(
        `data: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: { role: 'assistant', content: 'Skill OK' }, finish_reason: null }] })}\n\ndata: ${JSON.stringify({ id: 'test', object: 'chat.completion.chunk', created: 1, model: 'test-model', choices: [{ index: 0, delta: {}, finish_reason: 'stop' }] })}\n\ndata: [DONE]\n\n`,
        { headers: { 'Content-Type': 'text/event-stream' } }
      )
    }
  })

  writeFileSync(
    path.join(configDir, 'settings.json'),
    JSON.stringify({ env: { AUTH_TOKEN: 'test', BASE_URL: `http://127.0.0.1:${server.port}/v1`, MODEL: 'test-model', Provider: 'OPENAI' } })
  )

  const docxDir = path.join(configDir, '.efrex', 'skills', 'docx')
  const pdfDir = path.join(configDir, '.efrex', 'skills', 'pdf')
  const modelOnlyDir = path.join(configDir, '.efrex', 'skills', 'model-only')
  mkdirSync(docxDir, { recursive: true })
  mkdirSync(pdfDir, { recursive: true })
  mkdirSync(modelOnlyDir, { recursive: true })

  writeFileSync(path.join(docxDir, 'SKILL.md'), '---\nname: docx\ndescription: Handle DOCX documents\n---\nDOCX_SKILL_BODY $ARGUMENTS')
  writeFileSync(path.join(pdfDir, 'SKILL.md'), '---\nname: pdf\ndescription: Handle PDF documents\n---\nPDF_SKILL_BODY $ARGUMENTS')
  writeFileSync(path.join(modelOnlyDir, 'SKILL.md'), '---\nname: model-only\ndescription: Model only skill\nuser-invocable: false\n---\nMODEL_ONLY_BODY')

  const previous = process.env.Efrex_CONFIG_DIR
  process.env.Efrex_CONFIG_DIR = configDir

  const events: any[] = []
  const manager = new SessionProcessManager({ loadHistory: session => loadDesktopSession(session.workspace, session.id) })
  manager.subscribe(envelope => events.push({ ...envelope.event, sessionKey: envelope.sessionKey }))

  const waitFor = async (key: string, type: string, after = 0) => {
    const deadline = Date.now() + 10000
    while (Date.now() < deadline) {
      const event = events.slice(after).find(e => e.sessionKey === key && (e.type === type || e.type === 'error' || e.type === 'exit'))
      if (event) {
        expect(event.type).toBe(type)
        return event
      }
      await Bun.sleep(20)
    }
    throw new Error(`Timeout waiting for ${type}`)
  }

  try {
    // 1. Host-side listing works without starting any worker and excludes user-invocable: false
    const hostSkills = await listDesktopSkills(configDir)
    const hostNames = hostSkills.map((s: any) => s.name)
    expect(hostNames).toContain('docx')
    expect(hostNames).toContain('pdf')
    expect(hostNames).toContain('verify')
    expect(hostNames).not.toContain('model-only')

    // 2. Worker emits skills event, injects skill_listing + SkillTool for passive AI invocation, and expands multiple skill tokens
    const session = manager.create(configDir)
    await manager.send(session.sessionKey, {
      text: '/docx/pdf convert report',
      skills: ['docx', 'pdf'],
      submissionId: randomUUID(),
    })
    await waitFor(session.sessionKey, 'done')

    const skillsEvent = events.find(e => e.sessionKey === session.sessionKey && e.type === 'skills')
    expect(skillsEvent).toBeDefined()
    expect(skillsEvent.skills.some((s: any) => s.name === 'docx')).toBe(true)
    expect(skillsEvent.skills.some((s: any) => s.name === 'pdf')).toBe(true)
    expect(skillsEvent.skills.some((s: any) => s.name === 'verify')).toBe(true)
    expect(skillsEvent.skills.some((s: any) => s.name === 'model-only')).toBe(false)

    const body = requests.at(-1) || ''
    // SkillTool registered + skill_listing injected for passive AI invocation
    expect(body).toContain('"name":"Skill"')
    expect(body).toContain('The following skills are available for use with the Skill tool')
    expect(body).toContain('model-only')
    // Both explicit skill tokens expanded with the remaining args
    expect(body).toContain('DOCX_SKILL_BODY convert report')
    expect(body).toContain('PDF_SKILL_BODY convert report')

    const after = events.length
    const late = path.join(configDir, 'skills', 'late')
    mkdirSync(late, { recursive: true })
    writeFileSync(path.join(late, 'SKILL.md'), '---\nname: Display label\n---\nLATE_BODY $ARGUMENTS')
    writeFileSync(path.join(docxDir, 'SKILL.md'), 'UPDATED_BODY $ARGUMENTS')
    rmSync(pdfDir, { recursive: true })
    const latest = await listDesktopSkills(configDir)
    expect(latest.map((s: any) => s.name)).toContain('late')
    expect(latest.map((s: any) => s.name)).not.toContain('pdf')
    await manager.send(session.sessionKey, {
      text: '/docx/late second',
      skills: ['docx', 'late'],
      submissionId: randomUUID(),
    })
    await waitFor(session.sessionKey, 'done', after)
    expect(requests.at(-1)).toContain('UPDATED_BODY second')
    expect(requests.at(-1)).toContain('LATE_BODY second')
    const refreshed = events.slice(after).filter(e => e.type === 'skills').at(-1)
    expect(refreshed.skills.some((s: any) => s.name === 'pdf')).toBe(false)

    const third = events.length
    const override = path.join(configDir, 'skills', 'docx')
    const conditional = path.join(configDir, 'skills', 'conditional')
    mkdirSync(override)
    mkdirSync(conditional)
    writeFileSync(path.join(override, 'SKILL.md'), 'USER_OVERRIDE $ARGUMENTS')
    writeFileSync(path.join(conditional, 'SKILL.md'), '---\npaths: src/**\n---\nConditional')
    const beforeSend = await listDesktopSkills(configDir)
    expect(beforeSend.find((s: any) => s.name === 'docx').source).toBe('userSettings')
    expect(beforeSend.some((s: any) => s.name === 'conditional')).toBe(false)
    await manager.send(session.sessionKey, { text: '/docx direct', submissionId: randomUUID() })
    await waitFor(session.sessionKey, 'done', third)
    expect(requests.at(-1)).toContain('USER_OVERRIDE direct')
    const snapshot = events.slice(third).filter(e => e.type === 'skills').at(-1)
    expect(snapshot.skills.some((s: any) => s.name === 'conditional')).toBe(false)
  } finally {
    await manager.shutdown()
    server.stop()
    if (previous === undefined) delete process.env.Efrex_CONFIG_DIR
    else process.env.Efrex_CONFIG_DIR = previous
    rmSync(configDir, { recursive: true, force: true })
  }
})
