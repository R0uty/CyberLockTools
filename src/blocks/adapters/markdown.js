import { renderMarkdown } from '../../utils/markdownRender.js'

export default {
  slug: 'markdown',
  fields: [{ name: 'text', label: 'Markdown', kind: 'textarea' }],
  defaults: { text: '' },
  run({ text }) {
    if (!String(text).trim()) return { output: '' }
    try {
      return { output: renderMarkdown(String(text)) }
    } catch (err) {
      return { error: `Rendering failed: ${err.message}` }
    }
  },
}
