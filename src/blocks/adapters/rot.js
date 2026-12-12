import { rot47, rotCaesar } from '../../utils/rotCipher.js'

export default {
  slug: 'rot',
  fields: [
    { name: 'input', label: 'Input Text', kind: 'textarea' },
    { name: 'cipher', label: 'Cipher', kind: 'select', options: ['caesar', 'rot47'] },
    { name: 'shift', label: 'Shift Amount (Caesar only)', kind: 'number', min: 1, max: 25, step: 1 },
    { name: 'mode', label: 'Mode (Caesar only)', kind: 'select', options: ['encode', 'decode'] },
  ],
  defaults: { input: '', cipher: 'caesar', shift: 13, mode: 'encode' },
  run({ input, cipher, shift, mode }) {
    const text = String(input)
    if (!text.trim()) return { output: '' }
    if (cipher === 'rot47') return { output: rot47(text) }
    const amount = Math.min(25, Math.max(0, Math.trunc(Number(shift)) || 0))
    return { output: rotCaesar(text, amount, mode !== 'decode') }
  },
}
