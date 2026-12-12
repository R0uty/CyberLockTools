import { formatCSS, minifyCSS } from '../../utils/cssFormatter.js'

export default {
  slug: 'css',
  fields: [
    { name: 'text', label: 'CSS Input', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['format', 'minify'] },
  ],
  defaults: { text: '', mode: 'format' },
  run({ text, mode }) {
    if (!String(text).trim()) return { output: '' }
    try {
      if (mode === 'minify') {
        const result = minifyCSS(String(text))
        return result.success ? { output: result.minified } : { error: result.error }
      }
      const result = formatCSS(String(text))
      return result.success ? { output: result.formatted } : { error: result.error }
    } catch (err) {
      return { error: `CSS processing failed: ${err.message}` }
    }
  },
}
