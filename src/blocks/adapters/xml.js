import { formatXML, minifyXML } from '../../utils/xmlFormatter.js'

export default {
  slug: 'xml',
  fields: [
    { name: 'text', label: 'XML Input', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['format', 'minify'] },
  ],
  defaults: { text: '', mode: 'format' },
  run({ text, mode }) {
    if (!String(text).trim()) return { output: '' }
    try {
      if (mode === 'minify') {
        const result = minifyXML(String(text))
        return result.success ? { output: result.minified } : { error: result.error }
      }
      const result = formatXML(String(text))
      return result.success ? { output: result.formatted } : { error: result.error }
    } catch (err) {
      return { error: `XML processing failed: ${err.message}` }
    }
  },
}
