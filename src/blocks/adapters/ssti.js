import {
  analyzeSstiProbe,
  fillPayloadTemplate,
  getAllSstiEngines,
  getPayloadGroupsForEngine,
} from '../../utils/sstiGenerator.js'
import { payloadBlocks } from './payloadList.js'

const ENGINES = getAllSstiEngines().map(({ id }) => id)
const MODES = ['payloads', 'analyze']

// Page field → template placeholder. A blank field leaves its placeholder unfilled.
const PLACEHOLDERS = { variable: 'VARIABLE', value: 'VALUE', expression: 'EXPRESSION', command: 'COMMAND' }

function renderAnalysis(result) {
  const lines = [`Summary: ${result.summary}`]
  const list = (label, items) => {
    if (items.length === 0) lines.push(`${label}: none`)
    else lines.push(`${label}:`, ...items.map((item) => `  ${item}`))
  }
  list('Likely engines', result.engineMatches.map((m) => `${m.name} (${m.family}): ${m.confidence} confidence`))
  list('Findings', result.findings.map((f) => `[${f.severity}] ${f.message}`))
  list('Next probes', result.nextSteps)
  return lines.join('\n')
}

export default {
  slug: 'ssti',
  fields: [
    { name: 'mode', label: 'Mode', kind: 'select', options: MODES },
    { name: 'engine', label: 'Template engine', kind: 'select', options: ENGINES },
    { name: 'variable', label: 'Variable name', kind: 'text' },
    { name: 'value', label: 'Example value', kind: 'text' },
    { name: 'expression', label: 'Expression probe', kind: 'text' },
    { name: 'command', label: 'Command placeholder', kind: 'text' },
    { name: 'probe', label: 'Template probe or payload', kind: 'textarea' },
    { name: 'observed', label: 'Observed output or error trace', kind: 'textarea' },
  ],
  defaults: {
    mode: 'payloads',
    engine: 'jinja2',
    variable: 'name',
    value: 'rootbook',
    expression: '7*7',
    command: 'id',
    probe: '',
    observed: '',
  },
  run(input) {
    if (input.mode === 'analyze') {
      const probe = String(input.probe ?? '')
      if (!probe.trim()) return { output: '' }
      return { output: renderAnalysis(analyzeSstiProbe({ templateInput: probe, observedInput: String(input.observed ?? '') })) }
    }
    if (input.mode !== 'payloads') return { error: `Unknown mode "${input.mode}"` }
    if (!ENGINES.includes(input.engine)) return { error: `Unknown engine "${input.engine}"` }
    const replacements = {}
    for (const [field, key] of Object.entries(PLACEHOLDERS)) {
      const text = String(input[field] ?? '').trim()
      replacements[key] = text || `{${key}}`
    }
    const sections = getPayloadGroupsForEngine(input.engine).map(
      (group) =>
        `${group.name}\n${payloadBlocks(group.payloads, 'template', (text) => fillPayloadTemplate(text, replacements))}`,
    )
    return { output: sections.join('\n\n') }
  },
}
