import { describe, expect, it } from 'vitest'
import { FLOWS } from '../data/flowMapConfig.js'
import { TOOL_SLUGS } from '../blocks/toolSlugs.js'
import { parseFrontmatter } from '../vault/note.js'
import { flowList, flowTemplate, flowToolSlugs } from './flowTemplates.js'

describe('flowList', () => {
  it('lists every flow with its group label', () => {
    const list = flowList()
    expect(list).toHaveLength(26)
    expect(list[0]).toEqual({ key: 'decode', label: 'Decode Flow', group: 'Analysis' })
  })
})

describe('flowTemplate', () => {
  it('builds the login note', () => {
    const { name, body } = flowTemplate('login')
    expect(name).toBe('Login Entry Flow')
    expect(parseFrontmatter(body).data).toEqual({ flow: 'login', group: 'Entry Points', tags: ['flow', 'login'] })
    expect(body).toContain(
      '## Checklist\n\n- [ ] Login Page\n- [ ] Test Login\n- [ ] Result\n- [ ] Analyze Error\n- [ ] Next Step\n\n',
    )
    expect(body).not.toContain('## Tools')
    expect(body).toMatch(/## Outside tools\n\n(.*\n)*?- \*\*Burp Suite\*\*: /)
    expect(body).toContain('- **User Enumeration** (beginner): ')
    expect(body.endsWith('\n\n## Notes\n')).toBe(true)
  })

  it('returns tool slugs in order', () => {
    expect(flowToolSlugs('decode')).toEqual(['base64', 'url', 'html-entities', 'rot', 'number-base'])
    expect(flowToolSlugs('nope')).toEqual([])
  })

  it('fills tool blocks from the given text and empty fences otherwise', () => {
    const block = '```tool:base64\ninput: {}\n```'
    const { body } = flowTemplate('decode', { base64: block })
    expect(body).toContain(`## Tools\n\n${block}\n\n\`\`\`tool:url\n\`\`\`\n\n`)
    expect(body).toContain('```tool:number-base\n```')
  })

  it('returns null for an unknown key', () => {
    expect(flowTemplate('nope')).toBeNull()
  })

  it('lists tools without an app slug under Outside tools', () => {
    const key = Object.keys(FLOWS).find((k) => FLOWS[k].tools.some((t) => t.toolTitle && !TOOL_SLUGS[t.toolTitle]))
    if (!key) return
    const tool = FLOWS[key].tools.find((t) => t.toolTitle && !TOOL_SLUGS[t.toolTitle])
    expect(flowTemplate(key).body).toContain(`- **${tool.name}**: ${tool.purpose}`)
  })

  it.each(flowList().map((f) => f.key))('%s makes a valid note', (key) => {
    const { body } = flowTemplate(key)
    const parsed = parseFrontmatter(body)
    expect(parsed.error).toBeNull()
    expect(parsed.data.flow).toBe(key)
    const items = body.split('\n').filter((l) => l.startsWith('- [ ] '))
    expect(items).toHaveLength(FLOWS[key].stages.filter((s) => s !== 'start').length)
    const known = Object.values(TOOL_SLUGS)
    for (const slug of flowToolSlugs(key)) expect(known).toContain(slug)
  })
})
