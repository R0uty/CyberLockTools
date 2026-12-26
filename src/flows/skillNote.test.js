import { describe, expect, it } from 'vitest'
import { SKILLS, SKILL_CATEGORIES, DIFFICULTIES } from '../data/skills.js'
import { FLOWS } from '../data/flowMapConfig.js'
import { skillNote } from './skillNote.js'

const byName = new Map(SKILLS.map((skill) => [skill.name, skill]))

describe('skill library', () => {
  it('has unique ids and names, and every skill has ordered steps', () => {
    expect(new Set(SKILLS.map((s) => s.id)).size).toBe(SKILLS.length)
    expect(byName.size).toBe(SKILLS.length)
    for (const skill of SKILLS) {
      expect(SKILL_CATEGORIES[skill.category], skill.name).toBeTruthy()
      expect(DIFFICULTIES).toContain(skill.difficulty)
      expect(skill.steps.length, skill.name).toBeGreaterThanOrEqual(3)
    }
  })

  it('warns on everything done after getting in', () => {
    for (const skill of SKILLS.filter((s) => s.category === 'post')) expect(skill.warning, skill.name).toBeTruthy()
  })

  it.each(Object.entries(FLOWS))('flow %s suggests only skills that exist, at their real level', (_, flow) => {
    for (const { name, difficulty } of flow.suggestedSkills ?? []) {
      expect(byName.get(name)?.difficulty, name).toBe(difficulty)
    }
  })
})

describe('skillNote', () => {
  it('puts the warning above a checklist of the steps', () => {
    const { name, body } = skillNote({ name: 'Try it', category: 'web', description: 'What it is.', warning: 'Careful.', steps: ['One.', 'Two.'] })
    expect(name).toBe('Try it')
    expect(body).toMatch(/^---\nskill: Try it\n/)
    expect(body).toContain('What it is.\n\n> **Warning:** Careful.\n\n## Checklist\n\n- [ ] One.\n- [ ] Two.\n\n## Notes\n')
    expect(body).not.toContain('flow:')
  })

  it('leaves the warning out when there is none', () => {
    expect(skillNote({ name: 'x', category: 'web', description: 'd', steps: ['a'] }).body).not.toContain('Warning')
  })
})
