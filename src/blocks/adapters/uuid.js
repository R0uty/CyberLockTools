import { generateMultipleUUIDs } from '../../utils/uuidGenerator.js'

export default {
  slug: 'uuid',
  fields: [
    { name: 'format', label: 'Format', kind: 'select', options: ['v4', 'v1', 'v4-braces'] },
    { name: 'count', label: 'Count', kind: 'number', min: 1, max: 100 },
  ],
  defaults: { format: 'v4', count: 1 },
  // Generates fresh UUIDs on every run, one per line.
  run({ format, count }) {
    const n = Number(count)
    if (!Number.isInteger(n) || n < 1 || n > 100) return { error: 'Count must be between 1 and 100' }
    const ids = generateMultipleUUIDs(n, format === 'v1' ? 'v1' : 'v4')
    return { output: (format === 'v4-braces' ? ids.map((id) => `{${id}}`) : ids).join('\n') }
  },
}
