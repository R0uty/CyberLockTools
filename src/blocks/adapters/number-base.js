import { BASE_LABELS, convertToAllBases } from '../../utils/numberBaseConverter.js'

const BASES = [2, 8, 10, 16]
const OPTIONS = BASES.map((b) => BASE_LABELS[b])

export default {
  slug: 'number-base',
  fields: [
    { name: 'from', label: 'Input Base', kind: 'select', options: OPTIONS },
    { name: 'value', label: 'Value', kind: 'text' },
  ],
  defaults: { value: '', from: BASE_LABELS[10] },
  run({ value, from }) {
    const text = String(value)
    if (!text.trim()) return { output: '' }
    const base = BASES.find((b) => BASE_LABELS[b] === from) ?? 10
    const result = convertToAllBases(text, base)
    if (result.error) return { error: result.error }
    const values = { 2: result.binary, 8: result.octal, 10: result.decimal, 16: result.hex }
    return { output: BASES.map((b) => `${BASE_LABELS[b]}: ${values[b]}`).join('\n') }
  },
}
