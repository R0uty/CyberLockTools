import { SKILL_CATEGORIES } from '../data/skills.js'
import { serializeFrontmatter } from '../vault/note.js'

// A skill as a new note: its warning first, then the steps as a checklist.
export function skillNote(skill) {
  const sections = [skill.description]
  if (skill.warning) sections.push(`> **Warning:** ${skill.warning}`)
  sections.push(`## Checklist\n\n${skill.steps.map((step) => `- [ ] ${step}`).join('\n')}`, '## Notes\n')
  return {
    name: skill.name,
    body: serializeFrontmatter(
      { skill: skill.name, group: SKILL_CATEGORIES[skill.category], tags: ['skill'] },
      sections.join('\n\n'),
    ),
  }
}
