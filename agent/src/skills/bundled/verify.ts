import { registerBundledSkill } from '../bundledSkills.js'
import { SKILL_FILES, verifyBody, verifyMetadata } from './verifyContent.js'

export function registerVerifySkill(): void {

  registerBundledSkill({
    ...verifyMetadata,
    userInvocable: true,
    files: SKILL_FILES,
    async getPromptForCommand(args) {
      const parts: string[] = [verifyBody.trimStart()]
      if (args) {
        parts.push(`## User Request\n\n${args}`)
      }
      return [{ type: 'text', text: parts.join('\n\n') }]
    },
  })
}
