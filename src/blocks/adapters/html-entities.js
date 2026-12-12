import { encodeHTMLStandard, encodeHTMLFull, decodeHTML } from '../../utils/htmlEncoder.js'

export default {
  slug: 'html-entities',
  fields: [
    { name: 'input', label: 'Input', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['encode', 'encode-all', 'decode'] },
  ],
  defaults: { input: '', mode: 'encode' },
  run({ input, mode }) {
    const text = String(input)
    if (!text.trim()) return { output: '' }
    if (mode === 'decode') return { output: decodeHTML(text) }
    return { output: mode === 'encode-all' ? encodeHTMLFull(text) : encodeHTMLStandard(text) }
  },
}
