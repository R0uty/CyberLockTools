import { formatSQL, minifySQL } from '../../utils/sqlFormatter.js'

export default {
  slug: 'sql-format',
  fields: [
    { name: 'text', label: 'SQL Input', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['format', 'minify'] },
  ],
  defaults: { text: '', mode: 'format' },
  run({ text, mode }) {
    if (!String(text).trim()) return { output: '' }
    try {
      if (mode === 'minify') {
        const result = minifySQL(String(text))
        return result.success ? { output: result.minified } : { error: result.error }
      }
      const result = formatSQL(String(text))
      return result.success ? { output: result.formatted } : { error: result.error }
    } catch (err) {
      return { error: `SQL processing failed: ${err.message}` }
    }
  },
}
