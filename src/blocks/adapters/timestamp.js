import { timestampToDate } from '../../utils/timestampConverter.js'

export default {
  slug: 'timestamp',
  fields: [{ name: 'value', label: 'Timestamp', kind: 'text' }],
  defaults: { value: '' },
  run({ value }) {
    const text = String(value).trim()
    if (!text) return { output: '' }
    const result = timestampToDate(text)
    if (!result.success) return { error: result.error }
    return { output: `${result.iso}\n${result.utc}` }
  },
}
