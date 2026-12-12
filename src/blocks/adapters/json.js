import { formatJSON, minifyJSON } from '../../utils/jsonFormatter.js'

export default {
  slug: 'json',
  fields: [
    { name: 'text', label: 'JSON', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['format', 'minify'] },
  ],
  defaults: { text: '', mode: 'format' },
  run({ text, mode }) {
    if (!String(text).trim()) return { output: '' }
    const result = mode === 'minify' ? minifyJSON(String(text)) : formatJSON(String(text))
    if (!result.success) return { error: result.error }
    return { output: mode === 'minify' ? result.minified : result.formatted }
  },
}
