import { csvToJSON, formatCSV, jsonToCSV } from '../../utils/csvFormatter.js'

export default {
  slug: 'csv',
  fields: [
    { name: 'text', label: 'Input', kind: 'textarea' },
    { name: 'mode', label: 'Mode', kind: 'select', options: ['format', 'to-json', 'from-json'] },
    { name: 'sanitizeFormulas', label: 'Spreadsheet-safe CSV export (neutralize formula cells)', kind: 'checkbox' },
  ],
  defaults: { text: '', mode: 'format', sanitizeFormulas: true },
  run({ text, mode, sanitizeFormulas }) {
    if (!String(text).trim()) return { output: '' }
    const options = { sanitizeFormulas: Boolean(sanitizeFormulas) }
    try {
      if (mode === 'to-json') {
        const result = csvToJSON(String(text))
        return result.success ? { output: result.json } : { error: result.error }
      }
      if (mode === 'from-json') {
        const result = jsonToCSV(String(text), options)
        return result.success ? { output: result.csv } : { error: result.error }
      }
      const result = formatCSV(String(text), options)
      return result.success ? { output: result.formatted } : { error: result.error }
    } catch (err) {
      return { error: `CSV processing failed: ${err.message}` }
    }
  },
}
