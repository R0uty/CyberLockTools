import { decodeText, encodeText } from '../../utils/base64Text.js'

export default {
  slug: 'base64',
  fields: [
    { name: 'text', label: 'Text', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['encode', 'decode'] },
  ],
  defaults: { text: '', mode: 'encode' },
  run({ text, mode }) {
    const value = String(text)
    if (!value.trim()) return { output: '' }
    try {
      if (mode === 'decode') {
        const { text: decoded, binary } = decodeText(value)
        return binary ? { error: 'This is valid Base64, but it holds binary data, not text' } : { output: decoded }
      }
      return { output: encodeText(value) }
    } catch {
      return { error: 'Invalid Base64 input' }
    }
  },
}
