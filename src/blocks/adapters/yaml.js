import { formatYAML, yamlToJSON } from '../../utils/yamlFormatter.js'

export default {
  slug: 'yaml',
  fields: [
    { name: 'text', label: 'Raw YAML Input', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['format', 'to-json'] },
  ],
  defaults: { text: '', mode: 'format' },
  run({ text, mode }) {
    if (!String(text).trim()) return { output: '' }
    if (mode === 'to-json') {
      const result = yamlToJSON(String(text))
      return result.success ? { output: result.json } : { error: result.error }
    }
    const result = formatYAML(String(text))
    return result.success ? { output: result.formatted } : { error: result.error }
  },
}
