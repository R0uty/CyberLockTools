import { FLOWS, FLOW_GROUPS } from '../data/flowMapConfig.js'
import { TOOL_SLUGS } from '../blocks/toolSlugs.js'
import { serializeFrontmatter } from '../vault/note.js'

const GROUP_LABELS = Object.fromEntries(FLOW_GROUPS)

function groupLabel(flow) {
  return GROUP_LABELS[flow.group] ?? flow.group
}

export function flowList() {
  return Object.entries(FLOWS).map(([key, flow]) => ({ key, label: flow.label, group: groupLabel(flow) }))
}

function slugOf(tool) {
  return tool.toolTitle ? TOOL_SLUGS[tool.toolTitle] : undefined
}

export function flowToolSlugs(key) {
  const flow = FLOWS[key]
  if (!flow) return []
  const slugs = (flow.tools ?? []).map(slugOf).filter(Boolean)
  return [...new Set(slugs)]
}

export function flowTemplate(key, blocks = {}) {
  const flow = FLOWS[key]
  if (!flow) return null

  const labels = new Map((flow.nodes ?? []).map((node) => [node.id, node.label]))
  const checklist = (flow.stages ?? [])
    .filter((stage) => stage !== 'start')
    .map((stage) => `- [ ] ${labels.get(stage) ?? stage}`)
    .join('\n')

  const sections = [flow.summary, `## Checklist\n\n${checklist}`]

  const slugs = flowToolSlugs(key)
  if (slugs.length) {
    const fences = slugs.map((slug) => blocks[slug] ?? `\`\`\`tool:${slug}\n\`\`\``)
    sections.push(`## Tools\n\n${fences.join('\n\n')}`)
  }

  const outside = (flow.tools ?? []).filter((tool) => !slugOf(tool))
  if (outside.length) {
    sections.push(`## Outside tools\n\n${outside.map((tool) => `- **${tool.name}**: ${tool.purpose}`).join('\n')}`)
  }

  const skills = flow.suggestedSkills ?? []
  if (skills.length) {
    sections.push(`## Skills\n\n${skills.map((s) => `- **${s.name}** (${s.difficulty}): ${s.reason}`).join('\n')}`)
  }

  sections.push('## Notes\n')

  const body = serializeFrontmatter(
    { flow: key, group: groupLabel(flow), tags: ['flow', key] },
    sections.join('\n\n'),
  )
  return { name: flow.label, body }
}
