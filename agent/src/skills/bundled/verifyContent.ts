// Content for the verify bundled skill.
// Each .md file is inlined as a string at build time via Bun's text loader.

import cliMd from './verify/examples/cli.md' with { type: 'text' }
import serverMd from './verify/examples/server.md' with { type: 'text' }
import skillMd from './verify/SKILL.md' with { type: 'text' }
import { parseFrontmatter } from '../../utils/frontmatterParser.js'

export const SKILL_MD: string = skillMd
const { frontmatter, content } = parseFrontmatter(SKILL_MD)
export const verifyBody = content
export const verifyMetadata = {
  name: 'verify',
  description: typeof frontmatter.description === 'string'
    ? frontmatter.description
    : 'Verify a code change does what it should by running the app.',
}

export const SKILL_FILES: Record<string, string> = {
  'examples/cli.md': cliMd,
  'examples/server.md': serverMd,
}
