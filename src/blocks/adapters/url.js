export default {
  slug: 'url',
  fields: [
    { name: 'text', label: 'Text', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['encode', 'decode'] },
  ],
  defaults: { text: '', mode: 'encode' },
  run({ text, mode }) {
    const value = String(text)
    if (!value.trim()) return { output: '' }
    try {
      return { output: mode === 'decode' ? decodeURIComponent(value) : encodeURIComponent(value) }
    } catch {
      return { error: 'Invalid URL encoding' }
    }
  },
}
