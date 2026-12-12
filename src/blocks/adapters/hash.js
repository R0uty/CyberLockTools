import { HASH_ALGORITHMS, hashText } from '../../utils/hashGenerator.js'

export default {
  slug: 'hash',
  fields: [
    { name: 'input', label: 'Input Text', kind: 'textarea' },
    { name: 'algorithm', label: 'Algorithm', kind: 'select', options: HASH_ALGORITHMS },
  ],
  defaults: { input: '', algorithm: 'SHA-256' },
  run({ input, algorithm }) {
    const text = String(input)
    if (!text.trim()) return { output: '' }
    try {
      return { output: hashText(text, algorithm) }
    } catch (err) {
      return { error: `Hashing failed: ${err.message}` }
    }
  },
}
