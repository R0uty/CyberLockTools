import { toBase64 } from '../../utils/bytes.js'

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
        const binary = atob(value.trim())
        const bytes = Uint8Array.from(binary, (ch) => ch.charCodeAt(0))
        return { output: new TextDecoder('utf-8', { fatal: true }).decode(bytes) }
      }
      return { output: toBase64(new TextEncoder().encode(value)) }
    } catch {
      return { error: 'Invalid Base64 input' }
    }
  },
}
